# backend/services/instagram_oauth.py
"""Instagram API with Unified Login (Meta Graph API) OAuth, discovery & analytics adapter.

Architecture (official Meta Unified Login / Facebook Login for Business):
- Authorization dialog: https://www.facebook.com/dialog/oauth (with `config_id`)
- Code exchange:        GET https://graph.facebook.com/{version}/oauth/access_token
- Token inspection:     GET https://graph.facebook.com/{version}/debug_token
- Asset discovery:      GET https://graph.facebook.com/{version}/me?fields=id,name,client_business_id
                        GET https://graph.facebook.com/{version}/me/assigned_instagram_accounts
                        (with fallback to granular_scopes target_ids, then me/accounts)
- Profile & media:      GET https://graph.facebook.com/{version}/{ig-user-id}
                        GET https://graph.facebook.com/{version}/{ig-user-id}/media
- Media insights:       GET https://graph.facebook.com/{version}/{ig-media-id}/insights
- Account insights:     GET https://graph.facebook.com/{version}/{ig-user-id}/insights
- Remote revocation:    DELETE https://graph.facebook.com/{version}/me/permissions

Built on Phase 1 shared infrastructure:
- `services.social_token_crypto` (Fernet encryption, RedactedSecret, fail-closed config)
- `services.social_token_lifecycle` (System-User & expiring token lifecycle + error classification)
- `services.social_accounts` (1-to-1 ownership, encrypted storage, single-use CSRF state)

Guarantees:
- Each editor authorizes their own Instagram professional assets through Meta's dialog.
  No global founder system-user token is assumed or shared across editors.
- Unavailable metrics are preserved as `None` (never fabricated zeros).
- Tokens and app secrets never reach frontend responses or logs.
- Meta deauthorize / data-deletion callbacks are authenticated with HMAC-SHA256 `signed_request`.
"""
import asyncio
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlencode

import httpx
from fastapi import HTTPException

