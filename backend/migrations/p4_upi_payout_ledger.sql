-- Phase 4: Direct UPI Checkout, Escrow Guardrails & Immutable OCV Payout Ledger
-- Idempotent migration (do NOT execute against live DB from agent; apply via Supabase SQL editor).

ALTER TABLE IF EXISTS campaigns
  ADD COLUMN IF NOT EXISTS payment_utr TEXT,
  ADD COLUMN IF NOT EXISTS funding_submitted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS refund_utr TEXT,
  ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_campaigns_payment_utr_unique
  ON campaigns (payment_utr)
  WHERE payment_utr IS NOT NULL;

CREATE TABLE IF NOT EXISTS payout_ledger (
  payout_id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  editor_id TEXT NOT NULL,
  settlement_id TEXT,
  amount_inr NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'READY_FOR_PAYOUT',
  payout_utr TEXT,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT uq_payout_ledger_campaign_editor UNIQUE (campaign_id, editor_id)
);

CREATE INDEX IF NOT EXISTS idx_payout_ledger_editor_status
  ON payout_ledger (editor_id, status);

-- Lock down direct PostgREST client access; payout_ledger is backend service_role only.
ALTER TABLE payout_ledger ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE payout_ledger FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE payout_ledger TO service_role;
