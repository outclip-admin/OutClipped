# backend/routers/leaderboard.py
import asyncio
from collections import Counter, defaultdict
from datetime import datetime, timezone
from typing import Dict, List, Optional

from deps import db_exec
from deps import (
    clean_public_user,
    compute_tier_info,
    enrich_campaign_ocv_metrics,
    logger,
    map_db_campaign,
    map_db_campaigns,
)
from fastapi import APIRouter, Cookie, Header, HTTPException, Query, Request
from routers.ocv import _elo, _tier
from services.campaign_metrics import _check_role, _clip_is_deleted, _current_user, _db
from services.settlement import calculate_editor_payout, get_campaign_max_payout_cap

router = APIRouter(tags=["campaigns"])


@router.get("/leaderboard/campaign/{campaign_id}")
async def leaderboard_campaign(
    campaign_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    sb = _db()
    is_admin = False
    try:
        current_user = await _current_user(request, session_token, authorization)
        is_admin = current_user.get("role") == "ADMIN"
    except Exception:
        pass

    parts_resp = (
        (await db_exec(sb.table("participations")
        .select("*")
        .eq("campaign_id", campaign_id)
        .order("total_points", desc=True)
        .limit(200)))
    )
    parts = parts_resp.data if hasattr(parts_resp, "data") else parts_resp.get("data", [])

    camp_resp = (
        (await db_exec(sb.table("campaigns")
        .select("*")
        .eq("campaign_id", campaign_id)
        .single()))
    )
    camp = camp_resp.data if hasattr(camp_resp, "data") else camp_resp.get("data")
    camp_bounty = float((camp or {}).get("bounty_pool") or 0.0)
    max_cap = get_campaign_max_payout_cap(camp)

    all_clips_resp = (
        (await db_exec(sb.table("clips")
        .select("editor_id,points,views,ocv")
        .eq("campaign_id", campaign_id)
        .eq("is_deleted", False)
        .limit(10000)))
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
                (await db_exec(sb.table("users")
                .select("user_id,name,username,avatar_url,payout_upi,socials")
                .in_("user_id", editor_ids)))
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
    sb = _db()
    current_user = None
    try:
        current_user = await _current_user(request, session_token, authorization)
    except Exception:
        pass

    users = []
    clips = []
    try:
        users_resp = (
            (await db_exec(sb.table("users")
            .select("*")
            .eq("role", "EDITOR")
            .limit(1000)))
        )
        users = users_resp.data or []

        clips_resp = (
            (await db_exec(sb.table("clips")
            .select("editor_id,ocv")
            .eq("is_deleted", False)
            .limit(10000)))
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
    sb = _db()
    current_user = None
    try:
        current_user = await _current_user(request, session_token, authorization)
    except Exception:
        pass

    start = datetime.now(timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    clips = []
    users = []
    try:
        clips_resp = (
            (await db_exec(sb.table("clips")
            .select("editor_id,points,submitted_at,ocv")
            .gte("submitted_at", start.isoformat())
            .eq("is_deleted", False)
            .limit(10000)))
        )
        clips = clips_resp.data if hasattr(clips_resp, "data") else clips_resp.get("data", [])

        users_resp = (
            (await db_exec(sb.table("users")
            .select("*")
            .eq("role", "EDITOR")
            .limit(1000)))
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
async def dashboard(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
    limit: int = Query(20, gt=0),
    offset: int = Query(0, ge=0)
):
    sb = _db()
    user = await _current_user(request, session_token, authorization)
    if not user.get("role"):
        return {"needs_role": True}
    logger.debug(f"Dashboard request by user {user.get('user_id')} role {user.get('role')} limit {limit} offset {offset}")

    if user.get("role") == "EDITOR":
        try:
            parts_resp, clips_resp = await asyncio.gather(
                db_exec(
                    sb.table("participations")
                    .select("*")
                    .eq("editor_id", user["user_id"])
                    .limit(500)
                ),
                db_exec(
                    sb.table("clips")
                    .select("*")
                    .eq("editor_id", user["user_id"])
                    .order("submitted_at", desc=True)
                    .limit(limit)
                    .offset(offset)
                ),
            )
            parts = parts_resp.data or []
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
                (await db_exec(sb.table("campaigns")
                .select("*")
                .in_("campaign_id", camp_ids)
                .limit(500)))
            )
            campaigns_map = {c["campaign_id"]: c for c in (camps_resp.data or [])}

            camp_clips_resp = (
                (await db_exec(sb.table("clips")
                .select("campaign_id,editor_id,ocv,is_deleted")
                .in_("campaign_id", camp_ids)
                .limit(10000)))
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
            (await db_exec(sb.table("clips")
            .select("ocv,is_deleted")
            .eq("editor_id", user["user_id"])))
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
        (await db_exec(sb.table("campaigns")
        .select("*")
        .eq("creator_id", user["user_id"])
        .limit(500)))
    )
    camps = map_db_campaigns(camps_resp.data or [])
    camp_ids = [c["campaign_id"] for c in camps]
    clips = []
    if camp_ids:
        clips_resp = (
            (await db_exec(sb.table("clips")
            .select("*")
            .in_("campaign_id", camp_ids)
            .eq("is_deleted", False)
            .limit(5000)))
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
    sb = _db()
    user = await _current_user(request, session_token, authorization)
    await _check_role(user, "CREATOR")

    camps_resp = (
        (await db_exec(sb.table("campaigns")
        .select("*")
        .eq("creator_id", user["user_id"])
        .limit(500)))
    )
    raw_camps = camps_resp.data if hasattr(camps_resp, "data") else camps_resp.get("data", [])
    camps = map_db_campaigns(raw_camps)
    camp_ids = [c["campaign_id"] for c in camps]

    clips_resp = (
        (await db_exec(sb.table("clips")
        .select("*")
        .in_("campaign_id", camp_ids)
        .eq("is_deleted", False)
        .limit(5000)))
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
        (await db_exec(sb.table("participations")
        .select("*")
        .in_("campaign_id", camp_ids)
        .limit(5000)))
    )
    parts_all = parts_resp.data if hasattr(parts_resp, "data") else parts_resp.get("data", [])
    for p in parts_all:
        eid = p.get("editor_id")
        if eid in by_editor:
            by_editor[eid]["earnings"] += float(p.get("payout_amount", 0))

    top_editors = sorted(
        by_editor.items(), key=lambda x: x[1]["ocv"], reverse=True
    )[:6]

    top_clip_editor_ids = [cl["editor_id"] for cl in top_clips if cl.get("editor_id")]
    top_editor_ids = [eid for eid, _ in top_editors]
    all_needed_user_ids = list(set(top_clip_editor_ids + top_editor_ids))

    users_map = {}
    if all_needed_user_ids:
        try:
            users_resp = (
                (await db_exec(sb.table("users")
                .select("user_id,name,username,avatar_url,lifetime_points")
                .in_("user_id", all_needed_user_ids)))
            )
            users_map = {u["user_id"]: u for u in (users_resp.data or [])}
        except Exception as e:
            logger.warning(f"Failed to batch fetch users in creator_dashboard: {e}")

    lifetime_ocv_map = defaultdict(float)
    if top_editor_ids:
        try:
            ed_clips_resp = (
                (await db_exec(sb.table("clips")
                .select("editor_id,ocv")
                .in_("editor_id", top_editor_ids)
                .eq("is_deleted", False)))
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
    timeline = [{"month": k, **v} for k, v in sorted(bucket.items())][-6:]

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
    sort_by: str = "elo_desc",
    limit: int = Query(500, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    sb = _db()
    users = []
    try:
        users_resp = (
            (await db_exec(sb.table("users")
            .select("*")
            .eq("role", "EDITOR")
            .limit(500)))
        )
        users = users_resp.data if hasattr(users_resp, "data") else users_resp.get("data", [])
    except Exception as e:
        logger.warning(f"Failed to fetch users in talent: {e}")
        return []

    if not users:
        return []

    editor_ids = [u["user_id"] for u in users if u.get("user_id")]
    all_clips = []
    all_parts = []
    if editor_ids:
        try:
            all_clips_resp, all_parts_resp = await asyncio.gather(
                db_exec(
                    sb.table("clips")
                    .select("editor_id,views,retention_pct,ocv,is_deleted")
                    .in_("editor_id", editor_ids)
                    .limit(10000)
                ),
                db_exec(
                    sb.table("participations")
                    .select("editor_id")
                    .in_("editor_id", editor_ids)
                    .limit(10000)
                ),
            )
            all_clips = [cl for cl in (all_clips_resp.data or []) if not _clip_is_deleted(cl)]
            all_parts = all_parts_resp.data or []
        except Exception as e:
            logger.warning(f"Failed to batch fetch clips/participations in talent: {e}")

    clips_by_user = defaultdict(list)
    for c in all_clips:
        eid = c.get("editor_id")
        if eid:
            clips_by_user[eid].append(c)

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

    return out[offset:offset + limit]
