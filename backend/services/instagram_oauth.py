# backend/services/instagram_oauth.py
"""Phase 3: Instagram API with Instagram Login (official Meta API) integration.

Built on Phase 1 shared infrastructure:
- `services.social_token_crypto`  (Fernet encryption, RedactedSecret, fail-closed config)
- `services.social_token_lifecycle` (Instagram 60-day token refresh rules + Meta error classification)
- `services.social_accounts` (1-to-1 ownership, encrypted storage, single-use CSRF state)

Guarantees:
- OAuth code/token exchanges happen only on the backend; the app secret and tokens never reach the frontend.
- Only Instagram Professional (CREATOR / BUSINESS) accounts can connect (Meta API restriction).
- Insights are strictly optional enrichment; an empty/unavailable insights response never blocks anything.
- Meta deauthorize / data-deletion callbacks are authenticated with HMAC-SHA256 `signed_request` verification.
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlencode

import httpx
from fastapi import HTTPException

import deps
from deps import add_notification, check_email_allowed, invalidate_user_session_cache, logger, now_iso
from services.social_accounts import (
    _extract_rows,
    _get_db,
    connect_social_account,
    consume_oauth_state_record,
    create_oauth_state_record,
    get_social_account_credentials,
    refresh_social_account_with_handler,
)
from services.social_token_crypto import RedactedSecret, is_token_encryption_configured
from services.social_token_lifecycle import (
    AuthMethod,
    DecryptedTokenBundle,
    ProviderTokenRefreshError,
    RefreshedTokenPayload,
    TokenStatus,
    evaluate_refresh_eligibility,
)

INSTAGRAM_OAUTH_AUTHORIZE_URL = "https://www.instagram.com/oauth/authorize"
INSTAGRAM_OAUTH_SHORT_TOKEN_URL = "https://api.instagram.com/oauth/access_token"
INSTAGRAM_GRAPH_LONG_TOKEN_URL = "https://graph.instagram.com/access_token"
INSTAGRAM_GRAPH_REFRESH_TOKEN_URL = "https://graph.instagram.com/refresh_access_token"
INSTAGRAM_GRAPH_API_BASE = "https://graph.instagram.com/v22.0"

INSTAGRAM_BUSINESS_BASIC_SCOPE = "instagram_business_basic"
INSTAGRAM_BUSINESS_INSIGHTS_SCOPE = "instagram_business_manage_insights"
INSTAGRAM_OAUTH_SCOPES: Tuple[str, ...] = (
    INSTAGRAM_BUSINESS_BASIC_SCOPE,
    INSTAGRAM_BUSINESS_INSIGHTS_SCOPE,
)
SUPPORTED_INSTAGRAM_ACCOUNT_TYPES = ("CREATOR", "BUSINESS", "MEDIA_CREATOR")
DEFAULT_LONG_LIVED_EXPIRES_SECONDS = 5184000  # 60 days

MEDIA_FIELDS = (
    "id,caption,media_type,media_product_type,permalink,shortcode,thumbnail_url,"
    "timestamp,like_count,comments_count,username"
)
INSIGHT_METRICS = "views,reach,shares,saved"


class InstagramGraphError(Exception):
    """Raised for non-success Instagram Graph API responses (never contains tokens)."""

    def __init__(
        self,
        message: str,
        *,
        status_code: Optional[int] = None,
        code: Optional[int] = None,
        subcode: Optional[int] = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.subcode = subcode


# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
def get_instagram_oauth_config() -> Dict[str, str]:
    app_id = (os.environ.get("INSTAGRAM_APP_ID") or "").strip()
    app_secret = (os.environ.get("INSTAGRAM_APP_SECRET") or "").strip()
    redirect_uri = (os.environ.get("INSTAGRAM_REDIRECT_URI") or "").strip()
    if not app_id or not app_secret or not redirect_uri:
        logger.error("Instagram OAuth rejected: INSTAGRAM_APP_ID / SECRET / REDIRECT_URI not configured.")
        raise HTTPException(
            status_code=503,
            detail="Instagram connection is not configured on the server yet.",
        )
    if not is_token_encryption_configured():
        logger.error("Instagram OAuth rejected: SOCIAL_TOKEN_ENCRYPTION_KEY is missing or invalid.")
        raise HTTPException(status_code=503, detail="Social token encryption is not configured on the server.")
    return {"app_id": app_id, "app_secret": app_secret, "redirect_uri": redirect_uri}


def is_instagram_oauth_configured() -> bool:
    try:
        get_instagram_oauth_config()
        return True
    except HTTPException:
        return False


# ---------------------------------------------------------------------------
# Graph API helper
# ---------------------------------------------------------------------------
async def graph_get(path: str, access_token: str, params: Optional[dict] = None) -> dict:
    """GET an Instagram Graph API path with a Bearer token. Raises InstagramGraphError on failure."""
    url = path if path.startswith("http") else f"{INSTAGRAM_GRAPH_API_BASE}/{path.lstrip('/')}"
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(url, params=params or {}, headers={"Authorization": f"Bearer {access_token}"})
    except httpx.TimeoutException:
        raise InstagramGraphError("Instagram request timed out.", status_code=504)
    except Exception as exc:
        raise InstagramGraphError(f"Instagram request failed ({type(exc).__name__}).", status_code=502)

    try:
        payload = resp.json()
    except Exception:
        payload = {}

    if resp.status_code != 200:
        err = payload.get("error") if isinstance(payload, dict) and isinstance(payload.get("error"), dict) else {}
        raise InstagramGraphError(
            str(err.get("message") or f"Instagram API HTTP {resp.status_code}")[:200],
            status_code=resp.status_code,
            code=err.get("code") if isinstance(err.get("code"), int) else None,
            subcode=err.get("error_subcode") if isinstance(err.get("error_subcode"), int) else None,
        )
    return payload if isinstance(payload, dict) else {}


def _graph_error_to_http(exc: InstagramGraphError) -> HTTPException:
    if exc.code == 190 or exc.status_code == 401:
        return HTTPException(status_code=401, detail="Your Instagram connection expired or was revoked. Please reconnect Instagram.")
    if exc.status_code in (429,) or (exc.code in (4, 17, 32, 613)):
        return HTTPException(status_code=502, detail="Instagram is rate limiting requests right now. Please try again shortly.")
    return HTTPException(status_code=502, detail="Failed to retrieve data from Instagram.")


# ---------------------------------------------------------------------------
# OAuth start / callback
# ---------------------------------------------------------------------------
def start_instagram_oauth_flow(
    *,
    user_id: str,
    frontend_origin: Optional[str] = None,
    return_path: str = "/app/social-verification",
    sb: Any = None,
) -> Dict[str, Any]:
    cfg = get_instagram_oauth_config()
    safe_return = return_path if isinstance(return_path, str) and return_path.startswith("/") else "/app/social-verification"
    state_rec = create_oauth_state_record(
        user_id=user_id,
        platform="instagram",
        redirect_context={"frontend_origin": (frontend_origin or "").strip(), "return_path": safe_return},
        sb=sb,
    )
    params = {
        "client_id": cfg["app_id"],
        "redirect_uri": cfg["redirect_uri"],
        "response_type": "code",
        "scope": ",".join(INSTAGRAM_OAUTH_SCOPES),
        "state": state_rec["state"],
        "enable_fb_login": "0",
    }
    return {
        "authorization_url": f"{INSTAGRAM_OAUTH_AUTHORIZE_URL}?{urlencode(params)}",
        "expires_at": state_rec["expires_at"],
    }


def _clean_auth_code(code: str) -> str:
    return re.sub(r"#_+$", "", (code or "").strip())


async def exchange_instagram_code_for_long_lived_token(code: str) -> Dict[str, Any]:
    """Short-lived code exchange followed by upgrade to a 60-day long-lived token (backend only)."""
    cfg = get_instagram_oauth_config()
    clean_code = _clean_auth_code(code)
    if not clean_code:
        raise HTTPException(status_code=400, detail="Missing Instagram authorization code.")

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            short_resp = await client.post(
                INSTAGRAM_OAUTH_SHORT_TOKEN_URL,
                data={
                    "client_id": cfg["app_id"],
                    "client_secret": cfg["app_secret"],
                    "grant_type": "authorization_code",
                    "redirect_uri": cfg["redirect_uri"],
                    "code": clean_code,
                },
            )
    except httpx.TimeoutException:
        raise HTTPException(status_code=502, detail="Instagram authorization timed out. Please try again.")
    except Exception as exc:
        logger.warning(f"Instagram short-lived token exchange network error: {type(exc).__name__}")
        raise HTTPException(status_code=502, detail="Could not reach Instagram to complete authorization.")

    try:
        short_payload = short_resp.json()
    except Exception:
        short_payload = {}
    if short_resp.status_code != 200 or not isinstance(short_payload, dict) or not short_payload.get("access_token"):
        logger.warning(f"Instagram code exchange rejected (HTTP {short_resp.status_code}).")
        raise HTTPException(status_code=400, detail="Instagram authorization code was rejected or expired. Please try connecting again.")

    short_token = str(short_payload["access_token"])
    granted = short_payload.get("permissions")
    if isinstance(granted, str):
        granted_scopes = [s.strip() for s in granted.split(",") if s.strip()]
    elif isinstance(granted, list):
        granted_scopes = [str(s).strip() for s in granted if str(s).strip()]
    else:
        granted_scopes = list(INSTAGRAM_OAUTH_SCOPES)

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            long_resp = await client.get(
                INSTAGRAM_GRAPH_LONG_TOKEN_URL,
                params={
                    "grant_type": "ig_exchange_token",
                    "client_secret": cfg["app_secret"],
                    "access_token": short_token,
                },
            )
    except Exception as exc:
        logger.warning(f"Instagram long-lived token exchange network error: {type(exc).__name__}")
        raise HTTPException(status_code=502, detail="Could not reach Instagram to complete authorization.")

    try:
        long_payload = long_resp.json()
    except Exception:
        long_payload = {}
    if long_resp.status_code != 200 or not isinstance(long_payload, dict) or not long_payload.get("access_token"):
        logger.warning(f"Instagram long-lived token upgrade rejected (HTTP {long_resp.status_code}).")
        raise HTTPException(status_code=502, detail="Instagram could not issue a long-lived token. Please try again.")

    try:
        expires_in = int(long_payload.get("expires_in") or DEFAULT_LONG_LIVED_EXPIRES_SECONDS)
    except (TypeError, ValueError):
        expires_in = DEFAULT_LONG_LIVED_EXPIRES_SECONDS

    return {
        "access_token": str(long_payload["access_token"]),
        "expires_in_seconds": max(60, expires_in),
        "scopes": granted_scopes,
    }


async def fetch_authenticated_instagram_account(access_token: str) -> Dict[str, Any]:
    try:
        payload = await graph_get(
            "me",
            access_token,
            {"fields": "id,user_id,username,name,account_type,profile_picture_url,followers_count,media_count"},
        )
    except InstagramGraphError as exc:
        logger.warning(f"Instagram /me failed (HTTP {exc.status_code}).")
        raise HTTPException(status_code=502, detail="Could not retrieve your Instagram account from Instagram.")

    account_id = str(payload.get("user_id") or payload.get("id") or "").strip()
    if not account_id:
        raise HTTPException(status_code=400, detail="Instagram did not return a valid account ID.")
    scoped_id = str(payload.get("id") or account_id).strip()

    account_type = str(payload.get("account_type") or "").strip().upper()
    if account_type not in SUPPORTED_INSTAGRAM_ACCOUNT_TYPES:
        raise HTTPException(
            status_code=400,
            detail=(
                "Only Instagram Professional (Creator or Business) accounts are supported by Instagram's API. "
                "Switch your Instagram account to a free Creator account in Instagram Settings and try again."
            ),
        )

    username = str(payload.get("username") or "").strip().lstrip("@")

    def _int_or_none(v: Any) -> Optional[int]:
        try:
            return max(0, int(v)) if v is not None else None
        except (TypeError, ValueError):
            return None

    return {
        "account_id": account_id,
        "scoped_id": scoped_id,
        "handle": username,
        "name": str(payload.get("name") or username or account_id).strip(),
        "account_type": account_type,
        "avatar_url": payload.get("profile_picture_url"),
        "followers_count": _int_or_none(payload.get("followers_count")),
        "media_count": _int_or_none(payload.get("media_count")),
    }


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

    tok = await exchange_instagram_code_for_long_lived_token(code)
    prof = await fetch_authenticated_instagram_account(tok["access_token"])

    connected = connect_social_account(
        user_id=user_id,
        platform="instagram",
        account_id=prof["account_id"],
        account_name=prof["name"],
        account_handle=prof["handle"],
        avatar_url=prof["avatar_url"],
        access_token=tok["access_token"],
        expires_in_seconds=tok["expires_in_seconds"],
        scopes=tok["scopes"],
        account_type=prof["account_type"],
        account_metadata={
            "ig_user_id": prof["account_id"],
            "app_scoped_id": prof["scoped_id"],
            "followers_count": prof["followers_count"],
            "media_count": prof["media_count"],
            "insights_enabled": INSTAGRAM_BUSINESS_INSIGHTS_SCOPE in tok["scopes"],
        },
        auth_method=AuthMethod.OAUTH.value,
        sb=sb,
    )

    add_notification(
        user_id=user_id,
        n_type="SOCIAL_VERIFIED",
        title="Instagram Account Connected",
        description=f"Your Instagram account '@{prof['handle'] or prof['account_id']}' was connected.",
        related_entity={"type": "social", "platform": "instagram", "account_id": prof["account_id"]},
    )
    return {"ok": True, "account": connected, "redirect_context": redirect_ctx}


# ---------------------------------------------------------------------------
# Token refresh (plugs into Phase 1 lifecycle)
# ---------------------------------------------------------------------------
async def instagram_token_refresh_callback(bundle: DecryptedTokenBundle) -> RefreshedTokenPayload:
    if bundle.access_token is None:
        raise ProviderTokenRefreshError("No Instagram access token stored.", status_code=401, error_code="190")
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(
                INSTAGRAM_GRAPH_REFRESH_TOKEN_URL,
                params={"grant_type": "ig_refresh_token", "access_token": bundle.access_token.get_secret_value()},
            )
    except httpx.TimeoutException:
        raise ProviderTokenRefreshError("Instagram token refresh timed out.", status_code=504)
    except Exception:
        raise ProviderTokenRefreshError("Instagram token refresh network error.", status_code=502)

    try:
        payload = resp.json()
    except Exception:
        payload = {}

    if resp.status_code != 200 or not isinstance(payload, dict) or not payload.get("access_token"):
        err = payload.get("error") if isinstance(payload, dict) and isinstance(payload.get("error"), dict) else {}
        raise ProviderTokenRefreshError(
            "Instagram rejected token refresh.",
            status_code=resp.status_code,
            error_code=str(err.get("code")) if err.get("code") is not None else None,
            error_subcode=err.get("error_subcode") if isinstance(err.get("error_subcode"), int) else None,
        )
    try:
        expires_in = int(payload.get("expires_in") or DEFAULT_LONG_LIVED_EXPIRES_SECONDS)
    except (TypeError, ValueError):
        expires_in = DEFAULT_LONG_LIVED_EXPIRES_SECONDS
    return RefreshedTokenPayload(access_token=str(payload["access_token"]), expires_in_seconds=max(60, expires_in))


async def get_valid_instagram_access_token(
    *,
    user_id: str,
    account_id: Optional[str] = None,
    sb: Any = None,
) -> Tuple[dict, RedactedSecret]:
    """Resolve an editor's connected Instagram account and refresh the token if eligible."""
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
        ig_rows = [r for r in ig_rows if str(r.get("account_id") or "").strip() == ref or str(r.get("id") or "").strip() == ref]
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
            raise HTTPException(status_code=401, detail="Your Instagram connection expired or was revoked. Please reconnect Instagram.")
    elif elig.requires_reauth:
        raise HTTPException(status_code=401, detail="Your Instagram connection expired or was revoked. Please reconnect Instagram.")

    bundle = get_social_account_credentials(user_id, platform="instagram", social_account_id=str(target.get("id") or ""), sb=sb)
    if bundle.access_token is None:
        raise HTTPException(status_code=401, detail="Instagram access token is unavailable. Please reconnect.")

    fresh_rows = _extract_rows(db.table("social_accounts").select("*").eq("id", str(target.get("id") or "")).execute())
    return (fresh_rows[0] if fresh_rows else target), bundle.access_token


