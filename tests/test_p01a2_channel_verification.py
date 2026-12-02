"""Focused, isolated tests for P01-A2: Authoritative YouTube Channel Verification & Revocation.

Covers all 14 required verification, revocation, session-cache, campaign-join,
verification-code exposure, and reconciliation dry-run scenarios with zero live
network or database calls.
"""
import os
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

import httpx
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("SUPABASE_URL", "https://isolated-test.supabase.invalid")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "isolated-test-key")

import deps  # noqa: E402
import routers.auth as auth_module  # noqa: E402
import routers.campaigns as campaigns_module  # noqa: E402
import routers.social as social_module  # noqa: E402
from scripts.reconcile_youtube_channels import (  # noqa: E402
    analyze_channel_reconciliation,
    deterministic_backfill_id,
    normalize_iso_timestamp,
    render_proposed_sql,
)
from server import app  # noqa: E402
from tests.fake_rpc import FakeRpc  # noqa: E402


EDITOR_A_ID = "user_editor_a"
EDITOR_A_EMAIL = "editor.a@example.com"
TOKEN_A = "sess_token_editor_a_p01a2"

EDITOR_B_ID = "user_editor_b"
EDITOR_B_EMAIL = "editor.b@example.com"
TOKEN_B = "sess_token_editor_b_p01a2"

CREATOR_ID = "user_creator_p01a2"
CAMPAIGN_ID = "camp_p01a2_1"

CHAN_A1 = "UC_EDITOR_A_CHANNEL_0001"
CHAN_A2 = "UC_EDITOR_A_CHANNEL_0002"
CHAN_B1 = "UC_EDITOR_B_CHANNEL_0001"
VID_1 = "AbCdEfGhIj1"
VID_2 = "AbCdEfGhIj2"


class _FakeResponse:
    def __init__(self, data: Any):
        self.data = data


class _FakeTableQuery:
    def __init__(self, store: "FakeSupabase", table_name: str):
        self._store = store
        self._table = table_name
        self._op = "select"
        self._payload: Any = None
        self._eq_filters: List[tuple] = []
        self._neq_filters: List[tuple] = []
        self._gte_filters: List[tuple] = []
        self._ilike_filters: List[tuple] = []
        self._in_filters: List[tuple] = []
        self._single = False
        self._maybe_single = False
        self._limit: Optional[int] = None
        self._offset: int = 0

    def select(self, *_args, **_kwargs):
        self._op = "select"
        return self

    def insert(self, payload: Any):
        self._op = "insert"
        self._payload = payload
        return self

    def upsert(self, payload: Any, **_kwargs):
        self._op = "insert"
        self._payload = payload
        return self

    def update(self, payload: dict):
        self._op = "update"
        self._payload = payload
        return self

    def delete(self):
        self._op = "delete"
        return self

    def eq(self, field: str, value: Any):
        self._eq_filters.append((field, value))
        return self

    def neq(self, field: str, value: Any):
        self._neq_filters.append((field, value))
        return self

    def gte(self, field: str, value: Any):
        self._gte_filters.append((field, value))
        return self

    def ilike(self, field: str, pattern: str):
        self._ilike_filters.append((field, pattern))
        return self

    def in_(self, field: str, values: Any):
        self._in_filters.append((field, list(values)))
        return self

    def order(self, *_args, **_kwargs):
        return self

    def limit(self, count: int):
        self._limit = count
        return self

    def offset(self, start: int):
        self._offset = start
        return self

    def single(self):
        self._single = True
        return self

    def maybe_single(self):
        self._maybe_single = True
        return self

    def _matches(self, row: dict) -> bool:
        for f, v in self._eq_filters:
            if row.get(f) != v:
                return False
        for f, v in self._neq_filters:
            if row.get(f) == v:
                return False
        for f, vals in self._in_filters:
            if row.get(f) not in vals:
                return False
        for f, v in self._gte_filters:
            rv = row.get(f)
            if rv is None or str(rv) < str(v):
                return False
        for f, pat in self._ilike_filters:
            if str(pat).lower().strip("%") not in str(row.get(f) or "").lower():
                return False
        return True

    def execute(self) -> _FakeResponse:
        if self._table in self._store.fail_tables:
            raise RuntimeError(f"Simulated DB failure on {self._table}")
        if (self._table, self._op) in self._store.fail_ops:
            raise RuntimeError(f"Simulated DB {self._op} failure on {self._table}")

        rows = self._store.tables.setdefault(self._table, [])

        if self._op == "insert":
            items = self._payload if isinstance(self._payload, list) else [self._payload]
            stored = [dict(item) for item in items]
            rows.extend(stored)
            return _FakeResponse(stored)

        matched = [r for r in rows if self._matches(r)]

        if self._op == "update":
            updated = []
            for r in matched:
                r.update(dict(self._payload))
                updated.append(dict(r))
            return _FakeResponse(updated)

        if self._op == "delete":
            self._store.tables[self._table] = [r for r in rows if not self._matches(r)]
            return _FakeResponse([dict(r) for r in matched])

        results = [dict(r) for r in matched]
        if self._offset:
            results = results[self._offset :]
        if self._limit is not None:
            results = results[: self._limit]
        if self._single or self._maybe_single:
            return _FakeResponse(results[0] if results else None)
        return _FakeResponse(results)


class FakeSupabase:
    def __init__(self):
        self.fail_tables: Set[str] = set()
        self.fail_ops: Set[tuple] = set()
        self.tables: Dict[str, List[dict]] = {
            "users": [],
            "sessions": [],
            "campaigns": [],
            "participations": [],
            "clips": [],
            "social_accounts": [],
            "notifications": [],
        }

    def table(self, name: str) -> _FakeTableQuery:
        return _FakeTableQuery(self, name)

    def rpc(self, name: str, params: dict) -> FakeRpc:
        return FakeRpc(self, name, params)


def _yt_video_payload(video_id: str, channel_id: str, views: int = 500) -> dict:
    return {
        "items": [
            {
                "id": video_id,
                "snippet": {
                    "channelId": channel_id,
                    "channelTitle": "Test Channel",
                    "title": f"Short {video_id}",
                    "publishedAt": "2026-11-30T10:00:00Z",
                    "liveBroadcastContent": "none",
                },
                "statistics": {"viewCount": str(views), "likeCount": "30", "commentCount": "4"},
                "status": {"privacyStatus": "public", "uploadStatus": "processed"},
                "contentDetails": {"duration": "PT35S"},
            }
        ]
    }


