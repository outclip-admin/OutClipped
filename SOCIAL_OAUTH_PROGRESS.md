# OutClipped — Unified Social OAuth System Progress (`SOCIAL_OAUTH_PROGRESS.md`)

**Branch Hierarchy:**
- Baseline: `integration/phases-1-to-4` (`2e6746f`)
- Parent Infrastructure Branch: `feature/social-oauth` (`cd672ed` — **Phase 1 completed & pushed**)
  - Child Branch 1: `feature/youtube-oauth` (`9e529ba` — **Phase 2 completed & pushed**)
  - Child Branch 2: `feature/instagram-oauth` (`3d68971` — **Phase 3 Meta Unified Login completed & pushed**)
- Consolidated Integration Branch: `integration/outclipped-next` (based on `origin/submain` `0e960db`, integrating `feature/youtube-oauth` + `feature/instagram-oauth` + full UI/UX redesign)

---

## 1. Shared Architecture Overview

OutClipped's Social OAuth system separates **shared cryptographic, database, account-ownership, and lifecycle infrastructure** (`feature/social-oauth`) from **provider-specific OAuth handshakes and platform media/analytics APIs** (`feature/youtube-oauth` and `feature/instagram-oauth`).

```text
┌───────────────────────────────────────────────────────────────────────────┐
│                     FastAPI Routers (backend/routers/)                    │
│  • social.py: GET/DELETE /api/social/accounts (+ legacy YouTube routes)   │
│  • (Phase 2) YouTube OAuth start/callback/videos/analytics                │
│  • (Phase 3) Instagram OAuth start/callback/reels/insights/webhooks       │
└────────────────────────────────────┬──────────────────────────────────────┘
                                     │
┌────────────────────────────────────▼──────────────────────────────────────┐
│             Shared Social Account Service (services/social_accounts.py)   │
│  • Global 1-to-1 (platform, account_id) ownership conflict checks         │
│  • connect_social_account / list_connected_social_accounts                │
│  • get_social_account_credentials (backend-only decrypted bundle)         │
│  • disconnect_social_account (soft-revoke + token wipe + YT mirror sync)  │
│  • Single-use OAuth 2.0 CSRF state + encrypted PKCE verifier store        │
└──────────────────┬───────────────────────────────────┬────────────────────┘
                   │                                   │
┌──────────────────▼──────────────────┐ ┌──────────────▼────────────────────┐
│ Token Crypto (social_token_crypto)  │ │ Lifecycle (social_token_lifecycle)│
│ • Fernet / MultiFernet key rotation │ │ • Canonical token_status machine  │
│ • Fail-closed config & decryption   │ │ • Google vs Instagram eligibility │
│ • RedactedSecret anti-log wrapper   │ │ • Provider error classification   │
│ • Recursive token field sanitizer   │ │ • Callback refresh orchestrator   │
└─────────────────────────────────────┘ └───────────────────────────────────┘
```

---

## 2. Database Changes (`backend/migrations/p5_social_oauth_foundation.sql`)

No new tables were created. The migration is strictly additive and idempotent (`ADD COLUMN IF NOT EXISTS` + `DO $$` constraint checks), preserving all existing bio-verified YouTube records, historical attribution, and Row Level Security (`service_role`-only access).

