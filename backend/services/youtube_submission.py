# backend/services/youtube_submission.py
import re
from datetime import datetime, timezone
from typing import Dict, List, Optional

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict

from deps import db_exec
from deps import clean_doc, logger, new_id, now_iso
from ocv_calculator import calculate_ocv_metrics
from services.campaign_metrics import (
    _call_recompute_campaign,
    _db,
    _get_youtube_api_key,
    _sync_editor_participation_snapshot,
    extract_shorts_video_id,
    is_same_clip_match,
)


class SubmitShortIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    short_url: str


_VALID_YT_CHANNEL_ID_RE = re.compile(r"^UC[A-Za-z0-9_-]{2,}$")
_JOIN_YT_CHANNEL_ID_URL_RE = re.compile(r"youtube\.com/channel/(UC[A-Za-z0-9_-]{2,})", re.IGNORECASE)
_JOIN_YT_HANDLE_URL_RE = re.compile(r"youtube\.com/@([A-Za-z0-9._-]+)", re.IGNORECASE)

_DAILY_SUBMISSION_LIMIT = 10
_MAX_YOUTUBE_SHORT_DURATION_SECONDS = 180.0
_ISO8601_DURATION_RE = re.compile(
    r"^P"
    r"(?:(?P<years>\d+)Y)?"
    r"(?:(?P<months>\d+)M)?"
    r"(?:(?P<weeks>\d+)W)?"
    r"(?:(?P<days>\d+)D)?"
    r"(?:T"
    r"(?:(?P<hours>\d+)H)?"
    r"(?:(?P<minutes>\d+)M)?"
    r"(?:(?P<seconds>\d+(?:\.\d+)?)S)?"
    r")?$"
)


def _is_valid_yt_channel_id(value: object) -> bool:
    return isinstance(value, str) and bool(_VALID_YT_CHANNEL_ID_RE.fullmatch(value.strip()))


def _get_verified_youtube_accounts(user: dict) -> List[dict]:
    uid = str(user.get("user_id") or "").strip()
    if not uid:
        return []
    try:
        sa_resp = _db().table("social_accounts").select("*").eq("user_id", uid).execute()
        sa_records = sa_resp.data if hasattr(sa_resp, "data") else (sa_resp.get("data") or [])
    except Exception as sa_err:
        logger.error(f"Authoritative social_accounts lookup failed for user {uid}: {type(sa_err).__name__}")
        raise HTTPException(
            status_code=503,
            detail="Channel verification service is temporarily unavailable.",
        )

    verified_rows: List[dict] = []
    for sa in (sa_records or []):
        if not isinstance(sa, dict):
            continue
        if str(sa.get("user_id") or "").strip() != uid:
            continue
        if str(sa.get("platform") or "").strip().lower() not in ("youtube", "yt"):
            continue
        if sa.get("verified") is not True:
            continue
        acc_id = str(sa.get("account_id") or "").strip()
        if _is_valid_yt_channel_id(acc_id):
            verified_rows.append(sa)

    return verified_rows


def _get_verified_youtube_channel_ids(user: dict) -> set[str]:
    return {str(sa["account_id"]).strip() for sa in _get_verified_youtube_accounts(user)}