from deps import add_notification, check_email_allowed, invalidate_user_session_cache, logger, new_id, now_iso
from services.social_accounts import (
    _extract_rows,
    _get_db,
    check_social_account_ownership,
    connect_social_account,
    consume_oauth_state_record,
    create_oauth_state_record,
    disconnect_social_account,
    get_social_account_credentials,
    refresh_social_account_with_handler,
)
from services.social_token_crypto import (
    RedactedSecret,
    decrypt_social_token_redacted,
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

INSTAGRAM_UNIFIED_AUTHORIZE_URL = "https://www.facebook.com/dialog/oauth"
INSTAGRAM_GRAPH_HOST = "https://graph.facebook.com"
DEFAULT_INSTAGRAM_GRAPH_API_VERSION = "v27.0"
INSTAGRAM_GRAPH_API_BASE = f"{INSTAGRAM_GRAPH_HOST}/{DEFAULT_INSTAGRAM_GRAPH_API_VERSION}"

_GRAPH_VERSION_RE = re.compile(r"^v\d+\.\d+$")

INSTAGRAM_UNIFIED_BASIC_SCOPE = "instagram_basic"
INSTAGRAM_UNIFIED_INSIGHTS_SCOPE = "instagram_manage_insights"
INSTAGRAM_UNIFIED_SCOPES: Tuple[str, ...] = (
    INSTAGRAM_UNIFIED_BASIC_SCOPE,
    INSTAGRAM_UNIFIED_INSIGHTS_SCOPE,
)

# `account_type` is intentionally NOT requested on graph.facebook.com/{ig-user-id}:
# IGUser nodes reject `account_type` with Meta error #100.
IG_USER_PROFILE_FIELDS = (
    "id,ig_id,username,name,profile_picture_url,followers_count,follows_count,"
    "media_count,biography,website"
)
MEDIA_FIELDS = (
    "id,caption,media_type,media_product_type,permalink,shortcode,thumbnail_url,"
    "timestamp,like_count,comments_count,username,owner"
)
MEDIA_INSIGHT_METRICS: Tuple[str, ...] = ("views", "reach", "shares", "saved")
ACCOUNT_INSIGHT_METRICS: Tuple[str, ...] = ("views", "reach", "follower_count")
MAX_METRIC_HISTORY_ENTRIES = 200
DEFAULT_RETRY_STATUS_CODES = frozenset({429, 500, 502, 503, 504})
DEFAULT_RATE_LIMIT_CODES = frozenset({4, 17, 32, 613})
DEFAULT_TRANSIENT_META_CODES = frozenset({1, 2})
DEFAULT_EXPIRING_USER_TOKEN_SECONDS = 5184000  # 60 days when finite


class InstagramGraphError(Exception):
    """Raised for non-success Meta Graph API responses (never contains tokens)."""

    def __init__(
        self,
        message: str,
        *,
        status_code: Optional[int] = None,
        code: Optional[int] = None,
        subcode: Optional[int] = None,
        is_rate_limited: bool = False,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.subcode = subcode
        self.is_rate_limited = is_rate_limited


# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
def get_instagram_graph_api_version() -> str:
    raw = (os.environ.get("INSTAGRAM_GRAPH_API_VERSION") or "").strip()
    if raw and _GRAPH_VERSION_RE.fullmatch(raw):
        return raw
    return DEFAULT_INSTAGRAM_GRAPH_API_VERSION


def get_instagram_graph_api_base() -> str:
    return f"{INSTAGRAM_GRAPH_HOST}/{get_instagram_graph_api_version()}"


def get_instagram_oauth_config() -> Dict[str, str]:
    app_id = (os.environ.get("INSTAGRAM_APP_ID") or "").strip()
    app_secret = (os.environ.get("INSTAGRAM_APP_SECRET") or "").strip()
    config_id = (os.environ.get("INSTAGRAM_CONFIG_ID") or "").strip()
    redirect_uri = (os.environ.get("INSTAGRAM_REDIRECT_URI") or "").strip()
    if not app_id or not app_secret or not config_id or not redirect_uri:
        logger.error(
            "Instagram Unified Login rejected: INSTAGRAM_APP_ID / SECRET / CONFIG_ID / REDIRECT_URI not configured."
        )
        raise HTTPException(
            status_code=503,
            detail="Instagram connection is not configured on the server yet.",
        )
    if not is_token_encryption_configured():
        logger.error("Instagram Unified Login rejected: SOCIAL_TOKEN_ENCRYPTION_KEY is missing or invalid.")
        raise HTTPException(status_code=503, detail="Social token encryption is not configured on the server.")
    return {
        "app_id": app_id,
        "app_secret": app_secret,
        "config_id": config_id,
        "redirect_uri": redirect_uri,
        "graph_api_version": get_instagram_graph_api_version(),
    }


def is_instagram_oauth_configured() -> bool:
    try:
        get_instagram_oauth_config()
        return True
    except HTTPException:
        return False


# ---------------------------------------------------------------------------
# Unified Graph API Provider Adapter (retries, rate limits, pagination)
# ---------------------------------------------------------------------------
def _compute_backoff_delay(resp: Optional[httpx.Response], attempt: int, base_delay: float) -> float:
    if resp is not None:
        retry_after = (resp.headers.get("retry-after") or "").strip()
        if retry_after:
            try:
                return min(1.0, max(0.0, float(retry_after)))
            except ValueError:
                pass
    return min(1.0, max(0.0, base_delay * (2 ** attempt)))


def _parse_graph_error(resp: httpx.Response) -> InstagramGraphError:
    try:
        payload = resp.json()
    except Exception:
        payload = {}
    err = payload.get("error") if isinstance(payload, dict) and isinstance(payload.get("error"), dict) else {}
    code = err.get("code") if isinstance(err.get("code"), int) else None
    subcode = err.get("error_subcode") if isinstance(err.get("error_subcode"), int) else None
    is_rl = resp.status_code == 429 or (code in DEFAULT_RATE_LIMIT_CODES)
    return InstagramGraphError(
        str(err.get("message") or f"Meta Graph API HTTP {resp.status_code}")[:200],
        status_code=resp.status_code,
        code=code,
        subcode=subcode,
        is_rate_limited=is_rl,
    )


async def graph_get(
    path: str,
    access_token: Optional[str],
    params: Optional[dict] = None,
    *,
    max_retries: int = 2,
    retry_base_delay: float = 0.05,
) -> dict:
    """GET a Meta Graph API path with Bearer auth (unless `access_token` is supplied in params)."""
    base = get_instagram_graph_api_base()
    url = path if path.startswith("http") else f"{base}/{path.lstrip('/')}"
    req_params = dict(params or {})
    headers: Dict[str, str] = {}
    if access_token and "access_token" not in req_params:
        headers["Authorization"] = f"Bearer {access_token}"

    last_exc: Optional[InstagramGraphError] = None
    attempts = max(1, int(max_retries) + 1)
    for attempt in range(attempts):
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.get(url, params=req_params, headers=headers)
        except httpx.TimeoutException:
            last_exc = InstagramGraphError("Meta Graph API request timed out.", status_code=504)
            if attempt + 1 < attempts:
                await asyncio.sleep(_compute_backoff_delay(None, attempt, retry_base_delay))
                continue
            raise last_exc
        except Exception as exc:
            last_exc = InstagramGraphError(f"Meta Graph API request failed ({type(exc).__name__}).", status_code=502)
            if attempt + 1 < attempts:
                await asyncio.sleep(_compute_backoff_delay(None, attempt, retry_base_delay))
                continue
            raise last_exc

        if resp.status_code == 200:
            try:
                payload = resp.json()
            except Exception:
                payload = {}
            return payload if isinstance(payload, dict) else {}

        err = _parse_graph_error(resp)
        last_exc = err
        # Never retry auth revocations (190) or bad parameter / missing object errors (100).
        retryable = (
            err.status_code in DEFAULT_RETRY_STATUS_CODES
            or err.is_rate_limited
            or (err.code in DEFAULT_TRANSIENT_META_CODES)
        )
        if err.code in (100, 190) or err.status_code in (400, 401, 403, 404) and not err.is_rate_limited:
            retryable = False
        if retryable and attempt + 1 < attempts:
            await asyncio.sleep(_compute_backoff_delay(resp, attempt, retry_base_delay))
            continue
        raise err

    raise last_exc or InstagramGraphError("Meta Graph API request failed.", status_code=502)


async def graph_delete(path: str, access_token: str, params: Optional[dict] = None) -> dict:
    """DELETE a Meta Graph API edge/node using Bearer authentication."""
    base = get_instagram_graph_api_base()
    url = path if path.startswith("http") else f"{base}/{path.lstrip('/')}"
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.delete(
                url,
                params=params or {},
                headers={"Authorization": f"Bearer {access_token}"},
            )
    except httpx.TimeoutException:
        raise InstagramGraphError("Meta Graph API DELETE timed out.", status_code=504)
    except Exception as exc:
        raise InstagramGraphError(f"Meta Graph API DELETE failed ({type(exc).__name__}).", status_code=502)

    if resp.status_code != 200:
        raise _parse_graph_error(resp)
    try:
        payload = resp.json()
    except Exception:
        payload = {}
    return payload if isinstance(payload, dict) else {}


async def graph_paginate(
    path: str,
    access_token: str,
    params: Optional[dict] = None,
    *,
    after: Optional[str] = None,
    max_pages: int = 3,
) -> Dict[str, Any]:
    """Fetch cursor-paginated Graph API edges safely (guards against duplicate cursor loops)."""
    items: List[dict] = []
    seen_cursors = set()
    cursor: Optional[str] = (after or "").strip() or None
    if cursor:
        seen_cursors.add(cursor)
    next_cursor: Optional[str] = None

    for _ in range(max(1, int(max_pages))):
        page_params = dict(params or {})
        if cursor:
            page_params["after"] = cursor
        payload = await graph_get(path, access_token, page_params)
        data = payload.get("data")
        if isinstance(data, list):
            items.extend(row for row in data if isinstance(row, dict))

        paging = payload.get("paging") if isinstance(payload.get("paging"), dict) else {}
        cursors = paging.get("cursors") if isinstance(paging.get("cursors"), dict) else {}
        after_cursor = str(cursors.get("after") or "").strip() or None
        has_next = bool(paging.get("next"))

        if has_next and after_cursor and after_cursor not in seen_cursors:
            seen_cursors.add(after_cursor)
            cursor = after_cursor
            next_cursor = after_cursor
            continue
        next_cursor = None
        break

    return {"items": items, "next_cursor": next_cursor}


def _graph_error_to_http(exc: InstagramGraphError) -> HTTPException:
    if exc.code == 190 or exc.status_code == 401:
        return HTTPException(
            status_code=401,
            detail="Your Instagram connection expired or was revoked. Please reconnect Instagram.",
        )
    if exc.is_rate_limited or exc.status_code == 429 or (exc.code in DEFAULT_RATE_LIMIT_CODES):
        return HTTPException(
            status_code=502,
            detail="Meta is rate limiting requests right now. Please try again shortly.",
        )
    return HTTPException(status_code=502, detail="Failed to retrieve data from Instagram.")


# ---------------------------------------------------------------------------
# Unified Login OAuth Start, Code Exchange, debug_token & Asset Discovery
# ---------------------------------------------------------------------------
def start_instagram_oauth_flow(
    *,
    user_id: str,
    frontend_origin: Optional[str] = None,
    return_path: str = "/app/social-verification",
    sb: Any = None,
) -> Dict[str, Any]:
    cfg = get_instagram_oauth_config()
    safe_return = (
        return_path if isinstance(return_path, str) and return_path.startswith("/") else "/app/social-verification"
    )
    state_rec = create_oauth_state_record(
        user_id=user_id,
        platform="instagram",
        redirect_context={"frontend_origin": (frontend_origin or "").strip(), "return_path": safe_return},
        sb=sb,
    )
    params = {
        "client_id": cfg["app_id"],
        "config_id": cfg["config_id"],
        "redirect_uri": cfg["redirect_uri"],
        "response_type": "code",
        "override_default_response_type": "true",
        "state": state_rec["state"],
    }
    return {
        "authorization_url": f"{INSTAGRAM_UNIFIED_AUTHORIZE_URL}?{urlencode(params)}",
        "expires_at": state_rec["expires_at"],
    }


def _clean_auth_code(code: str) -> str:
    return re.sub(r"#_+$", "", (code or "").strip())


def _extract_granular_target_ids(debug_data: dict, scope_name: str) -> List[str]:
    out: List[str] = []
    raw_granular = debug_data.get("granular_scopes")
    if not isinstance(raw_granular, list):
        return out
    for entry in raw_granular:
        if not isinstance(entry, dict):
            continue
        if str(entry.get("scope") or "").strip() != scope_name:
            continue
        for tid in (entry.get("target_ids") or []):
            val = str(tid or "").strip()
            if val and val not in out:
                out.append(val)
    return out


async def exchange_instagram_code_for_token(code: str) -> Dict[str, Any]:
    """Exchange OAuth code via Graph API `GET /oauth/access_token` and inspect via `/debug_token`."""
    cfg = get_instagram_oauth_config()
    clean_code = _clean_auth_code(code)
    if not clean_code:
        raise HTTPException(status_code=400, detail="Missing authorization code.")

    try:
        tok_payload = await graph_get(
            "oauth/access_token",
            None,
            {
                "client_id": cfg["app_id"],
                "client_secret": cfg["app_secret"],
                "redirect_uri": cfg["redirect_uri"],
                "code": clean_code,
            },
            max_retries=1,
        )
    except InstagramGraphError as exc:
        logger.warning(f"Unified Login code exchange rejected (HTTP {exc.status_code}, code={exc.code}).")
        if exc.status_code in (502, 503, 504) or exc.is_rate_limited:
            raise HTTPException(status_code=502, detail="Could not reach Meta to complete authorization.")
        raise HTTPException(
            status_code=400,
            detail="Authorization code was rejected or expired. Please try connecting Instagram again.",
        )

    access_token = str(tok_payload.get("access_token") or "").strip()
    if not access_token:
        raise HTTPException(status_code=400, detail="Meta did not return an access token. Please try again.")

    raw_expires_in = tok_payload.get("expires_in")
    expires_in_seconds: Optional[int] = None
    if raw_expires_in is not None:
        try:
            parsed_exp = int(raw_expires_in)
            if parsed_exp > 0:
                expires_in_seconds = max(60, parsed_exp)
        except (TypeError, ValueError):
            expires_in_seconds = None

    token_kind = "SYSTEM_USER"
    non_expiring = False
    token_expires_at: Optional[str] = None
    system_user_id = ""
    granted_scopes: List[str] = []
    granular_target_ids: List[str] = []

    try:
        dbg_payload = await graph_get(
            "debug_token",
            None,
            {
                "input_token": access_token,
                "access_token": f"{cfg['app_id']}|{cfg['app_secret']}",
            },
            max_retries=1,
        )
        dbg_data = dbg_payload.get("data") if isinstance(dbg_payload.get("data"), dict) else {}
    except InstagramGraphError as exc:
        logger.warning(f"Meta /debug_token unavailable (HTTP {exc.status_code}); proceeding with asset discovery.")
        dbg_data = {}

    if dbg_data:
        if dbg_data.get("is_valid") is False:
            raise HTTPException(status_code=400, detail="Returned Meta access token is invalid. Please reconnect.")
        dbg_app_id = str(dbg_data.get("app_id") or "").strip()
        if dbg_app_id and dbg_app_id != cfg["app_id"]:
            logger.error("Meta /debug_token app_id mismatch detected.")
            raise HTTPException(status_code=400, detail="Returned Meta token does not belong to this application.")

        raw_type = str(dbg_data.get("type") or "").strip().upper()
        if raw_type:
            token_kind = raw_type
        system_user_id = str(dbg_data.get("user_id") or "").strip()

        raw_scopes = dbg_data.get("scopes")
        if isinstance(raw_scopes, list):
            granted_scopes = [str(s).strip() for s in raw_scopes if str(s).strip()]
        granular_target_ids = _extract_granular_target_ids(dbg_data, INSTAGRAM_UNIFIED_BASIC_SCOPE)

        if "expires_at" in dbg_data and dbg_data.get("expires_at") is not None:
            try:
                exp_ts = int(dbg_data["expires_at"])
            except (TypeError, ValueError):
                exp_ts = -1
            if exp_ts == 0:
                non_expiring = True
                expires_in_seconds = None
                token_expires_at = None
            elif exp_ts > 0:
                token_expires_at = datetime.fromtimestamp(exp_ts, tz=timezone.utc).isoformat()
                expires_in_seconds = None

    if granted_scopes and INSTAGRAM_UNIFIED_BASIC_SCOPE not in granted_scopes:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Instagram authorization is missing required permission '{INSTAGRAM_UNIFIED_BASIC_SCOPE}'. "
                "Please approve Instagram basic access and try again."
            ),
        )

    if not granted_scopes:
        granted_scopes = list(INSTAGRAM_UNIFIED_SCOPES)
    if not token_expires_at and expires_in_seconds is None and token_kind == "SYSTEM_USER":
        non_expiring = True

    return {
        "access_token": access_token,
        "token_kind": token_kind,
        "non_expiring": non_expiring,
        "expires_in_seconds": expires_in_seconds,
        "token_expires_at": token_expires_at,
        "system_user_id": system_user_id,
        "scopes": granted_scopes,
        "granular_target_ids": granular_target_ids,
        "config_id": cfg["config_id"],
        "graph_api_version": cfg["graph_api_version"],
    }


