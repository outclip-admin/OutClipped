"""Automated unit and integration tests for Phase 5: Unified Social OAuth Foundation.

Covers:
1. Fernet encryption/decryption, MultiFernet key rotation, RedactedSecret & recursive sanitization.
2. Invalid keys, tampered ciphertexts, and missing SOCIAL_TOKEN_ENCRYPTION_KEY (fail-closed, zero secret leakage).
3. Token expiration tracking and clock-skew handling.
4. Distinct Google vs. Instagram refresh eligibility policies and callback-driven refresh orchestration.
5. Token status state machine transitions and provider error classification (permanent revocation vs transient).
6. Social account connection, cross-user ownership conflict enforcement, credential retrieval, and token-wiping disconnect.
7. Single-use OAuth 2.0 CSRF state & encrypted PKCE code_verifier lifecycle.
8. Existing YouTube bio-verification backward compatibility and SQL migration safety.

All tests run completely offline using isolated in-memory stores and mocked callbacks.
"""
import asyncio
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest
from fastapi import HTTPException

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("SUPABASE_URL", "https://isolated-test.supabase.invalid")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "isolated-test-key")

import deps  # noqa: E402
from services.social_accounts import (
    connect_social_account,
    consume_oauth_state_record,
    create_oauth_state_record,
    disconnect_social_account,
    get_social_account_credentials,
    list_connected_social_accounts,
    refresh_social_account_with_handler,
    update_social_account_tokens,
)
from services.social_token_crypto import (
    SOCIAL_TOKEN_ENCRYPTION_KEY_ENV,
    RedactedSecret,
    TokenDecryptionError,
    TokenEncryptionConfigError,
    decrypt_social_token,
    encrypt_social_token,
    generate_social_encryption_key,
    is_token_encryption_configured,
    rotate_encrypted_social_token,
    sanitize_social_account,
)
from services.social_token_lifecycle import (
    AuthMethod,
    DecryptedTokenBundle,
    ProviderTokenRefreshError,
    RefreshedTokenPayload,
    TokenLifecycleError,
    TokenStatus,
    classify_oauth_provider_error,
    compute_token_expires_at,
    evaluate_refresh_eligibility,
    is_token_expired,
    seconds_until_token_expiry,
    validate_token_status_transition,
)
from tests.test_p01a2_channel_verification import (
    CAMPAIGN_ID,
    CHAN_A1,
    CHAN_B1,
    EDITOR_A_ID,
    EDITOR_B_ID,
    TOKEN_A,
    TOKEN_B,
    VID_1,
    _headers,
    _mock_yt,
    _yt_channel_payload,
    _yt_video_payload,
    p01a2_env,
)


# ---------------------------------------------------------------------------
# 1. Encryption, Key Rotation, Redaction & Sanitization
# ---------------------------------------------------------------------------
def test_fernet_encrypt_decrypt_roundtrip_and_redaction(monkeypatch):
    key = generate_social_encryption_key()
    monkeypatch.setenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, key)
    assert is_token_encryption_configured() is True

    raw_token = "ya29.a0AfH6SMC_super_secret_oauth_token_value"
    ct1 = encrypt_social_token(raw_token)
    ct2 = encrypt_social_token(raw_token)

    assert ct1 != raw_token
    assert ct2 != raw_token
    assert ct1 != ct2  # Probabilistic IV ensures identical plaintexts produce distinct ciphertexts
    assert decrypt_social_token(ct1) == raw_token
    assert decrypt_social_token(ct2) == raw_token

    secret = RedactedSecret(raw_token)
    assert raw_token not in repr(secret)
    assert raw_token not in str(secret)
    assert str(secret) == "[REDACTED]"
    assert secret.get_secret_value() == raw_token


def test_multifernet_key_rotation_decrypts_legacy_and_rotates(monkeypatch):
    old_key = generate_social_encryption_key()
    new_key = generate_social_encryption_key()

    monkeypatch.setenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, old_key)
    legacy_ciphertext = encrypt_social_token("ig_long_lived_secret_v1")

    # Configure keyring with new_key primary, old_key secondary
    monkeypatch.setenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, f"{new_key}, {old_key}")
    assert decrypt_social_token(legacy_ciphertext) == "ig_long_lived_secret_v1"

    rotated_ciphertext = rotate_encrypted_social_token(legacy_ciphertext)
    assert rotated_ciphertext != legacy_ciphertext

    # Once rotated, old_key can be retired completely
    monkeypatch.setenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, new_key)
    assert decrypt_social_token(rotated_ciphertext) == "ig_long_lived_secret_v1"
    with pytest.raises(TokenDecryptionError):
        decrypt_social_token(legacy_ciphertext)