async def _resolve_verified_join_channel(user: dict, raw_channel: Optional[str]) -> dict:
    verified_accounts = _get_verified_youtube_accounts(user)
    if not verified_accounts:
        raise HTTPException(
            status_code=403,
            detail="You must verify your YouTube channel before joining a campaign.",
        )

    cleaned = (raw_channel or "").strip()
    if not cleaned:
        raise HTTPException(
            status_code=400,
            detail="YouTube channel is required.",
        )

    by_id: Dict[str, dict] = {str(sa["account_id"]).strip(): sa for sa in verified_accounts}
    by_handle: Dict[str, dict] = {}
    for sa in verified_accounts:
        raw_h = str(sa.get("account_handle") or "").strip().lstrip("@").lower()
        if raw_h:
            by_handle[raw_h] = sa

    matched_sa: Optional[dict] = None

    m_url_id = _JOIN_YT_CHANNEL_ID_URL_RE.search(cleaned)
    if m_url_id:
        candidate_id = m_url_id.group(1)
        matched_sa = by_id.get(candidate_id)
        if not matched_sa:
            raise HTTPException(
                status_code=400,
                detail="Selected YouTube channel is not verified on your profile.",
            )
    elif _is_valid_yt_channel_id(cleaned):
        matched_sa = by_id.get(cleaned)
        if not matched_sa:
            raise HTTPException(
                status_code=400,
                detail="Selected YouTube channel is not verified on your profile.",
            )
    else:
        candidate_handle: Optional[str] = None
        m_url_h = _JOIN_YT_HANDLE_URL_RE.search(cleaned)
        if m_url_h:
            candidate_handle = m_url_h.group(1)
        elif cleaned.startswith("@"):
            candidate_handle = cleaned.lstrip("@").strip()
        elif not cleaned.lower().startswith(("http://", "https://")):
            candidate_handle = cleaned

        if candidate_handle:
            matched_sa = by_handle.get(candidate_handle.lower())
            if not matched_sa:
                api_key = _get_youtube_api_key()
                if api_key and not api_key.startswith("AIzaSyMOCK"):
                    try:
                        async with httpx.AsyncClient(timeout=10.0) as client:
                            yt_resp = await client.get(
                                "https://www.googleapis.com/youtube/v3/channels",
                                params={
                                    "part": "snippet",
                                    "forHandle": f"@{candidate_handle}",
                                    "key": api_key,
                                },
                            )
                            yt_resp.raise_for_status()
                            items = (yt_resp.json() or {}).get("items") or []
                    except HTTPException:
                        raise
                    except Exception as exc:
                        logger.warning(f"YouTube channel lookup failed during join ({type(exc).__name__})")
                        raise HTTPException(
                            status_code=502,
                            detail="Failed to verify YouTube channel with YouTube.",
                        )
                    if items and isinstance(items[0], dict):
                        resolved_id = str(items[0].get("id") or "").strip()
                        matched_sa = by_id.get(resolved_id)

    if not matched_sa:
        raise HTTPException(
            status_code=400,
            detail="Selected YouTube channel is not verified on your profile.",
        )

    acc_id = str(matched_sa["account_id"]).strip()
    raw_handle = str(matched_sa.get("account_handle") or "").strip()
    fmt_handle = f"@{raw_handle.lstrip('@')}" if raw_handle else None
    return {
        "channel_id": acc_id,
        "title": matched_sa.get("account_name") or fmt_handle or acc_id,
        "handle": fmt_handle,
        "thumbnail": matched_sa.get("avatar_url"),
        "verified": True,
    }


def _enforce_daily_submission_limit(editor_id: str) -> None:
    """Fast pre-check (saves a YouTube API call). The authoritative, race-free check is in submit_clip_atomic."""
    now = datetime.now(timezone.utc)
    start_of_today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    today_clips_resp = (
        _db().table("clips")
        .select("clip_id, is_deleted")
        .eq("editor_id", editor_id)
        .gte("submitted_at", start_of_today.isoformat())
        .execute()
    )
    raw_today = today_clips_resp.data if hasattr(today_clips_resp, "data") else (today_clips_resp.get("data") or [])
    active_today = [
        cl for cl in (raw_today or [])
        if isinstance(cl, dict) and cl.get("is_deleted") is not True and str(cl.get("is_deleted")).lower() != "true"
    ]
    if len(active_today) >= _DAILY_SUBMISSION_LIMIT:
        raise HTTPException(
            status_code=400,
            detail=f"Daily submission limit reached. You can submit up to {_DAILY_SUBMISSION_LIMIT} clips per day.",
        )


def _parse_iso8601_duration_seconds(raw_duration: object) -> Optional[float]:
    if not isinstance(raw_duration, str):
        return None
    s = raw_duration.strip()
    if not s:
        return None
    match = _ISO8601_DURATION_RE.fullmatch(s)
    if not match:
        return None
    groups = match.groupdict()
    if all(v is None for v in groups.values()):
        return None
    if "T" in s and all(groups[k] is None for k in ("hours", "minutes", "seconds")):
        return None

    years = int(groups["years"] or 0)
    months = int(groups["months"] or 0)
    weeks = int(groups["weeks"] or 0)
    days = int(groups["days"] or 0)
    hours = int(groups["hours"] or 0)
    minutes = int(groups["minutes"] or 0)
    seconds = float(groups["seconds"] or 0.0)

    return (
        years * 31_536_000.0
        + months * 2_592_000.0
        + weeks * 604_800.0
        + days * 86_400.0
        + hours * 3_600.0
        + minutes * 60.0
        + seconds
    )


