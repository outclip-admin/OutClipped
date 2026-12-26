# backend/services/social_token_lifecycle.py
"""Shared token lifecycle management for OutClipped Social OAuth integrations.

Architectural boundary:
- Shared state machine, timestamp arithmetic, platform-aware refresh eligibility rules,
  provider error classification, and callback-driven refresh orchestration live here.
- Actual HTTP calls to Google (`oauth2.googleapis.com/token`) and Meta Graph API
  (`graph.facebook.com/{version}/oauth/access_token`) are intentionally NOT implemented here;
  platform branches (`feature/youtube-oauth`, `feature/instagram-oauth`) pass a
  platform-specific async refresh callback into `execute_token_refresh(...)`.
"""
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from enum import Enum
from typing import Any, Awaitable, Callable, Dict, List, Optional

from services.social_token_crypto import (
    RedactedSecret,
    TokenDecryptionError,
    decrypt_social_token_redacted,
    encrypt_social_token,
)

# Default refresh timing constants
DEFAULT_CLOCK_SKEW_SECONDS = 60
GOOGLE_REFRESH_BUFFER_SECONDS = 5 * 60           # Refresh Google ~1h access tokens within 5m of expiry (or after)
INSTAGRAM_REFRESH_WINDOW_SECONDS = 14 * 86400    # Proactively refresh 60d IG tokens when <= 14d remain
INSTAGRAM_MIN_TOKEN_AGE_SECONDS = 24 * 3600      # Meta requires long-lived tokens to be >= 24h old before refresh


class TokenStatus(str, Enum):
    NONE = "none"          # Legacy bio-verified account (no OAuth token stored)
    ACTIVE = "active"      # Valid, usable OAuth token(s)
    EXPIRED = "expired"    # Expired and requires refresh or interactive re-authorization
    REVOKED = "revoked"    # Disconnected by user or revoked by provider (tokens wiped)
    ERROR = "error"        # Transient validation/refresh error


class AuthMethod(str, Enum):
    BIO_CODE = "bio_code"
    OAUTH = "oauth"


VALID_TOKEN_STATUSES = frozenset(s.value for s in TokenStatus)
VALID_AUTH_METHODS = frozenset(m.value for m in AuthMethod)

# Allowed non-reauth status transitions.
# Note: transitioning OUT of `revoked` (or `none`) to `active` requires `is_fresh_reauth=True`.
ALLOWED_TOKEN_STATUS_TRANSITIONS: Dict[str, frozenset] = {
    TokenStatus.NONE.value: frozenset({TokenStatus.NONE.value}),
    TokenStatus.ACTIVE.value: frozenset({
        TokenStatus.ACTIVE.value,
        TokenStatus.EXPIRED.value,
        TokenStatus.REVOKED.value,
        TokenStatus.ERROR.value,
    }),
    TokenStatus.EXPIRED.value: frozenset({
        TokenStatus.EXPIRED.value,
        TokenStatus.ACTIVE.value,
        TokenStatus.REVOKED.value,
        TokenStatus.ERROR.value,
    }),
    TokenStatus.ERROR.value: frozenset({
        TokenStatus.ERROR.value,
        TokenStatus.ACTIVE.value,
        TokenStatus.EXPIRED.value,
        TokenStatus.REVOKED.value,
    }),
    TokenStatus.REVOKED.value: frozenset({
        TokenStatus.REVOKED.value,
    }),
}


class TokenLifecycleError(Exception):
    """Raised on invalid token lifecycle state transitions or refresh preconditions."""


