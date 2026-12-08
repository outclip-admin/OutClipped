"""Isolated Phase 2 Work Packages A-D verification tests (in-memory fake Supabase, zero network)."""
# done by freebuff
import os
import sys
from pathlib import Path

import anyio
import pytest
from fastapi.testclient import TestClient

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("SUPABASE_URL", "https://isolated-test.supabase.invalid")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "isolated-test-key")

import deps  # noqa: E402
import routers.admin as admin_module  # noqa: E402
import routers.campaigns as campaigns_module  # noqa: E402
from deps import CANONICAL_CAMPAIGN_STATUSES, map_db_campaign  # noqa: E402
from ocv_calculator import calculate_ocv_metrics  # noqa: E402
from server import app  # noqa: E402
from tests.test_p01a2_channel_verification import (  # noqa: E402
    CAMPAIGN_ID,
    CHAN_A1,
    CREATOR_ID,
    EDITOR_A_ID,
    EDITOR_B_ID,
    TOKEN_A,
    TOKEN_B,
    _headers,
    _mock_yt,
    _yt_video_payload,
    p01a2_env,
)

ADMIN_ID = "usr_p2_admin"
TOKEN_ADMIN = "sess_p2_admin"
TOKEN_CREATOR = "sess_p2_creator"


def _seed_admin_and_creator_sessions(fake_db, monkeypatch) -> None:
    from datetime import datetime, timedelta, timezone

    now = datetime.now(timezone.utc)
    exp = (now + timedelta(days=7)).isoformat()
    expanded = set(deps.FOUNDER_ALLOWLIST_EMAILS) | {"creator.p2@example.com", "admin.p2@example.com"}
    monkeypatch.setattr(deps, "FOUNDER_ALLOWLIST_EMAILS", frozenset(expanded))
    monkeypatch.setattr(admin_module, "supabase", fake_db)
    fake_db.tables["users"].extend([
        {
            "user_id": CREATOR_ID,
            "email": "creator.p2@example.com",
            "name": "Creator P2",
            "username": "creator_p2",
            "role": "CREATOR",
            "created_at": now.isoformat(),
        },
        {
            "user_id": ADMIN_ID,
            "email": "admin.p2@example.com",
            "name": "Admin P2",
            "username": "admin_p2",
            "role": "ADMIN",
            "created_at": now.isoformat(),
        },
    ])
    fake_db.tables["sessions"].extend([
        {"session_token": TOKEN_CREATOR, "user_id": CREATOR_ID, "expires_at": exp, "created_at": now.isoformat()},
        {"session_token": TOKEN_ADMIN, "user_id": ADMIN_ID, "expires_at": exp, "created_at": now.isoformat()},
    ])


def test_p2_migration_files_are_present_and_canonical():
    mig = (BACKEND_DIR / "migrations" / "p2_baseline_and_status.sql").read_text(encoding="utf-8")
    for tbl in ("users", "sessions", "campaigns", "participations", "clips", "creator_applications", "files"):
        assert f"CREATE TABLE IF NOT EXISTS public.{tbl}" in mig
    for status in (
        "DRAFT", "PENDING_APPROVAL", "AWAITING_FUNDING", "ACTIVE",
        "PAUSED", "PENDING_REVIEW", "COMPLETED", "CANCELLED", "REJECTED",
    ):
        assert f"'{status}'" in mig
    assert "last_synced_at" in mig
    assert "min_duration_days" in mig
    assert "early_close_penalty_pct" in mig

    idx_sql = (BACKEND_DIR / "migrations" / "add_performance_indexes.sql").read_text(encoding="utf-8")
    assert "(campaign_id, user_id)" not in idx_sql
    assert "(campaign_id, editor_id)" in idx_sql

    assert not hasattr(deps, "calc_points")
    assert not hasattr(deps, "RETENTION_MULTIPLIERS")
    assert not hasattr(deps, "ENGAGEMENT_MULTIPLIERS")


