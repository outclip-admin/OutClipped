# backend/services/campaign_metrics.py
import os
import re
import sys
from collections import defaultdict
from datetime import datetime, timezone
from typing import Dict, List, Optional
from urllib.parse import parse_qs, urlparse

from deps import db_exec
import deps
from deps import (
    add_notification,
    fetch_youtube_stats_batch,
    logger,
    map_db_campaign,
    now_iso,
    yt_video_id,
)
from ocv_calculator import calculate_ocv_metrics
from services.settlement import calculate_editor_payout, get_campaign_max_payout_cap

_YT_ALLOWED_HOSTS = frozenset({
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
    "www.youtu.be",
})
_YT_VIDEO_ID_TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
_MANUAL_SYNC_MIN_AGE_HOURS = 5.0 / 60.0  # a manual refresh never re-queries a clip synced < 5 min ago


def _campaigns_facade():
    return sys.modules.get("routers.campaigns")


def _db():
    mod = _campaigns_facade()
    if mod is not None:
        mod_sb = getattr(mod, "supabase", None)
        default_sb = getattr(mod, "_DEFAULT_SUPABASE", None)
        if mod_sb is not None and mod_sb is not default_sb:
            return mod_sb
    return deps.supabase


async def _current_user(request, session_token=None, authorization=None):
    mod = _campaigns_facade()
    if mod is not None:
        fn = getattr(mod, "get_current_user", None)
        default_fn = getattr(mod, "_DEFAULT_GET_CURRENT_USER", None)
        if fn is not None and fn is not default_fn:
            return await fn(request, session_token, authorization)
    return await deps.get_current_user(request, session_token, authorization)


async def _check_role(user: dict, role: str):
    mod = _campaigns_facade()
    if mod is not None:
        fn = getattr(mod, "require_role", None)
        default_fn = getattr(mod, "_DEFAULT_REQUIRE_ROLE", None)
        if fn is not None and fn is not default_fn:
            return await fn(user, role)
    return await deps.require_role(user, role)


def _get_youtube_api_key() -> str:
    mod = _campaigns_facade()
    init_key = getattr(mod, "_INITIAL_YOUTUBE_API_KEY", deps._INITIAL_YOUTUBE_API_KEY if hasattr(deps, "_INITIAL_YOUTUBE_API_KEY") else None)
    if mod is not None:
        mod_key = getattr(mod, "YOUTUBE_API_KEY", init_key)
        if mod_key != init_key:
            return (mod_key or "").strip()
    if init_key is not None and deps.YOUTUBE_API_KEY != init_key:
        return (deps.YOUTUBE_API_KEY or "").strip()
    return (os.environ.get("YOUTUBE_API_KEY") or "").strip()


async def _call_recompute_campaign(campaign_id: str):
    mod = _campaigns_facade()
    if mod is not None:
        fn = getattr(mod, "recompute_campaign", None)
        if fn is not None:
            return await fn(campaign_id)
    return await recompute_campaign(campaign_id)


def _clip_is_deleted(clip: dict) -> bool:
    return clip.get("is_deleted") is True or str(clip.get("is_deleted")).lower() == "true"


def _parse_iso_utc(value) -> Optional[datetime]:
    if not value or not isinstance(value, str):
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def extract_shorts_video_id(url: str) -> Optional[str]:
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
    host = (parsed.hostname or "").lower()
    if host not in _YT_ALLOWED_HOSTS:
        return None

    vid: Optional[str] = None
    segments = [seg for seg in (parsed.path or "").split("/") if seg]
    if host in ("youtu.be", "www.youtu.be"):
        if len(segments) == 1:
            vid = segments[0]
    else:
        if len(segments) == 2 and segments[0] == "shorts":
            vid = segments[1]
        elif segments == ["watch"]:
            v_vals = parse_qs(parsed.query).get("v")
            if v_vals and len(v_vals) == 1:
                vid = v_vals[0]

    if vid and _YT_VIDEO_ID_TOKEN_RE.fullmatch(vid):
        return vid
    return None


