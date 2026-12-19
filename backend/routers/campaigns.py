# backend/routers/campaigns.py
import re
import uuid
from datetime import datetime, timezone
from typing import Optional

from pydantic import BaseModel

import deps
from deps import (
    APP_NAME,
    IS_DEV,
    CreateCampaignIn,
    JoinCampaignIn,
    SubmitClipIn,
    add_notification,
    campaign_ocv_value,
    clean_doc,
    clean_public_user,
    compute_elo,
    compute_tier,
    compute_tier_info,
    enrich_campaign_ocv_metrics,
    fetch_youtube_channel,
    fetch_youtube_stats,
    fetch_youtube_stats_batch,
    logger,
    map_db_campaign,
    map_db_campaigns,
    new_id,
    now_iso,
    yt_video_id,
)
from fastapi import APIRouter, Body, Cookie, Header, HTTPException, Request
from ocv_calculator import calculate_ocv_metrics
from services.settlement import (
    calculate_campaign_settlement_distribution,
    calculate_editor_payout,
    get_campaign_max_payout_cap,
)


class _DynamicDepsSupabase:
    """Dynamic proxy to deps.supabase so `supabase` is never snapshotted by value at import time."""

    def __getattr__(self, name: str):
        return getattr(deps.supabase, name)


_DEFAULT_SUPABASE = _DynamicDepsSupabase()
supabase = _DEFAULT_SUPABASE

_DEFAULT_GET_CURRENT_USER = deps.get_current_user
get_current_user = _DEFAULT_GET_CURRENT_USER

_DEFAULT_REQUIRE_ROLE = deps.require_role
require_role = _DEFAULT_REQUIRE_ROLE

_DEFAULT_PUT_OBJECT = deps.put_object
put_object = _DEFAULT_PUT_OBJECT

_DEFAULT_GET_OBJECT = deps.get_object
get_object = _DEFAULT_GET_OBJECT

_INITIAL_YOUTUBE_API_KEY = deps.YOUTUBE_API_KEY
YOUTUBE_API_KEY = _INITIAL_YOUTUBE_API_KEY

# Extracted non-payment services & sub-routers (re-exported for backwards compatibility)
from routers.campaigns_crud import (  # noqa: E402
    clone_campaign,
    create_campaign,
    get_campaign,
    list_campaigns,
    router as campaigns_crud_router,
    update_campaign,
)
from routers.clips import (  # noqa: E402
    delete_clip,
    internal_router as clips_internal_router,
    join_campaign,
    list_clips,
    router as clips_router,
    submit_clip,
    submit_short,
    sync_campaign_metrics,
    sync_clips_endpoint,
)
from routers.leaderboard import (  # noqa: E402
    creator_dashboard,
    dashboard,
    leaderboard_campaign,
    leaderboard_lifetime,
    leaderboard_monthly,
    router as leaderboard_router,
    talent,
)
from routers.media import (  # noqa: E402
    resources,
    router as media_router,
    serve_file,
    upload_file,
)
from routers.ocv import (  # noqa: E402
    OCVPreviewIn,
    _elo,
    _tier,
    preview_ocv_calculation,
    router as ocv_router,
)
from services.campaign_metrics import (  # noqa: E402
    _clip_is_deleted,
    _parse_iso_utc,
    _recompute_editor_lifetime_points,
    _sync_editor_participation_snapshot,
    extract_shorts_video_id,
    is_same_clip_match,
    recompute_campaign,
    sync_clips_internal,
)
from services.youtube_submission import (  # noqa: E402
    SubmitShortIn,
    _enforce_daily_submission_limit,
    _fetch_authoritative_youtube_video,
    _get_verified_youtube_accounts,
    _get_verified_youtube_channel_ids,
    _is_valid_yt_channel_id,
    _parse_iso8601_duration_seconds,
    _persist_clip_atomic,
    _resolve_verified_join_channel,
    _verify_and_persist_youtube_submission,
)

router = APIRouter(prefix="/api", tags=["campaigns"])

# Internal machine-to-machine endpoints. Mounted WITHOUT the private-beta session dependency because
# they authenticate with INTERNAL_SYNC_TOKEN (X-Internal-Key) or an ADMIN session inside the handler.
internal_router = APIRouter(prefix="/api", tags=["internal"])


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
        "status": "AWAITING_FUNDING",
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
    return {"ok": True, "campaign_id": campaign_id, "status": "AWAITING_FUNDING", "escrow_order_id": payload["payment_reference"]}


class SubmitPaymentRefIn(BaseModel):
    payment_utr: str


class CancelCampaignIn(BaseModel):
    refund_utr: Optional[str] = None


@router.post("/campaigns/{campaign_id}/submit-payment-ref")
async def submit_payment_ref(
    campaign_id: str,
    payload: SubmitPaymentRefIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "CREATOR")
    utr = (payload.payment_utr or "").strip()
    if not re.fullmatch(r"\d{12}", utr):
        raise HTTPException(400, "payment_utr must be a valid 12-digit numeric UPI UTR")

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
    if campaign.get("creator_id") != user.get("user_id") and user.get("role") != "ADMIN":
        raise HTTPException(403, "Forbidden")
    if campaign.get("status") != "AWAITING_FUNDING":
        raise HTTPException(400, "Campaign is not awaiting funding")

    dup_resp = (
        supabase.table("campaigns")
        .select("campaign_id")
        .eq("payment_utr", utr)
        .execute()
    )
    dup_rows = [r for r in (dup_resp.data or []) if r.get("campaign_id") != campaign_id]
    if dup_rows:
        raise HTTPException(409, "This UPI UTR has already been submitted for another campaign")

    submitted_at = now_iso()
    supabase.table("campaigns").update({
        "payment_utr": utr,
        "funding_reference": utr,
        "funding_submitted_at": submitted_at,
    }).eq("campaign_id", campaign_id).execute()

    return {
        "ok": True,
        "campaign_id": campaign_id,
        "status": "AWAITING_FUNDING",
        "payment_utr": utr,
        "funding_submitted_at": submitted_at,
    }


@router.post("/campaigns/{campaign_id}/cancel")
async def cancel_campaign(
    campaign_id: str,
    request: Request,
    payload: Optional[CancelCampaignIn] = None,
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
            try:
                supabase.table("transactions").insert({
                    "tx_id": new_id("tx"),
                    "user_id": user["user_id"],
                    "type": "REFUND",
                    "amount": refund,
                    "campaign_id": campaign_id,
                    "description": f"Direct UPI refund logged for cancelled campaign '{campaign['title']}'",
                    "created_at": now_iso()
                }).execute()
            except Exception as exc:
                logger.warning(f"Failed to log refund transaction for {campaign_id}: {exc}")

    cancel_upd = {
        "status": "CANCELLED",
        "escrow_funded": False,
    }
    if payload and payload.refund_utr:
        cancel_upd["refund_utr"] = payload.refund_utr.strip()
        cancel_upd["refunded_at"] = now_iso()

    supabase.table("campaigns").update(cancel_upd).eq("campaign_id", campaign_id).execute()

    return {
        "campaign_id": campaign_id,
        "status": "CANCELLED",
        "refund_amount": refund,
        "refund_utr": cancel_upd.get("refund_utr"),
    }


router.include_router(ocv_router)
router.include_router(campaigns_crud_router)
router.include_router(clips_router)
router.include_router(leaderboard_router)
router.include_router(media_router)
internal_router.include_router(clips_internal_router)