def test_sanitize_social_account_and_clean_doc_never_expose_tokens():
    raw_row = {
        "id": "sa_test_1",
        "user_id": EDITOR_A_ID,
        "platform": "instagram",
        "account_id": "17841400001",
        "account_name": "Clipper Studio",
        "account_handle": "@clipperstudio",
        "encrypted_access_token": "gAAAAAB_FAKE_CIPHERTEXT_ACCESS",
        "encrypted_refresh_token": "gAAAAAB_FAKE_CIPHERTEXT_REFRESH",
        "access_token": "IGQVJ_PLAINTEXT_LEAK",
        "refresh_token": "1//0g_PLAINTEXT_REFRESH",
        "account_metadata": {
            "followers_count": 12400,
            "access_token": "NESTED_LEAK_MUST_BE_STRIPPED",
            "encrypted_code_verifier": "NESTED_VERIFIER_LEAK",
        },
    }

    sanitized = sanitize_social_account(raw_row)
    for forbidden in ("encrypted_access_token", "encrypted_refresh_token", "access_token", "refresh_token"):
        assert forbidden not in sanitized
        assert forbidden not in deps.clean_doc(raw_row)

    assert sanitized["account_metadata"] == {"followers_count": 12400}


# ---------------------------------------------------------------------------
# 2. Missing Configuration, Invalid Keys & Tampered Ciphertext (Fail-Closed)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("bad_key", [None, "", "   ", "not-a-valid-base64-key", "YWJjZGVmZ2hpamtsbW5vcA=="])
def test_missing_or_invalid_encryption_key_fails_closed_without_secret_leak(monkeypatch, bad_key):
    if bad_key is None:
        monkeypatch.delenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, raising=False)
    else:
        monkeypatch.setenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, bad_key)

    assert is_token_encryption_configured() is False

    sensitive_token = "SECRET_TOKEN_SHOULD_NEVER_APPEAR_IN_ERRORS"
    with pytest.raises(TokenEncryptionConfigError) as exc_info:
        encrypt_social_token(sensitive_token)
    assert sensitive_token not in str(exc_info.value)
    if bad_key and bad_key.strip():
        assert bad_key.strip() not in str(exc_info.value)


def test_tampered_or_wrong_key_ciphertext_fails_closed(monkeypatch):
    key_a = generate_social_encryption_key()
    key_b = generate_social_encryption_key()

    monkeypatch.setenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, key_a)
    ct = encrypt_social_token("secret_value_alpha")

    # Wrong key
    monkeypatch.setenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, key_b)
    with pytest.raises(TokenDecryptionError) as wrong_key_exc:
        decrypt_social_token(ct)
    assert "secret_value_alpha" not in str(wrong_key_exc.value)
    assert ct not in str(wrong_key_exc.value)

    # Tampered ciphertext under original key
    monkeypatch.setenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, key_a)
    tampered = ct[:-4] + ("AAAA" if ct[-4:] != "AAAA" else "BBBB")
    with pytest.raises(TokenDecryptionError):
        decrypt_social_token(tampered)


# ---------------------------------------------------------------------------
# 3. Token Expiry & Platform-Specific Refresh Eligibility
# ---------------------------------------------------------------------------
def test_token_expiration_calculation_and_skew():
    base_now = datetime(2026, 12, 24, 0, 0, 0, tzinfo=timezone.utc)
    exp_iso = compute_token_expires_at(3600, now=base_now)
    assert seconds_until_token_expiry(exp_iso, now=base_now) == pytest.approx(3600.0)
    assert is_token_expired(exp_iso, skew_seconds=60, now=base_now) is False

    # Within 60s clock-skew buffer -> treated as expired
    near_expiry = base_now + timedelta(seconds=3550)
    assert is_token_expired(exp_iso, skew_seconds=60, now=near_expiry) is True

    # Malformed or missing expiry fails closed
    assert is_token_expired(None, now=base_now) is True
    assert is_token_expired("not-a-timestamp", now=base_now) is True


