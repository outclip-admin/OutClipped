"""Focused, isolated tests for P01-A: YouTube Shorts Submission Integrity.

Covers all 10 required verification scenarios using an in-memory FakeSupabase
and mocked YouTube Data API v3 responses. Makes zero live network or database calls.
"""
import os
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("SUPABASE_URL", "https://isolated-test.supabase.invalid")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "isolated-test-key")

import deps  # noqa: E402
import routers.campaigns as campaigns_module  # noqa: E402
from ocv_calculator import calculate_ocv_metrics  # noqa: E402
from server import app, require_private_beta_user  # noqa: E402
from tests.fake_rpc import FakeRpc  # noqa: E402


EDITOR_ID = "user_editor_p01a"
CREATOR_ID = "user_creator_p01a"
CAMPAIGN_ID = "camp_p01a_1"
VERIFIED_CHANNEL_ID = "UC_VERIFIED_EDITOR_CHAN1"
VIDEO_ID = "dQw4w9WgXcQ"
VALID_SHORT_URL = f"https://youtube.com/shorts/{VIDEO_ID}"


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
        self._single = False
        self._maybe_single = False
        self._limit: Optional[int] = None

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

    def order(self, *_args, **_kwargs):
        return self

    def limit(self, count: int):
        self._limit = count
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
        for f, v in self._gte_filters:
            rv = row.get(f)
            if rv is None or str(rv) < str(v):
                return False
        return True

    def execute(self) -> _FakeResponse:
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
        if self._limit is not None:
            results = results[: self._limit]
        if self._single or self._maybe_single:
            return _FakeResponse(results[0] if results else None)
        return _FakeResponse(results)


