# backend/routers/wallet.py
import os
import uuid
import logging
import re
from typing import Optional

import httpx
from fastapi import APIRouter, Request, HTTPException, Cookie, Header
from pydantic import BaseModel

from deps import (
    supabase, logger, get_current_user, require_role, clean_doc, new_id, now_iso,
    CashoutIn
)
from fee_calculator import calculate_payout_fees

router = APIRouter(prefix="/api", tags=["wallet"])

def calculate_razorpay_payout_charge(amount: float, mode: str) -> float:
    calc = calculate_payout_fees(amount, mode)
    return round(calc["transfer_charge"] + calc["gst"], 2)

async def create_razorpay_payout(user: dict, bank_details: dict, amount: float, payout_method: str, withdrawal_id: str) -> dict:
    key_id = os.environ.get("RAZORPAY_KEY_ID")
    key_secret = os.environ.get("RAZORPAY_KEY_SECRET")
    rz_acc = os.environ.get("RAZORPAYX_ACCOUNT_NUMBER")
    
    is_mock = not key_id or not key_secret or key_id == "placeholder_key" or key_secret == "placeholder_secret"
    if is_mock:
        return {
            "payout_id": f"pout_mock_{uuid.uuid4().hex[:12]}",
            "status": "processed" if amount == 1.0 else "processing",
            "utr": "UTR_MOCK_VERIFY" if amount == 1.0 else None
        }
        
    socials = user.get("socials") or {}
    contact_id = bank_details.get("razorpay_contact_id")
    async with httpx.AsyncClient(timeout=15.0) as client:
        if not contact_id:
            c_resp = await client.post(
                "https://api.razorpay.com/v1/contacts",
                auth=(key_id, key_secret),
                json={
                    "name": user.get("name") or user.get("username") or "Editor Payout",
                    "email": user.get("email"),
                    "type": "employee",
                    "reference_id": user["user_id"]
                }
            )
            c_resp.raise_for_status()
            contact_id = c_resp.json()["id"]
            bank_details["razorpay_contact_id"] = contact_id
            socials["bank_details"] = bank_details
            supabase.table("users").update({"socials": socials}).eq("user_id", user["user_id"]).execute()
            
        fund_account_id = bank_details.get("razorpay_fund_account_id")
        if not fund_account_id:
            if payout_method == "UPI":
                fa_payload = {
                    "contact_id": contact_id,
                    "account_type": "vpa",
                    "vpa": {"address": bank_details["upi_id"]}
                }
            else:
                fa_payload = {
                    "contact_id": contact_id,
                    "account_type": "bank_account",
                    "bank_account": {
                        "name": bank_details.get("bank_account_name") or user.get("name") or "Account Holder",
                        "ifsc": bank_details["bank_ifsc"],
                        "account_number": bank_details["bank_account_number"]
                    }
                }
            fa_resp = await client.post(
                "https://api.razorpay.com/v1/fund_accounts",
                auth=(key_id, key_secret),
                json=fa_payload
            )
            fa_resp.raise_for_status()
            fund_account_id = fa_resp.json()["id"]
            bank_details["razorpay_fund_account_id"] = fund_account_id
            socials["bank_details"] = bank_details
            supabase.table("users").update({"socials": socials}).eq("user_id", user["user_id"]).execute()
            
        p_resp = await client.post(
            "https://api.razorpay.com/v1/payouts",
            auth=(key_id, key_secret),
            json={
                "account_number": rz_acc or "placeholder_account",
                "fund_account_id": fund_account_id,
                "amount": int(round(amount * 100)),
                "currency": "INR",
                "mode": "UPI" if payout_method == "UPI" else "IMPS",
                "purpose": "payout",
                "queue_if_low_balance": True,
                "reference_id": withdrawal_id
            }
        )
        p_resp.raise_for_status()
        p_data = p_resp.json()
        return {
            "payout_id": p_data["id"],
            "status": p_data.get("status"),
            "utr": p_data.get("utr")
        }

from routers.admin import map_withdrawal_db_row

