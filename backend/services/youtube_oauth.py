# backend/services/youtube_oauth.py
"""Phase 2: Google OAuth 2.0, YouTube Channel/Video Retrieval & Optional YouTube Analytics.

Built on top of Phase 1 shared infrastructure:
- `services.social_token_crypto` (Fernet encryption, RedactedSecret, fail-closed config)
- `services.social_token_lifecycle` (Google refresh eligibility & error classification)
- `services.social_accounts` (1-to-1 ownership, encrypted storage, single-use CSRF state + PKCE)

Design guarantees:
- Strictly backend-only OAuth token exchange and refresh (never exposes tokens or client secret).
- Preserves existing bio-verified YouTube channels and upgrades them cleanly in place on OAuth connect.
- Video picker never silently excludes potentially eligible videos based on a hardcoded duration cap.
- YouTube Analytics API is strictly optional enrichment and never blocks submissions, OCV, or public sync.
"""
import base64
import hashlib
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlencode

import httpx
from fastapi import HTTPException

import deps
from deps import add_notification, check_email_allowed, logger
from services.social_accounts import (
    _extract_rows,
    _get_db,
    connect_social_account,
    consume_oauth_state_record,
    create_oauth_state_record,
    get_social_account_credentials,
    refresh_social_account_with_handler,
)
from services.social_token_crypto import (
    RedactedSecret,
    is_token_encryption_configured,
)
from services.social_token_lifecycle import (
    AuthMethod,
    DecryptedTokenBundle,
    ProviderTokenRefreshError,
    RefreshedTokenPayload,
    TokenStatus,
    evaluate_refresh_eligibility,
)
from services.youtube_submission import _parse_iso8601_duration_seconds

GOOGLE_OAUTH_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_OAUTH_REVOKE_URL = "https://oauth2.googleapis.com/revoke"
YOUTUBE_CHANNELS_API_URL = "https://www.googleapis.com/youtube/v3/channels"
YOUTUBE_PLAYLIST_ITEMS_API_URL = "https://www.googleapis.com/youtube/v3/playlistItems"
YOUTUBE_VIDEOS_API_URL = "https://www.googleapis.com/youtube/v3/videos"
YOUTUBE_ANALYTICS_REPORTS_URL = "https://youtubeanalytics.googleapis.com/v2/reports"

YOUTUBE_READONLY_SCOPE = "https://www.googleapis.com/auth/youtube.readonly"
YOUTUBE_ANALYTICS_READONLY_SCOPE = "https://www.googleapis.com/auth/yt-analytics.readonly"
GOOGLE_YOUTUBE_OAUTH_SCOPES: Tuple[str, ...] = (
    YOUTUBE_READONLY_SCOPE,
    YOUTUBE_ANALYTICS_READONLY_SCOPE,
)

# Informational hint threshold (YouTube Shorts expanded to up to 3 minutes on Oct 15, 2024).
# Used ONLY for display labeling in the video picker; videos are NOT silently hidden.
YOUTUBE_SHORT_HINT_MAX_SECONDS = 180.0


def get_google_oauth_config() -> Dict[str, str]:
    """Read and validate Google OAuth 2.0 credentials from backend environment variables."""
    client_id = (os.environ.get("GOOGLE_OAUTH_CLIENT_ID") or "").strip()
    client_secret = (os.environ.get("GOOGLE_OAUTH_CLIENT_SECRET") or "").strip()
    redirect_uri = (os.environ.get("GOOGLE_OAUTH_REDIRECT_URI") or "").strip()

    if not client_id or not client_secret or not redirect_uri:
        logger.error("Google OAuth rejected: GOOGLE_OAUTH_CLIENT_ID / SECRET / REDIRECT_URI not configured.")
        raise HTTPException(
            status_code=503,
            detail="YouTube OAuth connection is not configured on the server yet. You can use manual bio verification in the meantime.",
        )
    if not is_token_encryption_configured():
        logger.error("Google OAuth rejected: SOCIAL_TOKEN_ENCRYPTION_KEY is missing or invalid.")
        raise HTTPException(
            status_code=503,
            detail="Social token encryption is not configured on the server.",
        )

    return {
        "client_id": client_id,
        "client_secret": client_secret,
        "redirect_uri": redirect_uri,
    }


