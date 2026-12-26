# backend/services/social_accounts.py
"""Reusable backend service for unified Social OAuth account & CSRF state management.

Responsibilities:
- Authoritative account connection, ownership-conflict enforcement, listing,
  credential decryption (backend-only), token metadata updates, and soft-disconnection
  on `public.social_accounts`.
- Single-use, time-bounded OAuth 2.0 CSRF `state` (+ optional encrypted PKCE
  `code_verifier`) creation and atomic consumption on `public.social_verifications`.
- Preserves 100% compatibility with existing YouTube bio-verified accounts and
  `users.verified_yt_channels` mirror synchronization.
"""
import secrets
import sys
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional

import deps
from deps import (
    get_local_user_by_id,
    invalidate_user_session_cache,
    logger,
    new_id,
    now_iso,
    save_local_user,
)
from fastapi import HTTPException
from services.social_token_crypto import (
    RedactedSecret,
    TokenDecryptionError,
    TokenEncryptionConfigError,
    decrypt_social_token,
    decrypt_social_token_redacted,
    encrypt_social_token,
    sanitize_social_account,
    strip_sensitive_token_fields,
)
from services.social_token_lifecycle import (
    AuthMethod,
    DecryptedTokenBundle,
    TokenLifecycleError,
    TokenRefreshCallback,
    TokenStatus,
    build_revoked_token_patch,
    compute_token_expires_at,
    evaluate_refresh_eligibility,
    execute_token_refresh,
    is_token_expired,
    parse_utc_timestamp,
    utc_now,
    validate_token_status_transition,
)

SUPPORTED_SOCIAL_PLATFORMS = frozenset({"youtube", "instagram"})
DEFAULT_OAUTH_STATE_TTL_SECONDS = 600  # 10 minutes


def _get_db(sb: Any = None) -> Any:
    """Resolve the active Supabase client, honoring test monkeypatches on `routers.social` or `deps`."""
    if sb is not None:
        return sb
    social_mod = sys.modules.get("routers.social")
    if social_mod is not None:
        mod_sb = getattr(social_mod, "supabase", None)
        if mod_sb is not None and mod_sb is not getattr(deps, "_DEFAULT_SUPABASE", None):
            return mod_sb
    return deps.supabase


def normalize_social_platform(platform: Any) -> str:
    """Normalize platform identifiers (`'yt'`, `'youtube_shorts'` -> `'youtube'`; `'ig'`, `'instagram_reels'` -> `'instagram'`)."""
    raw = str(platform or "").strip().lower()
    if raw in ("youtube", "yt", "youtube_shorts"):
        return "youtube"
    if raw in ("instagram", "ig", "instagram_reels"):
        return "instagram"
    raise HTTPException(status_code=400, detail=f"Unsupported social platform: {platform!r}")


def _platform_db_aliases(canonical_platform: str) -> tuple[str, ...]:
    if canonical_platform == "youtube":
        return ("youtube", "yt")
    return (canonical_platform,)


def _extract_rows(resp: Any) -> List[dict]:
    if resp is None:
        return []
    data = resp.data if hasattr(resp, "data") else (resp.get("data") if isinstance(resp, dict) else None)
    if data is None:
        return []
    if isinstance(data, list):
        return [r for r in data if isinstance(r, dict)]
    if isinstance(data, dict):
        return [data]
    return []


