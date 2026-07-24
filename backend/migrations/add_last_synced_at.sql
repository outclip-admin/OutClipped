-- Migration: Add last_synced_at column to participations table
ALTER TABLE public.participations
  ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ;