class FakeSupabase:
    def __init__(self):
        self.tables: Dict[str, List[dict]] = {
            "users": [],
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


def _make_yt_api_response(
    *,
    video_id: str = VIDEO_ID,
    channel_id: str = VERIFIED_CHANNEL_ID,
    channel_title: str = "Verified Editor Channel",
    title: str = "Authoritative Short Title",
    published_at: str = "2026-11-29T12:30:00Z",
    views: Optional[int] = 1500,
    likes: Optional[int] = 120,
    comments: Optional[int] = 15,
    privacy_status: str = "public",
    upload_status: str = "processed",
    live_broadcast_content: str = "none",
    duration: Optional[str] = "PT45S",
    include_content_details: bool = True,
) -> dict:
    statistics: Dict[str, str] = {}
    if views is not None:
        statistics["viewCount"] = str(views)
    if likes is not None:
        statistics["likeCount"] = str(likes)
    if comments is not None:
        statistics["commentCount"] = str(comments)

    item: Dict[str, Any] = {
        "id": video_id,
        "snippet": {
            "channelId": channel_id,
            "channelTitle": channel_title,
            "title": title,
            "publishedAt": published_at,
            "liveBroadcastContent": live_broadcast_content,
        },
        "statistics": statistics,
        "status": {
            "privacyStatus": privacy_status,
            "uploadStatus": upload_status,
        },
    }
    if include_content_details:
        content_details: Dict[str, Any] = {}
        if duration is not None:
            content_details["duration"] = duration
        item["contentDetails"] = content_details

    return {"items": [item]}


@pytest.fixture
def env_setup(monkeypatch):
    fake_db = FakeSupabase()
    editor_user = {
        "user_id": EDITOR_ID,
        "email": "editor@example.com",
        "role": "EDITOR",
        "lifetime_points": 0.0,
        "verified_yt_channels": [],
    }
    fake_db.tables["users"].append(dict(editor_user))
    fake_db.tables["social_accounts"].append(
        {
            "id": "sa_1",
            "user_id": EDITOR_ID,
            "platform": "youtube",
            "account_id": VERIFIED_CHANNEL_ID,
            "account_name": "Verified Editor Channel",
            "account_handle": "@verified_editor",
            "verified": True,
        }
    )
    fake_db.tables["campaigns"].append(
        {
            "campaign_id": CAMPAIGN_ID,
            "creator_id": CREATOR_ID,
            "title": "Test Campaign",
            "status": "ACTIVE",
            "escrow_funded": True,
            "bounty_pool": 2000.0,
            "target_ocv": 20000.0,
            "ocv_target": 20000.0,
            "total_points": 0.0,
        }
    )
    fake_db.tables["participations"].append(
        {
            "participation_id": "part_1",
            "campaign_id": CAMPAIGN_ID,
            "editor_id": EDITOR_ID,
            "total_points": 0.0,
            "ocv_earned": 0.0,
            "payout_status": "PENDING",
        }
    )

    monkeypatch.setattr(deps, "supabase", fake_db)
    monkeypatch.setattr(campaigns_module, "supabase", fake_db)
    monkeypatch.setenv("YOUTUBE_API_KEY", "test-yt-api-key-valid")
    monkeypatch.setattr(campaigns_module, "YOUTUBE_API_KEY", campaigns_module._INITIAL_YOUTUBE_API_KEY)

    # Guardrail: active submission must NEVER call legacy deps.fetch_youtube_stats (which has mock fallbacks)
    async def _forbidden_legacy_helper(*_args, **_kwargs):
        raise AssertionError("Submission flow must not call legacy deps.fetch_youtube_stats")

    monkeypatch.setattr(deps, "fetch_youtube_stats", _forbidden_legacy_helper)
    monkeypatch.setattr(campaigns_module, "fetch_youtube_stats", _forbidden_legacy_helper)

    state = {"user": editor_user, "yt_calls": []}

    async def _fake_get_current_user(*_args, **_kwargs):
        if state["user"] is None:
            from fastapi import HTTPException
            raise HTTPException(status_code=401, detail="Not authenticated")
        return state["user"]

    monkeypatch.setattr(campaigns_module, "get_current_user", _fake_get_current_user)
    app.dependency_overrides[require_private_beta_user] = lambda: state["user"]

    client = TestClient(app)
    try:
        yield client, fake_db, state, monkeypatch
    finally:
        app.dependency_overrides.pop(require_private_beta_user, None)


def _mock_youtube_http(monkeypatch, state, handler):
    async def _fake_get(self, url, params=None, **kwargs):
        state["yt_calls"].append({"url": url, "params": dict(params or {})})
        return await handler(url, params or {})

    monkeypatch.setattr(httpx.AsyncClient, "get", _fake_get)


# ---------------------------------------------------------------------------
# 1. Client-supplied fake metrics are ignored
# ---------------------------------------------------------------------------
def test_client_supplied_fake_metrics_are_ignored(env_setup):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_ok(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(
            200,
            json=_make_yt_api_response(
                views=150,
                likes=10,
                comments=2,
                title="True YouTube Short",
                channel_title="True Channel Name",
                published_at="2026-11-28T09:15:00Z",
            ),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_ok)

    resp = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": VALID_SHORT_URL,
            "views": 5_000_000,
            "likes": 250_000,
            "comments": 40_000,
            "shares": 9_999,
            "uploaded_at": "2020-01-01T00:00:00Z",
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()

    expected_ocv = calculate_ocv_metrics(views=150, likes=10, comments=2)["total_ocv"]
    assert expected_ocv == 3.45  # 150 * 0.02 * 1.15 (8% engagement) = 3.45, NOT ~500,000 from fake views

    assert body["views"] == 150
    assert body["likes"] == 10
    assert body["comments"] == 2
    assert body["ocv"] == expected_ocv
    assert body["points"] == expected_ocv
    assert body["title"] == "True YouTube Short"
    assert body["channel_id"] == VERIFIED_CHANNEL_ID
    assert body["channel_name"] == "True Channel Name"
    assert body["published_at"] == "2026-11-28T09:15:00Z"
    assert body["yt_meta"]["shares"] == 0
    assert "uploaded_at" not in body["yt_meta"]

    assert len(fake_db.tables["clips"]) == 1
    stored = fake_db.tables["clips"][0]
    assert stored["views"] == 150
    assert stored["ocv"] == expected_ocv
    assert fake_db.tables["users"][0]["lifetime_points"] == expected_ocv


# ---------------------------------------------------------------------------
# 2. A valid YouTube video with zero views is accepted
# ---------------------------------------------------------------------------
def test_zero_view_youtube_short_is_accepted(env_setup):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_zero(url, params):
        req = httpx.Request("GET", url, params=params)
        # Simulate brand-new Short with 0 views and hidden/omitted likeCount & commentCount
        return httpx.Response(
            200,
            json=_make_yt_api_response(views=0, likes=None, comments=None),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_zero)

    resp = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": VALID_SHORT_URL,
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["views"] == 0
    assert body["likes"] == 0
    assert body["comments"] == 0
    assert body["ocv"] == 0.0
    assert body["points"] == 0.0
    assert len(fake_db.tables["clips"]) == 1


# ---------------------------------------------------------------------------
# 3. Invalid YouTube URLs cannot bypass channel verification (and valid URL formats work)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "bad_url",
    [
        "",
        "   ",
        "not-a-url",
        "https://example.com/video/123",
        "https://instagram.com/reel/C1234567890/",
        "https://www.tiktok.com/@creator/video/7123456789",
        f"https://evil.com/?redirect=https://youtube.com/shorts/{VIDEO_ID}",
        f"https://notyoutube.com/shorts/{VIDEO_ID}",
        f"javascript:alert(1)//https://youtube.com/shorts/{VIDEO_ID}",
        "https://youtube.com/shorts/short",
        "https://youtube.com/shorts/too_long_video_id_12345",
        "https://youtube.com/@somehandle",
    ],
)
def test_invalid_youtube_url_cannot_bypass_verification(env_setup, bad_url):
    client, fake_db, state, monkeypatch = env_setup

    async def _unexpected_yt_call(url, params):
        raise AssertionError("YouTube API should not be called for malformed URLs")

    _mock_youtube_http(monkeypatch, state, _unexpected_yt_call)

    # Attempt old bypass: invalid URL + large self-reported views
    resp = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": bad_url,
            "views": 999_999,
            "likes": 50_000,
        },
    )
    assert resp.status_code == 400
    assert len(state["yt_calls"]) == 0
    assert len(fake_db.tables["clips"]) == 0

    resp_short = client.post(
        f"/api/campaigns/{CAMPAIGN_ID}/submit-short",
        json={"short_url": bad_url},
    )
    assert resp_short.status_code == 400
    assert len(fake_db.tables["clips"]) == 0


