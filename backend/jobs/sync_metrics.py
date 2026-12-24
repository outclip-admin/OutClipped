"""Background metric synchronisation entry points.

There is exactly ONE sync implementation: `routers.campaigns.sync_clips_internal`, which reads
authoritative statistics from the YouTube Data API and updates `clips`, campaign totals and editor
lifetime points. This module only provides:

  * `sync_all_active_participations`  - stable name used by the per-campaign refresh endpoint.
  * `run_scheduled_metric_sync`       - the APScheduler job (takes a cross-worker DB lease first).

Metrics are never fabricated here: if the YouTube API key is missing or YouTube errors out, the sync
is skipped and stored metrics are left unchanged.
"""
import os
import re
import socket
import logging
from typing import Optional, Dict, Any
from urllib.parse import urlparse, parse_qs

logger = logging.getLogger("outclip.sync_metrics")

YT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
SYNC_JOB_NAME = "metric_sync"
SYNC_LEASE_TTL_SECONDS = 20 * 60


def extract_youtube_id(url: str) -> Optional[str]:
    """Extract an 11-character YouTube video ID from a Shorts / watch / youtu.be URL (strict host check)."""
    if not url or not isinstance(url, str):
        return None
    try:
        parsed = urlparse(url.strip())
    except ValueError:
        return None
    host = (parsed.hostname or "").lower()
    segments = [seg for seg in (parsed.path or "").split("/") if seg]
    vid: Optional[str] = None
    if host in ("youtu.be", "www.youtu.be"):
        vid = segments[0] if len(segments) == 1 else None
    elif host in ("youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"):
        if len(segments) == 2 and segments[0] in ("shorts", "embed"):
            vid = segments[1]
        elif segments == ["watch"]:
            v_vals = parse_qs(parsed.query).get("v")
            vid = v_vals[0] if v_vals and len(v_vals) == 1 else None
    return vid if vid and YT_ID_RE.fullmatch(vid) else None


async def sync_all_active_participations(campaign_id: Optional[str] = None, manual: bool = False) -> Dict[str, Any]:
    """Refresh YouTube metrics for active campaigns (optionally one campaign). See module docstring."""
    from routers.campaigns import sync_clips_internal
    return await sync_clips_internal(campaign_id=campaign_id, manual=manual)


def _acquire_lease() -> bool:
    """Try to become the single worker running the scheduled sync.

    Returns False only when another worker definitely holds the lease. If the lease function is
    unavailable (migration not applied) we proceed: syncs are idempotent absolute updates, so a
    duplicate run only wastes a little API quota.
    """
    try:
        from deps import supabase
        owner = f"{socket.gethostname()}:{os.getpid()}"
        resp = supabase.rpc(
            "acquire_job_lease",
            {"p_job_name": SYNC_JOB_NAME, "p_ttl_seconds": SYNC_LEASE_TTL_SECONDS, "p_owner": owner},
        ).execute()
        return bool(resp.data)
    except Exception as exc:
        logger.warning(f"Metric sync lease unavailable ({type(exc).__name__}); proceeding without lease.")
        return True


async def run_scheduled_metric_sync() -> Dict[str, Any]:
    """APScheduler entry point. Never raises: a failed run must not kill the scheduler."""
    try:
        if not _acquire_lease():
            logger.info("Metric sync already running on another worker; skipping this run.")
            return {"status": "skipped", "synced_clips_count": 0, "message": "lease held elsewhere"}
        try:
            from services.instagram_oauth import proactively_refresh_expiring_instagram_tokens
            await proactively_refresh_expiring_instagram_tokens()
        except Exception as ig_exc:
            logger.warning(f"Instagram proactive token refresh skipped ({type(ig_exc).__name__}).")
        result = await sync_all_active_participations()
        logger.info(
            f"Scheduled metric sync: status={result.get('status')} synced={result.get('synced_clips_count', 0)} "
            f"failed_batches={result.get('failed_batches', 0)} failed_clips={result.get('failed_clips', 0)}"
        )
        return result
    except Exception as exc:
        logger.error(f"Scheduled metric sync crashed: {type(exc).__name__}: {exc}", exc_info=True)
        return {"status": "error", "synced_clips_count": 0, "message": "sync crashed"}
