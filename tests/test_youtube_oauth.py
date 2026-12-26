"""Phase 2: Isolated unit & integration tests for Google OAuth 2.0 YouTube integration.

Covers:
- OAuth start (PKCE S256, offline refresh token request, fail-closed config, open-redirect prevention).
- OAuth callback (state consumption, replay protection, allowlist check, token encryption,
  channels?mine=true resolution, no-channel error, cross-user ownership conflict, in-place bio->OAuth upgrade).
- Transparent Google token refresh on expired access tokens + invalid_grant revocation wipe.
- Best-effort Google revocation on disconnect.
- Channel video picker (never silently excludes videos > 180s; annotates duration & short candidate hint).
- Optional YouTube Analytics enrichment (available metrics + graceful degradation when unavailable/bio-only).
- Legacy bio-code verification fallback preservation.

All external Google/YouTube HTTP requests are mocked; zero live API or DB calls.
"""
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

from services.social_accounts import connect_social_account  # noqa: E402
from services.social_token_crypto import (  # noqa: E402
    SOCIAL_TOKEN_ENCRYPTION_KEY_ENV,
    decrypt_social_token,
    generate_social_encryption_key,
)
from services.youtube_oauth import (  # noqa: E402
    GOOGLE_OAUTH_REVOKE_URL,
    GOOGLE_OAUTH_TOKEN_URL,
    YOUTUBE_ANALYTICS_READONLY_SCOPE,
    YOUTUBE_ANALYTICS_REPORTS_URL,
    YOUTUBE_CHANNELS_API_URL,
    YOUTUBE_PLAYLIST_ITEMS_API_URL,
    YOUTUBE_READONLY_SCOPE,
    YOUTUBE_VIDEOS_API_URL,
)
from tests.test_p01a2_channel_verification import (  # noqa: E402
    CAMPAIGN_ID,
    CHAN_A1,
    CHAN_B1,
    EDITOR_A_ID,
    EDITOR_B_ID,
    TOKEN_A,
    TOKEN_B,
    VID_1,
    _headers,
    p01a2_env,
)


def _configure_google_oauth_env(monkeypatch):
    monkeypatch.delenv("FRONTEND_APP_URL", raising=False)
    monkeypatch.setenv(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV, generate_social_encryption_key())
    monkeypatch.setenv("GOOGLE_OAUTH_CLIENT_ID", "test-google-client-id.apps.googleusercontent.com")
    monkeypatch.setenv("GOOGLE_OAUTH_CLIENT_SECRET", "test-google-client-secret")
    monkeypatch.setenv("GOOGLE_OAUTH_REDIRECT_URI", "https://api.example.test/api/social/youtube/oauth/callback")


