import pytest
import os
import uuid
import datetime
from fastapi.testclient import TestClient
from backend.server import app, supabase

client = TestClient(app)

def now_iso():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

def future_iso():
    return (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=7)).isoformat()

@pytest.fixture
def test_data():
    admin_id = f"usr_admin_{uuid.uuid4().hex[:8]}"
    creator_id = f"usr_creator_{uuid.uuid4().hex[:8]}"
    editor1_id = f"usr_ed1_{uuid.uuid4().hex[:8]}"
    editor2_id = f"usr_ed2_{uuid.uuid4().hex[:8]}"

    u_admin = f"admin_{uuid.uuid4().hex[:4]}"
    u_creator = f"creator_{uuid.uuid4().hex[:4]}"
    u_ed1 = f"ed1_{uuid.uuid4().hex[:4]}"
    u_ed2 = f"ed2_{uuid.uuid4().hex[:4]}"

    # Insert Users
    users = [
        {"user_id": admin_id, "name": "Admin User", "username": u_admin, "email": f"{u_admin}@test.com", "role": "ADMIN", "wallet_balance": 0.0, "total_earnings": 0.0},
        {"user_id": creator_id, "name": "Creator User", "username": u_creator, "email": f"{u_creator}@test.com", "role": "CREATOR", "wallet_balance": 0.0, "total_earnings": 0.0},
        {"user_id": editor1_id, "name": "Editor One", "username": u_ed1, "email": f"{u_ed1}@test.com", "role": "EDITOR", "wallet_balance": 100.0, "total_earnings": 50.0},
        {"user_id": editor2_id, "name": "Editor Two", "username": u_ed2, "email": f"{u_ed2}@test.com", "role": "EDITOR", "wallet_balance": 50.0, "total_earnings": 0.0},
    ]
    supabase.table("users").insert(users).execute()

    # Insert Session for Admin in 'sessions' table
    admin_token = f"tok_admin_{uuid.uuid4().hex[:16]}"
    supabase.table("sessions").insert({
        "session_token": admin_token,
        "user_id": admin_id,
        "expires_at": future_iso(),
        "created_at": now_iso()
    }).execute()

    # Insert Campaign in PENDING_REVIEW (using status DRAFT and escrow_order_id PENDING_REVIEW for db constraint compatibility)
    camp_id = f"cmp_s3_{uuid.uuid4().hex[:8]}"
    campaign = {
        "campaign_id": camp_id,
        "title": "Sprint 3 Review Campaign",
        "creator_id": creator_id,
        "status": "DRAFT",
        "escrow_order_id": "PENDING_REVIEW",
        "bounty_pool": 1000.0,
        "total_points": 100.0,
        "created_at": now_iso()
    }
    supabase.table("campaigns").insert(campaign).execute()

    # Insert Participations
    part1_id = f"prt_s3_1_{uuid.uuid4().hex[:8]}"
    part2_id = f"prt_s3_2_{uuid.uuid4().hex[:8]}"
    parts = [
        {"participation_id": part1_id, "campaign_id": camp_id, "editor_id": editor1_id, "payout_status": "PENDING", "rank": 1, "reward_share_pct": 60.0},
        {"participation_id": part2_id, "campaign_id": camp_id, "editor_id": editor2_id, "payout_status": "PENDING", "rank": 2, "reward_share_pct": 40.0},
    ]
    supabase.table("participations").insert(parts).execute()

    # Insert Clips
    clip1_id = f"clp_s3_1_{uuid.uuid4().hex[:8]}"
    clip2_id = f"clp_s3_2_{uuid.uuid4().hex[:8]}"
    clip3_id = f"clp_s3_3_{uuid.uuid4().hex[:8]}"
    clips = [
        {"clip_id": clip1_id, "campaign_id": camp_id, "editor_id": editor1_id, "platform": "YOUTUBE_SHORTS", "clip_url": "https://youtube.com/shorts/s3_1", "views": 5000, "likes": 500, "comments": 50, "ocv": 600.0, "status": "APPROVED", "is_deleted": False, "submitted_at": now_iso()},
        {"clip_id": clip2_id, "campaign_id": camp_id, "editor_id": editor1_id, "platform": "TIKTOK", "clip_url": "https://tiktok.com/@test/video/1", "views": 2000, "likes": 200, "comments": 20, "ocv": 200.0, "status": "APPROVED", "is_deleted": False, "submitted_at": now_iso()},
        {"clip_id": clip3_id, "campaign_id": camp_id, "editor_id": editor2_id, "platform": "INSTAGRAM_REELS", "clip_url": "https://instagram.com/reel/1", "views": 3000, "likes": 300, "comments": 30, "ocv": 400.0, "status": "APPROVED", "is_deleted": False, "submitted_at": now_iso()},
    ]
    supabase.table("clips").insert(clips).execute()

    yield {
        "admin_id": admin_id,
        "admin_token": admin_token,
        "creator_id": creator_id,
        "editor1_id": editor1_id,
        "editor2_id": editor2_id,
        "campaign_id": camp_id,
        "part1_id": part1_id,
        "part2_id": part2_id,
        "clip1_id": clip1_id,
        "clip2_id": clip2_id,
        "clip3_id": clip3_id,
    }

    # Cleanup
    try:
        supabase.table("clips").delete().eq("campaign_id", camp_id).execute()
        supabase.table("participations").delete().eq("campaign_id", camp_id).execute()
        supabase.table("settlements").delete().eq("campaign_id", camp_id).execute()
        supabase.table("transactions").delete().eq("campaign_id", camp_id).execute()
        supabase.table("campaigns").delete().eq("campaign_id", camp_id).execute()
        supabase.table("sessions").delete().eq("user_id", admin_id).execute()
        supabase.table("users").delete().in_("user_id", [admin_id, creator_id, editor1_id, editor2_id]).execute()
    except Exception:
        pass