async def proactively_refresh_expiring_instagram_tokens(*, sb: Any = None) -> Dict[str, int]:
    """Refresh Instagram tokens that are inside Meta's refresh window (called from the scheduled sync)."""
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


# ---------------------------------------------------------------------------
# Reels retrieval & optional insights
# ---------------------------------------------------------------------------
def is_reel_media(item: dict) -> bool:
    return str(item.get("media_product_type") or "").strip().upper() == "REELS"


def _int0(v: Any) -> int:
    try:
        return max(0, int(v or 0))
    except (TypeError, ValueError):
        return 0


def format_reel(item: dict, account_id: Optional[str] = None) -> dict:
    caption = str(item.get("caption") or "").strip()
    return {
        "media_id": str(item.get("id") or ""),
        "shortcode": item.get("shortcode"),
        "permalink": item.get("permalink"),
        "caption": caption,
        "title": (caption.splitlines()[0][:120] if caption else f"Instagram Reel {item.get('shortcode') or item.get('id')}"),
        "thumbnail_url": item.get("thumbnail_url"),
        "published_at": item.get("timestamp"),
        "likes": _int0(item.get("like_count")),
        "comments": _int0(item.get("comments_count")),
        "media_product_type": item.get("media_product_type"),
        "username": item.get("username"),
        "account_id": account_id,
    }