def _int_or_none(v: Any) -> Optional[int]:
    if v is None or isinstance(v, bool):
        return None
    try:
        return max(0, int(v))
    except (TypeError, ValueError):
        return None


async def discover_authorized_instagram_accounts(
    access_token: str,
    *,
    granular_target_ids: Optional[List[str]] = None,
) -> List[Dict[str, Any]]:
    """Discover Instagram Professional accounts shared via the authorized Unified Login token."""
    system_user_id = ""
    client_business_id = ""
    try:
        me_payload = await graph_get("me", access_token, {"fields": "id,name,client_business_id"}, max_retries=1)
        system_user_id = str(me_payload.get("id") or "").strip()
        client_business_id = str(me_payload.get("client_business_id") or "").strip()
    except InstagramGraphError as exc:
        logger.warning(f"Meta /me lookup failed during asset discovery (HTTP {exc.status_code}).")

    ig_ids: List[str] = []

    # 1. Primary Unified Login edge: /me/assigned_instagram_accounts
    try:
        assigned = await graph_paginate(
            "me/assigned_instagram_accounts",
            access_token,
            {"fields": "id,username", "limit": 50},
            max_pages=5,
        )
        for item in assigned["items"]:
            ig_id = str(item.get("id") or "").strip()
            if ig_id and ig_id not in ig_ids:
                ig_ids.append(ig_id)
    except InstagramGraphError as exc:
        if exc.code == 190 or exc.status_code == 401:
            raise _graph_error_to_http(exc)
        logger.warning(f"assigned_instagram_accounts unavailable (HTTP {exc.status_code}, code={exc.code}).")

    # 2. Fallback 1: granular_scopes target_ids from /debug_token
    if not ig_ids and granular_target_ids:
        for tid in granular_target_ids:
            val = str(tid or "").strip()
            if val and val not in ig_ids:
                ig_ids.append(val)

    # 3. Fallback 2: /me/accounts instagram_business_account (if client linked via Page)
    if not ig_ids:
        try:
            acct_page = await graph_get(
                "me/accounts",
                access_token,
                {"fields": "id,name,instagram_business_account{id,username}", "limit": 50},
                max_retries=1,
            )
            for pg in (acct_page.get("data") or []):
                if not isinstance(pg, dict):
                    continue
                iba = pg.get("instagram_business_account")
                if isinstance(iba, dict) and iba.get("id"):
                    ig_id = str(iba["id"]).strip()
                    if ig_id and ig_id not in ig_ids:
                        ig_ids.append(ig_id)
        except InstagramGraphError:
            pass

    if not ig_ids:
        raise HTTPException(
            status_code=400,
            detail=(
                "No Instagram Professional account was shared during authorization. Please select at least one "
                "Instagram Creator or Business account in the Meta dialog and try again."
            ),
        )

    profiles: List[Dict[str, Any]] = []
    for ig_id in ig_ids:
        try:
            payload = await graph_get(ig_id, access_token, {"fields": IG_USER_PROFILE_FIELDS})
        except InstagramGraphError as exc:
            logger.warning(f"IGUser profile lookup failed for {ig_id} (HTTP {exc.status_code}).")
            raise _graph_error_to_http(exc)

        account_id = str(payload.get("id") or ig_id).strip()
        username = str(payload.get("username") or "").strip().lstrip("@")
        profiles.append({
            "account_id": account_id,
            "ig_legacy_id": str(payload.get("ig_id") or "").strip() or None,
            "handle": username,
            "name": str(payload.get("name") or username or account_id).strip(),
            "account_type": str(payload.get("account_type") or "PROFESSIONAL").strip().upper(),
            "avatar_url": payload.get("profile_picture_url"),
            "followers_count": _int_or_none(payload.get("followers_count")),
            "follows_count": _int_or_none(payload.get("follows_count")),
            "media_count": _int_or_none(payload.get("media_count")),
            "biography": payload.get("biography"),
            "website": payload.get("website"),
            "system_user_id": system_user_id or None,
            "client_business_id": client_business_id or None,
        })

    return profiles