@pytest.mark.parametrize(
    "supported_url,expected_vid",
    [
        ("https://youtube.com/shorts/AbCdEfGhIj1", "AbCdEfGhIj1"),
        ("https://www.youtube.com/shorts/AbCdEfGhIj2?feature=share", "AbCdEfGhIj2"),
        ("https://m.youtube.com/shorts/AbCdEfGhIj3/", "AbCdEfGhIj3"),
        ("https://www.youtube.com/watch?v=AbCdEfGhIj4&ab_channel=Test", "AbCdEfGhIj4"),
        ("https://youtu.be/AbCdEfGhIj5?si=xyz123", "AbCdEfGhIj5"),
    ],
)
def test_supported_youtube_url_formats_accepted(env_setup, supported_url, expected_vid):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_ok(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(
            200,
            json=_make_yt_api_response(video_id=expected_vid, views=250, likes=20, comments=3),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_ok)

    resp = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": supported_url,
        },
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["video_id"] == expected_vid


# ---------------------------------------------------------------------------
# 4. A video belonging to an unverified channel (or editor with no verified channel) is rejected
# ---------------------------------------------------------------------------
def test_video_from_unverified_channel_is_rejected(env_setup):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_wrong_owner(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(
            200,
            json=_make_yt_api_response(channel_id="UC_SOME_OTHER_CHANNEL_99"),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_wrong_owner)

    resp = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": VALID_SHORT_URL,
        },
    )
    assert resp.status_code == 400
    assert "not verified" in resp.json()["detail"].lower()
    assert len(fake_db.tables["clips"]) == 0

    resp_short = client.post(
        f"/api/campaigns/{CAMPAIGN_ID}/submit-short",
        json={"short_url": VALID_SHORT_URL},
    )
    assert resp_short.status_code == 400
    assert "not verified" in resp_short.json()["detail"].lower()
    assert len(fake_db.tables["clips"]) == 0


