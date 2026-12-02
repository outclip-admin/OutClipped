-- ============================================================================
-- OutClipped Phase 1 (private beta) integrity migration.
--
-- *** NOT EXECUTED. Review, then run once in the Supabase SQL editor (staging first). ***
--
-- What it adds
--   1. Unique partial index: one ACTIVE clip per (campaign_id, video_id).
--   2. Unique index: one participation per (campaign_id, editor_id).
--   3. public.submit_clip_atomic(...): authoritative, race-free clip submission
--      (duplicate, daily limit, per-editor clip limit, remaining campaign OCV, counters).
--   4. public.job_leases + public.acquire_job_lease(...): cross-worker lease so only one
--      backend worker runs the metric sync at a time.
--   5. Row Level Security hardening: drops permissive USING (true) PUBLIC policies on
--      public.notifications and enables RLS (service_role-only access) on core domain tables.
--
-- Safe to re-run (IF NOT EXISTS / CREATE OR REPLACE). Aborts (without changes) if
-- existing data already violates a new unique index -- see PREFLIGHT below.
--
-- PREFLIGHT (read-only; both queries should return zero rows):
--   SELECT campaign_id, video_id, COUNT(*) FROM public.clips
--    WHERE video_id IS NOT NULL AND is_deleted IS NOT TRUE
--    GROUP BY 1, 2 HAVING COUNT(*) > 1;
--   SELECT campaign_id, editor_id, COUNT(*) FROM public.participations
--    GROUP BY 1, 2 HAVING COUNT(*) > 1;
--
-- No payment, wallet, payout, withdrawal or settlement object is touched.
-- ============================================================================

BEGIN;

-- 1 & 2. Integrity indexes -----------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.clips
     WHERE video_id IS NOT NULL AND is_deleted IS NOT TRUE
     GROUP BY campaign_id, video_id HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate active clips exist per (campaign_id, video_id). Resolve them (soft-delete extras) and re-run.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.participations
     GROUP BY campaign_id, editor_id HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate participations exist per (campaign_id, editor_id). Resolve them and re-run.';
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_clips_active_campaign_video
  ON public.clips (campaign_id, video_id)
  WHERE video_id IS NOT NULL AND is_deleted IS NOT TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_participations_campaign_editor
  ON public.participations (campaign_id, editor_id);

CREATE INDEX IF NOT EXISTS idx_clips_editor_submitted
  ON public.clips (editor_id, submitted_at);

-- 3. Atomic clip submission ----------------------------------------------------
-- Concurrency model: the campaign row is locked first, then the editor row (always in this
-- order, so concurrent submissions cannot deadlock). Everything below therefore runs
-- serialised per campaign AND per editor, across any number of backend workers:
--   * two requests can never both consume the same remaining OCV,
--   * two requests can never both pass the daily limit / duplicate check.
-- The function runs in one transaction: any error rolls back the clip AND the counters.
--
-- p_clip      : clip columns prepared by the backend from authoritative YouTube data
--               (ocv / points in p_clip are ignored and overwritten with the capped value).
-- p_raw_ocv   : uncapped OCV computed by the backend from authoritative YouTube metrics.
-- p_target_ocv: campaign OCV target (same derivation the backend uses everywhere).
--
-- Returns jsonb: {"ok": true, "clip": {...}, "raw_ocv": n, "capped_ocv": n}
--            or  {"ok": false, "code": "<REASON>", ...}
CREATE OR REPLACE FUNCTION public.submit_clip_atomic(
  p_campaign_id  text,
  p_editor_id    text,
  p_clip         jsonb,
  p_raw_ocv      numeric,
  p_target_ocv   numeric,
  p_daily_limit  integer DEFAULT 10
) RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  v_camp         public.campaigns%ROWTYPE;
  v_camp_json    jsonb;
  v_row          public.clips%ROWTYPE;
  v_payload      jsonb;
  v_video_id     text := p_clip->>'video_id';
  v_clip_url     text := p_clip->>'clip_url';
  v_day_start    timestamptz := date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  v_max_per_ed   integer;
  v_today        integer;
  v_editor_count integer;
  v_current_ocv  numeric;
  v_remaining    numeric;
  v_capped       numeric;
  v_deleted_id   text;
