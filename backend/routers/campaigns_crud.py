# backend/routers/campaigns_crud.py
from collections import Counter, defaultdict
from typing import Optional

from deps import db_exec
from deps import (
    CreateCampaignIn,
    clean_doc,
    clean_public_user,
    enrich_campaign_ocv_metrics,
    logger,
    map_db_campaign,
    map_db_campaigns,
    new_id,
    now_iso,
)
from fastapi import APIRouter, Cookie, Header, HTTPException, Query, Request
from services.campaign_metrics import _check_role, _clip_is_deleted, _current_user, _db

router = APIRouter(tags=["campaigns"])

_SUPPORTED_CAMPAIGN_PLATFORMS = ("YOUTUBE_SHORTS", "INSTAGRAM_REELS")


def normalize_campaign_allowed_platforms(raw) -> list:
    """Validate an explicitly supplied allowed_platforms list (order preserved, de-duplicated)."""
    out = []
    for item in (raw or []):
        val = str(item or "").strip().upper()
        if val in _SUPPORTED_CAMPAIGN_PLATFORMS and val not in out:
            out.append(val)
    if not out:
        raise HTTPException(400, "Select at least one supported platform (YOUTUBE_SHORTS or INSTAGRAM_REELS).")
    return out


@router.get("/campaigns")
async def list_campaigns(
    status: Optional[str] = None,
    content_type: Optional[str] = None,
    sort_by: str = "bounty_desc",
    mine: bool = False,
    enrolled: bool = False,
    limit: int = Query(500, ge=1, le=2000),
    offset: int = Query(0, ge=0),
    request: Request = None,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    sb = _db()
    caller_id = None
    caller_role = None
    try:
        user = await _current_user(request, session_token, authorization)
        caller_id = user.get("user_id")
        caller_role = user.get("role")
    except Exception:
        pass

    is_admin = caller_role == "ADMIN"
    is_creator = caller_role == "CREATOR"
    is_editor_or_guest = caller_role == "EDITOR" or not caller_role

    PRIVATE_CAMPAIGN_STATUSES = {"DRAFT", "PENDING_APPROVAL", "AWAITING_FUNDING", "PAUSED", "PENDING_REVIEW", "REJECTED", "CANCELLED"}
    ENROLLED_EDITOR_STATUSES = {"ACTIVE", "PENDING_REVIEW", "COMPLETED"}

    if mine and not caller_id:
        user = await _current_user(request, session_token, authorization)
        caller_id = user.get("user_id")

    enrolled_campaign_ids: Optional[list] = None
    if enrolled:
        if not caller_id:
            user = await _current_user(request, session_token, authorization)
            caller_id = user.get("user_id")
        parts_resp = (
            (await db_exec(sb.table("participations")
            .select("campaign_id")
            .eq("editor_id", caller_id)))
        )
        enrolled_campaign_ids = [
            p["campaign_id"] for p in (parts_resp.data or []) if p.get("campaign_id")
        ]
        if not enrolled_campaign_ids:
            return []

    status_upper = str(status).strip().upper() if status else None
    if status_upper == "PENDING_PAYMENT":
        status_upper = "AWAITING_FUNDING"

    if status_upper and is_editor_or_guest:
        if enrolled:
            if status_upper in (PRIVATE_CAMPAIGN_STATUSES - {"PENDING_REVIEW"}):
                raise HTTPException(403, "Access denied")
            if status_upper not in ENROLLED_EDITOR_STATUSES:
                return []
        else:
            if status_upper in PRIVATE_CAMPAIGN_STATUSES:
                raise HTTPException(403, "Access denied")
            if status_upper != "ACTIVE":
                return []

    query = sb.table("campaigns").select("*")

    if content_type:
        query = query.eq("content_type", content_type)

    if mine:
        query = query.eq("creator_id", caller_id)
    elif is_creator and not is_admin and status_upper in PRIVATE_CAMPAIGN_STATUSES:
        query = query.eq("creator_id", caller_id)

    if enrolled_campaign_ids is not None:
        query = query.in_("campaign_id", enrolled_campaign_ids)

    if sort_by == "bounty_desc":
        query = query.order("bounty_pool", desc=True)
    elif sort_by == "ending_soon":
        query = query.order("end_date")
    elif sort_by == "newest":
        query = query.order("created_at", desc=True)

    docs = []
    try:
        result = (await db_exec(query.limit(2000)))
        docs = result.data or []
    except Exception as e:
        logger.warning(f"Database query failed in list_campaigns: {e}")
        docs = []

    docs = map_db_campaigns(docs)
    if status_upper:
        docs = [d for d in docs if d.get("status") == status_upper]

    enrolled_set = set(enrolled_campaign_ids or [])
    filtered_docs = []
    for d in docs:
        d_status = str(d.get("status") or "DRAFT").strip().upper()
        d_creator_id = d.get("creator_id")
        d_cid = d.get("campaign_id")

        if is_admin or (is_creator and caller_id and caller_id == d_creator_id):
            filtered_docs.append(d)
        elif enrolled and caller_id and d_cid in enrolled_set and d_status in ENROLLED_EDITOR_STATUSES:
            filtered_docs.append(d)
        elif d_status == "ACTIVE":
            filtered_docs.append(d)

    docs = filtered_docs[offset:offset + limit]
    if not docs:
        return []

    creator_ids = list({d["creator_id"] for d in docs if d.get("creator_id")})
    camp_ids = [d["campaign_id"] for d in docs if d.get("campaign_id")]

    creators_map = {}
    if creator_ids:
        try:
            creators_resp = (
                (await db_exec(sb.table("users")
                .select("user_id,name,display_name,avatar_url,username")
                .in_("user_id", creator_ids)))
            )
            creators_map = {u["user_id"]: clean_public_user(u) for u in (creators_resp.data or [])}
        except Exception as e:
            logger.warning(f"Failed to batch fetch creators in list_campaigns: {e}")

    part_counts = Counter()
    if camp_ids:
        try:
            parts_resp = (
                (await db_exec(sb.table("participations")
                .select("campaign_id")
                .in_("campaign_id", camp_ids)))
            )
            for p in (parts_resp.data or []):
                part_counts[p.get("campaign_id")] += 1
        except Exception as e:
            logger.warning(f"Failed to batch fetch participations in list_campaigns: {e}")

    campaign_ocv_map = defaultdict(float)
    campaign_views_map = defaultdict(int)
    campaign_clip_counts = Counter()
    if camp_ids:
        try:
            clips_resp = (
                (await db_exec(sb.table("clips")
                .select("campaign_id,ocv,views,is_deleted")
                .in_("campaign_id", camp_ids)))
            )
            for c in (clips_resp.data or []):
                if _clip_is_deleted(c):
                    continue
                cid = c.get("campaign_id")
                if not cid:
                    continue
                campaign_ocv_map[cid] += float(c.get("ocv") or 0.0)
                campaign_views_map[cid] += int(c.get("views") or 0)
                campaign_clip_counts[cid] += 1
        except Exception as e:
            logger.warning(f"Failed to batch fetch clips in list_campaigns: {e}")

    for d in docs:
        cid = d["campaign_id"]
        d["creator"] = creators_map.get(d.get("creator_id"))
        d["participant_count"] = part_counts.get(cid, 0)
        d["clip_count"] = campaign_clip_counts.get(cid, 0)
        d["total_views"] = campaign_views_map.get(cid, 0)
        enrich_campaign_ocv_metrics(d, override_total_ocv=campaign_ocv_map.get(cid, 0.0))

    return docs


@router.get("/campaigns/{campaign_id}")
async def get_campaign(
    campaign_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    sb = _db()
    resp = (
        (await db_exec(sb.table("campaigns")
        .select("*")
        .eq("campaign_id", campaign_id)
        .single()))
    )
    campaign = resp.data if hasattr(resp, "data") else resp.get("data")
    if not campaign:
        raise HTTPException(404, "Campaign not found")
    campaign = map_db_campaign(campaign)

    caller_id = None
    caller_role = None
    try:
        user = await _current_user(request, session_token, authorization)
        caller_id = user.get("user_id")
        caller_role = user.get("role")
    except Exception:
        pass

    participants = (
        (await db_exec(sb.table("participations")
        .select("participation_id,editor_id")
        .eq("campaign_id", campaign["campaign_id"])))
    )
    part_rows = participants.data or []
    is_enrolled_editor = bool(caller_id and any(p.get("editor_id") == caller_id for p in part_rows))

    status_upper = str(campaign.get("status") or "DRAFT").strip().upper()
    is_owner_creator = caller_role == "CREATOR" and caller_id == campaign.get("creator_id")
    if caller_role == "ADMIN" or is_owner_creator:
        pass
    elif status_upper == "ACTIVE":
        pass
    elif status_upper in ("PENDING_REVIEW", "COMPLETED") and is_enrolled_editor:
        pass
    else:
        raise HTTPException(403, "Access denied")

    creator_resp = (
        (await db_exec(sb.table("users")
        .select("user_id,name,display_name,avatar_url,username")
        .eq("user_id", campaign["creator_id"])
        .limit(1)))
    )
    campaign["creator"] = clean_public_user(creator_resp.data[0]) if creator_resp.data else None
    campaign["participant_count"] = len(part_rows)

    c_clips_resp = (
        (await db_exec(sb.table("clips")
        .select("ocv,views,is_deleted")
        .eq("campaign_id", campaign["campaign_id"])))
    )
    active_clips = [cl for cl in (c_clips_resp.data or []) if not _clip_is_deleted(cl)]
    campaign["clip_count"] = len(active_clips)
    campaign["total_views"] = sum(int(cl.get("views") or 0) for cl in active_clips)

    enrich_campaign_ocv_metrics(
        campaign,
        override_total_ocv=sum(float(cl.get("ocv") or 0.0) for cl in active_clips),
    )
    return clean_doc(campaign)


@router.post("/campaigns")
async def create_campaign(
    payload: CreateCampaignIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    sb = _db()
    try:
        user = await _current_user(request, session_token, authorization)
        await _check_role(user, "CREATOR")
        if not payload.title or not payload.title.strip():
            raise HTTPException(400, "Campaign Name is required")
        if not payload.content_type or not payload.content_type.strip():
            raise HTTPException(400, "Content Category is required")
        if payload.bounty_pool < 1000:
            raise HTTPException(400, "Campaign budget must be at least ₹1000")
        # done by freebuff: creator pays the total budget; 15% is the platform fee and the rest is the editor pool
        budget_total = float(payload.bounty_pool)
        fee_pct = 15.0
        fee_amt = round(budget_total * (fee_pct / 100.0), 2)
        bounty = round(budget_total - fee_amt, 2)
        net_pool = bounty
        campaign = {
            "campaign_id": new_id("camp"),
            "creator_id": user["user_id"],
            "title": payload.title,
            "content_type": payload.content_type,
            "description": payload.description,
            "brief": payload.brief,
            "assets": payload.assets,
            "bounty_pool": bounty,
            "platform_fee_percent": fee_pct,
            "platform_fee_amount": fee_amt,
            "net_pool": net_pool,
            "max_clips_per_editor": payload.max_clips_per_editor,
            "start_date": payload.start_date if payload.start_date else None,
            "end_date": payload.end_date if payload.end_date else None,
            "editor_pool_pct": payload.editor_pool_pct,
            "performance_pool_pct": payload.performance_pool_pct,
            "bonus_pool_pct": payload.bonus_pool_pct,
            "min_duration_days": payload.min_duration_days,
            "early_close_penalty_pct": payload.early_close_penalty_pct,
            "clip_guidelines": payload.clip_guidelines,
            "source_video_urls": payload.source_video_urls,
            "status": "DRAFT",
            "created_at": now_iso(),
            "escrow_funded": False
        }
        if payload.thumbnail_url:
            campaign["thumbnail_url"] = payload.thumbnail_url
        if "allowed_platforms" in payload.model_fields_set:
            campaign["allowed_platforms"] = normalize_campaign_allowed_platforms(payload.allowed_platforms)

        (await db_exec(sb.table("campaigns").insert(campaign)))
        enrich_campaign_ocv_metrics(campaign)
        return clean_doc(campaign)
    except HTTPException as http_exc:
        raise http_exc
    except Exception as e:
        logger.error(f"create_campaign failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to create campaign.")


@router.patch("/campaigns/{campaign_id}")
async def update_campaign(
    campaign_id: str,
    payload: CreateCampaignIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    sb = _db()
    try:
        user = await _current_user(request, session_token, authorization)
        await _check_role(user, "CREATOR")

        camp_resp = (
            (await db_exec(sb.table("campaigns")
            .select("*")
            .eq("campaign_id", campaign_id)
            .single()))
        )
        campaign = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
        if not campaign:
            raise HTTPException(404, "Campaign not found")
        if campaign.get("creator_id") != user.get("user_id"):
            raise HTTPException(403, "Not authorized to update this campaign")
        if campaign.get("status") != "DRAFT":
            raise HTTPException(400, "Only draft campaigns can be updated")

        if not payload.title or not payload.title.strip():
            raise HTTPException(400, "Campaign Name is required")
        if not payload.content_type or not payload.content_type.strip():
            raise HTTPException(400, "Content Category is required")

        if payload.bounty_pool < 1000:
            raise HTTPException(400, "Campaign budget must be at least ₹1000")

        # done by freebuff: creator pays the total budget; 15% is the platform fee and the rest is the editor pool
        budget_total = float(payload.bounty_pool)
        fee_pct = 15.0
        fee_amt = round(budget_total * (fee_pct / 100.0), 2)
        bounty = round(budget_total - fee_amt, 2)
        net_pool = bounty

        upd = {
            "title": payload.title,
            "content_type": payload.content_type,
            "description": payload.description,
            "brief": payload.brief,
            "assets": payload.assets,
            "bounty_pool": bounty,
            "platform_fee_percent": fee_pct,
            "platform_fee_amount": fee_amt,
            "net_pool": net_pool,
            "max_clips_per_editor": payload.max_clips_per_editor,
            "start_date": payload.start_date if payload.start_date else None,
            "end_date": payload.end_date if payload.end_date else None,
            "editor_pool_pct": payload.editor_pool_pct,
            "performance_pool_pct": payload.performance_pool_pct,
            "bonus_pool_pct": payload.bonus_pool_pct,
            "min_duration_days": payload.min_duration_days,
            "early_close_penalty_pct": payload.early_close_penalty_pct,
            "clip_guidelines": payload.clip_guidelines,
            "source_video_urls": payload.source_video_urls,
        }
        if payload.thumbnail_url is not None:
            upd["thumbnail_url"] = payload.thumbnail_url or None
        if "allowed_platforms" in payload.model_fields_set:
            upd["allowed_platforms"] = normalize_campaign_allowed_platforms(payload.allowed_platforms)

        result = (await db_exec(sb.table("campaigns").update(upd).eq("campaign_id", campaign_id)))
        updated_camp = result.data[0] if hasattr(result, "data") else result.get("data")[0]
        enrich_campaign_ocv_metrics(updated_camp)
        return clean_doc(updated_camp)
    except HTTPException as http_exc:
        raise http_exc
    except Exception as e:
        logger.error(f"update_campaign failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to update campaign.")


@router.post("/campaigns/{campaign_id}/clone")
async def clone_campaign(
    campaign_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    sb = _db()
    user = await _current_user(request, session_token, authorization)
    await _check_role(user, "CREATOR")

    camp_resp = (
        (await db_exec(sb.table("campaigns")
        .select("*")
        .eq("campaign_id", campaign_id)
        .maybe_single()))
    )
    orig = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
    if not orig:
        raise HTTPException(404, "Campaign not found")
    if orig.get("creator_id") != user.get("user_id") and user.get("role") != "ADMIN":
        raise HTTPException(403, "Not authorized to clone this campaign")

    bounty = float(orig.get("bounty_pool") or 1000.0)
    fee_pct = float(orig.get("platform_fee_percent") or 15.0)
    # done by freebuff: keep the editor pool; the fee is the 15% share inside the creator's total budget
    gross_budget = bounty / (1.0 - fee_pct / 100.0) if fee_pct < 100.0 else bounty
    fee_amt = round(gross_budget - bounty, 2)
    cloned = {
        "campaign_id": new_id("camp"),
        "creator_id": user["user_id"],
        "title": f"{(orig.get('title') or 'Campaign').strip()} (Copy)",
        "content_type": orig.get("content_type") or "OTHER",
        "description": orig.get("description") or "",
        "brief": orig.get("brief"),
        "assets": orig.get("assets"),
        "bounty_pool": bounty,
        "platform_fee_percent": fee_pct,
        "platform_fee_amount": fee_amt,
        "net_pool": bounty,
        "max_clips_per_editor": orig.get("max_clips_per_editor") or 10,
        "start_date": None,
        "end_date": None,
        "editor_pool_pct": orig.get("editor_pool_pct") if orig.get("editor_pool_pct") is not None else 60.0,
        "performance_pool_pct": orig.get("performance_pool_pct") if orig.get("performance_pool_pct") is not None else 30.0,
        "bonus_pool_pct": orig.get("bonus_pool_pct") if orig.get("bonus_pool_pct") is not None else 10.0,
        "min_duration_days": orig.get("min_duration_days") if orig.get("min_duration_days") is not None else 7,
        "early_close_penalty_pct": orig.get("early_close_penalty_pct") if orig.get("early_close_penalty_pct") is not None else 20.0,
        "clip_guidelines": orig.get("clip_guidelines") or "",
        "source_video_urls": orig.get("source_video_urls") or [],
        "status": "DRAFT",
        "created_at": now_iso(),
        "escrow_funded": False,
    }
    if orig.get("thumbnail_url"):
        cloned["thumbnail_url"] = orig.get("thumbnail_url")
    if orig.get("allowed_platforms"):
        cloned["allowed_platforms"] = orig.get("allowed_platforms")
    try:
        (await db_exec(sb.table("campaigns").insert(cloned)))
    except Exception as e:
        logger.error(f"clone_campaign failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to clone campaign.")
    enrich_campaign_ocv_metrics(cloned, override_total_ocv=0.0)
    return clean_doc(cloned)
