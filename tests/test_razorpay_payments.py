"""Razorpay Prompt 3: Isolated unit tests for feature-flagged Razorpay checkout, signature verification & webhook."""
import hashlib
import hmac
import json
import razorpay
from tests.test_p01a2_channel_verification import (
    CREATOR_ID,
    TOKEN_A,
    p01a2_env,
)
from tests.test_phase2_contracts_baseline import (
    TOKEN_CREATOR,
    _headers,
    _seed_admin_and_creator_sessions,
)


def _setup_rzp_env(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _seed_admin_and_creator_sessions(fake_db, monkeypatch)
    return client, fake_db, monkeypatch


def _hmac_sha256(secret: str, payload: str) -> str:
    return hmac.new(
        secret.encode("utf-8"),
        payload.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def test_payment_config_feature_flag(p01a2_env):
    client, _, monkeypatch = _setup_rzp_env(p01a2_env)

    monkeypatch.delenv("PAYMENT_PROVIDER", raising=False)
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_key_123")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "rzp_test_secret_xyz")

    res_default = client.get("/api/payments/config", headers=_headers(TOKEN_CREATOR))
    assert res_default.status_code == 200
    assert res_default.json() == {"provider": "direct_upi", "razorpay_key_id": None}

    monkeypatch.setenv("PAYMENT_PROVIDER", "razorpay")
    res_rzp = client.get("/api/payments/config", headers=_headers(TOKEN_CREATOR))
    assert res_rzp.status_code == 200
    data = res_rzp.json()
    assert data == {"provider": "razorpay", "razorpay_key_id": "rzp_test_key_123"}
    assert "rzp_test_secret_xyz" not in json.dumps(data)


def test_razorpay_create_order_blocked_when_direct_upi(p01a2_env):
    client, fake_db, monkeypatch = _setup_rzp_env(p01a2_env)
    monkeypatch.setenv("PAYMENT_PROVIDER", "direct_upi")

    fake_db.tables["campaigns"].append({
        "campaign_id": "camp_rzp_blocked",
        "creator_id": CREATOR_ID,
        "title": "Blocked Order Campaign",
        "bounty_pool": 1000.0,
        "status": "AWAITING_FUNDING",
        "escrow_funded": False,
    })

    res = client.post(
        "/api/campaigns/camp_rzp_blocked/razorpay/create-order",
        headers=_headers(TOKEN_CREATOR),
    )
    assert res.status_code == 400


def test_razorpay_create_order_computes_paise_from_db_and_saves_order_id(p01a2_env):
    client, fake_db, monkeypatch = _setup_rzp_env(p01a2_env)
    monkeypatch.setenv("PAYMENT_PROVIDER", "razorpay")
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_key_123")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "rzp_test_secret_xyz")

    fake_db.tables["campaigns"].append({
        "campaign_id": "camp_rzp_order_1",
        "creator_id": CREATOR_ID,
        "title": "Razorpay Order Campaign",
        "bounty_pool": 2000.0,
        "platform_fee_amount": 300.0,
        "status": "AWAITING_FUNDING",
        "escrow_funded": False,
    })

    captured_order_args = {}

    class FakeOrderAPI:
        def create(self, data):
            captured_order_args.update(data)
            return {"id": "order_rzp_mock_001", "amount": data["amount"], "currency": "INR"}

    class FakeRazorpayClient:
        def __init__(self, auth=None):
            self.auth = auth
            self.order = FakeOrderAPI()

    monkeypatch.setattr(razorpay, "Client", FakeRazorpayClient)

    # Non-owner gets 403
    res_forbidden = client.post(
        "/api/campaigns/camp_rzp_order_1/razorpay/create-order",
        headers=_headers(TOKEN_A),
    )
    assert res_forbidden.status_code == 403

    # Owner creates order
    res = client.post(
        "/api/campaigns/camp_rzp_order_1/razorpay/create-order",
        headers=_headers(TOKEN_CREATOR),
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["order_id"] == "order_rzp_mock_001"
    assert body["amount_paise"] == 230000
    assert body["currency"] == "INR"
    assert body["key_id"] == "rzp_test_key_123"
    assert body["campaign_id"] == "camp_rzp_order_1"
    assert captured_order_args["amount"] == 230000

    camp = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == "camp_rzp_order_1")
    assert camp["escrow_order_id"] == "order_rzp_mock_001"


def test_razorpay_verify_payment_signature_and_idempotency(p01a2_env):
    client, fake_db, monkeypatch = _setup_rzp_env(p01a2_env)
    secret = "rzp_test_secret_xyz"
    monkeypatch.setenv("PAYMENT_PROVIDER", "razorpay")
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_key_123")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", secret)

    fake_db.tables["campaigns"].append({
        "campaign_id": "camp_rzp_verify_1",
        "creator_id": CREATOR_ID,
        "title": "Razorpay Verify Campaign",
        "bounty_pool": 1500.0,
        "status": "AWAITING_FUNDING",
        "escrow_funded": False,
        "escrow_order_id": "order_rzp_verify_001",
    })

    # Invalid signature -> 400
    res_bad = client.post(
        "/api/campaigns/camp_rzp_verify_1/razorpay/verify-payment",
        json={
            "razorpay_order_id": "order_rzp_verify_001",
            "razorpay_payment_id": "pay_rzp_001",
            "razorpay_signature": "invalid_sig",
        },
        headers=_headers(TOKEN_CREATOR),
    )
    assert res_bad.status_code == 400

    valid_sig = _hmac_sha256(secret, "order_rzp_verify_001|pay_rzp_001")
    res_ok = client.post(
        "/api/campaigns/camp_rzp_verify_1/razorpay/verify-payment",
        json={
            "razorpay_order_id": "order_rzp_verify_001",
            "razorpay_payment_id": "pay_rzp_001",
            "razorpay_signature": valid_sig,
        },
        headers=_headers(TOKEN_CREATOR),
    )
    assert res_ok.status_code == 200, res_ok.text
    camp = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == "camp_rzp_verify_1")
    assert camp["escrow_funded"] is True
    assert camp["funding_reference"] == "pay_rzp_001"
    assert camp["status"] == "PENDING_APPROVAL"

    # Second call is idempotent
    res_again = client.post(
        "/api/campaigns/camp_rzp_verify_1/razorpay/verify-payment",
        json={
            "razorpay_order_id": "order_rzp_verify_001",
            "razorpay_payment_id": "pay_rzp_001",
            "razorpay_signature": valid_sig,
        },
        headers=_headers(TOKEN_CREATOR),
    )
    assert res_again.status_code == 200