def is_same_clip_match(c: dict, video_id: Optional[str], clip_url: str) -> bool:
    if clip_url and c.get("clip_url") == clip_url:
        return True
    existing_url = c.get("clip_url")
    c_vid = c.get("video_id") or (
        (extract_shorts_video_id(existing_url) or yt_video_id(existing_url))
        if existing_url
        else None
    )
    req_vid = video_id or (extract_shorts_video_id(clip_url) if clip_url else None)
    if c_vid and req_vid and c_vid == req_vid:
        return True
    return False


async def recompute_campaign(campaign_id: str):
    sb = _db()
    camp_data = None
    try:
        camp_resp = (await db_exec(sb.table("campaigns").select("*").eq("campaign_id", campaign_id).single()))
        camp_data = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
        if camp_data:
            mapped_camp = map_db_campaign(camp_data)
            if mapped_camp.get("status") in ("PENDING_REVIEW", "COMPLETED", "CANCELLED"):
                logger.info(f"Campaign {campaign_id} status is {mapped_camp.get('status')}. Statistics are frozen.")
                return
    except Exception as e:
        logger.warning(f"Error checking campaign status in recompute_campaign: {e}")

    clips_resp = (
        (await db_exec(sb.table("clips")
        .select("*")
        .eq("campaign_id", campaign_id)
        .limit(10000)))
    )
    raw_clips = clips_resp.data if hasattr(clips_resp, "data") else (clips_resp.get("data") or [])
    clips = [c for c in raw_clips if c.get("is_deleted") is not True]

    editor_points: dict[str, float] = {}
    editor_ocv: dict[str, float] = {}
    total_points: float = 0.0
    total_ocv: float = 0.0
    for clip in clips:
        pts = clip.get("points", 0.0)
        ocv = float(clip.get("ocv") or 0.0)
        editor_id = clip.get("editor_id")
        editor_points[editor_id] = editor_points.get(editor_id, 0.0) + pts
        editor_ocv[editor_id] = editor_ocv.get(editor_id, 0.0) + ocv
        total_points += pts
        total_ocv += ocv

    campaign_update: dict = {"total_points": round(total_points, 2)}
    reached_target = False
    if camp_data and camp_data.get("status") == "ACTIVE":
        bounty = float(camp_data.get("bounty_pool") or 0.0)
        target_ocv_val = float(
            camp_data.get("ocv_target")
            or camp_data.get("target_ocv")
            or (bounty * 10.0 if bounty > 0 else 1000000.0)
        )
        if target_ocv_val > 0 and total_ocv >= target_ocv_val:
            campaign_update["status"] = "PENDING_REVIEW"
            reached_target = True

    (await db_exec(sb.table("campaigns").update(campaign_update).eq("campaign_id", campaign_id)))

    if reached_target:
        add_notification(
            user_id=camp_data.get("creator_id"),
            n_type="CAMPAIGN_REACHED_TARGET",
            title="Campaign Reached 100% OCV",
            description=f"Your campaign '{camp_data.get('title')}' has accumulated 100% of the target OCV!",
            related_entity={"type": "campaign", "id": campaign_id}
        )
        add_notification(
            user_id=camp_data.get("creator_id"),
            n_type="CAMPAIGN_UNDER_REVIEW",
            title="Campaign Under Review",
            description=f"Your campaign '{camp_data.get('title')}' is now under review for settlement.",
            related_entity={"type": "campaign", "id": campaign_id}
        )

    part_resp = (await db_exec(sb.table("participations").select("editor_id").eq("campaign_id", campaign_id)))
    all_parts = part_resp.data if hasattr(part_resp, "data") else (part_resp.get("data") or [])
    all_editor_ids = {p["editor_id"] for p in all_parts if p.get("editor_id")} | set(editor_ocv.keys())

    sorted_parts = sorted(editor_ocv.items(), key=lambda x: x[1], reverse=True)
    rank_map = {eid: r for r, (eid, _) in enumerate(sorted_parts, start=1)}

    camp_bounty_val = float((camp_data or {}).get("bounty_pool") or 0.0)
    max_cap = get_campaign_max_payout_cap(camp_data)

    for eid in all_editor_ids:
        ed_ocv = editor_ocv.get(eid, 0.0)
        pts = editor_points.get(eid, 0.0)
        rank = rank_map.get(eid)
        share_pct = (ed_ocv / total_ocv * 100) if total_ocv > 0 else 0.0
        payout_inr = calculate_editor_payout(
            editor_valid_ocv=ed_ocv,
            total_campaign_ocv=total_ocv,
            campaign_bounty_pool=camp_bounty_val,
            max_payout_cap=max_cap,
            editor_id=eid
        )
        try:
            (await db_exec(sb.table("participations") \
                .update({
                    "total_points": round(pts, 2),
                    "ocv_earned": round(ed_ocv, 2),
                    "projected_payout_inr": payout_inr,
                    "rank": rank,
                    "reward_share_pct": round(share_pct, 2),
                }) \
                .eq("campaign_id", campaign_id) \
                .eq("editor_id", eid)))
        except Exception as e:
            logger.warning(f"Failed to update participation for editor {eid} in recompute_campaign: {e}")


