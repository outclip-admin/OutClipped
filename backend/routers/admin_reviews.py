# backend/routers/admin_reviews.py
from typing import Optional

from deps import db_exec
from deps import campaign_ocv_value, logger, map_db_campaign, map_db_campaigns, now_iso
from fastapi import APIRouter, Cookie, Header, HTTPException, Query, Request
from pydantic import BaseModel
from routers.admin_moderation import _admin_current_user, _admin_db, _admin_require_role
from services.settlement import calculate_editor_payout, get_campaign_max_payout_cap

router = APIRouter(tags=["admin"])

ADMIN_LIST_MAX_ROWS = 5000


async def _users_by_id(sb, user_ids, columns: str) -> dict:
    """Batch-load users keyed by user_id with a single `.in_()` query."""
    ids = sorted({uid for uid in user_ids if uid})
    if not ids:
        return {}
    cols = columns if "user_id" in columns else f"user_id, {columns}"
    res = await db_exec(sb.table("users").select(cols).in_("user_id", ids))
    return {u.get("user_id"): u for u in (res.data or []) if isinstance(u, dict)}


class SettlementReviewIn(BaseModel):
    editor_id: str
    status: str
    rejection_reason: Optional[str] = None


class ClipReviewIn(BaseModel):
    status: str
    rejection_reason: Optional[str] = None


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


@router.get("/admin/settlement-queue")
async def admin_settlement_queue(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
    limit: int = Query(500, ge=1, le=ADMIN_LIST_MAX_ROWS),
    offset: int = Query(0, ge=0),
):
    sb = _admin_db()
    user = await _admin_current_user(request, session_token, authorization)
    await _admin_require_role(user, "ADMIN")
    resp = await db_exec(
        sb.table("campaigns")
        .select("campaign_id,title,creator_id,bounty_pool,status,escrow_order_id")
        .limit(ADMIN_LIST_MAX_ROWS)
    )
    campaigns = [c for c in map_db_campaigns(resp.data or []) if c.get("status") == "PENDING_REVIEW"]
    campaigns = campaigns[offset:offset + limit]
    creators = await _users_by_id(sb, [c.get("creator_id") for c in campaigns], "name, display_name")
    enriched = []
    for c in campaigns:
        c_row = creators.get(c.get("creator_id")) or {}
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


