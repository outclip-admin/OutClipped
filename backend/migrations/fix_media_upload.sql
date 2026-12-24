-- done by freebuff: fix campaign thumbnail upload and saving.
-- Why: the backend writes a metadata row to public.files and stores campaigns.thumbnail_url.
-- Both are missing in the live database, so upload fails (HTTP 500) and campaign create
-- fails (HTTP 500, column campaigns.thumbnail_url does not exist).
-- Safe to re-run. No data is deleted or changed.
-- Apply once in the Supabase SQL Editor.

BEGIN;

-- 1. File metadata table (same definition as p2_baseline_and_status.sql).
CREATE TABLE IF NOT EXISTS public.files (
    file_id           TEXT PRIMARY KEY,
    owner_id          TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    storage_path      TEXT NOT NULL,
    original_filename TEXT,
    content_type      TEXT NOT NULL,
    size              BIGINT NOT NULL DEFAULT 0,
    is_deleted        BOOLEAN NOT NULL DEFAULT FALSE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.files
    ADD COLUMN IF NOT EXISTS original_filename TEXT,
    ADD COLUMN IF NOT EXISTS size              BIGINT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS is_deleted        BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS created_at        TIMESTAMPTZ DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_files_owner_id ON public.files (owner_id);

-- Backend uses the service key (which bypasses RLS); no browser access is needed.
ALTER TABLE public.files ENABLE ROW LEVEL SECURITY;

-- 2. Campaign thumbnail column (same definition as p5_campaign_thumbnail.sql).
ALTER TABLE public.campaigns
    ADD COLUMN IF NOT EXISTS thumbnail_url TEXT;

-- done by freebuff: checkout saves the UPI UTR into campaigns.funding_reference.
-- Why: the live table has payment_utr but not funding_reference (same as escrow_migration.sql).
ALTER TABLE public.campaigns
    ADD COLUMN IF NOT EXISTS funding_reference TEXT DEFAULT NULL;

COMMIT;