def is_google_oauth_configured() -> bool:
    try:
        get_google_oauth_config()
        return True
    except HTTPException:
        return False


def generate_pkce_pair() -> Tuple[str, str]:
    """Generate a RFC 7636 PKCE (code_verifier, S256 code_challenge) pair."""
    verifier = secrets.token_urlsafe(64)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return verifier, challenge


def _format_duration_label(seconds: Optional[float]) -> Optional[str]:
    if seconds is None or seconds < 0:
        return None
    total = int(round(seconds))
    hrs, rem = divmod(total, 3600)
    mins, secs = divmod(rem, 60)
    if hrs > 0:
        return f"{hrs}:{mins:02d}:{secs:02d}"
    return f"{mins}:{secs:02d}"


def start_youtube_oauth_flow(
    *,
    user_id: str,
    frontend_origin: Optional[str] = None,
    return_path: str = "/app/social-verification",
    sb: Any = None,
) -> Dict[str, Any]:
    """Create a single-use CSRF state + PKCE verifier and return Google's OAuth 2.0 consent URL."""
    cfg = get_google_oauth_config()
    code_verifier, code_challenge = generate_pkce_pair()

    safe_return_path = return_path if (isinstance(return_path, str) and return_path.startswith("/")) else "/app/social-verification"
    state_rec = create_oauth_state_record(
        user_id=user_id,
        platform="youtube",
        code_verifier=code_verifier,
        redirect_context={
            "frontend_origin": (frontend_origin or "").strip(),
            "return_path": safe_return_path,
        },
        sb=sb,
    )

    params = {
        "client_id": cfg["client_id"],
        "redirect_uri": cfg["redirect_uri"],
        "response_type": "code",
        "scope": " ".join(GOOGLE_YOUTUBE_OAUTH_SCOPES),
        "access_type": "offline",
        "prompt": "consent select_account",
        "include_granted_scopes": "true",
        "state": state_rec["state"],
        "code_challenge": code_challenge,
        "code_challenge_method": "S256",
    }
    return {
        "authorization_url": f"{GOOGLE_OAUTH_AUTHORIZE_URL}?{urlencode(params)}",
        "expires_at": state_rec["expires_at"],
    }


async def exchange_google_oauth_code(
    *,
    code: str,
    code_verifier: Optional[RedactedSecret] = None,
) -> Dict[str, Any]:
    """Exchange an authorization code for Google OAuth 2.0 access & refresh tokens on the backend."""
    cfg = get_google_oauth_config()
    form_data = {
        "client_id": cfg["client_id"],
        "client_secret": cfg["client_secret"],
        "redirect_uri": cfg["redirect_uri"],
        "grant_type": "authorization_code",
        "code": code.strip(),
    }
    if code_verifier is not None:
        form_data["code_verifier"] = code_verifier.get_secret_value()

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(GOOGLE_OAUTH_TOKEN_URL, data=form_data)
    except httpx.TimeoutException:
        logger.warning("Google OAuth token exchange timed out.")
        raise HTTPException(status_code=502, detail="Google authorization timed out. Please try again.")
    except Exception as exc:
        logger.warning(f"Google OAuth token exchange network error: {type(exc).__name__}")
        raise HTTPException(status_code=502, detail="Could not reach Google to complete authorization.")

    try:
        payload = resp.json()
    except Exception:
        payload = {}

    if resp.status_code != 200 or not isinstance(payload, dict) or not payload.get("access_token"):
        err_code = str(payload.get("error") or f"http_{resp.status_code}") if isinstance(payload, dict) else f"http_{resp.status_code}"
        logger.warning(f"Google OAuth token exchange rejected: error={err_code}")
        raise HTTPException(
            status_code=400,
            detail="Google authorization code was rejected or expired. Please try connecting again.",
        )

    raw_scope = str(payload.get("scope") or "").strip()
    scopes = [s for s in raw_scope.split() if s] if raw_scope else list(GOOGLE_YOUTUBE_OAUTH_SCOPES)
    expires_in = payload.get("expires_in")
    try:
        expires_in_int = int(expires_in) if expires_in is not None else 3600
    except (TypeError, ValueError):
        expires_in_int = 3600

    return {
        "access_token": str(payload["access_token"]),
        "refresh_token": str(payload["refresh_token"]) if payload.get("refresh_token") else None,
        "expires_in_seconds": max(60, expires_in_int),
        "scopes": scopes,
    }


