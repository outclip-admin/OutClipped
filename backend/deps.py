# backend/deps.py
import os
import io
import uuid
import logging
import re
import time
import asyncio
from pathlib import Path
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Any, Literal
from contextlib import asynccontextmanager

import httpx
from dotenv import load_dotenv
from fastapi import Request, Response, HTTPException, Cookie, Header
from pydantic import BaseModel, Field, ConfigDict, model_validator
from supabase import create_client, Client

from ocv_calculator import calculate_ocv_metrics, calculate_base_payout, get_engagement_multiplier

ROOT_DIR = Path(__file__).parent
import sys

# Detect testing environment
is_testing = "pytest" in sys.modules or os.environ.get("ENV") == "test" or os.environ.get("TESTING") == "true"
if is_testing:
    test_env_file = ROOT_DIR / '.env.test'
    if test_env_file.exists():
        load_dotenv(test_env_file)
    else:
        load_dotenv(ROOT_DIR / '.env')
else:
    load_dotenv(ROOT_DIR / '.env')

# ---------------- Config ----------------
EMERGENT_KEY = os.environ.get('EMERGENT_LLM_KEY')
APP_NAME = os.environ.get('APP_NAME', 'outclip')
YOUTUBE_API_KEY = os.environ.get('YOUTUBE_API_KEY', '')
PLATFORM_FEE = float(os.environ.get('PLATFORM_FEE_PERCENT', '15'))

EMERGENT_AUTH_SESSION_URL = "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data"
STORAGE_URL = "https://integrations.emergentagent.com/objstore/api/v1/storage"

SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_SERVICE_KEY = os.environ["SUPABASE_SERVICE_KEY"]

