"""Phase 4 Prompt 4: Targeted regression tests for Direct UPI Checkout, Escrow Guardrails, OCV Payout Ledger & Wallet Deprecations."""
import pytest
import routers.wallet as wallet_module
from tests.test_p01a2_channel_verification import (
    CREATOR_ID,
    EDITOR_A_ID,
    EDITOR_B_ID,
    TOKEN_A,
    p01a2_env,
)
from tests.test_phase2_contracts_baseline import (
    BACKEND_DIR,
    TOKEN_ADMIN,
    TOKEN_CREATOR,
    _headers,
    _seed_admin_and_creator_sessions,
)


def _setup_p4_env(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_admin_and_creator_sessions(fake_db, monkeypatch)
    monkeypatch.setattr(wallet_module, "supabase", fake_db)
    return client, fake_db, monkeypatch


def test_p4_migration_file_present_and_canonical():
    mig = (BACKEND_DIR / "migrations" / "p4_upi_payout_ledger.sql").read_text(encoding="utf-8")
    assert "payment_utr" in mig
    assert "funding_submitted_at" in mig
    assert "refund_utr" in mig
    assert "CREATE TABLE IF NOT EXISTS payout_ledger" in mig
    assert "UNIQUE (campaign_id, editor_id)" in mig
    assert "ALTER TABLE payout_ledger ENABLE ROW LEVEL SECURITY;" in mig
    assert "REVOKE ALL ON TABLE payout_ledger FROM PUBLIC, anon, authenticated;" in mig
    assert "GRANT ALL ON TABLE payout_ledger TO service_role;" in mig


def test_direct_upi_utr_submission_format_and_uniqueness(p01a2_env):
    client, fake_db, _ = _setup_p4_env(p01a2_env)

    fake_db.tables["campaigns"].extend([
        {
            "campaign_id": "camp_p4_utr_1",
            "creator_id": CREATOR_ID,
            "title": "P4 UTR Campaign 1",
            "bounty_pool": 2000.0,
            "status": "AWAITING_FUNDING",
            "escrow_funded": False,
        },
        {
            "campaign_id": "camp_p4_utr_2",
            "creator_id": CREATOR_ID,
            "title": "P4 UTR Campaign 2",
            "bounty_pool": 3000.0,
            "status": "AWAITING_FUNDING",
            "escrow_funded": False,
        },
    ])

    # Non-12-digit or non-numeric UTRs are rejected with 400
    for bad_utr in ("12345", "12345678901A", "1234567890123", ""):
        bad = client.post(
            "/api/campaigns/camp_p4_utr_1/submit-payment-ref",
            headers=_headers(TOKEN_CREATOR),
            json={"payment_utr": bad_utr},
        )
        assert bad.status_code == 400, bad.text

    # Non-owner editor cannot submit creator's payment ref
    forbidden = client.post(
        "/api/campaigns/camp_p4_utr_1/submit-payment-ref",
        headers=_headers(TOKEN_A),
        json={"payment_utr": "412345678901"},
    )
    assert forbidden.status_code == 403

    # Valid 12-digit numeric UTR succeeds on creator's AWAITING_FUNDING campaign
    ok = client.post(
        "/api/campaigns/camp_p4_utr_1/submit-payment-ref",
        headers=_headers(TOKEN_CREATOR),
        json={"payment_utr": "412345678901"},
    )
    assert ok.status_code == 200, ok.text
    body = ok.json()
    assert body["ok"] is True
    assert body["status"] == "AWAITING_FUNDING"
    assert body["payment_utr"] == "412345678901"
    assert body["funding_submitted_at"]

    c1 = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == "camp_p4_utr_1")
    assert c1["payment_utr"] == "412345678901"
    assert c1["funding_reference"] == "412345678901"
    assert c1["funding_submitted_at"]

    # Duplicate payment_utr on a second campaign is rejected with 409 Conflict
    dup = client.post(
        "/api/campaigns/camp_p4_utr_2/submit-payment-ref",
        headers=_headers(TOKEN_CREATOR),
        json={"payment_utr": "412345678901"},
    )
    assert dup.status_code == 409, dup.text


