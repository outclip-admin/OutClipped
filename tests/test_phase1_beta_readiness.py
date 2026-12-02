"""Phase 1 private-beta readiness tests (isolated: in-memory fake Supabase, mocked YouTube, no network).

Covers: race-free submission integrity (duplicate / daily / per-editor / remaining-OCV limits,
counters, partial failures), authoritative-only YouTube metrics, the single metric-sync worker
(failure safety, idempotency, cross-worker lease), and the critical security fixes made in this phase.
"""
import asyncio
import inspect
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, List, Optional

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
from jobs import sync_metrics as sync_jobs
from ocv_calculator import calculate_ocv_metrics
from server import app
from tests.test_p01a2_channel_verification import (  # noqa: F401  (fixture + helpers)
    CAMPAIGN_ID,
    CHAN_A1,
    CREATOR_ID,
    EDITOR_A_ID,
    EDITOR_B_ID,
    TOKEN_A,
    TOKEN_B,
    VID_1,
    _headers,
    _mock_yt,
    _yt_video_payload,
    p01a2_env,
)

CREATOR_EMAIL = "creator.p1@example.com"
TOKEN_CREATOR = "sess_token_creator_p1"


def _vid(n: int) -> str:
    return f"VidAbCdE{n:03d}"  # exactly 11 characters


def _verify_a(fake_db) -> None:
    fake_db.tables["social_accounts"].append({
        "id": "sa_a1", "user_id": EDITOR_A_ID, "platform": "youtube", "account_id": CHAN_A1,
        "account_name": "Editor A", "account_handle": "@editor_a", "verified": True,
    })


def _campaign(fake_db) -> dict:
    return fake_db.tables["campaigns"][0]


def _video_map(n: int) -> Dict[str, dict]:
    return {_vid(i): _yt_video_payload(_vid(i), CHAN_A1) for i in range(n)}


def _raw_ocv() -> float:
    return float(calculate_ocv_metrics(views=500, likes=30, comments=4, shares=0)["total_ocv"])


def _active_clips(fake_db) -> List[dict]:
    return [c for c in fake_db.tables["clips"] if c.get("is_deleted") is not True]


def _post_clip(client: TestClient, vid: str, token: str = TOKEN_A) -> httpx.Response:
    return client.post(
        "/api/clips",
        headers=_headers(token),
        json={"campaign_id": CAMPAIGN_ID, "platform": "YOUTUBE_SHORTS", "clip_url": f"https://youtube.com/shorts/{vid}"},
    )


def _concurrent_post(vids: List[str], token: str = TOKEN_A, workers: int = 8) -> List[httpx.Response]:
    def _one(v: str) -> httpx.Response:
        return _post_clip(TestClient(app), v, token)

    with ThreadPoolExecutor(max_workers=workers) as ex:
        return list(ex.map(_one, vids))


