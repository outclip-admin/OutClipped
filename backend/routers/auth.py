# backend/routers/auth.py
import uuid
import logging
from datetime import datetime, timezone, timedelta
from typing import Optional, List

import httpx
from fastapi import APIRouter, Request, Response, HTTPException, Cookie, Header

from deps import (
    supabase, logger, get_current_user, clean_doc, new_id, now_iso,
    EMERGENT_AUTH_SESSION_URL, SetRoleIn, UpdateProfileIn, FeaturedClipIn, IS_DEV,
    invalidate_user_session_cache
)

router = APIRouter(prefix="/api", tags=["auth"])

BADGES = [
    {"id": "first_blood", "name": "First Blood", "icon": "🏆", "description": "Submitted your first clip"},
    {"id": "viral_hit",   "name": "Viral Hit",   "icon": "⚡", "description": "A clip crossed 100K views"},
    {"id": "hot_streak",  "name": "Hot Streak",  "icon": "🔥", "description": "Submitted clips in 3 campaigns consecutively"},
    {"id": "top_3",       "name": "Top 3 Finish","icon": "💎", "description": "Finished Top 3 in any campaign"},
    {"id": "winner",      "name": "Campaign Winner","icon":"👑", "description": "Finished #1 in a campaign"},
    {"id": "midnight",    "name": "Midnight Grinder","icon":"🌙","description": "Submitted a clip between 12am–4am"},
]

async def compute_badges(user_id: str, clips: Optional[list] = None, parts: Optional[list] = None):
    if clips is None:
        clips_resp = (
            supabase.table("clips")
            .select("*")
            .eq("editor_id", user_id)
            .eq("is_deleted", False)
            .execute()
        )
        clips = clips_resp.data if hasattr(clips_resp, "data") else clips_resp.get("data", [])

    if parts is None:
        parts_resp = (
            supabase.table("participations")
            .select("*")
            .eq("editor_id", user_id)
            .execute()
        )
        parts = parts_resp.data if hasattr(parts_resp, "data") else parts_resp.get("data", [])

    earned = set()
    if clips:
        earned.add("first_blood")

    if any(c.get("views", 0) >= 100_000 for c in clips):
        earned.add("viral_hit")

    if len(parts) >= 3:
        earned.add("hot_streak")

    ranks = [p.get("rank") for p in parts if p.get("rank")]
    if any(r <= 3 for r in ranks):
        earned.add("top_3")
    if any(r == 1 for r in ranks):
        earned.add("winner")

    for c in clips:
        ts = c.get("submitted_at", "")
        try:
            hour = datetime.fromisoformat(ts.replace("Z", "+00:00")).hour
            if 0 <= hour < 4:
                earned.add("midnight")
                break
        except Exception:
            pass

    return [{**b, "earned": b["id"] in earned} for b in BADGES]

async def build_public_profile(user: dict) -> dict:
    user_id = user["user_id"]
    clips_resp = supabase.table("clips").select("*").eq("editor_id", user_id).eq("is_deleted", False).execute()
    clips = clips_resp.data or []

    parts_resp = supabase.table("participations").select("*, campaign:campaigns(*)").eq("editor_id", user_id).execute()
    parts = parts_resp.data or []

    badges = await compute_badges(user_id, clips=clips, parts=parts)
    doc = clean_doc(dict(user))
    doc["badges"] = badges
    doc["total_clips"] = len(clips)
    doc["total_views"] = sum(c.get("views", 0) for c in clips)
    doc["total_points"] = sum(c.get("points", 0.0) for c in clips)
    doc["participations_count"] = len(parts)

    camp_hist = []
    for p in parts:
        c = p.get("campaign") or {}
        camp_hist.append({
            "campaign_id": p.get("campaign_id"),
            "title": c.get("title", ""),
            "cover_url": c.get("cover_url"),
            "rank": p.get("rank"),
            "payout_amount": p.get("payout_amount", 0.0),
            "status": c.get("status"),
        })
    doc["campaign_history"] = camp_hist
    return doc

@router.post("/auth/session")
async def auth_session(request: Request, response: Response):
    body = await request.json()
    session_id = body.get("session_id")
    if not session_id:
        raise HTTPException(400, "session_id required")
    async with httpx.AsyncClient(timeout=15.0) as client:
        r = await client.get(EMERGENT_AUTH_SESSION_URL, headers={"X-Session-ID": session_id})
    if r.status_code != 200:
        raise HTTPException(401, "Invalid session_id")
    data = r.json()
    email = data["email"]
    logger.debug(f"DEBUG AUTH: Logging in user email={email}")
    existing_resp = supabase.table("users").select("*").eq("email", email).execute()
    existing = existing_resp.data[0] if existing_resp.data else None
    if existing:
        user = existing
        supabase.table("users").update({
            "name": data.get("name"),
            "avatar_url": data.get("picture")
        }).eq("user_id", user["user_id"]).execute()
        user["name"] = data.get("name")
        user["avatar_url"] = data.get("picture")
    else:
        user = {
            "user_id": new_id("user"),
            "email": email,
            "name": data.get("name") or email.split("@")[0],
            "username": (data.get("name") or email.split("@")[0]).replace(" ", "_").lower() + "_" + uuid.uuid4().hex[:4],
            "avatar_url": data.get("picture"),
            "role": "EDITOR",
            "bio": "",
            "lifetime_points": 0.0,
            "wallet_balance": 0.0,
            "total_earnings": 0.0,
            "total_withdrawn": 0.0,
            "active_platforms": [],
            "is_earnings_public": False,
            "payout_upi": "",
            "created_at": now_iso(),
        }
        supabase.table("users").insert(user).execute()
    token = data["session_token"]
    logger.debug(f"DEBUG AUTH: Generated session token={token}")
    expires = datetime.now(timezone.utc) + timedelta(days=7)
    supabase.table("sessions").insert({
        "session_token": token,
        "user_id": user["user_id"],
        "expires_at": expires.isoformat(),
        "created_at": now_iso(),
    }).execute()
    response.set_cookie(
        "session_token",
        token,
        httponly=True,
        secure=False if IS_DEV else True,
        samesite="lax" if IS_DEV else "none",
        path="/",
        max_age=7 * 24 * 60 * 60
    )
    res_data = clean_doc(user)
    res_data["session_token"] = token
    return res_data

