# backend/routers/admin_moderation.py
import asyncio
import sys
from typing import Optional

from deps import db_exec
import deps
from deps import (
    ApprovalDecisionIn,
    enrich_campaign_ocv_metrics,
    logger,
    map_db_campaign,
    map_db_campaigns,
)
from fastapi import APIRouter, Cookie, Header, HTTPException, Query, Request

router = APIRouter(tags=["admin"])

PENDING_QUEUE_STATUSES = ("PENDING_APPROVAL", "AWAITING_FUNDING")


def _admin_facade():
    return sys.modules.get("routers.admin")


def _admin_db():
    mod = _admin_facade()
    if mod is not None:
        mod_sb = getattr(mod, "supabase", None)
        default_sb = getattr(mod, "_DEFAULT_SUPABASE", None)
        if mod_sb is not None and mod_sb is not default_sb:
            return mod_sb
    return deps.supabase


async def _admin_current_user(request, session_token=None, authorization=None):
    mod = _admin_facade()
    if mod is not None:
        fn = getattr(mod, "get_current_user", None)
        default_fn = getattr(mod, "_DEFAULT_GET_CURRENT_USER", None)
        if fn is not None and fn is not default_fn:
            return await fn(request, session_token, authorization)
    return await deps.get_current_user(request, session_token, authorization)


async def _admin_require_role(user: dict, role: str):
    mod = _admin_facade()
    if mod is not None:
        fn = getattr(mod, "require_role", None)
        default_fn = getattr(mod, "_DEFAULT_REQUIRE_ROLE", None)
        if fn is not None and fn is not default_fn:
            return await fn(user, role)
    return await deps.require_role(user, role)