async def fetch_connected_instagram_reels(
    *,
    user_id: str,
    account_id: Optional[str] = None,
    limit: int = 25,
    sb: Any = None,
) -> Dict[str, Any]:
    row, token = await get_valid_instagram_access_token(user_id=user_id, account_id=account_id, sb=sb)
    clamped = max(1, min(int(limit or 25), 50))
    try:
        payload = await graph_get("me/media", token.get_secret_value(), {"fields": MEDIA_FIELDS, "limit": clamped})
    except InstagramGraphError as exc:
        raise _graph_error_to_http(exc)
    items = payload.get("data") if isinstance(payload.get("data"), list) else []
    acc_id = str(row.get("account_id") or "")
    reels = [format_reel(i, acc_id) for i in items if isinstance(i, dict) and is_reel_media(i)]
    return {"account_id": acc_id, "account_handle": row.get("account_handle"), "reels": reels}


def parse_insights_payload(payload: Any) -> Dict[str, Optional[int]]:
    metrics: Dict[str, Optional[int]] = {}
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
        try:
            metrics[str(entry["name"])] = max(0, int(value)) if value is not None else None
        except (TypeError, ValueError):
            metrics[str(entry["name"])] = None
    return metrics


async def fetch_instagram_media_insights_raw(*, access_token: str, media_id: str) -> Dict[str, Any]:
    """Non-throwing optional insights fetch. Empty data / missing scope / errors => available False."""
    try:
        payload = await graph_get(f"{media_id}/insights", access_token, {"metric": INSIGHT_METRICS})
    except InstagramGraphError as exc:
        reason = "insights_forbidden" if exc.status_code in (400, 403) else "insights_upstream_error"
        return {"available": False, "reason": reason, "metrics": None}
    metrics = parse_insights_payload(payload)
    if not metrics or all(v is None for v in metrics.values()):
        return {"available": False, "reason": "insights_pending_or_empty", "metrics": None}
    return {"available": True, "reason": None, "metrics": metrics}


async def fetch_instagram_reel_insights(
    *,
    user_id: str,
    media_id: str,
    account_id: Optional[str] = None,
    sb: Any = None,
) -> Dict[str, Any]:
    clean_id = str(media_id or "").strip()
    if not clean_id:
        raise HTTPException(status_code=400, detail="media_id is required.")
    try:
        row, token = await get_valid_instagram_access_token(user_id=user_id, account_id=account_id, sb=sb)
    except HTTPException as exc:
        return {
            "available": False,
            "media_id": clean_id,
            "reason": "oauth_unavailable" if exc.status_code in (400, 401, 404) else "service_unavailable",
            "metrics": None,
        }
    raw_scopes = row.get("scopes")
    scopes = [str(s) for s in raw_scopes] if isinstance(raw_scopes, list) else []
    if scopes and INSTAGRAM_BUSINESS_INSIGHTS_SCOPE not in scopes:
        return {"available": False, "media_id": clean_id, "reason": "insights_scope_not_granted", "metrics": None}
    out = await fetch_instagram_media_insights_raw(access_token=token.get_secret_value(), media_id=clean_id)
    return {**out, "media_id": clean_id}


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
