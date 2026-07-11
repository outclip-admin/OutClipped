-- Migration to add payout metadata and update status constraints on withdrawals table

-- 1. Add new columns for metadata
ALTER TABLE public.withdrawals ADD COLUMN IF NOT EXISTS payout_method TEXT DEFAULT 'UPI';
ALTER TABLE public.withdrawals ADD COLUMN IF NOT EXISTS fee_amount DOUBLE PRECISION DEFAULT 0.0;
ALTER TABLE public.withdrawals ADD COLUMN IF NOT EXISTS gst_amount DOUBLE PRECISION DEFAULT 0.0;
ALTER TABLE public.withdrawals ADD COLUMN IF NOT EXISTS net_amount DOUBLE PRECISION DEFAULT 0.0;

-- 2. Update existing rows to the new status lifecycle values
UPDATE public.withdrawals SET status = 'Requested' WHERE status = 'PENDING';
UPDATE public.withdrawals SET status = 'Paid' WHERE status = 'PAID';
UPDATE public.withdrawals SET status = 'Failed' WHERE status = 'REJECTED';

-- 3. Drop existing constraint
ALTER TABLE public.withdrawals DROP CONSTRAINT IF EXISTS withdrawals_status_check;

-- 4. Add new check constraint for the clean status lifecycle
ALTER TABLE public.withdrawals ADD CONSTRAINT withdrawals_status_check CHECK (status IN ('Requested', 'Processing', 'Paid', 'Failed'));
