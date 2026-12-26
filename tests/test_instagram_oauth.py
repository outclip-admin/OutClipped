"""Mocked unit & integration tests for Instagram API with Unified Login (Meta Graph API).

IMPORTANT: All Meta/Facebook HTTP calls and Supabase tables are MOCKED in memory.
These tests do NOT hit live Meta APIs or live Supabase. Live OAuth, real `config_id`
asset sharing, App Review scopes, and live Reel insights must still be verified
against the configured Meta App once Dashboard setup is complete.
"""
import asyncio
import base64
import hashlib
import hmac
import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import httpx
import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("SUPABASE_URL", "https://isolated-test.supabase.invalid")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "isolated-test-key")

from ocv_calculator import calculate_ocv_metrics  # noqa: E402
from services.campaign_metrics import sync_clips_internal  # noqa: E402
from services.instagram_oauth import (  # noqa: E402
    DEFAULT_INSTAGRAM_GRAPH_API_VERSION,
    INSTAGRAM_GRAPH_API_BASE,
    INSTAGRAM_UNIFIED_AUTHORIZE_URL,
    INSTAGRAM_UNIFIED_BASIC_SCOPE,
    INSTAGRAM_UNIFIED_INSIGHTS_SCOPE,
    graph_get,
    proactively_refresh_expiring_instagram_tokens,
)
from services.instagram_submission import extract_instagram_shortcode  # noqa: E402
from services.social_accounts import connect_social_account  # noqa: E402
from services.social_token_crypto import (  # noqa: E402
    SOCIAL_TOKEN_ENCRYPTION_KEY_ENV,
    decrypt_social_token,
    generate_social_encryption_key,
)
from tests.test_p01a2_channel_verification import (  # noqa: E402
    CAMPAIGN_ID,
    CHAN_A1,
    CREATOR_ID,
    EDITOR_A_ID,
    EDITOR_B_ID,
    TOKEN_A,
    TOKEN_B,
    VID_1,
    _headers,
    p01a2_env,
)
from tests.test_phase2_contracts_baseline import (  # noqa: E402
    TOKEN_CREATOR,
    _seed_admin_and_creator_sessions,
)

APP_ID = "123456789012345"
APP_SECRET = "test-meta-app-secret"
CONFIG_ID = "987654321098765"
REDIRECT_URI = "http://localhost:8000/api/social/instagram/oauth/callback"

IG_A = "17841400001"
IG_A2 = "17841400003"
IG_B = "17841400002"
SUID_A = "122100000001"
BIZ_A = "445566778899"
IG_CAMP = "camp_ig_1"
IG_ONLY_CAMP = "camp_ig_only"
SCOPES = [INSTAGRAM_UNIFIED_BASIC_SCOPE, INSTAGRAM_UNIFIED_INSIGHTS_SCOPE]


def _cfg(monkeypatch):
    monkeypatch.delenv("FRONTEND_APP_URL", raising=False)
    monkeypatch.delenv("INSTAGRAM_GRAPH_API_VERSION", raising=False)
    monkeypatch.setenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, generate_social_encryption_key())
    monkeypatch.setenv("INSTAGRAM_APP_ID", APP_ID)
    monkeypatch.setenv("INSTAGRAM_APP_SECRET", APP_SECRET)
    monkeypatch.setenv("INSTAGRAM_CONFIG_ID", CONFIG_ID)
    monkeypatch.setenv("INSTAGRAM_REDIRECT_URI", REDIRECT_URI)


def _media(
    mid,
    code,
    *,
    owner_id=IG_A,
    mpt="REELS",
    likes=10,
    comments=2,
    username="editora.reels",
    include_owner=True,
):
    item = {
        "id": mid,
        "shortcode": code,
        "permalink": f"https://www.instagram.com/reel/{code}/",
        "media_product_type": mpt,
        "media_type": "VIDEO",
        "timestamp": "2026-12-20T10:00:00+0000",
        "username": username,
        "thumbnail_url": "https://cdn.example/t.jpg",
        "caption": f"My viral reel {code}\nsecond line",
    }
    if likes is not None:
        item["like_count"] = likes
    if comments is not None:
        item["comments_count"] = comments
    if include_owner and owner_id:
        item["owner"] = {"id": owner_id}
    return item


def _insights(views=5000, reach=4000, shares=500, saved=70):
    data = []
    for name, val in (("views", views), ("reach", reach), ("shares", shares), ("saved", saved)):
        if val is not None:
            data.append({"name": name, "values": [{"value": val}]})
    return {"data": data}


def _err(code, status=400, sub=None, msg="mock error"):
    body = {"error": {"message": msg, "type": "OAuthException", "code": code}}
    if sub is not None:
        body["error"]["error_subcode"] = sub
    return status, body


def _profile(ig_id, handle="editora.reels", name="Editor A Reels", followers=4200):
    return {
        "id": ig_id,
        "ig_id": f"legacy_{ig_id}",
        "username": handle,
        "name": name,
        "profile_picture_url": "https://cdn.example/p.jpg",
        "followers_count": followers,
        "follows_count": 120,
        "media_count": 37,
        "biography": "Clips creator",
        "website": "https://example.com",
    }


