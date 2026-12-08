# backend/routers/auth.py
import uuid
import secrets
import logging
from datetime import datetime, timezone, timedelta
from typing import Optional, List

import httpx
from fastapi import APIRouter, Request, Response, HTTPException, Cookie, Header, Depends

from deps import db_exec
import deps
from deps import (
    supabase, logger, get_current_user, clean_doc, clean_public_user, new_id, now_iso,
    EMERGENT_AUTH_SESSION_URL, SetRoleIn, UpdateProfileIn, FeaturedClipIn,
    invalidate_user_session_cache, save_local_user, get_local_user_by_email,
    get_local_user_by_id, get_local_user_by_username, save_local_session, get_local_session,
    normalize_email, check_email_allowed, check_email_allowed_configured, require_private_beta_user,
    map_db_campaign, map_db_campaigns, compute_elo, compute_tier_info,
)

router = APIRouter(prefix="/api", tags=["auth"])

SESSION_TTL_DAYS = 7

# Route-level guard for profile/user lookups that previously had no authentication.
PRIVATE_BETA = [Depends(require_private_beta_user)]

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
        try:
            clips_resp = (
                (await db_exec(supabase.table("clips")
                .select("*")
                .eq("editor_id", user_id)
                .eq("is_deleted", False)))
            )
            clips = clips_resp.data if hasattr(clips_resp, "data") else clips_resp.get("data", [])
        except Exception as e:
            logger.warning(f"compute_badges clips query failed: {e}")
            clips = []

    if parts is None:
        try:
            parts_resp = (
                (await db_exec(supabase.table("participations")
                .select("*")
                .eq("editor_id", user_id)))
            )
            parts = parts_resp.data if hasattr(parts_resp, "data") else parts_resp.get("data", [])
        except Exception as e:
            logger.warning(f"compute_badges parts query failed: {e}")
            parts = []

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
    doc = clean_doc(dict(user))
    resolved_name = doc.get("display_name") or doc.get("name")
    if resolved_name:
        doc["name"] = resolved_name
        doc["display_name"] = resolved_name

    if doc.get("role") == "CREATOR":
        creator_camps = []
        try:
            camps_resp = (
                (await db_exec(supabase.table("campaigns")
                .select("*")
                .eq("creator_id", user_id)
                .order("created_at", desc=True)
                .limit(500)))
            )
            creator_camps = map_db_campaigns(camps_resp.data or [])
        except Exception as e:
            logger.warning(f"build_public_profile creator campaigns query failed: {e}")

        camp_ids = [c["campaign_id"] for c in creator_camps if c.get("campaign_id")]
        clips_per_camp = {}
        if camp_ids:
            try:
                c_clips_resp = (
                    (await db_exec(supabase.table("clips")
                    .select("campaign_id,is_deleted")
                    .in_("campaign_id", camp_ids)
                    .limit(5000)))
                )
                for cl in (c_clips_resp.data or []):
                    if cl.get("is_deleted") is True or str(cl.get("is_deleted")).lower() == "true":
                        continue
                    cid = cl.get("campaign_id")
                    if cid:
                        clips_per_camp[cid] = clips_per_camp.get(cid, 0) + 1
            except Exception as e:
                logger.warning(f"build_public_profile creator clips query failed: {e}")

        active_count = sum(1 for c in creator_camps if c.get("status") == "ACTIVE")
        total_distributed = round(
            sum(float(c.get("bounty_pool") or 0.0) for c in creator_camps if c.get("status") == "COMPLETED"),
            2,
        )
        doc["creator_stats"] = {
            "campaigns_created": len(creator_camps),
            "active_campaigns": active_count,
            "total_clips_received": sum(clips_per_camp.values()),
            "total_budget_distributed": total_distributed,
        }
        doc["campaign_history"] = [
            {
                "campaign_id": c.get("campaign_id"),
                "title": c.get("title", ""),
                "description": c.get("description", ""),
                "cover_url": c.get("cover_url"),
                "thumbnail_url": c.get("cover_url"),
                "status": c.get("status"),
                "bounty_pool": float(c.get("bounty_pool") or 0.0),
                "amount_distributed": float(c.get("bounty_pool") or 0.0) if c.get("status") == "COMPLETED" else 0.0,
                "submissions_count": clips_per_camp.get(c.get("campaign_id"), 0),
                "created_at": c.get("created_at"),
            }
            for c in creator_camps
        ]
        doc["badges"] = []
        doc["total_clips"] = 0
        doc["total_views"] = 0
        doc["total_points"] = 0.0
        doc["lifetime_ocv"] = 0.0
        doc["participations_count"] = 0
        return doc

    try:
        clips_resp = (await db_exec(supabase.table("clips").select("*").eq("editor_id", user_id)))
        clips = [
            cl for cl in (clips_resp.data or [])
            if cl.get("is_deleted") is not True and str(cl.get("is_deleted")).lower() != "true"
        ]
    except Exception as e:
        logger.warning(f"build_public_profile clips query failed: {e}")
        clips = []

    try:
        parts_resp = (await db_exec(supabase.table("participations").select("*, campaign:campaigns(*)").eq("editor_id", user_id)))
        parts = parts_resp.data or []
    except Exception as e:
        logger.warning(f"build_public_profile parts query failed: {e}")
        parts = []

    badges = await compute_badges(user_id, clips=clips, parts=parts)
    lifetime_ocv = round(sum(float(c.get("ocv") or 0.0) for c in clips), 2)
    tier_info = compute_tier_info(lifetime_ocv)

    doc["badges"] = badges
    doc["total_clips"] = len(clips)
    doc["total_views"] = sum(int(c.get("views") or 0) for c in clips)
    doc["total_points"] = round(sum(float(c.get("points") or 0.0) for c in clips), 2)
    doc["lifetime_ocv"] = lifetime_ocv
    doc["tier"] = tier_info["current"]
    doc["tier_info"] = tier_info
    doc["elo"] = compute_elo(lifetime_ocv)
    doc["participations_count"] = len(parts)

    camp_hist = []
    for p in parts:
        raw_camp = p.get("campaign")
        c = map_db_campaign(dict(raw_camp)) if isinstance(raw_camp, dict) and raw_camp else {}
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
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "session_id required")
    session_id = body.get("session_id") if isinstance(body, dict) else None
    if not session_id or not isinstance(session_id, str):
        raise HTTPException(400, "session_id required")

    # Production without an allowlist: refuse all logins before doing anything else.
    check_email_allowed_configured()

    # Identity comes ONLY from the server-side Emergent session-data response, never from the client.
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            r = await client.get(EMERGENT_AUTH_SESSION_URL, headers={"X-Session-ID": session_id})
    except httpx.HTTPError:
        raise HTTPException(503, "Identity provider temporarily unavailable.")
    if r.status_code != 200:
        raise HTTPException(401, "Invalid session_id")
    try:
        data = r.json()
    except Exception:
        raise HTTPException(401, "Invalid session_id")
    if not isinstance(data, dict):
        raise HTTPException(401, "Invalid session_id")

    raw_email = data.get("email") if isinstance(data.get("email"), str) else ""
    email = normalize_email(raw_email)
    if not email or "@" not in email:
        raise HTTPException(401, "Identity provider did not return an email address.")

    # Email verification policy (enforced before allowlist/DB access; no env override):
    # - If either verification claim is present and not explicitly True, reject login (403).
    # - If a positive email_verified=true or verified_email=true claim exists, accept verification.
    # - If both claims are absent, permit ONLY gmail.com and googlemail.com; reject custom domains (403).
    has_email_verified = "email_verified" in data
    has_verified_email = "verified_email" in data

    def _is_true_claim(val) -> bool:
        return val is True or (isinstance(val, str) and val.strip().lower() == "true")

    if has_email_verified and not _is_true_claim(data["email_verified"]):
        raise HTTPException(403, "Email address is not verified.")
    if has_verified_email and not _is_true_claim(data["verified_email"]):
        raise HTTPException(403, "Email address is not verified.")

    if not has_email_verified and not has_verified_email:
        if deps.AUTH_REQUIRE_EMAIL_VERIFIED:
            raise HTTPException(403, "Email address verification could not be confirmed.")
        email_domain = email.rsplit("@", 1)[-1]
        if email_domain not in ("gmail.com", "googlemail.com"):
            logger.warning(
                "Rejected login for custom-domain account missing email_verified claim (domain=%s).",
                email_domain,
            )
            raise HTTPException(403, "Email address verification is required for custom-domain accounts.")

    # Allowlist check BEFORE any lookup, fallback, user creation/update or session creation.
    try:
        check_email_allowed(email)
    except HTTPException:
        logger.warning("Rejected login for non-allowlisted account.")
        raise

    existing = None
    try:
        existing = _lookup_user_by_email(email, raw_email.strip())
    except Exception as e:
        if not deps.LOCAL_FALLBACK_ENABLED:
            logger.error(f"Supabase user lookup failed during login: {type(e).__name__}")
            raise HTTPException(503, "Authentication service temporarily unavailable.")
        logger.warning(f"Supabase lookup user by email failed, falling back to local: {e}")
        existing = get_local_user_by_email(email) or get_local_user_by_email(raw_email.strip())

    if existing:
        # Preserve user_id, role, custom display_name, balances and all other data.
        user = existing
        user["name"] = user.get("display_name") or data.get("name") or user.get("name")
        user["avatar_url"] = data.get("picture") or user.get("avatar_url")
        try:
            (await db_exec(supabase.table("users").update({
                "name": user["name"],
                "avatar_url": user["avatar_url"]
            }).eq("user_id", user["user_id"])))
        except Exception as e:
            logger.warning(f"Supabase update user failed: {type(e).__name__}")
        save_local_user(user)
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
        try:
            (await db_exec(supabase.table("users").insert(user)))
        except Exception as e:
            if not deps.LOCAL_FALLBACK_ENABLED:
                logger.error(f"Supabase insert user failed during login: {type(e).__name__}")
                raise HTTPException(503, "Authentication service temporarily unavailable.")
            logger.warning(f"Supabase insert user failed: {e}")
        save_local_user(user)

    # OutClipped-owned, cryptographically random session token (the Emergent token is not reused).
    token = secrets.token_urlsafe(32)
    expires = datetime.now(timezone.utc) + timedelta(days=SESSION_TTL_DAYS)
    try:
        (await db_exec(supabase.table("sessions").insert({
            "session_token": token,
            "user_id": user["user_id"],
            "expires_at": expires.isoformat(),
            "created_at": now_iso(),
        })))
    except Exception as e:
        if not deps.LOCAL_FALLBACK_ENABLED:
            logger.error(f"Supabase insert session failed during login: {type(e).__name__}")
            raise HTTPException(503, "Authentication service temporarily unavailable.")
        logger.warning(f"Supabase insert session failed: {e}")
    save_local_session(token, user["user_id"], expires.isoformat())

    is_dev = deps.IS_DEV
    response.set_cookie(
        "session_token",
        token,
        httponly=True,
        secure=False if is_dev else True,
        samesite="lax" if is_dev else "none",
        path="/",
        max_age=SESSION_TTL_DAYS * 24 * 60 * 60
    )
    res_data = clean_doc(user)
    res_data["session_token"] = token
    return res_data