def test_admin_list_settlements_filter(test_data):
    cookies = {"session_token": test_data["admin_token"]}
    response = client.get("/api/admin/settlements", cookies=cookies)
    assert response.status_code == 200
    data = response.json()
    assert isinstance(data, list)
    camp_ids = [c["campaign_id"] for c in data]
    assert test_data["campaign_id"] in camp_ids


def test_admin_get_workspace_and_clip_review(test_data):
    cookies = {"session_token": test_data["admin_token"]}
    camp_id = test_data["campaign_id"]
    clip2_id = test_data["clip2_id"]

    # 1. Fetch workspace before clip rejection
    ws_resp1 = client.get(f"/api/admin/settlements/{camp_id}/workspace", cookies=cookies)
    assert ws_resp1.status_code == 200
    ws1 = ws_resp1.json()
    assert ws1["campaign"]["campaign_id"] == camp_id
    assert ws1["campaign"]["total_ocv"] == 1200.0  # 600 + 200 + 400

    ed1_data1 = next(e for e in ws1["editors"] if e["editor_id"] == test_data["editor1_id"])
    assert ed1_data1["ocv_generated"] == 800.0  # 600 + 200
    assert ed1_data1["accepted_clips"] == 2

    # 2. Reject clip2 (editor1's second clip) with a reason
    rev_resp = client.post(
        f"/api/admin/settlements/{camp_id}/clips/{clip2_id}/review",
        json={"status": "REJECTED", "rejection_reason": "Low Engagement / Bot Views"},
        cookies=cookies
    )
    assert rev_resp.status_code == 200
    assert rev_resp.json()["status"] == "REJECTED"

    # 3. Fetch workspace after clip rejection -> dynamic recalculation verified!
    ws_resp2 = client.get(f"/api/admin/settlements/{camp_id}/workspace", cookies=cookies)
    assert ws_resp2.status_code == 200
    ws2 = ws_resp2.json()
    assert ws2["campaign"]["total_ocv"] == 1000.0  # 1200 - 200 = 1000

    ed1_data2 = next(e for e in ws2["editors"] if e["editor_id"] == test_data["editor1_id"])
    assert ed1_data2["ocv_generated"] == 600.0  # 800 - 200 = 600
    assert ed1_data2["accepted_clips"] == 1
    assert ed1_data2["rejected_clips"] == 1


def test_admin_review_editor_and_finalize_settlement(test_data):
    cookies = {"session_token": test_data["admin_token"]}
    camp_id = test_data["campaign_id"]
    ed1_id = test_data["editor1_id"]
    ed2_id = test_data["editor2_id"]

    # 1. Review editors: approve ed1, reject ed2
    r1 = client.post(f"/api/admin/settlements/{camp_id}/review", json={"editor_id": ed1_id, "status": "APPROVED"}, cookies=cookies)
    assert r1.status_code == 200

    r2 = client.post(f"/api/admin/settlements/{camp_id}/review", json={"editor_id": ed2_id, "status": "REJECTED", "rejection_reason": "Violated Campaign Rules"}, cookies=cookies)
    assert r2.status_code == 200

    # 2. Finalize settlement
    fin_resp = client.post(f"/api/admin/settlements/{camp_id}/finalize", cookies=cookies)
    assert fin_resp.status_code == 200
    fin_data = fin_resp.json()
    assert fin_data["ok"] is True
    assert fin_data["approved_editors_count"] == 1
    assert fin_data["rejected_editors_count"] == 1

    # 3. Verify user wallet balances were credited for approved editor
    ed1_db = supabase.table("users").select("wallet_balance, total_earnings").eq("user_id", ed1_id).single().execute().data
    assert ed1_db["wallet_balance"] > 100.0  # Originally 100.0, credited with approved reward
    assert ed1_db["total_earnings"] > 50.0   # Originally 50.0, credited with approved reward

    ed2_db = supabase.table("users").select("wallet_balance, total_earnings").eq("user_id", ed2_id).single().execute().data
    assert ed2_db["wallet_balance"] == 50.0  # Unchanged
    assert ed2_db["total_earnings"] == 0.0   # Unchanged

    # 4. Verify campaign status is COMPLETED or mapped to COMPLETED
    camp_db = supabase.table("campaigns").select("status, escrow_order_id").eq("campaign_id", camp_id).single().execute().data
    assert camp_db["status"] == "COMPLETED" or camp_db.get("escrow_order_id") == "COMPLETED"

    # 5. Idempotency test: Repeat settlement attempt must fail
    repeat_resp = client.post(f"/api/admin/settlements/{camp_id}/finalize", cookies=cookies)
    assert repeat_resp.status_code == 400
    assert "already been completed" in repeat_resp.json()["detail"]