def test_campaign_create_update_status_and_admin_pending_contracts(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_admin_and_creator_sessions(fake_db, monkeypatch)

    create_resp = client.post(
        "/api/campaigns",
        headers=_headers(TOKEN_CREATOR),
        json={
            "title": "P2 Contract Campaign",
            "content_type": "GAMING",
            "description": "Testing Phase 2 baseline",
            "bounty_pool": 5000.0,
            "min_duration_days": 14,
            "early_close_penalty_pct": 25.0,
        },
    )
    assert create_resp.status_code == 200, create_resp.text
    created = create_resp.json()
    cid = created["campaign_id"]
    assert created["min_duration_days"] == 14
    assert created["early_close_penalty_pct"] == 25.0

    patch_resp = client.patch(
        f"/api/campaigns/{cid}",
        headers=_headers(TOKEN_CREATOR),
        json={
            "title": "P2 Updated Campaign",
            "content_type": "GAMING",
            "description": "Updated",
            "bounty_pool": 6000.0,
            "min_duration_days": 10,
            "early_close_penalty_pct": 15.0,
        },
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["min_duration_days"] == 10
    assert patch_resp.json()["early_close_penalty_pct"] == 15.0

    # Put campaign into AWAITING_FUNDING with a real reference in escrow_order_id
    db_row = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == cid)
    db_row["status"] = "AWAITING_FUNDING"
    db_row["escrow_order_id"] = "REF_KEEP_123"

    pending_resp = client.get("/api/admin/pending-campaigns", headers=_headers(TOKEN_ADMIN))
    assert pending_resp.status_code == 200
    assert any(c["campaign_id"] == cid for c in pending_resp.json())

    approve_resp = client.post(
        f"/api/admin/campaigns/{cid}/approval-decision",
        headers=_headers(TOKEN_ADMIN),
        json={"decision": "APPROVE"},
    )
    assert approve_resp.status_code == 200
    assert db_row["status"] == "ACTIVE"
    assert db_row["escrow_order_id"] == "REF_KEEP_123"

    # Admin pause / pending_review writes canonical status directly without touching escrow_order_id
    st_resp = client.post(
        f"/api/admin/campaigns/{cid}/status",
        headers=_headers(TOKEN_ADMIN),
        json={"status": "PENDING_REVIEW"},
    )
    assert st_resp.status_code == 200
    assert db_row["status"] == "PENDING_REVIEW"
    assert db_row["escrow_order_id"] == "REF_KEEP_123"

    sq_resp = client.get("/api/admin/settlement-queue", headers=_headers(TOKEN_ADMIN))
    assert sq_resp.status_code == 200
    assert any(c["campaign_id"] == cid for c in sq_resp.json())


def test_enrolled_editor_visibility_clip_freeze_leaderboard_rank_and_snapshot(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_admin_and_creator_sessions(fake_db, monkeypatch)
    fake_db.tables["social_accounts"].append({
        "id": "sa_a1", "user_id": EDITOR_A_ID, "platform": "youtube", "account_id": CHAN_A1,
        "account_name": "Editor A", "account_handle": "@editor_a", "verified": True,
    })
    _mock_yt(monkeypatch, video_map={"VidP2Test01": _yt_video_payload("VidP2Test01", CHAN_A1)})

    # Editor A is already joined to CAMPAIGN_ID in p01a2_env; Editor B is NOT joined
    sub_resp = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": "https://youtube.com/shorts/VidP2Test01"},
    )
    assert sub_resp.status_code == 200, sub_resp.text
    clip_id = sub_resp.json()["clip_id"]

    # Participation snapshot was synced by POST /api/clips (consolidated with submit-short)
    part_a = next(p for p in fake_db.tables["participations"] if p["campaign_id"] == CAMPAIGN_ID and p["editor_id"] == EDITOR_A_ID)
    assert part_a["views"] == 500
    assert part_a["clip_url"] == "https://youtube.com/shorts/VidP2Test01"

    # Leaderboard includes explicit rank and sorts by total_ocv descending
    lb_resp = client.get(f"/api/leaderboard/campaign/{CAMPAIGN_ID}", headers=_headers(TOKEN_A))
    assert lb_resp.status_code == 200
    lb = lb_resp.json()
    assert lb[0]["rank"] == 1
    assert lb[0]["editor"]["user_id"] == EDITOR_A_ID

    # Campaign list & detail include clip_count and total_views
    list_resp = client.get("/api/campaigns", headers=_headers(TOKEN_A))
    assert list_resp.status_code == 200
    camp_item = next(c for c in list_resp.json() if c["campaign_id"] == CAMPAIGN_ID)
    assert camp_item["clip_count"] == 1
    assert camp_item["total_views"] == 500

    detail_resp = client.get(f"/api/campaigns/{CAMPAIGN_ID}", headers=_headers(TOKEN_A))
    assert detail_resp.status_code == 200
    assert detail_resp.json()["clip_count"] == 1

    # Move campaign to PENDING_REVIEW: enrolled Editor A can read it, non-enrolled Editor B gets 403, and clip delete is frozen
    camp_row = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == CAMPAIGN_ID)
    camp_row["status"] = "PENDING_REVIEW"

    assert client.get(f"/api/campaigns/{CAMPAIGN_ID}", headers=_headers(TOKEN_A)).status_code == 200
    assert client.get(f"/api/campaigns/{CAMPAIGN_ID}", headers=_headers(TOKEN_B)).status_code == 403

    enrolled_list = client.get("/api/campaigns?enrolled=true", headers=_headers(TOKEN_A))
    assert enrolled_list.status_code == 200
    assert any(c["campaign_id"] == CAMPAIGN_ID for c in enrolled_list.json())

    del_frozen = client.delete(f"/api/clips/{clip_id}", headers=_headers(TOKEN_A))
    assert del_frozen.status_code == 400

    # COMPLETED campaigns stay readable for enrolled editors only, and their clips stay frozen too
    camp_row["status"] = "COMPLETED"
    assert client.get(f"/api/campaigns/{CAMPAIGN_ID}", headers=_headers(TOKEN_A)).status_code == 200
    assert client.get(f"/api/campaigns/{CAMPAIGN_ID}", headers=_headers(TOKEN_B)).status_code == 403
    completed_list = client.get("/api/campaigns?enrolled=true", headers=_headers(TOKEN_A))
    assert completed_list.status_code == 200
    assert any(c["campaign_id"] == CAMPAIGN_ID for c in completed_list.json())
    assert client.delete(f"/api/clips/{clip_id}", headers=_headers(TOKEN_A)).status_code == 400

    # Cancelled campaign is excluded from Editor A's active_campaigns and pending_earnings on dashboard
    camp_row["status"] = "CANCELLED"
    dash_resp = client.get("/api/dashboard", headers=_headers(TOKEN_A))
    assert dash_resp.status_code == 200
    dash = dash_resp.json()
    assert dash["active_campaigns"] == []
    assert dash["stats"]["pending_earnings"] == 0.0
    assert "tier_info" in dash["stats"]


