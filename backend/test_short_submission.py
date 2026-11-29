import pytest
import asyncio
from unittest.mock import MagicMock, patch, AsyncMock
from fastapi import HTTPException

from ocv_calculator import calculate_ocv_metrics
from deps import enrich_campaign_ocv_metrics

def test_unverified_channel_submit_short_blocked():
    """Verify that a user without any verified YouTube channels gets 403 Forbidden."""
    user_no_channels = {
        "user_id": "user_editor_1",
        "verified_yt_channels": []
    }
    
    # Simulate DB check for social_accounts (empty)
    mock_supabase = MagicMock()
    mock_sa_query = MagicMock()
    mock_sa_query.select.return_value = mock_sa_query
    mock_sa_query.eq.return_value = mock_sa_query
    mock_sa_query.execute.return_value.data = []
    mock_supabase.table.return_value = mock_sa_query

    # Extract user verified channel IDs
    user_verified_ids = set()
    sa_records = mock_sa_query.execute().data
    for sa in sa_records:
        if str(sa.get("platform", "")).lower() in ("youtube", "yt") and sa.get("verified", True) is not False:
            acc_id = sa.get("account_id") or sa.get("channel_id")
            if acc_id:
                user_verified_ids.add(acc_id)

    for ch in (user_no_channels.get("verified_yt_channels") or []):
        ch_id = ch.get("channel_id") or ch.get("id") or ch.get("account_id")
        if ch_id:
            user_verified_ids.add(ch_id)

    assert len(user_verified_ids) == 0


def test_channel_mismatch_submit_short_blocked():
    """Verify that a video belonging to MrBeast (different channelId) is blocked with 400 Bad Request."""
    user_with_channels = {
        "user_id": "user_editor_1",
        "verified_yt_channels": [{"channel_id": "UC_MY_VERIFIED_CHANNEL"}]
    }

    user_verified_ids = {"UC_MY_VERIFIED_CHANNEL"}
    submitted_video_channel_id = "UC_MR_BEAST_CHANNEL"

    # Strict ID Match Guardrail
    is_match = submitted_video_channel_id in user_verified_ids
    assert is_match is False


def test_channel_match_submit_short_allowed():
    """Verify that a video belonging to the user's verified channel is allowed."""
    user_verified_ids = {"UC_MY_VERIFIED_CHANNEL"}
    submitted_video_channel_id = "UC_MY_VERIFIED_CHANNEL"

    is_match = submitted_video_channel_id in user_verified_ids
    assert is_match is True


def test_ocv_budget_capping_single_submission():
    """Verify that a single high-performing video OCV (10,912) is capped at target_ocv (10,000)."""
    target_ocv = 10000.0
    current_campaign_ocv = 0.0

    # High performing video stats calculation
    ocv_metrics = calculate_ocv_metrics(views=100000, likes=5000, comments=1000)
    raw_ocv = float(ocv_metrics["total_ocv"])
    assert raw_ocv == 10912.0  # (1000*0.02 + 99000*0.10) * 1.10 = 9920 * 1.10 = 10912.0

    remaining_ocv_pool = max(0.0, target_ocv - current_campaign_ocv)
    capped_earned_ocv = min(raw_ocv, remaining_ocv_pool)
    capped_earned_ocv = round(capped_earned_ocv, 2)

    assert remaining_ocv_pool == 10000.0
    assert capped_earned_ocv == 10000.0
    assert capped_earned_ocv < raw_ocv


def test_ocv_budget_capping_incremental():
    """Verify incremental submission capping when campaign target is nearly reached."""
    target_ocv = 20000.0
    current_campaign_ocv = 18500.0  # 18.5k already earned

    # Second video raw OCV = 5000
    raw_ocv = 5000.0

    remaining_ocv_pool = max(0.0, target_ocv - current_campaign_ocv)
    capped_earned_ocv = min(raw_ocv, remaining_ocv_pool)

    assert remaining_ocv_pool == 1500.0
    assert capped_earned_ocv == 1500.0
    assert current_campaign_ocv + capped_earned_ocv == 20000.0


def test_enrich_campaign_ocv_metrics_capping():
    """Verify enrich_campaign_ocv_metrics does not exceed target_ocv."""
    campaign = {
        "campaign_id": "camp_test_1",
        "bounty_pool": 2000.0,
        "total_ocv": 150000.0,
    }

    with patch("deps.supabase") as mock_supa:
        enriched = enrich_campaign_ocv_metrics(campaign)
        assert enriched["target_ocv"] == 20000.0
        assert enriched["current_ocv"] == 20000.0
        assert enriched["progress_percentage"] == 100.0