def _yt_channel_payload(channel_id: str, handle: str = "@editor_a", description: str = "") -> dict:
    return {
        "items": [
            {
                "id": channel_id,
                "snippet": {
                    "title": f"Channel {handle}",
                    "customUrl": handle,
                    "description": description,
                    "thumbnails": {"default": {"url": "https://example.com/thumb.jpg"}},
                },
            }
        ]
    }


@pytest.fixture
def p01a2_env(monkeypatch):
    fake_db = FakeSupabase()
    future_exp = (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()

    fake_db.tables["users"].extend([
        {
            "user_id": EDITOR_A_ID,
            "email": EDITOR_A_EMAIL,
            "name": "Editor A",
            "username": "editor_a",
            "role": "EDITOR",
            "wallet_balance": 0.0,
            "total_earnings": 0.0,
            "total_withdrawn": 0.0,
            "lifetime_points": 0.0,
            "verified_yt_channels": [],
            "yt_verification_code": None,
        },
        {
            "user_id": EDITOR_B_ID,
            "email": EDITOR_B_EMAIL,
            "name": "Editor B",
            "username": "editor_b",
            "role": "EDITOR",
            "wallet_balance": 0.0,
            "total_earnings": 0.0,
            "total_withdrawn": 0.0,
            "lifetime_points": 0.0,
            "verified_yt_channels": [],
            "yt_verification_code": None,
        },
    ])
    fake_db.tables["sessions"].extend([
        {"session_token": TOKEN_A, "user_id": EDITOR_A_ID, "expires_at": future_exp},
        {"session_token": TOKEN_B, "user_id": EDITOR_B_ID, "expires_at": future_exp},
    ])
    fake_db.tables["campaigns"].append({
        "campaign_id": CAMPAIGN_ID,
        "creator_id": CREATOR_ID,
        "title": "P01-A2 Campaign",
        "status": "ACTIVE",
        "escrow_funded": True,
        "bounty_pool": 2000.0,
        "target_ocv": 20000.0,
        "ocv_target": 20000.0,
        "total_points": 0.0,
    })
    fake_db.tables["participations"].append({
        "participation_id": "part_a",
        "campaign_id": CAMPAIGN_ID,
        "editor_id": EDITOR_A_ID,
        "total_points": 0.0,
        "ocv_earned": 0.0,
        "payout_status": "PENDING",
    })

    # Use real get_current_user + real _USER_SESSION_CACHE (disable SQLite fallback)
    monkeypatch.setattr(deps, "LOCAL_FALLBACK_ENABLED", False)
    monkeypatch.setattr(deps, "FOUNDER_ALLOWLIST_EMAILS", frozenset({EDITOR_A_EMAIL, EDITOR_B_EMAIL}))
    monkeypatch.setattr(deps, "supabase", fake_db)
    monkeypatch.setattr(auth_module, "supabase", fake_db)
    monkeypatch.setattr(campaigns_module, "supabase", fake_db)
    monkeypatch.setattr(social_module, "supabase", fake_db)

    monkeypatch.setenv("YOUTUBE_API_KEY", "test-yt-key-p01a2")
    monkeypatch.setattr(campaigns_module, "YOUTUBE_API_KEY", campaigns_module._INITIAL_YOUTUBE_API_KEY)
    monkeypatch.setattr(social_module, "YOUTUBE_API_KEY", social_module._INITIAL_SOCIAL_YT_KEY)

    deps.invalidate_user_session_cache()
    client = TestClient(app)
    try:
        yield client, fake_db, monkeypatch
    finally:
        deps.invalidate_user_session_cache()


def _headers(token: str = TOKEN_A) -> dict:
    return {"Authorization": f"Bearer {token}"}


def _mock_yt(monkeypatch, *, video_map: Optional[dict] = None, channel_handler=None):
    video_map = video_map or {}

    async def _fake_get(self, url, params=None, **kwargs):
        params = params or {}
        req = httpx.Request("GET", url, params=params)
        if url.endswith("/youtube/v3/videos"):
            vid = params.get("id")
            if vid in video_map:
                return httpx.Response(200, json=video_map[vid], request=req)
            return httpx.Response(200, json={"items": []}, request=req)
        if url.endswith("/youtube/v3/channels"):
            if channel_handler:
                return await channel_handler(url, params, req)
            return httpx.Response(200, json={"items": []}, request=req)
        raise AssertionError(f"Unexpected outbound HTTP call to {url}")

    monkeypatch.setattr(httpx.AsyncClient, "get", _fake_get)


# ---------------------------------------------------------------------------
# 1. Verified social_accounts channel can submit its own video
# ---------------------------------------------------------------------------
def test_1_verified_social_account_can_submit(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    fake_db.tables["social_accounts"].append({
        "id": "sa_a1",
        "user_id": EDITOR_A_ID,
        "platform": "youtube",
        "account_id": CHAN_A1,
        "account_name": "Editor A",
        "account_handle": "@editor_a",
        "verified": True,
    })
    _mock_yt(monkeypatch, video_map={VID_1: _yt_video_payload(VID_1, CHAN_A1)})

    resp = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": f"https://youtube.com/shorts/{VID_1}"},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["channel_id"] == CHAN_A1


# ---------------------------------------------------------------------------
# 2. Removed channel cannot submit even if stale JSON still contains it
# ---------------------------------------------------------------------------
def test_2_removed_channel_cannot_submit_despite_stale_json(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    fake_db.tables["social_accounts"].append({
        "id": "sa_a1",
        "user_id": EDITOR_A_ID,
        "platform": "youtube",
        "account_id": CHAN_A1,
        "account_name": "Editor A",
        "account_handle": "@editor_a",
        "verified": True,
    })
    _mock_yt(monkeypatch, video_map={VID_1: _yt_video_payload(VID_1, CHAN_A1)})

    del_resp = client.delete("/api/social/verified-channels/sa_a1", headers=_headers(TOKEN_A))
    assert del_resp.status_code == 200

    # Inject stale JSON mirror directly into users table AND warm session cache
    fake_db.tables["users"][0]["verified_yt_channels"] = [{"id": "ytch_stale", "channel_id": CHAN_A1}]
    client.get("/api/auth/me", headers=_headers(TOKEN_A))

    resp = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": f"https://youtube.com/shorts/{VID_1}"},
    )
    assert resp.status_code == 403
    assert len(fake_db.tables["clips"]) == 0


# ---------------------------------------------------------------------------
# 3. verified=False cannot be bypassed through JSON
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("bad_verified_flag", [False, None])
def test_3_unverified_flag_cannot_bypass_via_json(p01a2_env, bad_verified_flag):
    client, fake_db, monkeypatch = p01a2_env
    fake_db.tables["social_accounts"].append({
        "id": "sa_a1",
        "user_id": EDITOR_A_ID,
        "platform": "youtube",
        "account_id": CHAN_A1,
        "account_name": "Editor A",
        "account_handle": "@editor_a",
        "verified": bad_verified_flag,
    })
    fake_db.tables["users"][0]["verified_yt_channels"] = [{"id": "ytch_1", "channel_id": CHAN_A1}]
    _mock_yt(monkeypatch, video_map={VID_1: _yt_video_payload(VID_1, CHAN_A1)})

    list_resp = client.get("/api/social/verified-channels", headers=_headers(TOKEN_A))
    assert list_resp.status_code == 200
    assert list_resp.json() == {"youtube": []}

    status_resp = client.get("/api/social/verification-status", headers=_headers(TOKEN_A))
    assert status_resp.status_code == 200
    assert status_resp.json() == {"youtube_verified": False, "channel_count": 0}

    sub_resp = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": f"https://youtube.com/shorts/{VID_1}"},
    )
    assert sub_resp.status_code == 403


# ---------------------------------------------------------------------------
# 4. Missing channel rows or empty/invalid account_id cannot authorize submission
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("invalid_acc_id", ["", "   ", "ytch_12345", "invalid_id", None])
def test_4_missing_or_malformed_channel_rows_rejected(p01a2_env, invalid_acc_id):
    client, fake_db, monkeypatch = p01a2_env
    if invalid_acc_id is not None:
        fake_db.tables["social_accounts"].append({
            "id": "sa_bad",
            "user_id": EDITOR_A_ID,
            "platform": "youtube",
            "account_id": invalid_acc_id,
            "verified": True,
        })
    _mock_yt(monkeypatch, video_map={VID_1: _yt_video_payload(VID_1, CHAN_A1)})

    resp = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": f"https://youtube.com/shorts/{VID_1}"},
    )
    assert resp.status_code == 403


