# backend/services/instagram_submission.py
"""Instagram Reel join resolution and authoritative submission verification.

Ownership is proven by the editor's own Instagram Login token: the Reel must be returned by the
Graph API for the connected professional account and be a REELS media product. OCV uses the
canonical calculator with shares=0 (cross-platform parity with YouTube); shares/saves/reach are
stored only as optional enrichment in clips.yt_meta.
"""
import re
from typing import List, Optional
from urllib.parse import urlparse

from fastapi import HTTPException

from deps import clean_doc, db_exec, logger, new_id, now_iso
from ocv_calculator import calculate_ocv_metrics
from services.campaign_metrics import (
    _call_recompute_campaign,
    _db,
    _sync_editor_participation_snapshot,
)
from services.instagram_oauth import (
    MEDIA_FIELDS,
    InstagramGraphError,
    _graph_error_to_http,
    fetch_instagram_media_insights_raw,
    get_valid_instagram_access_token,
    graph_get,
    is_reel_media,
)
from services.youtube_submission import _enforce_daily_submission_limit, _persist_clip_atomic

_IG_ALLOWED_HOSTS = frozenset({"instagram.com", "www.instagram.com", "m.instagram.com"})
_IG_SHORTCODE_RE = re.compile(r"^[A-Za-z0-9_-]{5,32}$")


def extract_instagram_shortcode(url: str) -> Optional[str]:
    if not url or not isinstance(url, str):
        return None
    cleaned = url.strip()
    if not cleaned or any(ch.isspace() for ch in cleaned):
        return None
    try:
        parsed = urlparse(cleaned)
    except Exception:
        return None
    if (parsed.scheme or "").lower() not in ("http", "https"):
        return None
    if (parsed.hostname or "").lower() not in _IG_ALLOWED_HOSTS:
        return None
    segments = [s for s in (parsed.path or "").split("/") if s]
    # /reel/<code>, /reels/<code>, /p/<code>  (type is enforced later from the Graph API response)
    if len(segments) == 2 and segments[0] in ("reel", "reels", "p"):
        code = segments[1]
    else:
        return None
    return code if _IG_SHORTCODE_RE.fullmatch(code) else None


def _get_verified_instagram_accounts(user: dict, *, sb=None) -> List[dict]:
    uid = str(user.get("user_id") or "").strip()
    if not uid:
        return []
    db = sb or _db()
    try:
        resp = db.table("social_accounts").select("*").eq("user_id", uid).execute()
        rows = resp.data if hasattr(resp, "data") else (resp.get("data") or [])
    except Exception as exc:
        logger.error(f"Authoritative Instagram social_accounts lookup failed ({type(exc).__name__}).")
        raise HTTPException(status_code=503, detail="Account verification service is temporarily unavailable.")
    out = []
    for r in rows or []:
        if not isinstance(r, dict):
            continue
        if str(r.get("user_id") or "").strip() != uid:
            continue
        if str(r.get("platform") or "").strip().lower() != "instagram":
            continue
        if r.get("verified") is not True:
            continue
        if not str(r.get("account_id") or "").strip():
            continue
        out.append(r)
    return out


def _resolve_verified_join_instagram_account(user: dict, raw_account: Optional[str], *, sb=None) -> dict:
    accounts = _get_verified_instagram_accounts(user, sb=sb)
    if not accounts:
        raise HTTPException(status_code=403, detail="You must connect your Instagram account before joining a campaign.")
    cleaned = (raw_account or "").strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Instagram account is required.")
    key = cleaned.lstrip("@").lower()
    matched = None
    for sa in accounts:
        if (
            str(sa.get("account_id") or "").strip() == cleaned
            or str(sa.get("id") or "").strip() == cleaned
            or str(sa.get("account_handle") or "").strip().lstrip("@").lower() == key
        ):
            matched = sa
            break
    if not matched:
        raise HTTPException(status_code=400, detail="Selected Instagram account is not connected to your profile.")
    handle = str(matched.get("account_handle") or "").strip().lstrip("@")
    acc_id = str(matched["account_id"]).strip()
    return {
        "platform": "instagram",
        "channel_id": acc_id,
        "account_id": acc_id,
        "title": matched.get("account_name") or (f"@{handle}" if handle else acc_id),
        "handle": f"@{handle}" if handle else None,
        "thumbnail": matched.get("avatar_url"),
        "verified": True,
    }


async def _locate_owned_reel(*, user: dict, shortcode: str, media_id_hint: Optional[str], sb) -> tuple:
    """Return (account_row, media_item, access_token_str) for a Reel owned by one of the editor's accounts."""
    accounts = _get_verified_instagram_accounts(user, sb=sb)
    if not accounts:
        raise HTTPException(status_code=403, detail="You must connect your Instagram account before submitting Reels.")

    last_http: Optional[HTTPException] = None
    for acc in accounts:
        try:
            row, token = await get_valid_instagram_access_token(
                user_id=user["user_id"], account_id=str(acc.get("id") or ""), sb=sb
            )
        except HTTPException as exc:
            last_http = exc
            continue
        tok = token.get_secret_value()
        item = None
        try:
            if media_id_hint:
                cand = await graph_get(str(media_id_hint).strip(), tok, {"fields": MEDIA_FIELDS})
                if str(cand.get("shortcode") or "") == shortcode:
                    item = cand
            if item is None:
                page = await graph_get("me/media", tok, {"fields": MEDIA_FIELDS, "limit": 50})
                for cand in (page.get("data") or []):
                    if isinstance(cand, dict) and str(cand.get("shortcode") or "") == shortcode:
                        item = cand
                        break
        except InstagramGraphError as exc:
            last_http = _graph_error_to_http(exc)
            continue
        if item is not None:
            return row, item, tok

    if last_http is not None and last_http.status_code in (401, 502, 503):
        raise last_http
    raise HTTPException(
        status_code=400,
        detail=(
            "This Reel could not be verified on your connected Instagram account. Ensure the Reel is public and "
            "published by your connected Creator or Business account."
        ),
    )


