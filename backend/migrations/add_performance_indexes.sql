-- Migration script to add foreign key & search performance indexes for Outclip database tables
CREATE INDEX IF NOT EXISTS idx_participations_campaign_editor ON public.participations (campaign_id, editor_id);
CREATE INDEX IF NOT EXISTS idx_participations_payout_status ON public.participations (payout_status);
CREATE INDEX IF NOT EXISTS idx_social_accounts_user ON public.social_accounts (user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_user ON public.transactions (user_id);
CREATE INDEX IF NOT EXISTS idx_social_verifications_code ON public.social_verifications (verification_code);