def _install_google_mocks(
    monkeypatch,
    *,
    token_response: dict = None,
    token_status: int = 200,
    channel_items: list = None,
    playlist_items: list = None,
    video_items: list = None,
    analytics_payload: dict = None,
    analytics_status: int = 200,
    calls_log: list = None,
):
    calls = calls_log if calls_log is not None else []

    async def _fake_post(self, url, data=None, params=None, headers=None, **kwargs):
        calls.append(("POST", url, data, params))
        req = httpx.Request("POST", url)
        if url == GOOGLE_OAUTH_TOKEN_URL:
            body = token_response if token_response is not None else {
                "access_token": "ya29.mock_google_access_token",
                "refresh_token": "1//mock_google_refresh_token",
                "expires_in": 3600,
                "scope": f"{YOUTUBE_READONLY_SCOPE} {YOUTUBE_ANALYTICS_READONLY_SCOPE}",
                "token_type": "Bearer",
            }
            return httpx.Response(token_status, json=body, request=req)
        if url == GOOGLE_OAUTH_REVOKE_URL:
            return httpx.Response(200, json={}, request=req)
        raise AssertionError(f"Unexpected POST to {url}")

    async def _fake_get(self, url, params=None, headers=None, **kwargs):
        calls.append(("GET", url, params, headers))
        req = httpx.Request("GET", url, params=params)
        if url == YOUTUBE_CHANNELS_API_URL:
            items = channel_items if channel_items is not None else [
                {
                    "id": CHAN_A1,
                    "snippet": {
                        "title": "Editor A Studio",
                        "customUrl": "@editorastudio",
                        "thumbnails": {"medium": {"url": "https://yt.example/a.jpg"}},
                    },
                    "contentDetails": {"relatedPlaylists": {"uploads": "UU_EDITOR_A_UPLOADS"}},
                    "statistics": {"subscriberCount": "12500", "videoCount": "42"},
                }
            ]
            return httpx.Response(200, json={"items": items}, request=req)
        if url == YOUTUBE_PLAYLIST_ITEMS_API_URL:
            items = playlist_items if playlist_items is not None else [
                {"contentDetails": {"videoId": "ShortVid001"}},
                {"contentDetails": {"videoId": "LongVid0002"}},
                {"contentDetails": {"videoId": "PrivVid0003"}},
                {"contentDetails": {"videoId": "LiveVid0004"}},
            ]
            return httpx.Response(200, json={"items": items}, request=req)
        if url == YOUTUBE_VIDEOS_API_URL:
            items = video_items if video_items is not None else [
                {
                    "id": "ShortVid001",
                    "snippet": {
                        "title": "60s Viral Clip",
                        "channelId": CHAN_A1,
                        "channelTitle": "Editor A Studio",
                        "publishedAt": "2026-12-20T10:00:00Z",
                        "liveBroadcastContent": "none",
                        "thumbnails": {"medium": {"url": "https://yt.example/v1.jpg"}},
                    },
                    "contentDetails": {"duration": "PT55S"},
                    "statistics": {"viewCount": "5400", "likeCount": "310", "commentCount": "22"},
                    "status": {"privacyStatus": "public", "uploadStatus": "processed"},
                },
                {
                    "id": "LongVid0002",
                    "snippet": {
                        "title": "4m Breakdown Video",
                        "channelId": CHAN_A1,
                        "channelTitle": "Editor A Studio",
                        "publishedAt": "2026-12-19T10:00:00Z",
                        "liveBroadcastContent": "none",
                        "thumbnails": {"medium": {"url": "https://yt.example/v2.jpg"}},
                    },
                    "contentDetails": {"duration": "PT4M10S"},
                    "statistics": {"viewCount": "12000", "likeCount": "600", "commentCount": "40"},
                    "status": {"privacyStatus": "public", "uploadStatus": "processed"},
                },
                {
                    "id": "PrivVid0003",
                    "snippet": {
                        "title": "Private Draft",
                        "channelId": CHAN_A1,
                        "channelTitle": "Editor A Studio",
                        "publishedAt": "2026-12-18T10:00:00Z",
                        "liveBroadcastContent": "none",
                    },
                    "contentDetails": {"duration": "PT30S"},
                    "statistics": {"viewCount": "0"},
                    "status": {"privacyStatus": "private", "uploadStatus": "processed"},
                },
                {
                    "id": "LiveVid0004",
                    "snippet": {
                        "title": "Active Stream",
                        "channelId": CHAN_A1,
                        "channelTitle": "Editor A Studio",
                        "publishedAt": "2026-12-24T01:00:00Z",
                        "liveBroadcastContent": "live",
                    },
                    "contentDetails": {"duration": "PT0S"},
                    "statistics": {"viewCount": "99"},
                    "status": {"privacyStatus": "public", "uploadStatus": "processed"},
                },
            ]
            return httpx.Response(200, json={"items": items}, request=req)
        if url == YOUTUBE_ANALYTICS_REPORTS_URL:
            body = analytics_payload if analytics_payload is not None else {
                "columnHeaders": [
                    {"name": "views"},
                    {"name": "estimatedMinutesWatched"},
                    {"name": "averageViewDuration"},
                    {"name": "averageViewPercentage"},
                    {"name": "likes"},
                    {"name": "comments"},
                    {"name": "shares"},
                ],
                "rows": [[5400, 380.5, 42.3, 76.91, 310, 22, 48]],
            }
            return httpx.Response(analytics_status, json=body, request=req)
        raise AssertionError(f"Unexpected GET to {url}")

    monkeypatch.setattr(httpx.AsyncClient, "post", _fake_post)
    monkeypatch.setattr(httpx.AsyncClient, "get", _fake_get)
    return calls