def test_google_vs_instagram_vs_biocode_refresh_eligibility():
    now = datetime(2026, 12, 24, 12, 0, 0, tzinfo=timezone.utc)

    # A. Legacy YouTube bio-code row: no OAuth token, no refresh needed, no reauth required
    bio_yt = {
        "platform": "youtube",
        "verified": True,
        "auth_method": "bio_code",
        "token_status": "none",
    }
    res_bio = evaluate_refresh_eligibility(bio_yt, now=now)
    assert res_bio.eligible is False
    assert res_bio.requires_reauth is False
    assert res_bio.effective_status == "none"

    # B. Google OAuth: access token ALREADY expired 2 hours ago, WITH refresh token -> eligible!
    google_expired_with_rt = {
        "platform": "youtube",
        "verified": True,
        "auth_method": "oauth",
        "token_status": "active",
        "encrypted_access_token": "enc_at",
        "encrypted_refresh_token": "enc_rt",
        "token_expires_at": (now - timedelta(hours=2)).isoformat(),
    }
    res_g_ok = evaluate_refresh_eligibility(google_expired_with_rt, now=now)
    assert res_g_ok.eligible is True
    assert res_g_ok.requires_reauth is False

    # C. Google OAuth: access token expired WITHOUT refresh token -> cannot refresh, requires reauth
    google_expired_no_rt = {
        **google_expired_with_rt,
        "encrypted_refresh_token": None,
    }
    res_g_reauth = evaluate_refresh_eligibility(google_expired_no_rt, now=now)
    assert res_g_reauth.eligible is False
    assert res_g_reauth.requires_reauth is True
    assert res_g_reauth.effective_status == "expired"

    # D. Instagram OAuth: minted 6 hours ago (< 24h Meta minimum age), 10 days left -> not yet eligible
    ig_too_young = {
        "platform": "instagram",
        "verified": True,
        "auth_method": "oauth",
        "token_status": "active",
        "encrypted_access_token": "enc_ig_at",
        "token_refreshed_at": (now - timedelta(hours=6)).isoformat(),
        "token_expires_at": (now + timedelta(days=10)).isoformat(),
    }
    res_ig_young = evaluate_refresh_eligibility(ig_too_young, now=now)
    assert res_ig_young.eligible is False
    assert res_ig_young.requires_reauth is False
    assert res_ig_young.reason == "instagram_token_under_min_refresh_age"

    # E. Instagram OAuth: minted 48 days ago, 12 days left (<= 14d window & >= 24h old) -> eligible!
    ig_ready = {
        **ig_too_young,
        "token_refreshed_at": (now - timedelta(days=48)).isoformat(),
        "token_expires_at": (now + timedelta(days=12)).isoformat(),
    }
    res_ig_ready = evaluate_refresh_eligibility(ig_ready, now=now)
    assert res_ig_ready.eligible is True
    assert res_ig_ready.requires_reauth is False

    # F. Instagram OAuth: already expired -> Meta rejects refresh of expired long-lived tokens!
    ig_expired = {
        **ig_ready,
        "token_expires_at": (now - timedelta(minutes=5)).isoformat(),
    }
    res_ig_exp = evaluate_refresh_eligibility(ig_expired, now=now)
    assert res_ig_exp.eligible is False
    assert res_ig_exp.requires_reauth is True
    assert res_ig_exp.effective_status == "expired"


# ---------------------------------------------------------------------------
# 4. Token Status Transitions & Provider Refresh Error Handling
# ---------------------------------------------------------------------------
def test_token_status_state_machine_and_provider_error_classification():
    assert validate_token_status_transition("active", "expired") == "expired"
    assert validate_token_status_transition("expired", "active") == "active"
    assert validate_token_status_transition("active", "revoked") == "revoked"

    # Silent un-revocation is blocked unless interactive re-auth occurs
    with pytest.raises(TokenLifecycleError):
        validate_token_status_transition("revoked", "active", is_fresh_reauth=False)
    assert validate_token_status_transition("revoked", "active", is_fresh_reauth=True) == "active"

    # Google invalid_grant -> permanent revocation + wipe tokens
    g_rev = classify_oauth_provider_error(status_code=400, error_code="invalid_grant")
    assert g_rev.target_status == TokenStatus.REVOKED.value
    assert g_rev.wipe_tokens is True
    assert g_rev.requires_reauth is True

    # Meta 190 / 460 (password changed) -> permanent revocation + wipe tokens
    ig_rev = classify_oauth_provider_error(status_code=400, error_code="190", error_subcode=460)
    assert ig_rev.target_status == TokenStatus.REVOKED.value
    assert ig_rev.wipe_tokens is True

    # HTTP 429 rate limit -> transient error, tokens preserved
    rate_lim = classify_oauth_provider_error(status_code=429)
    assert rate_lim.target_status == TokenStatus.ERROR.value
    assert rate_lim.wipe_tokens is False
    assert rate_lim.requires_reauth is False