def _install_meta(monkeypatch, st=None):
    """Install mocked Meta Graph API endpoints (`graph.facebook.com/v27.0`)."""
    st = st if st is not None else {}
    st.setdefault("calls", [])
    st.setdefault("token_resp", {"access_token": "EAA_suat_initial", "token_type": "bearer"})
    st.setdefault("debug_data", {
        "app_id": APP_ID,
        "type": "SYSTEM_USER",
        "is_valid": True,
        "expires_at": 0,
        "user_id": SUID_A,
        "scopes": list(SCOPES),
        "granular_scopes": [{"scope": "instagram_basic", "target_ids": [IG_A]}],
    })
    st.setdefault("me", {"id": SUID_A, "name": "OutClipped BISU", "client_business_id": BIZ_A})
    st.setdefault("assigned_pages", {"": {"data": [{"id": IG_A, "username": "editora.reels"}]}})
    st.setdefault("accounts_pages", {"data": []})
    st.setdefault("profiles", {IG_A: _profile(IG_A), IG_A2: _profile(IG_A2, "editora.second", "Second IG", 1200)})
    st.setdefault("media_pages", {})  # key: (ig_id, cursor) -> {"data": [...], "paging": {...}}
    st.setdefault("media", [])
    st.setdefault("by_id", {})
    st.setdefault("insights", {})
    st.setdefault("insights_per_metric", {})  # key: (mid, metric) -> (status, body)
    st.setdefault("account_insights", {})
    st.setdefault("errors", {})
    st.setdefault("refresh_resp", {"access_token": "EAA_refreshed", "token_type": "bearer", "expires_in": 5184000})
    st.setdefault("seq_responses", {})  # key: path -> list[(status, body, headers)]

    async def _get(self, url, params=None, headers=None, **kw):
        params = dict(params or {})
        st["calls"].append(("GET", url, params, dict(headers or {})))
        req = httpx.Request("GET", url, params=params)
        assert url.startswith(INSTAGRAM_GRAPH_API_BASE + "/"), f"Unexpected non-Unified URL: {url}"
        path = url[len(INSTAGRAM_GRAPH_API_BASE) + 1:]

        if path in st["seq_responses"] and st["seq_responses"][path]:
            item = st["seq_responses"][path].pop(0)
            s, b = item[0], item[1]
            h = item[2] if len(item) > 2 else {}
            return httpx.Response(s, json=b, headers=h, request=req)

        if path in st["errors"]:
            s, b = st["errors"][path]
            return httpx.Response(s, json=b, request=req)

        if path == "oauth/access_token":
            if params.get("grant_type") == "fb_exchange_token":
                if "refresh" in st["errors"]:
                    s, b = st["errors"]["refresh"]
                    return httpx.Response(s, json=b, request=req)
                return httpx.Response(200, json=st["refresh_resp"], request=req)
            return httpx.Response(200, json=st["token_resp"], request=req)

        if path == "debug_token":
            return httpx.Response(200, json={"data": st["debug_data"]}, request=req)

        if path == "me":
            return httpx.Response(200, json=st["me"], request=req)

        if path == "me/assigned_instagram_accounts":
            cur = str(params.get("after") or "")
            return httpx.Response(200, json=st["assigned_pages"].get(cur, {"data": []}), request=req)

        if path == "me/accounts":
            return httpx.Response(200, json=st["accounts_pages"], request=req)

        if path.endswith("/media"):
            ig_id = path.split("/")[0]
            cur = str(params.get("after") or "")
            if (ig_id, cur) in st["media_pages"]:
                return httpx.Response(200, json=st["media_pages"][(ig_id, cur)], request=req)
            if cur == "":
                return httpx.Response(200, json={"data": st["media"]}, request=req)
            return httpx.Response(200, json={"data": []}, request=req)

        if path.endswith("/insights"):
            node_id = path.split("/")[0]
            metric = str(params.get("metric") or "")
            if (node_id, metric) in st["insights_per_metric"]:
                s, b = st["insights_per_metric"][(node_id, metric)]
                return httpx.Response(s, json=b, request=req)
            if node_id in st["account_insights"]:
                return httpx.Response(200, json=st["account_insights"][node_id], request=req)
            if node_id in st["insights"]:
                val = st["insights"][node_id]
                if isinstance(val, tuple):
                    return httpx.Response(val[0], json=val[1], request=req)
                return httpx.Response(200, json=val, request=req)
            return httpx.Response(200, json={"data": []}, request=req)

        if path in st["profiles"]:
            fields = str(params.get("fields") or "")
            # IGUser nodes on graph.facebook.com reject `account_type` with error #100.
            if "account_type" in fields:
                return httpx.Response(*_err(100, msg="Tried accessing nonexisting field (account_type) on IGUser"), request=req)
            return httpx.Response(200, json=st["profiles"][path], request=req)

        if path in st["by_id"]:
            return httpx.Response(200, json=st["by_id"][path], request=req)

        return httpx.Response(400, json={"error": {"message": "Object not found", "code": 100}}, request=req)

    async def _delete(self, url, params=None, headers=None, **kw):
        st["calls"].append(("DELETE", url, dict(params or {}), dict(headers or {})))
        req = httpx.Request("DELETE", url)
        path = url[len(INSTAGRAM_GRAPH_API_BASE) + 1:]
        if path in st["errors"]:
            s, b = st["errors"][path]
            return httpx.Response(s, json=b, request=req)
        return httpx.Response(200, json={"success": True}, request=req)

    monkeypatch.setattr(httpx.AsyncClient, "get", _get)
    monkeypatch.setattr(httpx.AsyncClient, "delete", _delete)
    return st


