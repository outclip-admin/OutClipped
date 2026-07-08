import sys
import os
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

from backend.server import app, supabase

client = TestClient(app, raise_server_exceptions=True)

EDITOR_ID = "e2e_withdrawal_editor"
TOKEN_EDITOR = "token_withdrawal_editor"

def setup_db():
    # Clean up first
    teardown_db()

    # Create editor
    supabase.table("users").insert({
        "user_id": EDITOR_ID,
        "username": "withdrawal_editor",
        "email": "withdraw@test.com",
        "role": "EDITOR",
        "wallet_balance": 5000.0,
        "total_earnings": 5000.0,
        "socials": {
            "bank_details": {
                "payout_method": "UPI",
                "upi_id": "withdraw@okhdfc",
                "verified": False
            }
        }
    }).execute()

    # Create session
    supabase.table("sessions").insert({
        "session_token": TOKEN_EDITOR,
        "user_id": EDITOR_ID,
        "expires_at": "2030-01-01T00:00:00Z"
    }).execute()

def teardown_db():
    supabase.table("sessions").delete().eq("user_id", EDITOR_ID).execute()
    supabase.table("withdrawals").delete().eq("user_id", EDITOR_ID).execute()
    supabase.table("users").delete().eq("user_id", EDITOR_ID).execute()

def test_withdrawal_flow():
    setup_db()
    try:
        headers = {"Authorization": f"Bearer {TOKEN_EDITOR}"}
        cookies = {"session_token": TOKEN_EDITOR}

        # 0. Attempt cashout before verification -> should fail
        res0 = client.post("/api/wallet/cashout", json={"amount": 1000.0}, headers=headers, cookies=cookies)
        assert res0.status_code == 400
        assert "not verified" in res0.json()["detail"]

        # 1. Perform account verification (deduct ₹1)
        res_verify = client.post("/api/wallet/verify-account", headers=headers, cookies=cookies)
        assert res_verify.status_code == 200
        data_verify = res_verify.json()
        assert data_verify["ok"] is True
        assert data_verify["remaining_balance"] == 4999.0
        assert data_verify["bank_details"]["verified"] is True

        # 2. Invalid cashout: amount < ₹100 (e.g. ₹50) -> should fail
        res_min = client.post("/api/wallet/cashout", json={"amount": 50.0}, headers=headers, cookies=cookies)
        assert res_min.status_code == 400
        assert "Minimum withdrawal amount is ₹100" in res_min.json()["detail"]

        # 3. Valid cashout (₹1,000)
        res1 = client.post("/api/wallet/cashout", json={"amount": 1000.0}, headers=headers, cookies=cookies)
        assert res1.status_code == 200
        data1 = res1.json()
        assert data1["ok"] is True
        assert data1["remaining_balance"] == 3999.0
        assert data1["withdrawal"]["amount"] == 1000.0
        assert data1["withdrawal"]["status"] == "PENDING"

        # 4. Invalid cashout: amount <= 0
        res2 = client.post("/api/wallet/cashout", json={"amount": 0.0}, headers=headers, cookies=cookies)
        assert res2.status_code == 400
        assert "Amount must be > 0" in res2.json()["detail"]

        # 5. Invalid cashout: amount > wallet balance
        res3 = client.post("/api/wallet/cashout", json={"amount": 5000.0}, headers=headers, cookies=cookies)
        assert res3.status_code == 400
        assert "Insufficient balance" in res3.json()["detail"]

        # 6. List withdrawals (includes verification ₹1 and withdrawal ₹1000)
        res4 = client.get("/api/wallet/withdrawals", headers=headers, cookies=cookies)
        assert res4.status_code == 200
        wds = res4.json()
        assert len(wds) == 2
        # Verify the verification transaction exists
        verify_wd = next(w for w in wds if w["amount"] == 1.0)
        assert verify_wd["status"] == "PAID"
        
        # Verify the cashout withdrawal exists
        cash_wd = next(w for w in wds if w["amount"] == 1000.0)
        assert cash_wd["status"] == "PENDING"

    finally:
        teardown_db()
