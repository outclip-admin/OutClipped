-- SQL Migration: Add Rejection Reason Column to Participations Table
ALTER TABLE public.participations ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