@router.post("/auth/logout")
async def auth_logout(
    response: Response,
    session_token: Optional[str] = Cookie(None)
):
    if session_token:
        supabase.table("sessions").delete().eq("session_token", session_token).execute()
    response.delete_cookie(
        "session_token",
        path="/",
        secure=False if IS_DEV else True,
        samesite="lax" if IS_DEV else "none"
    )
    return {"ok": True}

@router.get("/auth/me")
async def auth_me(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    return clean_doc(user)

@router.post("/auth/set-role")
async def set_role(
    payload: SetRoleIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    if payload.role not in ("EDITOR", "CREATOR"):
        raise HTTPException(400, "Invalid role. Must be EDITOR or CREATOR.")
    supabase.table("users").update({"role": payload.role}).eq("user_id", user["user_id"]).execute()
    invalidate_user_session_cache(user_id=user["user_id"])
    user["role"] = payload.role
    return clean_doc(user)

@router.put("/auth/profile")
async def update_profile(
    payload: UpdateProfileIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    upd = {k: v for k, v in payload.model_dump(exclude_none=True).items()}
    if "username" in upd and upd["username"] != user.get("username"):
        dup = supabase.table("users").select("user_id").eq("username", upd["username"]).neq("user_id", user["user_id"]).execute()
        if dup.data:
            raise HTTPException(400, "Username already taken")
    if "bio" in upd and len(upd["bio"]) > 160:
        raise HTTPException(400, "Bio too long (max 160)")
    if upd:
        supabase.table("users").update(upd).eq("user_id", user["user_id"]).execute()
        invalidate_user_session_cache(user_id=user["user_id"])
    user2_resp = supabase.table("users").select("*").eq("user_id", user["user_id"]).execute()
    user2 = user2_resp.data[0] if user2_resp.data else {}
    return clean_doc(user2)

@router.post("/profile/featured-clips")
async def add_featured_clip(
    payload: FeaturedClipIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    fc = user.get("featured_clips") or []
    if len(fc) >= 6:
        raise HTTPException(400, "Max 6 featured clips")
    item = dict(payload.model_dump())
    item["id"] = new_id("fc")
    fc.append(item)
    supabase.table("users").update({"featured_clips": fc}).eq("user_id", user["user_id"]).execute()
    return item

@router.delete("/profile/featured-clips/{clip_id}")
async def remove_featured_clip(
    clip_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    fc = [c for c in (user.get("featured_clips") or []) if c.get("id") != clip_id]
    supabase.table("users").update({"featured_clips": fc}).eq("user_id", user["user_id"]).execute()
    return {"ok": True}

@router.get("/profile/me/full")
async def my_full_profile(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    return await build_public_profile(user)

@router.get("/profile/by-username/{username}")
async def profile_by_username(username: str):
    resp = supabase.table("users").select("*").eq("username", username).execute()
    user = resp.data[0] if resp.data else None
    if not user:
        raise HTTPException(404, "User not found")
    public_profile = await build_public_profile(user)
    if public_profile.get("role") != "CREATOR":
        public_profile.pop("campaign_history", None)
    socials = public_profile.get("socials")
    if isinstance(socials, dict):
        public_socials = dict(socials)
        public_socials.pop("bank_details", None)
        public_profile["socials"] = public_socials
    else:
        public_profile["socials"] = {}
    return public_profile

@router.get("/profile/by-id/{user_id}")
async def profile_by_id(user_id: str):
    resp = supabase.table("users").select("*").eq("user_id", user_id).execute()
    user = resp.data[0] if resp.data else None
    if not user:
        raise HTTPException(404, "User not found")
    public_profile = await build_public_profile(user)
    if public_profile.get("role") != "CREATOR":
        public_profile.pop("campaign_history", None)
    socials = public_profile.get("socials")
    if isinstance(socials, dict):
        public_socials = dict(socials)
        public_socials.pop("bank_details", None)
        public_profile["socials"] = public_socials
    else:
        public_profile["socials"] = {}
    return public_profile

@router.get("/users/{user_id}")
async def get_user_by_id(user_id: str):
    resp = supabase.table("users").select("*").eq("user_id", user_id).execute()
    user = resp.data[0] if resp.data else None
    if not user:
        raise HTTPException(404, "User not found")
    return clean_doc(user)
