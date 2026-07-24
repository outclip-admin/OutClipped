-- SQL Migration: Create Settlements Table, Update Transactions Check Constraint, & Create finalize_settlement_v2 RPC

CREATE TABLE IF NOT EXISTS public.settlements (
    settlement_id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL,
    admin_id TEXT NOT NULL,
    approved_editors INT NOT NULL,
    rejected_editors INT NOT NULL,
    total_paid NUMERIC NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    metadata JSONB
);

-- Update transactions table constraint to allow SETTLEMENT type
ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS transactions_type_check;
ALTER TABLE public.transactions ADD CONSTRAINT transactions_type_check CHECK (type IN ('PAYOUT', 'DEPOSIT', 'REFUND', 'SETTLEMENT'));

-- Stored Procedure to run atomic settlement transaction
CREATE OR REPLACE FUNCTION public.finalize_settlement_v2(
    p_campaign_id TEXT,
    p_admin_id TEXT,
    p_settlement_id TEXT,
    p_approved_editors JSONB, -- JSON array of {editor_id: text, amount: numeric, participation_id: text}
    p_rejected_editors TEXT[]  -- Array of rejected editor IDs
) RETURNS JSONB AS $$
DECLARE
    v_item RECORD;
    v_ed_id TEXT;
    v_amt NUMERIC;
    v_part_id TEXT;
    v_total_paid NUMERIC := 0.0;
BEGIN
    -- Check if campaign is already completed
    IF EXISTS (
        SELECT 1 FROM public.campaigns 
        WHERE campaign_id = p_campaign_id 
          AND (status = 'COMPLETED' OR escrow_order_id = 'COMPLETED')
    ) THEN
        RAISE EXCEPTION 'Campaign is already finalized';
    END IF;

    -- Process approved editors
    FOR v_item IN SELECT * FROM jsonb_to_recordset(p_approved_editors) AS (editor_id TEXT, amount NUMERIC, participation_id TEXT) LOOP
        v_ed_id := v_item.editor_id;
        v_part_id := v_item.participation_id;

        -- Draw payout directly from projected_payout_inr or ocv_earned / 10 in participations (fallback to v_item.amount)
        SELECT COALESCE(
            NULLIF(projected_payout_inr, 0.0),
            CASE WHEN ocv_earned > 0 THEN floor(ocv_earned / 10.0) ELSE NULL END,
            v_item.amount,
            0.0
        )
        INTO v_amt
        FROM public.participations
        WHERE participation_id = v_part_id;

        IF v_amt IS NULL THEN
            v_amt := COALESCE(v_item.amount, 0.0);
        END IF;

        v_total_paid := v_total_paid + v_amt;

        -- 1. Update editor's wallet balance and total earnings
        UPDATE public.users 
        SET wallet_balance = round((wallet_balance + v_amt)::numeric, 2),
            total_earnings = round((total_earnings + v_amt)::numeric, 2)
        WHERE user_id = v_ed_id;

        -- 2. Create transaction record
        INSERT INTO public.transactions (tx_id, user_id, type, amount, campaign_id, description, razorpay_payment_id, created_at)
        VALUES (
            'tx_' || md5(random()::text || clock_timestamp()::text),
            v_ed_id,
            'SETTLEMENT',
            v_amt,
            p_campaign_id,
            'Settlement reward for campaign ' || p_campaign_id || '. Settlement ID: ' || p_settlement_id,
            p_settlement_id,
            now()
        );

        -- 3. Mark wallet status as Transferred (APPROVED)
        UPDATE public.participations
        SET payout_status = 'COMPLETED',
            payment_reference = 'APPROVED',
            payout_amount = v_amt,
            paid_at = now()
        WHERE participation_id = v_part_id;
    END LOOP;

    -- Process rejected editors
    FOREACH v_ed_id IN ARRAY p_rejected_editors LOOP
        UPDATE public.participations
        SET payout_status = 'COMPLETED',
            payment_reference = 'REJECTED',
            payout_amount = 0.00
        WHERE campaign_id = p_campaign_id AND editor_id = v_ed_id;
    END LOOP;

    -- Update campaign status to COMPLETED
    UPDATE public.campaigns
    SET status = 'COMPLETED',
        escrow_order_id = 'COMPLETED'
    WHERE campaign_id = p_campaign_id;

    -- Insert settlement report
    INSERT INTO public.settlements (settlement_id, campaign_id, admin_id, approved_editors, rejected_editors, total_paid, created_at, metadata)
    VALUES (
        p_settlement_id,
        p_campaign_id,
        p_admin_id,
        jsonb_array_length(p_approved_editors),
        cardinality(p_rejected_editors),
        v_total_paid,
        now(),
        jsonb_build_object(
            'approved_editors_list', p_approved_editors,
            'rejected_editors_list', to_jsonb(p_rejected_editors)
        )
    );

    RETURN jsonb_build_object(
        'ok', true,
        'total_paid', v_total_paid,
        'approved_count', jsonb_array_length(p_approved_editors),
        'rejected_count', cardinality(p_rejected_editors)
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
