-- ============================================================================
-- done by freebuff — creates the social verification tables that backend/schema.sql
-- declares but that were never applied to the live Supabase project.
--
-- Symptom it fixes: "Channel verification service is temporarily unavailable."
-- when an editor clicks Start Verification, because PostgREST returns
-- PGRST205 ("Could not find the table 'public.social_accounts'").
--
-- *** NOT EXECUTED AUTOMATICALLY. Run it once in the Supabase SQL Editor. ***
-- Idempotent: safe to run more than once.
-- ============================================================================

BEGIN;

-- Verified YouTube channels owned by a user (authoritative source).
CREATE TABLE IF NOT EXISTS public.social_accounts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    account_id TEXT NOT NULL,
    account_name TEXT NOT NULL,
    account_handle TEXT NOT NULL,
    avatar_url TEXT,
    verified BOOLEAN NOT NULL DEFAULT TRUE,
    verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Re-adding on an existing table must not fail.
ALTER TABLE public.social_accounts
    ADD COLUMN IF NOT EXISTS account_name TEXT,
    ADD COLUMN IF NOT EXISTS account_handle TEXT,
    ADD COLUMN IF NOT EXISTS avatar_url TEXT,
    ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- One YouTube channel belongs to one account only ("already registered" check).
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

-- Verification attempts / pending codes (declared in schema.sql, referenced by indexes).
CREATE TABLE IF NOT EXISTS public.social_verifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    verification_code TEXT NOT NULL,
    channel_url TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes from backend/migrations/add_performance_indexes.sql.
CREATE INDEX IF NOT EXISTS idx_social_accounts_user ON public.social_accounts (user_id);
CREATE INDEX IF NOT EXISTS idx_social_verifications_code ON public.social_verifications (verification_code);

-- Backend talks to Supabase with SUPABASE_SERVICE_KEY only; block browser roles.
ALTER TABLE public.social_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.social_accounts FROM anon, authenticated;
REVOKE ALL ON TABLE public.social_verifications FROM anon, authenticated;

COMMIT;
