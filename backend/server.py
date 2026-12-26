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

from urllib.parse import urlparse
from fastapi import FastAPI, Request, Depends
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.cors import CORSMiddleware
from apscheduler.schedulers.asyncio import AsyncIOScheduler

import deps

# Re-export shared symbols for backwards compatibility with tests
from deps import (
    supabase, logger, IS_DEV, init_storage, now_iso, add_notification, get_notifications,
    mark_notification_read, mark_all_notifications_read, map_db_campaign, map_db_campaigns,
    clean_doc, clean_public_user, get_current_user, require_role, require_private_beta_user,
    get_engagement_multiplier, calculate_ocv, calculate_ocv_metrics,
    fetch_youtube_channel, fetch_youtube_stats, fetch_youtube_stats_batch
)
from routers.auth import router as auth_router
from routers.campaigns import router as campaigns_router, internal_router, recompute_campaign, complete_campaign_and_credit_wallets, sync_clips_internal
from routers.admin import router as admin_router, map_withdrawal_db_row, map_payout_status_bypass
from routers.wallet import router as wallet_router, create_razorpay_payout
from routers.social import router as social_router, social_oauth_callback_router
from routers.razorpay_payments import router as razorpay_router, webhook_router as razorpay_webhook_router

metrics_scheduler = AsyncIOScheduler()

@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        await init_storage()
        logger.info("Storage initialized")
    except Exception as e:
        logger.warning(f"Storage init failed (will retry on first upload): {e}")

    try:
        from jobs.sync_metrics import run_scheduled_metric_sync
        # Hourly tick; each clip's own freshness window (3h/6h/12h/24h) decides whether it is re-queried,
        # and a DB lease stops multiple backend workers from syncing concurrently.
        metrics_scheduler.add_job(
            run_scheduled_metric_sync,
            trigger="interval",
            minutes=60,
            id="sync_active_participations_job",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
            misfire_grace_time=300,
        )
        metrics_scheduler.start()
        logger.info("APScheduler initialized: metric sync scheduled hourly (per-clip freshness windows apply).")
    except Exception as e:
        logger.error(f"Failed to initialize APScheduler: {e}")

    yield

    if metrics_scheduler.running:
        metrics_scheduler.shutdown()
        logger.info("APScheduler shut down successfully.")

app = FastAPI(
    title="Outclip API",
    lifespan=lifespan,
    docs_url="/docs" if IS_DEV else None,
    redoc_url="/redoc" if IS_DEV else None,
    openapi_url="/openapi.json" if IS_DEV else None,
)
api = app

# Configured exact origins for CORS (never wildcard *.vercel.app; localhost allowed in dev only)
PRODUCTION_FRONTEND_ORIGIN = "https://out-clipped.vercel.app"
DEV_LOCAL_ORIGINS = (
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
)
_LOCALHOST_HOSTS = {"localhost", "127.0.0.1", "::1"}

def get_allowed_cors_origins() -> list[str]:
    allowed: list[str] = [PRODUCTION_FRONTEND_ORIGIN]
    if deps.IS_DEV:
        allowed.extend(DEV_LOCAL_ORIGINS)

    cors_env = os.environ.get("CORS_ORIGINS") or ""
    for raw in cors_env.split(","):
        origin = raw.strip()
        if not origin or "*" in origin:
            continue
        parsed = urlparse(origin)
        if parsed.scheme not in ("http", "https") or not parsed.netloc or parsed.path not in ("", "/"):
            continue
        origin = f"{parsed.scheme}://{parsed.netloc}"
        if deps.IS_PRODUCTION and (
            parsed.scheme != "https" or (parsed.hostname or "").lower() in _LOCALHOST_HOSTS
        ):
            continue
        if origin not in allowed:
            allowed.append(origin)
    return allowed

class StrictCORSMiddleware(CORSMiddleware):
    """Exact-origin CORS middleware with no wildcard subdomain regex and clean disallowed responses."""

    def is_allowed_origin(self, origin: str) -> bool:
        return origin in get_allowed_cors_origins()

    def preflight_response(self, request_headers):
        resp = super().preflight_response(request_headers)
        if resp.status_code != 200:
            for k in list(resp.headers.keys()):
                if k.lower().startswith("access-control-allow-"):
                    del resp.headers[k]
        return resp

    async def send(self, message, send, request_headers) -> None:
        origin = request_headers.get("Origin")
        if not origin or not self.is_allowed_origin(origin=origin):
            await send(message)
            return
        await super().send(message, send, request_headers)

app.add_middleware(
    StrictCORSMiddleware,
    allow_origins=get_allowed_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.error(f"Unhandled exception on {request.method} {request.url.path}: {exc}", exc_info=True)
    return JSONResponse(
        status_code=500,
        content={"detail": "Service temporarily unavailable. Database or resource connection error."},
    )

@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail},
    )

@app.get("/api/health")
@app.get("/health")
async def health_check():
    return {"status": "ok", "app": "Outclip API"}

# ---------------- Router registration / private beta access control ----------------
# PUBLIC (no session required):
#   GET  /health, /api/health            - liveness checks (static payload)
#   POST /api/auth/session               - OAuth session exchange (allowlist enforced inside)
#   POST /api/auth/logout                - session revocation
#   GET  /api/social/youtube/oauth/callback   - Google OAuth callback (single-use CSRF state + allowlist enforced inside)
#   GET  /api/social/instagram/oauth/callback - Instagram Unified Login callback (single-use CSRF state + allowlist enforced inside)
#   POST /api/social/instagram/webhooks/*     - Meta deauthorize / data-deletion (HMAC signed_request enforced inside)
#   POST /api/webhooks/razorpay               - Razorpay webhook (HMAC X-Razorpay-Signature enforced inside)
#   CORS preflight OPTIONS               - answered by CORSMiddleware before routing
# INTERNAL (own authorization):
#   POST /api/internal/sync-clips        - INTERNAL_SYNC_TOKEN via X-Internal-Key, or ADMIN session
# AUTHENTICATED (valid, unexpired session of an allowlisted user):
#   every other route. campaigns/admin/wallet/social routers are guarded at router level;
#   auth router routes are guarded individually (see routers/auth.py).
# ADMIN-ONLY: /api/admin/* additionally enforce require_role(user, "ADMIN") in each handler.
PRIVATE_BETA_DEPENDENCIES = [Depends(require_private_beta_user)]

app.include_router(auth_router)
app.include_router(internal_router)
app.include_router(social_oauth_callback_router)
app.include_router(campaigns_router, dependencies=PRIVATE_BETA_DEPENDENCIES)
app.include_router(admin_router, dependencies=PRIVATE_BETA_DEPENDENCIES)
app.include_router(wallet_router, dependencies=PRIVATE_BETA_DEPENDENCIES)
app.include_router(social_router, dependencies=PRIVATE_BETA_DEPENDENCIES)
app.include_router(razorpay_router, dependencies=PRIVATE_BETA_DEPENDENCIES)
app.include_router(razorpay_webhook_router)

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run("server:app", host="0.0.0.0", port=port, reload=True)

