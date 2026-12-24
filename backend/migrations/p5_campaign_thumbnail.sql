-- OutClipped — Campaign thumbnail support
-- *** NOT EXECUTED AUTOMATICALLY. Apply in Supabase SQL Editor. ***
-- Adds an optional thumbnail image URL used to display campaigns everywhere.

ALTER TABLE public.campaigns
    ADD COLUMN IF NOT EXISTS thumbnail_url TEXT;
