"""Phase 3 Work Package D: Targeted regression tests for modularization, batching, pagination, and async db_exec."""
import asyncio
import threading
from types import SimpleNamespace

import deps
from routers import admin as admin_facade
from routers import campaigns as campaigns_facade
from tests.test_p01a2_channel_verification import (
    CAMPAIGN_ID,
    EDITOR_A_ID,
    EDITOR_B_ID,
    TOKEN_A,
    p01a2_env,
)
from tests.test_phase2_contracts_baseline import (
    ADMIN_ID,
    CREATOR_ID,
    TOKEN_ADMIN,
    _headers,
    _seed_admin_and_creator_sessions,
)


def test_facade_exports_and_dynamic_supabase_monkeypatch(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    # Facade re-exports remain intact
    for attr in ("router", "internal_router", "recompute_campaign", "sync_clips_internal", "YOUTUBE_API_KEY"):
        assert hasattr(campaigns_facade, attr)
    for attr in ("router", "map_withdrawal_db_row", "map_payout_status_bypass"):
        assert hasattr(admin_facade, attr)

    # Dynamic deps.supabase monkeypatching is respected by sub-routers
    resp = client.get("/api/campaigns", headers=_headers(TOKEN_A))
    assert resp.status_code == 200
    assert any(c["campaign_id"] == CAMPAIGN_ID for c in resp.json())


def test_pagination_and_batched_enrichment(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_admin_and_creator_sessions(fake_db, monkeypatch)

    # Seed extra campaigns (ACTIVE + PENDING_REVIEW) and settlement report
    fake_db.tables["campaigns"].extend([
        {
            "campaign_id": "camp_p3_active_2",
            "creator_id": CREATOR_ID,
            "title": "P3 Active 2",
            "bounty_pool": 500.0,
            "status": "ACTIVE",
            "created_at": "2026-01-02T00:00:00Z",
        },
        {
            "campaign_id": "camp_p3_review_1",
            "creator_id": CREATOR_ID,
            "title": "P3 Review 1",
            "bounty_pool": 1200.0,
            "status": "PENDING_REVIEW",
            "created_at": "2026-01-03T00:00:00Z",
        },
        {
            "campaign_id": "camp_p3_review_2",
            "creator_id": CREATOR_ID,
            "title": "P3 Review 2",
            "bounty_pool": 1500.0,
            "status": "PENDING_REVIEW",
            "created_at": "2026-01-04T00:00:00Z",
        },
    ])
    fake_db.tables["clips"].extend([
        {
            "clip_id": "cl_p3_1",
            "campaign_id": CAMPAIGN_ID,
            "editor_id": EDITOR_A_ID,
            "clip_url": "https://youtube.com/shorts/P3Vid000001",
            "ocv": 10.0,
            "views": 1000,
            "is_deleted": False,
            "submitted_at": "2026-01-01T00:00:00Z",
        },
        {
            "clip_id": "cl_p3_2",
            "campaign_id": CAMPAIGN_ID,
            "editor_id": EDITOR_B_ID,
            "clip_url": "https://youtube.com/shorts/P3Vid000002",
            "ocv": 5.0,
            "views": 500,
            "is_deleted": False,
            "submitted_at": "2026-01-02T00:00:00Z",
        },
    ])
    fake_db.tables.setdefault("settlements", []).extend([
        {
            "settlement_id": "set_p3_1",
            "campaign_id": "camp_p3_review_1",
            "admin_id": ADMIN_ID,
            "total_paid": 1200.0,
            "created_at": "2026-01-05T00:00:00Z",
        },
        {
            "settlement_id": "set_p3_2",
            "campaign_id": "camp_p3_review_2",
            "admin_id": ADMIN_ID,
            "total_paid": 1500.0,
            "created_at": "2026-01-06T00:00:00Z",
        },
    ])

    # GET /api/campaigns pagination
    c_page = client.get("/api/campaigns?limit=1&offset=1", headers=_headers(TOKEN_A))
    assert c_page.status_code == 200
    assert len(c_page.json()) == 1

    # GET /api/clips pagination
    cl_page = client.get(f"/api/clips?campaign_id={CAMPAIGN_ID}&limit=1&offset=1", headers=_headers(TOKEN_A))
    assert cl_page.status_code == 200
    assert len(cl_page.json()) == 1

    # GET /api/talent pagination
    t_page = client.get("/api/talent?limit=1&offset=1", headers=_headers(TOKEN_A))
    assert t_page.status_code == 200
    assert len(t_page.json()) == 1

    # Admin settlement queue, pending reviews, and reports pagination + batched enrichment
    sq = client.get("/api/admin/settlement-queue?limit=1&offset=1", headers=_headers(TOKEN_ADMIN))
    assert sq.status_code == 200 and len(sq.json()) == 1
    assert sq.json()[0]["creator_name"]

    sr = client.get("/api/admin/settlements?limit=1&offset=0", headers=_headers(TOKEN_ADMIN))
    assert sr.status_code == 200 and len(sr.json()) == 1
    assert sr.json()[0]["creator_name"]

    rep = client.get("/api/admin/settlement-reports?limit=1&offset=1", headers=_headers(TOKEN_ADMIN))
    assert rep.status_code == 200 and len(rep.json()) == 1
    assert rep.json()[0]["campaign_title"] and rep.json()[0]["admin_name"]


def test_db_exec_runs_off_main_event_loop_thread():
    main_thread = threading.current_thread()
    seen_threads = []

    class _FakeQuery:
        def execute(self):
            seen_threads.append(threading.current_thread())
            return SimpleNamespace(data=[{"ok": True}])

    res = asyncio.run(deps.db_exec(_FakeQuery()))
    assert res.data == [{"ok": True}]
    assert len(seen_threads) == 1
    assert seen_threads[0] is not main_thread