def _connect(
    fake_db,
    user_id=EDITOR_A_ID,
    account_id=IG_A,
    handle="editora.reels",
    *,
    system_user_id=SUID_A,
    non_expiring=True,
    token_kind="SYSTEM_USER",
    expires_in_seconds=None,
    token="EAA_suat_initial",
    scopes=None,
    now=None,
):
    return connect_social_account(
        user_id=user_id,
        platform="instagram",
        account_id=account_id,
        account_name="Editor Reels",
        account_handle=handle,
        avatar_url="https://cdn.example/p.jpg",
        access_token=token,
        expires_in_seconds=expires_in_seconds,
        scopes=SCOPES if scopes is None else scopes,
        account_type="PROFESSIONAL",
        account_metadata={
            "ig_user_id": account_id,
            "ig_legacy_id": f"legacy_{account_id}",
            "system_user_id": system_user_id,
            "client_business_id": BIZ_A,
            "token_kind": token_kind,
            "non_expiring": non_expiring,
            "config_id": CONFIG_ID,
            "graph_api_version": DEFAULT_INSTAGRAM_GRAPH_API_VERSION,
        },
        now=now,
        sb=fake_db,
    )


def _seed_ig_campaigns(fake_db):
    fake_db.tables.setdefault("clip_metric_snapshots", [])
    for cid, plats in ((IG_CAMP, ["YOUTUBE_SHORTS", "INSTAGRAM_REELS"]), (IG_ONLY_CAMP, ["INSTAGRAM_REELS"])):
        fake_db.tables["campaigns"].append({
            "campaign_id": cid, "creator_id": CREATOR_ID, "title": cid, "status": "ACTIVE",
            "escrow_funded": True, "bounty_pool": 2000.0, "target_ocv": 20000.0, "ocv_target": 20000.0,
            "total_points": 0.0, "allowed_platforms": plats,
        })


def _sign(payload, secret=APP_SECRET):
    def b64(b):
        return base64.urlsafe_b64encode(b).rstrip(b"=").decode()
    enc = b64(json.dumps(payload).encode())
    sig = hmac.new(secret.encode(), enc.encode(), hashlib.sha256).digest()
    return f"{b64(sig)}.{enc}"


def _start_state(client, token=TOKEN_A):
    r = client.post("/api/social/instagram/oauth/start", headers=_headers(token))
    assert r.status_code == 200, r.text
    url = r.json()["authorization_url"]
    return parse_qs(urlparse(url).query)["state"][0], url


def _join(client, cid, acct=IG_A, token=TOKEN_A):
    return client.post(
        f"/api/campaigns/{cid}/join",
        headers=_headers(token),
        json={"instagram_account": acct, "platform": "INSTAGRAM_REELS"},
    )


# ---------------------------------------------------------------------------
# 1. URL Shortcode Extraction
# ---------------------------------------------------------------------------
def test_url_shortcode_extraction():
    assert extract_instagram_shortcode("https://www.instagram.com/reel/Cabc123/") == "Cabc123"
    assert extract_instagram_shortcode("https://instagram.com/reels/Cabc123") == "Cabc123"
    assert extract_instagram_shortcode("https://www.instagram.com/p/Cabc123/") == "Cabc123"
    for bad in (
        "https://evil.com/reel/Cabc123",
        "https://www.instagram.com/stories/x/Cabc123",
        "ftp://instagram.com/reel/Cabc123",
        "https://www.instagram.com/reel/",
        "",
        None,
        "https://www.instagram.com.evil.com/reel/Cabc123",
    ):
        assert extract_instagram_shortcode(bad) is None