def format_social_account_public(row: dict) -> dict:
    """Format a `social_accounts` row into a frontend-safe summary with zero secret exposure."""
    safe = sanitize_social_account(row) or {}
    platform = "youtube" if str(safe.get("platform") or "").strip().lower() == "yt" else str(safe.get("platform") or "").strip().lower()
    acc_id = str(safe.get("account_id") or "").strip()
    auth_method = str(safe.get("auth_method") or AuthMethod.BIO_CODE.value).strip().lower()
    raw_token_status = str(safe.get("token_status") or TokenStatus.NONE.value).strip().lower()

    reauth_required = False
    effective_token_status = raw_token_status
    if platform in SUPPORTED_SOCIAL_PLATFORMS:
        try:
            elig = evaluate_refresh_eligibility(row)
            reauth_required = elig.requires_reauth
            effective_token_status = elig.effective_status
        except TokenLifecycleError:
            reauth_required = raw_token_status in (TokenStatus.EXPIRED.value, TokenStatus.REVOKED.value)

    raw_scopes = safe.get("scopes")
    scopes = [str(s) for s in raw_scopes] if isinstance(raw_scopes, list) else []
    raw_meta = safe.get("account_metadata")
    metadata = strip_sensitive_token_fields(raw_meta) if isinstance(raw_meta, dict) else {}

    out = {
        "id": safe.get("id") or acc_id,
        "platform": platform,
        "account_id": acc_id,
        "account_name": safe.get("account_name") or safe.get("account_handle") or "",
        "account_handle": safe.get("account_handle") or "",
        "avatar_url": safe.get("avatar_url"),
        "verified": bool(safe.get("verified") is True),
        "verified_at": safe.get("verified_at") or safe.get("created_at"),
        "auth_method": auth_method,
        "account_type": safe.get("account_type"),
        "token_status": effective_token_status,
        "token_expires_at": safe.get("token_expires_at"),
        "scopes": scopes,
        "account_metadata": metadata,
        "reauth_required": reauth_required,
        "title": safe.get("account_name") or safe.get("account_handle") or "",
        "handle": safe.get("account_handle") or "",
        "thumbnail": safe.get("avatar_url"),
        "followers": metadata.get("followers_count"),
        "connected_at": safe.get("verified_at") or safe.get("created_at"),
    }
    if platform == "youtube":
        out["channel_id"] = acc_id
    return out


def _sync_youtube_mirror_for_user(user_id: str, *, sb: Any = None) -> None:
    """Keep `users.verified_yt_channels` synchronized whenever a YouTube row changes."""
    db = _get_db(sb)
    try:
        resp = db.table("social_accounts").select("*").eq("user_id", user_id).execute()
        rows = _extract_rows(resp)
    except Exception as err:
        invalidate_user_session_cache(user_id=user_id)
        logger.error(f"Failed to read social_accounts for YouTube mirror sync ({user_id}): {type(err).__name__}")
        raise HTTPException(status_code=503, detail="Social account service is temporarily unavailable.")

    yt_mirror: List[dict] = []
    for r in rows:
        if str(r.get("user_id") or "").strip() != user_id:
            continue
        if str(r.get("platform") or "").strip().lower() not in ("youtube", "yt"):
            continue
        if r.get("verified") is not True:
            continue
        acc_id = str(r.get("account_id") or "").strip()
        if not acc_id:
            continue
        yt_mirror.append({
            "id": r.get("id") or acc_id,
            "channel_id": acc_id,
            "title": r.get("account_name") or r.get("account_handle") or "",
            "handle": r.get("account_handle") or "",
            "thumbnail": r.get("avatar_url"),
            "verified": True,
            "verified_at": r.get("verified_at") or r.get("created_at"),
        })

    try:
        db.table("users").update({"verified_yt_channels": yt_mirror}).eq("user_id", user_id).execute()
        if deps.LOCAL_FALLBACK_ENABLED:
            local_u = get_local_user_by_id(user_id)
            if local_u:
                local_u["verified_yt_channels"] = yt_mirror
                save_local_user(local_u)
    except Exception as err:
        logger.error(f"Failed to update users.verified_yt_channels mirror ({user_id}): {type(err).__name__}")
        raise HTTPException(status_code=503, detail="Social account service is temporarily unavailable.")
    finally:
        invalidate_user_session_cache(user_id=user_id)


def check_social_account_ownership(
    *,
    platform: str,
    account_id: str,
    requesting_user_id: str,
    sb: Any = None,
) -> List[dict]:
    """Verify `(platform, account_id)` is not claimed by another OutClipped user.

    Returns any existing rows belonging to `requesting_user_id` so callers can reactivate/update
    in place without violating `UNIQUE (platform, account_id)`.
    """
    canonical_platform = normalize_social_platform(platform)
    clean_account_id = str(account_id or "").strip()
    clean_uid = str(requesting_user_id or "").strip()
    if not clean_account_id:
        raise HTTPException(status_code=400, detail="Social account_id is required.")
    if not clean_uid:
        raise HTTPException(status_code=401, detail="Authenticated user_id is required.")

    db = _get_db(sb)
    try:
        resp = db.table("social_accounts").select("*").eq("account_id", clean_account_id).execute()
        rows = _extract_rows(resp)
    except Exception as err:
        logger.error(
            f"Failed ownership lookup in social_accounts for platform={canonical_platform}: {type(err).__name__}"
        )
        raise HTTPException(status_code=503, detail="Social account service is temporarily unavailable.")

    aliases = _platform_db_aliases(canonical_platform)
    matching = [
        r for r in rows
        if str(r.get("platform") or "").strip().lower() in aliases
    ]
    for row in matching:
        owner = str(row.get("user_id") or "").strip()
        if owner and owner != clean_uid:
            platform_label = "YouTube channel" if canonical_platform == "youtube" else "Instagram account"
            raise HTTPException(
                status_code=409,
                detail=f"This {platform_label} is already connected to another OutClipped account.",
            )
    return [r for r in matching if str(r.get("user_id") or "").strip() == clean_uid]


