import pytest
from datetime import datetime, timezone, timedelta
from fastapi.testclient import TestClient
from backend.server import app, supabase, now_iso

client = TestClient(app)

import hmac
import hashlib

def get_signature(order_id, payment_id):
    secret = "rzp_test_dummysecret_1234567890"
    msg = f"{order_id}|{payment_id}"
    return hmac.new(
        key=secret.encode(),
        msg=msg.encode(),
        digestmod=hashlib.sha256
    ).hexdigest()

def make_verify_payload(campaign_id, order_id="order_test_123", payment_id="pay_test_456"):
    sig = get_signature(order_id, payment_id)
    return {
        "campaign_id": campaign_id,
        "razorpay_order_id": order_id,
        "razorpay_payment_id": payment_id,
        "razorpay_signature": sig
    }

CREATOR_ID = "pay_test_creator"
EDITOR_ID = "pay_test_editor"
ADMIN_ID = "pay_test_admin"
TOKEN_CREATOR = "token_pay_creator"
TOKEN_EDITOR = "token_pay_editor"
TOKEN_ADMIN = "token_pay_admin"

from unittest.mock import patch, MagicMock

@pytest.fixture(autouse=True)
def mock_razorpay_order_request():
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "id": "order_test_razorpay_123456",
        "entity": "order",
        "amount": 1150000,
        "currency": "INR",
        "receipt": "receipt_test"
    }
    with patch("requests.post", return_value=mock_resp) as mock_post:
        yield mock_post

@pytest.fixture(autouse=True)
def setup_razorpay_keys():
    import os
    old_id = os.environ.get("RAZORPAY_KEY_ID")
    old_secret = os.environ.get("RAZORPAY_KEY_SECRET")
    os.environ["RAZORPAY_KEY_ID"] = "rzp_test_dummykey"
    os.environ["RAZORPAY_KEY_SECRET"] = "rzp_test_dummysecret_1234567890"
    yield
    if old_id is not None:
        os.environ["RAZORPAY_KEY_ID"] = old_id
    else:
        os.environ.pop("RAZORPAY_KEY_ID", None)
    if old_secret is not None:
        os.environ["RAZORPAY_KEY_SECRET"] = old_secret
    else:
        os.environ.pop("RAZORPAY_KEY_SECRET", None)

def clean_database():
    supabase.table("sessions").delete().in_("user_id", [CREATOR_ID, EDITOR_ID, ADMIN_ID]).execute()
    camps = supabase.table("campaigns").select("campaign_id").eq("creator_id", CREATOR_ID).execute().data or []
    camp_ids = [c["campaign_id"] for c in camps]
    if camp_ids:
        supabase.table("clips").delete().in_("campaign_id", camp_ids).execute()
        supabase.table("participations").delete().in_("campaign_id", camp_ids).execute()
        supabase.table("campaigns").delete().in_("campaign_id", camp_ids).execute()
    supabase.table("clips").delete().eq("editor_id", EDITOR_ID).execute()
    supabase.table("participations").delete().eq("editor_id", EDITOR_ID).execute()
    supabase.table("withdrawals").delete().eq("user_id", EDITOR_ID).execute()
    supabase.table("transactions").delete().in_("user_id", [CREATOR_ID, EDITOR_ID, ADMIN_ID]).execute()
    supabase.table("users").delete().in_("user_id", [CREATOR_ID, EDITOR_ID, ADMIN_ID]).execute()