async def fetch_authenticated_youtube_channel(access_token: str) -> Dict[str, Any]:
    """Fetch the YouTube channel owned by the OAuth-authenticated Google account (`mine=true`)."""
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(
                YOUTUBE_CHANNELS_API_URL,
                params={"part": "snippet,contentDetails,statistics", "mine": "true"},
                headers={"Authorization": f"Bearer {access_token}"},
            )
    except httpx.TimeoutException:
        logger.warning("YouTube channels?mine=true timed out during OAuth callback.")
        raise HTTPException(status_code=502, detail="YouTube timed out while loading your channel. Please try again.")
    except Exception as exc:
        logger.warning(f"YouTube channels?mine=true network error: {type(exc).__name__}")
        raise HTTPException(status_code=502, detail="Failed to retrieve your YouTube channel from Google.")

    if resp.status_code != 200:
        logger.warning(f"YouTube channels?mine=true failed with HTTP {resp.status_code}")
        raise HTTPException(status_code=502, detail="Could not retrieve your YouTube channel from Google.")

    try:
        payload = resp.json()
    except Exception:
        payload = {}

    items = payload.get("items") if isinstance(payload, dict) else None
    if not items or not isinstance(items, list) or not isinstance(items[0], dict):
        raise HTTPException(
            status_code=400,
            detail="No YouTube channel was found on the selected Google account. Create a YouTube channel first or pick another account.",
        )

    item = items[0]
    channel_id = str(item.get("id") or "").strip()
    if not channel_id.startswith("UC"):
        raise HTTPException(status_code=400, detail="Google did not return a valid YouTube channel ID.")

    snippet = item.get("snippet") if isinstance(item.get("snippet"), dict) else {}
    content_details = item.get("contentDetails") if isinstance(item.get("contentDetails"), dict) else {}
    related_playlists = content_details.get("relatedPlaylists") if isinstance(content_details.get("relatedPlaylists"), dict) else {}
    statistics = item.get("statistics") if isinstance(item.get("statistics"), dict) else {}
    thumbnails = snippet.get("thumbnails") if isinstance(snippet.get("thumbnails"), dict) else {}
    thumb_url = (
        (thumbnails.get("medium") or {}).get("url")
        or (thumbnails.get("default") or {}).get("url")
        or (thumbnails.get("high") or {}).get("url")
    )

    custom_url = str(snippet.get("customUrl") or "").strip()
    title = str(snippet.get("title") or custom_url or channel_id).strip()

    def _safe_int(val: Any) -> Optional[int]:
        if val is None:
            return None
        try:
            return max(0, int(val))
        except (TypeError, ValueError):
            return None

    return {
        "channel_id": channel_id,
        "title": title,
        "handle": custom_url,
        "thumbnail": thumb_url,
        "uploads_playlist_id": str(related_playlists.get("uploads") or "").strip() or None,
        "subscriber_count": _safe_int(statistics.get("subscriberCount")),
        "video_count": _safe_int(statistics.get("videoCount")),
    }


