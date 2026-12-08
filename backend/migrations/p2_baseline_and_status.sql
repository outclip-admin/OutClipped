-- ============================================================================
-- OutClipped Phase 2 — Non-Payment Database Baseline & Campaign Status Migration
--
-- *** NOT EXECUTED AUTOMATICALLY. Review, then apply in Supabase SQL Editor. ***
--
-- Scope (strictly non-payment domain objects):
--   1. Canonical idempotent DDL (CREATE TABLE IF NOT EXISTS + ADD COLUMN IF NOT EXISTS)
--      for core non-payment tables: users, sessions, campaigns, participations,
--      clips, creator_applications, and files.
--   2. Backfills legacy campaign status literals and shadow statuses stored in
--      campaigns.escrow_order_id (when status = 'DRAFT').
--   3. Expands campaigns_status_check to the canonical status set:
--      ('DRAFT', 'PENDING_APPROVAL', 'AWAITING_FUNDING', 'ACTIVE', 'PAUSED',
--       'PENDING_REVIEW', 'COMPLETED', 'CANCELLED', 'REJECTED').
--
-- No payment, Razorpay, wallet, withdrawal, payout, transaction, or settlement
-- table or column is created or altered here.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. public.users (non-payment baseline columns)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
    user_id              TEXT PRIMARY KEY,
    email                TEXT NOT NULL UNIQUE,
    name                 TEXT,
    display_name         TEXT,
    username             TEXT UNIQUE,
    avatar_url           TEXT,
    role                 TEXT NOT NULL DEFAULT 'EDITOR',
    bio                  TEXT NOT NULL DEFAULT '',
    lifetime_points      NUMERIC NOT NULL DEFAULT 0,
    total_ocv            NUMERIC NOT NULL DEFAULT 0,
    active_platforms     JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_earnings_public   BOOLEAN NOT NULL DEFAULT FALSE,
    featured_clips       JSONB NOT NULL DEFAULT '[]'::jsonb,
    socials              JSONB NOT NULL DEFAULT '{}'::jsonb,
    yt_verification_code TEXT,
    verified_yt_channels JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS name                 TEXT,
    ADD COLUMN IF NOT EXISTS display_name         TEXT,
    ADD COLUMN IF NOT EXISTS username             TEXT,
    ADD COLUMN IF NOT EXISTS avatar_url           TEXT,
    ADD COLUMN IF NOT EXISTS role                 TEXT DEFAULT 'EDITOR',
    ADD COLUMN IF NOT EXISTS bio                  TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS lifetime_points      NUMERIC DEFAULT 0,
    ADD COLUMN IF NOT EXISTS total_ocv            NUMERIC DEFAULT 0,
    ADD COLUMN IF NOT EXISTS active_platforms     JSONB DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS is_earnings_public   BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS featured_clips       JSONB DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS socials              JSONB DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS yt_verification_code TEXT,
    ADD COLUMN IF NOT EXISTS verified_yt_channels JSONB DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS created_at           TIMESTAMPTZ DEFAULT NOW();

