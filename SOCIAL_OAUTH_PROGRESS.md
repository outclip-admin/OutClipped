# OutClipped — Unified Social OAuth System Progress (`SOCIAL_OAUTH_PROGRESS.md`)

**Branch Hierarchy:**
- Baseline: `integration/phases-1-to-4` (`2e6746f`)
- Parent Infrastructure Branch: `feature/social-oauth` (`cd672ed` — **Phase 1 completed & pushed**)
  - Child Branch 1: `feature/youtube-oauth` (`9e529ba` — **Phase 2 completed & pushed**, isolated from Instagram branch)
  - Child Branch 2: `feature/instagram-oauth` (based on `cd672ed` — **Phase 3 implemented & verified locally**)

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
- **Phase 3 (`feature/instagram-oauth`):** `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `INSTAGRAM_REDIRECT_URI`.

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

### Phase 2 — `feature/youtube-oauth` (Branched from `feature/social-oauth`)
1. Google OAuth 2.0 authorization start (`POST /api/social/youtube/oauth/start` using `create_oauth_state_record` + PKCE) and callback (`GET /api/social/youtube/oauth/callback` using `consume_oauth_state_record` + `connect_social_account`).
2. Google refresh callback (`POST https://oauth2.googleapis.com/token` with `grant_type=refresh_token`) plugged into `refresh_social_account_with_handler`.
3. Authorized YouTube channel & Shorts listing + YouTube Analytics API integration.
4. Frontend "Connect YouTube" OAuth modal UX and clean deprecation/migration path from legacy bio-code verification.

### Phase 3 — `feature/instagram-oauth` (Implemented & Verified Locally)

1. **Official Instagram API with Instagram Login (`backend/services/instagram_oauth.py`):**
   - `POST /api/social/instagram/oauth/start` (authenticated): generates single-use CSRF `state` via Phase 1 `create_oauth_state_record`, validates `return_path` / frontend origin against allowed CORS origins, and returns `https://www.instagram.com/oauth/authorize` URL with `instagram_business_basic` and `instagram_business_manage_insights`.
   - `GET /api/social/instagram/oauth/callback` (public callback router): strips trailing `#_`, verifies & consumes single-use `state`, exchanges code at `api.instagram.com/oauth/access_token`, upgrades to 60-day long-lived token at `graph.instagram.com/access_token`, verifies `CREATOR`/`BUSINESS` account type via `/me`, persists Fernet-encrypted token via Phase 1 `connect_social_account` (rejecting personal accounts & cross-user conflicts), and redirects cleanly to `/app/social-verification?instagram=connected|error`.
   - Proactive 60-day refresh (`graph.instagram.com/refresh_access_token`) hooked into `run_scheduled_metric_sync` via `proactively_refresh_expiring_instagram_tokens()`.
   - Meta HMAC-SHA256 `signed_request` webhooks (`POST /api/social/instagram/webhooks/deauthorize` and `POST /api/social/instagram/webhooks/data-deletion` on `social_oauth_callback_router`): verify signature with `INSTAGRAM_APP_SECRET`, disconnect matching accounts, and wipe encrypted tokens.
2. **Reels Picker, Optional Insights & Multi-Platform Submission (`backend/services/instagram_submission.py`, `backend/routers/social.py`, `backend/routers/campaigns_crud.py`, `backend/routers/clips.py`):**
   - `GET /api/social/instagram/reels` and `GET /api/social/instagram/insights/{media_id}` (authenticated). Insights are strictly optional/non-blocking (empty `{"data": []}` returns `views=0`).
   - Campaign `allowed_platforms` preserved for backward compatibility: legacy campaigns without `allowed_platforms` remain `["YOUTUBE_SHORTS"]`; new/updated campaigns can explicitly enable `INSTAGRAM_REELS` alone or alongside `YOUTUBE_SHORTS`.
   - `POST /api/campaigns/{campaign_id}/join` accepts `instagram_account` when `INSTAGRAM_REELS` is allowed; `POST /api/clips` validates ownership via the editor's Graph API token, enforces `media_product_type == "REELS"`, rejects client-supplied metrics, computes canonical OCV with `shares = 0` (storing Instagram `shares`, `saved`, `reach` in `clips.yt_meta`), and persists atomically via `submit_clip_atomic`.
3. **Multi-Platform Metric Sync (`backend/services/campaign_metrics.py`, `backend/jobs/sync_metrics.py`):**
   - Partitions `ig_stale` vs `yt_stale` clips so Instagram sync works independently of `YOUTUBE_API_KEY`.
   - Preserves existing non-zero `views` when `/insights` returns empty, never deletes/zeroes clips on token expiry (`code=190`) or rate limits (`429`), and soft-deletes only when a healthy token confirms media deletion (`code=100`).
4. **Frontend UI (`ConnectInstagramModal.jsx`, `SocialVerification.jsx`, `CreateCampaign.jsx`, `CampaignHeroCard.jsx`, `CampaignJoinModals.jsx`, `CampaignDetail.jsx`, `SubmitClipModal.jsx`, `SubmissionClipCards.jsx`, `CampaignSubmissions.jsx`, `api.js`):**
   - Clipster-style permission modal with Creator/Business account switching instructions, active Instagram connection card with expiring-avatar fallback and reconnect/disconnect controls, campaign `allowed_platforms` toggle, multi-platform join modal and leaderboard icon chips, and Instagram Reels picker in `SubmitClipModal`.
5. **No New Database Migrations Needed:** Reuses Phase 1 `p5_social_oauth_foundation.sql` columns on `public.social_accounts` and `public.social_verifications`, existing `campaigns.allowed_platforms`, `participations.yt_channel`, and `submit_clip_atomic`.
6. **Required Backend Environment Variables (Never exposed to frontend):** `SOCIAL_TOKEN_ENCRYPTION_KEY`, `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `INSTAGRAM_REDIRECT_URI`.
7. **Verification Results (`feature/instagram-oauth`):**
   - `tests/test_instagram_oauth.py`: **12 passed, 0 failed** (fixed local `FRONTEND_APP_URL` test isolation and seeded `st["by_id"]["m_big"]` for `media_id` hint test).
   - Full 13-file isolated backend regression suite (run standalone): **283 passed, 0 failed** (`68.57s`).
   - Frontend production build (`npm run build` / `craco build`, run standalone): **succeeded** (`350.03 kB` gzipped JS, `17.66 kB` gzipped CSS; zero new ESLint warnings).
   - Secret scan clean; `backend/.env` confirmed gitignored.