async def _verify_and_persist_instagram_submission(
    *,
    campaign_id: str,
    camp: dict,
    user: dict,
    raw_url: str,
    media_id_hint: Optional[str] = None,
    duplicate_detail: str = "This clip has already been submitted to this campaign.",
    sync_participation_snapshot: bool = True,
) -> dict:
    sb = _db()
    clip_url = (raw_url or "").strip()
    shortcode = extract_instagram_shortcode(clip_url)
    if not shortcode:
        raise HTTPException(
            status_code=400,
            detail="Invalid Instagram Reel URL. Expected format: https://www.instagram.com/reel/SHORTCODE",
        )

    _get_verified_instagram_accounts(user, sb=sb)  # fail-closed lookup + 403 below if none
    _enforce_daily_submission_limit(user["user_id"])

    acc_row, media, token = await _locate_owned_reel(user=user, shortcode=shortcode, media_id_hint=media_id_hint, sb=sb)

    if not is_reel_media(media):
        raise HTTPException(status_code=400, detail="Only published Instagram Reels are eligible for submission.")

    ig_media_id = str(media.get("id") or "").strip()
    if not ig_media_id:
        raise HTTPException(status_code=400, detail="Instagram did not return a valid media ID for this Reel.")

    permalink = str(media.get("permalink") or clip_url).strip()
    likes = max(0, int(media.get("like_count") or 0))
    comments = max(0, int(media.get("comments_count") or 0))

    insights = await fetch_instagram_media_insights_raw(access_token=token, media_id=ig_media_id)
    ins_metrics = insights.get("metrics") or {}
    views = 0
    if insights.get("available") and ins_metrics.get("views") is not None:
        views = max(0, int(ins_metrics["views"]))

    existing = await db_exec(sb.table("clips").select("*").eq("campaign_id", campaign_id))
    clips_in_camp = existing.data if hasattr(existing, "data") else (existing.get("data") or [])
    for cl in clips_in_camp or []:
        if cl.get("is_deleted") is True or str(cl.get("is_deleted")).lower() == "true":
            continue
        if str(cl.get("video_id") or "") == ig_media_id or str(cl.get("clip_url") or "") == permalink:
            raise HTTPException(status_code=400, detail=duplicate_detail)

    ocv_metrics = calculate_ocv_metrics(views=views, likes=likes, comments=comments, shares=0)
    raw_ocv = float(ocv_metrics["total_ocv"])

    bounty = float(camp.get("bounty_pool") or 0.0)
    target_ocv = float(
        camp.get("ocv_target") or camp.get("target_ocv") or (bounty * 10.0 if bounty > 0 else 1000000.0)
    )

    username = str(media.get("username") or acc_row.get("account_handle") or "").strip().lstrip("@")
    caption = str(media.get("caption") or "").strip()
    title = (caption.splitlines()[0][:120] if caption else f"Instagram Reel {shortcode}")
    published_at = str(media.get("timestamp") or "").strip() or now_iso()

    meta_record = {
        "platform": "INSTAGRAM_REELS",
        "shortcode": shortcode,
        "permalink": permalink,
        "media_product_type": media.get("media_product_type"),
        "thumbnail_url": media.get("thumbnail_url"),
        "views": views,
        "likes": likes,
        "comments": comments,
        "shares": ins_metrics.get("shares"),
        "saved": ins_metrics.get("saved"),
        "reach": ins_metrics.get("reach"),
        "insights_available": bool(insights.get("available")),
        "raw_ocv": raw_ocv,
    }

    clip_fields = {
        "clip_id": new_id("clip"),
        "campaign_id": campaign_id,
        "editor_id": user["user_id"],
        "platform": "INSTAGRAM_REELS",
        "clip_url": permalink,
        "views": int(ocv_metrics["views"]),
        "likes": int(ocv_metrics["likes"]),
        "comments": int(ocv_metrics["comments"]),
        "retention_pct": 0.0,
        "engagement_pct": float(ocv_metrics["engagement_rate"]),
        "points": 0.0,
        "retention_mult": 1.0,
        "engagement_mult": float(ocv_metrics["engagement_multiplier"]),
        "hit_mult": 1.0,
        "ocv": 0.0,
        "analytics_screen_path": None,
        "analytics_verified": True,
        "yt_meta": meta_record,
        "submitted_at": now_iso(),
        "video_id": ig_media_id,
        "channel_id": str(acc_row.get("account_id") or ""),
        "title": title,
        "channel_name": f"@{username}" if username else acc_row.get("account_name"),
        "status": "APPROVED",
        "is_deleted": False,
        "deleted_at": None,
        "published_at": published_at,
    }

    saved = _persist_clip_atomic(
        campaign_id=campaign_id,
        editor_id=user["user_id"],
        clip_fields=clip_fields,
        raw_ocv=raw_ocv,
        target_ocv=target_ocv,
        duplicate_detail=duplicate_detail,
    )
    doc = saved["clip"]

    if sync_participation_snapshot:
        try:
            _sync_editor_participation_snapshot(
                campaign_id=campaign_id, editor_id=user["user_id"], latest_clip_url=permalink
            )
        except Exception as part_err:
            logger.warning(f"Failed to update participation metrics: {part_err}")
    try:
        await _call_recompute_campaign(campaign_id)
    except Exception as rc_err:
        logger.warning(f"recompute_campaign failed after committed submission {doc.get('clip_id')}: {rc_err}")
    return clean_doc(doc)