def connect_social_account(
    *,
    user_id: str,
    platform: str,
    account_id: str,
    account_name: str,
    account_handle: str,
    avatar_url: Optional[str] = None,
    access_token: Optional[str] = None,
    refresh_token: Optional[str] = None,
    expires_in_seconds: Optional[int] = None,
    token_expires_at: Optional[str] = None,
    scopes: Optional[List[str]] = None,
    account_type: Optional[str] = None,
    account_metadata: Optional[Dict[str, Any]] = None,
    auth_method: str = AuthMethod.OAUTH.value,
    preserve_existing_refresh_token: bool = True,
    now: Optional[datetime] = None,
    sb: Any = None,
) -> dict:
    """Connect or re-authorize a social account with encrypted OAuth credential storage.

    Encrypts tokens BEFORE performing database writes so missing/invalid encryption keys
    fail closed without creating partial database state.
    """
    canonical_platform = normalize_social_platform(platform)
    clean_uid = str(user_id or "").strip()
    clean_acc_id = str(account_id or "").strip()
    if not clean_uid:
        raise HTTPException(status_code=401, detail="Not authenticated.")
    if not clean_acc_id:
        raise HTTPException(status_code=400, detail="Social account ID is required.")
    if auth_method not in (AuthMethod.OAUTH.value, AuthMethod.BIO_CODE.value):
        raise HTTPException(status_code=400, detail="Invalid social authentication method.")

    ref_now = parse_utc_timestamp(now) or utc_now()
    ts_iso = ref_now.isoformat()

    enc_access: Optional[str] = None
    enc_refresh: Optional[str] = None
    resolved_token_status = TokenStatus.NONE.value
    resolved_expires_at = token_expires_at

    if auth_method == AuthMethod.OAUTH.value:
        if not access_token or not isinstance(access_token, str) or not access_token.strip():
            raise HTTPException(status_code=400, detail="OAuth access token is required to connect account.")
        try:
            enc_access = encrypt_social_token(access_token)
            if refresh_token and isinstance(refresh_token, str) and refresh_token.strip():
                enc_refresh = encrypt_social_token(refresh_token)
        except TokenEncryptionConfigError:
            logger.error("Social OAuth connection failed: SOCIAL_TOKEN_ENCRYPTION_KEY is missing or invalid.")
            raise HTTPException(
                status_code=503,
                detail="Social account connection is temporarily unavailable due to server configuration.",
            )
        if not resolved_expires_at and expires_in_seconds is not None:
            resolved_expires_at = compute_token_expires_at(expires_in_seconds, now=ref_now)
        resolved_token_status = TokenStatus.ACTIVE.value

    own_rows = check_social_account_ownership(
        platform=canonical_platform,
        account_id=clean_acc_id,
        requesting_user_id=clean_uid,
        sb=sb,
    )

    clean_scopes = [str(s).strip() for s in (scopes or []) if str(s).strip()]
    clean_meta = strip_sensitive_token_fields(account_metadata) if isinstance(account_metadata, dict) else {}
    clean_name = (account_name or account_handle or clean_acc_id).strip()
    clean_handle = (account_handle or "").strip()

    db = _get_db(sb)
    if own_rows:
        existing = own_rows[0]
        sa_id = str(existing.get("id") or new_id("sa"))
        validate_token_status_transition(
            existing.get("token_status") or TokenStatus.NONE.value,
            resolved_token_status,
            is_fresh_reauth=(auth_method == AuthMethod.OAUTH.value),
        )
        if (
            auth_method == AuthMethod.OAUTH.value
            and enc_refresh is None
            and preserve_existing_refresh_token
            and existing.get("encrypted_refresh_token")
            and str(existing.get("token_status") or "").lower() != TokenStatus.REVOKED.value
        ):
            enc_refresh = existing.get("encrypted_refresh_token")

        upd_doc = {
            "platform": canonical_platform,
            "account_id": clean_acc_id,
            "account_name": clean_name,
            "account_handle": clean_handle,
            "avatar_url": avatar_url,
            "verified": True,
            "verified_at": ts_iso,
            "auth_method": auth_method,
            "encrypted_access_token": enc_access,
            "encrypted_refresh_token": enc_refresh,
            "token_expires_at": resolved_expires_at,
            "token_refreshed_at": ts_iso if auth_method == AuthMethod.OAUTH.value else None,
            "token_status": resolved_token_status,
            "scopes": clean_scopes,
            "account_type": account_type,
            "account_metadata": clean_meta,
            "disconnected_at": None,
            "updated_at": ts_iso,
        }
        try:
            db.table("social_accounts").update(upd_doc).eq("id", sa_id).eq("user_id", clean_uid).execute()
        except Exception as err:
            logger.error(f"Failed to update social_accounts row {sa_id}: {type(err).__name__}")
            raise HTTPException(status_code=503, detail="Failed to save connected social account.")
        saved_row = {**existing, **upd_doc, "id": sa_id, "user_id": clean_uid}
    else:
        sa_id = new_id("sa")
        ins_doc = {
            "id": sa_id,
            "user_id": clean_uid,
            "platform": canonical_platform,
            "account_id": clean_acc_id,
            "account_name": clean_name,
            "account_handle": clean_handle,
            "avatar_url": avatar_url,
            "verified": True,
            "verified_at": ts_iso,
            "created_at": ts_iso,
            "auth_method": auth_method,
            "encrypted_access_token": enc_access,
            "encrypted_refresh_token": enc_refresh,
            "token_expires_at": resolved_expires_at,
            "token_refreshed_at": ts_iso if auth_method == AuthMethod.OAUTH.value else None,
            "token_status": resolved_token_status,
            "scopes": clean_scopes,
            "account_type": account_type,
            "account_metadata": clean_meta,
            "disconnected_at": None,
            "updated_at": ts_iso,
        }
        try:
            db.table("social_accounts").insert(ins_doc).execute()
        except Exception as err:
            err_text = str(err).lower()
            if "23505" in err_text or "duplicate" in err_text or "unique" in err_text:
                platform_label = "YouTube channel" if canonical_platform == "youtube" else "Instagram account"
                raise HTTPException(
                    status_code=409,
                    detail=f"This {platform_label} is already connected to another OutClipped account.",
                )
            logger.error(f"Failed to insert social_accounts row for {clean_uid}: {type(err).__name__}")
            raise HTTPException(status_code=503, detail="Failed to save connected social account.")
        saved_row = ins_doc

    if canonical_platform == "youtube":
        _sync_youtube_mirror_for_user(clean_uid, sb=db)
    else:
        invalidate_user_session_cache(user_id=clean_uid)

    return format_social_account_public(saved_row)