async def complete_youtube_oauth_callback(
    *,
    code: str,
    state: str,
    sb: Any = None,
) -> Dict[str, Any]:
    """Validate CSRF state, enforce private-beta allowlist, exchange tokens, and connect channel."""
    consumed = consume_oauth_state_record(state=state, expected_platform="youtube", sb=sb)
    user_id = consumed["user_id"]
    redirect_ctx = consumed.get("redirect_context") or {}

    # Re-verify user exists and remains allowlisted before storing OAuth credentials
    db = _get_db(sb)
    try:
        u_resp = db.table("users").select("user_id, email, role").eq("user_id", user_id).maybe_single().execute()
        u_rows = _extract_rows(u_resp)
    except Exception as exc:
        logger.error(f"Failed to verify user during YouTube OAuth callback ({user_id}): {type(exc).__name__}")
        raise HTTPException(status_code=503, detail="Authentication service is temporarily unavailable.")

    if not u_rows:
        raise HTTPException(status_code=404, detail="User account not found.")

    check_email_allowed(u_rows[0].get("email"))

    token_data = await exchange_google_oauth_code(
        code=code,
        code_verifier=consumed.get("code_verifier"),
    )
    channel = await fetch_authenticated_youtube_channel(token_data["access_token"])

    granted_scopes = token_data["scopes"]
    analytics_enabled = YOUTUBE_ANALYTICS_READONLY_SCOPE in granted_scopes

    connected = connect_social_account(
        user_id=user_id,
        platform="youtube",
        account_id=channel["channel_id"],
        account_name=channel["title"],
        account_handle=channel["handle"],
        avatar_url=channel["thumbnail"],
        access_token=token_data["access_token"],
        refresh_token=token_data["refresh_token"],
        expires_in_seconds=token_data["expires_in_seconds"],
        scopes=granted_scopes,
        account_type="CHANNEL",
        account_metadata={
            "uploads_playlist_id": channel.get("uploads_playlist_id"),
            "subscriber_count": channel.get("subscriber_count"),
            "video_count": channel.get("video_count"),
            "custom_url": channel.get("handle"),
            "analytics_enabled": analytics_enabled,
        },
        auth_method=AuthMethod.OAUTH.value,
        preserve_existing_refresh_token=True,
        sb=sb,
    )

    add_notification(
        user_id=user_id,
        n_type="SOCIAL_VERIFIED",
        title="YouTube Channel Connected",
        description=f"Your YouTube channel '{connected.get('account_name') or channel['channel_id']}' was connected via Google OAuth.",
        related_entity={"type": "social", "platform": "youtube", "channel_id": channel["channel_id"]},
    )

    return {
        "ok": True,
        "channel": connected,
        "redirect_context": redirect_ctx,
    }


