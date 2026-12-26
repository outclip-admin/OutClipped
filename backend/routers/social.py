# backend/routers/social.py
import asyncio
import os
import re
import uuid
import logging
from typing import Optional, List

import httpx
from deps import db_exec
import deps
from fastapi import APIRouter, Request, HTTPException, Cookie, Header, Form
from fastapi.responses import RedirectResponse
from urllib.parse import urlencode, urlparse

from deps import (
    supabase, logger, get_current_user, require_role, clean_doc, new_id, now_iso,
    fetch_youtube_channel, fetch_youtube_stats, VerifyYouTubeIn, StartYouTubeVerificationIn,
    BankDetailsIn, CreatorApplyIn, add_notification, get_notifications,
    mark_notification_read, mark_all_notifications_read,
    invalidate_user_session_cache, get_local_user_by_id, save_local_user,
    YOUTUBE_API_KEY,
)
from services.social_accounts import (
    disconnect_social_account,
    list_connected_social_accounts,
)
from services.social_token_crypto import decrypt_social_token_redacted
from services.youtube_oauth import (
    complete_youtube_oauth_callback,
    fetch_connected_youtube_videos,
    fetch_youtube_video_analytics,
    revoke_google_token_best_effort,
    start_youtube_oauth_flow,
)
from services.instagram_oauth import (
    complete_instagram_oauth_callback,
    disconnect_instagram_account,
    fetch_connected_instagram_reels,
    fetch_instagram_account_insights,
    fetch_instagram_reel_insights,
    handle_instagram_data_deletion_webhook,
    handle_instagram_deauthorize_webhook,
    start_instagram_oauth_flow,
)

router = APIRouter(prefix="/api", tags=["social"])
social_oauth_callback_router = APIRouter(prefix="/api", tags=["social-oauth"])


def _resolve_safe_frontend_origin(candidate: Optional[str] = None) -> str:
    """Resolve redirect frontend origin strictly from allowed CORS origins (prevents open redirect)."""
    import server as server_mod

    allowed = server_mod.get_allowed_cors_origins()
    default_origin = server_mod.PRODUCTION_FRONTEND_ORIGIN
    env_frontend = (os.environ.get("FRONTEND_APP_URL") or "").strip().rstrip("/")
    for raw in (candidate, env_frontend):
        if not raw or not isinstance(raw, str):
            continue
        parsed = urlparse(raw.strip())
        if parsed.scheme in ("http", "https") and parsed.netloc:
            norm = f"{parsed.scheme}://{parsed.netloc}"
            if norm in allowed:
                return norm
    return default_origin


async def _best_effort_revoke_oauth_row(sa_row: dict) -> None:
    """Attempt best-effort provider token revocation before wiping local encrypted tokens."""
    if not isinstance(sa_row, dict):
        return
    plat = str(sa_row.get("platform") or "").strip().lower()
    if plat not in ("youtube", "yt"):
        return
    raw_enc = sa_row.get("encrypted_refresh_token") or sa_row.get("encrypted_access_token")
    if not raw_enc:
        return
    try:
        secret = decrypt_social_token_redacted(raw_enc)
    except Exception:
        return
    await revoke_google_token_best_effort(secret)

_INITIAL_SOCIAL_YT_KEY = YOUTUBE_API_KEY
_VALID_YT_CHANNEL_ID_RE = re.compile(r"^UC[A-Za-z0-9_-]{2,}$")
_SOCIAL_YT_CHANNEL_ID_URL_RE = re.compile(r"youtube\.com/channel/(UC[A-Za-z0-9_-]{2,})", re.IGNORECASE)
_SOCIAL_YT_HANDLE_URL_RE = re.compile(r"youtube\.com/@([A-Za-z0-9._-]+)", re.IGNORECASE)


def _is_valid_yt_channel_id(value: object) -> bool:
    return isinstance(value, str) and bool(_VALID_YT_CHANNEL_ID_RE.fullmatch(value.strip()))


def _get_social_youtube_api_key() -> str:
    if YOUTUBE_API_KEY != _INITIAL_SOCIAL_YT_KEY:
        return (YOUTUBE_API_KEY or "").strip()
    return (os.environ.get("YOUTUBE_API_KEY") or "").strip()


def _map_sa_row_to_channel_doc(sa: dict) -> dict:
    acc_id = str(sa.get("account_id") or "").strip()
    return {
        "id": sa.get("id") or acc_id,
        "channel_id": acc_id,
        "title": sa.get("account_name") or sa.get("account_handle") or "",
        "handle": sa.get("account_handle") or "",
        "thumbnail": sa.get("avatar_url"),
        "verified": True,
        "verified_at": sa.get("verified_at") or sa.get("created_at"),
    }