def _lookup_user_by_email(email: str, raw_email: str) -> Optional[dict]:
    """Find an existing user by email, case-insensitively, preferring an exact stored match.

    Raises on Supabase errors so the caller can fail closed in production.
    """
    for candidate in dict.fromkeys([email, raw_email]):
        if not candidate:
            continue
        resp = supabase.table("users").select("*").eq("email", candidate).execute()
        if resp.data:
            return resp.data[0]
    # Case-insensitive match for legacy rows stored with different casing. ILIKE wildcards can only
    # broaden the match, so results are filtered to exact normalised equality in Python.
    resp = supabase.table("users").select("*").ilike("email", email).execute()
    matches = [u for u in (resp.data or []) if normalize_email(u.get("email")) == email]
    if not matches:
        return None
    if len(matches) > 1:
        logger.warning("Multiple user rows share the same normalised email; using the oldest.")
        matches.sort(key=lambda u: str(u.get("created_at") or ""))
    return matches[0]

@router.post("/auth/logout")
async def auth_logout(
    response: Response,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    tokens = set()
    if session_token:
        tokens.add(session_token)
    if authorization and authorization.startswith("Bearer "):
        bearer = authorization.split(" ", 1)[1].strip()
        if bearer:
            tokens.add(bearer)
    for tok in tokens:
        invalidate_user_session_cache(token=tok)
        try:
            (await db_exec(supabase.table("sessions").delete().eq("session_token", tok)))
        except Exception:
            pass
    is_dev = deps.IS_DEV
    response.delete_cookie(
        "session_token",
        path="/",
        secure=False if is_dev else True,
        samesite="lax" if is_dev else "none"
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

_ALLOWED_PROFILE_SOCIAL_STR_KEYS = frozenset({
    "twitter", "x", "instagram", "youtube", "tiktok", "linkedin", "website", "discord",
    "availability", "base_rate",
})


def _sanitize_profile_socials(raw_socials: dict, existing_socials: object) -> dict:
    """Merge only user-editable social/display fields while preserving server-managed keys (e.g. bank_details)."""
    prev = dict(existing_socials) if isinstance(existing_socials, dict) else {}
    merged: dict = {}
    # Carry forward existing allowed fields and server-managed bank_details
    for k in _ALLOWED_PROFILE_SOCIAL_STR_KEYS:
        if isinstance(prev.get(k), str):
            merged[k] = prev[k][:300]
    if isinstance(prev.get("niches"), list):
        merged["niches"] = [str(n).strip()[:60] for n in prev["niches"] if str(n).strip()][:20]
    if isinstance(prev.get("bank_details"), dict):
        merged["bank_details"] = dict(prev["bank_details"])

    # Apply validated client updates (bank_details and unknown keys are strictly ignored)
    for k, v in raw_socials.items():
        if k in _ALLOWED_PROFILE_SOCIAL_STR_KEYS:
            if v is None:
                merged.pop(k, None)
            elif isinstance(v, (str, int, float)):
                s_val = str(v).strip()
                if len(s_val) > 300:
                    raise HTTPException(400, f"Social field '{k}' is too long (max 300 characters)")
                merged[k] = s_val
        elif k == "niches":
            if v is None:
                merged["niches"] = []
            elif isinstance(v, list):
                cleaned_niches = [str(n).strip()[:60] for n in v if isinstance(n, (str, int, float)) and str(n).strip()]
                merged["niches"] = cleaned_niches[:20]
    return merged


@router.post("/auth/set-role")
async def set_role(
    payload: SetRoleIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    if user.get("role") == "ADMIN":
        raise HTTPException(403, "Admin accounts cannot change their own role.")
    if payload.role not in ("EDITOR", "CREATOR"):
        raise HTTPException(400, "Invalid role. Must be EDITOR or CREATOR.")
    try:
        (await db_exec(supabase.table("users").update({"role": payload.role}).eq("user_id", user["user_id"])))
    except Exception as e:
        if not deps.LOCAL_FALLBACK_ENABLED:
            logger.error(f"Supabase update role failed: {type(e).__name__}")
            raise HTTPException(503, "Profile service temporarily unavailable.")
        logger.warning(f"Supabase update role failed: {e}")
    user["role"] = payload.role
    save_local_user(user)
    invalidate_user_session_cache(user_id=user["user_id"])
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
    # Bank/UPI payout credentials must go through /api/profile/bank-details, never generic profile edits.
    upd.pop("payout_upi", None)
    if "display_name" in upd and "name" not in upd:
        upd["name"] = upd["display_name"]
    elif "name" in upd and "display_name" not in upd:
        upd["display_name"] = upd["name"]
    if "socials" in upd:
        if not isinstance(upd["socials"], dict):
            raise HTTPException(400, "Invalid socials payload")
        upd["socials"] = _sanitize_profile_socials(upd["socials"], user.get("socials"))
    if "username" in upd and upd["username"] != user.get("username"):
        try:
            dup = (await db_exec(supabase.table("users").select("user_id").eq("username", upd["username"]).neq("user_id", user["user_id"])))
            if dup.data:
                raise HTTPException(400, "Username already taken")
        except HTTPException:
            raise
        except Exception as e:
            if not deps.LOCAL_FALLBACK_ENABLED:
                logger.error(f"Supabase check username failed: {type(e).__name__}")
                raise HTTPException(503, "Profile service temporarily unavailable.")
            logger.warning(f"Supabase check username failed: {e}")
    if "bio" in upd and len(upd["bio"]) > 160:
        raise HTTPException(400, "Bio too long (max 160)")
    if upd:
        try:
            (await db_exec(supabase.table("users").update(upd).eq("user_id", user["user_id"])))
        except Exception as e:
            if not deps.LOCAL_FALLBACK_ENABLED:
                logger.error(f"Supabase update profile failed: {type(e).__name__}")
                raise HTTPException(503, "Profile service temporarily unavailable.")
            logger.warning(f"Supabase update profile failed: {e}")
        user.update(upd)
        save_local_user(user)
        invalidate_user_session_cache(user_id=user["user_id"])
    return clean_doc(user)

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
    # Client-reported views/points/ocv are never trusted: they are displayed publicly.
    item["views"], item["points"], item["ocv"] = 0, 0.0, 0.0
    video_url = (item.get("video_url") or "").strip() or None
    if video_url and not video_url.lower().startswith(("http://", "https://")):
        raise HTTPException(400, "video_url must be an http(s) URL")
    item["video_url"] = video_url
    thumb = (item.get("thumbnail_url") or "").strip() or None
    if thumb and not thumb.lower().startswith(("http://", "https://", "/api/files/")):
        thumb = None
    item["thumbnail_url"] = thumb

    # Show real numbers only when the URL is one of this editor's own verified submissions.
    vid = deps.yt_video_id(video_url) if video_url else None
    if vid:
        try:
            rows_resp = (
                (await db_exec(supabase.table("clips")
                .select("views,points,ocv,is_deleted")
                .eq("editor_id", user["user_id"])
                .eq("video_id", vid)))
            )
            rows = rows_resp.data if hasattr(rows_resp, "data") else (rows_resp.get("data") or [])
            active = [r for r in (rows or []) if isinstance(r, dict) and r.get("is_deleted") is not True]
            if active:
                best = max(active, key=lambda r: float(r.get("ocv") or 0.0))
                item["views"] = int(best.get("views") or 0)
                item["ocv"] = float(best.get("ocv") or 0.0)
                item["points"] = float(best.get("points") or 0.0)
        except Exception as e:
            logger.warning(f"Featured clip stat lookup failed: {type(e).__name__}")
    item["id"] = new_id("fc")
    fc.append(item)
    try:
        (await db_exec(supabase.table("users").update({"featured_clips": fc}).eq("user_id", user["user_id"])))
    except Exception as e:
        if not deps.LOCAL_FALLBACK_ENABLED:
            logger.error(f"Supabase update featured_clips failed: {type(e).__name__}")
            raise HTTPException(503, "Profile service temporarily unavailable.")
        logger.warning(f"Supabase update featured_clips failed: {e}")
    user["featured_clips"] = fc
    save_local_user(user)
    invalidate_user_session_cache(user_id=user["user_id"])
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
    try:
        (await db_exec(supabase.table("users").update({"featured_clips": fc}).eq("user_id", user["user_id"])))
    except Exception as e:
        if not deps.LOCAL_FALLBACK_ENABLED:
            logger.error(f"Supabase update featured_clips failed: {type(e).__name__}")
            raise HTTPException(503, "Profile service temporarily unavailable.")
        logger.warning(f"Supabase update featured_clips failed: {e}")
    user["featured_clips"] = fc
    save_local_user(user)
    invalidate_user_session_cache(user_id=user["user_id"])
    return {"ok": True}

@router.get("/profile/me/full")
async def my_full_profile(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    return await build_public_profile(user)

@router.get("/profile/by-username/{username}", dependencies=PRIVATE_BETA)
async def profile_by_username(username: str):
    user = None
    try:
        resp = (await db_exec(supabase.table("users").select("*").eq("username", username)))
        user = resp.data[0] if resp.data else None
    except Exception as e:
        logger.warning(f"Supabase query profile by username failed: {e}")
    if not user:
        user = get_local_user_by_username(username)
    if not user:
        raise HTTPException(404, "User not found")
    public_profile = clean_public_user(await build_public_profile(user))
    return public_profile

@router.get("/profile/by-id/{user_id}", dependencies=PRIVATE_BETA)
async def profile_by_id(user_id: str):
    user = None
    try:
        resp = (await db_exec(supabase.table("users").select("*").eq("user_id", user_id)))
        user = resp.data[0] if resp.data else None
    except Exception as e:
        logger.warning(f"Supabase query profile by id failed: {e}")
    if not user:
        user = get_local_user_by_id(user_id)
    if not user:
        raise HTTPException(404, "User not found")
    public_profile = clean_public_user(await build_public_profile(user))
    return public_profile

@router.get("/users/{user_id}", dependencies=PRIVATE_BETA)
async def get_user_by_id(user_id: str):
    user = None
    try:
        resp = (await db_exec(supabase.table("users").select("*").eq("user_id", user_id)))
        user = resp.data[0] if resp.data else None
    except Exception as e:
        logger.warning(f"Supabase get_user_by_id failed: {e}")
    if not user:
        user = get_local_user_by_id(user_id)
    if not user:
        raise HTTPException(404, "User not found")
    return clean_public_user(user)