def _recompute_editor_lifetime_points(editor_id: str) -> None:
    sb = _db()
    total_lifetime = 0.0
    clips_resp = (
        sb.table("clips")
        .select("points, is_deleted")
        .eq("editor_id", editor_id)
        .execute()
    )
    raw_user_cls = clips_resp.data if hasattr(clips_resp, "data") else (clips_resp.get("data") or [])
    active_user_cls = [
        cl for cl in (raw_user_cls or [])
        if isinstance(cl, dict) and cl.get("is_deleted") is not True and str(cl.get("is_deleted")).lower() != "true"
    ]
    for cl in active_user_cls:
        total_lifetime += float(cl.get("points") or 0.0)

    sb.table("users").update(
        {"lifetime_points": round(total_lifetime, 2)}
    ).eq("user_id", editor_id).execute()


def _sync_editor_participation_snapshot(
    campaign_id: str,
    editor_id: str,
    latest_clip_url: Optional[str] = None,
) -> None:
    """Keep participation aggregate snapshot fields consistent across clip submissions and deletions."""
    sb = _db()
    cls_resp = (
        sb.table("clips")
        .select("clip_url,views,likes,comments,ocv,is_deleted,submitted_at,yt_meta")
        .eq("campaign_id", campaign_id)
        .eq("editor_id", editor_id)
        .execute()
    )
    raw_cls = cls_resp.data if hasattr(cls_resp, "data") else (cls_resp.get("data") or [])
    active_cls = [
        cl for cl in (raw_cls or [])
        if isinstance(cl, dict) and not _clip_is_deleted(cl)
    ]
    active_cls.sort(key=lambda cl: str(cl.get("submitted_at") or ""), reverse=True)

    tot_views = sum(int(cl.get("views") or 0) for cl in active_cls)
    tot_likes = sum(int(cl.get("likes") or 0) for cl in active_cls)
    tot_comments = sum(int(cl.get("comments") or 0) for cl in active_cls)
    tot_shares = 0
    for cl in active_cls:
        ym = cl.get("yt_meta") if isinstance(cl.get("yt_meta"), dict) else {}
        mi = ym.get("media_insights") if isinstance(ym.get("media_insights"), dict) else {}
        raw_sh = mi.get("shares") if mi.get("shares") is not None else ym.get("shares")
        if raw_sh is not None:
            try:
                tot_shares += max(0, int(raw_sh))
            except (TypeError, ValueError):
                pass
    tot_ocv = round(sum(float(cl.get("ocv") or 0.0) for cl in active_cls), 2)
    agg_metrics = calculate_ocv_metrics(views=tot_views, likes=tot_likes, comments=tot_comments, shares=tot_shares)

    resolved_url = latest_clip_url or (active_cls[0].get("clip_url") if active_cls else None)
    sb.table("participations").update({
        "views": tot_views,
        "likes": tot_likes,
        "comments": tot_comments,
        "engagement_rate": float(agg_metrics["engagement_rate"]),
        "engagement_multiplier": float(agg_metrics["engagement_multiplier"]),
        "ocv_earned": tot_ocv,
        "clip_url": resolved_url,
        "last_synced_at": now_iso(),
    }).eq("campaign_id", campaign_id).eq("editor_id", editor_id).execute()