def test_editor_without_any_verified_channel_is_rejected(env_setup):
    client, fake_db, state, monkeypatch = env_setup
    # Mark social_account unverified and clear verified_yt_channels
    fake_db.tables["social_accounts"][0]["verified"] = False
    state["user"]["verified_yt_channels"] = []

    async def _unexpected_yt_call(url, params):
        raise AssertionError("Should reject before calling YouTube API when user has no verified channel")

    _mock_youtube_http(monkeypatch, state, _unexpected_yt_call)

    resp = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": VALID_SHORT_URL,
        },
    )
    assert resp.status_code == 403
    assert "verify your youtube channel" in resp.json()["detail"].lower()
    assert len(fake_db.tables["clips"]) == 0


# ---------------------------------------------------------------------------
# 5. Instagram, TikTok, and arbitrary platforms are rejected
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "unsupported_platform",
    ["INSTAGRAM_REELS", "TIKTOK", "INSTAGRAM", "VIMEO", "TWITTER", "YOUTUBE", "", None],
)
def test_unsupported_platforms_are_rejected(env_setup, unsupported_platform):
    client, fake_db, state, monkeypatch = env_setup

    async def _unexpected_yt_call(url, params):
        raise AssertionError("YouTube API must not be called for unsupported platforms")

    _mock_youtube_http(monkeypatch, state, _unexpected_yt_call)

    resp = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": unsupported_platform,
            "clip_url": VALID_SHORT_URL,
            "views": 100_000,
            "likes": 5_000,
        },
    )
    assert resp.status_code == 400
    assert "only youtube shorts" in resp.json()["detail"].lower()
    assert len(fake_db.tables["clips"]) == 0


# ---------------------------------------------------------------------------
# 6. Invalid, private, deleted, or unavailable videos are rejected
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "yt_payload",
    [
        {"items": []},  # Invalid, deleted, or private video (standard YouTube Data API v3 empty items)
        _make_yt_api_response(privacy_status="private"),
        _make_yt_api_response(upload_status="deleted"),
        _make_yt_api_response(upload_status="rejected"),
        {"items": [{"id": VIDEO_ID, "snippet": {}, "statistics": {"viewCount": "500"}}]},  # Missing channelId
    ],
)
def test_unavailable_private_or_deleted_videos_are_rejected(env_setup, yt_payload):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_unavailable(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(200, json=yt_payload, request=req)

    _mock_youtube_http(monkeypatch, state, _yt_unavailable)

    resp = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": VALID_SHORT_URL,
            "views": 50_000,
        },
    )
    assert resp.status_code == 400
    assert len(fake_db.tables["clips"]) == 0


# ---------------------------------------------------------------------------
# 7. Missing API configuration and API failures fail closed (no mock stats)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("bad_key", ["", "   ", "AIzaSyMOCK_DEV_KEY"])
def test_missing_or_mock_youtube_api_key_fails_closed_503(env_setup, bad_key):
    client, fake_db, state, monkeypatch = env_setup
    if bad_key == "":
        monkeypatch.delenv("YOUTUBE_API_KEY", raising=False)
    else:
        monkeypatch.setenv("YOUTUBE_API_KEY", bad_key)

    resp = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": VALID_SHORT_URL,
            "views": 10_000,
        },
    )
    assert resp.status_code == 503
    assert len(fake_db.tables["clips"]) == 0

    resp_short = client.post(
        f"/api/campaigns/{CAMPAIGN_ID}/submit-short",
        json={"short_url": VALID_SHORT_URL},
    )
    assert resp_short.status_code == 503
    assert len(fake_db.tables["clips"]) == 0


