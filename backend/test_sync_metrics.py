import asyncio
import pytest
from unittest.mock import MagicMock, patch

from jobs.sync_metrics import (
    extract_youtube_id,
    extract_instagram_code,
    fetch_youtube_stats_batch,
    fetch_instagram_stats,
    sync_all_active_participations,
)
from ocv_calculator import calculate_ocv_metrics


def test_url_extractions():
    # YouTube URL parsing
    assert extract_youtube_id("https://www.youtube.com/shorts/dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert extract_youtube_id("https://youtu.be/dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert extract_youtube_id("https://youtube.com/watch?v=dQw4w9WgXcQ") == "dQw4w9WgXcQ"

    # Instagram URL parsing
    assert extract_instagram_code("https://www.instagram.com/reel/C-123456789/") == "C-123456789"
    assert extract_instagram_code("https://instagram.com/p/C_987654321") == "C_987654321"


def test_ocv_calculator_integration():
    metrics = calculate_ocv_metrics(views=1000, likes=100, comments=10)
    assert metrics["views"] == 1000
    assert metrics["likes"] == 100
    assert metrics["comments"] == 10
    assert metrics["engagement_rate"] == 11.0  # (110 / 1000) * 100
    assert metrics["engagement_multiplier"] == 1.50
    assert metrics["total_ocv"] == 1500.0
    assert metrics["projected_earning_inr"] == 150


def test_low_views_edge_case():
    # 11 views, 10 likes, 10 comments (raw rate 181.8%)
    # Dynamic safeguard caps rate at 5.0% for views < 50 => multiplier = 1.30x
    # total_ocv = 11 * 1.00 * 1.30 = 14.3 OCV => projected_earning_inr = math.floor(14.3 / 10) = 1
    metrics = calculate_ocv_metrics(views=11, likes=10, comments=10)
    assert metrics["views"] == 11
    assert metrics["engagement_rate"] == 5.0
    assert metrics["engagement_multiplier"] == 1.30
    assert metrics["total_ocv"] == 14.3
    assert metrics["projected_earning_inr"] == 1


def test_fetch_youtube_stats_batch_fallback():
    video_ids = ["video111111", "video222222"]
    stats_map, success = fetch_youtube_stats_batch(video_ids, api_key="")
    assert success is True
    assert "video111111" in stats_map
    assert stats_map["video111111"]["views"] > 0


def test_fetch_instagram_stats_fallback():
    stats = fetch_instagram_stats("C-12345", access_token="")
    assert stats is not None
    assert stats["reel_code"] == "C-12345"
    assert stats["views"] > 0


def test_sync_all_active_participations_mocked():
    asyncio.run(_async_test_sync_all_active_participations_mocked())


async def _async_test_sync_all_active_participations_mocked():

    mock_supabase = MagicMock()
    mock_query = MagicMock()
    mock_supabase.table.return_value = mock_query
    mock_query.select.return_value = mock_query
    mock_query.eq.return_value = mock_query
    mock_query.update.return_value = mock_query

    # Mock participations data
    mock_query.execute.return_value.data = [
        {
            "participation_id": "part_1",
            "campaign_id": "camp_1",
            "editor_id": "user_1",
            "clip_url": "https://youtube.com/shorts/dQw4w9WgXcQ",
            "payout_status": "NONE",
            "views": 100,
            "likes": 10,
            "comments": 2,
        },
        {
            "participation_id": "part_2",
            "campaign_id": "camp_1",
            "editor_id": "user_2",
            "clip_url": "https://instagram.com/reel/C-999999/",
            "payout_status": "NONE",
            "views": 200,
            "likes": 20,
            "comments": 5,
        },
    ]

    with patch("server.recompute_campaign") as mock_recompute:
        mock_recompute.return_value = None
        res = await sync_all_active_participations(campaign_id="camp_1", supabase_client=mock_supabase)
        assert res["status"] == "success"
        assert res["synced_clips_count"] == 2


if __name__ == "__main__":
    print("Running URL extraction tests...")
    test_url_extractions()
    print("Running OCV calculator tests...")
    test_ocv_calculator_integration()
    print("Running YouTube stats batch fallback tests...")
    test_fetch_youtube_stats_batch_fallback()
    print("Running Instagram stats fallback tests...")
    test_fetch_instagram_stats_fallback()
    print("Running async sync worker mock test...")
    test_sync_all_active_participations_mocked()
    print("All tests passed successfully!")

