# backend/routers/campaigns.py
import os
import re
import math
import uuid
import secrets
import logging
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Dict, Tuple
from collections import defaultdict, Counter
from urllib.parse import urlparse, parse_qs

import httpx
from fastapi import APIRouter, Request, Response, HTTPException, Cookie, Header, Body, File, UploadFile, Query
from pydantic import BaseModel, ConfigDict

from deps import (
    supabase, logger, get_current_user, require_role, clean_doc, new_id, now_iso,
    clean_public_user, map_db_campaign, map_db_campaigns, campaign_ocv_value,
    enrich_campaign_ocv_metrics, add_notification, compute_tier, compute_elo, compute_tier_info,
    fetch_youtube_channel, fetch_youtube_stats, fetch_youtube_stats_batch, yt_video_id,
    put_object, get_object, CreateCampaignIn, SubmitClipIn, JoinCampaignIn, IS_DEV,
    YOUTUBE_API_KEY, APP_NAME
)
from ocv_calculator import calculate_ocv_metrics
from services.settlement import (
    calculate_editor_payout,
    calculate_campaign_settlement_distribution,
    get_campaign_max_payout_cap,
)

router = APIRouter(prefix="/api", tags=["campaigns"])

# Internal machine-to-machine endpoints. Mounted WITHOUT the private-beta session dependency because
# they authenticate with INTERNAL_SYNC_TOKEN (X-Internal-Key) or an ADMIN session inside the handler.
internal_router = APIRouter(prefix="/api", tags=["internal"])

def _tier(ocv: float) -> str:
    return compute_tier(ocv)

def _elo(ocv: float) -> int:
    return compute_elo(ocv)

class OCVPreviewIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    views: int = 0
    likes: int = 0
    comments: int = 0

@router.post("/ocv/calculate")
async def preview_ocv_calculation(payload: OCVPreviewIn):
    return calculate_ocv_metrics(
        views=max(0, int(payload.views or 0)),
        likes=max(0, int(payload.likes or 0)),
        comments=max(0, int(payload.comments or 0)),
        shares=0,
    )

class SubmitShortIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    short_url: str


