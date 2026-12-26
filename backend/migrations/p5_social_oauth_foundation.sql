-- ============================================================================
-- OutClipped Phase 5 (Social OAuth Foundation) — Shared Database Migration
--
-- *** NOT EXECUTED AUTOMATICALLY. Review, then run in Supabase SQL Editor. ***
-- Prerequisite: backend/migrations/add_social_accounts.sql
-- Idempotent: safe to run more than once (ADD COLUMN IF NOT EXISTS / DO blocks).
--
-- Purpose:
--   1. Extends public.social_accounts to support Fernet-encrypted OAuth access
--      and refresh tokens, expiration/refresh timestamps, token lifecycle
--      status, granted scopes, account type, and platform-specific metadata
--      while preserving 100% compatibility with existing bio-verified YouTube
--      records, global (platform, account_id) ownership uniqueness, and
--      historical attribution on soft-disconnect.
--   2. Extends public.social_verifications to support single-use, time-bounded
--      OAuth 2.0 CSRF state nonces and optional encrypted PKCE metadata
--      without introducing additional tables.
--   3. Re-asserts Row Level Security and service_role-only table privileges.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Extend public.social_accounts (additive, preserves existing YouTube rows)
-- ----------------------------------------------------------------------------
ALTER TABLE public.social_accounts
    ADD COLUMN IF NOT EXISTS encrypted_access_token  TEXT,
    ADD COLUMN IF NOT EXISTS encrypted_refresh_token TEXT,
    ADD COLUMN IF NOT EXISTS token_expires_at        TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS token_refreshed_at      TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS token_status            TEXT NOT NULL DEFAULT 'none',
    ADD COLUMN IF NOT EXISTS scopes                  JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS account_type            TEXT,
    ADD COLUMN IF NOT EXISTS account_metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS auth_method             TEXT NOT NULL DEFAULT 'bio_code',
    ADD COLUMN IF NOT EXISTS disconnected_at         TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Canonical token_status check constraint:
--   'none'    : legacy bio-verified account (no OAuth token stored)
--   'active'  : valid OAuth credentials present
--   'expired' : access token expired and requires refresh or user re-consent
--   'revoked' : disconnected by user or revoked by provider (tokens wiped)
--   'error'   : token validation/refresh encountered an error requiring check
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'social_accounts_token_status_check'
          AND conrelid = 'public.social_accounts'::regclass
    ) THEN
        ALTER TABLE public.social_accounts
            ADD CONSTRAINT social_accounts_token_status_check
            CHECK (token_status IN ('none', 'active', 'expired', 'revoked', 'error'));
    END IF;
END $$;

-- Canonical auth_method check constraint:
--   'bio_code' : existing YouTube channel bio/description verification
--   'oauth'    : OAuth 2.0 connection (Google / YouTube or Instagram Login)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'social_accounts_auth_method_check'
          AND conrelid = 'public.social_accounts'::regclass
    ) THEN
        ALTER TABLE public.social_accounts
            ADD CONSTRAINT social_accounts_auth_method_check
            CHECK (auth_method IN ('bio_code', 'oauth'));
    END IF;
END $$;

-- Preserve 1-to-1 global ownership constraint from add_social_accounts.sql
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'social_accounts_platform_account_id_key'
          AND conrelid = 'public.social_accounts'::regclass
    ) THEN
        ALTER TABLE public.social_accounts
            ADD CONSTRAINT social_accounts_platform_account_id_key
            UNIQUE (platform, account_id);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_social_accounts_user_platform_verified
    ON public.social_accounts (user_id, platform, verified);

CREATE INDEX IF NOT EXISTS idx_social_accounts_token_refresh
    ON public.social_accounts (platform, token_status, token_expires_at)
    WHERE verified IS TRUE AND token_status = 'active';

-- ----------------------------------------------------------------------------
-- 2. Extend public.social_verifications for single-use OAuth CSRF state nonces
-- ----------------------------------------------------------------------------
ALTER TABLE public.social_verifications
    ADD COLUMN IF NOT EXISTS expires_at  TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS consumed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS metadata    JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_social_verifications_user_platform_status
    ON public.social_verifications (user_id, platform, status);

-- ----------------------------------------------------------------------------
-- 3. Row Level Security & Privilege Lockdown (backend service_role only)
-- ----------------------------------------------------------------------------
ALTER TABLE public.social_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_verifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.social_accounts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.social_verifications FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.social_accounts TO service_role;
GRANT ALL ON TABLE public.social_verifications TO service_role;

COMMIT;