def test_funding_verification_and_hard_escrow_guardrail(p01a2_env):
    client, fake_db, _ = _setup_p4_env(p01a2_env)

    fake_db.tables["campaigns"].append({
        "campaign_id": "camp_p4_guard",
        "creator_id": CREATOR_ID,
        "title": "P4 Escrow Guardrail Campaign",
        "bounty_pool": 4000.0,
        "status": "AWAITING_FUNDING",
        "escrow_funded": False,
        "payment_utr": "499887766554",
    })

    # Unfunded AWAITING_FUNDING campaign is blocked from approval to ACTIVE
    unfunded_approve = client.post(
        "/api/admin/campaigns/camp_p4_guard/approval-decision",
        headers=_headers(TOKEN_ADMIN),
        json={"decision": "APPROVE"},
    )
    assert unfunded_approve.status_code == 400

    # Admin verifies UPI funding -> sets escrow_funded = True and transitions to PENDING_APPROVAL
    confirm = client.post(
        "/api/admin/campaigns/camp_p4_guard/funding-decision",
        headers=_headers(TOKEN_ADMIN),
        json={"decision": "APPROVE"},
    )
    assert confirm.status_code == 200, confirm.text
    camp_row = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == "camp_p4_guard")
    assert camp_row["escrow_funded"] is True
    assert camp_row["status"] == "PENDING_APPROVAL"
    assert camp_row["payment_utr"] == "499887766554"

    # Now campaign approval to ACTIVE succeeds
    funded_approve = client.post(
        "/api/admin/campaigns/camp_p4_guard/approval-decision",
        headers=_headers(TOKEN_ADMIN),
        json={"decision": "APPROVE"},
    )
    assert funded_approve.status_code == 200, funded_approve.text
    assert funded_approve.json()["status"] == "ACTIVE"


def test_cancel_campaign_logs_direct_refund_without_crediting_wallet(p01a2_env):
    client, fake_db, _ = _setup_p4_env(p01a2_env)

    creator_user = next(u for u in fake_db.tables["users"] if u["user_id"] == CREATOR_ID)
    creator_user["wallet_balance"] = 0.0

    fake_db.tables["campaigns"].append({
        "campaign_id": "camp_p4_cancel",
        "creator_id": CREATOR_ID,
        "title": "P4 Funded Cancel Campaign",
        "bounty_pool": 5000.0,
        "status": "ACTIVE",
        "escrow_funded": True,
        "published_at": "2026-01-01T00:00:00Z",
        "min_duration_days": 7,
        "early_close_penalty_pct": 20.0,
    })

    cancel_resp = client.post(
        "/api/campaigns/camp_p4_cancel/cancel",
        headers=_headers(TOKEN_CREATOR),
        json={"refund_utr": "556677889900"},
    )
    assert cancel_resp.status_code == 200, cancel_resp.text
    c_body = cancel_resp.json()
    assert c_body["status"] == "CANCELLED"
    assert c_body["refund_utr"] == "556677889900"

    camp_after = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == "camp_p4_cancel")
    assert camp_after["status"] == "CANCELLED"
    assert camp_after["escrow_funded"] is False
    assert camp_after["refund_utr"] == "556677889900"
    assert camp_after["refunded_at"]

    # Creator wallet_balance was NOT credited
    creator_after = next(u for u in fake_db.tables["users"] if u["user_id"] == CREATOR_ID)
    assert float(creator_after.get("wallet_balance") or 0.0) == 0.0