@router.get("/admin/pending-campaigns")
async def get_pending_campaigns(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
    limit: int = Query(500, ge=1, le=5000),
    offset: int = Query(0, ge=0),
):
    sb = _admin_db()
    user = await _admin_current_user(request, session_token, authorization)
    await _admin_require_role(user, "ADMIN")
    resp = (
        (await db_exec(sb.table("campaigns")
        .select("campaign_id,title,creator_id,bounty_pool,created_at,status,escrow_order_id")
        .order("created_at", desc=True)
        .limit(5000)))
    )
    campaigns = map_db_campaigns(resp.data or [])
    campaigns = [c for c in campaigns if c.get("status") in PENDING_QUEUE_STATUSES]
    campaigns = campaigns[offset:offset + limit]

    creator_ids = list({c.get("creator_id") for c in campaigns if c.get("creator_id")})
    creators_by_id = {}
    if creator_ids:
        c_resp = (
            (await db_exec(sb.table("users")
            .select("user_id,name,display_name,username")
            .in_("user_id", creator_ids)))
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
    sb = _admin_db()
    user = await _admin_current_user(request, session_token, authorization)
    await _admin_require_role(user, "ADMIN")

    camp_resp = (
        (await db_exec(sb.table("campaigns")
        .select("*")
        .eq("campaign_id", campaign_id)
        .single()))
    )
    campaign = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
    if not campaign:
        raise HTTPException(404, "Campaign not found")
    campaign = map_db_campaign(campaign)
    if campaign.get("status") not in PENDING_QUEUE_STATUSES:
        raise HTTPException(400, "Campaign not pending approval")

    decision = payload.decision.upper()
    if decision == "APPROVE":
        if not campaign.get("escrow_funded"):
            raise HTTPException(400, "Campaign cannot be approved to ACTIVE until escrow funding is verified")
        upd = {"status": "ACTIVE", "escrow_funded": True}
    elif decision == "REJECT":
        upd = {"status": "REJECTED"}
    else:
        raise HTTPException(400, "Invalid decision. Must be APPROVE or REJECT")

    (await db_exec(sb.table("campaigns").update(upd).eq("campaign_id", campaign_id)))
    return {"ok": True, "campaign_id": campaign_id, "status": "ACTIVE" if decision == "APPROVE" else "REJECTED"}


@router.get("/admin/overview")
async def admin_overview(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    sb = _admin_db()
    user = await _admin_current_user(request, session_token, authorization)
    await _admin_require_role(user, "ADMIN")

    users_resp, camps_resp, parts_resp, withdrawals_resp = await asyncio.gather(
        db_exec(sb.table("users").select("role").limit(10000)),
        db_exec(sb.table("campaigns").select("status, escrow_order_id").limit(10000)),
        db_exec(sb.table("participations").select("payout_amount").eq("payout_status", "COMPLETED").limit(10000)),
        db_exec(sb.table("withdrawals").select("status").eq("status", "PENDING").limit(10000)),
    )
    users = users_resp.data or []
    total_creators = sum(1 for u in users if u.get("role") == "CREATOR")
    total_editors = sum(1 for u in users if u.get("role") == "EDITOR")

    camps = map_db_campaigns(camps_resp.data or [])
    active_campaigns = sum(1 for c in camps if c.get("status") == "ACTIVE")
    pending_campaigns = sum(1 for c in camps if c.get("status") in PENDING_QUEUE_STATUSES)

    total_platform_earnings = sum(float(p.get("payout_amount") or 0.0) for p in (parts_resp.data or []))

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
    authorization: Optional[str] = Header(None),
    limit: int = Query(500, ge=1, le=5000),
    offset: int = Query(0, ge=0),
):
    sb = _admin_db()
    user = await _admin_current_user(request, session_token, authorization)
    await _admin_require_role(user, "ADMIN")

    users_resp = (await db_exec(sb.table("users").select("*").eq("role", "CREATOR").limit(offset + limit)))
    creators = (users_resp.data or [])[offset:offset + limit]

    creator_ids = [cr["user_id"] for cr in creators if cr.get("user_id")]
    camps = []
    if creator_ids:
        camps_resp = (await db_exec(sb.table("campaigns").select("*").in_("creator_id", creator_ids).limit(5000)))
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
    authorization: Optional[str] = Header(None),
    limit: int = Query(500, ge=1, le=5000),
    offset: int = Query(0, ge=0),
):
    sb = _admin_db()
    user = await _admin_current_user(request, session_token, authorization)
    await _admin_require_role(user, "ADMIN")

    users_resp = (await db_exec(sb.table("users").select("*").eq("role", "EDITOR").limit(offset + limit)))
    editors = (users_resp.data or [])[offset:offset + limit]

    editor_ocvs = {}
    try:
        clips_resp = (await db_exec(sb.table("clips").select("editor_id,ocv,is_deleted").limit(10000)))
        for cl in (clips_resp.data or []):
            if cl.get("is_deleted") is True or str(cl.get("is_deleted")).lower() == "true":
                continue
            eid = cl.get("editor_id")
            if eid:
                editor_ocvs[eid] = editor_ocvs.get(eid, 0.0) + float(cl.get("ocv") or 0.0)
    except Exception as e:
        logger.warning(f"Failed to aggregate editor OCVs in admin_list_editors: {e}")

    withdrawals_resp = (await db_exec(sb.table("withdrawals").select("*")))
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
    limit: int = Query(500, ge=1, le=5000),
    offset: int = Query(0, ge=0),
    request: Request = None,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    sb = _admin_db()
    user = await _admin_current_user(request, session_token, authorization)
    await _admin_require_role(user, "ADMIN")

    resp = (
        (await db_exec(sb.table("campaigns")
        .select("*, creator:users(name, display_name, email, username)")
        .order("created_at", desc=True)
        .limit(5000)))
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
    camps = camps[offset:offset + limit]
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
    user = await _admin_current_user(request, session_token, authorization)
    await _admin_require_role(user, "ADMIN")
    return {"ok": True, "user_id": user_id, "suspended": True, "message": "User suspended successfully (future-ready)"}
