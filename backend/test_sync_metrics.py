import asyncio
import httpx
import pytest
from unittest.mock import AsyncMock, patch

import deps
from jobs.sync_metrics import (
    extract_youtube_id,
    sync_all_active_participations,
    run_scheduled_metric_sync,
)
from ocv_calculator import calculate_ocv_metrics


def test_url_extractions():
    assert extract_youtube_id("https://www.youtube.com/shorts/dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert extract_youtube_id("https://youtu.be/dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert extract_youtube_id("https://youtube.com/watch?v=dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    # Non-YouTube hosts and malformed IDs are strictly rejected
    assert extract_youtube_id("https://www.instagram.com/reel/C-123456789/") is None
    assert extract_youtube_id("https://evil.example/shorts/dQw4w9WgXcQ") is None
    assert extract_youtube_id("https://www.youtube.com/shorts/too_short") is None


def test_ocv_calculator_integration():
    metrics = calculate_ocv_metrics(views=1000, likes=100, comments=10)
    assert metrics["views"] == 1000
    assert metrics["likes"] == 100
    assert metrics["comments"] == 10
    assert metrics["engagement_rate"] == 11.0  # (110 / 1000) * 100
    assert metrics["engagement_multiplier"] == 1.15
    assert metrics["total_ocv"] == 23.0
    assert metrics["projected_earning_inr"] == 23.0


def test_low_views_edge_case():
    metrics = calculate_ocv_metrics(views=11, likes=10, comments=10)
    assert metrics["views"] == 11
    assert round(metrics["engagement_rate"], 2) == 181.82
    assert metrics["engagement_multiplier"] == 1.15
    assert metrics["total_ocv"] == 0.25
    assert metrics["projected_earning_inr"] == 0.25


def test_fetch_youtube_stats_batch_missing_key_fails_closed():
    video_ids = ["video111111", "video222222"]
    stats_map, success = asyncio.run(deps.fetch_youtube_stats_batch(video_ids, api_key=""))
    assert success is False
    assert stats_map == {}


def test_fetch_youtube_stats_batch_authoritative_response(monkeypatch):
    async def _fake_get(self, url, params=None, **kwargs):
        req = httpx.Request("GET", url, params=params)
        return httpx.Response(
            200,
            json={
                "items": [
                    {
                        "id": "dQw4w9WgXcQ",
                        "snippet": {
                            "title": "Authoritative Short",
                            "channelId": "UC_TEST_CHAN",
                            "channelTitle": "Test Channel",
                            "publishedAt": "2026-11-30T10:00:00Z",
                        },
                        "statistics": {"viewCount": "2400", "likeCount": "180", "commentCount": "15"},
                        "status": {"privacyStatus": "public", "uploadStatus": "processed"},
                    }
                ]
            },
            request=req,
        )

    monkeypatch.setattr(httpx.AsyncClient, "get", _fake_get)
    stats_map, success = asyncio.run(deps.fetch_youtube_stats_batch(["dQw4w9WgXcQ"], api_key="real_test_key"))
    assert success is True
    assert stats_map["dQw4w9WgXcQ"]["views"] == 2400
    assert stats_map["dQw4w9WgXcQ"]["likes"] == 180
    assert stats_map["dQw4w9WgXcQ"]["comments"] == 15
    assert stats_map["dQw4w9WgXcQ"]["privacy_status"] == "public"


def test_sync_all_active_participations_delegates_to_authoritative_worker():
    expected = {"status": "success", "synced_clips_count": 2, "affected_campaigns": ["camp_1"]}
    with patch("routers.campaigns.sync_clips_internal", new=AsyncMock(return_value=expected)) as mock_sync:
        res = asyncio.run(sync_all_active_participations(campaign_id="camp_1", manual=True))
        assert res == expected
        mock_sync.assert_awaited_once_with(campaign_id="camp_1", manual=True)