def test_ocv_payout_ledger_mark_paid_earnings_buckets_and_wallet_deprecations(p01a2_env):
    client, fake_db, _ = _setup_p4_env(p01a2_env)

    ed_a = next(u for u in fake_db.tables["users"] if u["user_id"] == EDITOR_A_ID)
    ed_b = next(u for u in fake_db.tables["users"] if u["user_id"] == EDITOR_B_ID)
    ed_a["wallet_balance"] = 0.0
    ed_a["total_earnings"] = 0.0
    ed_a["bank_details"] = {"payout_method": "UPI", "upi_id": "editora@okhdfc"}
    ed_b["wallet_balance"] = 0.0
    ed_b["total_earnings"] = 0.0

    # Seed a PENDING_REVIEW campaign with 1 APPROVED editor (Editor A) and 1 REJECTED editor (Editor B)
    fake_db.tables["campaigns"].extend([
        {
            "campaign_id": "camp_p4_settle",
            "creator_id": CREATOR_ID,
            "title": "P4 Settlement Campaign",
            "bounty_pool": 1000.0,
            "status": "PENDING_REVIEW",
            "escrow_funded": True,
        },
        {
            "campaign_id": "camp_p4_active_pending",
            "creator_id": CREATOR_ID,
            "title": "P4 Ongoing Active Campaign",
            "bounty_pool": 2000.0,
            "status": "ACTIVE",
            "escrow_funded": True,
        },
    ])
    fake_db.tables["participations"].extend([
        {
            "participation_id": "part_p4_a",
            "campaign_id": "camp_p4_settle",
            "editor_id": EDITOR_A_ID,
            "payout_status": "PENDING",
            "payment_reference": "APPROVED",
        },
        {
            "participation_id": "part_p4_b",
            "campaign_id": "camp_p4_settle",
            "editor_id": EDITOR_B_ID,
            "payout_status": "PENDING",
            "payment_reference": "REJECTED",
        },
        {
            "participation_id": "part_p4_ongoing_a",
            "campaign_id": "camp_p4_active_pending",
            "editor_id": EDITOR_A_ID,
            "payout_status": "PENDING",
            "payout_amount": 350.0,
        },
    ])
    fake_db.tables["clips"].extend([
        {
            "clip_id": "clip_p4_a1",
            "campaign_id": "camp_p4_settle",
            "editor_id": EDITOR_A_ID,
            "ocv": 100.0,
            "is_deleted": False,
        },
        {
            "clip_id": "clip_p4_b1",
            "campaign_id": "camp_p4_settle",
            "editor_id": EDITOR_B_ID,
            "ocv": 100.0,
            "is_deleted": False,
        },
        {
            "clip_id": "clip_p4_ongoing_a1",
            "campaign_id": "camp_p4_active_pending",
            "editor_id": EDITOR_A_ID,
            "ocv": 35.0,
            "is_deleted": False,
        },
    ])

    # Finalize settlement -> writes READY_FOR_PAYOUT row for Editor A without crediting wallet_balance
    fin = client.post(
        "/api/admin/settlements/camp_p4_settle/finalize",
        headers=_headers(TOKEN_ADMIN),
    )
    assert fin.status_code == 200, fin.text
    fin_body = fin.json()
    assert fin_body["ok"] is True
    assert fin_body["approved_editors_count"] == 1
    assert fin_body["rejected_editors_count"] == 1

    ed_a_after = next(u for u in fake_db.tables["users"] if u["user_id"] == EDITOR_A_ID)
    assert float(ed_a_after.get("wallet_balance") or 0.0) == 0.0
    assert float(ed_a_after.get("total_earnings") or 0.0) == 500.0

    ledger_rows = fake_db.tables.get("payout_ledger", [])
    assert len(ledger_rows) == 1
    payout_id = ledger_rows[0]["payout_id"]
    assert ledger_rows[0]["editor_id"] == EDITOR_A_ID
    assert ledger_rows[0]["amount_inr"] == 500.0
    assert ledger_rows[0]["status"] == "READY_FOR_PAYOUT"

    # Admin payouts endpoint returns enriched ledger row
    list_pay = client.get("/api/admin/payouts", headers=_headers(TOKEN_ADMIN))
    assert list_pay.status_code == 200, list_pay.text
    listed = list_pay.json()
    assert len(listed) == 1
    assert listed[0]["payout_id"] == payout_id
    assert listed[0]["campaign_title"] == "P4 Settlement Campaign"
    assert listed[0]["upi_id"] == "editora@okhdfc"

    # Editor GET /api/earnings shows pending_settlement + ready_for_payout before mark-paid
    earn_before = client.get("/api/earnings", headers=_headers(TOKEN_A))
    assert earn_before.status_code == 200, earn_before.text
    eb = earn_before.json()
    assert eb["ready_for_payout_total"] == 500.0
    assert len(eb["ready_for_payout"]) == 1
    assert eb["paid_total"] == 0.0
    assert eb["pending_settlement"] >= 350.0

    # Invalid short payout_utr rejected on mark-paid
    bad_paid = client.post(
        f"/api/admin/payouts/{payout_id}/mark-paid",
        headers=_headers(TOKEN_ADMIN),
        json={"payout_utr": "123"},
    )
    assert bad_paid.status_code == 400

    # Valid payout_utr transitions row to PAID
    mark_paid = client.post(
        f"/api/admin/payouts/{payout_id}/mark-paid",
        headers=_headers(TOKEN_ADMIN),
        json={"payout_utr": "UTR987654321012"},
    )
    assert mark_paid.status_code == 200, mark_paid.text
    assert mark_paid.json()["status"] == "PAID"
    assert mark_paid.json()["payout_utr"] == "UTR987654321012"

    # Double mark-paid is rejected
    dup_paid = client.post(
        f"/api/admin/payouts/{payout_id}/mark-paid",
        headers=_headers(TOKEN_ADMIN),
        json={"payout_utr": "UTR987654321012"},
    )
    assert dup_paid.status_code == 400

    # Editor GET /api/earnings now moves row into `paid` bucket with payout_utr
    earn_after = client.get("/api/earnings", headers=_headers(TOKEN_A))
    assert earn_after.status_code == 200
    ea = earn_after.json()
    assert ea["ready_for_payout_total"] == 0.0
    assert ea["paid_total"] == 500.0
    assert len(ea["paid"]) == 1
    assert ea["paid"][0]["payout_utr"] == "UTR987654321012"

    # Legacy wallet cashout / micro-deposit routes return 410 Gone
    for path, payload in (
        ("/api/wallet/cashout", {"amount": 100.0}),
        ("/api/wallet/request-payout", {"amount": 100.0}),
        ("/api/wallet/verify-account", {}),
    ):
        dep_resp = client.post(path, headers=_headers(TOKEN_A), json=payload)
        assert dep_resp.status_code == 410, f"Expected 410 for {path}, got {dep_resp.status_code}"