def test_youtube_api_timeout_and_upstream_error_fail_closed_502(env_setup):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_timeout(url, params):
        raise httpx.ReadTimeout("Timed out contacting YouTube")

    _mock_youtube_http(monkeypatch, state, _yt_timeout)

    resp_timeout = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": VALID_SHORT_URL,
        },
    )
    assert resp_timeout.status_code == 502
    assert len(fake_db.tables["clips"]) == 0

    async def _yt_500(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(500, json={"error": {"message": "Internal Error"}}, request=req)

    _mock_youtube_http(monkeypatch, state, _yt_500)

    resp_500 = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": VALID_SHORT_URL,
        },
    )
    assert resp_500.status_code == 502
    # Ensure secret API key is never leaked in error responses
    assert "test-yt-api-key-valid" not in resp_500.text
    assert len(fake_db.tables["clips"]) == 0


# ---------------------------------------------------------------------------
# 8. Active submission path respects remaining campaign OCV cap
# ---------------------------------------------------------------------------
def test_active_submission_enforces_remaining_campaign_ocv_cap(env_setup):
    client, fake_db, state, monkeypatch = env_setup
    # Set target_ocv = 20,000 and seed an existing active clip with 18,500 OCV
    fake_db.tables["campaigns"][0]["bounty_pool"] = 2000.0
    fake_db.tables["campaigns"][0]["target_ocv"] = 20000.0
    fake_db.tables["campaigns"][0]["ocv_target"] = 20000.0
    fake_db.tables["clips"].append(
        {
            "clip_id": "clip_existing_1",
            "campaign_id": CAMPAIGN_ID,
            "editor_id": "other_editor",
            "video_id": "ExistingV01",
            "clip_url": "https://youtube.com/shorts/ExistingV01",
            "ocv": 18500.0,
            "points": 18500.0,
            "is_deleted": False,
            "submitted_at": "2026-11-29T01:00:00+00:00",
        }
    )

    async def _yt_high_views(url, params):
        req = httpx.Request("GET", url, params=params)
        # 100,000 views, 5,000 likes, 1,000 comments -> raw_ocv = 10,912.0
        return httpx.Response(
            200,
            json=_make_yt_api_response(views=100_000, likes=5_000, comments=1_000),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_high_views)

    resp = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": VALID_SHORT_URL,
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()

    assert body["yt_meta"]["raw_ocv"] == 10912.0
    assert body["ocv"] == 1500.0
    assert body["points"] == 1500.0
    assert fake_db.tables["users"][0]["lifetime_points"] == 1500.0
    # Campaign reached 100% OCV (18,500 + 1,500 = 20,000) -> transitioned to PENDING_REVIEW
    assert fake_db.tables["campaigns"][0]["status"] == "PENDING_REVIEW"


# ---------------------------------------------------------------------------
# 9. Existing daily submission and duplicate protections (plus soft-delete recovery)
# ---------------------------------------------------------------------------
def test_duplicate_rejection_and_soft_delete_recovery(env_setup):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_ok(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(
            200,
            json=_make_yt_api_response(views=500, likes=30, comments=5),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_ok)

    # First submission succeeds
    first = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": VALID_SHORT_URL,
        },
    )
    assert first.status_code == 200
    first_clip_id = first.json()["clip_id"]

    # Duplicate submission using youtu.be alias for the SAME video_id is rejected
    dup = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": f"https://youtu.be/{VIDEO_ID}",
        },
    )
    assert dup.status_code == 400
    assert "already been submitted" in dup.json()["detail"].lower()
    assert len(fake_db.tables["clips"]) == 1

    # Soft-delete the clip, then resubmit -> recovers existing clip_id
    fake_db.tables["clips"][0]["is_deleted"] = True
    recovered = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": VALID_SHORT_URL,
        },
    )
    assert recovered.status_code == 200
    assert recovered.json()["clip_id"] == first_clip_id
    assert recovered.json()["is_deleted"] is False
    assert len(fake_db.tables["clips"]) == 1


