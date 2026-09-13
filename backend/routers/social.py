# backend/routers/social.py
import os
import re
import uuid
import logging
from typing import Optional

import httpx
from fastapi import APIRouter, Request, HTTPException, Cookie, Header

from deps import (
    supabase, logger, get_current_user, require_role, clean_doc, new_id, now_iso,
    fetch_youtube_channel, fetch_youtube_stats, VerifyYouTubeIn, StartYouTubeVerificationIn,
    BankDetailsIn, CreatorApplyIn, add_notification, get_notifications,
    mark_notification_read, mark_all_notifications_read
)

router = APIRouter(prefix="/api", tags=["social"])

@router.get("/social/verified-channels")
async def get_verified_channels(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    channels = user.get("verified_yt_channels") or []
    return {"youtube": channels}

@router.post("/social/verify-youtube")
async def add_verified_youtube(
    payload: VerifyYouTubeIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    user_id = user["user_id"]
    try:
        channel = await fetch_youtube_channel(payload.youtube_channel)

        if not channel:
            raise HTTPException(400, "Could not resolve YouTube channel.")

        db_code = user.get("yt_verification_code")

        if not db_code:
            raise HTTPException(400, "Generate a verification code first.")

        if ":" in db_code:
            verification_code, ch_id = db_code.split(":", 1)
        else:
            verification_code = db_code
            ch_id = None

        description = ""
        api_key = os.getenv("YOUTUBE_API_KEY")
        if api_key:
            async with httpx.AsyncClient(timeout=5.0) as client:
                if not ch_id and channel.get("handle"):
                    try:
                        h_val = channel.get("handle")
                        if h_val and not h_val.startswith("@"):
                            h_val = f"@{h_val}"
                        resp = await client.get(
                            "https://www.googleapis.com/youtube/v3/channels",
                            params={"part": "snippet", "forHandle": h_val, "key": api_key}
                        )
                        resp.raise_for_status()
                        channel_data = resp.json()
                        items = channel_data.get("items", [])
                        if items:
                            ch_id = items[0].get("id")
                            channel["channel_id"] = ch_id
                            description = items[0]["snippet"].get("description", "")
                            snippet = items[0]["snippet"]
                            if snippet.get("title"):
                                channel["title"] = snippet["title"]
                            if snippet.get("thumbnails", {}).get("default", {}).get("url"):
                                channel["thumbnail"] = snippet["thumbnails"]["default"]["url"]
                    except Exception as e:
                        logger.warning(f"Failed to resolve channel via forHandle: {e}")
                elif ch_id:
                    try:
                        resp = await client.get(
                            "https://www.googleapis.com/youtube/v3/channels",
                            params={"part": "snippet", "id": ch_id, "key": api_key}
                        )
                        resp.raise_for_status()
                        channel_data = resp.json()
                        items = channel_data.get("items", [])
                        if items:
                            description = items[0]["snippet"].get("description", "")
                            snippet = items[0]["snippet"]
                            if snippet.get("title"):
                                channel["title"] = snippet["title"]
                            if snippet.get("thumbnails", {}).get("default", {}).get("url"):
                                channel["thumbnail"] = snippet["thumbnails"]["default"]["url"]
                            channel["channel_id"] = ch_id
                    except Exception as e:
                        logger.warning(f"Failed to fetch channel description: {e}")
        else:
            if not ch_id:
                ch_id = channel.get("channel_id")

        if verification_code not in description:
            raise HTTPException(400, "Verification code not found in channel description.")

        try:
            users_resp = supabase.table("users").select("user_id, verified_yt_channels").execute()
            all_users = users_resp.data if hasattr(users_resp, "data") else users_resp.get("data", []) or []
            ch_handle = (channel.get("handle") or "").lower()
            for u in all_users:
                u_channels = u.get("verified_yt_channels") or []
                for uc in u_channels:
                    if (ch_id and uc.get("channel_id") == ch_id) or \
                       (ch_handle and (uc.get("handle") or "").lower() == ch_handle):
                        raise HTTPException(400, "This channel is already verified.")
        except HTTPException:
            raise
        except Exception as e:
            logger.warning(f"Error checking duplicate channel verification: {e}")

        channels = list(user.get("verified_yt_channels") or [])
        
        existing_ids = {c.get("channel_id") for c in channels if c.get("channel_id")}
        existing_handles = {(c.get("handle") or "").lower() for c in channels}
        if ch_id and ch_id in existing_ids:
            raise HTTPException(400, "This channel is already verified.")
        if channel.get("handle") and channel["handle"].lower() in existing_handles:
            raise HTTPException(400, "This channel is already verified.")

        channel["channel_id"] = ch_id
        channel["verified_at"] = now_iso()
        channel["id"] = new_id("ytch")
        channels.append(channel)

        supabase.table("users").update({
            "verified_yt_channels": channels,
            "yt_verification_code": None
        }).eq("user_id", user_id).execute()

        try:
            doc_sa = {
                "id": new_id("sa"),
                "user_id": user_id,
                "platform": "youtube",
                "account_id": ch_id or "",
                "account_name": channel.get("title") or channel.get("handle") or "",
                "account_handle": channel.get("handle") or "",
                "avatar_url": channel.get("thumbnail"),
                "verified": True,
                "verified_at": now_iso(),
            }
            supabase.table("social_accounts").upsert(doc_sa, on_conflict="platform,account_id").execute()
        except Exception as sa_err:
            logger.warning(f"Failed to upsert to social_accounts table: {sa_err}")

        add_notification(
            user_id=user_id,
            n_type="SOCIAL_VERIFIED",
            title="Social Account Verified",
            description=f"Your YouTube channel '{channel.get('title', payload.youtube_channel)}' was verified successfully!",
            related_entity={"type": "social"}
        )

        return {"ok": True, "channel": channel}
    except Exception as exc:
        detail = exc.detail if isinstance(exc, HTTPException) else str(exc)
        add_notification(
            user_id=user_id,
            n_type="SOCIAL_VERIFICATION_FAILED",
            title="Social Verification Failed",
            description=f"Verification failed: {detail}",
            related_entity={"type": "social"}
        )
        raise exc

@router.post("/social/start-youtube-verification")
async def start_youtube_verification(
    payload: StartYouTubeVerificationIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)

    channel = await fetch_youtube_channel(payload.youtube_channel)

    if not channel:
        raise HTTPException(400, "Channel not found")

    api_key = os.getenv("YOUTUBE_API_KEY")
    ch_id = channel.get("channel_id")
    if api_key:
        async with httpx.AsyncClient(timeout=5.0) as client:
            if not ch_id and channel.get("handle"):
                try:
                    h_val = channel.get("handle")
                    if h_val and not h_val.startswith("@"):
                        h_val = f"@{h_val}"
                    resp = await client.get(
                        "https://www.googleapis.com/youtube/v3/channels",
                        params={"part": "snippet", "forHandle": h_val, "key": api_key}
                    )
                    resp.raise_for_status()
                    data = resp.json()
                    items = data.get("items", [])
                    if items:
                        ch_id = items[0].get("id")
                        channel["channel_id"] = ch_id
                        snippet = items[0].get("snippet", {})
                        if snippet.get("title"):
                            channel["title"] = snippet["title"]
                        if snippet.get("thumbnails", {}).get("default", {}).get("url"):
                            channel["thumbnail"] = snippet["thumbnails"]["default"]["url"]
                    else:
                        raise HTTPException(400, f"YouTube channel with handle {channel.get('handle')} not found.")
                except HTTPException:
                    raise
                except Exception as e:
                    logger.warning(f"Failed to resolve channel info for handle {channel.get('handle')}: {e}")
            elif ch_id:
                try:
                    resp = await client.get(
                        "https://www.googleapis.com/youtube/v3/channels",
                        params={"part": "snippet", "id": ch_id, "key": api_key}
                    )
                    resp.raise_for_status()
                    data = resp.json()
                    items = data.get("items", [])
                    if items:
                        snippet = items[0].get("snippet", {})
                        if snippet.get("title"):
                            channel["title"] = snippet["title"]
                        if snippet.get("thumbnails", {}).get("default", {}).get("url"):
                            channel["thumbnail"] = snippet["thumbnails"]["default"]["url"]
                    else:
                        raise HTTPException(400, f"YouTube channel with ID {ch_id} not found.")
                except HTTPException:
                    raise
                except Exception as e:
                    logger.warning(f"Failed to fetch metadata for channel ID {ch_id}: {e}")

    try:
        users_resp = supabase.table("users").select("user_id, verified_yt_channels").execute()
        all_users = users_resp.data if hasattr(users_resp, "data") else users_resp.get("data", []) or []
        ch_handle = (channel.get("handle") or "").lower()
        for u in all_users:
            u_channels = u.get("verified_yt_channels") or []
            for uc in u_channels:
                if (ch_id and uc.get("channel_id") == ch_id) or \
                   (ch_handle and (uc.get("handle") or "").lower() == ch_handle):
                    raise HTTPException(400, "This channel is already verified.")
    except HTTPException:
        raise
    except Exception as e:
        logger.warning(f"Error checking duplicate channel verification: {e}")

    verification_code = f"OUTCLIP-{uuid.uuid4().hex[:6].upper()}"
    db_verification_code = f"{verification_code}:{ch_id or ''}"

    supabase.table("users").update({
        "yt_verification_code": db_verification_code
    }).eq("user_id", user["user_id"]).execute()

    return {
        "channel": channel,
        "verification_code": verification_code
    }

@router.delete("/social/verified-channels/{channel_id}")
async def remove_verified_channel(
    channel_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    channels = [c for c in (user.get("verified_yt_channels") or []) if c.get("id") != channel_id]
    supabase.table("users").update({"verified_yt_channels": channels}).eq("user_id", user["user_id"]).execute()
    return {"ok": True}

@router.get("/social/verification-status")
async def verification_status(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    channels = user.get("verified_yt_channels") or []
    return {"youtube_verified": len(channels) > 0, "channel_count": len(channels)}

@router.post("/youtube/fetch")
async def youtube_fetch(
    payload: dict,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    _ = await get_current_user(request, session_token, authorization)
    meta = await fetch_youtube_stats(payload.get("clip_url", ""))
    if not meta:
        return {"ok": False, "message": "Could not fetch. Enter analytics manually."}
    engagement = 0.0
    if meta["views"] > 0:
        engagement = round((meta["likes"] + meta["comments"]) / meta["views"] * 100.0, 2)
    return {
        "ok": True,
        "views": meta["views"],
        "likes": meta["likes"],
        "comments": meta["comments"],
        "engagement_pct": engagement,
        "title": meta["title"]
    }

@router.post("/profile/bank-details")
async def save_bank_details(
    payload: BankDetailsIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "EDITOR")

    socials = user.get("socials") or {}
    old_bank = socials.get("bank_details") or {}

    p_method = payload.payout_method.upper()
    if p_method not in ("UPI", "BANK"):
        raise HTTPException(400, "Payout method must be UPI or BANK")

    if p_method == "UPI":
        if not payload.upi_id or not payload.upi_id.strip():
            raise HTTPException(400, "UPI ID is required")
        upi_pattern = r"^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$"
        if not re.match(upi_pattern, payload.upi_id.strip()):
            raise HTTPException(400, "Invalid UPI ID format")
    else:
        if not payload.bank_name or not payload.bank_account_number or not payload.bank_ifsc:
            raise HTTPException(400, "Bank name, account number, and IFSC code are required")

    details_changed = (
        old_bank.get("payout_method") != p_method or
        old_bank.get("upi_id") != (payload.upi_id.strip() if payload.upi_id else None) or
        old_bank.get("bank_account_number") != payload.bank_account_number or
        old_bank.get("bank_ifsc") != payload.bank_ifsc
    )

    verified_state = old_bank.get("verified", False)
    if details_changed:
        verified_state = False

    new_bank = {
        "payout_method": p_method,
        "upi_id": payload.upi_id.strip() if payload.upi_id else None,
        "bank_name": payload.bank_name,
        "bank_account_number": payload.bank_account_number,
        "bank_account_name": payload.bank_account_name,
        "bank_ifsc": payload.bank_ifsc,
        "verified": verified_state,
        "razorpay_contact_id": old_bank.get("razorpay_contact_id") if not details_changed else None,
        "razorpay_fund_account_id": old_bank.get("razorpay_fund_account_id") if not details_changed else None,
    }

    socials["bank_details"] = new_bank
    upd = {"socials": socials}
    if p_method == "UPI":
        clean_upi = payload.upi_id.strip() if payload.upi_id else ""
        upd["payout_upi"] = clean_upi
        upd["upi_id"] = clean_upi
        upd["payout_status"] = "pending_verification"

    supabase.table("users").update(upd).eq("user_id", user["user_id"]).execute()
    return {
        "success": True,
        "ok": True,
        "message": "Done! please wait while we verify",
        "bank_details": new_bank
    }

@router.get("/notifications")
async def list_notifications(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    notifs = get_notifications(user["user_id"])
    unread_count = sum(1 for n in notifs if not n.get("is_read"))
    return {"notifications": notifs, "unread_count": unread_count}

@router.post("/notifications/{notification_id}/read")
async def read_notification(
    notification_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    ok = mark_notification_read(user["user_id"], notification_id)
    return {"ok": ok}

@router.post("/notifications/read-all")
async def read_all_notifications(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await get_current_user(request, session_token, authorization)
    ok = mark_all_notifications_read(user["user_id"])
    return {"ok": ok}

@router.post("/creator/apply")
async def creator_apply(payload: CreatorApplyIn):
    existing = (
        supabase.table("creator_applications")
        .select("application_id")
        .eq("email", payload.email)
        .eq("status", "PENDING")
        .execute()
    )

    if existing.data:
        raise HTTPException(
            400,
            "Application already submitted and awaiting review"
        )
    app_id = new_id("app")
    rec = {
        "application_id": app_id,
        "name": payload.name,
        "email": payload.email,
        "youtube": payload.youtube,
        "instagram": payload.instagram,
        "tiktok": payload.tiktok,
        "twitter": payload.twitter,
        "linkedin": payload.linkedin,
        "website": payload.website,
        "content_type": payload.content_type,
        "how_heard_about_us": payload.how_heard_about_us,
        "status": "PENDING",
        "created_at": now_iso()
    }
    supabase.table("creator_applications").insert(rec).execute()
    return {"ok": True, "application_id": app_id}