BEGIN
  IF v_video_id IS NULL OR length(v_video_id) = 0 OR p_raw_ocv IS NULL OR p_raw_ocv < 0
     OR p_target_ocv IS NULL OR p_target_ocv <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_CLIP');
  END IF;

  -- Lock order: campaign, then editor.
  SELECT * INTO v_camp FROM public.campaigns WHERE campaign_id = p_campaign_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CAMPAIGN_NOT_FOUND');
  END IF;
  v_camp_json := to_jsonb(v_camp);

  PERFORM 1 FROM public.users WHERE user_id = p_editor_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EDITOR_NOT_FOUND');
  END IF;

  IF COALESCE(v_camp_json->>'status', '') <> 'ACTIVE'
     OR COALESCE((v_camp_json->>'escrow_funded')::boolean, false) IS NOT TRUE THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CAMPAIGN_CLOSED');
  END IF;

  -- Duplicate (active clip with same video, or same URL for legacy rows without video_id)
  IF EXISTS (
    SELECT 1 FROM public.clips c
     WHERE c.campaign_id = p_campaign_id
       AND c.is_deleted IS NOT TRUE
       AND (c.video_id = v_video_id OR (v_clip_url IS NOT NULL AND c.clip_url = v_clip_url))
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'DUPLICATE');
  END IF;

  -- Daily limit (UTC day, across all campaigns, soft-deleted clips do not count)
  SELECT count(*) INTO v_today
    FROM public.clips c
   WHERE c.editor_id = p_editor_id
     AND c.is_deleted IS NOT TRUE
     AND (c.submitted_at)::timestamptz >= v_day_start;
  IF v_today >= p_daily_limit THEN
    RETURN jsonb_build_object('ok', false, 'code', 'DAILY_LIMIT', 'limit', p_daily_limit);
  END IF;

  -- Per-editor clip limit configured by the creator (defaults to 10 when unset/invalid)
  BEGIN
    v_max_per_ed := NULLIF(v_camp_json->>'max_clips_per_editor', '')::integer;
  EXCEPTION WHEN others THEN
    v_max_per_ed := NULL;
  END;
  IF v_max_per_ed IS NULL OR v_max_per_ed <= 0 THEN
    v_max_per_ed := 10;
  END IF;
  SELECT count(*) INTO v_editor_count
    FROM public.clips c
   WHERE c.campaign_id = p_campaign_id AND c.editor_id = p_editor_id AND c.is_deleted IS NOT TRUE;
  IF v_editor_count >= v_max_per_ed THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EDITOR_CLIP_LIMIT', 'limit', v_max_per_ed);
  END IF;

  -- Remaining campaign OCV
  SELECT COALESCE(SUM(COALESCE(c.ocv, 0)), 0) INTO v_current_ocv
    FROM public.clips c
   WHERE c.campaign_id = p_campaign_id AND c.is_deleted IS NOT TRUE;
  v_remaining := GREATEST(0, round(p_target_ocv - v_current_ocv, 2));
  IF v_remaining <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'OCV_EXHAUSTED');
  END IF;
  v_capped := round(LEAST(p_raw_ocv, v_remaining), 2);

  v_payload := p_clip || jsonb_build_object('ocv', v_capped, 'points', v_capped);

  -- Re-submission of a previously soft-deleted clip revives that row (existing behaviour).
  SELECT c.clip_id INTO v_deleted_id
    FROM public.clips c
   WHERE c.campaign_id = p_campaign_id
     AND c.is_deleted IS TRUE
     AND (c.video_id = v_video_id OR (v_clip_url IS NOT NULL AND c.clip_url = v_clip_url))
   ORDER BY c.submitted_at NULLS LAST
   LIMIT 1
   FOR UPDATE;

  IF v_deleted_id IS NOT NULL THEN
    SELECT * INTO v_row FROM jsonb_populate_record(NULL::public.clips, v_payload);
    UPDATE public.clips c SET
      editor_id = v_row.editor_id, platform = v_row.platform, clip_url = v_row.clip_url,
      views = v_row.views, likes = v_row.likes, comments = v_row.comments,
      retention_pct = v_row.retention_pct, engagement_pct = v_row.engagement_pct,
      points = v_row.points, retention_mult = v_row.retention_mult,
      engagement_mult = v_row.engagement_mult, hit_mult = v_row.hit_mult, ocv = v_row.ocv,
      analytics_screen_path = v_row.analytics_screen_path,
      analytics_verified = v_row.analytics_verified, yt_meta = v_row.yt_meta,
      submitted_at = v_row.submitted_at, video_id = v_row.video_id,
      channel_id = v_row.channel_id, title = v_row.title, channel_name = v_row.channel_name,
      status = v_row.status, is_deleted = FALSE, deleted_at = NULL,
      published_at = v_row.published_at
     WHERE c.clip_id = v_deleted_id
    RETURNING c.* INTO v_row;
  ELSE
    INSERT INTO public.clips
      SELECT * FROM jsonb_populate_record(NULL::public.clips, v_payload)
    RETURNING * INTO v_row;
  END IF;

  -- Counters, recomputed from source rows inside the same transaction.
  UPDATE public.campaigns
     SET total_points = COALESCE((
           SELECT round(SUM(COALESCE(c.points, 0))::numeric, 2) FROM public.clips c
            WHERE c.campaign_id = p_campaign_id AND c.is_deleted IS NOT TRUE), 0)
   WHERE campaign_id = p_campaign_id;

  UPDATE public.users
     SET lifetime_points = COALESCE((
           SELECT round(SUM(COALESCE(c.points, 0))::numeric, 2) FROM public.clips c
            WHERE c.editor_id = p_editor_id AND c.is_deleted IS NOT TRUE), 0)
   WHERE user_id = p_editor_id;

  RETURN jsonb_build_object(
    'ok', true,
    'clip', to_jsonb(v_row),
    'raw_ocv', p_raw_ocv,
    'capped_ocv', v_capped
  );
