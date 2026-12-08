# backend/routers/admin.py
import uuid
import logging
from datetime import datetime, timezone
from typing import Optional, List

from fastapi import APIRouter, Request, HTTPException, Cookie, Header
from pydantic import BaseModel

from deps import (
    supabase, logger, get_current_user, require_role, clean_doc, new_id, now_iso,
    clean_public_user, map_db_campaign, map_db_campaigns, campaign_ocv_value,
    enrich_campaign_ocv_metrics, add_notification, CampaignStatusIn, WithdrawalStatusIn,
    ApprovalDecisionIn, FundingDecisionIn, PayEditorIn
)
from services.settlement import (
    calculate_editor_payout,
    calculate_campaign_settlement_distribution,
    get_campaign_max_payout_cap,
)

router = APIRouter(prefix="/api", tags=["admin"])

class SettlementReviewIn(BaseModel):
    editor_id: str
    status: str
    rejection_reason: Optional[str] = None

class ClipReviewIn(BaseModel):
    status: str
    rejection_reason: Optional[str] = None

def map_withdrawal_db_row(row: dict) -> dict:
    row_status = row.get("status") or "Requested"
    payout_id = row.get("razorpay_payout_id") or ""
    api_status = "PENDING"
    if row_status in {"Paid", "PAID"}:
        api_status = "PAID"
    elif row_status in {"Failed", "REJECTED"}:
        api_status = "REJECTED"
    elif row_status == "COMPLETED":
        if payout_id == "REJECTED":
            api_status = "REJECTED"
        else:
            api_status = "PAID"
    elif row_status in {"Requested", "Processing", "PENDING"}:
        api_status = "PENDING"
    clean = dict(row)
    clean["status"] = api_status
    return clean

def map_payout_status_bypass(payout_status: str, payment_ref: Optional[str]) -> tuple[str, str]:
    p_status = payout_status or "PENDING"
    if p_status == "COMPLETED":
        if payment_ref == "REJECTED":
            return "REJECTED", "Not Transferred"
        else:
            return "APPROVED", "Transferred"
    else:
        if payment_ref == "APPROVED":
            return "APPROVED", "Not Transferred"
        elif payment_ref == "REJECTED":
            return "REJECTED", "Not Transferred"
        else:
            return "PENDING", "Not Transferred"