# ---------------------------------------------------------------------------
# 5. Social Account Management, Refresh Orchestration & Ownership Conflicts
# ---------------------------------------------------------------------------
def test_connect_retrieve_refresh_and_disconnect_social_accounts(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    monkeypatch.setenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, generate_social_encryption_key())

    now = datetime(2026, 12, 24, 12, 0, 0, tzinfo=timezone.utc)

    # Connect Instagram Business/Creator account via shared service
    ig_public = connect_social_account(
        user_id=EDITOR_A_ID,
        platform="instagram",
        account_id="17841499887766",
        account_name="Editor A Reels",
        account_handle="@editora.reels",
        avatar_url="https://example.com/ig.jpg",
        access_token="IGQVJ_INITIAL_LONG_LIVED_TOKEN",
        expires_in_seconds=5184000,
        scopes=["instagram_business_basic", "instagram_business_manage_insights"],
        account_type="CREATOR",
        account_metadata={"followers_count": 4200},
        now=now,
        sb=fake_db,
    )
    assert ig_public["platform"] == "instagram"
    assert ig_public["verified"] is True
    assert ig_public["token_status"] == "active"
    assert ig_public["auth_method"] == "oauth"
    assert "encrypted_access_token" not in ig_public
    assert "access_token" not in ig_public

    # Verify DB stores Fernet ciphertext, never plaintext
    raw_ig_row = next(
        r for r in fake_db.tables["social_accounts"]
        if r["platform"] == "instagram" and r["account_id"] == "17841499887766"
    )
    assert raw_ig_row["encrypted_access_token"] != "IGQVJ_INITIAL_LONG_LIVED_TOKEN"
    assert decrypt_social_token(raw_ig_row["encrypted_access_token"]) == "IGQVJ_INITIAL_LONG_LIVED_TOKEN"

    # Backend-only credential helper decrypts into RedactedSecret
    creds = get_social_account_credentials(
        EDITOR_A_ID,
        platform="instagram",
        account_id="17841499887766",
        sb=fake_db,
    )
    assert creds.access_token.get_secret_value() == "IGQVJ_INITIAL_LONG_LIVED_TOKEN"
    assert "IGQVJ_INITIAL_LONG_LIVED_TOKEN" not in repr(creds)

    # Unified endpoints reject unauthenticated callers (401)
    assert client.get("/api/social/accounts").status_code == 401
    assert client.delete(f"/api/social/accounts/{raw_ig_row['id']}").status_code == 401

    # Unified GET /api/social/accounts endpoint returns sanitized account summary
    api_resp = client.get("/api/social/accounts", headers=_headers(TOKEN_A))
    assert api_resp.status_code == 200, api_resp.text
    payload = api_resp.json()
    assert len(payload["by_platform"]["instagram"]) == 1
    assert "IGQVJ_INITIAL_LONG_LIVED_TOKEN" not in api_resp.text
    assert "encrypted_access_token" not in api_resp.text

    # Simulate 50 days later: proactive Instagram refresh via injected mocked callback
    future_now = now + timedelta(days=50)

    async def _mock_ig_refresh_callback(bundle: DecryptedTokenBundle) -> RefreshedTokenPayload:
        assert bundle.access_token.get_secret_value() == "IGQVJ_INITIAL_LONG_LIVED_TOKEN"
        return RefreshedTokenPayload(
            access_token="IGQVJ_ROTATED_60D_TOKEN",
            expires_in_seconds=5184000,
        )

    refresh_res = asyncio.run(
        refresh_social_account_with_handler(
            user_id=EDITOR_A_ID,
            social_account_id=raw_ig_row["id"],
            refresh_callback=_mock_ig_refresh_callback,
            now=future_now,
            sb=fake_db,
        )
    )
    assert refresh_res["refreshed"] is True
    assert refresh_res["status"] == "active"

    updated_ig_row = next(r for r in fake_db.tables["social_accounts"] if r["id"] == raw_ig_row["id"])
    assert decrypt_social_token(updated_ig_row["encrypted_access_token"]) == "IGQVJ_ROTATED_60D_TOKEN"

    # Simulate permanent provider revocation (invalid_grant / code 190 subcode 460) wiping tokens
    async def _mock_revoked_callback(_bundle: DecryptedTokenBundle) -> RefreshedTokenPayload:
        raise ProviderTokenRefreshError("Password changed", status_code=400, error_code="190", error_subcode=460)

    rev_res = asyncio.run(
        refresh_social_account_with_handler(
            user_id=EDITOR_A_ID,
            social_account_id=raw_ig_row["id"],
            refresh_callback=_mock_revoked_callback,
            now=future_now + timedelta(days=50),
            force=True,
            sb=fake_db,
        )
    )
    assert rev_res["refreshed"] is False
    assert rev_res["status"] == "revoked"
    assert rev_res["requires_reauth"] is True
    wiped_row = next(r for r in fake_db.tables["social_accounts"] if r["id"] == raw_ig_row["id"])
    assert wiped_row["encrypted_access_token"] is None

    # Re-connect via fresh interactive OAuth succeeds for the same user, then DELETE /api/social/accounts/{id} disconnects & wipes
    connect_social_account(
        user_id=EDITOR_A_ID,
        platform="instagram",
        account_id="17841499887766",
        account_name="Editor A Reels",
        account_handle="@editora.reels",
        access_token="IGQVJ_RECONNECTED_TOKEN",
        expires_in_seconds=5184000,
        now=future_now,
        sb=fake_db,
    )
    del_resp = client.delete(f"/api/social/accounts/{raw_ig_row['id']}", headers=_headers(TOKEN_A))
    assert del_resp.status_code == 200, del_resp.text

    disconnected_row = next(r for r in fake_db.tables["social_accounts"] if r["id"] == raw_ig_row["id"])
    assert disconnected_row["verified"] is False
    assert disconnected_row["token_status"] == "revoked"
    assert disconnected_row["encrypted_access_token"] is None
    assert disconnected_row["user_id"] == EDITOR_A_ID  # Historical attribution preserved


