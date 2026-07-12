import sys
import os
import pytest
from fastapi.testclient import TestClient

# Workspace root for imports
WORKSPACE_DIR = r"c:\\Users\\bange\\OneDrive\\Desktop\\coding\\outclipped\\emergent-2nd-take"
sys.path.insert(0, WORKSPACE_DIR)

# Load env vars
with open(os.path.join(WORKSPACE_DIR, "backend", ".env")) as f:
    for line in f:
        if "=" in line:
            k, v = line.strip().split("=", 1)
            os.environ[k.strip()] = v.strip()

from backend.server import app, supabase, add_notification, get_notifications

client = TestClient(app, raise_server_exceptions=True)

USER_ID = "test_notif_user"
TOKEN = "token_notif_user"

def notifications_table_exists():
    """Check if the notifications table exists in the database."""
    try:
        supabase.table("notifications").select("notification_id").limit(1).execute()
        return True
    except Exception:
        return False

def setup_db():
    teardown_db()

    # Create user
    supabase.table("users").insert({
        "user_id": USER_ID,
        "username": "notif_user",
        "email": "notif@test.com",
        "role": "EDITOR",
        "wallet_balance": 1000.0,
        "total_earnings": 1000.0,
        "socials": {}
    }).execute()

    # Create session
    supabase.table("sessions").insert({
        "session_token": TOKEN,
        "user_id": USER_ID,
        "expires_at": "2030-01-01T00:00:00Z"
    }).execute()

def teardown_db():
    supabase.table("sessions").delete().eq("user_id", USER_ID).execute()
    supabase.table("users").delete().eq("user_id", USER_ID).execute()
    try:
        supabase.table("notifications").delete().eq("user_id", USER_ID).execute()
    except Exception:
        pass

@pytest.mark.skipif(
    not notifications_table_exists(),
    reason="Notifications table not found. Run create_notifications_table.sql migration first."
)
def test_notification_creation_and_api():
    setup_db()
    try:
        # 1. Directly insert a notification
        nid = add_notification(
            user_id=USER_ID,
            n_type="CAMPAIGN_PUBLISHED",
            title="Test Campaign",
            description="Your test campaign was created.",
            related_entity={"type": "campaign", "id": "test_camp_123"}
        )
        assert nid is not None

        # 2. Get notifications directly
        notifs = get_notifications(USER_ID)
        assert len(notifs) >= 1
        assert notifs[0]["type"] == "CAMPAIGN_PUBLISHED"
        assert notifs[0]["title"] == "Test Campaign"

        # 3. Test list notifications API
        resp = client.get("/api/notifications", cookies={"session_token": TOKEN})
        assert resp.status_code == 200
        data = resp.json()
        assert "notifications" in data
        assert data["unread_count"] >= 1
        found = [n for n in data["notifications"] if n["notification_id"] == nid]
        assert len(found) == 1
        assert found[0]["is_read"] is False

        # 4. Test mark read API
        resp_read = client.post(f"/api/notifications/{nid}/read", cookies={"session_token": TOKEN})
        assert resp_read.status_code == 200
        assert resp_read.json()["ok"] is True

        # Verify read status
        resp_after = client.get("/api/notifications", cookies={"session_token": TOKEN})
        data_after = resp_after.json()
        found_after = [n for n in data_after["notifications"] if n["notification_id"] == nid]
        assert found_after[0]["is_read"] is True
        assert data_after["unread_count"] == 0

        # 5. Add another notification and test read-all API
        nid2 = add_notification(
            user_id=USER_ID,
            n_type="WALLET_CREDITED",
            title="Credits added",
            description="₹100 credited."
        )
        resp_all = client.post("/api/notifications/read-all", cookies={"session_token": TOKEN})
        assert resp_all.status_code == 200
        assert resp_all.json()["ok"] is True

        # Verify read status of all
        resp_final = client.get("/api/notifications", cookies={"session_token": TOKEN})
        data_final = resp_final.json()
        assert data_final["unread_count"] == 0
        assert all(n["is_read"] is True for n in data_final["notifications"])

    finally:
        teardown_db()

def test_missing_migration_error():
    """Verify that when the notifications table is missing:
    - add_notification returns None (logs error, doesn't crash parent flows)
    - get_notifications raises HTTPException(500) with clear migration message
    """
    from unittest.mock import patch
    from fastapi import HTTPException

    original_table = supabase.table
    def mock_table(name):
        if name == "notifications":
            class MockTable:
                def insert(self, *args, **kwargs):
                    raise Exception("PGRST204: relation public.notifications does not exist")
                def select(self, *args, **kwargs):
                    raise Exception("PGRST204: relation public.notifications does not exist")
                def update(self, *args, **kwargs):
                    raise Exception("PGRST204: relation public.notifications does not exist")
            return MockTable()
        return original_table(name)

    with patch.object(supabase, "table", side_effect=mock_table):
        # add_notification should return None (not crash) when table is missing
        result = add_notification(USER_ID, "CAMPAIGN_PUBLISHED", "Test")
        assert result is None

        # get_notifications should raise HTTPException(500) with clear message
        with pytest.raises(HTTPException) as exc_info:
            get_notifications(USER_ID)
        assert exc_info.value.status_code == 500
        assert "Notifications table missing" in exc_info.value.detail