@router.get("/admin/settlements")
async def admin_list_pending_reviews(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
    limit: int = Query(500, ge=1, le=ADMIN_LIST_MAX_ROWS),
    offset: int = Query(0, ge=0),
):
    sb = _admin_db()
    user = await _admin_current_user(request, session_token, authorization)
    await _admin_require_role(user, "ADMIN")

    res = await db_exec(sb.table("campaigns").select("*").limit(ADMIN_LIST_MAX_ROWS))
    camps = res.data or []
    mapped = map_db_campaigns(camps)
    mapped = [c for c in mapped if c.get("status") == "PENDING_REVIEW"]
    mapped = mapped[offset:offset + limit]

    campaign_ids = [c["campaign_id"] for c in mapped if c.get("campaign_id")]
    creators = await _users_by_id(sb, [c.get("creator_id") for c in mapped], "name, username")
    ocv_by_campaign: dict = {}
    parts_by_campaign: dict = {}
    if campaign_ids:
        clips_res = await db_exec(
            sb.table("clips").select("campaign_id, ocv").in_("campaign_id", campaign_ids).eq("is_deleted", False)
        )
        for clip in clips_res.data or []:
            cid = clip.get("campaign_id")
            ocv_by_campaign[cid] = ocv_by_campaign.get(cid, 0.0) + float(clip.get("ocv") or 0.0)
        parts_res = await db_exec(sb.table("participations").select("*").in_("campaign_id", campaign_ids))
        for part in parts_res.data or []:
            parts_by_campaign.setdefault(part.get("campaign_id"), []).append(part)

    enriched = []
    for c in mapped:
        creator = creators.get(c.get("creator_id")) or {}
        c["creator_name"] = creator.get("name") or creator.get("username") or "Unknown"

        total_ocv = ocv_by_campaign.get(c["campaign_id"], 0.0)
        c["total_ocv"] = round(total_ocv, 2)

        bounty = float(c.get("bounty_pool") or 0.0)
        c["target_ocv"] = bounty * 10.0
        c["completion_pct"] = round((total_ocv / c["target_ocv"] * 100.0), 2) if c["target_ocv"] > 0 else 0.0

        participations = parts_by_campaign.get(c["campaign_id"], [])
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
    sb = _admin_db()
    user = await _admin_current_user(request, session_token, authorization)
    await _admin_require_role(user, "ADMIN")

    camp_res = (await db_exec(sb.table("campaigns").select("*").eq("campaign_id", campaign_id).single()))
    camp = camp_res.data
    if not camp:
        raise HTTPException(404, "Campaign not found")
    camp = map_db_campaign(camp)

    creator_res = (await db_exec(sb.table("users").select("name, username").eq("user_id", camp["creator_id"])))
    creator = creator_res.data[0] if creator_res.data else {}
    camp["creator_name"] = creator.get("name") or creator.get("username") or "Unknown"

    clips_res = (await db_exec(sb.table("clips").select("*").eq("campaign_id", campaign_id).order("submitted_at", desc=True)))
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

    parts_res = (await db_exec(sb.table("participations").select("*").eq("campaign_id", campaign_id)))
    participations = parts_res.data or []

    enriched_editors = []
    pending_count = 0
    approved_count = 0
    rejected_count = 0

    campaign_ocv_value(bounty, camp["target_ocv"])

    editor_users = await _users_by_id(
        sb, [p.get("editor_id") for p in participations], "name, username, email, avatar_url"
    )

    for part in participations:
        ed_id = part["editor_id"]
        u = editor_users.get(ed_id) or {}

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
    sb = _admin_db()
    user = await _admin_current_user(request, session_token, authorization)
    await _admin_require_role(user, "ADMIN")

    camp_res = (await db_exec(sb.table("campaigns").select("status, escrow_order_id").eq("campaign_id", campaign_id).single()))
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

    part_res = (await db_exec(sb.table("participations") \
        .select("participation_id") \
        .eq("campaign_id", campaign_id) \
        .eq("editor_id", payload.editor_id)))
    if not part_res.data:
        raise HTTPException(404, "Participation record not found")

    upd = {
        "payout_status": "PENDING",
        "payment_reference": status if status != "PENDING" else None,
        "rejection_reason": payload.rejection_reason if status == "REJECTED" else None
    }

    try:
        res = (await db_exec(sb.table("participations") \
            .update(upd) \
            .eq("campaign_id", campaign_id) \
            .eq("editor_id", payload.editor_id)))
        if hasattr(res, "error") and res.error:
            raise Exception(str(res.error))
    except Exception as e:
        err_str = str(e)
        if "column" in err_str or "rejection_reason" in err_str or "PGRST205" in err_str or "Could not find" in err_str:
            upd.pop("rejection_reason", None)
            if status == "REJECTED" and payload.rejection_reason:
                upd["payment_reference"] = "REJECTED"
            (await db_exec(sb.table("participations") \
                .update(upd) \
                .eq("campaign_id", campaign_id) \
                .eq("editor_id", payload.editor_id)))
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
    sb = _admin_db()
    user = await _admin_current_user(request, session_token, authorization)
    await _admin_require_role(user, "ADMIN")

    camp_res = (await db_exec(sb.table("campaigns").select("status, escrow_order_id").eq("campaign_id", campaign_id).single()))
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

    clip_res = (await db_exec(sb.table("clips").select("*").eq("clip_id", clip_id).eq("campaign_id", campaign_id)))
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

    (await db_exec(sb.table("clips").update(upd).eq("clip_id", clip_id)))
    return {"ok": True, "clip_id": clip_id, "status": status}


@router.get("/admin/settlement-reports")
async def list_settlement_reports(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
    limit: int = Query(500, ge=1, le=ADMIN_LIST_MAX_ROWS),
    offset: int = Query(0, ge=0),
):
    sb = _admin_db()
    user = await _admin_current_user(request, session_token, authorization)
    await _admin_require_role(user, "ADMIN")

    try:
        res = await db_exec(
            sb.table("settlements").select("*").order("created_at", desc=True).limit(offset + limit)
        )
        reports = (res.data or [])[offset:offset + limit]
    except Exception as e:
        logger.warning(f"settlements table read failed: {e}")
        reports = []

    campaign_ids = sorted({r.get("campaign_id") for r in reports if r.get("campaign_id")})
    camps_by_id: dict = {}
    if campaign_ids:
        camps_res = await db_exec(
            sb.table("campaigns").select("campaign_id, title, creator_id, bounty_pool").in_("campaign_id", campaign_ids)
        )
        camps_by_id = {c.get("campaign_id"): c for c in (camps_res.data or []) if isinstance(c, dict)}
    people = await _users_by_id(
        sb,
        [c.get("creator_id") for c in camps_by_id.values()] + [r.get("admin_id") for r in reports],
        "name, username",
    )

    enriched = []
    for r in reports:
        camp = camps_by_id.get(r.get("campaign_id"))
        if not camp:
            continue

        creator = people.get(camp.get("creator_id")) or {}

        r["campaign_title"] = camp["title"]
        r["campaign_budget"] = camp["bounty_pool"]
        r["creator_name"] = creator.get("name") or creator.get("username") or "Unknown"

        admin = people.get(r.get("admin_id")) or {}
        r["admin_name"] = admin.get("name") or admin.get("username") or "Admin"

        enriched.append(r)

    return enriched
