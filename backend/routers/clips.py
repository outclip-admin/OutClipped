# backend/routers/clips.py
import os
import secrets
from datetime import datetime, timezone
from typing import Dict, Optional

from deps import db_exec
from deps import (
    JoinCampaignIn,
    SubmitClipIn,
    clean_doc,
    clean_public_user,
    logger,
    map_db_campaign,
    new_id,
    now_iso,
)
from fastapi import APIRouter, Cookie, Header, HTTPException, Query, Request
from services.campaign_metrics import (
    _call_recompute_campaign,
    _campaigns_facade,
    _check_role,
    _current_user,
    _db,
    _recompute_editor_lifetime_points,
    _sync_editor_participation_snapshot,
    sync_clips_internal,
)
from services.instagram_submission import (
    _resolve_verified_join_instagram_account,
    _verify_and_persist_instagram_submission,
)
from services.youtube_submission import (
    SubmitShortIn,
    _resolve_verified_join_channel,
    _verify_and_persist_youtube_submission,
)

_SUPPORTED_PLATFORMS = ("YOUTUBE_SHORTS", "INSTAGRAM_REELS")


def _get_campaign_allowed_platforms(camp: dict) -> list:
    """Legacy campaigns (no allowed_platforms) stay YouTube Shorts only."""
    raw = camp.get("allowed_platforms") if isinstance(camp, dict) else None
    if isinstance(raw, list):
        out = [str(p).strip().upper() for p in raw if str(p).strip().upper() in _SUPPORTED_PLATFORMS]
        if out:
            return list(dict.fromkeys(out))
    return ["YOUTUBE_SHORTS"]

router = APIRouter(tags=["campaigns"])
internal_router = APIRouter(tags=["internal"])