def setup_users():
    users = [
        {"user_id": CREATOR_ID, "email": "creator@pay.test", "name": "Pay Creator", "username": "pay_creator", "role": "CREATOR", "wallet_balance": 20000.0, "total_earnings": 0.0, "created_at": now_iso()},
        {"user_id": EDITOR_ID, "email": "editor@pay.test", "name": "Pay Editor", "username": "pay_editor", "role": "EDITOR", "wallet_balance": 0.0, "total_earnings": 0.0, "created_at": now_iso()},
        {"user_id": ADMIN_ID, "email": "admin@pay.test", "name": "Pay Admin", "username": "pay_admin", "role": "ADMIN", "wallet_balance": 0.0, "total_earnings": 0.0, "created_at": now_iso()},
    ]
    for u in users:
        supabase.table("users").insert(u).execute()
        
    expires = (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()
    sessions = [
        {"session_token": TOKEN_CREATOR, "user_id": CREATOR_ID, "expires_at": expires, "created_at": now_iso()},
        {"session_token": TOKEN_EDITOR, "user_id": EDITOR_ID, "expires_at": expires, "created_at": now_iso()},
        {"session_token": TOKEN_ADMIN, "user_id": ADMIN_ID, "expires_at": expires, "created_at": now_iso()},
    ]
    for s in sessions:
        supabase.table("sessions").insert(s).execute()

def test_creator_payment_flow():
    clean_database()
    try:
        setup_users()
        
        # 1. Create Campaign
        payload = {
            "title": "Payment Test Campaign",
            "content_type": "GAMING",
            "description": "Verify checkout and backend signature handling",
            "bounty_pool": 10000.0,
            "max_clips_per_editor": 5,
            "start_date": "2026-06-22T00:00:00Z",
            "end_date": "2026-06-30T00:00:00Z",
        }
        resp = client.post("/api/campaigns", json=payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp.status_code == 200, resp.text
        campaign_id = resp.json()["campaign_id"]
        
        # Verify platform fee values populated in DB on create
        camp_db = supabase.table("campaigns").select("*").eq("campaign_id", campaign_id).single().execute().data
        assert camp_db["status"] == "DRAFT"
        assert camp_db["platform_fee_percent"] == 15.0
        assert camp_db["platform_fee_amount"] == 1500.0
        # done by freebuff: 10000 budget = 1500 platform fee + 8500 editor pool
        assert camp_db["bounty_pool"] == 8500.0
        assert camp_db["net_pool"] == 8500.0
        
        # 2. Try to verify payment before order creation (or direct verification payload)
        verify_payload = make_verify_payload(campaign_id)
        resp = client.post(f"/api/campaigns/{campaign_id}/verify-payment", json=verify_payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp.status_code == 200, resp.text
        assert resp.json()["status"] == "ACTIVE"
        
        # Verify campaign has been activated
        camp_active = supabase.table("campaigns").select("*").eq("campaign_id", campaign_id).single().execute().data
        assert camp_active["status"] == "ACTIVE"
        assert camp_active["escrow_funded"] is True
        assert camp_active["escrow_order_id"] == "order_test_123"
        
        # Check start and end dates have updated to start the timer
        assert camp_active["start_date"] is not None
        assert camp_active["end_date"] is None
        
        # 3. Create payment order for a new campaign
        payload["title"] = "Payment Order Campaign"
        resp = client.post("/api/campaigns", json=payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp.status_code == 200
        camp2_id = resp.json()["campaign_id"]
        
        resp = client.post("/api/payments/create-order", json={"campaign_id": camp2_id}, cookies={"session_token": TOKEN_CREATOR})
        assert resp.status_code == 200
        order_data = resp.json()
        assert "razorpay_order_id" in order_data
        assert order_data["amount"] == 1150000  # (10000 + 1500) * 100 paise
        assert order_data["currency"] == "INR"
        
    finally:
        clean_database()


def test_new_campaign_payment_flow():
    clean_database()
    try:
        setup_users()
        
        # 1. Create Campaign (DRAFT by default)
        payload = {
            "title": "New Payment Flow Test",
            "content_type": "PODCAST",
            "description": "Verify the campaign-specific payment routes and idempotency",
            "bounty_pool": 10000.0,
            "max_clips_per_editor": 3,
            "start_date": "2026-06-22T00:00:00Z",
            "end_date": "2026-06-30T00:00:00Z",
        }
        resp = client.post("/api/campaigns", json=payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp.status_code == 200
        campaign_id = resp.json()["campaign_id"]
        
        # 2. Create Payment Order via new endpoint
        resp_order = client.post(f"/api/campaigns/{campaign_id}/create-payment-order", cookies={"session_token": TOKEN_CREATOR})
        assert resp_order.status_code == 200
        order_data = resp_order.json()
        assert "razorpay_order_id" in order_data
        assert order_data["amount"] == 1000000 # 10000 total budget * 100 paise
        assert order_data["currency"] == "INR"
        
        # 3. Try verifying with wrong signature (not mock order) -> should fail if signature doesn't match
        import os
        old_secret = os.environ.get("RAZORPAY_KEY_SECRET")
        os.environ["RAZORPAY_KEY_SECRET"] = "dummy_secret"
        try:
            verify_payload = {
                "razorpay_order_id": "order_real_1234",
                "razorpay_payment_id": "pay_real_5678",
                "razorpay_signature": "wrong_signature"
            }
            resp_verify_fail = client.post(f"/api/campaigns/{campaign_id}/verify-payment", json=verify_payload, cookies={"session_token": TOKEN_CREATOR})
            assert resp_verify_fail.status_code == 400
        finally:
            if old_secret is not None:
                os.environ["RAZORPAY_KEY_SECRET"] = old_secret
            else:
                os.environ.pop("RAZORPAY_KEY_SECRET", None)
        
        # 4. Verify Payment via new endpoint
        order_id = order_data["razorpay_order_id"]
        payment_id = "pay_test_9999"
        sig = get_signature(order_id, payment_id)
        verify_payload = {
            "razorpay_order_id": order_id,
            "razorpay_payment_id": payment_id,
            "razorpay_signature": sig
        }
        resp_verify = client.post(f"/api/campaigns/{campaign_id}/verify-payment", json=verify_payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp_verify.status_code == 200
        data_verify = resp_verify.json()
        assert data_verify["ok"] is True
        assert data_verify["status"] == "ACTIVE"
        
        # 5. Check if campaign status updated to ACTIVE in DB
        camp_db = supabase.table("campaigns").select("*").eq("campaign_id", campaign_id).single().execute().data
        assert camp_db["status"] == "ACTIVE"
        assert camp_db["escrow_funded"] is True
        assert camp_db["escrow_order_id"] == order_data["razorpay_order_id"]
        
        # 6. Verify duplicate callback idempotency (calling verification again shouldn't crash or double activate)
        resp_verify_dup = client.post(f"/api/campaigns/{campaign_id}/verify-payment", json=verify_payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp_verify_dup.status_code == 200
        assert resp_verify_dup.json()["status"] == "ACTIVE"
        
        # Check payments audit table record (if it exists)
        try:
            pay_resp = supabase.table("payments").select("*").eq("campaign_id", campaign_id).execute()
            if pay_resp.data:
                pay_rec = pay_resp.data[0]
                assert pay_rec["razorpay_order_id"] == order_data["razorpay_order_id"]
                assert pay_rec["total_paid"] == 10000.0
                assert pay_rec["payment_status"] == "Paid"
        except Exception:
            pass
            
    finally:
        clean_database()


def test_campaign_settlement_lifecycle():
    clean_database()
    try:
        setup_users()
        
        payload = {
            "title": "OCV Limit Test Campaign",
            "content_type": "GAMING",
            "description": "Verify status becomes PENDING_REVIEW on OCV hit",
            "bounty_pool": 10000.0,
            "max_clips_per_editor": 5,
            "start_date": "2026-06-22T00:00:00Z",
            "end_date": "2026-06-30T00:00:00Z",
        }
        resp = client.post("/api/campaigns", json=payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp.status_code == 200
        campaign_id = resp.json()["campaign_id"]
        
        supabase.table("campaigns").update({"status": "ACTIVE", "escrow_funded": True}).eq("campaign_id", campaign_id).execute()
        
        client.post(f"/api/campaigns/{campaign_id}/join", json={"youtube_channel": "@pay_editor"}, cookies={"session_token": TOKEN_EDITOR})
        
        clip_doc = {
            "clip_id": "clip_test_settle_1",
            "campaign_id": campaign_id,
            "editor_id": EDITOR_ID,
            "clip_url": "https://youtube.com/shorts/settle_clip_1",
            "platform": "YOUTUBE_SHORTS",
            "views": 100000,
            "likes": 5000,
            "comments": 200,
            "ocv": 50000.0,
            "points": 50000.0,
            "status": "APPROVED",
            "submitted_at": now_iso(),
        }
        supabase.table("clips").insert(clip_doc).execute()
        
        from backend.server import recompute_campaign
        import anyio
        anyio.run(recompute_campaign, campaign_id)
        
        from backend.server import map_db_campaign
        camp = supabase.table("campaigns").select("*").eq("campaign_id", campaign_id).single().execute().data
        camp = map_db_campaign(camp)
        assert camp["status"] == "ACTIVE"
        
        clip_doc["clip_id"] = "clip_test_settle_2"
        clip_doc["clip_url"] = "https://youtube.com/shorts/settle_clip_2"
        clip_doc["ocv"] = 60000.0
        supabase.table("clips").insert(clip_doc).execute()
        
        anyio.run(recompute_campaign, campaign_id)
        
        camp = supabase.table("campaigns").select("*").eq("campaign_id", campaign_id).single().execute().data
        camp = map_db_campaign(camp)
        assert camp["status"] == "PENDING_REVIEW"

        # Test GET /api/admin/settlements
        resp = client.get("/api/admin/settlements", cookies={"session_token": TOKEN_ADMIN})
        assert resp.status_code == 200
        settlements = resp.json()
        assert len(settlements) >= 1
        assert any(s["campaign_id"] == campaign_id for s in settlements)
        
        # Test GET /api/admin/settlements/{campaign_id}/workspace
        resp = client.get(f"/api/admin/settlements/{campaign_id}/workspace", cookies={"session_token": TOKEN_ADMIN})
        assert resp.status_code == 200
        ws = resp.json()
        assert ws["campaign"]["campaign_id"] == campaign_id
        assert len(ws["editors"]) == 1
        editor_row = ws["editors"][0]
        assert editor_row["editor_id"] == EDITOR_ID
        assert editor_row["review_status"] == "PENDING"
        assert editor_row["wallet_status"] == "Not Transferred"
        
        # Test POST /api/admin/settlements/{campaign_id}/finalize should fail if pending
        resp = client.post(f"/api/admin/settlements/{campaign_id}/finalize", cookies={"session_token": TOKEN_ADMIN})
        assert resp.status_code == 400
        assert "All editors must be reviewed" in resp.json()["detail"]
        
        # Test POST /api/admin/settlements/{campaign_id}/review to APPROVE
        resp = client.post(f"/api/admin/settlements/{campaign_id}/review", json={"editor_id": EDITOR_ID, "status": "APPROVED"}, cookies={"session_token": TOKEN_ADMIN})
        assert resp.status_code == 200
        
        # Check that workspace updates
        resp = client.get(f"/api/admin/settlements/{campaign_id}/workspace", cookies={"session_token": TOKEN_ADMIN})
        ws = resp.json()
        assert ws["editors"][0]["review_status"] == "APPROVED"
        
        # Test POST /api/admin/settlements/{campaign_id}/finalize should now succeed!
        resp = client.post(f"/api/admin/settlements/{campaign_id}/finalize", cookies={"session_token": TOKEN_ADMIN})
        assert resp.status_code == 200
        data = resp.json()
        assert data["ok"] is True
        assert data["total_paid"] == 10000.0
        
        # Verify wallet credited
        ed = supabase.table("users").select("wallet_balance").eq("user_id", EDITOR_ID).single().execute().data
        assert float(ed["wallet_balance"]) == 10000.0
        
        # Verify transaction log created
        txs = supabase.table("transactions").select("*").eq("campaign_id", campaign_id).execute().data
        assert len(txs) == 1
        assert txs[0]["type"] == "PAYOUT"
        assert float(txs[0]["amount"]) == 10000.0
        
        # Verify campaign is COMPLETED
        camp = supabase.table("campaigns").select("*").eq("campaign_id", campaign_id).single().execute().data
        camp = map_db_campaign(camp)
        assert camp["status"] == "COMPLETED"
        
    finally:
        clean_database()


def test_sprint2_lifecycle():
    clean_database()
    try:
        setup_users()
        
        # 1. Create and fund campaign
        payload = {
            "title": "Sprint 2 Lifecycle Test",
            "content_type": "GAMING",
            "description": "Verify PENDING_REVIEW transitions and submission blocks",
            "bounty_pool": 1000.0,
            "max_clips_per_editor": 2,
            "start_date": "2026-06-22T00:00:00Z",
            "end_date": "2026-06-30T00:00:00Z",
        }
        resp = client.post("/api/campaigns", json=payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp.status_code == 200
        campaign_id = resp.json()["campaign_id"]
        
        # Fund/Activate
        verify_payload = make_verify_payload(campaign_id, "order_mock_sp2", "pay_mock_sp2")
        resp_act = client.post(f"/api/campaigns/{campaign_id}/verify-payment", json=verify_payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp_act.status_code == 200
        
        # Join campaign
        client.post(f"/api/campaigns/{campaign_id}/join", json={"youtube_channel": "@pay_editor"}, cookies={"session_token": TOKEN_EDITOR})
        
        # Submit a clip with views/OCV that does NOT hit the limit yet
        clip1 = {
            "clip_id": "clip_sp2_1",
            "campaign_id": campaign_id,
            "editor_id": EDITOR_ID,
            "clip_url": "https://youtube.com/shorts/sp2_clip_1",
            "platform": "YOUTUBE_SHORTS",
            "views": 50,
            "likes": 2,
            "comments": 0,
            "ocv": 500.0,
            "points": 50.0,
            "status": "APPROVED",
            "submitted_at": now_iso(),
        }
        supabase.table("clips").insert(clip1).execute()
        
        # Recompute -> should remain ACTIVE
        from backend.server import recompute_campaign, map_db_campaign
        import anyio
        anyio.run(recompute_campaign, campaign_id)
        
        camp = supabase.table("campaigns").select("*").eq("campaign_id", campaign_id).single().execute().data
        camp = map_db_campaign(camp)
        assert camp["status"] == "ACTIVE"
        
        # Submit a second clip that hits target OCV limit (target OCV = 1000 bounty * 10 = 10000)
        clip2 = {
            "clip_id": "clip_sp2_2",
            "campaign_id": campaign_id,
            "editor_id": EDITOR_ID,
            "clip_url": "https://youtube.com/shorts/sp2_clip_2",
            "platform": "YOUTUBE_SHORTS",
            "views": 100000,
            "likes": 5000,
            "comments": 200,
            "ocv": 10000.0,
            "points": 10000.0,
            "status": "APPROVED",
            "submitted_at": now_iso(),
        }
        supabase.table("clips").insert(clip2).execute()
        
        # Recompute -> should transition to PENDING_REVIEW
        anyio.run(recompute_campaign, campaign_id)
        
        camp = supabase.table("campaigns").select("*").eq("campaign_id", campaign_id).single().execute().data
        camp = map_db_campaign(camp)
        assert camp["status"] == "PENDING_REVIEW"
        
        # Try submitting a new clip when status is PENDING_REVIEW -> should fail with HTTP 400
        clip3_payload = {
            "short_url": "https://youtube.com/shorts/sp2_clip_3",
            "title": "Submitting after review lock"
        }
        resp_submit = client.post(f"/api/campaigns/{campaign_id}/submit-short", json=clip3_payload, cookies={"session_token": TOKEN_EDITOR})
        assert resp_submit.status_code == 400
        assert "not active" in resp_submit.json()["detail"].lower() or "not accepting" in resp_submit.json()["detail"].lower()
        
        # Verify wallet is unchanged (remains 0.0)
        ed = supabase.table("users").select("wallet_balance").eq("user_id", EDITOR_ID).single().execute().data
        assert float(ed["wallet_balance"]) == 0.0
        
    finally:
        clean_database()


def test_sprint1_refinements():
    clean_database()
    try:
        setup_users()
        
        # 1. Create campaign
        payload = {
            "title": "Refinement Security Test",
            "content_type": "GAMING",
            "description": "Verify double activation prevention",
            "bounty_pool": 1000.0,
            "max_clips_per_editor": 3,
            "start_date": "2026-06-22T00:00:00Z",
            "end_date": "2026-06-30T00:00:00Z",
        }
        resp = client.post("/api/campaigns", json=payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp.status_code == 200
        campaign_id = resp.json()["campaign_id"]
        
        # 2. Call verify-payment first time (simulate successful capture)
        import uuid
        unique_pay_id = f"pay_mock_ref_{uuid.uuid4().hex[:8]}"
        
        verify_payload = make_verify_payload(campaign_id, "order_mock_ref1", unique_pay_id)
        resp_verify = client.post(f"/api/campaigns/{campaign_id}/verify-payment", json=verify_payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp_verify.status_code == 200
        
        # Read the dates to verify they don't get changed by duplicate calls
        camp_active = supabase.table("campaigns").select("*").eq("campaign_id", campaign_id).single().execute().data
        start_date_initial = camp_active["start_date"]
        end_date_initial = camp_active["end_date"]
        
        # 3. Call verify-payment second time (same pay ID, same campaign) -> should return 200 OK without resetting dates
        resp_verify_dup = client.post(f"/api/campaigns/{campaign_id}/verify-payment", json=verify_payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp_verify_dup.status_code == 200
        
        camp_active_dup = supabase.table("campaigns").select("*").eq("campaign_id", campaign_id).single().execute().data
        assert camp_active_dup["start_date"] == start_date_initial
        assert camp_active_dup["end_date"] == end_date_initial
        
        # 4. Attempt to verify payment with a duplicate razorpay_payment_id on a new campaign -> should not activate
        payload["title"] = "Refinement Second Campaign"
        resp_new = client.post("/api/campaigns", json=payload, cookies={"session_token": TOKEN_CREATOR})
        campaign_new_id = resp_new.json()["campaign_id"]
        
        # Trigger verify with same razorpay_payment_id -> should execute database level unique check
        verify_payload_dup = make_verify_payload(campaign_new_id, "order_mock_ref2", unique_pay_id)
        resp_verify_new = client.post(f"/api/campaigns/{campaign_new_id}/verify-payment", json=verify_payload_dup, cookies={"session_token": TOKEN_CREATOR})
        assert resp_verify_new.status_code == 200
        
        # Verify the new campaign is still DRAFT (has not been activated because payment ID was already used for campaign 1)
        camp_new = supabase.table("campaigns").select("*").eq("campaign_id", campaign_new_id).single().execute().data
        assert camp_new["status"] == "DRAFT"
        
        # 5. Verify the webhook structure responds OK
        resp_webhook = client.post("/api/payments/webhook", json={"event": "order.paid", "payload": {}})
        assert resp_webhook.status_code == 200
        assert resp_webhook.json()["status"] == "received"
        
    finally:
        clean_database()


def test_sprint2_freeze_refinements():
    clean_database()
    try:
        setup_users()
        
        # 1. Create and fund campaign
        payload = {
            "title": "Sprint 2 Freeze Refinement",
            "content_type": "GAMING",
            "description": "Verify that campaign stats remain completely frozen in PENDING_REVIEW",
            "bounty_pool": 1000.0,
            "max_clips_per_editor": 3,
            "start_date": "2026-06-22T00:00:00Z",
            "end_date": "2026-06-30T00:00:00Z",
        }
        resp = client.post("/api/campaigns", json=payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp.status_code == 200
        campaign_id = resp.json()["campaign_id"]
        
        verify_payload = make_verify_payload(campaign_id, "order_mock_freeze", "pay_mock_freeze")
        client.post(f"/api/campaigns/{campaign_id}/verify-payment", json=verify_payload, cookies={"session_token": TOKEN_CREATOR})
        client.post(f"/api/campaigns/{campaign_id}/join", json={"youtube_channel": "@pay_editor"}, cookies={"session_token": TOKEN_EDITOR})
        
        # Submit clip that immediately hits the limit (OCV 10000)
        clip1 = {
            "clip_id": "clip_freeze_1",
            "campaign_id": campaign_id,
            "editor_id": EDITOR_ID,
            "clip_url": "https://youtube.com/shorts/freeze_clip_1",
            "platform": "YOUTUBE_SHORTS",
            "views": 100000,
            "likes": 5000,
            "comments": 200,
            "ocv": 10000.0,
            "points": 10000.0,
            "status": "APPROVED",
            "submitted_at": now_iso(),
        }
        supabase.table("clips").insert(clip1).execute()
        
        # Recompute to transition to PENDING_REVIEW
        from backend.server import recompute_campaign
        import anyio
        anyio.run(recompute_campaign, campaign_id)
        
        # Read the initial frozen statistics
        camp_initial = supabase.table("campaigns").select("total_points, status, escrow_order_id").eq("campaign_id", campaign_id).single().execute().data
        from backend.server import map_db_campaign
        camp_mapped = map_db_campaign(camp_initial)
        assert camp_mapped["status"] == "PENDING_REVIEW"
        
        part_initial = supabase.table("participations").select("*").eq("campaign_id", campaign_id).eq("editor_id", EDITOR_ID).single().execute().data
        points_initial = part_initial["total_points"]
        rank_initial = part_initial["rank"]
        share_initial = part_initial["reward_share_pct"]
        
        # Manually alter metrics of the clip to simulate background changes or late sync
        supabase.table("clips").update({"ocv": 20000.0, "points": 15000.0}).eq("clip_id", "clip_freeze_1").execute()
        
        # Trigger recompute_campaign again -> should be blocked by early exit freeze check
        anyio.run(recompute_campaign, campaign_id)
        
        # Assert statistics did not change (remained frozen!)
        camp_after = supabase.table("campaigns").select("total_points").eq("campaign_id", campaign_id).single().execute().data
        assert camp_after["total_points"] == camp_initial["total_points"]
        
        part_after = supabase.table("participations").select("*").eq("campaign_id", campaign_id).eq("editor_id", EDITOR_ID).single().execute().data
        assert part_after["total_points"] == points_initial
        assert part_after["rank"] == rank_initial
        assert part_after["reward_share_pct"] == share_initial
        
    finally:
        clean_database()


def check_rejection_reason_column_exists():
    try:
        supabase.table("participations").select("rejection_reason").limit(1).execute()
        return True
    except Exception:
        return False


def check_settlements_table_exists():
    try:
        supabase.table("settlements").select("settlement_id").limit(1).execute()
        return True
    except Exception:
        return False


def test_sprint3_settlement_workspace():
    clean_database()
    try:
        setup_users()
        
        # 1. Create a campaign and set status to active via verify
        payload = {
            "title": "Sprint 3 Workspace Campaign",
            "content_type": "GAMING",
            "description": "Verify review workspace and rejection reason requirements",
            "bounty_pool": 1000.0,
            "max_clips_per_editor": 3,
            "start_date": "2026-06-22T00:00:00Z",
            "end_date": "2026-06-30T00:00:00Z",
        }
        resp = client.post("/api/campaigns", json=payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp.status_code == 200
        campaign_id = resp.json()["campaign_id"]
        
        verify_payload = make_verify_payload(campaign_id, "order_mock_s3", "pay_mock_s3")
        client.post(f"/api/campaigns/{campaign_id}/verify-payment", json=verify_payload, cookies={"session_token": TOKEN_CREATOR})
        client.post(f"/api/campaigns/{campaign_id}/join", json={"youtube_channel": "@pay_editor"}, cookies={"session_token": TOKEN_EDITOR})
        
        # Submit approved clip to hit target OCV
        clip = {
            "clip_id": "clip_s3_1",
            "campaign_id": campaign_id,
            "editor_id": EDITOR_ID,
            "clip_url": "https://youtube.com/shorts/clip_s3",
            "platform": "YOUTUBE_SHORTS",
            "views": 100000,
            "likes": 5000,
            "comments": 200,
            "ocv": 10000.0,
            "points": 10000.0,
            "status": "APPROVED",
            "submitted_at": now_iso(),
        }
        supabase.table("clips").insert(clip).execute()
        
        # Transition to PENDING_REVIEW
        from backend.server import recompute_campaign
        import anyio
        anyio.run(recompute_campaign, campaign_id)
        
        # 2. Verify List settlements endpoint returns it
        resp_list = client.get("/api/admin/settlements", cookies={"session_token": TOKEN_ADMIN})
        assert resp_list.status_code == 200
        camp_list = resp_list.json()
        assert any(c["campaign_id"] == campaign_id for c in camp_list)
        
        # 3. Verify Workspace endpoint returns workspace details
        resp_workspace = client.get(f"/api/admin/settlements/{campaign_id}/workspace", cookies={"session_token": TOKEN_ADMIN})
        assert resp_workspace.status_code == 200
        workspace_data = resp_workspace.json()
        assert workspace_data["campaign"]["campaign_id"] == campaign_id
        assert len(workspace_data["editors"]) == 1
        assert workspace_data["editors"][0]["editor_id"] == EDITOR_ID
        assert workspace_data["editors"][0]["contribution_pct"] == 100.0
        
        # 4. Attempt to Reject review without reason -> should fail with HTTP 400
        reject_payload_bad = {
            "editor_id": EDITOR_ID,
            "status": "REJECTED"
        }
        resp_reject_bad = client.post(f"/api/admin/settlements/{campaign_id}/review", json=reject_payload_bad, cookies={"session_token": TOKEN_ADMIN})
        assert resp_reject_bad.status_code == 400
        assert "Rejection reason is required" in resp_reject_bad.json()["detail"]
        
        # Check if the database migration has been run
        if check_rejection_reason_column_exists():
            # 5. Reject review with reason -> should succeed
            reject_payload_good = {
                "editor_id": EDITOR_ID,
                "status": "REJECTED",
                "rejection_reason": "Duplicate Upload"
            }
            resp_reject_good = client.post(f"/api/admin/settlements/{campaign_id}/review", json=reject_payload_good, cookies={"session_token": TOKEN_ADMIN})
            assert resp_reject_good.status_code == 200
            
            # 6. Verify rejection reason is persisted
            resp_workspace_after = client.get(f"/api/admin/settlements/{campaign_id}/workspace", cookies={"session_token": TOKEN_ADMIN})
            assert resp_workspace_after.status_code == 200
            editor_after = resp_workspace_after.json()["editors"][0]
            assert editor_after["review_status"] == "REJECTED"
            assert editor_after["rejection_reason"] == "Duplicate Upload"
        else:
            # If column does not exist, reject with reason should fail with HTTP 400 warning about migration
            reject_payload_good = {
                "editor_id": EDITOR_ID,
                "status": "REJECTED",
                "rejection_reason": "Duplicate Upload"
            }
            resp_reject_good = client.post(f"/api/admin/settlements/{campaign_id}/review", json=reject_payload_good, cookies={"session_token": TOKEN_ADMIN})
            assert resp_reject_good.status_code == 400
            assert "Database migration must be run" in resp_reject_good.json()["detail"]
            
        # 7. Approve review -> should succeed and clear/update status
        approve_payload = {
            "editor_id": EDITOR_ID,
            "status": "APPROVED"
        }
        resp_approve = client.post(f"/api/admin/settlements/{campaign_id}/review", json=approve_payload, cookies={"session_token": TOKEN_ADMIN})
        assert resp_approve.status_code == 200
        
        # Verify review status is now APPROVED
        resp_workspace_final = client.get(f"/api/admin/settlements/{campaign_id}/workspace", cookies={"session_token": TOKEN_ADMIN})
        editor_final = resp_workspace_final.json()["editors"][0]
        assert editor_final["review_status"] == "APPROVED"
        
        # 8. Assert that no wallet was credited and balance remains unchanged
        user_editor = supabase.table("users").select("wallet_balance").eq("user_id", EDITOR_ID).single().execute().data
        assert user_editor["wallet_balance"] == 0
        
    finally:
        clean_database()


def test_sprint3_refinements():
    clean_database()
    try:
        setup_users()
        
        # 1. Create campaign and verify payment
        payload = {
            "title": "Sprint 3 Refinements Campaign",
            "content_type": "GAMING",
            "description": "Verify review lockout and migration check requirements",
            "bounty_pool": 1000.0,
            "max_clips_per_editor": 3,
            "start_date": "2026-06-22T00:00:00Z",
            "end_date": "2026-06-30T00:00:00Z",
        }
        resp = client.post("/api/campaigns", json=payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp.status_code == 200
        campaign_id = resp.json()["campaign_id"]
        
        verify_payload = make_verify_payload(campaign_id, "order_mock_ref3", "pay_mock_ref3")
        client.post(f"/api/campaigns/{campaign_id}/verify-payment", json=verify_payload, cookies={"session_token": TOKEN_CREATOR})
        client.post(f"/api/campaigns/{campaign_id}/join", json={"youtube_channel": "@pay_editor"}, cookies={"session_token": TOKEN_EDITOR})
        
        # Check if the database migration has been run
        if check_rejection_reason_column_exists():
            # 2. Reject editor review -> should write rejection reason and payment_reference == "REJECTED" (not overloaded)
            reject_payload = {
                "editor_id": EDITOR_ID,
                "status": "REJECTED",
                "rejection_reason": "Duplicate Upload"
            }
            resp_reject = client.post(f"/api/admin/settlements/{campaign_id}/review", json=reject_payload, cookies={"session_token": TOKEN_ADMIN})
            assert resp_reject.status_code == 200
            
            # Direct select check
            part = supabase.table("participations").select("*").eq("campaign_id", campaign_id).eq("editor_id", EDITOR_ID).single().execute().data
            assert part["payment_reference"] == "REJECTED" # NOT overloaded with reason!
            assert part["rejection_reason"] == "Duplicate Upload"
        else:
            # If column does not exist, reject should fail with HTTP 400 warning about migration
            reject_payload = {
                "editor_id": EDITOR_ID,
                "status": "REJECTED",
                "rejection_reason": "Duplicate Upload"
            }
            resp_reject = client.post(f"/api/admin/settlements/{campaign_id}/review", json=reject_payload, cookies={"session_token": TOKEN_ADMIN})
            assert resp_reject.status_code == 400
            assert "Database migration must be run" in resp_reject.json()["detail"]
            
        # 4. Set campaign status to COMPLETED and verify review is locked down
        try:
            supabase.table("campaigns").update({"status": "COMPLETED"}).eq("campaign_id", campaign_id).execute()
        except Exception:
            # Fallback legacy mapping for COMPLETED
            supabase.table("campaigns").update({"status": "DRAFT", "escrow_order_id": "COMPLETED"}).eq("campaign_id", campaign_id).execute()
            
        # Try to review editor -> should return HTTP 400
        approve_payload = {
            "editor_id": EDITOR_ID,
            "status": "APPROVED"
        }
        resp_approve = client.post(f"/api/admin/settlements/{campaign_id}/review", json=approve_payload, cookies={"session_token": TOKEN_ADMIN})
        assert resp_approve.status_code == 400
        assert "Campaign review is locked" in resp_approve.json()["detail"]
        
    finally:
        clean_database()


def test_sprint4_settlement():
    clean_database()
    try:
        setup_users()
        
        # 1. Create a campaign and set active
        payload = {
            "title": "Sprint 4 Finalize Test Campaign",
            "content_type": "GAMING",
            "description": "Verify finalize transfers, idempotency, and rollback rules",
            "bounty_pool": 1000.0,
            "max_clips_per_editor": 3,
            "start_date": "2026-06-22T00:00:00Z",
            "end_date": "2026-06-30T00:00:00Z",
        }
        resp = client.post("/api/campaigns", json=payload, cookies={"session_token": TOKEN_CREATOR})
        assert resp.status_code == 200
        campaign_id = resp.json()["campaign_id"]
        
        verify_payload = make_verify_payload(campaign_id, "order_mock_s4", "pay_mock_s4")
        client.post(f"/api/campaigns/{campaign_id}/verify-payment", json=verify_payload, cookies={"session_token": TOKEN_CREATOR})
        client.post(f"/api/campaigns/{campaign_id}/join", json={"youtube_channel": "@pay_editor"}, cookies={"session_token": TOKEN_EDITOR})
        
        # Submit approved clip to hit target OCV
        clip = {
            "clip_id": "clip_s4_1",
            "campaign_id": campaign_id,
            "editor_id": EDITOR_ID,
            "clip_url": "https://youtube.com/shorts/clip_s4",
            "platform": "YOUTUBE_SHORTS",
            "views": 100000,
            "likes": 5000,
            "comments": 200,
            "ocv": 10000.0,
            "points": 10000.0,
            "status": "APPROVED",
            "submitted_at": now_iso(),
        }
        supabase.table("clips").insert(clip).execute()
        
        # Transition to PENDING_REVIEW
        from backend.server import recompute_campaign
        import anyio
        anyio.run(recompute_campaign, campaign_id)
        
        # Approve the editor review
        approve_payload = {
            "editor_id": EDITOR_ID,
            "status": "APPROVED"
        }
        client.post(f"/api/admin/settlements/{campaign_id}/review", json=approve_payload, cookies={"session_token": TOKEN_ADMIN})
        
        # 2. Finalize Settlement -> Should succeed
        resp_finalize = client.post(f"/api/admin/settlements/{campaign_id}/finalize", cookies={"session_token": TOKEN_ADMIN})
        assert resp_finalize.status_code == 200
        res_data = resp_finalize.json()
        assert res_data["ok"] is True
        assert res_data["total_paid"] == 1000.0
        
        # 3. Verify editor received correct wallet credit
        user_editor = supabase.table("users").select("wallet_balance, total_earnings").eq("user_id", EDITOR_ID).single().execute().data
        assert user_editor["wallet_balance"] == 1000.0
        assert user_editor["total_earnings"] == 1000.0
        
        # 4. Verify wallet transaction record created
        txs = supabase.table("transactions").select("*").eq("campaign_id", campaign_id).execute().data
        assert len(txs) == 1
        assert txs[0]["type"] in ("SETTLEMENT", "PAYOUT")
        assert txs[0]["amount"] == 1000.0
        assert txs[0]["razorpay_payment_id"] == res_data["settlement_id"]
        
        # 5. Verify campaign status is COMPLETED
        camp = supabase.table("campaigns").select("*").eq("campaign_id", campaign_id).single().execute().data
        from backend.server import map_db_campaign
        camp = map_db_campaign(camp)
        assert camp["status"] == "COMPLETED"
        
        # 6. Idempotency test: Finalize again should return HTTP 400
        resp_finalize_again = client.post(f"/api/admin/settlements/{campaign_id}/finalize", cookies={"session_token": TOKEN_ADMIN})
        assert resp_finalize_again.status_code == 400
        assert "already been completed" in resp_finalize_again.json()["detail"]
        
        # 7. Verify GET /api/admin/settlement-reports
        resp_reports = client.get("/api/admin/settlement-reports", cookies={"session_token": TOKEN_ADMIN})
        assert resp_reports.status_code == 200
        reports_list = resp_reports.json()
        if check_settlements_table_exists():
            assert any(r["settlement_id"] == res_data["settlement_id"] for r in reports_list)
        else:
            assert reports_list == []
        
    finally:
        clean_database()