def list_connected_social_accounts(
    user_id: str,
    *,
    platform: Optional[str] = None,
    include_unverified: bool = False,
    sb: Any = None,
) -> List[dict]:
    """Return sanitized social account summaries for `user_id`."""
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        return []

    target_aliases: Optional[tuple[str, ...]] = None
    if platform is not None:
        target_aliases = _platform_db_aliases(normalize_social_platform(platform))

    db = _get_db(sb)
    try:
        resp = db.table("social_accounts").select("*").eq("user_id", clean_uid).execute()
        rows = _extract_rows(resp)
    except Exception as err:
        logger.error(f"Failed to list social_accounts for {clean_uid}: {type(err).__name__}")
        raise HTTPException(status_code=503, detail="Social account service is temporarily unavailable.")

    results: List[dict] = []
    for row in rows:
        if str(row.get("user_id") or "").strip() != clean_uid:
            continue
        row_plat = str(row.get("platform") or "").strip().lower()
        if target_aliases is not None and row_plat not in target_aliases:
            continue
        if not include_unverified and row.get("verified") is not True:
            continue
        if not str(row.get("account_id") or "").strip():
            continue
        results.append(format_social_account_public(row))
    return results


def get_social_account_credentials(
    user_id: str,
    *,
    platform: str,
    account_id: Optional[str] = None,
    social_account_id: Optional[str] = None,
    allow_expired_access_token: bool = False,
    sb: Any = None,
) -> DecryptedTokenBundle:
    """Backend-only helper: fetch and decrypt an owned, active social account's OAuth tokens."""
    canonical_platform = normalize_social_platform(platform)
    aliases = _platform_db_aliases(canonical_platform)
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        raise HTTPException(status_code=401, detail="Not authenticated.")

    db = _get_db(sb)
    try:
        resp = db.table("social_accounts").select("*").eq("user_id", clean_uid).execute()
        rows = _extract_rows(resp)
    except Exception as err:
        logger.error(f"Failed to read social_accounts credentials for {clean_uid}: {type(err).__name__}")
        raise HTTPException(status_code=503, detail="Social account service is temporarily unavailable.")

    candidates = [
        r for r in rows
        if str(r.get("user_id") or "").strip() == clean_uid
        and str(r.get("platform") or "").strip().lower() in aliases
        and r.get("verified") is True
    ]
    if social_account_id:
        candidates = [r for r in candidates if str(r.get("id") or "").strip() == social_account_id.strip()]
    if account_id:
        candidates = [r for r in candidates if str(r.get("account_id") or "").strip() == account_id.strip()]

    if not candidates:
        raise HTTPException(status_code=404, detail="Connected social account not found.")

    target = candidates[0]
    token_status = str(target.get("token_status") or TokenStatus.NONE.value).strip().lower()
    if token_status == TokenStatus.REVOKED.value:
        raise HTTPException(status_code=401, detail="Social account authorization has been revoked. Please reconnect.")
    if token_status == TokenStatus.NONE.value and not target.get("encrypted_access_token"):
        raise HTTPException(
            status_code=400,
            detail="This account was verified via legacy bio code and has no OAuth credentials. Please connect via OAuth.",
        )

    enc_access = target.get("encrypted_access_token")
    enc_refresh = target.get("encrypted_refresh_token")
    if not enc_access and not (allow_expired_access_token and enc_refresh):
        raise HTTPException(status_code=401, detail="Social account OAuth token is unavailable. Please reconnect.")

    if not allow_expired_access_token and target.get("token_expires_at"):
        if is_token_expired(target.get("token_expires_at")):
            raise HTTPException(status_code=401, detail="Social account access token has expired.")

    try:
        dec_access: Optional[RedactedSecret] = decrypt_social_token_redacted(enc_access) if enc_access else None
        dec_refresh: Optional[RedactedSecret] = decrypt_social_token_redacted(enc_refresh) if enc_refresh else None
    except TokenEncryptionConfigError:
        logger.error("Token decryption failed: SOCIAL_TOKEN_ENCRYPTION_KEY is missing or invalid.")
        raise HTTPException(status_code=503, detail="Social token service is temporarily unavailable.")
    except TokenDecryptionError:
        logger.error(f"Token decryption failed for social_accounts id={target.get('id')}")
        raise HTTPException(status_code=401, detail="Stored social credentials are invalid. Please reconnect.")

    raw_scopes = target.get("scopes")
    scopes = [str(s) for s in raw_scopes] if isinstance(raw_scopes, list) else []

    return DecryptedTokenBundle(
        social_account_id=str(target.get("id") or ""),
        user_id=clean_uid,
        platform=canonical_platform,
        account_id=str(target.get("account_id") or ""),
        access_token=dec_access,
        refresh_token=dec_refresh,
        token_expires_at=target.get("token_expires_at"),
        token_status=token_status,
        scopes=scopes,
    )