def test_ownership_conflict_and_missing_key_fail_closed_before_db_write(p01a2_env):
    _client, fake_db, monkeypatch = p01a2_env

    # 1. Missing encryption key fails closed (503) WITHOUT inserting any row into social_accounts
    monkeypatch.delenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, raising=False)
    with pytest.raises(HTTPException) as missing_key_exc:
        connect_social_account(
            user_id=EDITOR_A_ID,
            platform="youtube",
            account_id=CHAN_A1,
            account_name="Editor A YT",
            account_handle="@editora",
            access_token="ya29.secret",
            refresh_token="1//refresh_secret",
            expires_in_seconds=3600,
            sb=fake_db,
        )
    assert missing_key_exc.value.status_code == 503
    assert fake_db.tables["social_accounts"] == []

    # 2. Configure key and connect Editor A's YouTube channel (with refresh token preservation check)
    monkeypatch.setenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, generate_social_encryption_key())
    connect_social_account(
        user_id=EDITOR_A_ID,
        platform="youtube",
        account_id=CHAN_A1,
        account_name="Editor A YT",
        account_handle="@editora",
        access_token="ya29.first_access",
        refresh_token="1//first_refresh_token",
        expires_in_seconds=3600,
        sb=fake_db,
    )

    # Re-auth by Editor A without a new refresh_token preserves the existing refresh_token
    connect_social_account(
        user_id=EDITOR_A_ID,
        platform="youtube",
        account_id=CHAN_A1,
        account_name="Editor A YT",
        account_handle="@editora",
        access_token="ya29.second_access",
        refresh_token=None,
        expires_in_seconds=3600,
        sb=fake_db,
    )
    creds = get_social_account_credentials(EDITOR_A_ID, platform="youtube", account_id=CHAN_A1, sb=fake_db)
    assert creds.access_token.get_secret_value() == "ya29.second_access"
    assert creds.refresh_token.get_secret_value() == "1//first_refresh_token"

    # 3. Editor B attempting to claim Editor A's channel (even after Editor A soft-disconnects) is rejected (409)
    with pytest.raises(HTTPException) as conflict_active:
        connect_social_account(
            user_id=EDITOR_B_ID,
            platform="youtube",
            account_id=CHAN_A1,
            account_name="Hijack Attempt",
            account_handle="@hijack",
            access_token="ya29.attacker",
            expires_in_seconds=3600,
            sb=fake_db,
        )
    assert conflict_active.value.status_code == 409

    disconnect_social_account(EDITOR_A_ID, CHAN_A1, platform="youtube", sb=fake_db)
    with pytest.raises(HTTPException) as conflict_disconnected:
        connect_social_account(
            user_id=EDITOR_B_ID,
            platform="youtube",
            account_id=CHAN_A1,
            account_name="Hijack Disconnected",
            account_handle="@hijack",
            access_token="ya29.attacker",
            expires_in_seconds=3600,
            sb=fake_db,
        )
    assert conflict_disconnected.value.status_code == 409


