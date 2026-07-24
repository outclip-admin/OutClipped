-- SQL Migration: Add metric tracking columns to participations table for OCV calculation
ALTER TABLE public.participations
  ADD COLUMN IF NOT EXISTS views BIGINT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS likes BIGINT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS comments BIGINT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS engagement_rate NUMERIC DEFAULT 0.0,
  ADD COLUMN IF NOT EXISTS engagement_multiplier NUMERIC DEFAULT 1.00,
  ADD COLUMN IF NOT EXISTS ocv_earned NUMERIC DEFAULT 0.0,
  ADD COLUMN IF NOT EXISTS projected_payout_inr NUMERIC DEFAULT 0.0;