def update_social_account_tokens(
    *,
    user_id: str,
    social_account_id: str,
    access_token: str,
    refresh_token: Optional[str] = None,
    expires_in_seconds: Optional[int] = None,
    token_expires_at: Optional[str] = None,
    scopes: Optional[List[str]] = None,
    now: Optional[datetime] = None,
    sb: Any = None,
) -> dict:
    """Encrypt and persist rotated OAuth tokens for an owned `social_accounts` row."""
    clean_uid = str(user_id or "").strip()
    clean_sa_id = str(social_account_id or "").strip()
    if not clean_uid or not clean_sa_id:
        raise HTTPException(status_code=400, detail="user_id and social_account_id are required.")

    ref_now = parse_utc_timestamp(now) or utc_now()
    ts_iso = ref_now.isoformat()

    try:
        enc_access = encrypt_social_token(access_token)
        enc_refresh = encrypt_social_token(refresh_token) if refresh_token else None
    except TokenEncryptionConfigError:
        raise HTTPException(status_code=503, detail="Social token encryption is not configured.")

    db = _get_db(sb)
    try:
        resp = db.table("social_accounts").select("*").eq("id", clean_sa_id).eq("user_id", clean_uid).execute()
        rows = _extract_rows(resp)
    except Exception as err:
        logger.error(f"Failed to load social_accounts row {clean_sa_id} for token update: {type(err).__name__}")
        raise HTTPException(status_code=503, detail="Social account service is temporarily unavailable.")

    if not rows:
        raise HTTPException(status_code=404, detail="Social account not found.")

    existing = rows[0]
    validate_token_status_transition(
        existing.get("token_status") or TokenStatus.ACTIVE.value,
        TokenStatus.ACTIVE.value,
    )

    resolved_expires = token_expires_at
    if not resolved_expires and expires_in_seconds is not None:
        resolved_expires = compute_token_expires_at(expires_in_seconds, now=ref_now)

    patch: Dict[str, Any] = {
        "encrypted_access_token": enc_access,
        "token_expires_at": resolved_expires,
        "token_refreshed_at": ts_iso,
        "token_status": TokenStatus.ACTIVE.value,
        "updated_at": ts_iso,
    }
    if enc_refresh is not None:
        patch["encrypted_refresh_token"] = enc_refresh
    if scopes is not None:
        patch["scopes"] = [str(s).strip() for s in scopes if str(s).strip()]

    try:
        db.table("social_accounts").update(patch).eq("id", clean_sa_id).eq("user_id", clean_uid).execute()
    except Exception as err:
        logger.error(f"Failed to persist rotated tokens for {clean_sa_id}: {type(err).__name__}")
        raise HTTPException(status_code=503, detail="Failed to update social account credentials.")

    invalidate_user_session_cache(user_id=clean_uid)
    return format_social_account_public({**existing, **patch})


