import os
import requests
import json
import sys
from datetime import datetime, timezone
from supabase import create_client

WORKSPACE_DIR = r"c:\Users\bange\OneDrive\Desktop\coding\outclipped\emergent-2nd-take"
sys.path.insert(0, WORKSPACE_DIR)

with open(os.path.join(WORKSPACE_DIR, "backend", ".env")) as f:
    for line in f:
        if "=" in line:
            k, v = line.strip().split("=", 1)
            os.environ[k.strip()] = v.strip()

SUPABASE_URL = os.environ.get("SUPABASE_URL")
SUPABASE_KEY = os.environ.get("SUPABASE_SERVICE_KEY")
supabase = create_client(SUPABASE_URL, SUPABASE_KEY)

# Real test short details
TEST_SHORT_URL = "https://youtube.com/shorts/95jAlgD9its?si=test_si_param"
TEST_CHANNEL_ID = "UCW-V3lJDUSz_AccP6rPRUtA"
TEST_CHANNEL_TITLE = "Sejal Gaba"
TEST_CHANNEL_HANDLE = "@sejalgabashorts"

EDITOR_EMAIL = "dhruv@outclipped.com"
EDITOR_ID = "user_fcc54a595ed5"

def run_e2e_test():
    print("=== STARTING REAL SHORT SUBMISSION E2E ===")
    
    # 1. Fetch user to confirm existence and get current verified_yt_channels
    user_res = supabase.table("users").select("*").eq("user_id", EDITOR_ID).single().execute()
    user = user_res.data
    if not user:
        raise ValueError("Editor user not found in database!")
    print(f"Loaded editor: {user['email']} (ID: {user['user_id']})")
    
    # 2. Add the test channel to their verified channels list temporarily if not present
    verified = user.get("verified_yt_channels") or []
    has_channel = any((ch.get("channel_id") or ch.get("id")) == TEST_CHANNEL_ID for ch in verified)
    if not has_channel:
        verified.append({
            "id": "ytch_test_e2e_real",
            "title": TEST_CHANNEL_TITLE,
            "handle": TEST_CHANNEL_HANDLE,
            "channel_id": TEST_CHANNEL_ID
        })
        supabase.table("users").update({"verified_yt_channels": verified}).eq("user_id", EDITOR_ID).execute()
        print(f"Temporarily verified channel ID: {TEST_CHANNEL_ID}")
    else:
        print("Test channel is already in verified list.")
        
    # 3. Get or create an active campaign
    campaign_res = supabase.table("campaigns").select("*").eq("status", "ACTIVE").eq("escrow_funded", True).limit(1).execute()
    campaigns = campaign_res.data or []
    if campaigns:
        campaign = campaigns[0]
        print(f"Using existing active campaign: {campaign['title']} (ID: {campaign['campaign_id']})")
    else:
        # Create a new active campaign
        # We need a creator user
        creators = supabase.table("users").select("user_id").eq("role", "CREATOR").limit(1).execute().data
        if not creators:
            raise ValueError("No creator user found to own campaign!")
        creator_id = creators[0]["user_id"]
        
        campaign_id = "camp_real_e2e_test"
        doc = {
            "campaign_id": campaign_id,
            "creator_id": creator_id,
            "title": "Real E2E Shorts Campaign",
            "status": "ACTIVE",
            "escrow_funded": True,
            "bounty_pool": 50000.0,
            "net_pool": 50000.0,
            "created_at": datetime.now(timezone.utc).isoformat()
        }
        supabase.table("campaigns").insert(doc).execute()
        campaign = doc
        print(f"Created new active campaign ID: {campaign_id}")
        
    campaign_id = campaign["campaign_id"]
    
    # 4. Join the campaign
    # Check if already joined
    part_res = supabase.table("participations").select("*").eq("campaign_id", campaign_id).eq("editor_id", EDITOR_ID).execute()
    parts = part_res.data or []
    if parts:
        print("Already joined campaign.")
    else:
        # Join
        part_doc = {
            "participation_id": "part_real_e2e",
            "campaign_id": campaign_id,
            "editor_id": EDITOR_ID,
            "yt_channel_id": TEST_CHANNEL_ID,
            "yt_channel_name": TEST_CHANNEL_TITLE,
            "joined_at": datetime.now(timezone.utc).isoformat(),
            "payout_status": "PENDING"
        }
        supabase.table("participations").insert(part_doc).execute()
        print("Successfully joined campaign.")
        
    # Clean duplicate clip if it exists from previous runs
    from backend.server import yt_video_id
    video_id = yt_video_id(TEST_SHORT_URL)
    print(f"Extracted video ID from {TEST_SHORT_URL}: {video_id}")
    if not video_id:
        raise ValueError("Failed to extract video ID from test URL!")
        
    supabase.table("clips").delete().eq("campaign_id", campaign_id).eq("video_id", video_id).execute()
    
    # 5. Call submit-short endpoint using TestClient
    from backend.server import app
    from fastapi.testclient import TestClient
    
    # Create session token for the user
    session_token = "token_real_e2e_editor"
    supabase.table("sessions").delete().eq("session_token", session_token).execute()
    supabase.table("sessions").insert({
        "session_token": session_token,
        "user_id": EDITOR_ID,
        "expires_at": "2030-01-01T00:00:00Z"
    }).execute()
    
    client = TestClient(app)
    cookies = {"session_token": session_token}
    
    print("Calling submit-short endpoint...")
    resp = client.post(
        f"/api/campaigns/{campaign_id}/submit-short",
        json={"short_url": TEST_SHORT_URL},
        cookies=cookies
    )
    print(f"Status Code: {resp.status_code}")
    print("Response JSON:")
    print(json.dumps(resp.json(), indent=2))
    
    # Assert successful submission
    assert resp.status_code == 200
    assert resp.json()["video_id"] == video_id
    assert resp.json()["channel_id"] == TEST_CHANNEL_ID
    
    # Clean up session
    supabase.table("sessions").delete().eq("session_token", session_token).execute()
    print("=== REAL SHORT SUBMISSION E2E SUCCEEDED AND VERIFIED ===")

if __name__ == "__main__":
    run_e2e_test()