def _fetch_all_user_youtube_rows(user_id: str) -> List[dict]:
    uid = str(user_id or "").strip()
    if not uid:
        return []
    try:
        sa_resp = supabase.table("social_accounts").select("*").eq("user_id", uid).execute()
        sa_records = sa_resp.data if hasattr(sa_resp, "data") else (sa_resp.get("data") or [])
    except Exception as sa_err:
        logger.error(f"Failed to query social_accounts for user {uid}: {type(sa_err).__name__}")
        raise HTTPException(
            status_code=503,
            detail="Channel verification service is temporarily unavailable.",
        )

    owned: List[dict] = []
    for sa in (sa_records or []):
        if not isinstance(sa, dict):
            continue
        if str(sa.get("user_id") or "").strip() != uid:
            continue
        if str(sa.get("platform") or "").strip().lower() not in ("youtube", "yt"):
            continue
        acc_id = str(sa.get("account_id") or "").strip()
        if _is_valid_yt_channel_id(acc_id):
            owned.append(sa)

    return owned


def _fetch_user_verified_youtube_rows(user_id: str) -> List[dict]:
    return [sa for sa in _fetch_all_user_youtube_rows(user_id) if sa.get("verified") is True]


def _is_mirror_synced_with_active_rows(raw_mirror: object, active_rows: List[dict]) -> bool:
    if not isinstance(raw_mirror, list):
        return False
    expected_ids = {
        str(sa.get("account_id") or "").strip()
        for sa in active_rows
        if _is_valid_yt_channel_id(sa.get("account_id"))
    }
    mirror_ids: List[str] = []
    for entry in raw_mirror:
        if not isinstance(entry, dict):
            return False
        if entry.get("verified") is False:
            return False
        cid = str(entry.get("channel_id") or "").strip()
        if not _is_valid_yt_channel_id(cid):
            return False
        mirror_ids.append(cid)

    return len(mirror_ids) == len(expected_ids) and set(mirror_ids) == expected_ids


def _fetch_channel_ownership_rows(channel_id: str) -> List[dict]:
    try:
        resp = supabase.table("social_accounts").select("*").eq("account_id", channel_id).execute()
        rows = resp.data if hasattr(resp, "data") else (resp.get("data") or [])
    except Exception as sa_err:
        logger.error(f"Failed to check social_accounts ownership for {channel_id}: {type(sa_err).__name__}")
        raise HTTPException(
            status_code=503,
            detail="Channel verification service is temporarily unavailable.",
        )

    return [
        r for r in (rows or [])
        if isinstance(r, dict) and str(r.get("platform") or "").strip().lower() in ("youtube", "yt")
    ]


def _sync_user_verified_yt_mirror(user_id: str, extra_user_updates: Optional[dict] = None) -> List[dict]:
    try:
        active_rows = _fetch_user_verified_youtube_rows(user_id)
        mirror = [_map_sa_row_to_channel_doc(sa) for sa in active_rows]
        upd = {"verified_yt_channels": mirror}
        if extra_user_updates:
            upd.update(extra_user_updates)
        try:
            supabase.table("users").update(upd).eq("user_id", user_id).execute()
        except Exception as u_err:
            logger.error(f"Failed to update users mirror for {user_id}: {type(u_err).__name__}")
            raise HTTPException(
                status_code=503,
                detail="Channel verification service is temporarily unavailable.",
            )

        if deps.LOCAL_FALLBACK_ENABLED:
            local_u = get_local_user_by_id(user_id)
            if local_u:
                local_u.update(upd)
                save_local_user(local_u)

        return mirror
    finally:
        invalidate_user_session_cache(user_id=user_id)