@router.post("/campaigns/{campaign_id}/join")
async def join_campaign(
    payload: JoinCampaignIn,
    campaign_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    sb = _db()
    user = await _current_user(request, session_token, authorization)
    await _check_role(user, "EDITOR")

    camp_resp = (
        (await db_exec(sb.table("campaigns")
        .select("*")
        .eq("campaign_id", campaign_id)
        .single()))
    )
    camp = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
    if not camp:
        raise HTTPException(404, "DEBUG_CAMPAIGN_NOT_FOUND")

    if camp.get("status") != "ACTIVE" or not camp.get("escrow_funded"):
        raise HTTPException(400, "Campaign not joinable")

    allowed_platforms = _get_campaign_allowed_platforms(camp)
    join_platform = (payload.platform or "").strip().upper()
    wants_instagram = join_platform in ("INSTAGRAM_REELS", "INSTAGRAM") or (
        bool(payload.instagram_account) and not payload.youtube_channel
    )
    if wants_instagram:
        if "INSTAGRAM_REELS" not in allowed_platforms:
            raise HTTPException(400, "This campaign does not accept Instagram Reels.")
        channel = _resolve_verified_join_instagram_account(user, payload.instagram_account)
    else:
        if "YOUTUBE_SHORTS" not in allowed_platforms:
            raise HTTPException(400, "This campaign only accepts Instagram Reels.")
        channel = await _resolve_verified_join_channel(user, payload.youtube_channel)

    part_resp = (
        (await db_exec(sb.table("participations")
        .select("*")
        .eq("campaign_id", campaign_id)
        .eq("editor_id", user["user_id"])))
    )
    existing = part_resp.data or []
    if existing:
        upd = {
            "yt_channel": channel,
            "yt_channel_id": channel.get("channel_id"),
            "yt_channel_name": channel.get("title") or channel.get("handle"),
        }
        (await db_exec(sb.table("participations") \
            .update(upd) \
            .eq("participation_id", existing[0]["participation_id"])))
        existing[0]["yt_channel"] = channel
        existing[0]["yt_channel_id"] = upd["yt_channel_id"]
        existing[0]["yt_channel_name"] = upd["yt_channel_name"]
        return clean_doc(existing[0])

    doc = {
        "participation_id": new_id("part"),
        "campaign_id": campaign_id,
        "editor_id": user["user_id"],
        "yt_channel": channel,
        "yt_channel_id": channel.get("channel_id"),
        "yt_channel_name": channel.get("title") or channel.get("handle"),
        "joined_at": now_iso(),
        "total_points": 0.0,
        "rank": None,
        "reward_share_pct": None,
        "payout_amount": 0.0,
        "payout_status": "PENDING",
    }
    try:
        (await db_exec(sb.table("participations").insert(doc)))
    except Exception as ins_err:
        err_text = str(ins_err).lower()
        if "23505" in err_text or "duplicate" in err_text or "unique" in err_text:
            again = (
                (await db_exec(sb.table("participations")
                .select("*")
                .eq("campaign_id", campaign_id)
                .eq("editor_id", user["user_id"])))
            )
            rows = again.data if hasattr(again, "data") else (again.get("data") or [])
            if rows:
                return clean_doc(rows[0])
        raise
    return clean_doc(doc)


@router.post("/campaigns/{campaign_id}/submit-short")
async def submit_short(
    campaign_id: str,
    payload: SubmitShortIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    sb = _db()
    try:
        user = await _current_user(request, session_token, authorization)
        await _check_role(user, "EDITOR")

        camp_resp = (
            (await db_exec(sb.table("campaigns")
            .select("*")
            .eq("campaign_id", campaign_id)
            .single()))
        )
        camp = camp_resp.data
        if not camp:
            raise HTTPException(404, "Campaign not found")

        if camp.get("status") != "ACTIVE" or not camp.get("escrow_funded"):
            raise HTTPException(400, "Campaign is not active or not funded for short submission")

        part_resp = (
            (await db_exec(sb.table("participations")
            .select("*")
            .eq("campaign_id", campaign_id)
            .eq("editor_id", user["user_id"])))
        )
        parts = part_resp.data or []
        if not parts:
            raise HTTPException(403, "You must join the campaign before submitting.")

        return await _verify_and_persist_youtube_submission(
            campaign_id=campaign_id,
            camp=camp,
            user=user,
            raw_url=payload.short_url,
            channel_mismatch_detail="This Short belongs to a channel that is not verified on your profile.",
            duplicate_detail="This Short has already been submitted.",
            sync_participation_snapshot=True,
        )

    except HTTPException as http_exc:
        raise http_exc
    except Exception as e:
        logger.error(f"Unhandled error in submit_short: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Submission failed due to an internal error.")


@router.post("/campaigns/{campaign_id}/sync-metrics")
async def sync_campaign_metrics(
    campaign_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    sb = _db()
    user = await _current_user(request, session_token, authorization)
    if not user:
        raise HTTPException(401, "Not authenticated")

    camp_resp = (
        (await db_exec(sb.table("campaigns")
        .select("campaign_id, creator_id")
        .eq("campaign_id", campaign_id)
        .maybe_single()))
    )
    camp = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
    if not camp:
        raise HTTPException(404, "Campaign not found")

    is_allowed = user.get("role") == "ADMIN" or camp.get("creator_id") == user.get("user_id")
    if not is_allowed:
        part_resp = (
            (await db_exec(sb.table("participations")
            .select("participation_id")
            .eq("campaign_id", campaign_id)
            .eq("editor_id", user.get("user_id"))))
        )
        is_allowed = bool(part_resp.data if hasattr(part_resp, "data") else part_resp.get("data"))
    if not is_allowed:
        raise HTTPException(403, "You do not have access to this campaign.")

    from jobs.sync_metrics import sync_all_active_participations
    res = await sync_all_active_participations(campaign_id=campaign_id, manual=True)
    if res.get("status") in ("error", "skipped"):
        raise HTTPException(
            status_code=503,
            detail=res.get("message") or "Metric sync is temporarily unavailable. Existing metrics were not changed.",
        )
    return {
        "status": res.get("status", "success"),
        "synced_clips_count": res.get("synced_clips_count", 0),
    }


@router.post("/clips")
async def submit_clip(
    payload: SubmitClipIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    sb = _db()
    try:
        user = await _current_user(request, session_token, authorization)
        await _check_role(user, "EDITOR")

        platform_norm = (payload.platform or "").strip().upper()
        if platform_norm not in _SUPPORTED_PLATFORMS:
            raise HTTPException(
                status_code=400,
                detail="Only YouTube Shorts submissions are supported. Instagram Reels, TikTok, and other platforms are not accepted.",
            )

        campaign_resp = (
            (await db_exec(sb.table("campaigns")
            .select("*")
            .eq("campaign_id", payload.campaign_id)
            .single()))
        )
        c = campaign_resp.data
        if not c:
            raise HTTPException(404, "Campaign not found")

        allowed_platforms = _get_campaign_allowed_platforms(c)
        if platform_norm not in allowed_platforms:
            if allowed_platforms == ["YOUTUBE_SHORTS"]:
                raise HTTPException(
                    status_code=400,
                    detail="Only YouTube Shorts submissions are supported for this campaign. Instagram Reels, TikTok, and other platforms are not accepted.",
                )
            raise HTTPException(status_code=400, detail="Only Instagram Reels submissions are supported for this campaign.")
        if c.get("status") != "ACTIVE" or not c.get("escrow_funded"):
            raise HTTPException(400, "Campaign not accepting clips")

        part_resp = (
            (await db_exec(sb.table("participations")
            .select("*")
            .eq("campaign_id", payload.campaign_id)
            .eq("editor_id", user["user_id"])))
        )
        part = part_resp.data if hasattr(part_resp, "data") else part_resp.get("data")
        if not part:
            raise HTTPException(400, "Join the campaign first")

        if platform_norm == "INSTAGRAM_REELS":
            return await _verify_and_persist_instagram_submission(
                campaign_id=payload.campaign_id,
                camp=c,
                user=user,
                raw_url=payload.clip_url,
                media_id_hint=payload.media_id,
                duplicate_detail="This clip has already been submitted to this campaign.",
                sync_participation_snapshot=True,
            )

        return await _verify_and_persist_youtube_submission(
            campaign_id=payload.campaign_id,
            camp=c,
            user=user,
            raw_url=payload.clip_url,
            channel_mismatch_detail="This clip belongs to a channel that is not verified on your profile.",
            duplicate_detail="This clip has already been submitted to this campaign.",
            sync_participation_snapshot=True,
        )

    except HTTPException as http_exc:
        raise http_exc
    except Exception as e:
        logger.error(f"Unhandled error in submit_clip: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Submission failed due to an internal error.")


@router.get("/clips")
async def list_clips(
    campaign_id: Optional[str] = None,
    editor_id: Optional[str] = None,
    limit: int = Query(500, ge=1, le=1000),
    offset: int = Query(0, ge=0),
):
    sb = _db()
    query = sb.table("clips").select("*")
    if campaign_id:
        query = query.eq("campaign_id", campaign_id)
    if editor_id:
        query = query.eq("editor_id", editor_id)

    resp = (
        (await db_exec(query.order("submitted_at", desc=True)
        .limit(offset + limit)))
    )
    clips = (resp.data if hasattr(resp, "data") else resp.get("data", [])) or []
    clips = clips[offset:offset + limit]

    editors_by_id: Dict[str, dict] = {}
    editor_ids = sorted({cl.get("editor_id") for cl in clips if cl.get("editor_id")})
    for i in range(0, len(editor_ids), 100):
        ed_resp = (
            (await db_exec(sb.table("users")
            .select("user_id,name,username,avatar_url")
            .in_("user_id", editor_ids[i:i + 100])))
        )
        for ed in (ed_resp.data if hasattr(ed_resp, "data") else ed_resp.get("data")) or []:
            editors_by_id[ed.get("user_id")] = clean_public_user(ed)

    for cl in clips:
        cl["editor"] = editors_by_id.get(cl.get("editor_id"))

    return clips


@router.delete("/clips/{clip_id}")
async def delete_clip(
    clip_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    sb = _db()
    user = await _current_user(request, session_token, authorization)

    clip_resp = (
        (await db_exec(sb.table("clips")
        .select("*")
        .eq("clip_id", clip_id)
        .maybe_single()))
    )
    clip_doc = clip_resp.data if hasattr(clip_resp, "data") else clip_resp.get("data")
    if not clip_doc:
        raise HTTPException(404, "Clip not found")

    if str(clip_doc.get("editor_id")) != str(user.get("user_id")) and user.get("role") != "ADMIN":
        raise HTTPException(403, "You do not have permission to delete this clip")

    campaign_id = clip_doc.get("campaign_id")

    if campaign_id:
        c_resp = (await db_exec(sb.table("campaigns").select("status, escrow_order_id").eq("campaign_id", campaign_id).maybe_single()))
        c_data = c_resp.data if hasattr(c_resp, "data") else c_resp.get("data")
        mapped_c = map_db_campaign(dict(c_data)) if c_data else None
        if mapped_c and mapped_c.get("status") in ("PENDING_REVIEW", "COMPLETED", "CANCELLED") and user.get("role") != "ADMIN":
            raise HTTPException(400, "Cannot delete clips from a campaign under review, finalized, or cancelled")

    now = datetime.now(timezone.utc).isoformat()

    (await db_exec(sb.table("clips").update({
        "is_deleted": True,
        "deleted_at": now,
        "ocv": 0.0,
        "points": 0.0,
    }).eq("clip_id", clip_id)))

    editor_id = clip_doc.get("editor_id")
    if campaign_id:
        if editor_id:
            try:
                _sync_editor_participation_snapshot(campaign_id=campaign_id, editor_id=editor_id)
            except Exception as p_err:
                logger.warning(f"Failed to update participation snapshot after clip delete: {p_err}")

        try:
            await _call_recompute_campaign(campaign_id)
        except Exception as err:
            logger.warning(f"Failed to recompute campaign {campaign_id} after deleting clip {clip_id}: {err}")

    if editor_id:
        try:
            _recompute_editor_lifetime_points(editor_id)
        except Exception as lp_err:
            logger.warning(f"Failed to recompute lifetime_points for {editor_id} after deleting clip {clip_id}: {lp_err}")

    return {"status": "success", "message": "Clip deleted successfully", "clip_id": clip_id}


@internal_router.post("/internal/sync-clips")
async def sync_clips_endpoint(
    request: Request,
    authorization: Optional[str] = Header(None),
    x_internal_key: Optional[str] = Header(None)
):
    is_authorized = False
    secret_key = (os.environ.get("INTERNAL_SYNC_TOKEN") or "").strip()

    if secret_key and x_internal_key and secrets.compare_digest(x_internal_key.strip(), secret_key):
        is_authorized = True

    if not is_authorized:
        try:
            cookie_token = request.cookies.get("session_token")
            user = await _current_user(request, cookie_token, authorization)
            await _check_role(user, "ADMIN")
            is_authorized = True
        except Exception:
            pass

    if not is_authorized:
        raise HTTPException(401, "Not authorized to trigger internal sync")

    mod = _campaigns_facade()
    if mod is not None and hasattr(mod, "sync_clips_internal"):
        return await mod.sync_clips_internal()
    return await sync_clips_internal()