# ---------------------------------------------------------------------------
# 2. Unified Login OAuth Start & Config Validation
# ---------------------------------------------------------------------------
def test_unified_oauth_start_requires_auth_config_id_and_safe_origin(p01a2_env):
    client, _fake_db, mp = p01a2_env
    assert client.post("/api/social/instagram/oauth/start").status_code == 401

    for k in ("INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET", "INSTAGRAM_CONFIG_ID", "INSTAGRAM_REDIRECT_URI"):
        mp.delenv(k, raising=False)
    _cfg(mp)
    mp.delenv("INSTAGRAM_CONFIG_ID", raising=False)
    assert client.post("/api/social/instagram/oauth/start", headers=_headers()).status_code == 503

    _cfg(mp)
    r = client.post(
        "/api/social/instagram/oauth/start",
        headers={**_headers(), "Origin": "https://evil.example.com"},
    )
    assert r.status_code == 200
    parsed = urlparse(r.json()["authorization_url"])
    assert f"{parsed.scheme}://{parsed.netloc}{parsed.path}" == INSTAGRAM_UNIFIED_AUTHORIZE_URL
    q = parse_qs(parsed.query)
    assert q["client_id"] == [APP_ID]
    assert q["config_id"] == [CONFIG_ID]
    assert q["redirect_uri"] == [REDIRECT_URI]
    assert q["response_type"] == ["code"]
    assert q["override_default_response_type"] == ["true"]
    assert q["state"][0]
    assert "scope" not in q  # Unified Login uses config_id, not manual scopes


# ---------------------------------------------------------------------------
# 3. Callback, Code Exchange, debug_token, Asset Discovery & Conflicts
# ---------------------------------------------------------------------------
def test_unified_callback_connect_multi_account_replay_conflicts_and_errors(p01a2_env):
    client, fake_db, mp = p01a2_env
    _cfg(mp)
    st = _install_meta(mp)
    st["assigned_pages"] = {
        "": {"data": [{"id": IG_A, "username": "editora.reels"}, {"id": IG_A2, "username": "editora.second"}]}
    }

    state, _ = _start_state(client)
    cb = client.get(
        f"/api/social/instagram/oauth/callback?code=AUTH_CODE_1%23_&state={state}",
        follow_redirects=False,
    )
    assert cb.status_code == 302
    assert "instagram=connected" in cb.headers["location"]
    assert "count=2" in cb.headers["location"]

    # Verify code exchange sent redirect_uri and code without `#_`, and debug_token ran.
    tok_calls = [c for c in st["calls"] if c[1].endswith("/oauth/access_token")]
    assert tok_calls[0][2]["code"] == "AUTH_CODE_1"
    assert tok_calls[0][2]["redirect_uri"] == REDIRECT_URI
    assert any(c[1].endswith("/debug_token") for c in st["calls"])

    # Verify encrypted non-expiring SUAT stored with zero token leaks in public listing.
    rows = [r for r in fake_db.tables["social_accounts"] if r.get("platform") == "instagram"]
    assert len(rows) == 2
    assert rows[0]["token_expires_at"] is None
    assert rows[0]["account_metadata"]["token_kind"] == "SYSTEM_USER"
    assert rows[0]["account_metadata"]["non_expiring"] is True
    assert decrypt_social_token(rows[0]["encrypted_access_token"]) == "EAA_suat_initial"

    listed = client.get("/api/social/accounts?platform=instagram", headers=_headers()).json()["accounts"]
    assert len(listed) == 2
    assert all(a["reauth_required"] is False and a["token_status"] == "active" for a in listed)
    assert "encrypted_access_token" not in json.dumps(listed)

    # State replay blocked
    replay = client.get(f"/api/social/instagram/oauth/callback?code=AUTH_CODE_2&state={state}", follow_redirects=False)
    assert "instagram=error" in replay.headers["location"]

    # Access denied handled cleanly
    denied = client.get("/api/social/instagram/oauth/callback?error=access_denied&state=x", follow_redirects=False)
    assert "instagram=error" in denied.headers["location"]

    # Cross-user ownership conflict rejected BEFORE any partial write (even on multi-account grant!)
    st["assigned_pages"] = {
        "": {"data": [{"id": IG_B, "username": "new_b"}, {"id": IG_A, "username": "editora.reels"}]}
    }
    st["profiles"][IG_B] = _profile(IG_B, "new_b", "New B", 500)
    state_b, _ = _start_state(client, token=TOKEN_B)
    conflict = client.get(f"/api/social/instagram/oauth/callback?code=CODE_B&state={state_b}", follow_redirects=False)
    assert "instagram=error" in conflict.headers["location"]
    assert not any(r.get("account_id") == IG_B for r in fake_db.tables["social_accounts"])

    # Missing instagram_basic permission rejected
    st["debug_data"] = {**st["debug_data"], "scopes": ["public_profile"]}
    state_s, _ = _start_state(client, token=TOKEN_B)
    no_scope = client.get(f"/api/social/instagram/oauth/callback?code=CODE_S&state={state_s}", follow_redirects=False)
    assert "instagram=error" in no_scope.headers["location"]
    assert "instagram_basic" in no_scope.headers["location"]

    # Fallback to granular_scopes target_ids when assigned_instagram_accounts is empty
    st["debug_data"] = {
        "app_id": APP_ID, "type": "SYSTEM_USER", "is_valid": True, "expires_at": 0,
        "user_id": "suid_b", "scopes": list(SCOPES),
        "granular_scopes": [{"scope": "instagram_basic", "target_ids": [IG_B]}],
    }
    st["assigned_pages"] = {"": {"data": []}}
    state_fb, _ = _start_state(client, token=TOKEN_B)
    fb = client.get(f"/api/social/instagram/oauth/callback?code=CODE_FB&state={state_fb}", follow_redirects=False)
    assert "instagram=connected" in fb.headers["location"]
    assert any(r.get("account_id") == IG_B and r.get("user_id") == EDITOR_B_ID for r in fake_db.tables["social_accounts"])

    # Empty shared assets (no assigned accounts, no granular target_ids, no pages) rejected cleanly
    st["debug_data"] = {**st["debug_data"], "granular_scopes": []}
    state_empty, _ = _start_state(client, token=TOKEN_B)
    empty = client.get(f"/api/social/instagram/oauth/callback?code=CODE_E&state={state_empty}", follow_redirects=False)
    assert "instagram=error" in empty.headers["location"]


