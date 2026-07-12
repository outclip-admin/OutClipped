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
ADMIN_ID = "e2e_withdrawal_admin"
TOKEN_ADMIN = "token_withdrawal_admin"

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

    # Create admin
    supabase.table("users").insert({
        "user_id": ADMIN_ID,
        "username": "withdrawal_admin",
        "email": "withdraw_admin@test.com",
        "role": "ADMIN",
        "wallet_balance": 0.0,
        "total_earnings": 0.0
    }).execute()

    supabase.table("sessions").insert({
        "session_token": TOKEN_ADMIN,
        "user_id": ADMIN_ID,
        "expires_at": "2030-01-01T00:00:00Z"
    }).execute()

def teardown_db():
    supabase.table("sessions").delete().eq("user_id", EDITOR_ID).execute()
    supabase.table("sessions").delete().eq("user_id", ADMIN_ID).execute()
    supabase.table("withdrawals").delete().eq("user_id", EDITOR_ID).execute()
    supabase.table("transactions").delete().eq("user_id", EDITOR_ID).execute()
    supabase.table("users").delete().eq("user_id", EDITOR_ID).execute()
    supabase.table("users").delete().eq("user_id", ADMIN_ID).execute()
    supabase.table("users").delete().eq("email", "withdraw_admin@test.com").execute()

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

        # 2.5. Test fee calculation endpoint
        res_fees_upi = client.get("/api/wallet/calculate-fees?amount=1000.0&method=UPI", headers=headers, cookies=cookies)
        assert res_fees_upi.status_code == 200
        fees_upi = res_fees_upi.json()
        assert fees_upi["withdrawal_amount"] == 1000.0
        assert fees_upi["transfer_charge"] == 1.00
        assert fees_upi["gst"] == 0.18
        assert fees_upi["net_amount"] == 998.82

        res_fees_bank = client.get("/api/wallet/calculate-fees?amount=1000.0&method=BANK", headers=headers, cookies=cookies)
        assert res_fees_bank.status_code == 200
        fees_bank = res_fees_bank.json()
        assert fees_bank["withdrawal_amount"] == 1000.0
        assert fees_bank["transfer_charge"] == 4.00
        assert fees_bank["gst"] == 0.72
        assert fees_bank["net_amount"] == 995.28

        # 3. Valid cashout (₹1,000)
        res1 = client.post("/api/wallet/cashout", json={"amount": 1000.0}, headers=headers, cookies=cookies)
        assert res1.status_code == 200
        data1 = res1.json()
        assert data1["ok"] is True
        assert data1["remaining_balance"] == 3999.0
        assert data1["withdrawal"]["amount"] == 1000.0
        assert data1["withdrawal"]["status"] == "Requested"
        assert data1["withdrawal"]["transfer_charge"] == 1.00
        assert data1["withdrawal"]["gst"] == 0.18
        assert data1["withdrawal"]["net_amount"] == 998.82
        assert data1["withdrawal"]["payout_method"] == "UPI"
        # Verify payout ID is clean (doesn't contain colon or status)
        assert ":" not in data1["withdrawal"]["razorpay_payout_id"]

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
        assert verify_wd["status"] == "Paid"
        
        # Verify the cashout withdrawal exists
        cash_wd = next(w for w in wds if w["amount"] == 1000.0)
        assert cash_wd["status"] == "Requested"

        # 7. Concurrency check: block new withdrawal requests while one is pending
        res_cc = client.post("/api/wallet/cashout", json={"amount": 500.0}, headers=headers, cookies=cookies)
        assert res_cc.status_code == 400
        assert "already processing" in res_cc.json()["detail"]

        # 8. Test failed payout rollback
        # Let's delete the pending withdrawal first to clear concurrency block
        supabase.table("withdrawals").delete().eq("user_id", EDITOR_ID).execute()
        
        # Now trigger simulate_failure
        res_fail = client.post("/api/wallet/cashout", json={"amount": 1000.0, "simulate_failure": True}, headers=headers, cookies=cookies)
        assert res_fail.status_code == 400
        assert "Withdrawal execution failed" in res_fail.json()["detail"]
        
        # Verify wallet balance has been rolled back to 3999.0
        res_bal = client.get("/api/earnings", headers=headers, cookies=cookies)
        assert res_bal.status_code == 200
        assert res_bal.json()["wallet_balance"] == 3999.0
        
        # Verify failed withdrawal status is Failed/REJECTED
        res_fail_wds = client.get("/api/wallet/withdrawals", headers=headers, cookies=cookies)
        failed_wd = next(w for w in res_fail_wds.json() if w["amount"] == 1000.0)
        assert failed_wd["status"] == "Failed"

        # 9. Test admin withdrawals list
        admin_headers = {"Authorization": f"Bearer {TOKEN_ADMIN}"}
        admin_cookies = {"session_token": TOKEN_ADMIN}
        res_admin = client.get("/api/admin/withdrawals", headers=admin_headers, cookies=admin_cookies)
        assert res_admin.status_code == 200
        admin_wds = res_admin.json()
        assert len(admin_wds) > 0
        # Check user fields presence
        assert "username" in admin_wds[0]
        assert "email" in admin_wds[0]

    finally:
        teardown_db()