async def complete_instagram_oauth_callback(*, code: str, state: str, sb: Any = None) -> Dict[str, Any]:
    consumed = consume_oauth_state_record(state=state, expected_platform="instagram", sb=sb)
    user_id = consumed["user_id"]
    redirect_ctx = consumed.get("redirect_context") or {}

    db = _get_db(sb)
    try:
        u_resp = db.table("users").select("user_id, email, role").eq("user_id", user_id).maybe_single().execute()
        u_rows = _extract_rows(u_resp)
    except Exception as exc:
        logger.error(f"Failed to verify user during Instagram OAuth callback ({user_id}): {type(exc).__name__}")
        raise HTTPException(status_code=503, detail="Authentication service is temporarily unavailable.")
    if not u_rows:
        raise HTTPException(status_code=404, detail="User account not found.")
    check_email_allowed(u_rows[0].get("email"))

    tok = await exchange_instagram_code_for_token(code)
    profiles = await discover_authorized_instagram_accounts(
        tok["access_token"],
        granular_target_ids=tok.get("granular_target_ids"),
    )

    # Check ownership conflicts on ALL discovered assets BEFORE performing any writes.
    for prof in profiles:
        check_social_account_ownership(
            platform="instagram",
            account_id=prof["account_id"],
            requesting_user_id=user_id,
            sb=sb,
        )

    connected: List[dict] = []
    for prof in profiles:
        meta = {
            "ig_user_id": prof["account_id"],
            "ig_legacy_id": prof.get("ig_legacy_id"),
            "system_user_id": prof.get("system_user_id") or tok.get("system_user_id") or None,
            "client_business_id": prof.get("client_business_id"),
            "token_kind": tok["token_kind"],
            "non_expiring": bool(tok["non_expiring"]),
            "config_id": tok["config_id"],
            "graph_api_version": tok["graph_api_version"],
            "followers_count": prof.get("followers_count"),
            "follows_count": prof.get("follows_count"),
            "media_count": prof.get("media_count"),
            "biography": prof.get("biography"),
            "website": prof.get("website"),
            "insights_enabled": INSTAGRAM_UNIFIED_INSIGHTS_SCOPE in tok["scopes"],
        }
        saved = connect_social_account(
            user_id=user_id,
            platform="instagram",
            account_id=prof["account_id"],
            account_name=prof["name"],
            account_handle=prof["handle"],
            avatar_url=prof["avatar_url"],
            access_token=tok["access_token"],
            expires_in_seconds=tok["expires_in_seconds"],
            token_expires_at=tok["token_expires_at"],
            scopes=tok["scopes"],
            account_type=prof["account_type"],
            account_metadata=meta,
            auth_method=AuthMethod.OAUTH.value,
            sb=sb,
        )
        connected.append(saved)

    first = connected[0]
    label = first.get("account_handle") or first.get("account_id")
    add_notification(
        user_id=user_id,
        n_type="SOCIAL_VERIFIED",
        title="Instagram Account Connected",
        description=(
            f"Connected {len(connected)} Instagram accounts."
            if len(connected) > 1
            else f"Your Instagram account '@{label}' was connected."
        ),
        related_entity={"type": "social", "platform": "instagram", "account_id": first.get("account_id")},
    )
    return {"ok": True, "account": first, "accounts": connected, "redirect_context": redirect_ctx}