_YT_ALLOWED_HOSTS = frozenset({
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
    "www.youtu.be",
})
_YT_VIDEO_ID_TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
_INITIAL_YOUTUBE_API_KEY = YOUTUBE_API_KEY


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
    try:
        camp_resp = supabase.table("campaigns").select("status, escrow_order_id").eq("campaign_id", campaign_id).single().execute()
        camp_data = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
        if camp_data:
            mapped_camp = map_db_campaign(camp_data)
            if mapped_camp.get("status") in ("PENDING_REVIEW", "COMPLETED", "CANCELLED"):
                logger.info(f"Campaign {campaign_id} status is {mapped_camp.get('status')}. Statistics are frozen.")
                return
    except Exception as e:
        logger.warning(f"Error checking campaign status in recompute_campaign: {e}")

    clips_resp = (
        supabase.table("clips")
        .select("*")
        .eq("campaign_id", campaign_id)
        .limit(10000)
        .execute()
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

    supabase.table("campaigns") \
        .update({"total_points": round(total_points, 2)}) \
        .eq("campaign_id", campaign_id) \
        .execute()

    camp_resp = supabase.table("campaigns").select("*").eq("campaign_id", campaign_id).single().execute()
    camp_data = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
    if camp_data and camp_data.get("status") == "ACTIVE":
        bounty = float(camp_data.get("bounty_pool") or 0.0)
        target_ocv_val = float(
            camp_data.get("ocv_target") or 
            camp_data.get("target_ocv") or 
            (bounty * 10.0 if bounty > 0 else 1000000.0)
        )
        if target_ocv_val > 0 and total_ocv >= target_ocv_val:
            supabase.table("campaigns").update({
                "status": "PENDING_REVIEW"
            }).eq("campaign_id", campaign_id).execute()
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

    part_resp = supabase.table("participations").select("editor_id").eq("campaign_id", campaign_id).execute()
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
            supabase.table("participations") \
                .update({
                    "total_points": round(pts, 2),
                    "ocv_earned": round(ed_ocv, 2),
                    "projected_payout_inr": payout_inr,
                    "rank": rank,
                    "reward_share_pct": round(share_pct, 2),
                }) \
                .eq("campaign_id", campaign_id) \
                .eq("editor_id", eid) \
                .execute()
        except Exception as e:
            logger.warning(f"Failed to update participation for editor {eid} in recompute_campaign: {e}")

async def complete_campaign_and_credit_wallets(campaign_id: str) -> dict:
    camp_resp = (
        supabase.table("campaigns")
        .select("*")
        .eq("campaign_id", campaign_id)
        .single()
        .execute()
    )
    campaign = camp_resp.data
    if not campaign:
        raise HTTPException(404, "Campaign not found")
    campaign = map_db_campaign(campaign)
    if campaign.get("status") != "PENDING_REVIEW":
        raise HTTPException(400, "Campaign must be in PENDING_REVIEW before settlement can occur")

    clips_resp = (
        supabase.table("clips")
        .select("editor_id,ocv")
        .eq("campaign_id", campaign_id)
        .eq("is_deleted", False)
        .limit(10000)
        .execute()
    )
    clips = clips_resp.data or []
    editor_ocv: dict[str, float] = {}
    total_campaign_ocv = 0.0
    for clip in clips:
        ocv = float(clip.get("ocv") or 0.0)
        editor_id = clip.get("editor_id")
        if not editor_id:
            continue
        editor_ocv[editor_id] = editor_ocv.get(editor_id, 0.0) + ocv
        total_campaign_ocv += ocv

    bounty_pool_val = float(campaign.get("bounty_pool") or 0.0)
    max_cap = get_campaign_max_payout_cap(campaign)
    payouts = []

    for editor_id, ocv in editor_ocv.items():
        amount = calculate_editor_payout(
            editor_valid_ocv=ocv,
            total_campaign_ocv=total_campaign_ocv,
            campaign_bounty_pool=bounty_pool_val,
            max_payout_cap=max_cap,
            editor_id=editor_id
        )
        ocv_generated = round(ocv, 2)
        
        supabase.table("participations").update({
            "payout_amount": amount,
            "payout_status": "PENDING",
        }).eq("campaign_id", campaign_id).eq("editor_id", editor_id).execute()
        
        user_resp = supabase.table("users").select("wallet_balance,total_earnings,pending_payout,total_ocv,upi_id,payout_upi,socials").eq("user_id", editor_id).single().execute()
        user = user_resp.data or {}
        ed_upi = user.get("upi_id") or user.get("payout_upi") or (user.get("socials") or {}).get("bank_details", {}).get("upi_id") or ""
        
        # 1. Create or update record in 'payouts' table with status = 'pending_transfer'
        existing_payout = supabase.table("payouts").select("payout_id").eq("campaign_id", campaign_id).eq("editor_id", editor_id).execute()
        payout_id = None
        if existing_payout.data:
            payout_id = existing_payout.data[0]["payout_id"]
            try:
                supabase.table("payouts").update({
                    "ocv_generated": ocv_generated,
                    "amount": amount,
                    "upi_id": ed_upi,
                    "status": "pending_transfer"
                }).eq("payout_id", payout_id).execute()
            except Exception as e:
                if "23514" in str(e) or "constraint" in str(e):
                    supabase.table("payouts").update({
                        "ocv_generated": ocv_generated,
                        "amount": amount,
                        "upi_id": ed_upi,
                        "status": "PENDING"
                    }).eq("payout_id", payout_id).execute()
                else:
                    raise
        else:
            payout_id = f"pout_{uuid.uuid4().hex[:12]}"
            payout_doc = {
                "payout_id": payout_id,
                "campaign_id": campaign_id,
                "editor_id": editor_id,
                "amount": amount,
                "ocv_generated": ocv_generated,
                "upi_id": ed_upi,
                "status": "pending_transfer",
                "created_at": now_iso()
            }
            try:
                supabase.table("payouts").insert(payout_doc).execute()
            except Exception as e:
                if "23514" in str(e) or "constraint" in str(e):
                    payout_doc["status"] = "PENDING"
                    supabase.table("payouts").insert(payout_doc).execute()
                else:
                    raise

        # 2. Update editor's 'pending_payout' column and total_ocv in 'users'
        cur_pending = float(user.get("pending_payout") or 0.0)
        new_pending = round(cur_pending + amount, 2)
        cur_ocv = float(user.get("total_ocv") or 0.0)
        new_ocv = round(cur_ocv + ocv_generated, 2)
        supabase.table("users").update({
            "pending_payout": new_pending,
            "total_ocv": new_ocv
        }).eq("user_id", editor_id).execute()

        add_notification(
            user_id=editor_id,
            n_type="PAYOUT_PENDING",
            title="Campaign Settlement Finalized",
            description=f"Your performance for '{campaign.get('title')}' is finalized! Payout of ₹{amount:.2f} is pending manual transfer to {ed_upi or 'your UPI ID'}.",
            related_entity={"type": "payout", "id": payout_id}
        )
        payouts.append({
            "payout_id": payout_id,
            "editor_id": editor_id,
            "editor_ocv": ocv_generated,
            "amount": amount,
            "upi_id": ed_upi,
            "status": "pending_transfer"
        })

    supabase.table("campaigns").update({
        "status": "COMPLETED",
    }).eq("campaign_id", campaign_id).execute()
    
    add_notification(
        user_id=campaign.get("creator_id"),
        n_type="CAMPAIGN_COMPLETED",
        title="Campaign Completed",
        description=f"Campaign '{campaign.get('title')}' settlement completed.",
        related_entity={"type": "campaign", "id": campaign_id}
    )
    return {"status": "COMPLETED", "payouts": payouts}

@router.get("/campaigns")
async def list_campaigns(
    status: Optional[str] = None,
    content_type: Optional[str] = None,
    sort_by: str = "bounty_desc",
    mine: bool = False,
    enrolled: bool = False,
    request: Request = None,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    caller_id = None
    caller_role = None
    try:
        user = await get_current_user(request, session_token, authorization)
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
        user = await get_current_user(request, session_token, authorization)
        caller_id = user.get("user_id")

    enrolled_campaign_ids: Optional[list] = None
    if enrolled:
        if not caller_id:
            user = await get_current_user(request, session_token, authorization)
            caller_id = user.get("user_id")
        parts_resp = (
            supabase.table("participations")
            .select("campaign_id")
            .eq("editor_id", caller_id)
            .execute()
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

    query = supabase.table("campaigns").select("*")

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
        result = query.execute()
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

    docs = filtered_docs
    if not docs:
        return []

    # Bulk fetch creators, participations, and clips
    creator_ids = list({d["creator_id"] for d in docs if d.get("creator_id")})
    camp_ids = [d["campaign_id"] for d in docs if d.get("campaign_id")]

    creators_map = {}
    if creator_ids:
        try:
            creators_resp = (
                supabase.table("users")
                .select("user_id,name,display_name,avatar_url,username")
                .in_("user_id", creator_ids)
                .execute()
            )
            creators_map = {u["user_id"]: clean_public_user(u) for u in (creators_resp.data or [])}
        except Exception as e:
            logger.warning(f"Failed to batch fetch creators in list_campaigns: {e}")

    part_counts = Counter()
    if camp_ids:
        try:
            parts_resp = (
                supabase.table("participations")
                .select("campaign_id")
                .in_("campaign_id", camp_ids)
                .execute()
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
                supabase.table("clips")
                .select("campaign_id,ocv,views,is_deleted")
                .in_("campaign_id", camp_ids)
                .execute()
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
    resp = (
        supabase.table("campaigns")
        .select("*")
        .eq("campaign_id", campaign_id)
        .single()
        .execute()
    )
    campaign = resp.data if hasattr(resp, "data") else resp.get("data")
    if not campaign:
        raise HTTPException(404, "Campaign not found")
    campaign = map_db_campaign(campaign)

    caller_id = None
    caller_role = None
    try:
        user = await get_current_user(request, session_token, authorization)
        caller_id = user.get("user_id")
        caller_role = user.get("role")
    except Exception:
        pass

    participants = (
        supabase.table("participations")
        .select("participation_id,editor_id")
        .eq("campaign_id", campaign["campaign_id"])
        .execute()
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
        supabase.table("users")
        .select("user_id,name,display_name,avatar_url,username")
        .eq("user_id", campaign["creator_id"])
        .limit(1)
        .execute()
    )
    campaign["creator"] = clean_public_user(creator_resp.data[0]) if creator_resp.data else None
    campaign["participant_count"] = len(part_rows)

    c_clips_resp = (
        supabase.table("clips")
        .select("ocv,views,is_deleted")
        .eq("campaign_id", campaign["campaign_id"])
        .execute()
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
    try:
        user = await get_current_user(request, session_token, authorization)
        await require_role(user, "CREATOR")
        if not payload.title or not payload.title.strip():
            raise HTTPException(400, "Campaign Name is required")
        if not payload.content_type or not payload.content_type.strip():
            raise HTTPException(400, "Content Category is required")
        if payload.bounty_pool < 1000:
            raise HTTPException(400, "Campaign budget must be at least ₹1000")
        bounty = float(payload.bounty_pool)
        fee_pct = 15.0
        fee_amt = round(bounty * (fee_pct / 100.0), 2)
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

        result = supabase.table("campaigns").insert(campaign).execute()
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
    try:
        user = await get_current_user(request, session_token, authorization)
        await require_role(user, "CREATOR")
        
        camp_resp = (
            supabase.table("campaigns")
            .select("*")
            .eq("campaign_id", campaign_id)
            .single()
            .execute()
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
            
        bounty = float(payload.bounty_pool)
        fee_pct = 15.0
        fee_amt = round(bounty * (fee_pct / 100.0), 2)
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
        
        result = supabase.table("campaigns").update(upd).eq("campaign_id", campaign_id).execute()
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
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "CREATOR")

    camp_resp = (
        supabase.table("campaigns")
        .select("*")
        .eq("campaign_id", campaign_id)
        .maybe_single()
        .execute()
    )
    orig = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
    if not orig:
        raise HTTPException(404, "Campaign not found")
    if orig.get("creator_id") != user.get("user_id") and user.get("role") != "ADMIN":
        raise HTTPException(403, "Not authorized to clone this campaign")

    bounty = float(orig.get("bounty_pool") or 1000.0)
    fee_pct = float(orig.get("platform_fee_percent") or 15.0)
    fee_amt = round(bounty * (fee_pct / 100.0), 2)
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
    try:
        supabase.table("campaigns").insert(cloned).execute()
    except Exception as e:
        logger.error(f"clone_campaign failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to clone campaign.")
    enrich_campaign_ocv_metrics(cloned, override_total_ocv=0.0)
    return clean_doc(cloned)

@router.post("/campaigns/{campaign_id}/publish")
async def publish_campaign(
    campaign_id: str,
    request: Request,
    payload: dict = Body(...),
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    if not payload or "payment_reference" not in payload:
        raise HTTPException(400, "payment_reference is required")
    user = await get_current_user(request, session_token, authorization)
    camp_resp = (
        supabase.table("campaigns")
        .select("*")
        .eq("campaign_id", campaign_id)
        .single()
        .execute()
    )
    campaign = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
    if not campaign:
        raise HTTPException(404, "Campaign not found")
    campaign = map_db_campaign(campaign)
    if campaign.get("creator_id") != user.get("user_id"):
        raise HTTPException(403, "Only the creator can publish this campaign")
    if campaign.get("status") != "DRAFT":
        raise HTTPException(400, "Only draft campaigns can be published")
    upd = {
        "status": "PENDING_PAYMENT",
        "escrow_order_id": payload["payment_reference"],
        "published_at": now_iso()
    }
    supabase.table("campaigns").update(upd).eq("campaign_id", campaign_id).execute()
    add_notification(
        user_id=campaign.get("creator_id"),
        n_type="CAMPAIGN_PUBLISHED",
        title="Campaign Published",
        description=f"Your campaign '{campaign.get('title')}' has been published and is awaiting funding approval.",
        related_entity={"type": "campaign", "id": campaign_id}
    )
    return {"ok": True, "campaign_id": campaign_id, "status": "PENDING_PAYMENT", "escrow_order_id": payload["payment_reference"]}

@router.post("/campaigns/{campaign_id}/cancel")
async def cancel_campaign(
    campaign_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    camp_resp = (
        supabase.table("campaigns")
        .select("*")
        .eq("campaign_id", campaign_id)
        .single()
        .execute()
    )
    campaign = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
    if not campaign:
        raise HTTPException(404, "Campaign not found")
    campaign = map_db_campaign(campaign)
    if campaign.get("creator_id") != user.get("user_id"):
        raise HTTPException(403, "Forbidden")
        
    if campaign.get("status") == "PENDING_REVIEW":
        raise HTTPException(400, "Cannot cancel a campaign that is in PENDING_REVIEW")
        
    refund = 0.0
    penalty = 0.0
    if campaign.get("escrow_funded"):
        try:
            published = datetime.fromisoformat(campaign.get("published_at").replace("Z", "+00:00"))
            min_days = int(campaign.get("min_duration_days", 7))
            early = (datetime.now(timezone.utc) - published).days < min_days
        except Exception:
            early = False
            
        pool = float(campaign.get("bounty_pool", 0.0))
        if early:
            penalty_pct = float(campaign.get("early_close_penalty_pct", 20.0))
            penalty = round(pool * penalty_pct / 100.0, 2)
            refund = round(pool - penalty, 2)
        else:
            refund = pool
            
        if refund > 0:
            creator_resp = supabase.table("users").select("wallet_balance").eq("user_id", user["user_id"]).single().execute()
            creator = creator_resp.data
            if creator:
                new_bal = round(float(creator.get("wallet_balance") or 0.0) + refund, 2)
                supabase.table("users").update({"wallet_balance": new_bal}).eq("user_id", user["user_id"]).execute()
            
            supabase.table("transactions").insert({
                "tx_id": new_id("tx"),
                "user_id": user["user_id"],
                "type": "REFUND",
                "amount": refund,
                "campaign_id": campaign_id,
                "description": f"Refund for cancelled campaign '{campaign['title']}'",
                "created_at": now_iso()
            }).execute()
            
    supabase.table("campaigns").update({
        "status": "CANCELLED",
        "escrow_funded": False
    }).eq("campaign_id", campaign_id).execute()
    
    return {"campaign_id": campaign_id, "status": "CANCELLED"}

_VALID_YT_CHANNEL_ID_RE = re.compile(r"^UC[A-Za-z0-9_-]{2,}$")
_JOIN_YT_CHANNEL_ID_URL_RE = re.compile(r"youtube\.com/channel/(UC[A-Za-z0-9_-]{2,})", re.IGNORECASE)
_JOIN_YT_HANDLE_URL_RE = re.compile(r"youtube\.com/@([A-Za-z0-9._-]+)", re.IGNORECASE)


def _is_valid_yt_channel_id(value: object) -> bool:
    return isinstance(value, str) and bool(_VALID_YT_CHANNEL_ID_RE.fullmatch(value.strip()))


def _get_youtube_api_key() -> str:
    if YOUTUBE_API_KEY != _INITIAL_YOUTUBE_API_KEY:
        return (YOUTUBE_API_KEY or "").strip()
    return (os.environ.get("YOUTUBE_API_KEY") or "").strip()


def _get_verified_youtube_accounts(user: dict) -> List[dict]:
    uid = str(user.get("user_id") or "").strip()
    if not uid:
        return []
    try:
        sa_resp = supabase.table("social_accounts").select("*").eq("user_id", uid).execute()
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


@router.post("/campaigns/{campaign_id}/join")
async def join_campaign(
    payload: JoinCampaignIn,
    campaign_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "EDITOR")

    camp_resp = (
        supabase.table("campaigns")
        .select("*")
        .eq("campaign_id", campaign_id)
        .single()
        .execute()
    )
    camp = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
    if not camp:
        raise HTTPException(404, "DEBUG_CAMPAIGN_NOT_FOUND")

    if camp.get("status") != "ACTIVE" or not camp.get("escrow_funded"):
        raise HTTPException(400, "Campaign not joinable")

    channel = await _resolve_verified_join_channel(user, payload.youtube_channel)

    part_resp = (
        supabase.table("participations")
        .select("*")
        .eq("campaign_id", campaign_id)
        .eq("editor_id", user["user_id"])
        .execute()
    )
    existing = part_resp.data or []
    if existing:
        upd = {
            "yt_channel": channel,
            "yt_channel_id": channel.get("channel_id"),
            "yt_channel_name": channel.get("title") or channel.get("handle"),
        }
        supabase.table("participations")\
            .update(upd)\
            .eq("participation_id", existing[0]["participation_id"])\
            .execute()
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
        supabase.table("participations").insert(doc).execute()
    except Exception as ins_err:
        # Concurrent double-join: with the unique (campaign_id, editor_id) index the loser of the
        # race gets a unique violation. Return the winner's row instead of failing or duplicating.
        err_text = str(ins_err).lower()
        if "23505" in err_text or "duplicate" in err_text or "unique" in err_text:
            again = (
                supabase.table("participations")
                .select("*")
                .eq("campaign_id", campaign_id)
                .eq("editor_id", user["user_id"])
                .execute()
            )
            rows = again.data if hasattr(again, "data") else (again.get("data") or [])
            if rows:
                return clean_doc(rows[0])
        raise
    return clean_doc(doc)


_DAILY_SUBMISSION_LIMIT = 10


def _enforce_daily_submission_limit(editor_id: str) -> None:
    """Fast pre-check (saves a YouTube API call). The authoritative, race-free check is in submit_clip_atomic."""
    now = datetime.now(timezone.utc)
    start_of_today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    today_clips_resp = (
        supabase.table("clips")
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


def _recompute_editor_lifetime_points(editor_id: str) -> None:
    total_lifetime = 0.0
    clips_resp = (
        supabase.table("clips")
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

    supabase.table("users").update(
        {"lifetime_points": round(total_lifetime, 2)}
    ).eq("user_id", editor_id).execute()


def _sync_editor_participation_snapshot(
    campaign_id: str,
    editor_id: str,
    latest_clip_url: Optional[str] = None,
) -> None:
    """Keep participation aggregate snapshot fields consistent across clip submissions and deletions."""
    cls_resp = (
        supabase.table("clips")
        .select("clip_url,views,likes,comments,ocv,is_deleted,submitted_at")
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
    tot_ocv = round(sum(float(cl.get("ocv") or 0.0) for cl in active_cls), 2)
    agg_metrics = calculate_ocv_metrics(views=tot_views, likes=tot_likes, comments=tot_comments, shares=0)

    resolved_url = latest_clip_url or (active_cls[0].get("clip_url") if active_cls else None)
    supabase.table("participations").update({
        "views": tot_views,
        "likes": tot_likes,
        "comments": tot_comments,
        "engagement_rate": float(agg_metrics["engagement_rate"]),
        "engagement_multiplier": float(agg_metrics["engagement_multiplier"]),
        "ocv_earned": tot_ocv,
        "clip_url": resolved_url,
        "last_synced_at": now_iso(),
    }).eq("campaign_id", campaign_id).eq("editor_id", editor_id).execute()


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

    # Fast, non-authoritative pre-check so obvious duplicates do not reach the database function.
    # The authoritative duplicate / limit / OCV enforcement is submit_clip_atomic (row-locked, race-free).
    existing_res = (
        supabase.table("clips")
        .select("*")
        .eq("campaign_id", campaign_id)
        .execute()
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

    # ocv / points are filled in (capped to the campaign's remaining OCV) by the database function.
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

    # Everything below runs AFTER the clip + counters were committed atomically. A failure here
    # must not turn a successful, persisted submission into an error response; both steps are
    # idempotent and are repaired by the next metric sync.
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
        await recompute_campaign(campaign_id)
    except Exception as rc_err:
        logger.warning(f"recompute_campaign failed after committed submission {doc.get('clip_id')}: {rc_err}")
    return clean_doc(doc)


def _persist_clip_atomic(
    *,
    campaign_id: str,
    editor_id: str,
    clip_fields: dict,
    raw_ocv: float,
    target_ocv: float,
    duplicate_detail: str,
) -> dict:
    """Persist a verified submission through the row-locked `submit_clip_atomic` database function.

    It enforces, in one transaction and across all backend workers: campaign still ACTIVE/funded,
    no duplicate, daily limit, per-editor clip limit, remaining campaign OCV, and updates
    campaigns.total_points / users.lifetime_points. Fails closed (503) if the function is unavailable.
    """
    try:
        resp = supabase.rpc(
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


@router.post("/campaigns/{campaign_id}/submit-short")
async def submit_short(
    campaign_id: str,
    payload: SubmitShortIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    try:
        user = await get_current_user(request, session_token, authorization)
        await require_role(user, "EDITOR")

        camp_resp = (
            supabase.table("campaigns")
            .select("*")
            .eq("campaign_id", campaign_id)
            .single()
            .execute()
        )
        camp = camp_resp.data
        if not camp:
            raise HTTPException(404, "Campaign not found")

        if camp.get("status") != "ACTIVE" or not camp.get("escrow_funded"):
            raise HTTPException(400, "Campaign is not active or not funded for short submission")

        part_resp = (
            supabase.table("participations")
            .select("*")
            .eq("campaign_id", campaign_id)
            .eq("editor_id", user["user_id"])
            .execute()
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
    user = await get_current_user(request, session_token, authorization)
    if not user:
        raise HTTPException(401, "Not authenticated")

    camp_resp = (
        supabase.table("campaigns")
        .select("campaign_id, creator_id")
        .eq("campaign_id", campaign_id)
        .maybe_single()
        .execute()
    )
    camp = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
    if not camp:
        raise HTTPException(404, "Campaign not found")

    # Only the campaign's creator, an admin, or an editor participating in it may refresh its metrics
    # (each refresh spends YouTube API quota).
    is_allowed = user.get("role") == "ADMIN" or camp.get("creator_id") == user.get("user_id")
    if not is_allowed:
        part_resp = (
            supabase.table("participations")
            .select("participation_id")
            .eq("campaign_id", campaign_id)
            .eq("editor_id", user.get("user_id"))
            .execute()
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
    try:
        user = await get_current_user(request, session_token, authorization)
        await require_role(user, "EDITOR")

        platform_norm = (payload.platform or "").strip().upper()
        if platform_norm != "YOUTUBE_SHORTS":
            raise HTTPException(
                status_code=400,
                detail="Only YouTube Shorts submissions are supported. Instagram Reels, TikTok, and other platforms are not accepted.",
            )

        campaign_resp = (
            supabase.table("campaigns")
            .select("*")
            .eq("campaign_id", payload.campaign_id)
            .single()
            .execute()
        )
        c = campaign_resp.data
        if not c:
            raise HTTPException(404, "Campaign not found")
        if c.get("status") != "ACTIVE" or not c.get("escrow_funded"):
            raise HTTPException(400, "Campaign not accepting clips")

        part_resp = (
            supabase.table("participations")
            .select("*")
            .eq("campaign_id", payload.campaign_id)
            .eq("editor_id", user["user_id"])
            .execute()
        )
        part = part_resp.data if hasattr(part_resp, "data") else part_resp.get("data")
        if not part:
            raise HTTPException(400, "Join the campaign first")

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
async def list_clips(campaign_id: Optional[str] = None, editor_id: Optional[str] = None):
    query = supabase.table("clips").select("*")
    if campaign_id:
        query = query.eq("campaign_id", campaign_id)
    if editor_id:
        query = query.eq("editor_id", editor_id)

    resp = (
        query.order("submitted_at", desc=True)
        .limit(500)
        .execute()
    )
    clips = resp.data if hasattr(resp, "data") else resp.get("data", [])

    editors_by_id: Dict[str, dict] = {}
    editor_ids = sorted({cl.get("editor_id") for cl in clips if cl.get("editor_id")})
    for i in range(0, len(editor_ids), 100):
        ed_resp = (
            supabase.table("users")
            .select("user_id,name,username,avatar_url")
            .in_("user_id", editor_ids[i:i + 100])
            .execute()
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
    user = await get_current_user(request, session_token, authorization)

    clip_resp = (
        supabase.table("clips")
        .select("*")
        .eq("clip_id", clip_id)
        .maybe_single()
        .execute()
    )
    clip_doc = clip_resp.data if hasattr(clip_resp, "data") else clip_resp.get("data")
    if not clip_doc:
        raise HTTPException(404, "Clip not found")

    if str(clip_doc.get("editor_id")) != str(user.get("user_id")) and user.get("role") != "ADMIN":
        raise HTTPException(403, "You do not have permission to delete this clip")

    campaign_id = clip_doc.get("campaign_id")

    if campaign_id:
        c_resp = supabase.table("campaigns").select("status, escrow_order_id").eq("campaign_id", campaign_id).maybe_single().execute()
        c_data = c_resp.data if hasattr(c_resp, "data") else c_resp.get("data")
        mapped_c = map_db_campaign(dict(c_data)) if c_data else None
        if mapped_c and mapped_c.get("status") in ("PENDING_REVIEW", "COMPLETED", "CANCELLED") and user.get("role") != "ADMIN":
            raise HTTPException(400, "Cannot delete clips from a campaign under review, finalized, or cancelled")

    now = datetime.now(timezone.utc).isoformat()

    supabase.table("clips").update({
        "is_deleted": True,
        "deleted_at": now,
        "ocv": 0.0,
        "points": 0.0,
    }).eq("clip_id", clip_id).execute()

    editor_id = clip_doc.get("editor_id")
    if campaign_id:
        if editor_id:
            try:
                _sync_editor_participation_snapshot(campaign_id=campaign_id, editor_id=editor_id)
            except Exception as p_err:
                logger.warning(f"Failed to update participation snapshot after clip delete: {p_err}")

        try:
            await recompute_campaign(campaign_id)
        except Exception as err:
            logger.warning(f"Failed to recompute campaign {campaign_id} after deleting clip {clip_id}: {err}")

    if editor_id:
        try:
            _recompute_editor_lifetime_points(editor_id)
        except Exception as lp_err:
            logger.warning(f"Failed to recompute lifetime_points for {editor_id} after deleting clip {clip_id}: {lp_err}")

    return {"status": "success", "message": "Clip deleted successfully", "clip_id": clip_id}

@router.get("/leaderboard/campaign/{campaign_id}")
async def leaderboard_campaign(
    campaign_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    is_admin = False
    try:
        current_user = await get_current_user(request, session_token, authorization)
        is_admin = current_user.get("role") == "ADMIN"
    except Exception:
        pass

    parts_resp = (
        supabase.table("participations")
        .select("*")
        .eq("campaign_id", campaign_id)
        .order("total_points", desc=True)
        .limit(200)
        .execute()
    )
    parts = parts_resp.data if hasattr(parts_resp, "data") else parts_resp.get("data", [])

    camp_resp = (
        supabase.table("campaigns")
        .select("*")
        .eq("campaign_id", campaign_id)
        .single()
        .execute()
    )
    camp = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
    camp_bounty = float((camp or {}).get("bounty_pool") or 0.0)
    max_cap = get_campaign_max_payout_cap(camp)

    all_clips_resp = (
        supabase.table("clips")
        .select("editor_id,points,views,ocv")
        .eq("campaign_id", campaign_id)
        .eq("is_deleted", False)
        .limit(10000)
        .execute()
    )
    all_clips = all_clips_resp.data if hasattr(all_clips_resp, "data") else all_clips_resp.get("data", [])
    total_campaign_ocv = sum(float(c.get("ocv") or 0.0) for c in all_clips)

    clips_by_editor = defaultdict(list)
    for c in all_clips:
        eid = c.get("editor_id")
        if eid:
            clips_by_editor[eid].append(c)

    editor_ids = list({p["editor_id"] for p in parts if p.get("editor_id")})
    users_map = {}
    if editor_ids:
        try:
            users_resp = (
                supabase.table("users")
                .select("user_id,name,username,avatar_url,payout_upi,socials")
                .in_("user_id", editor_ids)
                .execute()
            )
            users_map = {u["user_id"]: u for u in (users_resp.data or [])}
        except Exception as e:
            logger.warning(f"Failed to batch fetch users in leaderboard_campaign: {e}")

    out = []
    for p in parts:
        raw_editor = users_map.get(p["editor_id"])
        editor = dict(raw_editor) if raw_editor else None
        
        if editor:
            socials = editor.get("socials") or {}
            bank_details = socials.get("bank_details") or {}
            p_method = bank_details.get("payout_method") or "UPI"
            u_id = bank_details.get("upi_id") or editor.get("payout_upi")
            b_name = bank_details.get("bank_name")
            b_acc_num = bank_details.get("bank_account_number")
            b_acc_name = bank_details.get("bank_account_name")
            b_ifsc = bank_details.get("bank_ifsc")
            
            if is_admin:
                editor["bank_details"] = {
                    "payout_method": p_method,
                    "upi_id": u_id,
                    "bank_name": b_name,
                    "bank_account_number": b_acc_num,
                    "bank_account_name": b_acc_name,
                    "bank_ifsc": b_ifsc
                }
            else:
                editor.pop("payout_upi", None)
                editor.pop("socials", None)

        clips = clips_by_editor.get(p["editor_id"], [])
        best = max(clips, key=lambda x: x.get("points", 0), default=None)
        total_ocv = sum(float(c.get("ocv") or 0.0) for c in clips)
        share = (total_ocv / total_campaign_ocv) if total_campaign_ocv > 0 else 0.0
        projected_payout = calculate_editor_payout(
            editor_valid_ocv=total_ocv,
            total_campaign_ocv=total_campaign_ocv,
            campaign_bounty_pool=camp_bounty,
            max_payout_cap=max_cap,
            editor_id=p.get("editor_id")
        )

        out.append(
            {
                "editor": clean_public_user(editor) if editor else None,
                "yt_channel": p.get("yt_channel"),
                "total_points": p.get("total_points", 0.0),
                "total_ocv": round(total_ocv, 2),
                "clips_submitted": len(clips),
                "best_clip": {"points": best["points"], "views": best["views"]} if best else None,
                "reward_share_pct": round(share * 100, 2),
                "projected_payout": projected_payout,
                "projected_payout_inr": projected_payout,
                "participation_id": p.get("participation_id"),
                "payout_status": "PAID" if p.get("payout_status") == "COMPLETED" else "PENDING",
                "payout_amount": p.get("payout_amount"),
                "payment_reference": p.get("payment_reference"),
                "paid_at": p.get("paid_at")
            }
        )

    out.sort(
        key=lambda row: (
            -float(row.get("total_ocv") or 0.0),
            -float(row.get("total_points") or 0.0),
            str((row.get("editor") or {}).get("user_id") or ""),
        )
    )
    rank_counter = 1
    for entry in out:
        if float(entry.get("total_ocv") or 0.0) > 0.0:
            entry["rank"] = rank_counter
            rank_counter += 1
        else:
            entry["rank"] = None

    return out

@router.get("/leaderboard/lifetime")
async def leaderboard_lifetime(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    current_user = None
    try:
        current_user = await get_current_user(request, session_token, authorization)
    except Exception:
        pass

    users = []
    clips = []
    try:
        users_resp = (
            supabase.table("users")
            .select("*")
            .eq("role", "EDITOR")
            .limit(1000)
            .execute()
        )
        users = users_resp.data or []

        clips_resp = (
            supabase.table("clips")
            .select("editor_id,ocv")
            .eq("is_deleted", False)
            .limit(10000)
            .execute()
        )
        clips = clips_resp.data or []
    except Exception as e:
        logger.warning(f"Failed to fetch data in leaderboard_lifetime: {e}")
        return {"rankings": [], "user_ranking": None}

    editor_ocvs = {}
    for c in clips:
        eid = c.get("editor_id")
        if eid:
            editor_ocvs[eid] = editor_ocvs.get(eid, 0.0) + float(c.get("ocv") or 0.0)

    standings = []
    for u in users:
        eid = u["user_id"]
        ocv_val = editor_ocvs.get(eid, 0.0)
        standings.append({
            "editor": clean_public_user(u),
            "lifetime_points": u.get("lifetime_points", 0.0),
            "lifetime_ocv": round(ocv_val, 2),
            "total_earnings": u.get("total_earnings", 0.0),
        })

    standings.sort(key=lambda x: x["lifetime_ocv"], reverse=True)

    ranked_standings = []
    user_ranking = None
    
    rank_counter = 1
    for entry in standings:
        is_current = current_user and entry["editor"]["user_id"] == current_user["user_id"]
        
        if entry["lifetime_ocv"] > 0.0:
            entry["rank"] = rank_counter
            ranked_standings.append(entry)
            if is_current:
                user_ranking = entry
            rank_counter += 1
        elif is_current:
            entry["rank"] = None
            user_ranking = entry

    return {
        "rankings": ranked_standings[:100],
        "user_ranking": user_ranking
    }

@router.get("/leaderboard/monthly")
async def leaderboard_monthly(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    current_user = None
    try:
        current_user = await get_current_user(request, session_token, authorization)
    except Exception:
        pass

    start = datetime.now(timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    clips = []
    users = []
    try:
        clips_resp = (
            supabase.table("clips")
            .select("editor_id,points,submitted_at,ocv")
            .gte("submitted_at", start.isoformat())
            .eq("is_deleted", False)
            .execute()
        )
        clips = clips_resp.data if hasattr(clips_resp, "data") else clips_resp.get("data", [])
        
        users_resp = (
            supabase.table("users")
            .select("*")
            .eq("role", "EDITOR")
            .limit(1000)
            .execute()
        )
        users = users_resp.data or []
    except Exception as e:
        logger.warning(f"Failed to fetch data in leaderboard_monthly: {e}")
        return {"rankings": [], "user_ranking": None}

    editor_stats = {}
    for clip in clips:
        editor_id = clip.get("editor_id")
        if not editor_id:
            continue
        stats = editor_stats.setdefault(editor_id, {"points": 0.0, "clips": 0, "ocv": 0.0})
        stats["points"] += clip.get("points", 0.0)
        stats["clips"] += 1
        stats["ocv"] += float(clip.get("ocv") or 0.0)

    standings = []
    for u in users:
        eid = u["user_id"]
        stats = editor_stats.get(eid, {"points": 0.0, "clips": 0, "ocv": 0.0})
        standings.append({
            "editor": clean_public_user(u),
            "monthly_points": round(stats["points"], 2),
            "monthly_ocv": round(stats["ocv"], 2),
            "clips": stats["clips"],
        })

    standings.sort(key=lambda x: x["monthly_ocv"], reverse=True)

    ranked_standings = []
    user_ranking = None
    
    rank_counter = 1
    for entry in standings:
        is_current = current_user and entry["editor"]["user_id"] == current_user["user_id"]
        
        if entry["monthly_ocv"] > 0.0:
            entry["rank"] = rank_counter
            ranked_standings.append(entry)
            if is_current:
                user_ranking = entry
            rank_counter += 1
        elif is_current:
            entry["rank"] = None
            user_ranking = entry

    return {
        "rankings": ranked_standings[:100],
        "user_ranking": user_ranking
    }

@router.get("/dashboard")
async def dashboard(request: Request,
                    session_token: Optional[str] = Cookie(None),
                    authorization: Optional[str] = Header(None),
                    limit: int = Query(20, gt=0),
                    offset: int = Query(0, ge=0)):

    user = await get_current_user(request, session_token, authorization)
    if not user.get("role"):
        return {"needs_role": True}
    logger.debug(f"Dashboard request by user {user.get('user_id')} role {user.get('role')} limit {limit} offset {offset}")

    if user.get("role") == "EDITOR":
        try:
            parts_resp = (
                supabase.table("participations")
                .select("*")
                .eq("editor_id", user["user_id"])
                .limit(500)
                .execute()
            )
            parts = parts_resp.data or []
            clips_resp = (
                supabase.table("clips")
                .select("*")
                .eq("editor_id", user["user_id"])
                .order("submitted_at", desc=True)
                .limit(limit)
                .offset(offset)
                .execute()
            )
            clips = clips_resp.data or []
        except Exception as e:
            logger.error(f"Error fetching dashboard data for user {user.get('user_id')}: {e}")
            raise HTTPException(500, "Failed to load dashboard data")

        camp_ids = [p["campaign_id"] for p in parts if p.get("campaign_id")]
        campaigns_map = {}
        camp_total_ocv_map: Dict[str, float] = defaultdict(float)
        my_active_clips_by_camp: Dict[str, List[dict]] = defaultdict(list)
        if camp_ids:
            camps_resp = (
                supabase.table("campaigns")
                .select("*")
                .in_("campaign_id", camp_ids)
                .limit(500)
                .execute()
            )
            campaigns_map = {c["campaign_id"]: c for c in (camps_resp.data or [])}

            camp_clips_resp = (
                supabase.table("clips")
                .select("campaign_id,editor_id,ocv,is_deleted")
                .in_("campaign_id", camp_ids)
                .limit(10000)
                .execute()
            )
            for cl_row in (camp_clips_resp.data or []):
                if _clip_is_deleted(cl_row):
                    continue
                cid_row = cl_row.get("campaign_id")
                if not cid_row:
                    continue
                camp_total_ocv_map[cid_row] += float(cl_row.get("ocv") or 0.0)
                if cl_row.get("editor_id") == user["user_id"]:
                    my_active_clips_by_camp[cid_row].append(cl_row)

        all_user_clips_resp = (
            supabase.table("clips")
            .select("ocv,is_deleted")
            .eq("editor_id", user["user_id"])
            .execute()
        )
        all_user_clips = [c for c in (all_user_clips_resp.data or []) if not _clip_is_deleted(c)]
        lifetime_ocv = sum(float(c.get("ocv") or 0.0) for c in all_user_clips)
        active_recent_clips = [c for c in clips if not _clip_is_deleted(c)]

        active_campaigns = []
        pending_review_campaigns = []
        completed_campaigns = []
        pending_earnings = 0.0
        total_earnings = 0.0

        for p in parts:
            raw_c = campaigns_map.get(p.get("campaign_id"))
            if not raw_c:
                continue
            campaign = map_db_campaign(dict(raw_c))
            cid = campaign["campaign_id"]
            my_campaign_clips = my_active_clips_by_camp.get(cid, [])
            my_clips = len(my_campaign_clips)
            total_ocv = sum(float(c.get("ocv") or 0.0) for c in my_campaign_clips)
            bounty_val = float(campaign.get("bounty_pool") or 0.0)
            camp_total_ocv = camp_total_ocv_map.get(cid, 0.0)
            enrich_campaign_ocv_metrics(campaign, override_total_ocv=camp_total_ocv)
            max_cap = get_campaign_max_payout_cap(campaign)

            estimated_payout = calculate_editor_payout(
                editor_valid_ocv=total_ocv,
                total_campaign_ocv=camp_total_ocv if camp_total_ocv > 0 else total_ocv,
                campaign_bounty_pool=bounty_val,
                max_payout_cap=max_cap,
                editor_id=p.get("editor_id")
            )

            p_enriched = dict(p)
            p_enriched["total_ocv"] = round(total_ocv, 2)
            p_enriched["projected_payout"] = estimated_payout
            p_enriched["projected_payout_inr"] = estimated_payout
            p_enriched["estimated_earnings"] = estimated_payout

            payout_status = p.get("payout_status") or "PENDING"
            item = {
                "campaign": campaign,
                "participation": p_enriched,
                "my_clips": my_clips,
            }

            status = campaign.get("status")
            if status == "ACTIVE":
                active_campaigns.append(item)
                pending_earnings += estimated_payout
            elif status == "PENDING_REVIEW":
                pending_review_campaigns.append(item)
                pending_earnings += estimated_payout
            elif status == "COMPLETED":
                completed_campaigns.append(item)
                actual_payout = float(p.get("payout_amount") or 0.0)
                if payout_status == "COMPLETED":
                    total_earnings += actual_payout
                else:
                    pending_earnings += actual_payout

        ranked_vals = [
            int(p.get("rank"))
            for p in parts
            if p.get("rank") is not None and str(p.get("rank")).isdigit() and int(p.get("rank")) > 0
        ]
        tier_info = compute_tier_info(lifetime_ocv)

        return {
            "role": "EDITOR",
            "stats": {
                "paid_earnings": round(total_earnings, 2),
                "pending_earnings": round(pending_earnings, 2),
                "lifetime_ocv": round(lifetime_ocv, 2),
                "tier": tier_info["current"],
                "tier_info": tier_info,
                "campaigns_joined": len(parts),
                "current_rank": min(ranked_vals) if ranked_vals else None,
                "wallet_balance": round(user.get("wallet_balance") or 0.0, 2),
                "total_earnings": round(total_earnings, 2),
            },
            "active_campaigns": active_campaigns,
            "pending_review_campaigns": pending_review_campaigns,
            "completed_campaigns": completed_campaigns,
            "recent_clips": active_recent_clips[:8],
            "withdrawal_requests": [],
            "my_campaigns": [],
            "top_editors": []
        }

    camps_resp = (
        supabase.table("campaigns")
        .select("*")
        .eq("creator_id", user["user_id"])
        .limit(500)
        .execute()
    )
    camps = map_db_campaigns(camps_resp.data or [])
    camp_ids = [c["campaign_id"] for c in camps]
    clips = []
    if camp_ids:
        clips_resp = (
            supabase.table("clips")
            .select("*")
            .in_("campaign_id", camp_ids)
            .eq("is_deleted", False)
            .limit(5000)
            .execute()
        )
        clips = clips_resp.data or []

    total_paid_out = 0.0
    for c in camps:
        if c.get("status") == "COMPLETED":
            total_paid_out += float(c.get("bounty_pool") or 0.0)

    return {
        "role": user.get("role"),
        "stats": {
            "campaigns_posted": len(camps),
            "total_clips": len(clips),
            "total_paid_out": round(total_paid_out, 2),
            "in_escrow": round(sum(float(c.get("bounty_pool") or 0.0) for c in camps if c.get("status") == "ACTIVE"), 2),
        },
        "active_campaigns": [],
        "recent_clips": [],
        "my_campaigns": camps,
        "top_editors": []
    }

@router.get("/dashboard/creator")
async def creator_dashboard(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "CREATOR")

    camps_resp = (
        supabase.table("campaigns")
        .select("*")
        .eq("creator_id", user["user_id"])
        .limit(500)
        .execute()
    )
    raw_camps = camps_resp.data if hasattr(camps_resp, "data") else camps_resp.get("data", [])
    camps = map_db_campaigns(raw_camps)
    camp_ids = [c["campaign_id"] for c in camps]

    clips_resp = (
        supabase.table("clips")
        .select("*")
        .in_("campaign_id", camp_ids)
        .eq("is_deleted", False)
        .limit(5000)
        .execute()
    )
    clips = clips_resp.data if hasattr(clips_resp, "data") else clips_resp.get("data", [])

    total_views = sum(c.get("views", 0) for c in clips)
    total_clips = len(clips)
    editors_set = {c["editor_id"] for c in clips}
    avg_retention = (
        round(sum(c.get("retention_pct", 0) for c in clips) / len(clips), 2)
        if clips
        else 0.0
    )
    total_spend = sum(
        float(c.get("bounty_pool", 0)) for c in camps if c.get("escrow_funded")
    )

    top_clips = sorted(clips, key=lambda x: float(x.get("ocv") or 0.0), reverse=True)[:6]

    by_editor: dict[str, dict] = {}
    for cl in clips:
        agg = by_editor.setdefault(
            cl["editor_id"],
            {"views": 0, "points": 0, "ocv": 0.0, "earnings": 0.0, "clips": 0},
        )
        agg["views"] += cl.get("views", 0)
        agg["points"] += cl.get("points", 0)
        agg["ocv"] += float(cl.get("ocv") or 0.0)
        agg["clips"] += 1

    parts_resp = (
        supabase.table("participations")
        .select("*")
        .in_("campaign_id", camp_ids)
        .limit(5000)
        .execute()
    )
    parts_all = parts_resp.data if hasattr(parts_resp, "data") else parts_resp.get("data", [])
    for p in parts_all:
        eid = p.get("editor_id")
        if eid in by_editor:
            by_editor[eid]["earnings"] += float(p.get("payout_amount", 0))

    top_editors = sorted(
        by_editor.items(), key=lambda x: x[1]["ocv"], reverse=True
    )[:6]

    # Bulk fetch users for top_clips and top_editors
    top_clip_editor_ids = [cl["editor_id"] for cl in top_clips if cl.get("editor_id")]
    top_editor_ids = [eid for eid, _ in top_editors]
    all_needed_user_ids = list(set(top_clip_editor_ids + top_editor_ids))

    users_map = {}
    if all_needed_user_ids:
        try:
            users_resp = (
                supabase.table("users")
                .select("user_id,name,username,avatar_url,lifetime_points")
                .in_("user_id", all_needed_user_ids)
                .execute()
            )
            users_map = {u["user_id"]: u for u in (users_resp.data or [])}
        except Exception as e:
            logger.warning(f"Failed to batch fetch users in creator_dashboard: {e}")

    # Bulk fetch lifetime clips for top_editors
    lifetime_ocv_map = defaultdict(float)
    if top_editor_ids:
        try:
            ed_clips_resp = (
                supabase.table("clips")
                .select("editor_id,ocv")
                .in_("editor_id", top_editor_ids)
                .eq("is_deleted", False)
                .execute()
            )
            for c in (ed_clips_resp.data or []):
                lifetime_ocv_map[c["editor_id"]] += float(c.get("ocv") or 0.0)
        except Exception as e:
            logger.warning(f"Failed to batch fetch lifetime clips in creator_dashboard: {e}")

    enriched_clips = []
    for cl in top_clips:
        ed = users_map.get(cl["editor_id"])
        enriched_clips.append(
            {
                "clip_id": cl.get("clip_id"),
                "clip_url": cl.get("clip_url"),
                "platform": cl.get("platform"),
                "views": cl.get("views"),
                "retention_pct": cl.get("retention_pct"),
                "engagement_pct": cl.get("engagement_pct"),
                "points": cl.get("points"),
                "ocv": float(cl.get("ocv") or 0.0),
                "thumbnail": (cl.get("yt_meta") or {}).get("thumbnail"),
                "editor": clean_public_user(ed) if ed else None,
            }
        )

    enriched_editors = []
    for eid, agg in top_editors:
        ed = users_map.get(eid)
        lifetime_ocv = lifetime_ocv_map.get(eid, 0.0)

        enriched_editors.append(
            {
                "editor": clean_public_user(ed) if ed else None,
                "views_generated": agg["views"],
                "earnings_generated": round(agg["earnings"], 2),
                "points": round(agg["points"], 2),
                "ocv": round(agg["ocv"], 2),
                "elo": _elo(lifetime_ocv),
                "tier": _tier(lifetime_ocv),
            }
        )

    bucket = defaultdict(lambda: {"views": 0, "clips": 0, "points": 0, "ocv": 0.0})
    for cl in clips:
        ts = cl.get("submitted_at", "")
        if not ts:
            continue
        try:
            dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
            key = dt.strftime("%Y-%m")
            bucket[key]["views"] += cl.get("views", 0)
            bucket[key]["clips"] += 1
            bucket[key]["points"] += cl.get("points", 0)
            bucket[key]["ocv"] += float(cl.get("ocv") or 0.0)
        except Exception:
            pass
    timeline = [{ "month": k, **v } for k, v in sorted(bucket.items())][-6:]

    type_dist = defaultdict(int)
    for c in camps:
        type_dist[c.get("content_type", "OTHER")] += 1
    content_type_distribution = [
        {"name": k, "value": v} for k, v in type_dist.items()
    ]

    return {
        "stats": {
            "total_views": total_views,
            "total_clips": total_clips,
            "total_editors": len(editors_set),
            "avg_retention": avg_retention,
            "total_spend": round(total_spend, 2),
        },
        "top_clips": enriched_clips,
        "top_editors": enriched_editors,
        "timeline": timeline,
        "content_type_distribution": content_type_distribution,
    }

@router.get("/talent")
async def talent(
    niche: Optional[str] = None,
    tier: Optional[str] = None,
    min_lifetime_views: int = 0,
    min_retention: float = 0.0,
    sort_by: str = "elo_desc"
):
    users = []
    try:
        users_resp = (
            supabase.table("users")
            .select("*")
            .eq("role", "EDITOR")
            .limit(500)
            .execute()
        )
        users = users_resp.data if hasattr(users_resp, "data") else users_resp.get("data", [])
    except Exception as e:
        logger.warning(f"Failed to fetch users in talent: {e}")
        return []

    if not users:
        return []

    # Bulk fetch clips and participations for all editors
    try:
        all_clips_resp = (
            supabase.table("clips")
            .select("editor_id,views,retention_pct,ocv,is_deleted")
            .limit(10000)
            .execute()
        )
        all_clips = [cl for cl in (all_clips_resp.data or []) if not _clip_is_deleted(cl)]
    except Exception as e:
        logger.warning(f"Failed to bulk fetch clips in talent: {e}")
        all_clips = []

    clips_by_user = defaultdict(list)
    for c in all_clips:
        eid = c.get("editor_id")
        if eid:
            clips_by_user[eid].append(c)

    try:
        all_parts_resp = (
            supabase.table("participations")
            .select("editor_id")
            .limit(10000)
            .execute()
        )
        all_parts = all_parts_resp.data or []
    except Exception as e:
        logger.warning(f"Failed to bulk fetch participations in talent: {e}")
        all_parts = []

    parts_count_by_user = Counter(p.get("editor_id") for p in all_parts if p.get("editor_id"))

    out = []
    for u in users:
        uid = u["user_id"]
        clips = clips_by_user.get(uid, [])

        lifetime_views = sum(c.get("views", 0) for c in clips)
        lifetime_ocv = round(sum(float(c.get("ocv") or 0.0) for c in clips), 2)
        avg_ret = (
            round(sum(c.get("retention_pct", 0) for c in clips) / len(clips), 2)
            if clips
            else 0.0
        )
        camps_completed = parts_count_by_user.get(uid, 0)

        lp = float(u.get("lifetime_points", 0))
        t = _tier(lifetime_ocv)
        elo_score = _elo(lifetime_ocv)

        if tier and t != tier:
            continue
        if niche:
            nq = niche.strip().lower()
            bio_lower = (u.get("bio", "") or "").lower()
            socials_obj = u.get("socials") if isinstance(u.get("socials"), dict) else {}
            raw_niches = socials_obj.get("niches") if isinstance(socials_obj.get("niches"), list) else []
            niches_match = any(nq in str(n).lower() for n in raw_niches)
            if nq not in bio_lower and not niches_match:
                continue
        if lifetime_views < min_lifetime_views:
            continue
        if avg_ret < min_retention:
            continue

        out.append(
            {
                "user_id": uid,
                "name": u.get("display_name") or u.get("name"),
                "username": u.get("username"),
                "avatar_url": u.get("avatar_url"),
                "bio": u.get("bio", ""),
                "lifetime_points": lp,
                "lifetime_ocv": lifetime_ocv,
                "elo": elo_score,
                "tier": t,
                "lifetime_views": lifetime_views,
                "lifetime_earnings": float(u.get("total_earnings", 0)),
                "avg_retention": avg_ret,
                "campaigns_completed": camps_completed,
            }
        )

    if sort_by == "elo_desc":
        out.sort(key=lambda x: x["elo"], reverse=True)
    elif sort_by == "views_desc":
        out.sort(key=lambda x: x["lifetime_views"], reverse=True)
    elif sort_by == "retention_desc":
        out.sort(key=lambda x: x["avg_retention"], reverse=True)

    return out

@router.get("/resources")
async def resources():
    return [
        {"title": "Viral Hook Formulas", "type": "GUIDE", "url": "https://example.com/hooks", "description": "10 hook frameworks that reliably hit 100K+ views."},
        {"title": "CapCut Pro Template Pack", "type": "ASSETS", "url": "https://example.com/capcut", "description": "Transitions, lower thirds, and caption presets."},
        {"title": "Retention Editing Masterclass", "type": "VIDEO", "url": "https://example.com/masterclass", "description": "Pacing, sound design, and visual resets."},
    ]

_UPLOAD_ALLOWED_TYPES = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "webp": "image/webp",
    "gif": "image/gif",
}
_UPLOAD_MAX_BYTES = 8 * 1024 * 1024


@router.post("/upload")
async def upload_file(
    request: Request,
    file: UploadFile = File(...),
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    # Uploads are used for avatars / thumbnails only. Accept images only, and derive the stored
    # content type from the extension (never from the client) so a file can never be served back
    # as HTML/SVG/script from the API origin.
    ext = (file.filename or "").rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
    safe_type = _UPLOAD_ALLOWED_TYPES.get(ext)
    if not safe_type:
        raise HTTPException(400, "Only PNG, JPG, WEBP or GIF images can be uploaded.")
    data = await file.read(_UPLOAD_MAX_BYTES + 1)
    if len(data) > _UPLOAD_MAX_BYTES:
        raise HTTPException(400, "File too large (max 8MB)")
    path = f"{APP_NAME}/uploads/{user['user_id']}/{uuid.uuid4().hex}.{ext}"
    result = await put_object(path, data, safe_type)
    supabase.table("files").insert(
        {
            "file_id": new_id("file"),
            "owner_id": user["user_id"],
            "storage_path": result["path"],
            "original_filename": file.filename,
            "content_type": safe_type,
            "size": result["size"],
            "is_deleted": False,
            "created_at": now_iso(),
        }
    ).execute()
    return {"path": result["path"], "size": result["size"]}

@router.get("/files/{path:path}")
async def serve_file(path: str):
    if ".." in path.split("/") or path.startswith("/") or "\\" in path:
        raise HTTPException(400, "Invalid file path")
    data, ct = await get_object(path)
    # Never trust the stored content type: only known image types are rendered inline.
    media_type = ct.split(";")[0].strip().lower() if ct else ""
    if media_type not in set(_UPLOAD_ALLOWED_TYPES.values()):
        media_type = "application/octet-stream"
    headers = {
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
    }
    if media_type == "application/octet-stream":
        headers["Content-Disposition"] = "attachment"
    return Response(content=data, media_type=media_type, headers=headers)

_MANUAL_SYNC_MIN_AGE_HOURS = 5.0 / 60.0  # a manual refresh never re-queries a clip synced < 5 min ago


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


async def sync_clips_internal(campaign_id: Optional[str] = None, manual: bool = False) -> dict:
    """Single authoritative metric-sync worker (used by the scheduler, the admin/internal endpoint and
    the per-campaign refresh button).

    Safety rules:
      * Metrics only ever come from the YouTube Data API. A missing key, quota/rate-limit error,
        timeout or malformed response skips the affected clips and leaves stored metrics untouched.
      * A clip is only soft-deleted when YouTube answered successfully and positively reports the
        video as missing or non-public.
      * A statistic YouTube does not return (e.g. hidden likes) keeps its stored value; it is not zeroed.
      * Updates are absolute values, so concurrent/duplicate runs converge to the same state.
      * One clip failing never aborts the run; aggregates are recomputed for whatever did update.
    """
    api_key = _get_youtube_api_key()
    if not api_key or api_key.startswith("AIzaSyMOCK"):
        logger.error("Metric sync skipped: YOUTUBE_API_KEY is not configured.")
        return {
            "status": "skipped",
            "synced_clips_count": 0,
            "message": "YouTube API is not configured. Existing metrics were not changed.",
        }

    camps_query = supabase.table("campaigns").select("campaign_id,bounty_pool,ocv_target,target_ocv").eq("status", "ACTIVE")
    if campaign_id:
        camps_query = camps_query.eq("campaign_id", campaign_id)
    act_camps = camps_query.execute().data or []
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
        supabase.table("clips")
        .select("*")
        .in_("campaign_id", camp_ids)
        .limit(10000)
        .execute()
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

    for i in range(0, len(stale_clips), 50):
        batch = stale_clips[i:i + 50]
        by_video: Dict[str, List[dict]] = defaultdict(list)
        for c_doc in batch:
            vid = c_doc.get("video_id") or extract_shorts_video_id(c_doc.get("clip_url") or "")
            if vid:
                by_video[vid].append(c_doc)
            else:
                # No resolvable video id: cannot be verified, so it is left untouched (never silently deleted).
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
            # A "successful" answer that omits every video in a multi-video batch is more likely an API
            # anomaly than fifty simultaneous deletions. Do not destroy data on it.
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
                        supabase.table("clips").update({
                            "last_synced_at": now.isoformat(),
                            "is_deleted": True,
                            "deleted_at": now.isoformat(),
                            "ocv": 0.0,
                            "points": 0.0,
                        }).eq("clip_id", c_id_key).execute()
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
                        supabase.table("clips").update(upd_data).eq("clip_id", c_id_key).execute()
                        camp_clip_ocvs[camp_key][c_id_key] = ocv_val

                    synced_clip_ids.append(c_doc["clip_id"])
                    affected_campaigns.add(c_doc["campaign_id"])
                    affected_editors.add(c_doc["editor_id"])
                except Exception as upd_err:
                    failed_clips += 1
                    logger.warning(f"Metric sync update failed for clip {c_doc.get('clip_id')}: {type(upd_err).__name__}")

    for c_id in affected_campaigns:
        try:
            await recompute_campaign(c_id)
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
            user = await get_current_user(request, cookie_token, authorization)
            await require_role(user, "ADMIN")
            is_authorized = True
        except Exception:
            pass

    if not is_authorized:
        raise HTTPException(401, "Not authorized to trigger internal sync")

    return await sync_clips_internal()