async def _resolve_youtube_channel_authoritative(
    raw_input: Optional[str],
    expected_channel_id: Optional[str] = None,
) -> dict:
    api_key = _get_social_youtube_api_key()
    if not api_key or api_key.startswith("AIzaSyMOCK"):
        logger.error("YouTube channel verification rejected: YOUTUBE_API_KEY is not configured.")
        raise HTTPException(
            status_code=503,
            detail="YouTube verification service is unavailable. Please try again later.",
        )

    cleaned = (raw_input or "").strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="YouTube channel URL or @handle is required.")

    parsed_id: Optional[str] = None
    parsed_handle: Optional[str] = None

    m_id = _SOCIAL_YT_CHANNEL_ID_URL_RE.search(cleaned)
    if m_id:
        parsed_id = m_id.group(1)
    elif _is_valid_yt_channel_id(cleaned):
        parsed_id = cleaned
    else:
        m_h = _SOCIAL_YT_HANDLE_URL_RE.search(cleaned)
        if m_h:
            parsed_handle = m_h.group(1)
        elif cleaned.startswith("@"):
            parsed_handle = cleaned.lstrip("@").strip()
        elif not cleaned.lower().startswith(("http://", "https://")):
            parsed_handle = cleaned

    if not parsed_id and not parsed_handle:
        raise HTTPException(
            status_code=400,
            detail="Could not resolve YouTube channel. Paste full channel URL or @handle.",
        )

    params = {"part": "snippet", "key": api_key}
    if parsed_id:
        params["id"] = parsed_id
    else:
        params["forHandle"] = f"@{parsed_handle}"

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get("https://www.googleapis.com/youtube/v3/channels", params=params)
            resp.raise_for_status()
            payload_json = resp.json()
    except HTTPException:
        raise
    except httpx.TimeoutException:
        logger.warning("YouTube channels API timeout during social verification")
        raise HTTPException(status_code=502, detail="YouTube verification timed out. Please try again.")
    except httpx.HTTPStatusError as exc:
        logger.warning(f"YouTube channels API HTTP {exc.response.status_code} during social verification")
        raise HTTPException(status_code=502, detail="Failed to resolve channel with YouTube.")
    except Exception as exc:
        logger.warning(f"YouTube channels API error ({type(exc).__name__}) during social verification")
        raise HTTPException(status_code=502, detail="Failed to resolve channel with YouTube.")

    items = (payload_json or {}).get("items") if isinstance(payload_json, dict) else None
    if not items:
        raise HTTPException(status_code=400, detail="YouTube channel not found.")

    item_0 = items[0] if isinstance(items[0], dict) else {}
    resolved_id = str(item_0.get("id") or "").strip()
    if not _is_valid_yt_channel_id(resolved_id):
        raise HTTPException(status_code=400, detail="Could not resolve a valid YouTube channel ID.")

    if expected_channel_id and _is_valid_yt_channel_id(expected_channel_id) and resolved_id != expected_channel_id:
        raise HTTPException(
            status_code=400,
            detail="Channel does not match the pending verification code. Please start verification again.",
        )

    snippet = item_0.get("snippet") or {}
    if not isinstance(snippet, dict):
        snippet = {}

    custom_url = str(snippet.get("customUrl") or "").strip()
    handle_out = custom_url or (f"@{parsed_handle}" if parsed_handle else "")
    thumbnail = ((snippet.get("thumbnails") or {}).get("default") or {}).get("url")

    return {
        "channel_id": resolved_id,
        "title": snippet.get("title") or handle_out or resolved_id,
        "handle": handle_out,
        "thumbnail": thumbnail,
        "description": str(snippet.get("description") or ""),
    }