async def refresh_social_account_with_handler(
    *,
    user_id: str,
    social_account_id: str,
    refresh_callback: TokenRefreshCallback,
    now: Optional[datetime] = None,
    force: bool = False,
    sb: Any = None,
) -> Dict[str, Any]:
    """Load an owned `social_accounts` row, execute platform refresh callback if eligible, and persist patch."""
    clean_uid = str(user_id or "").strip()
    clean_sa_id = str(social_account_id or "").strip()
    db = _get_db(sb)
    try:
        resp = db.table("social_accounts").select("*").eq("id", clean_sa_id).eq("user_id", clean_uid).execute()
        rows = _extract_rows(resp)
    except Exception as err:
        logger.error(f"Failed to load social_accounts {clean_sa_id} for refresh: {type(err).__name__}")
        raise HTTPException(status_code=503, detail="Social account service is temporarily unavailable.")

    if not rows:
        raise HTTPException(status_code=404, detail="Social account not found.")

    row = rows[0]
    outcome = await execute_token_refresh(row, refresh_callback, now=now, force=force)
    patch = outcome.get("patch") or {}
    if patch:
        try:
            db.table("social_accounts").update(patch).eq("id", clean_sa_id).eq("user_id", clean_uid).execute()
        except Exception as err:
            logger.error(f"Failed to save token refresh patch for {clean_sa_id}: {type(err).__name__}")
            raise HTTPException(status_code=503, detail="Failed to update refreshed token state.")
        invalidate_user_session_cache(user_id=clean_uid)
        row = {**row, **patch}

    return {
        "refreshed": outcome["refreshed"],
        "status": outcome["status"],
        "requires_reauth": outcome["requires_reauth"],
        "reason": outcome["reason"],
        "account": format_social_account_public(row),
    }