# ---------------------------------------------------------------------------
# A. Submission integrity (race-free limits, counters, partial failures)
# ---------------------------------------------------------------------------
def test_concurrent_submissions_cannot_exceed_remaining_campaign_ocv(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _verify_a(fake_db)
    raw = _raw_ocv()
    target = round(raw * 2.5, 2)  # two full clips + one partial, everything else must be refused
    _campaign(fake_db).update({"ocv_target": target, "target_ocv": target, "max_clips_per_editor": 50})
    _mock_yt(monkeypatch, video_map=_video_map(8))

    results = _concurrent_post([_vid(i) for i in range(8)])
    ok = [r for r in results if r.status_code == 200]
    refused = [r for r in results if r.status_code == 400]

    assert len(ok) + len(refused) == 8, [r.text for r in results]
    assert len(ok) == 3
    total = round(sum(float(c["ocv"]) for c in _active_clips(fake_db)), 2)
    assert total <= target + 0.001
    assert total == pytest.approx(target, abs=0.01)
    for r in refused:
        assert ("OCV target" in r.json()["detail"]) or ("not accepting" in r.json()["detail"])
    # counters match the committed clips
    assert _campaign(fake_db)["total_points"] == pytest.approx(total, abs=0.01)
    assert fake_db.tables["users"][0]["lifetime_points"] == pytest.approx(total, abs=0.01)


def test_concurrent_submissions_cannot_exceed_daily_limit(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _verify_a(fake_db)
    _campaign(fake_db).update({"ocv_target": 10 ** 9, "target_ocv": 10 ** 9, "max_clips_per_editor": 50})
    _mock_yt(monkeypatch, video_map=_video_map(14))

    results = _concurrent_post([_vid(i) for i in range(14)])
    ok = [r for r in results if r.status_code == 200]
    refused = [r for r in results if r.status_code == 400]

    assert len(ok) == 10, [r.text for r in results]
    assert len(refused) == 4
    assert all("Daily submission limit" in r.json()["detail"] for r in refused)
    assert len(_active_clips(fake_db)) == 10


def test_concurrent_duplicate_submissions_create_exactly_one_clip(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _verify_a(fake_db)
    _mock_yt(monkeypatch, video_map=_video_map(1))

    results = _concurrent_post([_vid(0)] * 6)
    assert sorted(r.status_code for r in results) == [200, 400, 400, 400, 400, 400]
    assert len(_active_clips(fake_db)) == 1
    assert fake_db.tables["users"][0]["lifetime_points"] == pytest.approx(float(_active_clips(fake_db)[0]["points"]))


def test_campaign_max_clips_per_editor_is_enforced(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _verify_a(fake_db)
    _campaign(fake_db).update({"max_clips_per_editor": 2})
    _mock_yt(monkeypatch, video_map=_video_map(3))

    assert _post_clip(client, _vid(0)).status_code == 200
    assert _post_clip(client, _vid(1)).status_code == 200
    third = _post_clip(client, _vid(2))
    assert third.status_code == 400
    assert "limit of 2 clips" in third.json()["detail"]
    assert len(_active_clips(fake_db)) == 2


def test_submission_fails_closed_without_database_function_and_persists_nothing(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _verify_a(fake_db)
    _mock_yt(monkeypatch, video_map=_video_map(1))
    fake_db.fail_ops.add(("rpc", "submit_clip_atomic"))

    resp = _post_clip(client, _vid(0))
    assert resp.status_code == 503
    assert fake_db.tables["clips"] == []
    assert fake_db.tables["users"][0]["lifetime_points"] == 0.0
    assert _campaign(fake_db)["total_points"] == 0.0


def test_post_commit_aggregate_failure_does_not_fail_a_committed_submission(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _verify_a(fake_db)
    _mock_yt(monkeypatch, video_map=_video_map(1))

    async def _boom(_campaign_id):
        raise RuntimeError("aggregate failure after commit")

    monkeypatch.setattr(campaigns_module, "recompute_campaign", _boom)
    resp = _post_clip(client, _vid(0))
    assert resp.status_code == 200, resp.text
    assert len(_active_clips(fake_db)) == 1
    assert fake_db.tables["users"][0]["lifetime_points"] > 0  # counters were committed with the clip


def test_soft_deleted_clip_can_be_resubmitted_without_duplicates(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _verify_a(fake_db)
    _mock_yt(monkeypatch, video_map=_video_map(1))

    first = _post_clip(client, _vid(0))
    assert first.status_code == 200
    clip_id = first.json()["clip_id"]
    assert client.delete(f"/api/clips/{clip_id}", headers=_headers(TOKEN_A)).status_code == 200
    assert _active_clips(fake_db) == []

    again = _post_clip(client, _vid(0))
    assert again.status_code == 200, again.text
    assert len(fake_db.tables["clips"]) == 1  # revived, not duplicated
    assert len(_active_clips(fake_db)) == 1


# ---------------------------------------------------------------------------
# B. Authoritative metrics only
# ---------------------------------------------------------------------------
def test_no_fabricated_youtube_metrics_anywhere_in_production_paths():
    for fn in (deps.fetch_youtube_stats, deps.fetch_youtube_stats_batch, deps.fetch_youtube_channel):
        src = inspect.getsource(fn)
        assert "Mock Video" not in src and "Dhruv" not in src and "1850" not in src
    assert not hasattr(sync_jobs, "fetch_instagram_stats")
    assert "1850" not in inspect.getsource(sync_jobs)


def test_youtube_helpers_return_nothing_instead_of_inventing_data(monkeypatch):
    monkeypatch.setattr(deps, "YOUTUBE_API_KEY", "")
    monkeypatch.setenv("YOUTUBE_API_KEY", "")
    stats, ok = asyncio.run(deps.fetch_youtube_stats_batch([_vid(0), _vid(1)]))
    assert (stats, ok) == ({}, False)
    assert asyncio.run(deps.fetch_youtube_stats(f"https://youtube.com/shorts/{_vid(0)}")) is None
    assert asyncio.run(deps.fetch_youtube_channel("@someone")) is None


# ---------------------------------------------------------------------------
# Metric sync worker
# ---------------------------------------------------------------------------
def _item(vid: str, views: Optional[int] = 1000, likes: Optional[int] = 100, comments: Optional[int] = 10,
          privacy: str = "public") -> dict:
    stats = {}
    if views is not None:
        stats["viewCount"] = str(views)
    if likes is not None:
        stats["likeCount"] = str(likes)
    if comments is not None:
        stats["commentCount"] = str(comments)
    return {
        "id": vid,
        "snippet": {"channelId": CHAN_A1, "channelTitle": "Test Channel", "title": f"Short {vid}",
                    "publishedAt": "2026-11-30T10:00:00Z"},
        "statistics": stats,
        "status": {"privacyStatus": privacy},
    }


def _mock_batch(monkeypatch, items: Optional[Dict[str, dict]] = None, status: int = 200, calls: Optional[list] = None):
    items = items or {}

    async def _get(self, url, params=None, **kwargs):
        params = params or {}
        req = httpx.Request("GET", url, params=params)
        assert url.endswith("/youtube/v3/videos"), url
        ids = params["id"].split(",")
        if calls is not None:
            calls.append(ids)
        if status != 200:
            return httpx.Response(status, json={"error": {"code": status}}, request=req)
        return httpx.Response(200, json={"items": [items[i] for i in ids if i in items]}, request=req)

    monkeypatch.setattr(httpx.AsyncClient, "get", _get)


def _seed_clip(fake_db, n: int, *, views=100, likes=10, comments=1, ocv=2.0, editor=EDITOR_A_ID,
               last_synced_minutes_ago: Optional[float] = None, submitted_hours_ago: float = 48) -> dict:
    now = datetime.now(timezone.utc)
    clip = {
        "clip_id": f"clip_seed_{n}", "campaign_id": CAMPAIGN_ID, "editor_id": editor,
        "video_id": _vid(n), "clip_url": f"https://youtube.com/shorts/{_vid(n)}",
        "views": views, "likes": likes, "comments": comments, "ocv": ocv, "points": ocv,
        "is_deleted": False, "yt_meta": {"raw_ocv": ocv, "duration_seconds": 30},
        "submitted_at": (now - timedelta(hours=submitted_hours_ago)).isoformat(),
        "last_synced_at": (now - timedelta(minutes=last_synced_minutes_ago)).isoformat()
        if last_synced_minutes_ago is not None else None,
    }
    fake_db.tables["clips"].append(clip)
    return clip


def _run_sync(**kw) -> dict:
    return asyncio.run(campaigns_module.sync_clips_internal(**kw))


def test_sync_without_api_key_changes_nothing(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    clip = _seed_clip(fake_db, 0)
    before = dict(clip)
    monkeypatch.setenv("YOUTUBE_API_KEY", "")

    res = _run_sync()
    assert res["status"] == "skipped" and res["synced_clips_count"] == 0
    assert fake_db.tables["clips"][0] == before


@pytest.mark.parametrize("status", [403, 429, 500])
def test_sync_youtube_errors_and_rate_limits_never_corrupt_metrics(p01a2_env, status):
    client, fake_db, monkeypatch = p01a2_env
    clip = _seed_clip(fake_db, 0)
    before = dict(clip)
    _mock_batch(monkeypatch, status=status)

    res = _run_sync()
    assert res["status"] == "error" and res["synced_clips_count"] == 0
    assert fake_db.tables["clips"][0] == before  # not updated, not soft-deleted


def test_sync_updates_authoritative_metrics_and_aggregates(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_clip(fake_db, 0)
    _mock_batch(monkeypatch, {_vid(0): _item(_vid(0), views=1000, likes=100, comments=10)})

    res = _run_sync()
    assert res["status"] == "success" and res["synced_clips_count"] == 1
    c = fake_db.tables["clips"][0]
    assert (c["views"], c["likes"], c["comments"]) == (1000, 100, 10)
    assert c["ocv"] == pytest.approx(23.0)
    assert c["last_synced_at"] is not None
    assert c["yt_meta"]["duration_seconds"] == 30  # earlier metadata is merged, not discarded
    assert _campaign(fake_db)["total_points"] == pytest.approx(23.0)
    assert fake_db.tables["users"][0]["lifetime_points"] == pytest.approx(23.0)


def test_sync_keeps_stored_value_when_youtube_hides_a_statistic(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_clip(fake_db, 0, views=100, likes=10, comments=1)
    _mock_batch(monkeypatch, {_vid(0): _item(_vid(0), views=2000, likes=None, comments=None)})

    assert _run_sync()["status"] == "success"
    c = fake_db.tables["clips"][0]
    assert c["views"] == 2000
    assert (c["likes"], c["comments"]) == (10, 1)  # absent != zero


def test_sync_removes_clips_only_when_youtube_positively_reports_unavailable(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    for n in range(3):
        _seed_clip(fake_db, n)
    # clip 0 fine, clip 1 absent from a successful response (deleted), clip 2 made private
    _mock_batch(monkeypatch, {_vid(0): _item(_vid(0)), _vid(2): _item(_vid(2), privacy="private")})

    res = _run_sync()
    by_id = {c["clip_id"]: c for c in fake_db.tables["clips"]}
    assert by_id["clip_seed_0"]["is_deleted"] is False and by_id["clip_seed_0"]["views"] == 1000
    for gone in ("clip_seed_1", "clip_seed_2"):
        assert by_id[gone]["is_deleted"] is True and by_id[gone]["ocv"] == 0.0
    assert sorted(res["removed_clip_ids"]) == ["clip_seed_1", "clip_seed_2"]


def test_sync_does_not_trust_an_empty_answer_for_a_multi_video_batch(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    for n in range(3):
        _seed_clip(fake_db, n)
    _mock_batch(monkeypatch, {})  # HTTP 200 but no items at all

    res = _run_sync()
    assert res["status"] == "error"
    assert all(c["is_deleted"] is False for c in fake_db.tables["clips"])


def test_manual_sync_respects_freshness_window_and_is_idempotent(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_clip(fake_db, 0, last_synced_minutes_ago=1)    # fresh -> must not be re-queried
    _seed_clip(fake_db, 1, last_synced_minutes_ago=30)   # stale -> re-queried
    calls: list = []
    _mock_batch(monkeypatch, {_vid(1): _item(_vid(1))}, calls=calls)

    first = _run_sync(manual=True)
    assert first["synced_clip_ids"] == ["clip_seed_1"]
    assert calls == [[_vid(1)]]

    snapshot = [dict(c) for c in fake_db.tables["clips"]]
    second = _run_sync(manual=True)  # everything is fresh now -> no calls, no changes
    assert second["synced_clips_count"] == 0
    assert len(calls) == 1
    assert fake_db.tables["clips"] == snapshot


def test_sync_continues_and_reports_when_individual_updates_fail(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_clip(fake_db, 0)
    _seed_clip(fake_db, 1)
    _mock_batch(monkeypatch, {_vid(0): _item(_vid(0)), _vid(1): _item(_vid(1))})
    fake_db.fail_ops.add(("clips", "update"))

    res = _run_sync()  # must not raise
    assert res["status"] == "error" and res["failed_clips"] == 2 and res["synced_clips_count"] == 0


def test_scheduled_sync_uses_cross_worker_lease(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    ran = []

    async def _fake_sync(**kwargs):
        ran.append(kwargs)
        return {"status": "success", "synced_clips_count": 0}

    monkeypatch.setattr(sync_jobs, "sync_all_active_participations", _fake_sync)

    first = asyncio.run(sync_jobs.run_scheduled_metric_sync())   # acquires the lease
    second = asyncio.run(sync_jobs.run_scheduled_metric_sync())  # another worker: lease still held
    assert first["status"] == "success" and second["status"] == "skipped"
    assert len(ran) == 1

    # Lease function unavailable (migration not applied): proceed rather than silently never syncing.
    fake_db.fail_ops.add(("rpc", "acquire_job_lease"))
    third = asyncio.run(sync_jobs.run_scheduled_metric_sync())
    assert third["status"] == "success" and len(ran) == 2


def test_scheduled_sync_never_raises(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env

    async def _crash(**kwargs):
        raise RuntimeError("boom")

    monkeypatch.setattr(sync_jobs, "sync_all_active_participations", _crash)
    res = asyncio.run(sync_jobs.run_scheduled_metric_sync())
    assert res["status"] == "error"


def test_sync_job_url_extraction_is_strict():
    assert sync_jobs.extract_youtube_id(f"https://www.youtube.com/shorts/{_vid(1)}") == _vid(1)
    assert sync_jobs.extract_youtube_id(f"https://youtu.be/{_vid(1)}") == _vid(1)
    assert sync_jobs.extract_youtube_id(f"https://evil.com/?u=https://youtube.com/shorts/{_vid(1)}") is None
    assert sync_jobs.extract_youtube_id("https://youtube.com/shorts/short") is None


def test_sync_metrics_endpoint_is_limited_to_campaign_members(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_clip(fake_db, 0)
    _mock_batch(monkeypatch, {_vid(0): _item(_vid(0))})

    outsider = client.post(f"/api/campaigns/{CAMPAIGN_ID}/sync-metrics", headers=_headers(TOKEN_B))
    assert outsider.status_code == 403

    member = client.post(f"/api/campaigns/{CAMPAIGN_ID}/sync-metrics", headers=_headers(TOKEN_A))
    assert member.status_code == 200, member.text
    assert member.json() == {"status": "success", "synced_clips_count": 1}

    monkeypatch.setenv("YOUTUBE_API_KEY", "")
    no_key = client.post(f"/api/campaigns/{CAMPAIGN_ID}/sync-metrics", headers=_headers(TOKEN_A))
    assert no_key.status_code == 503
    assert "not changed" in no_key.json()["detail"]


# ---------------------------------------------------------------------------
# C. Security / data integrity fixes
# ---------------------------------------------------------------------------
_PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16


def test_upload_accepts_only_images_and_forces_a_safe_content_type(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    stored = {}

    async def _put(path, data, content_type):
        stored.update(path=path, content_type=content_type)
        return {"path": path, "size": len(data)}

    monkeypatch.setattr(campaigns_module, "put_object", _put)
    fake_db.tables.setdefault("files", [])

    for bad in ("evil.html", "evil.svg", "evil.js", "noextension"):
        r = client.post("/api/upload", headers=_headers(TOKEN_A), files={"file": (bad, b"<script>1</script>", "text/html")})
        assert r.status_code == 400, bad
    assert stored == {}

    ok = client.post("/api/upload", headers=_headers(TOKEN_A), files={"file": ("a.png", _PNG, "text/html")})
    assert ok.status_code == 200, ok.text
    assert stored["content_type"] == "image/png"  # client-declared text/html is ignored
    assert stored["path"].endswith(".png")


def test_served_files_cannot_execute_as_html_from_the_api_origin(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env

    async def _html(path):
        return b"<script>alert(document.cookie)</script>", "text/html; charset=utf-8"

    monkeypatch.setattr(campaigns_module, "get_object", _html)
    resp = client.get("/api/files/app/uploads/u/x.png", headers=_headers(TOKEN_A))
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("application/octet-stream")
    assert resp.headers["x-content-type-options"] == "nosniff"
    assert resp.headers["content-disposition"] == "attachment"
    assert "sandbox" in resp.headers["content-security-policy"]

    async def _png(path):
        return _PNG, "image/png"

    monkeypatch.setattr(campaigns_module, "get_object", _png)
    img = client.get("/api/files/app/uploads/u/x.png", headers=_headers(TOKEN_A))
    assert img.headers["content-type"] == "image/png" and "content-disposition" not in img.headers


def test_file_path_traversal_is_rejected():
    from fastapi import HTTPException
    for evil in ("a/../b", "/etc/passwd", "a\\b"):
        with pytest.raises(HTTPException) as exc:
            asyncio.run(campaigns_module.serve_file(evil))
        assert exc.value.status_code == 400


def test_featured_clip_stats_come_from_verified_submissions_not_the_client(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_clip(fake_db, 0, views=777, ocv=5.5)

    spoof = client.post(
        "/api/profile/featured-clips", headers=_headers(TOKEN_A),
        json={"title": "Fake", "platform": "YOUTUBE_SHORTS", "views": 9_999_999, "ocv": 99999.0, "points": 99999.0,
              "video_url": "https://youtube.com/shorts/NotMyVideo1"},
    )
    assert spoof.status_code == 200, spoof.text
    assert (spoof.json()["views"], spoof.json()["ocv"], spoof.json()["points"]) == (0, 0.0, 0.0)

    real = client.post(
        "/api/profile/featured-clips", headers=_headers(TOKEN_A),
        json={"title": "Mine", "platform": "YOUTUBE_SHORTS", "views": 1, "ocv": 1.0,
              "video_url": f"https://youtube.com/shorts/{_vid(0)}"},
    )
    assert real.status_code == 200, real.text
    assert real.json()["views"] == 777 and real.json()["ocv"] == 5.5

    # another editor cannot borrow A's verified numbers
    other = client.post(
        "/api/profile/featured-clips", headers=_headers(TOKEN_B),
        json={"title": "Borrowed", "platform": "YOUTUBE_SHORTS", "ocv": 50.0,
              "video_url": f"https://youtube.com/shorts/{_vid(0)}"},
    )
    assert other.status_code == 200 and other.json()["ocv"] == 0.0

    bad = client.post(
        "/api/profile/featured-clips", headers=_headers(TOKEN_A),
        json={"title": "XSS", "platform": "YOUTUBE_SHORTS", "video_url": "javascript:alert(1)"},
    )
    assert bad.status_code == 400


def _add_creator(fake_db, monkeypatch) -> None:
    exp = (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()
    fake_db.tables["users"].append({
        "user_id": CREATOR_ID, "email": CREATOR_EMAIL, "name": "Creator", "username": "creator_p1",
        "role": "CREATOR", "wallet_balance": 0.0, "total_earnings": 0.0, "total_withdrawn": 0.0,
        "lifetime_points": 0.0, "verified_yt_channels": [], "yt_verification_code": None,
    })
    fake_db.tables["sessions"].append({"session_token": TOKEN_CREATOR, "user_id": CREATOR_ID, "expires_at": exp})
    monkeypatch.setattr(deps, "FOUNDER_ALLOWLIST_EMAILS", frozenset({
        CREATOR_EMAIL, "editor.a@example.com", "editor.b@example.com",
    }))
    deps.invalidate_user_session_cache()


def _campaign_body(**over) -> dict:
    body = {"title": "Beta", "content_type": "Gaming", "description": "d", "bounty_pool": 5000,
            "max_clips_per_editor": 10, "editor_pool_pct": 60, "performance_pool_pct": 30, "bonus_pool_pct": 10}
    body.update(over)
    return body


def test_campaign_inputs_are_validated_and_errors_do_not_leak_internals(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _add_creator(fake_db, monkeypatch)
    h = _headers(TOKEN_CREATOR)

    assert client.post("/api/campaigns", headers=h, json=_campaign_body(editor_pool_pct=90)).status_code == 422
    assert client.post("/api/campaigns", headers=h, json=_campaign_body(bonus_pool_pct=-10, editor_pool_pct=80,
                                                                          performance_pool_pct=30)).status_code == 422
    assert client.post("/api/campaigns", headers=h, json=_campaign_body(max_clips_per_editor=0)).status_code == 422
    assert client.post("/api/campaigns", headers=h, json=_campaign_body(max_clips_per_editor=5000)).status_code == 422
    ok = client.post("/api/campaigns", headers=h, json=_campaign_body())
    assert ok.status_code == 200, ok.text

    fake_db.fail_ops.add(("campaigns", "insert"))
    failed = client.post("/api/campaigns", headers=h, json=_campaign_body())
    assert failed.status_code == 500
    assert "Simulated" not in failed.text and failed.json()["detail"] == "Failed to create campaign."


def test_list_clips_resolves_editors_in_one_batch(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_clip(fake_db, 0, editor=EDITOR_A_ID)
    _seed_clip(fake_db, 1, editor=EDITOR_B_ID)
    _seed_clip(fake_db, 2, editor=EDITOR_A_ID)

    user_queries = []
    original_table = fake_db.table

    def _spy(name):
        if name == "users":
            user_queries.append(name)
        return original_table(name)

    monkeypatch.setattr(fake_db, "table", _spy)
    resp = client.get(f"/api/clips?campaign_id={CAMPAIGN_ID}", headers=_headers(TOKEN_A))
    assert resp.status_code == 200
    names = {c["clip_id"]: c["editor"]["username"] for c in resp.json()}
    assert names == {"clip_seed_0": "editor_a", "clip_seed_1": "editor_b", "clip_seed_2": "editor_a"}
    assert "email" not in resp.json()[0]["editor"]
    # session lookup + a single batched editor query (previously one query per clip)
    assert len(user_queries) <= 3


def test_delete_clip_recomputes_editor_lifetime_points(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _verify_a(fake_db)
    _mock_yt(monkeypatch, video_map=_video_map(2))

    r1 = _post_clip(client, _vid(0))
    r2 = _post_clip(client, _vid(1))
    assert r1.status_code == 200 and r2.status_code == 200
    pts_each = float(r1.json()["points"])
    assert fake_db.tables["users"][0]["lifetime_points"] == pytest.approx(pts_each * 2, abs=0.01)

    del_resp = client.delete(f"/api/clips/{r1.json()['clip_id']}", headers=_headers(TOKEN_A))
    assert del_resp.status_code == 200
    assert fake_db.tables["users"][0]["lifetime_points"] == pytest.approx(pts_each, abs=0.01)

    del_resp2 = client.delete(f"/api/clips/{r2.json()['clip_id']}", headers=_headers(TOKEN_A))
    assert del_resp2.status_code == 200
    assert fake_db.tables["users"][0]["lifetime_points"] == 0.0


def test_sync_enforces_campaign_remaining_ocv_cap_and_freezes_campaign(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    # Target OCV = 30.0; two clips each jump to 1000 views / 100 likes / 10 comments (raw_ocv = 23.0 each = 46.0 > 30.0)
    _campaign(fake_db).update({"ocv_target": 30.0, "target_ocv": 30.0, "bounty_pool": 3.0})
    _seed_clip(fake_db, 0, views=100, ocv=2.0, submitted_hours_ago=50)
    _seed_clip(fake_db, 1, views=100, ocv=2.0, submitted_hours_ago=40)
    _mock_batch(monkeypatch, {
        _vid(0): _item(_vid(0), views=1000, likes=100, comments=10),
        _vid(1): _item(_vid(1), views=1000, likes=100, comments=10),
    })

    res = _run_sync()
    assert res["status"] == "success" and res["synced_clips_count"] == 2
    clips = sorted(fake_db.tables["clips"], key=lambda c: c["clip_id"])
    assert clips[0]["ocv"] == pytest.approx(23.0)
    assert clips[0]["yt_meta"]["raw_ocv"] == pytest.approx(23.0)
    assert clips[1]["ocv"] == pytest.approx(7.0)  # Capped at remaining 30.0 - 23.0 = 7.0
    assert clips[1]["yt_meta"]["raw_ocv"] == pytest.approx(23.0)
    assert sum(c["ocv"] for c in clips) == pytest.approx(30.0)
    assert fake_db.tables["users"][0]["lifetime_points"] == pytest.approx(30.0)
    assert _campaign(fake_db)["status"] == "PENDING_REVIEW"


def test_update_profile_sanitizes_socials_and_protects_bank_details(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    fake_db.tables["users"][0]["payout_upi"] = "legit@okaxis"
    fake_db.tables["users"][0]["socials"] = {
        "twitter": "@old_handle",
        "bank_details": {
            "payout_method": "UPI",
            "upi_id": "legit@okaxis",
            "verified": False,
            "razorpay_fund_account_id": "fa_legit_123",
        },
    }

    resp = client.put(
        "/api/auth/profile",
        headers=_headers(TOKEN_A),
        json={
            "bio": "Short-form specialist",
            "payout_upi": "hijacked@upi",
            "socials": {
                "twitter": "@new_handle",
                "niches": ["Gaming", "Tech"],
                "availability": "Open for gigs",
                "bank_details": {"verified": True, "upi_id": "hijacked@upi", "razorpay_fund_account_id": "fa_evil"},
                "arbitrary_injected_key": {"admin": True},
            },
        },
    )
    assert resp.status_code == 200, resp.text
    stored_u = fake_db.tables["users"][0]
    assert stored_u["payout_upi"] == "legit@okaxis"
    assert stored_u["socials"]["twitter"] == "@new_handle"
    assert stored_u["socials"]["niches"] == ["Gaming", "Tech"]
    assert "arbitrary_injected_key" not in stored_u["socials"]
    assert stored_u["socials"]["bank_details"] == {
        "payout_method": "UPI",
        "upi_id": "legit@okaxis",
        "verified": False,
        "razorpay_fund_account_id": "fa_legit_123",
    }


def test_peer_profile_and_user_endpoints_never_expose_private_pii(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    fake_db.tables["users"][0].update({
        "payout_upi": "secret@okicici",
        "upi_id": "secret@okicici",
        "wallet_balance": 12500.0,
        "total_withdrawn": 4000.0,
        "pending_payout": 1500.0,
        "socials": {
            "twitter": "@editor_a",
            "bank_details": {"payout_method": "UPI", "upi_id": "secret@okicici", "verified": True},
        },
    })

    for path in (f"/api/users/{EDITOR_A_ID}", "/api/profile/by-username/editor_a", f"/api/profile/by-id/{EDITOR_A_ID}"):
        r = client.get(path, headers=_headers(TOKEN_B))
        assert r.status_code == 200, f"{path} -> {r.text}"
        body = r.json()
        for forbidden in ("email", "payout_upi", "upi_id", "wallet_balance", "total_withdrawn", "pending_payout"):
            assert forbidden not in body, f"{forbidden} leaked on {path}"
        assert "bank_details" not in (body.get("socials") or {}), f"bank_details leaked on {path}"
        assert body["socials"].get("twitter") == "@editor_a"

    # Authenticated user's OWN /api/profile/me/full still includes their own account info
    me_full = client.get("/api/profile/me/full", headers=_headers(TOKEN_A))
    assert me_full.status_code == 200
    assert me_full.json()["email"] == "editor.a@example.com"


def test_creator_clone_campaign_and_editor_dashboard_consistency(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _add_creator(fake_db, monkeypatch)

    # Creator clones their own campaign -> new unfunded DRAFT copy
    clone_resp = client.post(f"/api/campaigns/{CAMPAIGN_ID}/clone", headers=_headers(TOKEN_CREATOR))
    assert clone_resp.status_code == 200, clone_resp.text
    cloned = clone_resp.json()
    assert cloned["campaign_id"] != CAMPAIGN_ID
    assert cloned["status"] == "DRAFT"
    assert cloned["escrow_funded"] is False
    assert cloned["title"].endswith("(Copy)")

    # Editor cannot clone a campaign -> 403
    assert client.post(f"/api/campaigns/{CAMPAIGN_ID}/clone", headers=_headers(TOKEN_A)).status_code == 403

    # Editor dashboard pro-rata payout uses true total campaign OCV & excludes soft-deleted clips
    _seed_clip(fake_db, 0, editor=EDITOR_A_ID, ocv=100.0)
    _seed_clip(fake_db, 1, editor=EDITOR_B_ID, ocv=300.0)  # Editor B holds 75% of campaign OCV
    deleted = _seed_clip(fake_db, 2, editor=EDITOR_A_ID, ocv=0.0)
    deleted["is_deleted"] = True

    dash = client.get("/api/dashboard", headers=_headers(TOKEN_A))
    assert dash.status_code == 200, dash.text
    data = dash.json()
    assert data["stats"]["lifetime_ocv"] == 100.0
    assert all(not c.get("is_deleted") for c in data["recent_clips"])
    act_item = data["active_campaigns"][0]
    assert act_item["my_clips"] == 1
    assert act_item["campaign"]["current_ocv"] == 400.0
    # Editor A has 100 / 400 = 25% of 2000 bounty = 500 INR (not inflated to max_cap/100% pool!)
    assert act_item["participation"]["projected_payout"] == pytest.approx(500.0, abs=0.01)

