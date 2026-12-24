# backend/routers/razorpay_payments.py
import hashlib
import hmac
import json
import os
from typing import Optional

import deps
import razorpay
from deps import db_exec, logger, map_db_campaign, now_iso
from fastapi import APIRouter, Cookie, Header, HTTPException, Request
from pydantic import BaseModel

router = APIRouter(prefix="/api", tags=["razorpay"])
webhook_router = APIRouter(prefix="/api", tags=["razorpay-webhook"])


def _payment_provider() -> str:
    return (os.environ.get("PAYMENT_PROVIDER", "direct_upi") or "direct_upi").strip().lower()


def _razorpay_keys() -> tuple[str, str]:
    key_id = (os.environ.get("RAZORPAY_KEY_ID") or "").strip()
    key_secret = (os.environ.get("RAZORPAY_KEY_SECRET") or "").strip()
    return key_id, key_secret


class RazorpayVerifyIn(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str


@router.get("/payments/config")
async def get_payment_config():
    provider = _payment_provider()
    key_id, _ = _razorpay_keys()
    return {
        "provider": provider,
        "razorpay_key_id": key_id if provider == "razorpay" else None,
    }


@router.post("/campaigns/{campaign_id}/razorpay/create-order")
async def create_razorpay_order(
    campaign_id: str,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    if _payment_provider() != "razorpay":
        raise HTTPException(400, "Razorpay checkout is not enabled (PAYMENT_PROVIDER != razorpay)")

    user = await deps.get_current_user(request, session_token, authorization)
    await deps.require_role(user, "CREATOR")

    key_id, key_secret = _razorpay_keys()
    if not key_id or not key_secret:
        raise HTTPException(500, "Razorpay credentials are not configured")

    sb = deps.supabase
    camp_resp = await db_exec(
        sb.table("campaigns").select("*").eq("campaign_id", campaign_id).single()
    )
    campaign = camp_resp.data if hasattr(camp_resp, "data") else None
    if not campaign:
        raise HTTPException(404, "Campaign not found")
    campaign = map_db_campaign(campaign)

    if campaign.get("creator_id") != user.get("user_id") and user.get("role") != "ADMIN":
        raise HTTPException(403, "Forbidden")
    if campaign.get("status") != "AWAITING_FUNDING":
        raise HTTPException(400, "Campaign is not awaiting funding")
    if campaign.get("escrow_funded") is True:
        raise HTTPException(400, "Campaign is already funded")

    bounty = float(campaign.get("bounty_pool") or 0.0)
    fee_amt = float(
        campaign.get("platform_fee_amount")
        if campaign.get("platform_fee_amount") is not None
        # done by freebuff: bounty_pool is the editor pool (85% of total); derive the 15% fee from it
        else round(bounty * 0.15 / 0.85, 2)
    )
    total_payable = round(bounty + fee_amt, 2)
    amount_paise = int(round(total_payable * 100))
    if amount_paise <= 0:
        raise HTTPException(400, "Campaign payable amount must be positive")

    client = razorpay.Client(auth=(key_id, key_secret))
    order = client.order.create({
        "amount": amount_paise,
        "currency": "INR",
        "receipt": campaign_id[:40],
        "notes": {
            "campaign_id": campaign_id,
            "creator_id": user["user_id"],
        },
    })
    order_id = order["id"]

    await db_exec(
        sb.table("campaigns")
        .update({"escrow_order_id": order_id})
        .eq("campaign_id", campaign_id)
    )

    return {
        "order_id": order_id,
        "amount_paise": amount_paise,
        "currency": "INR",
        "key_id": key_id,
        "campaign_id": campaign_id,
    }


@router.post("/campaigns/{campaign_id}/razorpay/verify-payment")
async def verify_razorpay_payment(
    campaign_id: str,
    payload: RazorpayVerifyIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await deps.get_current_user(request, session_token, authorization)
    await deps.require_role(user, "CREATOR")

    _, key_secret = _razorpay_keys()
    if not key_secret:
        raise HTTPException(500, "Razorpay credentials are not configured")

    sb = deps.supabase
    camp_resp = await db_exec(
        sb.table("campaigns").select("*").eq("campaign_id", campaign_id).single()
    )
    campaign = camp_resp.data if hasattr(camp_resp, "data") else None
    if not campaign:
        raise HTTPException(404, "Campaign not found")
    campaign = map_db_campaign(campaign)

    if campaign.get("creator_id") != user.get("user_id") and user.get("role") != "ADMIN":
        raise HTTPException(403, "Forbidden")

    expected_order_id = campaign.get("escrow_order_id")
    if not expected_order_id or payload.razorpay_order_id != expected_order_id:
        raise HTTPException(400, "Razorpay order ID mismatch")

    msg = f"{payload.razorpay_order_id}|{payload.razorpay_payment_id}".encode("utf-8")
    expected_sig = hmac.new(key_secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected_sig, (payload.razorpay_signature or "").strip()):
        raise HTTPException(400, "Invalid Razorpay payment signature")

    if not campaign.get("escrow_funded"):
        upd = {
            "escrow_funded": True,
            "funding_reference": payload.razorpay_payment_id,
            "funded_at": now_iso(),
        }
        if campaign.get("status") == "AWAITING_FUNDING":
            upd["status"] = "PENDING_APPROVAL"
        await db_exec(
            sb.table("campaigns").update(upd).eq("campaign_id", campaign_id)
        )

    return {
        "ok": True,
        "campaign_id": campaign_id,
        "escrow_funded": True,
        "status": "PENDING_APPROVAL" if campaign.get("status") == "AWAITING_FUNDING" else campaign.get("status"),
        "payment_id": payload.razorpay_payment_id,
    }


@webhook_router.post("/webhooks/razorpay")
async def razorpay_webhook(
    request: Request,
    x_razorpay_signature: Optional[str] = Header(None, alias="X-Razorpay-Signature"),
):
    webhook_secret = (os.environ.get("RAZORPAY_WEBHOOK_SECRET") or "").strip()
    if not webhook_secret:
        raise HTTPException(500, "Razorpay webhook secret is not configured")

    raw_body = await request.body()
    expected_sig = hmac.new(webhook_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    if not x_razorpay_signature or not hmac.compare_digest(expected_sig, x_razorpay_signature.strip()):
        raise HTTPException(400, "Invalid Razorpay webhook signature")

    try:
        event = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(400, "Invalid webhook JSON payload")

    if event.get("event") == "payment.captured":
        payment_entity = (
            event.get("payload", {}).get("payment", {}).get("entity", {})
        )
        order_id = payment_entity.get("order_id")
        payment_id = payment_entity.get("id")
        notes = payment_entity.get("notes") or {}
        note_campaign_id = notes.get("campaign_id")

        sb = deps.supabase
        campaign = None
        if order_id:
            res = await db_exec(
                sb.table("campaigns").select("*").eq("escrow_order_id", order_id).limit(1)
            )
            if res.data:
                campaign = res.data[0]
        if not campaign and note_campaign_id:
            res = await db_exec(
                sb.table("campaigns").select("*").eq("campaign_id", note_campaign_id).limit(1)
            )
            if res.data:
                campaign = res.data[0]

        if campaign and not campaign.get("escrow_funded"):
            cid = campaign.get("campaign_id")
            upd = {
                "escrow_funded": True,
                "funding_reference": payment_id,
                "funded_at": now_iso(),
            }
            if campaign.get("status") == "AWAITING_FUNDING":
                upd["status"] = "PENDING_APPROVAL"
            await db_exec(sb.table("campaigns").update(upd).eq("campaign_id", cid))
            logger.info(f"Razorpay webhook marked campaign {cid} funded via payment {payment_id}")

    return {"status": "ok"}