# ---------------------------------------------------------------------------
# 4. System-User Token Lifecycle, Expiring Refresh & Shared-SUAT Disconnect
# ---------------------------------------------------------------------------
def test_suat_non_expiring_vs_expiring_refresh_and_safe_disconnect(p01a2_env):
    client, fake_db, mp = p01a2_env
    _cfg(mp)
    st = _install_meta(mp)
    now = datetime.now(timezone.utc)

    # Non-expiring SUAT is untouched by proactive refresh.
    a1 = _connect(fake_db, account_id=IG_A, handle="one", system_user_id=SUID_A, non_expiring=True)
    a2 = _connect(fake_db, account_id=IG_A2, handle="two", system_user_id=SUID_A, non_expiring=True)
    stats = asyncio.run(proactively_refresh_expiring_instagram_tokens(sb=fake_db))
    assert stats == {"checked": 2, "refreshed": 0, "failed": 0}
    assert not any(c[1].endswith("/oauth/access_token") for c in st["calls"])

    # Disconnecting a1 skips remote DELETE /me/permissions because a2 shares SUID_A.
    d1 = client.delete(f"/api/social/accounts/{a1['id']}?platform=instagram", headers=_headers())
    assert d1.status_code == 200 and d1.json()["remote_revoked"] is False
    assert not any(c[0] == "DELETE" for c in st["calls"])

    # Disconnecting the last account for SUID_A calls DELETE /me/permissions and wipes tokens.
    d2 = client.delete(f"/api/social/accounts/{a2['id']}?platform=instagram", headers=_headers())
    assert d2.status_code == 200 and d2.json()["remote_revoked"] is True
    assert any(c[0] == "DELETE" and c[1].endswith("/me/permissions") for c in st["calls"])

    # Expiring user token inside 14-day window refreshes via fb_exchange_token.
    exp = _connect(
        fake_db,
        user_id=EDITOR_B_ID,
        account_id=IG_B,
        handle="b.ig",
        system_user_id="suid_b",
        token_kind="USER",
        non_expiring=False,
        expires_in_seconds=5 * 86400,
        now=now - timedelta(days=2),
    )
    stats2 = asyncio.run(proactively_refresh_expiring_instagram_tokens(sb=fake_db))
    assert stats2["refreshed"] == 1
    row_b = next(r for r in fake_db.tables["social_accounts"] if r["id"] == exp["id"])
    assert decrypt_social_token(row_b["encrypted_access_token"]) == "EAA_refreshed"

    # Code 190 revocation wipes tokens and flags reauth_required.
    st["errors"]["refresh"] = _err(190, 400, sub=460)
    row_b["token_expires_at"] = (now + timedelta(days=5)).isoformat()
    row_b["token_refreshed_at"] = (now - timedelta(days=2)).isoformat()
    stats3 = asyncio.run(proactively_refresh_expiring_instagram_tokens(sb=fake_db))
    assert stats3["failed"] == 1
    assert row_b["token_status"] == "revoked" and row_b["encrypted_access_token"] is None


# ---------------------------------------------------------------------------
# 5. Meta signed_request Webhooks (deauthorize & data deletion)
# ---------------------------------------------------------------------------
def test_meta_webhooks_require_valid_signature_and_match_system_user_id(p01a2_env):
    client, fake_db, mp = p01a2_env
    _cfg(mp)
    _connect(fake_db, account_id=IG_A, system_user_id=SUID_A)

    assert client.post("/api/social/instagram/webhooks/deauthorize", data={"signed_request": "bad.sig"}).status_code == 400
    good = _sign({"algorithm": "HMAC-SHA256", "user_id": SUID_A})
    r = client.post("/api/social/instagram/webhooks/deauthorize", data={"signed_request": good})
    assert r.status_code == 200 and r.json()["accounts_revoked"] == 1
    row = next(x for x in fake_db.tables["social_accounts"] if x["account_id"] == IG_A)
    assert row["verified"] is False and row["encrypted_access_token"] is None

    _connect(fake_db, account_id=IG_A, system_user_id=SUID_A)
    r2 = client.post("/api/social/instagram/webhooks/data-deletion", data={"signed_request": good})
    assert r2.status_code == 200
    assert r2.json()["confirmation_code"]
    assert r2.json()["url"].startswith("https://out-clipped.vercel.app/")


