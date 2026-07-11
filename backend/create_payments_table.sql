-- SQL Migration: Create Payments Table

CREATE TABLE IF NOT EXISTS public.payments (
    payment_id TEXT PRIMARY KEY,
    campaign_id TEXT REFERENCES public.campaigns(campaign_id) ON DELETE CASCADE,
    creator_id TEXT REFERENCES public.users(user_id) ON DELETE CASCADE,
    razorpay_order_id TEXT NOT NULL,
    razorpay_payment_id TEXT NOT NULL,
    payment_status TEXT NOT NULL,
    campaign_amount DOUBLE PRECISION NOT NULL,
    platform_fee DOUBLE PRECISION NOT NULL,
    total_paid DOUBLE PRECISION NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    verified_at TIMESTAMPTZ
);

-- Enable RLS (if tables generally have it) or grant permissions
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

-- Allow all authenticated users to read/write their own payments, or simple public access for test sandbox
DROP POLICY IF EXISTS "Allow public read payments" ON public.payments;
DROP POLICY IF EXISTS "Allow public insert payments" ON public.payments;
DROP POLICY IF EXISTS "Allow public update payments" ON public.payments;

CREATE POLICY "Allow public read payments" ON public.payments FOR SELECT USING (true);
CREATE POLICY "Allow public insert payments" ON public.payments FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update payments" ON public.payments FOR UPDATE USING (true);