class ProviderTokenRefreshError(Exception):
    """Raised by platform refresh callbacks when an upstream OAuth provider rejects refresh."""

    def __init__(
        self,
        message: str,
        *,
        status_code: Optional[int] = None,
        error_code: Optional[str] = None,
        error_subcode: Optional[int] = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.error_code = error_code
        self.error_subcode = error_subcode


@dataclass(frozen=True)
class DecryptedTokenBundle:
    """In-memory log-safe credential bundle passed to platform API / refresh handlers."""

    social_account_id: str
    user_id: str
    platform: str
    account_id: str
    access_token: Optional[RedactedSecret]
    refresh_token: Optional[RedactedSecret]
    token_expires_at: Optional[str]
    token_status: str
    scopes: List[str] = field(default_factory=list)


@dataclass(frozen=True)
class RefreshedTokenPayload:
    """Standardized output returned by a platform-specific token refresh callback."""

    access_token: str
    expires_in_seconds: Optional[int] = None
    token_expires_at: Optional[str] = None
    refresh_token: Optional[str] = None
    scopes: Optional[List[str]] = None


@dataclass(frozen=True)
class RefreshEligibility:
    """Decision record explaining whether an account's OAuth credentials can be refreshed."""

    eligible: bool
    reason: str
    requires_reauth: bool
    effective_status: str
    seconds_until_expiry: Optional[float] = None


@dataclass(frozen=True)
class ProviderErrorDisposition:
    """Classification of an OAuth provider failure into permanent revocation vs transient error."""

    target_status: str
    wipe_tokens: bool
    requires_reauth: bool
    reason: str


TokenRefreshCallback = Callable[[DecryptedTokenBundle], Awaitable[RefreshedTokenPayload]]


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def parse_utc_timestamp(value: Any) -> Optional[datetime]:
    """Parse an ISO-8601 timestamp string or datetime into a timezone-aware UTC datetime."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.astimezone(timezone.utc) if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    try:
        dt = datetime.fromisoformat(cleaned.replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt.astimezone(timezone.utc) if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def compute_token_expires_at(
    expires_in_seconds: Optional[int],
    *,
    now: Optional[datetime] = None,
) -> Optional[str]:
    """Convert an OAuth `expires_in` duration (in seconds) into a UTC ISO-8601 timestamp."""
    if expires_in_seconds is None:
        return None
    try:
        seconds = int(expires_in_seconds)
    except (TypeError, ValueError):
        raise ValueError("expires_in_seconds must be an integer.") from None
    if seconds <= 0:
        raise ValueError("expires_in_seconds must be positive.")
    ref = parse_utc_timestamp(now) or utc_now()
    return (ref + timedelta(seconds=seconds)).isoformat()


def seconds_until_token_expiry(
    token_expires_at: Any,
    *,
    now: Optional[datetime] = None,
) -> Optional[float]:
    """Return remaining lifetime in seconds (negative if past), or None if missing/invalid."""
    exp_dt = parse_utc_timestamp(token_expires_at)
    if exp_dt is None:
        return None
    ref = parse_utc_timestamp(now) or utc_now()
    return (exp_dt - ref).total_seconds()


def is_token_expired(
    token_expires_at: Any,
    *,
    skew_seconds: int = DEFAULT_CLOCK_SKEW_SECONDS,
    now: Optional[datetime] = None,
) -> bool:
    """Return True if the timestamp is missing, malformed, or within `skew_seconds` of expiry."""
    remaining = seconds_until_token_expiry(token_expires_at, now=now)
    if remaining is None:
        return True
    return remaining <= float(max(0, skew_seconds))


def normalize_token_status(raw_status: Any) -> str:
    val = str(raw_status or TokenStatus.NONE.value).strip().lower()
    if val not in VALID_TOKEN_STATUSES:
        raise TokenLifecycleError(f"Unsupported token_status: {val!r}")
    return val


def validate_token_status_transition(
    current_status: Any,
    target_status: Any,
    *,
    is_fresh_reauth: bool = False,
) -> str:
    """Validate and return `target_status`, blocking illegal transitions (such as silently un-revoking)."""
    cur = normalize_token_status(current_status)
    tgt = normalize_token_status(target_status)

    if is_fresh_reauth and tgt == TokenStatus.ACTIVE.value:
        return tgt

    allowed = ALLOWED_TOKEN_STATUS_TRANSITIONS.get(cur, frozenset())
    if tgt not in allowed:
        raise TokenLifecycleError(
            f"Illegal token_status transition from {cur!r} to {tgt!r} without interactive re-authorization."
        )
    return tgt


def evaluate_refresh_eligibility(
    account_row: dict,
    *,
    now: Optional[datetime] = None,
    google_refresh_buffer_seconds: int = GOOGLE_REFRESH_BUFFER_SECONDS,
    instagram_refresh_window_seconds: int = INSTAGRAM_REFRESH_WINDOW_SECONDS,
    instagram_min_token_age_seconds: int = INSTAGRAM_MIN_TOKEN_AGE_SECONDS,
    skew_seconds: int = DEFAULT_CLOCK_SKEW_SECONDS,
) -> RefreshEligibility:
    """Evaluate platform-specific token health and refresh eligibility.

    Platform differences enforced:
    - Legacy `bio_code` YouTube accounts (`token_status='none'`): no OAuth tokens exist;
      not eligible for refresh and do not require re-auth for public API-key workflows.
    - Google / YouTube (`oauth`): 1h access tokens can be refreshed BEFORE or AFTER expiry
      whenever an `encrypted_refresh_token` is stored and the account is not revoked.
      If expired without a refresh token, interactive re-auth is required.
    - Instagram (`oauth`): 60d long-lived access tokens have NO separate refresh token and
      CANNOT be refreshed once expired; they must be >= 24h old and still unexpired (within
      the proactive refresh window) to be refreshed.
    """
    ref_now = parse_utc_timestamp(now) or utc_now()
    platform = str(account_row.get("platform") or "").strip().lower()
    if platform == "yt":
        platform = "youtube"

    auth_method = str(account_row.get("auth_method") or AuthMethod.BIO_CODE.value).strip().lower()
    raw_status = str(account_row.get("token_status") or TokenStatus.NONE.value).strip().lower()
    status = raw_status if raw_status in VALID_TOKEN_STATUSES else TokenStatus.ERROR.value

    has_access = bool(str(account_row.get("encrypted_access_token") or "").strip())
    has_refresh = bool(str(account_row.get("encrypted_refresh_token") or "").strip())

    # Legacy bio-code accounts without OAuth tokens
    if auth_method == AuthMethod.BIO_CODE.value and status == TokenStatus.NONE.value and not has_access and not has_refresh:
        return RefreshEligibility(
            eligible=False,
            reason="bio_code_account",
            requires_reauth=False,
            effective_status=TokenStatus.NONE.value,
            seconds_until_expiry=None,
        )

    if account_row.get("verified") is not True or status == TokenStatus.REVOKED.value:
        return RefreshEligibility(
            eligible=False,
            reason="token_revoked_or_disconnected",
            requires_reauth=True,
            effective_status=TokenStatus.REVOKED.value,
            seconds_until_expiry=seconds_until_token_expiry(account_row.get("token_expires_at"), now=ref_now),
        )

    remaining = seconds_until_token_expiry(account_row.get("token_expires_at"), now=ref_now)

    # 1. Google / YouTube OAuth lifecycle
    if platform == "youtube":
        if has_refresh:
            needs_refresh = (
                not has_access
                or status in (TokenStatus.EXPIRED.value, TokenStatus.ERROR.value)
                or remaining is None
                or remaining <= float(max(skew_seconds, google_refresh_buffer_seconds))
            )
            if needs_refresh:
                eff = TokenStatus.EXPIRED.value if (remaining is None or remaining <= skew_seconds) else status
                return RefreshEligibility(
                    eligible=True,
                    reason="google_refresh_token_available",
                    requires_reauth=False,
                    effective_status=eff,
                    seconds_until_expiry=remaining,
                )
            return RefreshEligibility(
                eligible=False,
                reason="google_access_token_still_fresh",
                requires_reauth=False,
                effective_status=TokenStatus.ACTIVE.value,
                seconds_until_expiry=remaining,
            )

        # No refresh token stored on Google OAuth row
        if has_access and status == TokenStatus.ACTIVE.value and remaining is not None and remaining > skew_seconds:
            return RefreshEligibility(
                eligible=False,
                reason="google_access_token_fresh_without_refresh_token",
                requires_reauth=False,
                effective_status=TokenStatus.ACTIVE.value,
                seconds_until_expiry=remaining,
            )
        return RefreshEligibility(
            eligible=False,
            reason="google_missing_refresh_token_reauth_required",
            requires_reauth=True,
            effective_status=TokenStatus.EXPIRED.value,
            seconds_until_expiry=remaining,
        )

    # 2. Instagram OAuth lifecycle:
    #    - Unified Login Business Integration System User Access Tokens (SUAT):
    #      may be non-expiring (`token_expires_at is None` with `token_kind='SYSTEM_USER'` /
    #      `non_expiring=True`) or finite-lived; never refreshed via legacy ig_refresh_token.
    #    - Expiring long-lived user tokens (legacy/expiring): >= 24h old and <= 14d remaining.
    if platform == "instagram":
        meta = account_row.get("account_metadata") if isinstance(account_row.get("account_metadata"), dict) else {}
        token_kind = str(meta.get("token_kind") or "").strip().upper()
        is_suat = token_kind == "SYSTEM_USER" or bool(meta.get("non_expiring"))

        if not has_access:
            return RefreshEligibility(
                eligible=False,
                reason="instagram_missing_access_token",
                requires_reauth=True,
                effective_status=TokenStatus.EXPIRED.value,
                seconds_until_expiry=remaining,
            )

        if is_suat and status not in (TokenStatus.EXPIRED.value, TokenStatus.REVOKED.value):
            if remaining is None and account_row.get("token_expires_at") is None:
                return RefreshEligibility(
                    eligible=False,
                    reason="instagram_system_user_token_non_expiring",
                    requires_reauth=False,
                    effective_status=TokenStatus.ACTIVE.value,
                    seconds_until_expiry=None,
                )
            if token_kind == "SYSTEM_USER" and remaining is not None:
                if remaining > skew_seconds:
                    return RefreshEligibility(
                        eligible=False,
                        reason="instagram_system_user_token_active",
                        requires_reauth=False,
                        effective_status=TokenStatus.ACTIVE.value,
                        seconds_until_expiry=remaining,
                    )
                return RefreshEligibility(
                    eligible=False,
                    reason="instagram_system_user_token_expired",
                    requires_reauth=True,
                    effective_status=TokenStatus.EXPIRED.value,
                    seconds_until_expiry=remaining,
                )

        if status == TokenStatus.EXPIRED.value or remaining is None or remaining <= skew_seconds:
            return RefreshEligibility(
                eligible=False,
                reason="instagram_long_lived_token_expired",
                requires_reauth=True,
                effective_status=TokenStatus.EXPIRED.value,
                seconds_until_expiry=remaining,
            )

        last_minted = (
            parse_utc_timestamp(account_row.get("token_refreshed_at"))
            or parse_utc_timestamp(account_row.get("verified_at"))
            or parse_utc_timestamp(account_row.get("created_at"))
        )
        if last_minted is not None:
            age_seconds = (ref_now - last_minted).total_seconds()
            if age_seconds < float(instagram_min_token_age_seconds):
                return RefreshEligibility(
                    eligible=False,
                    reason="instagram_token_under_min_refresh_age",
                    requires_reauth=False,
                    effective_status=TokenStatus.ACTIVE.value,
                    seconds_until_expiry=remaining,
                )

        if remaining <= float(instagram_refresh_window_seconds) or status == TokenStatus.ERROR.value:
            return RefreshEligibility(
                eligible=True,
                reason="instagram_within_proactive_refresh_window",
                requires_reauth=False,
                effective_status=TokenStatus.ACTIVE.value,
                seconds_until_expiry=remaining,
            )

        return RefreshEligibility(
            eligible=False,
            reason="instagram_token_still_fresh",
            requires_reauth=False,
            effective_status=TokenStatus.ACTIVE.value,
            seconds_until_expiry=remaining,
        )

    raise TokenLifecycleError(f"Unsupported social platform for lifecycle evaluation: {platform!r}")


def classify_oauth_provider_error(
    *,
    status_code: Optional[int] = None,
    error_code: Optional[str] = None,
    error_subcode: Optional[int] = None,
) -> ProviderErrorDisposition:
    """Classify upstream OAuth errors without misinterpreting transient outages as revocations."""
    err_norm = str(error_code or "").strip().lower()

    # Google permanent revocation / invalid refresh grant
    if err_norm in ("invalid_grant", "unauthorized_client", "access_denied", "token_revoked"):
        return ProviderErrorDisposition(
            target_status=TokenStatus.REVOKED.value,
            wipe_tokens=True,
            requires_reauth=True,
            reason=f"provider_grant_revoked:{err_norm}",
        )

    # Meta Graph API OAuthException code 190 (expired, password-changed, or deauthorized token)
    if err_norm == "190" or status_code == 190:
        # Subcodes 458 (app not installed), 459 (checkpoint), 460 (password changed), 467 (invalid token)
        if error_subcode in (458, 459, 460, 467):
            return ProviderErrorDisposition(
                target_status=TokenStatus.REVOKED.value,
                wipe_tokens=True,
                requires_reauth=True,
                reason=f"meta_oauth_revoked:190:{error_subcode}",
            )
        return ProviderErrorDisposition(
            target_status=TokenStatus.EXPIRED.value,
            wipe_tokens=False,
            requires_reauth=True,
            reason="meta_oauth_expired:190",
        )

    if status_code == 401:
        return ProviderErrorDisposition(
            target_status=TokenStatus.EXPIRED.value,
            wipe_tokens=False,
            requires_reauth=True,
            reason="http_401_unauthorized",
        )

    # Rate limits (429) and upstream 5xx errors are transient — keep credentials intact
    return ProviderErrorDisposition(
        target_status=TokenStatus.ERROR.value,
        wipe_tokens=False,
        requires_reauth=False,
        reason=f"transient_provider_error:{status_code or err_norm or 'unknown'}",
    )


def build_revoked_token_patch(*, now: Optional[datetime] = None) -> Dict[str, Any]:
    ts = (parse_utc_timestamp(now) or utc_now()).isoformat()
    return {
        "encrypted_access_token": None,
        "encrypted_refresh_token": None,
        "token_status": TokenStatus.REVOKED.value,
        "updated_at": ts,
    }


def build_expired_token_patch(*, now: Optional[datetime] = None) -> Dict[str, Any]:
    ts = (parse_utc_timestamp(now) or utc_now()).isoformat()
    return {
        "token_status": TokenStatus.EXPIRED.value,
        "updated_at": ts,
    }


def build_error_token_patch(*, now: Optional[datetime] = None) -> Dict[str, Any]:
    ts = (parse_utc_timestamp(now) or utc_now()).isoformat()
    return {
        "token_status": TokenStatus.ERROR.value,
        "updated_at": ts,
    }


async def execute_token_refresh(
    account_row: dict,
    refresh_callback: TokenRefreshCallback,
    *,
    now: Optional[datetime] = None,
    force: bool = False,
) -> Dict[str, Any]:
    """Run a platform-specific token refresh callback and produce an encrypted DB update patch.

    Returns a dict with:
      - `refreshed`: bool
      - `patch`: dict of `social_accounts` columns to persist
      - `status`: resulting `token_status`
      - `reason`: human-safe status code string (never contains token values)
    """
    ref_now = parse_utc_timestamp(now) or utc_now()
    eligibility = evaluate_refresh_eligibility(account_row, now=ref_now)
    if not eligibility.eligible and not force:
        patch: Dict[str, Any] = {}
        if (
            eligibility.effective_status == TokenStatus.EXPIRED.value
            and account_row.get("token_status") != TokenStatus.EXPIRED.value
        ):
            patch = build_expired_token_patch(now=ref_now)
        return {
            "refreshed": False,
            "patch": patch,
            "status": eligibility.effective_status,
            "requires_reauth": eligibility.requires_reauth,
            "reason": eligibility.reason,
        }

    if account_row.get("verified") is not True or str(account_row.get("token_status") or "").lower() == TokenStatus.REVOKED.value:
        raise TokenLifecycleError("Cannot refresh tokens for a revoked or disconnected social account.")

    enc_access = account_row.get("encrypted_access_token")
    enc_refresh = account_row.get("encrypted_refresh_token")
    try:
        dec_access = decrypt_social_token_redacted(enc_access) if enc_access else None
        dec_refresh = decrypt_social_token_redacted(enc_refresh) if enc_refresh else None
    except TokenDecryptionError:
        return {
            "refreshed": False,
            "patch": build_error_token_patch(now=ref_now),
            "status": TokenStatus.ERROR.value,
            "requires_reauth": True,
            "reason": "stored_token_decryption_failed",
        }

    raw_scopes = account_row.get("scopes")
    scopes_list = [str(s) for s in raw_scopes] if isinstance(raw_scopes, list) else []

    bundle = DecryptedTokenBundle(
        social_account_id=str(account_row.get("id") or ""),
        user_id=str(account_row.get("user_id") or ""),
        platform="youtube" if str(account_row.get("platform") or "").lower() == "yt" else str(account_row.get("platform") or "").lower(),
        account_id=str(account_row.get("account_id") or ""),
        access_token=dec_access,
        refresh_token=dec_refresh,
        token_expires_at=account_row.get("token_expires_at"),
        token_status=str(account_row.get("token_status") or TokenStatus.NONE.value),
        scopes=scopes_list,
    )

    try:
        refreshed = await refresh_callback(bundle)
    except ProviderTokenRefreshError as prov_err:
        disp = classify_oauth_provider_error(
            status_code=prov_err.status_code,
            error_code=prov_err.error_code,
            error_subcode=prov_err.error_subcode,
        )
        if disp.wipe_tokens:
            patch = build_revoked_token_patch(now=ref_now)
        elif disp.target_status == TokenStatus.EXPIRED.value:
            patch = build_expired_token_patch(now=ref_now)
        else:
            patch = build_error_token_patch(now=ref_now)
        return {
            "refreshed": False,
            "patch": patch,
            "status": disp.target_status,
            "requires_reauth": disp.requires_reauth,
            "reason": disp.reason,
        }

    if not refreshed or not isinstance(refreshed.access_token, str) or not refreshed.access_token.strip():
        raise TokenLifecycleError("Platform refresh callback returned an empty access_token.")

    validate_token_status_transition(
        account_row.get("token_status") or TokenStatus.ACTIVE.value,
        TokenStatus.ACTIVE.value,
    )

    new_expires_at = refreshed.token_expires_at
    if not new_expires_at and refreshed.expires_in_seconds is not None:
        new_expires_at = compute_token_expires_at(refreshed.expires_in_seconds, now=ref_now)

    now_str = ref_now.isoformat()
    patch = {
        "encrypted_access_token": encrypt_social_token(refreshed.access_token),
        "token_expires_at": new_expires_at,
        "token_refreshed_at": now_str,
        "token_status": TokenStatus.ACTIVE.value,
        "updated_at": now_str,
    }
    if refreshed.refresh_token:
        patch["encrypted_refresh_token"] = encrypt_social_token(refreshed.refresh_token)
    if refreshed.scopes is not None:
        patch["scopes"] = [str(s).strip() for s in refreshed.scopes if str(s).strip()]

    return {
        "refreshed": True,
        "patch": patch,
        "status": TokenStatus.ACTIVE.value,
        "requires_reauth": False,
        "reason": "token_refreshed",
    }