# ---------------------------------------------------------------------------
# 5. Database lookup failure returns 503 and never falls back to JSON
# ---------------------------------------------------------------------------
def test_5_social_accounts_db_failure_fails_closed_503(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    # Populate JSON mirror and warm session cache BEFORE simulating social_accounts outage
    fake_db.tables["users"][0]["verified_yt_channels"] = [{"id": "ytch_1", "channel_id": CHAN_A1}]
    client.get("/api/auth/me", headers=_headers(TOKEN_A))

    fake_db.fail_tables.add("social_accounts")
    _mock_yt(monkeypatch, video_map={VID_1: _yt_video_payload(VID_1, CHAN_A1)})

    resp_clip = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": f"https://youtube.com/shorts/{VID_1}"},
    )
    assert resp_clip.status_code == 503

    resp_short = client.post(
        f"/api/campaigns/{CAMPAIGN_ID}/submit-short",
        headers=_headers(TOKEN_A),
        json={"short_url": f"https://youtube.com/shorts/{VID_1}"},
    )
    assert resp_short.status_code == 503

    resp_list = client.get("/api/social/verified-channels", headers=_headers(TOKEN_A))
    assert resp_list.status_code == 503

    resp_status = client.get("/api/social/verification-status", headers=_headers(TOKEN_A))
    assert resp_status.status_code == 503

    resp_join = client.post(
        f"/api/campaigns/{CAMPAIGN_ID}/join",
        headers=_headers(TOKEN_A),
        json={"youtube_channel": CHAN_A1},
    )
    assert resp_join.status_code == 503
    assert len(fake_db.tables["clips"]) == 0


# ---------------------------------------------------------------------------
# 6 & 7. Verification immediately enables submission; revocation immediately disables it
# ---------------------------------------------------------------------------
def test_6_and_7_immediate_verification_and_immediate_revocation_with_warm_cache(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    state = {"bio": "Creator of gaming clips"}

    async def _channel_handler(url, params, req):
        return httpx.Response(
            200,
            json=_yt_channel_payload(CHAN_A1, handle="@editor_a", description=state["bio"]),
            request=req,
        )

    _mock_yt(
        monkeypatch,
        video_map={
            VID_1: _yt_video_payload(VID_1, CHAN_A1),
            VID_2: _yt_video_payload(VID_2, CHAN_A1),
        },
        channel_handler=_channel_handler,
    )

    # Warm _USER_SESSION_CACHE before starting verification (previously broke <30s confirm!)
    me_before = client.get("/api/auth/me", headers=_headers(TOKEN_A))
    assert me_before.status_code == 200
    assert TOKEN_A in deps._USER_SESSION_CACHE

    # Step 1: Start verification
    start_resp = client.post(
        "/api/social/start-youtube-verification",
        headers=_headers(TOKEN_A),
        json={"youtube_channel": "@editor_a"},
    )
    assert start_resp.status_code == 200, start_resp.text
    code = start_resp.json()["verification_code"]
    assert code.startswith("OUTCLIP-")

    # Step 2: Confirm immediately (<30s) after placing code in channel description
    state["bio"] = f"My clips channel | {code}"
    verify_resp = client.post(
        "/api/social/verify-youtube",
        headers=_headers(TOKEN_A),
        json={"youtube_channel": "@editor_a"},
    )
    assert verify_resp.status_code == 200, verify_resp.text
    added_ch = verify_resp.json()["channel"]
    assert added_ch["channel_id"] == CHAN_A1

    # /auth/me immediately sees the mirrored channel (session cache was invalidated)
    me_after = client.get("/api/auth/me", headers=_headers(TOKEN_A))
    assert len(me_after.json()["verified_yt_channels"]) == 1

    # Immediate submission succeeds
    sub1 = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": f"https://youtube.com/shorts/{VID_1}"},
    )
    assert sub1.status_code == 200, sub1.text

    # Step 3: Remove channel -> immediately disables next submission
    rem_resp = client.delete(f"/api/social/verified-channels/{added_ch['id']}", headers=_headers(TOKEN_A))
    assert rem_resp.status_code == 200

    # Removing again returns 404 (does not falsely report success when nothing was removed)
    rem_again = client.delete(f"/api/social/verified-channels/{added_ch['id']}", headers=_headers(TOKEN_A))
    assert rem_again.status_code == 404

    me_revoked = client.get("/api/auth/me", headers=_headers(TOKEN_A))
    assert me_revoked.json()["verified_yt_channels"] == []

    sub2 = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": f"https://youtube.com/shorts/{VID_2}"},
    )
    assert sub2.status_code == 403