@router.post("/wallet/cashout")
async def cashout(
    payload: CashoutIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    if user.get("role") != "EDITOR":
        raise HTTPException(403, "Editor account required")
        
    amt = float(payload.amount)
    if amt <= 0:
        raise HTTPException(400, "Amount must be > 0")
        
    if amt < 100.0:
        raise HTTPException(400, "Minimum withdrawal amount is ₹100.")
        
    bal = float(user.get("wallet_balance") or 0.0)
    if amt > bal:
        raise HTTPException(400, f"Insufficient balance. Available: ₹{bal:.2f}")

    active_resp = (
        supabase.table("withdrawals")
        .select("status")
        .eq("user_id", user["user_id"])
        .neq("amount", 1.0)
        .in_("status", ["Requested", "Processing", "PENDING", "PROCESSING"])
        .execute()
    )
    if active_resp.data:
        raise HTTPException(400, "A withdrawal request is already processing. Please wait until it completes.")
        
    socials = user.get("socials") or {}
    bank_details = socials.get("bank_details")
    if not bank_details:
        raise HTTPException(400, "Payout account does not exist. Please configure payout details first.")
        
    payout_method = bank_details.get("payout_method")
    if payout_method == "UPI":
        if not bank_details.get("upi_id") or not bank_details.get("upi_id").strip():
            raise HTTPException(400, "Payout account details are incomplete.")
    else:
        if not bank_details.get("bank_account_number") or not bank_details.get("bank_account_number").strip():
            raise HTTPException(400, "Payout account details are incomplete.")
            
    if not bank_details.get("verified"):
        raise HTTPException(400, "Payout account is not verified. Please verify your payout details first.")
        
    calc = calculate_payout_fees(amt, payout_method)
    charge = calc["transfer_charge"]
    gst = calc["gst"]
    net_amt = calc["net_amount"]
    
    if net_amt <= 0:
        raise HTTPException(400, f"Withdrawal amount ₹{amt} is too low to cover Razorpay charges.")
        
    new_balance = round(bal - amt, 2)
    supabase.table("users").update({"wallet_balance": new_balance}).eq("user_id", user["user_id"]).execute()
    
    withdrawal_id = new_id("wd")
    payout_id = f"pout_mock_{uuid.uuid4().hex[:12]}"
    db_status = "Requested"
    payment_ref = None
    
    try:
        if payload.simulate_failure:
            raise Exception("Mocked Razorpay payout failure")
            
        p_res = await create_razorpay_payout(user, bank_details, amt, payout_method, withdrawal_id)
        payout_id = p_res["payout_id"]
        rz_status = p_res["status"]
        payment_ref = p_res.get("utr")
        
        if rz_status == "processed":
            db_status = "Paid"
            payment_ref = payment_ref or "UTR_SUCCESS"
        elif rz_status in ("failed", "rejected"):
            db_status = "Failed"
            raise Exception(f"Razorpay payout status was rejected: {rz_status}")
        elif rz_status in ("processing", "queued"):
            db_status = "Processing"
        else:
            db_status = "Requested"
            
    except Exception as payout_err:
        logger.warning(f"Razorpay payout failed. Restoring wallet balance. Error: {str(payout_err)}")
        supabase.table("users").update({"wallet_balance": bal}).eq("user_id", user["user_id"]).execute()
        
        failed_rec = {
            "withdrawal_id": withdrawal_id,
            "user_id": user["user_id"],
            "amount": round(amt, 2),
            "status": "Failed",
            "razorpay_payout_id": payout_id,
            "payment_reference": f"FAILED: {str(payout_err)}",
            "payout_method": payout_method,
            "fee_amount": charge,
            "gst_amount": gst,
            "net_amount": net_amt,
            "created_at": now_iso()
        }
        try:
            supabase.table("withdrawals").insert(failed_rec).execute()
        except Exception:
            legacy_rec = {
                "withdrawal_id": withdrawal_id,
                "user_id": user["user_id"],
                "amount": round(amt, 2),
                "status": "REJECTED",
                "razorpay_payout_id": f"Failed:{payout_method}",
                "payment_reference": f"FAILED: {str(payout_err)}",
                "created_at": now_iso()
            }
            supabase.table("withdrawals").insert(legacy_rec).execute()
            
        from deps import add_notification
        add_notification(
            user_id=user["user_id"],
            n_type="WITHDRAWAL_FAILED",
            title="Withdrawal Failed",
            description=f"Your withdrawal request of ₹{amt:.2f} failed: {str(payout_err)}",
            related_entity={"type": "wallet"}
        )
        raise HTTPException(400, f"Withdrawal execution failed: {str(payout_err)}")

    tx_rec = {
        "tx_id": new_id("tx"),
        "user_id": user["user_id"],
        "type": "WITHDRAWAL",
        "amount": amt,
        "description": f"Withdrawal request of ₹{amt} ({payout_method})",
        "razorpay_payment_id": payout_id,
        "created_at": now_iso()
    }
    try:
        supabase.table("transactions").insert(tx_rec).execute()
    except Exception as tx_err:
        tx_err_str = str(tx_err)
        if "constraint" in tx_err_str or "transactions_type_check" in tx_err_str or "23514" in tx_err_str:
            logger.warning("WITHDRAWAL type constraint failed. Retrying transaction insert with type PAYOUT.")
            tx_rec["type"] = "PAYOUT"
            try:
                supabase.table("transactions").insert(tx_rec).execute()
            except Exception:
                pass

    rec = {
        "withdrawal_id": withdrawal_id,
        "user_id": user["user_id"],
        "amount": round(amt, 2),
        "status": db_status,
        "razorpay_payout_id": payout_id,
        "payment_reference": payment_ref,
        "payout_method": payout_method,
        "fee_amount": charge,
        "gst_amount": gst,
        "net_amount": net_amt,
        "created_at": now_iso()
    }
    try:
        supabase.table("withdrawals").insert(rec).execute()
    except Exception as e:
        if "PGRST204" in str(e) or "payout_method" in str(e) or "fee_amount" in str(e) or "23514" in str(e) or "constraint" in str(e):
            legacy_status = "PENDING"
            if db_status == "Paid":
                legacy_status = "PAID"
            elif db_status == "Failed":
                legacy_status = "REJECTED"
            legacy_rec = {
                "withdrawal_id": withdrawal_id,
                "user_id": user["user_id"],
                "amount": round(amt, 2),
                "status": legacy_status,
                "razorpay_payout_id": f"{db_status}:{payout_method}" if payout_id.startswith("pout_mock") else payout_id,
                "payment_reference": payment_ref,
                "created_at": now_iso()
            }
            supabase.table("withdrawals").insert(legacy_rec).execute()
            rec = legacy_rec
        else:
            raise

    res_rec = map_withdrawal_db_row(dict(rec))
    from deps import add_notification
    add_notification(
        user_id=user["user_id"],
        n_type="WITHDRAWAL_REQUESTED",
        title="Withdrawal Requested",
        description=f"Your withdrawal request of ₹{amt:.2f} has been submitted (status: {db_status}).",
        related_entity={"type": "wallet"}
    )
    return {
        "ok": True,
        "withdrawal": res_rec,
        "remaining_balance": new_balance
    }

@router.get("/wallet/calculate-fees")
async def get_withdrawal_fees(
    amount: float,
    method: str = "UPI",
    request: Request = None
):
    if amount <= 0:
        raise HTTPException(400, "Amount must be > 0")
    return calculate_payout_fees(amount, method)

@router.post("/wallet/verify-account")
async def verify_account(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    if user.get("role") != "EDITOR":
        raise HTTPException(403, "Editor account required")
        
    socials = user.get("socials") or {}
    bank_details = socials.get("bank_details")
    if not bank_details:
        raise HTTPException(400, "Payout account does not exist. Please configure payout details first.")
        
    payout_method = bank_details.get("payout_method") or "UPI"
    
    bal = float(user.get("wallet_balance") or 0.0)
    if bal < 1.0:
        raise HTTPException(400, "Insufficient balance for verification. Required: ₹1.00")
        
    new_balance = round(bal - 1.0, 2)
    supabase.table("users").update({"wallet_balance": new_balance}).eq("user_id", user["user_id"]).execute()
    
    withdrawal_id = new_id("verify")
    payout_id = "VERIFICATION_DEDUCTION"
    payment_ref = "VERIFICATION_COMPLETED"
    db_status = "Paid"
    
    try:
        p_res = await create_razorpay_payout(user, bank_details, 1.0, payout_method, withdrawal_id)
        payout_id = p_res["payout_id"]
        rz_status = p_res["status"]
        payment_ref = p_res.get("utr") or "VERIFICATION_COMPLETED"
        
        if rz_status in ("failed", "rejected"):
            raise Exception(f"Verification payout rejected: {rz_status}")
        elif rz_status in ("processing", "queued"):
            db_status = "Processing"
        else:
            db_status = "Paid"
            
    except Exception as payout_err:
        logger.warning(f"Verification transfer failed. Restoring wallet balance. Error: {str(payout_err)}")
        supabase.table("users").update({"wallet_balance": bal}).eq("user_id", user["user_id"]).execute()
        
        failed_rec = {
            "withdrawal_id": withdrawal_id,
            "user_id": user["user_id"],
            "amount": 1.0,
            "status": "Failed",
            "razorpay_payout_id": payout_id,
            "payment_reference": f"FAILED: {str(payout_err)}",
            "payout_method": payout_method,
            "fee_amount": 0.0,
            "gst_amount": 0.0,
            "net_amount": 1.0,
            "created_at": now_iso()
        }
        try:
            supabase.table("withdrawals").insert(failed_rec).execute()
        except Exception:
            legacy_rec = {
                "withdrawal_id": withdrawal_id,
                "user_id": user["user_id"],
                "amount": 1.0,
                "status": "REJECTED",
                "razorpay_payout_id": f"Failed:{payout_method}",
                "payment_reference": f"FAILED: {str(payout_err)}",
                "created_at": now_iso()
            }
            supabase.table("withdrawals").insert(legacy_rec).execute()
            
        raise HTTPException(400, f"Account verification payout failed: {str(payout_err)}")
        
    bank_details["verified"] = True
    socials["bank_details"] = bank_details
    supabase.table("users").update({"socials": socials}).eq("user_id", user["user_id"]).execute()
    
    tx_rec = {
        "tx_id": new_id("tx"),
        "user_id": user["user_id"],
        "type": "VERIFICATION",
        "amount": 1.0,
        "description": "Account verification transfer",
        "razorpay_payment_id": payout_id,
        "created_at": now_iso()
    }
    try:
        supabase.table("transactions").insert(tx_rec).execute()
    except Exception as tx_err:
        tx_err_str = str(tx_err)
        if "constraint" in tx_err_str or "transactions_type_check" in tx_err_str or "23514" in tx_err_str:
            logger.warning("VERIFICATION type constraint failed. Retrying transaction insert with type PAYOUT.")
            tx_rec["type"] = "PAYOUT"
            try:
                supabase.table("transactions").insert(tx_rec).execute()
            except Exception:
                pass
        else:
            raise tx_err
            
    rec = {
        "withdrawal_id": withdrawal_id,
        "user_id": user["user_id"],
        "amount": 1.0,
        "status": db_status,
        "razorpay_payout_id": payout_id,
        "payment_reference": payment_ref,
        "payout_method": payout_method,
        "fee_amount": 0.0,
        "gst_amount": 0.0,
        "net_amount": 1.0,
        "created_at": now_iso()
    }
    try:
        supabase.table("withdrawals").insert(rec).execute()
    except Exception as e:
        if "PGRST204" in str(e) or "payout_method" in str(e) or "fee_amount" in str(e) or "23514" in str(e) or "constraint" in str(e):
            legacy_status = "PAID" if db_status == "Paid" else "PENDING"
            legacy_rec = {
                "withdrawal_id": withdrawal_id,
                "user_id": user["user_id"],
                "amount": 1.0,
                "status": legacy_status,
                "razorpay_payout_id": f"{db_status}:{payout_method}" if payout_id.startswith("pout_mock") else payout_id,
                "payment_reference": payment_ref,
                "created_at": now_iso()
            }
            supabase.table("withdrawals").insert(legacy_rec).execute()
            rec = legacy_rec
        else:
            raise
            
    return {
        "ok": True,
        "remaining_balance": new_balance,
        "bank_details": bank_details
    }

@router.get("/wallet/withdrawals")
async def list_withdrawals(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    resp = (
        supabase.table("withdrawals")
        .select("*")
        .eq("user_id", user["user_id"])
        .order("created_at", desc=True)
        .limit(200)
        .execute()
    )
    docs = resp.data or []
    
    try:
        tx_resp = (
            supabase.table("transactions")
            .select("*")
            .eq("user_id", user["user_id"])
            .eq("type", "REFUND")
            .execute()
        )
        tx_list = tx_resp.data or []
        for tx in tx_list:
            docs.append({
                "withdrawal_id": tx["tx_id"],
                "user_id": tx["user_id"],
                "amount": float(tx["amount"]),
                "status": "Paid",
                "razorpay_payout_id": tx.get("razorpay_payment_id") or "REFUND_TX",
                "payment_reference": "REFUND_COMPLETED",
                "payout_method": "WALLET",
                "fee_amount": 0.0,
                "gst_amount": 0.0,
                "net_amount": float(tx["amount"]),
                "created_at": tx["created_at"]
            })
    except Exception as tx_err:
        logger.warning(f"Could not load refund transactions: {str(tx_err)}")
        
    docs.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return [map_withdrawal_db_row(dict(row)) for row in docs]

@router.get("/earnings")
async def get_earnings(
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    if user.get("role") != "EDITOR":
        raise HTTPException(403, "Editor account required")
        
    parts_resp = (
        supabase.table("participations")
        .select("*, campaign:campaigns(title, status, bounty_pool)")
        .eq("editor_id", user["user_id"])
        .execute()
    )
    parts = parts_resp.data or []

    clips_resp = (
        supabase.table("clips")
        .select("campaign_id")
        .eq("editor_id", user["user_id"])
        .eq("is_deleted", False)
        .execute()
    )
    clips = clips_resp.data or []
    submitted_campaign_ids = {c["campaign_id"] for c in clips if c.get("campaign_id")}

    filtered_parts = []
    for p in parts:
        payout_amt = float(p.get("payout_amount") or 0.0)
        payout_status = p.get("payout_status") or "NONE"
        if payout_amt == 0.0 and payout_status == "NONE":
            continue
        if p.get("campaign_id") not in submitted_campaign_ids:
            continue
        filtered_parts.append(p)
    
    paid_earnings = sum(float(p.get("payout_amount") or 0.0) for p in filtered_parts if p.get("payout_status") == "COMPLETED")
    pending_earnings = sum(float(p.get("payout_amount") or 0.0) for p in filtered_parts if p.get("payout_status") == "PENDING")
    
    history = []
    for p in filtered_parts:
        camp = p.get("campaign") or {}
        history.append({
            "participation_id": p["participation_id"],
            "campaign_id": p["campaign_id"],
            "campaign_title": camp.get("title", "Unknown Campaign"),
            "campaign_status": camp.get("status", "Unknown Status"),
            "bounty_pool": camp.get("bounty_pool", 0.0),
            "payout_amount": p["payout_amount"],
            "payout_status": "PAID" if p["payout_status"] == "COMPLETED" else "PENDING",
            "payment_reference": p.get("payment_reference"),
            "paid_at": p.get("paid_at")
        })
        
    socials = user.get("socials") or {}
    bank_details = socials.get("bank_details") or {}
    payout_method = bank_details.get("payout_method") or "UPI"
    upi_id = bank_details.get("upi_id") or user.get("payout_upi")
    bank_name = bank_details.get("bank_name")
    bank_account_number = bank_details.get("bank_account_number")
    bank_account_name = bank_details.get("bank_account_name")
    bank_ifsc = bank_details.get("bank_ifsc")
    verified = bank_details.get("verified", False)

    db_upi = user.get("upi_id") or upi_id
    db_status = user.get("payout_status") or ("verified" if verified else "unverified")
    pending_payout_val = float(user.get("pending_payout") or 0.0)
    total_ocv_val = float(user.get("total_ocv") or 0.0)

    return {
        "paid_earnings": round(user.get("total_earnings") or 0.0, 2),
        "pending_earnings": round(pending_earnings, 2),
        "wallet_balance": round(user.get("wallet_balance") or 0.0, 2),
        "withdrawable_balance": round(user.get("wallet_balance") or 0.0, 2),
        "pending_settlement": round(pending_earnings, 2),
        "total_earnings": round(user.get("total_earnings") or 0.0, 2),
        "pending_payout": round(pending_payout_val, 2),
        "total_ocv": round(total_ocv_val, 2),
        "payout_status": db_status,
        "payout_method": payout_method,
        "upi_id": db_upi,
        "bank_name": bank_name,
        "bank_account_number": bank_account_number,
        "bank_account_name": bank_account_name,
        "bank_ifsc": bank_ifsc,
        "bank_details": {
            "payout_method": payout_method,
            "upi_id": db_upi,
            "bank_name": bank_name,
            "bank_account_number": bank_account_number,
            "bank_account_name": bank_account_name,
            "bank_ifsc": bank_ifsc,
            "verified": (db_status == "verified" or verified)
        },
        "history": history
    }

class SaveUpiIn(BaseModel):
    upi_id: str

@router.post("/wallet/save-upi")
async def save_upi(
    payload: SaveUpiIn,
    request: Request,
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    user = await get_current_user(request, session_token, authorization)
    await require_role(user, "EDITOR")

    clean_upi = payload.upi_id.strip() if payload.upi_id else ""
    upi_pattern = r"^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$"
    if not re.match(upi_pattern, clean_upi):
        raise HTTPException(400, "Invalid UPI ID format")

    socials = user.get("socials") or {}
    bank_details = socials.get("bank_details") or {}
    bank_details["payout_method"] = "UPI"
    bank_details["upi_id"] = clean_upi
    bank_details["verified"] = False
    socials["bank_details"] = bank_details

    supabase.table("users").update({
        "upi_id": clean_upi,
        "payout_upi": clean_upi,
        "payout_status": "pending_verification",
        "socials": socials
    }).eq("user_id", user["user_id"]).execute()

    return {
        "success": True,
        "message": "Done! please wait while we verify"
    }