async def _fetch_authoritative_youtube_video(video_id: str) -> dict:
    api_key = _get_youtube_api_key()
    if not api_key or api_key.startswith("AIzaSyMOCK"):
        logger.error("YouTube submission rejected: YOUTUBE_API_KEY is not configured.")
        raise HTTPException(
            status_code=503,
            detail="YouTube verification service is unavailable. Please try again later.",
        )

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            yt_resp = await client.get(
                "https://www.googleapis.com/youtube/v3/videos",
                params={
                    "id": video_id,
                    "part": "snippet,statistics,status,contentDetails",
                    "key": api_key,
                },
            )
            yt_resp.raise_for_status()
            payload_json = yt_resp.json()
    except HTTPException:
        raise
    except httpx.TimeoutException:
        logger.warning(f"YouTube API timeout while verifying video_id={video_id}")
        raise HTTPException(
            status_code=502,
            detail="YouTube verification timed out. Please try again.",
        )
    except httpx.HTTPStatusError as exc:
        logger.warning(
            f"YouTube API HTTP {exc.response.status_code} while verifying video_id={video_id}"
        )
        raise HTTPException(
            status_code=502,
            detail="Failed to verify video with YouTube.",
        )
    except Exception as exc:
        logger.warning(
            f"YouTube API request error ({type(exc).__name__}) while verifying video_id={video_id}"
        )
        raise HTTPException(
            status_code=502,
            detail="Failed to verify video with YouTube.",
        )

    if not isinstance(payload_json, dict):
        raise HTTPException(status_code=502, detail="Invalid response from YouTube API.")

    yt_items = payload_json.get("items") or []
    if not yt_items:
        raise HTTPException(
            status_code=400,
            detail="Video not found, private, or unavailable on YouTube. Check the URL.",
        )

    item_0 = yt_items[0] if isinstance(yt_items[0], dict) else {}
    returned_id = str(item_0.get("id") or video_id)
    if returned_id != video_id:
        raise HTTPException(status_code=400, detail="Video ID mismatch from YouTube API.")

    status_info = item_0.get("status")
    if not isinstance(status_info, dict):
        raise HTTPException(
            status_code=400,
            detail="Video status metadata is unavailable on YouTube.",
        )

    upload_status = str(status_info.get("uploadStatus") or "").strip().lower()
    if upload_status in ("rejected", "failed", "deleted"):
        raise HTTPException(
            status_code=400,
            detail="This YouTube video is private, deleted, or unavailable.",
        )

    privacy_status = str(status_info.get("privacyStatus") or "").strip().lower()
    if privacy_status != "public":
        raise HTTPException(
            status_code=400,
            detail="Only public YouTube Shorts are eligible. Private or unlisted videos cannot be submitted.",
        )

    snippet = item_0.get("snippet")
    stats = item_0.get("statistics")
    if not isinstance(snippet, dict) or not isinstance(stats, dict):
        raise HTTPException(status_code=400, detail="Video metadata is unavailable on YouTube.")

    live_broadcast = str(snippet.get("liveBroadcastContent") or "").strip().lower()
    if live_broadcast != "none":
        raise HTTPException(
            status_code=400,
            detail="Livestreams and upcoming broadcasts are not eligible. Please submit a published YouTube Short.",
        )

    content_details = item_0.get("contentDetails")
    raw_duration = content_details.get("duration") if isinstance(content_details, dict) else None
    duration_seconds = _parse_iso8601_duration_seconds(raw_duration)
    if duration_seconds is None or duration_seconds <= 0:
        raise HTTPException(
            status_code=400,
            detail="Could not verify video duration from YouTube. Ensure the video is a valid published YouTube Short.",
        )
    if duration_seconds > _MAX_YOUTUBE_SHORT_DURATION_SECONDS:
        raise HTTPException(
            status_code=400,
            detail="Video exceeds the maximum YouTube Shorts duration of 180 seconds.",
        )

    channel_id = (snippet.get("channelId") or "").strip()
    if not channel_id:
        raise HTTPException(
            status_code=400,
            detail="Could not verify the channel owner for this YouTube video.",
        )

    published_at = (snippet.get("publishedAt") or "").strip() or now_iso()
    channel_title = snippet.get("channelTitle") or None
    title = (snippet.get("title") or "").strip() or f"YouTube Short {video_id}"

    try:
        views = max(0, int(stats.get("viewCount", 0) or 0))
        likes = max(0, int(stats.get("likeCount", 0) or 0))
        comments = max(0, int(stats.get("commentCount", 0) or 0))
    except (TypeError, ValueError):
        raise HTTPException(
            status_code=502,
            detail="Malformed statistics returned by YouTube API.",
        )

    return {
        "video_id": video_id,
        "channel_id": channel_id,
        "channel_title": channel_title,
        "title": title,
        "published_at": published_at,
        "duration_seconds": duration_seconds,
        "views": views,
        "likes": likes,
        "comments": comments,
    }