# ---------------------------------------------------------------------------
# 6. Single-Use OAuth CSRF State & Encrypted PKCE Verifier
# ---------------------------------------------------------------------------
def test_oauth_csrf_state_single_use_pkce_and_expiry(p01a2_env):
    _client, fake_db, monkeypatch = p01a2_env
    monkeypatch.setenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, generate_social_encryption_key())

    now = datetime(2026, 12, 24, 12, 0, 0, tzinfo=timezone.utc)
    created = create_oauth_state_record(
        user_id=EDITOR_A_ID,
        platform="youtube",
        code_verifier="pkce_random_verifier_987654321",
        redirect_context={"mode": "popup"},
        ttl_seconds=600,
        now=now,
        sb=fake_db,
    )
    state = created["state"]
    raw_sv = fake_db.tables["social_verifications"][0]
    assert "pkce_random_verifier_987654321" not in str(raw_sv)

    # Wrong platform rejected without consuming valid state for wrong flow
    with pytest.raises(HTTPException) as wrong_plat:
        consume_oauth_state_record(state=state, expected_platform="instagram", now=now, sb=fake_db)
    assert wrong_plat.value.status_code == 400

    # Valid consumption returns user_id and decrypted RedactedSecret code_verifier
    consumed = consume_oauth_state_record(
        state=state,
        expected_platform="youtube",
        now=now + timedelta(minutes=2),
        sb=fake_db,
    )
    assert consumed["user_id"] == EDITOR_A_ID
    assert consumed["code_verifier"].get_secret_value() == "pkce_random_verifier_987654321"
    assert consumed["redirect_context"] == {"mode": "popup"}

    # Replay of already-consumed state is rejected
    with pytest.raises(HTTPException) as replay_exc:
        consume_oauth_state_record(
            state=state,
            expected_platform="youtube",
            now=now + timedelta(minutes=2),
            sb=fake_db,
        )
    assert replay_exc.value.status_code == 400

    # Expired state is rejected
    exp_state = create_oauth_state_record(
        user_id=EDITOR_A_ID,
        platform="instagram",
        ttl_seconds=300,
        now=now,
        sb=fake_db,
    )["state"]
    with pytest.raises(HTTPException) as expired_exc:
        consume_oauth_state_record(
            state=exp_state,
            expected_platform="instagram",
            now=now + timedelta(minutes=10),
            sb=fake_db,
        )
    assert expired_exc.value.status_code == 400