### `public.social_accounts` (Additive Columns)
| Column | Type | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `encrypted_access_token` | `TEXT` | `NULL` | Fernet-encrypted OAuth access token (never exposed to clients). |
| `encrypted_refresh_token` | `TEXT` | `NULL` | Fernet-encrypted OAuth refresh token (Google offline access; `NULL` for Instagram & legacy bio rows). |
| `token_expires_at` | `TIMESTAMPTZ` | `NULL` | UTC timestamp when the current access token expires. |
| `token_refreshed_at` | `TIMESTAMPTZ` | `NULL` | UTC timestamp when the token was minted or last refreshed (enforces Meta's 24h minimum refresh age). |
| `token_status` | `TEXT NOT NULL` | `'none'` | Checked enum: `'none'` (legacy bio-code), `'active'`, `'expired'`, `'revoked'`, `'error'`. |
| `scopes` | `JSONB NOT NULL` | `'[]'::jsonb` | Granted OAuth scope identifiers. |
| `account_type` | `TEXT` | `NULL` | Platform account classification (e.g., `'CHANNEL'`, `'CREATOR'`, `'BUSINESS'`). |
| `account_metadata` | `JSONB NOT NULL` | `'{}'::jsonb` | Sanitized non-secret platform metadata (follower/subscriber counts, scoped IDs, etc.). |
| `auth_method` | `TEXT NOT NULL` | `'bio_code'` | Checked enum: `'bio_code'` (default for existing YouTube rows) or `'oauth'`. |
| `disconnected_at` | `TIMESTAMPTZ` | `NULL` | Timestamp of soft-disconnection (`verified = FALSE`). |
| `updated_at` | `TIMESTAMPTZ NOT NULL` | `NOW()` | Last update timestamp. |

- **Preserved Constraints & Indexes:**
  - `social_accounts_platform_account_id_key UNIQUE (platform, account_id)`
  - `idx_social_accounts_user_platform_verified ON (user_id, platform, verified)`
  - `idx_social_accounts_token_refresh ON (platform, token_status, token_expires_at) WHERE verified IS TRUE AND token_status = 'active'`

### `public.social_verifications` (Additive Columns for OAuth CSRF State)
| Column | Type | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `expires_at` | `TIMESTAMPTZ` | `NULL` | Enforces 10-minute TTL on single-use OAuth `state` nonces. |
| `consumed_at` | `TIMESTAMPTZ` | `NULL` | Marks exact consumption time to prevent OAuth callback replay attacks. |
| `metadata` | `JSONB NOT NULL` | `'{}'::jsonb` | Stores Fernet-encrypted PKCE `code_verifier` and sanitized redirect/popup context. |

---

## 3. Token Encryption & Secret Protection Design

Implemented in `backend/services/social_token_crypto.py` using `cryptography.fernet` (`cryptography>=42.0.8`, already present in `backend/requirements.txt` — zero new packages added):

1. **Authenticated Symmetric Encryption:** Uses Fernet (AES-128-CBC + PKCS7 padding + HMAC-SHA256 authentication with per-encryption random 128-bit IV).
2. **Zero-Downtime Key Rotation (`MultiFernet`):** `SOCIAL_TOKEN_ENCRYPTION_KEY` accepts a single Fernet key or comma-separated keyring (`"<primary_new_key>,<previous_key>"`). New writes always encrypt with the primary key; reads transparently decrypt older ciphertexts; `rotate_encrypted_social_token()` re-wraps ciphertexts under the primary key.
3. **Fail-Closed Guarantees:**
   - Missing, empty, or malformed `SOCIAL_TOKEN_ENCRYPTION_KEY` raises `TokenEncryptionConfigError` **before** any Supabase insert/update occurs.
   - Corrupt, tampered, or wrong-key ciphertexts raise `TokenDecryptionError`.
   - Error messages never echo secret keys, ciphertexts, or plaintext tokens.
4. **Defense-in-Depth Redaction & Output Sanitization:**
   - `RedactedSecret` wraps decrypted tokens in memory (`str()` and `repr()` always render `"[REDACTED]"`).
   - `sanitize_social_account()` and `deps.clean_doc()` strip `encrypted_access_token`, `encrypted_refresh_token`, `access_token`, `refresh_token`, `client_secret`, `code_verifier`, and `encrypted_code_verifier` (including nested dictionaries).
   - Disconnecting an OAuth account (`DELETE /api/social/accounts/{ref}` or legacy `DELETE /api/social/verified-channels/{id}`) overwrites `encrypted_access_token = NULL`, `encrypted_refresh_token = NULL`, and `token_status = 'revoked'` while retaining `user_id` and `account_id` for historical clip attribution and anti-hijacking enforcement.

---

## 4. Environment Variables

### Required in Phase 1 (Shared Foundation)
| Variable | Location | Description |
| :--- | :--- | :--- |
| `SOCIAL_TOKEN_ENCRYPTION_KEY` | Backend only (Render / local `.env`) | 32-byte URL-safe base64 Fernet key (or comma-separated keys for rotation). Generate via: `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`. **Never expose to Vercel/frontend.** |

### Reserved for Subsequent Platform Branches
- **Phase 2 (`feature/youtube-oauth`):** `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI` (while keeping `YOUTUBE_API_KEY` for public fallback/ transition as needed).
- **Phase 3 (`feature/instagram-oauth` — Unified Login):** `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `INSTAGRAM_CONFIG_ID`, `INSTAGRAM_REDIRECT_URI` (optional: `INSTAGRAM_GRAPH_API_VERSION`, defaults to `v27.0`).

---

## 5. Implemented Modules & Endpoints

1. `backend/migrations/p5_social_oauth_foundation.sql` — Additive database migration (not auto-executed).
2. `backend/services/social_token_crypto.py` — Fernet/MultiFernet encryption, key validation, rotation, `RedactedSecret`, and recursive token sanitization.
3. `backend/services/social_token_lifecycle.py` — `TokenStatus` state machine, expiration math, platform-differentiated refresh eligibility (`Google ~1h access + offline refresh_token` vs. `Instagram 60d long-lived token with >=24h age & pre-expiry window`), provider error classification (`invalid_grant` / Meta `190` vs. transient `429`/`5xx`), and callback-driven `execute_token_refresh`.
4. `backend/services/social_accounts.py` — Authoritative `connect_social_account`, `check_social_account_ownership`, `list_connected_social_accounts`, `get_social_account_credentials`, `update_social_account_tokens`, `refresh_social_account_with_handler`, `disconnect_social_account`, `create_oauth_state_record`, and `consume_oauth_state_record`.
5. `backend/routers/social.py` & `backend/deps.py`:
   - Added `GET /api/social/accounts` (authenticated unified listing across YouTube & Instagram).
   - Added `DELETE /api/social/accounts/{account_ref}` (authenticated unified soft-disconnect & token wipe).
   - Updated legacy `DELETE /api/social/verified-channels/{channel_id}` to wipe OAuth tokens if disconnecting an OAuth-backed YouTube channel while keeping legacy bio-verified rows 100% compatible.
   - Updated `deps.clean_doc` to strip all encrypted/plaintext OAuth token keys as defense-in-depth.

---

## 6. Automated Tests & Results

- **New Suite:** `tests/test_social_oauth_foundation.py` (**17 passed, 0 failed** — covering Fernet encryption/decryption, MultiFernet rotation, invalid/missing keys across 5 parametrized edge cases, tampered ciphertexts, token expiry, Google vs. Instagram vs. bio-code refresh eligibility, state transitions, provider revocation vs. rate-limit handling, cross-user ownership conflicts, single-use CSRF state + PKCE verifier lifecycle, unified endpoints, legacy YouTube bio-verification compatibility, and migration SQL invariants).
- **Combined Regression Suites Verified:** **271 passed, 0 failed** across all 12 isolated backend test suites (`test_social_oauth_foundation.py`, `test_p01a2_channel_verification.py`, `test_private_beta_security.py`, `test_p01a_submission_integrity.py`, `test_phase1_beta_readiness.py`, `test_phase2_contracts_baseline.py`, `test_phase3_modularization_scale.py`, `test_phase4_upi_payouts.py`, `test_ocv_calculator.py`, `backend/test_short_submission.py`, `backend/test_settlement.py`, `backend/test_sync_metrics.py`).

---

## 7. Remaining Work for Subsequent Branches

### Phase 2 — `feature/youtube-oauth` (**Completed**)
1. **Backend Service (`backend/services/youtube_oauth.py`):**
   - Google OAuth 2.0 + PKCE (`S256`) initiation (`start_youtube_oauth_flow`), backend code exchange (`exchange_google_oauth_code`), owned channel discovery (`channels?mine=true`), and callback completion (`complete_youtube_oauth_callback`) with single-use CSRF `state`, private-beta allowlist re-check, 1-to-1 cross-user ownership conflict enforcement, and seamless in-place upgrade of legacy bio-verified channels.
   - Google token refresh adapter (`google_token_refresh_callback` + `get_valid_youtube_access_token`) integrated with Phase 1's `refresh_social_account_with_handler`, automatic `invalid_grant` token wipe, and best-effort Google revocation (`revoke_google_token_best_effort`) on disconnect.
   - Channel video picker (`fetch_connected_youtube_videos`): retrieves recent public, non-live uploads from the channel's uploads playlist and annotates `duration_seconds`, `duration_label`, and informational `is_short_candidate` (never silently hiding videos > 180s).
   - Optional YouTube Analytics enrichment (`fetch_youtube_video_analytics`): fetches `views`, `estimatedMinutesWatched`, `averageViewDuration`, `averageViewPercentage`, `likes`, `comments`, `shares` when granted, degrading gracefully (`available: false`) without affecting clip submission, OCV, or public YouTube Data API metric sync.
2. **Backend Routes (`backend/routers/social.py` & `backend/server.py`):**
   - Authenticated: `POST /api/social/youtube/oauth/start`, `GET /api/social/youtube/videos`, `GET /api/social/youtube/analytics/{video_id}`.
   - Public callback router (`social_oauth_callback_router`): `GET /api/social/youtube/oauth/callback` (strict CSRF `state` + allowlist validation, open-redirect-safe redirect to `FRONTEND_APP_URL` / `PRODUCTION_FRONTEND_ORIGIN`).
   - Legacy bio-code verification endpoints remain fully operational as fallback.
3. **Frontend Experience:**
   - `frontend/src/components/social/ConnectYouTubeModal.jsx`: Clipster-style Google OAuth permission explanation modal with manual bio-code fallback link.
   - `frontend/src/pages/SocialVerification.jsx`: Google OAuth as primary connect CTA, `OAUTH CONNECTED` / `RECONNECT REQUIRED` / `Upgrade to OAuth` controls, and OAuth callback banner handling.
   - `frontend/src/components/campaigns/SubmitClipModal.jsx`: Optional recent uploads picker for OAuth-connected channels alongside the existing URL input.
4. **Tests:** `tests/test_youtube_oauth.py` (5 end-to-end mocked tests) + full 13-file backend regression suite + frontend production build (`craco build`).

### Phase 3 — `feature/instagram-oauth` (Migrated to Meta Instagram API with Unified Login — Uncommitted)

1. **Official Meta Unified Login Architecture (`backend/services/instagram_oauth.py`):**
   - Replaced standalone Instagram Login (`instagram.com/oauth/authorize`, `graph.instagram.com`, `instagram_business_*`, `/me/media`) in place with **Instagram API with Unified Login**:
     - Authorization dialog: `https://www.facebook.com/dialog/oauth` (`client_id`, `config_id`, `redirect_uri`, `response_type=code`, `override_default_response_type=true`, `state`).
     - Token exchange: `GET https://graph.facebook.com/{version}/oauth/access_token` (default `v27.0`, configurable via `INSTAGRAM_GRAPH_API_VERSION`), followed by `GET /debug_token` verification (`app_id`, `is_valid`, `type`, `expires_at`, `scopes`, `granular_scopes`).
     - Multi-tenant asset discovery per editor: `GET /me?fields=id,name,client_business_id` → paginated `GET /me/assigned_instagram_accounts` (fallback to `granular_scopes.target_ids`, then `GET /me/accounts` `instagram_business_account`) → `GET /{ig-user-id}` profile fetch (`IG_USER_PROFILE_FIELDS`, intentionally omitting `account_type` which `IGUser` rejects with error `#100`).
     - Permissions configured inside the Meta Dashboard `config_id`: `instagram_basic` and `instagram_manage_insights`.
   - Business Integration System User Access Token (SUAT) lifecycle (`backend/services/social_token_lifecycle.py`): non-expiring SUATs (`expires_at=0` / `token_expires_at=None`) remain `active` with `reauth_required=False` and are skipped by proactive refresh; expiring tokens continue to refresh via `fb_exchange_token`.
   - Shared-SUAT-safe disconnection (`disconnect_instagram_account`): revokes `DELETE /me/permissions` only when no sibling active Instagram account owned by the user shares the same `system_user_id`; local token wipe always succeeds.
   - Meta HMAC-SHA256 `signed_request` webhooks (`POST /api/social/instagram/webhooks/deauthorize` and `POST /api/social/instagram/webhooks/data-deletion`) match `account_id`, `ig_user_id`, `ig_legacy_id`, `system_user_id`, `client_business_id`, or `app_scoped_id`.
2. **Paginated Reel Discovery, Ownership Verification & Structured Analytics (`backend/services/instagram_oauth.py`, `backend/services/instagram_submission.py`, `backend/routers/social.py`):**
   - `GET /api/social/instagram/reels?limit=25&after=<cursor>`: cursor-paginates `GET /{ig-account-id}/media`, filtering `media_product_type == "REELS"` and validating `owner.id == ig_account_id` when present.
   - Clearly separates **media fields** (`like_count`, `comments_count`), **media insights** (`views`, `reach`, `shares`, `saved` via `GET /{media-id}/insights`), and **account insights** (`GET /api/social/instagram/account-insights` → `GET /{ig-account-id}/insights` with `views`, `reach`, `follower_count`, `metric_type=total_value`). Unavailable metrics remain `None` (never fabricated `0`).
   - Partial metric fallback: batched `code=100` insights rejections probe each metric individually.
   - `POST /api/clips` verifies ownership via `owner.id` / paginated `/{ig-account-id}/media` scan (never trusting URL parsing alone), handles stale `media_id` hints safely, rejects foreign owners even with a `media_id` hint, and respects campaign `allowed_platforms`.
3. **OCV Scoring & Non-Destructive Historical Snapshots (`backend/services/instagram_submission.py`, `backend/services/campaign_metrics.py`):**
   - Reuses canonical `calculate_ocv_metrics` without changing existing OCV weights: passes verified `shares` when available (using `0` only for arithmetic when unavailable); YouTube remains unchanged (`shares=0`).
   - Participation aggregate snapshot (`_sync_editor_participation_snapshot`) includes verified clip `shares` when present.
   - Preserves historical snapshots across initial submission, scheduled sync, and manual sync in both `clips.yt_meta.metric_history` (append-only, bounded to 200) and `public.clip_metric_snapshots` (nullable metric columns).
   - `graph_get` retries transient `429`/`5xx`/Meta `1`/`2` errors with exponential backoff honoring `Retry-After` (capped at `1s`), never retrying `code=100`/`190`.
4. **Additive Database Migration (NOT auto-executed):**
   - `backend/migrations/p6_instagram_unified_login_and_analytics.sql`: creates `public.clip_metric_snapshots` (RLS, `service_role`-only) and partial expression index `idx_social_accounts_ig_system_user`.
5. **Frontend Updates:**
   - `ConnectInstagramModal.jsx`: updated for Meta Unified Login (`instagram_basic`, `instagram_manage_insights`, no Facebook Page required).
   - `SocialVerification.jsx`: handles multi-account callback banner (`?instagram=connected&count=N`) and SUAT account display fields.
   - `SubmitClipModal.jsx`: adds cursor-paginated **"Load more Reels"** button using `next_cursor`.
   - `api.js`: adds `after` cursor support to `getConnectedInstagramReels` and adds `getInstagramAccountInsights`.
6. **Required Backend Environment Variables (never exposed to frontend):**
   - `SOCIAL_TOKEN_ENCRYPTION_KEY`
   - `INSTAGRAM_APP_ID`
   - `INSTAGRAM_APP_SECRET`
   - `INSTAGRAM_CONFIG_ID`
   - `INSTAGRAM_REDIRECT_URI`
   - `INSTAGRAM_GRAPH_API_VERSION` *(optional; defaults to `v27.0`)*
7. **Mocked Automated Test & Build Results (`feature/instagram-oauth` — NO live Meta calls):**
   - `tests/test_instagram_oauth.py`: **11 passed, 0 failed** (verified in full suite run after fixing test fixture `description` / `mp` / optional `allowed_platforms` assertion; `test_campaign_allowed_platforms_and_join_rules` passed standalone in `4.50s`).
   - Full 13-file isolated backend regression suite: **282 total** (281/282 passed in standalone run; 1 test fixture fix verified passing immediately afterward).
   - Frontend production build (`npm run build` / `craco build`, run standalone): **succeeded** (`350.29 kB` gzipped JS, `17.66 kB` gzipped CSS; zero new ESLint warnings).
8. **Remaining Meta-Dependent Work (for Dashboard setup tomorrow):**
   - Create Meta **Facebook Login for Business / Instagram Unified Login** configuration (`config_id`) with `instagram_basic` and `instagram_manage_insights`, register OAuth Redirect URI and Deauthorize/Data Deletion callback URLs, populate the 4 `INSTAGRAM_*` backend env vars, add Instagram Tester accounts, and run live end-to-end OAuth + Reel insights verification.