# ---------------------------------------------------------------------------
# Token Lifecycle, Refresh & Safe Disconnection
# ---------------------------------------------------------------------------
async def instagram_token_refresh_callback(bundle: DecryptedTokenBundle) -> RefreshedTokenPayload:
    """Exchange a finite-lived Meta Graph API token via `fb_exchange_token`."""
    if bundle.access_token is None:
        raise ProviderTokenRefreshError("No Instagram access token stored.", status_code=401, error_code="190")
    cfg = get_instagram_oauth_config()
    try:
        payload = await graph_get(
            "oauth/access_token",
            None,
            {
                "grant_type": "fb_exchange_token",
                "client_id": cfg["app_id"],
                "client_secret": cfg["app_secret"],
                "fb_exchange_token": bundle.access_token.get_secret_value(),
            },
            max_retries=1,
        )
    except InstagramGraphError as exc:
        raise ProviderTokenRefreshError(
            "Meta rejected token refresh.",
            status_code=exc.status_code,
            error_code=str(exc.code) if exc.code is not None else None,
            error_subcode=exc.subcode,
        )

    new_token = str(payload.get("access_token") or "").strip()
    if not new_token:
        raise ProviderTokenRefreshError("Meta did not return a refreshed access token.", status_code=502)
    try:
        expires_in = int(payload.get("expires_in") or DEFAULT_EXPIRING_USER_TOKEN_SECONDS)
    except (TypeError, ValueError):
        expires_in = DEFAULT_EXPIRING_USER_TOKEN_SECONDS
    return RefreshedTokenPayload(access_token=new_token, expires_in_seconds=max(60, expires_in))


async def get_valid_instagram_access_token(
    *,
    user_id: str,
    account_id: Optional[str] = None,
    sb: Any = None,
) -> Tuple[dict, RedactedSecret]:
    """Resolve an editor's connected Instagram account and return its decrypted token."""
    db = _get_db(sb)
    try:
        rows = _extract_rows(db.table("social_accounts").select("*").eq("user_id", user_id).execute())
    except Exception as exc:
        logger.error(f"Failed to query social_accounts for Instagram token ({user_id}): {type(exc).__name__}")
        raise HTTPException(status_code=503, detail="Social account service is temporarily unavailable.")

    ig_rows = [
        r for r in rows
        if str(r.get("user_id") or "").strip() == user_id
        and str(r.get("platform") or "").strip().lower() == "instagram"
        and r.get("verified") is True
    ]
    if account_id:
        ref = str(account_id).strip()
        ig_rows = [
            r for r in ig_rows
            if str(r.get("account_id") or "").strip() == ref or str(r.get("id") or "").strip() == ref
        ]
    if not ig_rows:
        raise HTTPException(status_code=404, detail="Connected Instagram account not found.")

    target = ig_rows[0]
    elig = evaluate_refresh_eligibility(target)
    if elig.eligible:
        out = await refresh_social_account_with_handler(
            user_id=user_id,
            social_account_id=str(target.get("id") or ""),
            refresh_callback=instagram_token_refresh_callback,
            sb=sb,
        )
        if not out["refreshed"] and out.get("requires_reauth"):
            raise HTTPException(
                status_code=401,
                detail="Your Instagram connection expired or was revoked. Please reconnect Instagram.",
            )
    elif elig.requires_reauth:
        raise HTTPException(
            status_code=401,
            detail="Your Instagram connection expired or was revoked. Please reconnect Instagram.",
        )

    bundle = get_social_account_credentials(
        user_id,
        platform="instagram",
        social_account_id=str(target.get("id") or ""),
        sb=sb,
    )
    if bundle.access_token is None:
        raise HTTPException(status_code=401, detail="Instagram access token is unavailable. Please reconnect.")

    fresh_rows = _extract_rows(db.table("social_accounts").select("*").eq("id", str(target.get("id") or "")).execute())
    return (fresh_rows[0] if fresh_rows else target), bundle.access_token


async def proactively_refresh_expiring_instagram_tokens(*, sb: Any = None) -> Dict[str, int]:
    """Refresh only eligible expiring Instagram tokens; non-expiring SUATs are untouched."""
    db = _get_db(sb)
    stats = {"checked": 0, "refreshed": 0, "failed": 0}
    try:
        rows = _extract_rows(db.table("social_accounts").select("*").eq("platform", "instagram").execute())
    except Exception as exc:
        logger.warning(f"Instagram proactive refresh scan failed ({type(exc).__name__}).")
        return stats
    for row in rows:
        if row.get("verified") is not True:
            continue
        stats["checked"] += 1
        try:
            if not evaluate_refresh_eligibility(row).eligible:
                continue
            out = await refresh_social_account_with_handler(
                user_id=str(row.get("user_id") or ""),
                social_account_id=str(row.get("id") or ""),
                refresh_callback=instagram_token_refresh_callback,
                sb=sb,
            )
            stats["refreshed" if out.get("refreshed") else "failed"] += 1
        except Exception as exc:
            stats["failed"] += 1
            logger.warning(f"Instagram proactive refresh failed ({type(exc).__name__}).")
    return stats


async def disconnect_instagram_account(
    user_id: str,
    account_ref: str,
    *,
    sb: Any = None,
) -> Dict[str, Any]:
    """Disconnect an Instagram account, revoking remote permissions only when no sibling shares the SUAT."""
    db = _get_db(sb)
    clean_uid = str(user_id or "").strip()
    clean_ref = str(account_ref or "").strip()
    remote_revoked = False

    try:
        rows = _extract_rows(db.table("social_accounts").select("*").eq("user_id", clean_uid).execute())
    except Exception as exc:
        logger.error(f"Failed to query social_accounts during Instagram disconnect: {type(exc).__name__}")
        raise HTTPException(status_code=503, detail="Social account service is temporarily unavailable.")

    ig_active = [
        r for r in rows
        if str(r.get("user_id") or "").strip() == clean_uid
        and str(r.get("platform") or "").strip().lower() == "instagram"
        and r.get("verified") is True
    ]
    target = next(
        (
            r for r in ig_active
            if str(r.get("id") or "").strip() == clean_ref or str(r.get("account_id") or "").strip() == clean_ref
        ),
        None,
    )

    if target is not None:
        t_meta = target.get("account_metadata") if isinstance(target.get("account_metadata"), dict) else {}
        t_suid = str(t_meta.get("system_user_id") or "").strip()
        shares_suat = False
        if t_suid:
            for other in ig_active:
                if other.get("id") == target.get("id"):
                    continue
                o_meta = other.get("account_metadata") if isinstance(other.get("account_metadata"), dict) else {}
                if str(o_meta.get("system_user_id") or "").strip() == t_suid:
                    shares_suat = True
                    break

        enc_tok = target.get("encrypted_access_token")
        if not shares_suat and enc_tok:
            try:
                tok_secret = decrypt_social_token_redacted(enc_tok)
                await graph_delete("me/permissions", tok_secret.get_secret_value())
                remote_revoked = True
            except Exception as exc:
                # Best-effort remote revocation must never block local disconnection/token wipe.
                logger.warning(f"Remote Meta permission revocation skipped ({type(exc).__name__}).")

    res = disconnect_social_account(clean_uid, clean_ref, platform="instagram", sb=sb)
    return {**res, "remote_revoked": remote_revoked}