def disconnect_social_account(
    user_id: str,
    account_ref: str,
    *,
    platform: Optional[str] = None,
    now: Optional[datetime] = None,
    sb: Any = None,
) -> dict:
    """Soft-disconnect an owned social account, wiping stored OAuth tokens while preserving attribution."""
    clean_uid = str(user_id or "").strip()
    clean_ref = str(account_ref or "").strip()
    if not clean_uid:
        raise HTTPException(status_code=401, detail="Not authenticated.")
    if not clean_ref:
        raise HTTPException(status_code=400, detail="Account identifier is required.")

    target_aliases: Optional[tuple[str, ...]] = None
    if platform is not None:
        target_aliases = _platform_db_aliases(normalize_social_platform(platform))

    db = _get_db(sb)
    try:
        resp = db.table("social_accounts").select("*").eq("user_id", clean_uid).execute()
        rows = _extract_rows(resp)
    except Exception as err:
        logger.error(f"Failed to load social_accounts during disconnect for {clean_uid}: {type(err).__name__}")
        raise HTTPException(status_code=503, detail="Social account service is temporarily unavailable.")

    matched = [
        r for r in rows
        if str(r.get("user_id") or "").strip() == clean_uid
        and r.get("verified") is True
        and (target_aliases is None or str(r.get("platform") or "").strip().lower() in target_aliases)
        and (
            str(r.get("id") or "").strip() == clean_ref
            or str(r.get("account_id") or "").strip() == clean_ref
        )
    ]
    if not matched:
        raise HTTPException(status_code=404, detail="Connected social account not found.")

    ref_now = parse_utc_timestamp(now) or utc_now()
    ts_iso = ref_now.isoformat()
    touched_youtube = False

    for row in matched:
        sa_id = row.get("id")
        acc_id = str(row.get("account_id") or "").strip()
        row_plat = str(row.get("platform") or "").strip().lower()
        if row_plat in ("youtube", "yt"):
            touched_youtube = True

        had_oauth = (
            str(row.get("auth_method") or "").lower() == AuthMethod.OAUTH.value
            or bool(row.get("encrypted_access_token"))
            or bool(row.get("encrypted_refresh_token"))
            or str(row.get("token_status") or "").lower() in (
                TokenStatus.ACTIVE.value,
                TokenStatus.EXPIRED.value,
                TokenStatus.ERROR.value,
            )
        )
        patch: Dict[str, Any] = {
            "verified": False,
            "disconnected_at": ts_iso,
            "updated_at": ts_iso,
        }
        if had_oauth:
            patch.update(build_revoked_token_patch(now=ref_now))

        try:
            q = db.table("social_accounts").update(patch).eq("user_id", clean_uid)
            q = q.eq("id", sa_id) if sa_id else q.eq("account_id", acc_id)
            q.execute()
        except Exception as err:
            invalidate_user_session_cache(user_id=clean_uid)
            logger.error(f"Failed to disconnect social_accounts row for {clean_uid}: {type(err).__name__}")
            raise HTTPException(status_code=503, detail="Failed to disconnect social account.")

    if touched_youtube:
        _sync_youtube_mirror_for_user(clean_uid, sb=db)
    else:
        invalidate_user_session_cache(user_id=clean_uid)

    return {"ok": True, "disconnected_id": matched[0].get("id") or matched[0].get("account_id")}


# ---------------------------------------------------------------------------
# Reusable OAuth 2.0 CSRF State & Encrypted PKCE Nonce Management
# ---------------------------------------------------------------------------
def create_oauth_state_record(
    *,
    user_id: str,
    platform: str,
    code_verifier: Optional[str] = None,
    redirect_context: Optional[Dict[str, Any]] = None,
    ttl_seconds: int = DEFAULT_OAUTH_STATE_TTL_SECONDS,
    now: Optional[datetime] = None,
    sb: Any = None,
) -> Dict[str, str]:
    """Create a single-use, time-bounded CSRF `state` nonce in `public.social_verifications`."""
    canonical_platform = normalize_social_platform(platform)
    clean_uid = str(user_id or "").strip()
    if not clean_uid:
        raise HTTPException(status_code=401, detail="Not authenticated.")

    ref_now = parse_utc_timestamp(now) or utc_now()
    expires_at = (ref_now + timedelta(seconds=max(60, int(ttl_seconds)))).isoformat()
    state_token = secrets.token_urlsafe(32)

    meta: Dict[str, Any] = {}
    if isinstance(redirect_context, dict):
        meta["redirect_context"] = strip_sensitive_token_fields(redirect_context)

    if code_verifier:
        try:
            meta["encrypted_code_verifier"] = encrypt_social_token(code_verifier)
        except TokenEncryptionConfigError:
            raise HTTPException(
                status_code=503,
                detail="Social OAuth is temporarily unavailable due to server configuration.",
            )

    rec_id = new_id("sv")
    doc = {
        "id": rec_id,
        "user_id": clean_uid,
        "platform": canonical_platform,
        "verification_code": state_token,
        "channel_url": None,
        "status": "pending",
        "created_at": ref_now.isoformat(),
        "expires_at": expires_at,
        "consumed_at": None,
        "metadata": meta,
    }

    db = _get_db(sb)
    try:
        db.table("social_verifications").insert(doc).execute()
    except Exception as err:
        logger.error(f"Failed to persist OAuth state nonce for {clean_uid}: {type(err).__name__}")
        raise HTTPException(status_code=503, detail="Failed to initialize social OAuth session.")

    return {
        "verification_id": rec_id,
        "state": state_token,
        "expires_at": expires_at,
    }