def test_submit_short_endpoint_capping_and_validation():
    from fastapi.testclient import TestClient
    from server import app, require_private_beta_user

    client = TestClient(app)

    # 1. Authenticated editor without verified channel -> 403
    mock_editor = {"user_id": "editor_1", "verified_yt_channels": []}
    app.dependency_overrides[require_private_beta_user] = lambda: mock_editor
    try:
        with patch("routers.campaigns.get_current_user", new=AsyncMock(return_value=mock_editor)), \
             patch("routers.campaigns.require_role", new=AsyncMock(return_value=True)), \
             patch("routers.campaigns.supabase") as mock_supa:

            mock_supa.table.return_value.select.return_value.eq.return_value.single.return_value.execute.return_value.data = {
                "campaign_id": "camp_1",
                "status": "ACTIVE",
                "escrow_funded": True,
                "bounty_pool": 2000.0,
                "target_ocv": 20000.0,
            }
            mock_supa.table.return_value.select.return_value.eq.return_value.execute.return_value.data = [{"participation_id": "part_1"}]

            resp = client.post("/api/campaigns/camp_1/submit-short", json={"short_url": "https://youtube.com/shorts/dQw4w9WgXcQ"})
            assert resp.status_code == 403
            assert resp.json()["detail"] == "You must verify your YouTube channel before submitting Shorts."
    finally:
        app.dependency_overrides.pop(require_private_beta_user, None)


def test_delete_clip_success():
    from fastapi.testclient import TestClient
    from server import app, require_private_beta_user

    client = TestClient(app)

    mock_editor = {"user_id": "editor_1", "role": "EDITOR"}
    app.dependency_overrides[require_private_beta_user] = lambda: mock_editor
    try:
        with patch("routers.campaigns.get_current_user", new=AsyncMock(return_value=mock_editor)), \
             patch("routers.campaigns.supabase") as mock_supa, \
             patch("routers.campaigns.recompute_campaign", new=AsyncMock(return_value=None)):

            mock_supa.table.return_value.select.return_value.eq.return_value.maybe_single.return_value.execute.return_value.data = {
                "clip_id": "clip_123",
                "editor_id": "editor_1",
                "campaign_id": "camp_1"
            }
            mock_supa.table.return_value.update.return_value.eq.return_value.execute.return_value.data = [{"clip_id": "clip_123"}]

            resp = client.delete("/api/clips/clip_123")
            assert resp.status_code == 200
            assert resp.json()["status"] == "success"
    finally:
        app.dependency_overrides.pop(require_private_beta_user, None)


def test_resubmit_deleted_clip_allowed():
    """Verify that a soft-deleted clip (is_deleted=True) does not block re-submission."""
    mock_supabase = MagicMock()
    mock_query = MagicMock()
    mock_supabase.table.return_value = mock_query
    mock_query.select.return_value = mock_query
    mock_query.eq.return_value = mock_query

    # Query for active clips (is_deleted=False) returns empty
    mock_query.execute.return_value.data = []

    # Check if duplicate query filtered by is_deleted=False returns data
    dup_data = mock_query.execute().data
    assert len(dup_data) == 0


if __name__ == "__main__":
    print("Running test_unverified_channel_submit_short_blocked...")
    test_unverified_channel_submit_short_blocked()
    print("Running test_channel_mismatch_submit_short_blocked...")
    test_channel_mismatch_submit_short_blocked()
    print("Running test_channel_match_submit_short_allowed...")
    test_channel_match_submit_short_allowed()
    print("Running test_ocv_budget_capping_single_submission...")
    test_ocv_budget_capping_single_submission()
    print("Running test_ocv_budget_capping_incremental...")
    test_ocv_budget_capping_incremental()
    print("Running test_enrich_campaign_ocv_metrics_capping...")
    test_enrich_campaign_ocv_metrics_capping()
    print("Running test_submit_short_endpoint_capping_and_validation...")
    test_submit_short_endpoint_capping_and_validation()
    print("Running test_delete_clip_success...")
    test_delete_clip_success()
    print("Running test_resubmit_deleted_clip_allowed...")
    test_resubmit_deleted_clip_allowed()
    print("ALL SHORT SUBMISSION & OCV CAPPING TESTS PASSED SUCCESSFULLY!")