# ---------------------------------------------------------------------------
# 7. Existing YouTube Bio-Verification Compatibility & Migration Integrity
# ---------------------------------------------------------------------------
def test_existing_youtube_bio_verification_and_submissions_remain_compatible(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    monkeypatch.setenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, generate_social_encryption_key())

    # Legacy pre-migration social_accounts row (no OAuth columns present at all)
    fake_db.tables["social_accounts"].append({
        "id": "sa_legacy_yt_1",
        "user_id": EDITOR_A_ID,
        "platform": "yt",
        "account_id": CHAN_A1,
        "account_name": "Legacy Bio Channel",
        "account_handle": "@legacybio",
        "verified": True,
    })
    desc_state = {"code": "OUTCLIP-INIT"}

    async def _channel_handler(_url, params, req):
        ch_id = params.get("id")
        if ch_id == CHAN_A1:
            return httpx.Response(200, json=_yt_channel_payload(CHAN_A1, handle="@legacybio"), request=req)
        if ch_id == CHAN_B1:
            return httpx.Response(
                200,
                json=_yt_channel_payload(CHAN_B1, handle="@editorbbio", description=f"Channel bio {desc_state['code']}"),
                request=req,
            )
        return httpx.Response(200, json={"items": []}, request=req)

    _mock_yt(
        monkeypatch,
        channel_handler=_channel_handler,
        video_map={VID_1: _yt_video_payload(VID_1, CHAN_A1)},
    )

    # 1. Existing /api/social/verified-channels and /api/social/verification-status contracts unchanged
    vc = client.get("/api/social/verified-channels", headers=_headers(TOKEN_A))
    assert vc.status_code == 200
    assert len(vc.json()["youtube"]) == 1
    assert vc.json()["youtube"][0]["channel_id"] == CHAN_A1

    vs = client.get("/api/social/verification-status", headers=_headers(TOKEN_A))
    assert vs.status_code == 200
    assert vs.json() == {"youtube_verified": True, "channel_count": 1}

    # 2. Unified /api/social/accounts seamlessly normalizes legacy 'yt' bio-verified row
    unified = list_connected_social_accounts(EDITOR_A_ID, sb=fake_db)
    assert len(unified) == 1
    assert unified[0]["platform"] == "youtube"
    assert unified[0]["auth_method"] == "bio_code"
    assert unified[0]["token_status"] == "none"
    assert unified[0]["reauth_required"] is False

    # 3. Campaign join & YouTube Short submission continue working unchanged
    sub = client.post(
        "/api/clips",
        headers=_headers(TOKEN_A),
        json={
            "campaign_id": CAMPAIGN_ID,
            "platform": "YOUTUBE_SHORTS",
            "clip_url": f"https://youtube.com/shorts/{VID_1}",
        },
    )
    assert sub.status_code == 200, sub.text

    # 4. Existing bio-verification flow still works end-to-end for Editor B
    start_b = client.post(
        "/api/social/start-youtube-verification",
        headers=_headers(TOKEN_B),
        json={"youtube_channel": f"https://youtube.com/channel/{CHAN_B1}"},
    )
    assert start_b.status_code == 200, start_b.text
    desc_state["code"] = start_b.json()["verification_code"]
    ver_b = client.post(
        "/api/social/verify-youtube",
        headers=_headers(TOKEN_B),
        json={"youtube_channel": f"https://youtube.com/channel/{CHAN_B1}"},
    )
    assert ver_b.status_code == 200, ver_b.text
    assert ver_b.json()["ok"] is True

    # 5. If an OAuth-connected YouTube channel is removed via legacy DELETE /api/social/verified-channels/{id}, tokens are wiped
    oauth_yt = connect_social_account(
        user_id=EDITOR_B_ID,
        platform="youtube",
        account_id=CHAN_B1,
        account_name="Editor B OAuth Upgraded",
        account_handle="@editorbbio",
        access_token="ya29.upgraded_access",
        refresh_token="1//upgraded_refresh",
        expires_in_seconds=3600,
        sb=fake_db,
    )
    legacy_del = client.delete(f"/api/social/verified-channels/{oauth_yt['id']}", headers=_headers(TOKEN_B))
    assert legacy_del.status_code == 200, legacy_del.text
    b_row = next(r for r in fake_db.tables["social_accounts"] if r["id"] == oauth_yt["id"])
    assert b_row["verified"] is False
    assert b_row["encrypted_access_token"] is None
    assert b_row["encrypted_refresh_token"] is None
    assert b_row["token_status"] == "revoked"


def test_p5_social_oauth_migration_sql_contract():
    mig_path = BACKEND_DIR / "migrations" / "p5_social_oauth_foundation.sql"
    assert mig_path.exists()
    sql = mig_path.read_text(encoding="utf-8")

    for required_col in (
        "encrypted_access_token",
        "encrypted_refresh_token",
        "token_expires_at",
        "token_refreshed_at",
        "token_status",
        "scopes",
        "account_type",
        "account_metadata",
        "auth_method",
        "disconnected_at",
        "updated_at",
    ):
        assert f"ADD COLUMN IF NOT EXISTS {required_col}" in sql

    assert "social_accounts_token_status_check" in sql
    assert "social_accounts_auth_method_check" in sql
    assert "social_accounts_platform_account_id_key" in sql
    assert "ALTER TABLE public.social_accounts ENABLE ROW LEVEL SECURITY;" in sql
    assert "ALTER TABLE public.social_verifications ENABLE ROW LEVEL SECURITY;" in sql
    assert "REVOKE ALL ON TABLE public.social_accounts FROM PUBLIC, anon, authenticated;" in sql
    assert "REVOKE ALL ON TABLE public.social_verifications FROM PUBLIC, anon, authenticated;" in sql