# ---------------------------------------------------------------------------
# 8. Warm session cache cannot preserve revoked authorization (e.g. DB/other-worker revoke)
# ---------------------------------------------------------------------------
def test_8_warm_session_cache_cannot_preserve_revoked_authorization(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    fake_db.tables["social_accounts"].append({
        "id": "sa_a1",
        "user_id": EDITOR_A_ID,
        "platform": "youtube",
        "account_id": CHAN_A1,
        "account_name": "Editor A",
        "account_handle": "@editor_a",
        "verified": True,
    })
    fake_db.tables["users"][0]["verified_yt_channels"] = [{"id": "sa_a1", "channel_id": CHAN_A1}]
    _mock_yt(monkeypatch, video_map={VID_1: _yt_video_payload(VID_1, CHAN_A1)})

    # Populate _USER_SESSION_CACHE with user dict containing verified_yt_channels
    client.get("/api/auth/me", headers=_headers(TOKEN_A))
    assert TOKEN_A in deps._USER_SESSION_CACHE

    # Simulate revocation in DB WITHOUT invalidating process-local _USER_SESSION_CACHE
    fake_db.tables["social_accounts"][0]["verified"] = False

    resp = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": f"https://youtube.com/shorts/{VID_1}"},
    )
    assert resp.status_code == 403


# ---------------------------------------------------------------------------
# 9. Removing one channel leaves other verified channels authorized (including legacy ytch_ ID removal)
# ---------------------------------------------------------------------------
def test_9_removing_one_channel_preserves_other_verified_channels(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    fake_db.tables["social_accounts"].extend([
        {
            "id": "sa_a1",
            "user_id": EDITOR_A_ID,
            "platform": "youtube",
            "account_id": CHAN_A1,
            "account_name": "Editor A1",
            "account_handle": "@editor_a1",
            "verified": True,
        },
        {
            "id": "sa_a2",
            "user_id": EDITOR_A_ID,
            "platform": "youtube",
            "account_id": CHAN_A2,
            "account_name": "Editor A2",
            "account_handle": "@editor_a2",
            "verified": True,
        },
    ])
    fake_db.tables["users"][0]["verified_yt_channels"] = [
        {"id": "ytch_legacy_a1", "channel_id": CHAN_A1},
        {"id": "ytch_legacy_a2", "channel_id": CHAN_A2},
    ]
    _mock_yt(
        monkeypatch,
        video_map={
            VID_1: _yt_video_payload(VID_1, CHAN_A1),
            VID_2: _yt_video_payload(VID_2, CHAN_A2),
        },
    )

    # Remove CHAN_A1 using its legacy frontend `ytch_...` ID
    rem = client.delete("/api/social/verified-channels/ytch_legacy_a1", headers=_headers(TOKEN_A))
    assert rem.status_code == 200

    # CHAN_A1 is now rejected (400 channel mismatch since CHAN_A2 is still verified)
    sub_a1 = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": f"https://youtube.com/shorts/{VID_1}"},
    )
    assert sub_a1.status_code == 400

    # CHAN_A2 remains authorized!
    sub_a2 = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": f"https://youtube.com/shorts/{VID_2}"},
    )
    assert sub_a2.status_code == 200
    assert sub_a2.json()["channel_id"] == CHAN_A2


# ---------------------------------------------------------------------------
# 10. Legacy-only JSON records are NOT trusted before reconciliation + dry-run analyzer check
# ---------------------------------------------------------------------------
def test_10_legacy_json_only_not_trusted_and_reconciliation_dry_run_accurate(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    # Legacy JSON-only record with NO social_accounts row
    fake_db.tables["users"][0]["verified_yt_channels"] = [
        {"id": "ytch_legacy_only", "channel_id": CHAN_A1, "title": "Legacy Chan", "handle": "@legacy_a1"}
    ]
    _mock_yt(monkeypatch, video_map={VID_1: _yt_video_payload(VID_1, CHAN_A1)})

    # Not trusted at runtime prior to reconciliation
    sub = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": f"https://youtube.com/shorts/{VID_1}"},
    )
    assert sub.status_code == 403

    # Verify dry-run reconciliation analyzer classifies all 5 categories without mutating inputs
    sample_users = [
        {
            "user_id": "u_both",
            "verified_yt_channels": [{"id": "ytch_1", "channel_id": "UC_BOTH_001", "handle": "@both"}],
        },
        {
            "user_id": "u_legacy",
            "verified_yt_channels": [
                {"id": "ytch_2", "channel_id": "UC_LEGACY_ONLY_001", "title": "Legacy", "handle": "@leg"},
                {"id": "ytch_bad", "channel_id": "", "handle": "@bad"},
            ],
        },
        {
            "user_id": "u_removed",
            "verified_yt_channels": [],  # User removed UC_ZOMBIE_001 via old UI
        },
        {
            "user_id": "u_conflict_claimant",
            "verified_yt_channels": [{"id": "ytch_c", "channel_id": "UC_OWNED_BY_OTHER", "handle": "@ thief"}],
        },
        {
            "user_id": "u_true_owner",
            "verified_yt_channels": [{"id": "ytch_owner", "channel_id": "UC_OWNED_BY_OTHER", "handle": "@trueowner"}],
        },
    ]
    sample_sa = [
        {"id": "sa_1", "user_id": "u_both", "platform": "youtube", "account_id": "UC_BOTH_001", "verified": True},
        {"id": "sa_2", "user_id": "u_removed", "platform": "youtube", "account_id": "UC_ZOMBIE_001", "verified": True},
        {"id": "sa_3", "user_id": "u_true_owner", "platform": "youtube", "account_id": "UC_OWNED_BY_OTHER", "verified": True},
        {"id": "sa_4", "user_id": "u_bad_sa", "platform": "youtube", "account_id": "", "verified": True},
    ]

    report = analyze_channel_reconciliation(sample_users, sample_sa)
    assert len(report.in_both) == 1 and report.in_both[0]["channel_id"] == "UC_BOTH_001"
    assert len(report.eligible_backfills) == 1 and report.eligible_backfills[0]["account_id"] == "UC_LEGACY_ONLY_001"
    assert len(report.manual_review_social_only) == 1 and report.manual_review_social_only[0]["account_id"] == "UC_ZOMBIE_001"
    assert len(report.invalid_records) == 2
    assert len(report.cross_user_conflicts) == 1 and report.cross_user_conflicts[0]["channel_id"] == "UC_OWNED_BY_OTHER"

    sql_text = render_proposed_sql(report)
    assert "ON CONFLICT DO NOTHING;" in sql_text
    assert "UC_OWNED_BY_OTHER" not in sql_text  # Conflicted channel is never backfilled
    # Active social_accounts row missing from JSON is commented for manual review, never auto-revoked
    assert "-- MANUAL REVIEW: user_id=u_removed account_id=UC_ZOMBIE_001" in sql_text
    assert "account_id = 'UC_ZOMBIE_001'" not in sql_text


