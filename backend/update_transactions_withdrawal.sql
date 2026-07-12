-- SQL Migration: Update Transactions Check Constraint to include WITHDRAWAL and VERIFICATION types

ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS transactions_type_check;
ALTER TABLE public.transactions ADD CONSTRAINT transactions_type_check CHECK (type IN ('PAYOUT', 'DEPOSIT', 'REFUND', 'SETTLEMENT', 'WITHDRAWAL', 'VERIFICATION'));