END;
$$;

-- Only the backend (service role) may call this: it trusts p_raw_ocv / p_target_ocv.
REVOKE ALL ON FUNCTION public.submit_clip_atomic(text, text, jsonb, numeric, numeric, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_clip_atomic(text, text, jsonb, numeric, numeric, integer)
  TO service_role;

-- 4. Cross-worker job lease ----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.job_leases (
  job_name     text PRIMARY KEY,
  leased_until timestamptz NOT NULL,
  leased_by    text,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.job_leases ENABLE ROW LEVEL SECURITY;  -- no policies: service role only

CREATE OR REPLACE FUNCTION public.acquire_job_lease(
  p_job_name    text,
  p_ttl_seconds integer,
  p_owner       text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql
AS $$
DECLARE
  v_rows integer;
BEGIN
  INSERT INTO public.job_leases (job_name, leased_until, leased_by, updated_at)
  VALUES (p_job_name, now() + make_interval(secs => p_ttl_seconds), p_owner, now())
  ON CONFLICT (job_name) DO UPDATE
     SET leased_until = EXCLUDED.leased_until,
         leased_by    = EXCLUDED.leased_by,
         updated_at   = now()
   WHERE public.job_leases.leased_until <= now();
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.acquire_job_lease(text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_job_lease(text, integer, text) TO service_role;

-- 5. Row Level Security hardening (backend uses SUPABASE_SERVICE_KEY; no direct browser PostgREST) --
DO $$
DECLARE
  v_tbl text;
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL THEN
    DROP POLICY IF EXISTS "notifications_select_all" ON public.notifications;
    DROP POLICY IF EXISTS "notifications_insert_all" ON public.notifications;
    DROP POLICY IF EXISTS "notifications_update_all" ON public.notifications;
    DROP POLICY IF EXISTS "notifications_delete_all" ON public.notifications;
  END IF;

  FOREACH v_tbl IN ARRAY ARRAY[
    'users', 'sessions', 'campaigns', 'participations', 'clips',
    'social_accounts', 'social_verifications', 'notifications',
    'creator_applications', 'files', 'job_leases'
  ]
  LOOP
    IF to_regclass('public.' || v_tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    END IF;
  END LOOP;
END $$;

COMMIT;