# ---------------------------------------------------------------------------
# 6. Reel Discovery, Multi-Page Cursor Pagination & Structured Analytics
# ---------------------------------------------------------------------------
def test_reels_discovery_cursor_pagination_and_separated_analytics(p01a2_env):
    client, fake_db, mp = p01a2_env
    _cfg(mp)
    _connect(fake_db)
    st = _install_meta(mp)
    st["media_pages"] = {
        (IG_A, ""): {
            "data": [_media("m1", "ReelOne", likes=12, comments=3), _media("m_feed", "FeedOne", mpt="FEED")],
            "paging": {"cursors": {"after": "cur2"}, "next": "https://graph.facebook.com/next2"},
        },
        (IG_A, "cur2"): {
            "data": [
                _media("m2", "ReelTwo", likes=20, comments=4),
                _media("m_foreign", "OtherOwner", owner_id=IG_B),
            ],
            "paging": {"cursors": {"after": "cur3"}, "next": "https://graph.facebook.com/next3"},
        },
        (IG_A, "cur3"): {
            "data": [_media("m3", "ReelThree", likes=30, comments=5)],
            "paging": {"cursors": {"after": "cur4"}, "next": "https://graph.facebook.com/next4"},
        },
        (IG_A, "cur4"): {
            "data": [_media("m4", "ReelFour", likes=40, comments=6)],
            "paging": {},
        },
    }
    st["by_id"]["m1"] = _media("m1", "ReelOne", likes=12, comments=3)
    st["by_id"]["m_foreign"] = _media("m_foreign", "OtherOwner", owner_id=IG_B)

    # First call fetches up to max_pages=3 and exposes next_cursor=cur4.
    p1 = client.get("/api/social/instagram/reels?limit=2", headers=_headers())
    assert p1.status_code == 200, p1.text
    b1 = p1.json()
    assert [r["media_id"] for r in b1["reels"]] == ["m1", "m2", "m3"]
    assert b1["has_more"] is True and b1["next_cursor"] == "cur4"

    # Follow-up page using `after=cur4` returns m4 and ends pagination.
    p2 = client.get("/api/social/instagram/reels?limit=2&after=cur4", headers=_headers())
    assert p2.status_code == 200
    assert [r["media_id"] for r in p2.json()["reels"]] == ["m4"]
    assert p2.json()["has_more"] is False and p2.json()["next_cursor"] is None

    # Partial media insights fallback: batch code=100 probes individually; unavailable stays None.
    st["insights"]["m1"] = _err(100, 400, msg="unsupported metric in batch")
    st["insights_per_metric"][("m1", "views")] = (200, {"data": [{"name": "views", "values": [{"value": 1500}]}]})
    st["insights_per_metric"][("m1", "reach")] = (200, {"data": [{"name": "reach", "values": [{"value": 1200}]}]})
    st["insights_per_metric"][("m1", "shares")] = _err(100, 400, msg="unavailable")
    st["insights_per_metric"][("m1", "saved")] = (200, {"data": [{"name": "saved", "values": [{"value": 45}]}]})

    ins = client.get("/api/social/instagram/insights/m1", headers=_headers())
    assert ins.status_code == 200
    ib = ins.json()
    assert ib["available"] is True and ib["partial"] is True
    assert ib["media_fields"] == {"likes": 12, "comments": 3}
    assert ib["media_insights"] == {"views": 1500, "reach": 1200, "shares": None, "saved": 45}

    # Foreign media owner blocked on insights endpoint.
    assert client.get("/api/social/instagram/insights/m_foreign", headers=_headers()).status_code == 403

    # Account-level insights endpoint separates account metrics & keeps unavailable as None.
    st["account_insights"][IG_A] = {
        "data": [
            {"name": "views", "total_value": {"value": 9000}},
            {"name": "reach", "total_value": {"value": 7200}},
        ]
    }
    ai = client.get("/api/social/instagram/account-insights?period=day", headers=_headers())
    assert ai.status_code == 200
    assert ai.json()["account_insights"] == {"views": 9000, "reach": 7200, "follower_count": None}


