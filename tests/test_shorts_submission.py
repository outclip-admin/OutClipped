import sys
import os
import pytest
from unittest.mock import patch, MagicMock
from fastapi.testclient import TestClient

# Workspace root for imports
WORKSPACE_DIR = r"c:\Users\bange\OneDrive\Desktop\coding\outclipped\emergent-2nd-take"
sys.path.insert(0, WORKSPACE_DIR)

# Load env vars
with open(os.path.join(WORKSPACE_DIR, "backend", ".env")) as f:
    for line in f:
        if "=" in line:
            k, v = line.strip().split("=", 1)
            os.environ[k.strip()] = v.strip()

from backend.server import app, supabase
client = TestClient(app, raise_server_exceptions=True)

CREATOR_ID = "e2e_shorts_creator"
EDITOR_ID = "e2e_shorts_editor"
TOKEN_EDITOR = "token_shorts_editor"
CAMPAIGN_ID = "e2e_shorts_campaign"

def setup_db():
    teardown_db()
    
    # 1. Create Creator
    supabase.table("users").insert({
        "user_id": CREATOR_ID,
        "username": "shorts_creator",
        "email": "creator@test.com",
        "role": "CREATOR",
        "wallet_balance": 20000.0
    }).execute()

    # 2. Create Editor
    supabase.table("users").insert({
        "user_id": EDITOR_ID,
        "username": "shorts_editor",
        "email": "shorts@test.com",
        "role": "EDITOR",
        "verified_yt_channels": [
            {
                "channel_id": "UCcmV1rN_n79xld1cPti4QUA",
                "handle": "dhruv_bangera",
                "title": "Dhruv Bangera"
            }
        ]
    }).execute()
    
    # 3. Create Session
    supabase.table("sessions").insert({
        "session_token": TOKEN_EDITOR,
        "user_id": EDITOR_ID,
        "expires_at": "2030-01-01T00:00:00Z"
    }).execute()
    
    # 4. Create Campaign
    supabase.table("campaigns").insert({
        "campaign_id": CAMPAIGN_ID,
        "creator_id": CREATOR_ID,
        "title": "Shorts Test Campaign",
        "status": "ACTIVE",
        "escrow_funded": True,
        "bounty_pool": 10000.0,
        "net_pool": 10000.0
    }).execute()
    
    # 5. Create Participation / Join campaign
    supabase.table("participations").insert({
        "participation_id": "part_shorts_test",
        "campaign_id": CAMPAIGN_ID,
        "editor_id": EDITOR_ID,
        "yt_channel_id": "UCcmV1rN_n79xld1cPti4QUA",
        "yt_channel_name": "Dhruv Bangera"
    }).execute()

def teardown_db():
    supabase.table("clips").delete().eq("campaign_id", CAMPAIGN_ID).execute()
    supabase.table("participations").delete().eq("campaign_id", CAMPAIGN_ID).execute()
    supabase.table("campaigns").delete().eq("campaign_id", CAMPAIGN_ID).execute()
    supabase.table("sessions").delete().in_("user_id", [EDITOR_ID, CREATOR_ID]).execute()
    supabase.table("users").delete().in_("user_id", [EDITOR_ID, CREATOR_ID]).execute()

def test_shorts_url_parsing():
    from backend.server import yt_video_id
    
    # valid Shorts URL
    assert yt_video_id("https://youtube.com/shorts/AbCdEfGhIjK") == "AbCdEfGhIjK"
    assert yt_video_id("https://www.youtube.com/shorts/AbCdEfGhIjK") == "AbCdEfGhIjK"
    
    # URL containing ?si= parameters
    assert yt_video_id("https://youtube.com/shorts/AbCdEfGhIjK?si=vP8Q3d-qG_1hP9mX") == "AbCdEfGhIjK"
    assert yt_video_id("https://youtube.com/shorts/AbCdEfGhIjK?si=xyz&foo=bar") == "AbCdEfGhIjK"
    
    # other valid YouTube watch URL
    assert yt_video_id("https://youtube.com/watch?v=AbCdEfGhIjK") == "AbCdEfGhIjK"
    
    # youtu.be URL
    assert yt_video_id("https://youtu.be/AbCdEfGhIjK?si=xyz") == "AbCdEfGhIjK"
    
    # malformed URL
    assert yt_video_id("https://youtube.com/shorts/") is None
    assert yt_video_id("youtube.com/invalidpath/AbCdEfGhIjK") is None
    assert yt_video_id("not-a-url") is None

@patch("backend.server.requests.get")
def test_submit_short_scenarios(mock_get):
    setup_db()
    try:
        headers = {"Authorization": f"Bearer {TOKEN_EDITOR}"}
        cookies = {"session_token": TOKEN_EDITOR}
        
        # 1. Correct verified channel
        mock_response_correct = MagicMock()
        mock_response_correct.status_code = 200
        mock_response_correct.json.return_value = {
            "items": [
                {
                    "snippet": {
                        "channelId": "UCcmV1rN_n79xld1cPti4QUA",
                        "channelTitle": "Dhruv Bangera",
                        "title": "Super Short Video"
                    }
                }
            ]
        }
        mock_get.return_value = mock_response_correct
        
        res = client.post(
            f"/api/campaigns/{CAMPAIGN_ID}/submit-short",
            json={"short_url": "https://youtube.com/shorts/AbCdEfGhIjK"},
            headers=headers,
            cookies=cookies
        )
        assert res.status_code == 200
        assert res.json()["video_id"] == "AbCdEfGhIjK"
        assert res.json()["channel_id"] == "UCcmV1rN_n79xld1cPti4QUA"
        
        # 2. Duplicate submission protection
        res_dup = client.post(
            f"/api/campaigns/{CAMPAIGN_ID}/submit-short",
            json={"short_url": "https://youtube.com/shorts/AbCdEfGhIjK"},
            headers=headers,
            cookies=cookies
        )
        assert res_dup.status_code == 400
        assert "already been submitted" in res_dup.json()["detail"]
        
        # 3. Wrong channel
        mock_response_wrong = MagicMock()
        mock_response_wrong.status_code = 200
        mock_response_wrong.json.return_value = {
            "items": [
                {
                    "snippet": {
                        "channelId": "UCwrongChannelID12345",
                        "channelTitle": "Impostor Channel",
                        "title": "Fake Video"
                    }
                }
            ]
        }
        mock_get.return_value = mock_response_wrong
        
        res_wrong = client.post(
            f"/api/campaigns/{CAMPAIGN_ID}/submit-short",
            json={"short_url": "https://youtube.com/shorts/XyZwQpOrStU"},
            headers=headers,
            cookies=cookies
        )
        assert res_wrong.status_code == 400
        assert "Channel verification failed" in res_wrong.json()["detail"]
        assert "UCwrongChannelID12345" in res_wrong.json()["detail"]
        
        # 4. Invalid URL (extraction returns None)
        res_invalid = client.post(
            f"/api/campaigns/{CAMPAIGN_ID}/submit-short",
            json={"short_url": "https://youtube.com/not_shorts/AbCdEfGhIjK"},
            headers=headers,
            cookies=cookies
        )
        assert res_invalid.status_code == 400
        assert "Invalid YouTube Shorts URL" in res_invalid.json()["detail"]
        
    finally:
        teardown_db()
