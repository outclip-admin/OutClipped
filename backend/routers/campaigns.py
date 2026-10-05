# backend/routers/campaigns.py
import os
import re
import math
import uuid
import logging
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Dict, Tuple
from collections import defaultdict, Counter

import httpx
from fastapi import APIRouter, Request, Response, HTTPException, Cookie, Header, Body, File, UploadFile, Query
from pydantic import BaseModel

from deps import (
    supabase, logger, get_current_user, require_role, clean_doc, new_id, now_iso,
    clean_public_user, map_db_campaign, map_db_campaigns, campaign_ocv_value,
    calc_points, calculate_ocv, enrich_campaign_ocv_metrics, add_notification,
    fetch_youtube_channel, fetch_youtube_stats, fetch_youtube_stats_batch, yt_video_id,
    put_object, get_object, CreateCampaignIn, SubmitClipIn, JoinCampaignIn, IS_DEV,
    YOUTUBE_API_KEY, APP_NAME
)
from ocv_calculator import calculate_ocv_metrics

router = APIRouter(prefix="/api", tags=["campaigns"])

def _tier(ocv: float) -> str:
    if ocv >= 50.0: return "DIAMOND"
    if ocv >= 20.0: return "PLATINUM"
    if ocv >= 10.0: return "GOLD"
    if ocv >= 5.0:  return "SILVER"
    if ocv >= 1.0:  return "BRONZE"
    return "ROOKIE"

def _elo(ocv: float) -> int:
    return int(1000 + min(ocv, 50.0) * 60)

class SubmitShortIn(BaseModel):
    short_url: str

def extract_shorts_video_id(url: str) -> Optional[str]:
    return yt_video_id(url)