-- ----------------------------------------------------------------------------
-- 2. public.sessions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sessions (
    session_token TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    expires_at    TIMESTAMPTZ NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.sessions
    ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON public.sessions (user_id);

-- ----------------------------------------------------------------------------
-- 3. public.campaigns (non-payment baseline columns)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.campaigns (
    campaign_id             TEXT PRIMARY KEY,
    creator_id              TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    title                   TEXT NOT NULL,
    content_type            TEXT NOT NULL,
    description             TEXT NOT NULL DEFAULT '',
    clip_guidelines         TEXT NOT NULL DEFAULT '',
    brief                   JSONB,
    assets                  JSONB,
    cover_url               TEXT,
    bounty_pool             NUMERIC NOT NULL DEFAULT 0,
    platform_fee_percent    NUMERIC NOT NULL DEFAULT 15.0,
    platform_fee_amount     NUMERIC NOT NULL DEFAULT 0,
    net_pool                NUMERIC NOT NULL DEFAULT 0,
    target_ocv              NUMERIC,
    ocv_target              NUMERIC,
    total_points            NUMERIC NOT NULL DEFAULT 0,
    max_clips_per_editor    INTEGER NOT NULL DEFAULT 10,
    editor_pool_pct         NUMERIC NOT NULL DEFAULT 60.0,
    performance_pool_pct    NUMERIC NOT NULL DEFAULT 30.0,
    bonus_pool_pct          NUMERIC NOT NULL DEFAULT 10.0,
    min_duration_days       INTEGER NOT NULL DEFAULT 7,
    early_close_penalty_pct NUMERIC NOT NULL DEFAULT 20.0,
    source_video_urls       JSONB NOT NULL DEFAULT '[]'::jsonb,
    allowed_platforms       JSONB NOT NULL DEFAULT '["YOUTUBE_SHORTS"]'::jsonb,
    start_date              TIMESTAMPTZ,
    end_date                TIMESTAMPTZ,
    published_at            TIMESTAMPTZ,
    completed_at            TIMESTAMPTZ,
    status                  TEXT NOT NULL DEFAULT 'DRAFT',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.campaigns
    ADD COLUMN IF NOT EXISTS clip_guidelines         TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS brief                   JSONB,
    ADD COLUMN IF NOT EXISTS assets                  JSONB,
    ADD COLUMN IF NOT EXISTS cover_url               TEXT,
    ADD COLUMN IF NOT EXISTS target_ocv              NUMERIC,
    ADD COLUMN IF NOT EXISTS ocv_target              NUMERIC,
    ADD COLUMN IF NOT EXISTS total_points            NUMERIC DEFAULT 0,
    ADD COLUMN IF NOT EXISTS max_clips_per_editor    INTEGER DEFAULT 10,
    ADD COLUMN IF NOT EXISTS editor_pool_pct         NUMERIC DEFAULT 60.0,
    ADD COLUMN IF NOT EXISTS performance_pool_pct    NUMERIC DEFAULT 30.0,
    ADD COLUMN IF NOT EXISTS bonus_pool_pct          NUMERIC DEFAULT 10.0,
    ADD COLUMN IF NOT EXISTS min_duration_days       INTEGER DEFAULT 7,
    ADD COLUMN IF NOT EXISTS early_close_penalty_pct NUMERIC DEFAULT 20.0,
    ADD COLUMN IF NOT EXISTS source_video_urls       JSONB DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS allowed_platforms       JSONB DEFAULT '["YOUTUBE_SHORTS"]'::jsonb,
    ADD COLUMN IF NOT EXISTS start_date              TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS end_date                TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS published_at            TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS completed_at            TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS created_at              TIMESTAMPTZ DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_campaigns_creator_id ON public.campaigns (creator_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON public.campaigns (status);

-- ----------------------------------------------------------------------------
-- 4. public.participations (non-payment baseline columns)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.participations (
    participation_id      TEXT PRIMARY KEY,
    campaign_id           TEXT NOT NULL REFERENCES public.campaigns(campaign_id) ON DELETE CASCADE,
    editor_id             TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    yt_channel            JSONB,
    yt_channel_id         TEXT,
    yt_channel_name       TEXT,
    clip_url              TEXT,
    views                 BIGINT NOT NULL DEFAULT 0,
    likes                 BIGINT NOT NULL DEFAULT 0,
    comments              BIGINT NOT NULL DEFAULT 0,
    engagement_rate       NUMERIC NOT NULL DEFAULT 0.0,
    engagement_multiplier NUMERIC NOT NULL DEFAULT 1.00,
    ocv_earned            NUMERIC NOT NULL DEFAULT 0.0,
    projected_payout_inr  NUMERIC NOT NULL DEFAULT 0.0,
    total_points          NUMERIC NOT NULL DEFAULT 0.0,
    rank                  INTEGER,
    reward_share_pct      NUMERIC,
    rejection_reason      TEXT,
    joined_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_synced_at        TIMESTAMPTZ
);

ALTER TABLE public.participations
    ADD COLUMN IF NOT EXISTS yt_channel            JSONB,
    ADD COLUMN IF NOT EXISTS yt_channel_id         TEXT,
    ADD COLUMN IF NOT EXISTS yt_channel_name       TEXT,
    ADD COLUMN IF NOT EXISTS clip_url              TEXT,
    ADD COLUMN IF NOT EXISTS views                 BIGINT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS likes                 BIGINT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS comments              BIGINT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS engagement_rate       NUMERIC DEFAULT 0.0,
    ADD COLUMN IF NOT EXISTS engagement_multiplier NUMERIC DEFAULT 1.00,
    ADD COLUMN IF NOT EXISTS ocv_earned            NUMERIC DEFAULT 0.0,
    ADD COLUMN IF NOT EXISTS projected_payout_inr  NUMERIC DEFAULT 0.0,
    ADD COLUMN IF NOT EXISTS total_points          NUMERIC DEFAULT 0.0,
    ADD COLUMN IF NOT EXISTS rank                  INTEGER,
    ADD COLUMN IF NOT EXISTS reward_share_pct      NUMERIC,
    ADD COLUMN IF NOT EXISTS rejection_reason      TEXT,
    ADD COLUMN IF NOT EXISTS joined_at             TIMESTAMPTZ DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS last_synced_at        TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_participations_campaign_editor ON public.participations (campaign_id, editor_id);
CREATE INDEX IF NOT EXISTS idx_participations_editor_id ON public.participations (editor_id);

-- ----------------------------------------------------------------------------
-- 5. public.clips
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clips (
    clip_id               TEXT PRIMARY KEY,
    campaign_id           TEXT NOT NULL REFERENCES public.campaigns(campaign_id) ON DELETE CASCADE,
    editor_id             TEXT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    platform              TEXT NOT NULL DEFAULT 'YOUTUBE_SHORTS',
    clip_url              TEXT NOT NULL,
    video_id              TEXT,
    channel_id            TEXT,
    channel_name          TEXT,
    title                 TEXT,
    views                 BIGINT NOT NULL DEFAULT 0,
    likes                 BIGINT NOT NULL DEFAULT 0,
    comments              BIGINT NOT NULL DEFAULT 0,
    retention_pct         NUMERIC NOT NULL DEFAULT 0.0,
    engagement_pct        NUMERIC NOT NULL DEFAULT 0.0,
    points                NUMERIC NOT NULL DEFAULT 0.0,
    retention_mult        NUMERIC NOT NULL DEFAULT 1.0,
    engagement_mult       NUMERIC NOT NULL DEFAULT 1.0,
    hit_mult              NUMERIC NOT NULL DEFAULT 1.0,
    ocv                   NUMERIC DEFAULT 0.0,
    ocv_formula_version   INTEGER DEFAULT 1,
    analytics_screen_path TEXT,
    analytics_verified    BOOLEAN NOT NULL DEFAULT FALSE,
    yt_meta               JSONB,
    status                TEXT NOT NULL DEFAULT 'APPROVED',
    is_deleted            BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at            TIMESTAMPTZ,
    published_at          TIMESTAMPTZ,
    submitted_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_synced_at        TIMESTAMPTZ
);

ALTER TABLE public.clips
    ADD COLUMN IF NOT EXISTS video_id              TEXT,
    ADD COLUMN IF NOT EXISTS channel_id            TEXT,
    ADD COLUMN IF NOT EXISTS channel_name          TEXT,
    ADD COLUMN IF NOT EXISTS title                 TEXT,
    ADD COLUMN IF NOT EXISTS views                 BIGINT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS likes                 BIGINT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS comments              BIGINT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS retention_pct         NUMERIC DEFAULT 0.0,
    ADD COLUMN IF NOT EXISTS engagement_pct        NUMERIC DEFAULT 0.0,
    ADD COLUMN IF NOT EXISTS points                NUMERIC DEFAULT 0.0,
    ADD COLUMN IF NOT EXISTS retention_mult        NUMERIC DEFAULT 1.0,
    ADD COLUMN IF NOT EXISTS engagement_mult       NUMERIC DEFAULT 1.0,
    ADD COLUMN IF NOT EXISTS hit_mult              NUMERIC DEFAULT 1.0,
    ADD COLUMN IF NOT EXISTS ocv                   NUMERIC DEFAULT 0.0,
    ADD COLUMN IF NOT EXISTS ocv_formula_version   INTEGER DEFAULT 1,
    ADD COLUMN IF NOT EXISTS analytics_screen_path TEXT,
    ADD COLUMN IF NOT EXISTS analytics_verified    BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS yt_meta               JSONB,
    ADD COLUMN IF NOT EXISTS status                TEXT DEFAULT 'APPROVED',
    ADD COLUMN IF NOT EXISTS is_deleted            BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS deleted_at            TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS published_at          TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS submitted_at          TIMESTAMPTZ DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS last_synced_at        TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_clips_campaign_id ON public.clips (campaign_id);
CREATE INDEX IF NOT EXISTS idx_clips_editor_id ON public.clips (editor_id);

-- ----------------------------------------------------------------------------
-- 6. public.creator_applications
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.creator_applications (
    application_id     TEXT PRIMARY KEY,
    name               TEXT NOT NULL,
    email              TEXT NOT NULL,
    youtube            TEXT,
    instagram          TEXT,
    tiktok             TEXT,
    twitter            TEXT,
    linkedin           TEXT,
    website            TEXT,
    content_type       TEXT NOT NULL,
    how_heard_about_us TEXT,
    status             TEXT NOT NULL DEFAULT 'PENDING',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.creator_applications
    ADD COLUMN IF NOT EXISTS youtube            TEXT,
    ADD COLUMN IF NOT EXISTS instagram          TEXT,
    ADD COLUMN IF NOT EXISTS tiktok             TEXT,
    ADD COLUMN IF NOT EXISTS twitter            TEXT,
    ADD COLUMN IF NOT EXISTS linkedin           TEXT,
    ADD COLUMN IF NOT EXISTS website            TEXT,
    ADD COLUMN IF NOT EXISTS how_heard_about_us TEXT,
    ADD COLUMN IF NOT EXISTS status             TEXT DEFAULT 'PENDING',
    ADD COLUMN IF NOT EXISTS created_at         TIMESTAMPTZ DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_creator_applications_email_status
    ON public.creator_applications (email, status);

-- ----------------------------------------------------------------------------
-- 7. public.files
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 8. Campaign Status Backfill & Canonical Check Constraint
-- ----------------------------------------------------------------------------
ALTER TABLE public.campaigns DROP CONSTRAINT IF EXISTS campaigns_status_check;

-- Backfill shadow statuses previously stored in escrow_order_id while status='DRAFT'
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'campaigns'
           AND column_name = 'escrow_order_id'
    ) THEN
        UPDATE public.campaigns
           SET status = escrow_order_id,
               escrow_order_id = NULL
         WHERE status = 'DRAFT'
           AND escrow_order_id IN (
               'PENDING_APPROVAL',
               'AWAITING_FUNDING',
               'ACTIVE',
               'PAUSED',
               'PENDING_REVIEW',
               'COMPLETED',
               'CANCELLED',
               'REJECTED'
           );
    END IF;
END $$;

-- Normalize legacy campaign status strings before applying the canonical check constraint
UPDATE public.campaigns
   SET status = upper(btrim(status))
 WHERE status IS NOT NULL
   AND status <> upper(btrim(status));

UPDATE public.campaigns
   SET status = 'AWAITING_FUNDING'
 WHERE status = 'PENDING_PAYMENT';

UPDATE public.campaigns
   SET status = 'ACTIVE'
 WHERE status IN ('OPEN', 'CLOSING_SOON', 'PUBLISHED', 'APPROVED');

UPDATE public.campaigns
   SET status = 'PENDING_REVIEW'
 WHERE status IN ('UNDER_REVIEW', 'IN_REVIEW', 'SETTLING');

ALTER TABLE public.campaigns
    ADD CONSTRAINT campaigns_status_check
    CHECK (status IN (
        'DRAFT',
        'PENDING_APPROVAL',
        'AWAITING_FUNDING',
        'ACTIVE',
        'PAUSED',
        'PENDING_REVIEW',
        'COMPLETED',
        'CANCELLED',
        'REJECTED'
    ));

COMMIT;