def test_settlement_with_multiple_approved_editors_creates_ledger_row_per_editor(p01a2_env):
    client, fake_db, _ = _setup_p4_env(p01a2_env)

    ed_a = next(u for u in fake_db.tables["users"] if u["user_id"] == EDITOR_A_ID)
    ed_b = next(u for u in fake_db.tables["users"] if u["user_id"] == EDITOR_B_ID)
    ed_a["wallet_balance"] = 0.0
    ed_a["total_earnings"] = 0.0
    ed_b["wallet_balance"] = 0.0
    ed_b["total_earnings"] = 0.0

    fake_db.tables["campaigns"].append({
        "campaign_id": "camp_p4_multi_settle",
        "creator_id": CREATOR_ID,
        "title": "P4 Multi-Editor Settlement",
        "bounty_pool": 1000.0,
        "status": "PENDING_REVIEW",
        "escrow_funded": True,
    })
    fake_db.tables["participations"].extend([
        {
            "participation_id": "part_p4_multi_a",
            "campaign_id": "camp_p4_multi_settle",
            "editor_id": EDITOR_A_ID,
            "payout_status": "PENDING",
            "payment_reference": "APPROVED",
        },
        {
            "participation_id": "part_p4_multi_b",
            "campaign_id": "camp_p4_multi_settle",
            "editor_id": EDITOR_B_ID,
            "payout_status": "PENDING",
            "payment_reference": "APPROVED",
        },
    ])
    fake_db.tables["clips"].extend([
        {
            "clip_id": "clip_p4_multi_a",
            "campaign_id": "camp_p4_multi_settle",
            "editor_id": EDITOR_A_ID,
            "ocv": 60.0,
            "is_deleted": False,
        },
        {
            "clip_id": "clip_p4_multi_b",
            "campaign_id": "camp_p4_multi_settle",
            "editor_id": EDITOR_B_ID,
            "ocv": 40.0,
            "is_deleted": False,
        },
    ])

    fin = client.post(
        "/api/admin/settlements/camp_p4_multi_settle/finalize",
        headers=_headers(TOKEN_ADMIN),
    )
    assert fin.status_code == 200, fin.text
    assert fin.json()["approved_editors_count"] == 2

    multi_rows = [
        r for r in fake_db.tables.get("payout_ledger", [])
        if r["campaign_id"] == "camp_p4_multi_settle"
    ]
    assert len(multi_rows) == 2
    by_editor = {r["editor_id"]: r for r in multi_rows}
    assert set(by_editor.keys()) == {EDITOR_A_ID, EDITOR_B_ID}
    assert by_editor[EDITOR_A_ID]["status"] == "READY_FOR_PAYOUT"
    assert by_editor[EDITOR_B_ID]["status"] == "READY_FOR_PAYOUT"
    assert by_editor[EDITOR_A_ID]["amount_inr"] == 600.0
    assert by_editor[EDITOR_B_ID]["amount_inr"] == 400.0