def _persist_clip_atomic(
    *,
    campaign_id: str,
    editor_id: str,
    clip_fields: dict,
    raw_ocv: float,
    target_ocv: float,
    duplicate_detail: str,
) -> dict:
    """Persist a verified submission through the row-locked `submit_clip_atomic` database function."""
    try:
        resp = _db().rpc(
            "submit_clip_atomic",
            {
                "p_campaign_id": campaign_id,
                "p_editor_id": editor_id,
                "p_clip": clip_fields,
                "p_raw_ocv": round(float(raw_ocv), 4),
                "p_target_ocv": round(float(target_ocv), 4),
                "p_daily_limit": _DAILY_SUBMISSION_LIMIT,
            },
        ).execute()
    except Exception as exc:
        logger.error(
            f"submit_clip_atomic failed ({type(exc).__name__}). If this is a missing-function error, "
            f"apply backend/migrations/p1_beta_integrity.sql. Detail: {str(exc)[:300]}"
        )
        raise HTTPException(
            status_code=503,
            detail="Submissions are temporarily unavailable. Please try again shortly.",
        )

    data = resp.data if hasattr(resp, "data") else (resp.get("data") if isinstance(resp, dict) else None)
    if isinstance(data, list) and len(data) == 1:
        data = data[0]
    if not isinstance(data, dict):
        logger.error("submit_clip_atomic returned an unexpected payload.")
        raise HTTPException(status_code=503, detail="Submissions are temporarily unavailable. Please try again shortly.")

    if data.get("ok") is True and isinstance(data.get("clip"), dict):
        return data

    code = str(data.get("code") or "")
    if code == "DUPLICATE":
        raise HTTPException(status_code=400, detail=duplicate_detail)
    if code == "DAILY_LIMIT":
        raise HTTPException(
            status_code=400,
            detail=f"Daily submission limit reached. You can submit up to {_DAILY_SUBMISSION_LIMIT} clips per day.",
        )
    if code == "EDITOR_CLIP_LIMIT":
        raise HTTPException(
            status_code=400,
            detail=f"You have reached this campaign's limit of {data.get('limit')} clips per editor.",
        )
    if code == "OCV_EXHAUSTED":
        raise HTTPException(
            status_code=400,
            detail="This campaign has reached its OCV target and is no longer accepting submissions.",
        )
    if code == "CAMPAIGN_CLOSED":
        raise HTTPException(status_code=400, detail="Campaign not accepting clips")
    if code == "CAMPAIGN_NOT_FOUND":
        raise HTTPException(status_code=404, detail="Campaign not found")
    logger.error(f"submit_clip_atomic rejected submission with code={code!r}")
    raise HTTPException(status_code=500, detail="Submission failed due to an internal error.")