supabase: Client = create_client(
    SUPABASE_URL,
    SUPABASE_SERVICE_KEY
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger("outclip")

# ---------------- Runtime environment & Private beta founder allowlist ----------------
# Development behaviour must be opted into explicitly with ENV=development|dev|local|test.
# A missing/unknown ENV is treated as PRODUCTION (fail closed). Render always sets RENDER=true,
# so a Render deployment is always production regardless of ENV.
_DEV_ENV_NAMES = ("dev", "development", "local", "test")

def parse_email_allowlist(raw: Optional[str]) -> frozenset:
    """Parse a comma-separated list of emails into a normalised frozenset."""
    if not raw:
        return frozenset()
    return frozenset(e.strip().lower() for e in raw.split(",") if e and e.strip())

def normalize_email(email: Any) -> str:
    if not isinstance(email, str):
        return ""
    return email.strip().lower()

_ENV_NAME: str = ""
RUNNING_ON_RENDER: bool = False
IS_PRODUCTION: bool = True
IS_DEV: bool = False
LOCAL_FALLBACK_ENABLED: bool = False
FOUNDER_ALLOWLIST_EMAILS: frozenset = frozenset()
AUTH_REQUIRE_EMAIL_VERIFIED: bool = False

def refresh_security_config_from_env(*, log_state: bool = False) -> None:
    """Load runtime environment mode and founder allowlist from environment variables."""
    global _ENV_NAME, RUNNING_ON_RENDER, IS_PRODUCTION, IS_DEV
    global LOCAL_FALLBACK_ENABLED, FOUNDER_ALLOWLIST_EMAILS, AUTH_REQUIRE_EMAIL_VERIFIED

    _ENV_NAME = (os.environ.get("ENV") or "").strip().lower()
    RUNNING_ON_RENDER = (os.environ.get("RENDER") or "").strip().lower() == "true"
    IS_PRODUCTION = RUNNING_ON_RENDER or _ENV_NAME not in _DEV_ENV_NAMES
    IS_DEV = not IS_PRODUCTION

    # The tracked SQLite store (backend/local_dev.db) is a local-development convenience only.
    # It must never be used as an authentication or data fallback in production.
    LOCAL_FALLBACK_ENABLED = not IS_PRODUCTION

    FOUNDER_ALLOWLIST_EMAILS = parse_email_allowlist(os.environ.get("FOUNDER_ALLOWLIST_EMAILS"))

    # Optional strict mode: require the identity provider to positively assert email_verified=True.
    AUTH_REQUIRE_EMAIL_VERIFIED = (os.environ.get("AUTH_REQUIRE_EMAIL_VERIFIED") or "").strip().lower() == "true"

    if log_state:
        if IS_PRODUCTION and not FOUNDER_ALLOWLIST_EMAILS:
            logger.critical(
                "FOUNDER_ALLOWLIST_EMAILS is missing or empty in production. "
                "All logins and authenticated requests will be rejected (fail closed)."
            )
        elif not IS_PRODUCTION and not FOUNDER_ALLOWLIST_EMAILS:
            logger.warning("FOUNDER_ALLOWLIST_EMAILS not set: allowlist NOT enforced (development mode only).")

refresh_security_config_from_env(log_state=True)

def check_email_allowed(email: Any) -> None:
    """Raise unless the given (server-verified) email may use the private beta.

    Production: allowlist is mandatory; a missing/empty allowlist rejects everyone (503).
    Development: allowlist enforced if configured, otherwise everyone is allowed.
    """
    allowlist = FOUNDER_ALLOWLIST_EMAILS
    if not allowlist:
        if IS_PRODUCTION:
            raise HTTPException(503, "Access control is not configured.")
        return
    if normalize_email(email) not in allowlist:
        raise HTTPException(403, "Access restricted to authorized private beta accounts.")

def check_email_allowed_configured() -> None:
    """Production with a missing/empty allowlist rejects everything (fail closed)."""
    if IS_PRODUCTION and not FOUNDER_ALLOWLIST_EMAILS:
        raise HTTPException(503, "Access control is not configured.")

def is_email_allowed(email: Any) -> bool:
    try:
        check_email_allowed(email)
        return True
    except HTTPException:
        return False


async def db_exec(query: Any) -> Any:
    """Run a blocking supabase/postgrest ``query.execute()`` off the event loop.

    Accepts any query builder (or mock) exposing ``.execute()`` so dynamic
    ``deps.supabase`` monkeypatches keep working unchanged.
    """
    return await asyncio.to_thread(query.execute)


def campaign_ocv_value(bounty_pool: float, target_ocv: float) -> float:
    """Returns the ₹ value of 1 OCV for this campaign (bounty_pool / target_ocv)."""
    if not target_ocv or target_ocv <= 0:
        return 0.0
    return bounty_pool / target_ocv

from services.settlement import (
    calculate_editor_payout,
    calculate_campaign_settlement_distribution,
    get_campaign_max_payout_cap,
)

# ---------------- Storage (Async via httpx) ----------------
# done by freebuff: use Supabase Storage (same project, service key) for file uploads.
# Reason: the old Emergent object store needs EMERGENT_LLM_KEY, which this project does not have,
# so every upload failed with "EMERGENT_LLM_KEY missing" (HTTP 500).
STORAGE_BUCKET = os.environ.get("SUPABASE_STORAGE_BUCKET", APP_NAME)
_storage_bucket_ready = False


def _storage_headers() -> dict:
    return {"apikey": SUPABASE_SERVICE_KEY, "Authorization": f"Bearer {SUPABASE_SERVICE_KEY}"}


async def init_storage() -> str:
    # done by freebuff: make sure the private bucket exists (created once, then cached).
    global _storage_bucket_ready
    if _storage_bucket_ready:
        return STORAGE_BUCKET
    async with httpx.AsyncClient(timeout=30.0) as client:
        head = await client.get(
            f"{SUPABASE_URL}/storage/v1/bucket/{STORAGE_BUCKET}",
            headers=_storage_headers(),
        )
        if head.status_code != 200:
            resp = await client.post(
                f"{SUPABASE_URL}/storage/v1/bucket",
                headers={**_storage_headers(), "Content-Type": "application/json"},
                json={"id": STORAGE_BUCKET, "name": STORAGE_BUCKET, "public": False},
            )
            # 400/409 means another worker created it first.
            if resp.status_code not in (200, 201, 400, 409):
                resp.raise_for_status()
    _storage_bucket_ready = True
    return STORAGE_BUCKET

async def put_object(path: str, data: bytes, content_type: str) -> dict:
    # done by freebuff: upload to Supabase Storage instead of the Emergent object store.
    bucket = await init_storage()
    async with httpx.AsyncClient(timeout=120.0) as client:
        resp = await client.post(
            f"{SUPABASE_URL}/storage/v1/object/{bucket}/{path}",
            headers={**_storage_headers(), "Content-Type": content_type, "x-upsert": "true"},
            content=data,
        )
        resp.raise_for_status()
        return {"path": path, "size": len(data)}

async def get_object(path: str):
    # done by freebuff: read from Supabase Storage instead of the Emergent object store.
    bucket = await init_storage()
    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.get(
            f"{SUPABASE_URL}/storage/v1/object/{bucket}/{path}",
            headers=_storage_headers(),
        )
        resp.raise_for_status()
        return resp.content, resp.headers.get("Content-Type", "application/octet-stream")

# ---------------- Helpers ----------------
def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()

CANONICAL_CAMPAIGN_STATUSES = (
    "DRAFT",
    "PENDING_APPROVAL",
    "AWAITING_FUNDING",
    "ACTIVE",
    "PAUSED",
    "PENDING_REVIEW",
    "COMPLETED",
    "CANCELLED",
    "REJECTED",
)

_SHADOW_ESCROW_STATUSES = frozenset({
    "PENDING_APPROVAL",
    "AWAITING_FUNDING",
    "ACTIVE",
    "PAUSED",
    "PENDING_REVIEW",
    "COMPLETED",
    "CANCELLED",
    "REJECTED",
})

def map_db_campaign(c: dict) -> dict:
    """Backwards-compatible read normalizer for legacy campaign status literals and shadow statuses."""
    if not c:
        return c
    status = str(c.get("status") or "DRAFT").strip().upper()
    escrow = str(c.get("escrow_order_id") or "").strip().upper()
    if status == "PENDING_PAYMENT":
        c["status"] = "AWAITING_FUNDING"
    elif status in ("OPEN", "CLOSING_SOON", "PUBLISHED", "APPROVED"):
        c["status"] = "ACTIVE"
    elif status in ("UNDER_REVIEW", "IN_REVIEW", "SETTLING"):
        c["status"] = "PENDING_REVIEW"
    elif status == "DRAFT" and escrow in _SHADOW_ESCROW_STATUSES:
        c["status"] = escrow
    else:
        c["status"] = status
    return c

def map_db_campaigns(camps: list) -> list:
    if not camps:
        return []
    return [map_db_campaign(c) for c in camps]

def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"

def parse_dt(v):
    if isinstance(v, datetime):
        if v.tzinfo is None:
            v = v.replace(tzinfo=timezone.utc)
        return v
    if isinstance(v, str):
        d = datetime.fromisoformat(v.replace('Z', '+00:00'))
        if d.tzinfo is None:
            d = d.replace(tzinfo=timezone.utc)
        return d
    return None

def clean_doc(d):
    if not d:
        return d
    if isinstance(d, dict):
        cleaned = dict(d)
        cleaned.pop('_id', None)
        cleaned.pop('yt_verification_code', None)
        cleaned.pop('encrypted_access_token', None)
        cleaned.pop('encrypted_refresh_token', None)
        cleaned.pop('access_token', None)
        cleaned.pop('refresh_token', None)
        cleaned.pop('code_verifier', None)
        cleaned.pop('encrypted_code_verifier', None)
        return cleaned
    return d

def clean_public_user(d):
    if not d:
        return d
    public_d = dict(d)
    public_d.pop('_id', None)
    public_d.pop('email', None)
    public_d.pop('payout_upi', None)
    public_d.pop('upi_id', None)
    public_d.pop('payout_status', None)
    public_d.pop('pending_payout', None)
    public_d.pop('yt_verification_code', None)
    public_d.pop('wallet_balance', None)
    public_d.pop('total_withdrawn', None)
    
    # Sanitize socials to remove sensitive bank details
    socials = public_d.get('socials')
    if isinstance(socials, dict):
        public_socials = dict(socials)
        public_socials.pop('bank_details', None)
        public_d['socials'] = public_socials
    else:
        public_d['socials'] = {}
        
    return public_d

# ---------------- Authoritative OCV & Tier Helpers (delegating to ocv_calculator.py) ----------------
def compute_tier(ocv: float) -> str:
    val = max(0.0, float(ocv or 0.0))
    if val >= 50.0:
        return "DIAMOND"
    if val >= 20.0:
        return "PLATINUM"
    if val >= 10.0:
        return "GOLD"
    if val >= 5.0:
        return "SILVER"
    if val >= 1.0:
        return "BRONZE"
    return "ROOKIE"

def compute_elo(ocv: float) -> int:
    val = max(0.0, float(ocv or 0.0))
    return int(1000 + min(val, 50.0) * 60)

def compute_tier_info(ocv: float) -> dict:
    val = max(0.0, float(ocv or 0.0))
    if val >= 50.0:
        return {"current": "DIAMOND", "next": "Max Tier", "progress": 100, "nextAt": 50}
    if val >= 20.0:
        return {"current": "PLATINUM", "next": "DIAMOND", "progress": round(((val - 20.0) / 30.0) * 100), "nextAt": 50}
    if val >= 10.0:
        return {"current": "GOLD", "next": "PLATINUM", "progress": round(((val - 10.0) / 10.0) * 100), "nextAt": 20}
    if val >= 5.0:
        return {"current": "SILVER", "next": "GOLD", "progress": round(((val - 5.0) / 5.0) * 100), "nextAt": 10}
    if val >= 1.0:
        return {"current": "BRONZE", "next": "SILVER", "progress": round(((val - 1.0) / 4.0) * 100), "nextAt": 5}
    return {"current": "ROOKIE", "next": "BRONZE", "progress": round((val / 1.0) * 100), "nextAt": 1}

def calculate_ocv(views: int, retention_pct: float, engagement_pct: float) -> float:
    """Deprecated compatibility wrapper delegating directly to authoritative ocv_calculator.calculate_ocv_metrics."""
    v = max(0, views or 0)
    likes = int(round(v * (engagement_pct or 0.0) / 100.0)) if v > 0 else 0
    res = calculate_ocv_metrics(views=v, likes=likes, comments=0, shares=0)
    return float(res["total_ocv"])

def enrich_campaign_ocv_metrics(campaign: dict, override_total_ocv: Optional[float] = None) -> dict:
    if not campaign:
        return campaign
    bounty = float(campaign.get("bounty_pool") or 0.0)
    target = float(
        campaign.get("target_ocv") or 
        campaign.get("ocv_target") or 
        (bounty * 10.0 if bounty > 0 else 1000000.0)
    )
    campaign["target_ocv"] = round(target, 2)
    campaign["ocv_value"] = round(campaign_ocv_value(bounty, target), 6)
    if override_total_ocv is not None:
        campaign["total_ocv"] = round(float(override_total_ocv), 2)
    elif "total_ocv" not in campaign:
        try:
            c_clips_resp = supabase.table("clips").select("ocv, is_deleted").eq("campaign_id", campaign["campaign_id"]).execute()
            c_clips_raw = c_clips_resp.data or []
            c_clips = [c for c in c_clips_raw if c.get("is_deleted") is not True]
            campaign["total_ocv"] = round(sum(float(c.get("ocv") or 0.0) for c in c_clips), 2)
        except Exception:
            campaign["total_ocv"] = 0.0
    if target > 0 and campaign["total_ocv"] > target:
        campaign["total_ocv"] = round(target, 2)
    campaign["current_ocv"] = campaign["total_ocv"]
    if target > 0:
        campaign["progress_percentage"] = min(round((campaign["current_ocv"] / target) * 100.0, 2), 100.0)
    else:
        campaign["progress_percentage"] = 0.0
    return campaign

# ---------------- YouTube (Async via httpx) ----------------
YT_ID_RE = re.compile(r"(?:youtube\.com/(?:shorts/|watch\?v=)|youtu\.be/)([A-Za-z0-9_-]{11})")
YT_CHANNEL_HANDLE_RE = re.compile(r"youtube\.com/@([A-Za-z0-9._-]+)")
YT_CHANNEL_ID_RE = re.compile(r"youtube\.com/channel/(UC[A-Za-z0-9_-]{22})")

def yt_video_id(url: str) -> Optional[str]:
    from urllib.parse import urlparse, parse_qs
    if not url:
        return None
    url = url.strip()
    try:
        parsed = urlparse(url)
        if parsed.netloc == "youtu.be" or parsed.netloc.endswith(".youtu.be"):
            path = parsed.path.lstrip("/")
            vid = path.split("/")[0]
            if len(vid) == 11:
                return vid
        
        if "youtube.com" in parsed.netloc:
            if "/shorts/" in parsed.path:
                parts = parsed.path.split("/shorts/")
                if len(parts) > 1:
                    vid = parts[1].split("/")[0]
                    if len(vid) == 11:
                        return vid
            if "/watch" in parsed.path:
                qs = parse_qs(parsed.query)
                v_list = qs.get("v")
                if v_list:
                    vid = v_list[0]
                    if len(vid) == 11:
                        return vid
    except Exception:
        pass
        
    m = YT_ID_RE.search(url)
    return m.group(1) if m else None

async def fetch_youtube_channel(url_or_handle: str):
    """Parse a YouTube channel URL or @handle and return resolved metadata using YouTube Data API if key is present."""
    if not url_or_handle:
        return None
    url_or_handle = url_or_handle.strip()
    
    m_id = YT_CHANNEL_ID_RE.search(url_or_handle)
    channel_id = m_id.group(1) if m_id else None
    
    handle = None
    if "youtube.com/@" in url_or_handle:
        m_h = YT_CHANNEL_HANDLE_RE.search(url_or_handle)
        if m_h:
            handle = m_h.group(1)
    elif url_or_handle.startswith("@"):
        handle = url_or_handle.lstrip("@")
    elif not url_or_handle.startswith("http") and not url_or_handle.startswith("UC"):
        handle = url_or_handle
        
    if not channel_id and not handle and url_or_handle.startswith("UC") and len(url_or_handle) == 24:
        channel_id = url_or_handle
        
    yt_key = (os.environ.get("YOUTUBE_API_KEY") or YOUTUBE_API_KEY or "").strip()
    if yt_key and not yt_key.startswith("AIzaSyMOCK"):
        try:
            params = {"part": "snippet", "key": yt_key}
            if channel_id:
                params["id"] = channel_id
            elif handle:
                params["forHandle"] = f"@{handle}"
            else:
                params["forHandle"] = url_or_handle
                
            log_params = params.copy()
            if "key" in log_params:
                log_params["key"] = "********"
            logger.debug(f"Fetching YouTube channel details with params: {log_params}")
            async with httpx.AsyncClient(timeout=15.0) as client:
                r = await client.get("https://www.googleapis.com/youtube/v3/channels", params=params)
                r.raise_for_status()
                items = r.json().get("items", [])
                if items:
                    snippet = items[0].get("snippet", {})
                    res = {
                        "channel_id": items[0].get("id"),
                        "title": snippet.get("title"),
                        "handle": snippet.get("customUrl"),
                        "thumbnail": snippet.get("thumbnails", {}).get("default", {}).get("url"),
                    }
                    logger.debug(f"Resolved YouTube channel: {res}")
                    return res
        except Exception as e:
            logger.warning(f"YouTube channel fetch failed: {e}")
            
    # No mock fallback: an unresolved channel is reported as unresolved, never fabricated.
    return None

def _parse_yt_count(stats: dict, key: str) -> Optional[int]:
    """Return a non-negative int for a YouTube statistics field, or None when the field is absent
    (e.g. likes/comments hidden by the uploader) or malformed. Absent is NOT the same as zero."""
    raw = stats.get(key) if isinstance(stats, dict) else None
    if raw is None:
        return None
    try:
        return max(0, int(raw))
    except (TypeError, ValueError):
        return None

def _youtube_video_record(item: dict) -> Optional[dict]:
    if not isinstance(item, dict):
        return None
    vid = item.get("id")
    if not isinstance(vid, str) or not vid:
        return None
    s = item.get("statistics") if isinstance(item.get("statistics"), dict) else {}
    sn = item.get("snippet") if isinstance(item.get("snippet"), dict) else {}
    st = item.get("status") if isinstance(item.get("status"), dict) else {}
    return {
        "video_id": vid,
        "title": sn.get("title", ""),
        "channel_id": sn.get("channelId"),
        "channel_title": sn.get("channelTitle"),
        "views": _parse_yt_count(s, "viewCount"),
        "likes": _parse_yt_count(s, "likeCount"),
        "comments": _parse_yt_count(s, "commentCount"),
        "published_at": sn.get("publishedAt"),
        "privacy_status": str(st.get("privacyStatus") or "").strip().lower() or None,
        "upload_status": str(st.get("uploadStatus") or "").strip().lower() or None,
    }

async def fetch_youtube_stats(url: str):
    """Return live YouTube video stats from the YouTube Data API, or None if unavailable.

    Never fabricates data: a missing API key, API error, rate limit or unavailable video all yield None.
    """
    vid = yt_video_id(url)
    if not vid:
        return None
    stats_map, ok = await fetch_youtube_stats_batch([vid])
    rec = stats_map.get(vid) if ok else None
    if not rec:
        return None
    return {**rec, "views": rec["views"] or 0, "likes": rec["likes"] or 0, "comments": rec["comments"] or 0}

async def fetch_youtube_stats_batch(video_ids: list[str], api_key: Optional[str] = None) -> tuple[dict[str, dict], bool]:
    """Fetch authoritative stats for up to 50 videos from the YouTube Data API.

    Returns (stats_map, success). success is False for a missing/mock API key, HTTP errors
    (including 403 quota / 429 rate limit), timeouts and malformed payloads; in that case
    stats_map is empty and callers MUST NOT modify stored metrics. When success is True, a
    requested video id that is absent from stats_map is unavailable (deleted/private).
    Individual count fields are None when YouTube did not return them.
    """
    if not video_ids:
        return {}, True

    video_ids = list(video_ids)[:50]
    key = (api_key if api_key is not None else (os.environ.get("YOUTUBE_API_KEY") or YOUTUBE_API_KEY or "")).strip()
    if not key or key.startswith("AIzaSyMOCK"):
        logger.error("YouTube stats unavailable: YOUTUBE_API_KEY is not configured.")
        return {}, False

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            r = await client.get(
                "https://www.googleapis.com/youtube/v3/videos",
                params={"id": ",".join(video_ids), "part": "statistics,snippet,status", "key": key},
            )
            r.raise_for_status()
            payload = r.json()
    except httpx.HTTPStatusError as e:
        logger.warning(f"YouTube batch fetch failed: HTTP {e.response.status_code}")
        return {}, False
    except Exception as e:
        logger.warning(f"YouTube batch fetch failed: {type(e).__name__}")
        return {}, False

    if not isinstance(payload, dict) or not isinstance(payload.get("items"), list):
        logger.warning("YouTube batch fetch returned a malformed payload.")
        return {}, False

    res: dict[str, dict] = {}
    for item in payload["items"]:
        rec = _youtube_video_record(item)
        if rec and rec["video_id"] in video_ids:
            res[rec["video_id"]] = rec
    return res, True

# ---------------- Notifications ----------------
_MISSING_TABLE_MSG = "NOTIFICATIONS TABLE MISSING: Please run backend/create_notifications_table.sql migration. Notification was NOT stored."

def add_notification(user_id: str, n_type: str, title: str, description: str = "", related_entity: dict = None):
    nid = new_id("notif")
    rec = {
        "notification_id": nid,
        "user_id": user_id,
        "type": n_type,
        "title": title,
        "description": description,
        "related_entity": related_entity or {},
        "is_read": False,
        "created_at": now_iso(),
    }
    try:
        supabase.table("notifications").insert(rec).execute()
    except Exception as e:
        err_str = str(e)
        if "PGRST204" in err_str or "PGRST205" in err_str or "relation" in err_str or "does not exist" in err_str or "42P01" in err_str or "schema cache" in err_str:
            logger.error(_MISSING_TABLE_MSG)
            return None
        else:
            logger.warning(f"Notification insert failed: {e}")
    return nid

def get_notifications(user_id: str) -> list:
    try:
        resp = supabase.table("notifications").select("*").eq("user_id", user_id).order("created_at", desc=True).limit(100).execute()
        return resp.data or []
    except Exception as e:
        logger.warning(f"Notification fetch failed: {e}")
        return []

def mark_notification_read(user_id: str, notification_id: str) -> bool:
    try:
        supabase.table("notifications").update({"is_read": True}).eq("notification_id", notification_id).eq("user_id", user_id).execute()
        return True
    except Exception as e:
        err_str = str(e)
        if "PGRST204" in err_str or "PGRST205" in err_str or "relation" in err_str or "does not exist" in err_str or "42P01" in err_str or "schema cache" in err_str:
            raise HTTPException(500, "Notifications table missing. Please run the migration to create the notifications table.")
        logger.warning(f"mark_notification_read failed: {e}")
        raise

def mark_all_notifications_read(user_id: str) -> bool:
    try:
        supabase.table("notifications").update({"is_read": True}).eq("user_id", user_id).eq("is_read", False).execute()
        return True
    except Exception as e:
        err_str = str(e)
        if "PGRST204" in err_str or "PGRST205" in err_str or "relation" in err_str or "does not exist" in err_str or "42P01" in err_str or "schema cache" in err_str:
            raise HTTPException(500, "Notifications table missing. Please run the migration to create the notifications table.")
        logger.warning(f"mark_all_notifications_read failed: {e}")
        raise

# ---------------- Auth ----------------
_USER_SESSION_CACHE: dict = {}
CACHE_TTL_SECONDS = 30.0

def invalidate_user_session_cache(token: Optional[str] = None, user_id: Optional[str] = None):
    """Clear session cache entry or entire cache."""
    global _USER_SESSION_CACHE
    if token and token in _USER_SESSION_CACHE:
        _USER_SESSION_CACHE.pop(token, None)
    elif user_id:
        _USER_SESSION_CACHE = {k: v for k, v in _USER_SESSION_CACHE.items() if v[0].get("user_id") != user_id}
    else:
        _USER_SESSION_CACHE.clear()

# ---------------- Local SQLite Cache / Fallback Store ----------------
import sqlite3
import json

LOCAL_DB_PATH = ROOT_DIR / "local_dev.db"

# NOTE: every local store helper below is a no-op when LOCAL_FALLBACK_ENABLED is False (production),
# so the tracked SQLite file can never authenticate a session or serve stale user data in production.

def _init_local_db():
    if not LOCAL_FALLBACK_ENABLED:
        return
    try:
        with sqlite3.connect(LOCAL_DB_PATH) as conn:
            conn.execute("""
                CREATE TABLE IF NOT EXISTS local_users (
                    user_id TEXT PRIMARY KEY,
                    email TEXT UNIQUE,
                    data TEXT
                )
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS local_sessions (
                    session_token TEXT PRIMARY KEY,
                    user_id TEXT,
                    expires_at TEXT
                )
            """)
            conn.commit()
    except Exception as e:
        logger.warning(f"Local db init failed: {e}")

_init_local_db()

def save_local_user(user: dict):
    if not LOCAL_FALLBACK_ENABLED:
        return
    try:
        user_id = user.get("user_id")
        email = user.get("email")
        data_str = json.dumps(user)
        with sqlite3.connect(LOCAL_DB_PATH) as conn:
            conn.execute(
                "INSERT OR REPLACE INTO local_users (user_id, email, data) VALUES (?, ?, ?)",
                (user_id, email, data_str)
            )
            conn.commit()
    except Exception as e:
        logger.warning(f"save_local_user failed: {e}")

def get_local_user_by_email(email: str) -> Optional[dict]:
    if not LOCAL_FALLBACK_ENABLED:
        return None
    try:
        with sqlite3.connect(LOCAL_DB_PATH) as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT data FROM local_users WHERE email = ?", (email,))
            row = cursor.fetchone()
            if row:
                return json.loads(row[0])
    except Exception as e:
        logger.warning(f"get_local_user_by_email failed: {e}")
    return None

def get_local_user_by_id(user_id: str) -> Optional[dict]:
    if not LOCAL_FALLBACK_ENABLED:
        return None
    try:
        with sqlite3.connect(LOCAL_DB_PATH) as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT data FROM local_users WHERE user_id = ?", (user_id,))
            row = cursor.fetchone()
            if row:
                return json.loads(row[0])
    except Exception as e:
        logger.warning(f"get_local_user_by_id failed: {e}")
    return None

def get_local_user_by_username(username: str) -> Optional[dict]:
    if not LOCAL_FALLBACK_ENABLED:
        return None
    try:
        with sqlite3.connect(LOCAL_DB_PATH) as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT data FROM local_users")
            rows = cursor.fetchall()
            for r in rows:
                user = json.loads(r[0])
                if user.get("username") == username:
                    return user
    except Exception as e:
        logger.warning(f"get_local_user_by_username failed: {e}")
    return None

def save_local_session(token: str, user_id: str, expires_at: str):
    if not LOCAL_FALLBACK_ENABLED:
        return
    try:
        with sqlite3.connect(LOCAL_DB_PATH) as conn:
            conn.execute(
                "INSERT OR REPLACE INTO local_sessions (session_token, user_id, expires_at) VALUES (?, ?, ?)",
                (token, user_id, expires_at)
            )
            conn.commit()
    except Exception as e:
        logger.warning(f"save_local_session failed: {e}")

def get_local_session(token: str) -> Optional[dict]:
    record = get_local_session_record(token)
    return record[0] if record else None

def get_local_session_record(token: str):
    """Return (user, expires_at) for a local dev session, or None. Disabled in production."""
    if not LOCAL_FALLBACK_ENABLED:
        return None
    try:
        with sqlite3.connect(LOCAL_DB_PATH) as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT user_id, expires_at FROM local_sessions WHERE session_token = ?", (token,))
            row = cursor.fetchone()
            if row:
                user = get_local_user_by_id(row[0])
                if user:
                    return user, row[1]
    except Exception as e:
        logger.warning(f"get_local_session failed: {e}")
    return None

def _session_expiry_epoch(expires_at: Any) -> Optional[float]:
    """Parse a stored expires_at into a UTC epoch. Returns None if missing/unparseable."""
    try:
        dt = parse_dt(expires_at) if expires_at else None
    except Exception:
        dt = None
    return dt.timestamp() if dt else None

def _normalize_user_numbers(user: dict) -> dict:
    user["wallet_balance"] = float(user.get("wallet_balance") or 0.0)
    user["total_earnings"] = float(user.get("total_earnings") or 0.0)
    user["total_withdrawn"] = float(user.get("total_withdrawn") or 0.0)
    return user

class SessionStoreUnavailable(Exception):
    """Raised when the authoritative session store (Supabase) cannot be queried."""

def _fetch_session_by_token(token: str):
    """Return (user, expires_at) for a session token, or None if no such session.

    Production: Supabase is authoritative. Lookup failures raise SessionStoreUnavailable and
    there is NO SQLite fallback. Development: falls back to the local SQLite store.
    """
    try:
        sess_resp = (
            supabase.table("sessions")
            .select("*")
            .eq("session_token", token)
            .maybe_single()
            .execute()
        )
        if sess_resp and sess_resp.data:
            user_resp = (
                supabase.table("users")
                .select("*")
                .eq("user_id", sess_resp.data["user_id"])
                .maybe_single()
                .execute()
            )
            if user_resp and user_resp.data:
                user = _normalize_user_numbers(dict(user_resp.data))
                expires_at = sess_resp.data.get("expires_at")
                save_local_user(user)
                save_local_session(token, user["user_id"], expires_at or "")
                return user, expires_at
            return None
        if not LOCAL_FALLBACK_ENABLED:
            return None
    except Exception as e:
        logger.warning(f"Supabase session lookup failed: {type(e).__name__}")
        if not LOCAL_FALLBACK_ENABLED:
            raise SessionStoreUnavailable() from e

    # Development only: fallback to local session store
    record = get_local_session_record(token)
    if record:
        return _normalize_user_numbers(record[0]), record[1]
    return None

def _fetch_user_by_token(token: str) -> Optional[dict]:
    """Backwards-compatible helper: returns the user for a token, or None (no validation)."""
    try:
        record = _fetch_session_by_token(token)
    except SessionStoreUnavailable:
        return None
    return record[0] if record else None

def _extract_candidate_tokens(session_token: Optional[str], authorization: Optional[str]) -> List[str]:
    """Explicit Bearer token first, then cookie, so a stale cookie cannot shadow a valid bearer token."""
    candidates: List[str] = []
    if authorization and authorization.startswith("Bearer "):
        bearer = authorization.split(" ", 1)[1].strip()
        if bearer:
            candidates.append(bearer)
    if session_token and session_token not in candidates:
        candidates.append(session_token)
    return candidates

def _cached_user_for_token(token: str, now: float) -> Optional[dict]:
    entry = _USER_SESSION_CACHE.get(token)
    if not entry:
        return None
    cached_user, expire_at = entry
    if now >= expire_at:
        _USER_SESSION_CACHE.pop(token, None)
        return None
    # Re-check allowlist on every request so allowlist removals take effect immediately.
    if not is_email_allowed(cached_user.get("email")):
        _USER_SESSION_CACHE.pop(token, None)
        return None
    return dict(cached_user)

async def _resolve_valid_session(token: str, now: float) -> Optional[dict]:
    """Return the user for a valid, unexpired, allowlisted session; None otherwise.

    Raises HTTPException(503) when the session store is unavailable in production or
    when production access control is not configured.
    """
    cached = _cached_user_for_token(token, now)
    if cached is not None:
        return cached

    try:
        record = await asyncio.to_thread(_fetch_session_by_token, token)
    except SessionStoreUnavailable:
        raise HTTPException(503, "Authentication service temporarily unavailable.")
    if not record:
        return None
    user, expires_at = record

    expiry = _session_expiry_epoch(expires_at)
    if expiry is None or expiry <= now:
        # Missing/unparseable/expired expiry => reject (fail closed).
        return None

    check_email_allowed(user.get("email"))  # raises 403 / 503

    _USER_SESSION_CACHE[token] = (user, min(now + CACHE_TTL_SECONDS, expiry))
    return dict(user)

async def get_current_user(request: Request,
                           session_token: Optional[str] = Cookie(None),
                           authorization: Optional[str] = Header(None)):
    candidates = _extract_candidate_tokens(session_token, authorization)
    if not candidates:
        raise HTTPException(401, "Not authenticated")

    # Production with no allowlist: reject everything before touching the session store.
    check_email_allowed_configured()

    now = time.time()
    forbidden: Optional[HTTPException] = None
    for token in candidates:
        try:
            user = await _resolve_valid_session(token, now)
        except HTTPException as exc:
            if exc.status_code == 403:
                forbidden = exc
                continue
            raise
        if user:
            return user
        _USER_SESSION_CACHE.pop(token, None)

    if forbidden is not None:
        raise forbidden
    raise HTTPException(401, "Not authenticated")

async def require_private_beta_user(request: Request,
                                    session_token: Optional[str] = Cookie(None),
                                    authorization: Optional[str] = Header(None)):
    """Router/route-level dependency: requires a valid, unexpired session of an allowlisted user."""
    return await get_current_user(request, session_token, authorization)

async def require_role(user: dict, role: str):
    if user.get("role") != role and user.get("role") != "ADMIN":
        raise HTTPException(403, f"Requires role: {role}")

# ---------------- Schemas ----------------
class SetRoleIn(BaseModel):
    role: str  # EDITOR | CREATOR

class UpdateProfileIn(BaseModel):
    username: Optional[str] = None
    name: Optional[str] = None
    display_name: Optional[str] = None
    bio: Optional[str] = None
    active_platforms: Optional[List[str]] = None
    is_earnings_public: Optional[bool] = None
    payout_upi: Optional[str] = None
    avatar_url: Optional[str] = None
    socials: Optional[dict] = None

class FeaturedClipIn(BaseModel):
    # views / points / ocv are accepted for backwards compatibility but IGNORED: the server
    # derives them from the editor's own verified submissions (see add_featured_clip).
    model_config = ConfigDict(extra="ignore")

    title: str = Field(..., min_length=1, max_length=200)
    platform: str = Field(..., max_length=40)
    views: int = 0
    points: float = 0
    ocv: Optional[float] = 0.0
    thumbnail_url: Optional[str] = Field(None, max_length=500)
    video_url: Optional[str] = Field(None, max_length=500)

SUPPORTED_CAMPAIGN_PLATFORMS = ("YOUTUBE_SHORTS", "INSTAGRAM_REELS")

class JoinCampaignIn(BaseModel):
    youtube_channel: Optional[str] = None
    instagram_account: Optional[str] = None
    platform: Optional[str] = None

class VerifyYouTubeIn(BaseModel):
    youtube_channel: str

class StartYouTubeVerificationIn(BaseModel):
    youtube_channel: str

class CashoutIn(BaseModel):
    amount: float
    simulate_failure: Optional[bool] = None
    payout_method: Optional[str] = None
    payout_details: Optional[dict] = None

class CampaignStatusIn(BaseModel):
    status: str

class WithdrawalStatusIn(BaseModel):
    status: str
    payment_reference: Optional[str] = None

class PublishCampaignIn(BaseModel):
    payment_method: str = "BANK_TRANSFER"
    payment_reference: str

class ApprovalDecisionIn(BaseModel):
    decision: Literal["APPROVE", "REJECT"]

class FundingDecisionIn(BaseModel):
    decision: Literal["APPROVE", "REJECT"]

class PayEditorIn(BaseModel):
    payment_reference: str

class BankDetailsIn(BaseModel):
    payout_method: str = "UPI"
    upi_id: Optional[str] = None
    bank_name: Optional[str] = None
    bank_account_number: Optional[str] = None
    bank_account_name: Optional[str] = None
    bank_ifsc: Optional[str] = None

class CreateCampaignIn(BaseModel):
    title: str
    content_type: str
    description: str
    clip_guidelines: str = ""
    bounty_pool: float = Field(..., ge=1000.0)
    max_clips_per_editor: int = Field(10, ge=1, le=100)
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    source_video_urls: List[str] = []
    allowed_platforms: List[str] = ["YOUTUBE_SHORTS"]
    brief: Optional[dict] = None
    assets: Optional[dict] = None
    thumbnail_url: Optional[str] = Field(None, max_length=1000)
    editor_pool_pct: float = Field(60.0, ge=0.0, le=100.0)
    performance_pool_pct: float = Field(30.0, ge=0.0, le=100.0)
    bonus_pool_pct: float = Field(10.0, ge=0.0, le=100.0)
    min_duration_days: int = 7
    early_close_penalty_pct: float = 20.0

    @model_validator(mode="after")
    def _pools_must_total_100(self):
        total = self.editor_pool_pct + self.performance_pool_pct + self.bonus_pool_pct
        if abs(total - 100.0) > 0.01:
            raise ValueError("editor_pool_pct, performance_pool_pct and bonus_pool_pct must total 100")
        return self

class SubmitClipIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    campaign_id: str
    platform: Optional[str] = "YOUTUBE_SHORTS"
    clip_url: str
    media_id: Optional[str] = None

class CreatorApplyIn(BaseModel):
    name: str
    email: str
    youtube: Optional[str] = None
    instagram: Optional[str] = None
    tiktok: Optional[str] = None
    twitter: Optional[str] = None
    linkedin: Optional[str] = None
    website: Optional[str] = None
    content_type: str
    how_heard_about_us: Optional[str] = None
