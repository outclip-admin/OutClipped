# backend/server.py
"""Outclip backend - merit-based bounty marketplace for short-form video editors.

Stack: FastAPI + Supabase + Emergent Google OAuth + Emergent Object Storage + YouTube Data API v3.
"""
import os
import sys
import logging
from contextlib import asynccontextmanager

# Ensure backend directory is in PYTHONPATH when this module is imported
BASE_DIR = os.path.abspath(os.path.dirname(__file__))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.cors import CORSMiddleware
from apscheduler.schedulers.asyncio import AsyncIOScheduler

# Re-export shared symbols for backwards compatibility with tests
from deps import (
    supabase, logger, IS_DEV, init_storage, now_iso, add_notification, get_notifications,
    mark_notification_read, mark_all_notifications_read, map_db_campaign, map_db_campaigns,
    clean_doc, clean_public_user, get_current_user, require_role,
    get_retention_multiplier, get_engagement_multiplier, calculate_ocv, calculate_ocv_metrics, calc_points,
    fetch_youtube_channel, fetch_youtube_stats, fetch_youtube_stats_batch
)
from routers.auth import router as auth_router
from routers.campaigns import router as campaigns_router, recompute_campaign, complete_campaign_and_credit_wallets, sync_clips_internal
from routers.admin import router as admin_router, map_withdrawal_db_row, map_payout_status_bypass
from routers.wallet import router as wallet_router, create_razorpay_payout
from routers.social import router as social_router

metrics_scheduler = AsyncIOScheduler()

@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        await init_storage()
        logger.info("Storage initialized")
    except Exception as e:
        logger.warning(f"Storage init failed (will retry on first upload): {e}")

    try:
        from jobs.sync_metrics import sync_all_active_participations
        metrics_scheduler.add_job(
            sync_all_active_participations,
            trigger="interval",
            hours=3,
            id="sync_active_participations_job",
            replace_existing=True,
        )
        metrics_scheduler.start()
        logger.info("APScheduler initialized: sync_all_active_participations scheduled every 3 hours.")
    except Exception as e:
        logger.error(f"Failed to initialize APScheduler: {e}")

    yield

    if metrics_scheduler.running:
        metrics_scheduler.shutdown()
        logger.info("APScheduler shut down successfully.")

app = FastAPI(title="Outclip API", lifespan=lifespan)
api = app

# Configured origins for local dev and production deployments (Vercel, etc.)
origins = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
    "https://out-clipped.vercel.app",
]

cors_env = os.environ.get("CORS_ORIGINS")
if cors_env:
    for o in cors_env.split(","):
        o_clean = o.strip()
        if o_clean and o_clean != "*" and o_clean not in origins:
            origins.append(o_clean)

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    origin = request.headers.get("origin")
    if not origin or origin not in origins:
        origin = "http://localhost:3000"
    logger.error(f"Unhandled exception on {request.method} {request.url.path}: {exc}", exc_info=True)
    headers = {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods": "*",
        "Access-Control-Allow-Headers": "*",
    }
    return JSONResponse(
        status_code=500,
        content={"detail": "Service temporarily unavailable. Database or resource connection error."},
        headers=headers,
    )

@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    origin = request.headers.get("origin")
    if not origin or origin not in origins:
        origin = "http://localhost:3000"
    headers = {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods": "*",
        "Access-Control-Allow-Headers": "*",
    }
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail},
        headers=headers,
    )

@app.get("/api/health")
@app.get("/health")
async def health_check():
    return {"status": "ok", "app": "Outclip API"}

app.include_router(auth_router)
app.include_router(campaigns_router)
app.include_router(admin_router)
app.include_router(wallet_router)
app.include_router(social_router)

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run("server:app", host="0.0.0.0", port=port, reload=True)

