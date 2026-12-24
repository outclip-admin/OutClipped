# OutClipped — Unified Social OAuth System Progress (`SOCIAL_OAUTH_PROGRESS.md`)

**Branch Hierarchy:**
- Baseline: `integration/phases-1-to-4` (`2e6746f`)
- Parent Infrastructure Branch: `feature/social-oauth` (**Phase 1 — Committed & pushed at `cd672ed`**)
  - Child Branch 1: `feature/youtube-oauth` (**Phase 2 — Implemented locally, awaiting review**)
  - Child Branch 2: `feature/instagram-oauth` (Phase 3 — Instagram Login OAuth, Reels Picker & Insights)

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

### Phase 3 — `feature/instagram-oauth` (Branched from `feature/social-oauth`)
1. Instagram API with Instagram Login authorization start (`POST /api/social/instagram/oauth/start`) and callback (`GET /api/social/instagram/oauth/callback`: short-lived code exchange -> 60-day `ig_exchange_token` -> `/me` Creator/Business check -> `connect_social_account`).
2. Instagram proactive 60-day token refresh callback (`GET https://graph.instagram.com/refresh_access_token`) plugged into `refresh_social_account_with_handler`, plus Meta `signed_request` deauthorize & data-deletion webhooks.
3. Recent Reels picker (`GET /api/social/instagram/reels`), multi-platform campaign join & Reel submission ownership/insights verification (`/{ig-media-id}/insights?metric=views,likes,comments,shares,saved,reach`), and background metric sync extension.
4. Clipster-style frontend `ConnectInstagramModal` and recent Reels submission picker.
