"""Phase 3: isolated tests for Instagram Login OAuth, Reels, optional insights, campaigns and sync.

All Meta/Instagram HTTP traffic is mocked; no live Meta or Supabase calls are made.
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
    INSTAGRAM_GRAPH_API_BASE,
    INSTAGRAM_GRAPH_LONG_TOKEN_URL,
    INSTAGRAM_GRAPH_REFRESH_TOKEN_URL,
    INSTAGRAM_OAUTH_SHORT_TOKEN_URL,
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

APP_SECRET = "test-instagram-app-secret"
IG_A = "17841400001"
IG_B = "17841400002"
IG_CAMP = "camp_ig_1"
IG_ONLY_CAMP = "camp_ig_only"
SCOPES = ["instagram_business_basic", "instagram_business_manage_insights"]


def _cfg(monkeypatch):
    monkeypatch.delenv("FRONTEND_APP_URL", raising=False)
    monkeypatch.setenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, generate_social_encryption_key())
    monkeypatch.setenv("INSTAGRAM_APP_ID", "test-ig-app-id")
    monkeypatch.setenv("INSTAGRAM_APP_SECRET", APP_SECRET)
    monkeypatch.setenv("INSTAGRAM_REDIRECT_URI", "http://localhost:8000/api/social/instagram/oauth/callback")


def _media(mid, code, mpt="REELS", likes=10, comments=2, username="editora.reels"):
    return {
        "id": mid,
        "shortcode": code,
        "permalink": f"https://www.instagram.com/reel/{code}/",
        "media_product_type": mpt,
        "media_type": "VIDEO",
        "like_count": likes,
        "comments_count": comments,
        "timestamp": "2026-12-20T10:00:00+0000",
        "username": username,
        "thumbnail_url": "https://cdn.example/t.jpg",
        "caption": "My viral reel\nsecond line",
    }


def _insights(views=5000, reach=4000, shares=500, saved=70):
    def e(n, v):
        return {"name": n, "values": [{"value": v}]}
    return {"data": [e("views", views), e("reach", reach), e("shares", shares), e("saved", saved)]}


def _err(code, status=400, sub=None):
    body = {"error": {"message": "mock", "type": "OAuthException", "code": code}}
    if sub is not None:
        body["error"]["error_subcode"] = sub
    return status, body


def _install_ig(monkeypatch, st=None):
    """Install mocked Instagram endpoints. `st` is a mutable dict controlling responses."""
    st = st if st is not None else {}
    st.setdefault("calls", [])
    st.setdefault("me", {"id": IG_A, "user_id": IG_A, "username": "editora.reels", "name": "Editor A Reels",
                         "account_type": "CREATOR", "profile_picture_url": "https://cdn.example/p.jpg",
                         "followers_count": 4200, "media_count": 37})
    st.setdefault("media", [])
    st.setdefault("by_id", {})
    st.setdefault("insights", {})
    st.setdefault("errors", {})
    st.setdefault("refresh", {"access_token": "IGAA_refreshed", "token_type": "bearer", "expires_in": 5184000})

    async def _post(self, url, data=None, **kw):
        st["calls"].append(("POST", url, data))
        req = httpx.Request("POST", url)
        if url == INSTAGRAM_OAUTH_SHORT_TOKEN_URL:
            return httpx.Response(200, json=st.get("short", {
                "access_token": "IGAA_short", "user_id": int(IG_A),
                "permissions": ",".join(SCOPES)}), request=req)
        raise AssertionError(f"Unexpected POST {url}")

    async def _get(self, url, params=None, headers=None, **kw):
        st["calls"].append(("GET", url, params))
        req = httpx.Request("GET", url, params=params)
        if url == INSTAGRAM_GRAPH_LONG_TOKEN_URL:
            return httpx.Response(200, json={"access_token": "IGAA_long", "token_type": "bearer",
                                             "expires_in": 5184000}, request=req)
        if url == INSTAGRAM_GRAPH_REFRESH_TOKEN_URL:
            if "refresh" in st["errors"]:
                s, b = st["errors"]["refresh"]
                return httpx.Response(s, json=b, request=req)
            return httpx.Response(200, json=st["refresh"], request=req)
        if url.startswith(INSTAGRAM_GRAPH_API_BASE + "/"):
            path = url[len(INSTAGRAM_GRAPH_API_BASE) + 1:]
            if path in st["errors"]:
                s, b = st["errors"][path]
                return httpx.Response(s, json=b, request=req)
            if path == "me":
                return httpx.Response(200, json=st["me"], request=req)
            if path == "me/media":
                return httpx.Response(200, json={"data": st["media"]}, request=req)
            if path.endswith("/insights"):
                mid = path.split("/")[0]
                if mid in st["insights"]:
                    return httpx.Response(200, json=st["insights"][mid], request=req)
                return httpx.Response(200, json={"data": []}, request=req)
            if path in st["by_id"]:
                return httpx.Response(200, json=st["by_id"][path], request=req)
            return httpx.Response(*_err(100), request=req) if False else httpx.Response(
                400, json={"error": {"message": "gone", "code": 100}}, request=req)
        raise AssertionError(f"Unexpected GET {url}")

    monkeypatch.setattr(httpx.AsyncClient, "post", _post)
    monkeypatch.setattr(httpx.AsyncClient, "get", _get)
    return st


def _connect(fake_db, user_id=EDITOR_A_ID, account_id=IG_A, handle="editora.reels", now=None, token="IGAA_initial"):
    return connect_social_account(
        user_id=user_id, platform="instagram", account_id=account_id, account_name="Editor Reels",
        account_handle=handle, avatar_url="https://cdn.example/p.jpg", access_token=token,
        expires_in_seconds=5184000, scopes=SCOPES, account_type="CREATOR",
        account_metadata={"ig_user_id": account_id, "app_scoped_id": account_id}, now=now, sb=fake_db,
    )


def _seed_ig_campaigns(fake_db):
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
    return parse_qs(urlparse(r.json()["authorization_url"]).query)["state"][0], r.json()["authorization_url"]


# ---------------------------------------------------------------------------
def test_url_shortcode_extraction():
    assert extract_instagram_shortcode("https://www.instagram.com/reel/Cabc123/") == "Cabc123"
    assert extract_instagram_shortcode("https://instagram.com/reels/Cabc123") == "Cabc123"
    assert extract_instagram_shortcode("https://www.instagram.com/p/Cabc123/") == "Cabc123"
    for bad in ("https://evil.com/reel/Cabc123", "https://www.instagram.com/stories/x/Cabc123",
                "ftp://instagram.com/reel/Cabc123", "https://www.instagram.com/reel/", "", None,
                "https://www.instagram.com.evil.com/reel/Cabc123"):
        assert extract_instagram_shortcode(bad) is None


def test_oauth_start_requires_auth_config_and_ignores_untrusted_origin(p01a2_env):
    client, fake_db, mp = p01a2_env
    assert client.post("/api/social/instagram/oauth/start").status_code == 401

    for k in ("INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET", "INSTAGRAM_REDIRECT_URI"):
        mp.delenv(k, raising=False)
    assert client.post("/api/social/instagram/oauth/start", headers=_headers()).status_code == 503
    assert fake_db.tables.get("social_verifications", []) == []

    _cfg(mp)
    r = client.post("/api/social/instagram/oauth/start",
                    headers={**_headers(), "Origin": "https://evil.example.com"})
    assert r.status_code == 200
    u = urlparse(r.json()["authorization_url"])
    qs = parse_qs(u.query)
    assert u.netloc == "www.instagram.com" and u.path == "/oauth/authorize"
    assert qs["client_id"] == ["test-ig-app-id"]
    assert qs["scope"] == [",".join(SCOPES)]
    assert qs["response_type"] == ["code"]
    sv = fake_db.tables["social_verifications"][0]
    assert sv["verification_code"] == qs["state"][0]
    assert sv["metadata"]["redirect_context"]["frontend_origin"] == "https://out-clipped.vercel.app"
    assert "app_secret" not in r.text and APP_SECRET not in r.text


def test_oauth_callback_connect_replay_personal_conflict_and_denied(p01a2_env):
    client, fake_db, mp = p01a2_env
    _cfg(mp)
    st = _install_ig(mp)

    state, _ = _start_state(client)
    cb = client.get("/api/social/instagram/oauth/callback",
                    params={"code": "AUTHCODE123#_", "state": state}, follow_redirects=False)
    assert cb.status_code == 302
    loc = cb.headers["location"]
    assert loc.startswith("https://out-clipped.vercel.app/app/social-verification?")
    assert "instagram=connected" in loc
    assert "IGAA_long" not in loc and "IGAA_short" not in loc

    short_post = next(c for c in st["calls"] if c[0] == "POST")
    assert short_post[2]["code"] == "AUTHCODE123"  # '#_' suffix stripped
    assert short_post[2]["client_secret"] == APP_SECRET

    row = fake_db.tables["social_accounts"][0]
    assert row["platform"] == "instagram" and row["account_id"] == IG_A
    assert row["auth_method"] == "oauth" and row["account_type"] == "CREATOR"
    assert row["encrypted_refresh_token"] is None
    assert decrypt_social_token(row["encrypted_access_token"]) == "IGAA_long"

    listing = client.get("/api/social/accounts", headers=_headers())
    assert listing.status_code == 200
    assert "IGAA_long" not in listing.text and "encrypted_access_token" not in listing.text
    assert len(listing.json()["by_platform"]["instagram"]) == 1

    # replay rejected
    replay = client.get("/api/social/instagram/oauth/callback",
                        params={"code": "AUTHCODE123", "state": state}, follow_redirects=False)
    assert "instagram=error" in replay.headers["location"]

    # personal account rejected, nothing stored for B
    st["me"] = {**st["me"], "id": IG_B, "user_id": IG_B, "account_type": "PERSONAL"}
    state_b, _ = _start_state(client, TOKEN_B)
    pers = client.get("/api/social/instagram/oauth/callback",
                      params={"code": "c", "state": state_b}, follow_redirects=False)
    assert "instagram=error" in pers.headers["location"] and "Professional" in pers.headers["location"]
    assert len(fake_db.tables["social_accounts"]) == 1

    # cross-user conflict: B tries to connect A's account
    st["me"] = {**st["me"], "id": IG_A, "user_id": IG_A, "account_type": "BUSINESS"}
    state_b2, _ = _start_state(client, TOKEN_B)
    conflict = client.get("/api/social/instagram/oauth/callback",
                          params={"code": "c", "state": state_b2}, follow_redirects=False)
    assert "instagram=error" in conflict.headers["location"] and "already" in conflict.headers["location"]
    assert fake_db.tables["social_accounts"][0]["user_id"] == EDITOR_A_ID

    denied = client.get("/api/social/instagram/oauth/callback",
                        params={"error": "access_denied"}, follow_redirects=False)
    assert "instagram=error" in denied.headers["location"]

    # disconnect wipes tokens but keeps attribution
    d = client.delete(f"/api/social/accounts/{row['id']}", headers=_headers())
    assert d.status_code == 200
    after = fake_db.tables["social_accounts"][0]
    assert after["verified"] is False and after["encrypted_access_token"] is None
    assert after["token_status"] == "revoked" and after["user_id"] == EDITOR_A_ID


def test_proactive_refresh_and_revocation_handling(p01a2_env):
    _client, fake_db, mp = p01a2_env
    _cfg(mp)
    st = _install_ig(mp)
    old = datetime.now(timezone.utc) - timedelta(days=50)
    acc = _connect(fake_db, now=old)

    stats = asyncio.run(proactively_refresh_expiring_instagram_tokens(sb=fake_db))
    assert stats["refreshed"] == 1
    row = next(r for r in fake_db.tables["social_accounts"] if r["id"] == acc["id"])
    assert decrypt_social_token(row["encrypted_access_token"]) == "IGAA_refreshed"
    assert row["token_status"] == "active"

    # make eligible again, then Meta says password changed (190/460) => revoked + wiped
    row["token_refreshed_at"] = old.isoformat()
    row["token_expires_at"] = (datetime.now(timezone.utc) + timedelta(days=10)).isoformat()
    st["errors"]["refresh"] = _err(190, 400, 460)
    stats2 = asyncio.run(proactively_refresh_expiring_instagram_tokens(sb=fake_db))
    assert stats2["failed"] == 1
    assert row["token_status"] == "revoked" and row["encrypted_access_token"] is None


def test_meta_webhooks_require_valid_signature_and_wipe_tokens(p01a2_env):
    client, fake_db, mp = p01a2_env
    _cfg(mp)
    _connect(fake_db)

    forged = _sign({"algorithm": "HMAC-SHA256", "user_id": IG_A}, secret="wrong-secret")
    assert client.post("/api/social/instagram/webhooks/deauthorize", data={"signed_request": forged}).status_code == 400
    assert client.post("/api/social/instagram/webhooks/deauthorize", data={}).status_code == 400
    bad_alg = _sign({"algorithm": "HMAC-SHA1", "user_id": IG_A})
    assert client.post("/api/social/instagram/webhooks/deauthorize", data={"signed_request": bad_alg}).status_code == 400
    assert fake_db.tables["social_accounts"][0]["verified"] is True

    good = _sign({"algorithm": "HMAC-SHA256", "user_id": IG_A})
    r = client.post("/api/social/instagram/webhooks/deauthorize", data={"signed_request": good})
    assert r.status_code == 200 and r.json()["accounts_revoked"] == 1
    row = fake_db.tables["social_accounts"][0]
    assert row["verified"] is False and row["encrypted_access_token"] is None and row["token_status"] == "revoked"

    # data deletion returns Meta's contract
    _connect(fake_db)
    d = client.post("/api/social/instagram/webhooks/data-deletion", data={"signed_request": good})
    assert d.status_code == 200
    body = d.json()
    assert body["confirmation_code"] and body["url"].startswith("https://out-clipped.vercel.app/")

    mp.delenv("INSTAGRAM_APP_SECRET")
    assert client.post("/api/social/instagram/webhooks/deauthorize", data={"signed_request": good}).status_code == 503


def test_reels_picker_and_optional_insights(p01a2_env):
    client, fake_db, mp = p01a2_env
    _cfg(mp)
    acc = _connect(fake_db)
    st = _install_ig(mp)
    st["media"] = [
        _media("m1", "Reel0001"),
        _media("m2", "Feed0001", mpt="FEED"),
        _media("m3", "Stor0001", mpt="STORY"),
        _media("m4", "Reel0002"),
    ]
    st["insights"]["m1"] = _insights()

    r = client.get("/api/social/instagram/reels", headers=_headers())
    assert r.status_code == 200, r.text
    ids = [x["media_id"] for x in r.json()["reels"]]
    assert ids == ["m1", "m4"]
    assert "IGAA_initial" not in r.text

    ok = client.get("/api/social/instagram/insights/m1", headers=_headers())
    assert ok.json()["available"] is True and ok.json()["metrics"]["views"] == 5000
    empty = client.get("/api/social/instagram/insights/m4", headers=_headers())
    assert empty.status_code == 200 and empty.json()["available"] is False

    st["errors"]["m1/insights"] = _err(10, 403)
    forb = client.get("/api/social/instagram/insights/m1", headers=_headers())
    assert forb.status_code == 200 and forb.json()["available"] is False

    # editor without connected account gets graceful unavailable for insights, 404 for reels
    assert client.get("/api/social/instagram/insights/m1", headers=_headers(TOKEN_B)).json()["available"] is False
    assert client.get("/api/social/instagram/reels", headers=_headers(TOKEN_B)).status_code == 404
    assert acc["platform"] == "instagram"


def test_campaign_allowed_platforms_create_update_and_legacy_behaviour(p01a2_env):
    client, fake_db, mp = p01a2_env
    _seed_admin_and_creator_sessions(fake_db, mp)
    h = _headers(TOKEN_CREATOR)
    body = {"title": "IG Camp", "content_type": "GAMING", "description": "d", "bounty_pool": 5000.0}

    plain = client.post("/api/campaigns", headers=h, json=body)
    assert plain.status_code == 200, plain.text
    stored = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == plain.json()["campaign_id"])
    assert "allowed_platforms" not in stored  # untouched => legacy YouTube-only semantics

    both = client.post("/api/campaigns", headers=h,
                       json={**body, "allowed_platforms": ["INSTAGRAM_REELS", "YOUTUBE_SHORTS", "instagram_reels"]})
    assert both.status_code == 200
    assert both.json()["allowed_platforms"] == ["INSTAGRAM_REELS", "YOUTUBE_SHORTS"]

    assert client.post("/api/campaigns", headers=h, json={**body, "allowed_platforms": []}).status_code == 400
    assert client.post("/api/campaigns", headers=h, json={**body, "allowed_platforms": ["TIKTOK"]}).status_code == 400

    cid = both.json()["campaign_id"]
    upd = client.patch(f"/api/campaigns/{cid}", headers=h, json={**body, "allowed_platforms": ["INSTAGRAM_REELS"]})
    assert upd.status_code == 200 and upd.json()["allowed_platforms"] == ["INSTAGRAM_REELS"]
    clone = client.post(f"/api/campaigns/{cid}/clone", headers=h)
    assert clone.status_code == 200 and clone.json()["allowed_platforms"] == ["INSTAGRAM_REELS"]


def test_join_rules_by_allowed_platforms(p01a2_env):
    client, fake_db, mp = p01a2_env
    _cfg(mp)
    _seed_ig_campaigns(fake_db)
    _connect(fake_db)
    fake_db.tables["social_accounts"].append({
        "id": "sa_yt_a", "user_id": EDITOR_A_ID, "platform": "youtube", "account_id": CHAN_A1,
        "account_name": "A YT", "account_handle": "@a", "verified": True})

    # legacy/YouTube-only campaign rejects Instagram join
    r = client.post(f"/api/campaigns/{CAMPAIGN_ID}/join", headers=_headers(),
                    json={"instagram_account": IG_A, "platform": "INSTAGRAM_REELS"})
    assert r.status_code == 400 and "Instagram" in r.json()["detail"]

    # Instagram-only campaign rejects YouTube join
    r = client.post(f"/api/campaigns/{IG_ONLY_CAMP}/join", headers=_headers(), json={"youtube_channel": CHAN_A1})
    assert r.status_code == 400 and "Instagram Reels" in r.json()["detail"]

    # editor B (no IG account) cannot join with A's account
    r = client.post(f"/api/campaigns/{IG_CAMP}/join", headers=_headers(TOKEN_B), json={"instagram_account": IG_A})
    assert r.status_code == 403

    # A joins with handle and with account id; legacy youtube payload still works on mixed campaign
    ok = client.post(f"/api/campaigns/{IG_CAMP}/join", headers=_headers(), json={"instagram_account": "@editora.reels"})
    assert ok.status_code == 200, ok.text
    part = next(p for p in fake_db.tables["participations"]
                if p["campaign_id"] == IG_CAMP and p["editor_id"] == EDITOR_A_ID)
    assert part["yt_channel_id"] == IG_A
    legacy = client.post(f"/api/campaigns/{IG_CAMP}/join", headers=_headers(), json={"youtube_channel": CHAN_A1})
    assert legacy.status_code == 200

    unknown = client.post(f"/api/campaigns/{IG_ONLY_CAMP}/join", headers=_headers(),
                          json={"instagram_account": "not_my_account"})
    assert unknown.status_code == 400


def _join(client, cid, token=TOKEN_A, acct=IG_A):
    r = client.post(f"/api/campaigns/{cid}/join", headers=_headers(token), json={"instagram_account": acct})
    assert r.status_code == 200, r.text


def test_reel_submission_ownership_zero_views_and_ocv_parity(p01a2_env):
    client, fake_db, mp = p01a2_env
    _cfg(mp)
    _seed_ig_campaigns(fake_db)
    _connect(fake_db)
    st = _install_ig(mp)
    st["media"] = [
        _media("m_new", "NewReel1", likes=3, comments=1),      # brand-new, insights empty
        _media("m_big", "BigReel1", likes=10, comments=2),
        _media("m_feed", "FeedPost1", mpt="FEED"),
    ]
    st["by_id"]["m_big"] = _media("m_big", "BigReel1", likes=10, comments=2)
    st["insights"]["m_big"] = _insights(views=5000, shares=500, saved=70, reach=4000)
    _join(client, IG_CAMP)

    def sub(url, cid=IG_CAMP, token=TOKEN_A, **extra):
        return client.post("/api/clips", headers=_headers(token),
                           json={"campaign_id": cid, "platform": "INSTAGRAM_REELS", "clip_url": url,
                                 "views": 999999, "likes": 999999, **extra})

    # brand-new zero-view Reel accepted (insights empty)
    new = sub("https://www.instagram.com/reel/NewReel1/")
    assert new.status_code == 200, new.text
    assert new.json()["views"] == 0 and new.json()["video_id"] == "m_new"
    assert new.json()["platform"] == "INSTAGRAM_REELS"

    # client supplied metrics ignored; OCV uses shares=0 while enrichment is stored separately
    big = sub("https://www.instagram.com/reel/BigReel1/", media_id="m_big")
    assert big.status_code == 200, big.text
    clip = big.json()
    assert clip["views"] == 5000 and clip["likes"] == 10 and clip["comments"] == 2
    expected = calculate_ocv_metrics(views=5000, likes=10, comments=2, shares=0)
    assert clip["ocv"] == pytest.approx(expected["total_ocv"])
    with_shares = calculate_ocv_metrics(views=5000, likes=10, comments=2, shares=500)
    assert with_shares["total_ocv"] != expected["total_ocv"]
    assert clip["yt_meta"]["shares"] == 500 and clip["yt_meta"]["saved"] == 70 and clip["yt_meta"]["reach"] == 4000
    assert clip["channel_id"] == IG_A

    # duplicate, non-Reel, unowned and malformed rejected
    assert sub("https://www.instagram.com/reel/BigReel1/").status_code == 400
    feed = sub("https://www.instagram.com/p/FeedPost1/")
    assert feed.status_code == 400 and "Reels" in feed.json()["detail"]
    foreign = sub("https://www.instagram.com/reel/ForeignR1/")
    assert foreign.status_code == 400 and "could not be verified" in foreign.json()["detail"]
    assert sub("https://www.instagram.com/stories/x/1/").status_code == 400
    assert sub("https://youtube.com/shorts/abc").status_code == 400

    # media_id hint with mismatching shortcode cannot be used to claim another reel
    st["by_id"]["m_big"] = _media("m_big", "BigReel1")
    hint = sub("https://www.instagram.com/reel/ForeignR2/", media_id="m_big")
    assert hint.status_code == 400

    # YouTube-only legacy campaign rejects Instagram submissions; Instagram-only rejects YouTube
    legacy = sub("https://www.instagram.com/reel/NewReel1/", cid=CAMPAIGN_ID)
    assert legacy.status_code == 400 and "only youtube shorts" in legacy.json()["detail"].lower()
    _join(client, IG_ONLY_CAMP)
    yt_on_ig = client.post("/api/clips", headers=_headers(), json={
        "campaign_id": IG_ONLY_CAMP, "platform": "YOUTUBE_SHORTS",
        "clip_url": f"https://youtube.com/shorts/{VID_1}"})
    assert yt_on_ig.status_code == 400 and "Instagram Reels" in yt_on_ig.json()["detail"]

    # editor without a connected account is blocked
    assert sub("https://www.instagram.com/reel/NewReel1/", token=TOKEN_B).status_code in (400, 403)


def test_reel_submission_respects_campaign_ocv_cap(p01a2_env):
    client, fake_db, mp = p01a2_env
    _cfg(mp)
    _seed_ig_campaigns(fake_db)
    camp = next(c for c in fake_db.tables["campaigns"] if c["campaign_id"] == IG_CAMP)
    camp["target_ocv"] = camp["ocv_target"] = 50.0
    _connect(fake_db)
    st = _install_ig(mp)
    st["media"] = [_media("m_cap", "CapReel1", likes=500, comments=50)]
    st["insights"]["m_cap"] = _insights(views=100000)
    _join(client, IG_CAMP)
    r = client.post("/api/clips", headers=_headers(), json={
        "campaign_id": IG_CAMP, "platform": "INSTAGRAM_REELS",
        "clip_url": "https://www.instagram.com/reel/CapReel1/"})
    assert r.status_code == 200, r.text
    assert r.json()["ocv"] == 50.0


def _seed_ig_clip(fake_db, clip_id="clip_ig_1", media_id="m1", views=100, likes=1, comments=0):
    fake_db.tables["clips"].append({
        "clip_id": clip_id, "campaign_id": IG_CAMP, "editor_id": EDITOR_A_ID, "platform": "INSTAGRAM_REELS",
        "clip_url": f"https://www.instagram.com/reel/{media_id}/", "video_id": media_id, "channel_id": IG_A,
        "views": views, "likes": likes, "comments": comments, "ocv": 1.0, "points": 1.0, "is_deleted": False,
        "submitted_at": (datetime.now(timezone.utc) - timedelta(days=3)).isoformat(), "last_synced_at": None,
        "yt_meta": {"shares": 2},
    })


def test_metric_sync_updates_preserves_and_never_deletes_on_token_problems(p01a2_env):
    client, fake_db, mp = p01a2_env
    _cfg(mp)
    mp.setenv("YOUTUBE_API_KEY", "")  # Instagram sync must not depend on the YouTube key
    _seed_ig_campaigns(fake_db)
    _connect(fake_db)
    st = _install_ig(mp)
    _seed_ig_clip(fake_db, "c_ok", "m1")
    _seed_ig_clip(fake_db, "c_lag", "m2", views=777, likes=5, comments=1)
    _seed_ig_clip(fake_db, "c_gone", "m_gone")
    st["media"] = [_media("m1", "Reel0001", likes=40, comments=9), _media("m2", "Reel0002", likes=6, comments=2)]
    st["insights"]["m1"] = _insights(views=9000, shares=123, saved=45, reach=8000)
    # m2: insights empty (propagation lag); m_gone: deleted on Instagram (code 100) with healthy token

    res = asyncio.run(sync_clips_internal())
    assert res["status"] in ("success", "partial"), res
    by = {c["clip_id"]: c for c in fake_db.tables["clips"]}

    assert by["c_ok"]["views"] == 9000 and by["c_ok"]["likes"] == 40 and by["c_ok"]["comments"] == 9
    exp = calculate_ocv_metrics(views=9000, likes=40, comments=9, shares=0)["total_ocv"]
    assert by["c_ok"]["ocv"] == pytest.approx(exp)
    assert by["c_ok"]["yt_meta"]["shares"] == 123 and by["c_ok"]["yt_meta"]["reach"] == 8000

    assert by["c_lag"]["views"] == 777           # never overwritten by empty insights
    assert by["c_lag"]["likes"] == 6 and by["c_lag"]["comments"] == 2

    assert by["c_gone"]["is_deleted"] is True and by["c_gone"]["ocv"] == 0.0

    # Token expired => nothing is zeroed or deleted
    fake_db.tables["social_accounts"][0]["token_expires_at"] = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
    for cl in fake_db.tables["clips"]:
        cl["last_synced_at"] = None
    before = {k: (v["views"], v["ocv"], v["is_deleted"]) for k, v in by.items() if k != "c_gone"}
    res2 = asyncio.run(sync_clips_internal())
    after = {c["clip_id"]: (c["views"], c["ocv"], c["is_deleted"]) for c in fake_db.tables["clips"] if c["clip_id"] != "c_gone"}
    assert after == before
    assert res2["status"] == "error" and res2["failed_batches"] >= 1

    # Without any Instagram clips and without a YouTube key the original skip behaviour is preserved
    fake_db.tables["clips"].clear()
    res3 = asyncio.run(sync_clips_internal())
    assert res3["status"] == "skipped" and "not changed" in res3["message"]


def test_sync_survives_rate_limit_without_touching_metrics(p01a2_env):
    _client, fake_db, mp = p01a2_env
    _cfg(mp)
    _seed_ig_campaigns(fake_db)
    _connect(fake_db)
    st = _install_ig(mp)
    _seed_ig_clip(fake_db, "c_rl", "m1", views=321)
    st["errors"]["me/media"] = _err(4, 429)
    st["errors"]["m1"] = _err(4, 429)
    res = asyncio.run(sync_clips_internal())
    clip = fake_db.tables["clips"][0]
    assert clip["views"] == 321 and clip["is_deleted"] is False
    assert res["status"] == "error" and res["failed_clips"] == 1