async def _verify_and_persist_youtube_submission(
    *,
    campaign_id: str,
    camp: dict,
    user: dict,
    raw_url: str,
    channel_mismatch_detail: str,
    duplicate_detail: str,
    sync_participation_snapshot: bool = True,
) -> dict:
    user_verified_ids = _get_verified_youtube_channel_ids(user)
    if not user_verified_ids:
        logger.warning(f"YouTube submission blocked - User {user['user_id']} has no verified YouTube channel.")
        raise HTTPException(
            status_code=403,
            detail="You must verify your YouTube channel before submitting Shorts.",
        )

    clip_url = (raw_url or "").strip()
    video_id = extract_shorts_video_id(clip_url)
    if not video_id:
        raise HTTPException(
            status_code=400,
            detail="Invalid YouTube Shorts URL. Expected format: https://youtube.com/shorts/VIDEO_ID",
        )

    _enforce_daily_submission_limit(user["user_id"])

    yt_meta = await _fetch_authoritative_youtube_video(video_id)
    video_channel_id = yt_meta["channel_id"]
    if video_channel_id not in user_verified_ids:
        logger.warning(
            f"YouTube channel verification failed. Video Owner: '{video_channel_id}' "
            f"(Title: '{yt_meta.get('channel_title')}'), User Verified IDs: {list(user_verified_ids)}"
        )
        raise HTTPException(status_code=400, detail=channel_mismatch_detail)

    existing_res = (
        (await db_exec(_db().table("clips")
        .select("*")
        .eq("campaign_id", campaign_id)))
    )
    clips_in_camp = existing_res.data if hasattr(existing_res, "data") else (existing_res.get("data") or [])

    active_dups = [
        cl for cl in clips_in_camp
        if cl.get("is_deleted") is not True and str(cl.get("is_deleted")).lower() != "true"
        and is_same_clip_match(cl, video_id, clip_url)
    ]
    if active_dups:
        raise HTTPException(status_code=400, detail=duplicate_detail)

    ocv_metrics = calculate_ocv_metrics(
        views=yt_meta["views"],
        likes=yt_meta["likes"],
        comments=yt_meta["comments"],
        shares=0,
    )
    raw_ocv = float(ocv_metrics["total_ocv"])
    engagement_pct = float(ocv_metrics["engagement_rate"])
    engagement_mult = float(ocv_metrics["engagement_multiplier"])

    bounty = float(camp.get("bounty_pool") or 0.0)
    target_ocv = float(
        camp.get("ocv_target")
        or camp.get("target_ocv")
        or (bounty * 10.0 if bounty > 0 else 1000000.0)
    )

    yt_meta_record = {
        **yt_meta,
        "shares": 0,
        "raw_ocv": raw_ocv,
    }

    clip_fields = {
        "campaign_id": campaign_id,
        "editor_id": user["user_id"],
        "platform": "YOUTUBE_SHORTS",
        "clip_url": clip_url,
        "views": int(ocv_metrics["views"]),
        "likes": int(ocv_metrics["likes"]),
        "comments": int(ocv_metrics["comments"]),
        "retention_pct": 0.0,
        "engagement_pct": engagement_pct,
        "points": 0.0,
        "retention_mult": 1.0,
        "engagement_mult": engagement_mult,
        "hit_mult": 1.0,
        "ocv": 0.0,
        "analytics_screen_path": None,
        "analytics_verified": True,
        "yt_meta": yt_meta_record,
        "submitted_at": now_iso(),
        "video_id": video_id,
        "channel_id": video_channel_id,
        "title": yt_meta["title"],
        "channel_name": yt_meta["channel_title"],
        "status": "APPROVED",
        "is_deleted": False,
        "deleted_at": None,
        "published_at": yt_meta["published_at"],
    }

    saved = _persist_clip_atomic(
        campaign_id=campaign_id,
        editor_id=user["user_id"],
        clip_fields={"clip_id": new_id("clip"), **clip_fields},
        raw_ocv=raw_ocv,
        target_ocv=target_ocv,
        duplicate_detail=duplicate_detail,
    )
    doc = saved["clip"]
    capped_earned_ocv = float(saved["capped_ocv"])

    if capped_earned_ocv < raw_ocv:
        logger.info(
            f"OCV capped at campaign limit. Campaign {campaign_id}: "
            f"raw_ocv={raw_ocv}, capped_earned_ocv={capped_earned_ocv}, target_ocv={target_ocv}"
        )

    if sync_participation_snapshot:
        try:
            _sync_editor_participation_snapshot(
                campaign_id=campaign_id,
                editor_id=user["user_id"],
                latest_clip_url=clip_url,
            )
        except Exception as part_err:
            logger.warning(f"Failed to update participation metrics: {part_err}")

    try:
        await _call_recompute_campaign(campaign_id)
    except Exception as rc_err:
        logger.warning(f"recompute_campaign failed after committed submission {doc.get('clip_id')}: {rc_err}")
    return clean_doc(doc)