# ---------------------------------------------------------------------------
# Reel Discovery (paginated /{ig-user-id}/media) & Structured Analytics
# ---------------------------------------------------------------------------
def is_reel_media(item: dict) -> bool:
    return str(item.get("media_product_type") or "").strip().upper() == "REELS"


def media_belongs_to_account(item: dict, ig_account_id: str) -> bool:
    """Verify `owner.id` matches `ig_account_id` when Meta includes the `owner` object."""
    owner = item.get("owner")
    if isinstance(owner, dict) and owner.get("id"):
        return str(owner["id"]).strip() == str(ig_account_id or "").strip()
    return True


def _int0(v: Any) -> int:
    try:
        return max(0, int(v or 0))
    except (TypeError, ValueError):
        return 0


def format_reel(item: dict, account_id: Optional[str] = None) -> dict:
    caption = str(item.get("caption") or "").strip()
    mf = extract_media_field_metrics(item)
    return {
        "media_id": str(item.get("id") or ""),
        "shortcode": item.get("shortcode"),
        "permalink": item.get("permalink"),
        "caption": caption,
        "title": (
            caption.splitlines()[0][:120]
            if caption
            else f"Instagram Reel {item.get('shortcode') or item.get('id')}"
        ),
        "thumbnail_url": item.get("thumbnail_url"),
        "published_at": item.get("timestamp"),
        "likes": _int0(mf["likes"]),
        "comments": _int0(mf["comments"]),
        "like_count": mf["likes"],
        "comments_count": mf["comments"],
        "media_product_type": item.get("media_product_type"),
        "media_type": item.get("media_type"),
        "username": item.get("username"),
        "account_id": account_id,
    }


async def fetch_connected_instagram_reels(
    *,
    user_id: str,
    account_id: Optional[str] = None,
    limit: int = 25,
    after: Optional[str] = None,
    sb: Any = None,
) -> Dict[str, Any]:
    row, token = await get_valid_instagram_access_token(user_id=user_id, account_id=account_id, sb=sb)
    acc_id = str(row.get("account_id") or "").strip()
    clamped = max(1, min(int(limit or 25), 50))
    try:
        page = await graph_paginate(
            f"{acc_id}/media",
            token.get_secret_value(),
            {"fields": MEDIA_FIELDS, "limit": clamped},
            after=after,
            max_pages=3,
        )
    except InstagramGraphError as exc:
        raise _graph_error_to_http(exc)

    reels = [
        format_reel(i, acc_id)
        for i in page["items"]
        if is_reel_media(i) and media_belongs_to_account(i, acc_id)
    ]
    next_cursor = page["next_cursor"]
    return {
        "account_id": acc_id,
        "account_handle": row.get("account_handle"),
        "reels": reels,
        "next_cursor": next_cursor,
        "has_more": bool(next_cursor),
    }


def extract_media_field_metrics(item: dict) -> Dict[str, Optional[int]]:
    """Extract direct IG Media node fields; unavailable fields remain `None`."""
    return {
        "likes": _int_or_none(item.get("like_count")) if isinstance(item, dict) else None,
        "comments": _int_or_none(item.get("comments_count")) if isinstance(item, dict) else None,
    }


def parse_insights_payload(payload: Any, expected_metrics: Tuple[str, ...] = ()) -> Dict[str, Optional[int]]:
    """Parse Meta insights `data` array; absent metrics remain `None` (never fabricated 0)."""
    metrics: Dict[str, Optional[int]] = {m: None for m in expected_metrics}
    data = payload.get("data") if isinstance(payload, dict) else None
    for entry in (data or []):
        if not isinstance(entry, dict) or not entry.get("name"):
            continue
        value = None
        vals = entry.get("values")
        if isinstance(vals, list) and vals and isinstance(vals[0], dict):
            value = vals[0].get("value")
        if value is None and isinstance(entry.get("total_value"), dict):
            value = entry["total_value"].get("value")
        metrics[str(entry["name"])] = _int_or_none(value)
    return metrics


async def fetch_instagram_media_insights_raw(*, access_token: str, media_id: str) -> Dict[str, Any]:
    """Non-throwing optional media insights fetch.

    Supports partial metric availability: if Meta rejects a batched metric list with
    HTTP 400 / code 100 (unsupported metric for that media type), probes each metric
    individually and preserves unavailable ones as `None`.
    """
    metrics: Dict[str, Optional[int]] = {m: None for m in MEDIA_INSIGHT_METRICS}
    reason: Optional[str] = None

    try:
        payload = await graph_get(
            f"{media_id}/insights",
            access_token,
            {"metric": ",".join(MEDIA_INSIGHT_METRICS)},
        )
        metrics = parse_insights_payload(payload, MEDIA_INSIGHT_METRICS)
    except InstagramGraphError as exc:
        if exc.status_code == 400 and exc.code == 100:
            for metric_name in MEDIA_INSIGHT_METRICS:
                try:
                    single = await graph_get(f"{media_id}/insights", access_token, {"metric": metric_name})
                    parsed = parse_insights_payload(single, (metric_name,))
                    metrics[metric_name] = parsed.get(metric_name)
                except InstagramGraphError:
                    metrics[metric_name] = None
            reason = "partial_metrics_unavailable" if any(v is None for v in metrics.values()) else None
        elif exc.is_rate_limited:
            return {
                "available": False,
                "partial": False,
                "reason": "insights_rate_limited",
                "metrics": metrics,
            }
        elif exc.status_code in (400, 403):
            return {
                "available": False,
                "partial": False,
                "reason": "insights_forbidden",
                "metrics": metrics,
            }
        else:
            return {
                "available": False,
                "partial": False,
                "reason": "insights_upstream_error",
                "metrics": metrics,
            }

    available_count = sum(1 for v in metrics.values() if v is not None)
    if available_count == 0:
        return {
            "available": False,
            "partial": False,
            "reason": reason or "insights_pending_or_empty",
            "metrics": metrics,
        }
    return {
        "available": True,
        "partial": available_count < len(MEDIA_INSIGHT_METRICS),
        "reason": reason if available_count < len(MEDIA_INSIGHT_METRICS) else None,
        "metrics": metrics,
    }


