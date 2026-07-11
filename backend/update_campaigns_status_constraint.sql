-- public.campaigns table status check constraint update
ALTER TABLE public.campaigns DROP CONSTRAINT IF EXISTS campaigns_status_check;

ALTER TABLE public.campaigns ADD CONSTRAINT campaigns_status_check CHECK (status IN ('DRAFT', 'AWAITING_FUNDING', 'ACTIVE', 'PENDING_REVIEW', 'COMPLETED', 'CANCELLED'));