def consume_oauth_state_record(
    *,
    state: str,
    expected_platform: str,
    expected_user_id: Optional[str] = None,
    now: Optional[datetime] = None,
    sb: Any = None,
) -> Dict[str, Any]:
    """Validate and consume a single-use OAuth `state` nonce, returning associated `user_id` & PKCE verifier."""
    canonical_platform = normalize_social_platform(expected_platform)
    clean_state = str(state or "").strip()
    if not clean_state or len(clean_state) < 16:
        raise HTTPException(status_code=400, detail="Invalid or missing OAuth state parameter.")

    db = _get_db(sb)
    try:
        resp = db.table("social_verifications").select("*").eq("verification_code", clean_state).execute()
        rows = _extract_rows(resp)
    except Exception as err:
        logger.error(f"Failed to lookup OAuth state in social_verifications: {type(err).__name__}")
        raise HTTPException(status_code=503, detail="Social OAuth verification service is temporarily unavailable.")

    if not rows:
        raise HTTPException(status_code=400, detail="Invalid or expired OAuth state.")

    rec = rows[0]
    if str(rec.get("status") or "").strip().lower() != "pending" or rec.get("consumed_at") is not None:
        raise HTTPException(status_code=400, detail="OAuth state has already been used.")

    rec_platform = str(rec.get("platform") or "").strip().lower()
    if rec_platform != canonical_platform:
        raise HTTPException(status_code=400, detail="OAuth state platform mismatch.")

    rec_uid = str(rec.get("user_id") or "").strip()
    if not rec_uid:
        raise HTTPException(status_code=400, detail="Invalid OAuth state record.")
    if expected_user_id and rec_uid != str(expected_user_id).strip():
        raise HTTPException(status_code=403, detail="OAuth state does not belong to the current user.")

    ref_now = parse_utc_timestamp(now) or utc_now()
    if is_token_expired(rec.get("expires_at"), skew_seconds=0, now=ref_now):
        try:
            db.table("social_verifications").update({"status": "expired"}).eq("id", rec.get("id")).execute()
        except Exception:
            pass
        raise HTTPException(status_code=400, detail="OAuth authorization session expired. Please try again.")

    consumed_iso = ref_now.isoformat()
    try:
        db.table("social_verifications").update({
            "status": "consumed",
            "consumed_at": consumed_iso,
        }).eq("id", rec.get("id")).eq("status", "pending").execute()
    except Exception as err:
        logger.error(f"Failed to mark OAuth state consumed: {type(err).__name__}")
        raise HTTPException(status_code=503, detail="Failed to finalize OAuth state verification.")

    raw_meta = rec.get("metadata") if isinstance(rec.get("metadata"), dict) else {}
    code_verifier: Optional[RedactedSecret] = None
    enc_verifier = raw_meta.get("encrypted_code_verifier")
    if enc_verifier:
        try:
            code_verifier = RedactedSecret(decrypt_social_token(enc_verifier))
        except (TokenEncryptionConfigError, TokenDecryptionError):
            raise HTTPException(status_code=503, detail="Failed to decrypt OAuth PKCE session verifier.")

    return {
        "verification_id": rec.get("id"),
        "user_id": rec_uid,
        "platform": canonical_platform,
        "code_verifier": code_verifier,
        "redirect_context": strip_sensitive_token_fields(raw_meta.get("redirect_context") or {}),
    }