def is_same_clip_match(c: dict, video_id: Optional[str], clip_url: str) -> bool:
    if clip_url and c.get("clip_url") == clip_url:
        return True
    c_vid = c.get("video_id") or (extract_shorts_video_id(c.get("clip_url")) if c.get("clip_url") else None)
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

    camp_resp = supabase.table("campaigns").select("status, bounty_pool, creator_id, title").eq("campaign_id", campaign_id).single().execute()
    camp_data = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
    if camp_data and camp_data.get("status") == "ACTIVE":
        bounty = float(camp_data.get("bounty_pool") or 0.0)
        target_ocv_val = float(
            camp_data.get("ocv_target") or 
            camp_data.get("target_ocv") or 
            (bounty * 10.0 if bounty > 0 else 1000000.0)
        )
        if target_ocv_val > 0 and total_ocv >= target_ocv_val:
            try:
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
            except Exception as e:
                if "23514" in str(e) or "constraint" in str(e):
                    supabase.table("campaigns").update({
                        "status": "DRAFT",
                        "escrow_order_id": "PENDING_REVIEW"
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
                else:
                    raise

    part_resp = supabase.table("participations").select("editor_id").eq("campaign_id", campaign_id).execute()
    all_parts = part_resp.data if hasattr(part_resp, "data") else (part_resp.get("data") or [])
    all_editor_ids = {p["editor_id"] for p in all_parts if p.get("editor_id")} | set(editor_ocv.keys())

    sorted_parts = sorted(editor_ocv.items(), key=lambda x: x[1], reverse=True)
    rank_map = {eid: r for r, (eid, _) in enumerate(sorted_parts, start=1)}

    for eid in all_editor_ids:
        ed_ocv = editor_ocv.get(eid, 0.0)
        pts = editor_points.get(eid, 0.0)
        rank = rank_map.get(eid)
        share_pct = (ed_ocv / total_ocv * 100) if total_ocv > 0 else 0.0
        payout_inr = round(ed_ocv, 2)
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
    net_pool = bounty_pool_val
    target_ocv_val = bounty_pool_val * 10.0
    ocv_val = campaign_ocv_value(bounty_pool_val, target_ocv_val)
    payouts = []

    for editor_id, ocv in editor_ocv.items():
        amount = round(min(ocv * ocv_val, net_pool), 2)
        supabase.table("participations").update({
            "payout_amount": amount,
            "payout_status": "PENDING",
        }).eq("campaign_id", campaign_id).eq("editor_id", editor_id).execute()
        
        user = supabase.table("users").select("wallet_balance,total_earnings").eq("user_id", editor_id).single().execute().data
        new_balance = round(float(user.get("wallet_balance") or 0) + amount, 2)
        new_total = round(float(user.get("total_earnings") or 0) + amount, 2)
        supabase.table("users").update({"wallet_balance": new_balance, "total_earnings": new_total}).eq("user_id", editor_id).execute()
        add_notification(
            user_id=editor_id,
            n_type="WALLET_CREDITED",
            title="Wallet Credited",
            description=f"Your wallet has been credited with ₹{amount:.2f} for campaign '{campaign.get('title')}'!",
            related_entity={"type": "wallet"}
        )
        payouts.append({
            "editor_id": editor_id,
            "editor_ocv": round(ocv, 2),
            "amount": amount,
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
    query = supabase.table("campaigns").select("*")

    if status:
        if status in ("DRAFT", "PENDING_APPROVAL", "REJECTED", "CANCELLED"):
            user_role = None
            try:
                user = await get_current_user(request, session_token, authorization)
                user_role = user.get("role")
            except Exception:
                pass
            if user_role not in ("ADMIN", "CREATOR"):
                raise HTTPException(403, "Access denied")
        if status in ("PENDING_APPROVAL", "REJECTED", "CANCELLED"):
            query = query.eq("status", "DRAFT").eq("escrow_order_id", status)
        else:
            query = query.eq("status", status)

    if content_type:
        query = query.eq("content_type", content_type)

    if mine:
        user = await get_current_user(request, session_token, authorization)
        query = query.eq("creator_id", user["user_id"])

    enrolled_campaign_ids: Optional[list] = None
    if enrolled:
        user = await get_current_user(request, session_token, authorization)
        parts_resp = (
            supabase.table("participations")
            .select("campaign_id")
            .eq("editor_id", user["user_id"])
            .execute()
        )
        enrolled_campaign_ids = [
            p["campaign_id"] for p in (parts_resp.data or [])
        ]
        if enrolled_campaign_ids:
            query = query.in_("campaign_id", enrolled_campaign_ids)
        else:
            return []

    if sort_by == "bounty_desc":
        query = query.order("bounty_pool", desc=True)
    elif sort_by == "ending_soon":
        query = query.order("end_date")
    elif sort_by == "newest":
        query = query.order("created_at", desc=True)

    result = query.execute()
    docs = result.data or []
    docs = map_db_campaigns(docs)
    if status == "DRAFT":
        docs = [d for d in docs if d.get("status") == "DRAFT"]

    caller_id = None
    caller_role = None
    try:
        user = await get_current_user(request, session_token, authorization)
        caller_id = user.get("user_id")
        caller_role = user.get("role")
    except Exception:
        pass

    filtered_docs = []
    for d in docs:
        d_status = d.get("status")
        d_creator_id = d.get("creator_id")
        if d_status in ("DRAFT", "PENDING_APPROVAL", "REJECTED"):
            if caller_role == "ADMIN" or (caller_role == "CREATOR" and caller_id == d_creator_id):
                filtered_docs.append(d)
        else:
            if caller_role == "EDITOR" or not caller_role:
                if d_status in ("ACTIVE", "PENDING_REVIEW", "SETTLING", "COMPLETED", "CANCELLED", "AWAITING_FUNDING") or (enrolled and d.get("campaign_id") in (enrolled_campaign_ids or [])):
                    filtered_docs.append(d)
            else:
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
                .select("user_id,name,avatar_url,username")
                .in_("user_id", creator_ids)
                .execute()
            )
            creators_map = {u["user_id"]: u for u in (creators_resp.data or [])}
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
    if camp_ids:
        try:
            clips_resp = (
                supabase.table("clips")
                .select("campaign_id,ocv,is_deleted")
                .in_("campaign_id", camp_ids)
                .eq("is_deleted", False)
                .execute()
            )
            for c in (clips_resp.data or []):
                campaign_ocv_map[c["campaign_id"]] += float(c.get("ocv") or 0.0)
        except Exception as e:
            logger.warning(f"Failed to batch fetch clips in list_campaigns: {e}")

    for d in docs:
        d["creator"] = creators_map.get(d.get("creator_id"))
        d["participant_count"] = part_counts.get(d["campaign_id"], 0)
        enrich_campaign_ocv_metrics(d, override_total_ocv=campaign_ocv_map.get(d["campaign_id"], 0.0))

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

    status = campaign.get("status", "DRAFT")
    if status in ("DRAFT", "PENDING_APPROVAL", "REJECTED"):
        if caller_role != "ADMIN" and (caller_role != "CREATOR" or caller_id != campaign.get("creator_id")):
            raise HTTPException(403, "Access denied")
    else:
        if caller_role == "EDITOR" or not caller_role:
            if status not in ("ACTIVE", "PENDING_REVIEW", "SETTLING", "COMPLETED", "CANCELLED", "AWAITING_FUNDING"):
                raise HTTPException(403, "Access denied")

    creator_resp = (
        supabase.table("users")
        .select("user_id,name,avatar_url,username")
        .eq("user_id", campaign["creator_id"])
        .limit(1)
        .execute()
    )
    campaign["creator"] = creator_resp.data[0] if creator_resp.data else None
    participants = (
        supabase.table("participations")
        .select("participation_id")
        .eq("campaign_id", campaign["campaign_id"])
        .execute()
    )
    campaign["participant_count"] = len(participants.data or [])

    enrich_campaign_ocv_metrics(campaign)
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
        raise HTTPException(status_code=500, detail=str(e))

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
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/campaigns/{campaign_id}/create-payment-order")
async def create_campaign_payment_order(
    campaign_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "CREATOR")
    
    camp_resp = (
        supabase.table("campaigns")
        .select("*")
        .eq("campaign_id", campaign_id)
        .single()
        .execute()
    )
    campaign = camp_resp.data if hasattr(camp_resp, "data") else (camp_resp.get("data") if isinstance(camp_resp, dict) else None)
    if not campaign:
        raise HTTPException(404, "Campaign not found")
    if campaign.get("creator_id") != user.get("user_id"):
        raise HTTPException(403, "Not authorized to check out this campaign")
    if campaign.get("status") != "DRAFT":
        raise HTTPException(400, "Only draft campaigns can be checked out")
        
    bounty = float(campaign.get("bounty_pool") or 0.0)
    fee_amt = round(bounty * 0.15, 2)
    total_payable = bounty + fee_amt
    amount_paise = int(total_payable * 100)
    
    key_id = os.environ.get("RAZORPAY_KEY_ID")
    key_secret = os.environ.get("RAZORPAY_KEY_SECRET")
    
    if not key_id or not key_secret or key_id == "placeholder_key" or key_secret == "placeholder_secret":
        mock_order_id = f"order_mock_{uuid.uuid4().hex[:12]}"
        return {
            "razorpay_order_id": mock_order_id,
            "razorpay_key_id": key_id or "rzp_test_mockkey",
            "amount": amount_paise,
            "currency": "INR",
            "mock": True
        }
        
    try:
        import requests
        resp = requests.post(
            "https://api.razorpay.com/v1/orders",
            auth=(key_id, key_secret),
            json={
                "amount": amount_paise,
                "currency": "INR",
                "receipt": f"receipt_{campaign_id}"
            },
            timeout=15
        )
        resp.raise_for_status()
        order_data = resp.json()
        return {
            "razorpay_order_id": order_data["id"],
            "razorpay_key_id": key_id,
            "amount": amount_paise,
            "currency": "INR",
            "mock": False
        }
    except Exception as e:
        logger.error(f"RAZORPAY ORDER CREATION ERROR: {e}")
        raise HTTPException(500, f"Failed to create payment order: {str(e)}")

class CampaignPaymentVerifyIn(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str

PROCESSED_PAYMENTS: set[str] = set()

@router.post("/campaigns/{campaign_id}/verify-payment")
async def verify_campaign_payment(
    campaign_id: str,
    payload: CampaignPaymentVerifyIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "CREATOR")
    
    camp_resp = (
        supabase.table("campaigns")
        .select("*")
        .eq("campaign_id", campaign_id)
        .single()
        .execute()
    )
    campaign = camp_resp.data if hasattr(camp_resp, "data") else (camp_resp.get("data") if isinstance(camp_resp, dict) else None)
    if not campaign:
        raise HTTPException(404, "Campaign not found")
    campaign = map_db_campaign(campaign)
    if campaign.get("creator_id") != user.get("user_id"):
        raise HTTPException(403, "Not authorized")
        
    if payload.razorpay_payment_id:
        if payload.razorpay_payment_id in PROCESSED_PAYMENTS:
            return {"ok": True, "campaign_id": campaign_id, "status": "ACTIVE", "message": "Payment already verified (idempotent memory)"}
        try:
            ex_pay = supabase.table("payments").select("*").eq("razorpay_payment_id", payload.razorpay_payment_id).execute()
            ex_data = ex_pay.data if hasattr(ex_pay, "data") else (ex_pay.get("data", []) if isinstance(ex_pay, dict) else [])
            if ex_data:
                PROCESSED_PAYMENTS.add(payload.razorpay_payment_id)
                return {"ok": True, "campaign_id": campaign_id, "status": "ACTIVE", "message": "Payment already verified (idempotent)"}
        except Exception as ex_err:
            logger.warning(f"Error querying existing payments: {ex_err}")

    if campaign.get("status") == "ACTIVE":
        return {"ok": True, "campaign_id": campaign_id, "status": "ACTIVE", "message": "Campaign is already active"}
        
    if campaign.get("status") != "DRAFT":
        raise HTTPException(400, "Campaign already published or active")
        
    key_id = os.environ.get("RAZORPAY_KEY_ID")
    key_secret = os.environ.get("RAZORPAY_KEY_SECRET")
    
    is_mock = payload.razorpay_order_id.startswith("order_mock_") or not key_secret or key_secret == "placeholder_secret"
    
    if not is_mock:
        import hmac
        import hashlib
        msg = f"{payload.razorpay_order_id}|{payload.razorpay_payment_id}"
        generated = hmac.new(
            key=key_secret.encode(),
            msg=msg.encode(),
            digestmod=hashlib.sha256
        ).hexdigest()
        
        if generated != payload.razorpay_signature:
            raise HTTPException(400, "Invalid signature verification failed")
            
    bounty = float(campaign.get("bounty_pool") or 0.0)
    fee_pct = 15.0
    fee_amt = round(bounty * (fee_pct / 100.0), 2)
    
    try:
        start_dt = datetime.fromisoformat(campaign["start_date"].replace("Z", "+00:00"))
        end_dt = datetime.fromisoformat(campaign["end_date"].replace("Z", "+00:00"))
        duration = end_dt - start_dt
    except Exception:
        duration = timedelta(days=14)
        
    now = datetime.now(timezone.utc)
    new_end = now + duration
    
    upd = {
        "status": "ACTIVE",
        "escrow_funded": True,
        "escrow_order_id": payload.razorpay_order_id,
        "platform_fee_percent": fee_pct,
        "platform_fee_amount": fee_amt,
        "net_pool": bounty,
        "start_date": now.isoformat(),
        "end_date": new_end.isoformat(),
        "published_at": now.isoformat()
    }
    
    try:
        supabase.table("campaigns").update(upd).eq("campaign_id", campaign_id).execute()
    except Exception as upd_err:
        err_str = str(upd_err)
        if "column" in err_str or "PGRST204" in err_str or "PGRST205" in err_str or "schema cache" in err_str:
            fallback_upd = {
                "status": "ACTIVE",
                "escrow_funded": True,
                "escrow_order_id": payload.razorpay_order_id,
                "start_date": now.isoformat(),
                "end_date": new_end.isoformat()
            }
            supabase.table("campaigns").update(fallback_upd).eq("campaign_id", campaign_id).execute()
        else:
            raise
    
    pay_rec = {
        "payment_id": f"pay_{uuid.uuid4().hex}",
        "campaign_id": campaign_id,
        "creator_id": user["user_id"],
        "razorpay_order_id": payload.razorpay_order_id,
        "razorpay_payment_id": payload.razorpay_payment_id,
        "payment_status": "Paid",
        "campaign_amount": bounty,
        "platform_fee": fee_amt,
        "total_paid": round(bounty + fee_amt, 2),
        "currency": "INR",
        "created_at": now_iso(),
        "verified_at": now_iso()
    }
    try:
        supabase.table("payments").insert(pay_rec).execute()
        if payload.razorpay_payment_id:
            PROCESSED_PAYMENTS.add(payload.razorpay_payment_id)
    except Exception as e:
        if "unique" in str(e) or "23505" in str(e):
            if payload.razorpay_payment_id:
                PROCESSED_PAYMENTS.add(payload.razorpay_payment_id)
            return {"ok": True, "campaign_id": campaign_id, "status": "ACTIVE", "message": "Payment already verified (idempotent duplicate)"}
        logger.warning(f"Could not insert payment record: {e}")
        if payload.razorpay_payment_id:
            PROCESSED_PAYMENTS.add(payload.razorpay_payment_id)
        
    return {"ok": True, "campaign_id": campaign_id, "status": "ACTIVE"}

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
        "status": "DRAFT",
        "escrow_order_id": "CANCELLED",
        "escrow_funded": False
    }).eq("campaign_id", campaign_id).execute()
    
    return {"campaign_id": campaign_id, "status": "CANCELLED"}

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

    channel = await fetch_youtube_channel(payload.youtube_channel)
    if not channel:
        raise HTTPException(
            400,
            "Could not resolve YouTube channel. Paste full channel URL or @handle.",
        )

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
    supabase.table("participations").insert(doc).execute()
    return clean_doc(doc)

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
        participation = parts[0]

        # 1. Enforce Channel Ownership Validation
        user_verified_ids = set()
        try:
            sa_resp = supabase.table("social_accounts").select("*").eq("user_id", user["user_id"]).execute()
            sa_records = sa_resp.data if hasattr(sa_resp, "data") else (sa_resp.get("data") or [])
            for sa in sa_records:
                if str(sa.get("platform", "")).lower() in ("youtube", "yt") and sa.get("verified", True) is not False:
                    acc_id = sa.get("account_id") or sa.get("channel_id")
                    if acc_id:
                        user_verified_ids.add(acc_id)
        except Exception as sa_err:
            logger.warning(f"Error querying social_accounts: {sa_err}")

        # Fallback/merge with user's verified_yt_channels array
        verified_channels = user.get("verified_yt_channels") or []
        for ch in verified_channels:
            ch_id = ch.get("channel_id") or ch.get("id") or ch.get("account_id")
            if ch_id:
                user_verified_ids.add(ch_id)

        if not user_verified_ids:
            logger.warning(f"submit_short - User {user['user_id']} has no verified YouTube channel.")
            raise HTTPException(
                status_code=403,
                detail="You must verify your YouTube channel before submitting Shorts."
            )

        # 2. Extract Video Channel ID via YouTube Data API v3
        video_id = extract_shorts_video_id(payload.short_url)
        if not video_id:
            raise HTTPException(400, "Invalid YouTube Shorts URL. Expected format: https://youtube.com/shorts/VIDEO_ID")

        if not YOUTUBE_API_KEY:
            raise HTTPException(500, "YouTube API key not configured.")

        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                yt_resp = await client.get(
                    "https://www.googleapis.com/youtube/v3/videos",
                    params={"id": video_id, "part": "snippet,statistics", "key": YOUTUBE_API_KEY}
                )
                yt_resp.raise_for_status()
                yt_items = yt_resp.json().get("items", [])
        except HTTPException as http_exc:
            raise http_exc
        except Exception as e:
            logger.warning(f"YouTube API call failed: {e}")
            raise HTTPException(502, "Failed to verify video with YouTube.")

        if not yt_items:
            raise HTTPException(400, "Video not found on YouTube. Check the URL.")

        item_0 = yt_items[0]
        snippet = item_0.get("snippet", {})
        stats = item_0.get("statistics", {})

        video_channel_id = snippet.get("channelId")
        video_title = snippet.get("title", "")

        # 3. Strict ID Match Guardrail
        if not video_channel_id or video_channel_id not in user_verified_ids:
            logger.warning(
                f"submit_short - Channel verification failed. Video Owner: '{video_channel_id}' "
                f"(Title: '{snippet.get('channelTitle')}'), User Verified Channel IDs: {list(user_verified_ids)}"
            )
            raise HTTPException(
                status_code=400,
                detail="This Short belongs to a channel that is not verified on your profile."
            )

        # Query Existing Clips (Both Active and Soft-Deleted)
        dup_resp = (
            supabase.table("clips")
            .select("*")
            .eq("campaign_id", campaign_id)
            .execute()
        )
        clips_in_camp = dup_resp.data if hasattr(dup_resp, "data") else (dup_resp.get("data") or [])
        
        # Filter active and deleted clips using is_same_clip_match
        active_dups = [
            c for c in clips_in_camp
            if c.get("is_deleted") is not True and str(c.get("is_deleted")).lower() != "true"
            and is_same_clip_match(c, video_id, payload.short_url)
        ]
        if active_dups:
            raise HTTPException(400, "This Short has already been submitted.")

        deleted_clips = [
            c for c in clips_in_camp
            if (c.get("is_deleted") is True or str(c.get("is_deleted")).lower() == "true")
            and is_same_clip_match(c, video_id, payload.short_url)
        ]

        # 4. OCV Budget Capping Logic
        view_count = int(stats.get("viewCount", 0))
        like_count = int(stats.get("likeCount", 0))
        comment_count = int(stats.get("commentCount", 0))

        ocv_metrics = calculate_ocv_metrics(views=view_count, likes=like_count, comments=comment_count)
        raw_ocv = float(ocv_metrics["total_ocv"])

        bounty = float(camp.get("bounty_pool") or 0.0)
        target_ocv = float(
            camp.get("ocv_target") or 
            camp.get("target_ocv") or 
            (bounty * 10.0 if bounty > 0 else 1000000.0)
        )

        existing_clips = [c for c in clips_in_camp if c.get("is_deleted") is not True and str(c.get("is_deleted")).lower() != "true"]
        current_campaign_ocv = sum(float(c.get("ocv") or 0.0) for c in existing_clips)

        remaining_ocv_pool = max(0.0, target_ocv - current_campaign_ocv)
        capped_earned_ocv = min(raw_ocv, remaining_ocv_pool)
        capped_projected_payout_inr = capped_earned_ocv

        if capped_earned_ocv < raw_ocv:
            logger.info(
                f"OCV capped at campaign limit. Campaign {campaign_id}: "
                f"raw_ocv={raw_ocv}, capped_earned_ocv={capped_earned_ocv}, "
                f"remaining_ocv_pool={remaining_ocv_pool}, target_ocv={target_ocv}"
            )

        # STEP 3: SYNC PARTICIPATIONS TABLE
        try:
            supabase.table("participations").update({
                "views": ocv_metrics["views"],
                "likes": ocv_metrics["likes"],
                "comments": ocv_metrics["comments"],
                "engagement_rate": ocv_metrics["engagement_rate"],
                "engagement_multiplier": ocv_metrics["engagement_multiplier"],
                "ocv_earned": capped_earned_ocv,
                "projected_payout_inr": capped_projected_payout_inr,
                "clip_url": payload.short_url,
                "last_synced_at": now_iso(),
            }).eq("campaign_id", campaign_id).eq("editor_id", user["user_id"]).execute()
        except Exception as e:
            logger.warning(f"Failed to update participation metrics: {e}")

        # STEP 2: RESUBMISSION LOGIC (UPSERT / SOFT-DELETE RECOVERY)
        if deleted_clips:
            target_clip = deleted_clips[0]
            existing_clip_id = target_clip.get("clip_id") or target_clip.get("id")
            update_doc = {
                "campaign_id": campaign_id,
                "editor_id": user["user_id"],
                "video_id": video_id,
                "clip_url": payload.short_url,
                "channel_id": video_channel_id,
                "title": video_title,
                "platform": "YOUTUBE_SHORTS",
                "views": int(ocv_metrics["views"]),
                "likes": int(ocv_metrics["likes"]),
                "comments": int(ocv_metrics["comments"]),
                "engagement_pct": float(ocv_metrics["engagement_rate"]),
                "ocv": float(capped_earned_ocv),
                "points": float(capped_earned_ocv),
                "status": "APPROVED",
                "is_deleted": False,
                "deleted_at": None,
                "submitted_at": now_iso(),
            }
            if "clip_id" in target_clip:
                supabase.table("clips").update(update_doc).eq("clip_id", existing_clip_id).execute()
            else:
                supabase.table("clips").update(update_doc).eq("id", existing_clip_id).execute()
            doc = {"clip_id": existing_clip_id, **update_doc}
        else:
            doc = {
                "clip_id": new_id("clip"),
                "campaign_id": campaign_id,
                "editor_id": user["user_id"],
                "video_id": video_id,
                "clip_url": payload.short_url,
                "channel_id": video_channel_id,
                "title": video_title,
                "platform": "YOUTUBE_SHORTS",
                "views": int(ocv_metrics["views"]),
                "likes": int(ocv_metrics["likes"]),
                "comments": int(ocv_metrics["comments"]),
                "engagement_pct": float(ocv_metrics["engagement_rate"]),
                "ocv": float(capped_earned_ocv),
                "points": float(capped_earned_ocv),
                "status": "APPROVED",
                "is_deleted": False,
                "deleted_at": None,
                "submitted_at": now_iso(),
            }
            supabase.table("clips").insert(doc).execute()

        await recompute_campaign(campaign_id)
        return clean_doc(doc)

    except HTTPException as http_exc:
        raise http_exc
    except Exception as e:
        import traceback
        print("=== CRITICAL SUBMIT-SHORT ERROR ===")
        traceback.print_exc()
        print("===================================")
        logger.error(f"Unhandled error in submit_short: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Submission failed: {str(e)}")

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

    from jobs.sync_metrics import sync_all_active_participations
    res = await sync_all_active_participations(campaign_id=campaign_id)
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
        if c["status"] != "ACTIVE" or not c.get("escrow_funded"):
            raise HTTPException(400, "Campaign not accepting clips")

        part_resp = (
            supabase.table("participations")
            .select("*")
            .eq("campaign_id", payload.campaign_id)
            .eq("editor_id", user["user_id"])
            .maybe_single()
            .execute()
        )
        part = part_resp.data if hasattr(part_resp, "data") else part_resp.get("data")
        if not part:
            raise HTTPException(400, "Join the campaign first")

        now = datetime.now(timezone.utc)
        start_of_today = now.replace(hour=0, minute=0, second=0, microsecond=0)
        today_clips_resp = (
            supabase.table("clips")
            .select("clip_id")
            .eq("editor_id", user["user_id"])
            .gte("submitted_at", start_of_today.isoformat())
            .execute()
        )
        today_count = len(today_clips_resp.data or [])
        if today_count >= 10:
            raise HTTPException(400, "Daily submission limit reached. You can submit up to 10 clips per day.")

        views = payload.views
        likes = payload.likes
        comments = payload.comments
        shares = payload.shares
        uploaded_at = payload.uploaded_at or now_iso()
        video_title = f"Clip on {payload.platform}"
        video_channel_id = None
        video_channel_title = None
        video_id = yt_video_id(payload.clip_url) if payload.clip_url else None
        yt_meta_val = {}

        user_verified_ids = set()
        try:
            sa_resp = supabase.table("social_accounts").select("*").eq("user_id", user["user_id"]).execute()
            sa_records = sa_resp.data if hasattr(sa_resp, "data") else (sa_resp.get("data") or [])
            for sa in sa_records:
                if str(sa.get("platform", "")).lower() in ("youtube", "yt") and sa.get("verified", True) is not False:
                    acc_id = sa.get("account_id") or sa.get("channel_id")
                    if acc_id:
                        user_verified_ids.add(acc_id)
        except Exception as sa_err:
            logger.warning(f"Error querying social_accounts in submit_clip: {sa_err}")

        verified_channels = user.get("verified_yt_channels") or []
        for ch in verified_channels:
            ch_id = ch.get("channel_id") or ch.get("id") or ch.get("account_id")
            if ch_id:
                user_verified_ids.add(ch_id)

        # 1. Fetch YouTube metadata if YouTube Shorts
        if payload.platform == "YOUTUBE_SHORTS":
            if not user_verified_ids:
                logger.warning(f"submit_clip - User {user['user_id']} has no verified YouTube channel.")
                raise HTTPException(
                    status_code=403,
                    detail="You must verify your YouTube channel before submitting Shorts."
                )

            yt_meta = None
            try:
                yt_meta = await fetch_youtube_stats(payload.clip_url)
            except Exception as e:
                logger.warning(f"YouTube auto-fetch failed: {e}")

            if yt_meta:
                yt_meta_val = yt_meta
                video_id = yt_meta.get("video_id") or video_id
                video_channel_id = yt_meta.get("channel_id")
                video_channel_title = yt_meta.get("channel_title")
                video_title = yt_meta.get("title") or video_title
                
                if not video_channel_id or video_channel_id not in user_verified_ids:
                    logger.warning(
                        f"submit_clip - Channel verification failed. Video Owner: '{video_channel_id}' "
                        f"(Title: '{yt_meta.get('channel_title')}'), User Verified IDs: {list(user_verified_ids)}"
                    )
                    raise HTTPException(
                        status_code=400,
                        detail="This clip belongs to a channel that is not verified on your profile."
                    )
                
                if not views:
                    views = yt_meta.get("views", 0)
                if not likes:
                    likes = yt_meta.get("likes", 0)
                if not comments:
                    comments = yt_meta.get("comments", 0)
            else:
                if not views:
                    raise HTTPException(400, "Could not fetch stats from YouTube video. Please enter views manually.")
        else:
            if not payload.clip_url:
                raise HTTPException(400, "Clip URL is required.")
            if views <= 0:
                raise HTTPException(400, "Views must be greater than 0.")

        # 2. Query Existing Clips in Campaign to check active vs soft-deleted
        existing_res = (
            supabase.table("clips")
            .select("*")
            .eq("campaign_id", payload.campaign_id)
            .execute()
        )
        clips_in_camp = existing_res.data if hasattr(existing_res, "data") else (existing_res.get("data") or [])
        
        active_clips = [
            cl for cl in clips_in_camp
            if cl.get("is_deleted") is not True and str(cl.get("is_deleted")).lower() != "true"
            and is_same_clip_match(cl, video_id, payload.clip_url)
        ]
        if active_clips:
            raise HTTPException(400, "This clip has already been submitted to this campaign.")

        deleted_clips = [
            cl for cl in clips_in_camp
            if (cl.get("is_deleted") is True or str(cl.get("is_deleted")).lower() == "true")
            and is_same_clip_match(cl, video_id, payload.clip_url)
        ]

        ocv_res = calculate_ocv_metrics(views=int(views), likes=int(likes), comments=int(comments))
        ocv_val = float(ocv_res["total_ocv"])
        engagement_pct = float(ocv_res["engagement_rate"])
        retention_pct = 0.0
        engagement_mult = float(ocv_res["engagement_multiplier"])

        if deleted_clips:
            target_clip = deleted_clips[0]
            target_clip_id = target_clip.get("clip_id") or target_clip.get("id")
            update_doc = {
                "campaign_id": payload.campaign_id,
                "editor_id": user["user_id"],
                "platform": payload.platform,
                "clip_url": payload.clip_url,
                "views": int(views),
                "likes": int(likes),
                "comments": int(comments),
                "retention_pct": float(retention_pct),
                "engagement_pct": float(engagement_pct),
                "points": float(ocv_val),
                "retention_mult": 1.0,
                "engagement_mult": engagement_mult,
                "hit_mult": 1.0,
                "ocv": float(ocv_val),
                "analytics_screen_path": None,
                "analytics_verified": True,
                "yt_meta": {
                    **yt_meta_val,
                    "shares": shares,
                    "likes": likes,
                    "comments": comments,
                    "views": views,
                    "uploaded_at": uploaded_at
                },
                "submitted_at": now_iso(),
                "video_id": video_id,
                "channel_id": video_channel_id,
                "title": video_title,
                "channel_name": video_channel_title,
                "is_deleted": False,
                "deleted_at": None,
                "published_at": uploaded_at
            }
            if "clip_id" in target_clip:
                supabase.table("clips").update(update_doc).eq("clip_id", target_clip_id).execute()
            else:
                supabase.table("clips").update(update_doc).eq("id", target_clip_id).execute()
            doc = {"clip_id": target_clip_id, **update_doc}
        else:
            doc = {
                "clip_id": new_id("clip"),
                "campaign_id": payload.campaign_id,
                "editor_id": user["user_id"],
                "platform": payload.platform,
                "clip_url": payload.clip_url,
                "views": int(views),
                "likes": int(likes),
                "comments": int(comments),
                "retention_pct": float(retention_pct),
                "engagement_pct": float(engagement_pct),
                "points": float(ocv_val),
                "retention_mult": 1.0,
                "engagement_mult": engagement_mult,
                "hit_mult": 1.0,
                "ocv": float(ocv_val),
                "analytics_screen_path": None,
                "analytics_verified": True,
                "yt_meta": {
                    **yt_meta_val,
                    "shares": shares,
                    "likes": likes,
                    "comments": comments,
                    "views": views,
                    "uploaded_at": uploaded_at
                },
                "submitted_at": now_iso(),
                "video_id": video_id,
                "channel_id": video_channel_id,
                "title": video_title,
                "channel_name": video_channel_title,
                "is_deleted": False,
                "deleted_at": None,
                "published_at": uploaded_at
            }
            supabase.table("clips").insert(doc).execute()

        await recompute_campaign(payload.campaign_id)

        total_lifetime = 0.0
        clips_resp = (
            supabase.table("clips")
            .select("points, is_deleted")
            .eq("editor_id", user["user_id"])
            .execute()
        )
        raw_user_cls = clips_resp.data if hasattr(clips_resp, "data") else (clips_resp.get("data") or [])
        active_user_cls = [cl for cl in raw_user_cls if cl.get("is_deleted") is not True and str(cl.get("is_deleted")).lower() != "true"]
        for cl in active_user_cls:
            total_lifetime += float(cl.get("points", 0))

        supabase.table("users").update(
            {"lifetime_points": round(total_lifetime, 2)}
        ).eq("user_id", user["user_id"]).execute()

        return clean_doc(doc)

    except HTTPException as http_exc:
        raise http_exc
    except Exception as e:
        import traceback
        print("=== CRITICAL SUBMIT-CLIP ERROR ===")
        traceback.print_exc()
        print("==================================")
        logger.error(f"Unhandled error in submit_clip: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Submission failed: {str(e)}")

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

    for cl in clips:
        ed_resp = (
            supabase.table("users")
            .select("user_id,name,username,avatar_url")
            .eq("user_id", cl.get("editor_id"))
            .single()
            .execute()
        )
        ed = ed_resp.data if hasattr(ed_resp, "data") else ed_resp.get("data")
        cl["editor"] = clean_doc(ed) if ed else None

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
        c_resp = supabase.table("campaigns").select("status").eq("campaign_id", campaign_id).maybe_single().execute()
        c_data = c_resp.data if hasattr(c_resp, "data") else c_resp.get("data")
        if c_data and c_data.get("status") in ("COMPLETED", "CANCELLED") and user.get("role") != "ADMIN":
            raise HTTPException(400, "Cannot delete clips from a finalized or cancelled campaign")

    now = datetime.now(timezone.utc).isoformat()

    supabase.table("clips").update({
        "is_deleted": True,
        "deleted_at": now,
        "ocv": 0.0,
        "points": 0.0,
    }).eq("clip_id", clip_id).execute()

    if campaign_id:
        editor_id = clip_doc.get("editor_id")
        try:
            active_cls_resp = (
                supabase.table("clips")
                .select("clip_url")
                .eq("campaign_id", campaign_id)
                .eq("editor_id", editor_id)
                .eq("is_deleted", False)
                .execute()
            )
            active_cls = active_cls_resp.data if hasattr(active_cls_resp, "data") else (active_cls_resp.get("data") or [])
            new_clip_url = active_cls[0]["clip_url"] if active_cls else None

            supabase.table("participations").update({
                "clip_url": new_clip_url
            }).eq("campaign_id", campaign_id).eq("editor_id", editor_id).execute()
        except Exception as p_err:
            logger.warning(f"Failed to update participation clip_url after clip delete: {p_err}")

        try:
            await recompute_campaign(campaign_id)
        except Exception as err:
            logger.warning(f"Failed to recompute campaign {campaign_id} after deleting clip {clip_id}: {err}")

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
        .select("bounty_pool,total_points")
        .eq("campaign_id", campaign_id)
        .single()
        .execute()
    )
    camp = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
    if camp:
        camp_bounty = float(camp.get("bounty_pool") or 0.0)
        camp_target_ocv = camp_bounty * 10.0
        camp_ocv_val = campaign_ocv_value(camp_bounty, camp_target_ocv)
    else:
        camp_bounty = 0.0
        camp_target_ocv = 0.0
        camp_ocv_val = 0.0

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

        out.append(
            {
                "editor": clean_public_user(editor) if editor else None,
                "yt_channel": p.get("yt_channel"),
                "total_points": p["total_points"],
                "total_ocv": round(total_ocv, 2),
                "clips_submitted": len(clips),
                "best_clip": {"points": best["points"], "views": best["views"]} if best else None,
                "reward_share_pct": round(share * 100, 2),
                "projected_payout": round(total_ocv, 2),
                "projected_payout_inr": round(total_ocv, 2),
                "participation_id": p.get("participation_id"),
                "payout_status": "PAID" if p.get("payout_status") == "COMPLETED" else "PENDING",
                "payout_amount": p.get("payout_amount"),
                "payment_reference": p.get("payment_reference"),
                "paid_at": p.get("paid_at")
            }
        )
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

        paid_earnings = sum(float(p.get("payout_amount") or 0.0) for p in parts if p.get("payout_status") == "COMPLETED")
        pending_earnings = sum(float(p.get("payout_amount") or 0.0) for p in parts if p.get("payout_status") == "PENDING")

        camp_ids = [p["campaign_id"] for p in parts if p.get("campaign_id")]
        campaigns_map = {}
        if camp_ids:
            camps_resp = (
                supabase.table("campaigns")
                .select("*")
                .in_("campaign_id", camp_ids)
                .limit(500)
                .execute()
            )
            campaigns_map = {c["campaign_id"]: c for c in (camps_resp.data or [])}

        all_user_clips_resp = (
            supabase.table("clips")
            .select("ocv")
            .eq("editor_id", user["user_id"])
            .eq("is_deleted", False)
            .execute()
        )
        all_user_clips = all_user_clips_resp.data or []
        lifetime_ocv = sum(float(c.get("ocv") or 0.0) for c in all_user_clips)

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
            my_campaign_clips = [c for c in clips if c.get("campaign_id") == campaign["campaign_id"]]
            my_clips = len(my_campaign_clips)
            total_ocv = sum(float(c.get("ocv") or 0.0) for c in my_campaign_clips)

            estimated_payout = round(total_ocv, 2)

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
            elif status in ("PENDING_REVIEW", "SETTLING"):
                pending_review_campaigns.append(item)
                pending_earnings += estimated_payout
            elif status == "COMPLETED":
                completed_campaigns.append(item)
                actual_payout = float(p.get("payout_amount") or 0.0)
                if payout_status == "COMPLETED":
                    total_earnings += actual_payout
                else:
                    pending_earnings += actual_payout
            else:
                active_campaigns.append(item)
                pending_earnings += estimated_payout

        return {
            "role": "EDITOR",
            "stats": {
                "paid_earnings": round(total_earnings, 2),
                "pending_earnings": round(pending_earnings, 2),
                "lifetime_ocv": round(lifetime_ocv, 2),
                "campaigns_joined": len(parts),
                "current_rank": min([int(p.get("rank")) for p in parts if p.get("rank") is not None and str(p.get("rank")).isdigit()] or [0]),
                "wallet_balance": round(user.get("wallet_balance") or 0.0, 2),
                "total_earnings": round(total_earnings, 2),
            },
            "active_campaigns": active_campaigns,
            "pending_review_campaigns": pending_review_campaigns,
            "completed_campaigns": completed_campaigns,
            "recent_clips": clips[:8],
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
    camps = camps_resp.data or []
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
    camps = camps_resp.data if hasattr(camps_resp, "data") else camps_resp.get("data", [])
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
                "editor": clean_doc(ed) if ed else None,
            }
        )

    enriched_editors = []
    for eid, agg in top_editors:
        ed = users_map.get(eid)
        lifetime_ocv = lifetime_ocv_map.get(eid, 0.0)

        enriched_editors.append(
            {
                "editor": clean_doc(ed) if ed else None,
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
    users_resp = (
        supabase.table("users")
        .select("*")
        .eq("role", "EDITOR")
        .limit(500)
        .execute()
    )
    users = users_resp.data if hasattr(users_resp, "data") else users_resp.get("data", [])
    if not users:
        return []

    # Bulk fetch clips and participations for all editors
    try:
        all_clips_resp = (
            supabase.table("clips")
            .select("editor_id,views,retention_pct")
            .eq("is_deleted", False)
            .limit(10000)
            .execute()
        )
        all_clips = all_clips_resp.data or []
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
        avg_ret = (
            round(sum(c.get("retention_pct", 0) for c in clips) / len(clips), 2)
            if clips
            else 0.0
        )
        camps_completed = parts_count_by_user.get(uid, 0)

        lp = float(u.get("lifetime_points", 0))
        t = _tier(lp)

        if tier and t != tier:
            continue
        if niche and niche.lower() not in (u.get("bio", "") or "").lower():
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
                "elo": _elo(lp),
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

@router.post("/upload")
async def upload_file(
    request: Request,
    file: UploadFile = File(...),
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    ext = (file.filename or "bin").rsplit(".", 1)[-1].lower()
    path = f"{APP_NAME}/uploads/{user['user_id']}/{uuid.uuid4().hex}.{ext}"
    data = await file.read()
    if len(data) > 8 * 1024 * 1024:
        raise HTTPException(400, "File too large (max 8MB)")
    result = await put_object(path, data, file.content_type or "application/octet-stream")
    supabase.table("files").insert(
        {
            "file_id": new_id("file"),
            "owner_id": user["user_id"],
            "storage_path": result["path"],
            "original_filename": file.filename,
            "content_type": file.content_type,
            "size": result["size"],
            "is_deleted": False,
            "created_at": now_iso(),
        }
    ).execute()
    return {"path": result["path"], "size": result["size"]}

@router.get("/files/{path:path}")
async def serve_file(path: str):
    data, ct = await get_object(path)
    return Response(content=data, media_type=ct)

async def sync_clips_internal() -> dict:
    act_camps_resp = (
        supabase.table("campaigns")
        .select("campaign_id")
        .eq("status", "ACTIVE")
        .execute()
    )
    act_camps = act_camps_resp.data or []
    if not act_camps:
        return {"status": "success", "synced_clips_count": 0, "message": "No active campaigns found"}

    camp_ids = [c["campaign_id"] for c in act_camps]

    clips_resp = (
        supabase.table("clips")
        .select("*")
        .in_("campaign_id", camp_ids)
        .limit(10000)
        .execute()
    )
    all_clips = clips_resp.data or []
    if not all_clips:
        return {"status": "success", "synced_clips_count": 0, "message": "No clips found in active campaigns"}

    now = datetime.now(timezone.utc)
    stale_clips = []

    for clip in all_clips:
        submitted_at_str = clip.get("submitted_at")
        if not submitted_at_str:
            continue
        try:
            submitted_at = datetime.fromisoformat(submitted_at_str.replace("Z", "+00:00"))
        except Exception:
            submitted_at = now

        last_synced_at_str = clip.get("last_synced_at")
        if last_synced_at_str:
            try:
                last_synced = datetime.fromisoformat(last_synced_at_str.replace("Z", "+00:00"))
            except Exception:
                last_synced = submitted_at
        else:
            last_synced = submitted_at

        hours_since_sub = (now - submitted_at).total_seconds() / 3600.0
        hours_since_sync = (now - last_synced).total_seconds() / 3600.0

        if hours_since_sub <= 24:
            sync_freq = 3.0
        elif hours_since_sub <= 72:
            sync_freq = 6.0
        elif hours_since_sub <= 168:
            sync_freq = 12.0
        else:
            sync_freq = 24.0

        if hours_since_sync >= sync_freq or not last_synced_at_str:
            stale_clips.append(clip)

    if not stale_clips:
        return {"status": "success", "synced_clips_count": 0, "message": "All active clips are up to date"}

    synced_clip_ids = []
    affected_campaigns = set()
    affected_editors = set()

    for i in range(0, len(stale_clips), 50):
        batch = stale_clips[i:i+50]
        video_ids = [c.get("video_id") for c in batch if c.get("video_id")]

        if not video_ids:
            for c_doc in batch:
                supabase.table("clips").update({
                    "last_synced_at": now.isoformat(),
                    "is_deleted": True,
                    "deleted_at": now.isoformat(),
                    "ocv": 0.0,
                    "points": 0.0
                }).eq("clip_id", c_doc["clip_id"]).execute()
            continue

        stats_map, success = await fetch_youtube_stats_batch(video_ids)
        if not success:
            logger.error(f"YouTube stats query failed for batch. Skipping updates to prevent accidental soft-deletions.")
            continue

        for c_doc in batch:
            v_id = c_doc.get("video_id")
            yt_data = stats_map.get(v_id)
            if not yt_data:
                supabase.table("clips").update({
                    "last_synced_at": now.isoformat(),
                    "is_deleted": True,
                    "deleted_at": now.isoformat(),
                    "ocv": 0.0,
                    "points": 0.0
                }).eq("clip_id", c_doc["clip_id"]).execute()
                
                synced_clip_ids.append(c_doc["clip_id"])
                affected_campaigns.add(c_doc["campaign_id"])
                affected_editors.add(c_doc["editor_id"])
                continue

            views = yt_data.get("views", 0)
            likes = yt_data.get("likes", 0)
            comments = yt_data.get("comments", 0)
            published_at = yt_data.get("published_at")

            ocv_res = calculate_ocv_metrics(views=views, likes=likes, comments=comments)
            ocv_val = ocv_res["total_ocv"]
            engagement_pct = ocv_res["engagement_rate"]
            engagement_mult = ocv_res["engagement_multiplier"]

            upd_data = {
                "views": views,
                "likes": likes,
                "comments": comments,
                "engagement_pct": engagement_pct,
                "points": ocv_val,
                "retention_mult": 1.0,
                "engagement_mult": engagement_mult,
                "hit_mult": 1.0,
                "ocv": ocv_val,
                "published_at": published_at,
                "last_synced_at": now.isoformat(),
                "yt_meta": yt_data
            }

            supabase.table("clips").update(upd_data).eq("clip_id", c_doc["clip_id"]).execute()
            
            synced_clip_ids.append(c_doc["clip_id"])
            affected_campaigns.add(c_doc["campaign_id"])
            affected_editors.add(c_doc["editor_id"])

    for campaign_id in affected_campaigns:
        await recompute_campaign(campaign_id)

    for editor_id in affected_editors:
        total_lifetime = 0.0
        c_resp = (
            supabase.table("clips")
            .select("points")
            .eq("editor_id", editor_id)
            .eq("is_deleted", False)
            .execute()
        )
        for cl in c_resp.data or []:
            total_lifetime += cl.get("points", 0)
        
        supabase.table("users").update({
            "lifetime_points": round(total_lifetime, 2)
        }).eq("user_id", editor_id).execute()

    return {
        "status": "success",
        "synced_clips_count": len(synced_clip_ids),
        "synced_clip_ids": synced_clip_ids,
        "affected_campaigns": list(affected_campaigns),
        "affected_editors": list(affected_editors)
    }

@router.post("/internal/sync-clips")
async def sync_clips_endpoint(
    request: Request,
    authorization: Optional[str] = Header(None),
    x_internal_key: Optional[str] = Header(None)
):
    is_authorized = False
    secret_key = os.environ.get("INTERNAL_SYNC_TOKEN")
    
    if secret_key and x_internal_key == secret_key:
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