def _is_instagram_clip(clip: dict) -> bool:
    return str(clip.get("platform") or "").strip().upper() == "INSTAGRAM_REELS"


async def _has_active_instagram_clips(sb, campaign_id: Optional[str]) -> bool:
    """True when at least one non-deleted Instagram clip exists in an ACTIVE campaign."""
    try:
        q = sb.table("campaigns").select("campaign_id").eq("status", "ACTIVE")
        if campaign_id:
            q = q.eq("campaign_id", campaign_id)
        camps = (await db_exec(q)).data or []
        ids = [c["campaign_id"] for c in camps if c.get("campaign_id")]
        if not ids:
            return False
        clips = (await db_exec(sb.table("clips").select("*").in_("campaign_id", ids).limit(10000))).data or []
        return any(_is_instagram_clip(cl) and not _clip_is_deleted(cl) for cl in clips)
    except Exception:
        return False


async def _sync_instagram_clips(
    ig_clips: list,
    *,
    sb,
    now,
    target_ocv_by_camp: Dict[str, float],
    camp_clip_ocvs: Dict[str, Dict[str, float]],
    manual: bool = False,
) -> dict:
    """Refresh Instagram Reel metrics via Unified Login Graph API.

    Never zeroes or deletes clips because of token, rate-limit, or upstream errors.
    Preserves historical analytics snapshots in both `yt_meta.metric_history` and
    `public.clip_metric_snapshots`.
    """
    import asyncio
    from fastapi import HTTPException
    from services.instagram_oauth import (
        MEDIA_FIELDS,
        InstagramGraphError,
        build_clip_analytics_metadata,
        extract_media_field_metrics,
        fetch_instagram_media_insights_raw,
        get_valid_instagram_access_token,
        graph_get,
        graph_paginate,
        record_clip_metric_snapshot,
    )

    res = {
        "synced": [], "removed": [], "failed_batches": 0, "failed_clips": 0,
        "campaigns": set(), "editors": set(),
    }
    groups: Dict[tuple, list] = defaultdict(list)
    for cl in ig_clips:
        groups[(cl.get("editor_id"), cl.get("channel_id"))].append(cl)

    sem = asyncio.Semaphore(5)
    source_tag = "manual_sync" if manual else "scheduled_sync"

    for (editor_id, channel_id), clips in groups.items():
        try:
            row, token_secret = await get_valid_instagram_access_token(
                user_id=str(editor_id or ""), account_id=str(channel_id or "") or None, sb=sb
            )
        except HTTPException as exc:
            res["failed_batches"] += 1
            logger.warning(f"Instagram sync skipped for editor group (HTTP {exc.status_code}); metrics left unchanged.")
            continue
        except Exception as exc:
            res["failed_batches"] += 1
            logger.warning(f"Instagram sync token lookup failed ({type(exc).__name__}); metrics left unchanged.")
            continue

        ig_account_id = str(row.get("account_id") or channel_id or "").strip()
        token = token_secret.get_secret_value()
        media_by_id: Dict[str, dict] = {}
        list_ok = True
        try:
            page = await graph_paginate(
                f"{ig_account_id}/media",
                token,
                {"fields": MEDIA_FIELDS, "limit": 50},
                max_pages=3,
            )
            for m in page["items"]:
                if isinstance(m, dict) and m.get("id"):
                    media_by_id[str(m["id"])] = m
        except InstagramGraphError as exc:
            list_ok = False
            logger.warning(f"Instagram /{ig_account_id}/media failed during sync (HTTP {exc.status_code}).")

        async def _process(c_doc: dict):
            async with sem:
                vid = str(c_doc.get("video_id") or "")
                c_id_key = c_doc["clip_id"]
                camp_key = c_doc["campaign_id"]
                try:
                    item = media_by_id.get(vid)
                    if item is None:
                        try:
                            item = await graph_get(vid, token, {"fields": MEDIA_FIELDS})
                        except InstagramGraphError as exc:
                            if exc.code == 100 and exc.status_code == 400:
                                try:
                                    await graph_get(ig_account_id, token, {"fields": "id"})
                                except InstagramGraphError:
                                    res["failed_clips"] += 1
                                    return
                                await db_exec(sb.table("clips").update({
                                    "last_synced_at": now.isoformat(),
                                    "is_deleted": True,
                                    "deleted_at": now.isoformat(),
                                    "ocv": 0.0,
                                    "points": 0.0,
                                }).eq("clip_id", c_id_key))
                                camp_clip_ocvs[camp_key][c_id_key] = 0.0
                                res["removed"].append(c_id_key)
                                res["synced"].append(c_id_key)
                                res["campaigns"].add(camp_key)
                                res["editors"].add(c_doc["editor_id"])
                                return
                            res["failed_clips"] += 1
                            return

                    prior = c_doc.get("yt_meta") if isinstance(c_doc.get("yt_meta"), dict) else {}
                    prior_ins = prior.get("media_insights") if isinstance(prior.get("media_insights"), dict) else {}
                    mf = extract_media_field_metrics(item)
                    insights = await fetch_instagram_media_insights_raw(access_token=token, media_id=vid)
                    ins = insights.get("metrics") or {"views": None, "reach": None, "shares": None, "saved": None}

                    # Never overwrite previously verified metrics with 0 when insights lag or are unavailable.
                    likes = mf["likes"] if mf["likes"] is not None else int(c_doc.get("likes") or 0)
                    comments = mf["comments"] if mf["comments"] is not None else int(c_doc.get("comments") or 0)
                    views = ins["views"] if ins.get("views") is not None else int(c_doc.get("views") or 0)
                    prior_shares = prior_ins.get("shares") if prior_ins.get("shares") is not None else prior.get("shares")
                    if ins.get("shares") is not None:
                        shares_for_ocv = int(ins["shares"])
                    elif prior_shares is not None:
                        try:
                            shares_for_ocv = max(0, int(prior_shares))
                        except (TypeError, ValueError):
                            shares_for_ocv = 0
                    else:
                        shares_for_ocv = 0

                    ocv_res = calculate_ocv_metrics(views=views, likes=likes, comments=comments, shares=shares_for_ocv)
                    raw_ocv = float(ocv_res["total_ocv"])
                    target_ocv = target_ocv_by_camp.get(camp_key, 0.0)
                    if target_ocv > 0:
                        other = sum(v for k, v in camp_clip_ocvs[camp_key].items() if k != c_id_key)
                        ocv_val = round(min(raw_ocv, max(0.0, round(target_ocv - other, 2))), 2)
                    else:
                        ocv_val = round(raw_ocv, 2)

                    captured_at = now.isoformat()
                    new_meta = build_clip_analytics_metadata(
                        prior,
                        shortcode=item.get("shortcode"),
                        permalink=item.get("permalink"),
                        media_product_type=item.get("media_product_type"),
                        thumbnail_url=item.get("thumbnail_url"),
                        media_fields=mf,
                        media_insights=ins,
                        insights_available=bool(insights.get("available")),
                        insights_reason=insights.get("reason"),
                        raw_ocv=raw_ocv,
                        source=source_tag,
                        captured_at=captured_at,
                    )

                    await db_exec(sb.table("clips").update({
                        "views": views, "likes": likes, "comments": comments,
                        "engagement_pct": ocv_res["engagement_rate"],
                        "points": ocv_val, "retention_mult": 1.0,
                        "engagement_mult": ocv_res["engagement_multiplier"], "hit_mult": 1.0,
                        "ocv": ocv_val, "last_synced_at": captured_at, "yt_meta": new_meta,
                    }).eq("clip_id", c_id_key))
                    record_clip_metric_snapshot(
                        sb=sb,
                        clip_id=c_id_key,
                        campaign_id=camp_key,
                        editor_id=str(c_doc.get("editor_id") or ""),
                        platform="INSTAGRAM_REELS",
                        source=source_tag,
                        media_fields=mf,
                        media_insights=ins,
                        ocv=ocv_val,
                        captured_at=captured_at,
                    )
                    camp_clip_ocvs[camp_key][c_id_key] = ocv_val
                    res["synced"].append(c_id_key)
                    res["campaigns"].add(camp_key)
                    res["editors"].add(c_doc["editor_id"])
                except Exception as exc:
                    res["failed_clips"] += 1
                    logger.warning(f"Instagram metric sync failed for clip {c_id_key}: {type(exc).__name__}")

        if not list_ok:
            # Media edge failed: still try per-clip lookups, which classify auth/rate problems safely.
            pass
        # Sequential ordering keeps shared campaign OCV caps deterministic; Semaphore bounds API pressure.
        for c_doc in sorted(clips, key=lambda c: (str(c.get("submitted_at") or ""), str(c.get("clip_id") or ""))):
            await _process(c_doc)

    return res