# ---------------------------------------------------------------------------
# 11. Cross-user channel ownership cannot be overwritten (and same-user reactivation works)
# ---------------------------------------------------------------------------
def test_11_cross_user_ownership_protected_and_same_user_reactivation_works(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    # Editor A owns CHAN_A1 (even when verified=False, Editor B cannot hijack it!)
    fake_db.tables["social_accounts"].append({
        "id": "sa_a1",
        "user_id": EDITOR_A_ID,
        "platform": "youtube",
        "account_id": CHAN_A1,
        "account_name": "Editor A",
        "account_handle": "@editor_a",
        "verified": False,
    })
    # Also seed a pending code on Editor B attempting to verify CHAN_A1
    fake_db.tables["users"][1]["yt_verification_code"] = f"OUTCLIP-BBBBBB:{CHAN_A1}"

    async def _chan_handler(url, params, req):
        return httpx.Response(
            200,
            json=_yt_channel_payload(CHAN_A1, handle="@editor_a", description="OUTCLIP-BBBBBB OUTCLIP-AAAAAA"),
            request=req,
        )

    _mock_yt(monkeypatch, channel_handler=_chan_handler)

    # Editor B blocked on start-youtube-verification
    start_b = client.post(
        "/api/social/start-youtube-verification",
        headers=_headers(TOKEN_B),
        json={"youtube_channel": "@editor_a"},
    )
    assert start_b.status_code == 400

    # Editor B blocked on verify-youtube; Editor A's user_id is NEVER overwritten
    verify_b = client.post(
        "/api/social/verify-youtube",
        headers=_headers(TOKEN_B),
        json={"youtube_channel": "@editor_a"},
    )
    assert verify_b.status_code == 400
    assert fake_db.tables["social_accounts"][0]["user_id"] == EDITOR_A_ID
    assert fake_db.tables["social_accounts"][0]["verified"] is False

    # Editor A CAN reactivate their own unverified row
    fake_db.tables["users"][0]["yt_verification_code"] = f"OUTCLIP-AAAAAA:{CHAN_A1}"
    verify_a = client.post(
        "/api/social/verify-youtube",
        headers=_headers(TOKEN_A),
        json={"youtube_channel": "@editor_a"},
    )
    assert verify_a.status_code == 200
    assert fake_db.tables["social_accounts"][0]["user_id"] == EDITOR_A_ID
    assert fake_db.tables["social_accounts"][0]["verified"] is True


# ---------------------------------------------------------------------------
# 12. Campaign join rejects unverified or other-editor channels, accepts own verified channel
# ---------------------------------------------------------------------------
def test_12_campaign_join_enforces_verified_channel_ownership(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    # Editor A owns CHAN_A1; Editor B owns nothing (only stale JSON!)
    fake_db.tables["social_accounts"].append({
        "id": "sa_a1",
        "user_id": EDITOR_A_ID,
        "platform": "youtube",
        "account_id": CHAN_A1,
        "account_name": "Editor A",
        "account_handle": "@editor_a",
        "verified": True,
    })
    fake_db.tables["users"][1]["verified_yt_channels"] = [{"id": "ytch_stale_b", "channel_id": CHAN_B1}]
    _mock_yt(monkeypatch)

    # 1. Editor B has no verified social_accounts row -> 403 despite stale JSON
    join_b_no_chan = client.post(
        f"/api/campaigns/{CAMPAIGN_ID}/join",
        headers=_headers(TOKEN_B),
        json={"youtube_channel": CHAN_B1},
    )
    assert join_b_no_chan.status_code == 403

    # Give Editor B their own verified channel CHAN_B1, then try joining with Editor A's channel CHAN_A1 -> 400
    fake_db.tables["social_accounts"].append({
        "id": "sa_b1",
        "user_id": EDITOR_B_ID,
        "platform": "youtube",
        "account_id": CHAN_B1,
        "account_name": "Editor B",
        "account_handle": "@editor_b",
        "verified": True,
    })
    join_b_spoof_a = client.post(
        f"/api/campaigns/{CAMPAIGN_ID}/join",
        headers=_headers(TOKEN_B),
        json={"youtube_channel": "@editor_a"},
    )
    assert join_b_spoof_a.status_code == 400

    join_b_spoof_id = client.post(
        f"/api/campaigns/{CAMPAIGN_ID}/join",
        headers=_headers(TOKEN_B),
        json={"youtube_channel": CHAN_A1},
    )
    assert join_b_spoof_id.status_code == 400

    # Editor B joining with their own verified channel succeeds -> 200
    join_b_valid = client.post(
        f"/api/campaigns/{CAMPAIGN_ID}/join",
        headers=_headers(TOKEN_B),
        json={"youtube_channel": "@editor_b"},
    )
    assert join_b_valid.status_code == 200
    assert join_b_valid.json()["yt_channel_id"] == CHAN_B1


# ---------------------------------------------------------------------------
# 13. Verification codes are never exposed through profile/auth/user APIs
# ---------------------------------------------------------------------------
def test_13_verification_code_never_exposed_in_api_responses(p01a2_env):
    client, fake_db, _monkeypatch = p01a2_env
    secret_code = f"OUTCLIP-SECRET9:{CHAN_A1}"
    fake_db.tables["users"][0]["yt_verification_code"] = secret_code

    endpoints = [
        ("GET", "/api/auth/me", None),
        ("GET", f"/api/users/{EDITOR_A_ID}", None),
        ("GET", "/api/profile/me/full", None),
        ("GET", f"/api/profile/by-id/{EDITOR_A_ID}", None),
        ("GET", "/api/profile/by-username/editor_a", None),
        ("PUT", "/api/auth/profile", {"bio": "Updated bio"}),
    ]
    for method, path, body in endpoints:
        if method == "GET":
            resp = client.get(path, headers=_headers(TOKEN_A))
        else:
            resp = client.put(path, headers=_headers(TOKEN_A), json=body)
        assert resp.status_code == 200, f"{method} {path} -> {resp.text}"
        assert "yt_verification_code" not in resp.json(), f"Leaked key on {path}"
        assert "OUTCLIP-SECRET9" not in resp.text, f"Leaked secret code on {path}"


# ---------------------------------------------------------------------------
# 14. Failed verification writes do not report success
# ---------------------------------------------------------------------------
def test_14_failed_verification_writes_do_not_report_success(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    fake_db.tables["users"][0]["yt_verification_code"] = f"OUTCLIP-123456:{CHAN_A1}"

    async def _chan_handler(url, params, req):
        return httpx.Response(
            200,
            json=_yt_channel_payload(CHAN_A1, handle="@editor_a", description="Verify OUTCLIP-123456"),
            request=req,
        )

    _mock_yt(monkeypatch, channel_handler=_chan_handler)

    # Simulate failure inserting into social_accounts
    fake_db.fail_ops.add(("social_accounts", "insert"))
    resp_sa_fail = client.post(
        "/api/social/verify-youtube",
        headers=_headers(TOKEN_A),
        json={"youtube_channel": "@editor_a"},
    )
    assert resp_sa_fail.status_code == 503
    assert len(fake_db.tables["social_accounts"]) == 0

    # Simulate failure updating users mirror after social_accounts write
    fake_db.fail_ops.clear()
    fake_db.fail_ops.add(("users", "update"))
    resp_u_fail = client.post(
        "/api/social/verify-youtube",
        headers=_headers(TOKEN_A),
        json={"youtube_channel": "@editor_a"},
    )
    assert resp_u_fail.status_code == 503


# ---------------------------------------------------------------------------
# 15. Closeout: Verification retry after partial mirror failure repairs mirror & clears code
# ---------------------------------------------------------------------------
def test_15_verification_retry_after_partial_mirror_failure_is_idempotent(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    state = {"bio": "Verify OUTCLIP-RETRY1"}

    async def _chan_handler(url, params, req):
        return httpx.Response(
            200,
            json=_yt_channel_payload(CHAN_A1, handle="@editor_a", description=state["bio"]),
            request=req,
        )

    _mock_yt(monkeypatch, channel_handler=_chan_handler)

    # Seed pending verification code & warm session cache
    fake_db.tables["users"][0]["yt_verification_code"] = f"OUTCLIP-RETRY1:{CHAN_A1}"
    client.get("/api/auth/me", headers=_headers(TOKEN_A))

    # Attempt 1: social_accounts insert succeeds, but users.update fails (503)
    fake_db.fail_ops.add(("users", "update"))
    first_try = client.post(
        "/api/social/verify-youtube",
        headers=_headers(TOKEN_A),
        json={"youtube_channel": "@editor_a"},
    )
    assert first_try.status_code == 503
    assert len(fake_db.tables["social_accounts"]) == 1
    assert fake_db.tables["social_accounts"][0]["verified"] is True
    assert fake_db.tables["users"][0]["verified_yt_channels"] == []
    assert fake_db.tables["users"][0]["yt_verification_code"] == f"OUTCLIP-RETRY1:{CHAN_A1}"

    # Attempt 2 (retry): users.update recovered -> repairs mirror & clears code instead of 400 "already verified"
    fake_db.fail_ops.clear()
    retry_resp = client.post(
        "/api/social/verify-youtube",
        headers=_headers(TOKEN_A),
        json={"youtube_channel": "@editor_a"},
    )
    assert retry_resp.status_code == 200, retry_resp.text
    assert len(fake_db.tables["social_accounts"]) == 1  # No duplicate row inserted
    assert fake_db.tables["users"][0]["yt_verification_code"] is None
    assert [c["channel_id"] for c in fake_db.tables["users"][0]["verified_yt_channels"]] == [CHAN_A1]

    me_synced = client.get("/api/auth/me", headers=_headers(TOKEN_A))
    assert [c["channel_id"] for c in me_synced.json()["verified_yt_channels"]] == [CHAN_A1]

    # Attempt 3: Now that mirror is synced, start-youtube-verification rejects with 400 "already verified"
    start_already = client.post(
        "/api/social/start-youtube-verification",
        headers=_headers(TOKEN_A),
        json={"youtube_channel": "@editor_a"},
    )
    assert start_already.status_code == 400
    assert "already verified" in start_already.json()["detail"].lower()

    # Also test start-youtube-verification -> verify-youtube recovery when code was missing & mirror stale
    fake_db.tables["users"][0]["verified_yt_channels"] = []
    start_recovery = client.post(
        "/api/social/start-youtube-verification",
        headers=_headers(TOKEN_A),
        json={"youtube_channel": "@editor_a"},
    )
    assert start_recovery.status_code == 200, start_recovery.text
    new_code = start_recovery.json()["verification_code"]
    state["bio"] = f"Channel bio {new_code}"

    finish_recovery = client.post(
        "/api/social/verify-youtube",
        headers=_headers(TOKEN_A),
        json={"youtube_channel": "@editor_a"},
    )
    assert finish_recovery.status_code == 200, finish_recovery.text
    assert [c["channel_id"] for c in fake_db.tables["users"][0]["verified_yt_channels"]] == [CHAN_A1]
    assert fake_db.tables["users"][0]["yt_verification_code"] is None


# ---------------------------------------------------------------------------
# 16. Closeout: Removal retry after partial mirror failure repairs mirror instead of 404
# ---------------------------------------------------------------------------
def test_16_removal_retry_after_partial_mirror_failure_is_idempotent(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    fake_db.tables["social_accounts"].append({
        "id": "sa_rem_1",
        "user_id": EDITOR_A_ID,
        "platform": "youtube",
        "account_id": CHAN_A1,
        "account_name": "Editor A",
        "account_handle": "@editor_a",
        "verified": True,
    })
    fake_db.tables["users"][0]["verified_yt_channels"] = [
        {"id": "ytch_legacy_rem_1", "channel_id": CHAN_A1, "verified": True}
    ]
    _mock_yt(monkeypatch, video_map={VID_1: _yt_video_payload(VID_1, CHAN_A1)})

    # Warm session cache
    client.get("/api/auth/me", headers=_headers(TOKEN_A))

    # Attempt 1: social_accounts sets verified=False, then users.update fails (503)
    fake_db.fail_ops.add(("users", "update"))
    rem_fail = client.delete("/api/social/verified-channels/sa_rem_1", headers=_headers(TOKEN_A))
    assert rem_fail.status_code == 503
    assert fake_db.tables["social_accounts"][0]["verified"] is False
    assert len(fake_db.tables["users"][0]["verified_yt_channels"]) == 1  # Stale mirror remains

    # Authoritative submission check is ALREADY blocked immediately despite stale mirror
    sub_blocked = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": f"https://youtube.com/shorts/{VID_1}"},
    )
    assert sub_blocked.status_code == 403

    # Attempt 2 (retry): users.update recovered -> repairs mirror (200) instead of returning 404
    fake_db.fail_ops.clear()
    rem_retry = client.delete("/api/social/verified-channels/sa_rem_1", headers=_headers(TOKEN_A))
    assert rem_retry.status_code == 200, rem_retry.text
    assert fake_db.tables["users"][0]["verified_yt_channels"] == []
    assert fake_db.tables["social_accounts"][0]["verified"] is False

    me_clean = client.get("/api/auth/me", headers=_headers(TOKEN_A))
    assert me_clean.json()["verified_yt_channels"] == []

    # Attempt 3: Mirror is now clean and channel is revoked -> returns 404
    rem_done = client.delete("/api/social/verified-channels/sa_rem_1", headers=_headers(TOKEN_A))
    assert rem_done.status_code == 404

    # Also verify retry using legacy ytch_ ID when mirror still holds the stale entry
    fake_db.tables["users"][0]["verified_yt_channels"] = [
        {"id": "ytch_legacy_rem_1", "channel_id": CHAN_A1, "verified": True}
    ]
    rem_legacy_retry = client.delete("/api/social/verified-channels/ytch_legacy_rem_1", headers=_headers(TOKEN_A))
    assert rem_legacy_retry.status_code == 200
    assert fake_db.tables["users"][0]["verified_yt_channels"] == []


# ---------------------------------------------------------------------------
# 17. Closeout: Mirror recovery NEVER reactivates a verified=False channel
# ---------------------------------------------------------------------------
def test_17_recovery_never_accidentally_reactivates_revoked_channel(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    fake_db.tables["social_accounts"].append({
        "id": "sa_revoked_1",
        "user_id": EDITOR_A_ID,
        "platform": "youtube",
        "account_id": CHAN_A1,
        "account_name": "Editor A",
        "account_handle": "@editor_a",
        "verified": False,
    })
    # Stale mirror claims verified=True while authoritative social_accounts is verified=False
    fake_db.tables["users"][0]["verified_yt_channels"] = [
        {"id": "sa_revoked_1", "channel_id": CHAN_A1, "verified": True}
    ]
    fake_db.tables["users"][0]["yt_verification_code"] = f"OUTCLIP-NOCODE:{CHAN_A1}"

    async def _chan_handler_no_code(url, params, req):
        return httpx.Response(
            200,
            json=_yt_channel_payload(CHAN_A1, handle="@editor_a", description="No verification token here"),
            request=req,
        )

    _mock_yt(
        monkeypatch,
        video_map={VID_1: _yt_video_payload(VID_1, CHAN_A1)},
        channel_handler=_chan_handler_no_code,
    )

    # Calling verify-youtube without live code in description fails and keeps verified=False
    v_resp = client.post(
        "/api/social/verify-youtube",
        headers=_headers(TOKEN_A),
        json={"youtube_channel": "@editor_a"},
    )
    assert v_resp.status_code == 400
    assert fake_db.tables["social_accounts"][0]["verified"] is False

    # Calling DELETE repairs the stale mirror without reactivating social_accounts
    d_resp = client.delete("/api/social/verified-channels/sa_revoked_1", headers=_headers(TOKEN_A))
    assert d_resp.status_code == 200
    assert fake_db.tables["social_accounts"][0]["verified"] is False
    assert fake_db.tables["users"][0]["verified_yt_channels"] == []

    # Submission remains strictly rejected
    sub_resp = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": f"https://youtube.com/shorts/{VID_1}"},
    )
    assert sub_resp.status_code == 403


# ---------------------------------------------------------------------------
# 18. Closeout: Reconciliation handles empty and malformed verified_at safely
# ---------------------------------------------------------------------------
def test_18_reconciliation_handles_empty_and_malformed_verified_at_timestamps():
    assert normalize_iso_timestamp("") is None
    assert normalize_iso_timestamp("   ") is None
    assert normalize_iso_timestamp("not-a-timestamp") is None
    assert normalize_iso_timestamp("2026-99-99T00:00:00Z") is None
    assert normalize_iso_timestamp("2026-11-30T10:00:00\x00Z") is None
    assert normalize_iso_timestamp(123456) is None
    assert normalize_iso_timestamp(None) is None
    assert normalize_iso_timestamp("2026-11-30T10:15:30Z") == "2026-11-30T10:15:30+00:00"
    assert normalize_iso_timestamp("2026-11-30T10:15:30") == "2026-11-30T10:15:30+00:00"

    users_rows = [
        {
            "user_id": "u_ts",
            "verified_yt_channels": [
                {"channel_id": "UC_TS_EMPTY_01", "verified_at": ""},
                {"channel_id": "UC_TS_BLANK_02", "verified_at": "   "},
                {"channel_id": "UC_TS_BAD_0003", "verified_at": "yesterday-ish"},
                {"channel_id": "UC_TS_INT_0004", "verified_at": 1700000000},
                {"channel_id": "UC_TS_VALID_05", "verified_at": "2026-11-30T10:15:30Z"},
            ],
        }
    ]
    report = analyze_channel_reconciliation(users_rows, [])
    assert len(report.eligible_backfills) == 5

    by_acc = {b["account_id"]: b for b in report.eligible_backfills}
    assert by_acc["UC_TS_EMPTY_01"]["verified_at"] is None
    assert by_acc["UC_TS_EMPTY_01"]["raw_verified_at_was_invalid"] is True
    assert by_acc["UC_TS_BLANK_02"]["verified_at"] is None
    assert by_acc["UC_TS_BAD_0003"]["verified_at"] is None
    assert by_acc["UC_TS_INT_0004"]["verified_at"] is None
    assert by_acc["UC_TS_VALID_05"]["verified_at"] == "2026-11-30T10:15:30+00:00"
    assert by_acc["UC_TS_VALID_05"]["raw_verified_at_was_invalid"] is False

    sql_text = render_proposed_sql(report)
    assert "''::timestamptz" not in sql_text
    assert "'   '::timestamptz" not in sql_text
    assert "yesterday-ish" not in sql_text
    assert "'2026-11-30T10:15:30+00:00'::timestamptz" in sql_text
    assert sql_text.count("TRUE, NOW()") == 4


# ---------------------------------------------------------------------------
# 19. Closeout: Generated backfill ID collision resistance & SQL conflict safety
# ---------------------------------------------------------------------------
def test_19_reconciliation_deterministic_backfill_id_collision_resistance():
    # Two pairs sharing identical 6-character suffixes previously collided under truncation schemes
    users_rows = [
        {"user_id": "user_alpha_123456", "verified_yt_channels": [{"channel_id": "UC_AAA_999999"}]},
        {"user_id": "user_bravo_123456", "verified_yt_channels": [{"channel_id": "UC_BBB_999999"}]},
    ]
    # Pre-seed an existing social_accounts row whose ID equals the initial deterministic hash of user_alpha
    probe_reserved: Set[str] = set()
    initial_alpha_id = deterministic_backfill_id("user_alpha_123456", "UC_AAA_999999", probe_reserved)

    existing_sa = [
        {
            "id": initial_alpha_id,
            "user_id": "user_other",
            "platform": "youtube",
            "account_id": "UC_OTHER_EXISTING",
            "verified": True,
        }
    ]

    report = analyze_channel_reconciliation(users_rows, existing_sa)
    assert len(report.eligible_backfills) == 2
    generated_ids = [b["id"] for b in report.eligible_backfills]
    assert len(set(generated_ids)) == 2
    assert initial_alpha_id not in generated_ids  # Salted away from existing primary key collision
    for gid in generated_ids:
        assert gid.startswith("sa_bf_") and len(gid) == 30

    sql_text = render_proposed_sql(report)
    assert "WHERE NOT EXISTS (SELECT 1 FROM public.social_accounts existing" in sql_text
    assert "ON CONFLICT DO NOTHING;" in sql_text


# ---------------------------------------------------------------------------
# 20. Closeout: Stale or empty JSON mirror flagged for manual review (never auto-revoked)
# ---------------------------------------------------------------------------
def test_20_reconciliation_stale_or_empty_mirror_flagged_for_manual_review_not_revoked():
    users_rows = [
        {"user_id": "u_null_mirror", "verified_yt_channels": None},
        {"user_id": "u_empty_mirror", "verified_yt_channels": []},
        {
            "user_id": "u_partial_mirror",
            "verified_yt_channels": [{"channel_id": "UC_PARTIAL_KEEP"}],
        },
    ]
    sa_rows = [
        {"id": "sa_1", "user_id": "u_null_mirror", "platform": "youtube", "account_id": "UC_NULL_MIRROR_1", "verified": True},
        {"id": "sa_2", "user_id": "u_empty_mirror", "platform": "youtube", "account_id": "UC_EMPTY_MIRROR_2", "verified": True},
        {"id": "sa_3", "user_id": "u_partial_mirror", "platform": "youtube", "account_id": "UC_PARTIAL_KEEP", "verified": True},
        {"id": "sa_4", "user_id": "u_partial_mirror", "platform": "youtube", "account_id": "UC_PARTIAL_STALE", "verified": True},
        {"id": "sa_5", "user_id": "u_missing_user", "platform": "youtube", "account_id": "UC_MISSING_USER_5", "verified": True},
    ]

    report = analyze_channel_reconciliation(users_rows, sa_rows)
    assert [x["channel_id"] for x in report.in_both] == ["UC_PARTIAL_KEEP"]

    states_by_acc = {m["account_id"]: m["mirror_state"] for m in report.manual_review_social_only}
    assert states_by_acc == {
        "UC_NULL_MIRROR_1": "null_or_missing",
        "UC_EMPTY_MIRROR_2": "empty_array",
        "UC_PARTIAL_STALE": "non_empty_array",
        "UC_MISSING_USER_5": "user_missing_from_snapshot",
    }

    sql_text = render_proposed_sql(report)
    # Only the malformed/non-UC guard UPDATE may appear; none of the valid active channels may be revoked
    assert sql_text.count("UPDATE public.social_accounts") == 1
    for acc_id in states_by_acc:
        assert f"-- MANUAL REVIEW:" in sql_text
        assert f"account_id={acc_id}" in sql_text
        assert f"'{acc_id}'" not in sql_text


# ---------------------------------------------------------------------------
# 21. Closeout: Malformed snapshot entries, non-boolean verified, & duplicate yt/youtube rows
# ---------------------------------------------------------------------------
def test_21_reconciliation_malformed_snapshot_entries_and_duplicate_yt_variants():
    users_rows = [
        "not-a-user-object",
        {"user_id": ""},
        {"user_id": "u_non_list", "verified_yt_channels": {"channel_id": "UC_BAD_DICT"}},
        {
            "user_id": "u_mixed",
            "verified_yt_channels": [
                "scalar-entry",
                123,
                {"channel_id": "UC_STR_FALSE", "verified": "false"},
                {"channel_id": "UC_INT_ONE", "verified": 1},
                {"channel_id": "UC_EXPLICIT_FALSE", "verified": False},
                {"channel_id": "UC_DUP_VARIANT", "verified": True},
            ],
        },
        {
            # Attempts to claim UC_MALFORMED_SA_OWNER via JSON, which belongs to u_sa_owner in social_accounts
            "user_id": "u_attacker_json",
            "verified_yt_channels": [{"channel_id": "UC_MALFORMED_SA_OWNER", "verified": True}],
        },
    ]
    sa_rows = [
        "not-a-sa-object",
        # Duplicate (user_id, account_id) across 'yt' and 'youtube' platform variants
        {"id": "sa_yt_old", "user_id": "u_mixed", "platform": "yt", "account_id": "UC_DUP_VARIANT", "verified": False},
        {"id": "sa_youtube_canon", "user_id": "u_mixed", "platform": "youtube", "account_id": "UC_DUP_VARIANT", "verified": True},
        # Non-boolean verified value in social_accounts still protects owner against cross-user JSON backfill!
        {"id": "sa_str_bool", "user_id": "u_sa_owner", "platform": "youtube", "account_id": "UC_MALFORMED_SA_OWNER", "verified": "true"},
    ]

    report = analyze_channel_reconciliation(users_rows, sa_rows)

    # Duplicate yt/youtube variant deterministically selects 'youtube' verified=True as canonical
    assert len(report.duplicate_platform_variants) == 1
    dup = report.duplicate_platform_variants[0]
    assert dup["account_id"] == "UC_DUP_VARIANT"
    assert dup["canonical_id"] == "sa_youtube_canon"
    assert dup["any_verified"] is True
    assert len(report.in_both) == 1
    assert report.in_both[0]["social_account_id"] == "sa_youtube_canon"

    # Cross-user protection still catches UC_MALFORMED_SA_OWNER and never backfills it to u_attacker_json
    assert len(report.eligible_backfills) == 0
    assert any(c["channel_id"] == "UC_MALFORMED_SA_OWNER" for c in report.cross_user_conflicts)

    # All malformed entries are cleanly recorded without crashing
    reasons = [r["reason"] for r in report.invalid_records]
    assert "Non-object row in users snapshot" in reasons
    assert "Missing user_id in users snapshot" in reasons
    assert "Non-array verified_yt_channels value" in reasons
    assert "Non-object entry in verified_yt_channels array" in reasons
    assert "Non-boolean 'verified' field in verified_yt_channels entry" in reasons
    assert "Non-object row in social_accounts snapshot" in reasons
    assert "Non-boolean 'verified' value in social_accounts" in reasons