def test_publish_to_upi_funding_and_deposit_decisions_use_canonical_awaiting_funding(p01a2_env):
    client, fake_db, _ = _setup_p4_env(p01a2_env)

    p2_sql = (BACKEND_DIR / "migrations" / "p2_baseline_and_status.sql").read_text(encoding="utf-8")
    assert "'AWAITING_FUNDING'" in p2_sql

    canonical_statuses = {
        "DRAFT",
        "PENDING_APPROVAL",
        "AWAITING_FUNDING",
        "ACTIVE",
        "PAUSED",
        "PENDING_REVIEW",
        "COMPLETED",
        "CANCELLED",
        "REJECTED",
    }

    fake_db.tables["campaigns"].extend([
        {
            "campaign_id": "camp_p4_pub_1",
            "creator_id": CREATOR_ID,
            "title": "P4 Publish Canonical Flow",
            "bounty_pool": 2500.0,
            "status": "DRAFT",
            "escrow_funded": False,
        },
        {
            "campaign_id": "camp_p4_dep_approve",
            "creator_id": CREATOR_ID,
            "title": "P4 Deposit Approve Canonical",
            "bounty_pool": 3000.0,
            "status": "DRAFT",
            "escrow_funded": False,
        },
        {
            "campaign_id": "camp_p4_dep_reject",
            "creator_id": CREATOR_ID,
            "title": "P4 Deposit Reject Canonical",
            "bounty_pool": 1500.0,
            "status": "AWAITING_FUNDING",
            "escrow_funded": False,
        },
        {
            "campaign_id": "camp_p4_legacy_pending",
            "creator_id": CREATOR_ID,
            "title": "P4 Pre-Backfill Legacy Row",
            "bounty_pool": 1200.0,
            "status": "PENDING_PAYMENT",
            "escrow_funded": False,
        },
    ])

    # 1. Creator publishes DRAFT campaign (as CampaignFunding.jsx does before submit-payment-ref)
    pub_resp = client.post(
        "/api/campaigns/camp_p4_pub_1/publish",
        headers=_headers(TOKEN_CREATOR),
        json={"payment_reference": "411223344556"},
    )
    assert pub_resp.status_code == 200, pub_resp.text
    pub_body = pub_resp.json()
    assert pub_body["status"] == "AWAITING_FUNDING"

    raw_row = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == "camp_p4_pub_1")
    assert raw_row["status"] == "AWAITING_FUNDING"
    assert raw_row["status"] in canonical_statuses

    # 2. Submit 12-digit UPI UTR immediately after publish and confirm admin funding-queue finds it
    utr_resp = client.post(
        "/api/campaigns/camp_p4_pub_1/submit-payment-ref",
        headers=_headers(TOKEN_CREATOR),
        json={"payment_utr": "411223344556"},
    )
    assert utr_resp.status_code == 200, utr_resp.text

    queue_resp = client.get("/api/admin/funding-queue", headers=_headers(TOKEN_ADMIN))
    assert queue_resp.status_code == 200, queue_resp.text
    queued_ids = {row["campaign_id"] for row in queue_resp.json()}
    assert "camp_p4_pub_1" in queued_ids

    # 3. Deposit endpoints reject DRAFT campaigns, accept canonical AWAITING_FUNDING, and preserve legacy read support
    draft_approve = client.post(
        "/api/admin/approve-deposit",
        headers=_headers(TOKEN_ADMIN),
        json={"campaign_id": "camp_p4_dep_approve", "utr_number": "422334455667"},
    )
    assert draft_approve.status_code == 400

    pub2 = client.post(
        "/api/campaigns/camp_p4_dep_approve/publish",
        headers=_headers(TOKEN_CREATOR),
        json={"payment_reference": "422334455667"},
    )
    assert pub2.status_code == 200

    ok_approve = client.post(
        "/api/admin/approve-deposit",
        headers=_headers(TOKEN_ADMIN),
        json={"campaign_id": "camp_p4_dep_approve", "utr_number": "422334455667"},
    )
    assert ok_approve.status_code == 200, ok_approve.text
    assert ok_approve.json()["status"] == "ACTIVE"

    # Rejecting deposit on an already ACTIVE campaign is blocked
    active_reject = client.post(
        "/api/admin/reject-deposit",
        headers=_headers(TOKEN_ADMIN),
        json={"campaign_id": "camp_p4_dep_approve", "reason": "Already active"},
    )
    assert active_reject.status_code == 400

    # Rejecting deposit on canonical AWAITING_FUNDING campaign transitions to canonical REJECTED
    ok_reject = client.post(
        "/api/admin/reject-deposit",
        headers=_headers(TOKEN_ADMIN),
        json={"campaign_id": "camp_p4_dep_reject", "reason": "UTR mismatch"},
    )
    assert ok_reject.status_code == 200, ok_reject.text
    assert ok_reject.json()["status"] == "REJECTED"
    rej_row = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == "camp_p4_dep_reject")
    assert rej_row["status"] in canonical_statuses

    # Legacy pre-backfill PENDING_PAYMENT row remains readable/approvable without expanding DB check constraint
    legacy_approve = client.post(
        "/api/admin/approve-deposit",
        headers=_headers(TOKEN_ADMIN),
        json={"campaign_id": "camp_p4_legacy_pending", "utr_number": "433445566778"},
    )
    assert legacy_approve.status_code == 200, legacy_approve.text
    leg_row = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == "camp_p4_legacy_pending")
    assert leg_row["status"] == "ACTIVE"
    assert leg_row["status"] in canonical_statuses