async def google_token_refresh_callback(bundle: DecryptedTokenBundle) -> RefreshedTokenPayload:
    """Platform-specific Google OAuth 2.0 refresh adapter plugged into Phase 1 lifecycle engine."""
    cfg = get_google_oauth_config()
    if bundle.refresh_token is None:
        raise ProviderTokenRefreshError(
            "No Google refresh token is stored for this channel.",
            status_code=400,
            error_code="invalid_grant",
        )

    form_data = {
        "client_id": cfg["client_id"],
        "client_secret": cfg["client_secret"],
        "grant_type": "refresh_token",
        "refresh_token": bundle.refresh_token.get_secret_value(),
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(GOOGLE_OAUTH_TOKEN_URL, data=form_data)
    except httpx.TimeoutException:
        raise ProviderTokenRefreshError("Google token refresh timed out.", status_code=504)
    except Exception:
        raise ProviderTokenRefreshError("Google token refresh network error.", status_code=502)

    try:
        payload = resp.json()
    except Exception:
        payload = {}

    if resp.status_code != 200 or not isinstance(payload, dict) or not payload.get("access_token"):
        err_code = str(payload.get("error") or "") if isinstance(payload, dict) else ""
        raise ProviderTokenRefreshError(
            "Google rejected token refresh.",
            status_code=resp.status_code,
            error_code=err_code or None,
        )

    raw_scope = str(payload.get("scope") or "").strip()
    scopes = [s for s in raw_scope.split() if s] if raw_scope else None
    expires_in = payload.get("expires_in")
    try:
        expires_in_int = int(expires_in) if expires_in is not None else 3600
    except (TypeError, ValueError):
        expires_in_int = 3600

    return RefreshedTokenPayload(
        access_token=str(payload["access_token"]),
        expires_in_seconds=max(60, expires_in_int),
        refresh_token=str(payload["refresh_token"]) if payload.get("refresh_token") else None,
        scopes=scopes,
    )


async def revoke_google_token_best_effort(token: Optional[RedactedSecret]) -> bool:
    """Best-effort revocation at Google's revoke endpoint; never blocks local token erasure."""
    if token is None:
        return False
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.post(
                GOOGLE_OAUTH_REVOKE_URL,
                params={"token": token.get_secret_value()},
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
        return resp.status_code == 200
    except Exception as exc:
        logger.warning(f"Best-effort Google token revocation failed ({type(exc).__name__}); local wipe proceeds.")
        return False


async def get_valid_youtube_access_token(
    *,
    user_id: str,
    channel_id: Optional[str] = None,
    sb: Any = None,
) -> Tuple[dict, RedactedSecret]:
    """Resolve an OAuth-connected YouTube account and transparently refresh if near/past expiry."""
    db = _get_db(sb)
    try:
        resp = db.table("social_accounts").select("*").eq("user_id", user_id).execute()
        rows = _extract_rows(resp)
    except Exception as exc:
        logger.error(f"Failed to query social_accounts for YouTube OAuth token ({user_id}): {type(exc).__name__}")
        raise HTTPException(status_code=503, detail="Social account service is temporarily unavailable.")

    yt_rows = [
        r for r in rows
        if str(r.get("user_id") or "").strip() == user_id
        and str(r.get("platform") or "").strip().lower() in ("youtube", "yt")
        and r.get("verified") is True
    ]
    if channel_id:
        clean_ch = channel_id.strip()
        yt_rows = [
            r for r in yt_rows
            if str(r.get("account_id") or "").strip() == clean_ch
            or str(r.get("id") or "").strip() == clean_ch
        ]

    if not yt_rows:
        raise HTTPException(status_code=404, detail="Connected YouTube channel not found.")

    # Prefer an OAuth-connected channel when no specific channel_id was requested
    oauth_rows = [
        r for r in yt_rows
        if str(r.get("auth_method") or "").strip().lower() == AuthMethod.OAUTH.value
        or bool(r.get("encrypted_access_token"))
    ]
    if not oauth_rows:
        raise HTTPException(
            status_code=400,
            detail="Connect your YouTube channel with Google OAuth to browse videos or view analytics.",
        )

    target = oauth_rows[0]
    elig = evaluate_refresh_eligibility(target)
    if elig.eligible:
        refresh_out = await refresh_social_account_with_handler(
            user_id=user_id,
            social_account_id=str(target.get("id") or ""),
            refresh_callback=google_token_refresh_callback,
            sb=sb,
        )
        if not refresh_out["refreshed"]:
            if refresh_out.get("requires_reauth"):
                raise HTTPException(
                    status_code=401,
                    detail="Your YouTube OAuth connection expired or was revoked. Please reconnect YouTube.",
                )
            raise HTTPException(
                status_code=502,
                detail="Could not refresh YouTube authorization right now. Please try again.",
            )
    elif elig.requires_reauth:
        raise HTTPException(
            status_code=401,
            detail="Your YouTube OAuth connection expired or was revoked. Please reconnect YouTube.",
        )

    bundle = get_social_account_credentials(
        user_id,
        platform="youtube",
        social_account_id=str(target.get("id") or ""),
        sb=sb,
    )
    if bundle.access_token is None:
        raise HTTPException(status_code=401, detail="YouTube access token is unavailable. Please reconnect.")

    return target, bundle.access_token


async def fetch_connected_youtube_videos(
    *,
    user_id: str,
    channel_id: Optional[str] = None,
    limit: int = 25,
    sb: Any = None,
) -> Dict[str, Any]:
    """Retrieve recent public, non-live uploads from an OAuth-connected YouTube channel.

    Note: Does NOT silently exclude videos over 180 seconds; every recent public upload is returned
    with `duration_seconds`, `duration_label`, and an informational `is_short_candidate` hint so
    editors can choose any eligible video transparently.
    """
    clamped_limit = max(1, min(int(limit or 25), 50))
    account_row, access_secret = await get_valid_youtube_access_token(
        user_id=user_id,
        channel_id=channel_id,
        sb=sb,
    )
    token_str = access_secret.get_secret_value()
    auth_headers = {"Authorization": f"Bearer {token_str}"}

    meta = account_row.get("account_metadata") if isinstance(account_row.get("account_metadata"), dict) else {}
    uploads_playlist_id = str(meta.get("uploads_playlist_id") or "").strip()

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            if not uploads_playlist_id:
                ch_resp = await client.get(
                    YOUTUBE_CHANNELS_API_URL,
                    params={"part": "contentDetails", "mine": "true"},
                    headers=auth_headers,
                )
                if ch_resp.status_code == 200:
                    ch_items = (ch_resp.json() or {}).get("items") or []
                    if ch_items and isinstance(ch_items[0], dict):
                        uploads_playlist_id = str(
                            ((ch_items[0].get("contentDetails") or {}).get("relatedPlaylists") or {}).get("uploads")
                            or ""
                        ).strip()

            if not uploads_playlist_id:
                return {
                    "channel_id": account_row.get("account_id"),
                    "channel_name": account_row.get("account_name"),
                    "videos": [],
                }

            pl_resp = await client.get(
                YOUTUBE_PLAYLIST_ITEMS_API_URL,
                params={
                    "part": "contentDetails,snippet",
                    "playlistId": uploads_playlist_id,
                    "maxResults": clamped_limit,
                },
                headers=auth_headers,
            )
            if pl_resp.status_code == 401:
                raise HTTPException(status_code=401, detail="YouTube authorization expired. Please reconnect.")
            if pl_resp.status_code != 200:
                logger.warning(f"YouTube playlistItems failed with HTTP {pl_resp.status_code}")
                raise HTTPException(status_code=502, detail="Failed to fetch videos from YouTube.")

            pl_items = (pl_resp.json() or {}).get("items") or []
            video_ids: List[str] = []
            for entry in pl_items:
                if not isinstance(entry, dict):
                    continue
                vid = str((entry.get("contentDetails") or {}).get("videoId") or "").strip()
                if vid and vid not in video_ids:
                    video_ids.append(vid)

            if not video_ids:
                return {
                    "channel_id": account_row.get("account_id"),
                    "channel_name": account_row.get("account_name"),
                    "videos": [],
                }

            vid_resp = await client.get(
                YOUTUBE_VIDEOS_API_URL,
                params={
                    "part": "snippet,contentDetails,statistics,status",
                    "id": ",".join(video_ids[:50]),
                },
                headers=auth_headers,
            )
            if vid_resp.status_code != 200:
                logger.warning(f"YouTube videos list failed with HTTP {vid_resp.status_code}")
                raise HTTPException(status_code=502, detail="Failed to load video details from YouTube.")

            raw_videos = (vid_resp.json() or {}).get("items") or []
    except HTTPException:
        raise
    except httpx.TimeoutException:
        raise HTTPException(status_code=502, detail="YouTube timed out while loading your videos.")
    except Exception as exc:
        logger.warning(f"YouTube video listing failed ({type(exc).__name__})")
        raise HTTPException(status_code=502, detail="Failed to load videos from YouTube.")

    videos_out: List[dict] = []
    for item in raw_videos:
        if not isinstance(item, dict):
            continue
        status_obj = item.get("status") if isinstance(item.get("status"), dict) else {}
        if str(status_obj.get("privacyStatus") or "").strip().lower() != "public":
            continue
        snippet = item.get("snippet") if isinstance(item.get("snippet"), dict) else {}
        if str(snippet.get("liveBroadcastContent") or "none").strip().lower() != "none":
            continue

        vid = str(item.get("id") or "").strip()
        if not vid:
            continue

        content_details = item.get("contentDetails") if isinstance(item.get("contentDetails"), dict) else {}
        duration_sec = _parse_iso8601_duration_seconds(content_details.get("duration"))
        is_short_candidate = duration_sec is not None and 0 < duration_sec <= YOUTUBE_SHORT_HINT_MAX_SECONDS

        stats = item.get("statistics") if isinstance(item.get("statistics"), dict) else {}
        thumbs = snippet.get("thumbnails") if isinstance(snippet.get("thumbnails"), dict) else {}
        thumb_url = (
            (thumbs.get("medium") or {}).get("url")
            or (thumbs.get("high") or {}).get("url")
            or (thumbs.get("default") or {}).get("url")
        )

        def _int0(v: Any) -> int:
            try:
                return max(0, int(v or 0))
            except (TypeError, ValueError):
                return 0

        videos_out.append({
            "video_id": vid,
            "title": str(snippet.get("title") or f"Video {vid}"),
            "thumbnail_url": thumb_url,
            "published_at": snippet.get("publishedAt"),
            "duration_seconds": duration_sec,
            "duration_label": _format_duration_label(duration_sec),
            "is_short_candidate": is_short_candidate,
            "url": f"https://youtube.com/shorts/{vid}" if is_short_candidate else f"https://www.youtube.com/watch?v={vid}",
            "views": _int0(stats.get("viewCount")),
            "likes": _int0(stats.get("likeCount")),
            "comments": _int0(stats.get("commentCount")),
            "channel_id": snippet.get("channelId") or account_row.get("account_id"),
            "channel_title": snippet.get("channelTitle") or account_row.get("account_name"),
        })

    return {
        "channel_id": account_row.get("account_id"),
        "channel_name": account_row.get("account_name"),
        "videos": videos_out,
    }


async def fetch_youtube_video_analytics(
    *,
    user_id: str,
    video_id: str,
    channel_id: Optional[str] = None,
    days: int = 90,
    sb: Any = None,
) -> Dict[str, Any]:
    """Optional YouTube Analytics API enrichment for an editor's OAuth-connected video.

    Never raises hard errors when Analytics scope is absent, channel is legacy bio-verified,
    or YouTube Analytics reporting data is still processing (typical 24-48h lag).
    """
    clean_vid = str(video_id or "").strip()
    if not clean_vid:
        raise HTTPException(status_code=400, detail="video_id is required.")

    try:
        account_row, access_secret = await get_valid_youtube_access_token(
            user_id=user_id,
            channel_id=channel_id,
            sb=sb,
        )
    except HTTPException as exc:
        return {
            "available": False,
            "video_id": clean_vid,
            "reason": "oauth_unavailable" if exc.status_code in (400, 401, 404) else "service_unavailable",
            "detail": exc.detail,
            "metrics": None,
        }

    raw_scopes = account_row.get("scopes")
    scopes = [str(s) for s in raw_scopes] if isinstance(raw_scopes, list) else []
    if scopes and YOUTUBE_ANALYTICS_READONLY_SCOPE not in scopes:
        return {
            "available": False,
            "video_id": clean_vid,
            "reason": "analytics_scope_not_granted",
            "metrics": None,
        }

    end_dt = datetime.now(timezone.utc).date()
    start_dt = end_dt - timedelta(days=max(1, min(int(days or 90), 365)))

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(
                YOUTUBE_ANALYTICS_REPORTS_URL,
                params={
                    "ids": "channel==MINE",
                    "startDate": start_dt.isoformat(),
                    "endDate": end_dt.isoformat(),
                    "metrics": "views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,likes,comments,shares",
                    "filters": f"video=={clean_vid}",
                },
                headers={"Authorization": f"Bearer {access_secret.get_secret_value()}"},
            )
    except Exception as exc:
        logger.warning(f"Optional YouTube Analytics request failed ({type(exc).__name__})")
        return {
            "available": False,
            "video_id": clean_vid,
            "reason": "analytics_upstream_error",
            "metrics": None,
        }

    if resp.status_code != 200:
        logger.warning(f"Optional YouTube Analytics returned HTTP {resp.status_code} for video_id={clean_vid}")
        return {
            "available": False,
            "video_id": clean_vid,
            "reason": "analytics_forbidden" if resp.status_code in (401, 403) else "analytics_upstream_error",
            "metrics": None,
        }

    try:
        payload = resp.json()
    except Exception:
        payload = {}

    headers_meta = payload.get("columnHeaders") if isinstance(payload, dict) else None
    rows = payload.get("rows") if isinstance(payload, dict) else None
    if not isinstance(headers_meta, list) or not isinstance(rows, list) or not rows:
        return {
            "available": False,
            "video_id": clean_vid,
            "reason": "analytics_pending_or_empty",
            "metrics": None,
        }

    row0 = rows[0] if isinstance(rows[0], list) else []
    parsed: Dict[str, Any] = {}
    for idx, col in enumerate(headers_meta):
        if isinstance(col, dict) and col.get("name") and idx < len(row0):
            parsed[col["name"]] = row0[idx]

    return {
        "available": True,
        "video_id": clean_vid,
        "channel_id": account_row.get("account_id"),
        "start_date": start_dt.isoformat(),
        "end_date": end_dt.isoformat(),
        "metrics": {
            "views": int(parsed.get("views") or 0),
            "estimated_minutes_watched": float(parsed.get("estimatedMinutesWatched") or 0.0),
            "average_view_duration_seconds": float(parsed.get("averageViewDuration") or 0.0),
            "average_view_percentage": round(float(parsed.get("averageViewPercentage") or 0.0), 2),
            "likes": int(parsed.get("likes") or 0),
            "comments": int(parsed.get("comments") or 0),
            "shares": int(parsed.get("shares") or 0),
        },
    }