@router.post("/admin/campaigns/{campaign_id}/status")
async def admin_set_campaign_status(
    campaign_id: str,
    payload: CampaignStatusIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    status = payload.status.upper()
    allowed = {"DRAFT", "PENDING_APPROVAL", "AWAITING_FUNDING", "ACTIVE", "PAUSED", "PENDING_REVIEW", "COMPLETED", "CANCELLED", "REJECTED"}
    if status not in allowed:
        raise HTTPException(400, "Invalid campaign status")
        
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
    if status == "COMPLETED" and campaign.get("status") != "PENDING_REVIEW":
        raise HTTPException(400, "Campaign must be in PENDING_REVIEW before it can be marked as COMPLETED")
        
    is_funded = campaign.get("escrow_funded") is True or campaign.get("status") == "ACTIVE"

    upd = {"status": status}
    if status == "ACTIVE":
        upd["escrow_funded"] = True
    elif status in ("PENDING_APPROVAL", "REJECTED", "CANCELLED", "PAUSED"):
        if is_funded:
            creator_id = campaign.get("creator_id")
            creator_resp = supabase.table("users").select("wallet_balance").eq("user_id", creator_id).single().execute()
            creator = creator_resp.data
            if creator:
                bounty = float(campaign.get("bounty_pool") or 0.0)
                new_bal = round(float(creator.get("wallet_balance") or 0.0) + bounty, 2)
                supabase.table("users").update({"wallet_balance": new_bal}).eq("user_id", creator_id).execute()
            upd["escrow_funded"] = False
        
    if status == "COMPLETED":
        from routers.campaigns import complete_campaign_and_credit_wallets
        return await complete_campaign_and_credit_wallets(campaign_id)
        
    supabase.table("campaigns").update(upd).eq("campaign_id", campaign_id).execute()
    return {"ok": True, "campaign_id": campaign_id, "status": status}

@router.post("/admin/campaigns/{campaign_id}/start-settlement")
async def start_settlement(
    campaign_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    return await admin_finalize_settlement(campaign_id, request, session_token, authorization)

@router.post("/admin/participations/{participation_id}/pay")
async def pay_editor(
    participation_id: str,
    payload: PayEditorIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    part_resp = (
        supabase.table("participations")
        .select("*")
        .eq("participation_id", participation_id)
        .single()
        .execute()
    )
    part = part_resp.data
    if not part:
        raise HTTPException(404, "Participation not found")
        
    upd = {
        "payout_status": "COMPLETED",
        "payment_reference": payload.payment_reference,
        "paid_at": now_iso()
    }
    supabase.table("participations").update(upd).eq("participation_id", participation_id).execute()
    
    camp_id = part["campaign_id"]
    parts_resp = (
        supabase.table("participations")
        .select("payout_amount,payout_status")
        .eq("campaign_id", camp_id)
        .execute()
    )
    all_parts = parts_resp.data or []
    
    if all(p.get("payout_status") == "COMPLETED" for p in all_parts if float(p.get("payout_amount") or 0) > 0):
        supabase.table("campaigns").update({
            "status": "COMPLETED",
            "completed_at": now_iso()
        }).eq("campaign_id", camp_id).execute()
        
    return {"ok": True, "participation_id": participation_id, "payout_status": "PAID"}

@router.get("/admin/withdrawal-requests")
async def admin_list_withdrawal_requests(
    request: Request,
    status: Optional[str] = None,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    query = supabase.table("withdrawals").select("*, user:users(name, username)")
    resp = query.order("created_at", desc=True).limit(500).execute()
    data = resp.data or []
    
    results = []
    for row in data:
        row_status = row.get("status") or "Requested"
        payout_id = row.get("razorpay_payout_id") or ""
        
        api_status = "PENDING"
        if row_status in {"Paid", "PAID"}:
            api_status = "PAID"
        elif row_status in {"Failed", "REJECTED"}:
            api_status = "REJECTED"
        elif row_status == "COMPLETED":
            if payout_id == "REJECTED":
                api_status = "REJECTED"
            else:
                api_status = "PAID"
        elif row_status in {"Requested", "Processing", "PENDING"}:
            api_status = "PENDING"
            
        if status and status.upper() != api_status:
            continue
            
        editor = row.get("user") or {}
        results.append({
            "request_id": row["withdrawal_id"],
            "withdrawal_id": row["withdrawal_id"],
            "user_id": row["user_id"],
            "editor_name": editor.get("name") or editor.get("username") or "Unnamed Editor",
            "editor_username": editor.get("username") or "",
            "amount": row["amount"],
            "status": api_status,
            "created_at": row["created_at"]
        })
    return results

@router.post("/admin/withdrawal-requests/{request_id}/status")
async def admin_set_withdrawal_status(
    request_id: str,
    payload: WithdrawalStatusIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    status = payload.status.upper()
    if status not in {"PAID", "REJECTED"}:
        raise HTTPException(400, "Withdrawal status must be PAID or REJECTED")

    req_resp = (
        supabase.table("withdrawals")
        .select("*")
        .eq("withdrawal_id", request_id)
        .single()
        .execute()
    )
    withdrawal = req_resp.data
    if not withdrawal:
        raise HTTPException(404, "Withdrawal request not found")

    if withdrawal.get("status") not in {"Requested", "Processing", "PENDING"}:
        raise HTTPException(400, "Withdrawal request is already resolved")

    if status == "PAID":
        updates = {
            "status": "Paid",
            "payment_reference": payload.payment_reference,
        }
        if not withdrawal.get("razorpay_payout_id") or "mock" in withdrawal.get("razorpay_payout_id", ""):
            updates["razorpay_payout_id"] = f"pout_{uuid.uuid4().hex[:12]}"
    else:
        updates = {
            "status": "Failed"
        }

    try:
        supabase.table("withdrawals").update(updates).eq("withdrawal_id", request_id).execute()
        part_resp = supabase.table("participations").select("participation_id").eq("editor_id", withdrawal["user_id"]).in_("payout_status", ["PENDING", "COMPLETED"]).execute()
        parts = part_resp.data or []
        if parts:
            supabase.table("participations").update({"payment_reference": payload.payment_reference}).eq("participation_id", parts[0]["participation_id"]).execute()
    except Exception as e:
        if "23514" in str(e) or "violates check constraint" in str(e) or "PGRST204" in str(e) or "constraint" in str(e):
            legacy_updates = {
                "status": "PAID" if status == "PAID" else "REJECTED",
                "payment_reference": payload.payment_reference if status == "PAID" else None,
            }
            if status == "PAID":
                if not withdrawal.get("razorpay_payout_id") or "mock" in withdrawal.get("razorpay_payout_id", ""):
                    legacy_updates["razorpay_payout_id"] = f"pout_{uuid.uuid4().hex[:12]}"
            else:
                legacy_updates["razorpay_payout_id"] = "REJECTED"
            
            supabase.table("withdrawals").update(legacy_updates).eq("withdrawal_id", request_id).execute()
            
            part_resp = supabase.table("participations").select("participation_id").eq("editor_id", withdrawal["user_id"]).in_("payout_status", ["PENDING", "COMPLETED"]).execute()
            parts = part_resp.data or []
            if parts:
                supabase.table("participations").update({"payment_reference": payload.payment_reference}).eq("participation_id", parts[0]["participation_id"]).execute()
        else:
            raise

    editor_resp = (
        supabase.table("users")
        .select("wallet_balance,total_withdrawn")
        .eq("user_id", withdrawal["user_id"])
        .single()
        .execute()
    )
    editor_before = editor_resp.data or {}

    amount = float(withdrawal.get("amount") or 0.0)
    if status == "PAID":
        total_withdrawn = round(float(editor_before.get("total_withdrawn") or 0.0) + amount, 2)
        supabase.table("users").update({"total_withdrawn": total_withdrawn}).eq("user_id", withdrawal["user_id"]).execute()
    else:
        wallet_balance = round(float(editor_before.get("wallet_balance") or 0.0) + amount, 2)
        supabase.table("users").update({"wallet_balance": wallet_balance}).eq("user_id", withdrawal["user_id"]).execute()

    if status == "PAID":
        add_notification(
            user_id=withdrawal["user_id"],
            n_type="WITHDRAWAL_SUCCESSFUL",
            title="Withdrawal Successful",
            description=f"Your withdrawal of ₹{amount:.2f} has been processed and paid successfully.",
            related_entity={"type": "wallet"}
        )
    else:
        add_notification(
            user_id=withdrawal["user_id"],
            n_type="WITHDRAWAL_FAILED",
            title="Withdrawal Rejected",
            description=f"Your withdrawal request of ₹{amount:.2f} has been rejected by the admin. Funds have been restored to your wallet.",
            related_entity={"type": "wallet"}
        )

    return {"ok": True, "request_id": request_id, "status": status}

@router.post("/admin/withdrawal-requests/{request_id}/approve")
async def admin_approve_withdrawal_request(
    request_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    payload = WithdrawalStatusIn(status="PAID")
    return await admin_set_withdrawal_status(request_id, payload, request, session_token, authorization)

PENDING_QUEUE_STATUSES = ("PENDING_APPROVAL", "AWAITING_FUNDING")

@router.get("/admin/pending-campaigns")
async def get_pending_campaigns(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    resp = (
        supabase.table("campaigns")
        .select("campaign_id,title,creator_id,bounty_pool,created_at,status,escrow_order_id")
        .order("created_at", desc=True)
        .execute()
    )
    campaigns = map_db_campaigns(resp.data or [])
    campaigns = [c for c in campaigns if c.get("status") in PENDING_QUEUE_STATUSES]

    creator_ids = list({c.get("creator_id") for c in campaigns if c.get("creator_id")})
    creators_by_id = {}
    if creator_ids:
        c_resp = (
            supabase.table("users")
            .select("user_id,name,display_name,username")
            .in_("user_id", creator_ids)
            .execute()
        )
        for u in (c_resp.data or []):
            creators_by_id[u["user_id"]] = u.get("display_name") or u.get("name") or u.get("username")

    enriched = []
    for c in campaigns:
        creator_name = creators_by_id.get(c.get("creator_id"))
        d = {
            "campaign_id": c.get("campaign_id"),
            "title": c.get("title"),
            "creator_id": c.get("creator_id"),
            "creator_name": creator_name,
            "bounty_pool": c.get("bounty_pool"),
            "created_at": c.get("created_at"),
            "status": c.get("status"),
        }
        enrich_campaign_ocv_metrics(d)
        enriched.append(d)
    return enriched

@router.post("/admin/campaigns/{campaign_id}/approval-decision")
async def admin_approval_decision(
    campaign_id: str,
    payload: ApprovalDecisionIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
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
    if campaign.get("status") not in PENDING_QUEUE_STATUSES:
        raise HTTPException(400, "Campaign not pending approval")
        
    decision = payload.decision.upper()
    if decision == "APPROVE":
        upd = {"status": "ACTIVE", "escrow_funded": True}
    elif decision == "REJECT":
        upd = {"status": "REJECTED"}
    else:
        raise HTTPException(400, "Invalid decision. Must be APPROVE or REJECT")
        
    supabase.table("campaigns").update(upd).eq("campaign_id", campaign_id).execute()
    return {"ok": True, "campaign_id": campaign_id, "status": "ACTIVE" if decision == "APPROVE" else "REJECTED"}

@router.get("/admin/overview")
async def admin_overview(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    users_resp = supabase.table("users").select("role").execute()
    users = users_resp.data or []
    total_creators = sum(1 for u in users if u.get("role") == "CREATOR")
    total_editors = sum(1 for u in users if u.get("role") == "EDITOR")
    
    camps_resp = supabase.table("campaigns").select("status, escrow_order_id").execute()
    camps = map_db_campaigns(camps_resp.data or [])
    active_campaigns = sum(1 for c in camps if c.get("status") == "ACTIVE")
    pending_campaigns = sum(1 for c in camps if c.get("status") in PENDING_QUEUE_STATUSES)
    
    parts_resp = supabase.table("participations").select("payout_amount").eq("payout_status", "COMPLETED").execute()
    total_platform_earnings = sum(float(p.get("payout_amount") or 0.0) for p in (parts_resp.data or []))
    
    withdrawals_resp = supabase.table("withdrawals").select("status").eq("status", "PENDING").execute()
    pending_withdrawals = len(withdrawals_resp.data or [])
    
    return {
        "total_creators": total_creators,
        "total_editors": total_editors,
        "active_campaigns": active_campaigns,
        "pending_campaigns": pending_campaigns,
        "total_platform_earnings": round(total_platform_earnings, 2),
        "pending_withdrawals": pending_withdrawals
    }

@router.get("/admin/creators")
async def admin_list_creators(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    users_resp = supabase.table("users").select("*").eq("role", "CREATOR").execute()
    creators = users_resp.data or []
    
    camps_resp = supabase.table("campaigns").select("*").execute()
    camps = map_db_campaigns(camps_resp.data or [])
    
    creator_camps = {}
    for c in camps:
        cid = c.get("creator_id")
        if cid:
            creator_camps.setdefault(cid, []).append(c)
            
    res = []
    for creator in creators:
        cid = creator["user_id"]
        my_camps = creator_camps.get(cid, [])
        total_spend = sum(float(c.get("bounty_pool") or 0.0) for c in my_camps if c.get("status") in ("ACTIVE", "COMPLETED"))
        
        res.append({
            "user_id": cid,
            "name": creator.get("name") or creator.get("username") or "Unnamed Creator",
            "username": creator.get("username") or "",
            "email": creator.get("email") or "",
            "avatar_url": creator.get("avatar_url") or "",
            "created_at": creator.get("created_at"),
            "campaigns_count": len(my_camps),
            "total_spend": round(total_spend, 2),
            "campaign_history": [
                {
                    "campaign_id": c["campaign_id"],
                    "title": c["title"],
                    "status": c["status"],
                    "bounty_pool": c["bounty_pool"],
                    "created_at": c["created_at"]
                }
                for c in my_camps
            ]
        })
    return res

@router.get("/admin/editors")
async def admin_list_editors(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    users_resp = supabase.table("users").select("*").eq("role", "EDITOR").execute()
    editors = users_resp.data or []

    editor_ocvs = {}
    try:
        clips_resp = supabase.table("clips").select("editor_id,ocv,is_deleted").limit(10000).execute()
        for cl in (clips_resp.data or []):
            if cl.get("is_deleted") is True or str(cl.get("is_deleted")).lower() == "true":
                continue
            eid = cl.get("editor_id")
            if eid:
                editor_ocvs[eid] = editor_ocvs.get(eid, 0.0) + float(cl.get("ocv") or 0.0)
    except Exception as e:
        logger.warning(f"Failed to aggregate editor OCVs in admin_list_editors: {e}")
    
    withdrawals_resp = supabase.table("withdrawals").select("*").execute()
    wds = withdrawals_resp.data or []
    editor_wds = {}
    for w in wds:
        uid = w.get("user_id")
        if uid:
            editor_wds.setdefault(uid, []).append(w)
            
    res = []
    for ed in editors:
        uid = ed["user_id"]
        my_wds = editor_wds.get(uid, [])
        
        wd_history = []
        for w in my_wds:
            row_status = w.get("status")
            payout_id = w.get("razorpay_payout_id")
            api_status = "PENDING"
            if row_status == "COMPLETED":
                if payout_id == "REJECTED":
                    api_status = "REJECTED"
                else:
                    api_status = "PAID"
            wd_history.append({
                "request_id": w["withdrawal_id"],
                "amount": w["amount"],
                "status": api_status,
                "created_at": w["created_at"]
            })
            
        res.append({
            "user_id": uid,
            "name": ed.get("display_name") or ed.get("name") or ed.get("username") or "Unnamed Editor",
            "username": ed.get("username") or "",
            "email": ed.get("email") or "",
            "avatar_url": ed.get("avatar_url") or "",
            "wallet_balance": float(ed.get("wallet_balance") or 0.0),
            "total_earnings": float(ed.get("total_earnings") or 0.0),
            "total_withdrawn": float(ed.get("total_withdrawn") or 0.0),
            "lifetime_points": float(ed.get("lifetime_points") or 0.0),
            "lifetime_ocv": round(editor_ocvs.get(uid, 0.0), 2),
            "created_at": ed.get("created_at"),
            "withdrawal_history": wd_history
        })
    return res

@router.get("/admin/campaigns")
async def admin_list_campaigns(
    status: Optional[str] = None,
    request: Request = None,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    resp = (
        supabase.table("campaigns")
        .select("*, creator:users(name, display_name, email, username)")
        .order("created_at", desc=True)
        .execute()
    )
    camps = map_db_campaigns(resp.data or [])
    if status:
        status_upper = str(status).strip().upper()
        if status_upper == "PENDING_PAYMENT":
            status_upper = "AWAITING_FUNDING"
        if status_upper == "PENDING":
            camps = [c for c in camps if c.get("status") in PENDING_QUEUE_STATUSES]
        else:
            camps = [c for c in camps if c.get("status") == status_upper]
    for c in camps:
        creator_obj = c.get("creator") or {}
        c["creator_name"] = creator_obj.get("display_name") or creator_obj.get("name") or creator_obj.get("username")
        enrich_campaign_ocv_metrics(c)
    return camps

@router.post("/admin/users/{user_id}/suspend")
async def admin_suspend_user(
    user_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    return {"ok": True, "user_id": user_id, "suspended": True, "message": "User suspended successfully (future-ready)"}

@router.get("/admin/funding-queue")
async def admin_funding_queue(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    resp = (
        supabase.table("campaigns")
        .select("campaign_id,title,creator_id,bounty_pool,escrow_order_id,created_at,status")
        .eq("status", "AWAITING_FUNDING")
        .execute()
    )
    campaigns = resp.data or []
    enriched = []
    for c in campaigns:
        creator_resp = (
            supabase.table("users")
            .select("name")
            .eq("user_id", c.get("creator_id"))
            .single()
            .execute()
        )
        creator_name = creator_resp.data.get("name") if creator_resp.data else None
        enriched.append({
            "campaign_id": c.get("campaign_id"),
            "title": c.get("title"),
            "creator_id": c.get("creator_id"),
            "creator_name": creator_name,
            "bounty_pool": c.get("bounty_pool"),
            "funding_reference": c.get("escrow_order_id"),
            "created_at": c.get("created_at"),
            "funding_status": c.get("status"),
        })
    return enriched

@router.post("/admin/campaigns/{campaign_id}/funding-decision")
async def admin_funding_decision(
    campaign_id: str,
    payload: FundingDecisionIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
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
    if campaign.get("status") not in ("AWAITING_FUNDING", "PENDING_PAYMENT"):
        raise HTTPException(400, "Campaign not awaiting funding")
        
    if payload.decision == "APPROVE":
        if campaign.get("escrow_funded") is True or campaign.get("status") == "ACTIVE":
            raise HTTPException(400, "Campaign is already funded and active")
            
        creator_id = campaign.get("creator_id")
        creator_resp = supabase.table("users").select("wallet_balance").eq("user_id", creator_id).single().execute()
        creator = creator_resp.data
        if not creator:
            raise HTTPException(404, "Campaign creator not found")
            
        bounty = float(campaign.get("bounty_pool") or 0.0)
        fee_amt = float(campaign.get("platform_fee_amount") or (bounty * 0.15))
        total_payable = bounty + fee_amt
        creator_bal = float(creator.get("wallet_balance") or 0.0)
        if creator_bal < total_payable:
            raise HTTPException(400, f"Insufficient creator wallet balance (Total Payable: {total_payable:.2f}, Wallet: {creator_bal:.2f})")
            
        new_bal = round(creator_bal - total_payable, 2)
        supabase.table("users").update({"wallet_balance": new_bal}).eq("user_id", creator_id).execute()
        
        now = datetime.now(timezone.utc)
        upd = {
            "escrow_funded": True,
            "status": "ACTIVE",
            "net_pool": bounty,
            "start_date": now.isoformat(),
            "end_date": None
        }
    else:
        upd = {"status": "DRAFT"}
    supabase.table("campaigns").update(upd).eq("campaign_id", campaign_id).execute()
    if payload.decision == "APPROVE":
        add_notification(
            user_id=campaign.get("creator_id"),
            n_type="CAMPAIGN_PAYMENT",
            title="Campaign Payment Successful",
            description=f"Your payment of ₹{total_payable:.2f} for campaign '{campaign.get('title')}' has been verified.",
            related_entity={"type": "campaign", "id": campaign_id}
        )
        add_notification(
            user_id=campaign.get("creator_id"),
            n_type="CAMPAIGN_STARTED",
            title="Campaign Started",
            description=f"Your campaign '{campaign.get('title')}' is now ACTIVE and open for submissions.",
            related_entity={"type": "campaign", "id": campaign_id}
        )
    return {"ok": True, "campaign_id": campaign_id, "decision": payload.decision}

@router.get("/admin/settlement-queue")
async def admin_settlement_queue(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    resp = (
        supabase.table("campaigns")
        .select("campaign_id,title,creator_id,bounty_pool,status,escrow_order_id")
        .execute()
    )
    campaigns = [c for c in map_db_campaigns(resp.data or []) if c.get("status") == "PENDING_REVIEW"]
    enriched = []
    for c in campaigns:
        creator_resp = (
            supabase.table("users")
            .select("name,display_name")
            .eq("user_id", c.get("creator_id"))
            .maybe_single()
            .execute()
        )
        c_row = creator_resp.data if creator_resp and creator_resp.data else {}
        creator_name = c_row.get("display_name") or c_row.get("name")
        enriched.append({
            "campaign_id": c.get("campaign_id"),
            "title": c.get("title"),
            "creator_id": c.get("creator_id"),
            "creator_name": creator_name,
            "bounty_pool": c.get("bounty_pool"),
            "status": c.get("status"),
        })
    return enriched

@router.get("/admin/withdrawals")
async def admin_list_withdrawals(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    resp = (
        supabase.table("withdrawals")
        .select("*, user:users(username, email)")
        .order("created_at", desc=True)
        .limit(1000)
        .execute()
    )
    docs = resp.data or []
    
    out = []
    for row in docs:
        clean = map_withdrawal_db_row(dict(row))
        u_info = row.get("user") or {}
        clean["username"] = u_info.get("username") or "Unknown"
        clean["email"] = u_info.get("email") or ""
        out.append(clean)
        
    return out

@router.get("/admin/settlements")
async def admin_list_pending_reviews(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    res = supabase.table("campaigns")\
        .select("*")\
        .execute()
    camps = res.data or []
    mapped = map_db_campaigns(camps)
    mapped = [c for c in mapped if c.get("status") == "PENDING_REVIEW"]
    
    enriched = []
    for c in mapped:
        creator_res = supabase.table("users").select("name, username").eq("user_id", c["creator_id"]).execute()
        creator = creator_res.data[0] if creator_res.data else {}
        c["creator_name"] = creator.get("name") or creator.get("username") or "Unknown"
        
        clips_res = supabase.table("clips").select("ocv").eq("campaign_id", c["campaign_id"]).eq("is_deleted", False).execute()
        total_ocv = sum(float(clip.get("ocv") or 0.0) for clip in (clips_res.data or []))
        c["total_ocv"] = round(total_ocv, 2)
        
        bounty = float(c.get("bounty_pool") or 0.0)
        c["target_ocv"] = bounty * 10.0
        c["completion_pct"] = round((total_ocv / c["target_ocv"] * 100.0), 2) if c["target_ocv"] > 0 else 0.0
        
        parts_res = supabase.table("participations").select("*").eq("campaign_id", c["campaign_id"]).execute()
        participations = parts_res.data or []
        c["total_editors"] = len(participations)
        
        pending_count = 0
        approved_count = 0
        rejected_count = 0
        for part in participations:
            review_status, _ = map_payout_status_bypass(part.get("payout_status"), part.get("payment_reference"))
            if review_status == "PENDING":
                pending_count += 1
            elif review_status == "APPROVED":
                approved_count += 1
            elif review_status == "REJECTED":
                rejected_count += 1
                
        c["pending_reviews"] = pending_count
        c["approved_editors"] = approved_count
        c["rejected_editors"] = rejected_count
        
        enriched.append(c)
        
    return enriched

@router.get("/admin/settlements/{campaign_id}/workspace")
async def admin_get_settlement_workspace(
    campaign_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    camp_res = supabase.table("campaigns").select("*").eq("campaign_id", campaign_id).single().execute()
    camp = camp_res.data
    if not camp:
        raise HTTPException(404, "Campaign not found")
    camp = map_db_campaign(camp)
    
    creator_res = supabase.table("users").select("name, username").eq("user_id", camp["creator_id"]).execute()
    creator = creator_res.data[0] if creator_res.data else {}
    camp["creator_name"] = creator.get("name") or creator.get("username") or "Unknown"
    
    clips_res = supabase.table("clips").select("*").eq("campaign_id", campaign_id).order("submitted_at", desc=True).execute()
    all_clips = clips_res.data or []
    
    for cl in all_clips:
        yt_m = cl.get("yt_meta") or {}
        if not isinstance(yt_m, dict):
            yt_m = {}
        cl["shares"] = cl.get("shares") or yt_m.get("shares") or 0
        cl["likes"] = cl.get("likes") or yt_m.get("likes") or 0
        cl["comments"] = cl.get("comments") or yt_m.get("comments") or 0
        cl["rejection_reason"] = yt_m.get("rejection_reason") or ""
        if not cl.get("status"):
            cl["status"] = "REJECTED" if cl.get("is_deleted") else "APPROVED"

    editor_clips = {}
    for cl in all_clips:
        ed_id = cl["editor_id"]
        if ed_id not in editor_clips:
            editor_clips[ed_id] = []
        editor_clips[ed_id].append(cl)
        
    active_clips = [cl for cl in all_clips if not cl.get("is_deleted")]
    total_campaign_ocv = sum(float(cl.get("ocv") or 0.0) for cl in active_clips)
    camp["total_ocv"] = round(total_campaign_ocv, 2)
    bounty = float(camp.get("bounty_pool") or 0.0)
    max_cap = get_campaign_max_payout_cap(camp)
    camp["target_ocv"] = bounty * 10.0
    camp["completion_pct"] = round((total_campaign_ocv / camp["target_ocv"] * 100.0), 2) if camp["target_ocv"] > 0 else 0.0
    
    parts_res = supabase.table("participations").select("*").eq("campaign_id", campaign_id).execute()
    participations = parts_res.data or []
    
    enriched_editors = []
    pending_count = 0
    approved_count = 0
    rejected_count = 0
    
    ocv_val = campaign_ocv_value(bounty, camp["target_ocv"])
    
    for part in participations:
        ed_id = part["editor_id"]
        u_res = supabase.table("users").select("name, username, email, avatar_url").eq("user_id", ed_id).execute()
        u = u_res.data[0] if u_res.data else {}
        
        ed_cls = editor_clips.get(ed_id, [])
        ed_active_cls = [cl for cl in ed_cls if not cl.get("is_deleted")]
        ed_ocv = sum(float(cl.get("ocv") or 0.0) for cl in ed_active_cls)
        
        accepted_clips_count = len(ed_active_cls)
        rejected_clips_count = len([cl for cl in ed_cls if cl.get("is_deleted") or cl.get("status") == "REJECTED"])
        pending_clips_count = len([cl for cl in ed_cls if cl.get("status") == "PENDING"])
        
        review_status, wallet_status = map_payout_status_bypass(part.get("payout_status"), part.get("payment_reference"))
        
        if review_status == "PENDING":
            pending_count += 1
        elif review_status == "APPROVED":
            approved_count += 1
        elif review_status == "REJECTED":
            rejected_count += 1
            
        expected_reward = calculate_editor_payout(
            editor_valid_ocv=ed_ocv,
            total_campaign_ocv=total_campaign_ocv,
            campaign_bounty_pool=bounty,
            max_payout_cap=max_cap,
            editor_id=ed_id
        )
        contribution_pct = round((ed_ocv / total_campaign_ocv * 100.0), 2) if total_campaign_ocv > 0 else 0.0
        
        rejection_reason = part.get("rejection_reason")
                
        enriched_editors.append({
            "participation_id": part["participation_id"],
            "editor_id": ed_id,
            "rank": part.get("rank") or 0,
            "name": u.get("name") or u.get("username") or "Unknown Editor",
            "username": u.get("username") or "unknown",
            "email": u.get("email") or "",
            "avatar_url": u.get("avatar_url") or "",
            "ocv_generated": round(ed_ocv, 2),
            "contribution_pct": contribution_pct,
            "expected_reward": expected_reward,
            "projected_earning_inr": expected_reward,
            "clip_count": len(ed_cls),
            "accepted_clips": accepted_clips_count,
            "rejected_clips": rejected_clips_count,
            "pending_clips": pending_clips_count,
            "review_status": review_status,
            "wallet_status": wallet_status,
            "rejection_reason": rejection_reason or "",
            "clips": ed_cls
        })
        
    enriched_editors.sort(key=lambda x: x["rank"] if x["rank"] else 999)
    
    camp["total_editors"] = len(participations)
    camp["pending_reviews"] = pending_count
    camp["approved_editors"] = approved_count
    camp["rejected_editors"] = rejected_count
    
    return {
        "campaign": camp,
        "editors": enriched_editors
    }

@router.post("/admin/settlements/{campaign_id}/review")
async def admin_review_editor(
    campaign_id: str,
    payload: SettlementReviewIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    camp_res = supabase.table("campaigns").select("status, escrow_order_id").eq("campaign_id", campaign_id).single().execute()
    camp_data = camp_res.data
    if camp_data:
        mapped_camp = map_db_campaign(camp_data)
        if mapped_camp.get("status") in ("COMPLETED", "CANCELLED"):
            raise HTTPException(400, "Campaign review is locked because the campaign settlement is completed.")

    status = payload.status.upper()
    if status not in ("APPROVED", "REJECTED", "PENDING"):
        raise HTTPException(400, "Invalid review status. Expected APPROVED, REJECTED, or PENDING.")
        
    if status == "REJECTED" and not payload.rejection_reason:
        raise HTTPException(400, "Rejection reason is required when status is REJECTED")
        
    part_res = supabase.table("participations")\
        .select("participation_id")\
        .eq("campaign_id", campaign_id)\
        .eq("editor_id", payload.editor_id)\
        .execute()
    if not part_res.data:
        raise HTTPException(404, "Participation record not found")
        
    upd = {
        "payout_status": "PENDING",
        "payment_reference": status if status != "PENDING" else None,
        "rejection_reason": payload.rejection_reason if status == "REJECTED" else None
    }
    
    try:
        res = supabase.table("participations")\
            .update(upd)\
            .eq("campaign_id", campaign_id)\
            .eq("editor_id", payload.editor_id)\
            .execute()
        if hasattr(res, "error") and res.error:
            raise Exception(str(res.error))
    except Exception as e:
        err_str = str(e)
        if "column" in err_str or "rejection_reason" in err_str or "PGRST205" in err_str or "Could not find" in err_str:
            upd.pop("rejection_reason", None)
            if status == "REJECTED" and payload.rejection_reason:
                upd["payment_reference"] = "REJECTED"
            supabase.table("participations")\
                .update(upd)\
                .eq("campaign_id", campaign_id)\
                .eq("editor_id", payload.editor_id)\
                .execute()
        else:
            raise HTTPException(400, f"Failed to update review due to database issue: {e}")
        
    return {"ok": True, "message": f"Editor status updated to {status}"}

@router.post("/admin/settlements/{campaign_id}/clips/{clip_id}/review")
async def admin_review_clip(
    campaign_id: str,
    clip_id: str,
    payload: ClipReviewIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    camp_res = supabase.table("campaigns").select("status, escrow_order_id").eq("campaign_id", campaign_id).single().execute()
    camp_data = camp_res.data
    if camp_data:
        mapped_camp = map_db_campaign(camp_data)
        if mapped_camp.get("status") in ("COMPLETED", "CANCELLED"):
            raise HTTPException(400, "Campaign review is locked because the campaign settlement is completed.")

    status = payload.status.upper()
    if status not in ("APPROVED", "REJECTED", "PENDING"):
        raise HTTPException(400, "Invalid review status. Expected APPROVED, REJECTED, or PENDING.")
        
    if status == "REJECTED" and not payload.rejection_reason:
        raise HTTPException(400, "Rejection reason is required when status is REJECTED")
        
    clip_res = supabase.table("clips").select("*").eq("clip_id", clip_id).eq("campaign_id", campaign_id).execute()
    if not clip_res.data:
        raise HTTPException(404, "Clip not found for this campaign")
    clip = clip_res.data[0]
    
    yt_meta = clip.get("yt_meta") or {}
    if not isinstance(yt_meta, dict):
        yt_meta = {}
        
    if status == "REJECTED":
        yt_meta["rejection_reason"] = payload.rejection_reason
        upd = {
            "status": "REJECTED",
            "is_deleted": True,
            "yt_meta": yt_meta,
            "deleted_at": now_iso()
        }
    elif status == "APPROVED":
        yt_meta.pop("rejection_reason", None)
        upd = {
            "status": "APPROVED",
            "is_deleted": False,
            "yt_meta": yt_meta,
            "deleted_at": None
        }
    else:
        yt_meta.pop("rejection_reason", None)
        upd = {
            "status": "PENDING",
            "is_deleted": False,
            "yt_meta": yt_meta,
            "deleted_at": None
        }
        
    supabase.table("clips").update(upd).eq("clip_id", clip_id).execute()
    return {"ok": True, "clip_id": clip_id, "status": status}

@router.post("/admin/settlements/{campaign_id}/finalize")
async def admin_finalize_settlement(
    campaign_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    camp_res = supabase.table("campaigns").select("*").eq("campaign_id", campaign_id).single().execute()
    campaign = camp_res.data
    if not campaign:
        raise HTTPException(404, "Campaign not found")
    campaign = map_db_campaign(campaign)
    
    if campaign.get("status") == "COMPLETED" or campaign.get("escrow_order_id") == "COMPLETED":
        raise HTTPException(400, "Campaign settlement has already been completed.")
        
    if campaign.get("status") != "PENDING_REVIEW":
        raise HTTPException(400, "Campaign must be in PENDING_REVIEW status to finalize settlement")
        
    parts_res = supabase.table("participations").select("*").eq("campaign_id", campaign_id).execute()
    participations = parts_res.data or []
    
    for p in participations:
        review_st, _ = map_payout_status_bypass(p.get("payout_status"), p.get("payment_reference"))
        if review_st == "PENDING":
            raise HTTPException(400, "All editors must be reviewed (Approved or Rejected) before finalizing settlement")
            
    clips_res = supabase.table("clips").select("editor_id,ocv").eq("campaign_id", campaign_id).eq("is_deleted", False).execute()
    clips = clips_res.data or []
    editor_ocv = {}
    for cl in clips:
        ed_id = cl["editor_id"]
        editor_ocv[ed_id] = editor_ocv.get(ed_id, 0.0) + float(cl.get("ocv") or 0.0)
        
    total_campaign_ocv = sum(editor_ocv.values())
    bounty = float(campaign.get("bounty_pool") or 0.0)
    max_cap = get_campaign_max_payout_cap(campaign)
    
    approved_list = []
    rejected_list = []
    total_paid = 0.0
    
    for p in participations:
        ed_id = p["editor_id"]
        review_st, _ = map_payout_status_bypass(p.get("payout_status"), p.get("payment_reference"))
        
        if review_st == "APPROVED":
            ed_ocv = editor_ocv.get(ed_id, 0.0)
            amount = calculate_editor_payout(
                editor_valid_ocv=ed_ocv,
                total_campaign_ocv=total_campaign_ocv,
                campaign_bounty_pool=bounty,
                max_payout_cap=max_cap,
                editor_id=ed_id
            )
            approved_list.append({
                "editor_id": ed_id,
                "participation_id": p["participation_id"],
                "amount": amount
            })
            total_paid += amount
        elif review_st == "REJECTED":
            rejected_list.append(ed_id)
            
    settlement_id = new_id("set")
    
    try:
        rpc_payload = {
            "p_campaign_id": campaign_id,
            "p_admin_id": user["user_id"],
            "p_settlement_id": settlement_id,
            "p_approved_editors": approved_list,
            "p_rejected_editors": rejected_list
        }
        res = supabase.rpc("finalize_settlement_v2", rpc_payload).execute()
        if hasattr(res, "error") and res.error:
            raise Exception(str(res.error))
            
        logger.info(f"Settlement RPC finalized successfully: {res.data}")
        add_notification(
            user_id=campaign.get("creator_id"),
            n_type="SETTLEMENT_COMPLETED",
            title="Settlement Completed",
            description=f"Settlement for campaign '{campaign.get('title')}' is now complete.",
            related_entity={"type": "campaign", "id": campaign_id}
        )
        for item in approved_list:
            add_notification(
                user_id=item["editor_id"],
                n_type="WALLET_CREDITED",
                title="Wallet Credited",
                description=f"Your wallet has been credited with ₹{item['amount']:.2f} for campaign '{campaign.get('title')}'!",
                related_entity={"type": "wallet"}
            )
        return {
            "ok": True,
            "settlement_id": settlement_id,
            "total_paid": total_paid,
            "approved_editors_count": len(approved_list),
            "rejected_editors_count": len(rejected_list)
        }
        
    except Exception as rpc_err:
        logger.warning(f"RPC settlement failed or missing: {rpc_err}. Falling back to Python transaction logic.")
        
        approved_editor_ids = [item["editor_id"] for item in approved_list]
        original_balances = {}
        for ed_id in approved_editor_ids:
            u_res = supabase.table("users").select("wallet_balance, total_earnings").eq("user_id", ed_id).single().execute()
            original_balances[ed_id] = u_res.data
            
        success_payouts = []
        try:
            for item in approved_list:
                ed_id = item["editor_id"]
                amt = item["amount"]
                orig = original_balances[ed_id]
                new_bal = round(float(orig.get("wallet_balance") or 0.0) + amt, 2)
                new_earn = round(float(orig.get("total_earnings") or 0.0) + amt, 2)
                
                supabase.table("users").update({"wallet_balance": new_bal, "total_earnings": new_earn}).eq("user_id", ed_id).execute()
                success_payouts.append(ed_id)
                
                tx = {
                    "tx_id": new_id("tx"),
                    "user_id": ed_id,
                    "type": "SETTLEMENT",
                    "amount": amt,
                    "campaign_id": campaign_id,
                    "description": f"Settlement reward for campaign {campaign_id}. Settlement ID: {settlement_id}",
                    "razorpay_payment_id": settlement_id,
                    "created_at": now_iso()
                }
                try:
                    supabase.table("transactions").insert(tx).execute()
                except Exception as tx_err:
                    tx_err_str = str(tx_err)
                    if "constraint" in tx_err_str or "transactions_type_check" in tx_err_str or "23514" in tx_err_str:
                        tx["type"] = "PAYOUT"
                        supabase.table("transactions").insert(tx).execute()
                    else:
                        raise tx_err
                
                supabase.table("participations").update({
                    "payout_status": "COMPLETED",
                    "payment_reference": "APPROVED",
                    "payout_amount": amt,
                    "paid_at": now_iso()
                }).eq("participation_id", item["participation_id"]).execute()
                
            for ed_id in rejected_list:
                supabase.table("participations").update({
                    "payout_status": "COMPLETED",
                    "payment_reference": "REJECTED",
                    "payout_amount": 0.00
                }).eq("campaign_id", campaign_id).eq("editor_id", ed_id).execute()
                
            supabase.table("campaigns").update({"status": "COMPLETED"}).eq("campaign_id", campaign_id).execute()
                
            settlement_rec = {
                "settlement_id": settlement_id,
                "campaign_id": campaign_id,
                "admin_id": user["user_id"],
                "approved_editors": len(approved_list),
                "rejected_editors": len(rejected_list),
                "total_paid": total_paid,
                "created_at": now_iso(),
                "metadata": {
                    "approved_editors_list": approved_list,
                    "rejected_editors_list": rejected_list
                }
            }
            try:
                supabase.table("settlements").insert(settlement_rec).execute()
            except Exception as se:
                logger.warning(f"Could not insert settlement report: {se}")
                
        except Exception as err:
            logger.error(f"Settlement failed. Rolling back changes: {err}")
            for ed_id in success_payouts:
                orig = original_balances[ed_id]
                supabase.table("users").update({
                    "wallet_balance": orig["wallet_balance"],
                    "total_earnings": orig["total_earnings"]
                }).eq("user_id", ed_id).execute()
                
            supabase.table("transactions").delete().eq("razorpay_payment_id", settlement_id).execute()
            
            for item in approved_list:
                supabase.table("participations").update({
                    "payout_status": "PENDING",
                    "payment_reference": "APPROVED"
                }).eq("campaign_id", campaign_id).eq("editor_id", item["editor_id"]).execute()
            for ed_id in rejected_list:
                supabase.table("participations").update({
                    "payout_status": "PENDING",
                    "payment_reference": "REJECTED"
                }).eq("campaign_id", campaign_id).eq("editor_id", ed_id).execute()
                
            raise HTTPException(400, f"Settlement failed and was rolled back: {err}")
            
    add_notification(
        user_id=campaign.get("creator_id"),
        n_type="SETTLEMENT_COMPLETED",
        title="Settlement Completed",
        description=f"Settlement for campaign '{campaign.get('title')}' is now complete.",
        related_entity={"type": "campaign", "id": campaign_id}
    )
    for item in approved_list:
        add_notification(
            user_id=item["editor_id"],
            n_type="WALLET_CREDITED",
            title="Wallet Credited",
            description=f"Your wallet has been credited with ₹{item['amount']:.2f} for campaign '{campaign.get('title')}'!",
            related_entity={"type": "wallet"}
        )
    return {
        "ok": True,
        "settlement_id": settlement_id,
        "total_paid": total_paid,
        "approved_editors_count": len(approved_list),
        "rejected_editors_count": len(rejected_list)
    }

@router.get("/admin/settlement-reports")
async def list_settlement_reports(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    try:
        res = supabase.table("settlements").select("*").order("created_at", desc=True).execute()
        reports = res.data or []
    except Exception as e:
        logger.warning(f"settlements table read failed: {e}")
        reports = []
        
    enriched = []
    for r in reports:
        camp_res = supabase.table("campaigns").select("title, creator_id, bounty_pool").eq("campaign_id", r["campaign_id"]).single().execute()
        camp = camp_res.data
        if not camp:
            continue
            
        creator_res = supabase.table("users").select("name, username").eq("user_id", camp["creator_id"]).execute()
        creator = creator_res.data[0] if creator_res.data else {}
        
        r["campaign_title"] = camp["title"]
        r["campaign_budget"] = camp["bounty_pool"]
        r["creator_name"] = creator.get("name") or creator.get("username") or "Unknown"
        
        admin_res = supabase.table("users").select("name, username").eq("user_id", r["admin_id"]).execute()
        admin = admin_res.data[0] if admin_res.data else {}
        r["admin_name"] = admin.get("name") or admin.get("username") or "Admin"
        
        enriched.append(r)
        
    return enriched


class AdminApproveDepositIn(BaseModel):
    campaign_id: str
    utr_number: str

@router.post("/admin/approve-deposit")
async def admin_approve_deposit(
    payload: AdminApproveDepositIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    camp_resp = supabase.table("campaigns").select("*").eq("campaign_id", payload.campaign_id).single().execute()
    campaign = camp_resp.data
    if not campaign:
        raise HTTPException(404, "Campaign not found")
        
    if campaign.get("status") != "PENDING_PAYMENT":
        raise HTTPException(400, "Campaign is not pending payment")
        
    bounty = float(campaign.get("bounty_pool") or 0.0)
    fee_pct = 15.0
    fee_amt = round(bounty * (fee_pct / 100.0), 2)
    
    now = datetime.now(timezone.utc)
    from datetime import timedelta
    try:
        start_dt = datetime.fromisoformat(campaign["start_date"].replace("Z", "+00:00"))
        end_dt = datetime.fromisoformat(campaign["end_date"].replace("Z", "+00:00"))
        duration = end_dt - start_dt
    except Exception:
        duration = timedelta(days=14)
        
    new_end = now + duration

    upd = {
        "status": "ACTIVE",
        "escrow_funded": True,
        "platform_fee_percent": fee_pct,
        "platform_fee_amount": fee_amt,
        "net_pool": bounty,
        "start_date": now.isoformat(),
        "end_date": new_end.isoformat(),
        "published_at": now.isoformat()
    }
    supabase.table("campaigns").update(upd).eq("campaign_id", payload.campaign_id).execute()
    
    pay_rec = {
        "payment_id": new_id("pay"),
        "campaign_id": payload.campaign_id,
        "creator_id": campaign["creator_id"],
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
    except Exception as e:
        logger.warning(f"Could not insert payment record: {e}")
        
    add_notification(
        user_id=campaign["creator_id"],
        n_type="CAMPAIGN_STARTED",
        title="Campaign Payment Approved",
        description=f"Your deposit (UTR: {payload.utr_number}) for campaign '{campaign.get('title')}' has been verified. The campaign is now active.",
        related_entity={"type": "campaign", "id": payload.campaign_id}
    )
    return {"ok": True, "campaign_id": payload.campaign_id, "status": "ACTIVE"}

class AdminRejectDepositIn(BaseModel):
    campaign_id: str
    reason: str

@router.post("/admin/reject-deposit")
async def admin_reject_deposit(
    payload: AdminRejectDepositIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    camp_resp = supabase.table("campaigns").select("*").eq("campaign_id", payload.campaign_id).single().execute()
    campaign = camp_resp.data
    if not campaign:
        raise HTTPException(404, "Campaign not found")
        
    supabase.table("campaigns").update({
        "status": "REJECTED",
        "payment_notes": payload.reason
    }).eq("campaign_id", payload.campaign_id).execute()
    
    add_notification(
        user_id=campaign["creator_id"],
        n_type="CAMPAIGN_FAILED",
        title="Campaign Payment Rejected",
        description=f"Your deposit for campaign '{campaign.get('title')}' was rejected. Reason: {payload.reason}",
        related_entity={"type": "campaign", "id": payload.campaign_id}
    )
    return {"ok": True, "campaign_id": payload.campaign_id, "status": "REJECTED"}

class AdminCompleteWithdrawalIn(BaseModel):
    withdrawal_id: str
    admin_utr: str

@router.post("/admin/complete-withdrawal")
async def admin_complete_withdrawal(
    payload: AdminCompleteWithdrawalIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    wd_resp = supabase.table("withdrawals").select("*").eq("withdrawal_id", payload.withdrawal_id).single().execute()
    withdrawal = wd_resp.data
    if not withdrawal:
        raise HTTPException(404, "Withdrawal not found")
        
    supabase.table("withdrawals").update({
        "status": "completed",
        "admin_utr": payload.admin_utr
    }).eq("withdrawal_id", payload.withdrawal_id).execute()
    
    editor_resp = supabase.table("users").select("total_withdrawn").eq("user_id", withdrawal["user_id"]).single().execute()
    editor = editor_resp.data
    if editor:
        total = round(float(editor.get("total_withdrawn") or 0) + float(withdrawal.get("amount") or 0), 2)
        supabase.table("users").update({"total_withdrawn": total}).eq("user_id", withdrawal["user_id"]).execute()
        
    add_notification(
        user_id=withdrawal["user_id"],
        n_type="WITHDRAWAL_SUCCESSFUL",
        title="Withdrawal Completed",
        description=f"Your withdrawal of ₹{withdrawal['amount']} has been completed. UTR: {payload.admin_utr}",
        related_entity={"type": "wallet"}
    )
    return {"ok": True, "withdrawal_id": payload.withdrawal_id, "status": "completed"}

class AdminRejectWithdrawalIn(BaseModel):
    withdrawal_id: str
    reason: str

@router.post("/admin/reject-withdrawal")
async def admin_reject_withdrawal(
    payload: AdminRejectWithdrawalIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    
    wd_resp = supabase.table("withdrawals").select("*").eq("withdrawal_id", payload.withdrawal_id).single().execute()
    withdrawal = wd_resp.data
    if not withdrawal:
        raise HTTPException(404, "Withdrawal not found")
        
    supabase.table("withdrawals").update({
        "status": "rejected"
    }).eq("withdrawal_id", payload.withdrawal_id).execute()
    
    editor_resp = supabase.table("users").select("wallet_balance").eq("user_id", withdrawal["user_id"]).single().execute()
    editor = editor_resp.data
    if editor:
        bal = round(float(editor.get("wallet_balance") or 0) + float(withdrawal.get("amount") or 0), 2)
        supabase.table("users").update({"wallet_balance": bal}).eq("user_id", withdrawal["user_id"]).execute()
        
    add_notification(
        user_id=withdrawal["user_id"],
        n_type="WITHDRAWAL_FAILED",
        title="Withdrawal Rejected",
        description=f"Your withdrawal of ₹{withdrawal['amount']} was rejected. Reason: {payload.reason}. Funds restored to wallet.",
        related_entity={"type": "wallet"}
    )
    return {"ok": True, "withdrawal_id": payload.withdrawal_id, "status": "rejected"}

class SettlePayoutIn(BaseModel):
    payout_id: str
    bank_utr: str

@router.get("/admin/pending-payouts")
async def admin_get_pending_payouts(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")

    resp = (
        supabase.table("payouts")
        .select("*")
        .in_("status", ["pending_transfer", "PENDING"])
        .order("created_at", desc=True)
        .execute()
    )
    payout_rows = resp.data or []
    if not payout_rows:
        return []

    editor_ids = list({p["editor_id"] for p in payout_rows if p.get("editor_id")})
    user_map = {}
    if editor_ids:
        u_resp = supabase.table("users").select("user_id,name,username,email,upi_id,payout_upi,socials").in_("user_id", editor_ids).execute()
        for u in (u_resp.data or []):
            user_map[u["user_id"]] = u

    camp_ids = list({p["campaign_id"] for p in payout_rows if p.get("campaign_id")})
    camp_map = {}
    if camp_ids:
        c_resp = supabase.table("campaigns").select("campaign_id,title").in_("campaign_id", camp_ids).execute()
        for c in (c_resp.data or []):
            camp_map[c["campaign_id"]] = c

    results = []
    for p in payout_rows:
        ed = user_map.get(p.get("editor_id")) or {}
        camp = camp_map.get(p.get("campaign_id")) or {}
        ed_upi = p.get("upi_id") or ed.get("upi_id") or ed.get("payout_upi") or (ed.get("socials") or {}).get("bank_details", {}).get("upi_id") or ""
        results.append({
            "payout_id": p["payout_id"],
            "campaign_id": p.get("campaign_id"),
            "campaign_title": camp.get("title") or "Campaign",
            "editor_id": p.get("editor_id"),
            "editor_name": ed.get("name") or ed.get("username") or "Editor",
            "editor_email": ed.get("email") or "",
            "upi_id": ed_upi,
            "ocv_generated": float(p.get("ocv_generated") or 0.0),
            "amount": float(p.get("amount") or 0.0),
            "status": "pending_transfer" if p.get("status") in ("pending_transfer", "PENDING") else p.get("status"),
            "created_at": p.get("created_at")
        })
    return results

@router.post("/admin/settle-payout")
async def admin_settle_payout(
    payload: SettlePayoutIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")

    if not payload.bank_utr or not payload.bank_utr.strip():
        raise HTTPException(400, "Bank UTR number is required")

    p_resp = supabase.table("payouts").select("*").eq("payout_id", payload.payout_id).single().execute()
    payout = p_resp.data
    if not payout:
        raise HTTPException(404, "Payout record not found")

    if payout.get("status") in ("completed", "COMPLETED"):
        return {"ok": True, "success": True, "message": "Payout already completed", "payout": payout}

    amount = float(payout.get("amount") or 0.0)
    editor_id = payout.get("editor_id")
    utr_clean = payload.bank_utr.strip()
    now_ts = now_iso()

    # 1. Update the 'payouts' table row
    try:
        supabase.table("payouts").update({
            "status": "completed",
            "bank_utr": utr_clean,
            "paid_at": now_ts
        }).eq("payout_id", payload.payout_id).execute()
    except Exception as e:
        if "23514" in str(e) or "constraint" in str(e):
            supabase.table("payouts").update({
                "status": "COMPLETED",
                "bank_utr": utr_clean,
                "paid_at": now_ts
            }).eq("payout_id", payload.payout_id).execute()
        else:
            raise

    # 2. In 'users', adjust pending_payout = pending_payout - amount, and total_earnings = total_earnings + amount
    if editor_id:
        ed_resp = supabase.table("users").select("pending_payout,total_earnings,wallet_balance").eq("user_id", editor_id).single().execute()
        ed_data = ed_resp.data or {}
        cur_pending = float(ed_data.get("pending_payout") or 0.0)
        cur_earnings = float(ed_data.get("total_earnings") or 0.0)

        new_pending = max(0.0, round(cur_pending - amount, 2))
        new_earnings = round(cur_earnings + amount, 2)

        supabase.table("users").update({
            "pending_payout": new_pending,
            "total_earnings": new_earnings
        }).eq("user_id", editor_id).execute()

        add_notification(
            user_id=editor_id,
            n_type="PAYOUT_SETTLED",
            title="UPI Payout Completed",
            description=f"Your payout of ₹{amount:.2f} has been transferred. Bank UTR: {utr_clean}.",
            related_entity={"type": "payout", "id": payload.payout_id}
        )

    return {
        "ok": True,
        "success": True,
        "payout_id": payload.payout_id,
        "bank_utr": utr_clean,
        "status": "completed",
        "paid_at": now_ts
    }