def test_daily_submission_limit_enforced_on_both_endpoints(env_setup):
    client, fake_db, state, monkeypatch = env_setup
    now = datetime.now(timezone.utc)
    today_ts = now.replace(hour=0, minute=1, second=0, microsecond=0).isoformat()
    yesterday_ts = (now - timedelta(days=1)).isoformat()

    # Yesterday's clip does NOT count toward today's 10-clip limit
    fake_db.tables["clips"].append(
        {
            "clip_id": "clip_yesterday",
            "campaign_id": "other_camp",
            "editor_id": EDITOR_ID,
            "video_id": "YestVideo01",
            "is_deleted": False,
            "submitted_at": yesterday_ts,
        }
    )
    # Seed 10 active clips submitted today
    for idx in range(10):
        fake_db.tables["clips"].append(
            {
                "clip_id": f"clip_today_{idx}",
                "campaign_id": "other_camp",
                "editor_id": EDITOR_ID,
                "video_id": f"TodayVid_{idx:02d}",
                "is_deleted": False,
                "submitted_at": today_ts,
            }
        )

    async def _yt_ok(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(200, json=_make_yt_api_response(views=200), request=req)

    _mock_youtube_http(monkeypatch, state, _yt_ok)

    # 11th clip via /api/clips -> blocked
    resp_clip = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": VALID_SHORT_URL,
        },
    )
    assert resp_clip.status_code == 400
    assert "daily submission limit" in resp_clip.json()["detail"].lower()

    # 11th clip via /submit-short -> also blocked (closes prior bypass)
    resp_short = client.post(
        f"/api/campaigns/{CAMPAIGN_ID}/submit-short",
        json={"short_url": VALID_SHORT_URL},
    )
    assert resp_short.status_code == 400
    assert "daily submission limit" in resp_short.json()["detail"].lower()

    # Soft-deleting one of today's clips frees a slot (9 active today)
    fake_db.tables["clips"][-1]["is_deleted"] = True
    resp_allowed = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": VALID_SHORT_URL,
        },
    )
    assert resp_allowed.status_code == 200


# ---------------------------------------------------------------------------
# 10. Legacy frontend payloads do not cause validation failures
# ---------------------------------------------------------------------------
def test_legacy_frontend_payload_compatibility(env_setup):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_ok(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(
            200,
            json=_make_yt_api_response(views=900, likes=45, comments=6),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_ok)

    # Exact legacy payload structure previously sent by CampaignDetail.jsx / CampaignSubmissions.jsx
    legacy_resp = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": VALID_SHORT_URL,
            "views": 0,
            "likes": 0,
            "comments": 0,
            "shares": 0,
            "uploaded_at": "2026-11-30T10:00:00.000Z",
        },
    )
    assert legacy_resp.status_code == 200, legacy_resp.text
    data = legacy_resp.json()
    assert data["views"] == 900
    assert data["likes"] == 45
    assert data["comments"] == 6
    assert data["published_at"] == "2026-11-29T12:30:00Z"


def test_auth_role_campaign_and_participation_guards_preserved(env_setup):
    client, fake_db, state, monkeypatch = env_setup

    # 1. Non-EDITOR role rejected (403)
    state["user"] = {"user_id": CREATOR_ID, "email": "creator@example.com", "role": "CREATOR"}
    resp_role = client.post(
        "/api/clips",
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": VALID_SHORT_URL},
    )
    assert resp_role.status_code == 403

    # Restore EDITOR user
    state["user"] = {
        "user_id": EDITOR_ID,
        "email": "editor@example.com",
        "role": "EDITOR",
        "verified_yt_channels": [],
    }

    # 2. Unjoined editor rejected (400 on /api/clips, 403 on /submit-short)
    saved_parts = list(fake_db.tables["participations"])
    fake_db.tables["participations"].clear()
    resp_unjoined_clip = client.post(
        "/api/clips",
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": VALID_SHORT_URL},
    )
    assert resp_unjoined_clip.status_code == 400
    resp_unjoined_short = client.post(
        f"/api/campaigns/{CAMPAIGN_ID}/submit-short",
        json={"short_url": VALID_SHORT_URL},
    )
    assert resp_unjoined_short.status_code == 403
    fake_db.tables["participations"].extend(saved_parts)

    # 3. Inactive or unfunded campaign rejected (400)
    fake_db.tables["campaigns"][0]["escrow_funded"] = False
    resp_unfunded = client.post(
        "/api/clips",
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": VALID_SHORT_URL},
    )
    assert resp_unfunded.status_code == 400


