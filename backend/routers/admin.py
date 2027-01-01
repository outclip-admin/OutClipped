# backend/routers/admin.py
import uuid
import logging
from datetime import datetime, timezone
from typing import Optional, List

from fastapi import APIRouter, Request, HTTPException, Cookie, Header
from pydantic import BaseModel

import deps
from deps import (
    logger, clean_doc, new_id, now_iso,
    clean_public_user, map_db_campaign, map_db_campaigns, campaign_ocv_value,
    enrich_campaign_ocv_metrics, add_notification, CampaignStatusIn, WithdrawalStatusIn,
    ApprovalDecisionIn, FundingDecisionIn, PayEditorIn
)
from services.settlement import (
    calculate_editor_payout,
    calculate_campaign_settlement_distribution,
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

from routers.admin_moderation import (  # noqa: E402
    PENDING_QUEUE_STATUSES,
    admin_approval_decision,
    admin_list_campaigns,
    admin_list_creators,
    admin_list_editors,
    admin_overview,
    admin_suspend_user,
    get_pending_campaigns,
    router as admin_moderation_router,
)
from routers.admin_reviews import (  # noqa: E402
    ClipReviewIn,
    SettlementReviewIn,
    admin_get_settlement_workspace,
    admin_list_pending_reviews,
    admin_review_clip,
    admin_review_editor,
    admin_settlement_queue,
    list_settlement_reports,
    map_payout_status_bypass,
    router as admin_reviews_router,
)

router = APIRouter(prefix="/api", tags=["admin"])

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
        # done by freebuff: include fee and UTR fields so the admin queue shows the correct payable total
        .select("campaign_id,title,creator_id,bounty_pool,platform_fee_amount,payment_utr,funding_submitted_at,escrow_order_id,created_at,status")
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
            "platform_fee_amount": c.get("platform_fee_amount"),
            "payment_utr": c.get("payment_utr"),
            "funding_submitted_at": c.get("funding_submitted_at"),
            # done by freebuff: keep the finance reference when no UPI UTR exists yet
            "funding_reference": c.get("payment_utr") or c.get("escrow_order_id"),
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

        bounty = float(campaign.get("bounty_pool") or 0.0)
        # done by freebuff: bounty_pool is the editor pool; the 15% fee is the rest of the creator's budget
        fee_amt = float(
            campaign.get("platform_fee_amount")
            if campaign.get("platform_fee_amount") is not None
            else round(bounty * 0.15 / 0.85, 2)
        )
        total_payable = bounty + fee_amt
        utr = (campaign.get("payment_utr") or campaign.get("funding_reference") or "").strip()

        now = datetime.now(timezone.utc)
        upd = {
            "escrow_funded": True,
            "status": "PENDING_APPROVAL",
            "net_pool": bounty,
            "funded_at": now.isoformat(),
            "start_date": now.isoformat(),
            "end_date": None
        }
        if utr:
            upd["payment_utr"] = utr
    else:
        upd = {"status": "DRAFT", "escrow_funded": False}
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
        
        try:
            for item in approved_list:
                ed_id = item["editor_id"]
                amt = item["amount"]
                u_res = supabase.table("users").select("total_earnings").eq("user_id", ed_id).single().execute()
                orig = u_res.data or {}
                new_earn = round(float(orig.get("total_earnings") or 0.0) + amt, 2)
                supabase.table("users").update({"total_earnings": new_earn}).eq("user_id", ed_id).execute()

                existing_ledger = (
                    supabase.table("payout_ledger")
                    .select("payout_id")
                    .eq("campaign_id", campaign_id)
                    .eq("editor_id", ed_id)
                    .execute()
                )
                if not (existing_ledger.data or []):
                    supabase.table("payout_ledger").insert({
                        "payout_id": new_id("pay"),
                        "campaign_id": campaign_id,
                        "editor_id": ed_id,
                        "settlement_id": settlement_id,
                        "amount_inr": amt,
                        "status": "READY_FOR_PAYOUT",
                        "created_at": now_iso(),
                    }).execute()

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
            logger.error(f"Settlement failed: {err}")
            raise HTTPException(500, f"Settlement failed: {err}")
                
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
    fee_pct = float(campaign.get("platform_fee_percent") or 15.0)
    # done by freebuff: bounty_pool is the editor pool; use the stored fee or the 15/85 split
    fee_amt = float(
        campaign.get("platform_fee_amount")
        if campaign.get("platform_fee_amount") is not None
        else round(bounty * fee_pct / (100.0 - fee_pct), 2)
    )
    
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
        # done by freebuff: campaign_amount is the creator's total budget (editor pool + platform fee)
        "campaign_amount": round(bounty + fee_amt, 2),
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


class MarkLedgerPaidIn(BaseModel):
    payout_utr: str


@router.get("/admin/payouts")
async def admin_list_payout_ledger(
    status: Optional[str] = None,
    request: Request = None,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    q = supabase.table("payout_ledger").select("*").order("created_at", desc=True)
    if status:
        q = q.eq("status", status.strip().upper())
    try:
        res = q.execute()
        rows = res.data or []
    except Exception as e:
        logger.warning(f"payout_ledger query failed (migration may not be applied yet): {e}")
        return []

    ed_ids = sorted({r.get("editor_id") for r in rows if r.get("editor_id")})
    camp_ids = sorted({r.get("campaign_id") for r in rows if r.get("campaign_id")})
    editors_map = {}
    if ed_ids:
        ed_res = supabase.table("users").select("user_id, name, display_name, username, upi_id, payout_upi, bank_details").in_("user_id", ed_ids).execute()
        editors_map = {u.get("user_id"): u for u in (ed_res.data or [])}
    camps_map = {}
    if camp_ids:
        c_res = supabase.table("campaigns").select("campaign_id, title").in_("campaign_id", camp_ids).execute()
        camps_map = {c.get("campaign_id"): c for c in (c_res.data or [])}

    out = []
    for r in rows:
        ed = editors_map.get(r.get("editor_id")) or {}
        camp = camps_map.get(r.get("campaign_id")) or {}
        out.append({
            **r,
            "editor_name": ed.get("display_name") or ed.get("name") or ed.get("username") or "Unknown Editor",
            "editor_username": ed.get("username") or "",
            "upi_id": (ed.get("bank_details") or {}).get("upi_id") or ed.get("upi_id") or ed.get("payout_upi"),
            "bank_details": ed.get("bank_details") or {},
            "campaign_title": camp.get("title") or r.get("campaign_id"),
        })
    return out


@router.post("/admin/payouts/{payout_id}/mark-paid")
async def admin_mark_payout_paid(
    payout_id: str,
    payload: MarkLedgerPaidIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    utr = (payload.payout_utr or "").strip()
    if len(utr) < 6:
        raise HTTPException(400, "Valid payout_utr is required")
    res = supabase.table("payout_ledger").select("*").eq("payout_id", payout_id).single().execute()
    row = res.data if hasattr(res, "data") else None
    if not row:
        raise HTTPException(404, "Payout ledger row not found")
    if row.get("status") == "PAID":
        raise HTTPException(400, "Payout is already marked PAID")
    paid_at = now_iso()
    supabase.table("payout_ledger").update({
        "status": "PAID",
        "payout_utr": utr,
        "paid_at": paid_at,
    }).eq("payout_id", payout_id).execute()
    return {"ok": True, "payout_id": payout_id, "status": "PAID", "payout_utr": utr, "paid_at": paid_at}


# done by freebuff — creator application review (Applications tab)
class CreatorApplicationDecisionIn(BaseModel):
    status: str  # APPROVED | REJECTED


@router.get("/admin/creator-applications")
async def admin_list_creator_applications(
    status: Optional[str] = "PENDING",
    request: Request = None,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    try:
        q = supabase.table("creator_applications").select("*").order("created_at", desc=True)
        status_clean = (status or "").strip().upper()
        if status_clean and status_clean != "ALL":
            q = q.eq("status", status_clean)
        res = q.limit(500).execute()
        return res.data or []
    except Exception as e:
        logger.warning(f"creator_applications query failed: {e}")
        raise HTTPException(503, "Creator applications could not be loaded.")


@router.post("/admin/creator-applications/{application_id}/status")
async def admin_set_creator_application_status(
    application_id: str,
    payload: CreatorApplicationDecisionIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "ADMIN")
    new_status = (payload.status or "").strip().upper()
    if new_status not in {"APPROVED", "REJECTED"}:
        raise HTTPException(400, "Invalid status. Must be APPROVED or REJECTED.")
    res = supabase.table("creator_applications").select("*").eq("application_id", application_id).execute()
    row = (res.data or [None])[0]
    if not row:
        raise HTTPException(404, "Application not found")
    if str(row.get("status") or "").upper() != "PENDING":
        raise HTTPException(400, "Application has already been reviewed")
    supabase.table("creator_applications").update({"status": new_status}).eq("application_id", application_id).execute()
    return {"ok": True, "application_id": application_id, "status": new_status, "email": row.get("email")}


router.include_router(admin_moderation_router)
router.include_router(admin_reviews_router)


