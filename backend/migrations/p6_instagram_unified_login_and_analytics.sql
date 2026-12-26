-- ============================================================================
-- OutClipped Phase 6 — Instagram Unified Login & Historical Analytics Snapshots
--
-- *** NOT EXECUTED AUTOMATICALLY. Review, then run in Supabase SQL Editor. ***
-- Prerequisite: backend/migrations/p5_social_oauth_foundation.sql
-- Idempotent: safe to run more than once (CREATE TABLE/INDEX IF NOT EXISTS).
--
-- Purpose:
--   1. Creates public.clip_metric_snapshots for append-only historical clip
--      analytics (preserving prior snapshots across initial submission,
--      scheduled syncs, and manual syncs). Metric columns are nullable so
--      unavailable platform metrics are stored as NULL rather than fabricated 0.
--   2. Adds a partial expression index on public.social_accounts to look up
--      Instagram accounts sharing a Meta Business Integration System User ID
--      for safe disconnection and webhook revocation.
--   3. Locks down public.clip_metric_snapshots with RLS (service_role only).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Append-only historical clip metric snapshots
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clip_metric_snapshots (
    snapshot_id    TEXT PRIMARY KEY,
    clip_id        TEXT NOT NULL,
    campaign_id    TEXT NOT NULL,
    editor_id      TEXT NOT NULL,
    platform       TEXT NOT NULL,
    source         TEXT NOT NULL CHECK (source IN ('initial_submission', 'scheduled_sync', 'manual_sync')),
    views          INTEGER,
    likes          INTEGER,
    comments       INTEGER,
    shares         INTEGER,
    saved          INTEGER,
    reach          INTEGER,
    ocv            DOUBLE PRECISION NOT NULL DEFAULT 0,
    media_fields   JSONB NOT NULL DEFAULT '{}'::jsonb,
    media_insights JSONB NOT NULL DEFAULT '{}'::jsonb,
    captured_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clip_metric_snapshots_clip_captured
    ON public.clip_metric_snapshots (clip_id, captured_at DESC);

CREATE INDEX IF NOT EXISTS idx_clip_metric_snapshots_campaign_captured
    ON public.clip_metric_snapshots (campaign_id, captured_at DESC);

-- ----------------------------------------------------------------------------
-- 2. Partial index for Instagram Unified Login system_user_id lookups
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_social_accounts_ig_system_user
    ON public.social_accounts ((account_metadata->>'system_user_id'))
    WHERE platform = 'instagram';

-- ----------------------------------------------------------------------------
-- 3. Row Level Security & Privilege Lockdown (backend service_role only)
-- ----------------------------------------------------------------------------
ALTER TABLE public.clip_metric_snapshots ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.clip_metric_snapshots FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.clip_metric_snapshots TO service_role;

COMMIT;