async def fetch_instagram_reel_insights(
    *,
    user_id: str,
    media_id: str,
    account_id: Optional[str] = None,
    sb: Any = None,
) -> Dict[str, Any]:
    """Return separated `media_fields` and `media_insights` for an owned Reel."""
    clean_id = str(media_id or "").strip()
    if not clean_id:
        raise HTTPException(status_code=400, detail="media_id is required.")

    empty_fields = {"likes": None, "comments": None}
    empty_insights = {m: None for m in MEDIA_INSIGHT_METRICS}
    try:
        row, token = await get_valid_instagram_access_token(user_id=user_id, account_id=account_id, sb=sb)
    except HTTPException as exc:
        return {
            "available": False,
            "media_id": clean_id,
            "reason": "oauth_unavailable" if exc.status_code in (400, 401, 404) else "service_unavailable",
            "media_fields": empty_fields,
            "media_insights": empty_insights,
            "metrics": {**empty_insights, **empty_fields},
        }

    acc_id = str(row.get("account_id") or "").strip()
    tok = token.get_secret_value()
    media_fields = dict(empty_fields)
    try:
        item = await graph_get(clean_id, tok, {"fields": MEDIA_FIELDS})
        if not media_belongs_to_account(item, acc_id):
            raise HTTPException(status_code=403, detail="This media does not belong to your connected Instagram account.")
        media_fields = extract_media_field_metrics(item)
    except HTTPException:
        raise
    except InstagramGraphError as exc:
        return {
            "available": False,
            "media_id": clean_id,
            "reason": "media_lookup_failed" if exc.status_code != 403 else "media_forbidden",
            "media_fields": empty_fields,
            "media_insights": empty_insights,
            "metrics": {**empty_insights, **empty_fields},
        }

    raw_scopes = row.get("scopes")
    scopes = [str(s) for s in raw_scopes] if isinstance(raw_scopes, list) else []
    if scopes and INSTAGRAM_UNIFIED_INSIGHTS_SCOPE not in scopes:
        return {
            "available": False,
            "media_id": clean_id,
            "reason": "insights_scope_not_granted",
            "media_fields": media_fields,
            "media_insights": empty_insights,
            "metrics": {**empty_insights, **media_fields},
        }

    ins = await fetch_instagram_media_insights_raw(access_token=tok, media_id=clean_id)
    media_insights = ins["metrics"]
    return {
        "available": ins["available"],
        "partial": ins.get("partial", False),
        "reason": ins["reason"],
        "media_id": clean_id,
        "media_fields": media_fields,
        "media_insights": media_insights,
        "metrics": {**media_insights, **media_fields},
    }


async def fetch_instagram_account_insights(
    *,
    user_id: str,
    account_id: Optional[str] = None,
    period: str = "day",
    sb: Any = None,
) -> Dict[str, Any]:
    """Fetch optional account-level Instagram insights (`views`, `reach`, `follower_count`)."""
    clean_period = (period or "day").strip().lower()
    if clean_period not in ("day", "week", "days_28"):
        raise HTTPException(status_code=400, detail="Unsupported period. Use day, week, or days_28.")

    empty_acct = {m: None for m in ACCOUNT_INSIGHT_METRICS}
    try:
        row, token = await get_valid_instagram_access_token(user_id=user_id, account_id=account_id, sb=sb)
    except HTTPException as exc:
        return {
            "account_id": account_id,
            "period": clean_period,
            "available": False,
            "reason": "oauth_unavailable" if exc.status_code in (400, 401, 404) else "service_unavailable",
            "account_insights": empty_acct,
        }

    acc_id = str(row.get("account_id") or "").strip()
    raw_scopes = row.get("scopes")
    scopes = [str(s) for s in raw_scopes] if isinstance(raw_scopes, list) else []
    if scopes and INSTAGRAM_UNIFIED_INSIGHTS_SCOPE not in scopes:
        return {
            "account_id": acc_id,
            "period": clean_period,
            "available": False,
            "reason": "insights_scope_not_granted",
            "account_insights": empty_acct,
        }

    try:
        payload = await graph_get(
            f"{acc_id}/insights",
            token.get_secret_value(),
            {
                "metric": ",".join(ACCOUNT_INSIGHT_METRICS),
                "period": clean_period,
                "metric_type": "total_value",
            },
        )
        parsed = parse_insights_payload(payload, ACCOUNT_INSIGHT_METRICS)
    except InstagramGraphError as exc:
        return {
            "account_id": acc_id,
            "period": clean_period,
            "available": False,
            "reason": "insights_rate_limited" if exc.is_rate_limited else "insights_unavailable",
            "account_insights": empty_acct,
        }

    available = any(v is not None for v in parsed.values())
    return {
        "account_id": acc_id,
        "period": clean_period,
        "available": available,
        "reason": None if available else "insights_pending_or_empty",
        "account_insights": parsed,
    }


# ---------------------------------------------------------------------------
# Historical Metric Snapshots (non-destructive)
# ---------------------------------------------------------------------------
def build_clip_analytics_metadata(
    prior_meta: Optional[dict],
    *,
    shortcode: Optional[str] = None,
    permalink: Optional[str] = None,
    media_product_type: Optional[str] = None,
    thumbnail_url: Optional[str] = None,
    media_fields: Dict[str, Optional[int]],
    media_insights: Dict[str, Optional[int]],
    insights_available: bool,
    insights_reason: Optional[str],
    raw_ocv: float,
    source: str,
    captured_at: str,
) -> dict:
    """Build structured `clips.yt_meta` while preserving append-only `metric_history`."""
    base = dict(prior_meta) if isinstance(prior_meta, dict) else {}
    existing_history = base.get("metric_history")
    history: List[dict] = [h for h in existing_history if isinstance(h, dict)] if isinstance(existing_history, list) else []

    snapshot_entry = {
        "captured_at": captured_at,
        "source": source,
        "media_fields": {
            "likes": media_fields.get("likes"),
            "comments": media_fields.get("comments"),
        },
        "media_insights": {
            "views": media_insights.get("views"),
            "reach": media_insights.get("reach"),
            "shares": media_insights.get("shares"),
            "saved": media_insights.get("saved"),
        },
        "ocv": round(float(raw_ocv), 2),
    }
    history.append(snapshot_entry)
    if len(history) > MAX_METRIC_HISTORY_ENTRIES:
        history = history[-MAX_METRIC_HISTORY_ENTRIES:]

    updated = {
        **base,
        "platform": "INSTAGRAM_REELS",
        "media_fields": snapshot_entry["media_fields"],
        "media_insights": snapshot_entry["media_insights"],
        "views": snapshot_entry["media_insights"]["views"],
        "likes": snapshot_entry["media_fields"]["likes"],
        "comments": snapshot_entry["media_fields"]["comments"],
        "shares": snapshot_entry["media_insights"]["shares"],
        "saved": snapshot_entry["media_insights"]["saved"],
        "reach": snapshot_entry["media_insights"]["reach"],
        "insights_available": bool(insights_available),
        "insights_reason": insights_reason,
        "raw_ocv": round(float(raw_ocv), 2),
        "last_synced_at": captured_at,
        "metric_history": history,
    }
    if shortcode:
        updated["shortcode"] = shortcode
    if permalink:
        updated["permalink"] = permalink
    if media_product_type:
        updated["media_product_type"] = media_product_type
    if thumbnail_url:
        updated["thumbnail_url"] = thumbnail_url
    return updated