# ---------------------------------------------------------------------------
# 7. Campaigns, Joins, Submission Ownership, OCV (shares) & YouTube Parity
# ---------------------------------------------------------------------------
def test_campaign_allowed_platforms_and_join_rules(p01a2_env):
    client, fake_db, mp = p01a2_env
    _cfg(mp)
    _seed_admin_and_creator_sessions(fake_db, mp)
    _seed_ig_campaigns(fake_db)
    _connect(fake_db)

    r_legacy = client.post(
        "/api/campaigns",
        headers=_headers(TOKEN_CREATOR),
        json={"title": "Legacy", "description": "Legacy YT campaign", "bounty_pool": 1000, "content_type": "GAMING"},
    )
    assert r_legacy.status_code == 200, r_legacy.text
    assert r_legacy.json().get("allowed_platforms") in (None, ["YOUTUBE_SHORTS"])

    r_both = client.post(
        "/api/campaigns",
        headers=_headers(TOKEN_CREATOR),
        json={
            "title": "Both", "description": "Multi-platform campaign", "bounty_pool": 1000, "content_type": "GAMING",
            "allowed_platforms": ["YOUTUBE_SHORTS", "INSTAGRAM_REELS"],
        },
    )
    assert r_both.status_code == 200, r_both.text
    assert r_both.json()["allowed_platforms"] == ["YOUTUBE_SHORTS", "INSTAGRAM_REELS"]

    assert _join(client, CAMPAIGN_ID).status_code == 400
    assert _join(client, IG_CAMP).status_code == 200
    assert _join(client, IG_ONLY_CAMP, token=TOKEN_B).status_code == 403


def test_reel_submission_ownership_ocv_shares_zero_views_and_snapshots(p01a2_env):
    client, fake_db, mp = p01a2_env
    _cfg(mp)
    _seed_ig_campaigns(fake_db)
    _connect(fake_db)
    st = _install_meta(mp)
    st["media_pages"] = {
        (IG_A, ""): {
            "data": [
                _media("m_new", "NewReel1", likes=3, comments=1),
                _media("m_feed", "FeedPost1", mpt="FEED"),
            ],
            "paging": {"cursors": {"after": "p2"}, "next": "https://graph.facebook.com/p2"},
        },
        (IG_A, "p2"): {
            "data": [_media("m_big", "BigReel1", likes=10, comments=2)],
            "paging": {},
        },
    }
    st["by_id"]["m_foreign"] = _media("m_foreign", "ForeignR1", owner_id=IG_B)
    st["insights"]["m_big"] = _insights(views=5000, reach=4000, shares=500, saved=70)
    _join(client, IG_CAMP)

    def sub(url, cid=IG_CAMP, token=TOKEN_A, **extra):
        return client.post(
            "/api/clips",
            headers=_headers(token),
            json={
                "campaign_id": cid, "platform": "INSTAGRAM_REELS", "clip_url": url,
                "views": 999999, "likes": 999999, **extra,
            },
        )

    # Brand-new 0-view Reel accepted; unavailable insights stored as None (NOT fabricated 0).
    new = sub("https://www.instagram.com/reel/NewReel1/")
    assert new.status_code == 200, new.text
    assert new.json()["views"] == 0 and new.json()["video_id"] == "m_new"
    assert new.json()["yt_meta"]["media_insights"] == {"views": None, "reach": None, "shares": None, "saved": None}

    # Stale media_id hint (code=100) falls through to page 2 scan; OCV INCLUDES shares=500!
    big = sub("https://www.instagram.com/reel/BigReel1/", media_id="m_stale_hint")
    assert big.status_code == 200, big.text
    clip = big.json()
    expected = calculate_ocv_metrics(views=5000, likes=10, comments=2, shares=500)
    without_shares = calculate_ocv_metrics(views=5000, likes=10, comments=2, shares=0)
    assert clip["ocv"] == pytest.approx(expected["total_ocv"])
    assert expected["total_ocv"] != without_shares["total_ocv"]
    assert clip["yt_meta"]["media_insights"] == {"views": 5000, "reach": 4000, "shares": 500, "saved": 70}
    assert len(clip["yt_meta"]["metric_history"]) == 1
    assert clip["yt_meta"]["metric_history"][0]["source"] == "initial_submission"
    assert len(fake_db.tables["clip_metric_snapshots"]) == 2

    # Duplicate, non-Reel, and foreign owner spoofing (even with media_id hint) rejected.
    assert sub("https://www.instagram.com/reel/BigReel1/").status_code == 400
    assert sub("https://www.instagram.com/p/FeedPost1/").status_code == 400
    assert sub("https://www.instagram.com/reel/ForeignR1/", media_id="m_foreign").status_code == 400

    # Legacy YouTube-only campaign rejects Instagram; Instagram-only rejects YouTube.
    legacy = sub("https://www.instagram.com/reel/NewReel1/", cid=CAMPAIGN_ID)
    assert legacy.status_code == 400 and "only youtube shorts" in legacy.json()["detail"].lower()
    _join(client, IG_ONLY_CAMP)
    yt_on_ig = client.post(
        "/api/clips",
        headers=_headers(),
        json={"campaign_id": IG_ONLY_CAMP, "platform": "YOUTUBE_SHORTS", "clip_url": f"https://youtube.com/shorts/{VID_1}"},
    )
    assert yt_on_ig.status_code == 400 and "Instagram Reels" in yt_on_ig.json()["detail"]