@router.get("/social/verified-channels")
async def get_verified_channels(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    rows = _fetch_user_verified_youtube_rows(user["user_id"])
    return {"youtube": [_map_sa_row_to_channel_doc(sa) for sa in rows]}


@router.post("/social/verify-youtube")
async def add_verified_youtube(
    payload: VerifyYouTubeIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    user_id = user["user_id"]
    try:
        try:
            u_resp = (
                (await db_exec(supabase.table("users")
                .select("user_id, yt_verification_code, verified_yt_channels")
                .eq("user_id", user_id)
                .maybe_single()))
            )
            u_row = u_resp.data if hasattr(u_resp, "data") else (u_resp.get("data") if isinstance(u_resp, dict) else None)
        except Exception as u_err:
            logger.error(f"Failed to read yt_verification_code for {user_id}: {type(u_err).__name__}")
            raise HTTPException(
                status_code=503,
                detail="Channel verification service is temporarily unavailable.",
            )

        if not u_row:
            raise HTTPException(status_code=404, detail="User not found.")

        db_code = u_row.get("yt_verification_code")
        if not db_code or not isinstance(db_code, str):
            raise HTTPException(status_code=400, detail="Generate a verification code first.")

        if ":" in db_code:
            verification_code, code_ch_id = db_code.split(":", 1)
        else:
            verification_code, code_ch_id = db_code, ""

        verification_code = verification_code.strip()
        code_ch_id = code_ch_id.strip()
        if not verification_code:
            raise HTTPException(status_code=400, detail="Generate a verification code first.")

        resolved = await _resolve_youtube_channel_authoritative(
            payload.youtube_channel,
            expected_channel_id=code_ch_id if code_ch_id else None,
        )
        ch_id = resolved["channel_id"]
        if not _is_valid_yt_channel_id(ch_id):
            raise HTTPException(status_code=400, detail="Invalid YouTube channel ID.")

        if verification_code not in resolved["description"]:
            raise HTTPException(status_code=400, detail="Verification code not found in channel description.")

        existing_rows = _fetch_channel_ownership_rows(ch_id)
        for row in existing_rows:
            row_owner = str(row.get("user_id") or "").strip()
            if row_owner and row_owner != user_id:
                raise HTTPException(
                    status_code=400,
                    detail="This YouTube channel is already registered to another account.",
                )

        own_rows = [r for r in existing_rows if str(r.get("user_id") or "").strip() == user_id]
        verified_own_rows = [r for r in own_rows if r.get("verified") is True]
        if verified_own_rows:
            active_rows = _fetch_user_verified_youtube_rows(user_id)
            if _is_mirror_synced_with_active_rows(u_row.get("verified_yt_channels"), active_rows):
                raise HTTPException(status_code=400, detail="This channel is already verified.")
            # Authoritative social_accounts write succeeded on a prior attempt, but mirror/code update failed.
            # Resynchronize mirror and clear verification code without mutating social_accounts.
            saved_sa = verified_own_rows[0]
        else:
            verified_ts = now_iso()
            if own_rows:
                target_sa = own_rows[0]
                sa_id = target_sa.get("id") or new_id("sa")
                upd_sa = {
                    "platform": "youtube",
                    "account_id": ch_id,
                    "account_name": resolved["title"],
                    "account_handle": resolved["handle"],
                    "avatar_url": resolved["thumbnail"],
                    "verified": True,
                    "verified_at": verified_ts,
                }
                try:
                    (await db_exec(supabase.table("social_accounts").update(upd_sa).eq("id", sa_id).eq("user_id", user_id)))
                except Exception as write_err:
                    logger.error(f"Failed to reactivate social_accounts row {sa_id}: {type(write_err).__name__}")
                    raise HTTPException(
                        status_code=503,
                        detail="Failed to save verified YouTube channel.",
                    )
                saved_sa = {**target_sa, **upd_sa, "id": sa_id, "user_id": user_id}
            else:
                sa_id = new_id("sa")
                doc_sa = {
                    "id": sa_id,
                    "user_id": user_id,
                    "platform": "youtube",
                    "account_id": ch_id,
                    "account_name": resolved["title"],
                    "account_handle": resolved["handle"],
                    "avatar_url": resolved["thumbnail"],
                    "verified": True,
                    "verified_at": verified_ts,
                }
                try:
                    (await db_exec(supabase.table("social_accounts").insert(doc_sa)))
                except Exception as write_err:
                    err_text = str(write_err).lower()
                    if "23505" in err_text or "duplicate" in err_text or "unique" in err_text:
                        raise HTTPException(
                            status_code=400,
                            detail="This YouTube channel is already registered to another account.",
                        )
                    logger.error(f"Failed to insert social_accounts row for {user_id}: {type(write_err).__name__}")
                    raise HTTPException(
                        status_code=503,
                        detail="Failed to save verified YouTube channel.",
                    )
                saved_sa = doc_sa

        _sync_user_verified_yt_mirror(user_id, extra_user_updates={"yt_verification_code": None})
        channel_doc = _map_sa_row_to_channel_doc(saved_sa)

        add_notification(
            user_id=user_id,
            n_type="SOCIAL_VERIFIED",
            title="Social Account Verified",
            description=f"Your YouTube channel '{channel_doc.get('title', payload.youtube_channel)}' was verified successfully!",
            related_entity={"type": "social"},
        )

        return {"ok": True, "channel": channel_doc}
    except HTTPException as http_exc:
        if http_exc.status_code < 500:
            add_notification(
                user_id=user_id,
                n_type="SOCIAL_VERIFICATION_FAILED",
                title="Social Verification Failed",
                description=f"Verification failed: {http_exc.detail}",
                related_entity={"type": "social"},
            )
        raise http_exc
    except Exception as exc:
        logger.error(f"Unhandled error in add_verified_youtube: {type(exc).__name__}", exc_info=True)
        raise HTTPException(
            status_code=503,
            detail="Channel verification service is temporarily unavailable.",
        )


@router.post("/social/start-youtube-verification")
async def start_youtube_verification(
    payload: StartYouTubeVerificationIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    user_id = user["user_id"]

    resolved = await _resolve_youtube_channel_authoritative(payload.youtube_channel)
    ch_id = resolved["channel_id"]

    existing_rows = _fetch_channel_ownership_rows(ch_id)
    for row in existing_rows:
        row_owner = str(row.get("user_id") or "").strip()
        if row_owner and row_owner != user_id:
            raise HTTPException(
                status_code=400,
                detail="This YouTube channel is already registered to another account.",
            )
        if row_owner == user_id and row.get("verified") is True:
            try:
                u_resp = (
                    (await db_exec(supabase.table("users")
                    .select("verified_yt_channels")
                    .eq("user_id", user_id)
                    .maybe_single()))
                )
                u_row = u_resp.data if hasattr(u_resp, "data") else (u_resp.get("data") if isinstance(u_resp, dict) else None)
            except Exception as u_err:
                logger.error(f"Failed to check users mirror in start_youtube_verification for {user_id}: {type(u_err).__name__}")
                raise HTTPException(
                    status_code=503,
                    detail="Channel verification service is temporarily unavailable.",
                )
            active_rows = _fetch_user_verified_youtube_rows(user_id)
            if _is_mirror_synced_with_active_rows((u_row or {}).get("verified_yt_channels"), active_rows):
                raise HTTPException(status_code=400, detail="This channel is already verified.")

    verification_code = f"OUTCLIP-{uuid.uuid4().hex[:6].upper()}"
    db_verification_code = f"{verification_code}:{ch_id}"

    try:
        (await db_exec(supabase.table("users").update({
            "yt_verification_code": db_verification_code,
        }).eq("user_id", user_id)))
    except Exception as u_err:
        logger.error(f"Failed to persist yt_verification_code for {user_id}: {type(u_err).__name__}")
        raise HTTPException(
            status_code=503,
            detail="Channel verification service is temporarily unavailable.",
        )

    if deps.LOCAL_FALLBACK_ENABLED:
        local_u = get_local_user_by_id(user_id)
        if local_u:
            local_u["yt_verification_code"] = db_verification_code
            save_local_user(local_u)

    invalidate_user_session_cache(user_id=user_id)

    return {
        "channel": {
            "channel_id": ch_id,
            "title": resolved["title"],
            "handle": resolved["handle"],
            "thumbnail": resolved["thumbnail"],
        },
        "verification_code": verification_code,
    }


@router.delete("/social/verified-channels/{channel_id}")
async def remove_verified_channel(
    channel_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    user_id = user["user_id"]
    target_key = (channel_id or "").strip()
    if not target_key:
        raise HTTPException(status_code=400, detail="Channel ID is required.")

    all_owned_rows = _fetch_all_user_youtube_rows(user_id)
    active_rows = [sa for sa in all_owned_rows if sa.get("verified") is True]
    revoked_rows = [sa for sa in all_owned_rows if sa.get("verified") is not True]

    matched_rows = [
        sa for sa in active_rows
        if str(sa.get("id") or "").strip() == target_key
        or str(sa.get("account_id") or "").strip() == target_key
    ]

    u_row: Optional[dict] = None
    if not matched_rows:
        try:
            u_resp = (
                (await db_exec(supabase.table("users")
                .select("verified_yt_channels")
                .eq("user_id", user_id)
                .maybe_single()))
            )
            u_row = u_resp.data if hasattr(u_resp, "data") else (u_resp.get("data") if isinstance(u_resp, dict) else None)
        except Exception as u_err:
            logger.error(f"Failed to read users mirror during channel removal for {user_id}: {type(u_err).__name__}")
            raise HTTPException(
                status_code=503,
                detail="Channel verification service is temporarily unavailable.",
            )

        raw_mirror = (u_row or {}).get("verified_yt_channels")
        mirror_entries = raw_mirror if isinstance(raw_mirror, list) else []

        if target_key.startswith("ytch_"):
            resolved_account_ids = {
                str(entry.get("channel_id") or "").strip()
                for entry in mirror_entries
                if isinstance(entry, dict)
                and str(entry.get("id") or "").strip() == target_key
                and _is_valid_yt_channel_id(entry.get("channel_id"))
            }
            if resolved_account_ids:
                matched_rows = [
                    sa for sa in active_rows
                    if str(sa.get("account_id") or "").strip() in resolved_account_ids
                ]

        if not matched_rows:
            # Check if a prior removal already set social_accounts.verified=False,
            # leaving a stale entry in users.verified_yt_channels that needs recovery.
            mirror_synced = _is_mirror_synced_with_active_rows(raw_mirror, active_rows)
            active_ids = {str(sa.get("account_id") or "").strip() for sa in active_rows}
            owned_revoked_match = any(
                str(sa.get("id") or "").strip() == target_key
                or str(sa.get("account_id") or "").strip() == target_key
                for sa in revoked_rows
            )
            stale_mirror_match = any(
                isinstance(entry, dict)
                and (
                    str(entry.get("id") or "").strip() == target_key
                    or str(entry.get("channel_id") or "").strip() == target_key
                )
                and str(entry.get("channel_id") or "").strip() not in active_ids
                for entry in mirror_entries
            )
            if not mirror_synced and (owned_revoked_match or stale_mirror_match):
                _sync_user_verified_yt_mirror(user_id)
                return {"ok": True}

            raise HTTPException(status_code=404, detail="Verified YouTube channel not found.")

    try:
        for sa in matched_rows:
            sa_id = sa.get("id")
            acc_id = str(sa.get("account_id") or "").strip()
            rev_upd = {"verified": False}
            if (
                sa.get("encrypted_access_token") is not None
                or sa.get("encrypted_refresh_token") is not None
                or str(sa.get("auth_method") or "").strip().lower() == "oauth"
            ):
                await _best_effort_revoke_oauth_row(sa)
                ts_now = now_iso()
                rev_upd.update({
                    "encrypted_access_token": None,
                    "encrypted_refresh_token": None,
                    "token_status": "revoked",
                    "disconnected_at": ts_now,
                    "updated_at": ts_now,
                })
            query = supabase.table("social_accounts").update(rev_upd).eq("user_id", user_id)
            if sa_id:
                query = query.eq("id", sa_id)
            else:
                query = query.eq("account_id", acc_id)
            (await db_exec(query))
    except Exception as rev_err:
        invalidate_user_session_cache(user_id=user_id)
        logger.error(f"Failed to revoke social_accounts channel for {user_id}: {type(rev_err).__name__}")
        raise HTTPException(
            status_code=503,
            detail="Failed to remove verified YouTube channel.",
        )

    _sync_user_verified_yt_mirror(user_id)
    return {"ok": True}


@router.get("/social/accounts")
async def get_connected_social_accounts(
    request: Request,
    platform: Optional[str] = None,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    accounts = await asyncio.to_thread(
        list_connected_social_accounts,
        user["user_id"],
        platform=platform,
        sb=supabase,
    )
    by_platform = {
        "youtube": [a for a in accounts if a.get("platform") == "youtube"],
        "instagram": [a for a in accounts if a.get("platform") == "instagram"],
    }
    return {"accounts": accounts, "by_platform": by_platform}


@router.delete("/social/accounts/{account_ref}")
async def remove_connected_social_account(
    account_ref: str,
    request: Request,
    platform: Optional[str] = None,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    plat_norm = str(platform or "").strip().lower()
    is_ig = plat_norm in ("instagram", "ig", "instagram_reels")
    if not plat_norm:
        try:
            existing = await asyncio.to_thread(
                lambda: supabase.table("social_accounts").select("id,account_id,platform").eq("user_id", user["user_id"]).execute()
            )
            rows = existing.data if hasattr(existing, "data") else (existing.get("data") or [])
            ref = str(account_ref or "").strip()
            for r in (rows or []):
                if isinstance(r, dict) and (str(r.get("id") or "") == ref or str(r.get("account_id") or "") == ref):
                    if str(r.get("platform") or "").strip().lower() == "instagram":
                        is_ig = True
                    break
        except Exception:
            pass
    if is_ig:
        return await disconnect_instagram_account(user["user_id"], account_ref, sb=supabase)
    try:
        rows_resp = await db_exec(supabase.table("social_accounts").select("*").eq("user_id", user["user_id"]))
        for r in (rows_resp.data if hasattr(rows_resp, "data") else (rows_resp.get("data") or [])) or []:
            if not isinstance(r, dict):
                continue
            if str(r.get("id") or "").strip() == account_ref.strip() or str(r.get("account_id") or "").strip() == account_ref.strip():
                await _best_effort_revoke_oauth_row(r)
    except Exception:
        pass
    return await asyncio.to_thread(
        disconnect_social_account,
        user["user_id"],
        account_ref,
        platform=platform,
        sb=supabase,
    )


@router.post("/social/youtube/oauth/start")
async def youtube_oauth_start(
    request: Request,
    payload: Optional[dict] = None,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    req_origin = request.headers.get("origin") or request.headers.get("Origin")
    safe_origin = _resolve_safe_frontend_origin(req_origin)
    return_path = "/app/social-verification"
    if isinstance(payload, dict) and isinstance(payload.get("return_path"), str) and payload["return_path"].startswith("/"):
        return_path = payload["return_path"]

    return await asyncio.to_thread(
        start_youtube_oauth_flow,
        user_id=user["user_id"],
        frontend_origin=safe_origin,
        return_path=return_path,
        sb=supabase,
    )


@social_oauth_callback_router.get("/social/youtube/oauth/callback")
async def youtube_oauth_callback(
    code: Optional[str] = None,
    state: Optional[str] = None,
    error: Optional[str] = None,
):
    fallback_origin = _resolve_safe_frontend_origin(None)
    fallback_path = "/app/social-verification"

    if error:
        msg = "YouTube authorization was cancelled." if error == "access_denied" else "Google authorization could not be completed."
        qs = urlencode({"youtube": "error", "message": msg})
        return RedirectResponse(url=f"{fallback_origin}{fallback_path}?{qs}", status_code=302)

    if not code or not state:
        qs = urlencode({"youtube": "error", "message": "Missing authorization code or state from Google."})
        return RedirectResponse(url=f"{fallback_origin}{fallback_path}?{qs}", status_code=302)

    try:
        result = await complete_youtube_oauth_callback(code=code, state=state, sb=supabase)
    except HTTPException as exc:
        detail = exc.detail if isinstance(exc.detail, str) else "Could not connect YouTube channel."
        qs = urlencode({"youtube": "error", "message": detail})
        return RedirectResponse(url=f"{fallback_origin}{fallback_path}?{qs}", status_code=302)
    except Exception as exc:
        logger.error(f"Unhandled YouTube OAuth callback failure: {type(exc).__name__}")
        qs = urlencode({"youtube": "error", "message": "Unexpected error while connecting YouTube. Please try again."})
        return RedirectResponse(url=f"{fallback_origin}{fallback_path}?{qs}", status_code=302)

    red_ctx = result.get("redirect_context") or {}
    target_origin = _resolve_safe_frontend_origin(red_ctx.get("frontend_origin"))
    target_path = red_ctx.get("return_path") if isinstance(red_ctx.get("return_path"), str) and red_ctx["return_path"].startswith("/") else fallback_path
    ch = result.get("channel") or {}
    qs = urlencode({
        "youtube": "connected",
        "channel": str(ch.get("account_name") or ch.get("account_handle") or ""),
    })
    return RedirectResponse(url=f"{target_origin}{target_path}?{qs}", status_code=302)


@router.get("/social/youtube/videos")
async def youtube_oauth_list_videos(
    request: Request,
    channel_id: Optional[str] = None,
    limit: int = 25,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    return await fetch_connected_youtube_videos(
        user_id=user["user_id"],
        channel_id=channel_id,
        limit=limit,
        sb=supabase,
    )


@router.get("/social/youtube/analytics/{video_id}")
async def youtube_oauth_video_analytics(
    video_id: str,
    request: Request,
    channel_id: Optional[str] = None,
    days: int = 90,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    return await fetch_youtube_video_analytics(
        user_id=user["user_id"],
        video_id=video_id,
        channel_id=channel_id,
        days=days,
        sb=supabase,
    )


@router.post("/social/instagram/oauth/start")
async def instagram_oauth_start(
    request: Request,
    payload: Optional[dict] = None,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    safe_origin = _resolve_safe_frontend_origin(request.headers.get("origin"))
    return_path = "/app/social-verification"
    if isinstance(payload, dict) and isinstance(payload.get("return_path"), str) and payload["return_path"].startswith("/"):
        return_path = payload["return_path"]
    return await asyncio.to_thread(
        start_instagram_oauth_flow,
        user_id=user["user_id"],
        frontend_origin=safe_origin,
        return_path=return_path,
        sb=supabase,
    )


@social_oauth_callback_router.get("/social/instagram/oauth/callback")
async def instagram_oauth_callback(
    code: Optional[str] = None,
    state: Optional[str] = None,
    error: Optional[str] = None,
    error_reason: Optional[str] = None,
):
    fallback_origin = _resolve_safe_frontend_origin(None)
    fallback_path = "/app/social-verification"

    def _err(msg: str) -> RedirectResponse:
        return RedirectResponse(
            url=f"{fallback_origin}{fallback_path}?{urlencode({'instagram': 'error', 'message': msg})}",
            status_code=302,
        )

    if error:
        return _err("Instagram authorization was cancelled." if error == "access_denied" else "Instagram authorization could not be completed.")
    if not code or not state:
        return _err("Missing authorization code or state from Instagram.")

    try:
        result = await complete_instagram_oauth_callback(code=code, state=state, sb=supabase)
    except HTTPException as exc:
        return _err(exc.detail if isinstance(exc.detail, str) else "Could not connect Instagram account.")
    except Exception as exc:
        logger.error(f"Unhandled Instagram OAuth callback failure: {type(exc).__name__}")
        return _err("Unexpected error while connecting Instagram. Please try again.")

    ctx = result.get("redirect_context") or {}
    target_origin = _resolve_safe_frontend_origin(ctx.get("frontend_origin"))
    target_path = ctx.get("return_path") if isinstance(ctx.get("return_path"), str) and ctx["return_path"].startswith("/") else fallback_path
    acct = result.get("account") or {}
    all_accts = result.get("accounts") or [acct]
    qs_params = {"instagram": "connected", "account": str(acct.get("account_handle") or acct.get("account_name") or "")}
    if len(all_accts) > 1:
        qs_params["count"] = str(len(all_accts))
    return RedirectResponse(url=f"{target_origin}{target_path}?{urlencode(qs_params)}", status_code=302)


@social_oauth_callback_router.post("/social/instagram/webhooks/deauthorize")
async def instagram_webhook_deauthorize(signed_request: Optional[str] = Form(None)):
    return await asyncio.to_thread(handle_instagram_deauthorize_webhook, signed_request, sb=supabase)


@social_oauth_callback_router.post("/social/instagram/webhooks/data-deletion")
async def instagram_webhook_data_deletion(signed_request: Optional[str] = Form(None)):
    return await asyncio.to_thread(
        handle_instagram_data_deletion_webhook,
        signed_request,
        frontend_origin=_resolve_safe_frontend_origin(None),
        sb=supabase,
    )


@router.get("/social/instagram/reels")
async def instagram_list_reels(
    request: Request,
    account_id: Optional[str] = None,
    limit: int = 25,
    after: Optional[str] = None,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    return await fetch_connected_instagram_reels(
        user_id=user["user_id"], account_id=account_id, limit=limit, after=after, sb=supabase
    )


@router.get("/social/instagram/account-insights")
async def instagram_account_insights(
    request: Request,
    account_id: Optional[str] = None,
    period: str = "day",
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    return await fetch_instagram_account_insights(
        user_id=user["user_id"], account_id=account_id, period=period, sb=supabase
    )


@router.get("/social/instagram/insights/{media_id}")
async def instagram_reel_insights(
    media_id: str,
    request: Request,
    account_id: Optional[str] = None,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    return await fetch_instagram_reel_insights(user_id=user["user_id"], media_id=media_id, account_id=account_id, sb=supabase)
@router.get("/social/verification-status")
async def verification_status(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    rows = _fetch_user_verified_youtube_rows(user["user_id"])
    return {"youtube_verified": len(rows) > 0, "channel_count": len(rows)}

@router.post("/youtube/fetch")
async def youtube_fetch(
    payload: dict,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    _ = await get_current_user(request, session_token, authorization)
    meta = await fetch_youtube_stats(payload.get("clip_url", ""))
    if not meta:
        return {"ok": False, "message": "Could not fetch video statistics from YouTube right now."}
    engagement = 0.0
    if meta["views"] > 0:
        engagement = round((meta["likes"] + meta["comments"]) / meta["views"] * 100.0, 2)
    return {
        "ok": True,
        "views": meta["views"],
        "likes": meta["likes"],
        "comments": meta["comments"],
        "engagement_pct": engagement,
        "title": meta["title"]
    }

@router.post("/profile/bank-details")
async def save_bank_details(
    payload: BankDetailsIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "EDITOR")

    socials = user.get("socials") or {}
    old_bank = socials.get("bank_details") or {}

    p_method = payload.payout_method.upper()
    if p_method not in ("UPI", "BANK"):
        raise HTTPException(400, "Payout method must be UPI or BANK")

    if p_method == "UPI":
        if not payload.upi_id or not payload.upi_id.strip():
            raise HTTPException(400, "UPI ID is required")
        upi_pattern = r"^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$"
        if not re.match(upi_pattern, payload.upi_id.strip()):
            raise HTTPException(400, "Invalid UPI ID format")
    else:
        if not payload.bank_name or not payload.bank_account_number or not payload.bank_ifsc:
            raise HTTPException(400, "Bank name, account number, and IFSC code are required")

    details_changed = (
        old_bank.get("payout_method") != p_method or
        old_bank.get("upi_id") != (payload.upi_id.strip() if payload.upi_id else None) or
        old_bank.get("bank_account_number") != payload.bank_account_number or
        old_bank.get("bank_ifsc") != payload.bank_ifsc
    )

    verified_state = old_bank.get("verified", False)
    if details_changed:
        verified_state = False

    new_bank = {
        "payout_method": p_method,
        "upi_id": payload.upi_id.strip() if payload.upi_id else None,
        "bank_name": payload.bank_name,
        "bank_account_number": payload.bank_account_number,
        "bank_account_name": payload.bank_account_name,
        "bank_ifsc": payload.bank_ifsc,
        "verified": verified_state,
        "razorpay_contact_id": old_bank.get("razorpay_contact_id") if not details_changed else None,
        "razorpay_fund_account_id": old_bank.get("razorpay_fund_account_id") if not details_changed else None,
    }

    socials["bank_details"] = new_bank
    upd = {"socials": socials}
    if p_method == "UPI":
        clean_upi = payload.upi_id.strip() if payload.upi_id else ""
        upd["payout_upi"] = clean_upi
        upd["upi_id"] = clean_upi
        upd["payout_status"] = "pending_verification"

    supabase.table("users").update(upd).eq("user_id", user["user_id"]).execute()
    invalidate_user_session_cache(user_id=user["user_id"])
    return {
        "success": True,
        "ok": True,
        "message": "Done! please wait while we verify",
        "bank_details": new_bank
    }

@router.get("/notifications")
async def list_notifications(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    notifs = get_notifications(user["user_id"])
    unread_count = sum(1 for n in notifs if not n.get("is_read"))
    return {"notifications": notifs, "unread_count": unread_count}

@router.post("/notifications/{notification_id}/read")
async def read_notification(
    notification_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    ok = mark_notification_read(user["user_id"], notification_id)
    return {"ok": ok}

@router.post("/notifications/read-all")
async def read_all_notifications(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    ok = mark_all_notifications_read(user["user_id"])
    return {"ok": ok}

@router.post("/creator/apply")
async def creator_apply(payload: CreatorApplyIn):
    existing = (
        (await db_exec(supabase.table("creator_applications")
        .select("application_id")
        .eq("email", payload.email)
        .eq("status", "PENDING")))
    )

    if existing.data:
        raise HTTPException(
            400,
            "Application already submitted and awaiting review"
        )
    app_id = new_id("app")
    rec = {
        "application_id": app_id,
        "name": payload.name,
        "email": payload.email,
        "youtube": payload.youtube,
        "instagram": payload.instagram,
        "tiktok": payload.tiktok,
        "twitter": payload.twitter,
        "linkedin": payload.linkedin,
        "website": payload.website,
        "content_type": payload.content_type,
        "how_heard_about_us": payload.how_heard_about_us,
        "status": "PENDING",
        "created_at": now_iso()
    }
    (await db_exec(supabase.table("creator_applications").insert(rec)))
    return {"ok": True, "application_id": app_id}