def test_profile_talent_and_ocv_preview_contracts(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_admin_and_creator_sessions(fake_db, monkeypatch)

    # Update editor display_name and socials.niches -> syncs name & display_name
    upd = client.put(
        "/api/auth/profile",
        headers=_headers(TOKEN_A),
        json={"display_name": "Updated Editor A", "socials": {"niches": ["Documentary", "Gaming"]}},
    )
    assert upd.status_code == 200
    assert upd.json()["name"] == "Updated Editor A"
    assert upd.json()["display_name"] == "Updated Editor A"

    # Seed one active clip with OCV=25 -> PLATINUM tier
    fake_db.tables["clips"].append({
        "clip_id": "cl_p2_prof",
        "campaign_id": CAMPAIGN_ID,
        "editor_id": EDITOR_A_ID,
        "platform": "YOUTUBE_SHORTS",
        "clip_url": "https://youtube.com/shorts/VidP2Prof01",
        "views": 2500,
        "likes": 100,
        "comments": 10,
        "ocv": 25.0,
        "points": 25.0,
        "is_deleted": False,
        "status": "APPROVED",
    })

    # Public editor profile preserves campaign_history and returns lifetime_ocv + tier_info
    ed_user = next(u for u in fake_db.tables["users"] if u["user_id"] == EDITOR_A_ID)
    pub_ed = client.get(f"/api/profile/by-id/{ed_user['user_id']}", headers=_headers(TOKEN_CREATOR))
    assert pub_ed.status_code == 200
    pub_ed_json = pub_ed.json()
    assert "campaign_history" in pub_ed_json and len(pub_ed_json["campaign_history"]) >= 1
    assert pub_ed_json["lifetime_ocv"] == 25.0
    assert pub_ed_json["tier"] == "PLATINUM"

    # Creator profile includes creator_stats and creator-owned campaign_history
    cr_prof = client.get("/api/profile/me/full", headers=_headers(TOKEN_CREATOR))
    assert cr_prof.status_code == 200
    cr_json = cr_prof.json()
    assert cr_json["creator_stats"]["campaigns_created"] >= 1
    assert len(cr_json["campaign_history"]) >= 1

    # Talent matches socials.niches and computes tier from lifetime_ocv (PLATINUM for 25.0 OCV, even when lifetime_points=0)
    tal_resp = client.get("/api/talent?niche=documentary&tier=PLATINUM", headers=_headers(TOKEN_CREATOR))
    assert tal_resp.status_code == 200
    tal_ids = [t["user_id"] for t in tal_resp.json()]
    assert EDITOR_A_ID in tal_ids

    # Admin editors endpoint includes authoritative lifetime_ocv
    adm_eds = client.get("/api/admin/editors", headers=_headers(TOKEN_ADMIN))
    assert adm_eds.status_code == 200
    ed_row = next(e for e in adm_eds.json() if e["user_id"] == EDITOR_A_ID)
    assert ed_row["lifetime_ocv"] == 25.0

    # OCV preview endpoint matches authoritative ocv_calculator.calculate_ocv_metrics
    prev = client.post("/api/ocv/calculate", headers=_headers(TOKEN_A), json={"views": 10000, "likes": 300, "comments": 20})
    assert prev.status_code == 200
    expected = calculate_ocv_metrics(views=10000, likes=300, comments=20, shares=0)
    assert prev.json()["total_ocv"] == expected["total_ocv"]


def test_map_db_campaign_backwards_compatible_status_normalization():
    # Legacy status literals stored in the status column collapse onto canonical statuses
    legacy_status_map = {
        "PENDING_PAYMENT": "AWAITING_FUNDING",
        "OPEN": "ACTIVE",
        "CLOSING_SOON": "ACTIVE",
        "PUBLISHED": "ACTIVE",
        "APPROVED": "ACTIVE",
        "UNDER_REVIEW": "PENDING_REVIEW",
        "IN_REVIEW": "PENDING_REVIEW",
        "SETTLING": "PENDING_REVIEW",
    }
    for legacy, canonical in legacy_status_map.items():
        mapped = map_db_campaign({"campaign_id": "camp_legacy", "status": legacy})
        assert mapped["status"] == canonical, (legacy, mapped["status"])

    # Legacy shadow statuses stored in escrow_order_id while status was 'DRAFT'
    shadow_statuses = (
        "PENDING_APPROVAL", "AWAITING_FUNDING", "ACTIVE", "PAUSED",
        "PENDING_REVIEW", "COMPLETED", "CANCELLED", "REJECTED",
    )
    for shadow in shadow_statuses:
        mapped = map_db_campaign({"campaign_id": "camp_shadow", "status": "DRAFT", "escrow_order_id": shadow})
        assert mapped["status"] == shadow
        assert mapped["escrow_order_id"] == shadow

    # Shadow lookups are case-insensitive but never rewrite the stored funding reference
    mapped = map_db_campaign({"campaign_id": "camp_shadow", "status": "draft", "escrow_order_id": " pending_review "})
    assert mapped["status"] == "PENDING_REVIEW"
    assert mapped["escrow_order_id"] == " pending_review "

    # A genuine payment/UTR reference is NOT a status: DRAFT stays DRAFT and the reference is preserved
    for reference in ("UTR_E2E_PUB", "order_test_123", "REF_KEEP_123", "PENDING_PAYMENT"):
        mapped = map_db_campaign({"campaign_id": "camp_ref", "status": "DRAFT", "escrow_order_id": reference})
        assert mapped["status"] == "DRAFT", (reference, mapped["status"])
        assert mapped["escrow_order_id"] == reference

    # Canonical statuses are already stable and every one of them is recognised
    for canonical in CANONICAL_CAMPAIGN_STATUSES:
        mapped = map_db_campaign({"campaign_id": "camp_canon", "status": canonical})
        assert mapped["status"] == canonical

    # Case/whitespace normalisation and defaults
    assert map_db_campaign({"campaign_id": "camp_case", "status": " pending_review "})["status"] == "PENDING_REVIEW"
    assert map_db_campaign({"campaign_id": "camp_none"})["status"] == "DRAFT"
    assert map_db_campaign(None) is None


def test_admin_status_endpoint_accepts_only_canonical_statuses(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_admin_and_creator_sessions(fake_db, monkeypatch)

    fake_db.tables["campaigns"].append({
        "campaign_id": "camp_p2_canonical",
        "creator_id": CREATOR_ID,
        "title": "Canonical status campaign",
        "content_type": "GAMING",
        "status": "ACTIVE",
        "escrow_funded": False,
        "escrow_order_id": "UTR_P2_KEEP",
        "bounty_pool": 5000.0,
        "created_at": "2026-12-01T00:00:00+00:00",
    })
    row = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == "camp_p2_canonical")

    # Unknown / legacy literals are rejected instead of being written to the status column
    for bad_status in ("OPEN", "PENDING_PAYMENT", "NOT_A_STATUS"):
        resp = client.post(
            "/api/admin/campaigns/camp_p2_canonical/status",
            headers=_headers(TOKEN_ADMIN),
            json={"status": bad_status},
        )
        assert resp.status_code == 400, (bad_status, resp.text)
    assert row["status"] == "ACTIVE"
    assert row["escrow_order_id"] == "UTR_P2_KEEP"

    # Settlement cannot skip PENDING_REVIEW
    resp = client.post(
        "/api/admin/campaigns/camp_p2_canonical/status",
        headers=_headers(TOKEN_ADMIN),
        json={"status": "COMPLETED"},
    )
    assert resp.status_code == 400
    assert row["status"] == "ACTIVE"

    # Canonical writes go to status; escrow_order_id carries only real funding references
    resp = client.post(
        "/api/admin/campaigns/camp_p2_canonical/status",
        headers=_headers(TOKEN_ADMIN),
        json={"status": "awaiting_funding"},
    )
    assert resp.status_code == 200
    assert row["status"] == "AWAITING_FUNDING"
    assert row["escrow_order_id"] == "UTR_P2_KEEP"

    resp = client.post(
        "/api/admin/campaigns/camp_p2_canonical/status",
        headers=_headers(TOKEN_ADMIN),
        json={"status": "PENDING_REVIEW"},
    )
    assert resp.status_code == 200
    assert row["status"] == "PENDING_REVIEW"
    assert row["escrow_order_id"] == "UTR_P2_KEEP"

    # Only admins may move campaign status
    resp = client.post(
        "/api/admin/campaigns/camp_p2_canonical/status",
        headers=_headers(TOKEN_CREATOR),
        json={"status": "ACTIVE"},
    )
    assert resp.status_code == 403
    assert row["status"] == "PENDING_REVIEW"


def test_leaderboard_ocv_rank_clip_count_and_snapshot_consistency(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_admin_and_creator_sessions(fake_db, monkeypatch)
    fake_db.tables["social_accounts"].append({
        "id": "sa_a1", "user_id": EDITOR_A_ID, "platform": "youtube", "account_id": CHAN_A1,
        "account_name": "Editor A", "account_handle": "@editor_a", "verified": True,
    })
    _mock_yt(monkeypatch, video_map={"VidP2Rank01": _yt_video_payload("VidP2Rank01", CHAN_A1, views=500)})

    sub_resp = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": "https://youtube.com/shorts/VidP2Rank01"},
    )
    assert sub_resp.status_code == 200, sub_resp.text
    clip_a = next(c for c in fake_db.tables["clips"] if c["clip_id"] == sub_resp.json()["clip_id"])
    ocv_a = float(clip_a["ocv"])
    assert ocv_a > 0

    # Editor B is enrolled in the same campaign with a stronger clip
    fake_db.tables["participations"].append({
        "participation_id": "part_b_rank",
        "campaign_id": CAMPAIGN_ID,
        "editor_id": EDITOR_B_ID,
        "total_points": 0.0,
        "ocv_earned": 0.0,
        "payout_status": "PENDING",
    })
    fake_db.tables["clips"].append({
        "clip_id": "cl_p2_rank_b",
        "campaign_id": CAMPAIGN_ID,
        "editor_id": EDITOR_B_ID,
        "platform": "YOUTUBE_SHORTS",
        "clip_url": "https://youtube.com/shorts/VidP2Rank02",
        "views": 900,
        "likes": 120,
        "comments": 12,
        "ocv": round(ocv_a + 12.5, 2),
        "points": round(ocv_a + 12.5, 2),
        "is_deleted": False,
        "status": "APPROVED",
        "submitted_at": "2026-12-02T00:00:00+00:00",
    })

    expected_total_ocv = round(ocv_a + ocv_a + 12.5, 2)

    # Leaderboard is sorted by total_ocv (single source of truth) with dense 1..N ranks
    lb_resp = client.get(f"/api/leaderboard/campaign/{CAMPAIGN_ID}", headers=_headers(TOKEN_A))
    assert lb_resp.status_code == 200
    lb = lb_resp.json()
    assert [row["editor"]["user_id"] for row in lb] == [EDITOR_B_ID, EDITOR_A_ID]
    assert [row["rank"] for row in lb] == [1, 2]
    assert lb[0]["total_ocv"] == round(ocv_a + 12.5, 2)
    assert lb[1]["total_ocv"] == round(ocv_a, 2)
    assert lb[0]["total_ocv"] > lb[1]["total_ocv"]
    assert lb[0]["clips_submitted"] == 1 and lb[1]["clips_submitted"] == 1

    # Campaign aggregates agree with the same clip rows: clip_count, total_views, total_ocv
    list_resp = client.get("/api/campaigns", headers=_headers(TOKEN_A))
    assert list_resp.status_code == 200
    camp_item = next(c for c in list_resp.json() if c["campaign_id"] == CAMPAIGN_ID)
    assert camp_item["clip_count"] == 2
    assert camp_item["total_views"] == 500 + 900
    assert camp_item["total_ocv"] == expected_total_ocv

    detail_resp = client.get(f"/api/campaigns/{CAMPAIGN_ID}", headers=_headers(TOKEN_A))
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    assert detail["clip_count"] == 2
    assert detail["total_views"] == 500 + 900
    assert detail["total_ocv"] == expected_total_ocv

    # recompute_campaign persists the same ranking into participations (no second ranking model)
    anyio.run(campaigns_module.recompute_campaign, CAMPAIGN_ID)
    part_a = next(p for p in fake_db.tables["participations"] if p["campaign_id"] == CAMPAIGN_ID and p["editor_id"] == EDITOR_A_ID)
    part_b = next(p for p in fake_db.tables["participations"] if p["campaign_id"] == CAMPAIGN_ID and p["editor_id"] == EDITOR_B_ID)
    assert part_b["rank"] == 1
    assert part_a["rank"] == 2
    assert part_b["ocv_earned"] == round(ocv_a + 12.5, 2)
    assert part_a["ocv_earned"] == round(ocv_a, 2)
    assert part_b["rank"] == lb[0]["rank"]
    assert part_a["rank"] == lb[1]["rank"]


@pytest.mark.xfail(
    strict=True,
    reason=(
        "Known gap deferred to the payment/escrow workstream: admin_approval_decision approves an "
        "AWAITING_FUNDING (unfunded) campaign and writes escrow_funded=True without verifying the "
        "escrow funding reference. Fixing it needs a backend router change, which WP D forbids."
    ),
)
def test_admin_approval_decision_refuses_unfunded_awaiting_funding(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_admin_and_creator_sessions(fake_db, monkeypatch)

    fake_db.tables["campaigns"].append({
        "campaign_id": "camp_p2_unfunded",
        "creator_id": CREATOR_ID,
        "title": "Unfunded campaign",
        "content_type": "GAMING",
        "status": "AWAITING_FUNDING",
        "escrow_funded": False,
        "escrow_order_id": None,
        "bounty_pool": 5000.0,
        "created_at": "2026-12-01T00:00:00+00:00",
    })
    row = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == "camp_p2_unfunded")

    approve_resp = client.post(
        "/api/admin/campaigns/camp_p2_unfunded/approval-decision",
        headers=_headers(TOKEN_ADMIN),
        json={"decision": "APPROVE"},
    )
    assert approve_resp.status_code == 400
    assert row["status"] == "AWAITING_FUNDING"
    assert row["escrow_funded"] is False
    assert row["escrow_order_id"] is None