def test_reel_submission_respects_campaign_ocv_cap(p01a2_env):
    client, fake_db, mp = p01a2_env
    _cfg(mp)
    _seed_ig_campaigns(fake_db)
    camp = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == IG_CAMP)
    camp["target_ocv"] = camp["ocv_target"] = 50.0
    _connect(fake_db)
    st = _install_meta(mp)
    st["media"] = [_media("m_cap", "CapReel1", likes=500, comments=50)]
    st["insights"]["m_cap"] = _insights(views=100000)
    _join(client, IG_CAMP)
    r = client.post(
        "/api/clips",
        headers=_headers(),
        json={"campaign_id": IG_CAMP, "platform": "INSTAGRAM_REELS", "clip_url": "https://www.instagram.com/reel/CapReel1/"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["ocv"] == 50.0


# ---------------------------------------------------------------------------
# 8. Historical Metric Sync, Rate-Limit Retries & Token Protection
# ---------------------------------------------------------------------------
def test_metric_sync_preserves_snapshots_and_handles_rate_limits_and_retries(p01a2_env):
    _client, fake_db, mp = p01a2_env
    _cfg(mp)
    mp.delenv("YOUTUBE_API_KEY", raising=False)
    _seed_ig_campaigns(fake_db)
    _connect(fake_db)
    st = _install_meta(mp)
    old = (datetime.now(timezone.utc) - timedelta(hours=10)).isoformat()
    fake_db.tables["clips"].append({
        "clip_id": "clip_s1", "campaign_id": IG_CAMP, "editor_id": EDITOR_A_ID,
        "platform": "INSTAGRAM_REELS", "video_id": "ms1", "channel_id": IG_A,
        "clip_url": "https://www.instagram.com/reel/Sync1/", "views": 1000, "likes": 10,
        "comments": 2, "ocv": 20.0, "points": 20.0, "submitted_at": old,
        "last_synced_at": old, "is_deleted": False,
        "yt_meta": {
            "metric_history": [
                {
                    "captured_at": old, "source": "initial_submission",
                    "media_fields": {"likes": 10, "comments": 2},
                    "media_insights": {"views": 1000, "reach": 800, "shares": 5, "saved": 2},
                    "ocv": 20.0,
                }
            ]
        },
    })

    # First sync succeeds and appends a second snapshot (preserving the first!).
    st["media"] = [_media("ms1", "Sync1", likes=50, comments=10)]
    st["insights"]["ms1"] = _insights(views=4000, reach=3000, shares=120, saved=30)
    r1 = asyncio.run(sync_clips_internal(campaign_id=IG_CAMP, manual=True))
    assert r1["synced_clips_count"] == 1
    c = fake_db.tables["clips"][0]
    assert c["views"] == 4000 and c["is_deleted"] is False
    assert len(c["yt_meta"]["metric_history"]) == 2
    assert c["yt_meta"]["metric_history"][0]["source"] == "initial_submission"
    assert c["yt_meta"]["metric_history"][1]["source"] == "manual_sync"
    assert len(fake_db.tables["clip_metric_snapshots"]) == 1

    # Transient insights outage never overwrites verified views with 0.
    c["last_synced_at"] = old
    st["insights"]["ms1"] = {"data": []}
    asyncio.run(sync_clips_internal(campaign_id=IG_CAMP, manual=True))
    assert c["views"] == 4000
    assert len(c["yt_meta"]["metric_history"]) == 3

    # Persistent rate limit leaves clip untouched & not deleted.
    c["last_synced_at"] = old
    st["media"] = []
    st["errors"]["ms1"] = _err(4, 429)
    asyncio.run(sync_clips_internal(campaign_id=IG_CAMP, manual=True))
    assert c["views"] == 4000 and c["is_deleted"] is False

    # Revoked token never deletes clips.
    st["errors"].pop("ms1", None)
    row = next(r for r in fake_db.tables["social_accounts"] if r["account_id"] == IG_A)
    row["token_status"] = "revoked"
    c["last_synced_at"] = old
    r_rev = asyncio.run(sync_clips_internal(campaign_id=IG_CAMP, manual=True))
    assert r_rev["synced_clips_count"] == 0 and c["is_deleted"] is False


def test_graph_get_retries_transient_429_and_succeeds():
    async def _run():
        attempts = {"n": 0}

        async def _fake_get(self, url, params=None, headers=None, **kw):
            attempts["n"] += 1
            req = httpx.Request("GET", url)
            if attempts["n"] == 1:
                return httpx.Response(
                    429,
                    json={"error": {"message": "Rate limit", "code": 4}},
                    headers={"Retry-After": "0"},
                    request=req,
                )
            return httpx.Response(200, json={"id": IG_A}, request=req)

        orig = httpx.AsyncClient.get
        httpx.AsyncClient.get = _fake_get
        try:
            res = await graph_get(IG_A, "EAA_tok", {"fields": "id"}, max_retries=2, retry_base_delay=0.0)
            assert res == {"id": IG_A}
            assert attempts["n"] == 2
        finally:
            httpx.AsyncClient.get = orig

    asyncio.run(_run())
