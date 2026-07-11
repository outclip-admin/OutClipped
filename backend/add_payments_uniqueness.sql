-- SQL Migration: Add Uniqueness Constraint to Payments Table
ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_razorpay_payment_id_key;

ALTER TABLE public.payments ADD CONSTRAINT payments_razorpay_payment_id_key UNIQUE (razorpay_payment_id);