async def sync_clips_internal(campaign_id: Optional[str] = None, manual: bool = False) -> dict:
    """Single authoritative metric-sync worker (used by the scheduler, the admin/internal endpoint and
    the per-campaign refresh button)."""
    sb = _db()
    api_key = _get_youtube_api_key()
    yt_available = bool(api_key) and not api_key.startswith("AIzaSyMOCK")
    if not yt_available:
        logger.error("YouTube metric sync unavailable: YOUTUBE_API_KEY is not configured.")
        if not await _has_active_instagram_clips(sb, campaign_id):
            return {
                "status": "skipped",
                "synced_clips_count": 0,
                "message": "YouTube API is not configured. Existing metrics were not changed.",
            }

    camps_query = sb.table("campaigns").select("campaign_id,bounty_pool,ocv_target,target_ocv").eq("status", "ACTIVE")
    if campaign_id:
        camps_query = camps_query.eq("campaign_id", campaign_id)
    act_camps = (await db_exec(camps_query)).data or []
    if not act_camps:
        return {"status": "success", "synced_clips_count": 0, "message": "No active campaigns found"}

    camp_ids = [c["campaign_id"] for c in act_camps]
    target_ocv_by_camp: Dict[str, float] = {}
    for c_row in act_camps:
        bounty = float(c_row.get("bounty_pool") or 0.0)
        target_ocv_by_camp[c_row["campaign_id"]] = float(
            c_row.get("ocv_target")
            or c_row.get("target_ocv")
            or (bounty * 10.0 if bounty > 0 else 1000000.0)
        )

    clips_resp = (
        (await db_exec(sb.table("clips")
        .select("*")
        .in_("campaign_id", camp_ids)
        .limit(10000)))
    )
    all_clips = [cl for cl in (clips_resp.data or []) if not _clip_is_deleted(cl)]
    if not all_clips:
        return {"status": "success", "synced_clips_count": 0, "message": "No clips found in active campaigns"}

    camp_clip_ocvs: Dict[str, Dict[str, float]] = defaultdict(dict)
    for cl in all_clips:
        if cl.get("campaign_id") and cl.get("clip_id"):
            camp_clip_ocvs[cl["campaign_id"]][cl["clip_id"]] = float(cl.get("ocv") or 0.0)

    now = datetime.now(timezone.utc)
    stale_clips = []

    for clip in sorted(all_clips, key=lambda c: (str(c.get("submitted_at") or ""), str(c.get("clip_id") or ""))):
        submitted_at = _parse_iso_utc(clip.get("submitted_at")) or now
        last_synced = _parse_iso_utc(clip.get("last_synced_at"))
        hours_since_sub = (now - submitted_at).total_seconds() / 3600.0
        hours_since_sync = (now - (last_synced or submitted_at)).total_seconds() / 3600.0

        if manual:
            sync_freq = _MANUAL_SYNC_MIN_AGE_HOURS
        elif hours_since_sub <= 24:
            sync_freq = 3.0
        elif hours_since_sub <= 72:
            sync_freq = 6.0
        elif hours_since_sub <= 168:
            sync_freq = 12.0
        else:
            sync_freq = 24.0

        if last_synced is None or hours_since_sync >= sync_freq:
            stale_clips.append(clip)

    if not stale_clips:
        return {"status": "success", "synced_clips_count": 0, "message": "All active clips are up to date"}

    synced_clip_ids: List[str] = []
    removed_clip_ids: List[str] = []
    failed_batches = 0
    failed_clips = 0
    affected_campaigns = set()
    affected_editors = set()

    ig_stale = [c for c in stale_clips if _is_instagram_clip(c)]
    yt_stale = [c for c in stale_clips if not _is_instagram_clip(c)]
    if yt_stale and not yt_available:
        failed_batches += 1
        yt_stale = []

    if ig_stale:
        ig_res = await _sync_instagram_clips(
            ig_stale,
            sb=sb,
            now=now,
            target_ocv_by_camp=target_ocv_by_camp,
            camp_clip_ocvs=camp_clip_ocvs,
            manual=manual,
        )
        synced_clip_ids.extend(ig_res["synced"])
        removed_clip_ids.extend(ig_res["removed"])
        failed_batches += ig_res["failed_batches"]
        failed_clips += ig_res["failed_clips"]
        affected_campaigns.update(ig_res["campaigns"])
        affected_editors.update(ig_res["editors"])

    for i in range(0, len(yt_stale), 50):
        batch = yt_stale[i:i + 50]
        by_video: Dict[str, List[dict]] = defaultdict(list)
        for c_doc in batch:
            vid = c_doc.get("video_id") or extract_shorts_video_id(c_doc.get("clip_url") or "")
            if vid:
                by_video[vid].append(c_doc)
            else:
                failed_clips += 1
                logger.warning(f"Clip {c_doc.get('clip_id')} has no resolvable video id; skipping sync.")

        if not by_video:
            continue

        stats_map, success = await fetch_youtube_stats_batch(list(by_video.keys()), api_key=api_key)
        if not success:
            failed_batches += 1
            logger.error("YouTube stats query failed for batch. Existing metrics left unchanged.")
            continue
        if not stats_map and len(by_video) > 1:
            failed_batches += 1
            logger.error("YouTube returned no items for a multi-video batch. Skipping to avoid false removals.")
            continue

        for vid, vid_clips in by_video.items():
            yt_data = stats_map.get(vid)
            unavailable = (
                yt_data is None
                or yt_data.get("privacy_status") != "public"
                or yt_data.get("upload_status") in ("rejected", "failed", "deleted")
            )
            for c_doc in vid_clips:
                try:
                    c_id_key = c_doc["clip_id"]
                    camp_key = c_doc["campaign_id"]
                    if unavailable:
                        (await db_exec(sb.table("clips").update({
                            "last_synced_at": now.isoformat(),
                            "is_deleted": True,
                            "deleted_at": now.isoformat(),
                            "ocv": 0.0,
                            "points": 0.0,
                        }).eq("clip_id", c_id_key)))
                        camp_clip_ocvs[camp_key][c_id_key] = 0.0
                        removed_clip_ids.append(c_id_key)
                    else:
                        views = yt_data["views"] if yt_data.get("views") is not None else int(c_doc.get("views") or 0)
                        likes = yt_data["likes"] if yt_data.get("likes") is not None else int(c_doc.get("likes") or 0)
                        comments = yt_data["comments"] if yt_data.get("comments") is not None else int(c_doc.get("comments") or 0)
                        ocv_res = calculate_ocv_metrics(views=views, likes=likes, comments=comments)
                        raw_ocv = float(ocv_res["total_ocv"])

                        target_ocv = target_ocv_by_camp.get(camp_key, 0.0)
                        if target_ocv > 0:
                            other_ocv = sum(v for k, v in camp_clip_ocvs[camp_key].items() if k != c_id_key)
                            remaining_for_clip = max(0.0, round(target_ocv - other_ocv, 2))
                            ocv_val = round(min(raw_ocv, remaining_for_clip), 2)
                        else:
                            ocv_val = round(raw_ocv, 2)

                        prior_meta = c_doc.get("yt_meta") if isinstance(c_doc.get("yt_meta"), dict) else {}
                        new_meta = {
                            **prior_meta,
                            **{k: v for k, v in yt_data.items() if v is not None},
                            "views": views, "likes": likes, "comments": comments,
                            "raw_ocv": raw_ocv,
                        }
                        upd_data = {
                            "views": views,
                            "likes": likes,
                            "comments": comments,
                            "engagement_pct": ocv_res["engagement_rate"],
                            "points": ocv_val,
                            "retention_mult": 1.0,
                            "engagement_mult": ocv_res["engagement_multiplier"],
                            "hit_mult": 1.0,
                            "ocv": ocv_val,
                            "last_synced_at": now.isoformat(),
                            "yt_meta": new_meta,
                        }
                        if yt_data.get("published_at"):
                            upd_data["published_at"] = yt_data["published_at"]
                        (await db_exec(sb.table("clips").update(upd_data).eq("clip_id", c_id_key)))
                        camp_clip_ocvs[camp_key][c_id_key] = ocv_val

                    synced_clip_ids.append(c_doc["clip_id"])
                    affected_campaigns.add(c_doc["campaign_id"])
                    affected_editors.add(c_doc["editor_id"])
                except Exception as upd_err:
                    failed_clips += 1
                    logger.warning(f"Metric sync update failed for clip {c_doc.get('clip_id')}: {type(upd_err).__name__}")

    for c_id in affected_campaigns:
        try:
            await _call_recompute_campaign(c_id)
        except Exception as rc_err:
            logger.warning(f"recompute_campaign failed after sync for {c_id}: {type(rc_err).__name__}")

    for editor_id in affected_editors:
        try:
            _recompute_editor_lifetime_points(editor_id)
        except Exception as lp_err:
            logger.warning(f"lifetime_points recompute failed after sync for {editor_id}: {type(lp_err).__name__}")

    status = "success"
    if (failed_batches or failed_clips) and not synced_clip_ids:
        status = "error"
    elif failed_batches or failed_clips:
        status = "partial"
    result = {
        "status": status,
        "synced_clips_count": len(synced_clip_ids),
        "synced_clip_ids": synced_clip_ids,
        "removed_clip_ids": removed_clip_ids,
        "failed_batches": failed_batches,
        "failed_clips": failed_clips,
        "affected_campaigns": list(affected_campaigns),
        "affected_editors": list(affected_editors),
    }
    if status == "error":
        result["message"] = "YouTube could not be reached. Existing metrics were not changed."
    return result