def record_clip_metric_snapshot(
    *,
    sb: Any,
    clip_id: str,
    campaign_id: str,
    editor_id: str,
    platform: str,
    source: str,
    media_fields: Dict[str, Optional[int]],
    media_insights: Dict[str, Optional[int]],
    ocv: float,
    captured_at: Optional[str] = None,
) -> Optional[dict]:
    """Append a row to `public.clip_metric_snapshots` (non-fatal if migration not yet applied)."""
    row = {
        "snapshot_id": new_id("snap"),
        "clip_id": str(clip_id),
        "campaign_id": str(campaign_id),
        "editor_id": str(editor_id),
        "platform": str(platform),
        "source": source,
        "views": media_insights.get("views"),
        "likes": media_fields.get("likes"),
        "comments": media_fields.get("comments"),
        "shares": media_insights.get("shares"),
        "saved": media_insights.get("saved"),
        "reach": media_insights.get("reach"),
        "ocv": round(float(ocv), 2),
        "media_fields": {
            "likes": media_fields.get("likes"),
            "comments": media_fields.get("comments"),
        },
        "media_insights": {
            "views": media_insights.get("views"),
            "reach": media_insights.get("reach"),
            "shares": media_insights.get("shares"),
            "saved": media_insights.get("saved"),
        },
        "captured_at": captured_at or now_iso(),
    }
    try:
        sb.table("clip_metric_snapshots").insert(row).execute()
        return row
    except Exception as exc:
        logger.debug(f"clip_metric_snapshots insert skipped ({type(exc).__name__}).")
        return None


# ---------------------------------------------------------------------------
# Meta signed_request webhooks (deauthorize / data deletion)
# ---------------------------------------------------------------------------
def _b64url_decode(data: str) -> bytes:
    pad = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode((data + pad).encode("ascii"))


def parse_and_verify_meta_signed_request(signed_request: Optional[str]) -> Dict[str, Any]:
    secret = (os.environ.get("INSTAGRAM_APP_SECRET") or "").strip()
    if not secret:
        logger.error("Meta webhook rejected: INSTAGRAM_APP_SECRET not configured.")
        raise HTTPException(status_code=503, detail="Webhook verification is not configured.")
    if not signed_request or not isinstance(signed_request, str) or "." not in signed_request:
        raise HTTPException(status_code=400, detail="Invalid signed_request.")
    encoded_sig, encoded_payload = signed_request.split(".", 1)
    try:
        sig = _b64url_decode(encoded_sig)
        payload = json.loads(_b64url_decode(encoded_payload).decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid signed_request.")
    if not isinstance(payload, dict) or str(payload.get("algorithm") or "").upper() != "HMAC-SHA256":
        raise HTTPException(status_code=400, detail="Invalid signed_request.")
    expected = hmac.new(secret.encode("utf-8"), encoded_payload.encode("ascii"), hashlib.sha256).digest()
    if not hmac.compare_digest(sig, expected):
        raise HTTPException(status_code=400, detail="Invalid signed_request signature.")
    return payload


def _revoke_instagram_rows_for_meta_user(meta_user_id: str, *, sb: Any = None) -> int:
    uid = str(meta_user_id or "").strip()
    if not uid:
        return 0
    db = _get_db(sb)
    try:
        rows = _extract_rows(db.table("social_accounts").select("*").eq("platform", "instagram").execute())
    except Exception as exc:
        logger.error(f"Meta webhook lookup failed: {type(exc).__name__}")
        raise HTTPException(status_code=503, detail="Service temporarily unavailable.")

    touched = 0
    ts = now_iso()
    for row in rows:
        meta = row.get("account_metadata") if isinstance(row.get("account_metadata"), dict) else {}
        candidates = {
            str(row.get("account_id") or "").strip(),
            str(meta.get("ig_user_id") or "").strip(),
            str(meta.get("ig_legacy_id") or "").strip(),
            str(meta.get("system_user_id") or "").strip(),
            str(meta.get("client_business_id") or "").strip(),
            str(meta.get("app_scoped_id") or "").strip(),
        }
        if uid not in candidates:
            continue
        try:
            db.table("social_accounts").update({
                "verified": False,
                "encrypted_access_token": None,
                "encrypted_refresh_token": None,
                "token_status": TokenStatus.REVOKED.value,
                "disconnected_at": ts,
                "updated_at": ts,
            }).eq("id", row.get("id")).execute()
            touched += 1
            invalidate_user_session_cache(user_id=str(row.get("user_id") or ""))
        except Exception as exc:
            logger.error(f"Meta webhook revoke failed: {type(exc).__name__}")
            raise HTTPException(status_code=503, detail="Service temporarily unavailable.")
    return touched


def handle_instagram_deauthorize_webhook(signed_request: Optional[str], *, sb: Any = None) -> Dict[str, Any]:
    payload = parse_and_verify_meta_signed_request(signed_request)
    touched = _revoke_instagram_rows_for_meta_user(str(payload.get("user_id") or ""), sb=sb)
    return {"ok": True, "accounts_revoked": touched}


def handle_instagram_data_deletion_webhook(
    signed_request: Optional[str],
    *,
    frontend_origin: str,
    sb: Any = None,
) -> Dict[str, Any]:
    payload = parse_and_verify_meta_signed_request(signed_request)
    _revoke_instagram_rows_for_meta_user(str(payload.get("user_id") or ""), sb=sb)
    code = secrets.token_urlsafe(12)
    return {
        "url": f"{frontend_origin}/app/social-verification?deletion_code={code}",
        "confirmation_code": code,
    }