# ---------------------------------------------------------------------------
# 1. OAuth Start & Fail-Closed Configuration
# ---------------------------------------------------------------------------
def test_youtube_oauth_start_requires_auth_and_config(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env

    # Unauthenticated request rejected (401)
    assert client.post("/api/social/youtube/oauth/start").status_code == 401

    # Missing Google OAuth env vars fails closed (503) without creating verification state
    monkeypatch.delenv("GOOGLE_OAUTH_CLIENT_ID", raising=False)
    monkeypatch.delenv("GOOGLE_OAUTH_CLIENT_SECRET", raising=False)
    monkeypatch.delenv("GOOGLE_OAUTH_REDIRECT_URI", raising=False)
    resp_unconf = client.post("/api/social/youtube/oauth/start", headers=_headers(TOKEN_A))
    assert resp_unconf.status_code == 503
    assert fake_db.tables.get("social_verifications", []) == []

    # Configured start produces valid PKCE S256 URL & ignores untrusted Origin header
    _configure_google_oauth_env(monkeypatch)
    resp_ok = client.post(
        "/api/social/youtube/oauth/start",
        headers={**_headers(TOKEN_A), "Origin": "https://evil-phishing.example.com"},
    )
    assert resp_ok.status_code == 200, resp_ok.text
    auth_url = resp_ok.json()["authorization_url"]
    parsed = urlparse(auth_url)
    qs = parse_qs(parsed.query)

    assert parsed.netloc == "accounts.google.com"
    assert qs["client_id"] == ["test-google-client-id.apps.googleusercontent.com"]
    assert qs["redirect_uri"] == ["https://api.example.test/api/social/youtube/oauth/callback"]
    assert qs["access_type"] == ["offline"]
    assert qs["code_challenge_method"] == ["S256"]
    assert YOUTUBE_READONLY_SCOPE in qs["scope"][0]
    assert YOUTUBE_ANALYTICS_READONLY_SCOPE in qs["scope"][0]

    sv_rows = fake_db.tables["social_verifications"]
    assert len(sv_rows) == 1
    assert sv_rows[0]["verification_code"] == qs["state"][0]
    assert sv_rows[0]["metadata"]["redirect_context"]["frontend_origin"] == "https://out-clipped.vercel.app"


# ---------------------------------------------------------------------------
# 2. Full OAuth Callback, Bio->OAuth Upgrade, Replay & Cross-User Conflict
# ---------------------------------------------------------------------------
def test_youtube_oauth_callback_connects_upgrades_and_blocks_replay_and_hijack(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _configure_google_oauth_env(monkeypatch)
    calls = _install_google_mocks(monkeypatch)

    # Seed an existing legacy bio-verified YouTube row for Editor A to test seamless in-place upgrade
    fake_db.tables["social_accounts"].append({
        "id": "sa_legacy_bio_a1",
        "user_id": EDITOR_A_ID,
        "platform": "youtube",
        "account_id": CHAN_A1,
        "account_name": "Old Bio Name",
        "account_handle": "@oldbio",
        "verified": True,
        "auth_method": "bio_code",
        "token_status": "none",
    })

    start_resp = client.post("/api/social/youtube/oauth/start", headers=_headers(TOKEN_A))
    assert start_resp.status_code == 200
    state = parse_qs(urlparse(start_resp.json()["authorization_url"]).query)["state"][0]

    # Google redirects browser to backend callback WITHOUT Authorization header or session cookie
    cb_resp = client.get(
        "/api/social/youtube/oauth/callback",
        params={"code": "google_auth_code_123", "state": state},
        follow_redirects=False,
    )
    assert cb_resp.status_code == 302
    loc = cb_resp.headers["location"]
    assert loc.startswith("https://out-clipped.vercel.app/app/social-verification?")
    assert "youtube=connected" in loc
    assert "ya29.mock_google_access_token" not in loc
    assert "1//mock_google_refresh_token" not in loc

    # Verify token exchange sent PKCE code_verifier
    token_post = next(c for c in calls if c[0] == "POST" and c[1] == GOOGLE_OAUTH_TOKEN_URL)
    assert token_post[2].get("code_verifier")

    # Verify legacy row was upgraded in place (same row id, encrypted tokens, auth_method='oauth')
    sa_rows = fake_db.tables["social_accounts"]
    assert len(sa_rows) == 1
    assert sa_rows[0]["id"] == "sa_legacy_bio_a1"
    assert sa_rows[0]["auth_method"] == "oauth"
    assert sa_rows[0]["token_status"] == "active"
    assert decrypt_social_token(sa_rows[0]["encrypted_access_token"]) == "ya29.mock_google_access_token"
    assert decrypt_social_token(sa_rows[0]["encrypted_refresh_token"]) == "1//mock_google_refresh_token"
    assert sa_rows[0]["account_metadata"]["uploads_playlist_id"] == "UU_EDITOR_A_UPLOADS"

    # Replaying the exact same state fails cleanly with error redirect
    replay_resp = client.get(
        "/api/social/youtube/oauth/callback",
        params={"code": "google_auth_code_123", "state": state},
        follow_redirects=False,
    )
    assert replay_resp.status_code == 302
    assert "youtube=error" in replay_resp.headers["location"]

    # Editor B attempting to connect the same YouTube channel CHAN_A1 is blocked (cross-user ownership conflict)
    start_b = client.post("/api/social/youtube/oauth/start", headers=_headers(TOKEN_B))
    state_b = parse_qs(urlparse(start_b.json()["authorization_url"]).query)["state"][0]
    hijack_resp = client.get(
        "/api/social/youtube/oauth/callback",
        params={"code": "google_auth_code_b", "state": state_b},
        follow_redirects=False,
    )
    assert hijack_resp.status_code == 302
    assert "youtube=error" in hijack_resp.headers["location"]
    assert "already+connected" in hijack_resp.headers["location"] or "already%20connected" in hijack_resp.headers["location"]
    # Editor A still owns the channel
    assert fake_db.tables["social_accounts"][0]["user_id"] == EDITOR_A_ID


def test_youtube_oauth_callback_handles_access_denied_and_no_channel(p01a2_env):
    client, _fake_db, monkeypatch = p01a2_env
    _configure_google_oauth_env(monkeypatch)
    _install_google_mocks(monkeypatch, channel_items=[])

    # User cancelled on Google consent screen
    denied = client.get(
        "/api/social/youtube/oauth/callback",
        params={"error": "access_denied"},
        follow_redirects=False,
    )
    assert denied.status_code == 302
    assert "youtube=error" in denied.headers["location"]

    # Google account has no YouTube channel
    start_resp = client.post("/api/social/youtube/oauth/start", headers=_headers(TOKEN_A))
    state = parse_qs(urlparse(start_resp.json()["authorization_url"]).query)["state"][0]
    no_ch = client.get(
        "/api/social/youtube/oauth/callback",
        params={"code": "code_no_channel", "state": state},
        follow_redirects=False,
    )
    assert no_ch.status_code == 302
    assert "youtube=error" in no_ch.headers["location"]
    assert "No+YouTube+channel" in no_ch.headers["location"] or "No%20YouTube%20channel" in no_ch.headers["location"]


# ---------------------------------------------------------------------------
# 3. Video Picker (Non-Excluding), Auto-Refresh, Revocation & Optional Analytics
# ---------------------------------------------------------------------------
def test_youtube_video_picker_auto_refresh_and_optional_analytics(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _configure_google_oauth_env(monkeypatch)

    # Seed Editor A with an EXPIRED Google access token + valid refresh token
    expired_at = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
    connected = connect_social_account(
        user_id=EDITOR_A_ID,
        platform="youtube",
        account_id=CHAN_A1,
        account_name="Editor A Studio",
        account_handle="@editorastudio",
        access_token="ya29.expired_old_token",
        refresh_token="1//valid_refresh_token",
        token_expires_at=expired_at,
        scopes=[YOUTUBE_READONLY_SCOPE, YOUTUBE_ANALYTICS_READONLY_SCOPE],
        account_metadata={"uploads_playlist_id": "UU_EDITOR_A_UPLOADS"},
        sb=fake_db,
    )

    calls = _install_google_mocks(
        monkeypatch,
        token_response={
            "access_token": "ya29.fresh_refreshed_token",
            "expires_in": 3600,
            "scope": f"{YOUTUBE_READONLY_SCOPE} {YOUTUBE_ANALYTICS_READONLY_SCOPE}",
        },
    )

    # 1. GET /api/social/youtube/videos transparently refreshes expired access token AND returns both <=180s and >180s public videos
    vids_resp = client.get("/api/social/youtube/videos", headers=_headers(TOKEN_A))
    assert vids_resp.status_code == 200, vids_resp.text
    vids_body = vids_resp.json()

    # Confirm refresh POST happened with grant_type=refresh_token
    refresh_posts = [c for c in calls if c[0] == "POST" and c[1] == GOOGLE_OAUTH_TOKEN_URL]
    assert len(refresh_posts) == 1
    assert refresh_posts[0][2]["grant_type"] == "refresh_token"
    assert refresh_posts[0][2]["refresh_token"] == "1//valid_refresh_token"

    # Confirm newly refreshed token was encrypted & persisted
    row = next(r for r in fake_db.tables["social_accounts"] if r["id"] == connected["id"])
    assert decrypt_social_token(row["encrypted_access_token"]) == "ya29.fresh_refreshed_token"

    # Confirm private & live videos excluded, while BOTH ShortVid001 (55s) and LongVid0002 (4m10s) are included (never silently dropped!)
    returned_ids = [v["video_id"] for v in vids_body["videos"]]
    assert returned_ids == ["ShortVid001", "LongVid0002"]
    by_id = {v["video_id"]: v for v in vids_body["videos"]}
    assert by_id["ShortVid001"]["is_short_candidate"] is True
    assert by_id["ShortVid001"]["url"] == "https://youtube.com/shorts/ShortVid001"
    assert by_id["LongVid0002"]["is_short_candidate"] is False
    assert by_id["LongVid0002"]["duration_seconds"] == 250.0
    assert by_id["LongVid0002"]["url"] == "https://www.youtube.com/watch?v=LongVid0002"

    # 2. Optional YouTube Analytics enrichment returns parsed report when available
    an_resp = client.get("/api/social/youtube/analytics/ShortVid001", headers=_headers(TOKEN_A))
    assert an_resp.status_code == 200, an_resp.text
    an_body = an_resp.json()
    assert an_body["available"] is True
    assert an_body["metrics"]["average_view_percentage"] == 76.91
    assert an_body["metrics"]["shares"] == 48

    # 3. Optional Analytics degrades gracefully (200 available=False) when YouTube returns 403 or empty rows
    _install_google_mocks(monkeypatch, analytics_payload={"error": {"code": 403}}, analytics_status=403)
    an_403 = client.get("/api/social/youtube/analytics/ShortVid001", headers=_headers(TOKEN_A))
    assert an_403.status_code == 200
    assert an_403.json()["available"] is False
    assert an_403.json()["metrics"] is None

    # 4. Disconnect performs best-effort Google revoke and wipes stored encrypted tokens
    revoke_calls = _install_google_mocks(monkeypatch)
    del_resp = client.delete(f"/api/social/accounts/{connected['id']}", headers=_headers(TOKEN_A))
    assert del_resp.status_code == 200
    assert any(c[0] == "POST" and c[1] == GOOGLE_OAUTH_REVOKE_URL for c in revoke_calls)
    row_after = next(r for r in fake_db.tables["social_accounts"] if r["id"] == connected["id"])
    assert row_after["verified"] is False
    assert row_after["encrypted_access_token"] is None
    assert row_after["encrypted_refresh_token"] is None
    assert row_after["token_status"] == "revoked"


def test_google_invalid_grant_wipes_tokens_and_bio_only_analytics_degrades_gracefully(p01a2_env):
    client, fake_db, monkeypatch = p01a2_env
    _configure_google_oauth_env(monkeypatch)

    # A. Expired OAuth token whose refresh returns invalid_grant -> wipes tokens & returns 401
    expired_at = (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat()
    connected = connect_social_account(
        user_id=EDITOR_A_ID,
        platform="youtube",
        account_id=CHAN_A1,
        account_name="Revoked Channel",
        account_handle="@revoked",
        access_token="ya29.dead",
        refresh_token="1//revoked_grant",
        token_expires_at=expired_at,
        sb=fake_db,
    )
    _install_google_mocks(
        monkeypatch,
        token_status=400,
        token_response={"error": "invalid_grant", "error_description": "Token has been expired or revoked."},
    )

    resp = client.get("/api/social/youtube/videos", headers=_headers(TOKEN_A))
    assert resp.status_code == 401
    row = next(r for r in fake_db.tables["social_accounts"] if r["id"] == connected["id"])
    assert row["token_status"] == "revoked"
    assert row["encrypted_access_token"] is None
    assert row["encrypted_refresh_token"] is None

    # B. Legacy bio-verified channel (Editor B) gets graceful available=False from optional analytics endpoint
    fake_db.tables["social_accounts"].append({
        "id": "sa_bio_only_b1",
        "user_id": EDITOR_B_ID,
        "platform": "youtube",
        "account_id": CHAN_B1,
        "account_name": "Bio Only Channel",
        "account_handle": "@bioonly",
        "verified": True,
        "auth_method": "bio_code",
        "token_status": "none",
    })
    bio_an = client.get(f"/api/social/youtube/analytics/{VID_1}", headers=_headers(TOKEN_B))
    assert bio_an.status_code == 200
    assert bio_an.json()["available"] is False
    assert bio_an.json()["reason"] == "oauth_unavailable"