def test_razorpay_webhook_signature_and_payment_captured(p01a2_env):
    client, fake_db, monkeypatch = _setup_rzp_env(p01a2_env)
    webhook_secret = "whsec_test_12345"
    monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", webhook_secret)

    fake_db.tables["campaigns"].append({
        "campaign_id": "camp_rzp_wh_1",
        "creator_id": CREATOR_ID,
        "title": "Razorpay Webhook Campaign",
        "bounty_pool": 1000.0,
        "status": "AWAITING_FUNDING",
        "escrow_funded": False,
        "escrow_order_id": "order_rzp_wh_001",
    })

    payload = {
        "event": "payment.captured",
        "payload": {
            "payment": {
                "entity": {
                    "id": "pay_wh_001",
                    "order_id": "order_rzp_wh_001",
                    "notes": {"campaign_id": "camp_rzp_wh_1"},
                }
            }
        },
    }
    raw_body = json.dumps(payload).encode("utf-8")

    # Invalid signature -> 400 (no auth cookies)
    res_bad = client.post(
        "/api/webhooks/razorpay",
        content=raw_body,
        headers={"X-Razorpay-Signature": "bad_sig", "Content-Type": "application/json"},
    )
    assert res_bad.status_code == 400

    valid_wh_sig = _hmac_sha256(webhook_secret, raw_body.decode("utf-8"))
    res_ok = client.post(
        "/api/webhooks/razorpay",
        content=raw_body,
        headers={"X-Razorpay-Signature": valid_wh_sig, "Content-Type": "application/json"},
    )
    assert res_ok.status_code == 200, res_ok.text
    assert res_ok.json() == {"status": "ok"}

    camp = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == "camp_rzp_wh_1")
    assert camp["escrow_funded"] is True
    assert camp["funding_reference"] == "pay_wh_001"
    assert camp["status"] == "PENDING_APPROVAL"

    # Idempotent replay
    res_replay = client.post(
        "/api/webhooks/razorpay",
        content=raw_body,
        headers={"X-Razorpay-Signature": valid_wh_sig, "Content-Type": "application/json"},
    )
    assert res_replay.status_code == 200