# ---------------------------------------------------------------------------
# P01-A1: YouTube Shorts Eligibility (Duration, Privacy, Livestreams)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "iso_duration,expected_seconds",
    [
        ("PT1S", 1.0),
        ("PT30S", 30.0),
        ("PT59S", 59.0),
    ],
)
def test_p01a1_public_short_under_60s_accepted(env_setup, iso_duration, expected_seconds):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_ok(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(
            200,
            json=_make_yt_api_response(duration=iso_duration, views=400, likes=25, comments=4),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_ok)

    resp = client.post(
        "/api/clips",
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": VALID_SHORT_URL},
    )
    assert resp.status_code == 200, resp.text
    assert state["yt_calls"][0]["params"]["part"] == "snippet,statistics,status,contentDetails"
    assert resp.json()["yt_meta"]["duration_seconds"] == expected_seconds
    assert len(fake_db.tables["clips"]) == 1


@pytest.mark.parametrize(
    "iso_duration,expected_seconds",
    [
        ("PT1M", 60.0),
        ("PT1M30S", 90.0),
        ("PT2M59S", 179.0),
        ("PT3M", 180.0),
        ("PT3M0S", 180.0),
        ("PT180S", 180.0),
    ],
)
def test_p01a1_public_short_between_60s_and_180s_accepted(env_setup, iso_duration, expected_seconds):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_ok(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(
            200,
            json=_make_yt_api_response(duration=iso_duration, views=800, likes=60, comments=8),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_ok)

    resp = client.post(
        "/api/clips",
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": VALID_SHORT_URL},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["yt_meta"]["duration_seconds"] == expected_seconds
    assert len(fake_db.tables["clips"]) == 1


@pytest.mark.parametrize(
    "over_limit_duration",
    [
        "PT3M1S",      # 181s (note: lexicographically < "PT59S", proving numeric ISO-8601 parsing)
        "PT3M0.5S",    # 180.5s
        "PT181S",      # 181s
        "PT10M",       # 600s
        "PT1H",        # 3600s
        "PT1H2M3S",    # 3723s
        "P1DT1S",      # 86401s
    ],
)
def test_p01a1_public_video_over_180s_rejected(env_setup, over_limit_duration):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_long(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(
            200,
            json=_make_yt_api_response(duration=over_limit_duration, views=50_000),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_long)

    # Rejected regardless of whether submitted via /shorts, /watch, or /submit-short
    resp_clip = client.post(
        "/api/clips",
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": f"https://www.youtube.com/watch?v={VIDEO_ID}",
        },
    )
    assert resp_clip.status_code == 400
    assert "180 seconds" in resp_clip.json()["detail"].lower()
    assert len(fake_db.tables["clips"]) == 0

    resp_short = client.post(
        f"/api/campaigns/{CAMPAIGN_ID}/submit-short",
        json={"short_url": VALID_SHORT_URL},
    )
    assert resp_short.status_code == 400
    assert "180 seconds" in resp_short.json()["detail"].lower()
    assert len(fake_db.tables["clips"]) == 0


def test_p01a1_unlisted_video_rejected(env_setup):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_unlisted(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(
            200,
            json=_make_yt_api_response(privacy_status="unlisted", duration="PT30S"),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_unlisted)

    resp = client.post(
        "/api/clips",
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": VALID_SHORT_URL},
    )
    assert resp.status_code == 400
    assert "public" in resp.json()["detail"].lower()
    assert len(fake_db.tables["clips"]) == 0

    resp_short = client.post(
        f"/api/campaigns/{CAMPAIGN_ID}/submit-short",
        json={"short_url": VALID_SHORT_URL},
    )
    assert resp_short.status_code == 400
    assert len(fake_db.tables["clips"]) == 0


def test_p01a1_private_video_rejected(env_setup):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_private(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(
            200,
            json=_make_yt_api_response(privacy_status="private", duration="PT30S"),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_private)

    resp = client.post(
        "/api/clips",
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": VALID_SHORT_URL},
    )
    assert resp.status_code == 400
    assert "public" in resp.json()["detail"].lower()
    assert len(fake_db.tables["clips"]) == 0


def test_p01a1_live_broadcast_rejected(env_setup):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_live(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(
            200,
            json=_make_yt_api_response(
                privacy_status="public",
                live_broadcast_content="live",
                duration="PT45S",
            ),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_live)

    resp = client.post(
        "/api/clips",
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": VALID_SHORT_URL},
    )
    assert resp.status_code == 400
    assert "livestream" in resp.json()["detail"].lower()
    assert len(fake_db.tables["clips"]) == 0

    resp_short = client.post(
        f"/api/campaigns/{CAMPAIGN_ID}/submit-short",
        json={"short_url": VALID_SHORT_URL},
    )
    assert resp_short.status_code == 400
    assert len(fake_db.tables["clips"]) == 0


def test_p01a1_upcoming_broadcast_rejected(env_setup):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_upcoming(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(
            200,
            json=_make_yt_api_response(
                privacy_status="public",
                live_broadcast_content="upcoming",
                duration="PT30S",
            ),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_upcoming)

    resp = client.post(
        "/api/clips",
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": VALID_SHORT_URL},
    )
    assert resp.status_code == 400
    assert "upcoming" in resp.json()["detail"].lower()
    assert len(fake_db.tables["clips"]) == 0


def test_p01a1_zero_view_eligible_short_accepted(env_setup):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_zero_eligible(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(
            200,
            json=_make_yt_api_response(
                views=0,
                likes=0,
                comments=0,
                privacy_status="public",
                live_broadcast_content="none",
                duration="PT25S",
            ),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_zero_eligible)

    resp = client.post(
        "/api/clips",
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": VALID_SHORT_URL},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["views"] == 0
    assert body["ocv"] == 0.0
    assert body["yt_meta"]["duration_seconds"] == 25.0


@pytest.mark.parametrize(
    "bad_duration,include_details",
    [
        (None, False),      # contentDetails omitted entirely
        (None, True),       # contentDetails={}, duration missing
        ("", True),         # empty string
        ("   ", True),      # whitespace
        ("P", True),        # bare designator with no components
        ("PT", True),       # time designator with no components
        ("P1DT", True),     # trailing T with no time components
        ("P0D", True),      # 0-second placeholder (e.g. unprocessed/stream placeholder)
        ("PT0S", True),     # 0-second video
        ("120", True),      # raw integer string, not ISO-8601
        ("02:00", True),    # MM:SS format, not ISO-8601
        ("PT-30S", True),   # negative seconds
        ("PT1M2H", True),   # out-of-order units
    ],
)
def test_p01a1_missing_or_malformed_duration_rejected_safely(env_setup, bad_duration, include_details):
    client, fake_db, state, monkeypatch = env_setup

    async def _yt_bad_dur(url, params):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(
            200,
            json=_make_yt_api_response(
                duration=bad_duration,
                include_content_details=include_details,
            ),
            request=req,
        )

    _mock_youtube_http(monkeypatch, state, _yt_bad_dur)

    resp = client.post(
        "/api/clips",
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": VALID_SHORT_URL},
    )
    assert resp.status_code == 400
    assert len(fake_db.tables["clips"]) == 0


