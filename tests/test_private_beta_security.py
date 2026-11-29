"""Automated security tests for OutClipped private-beta founder access control.

All tests are 100% isolated from production Supabase, Emergent Auth, and backend/local_dev.db.
"""
import os
import sys
import time
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest
from fastapi.testclient import TestClient

# Ensure backend directory is importable using the same module names as server.py
BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("SUPABASE_URL", "https://isolated-test.supabase.invalid")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "isolated-test-key")

import deps  # noqa: E402
import routers.auth as auth_module  # noqa: E402
import routers.campaigns as campaigns_module  # noqa: E402
import routers.admin as admin_module  # noqa: E402
import routers.wallet as wallet_module  # noqa: E402
import routers.social as social_module  # noqa: E402
from server import app  # noqa: E402


class _FakeResponse:
    def __init__(self, data: Any):
        self.data = data


class _FakeTableQuery:
    def __init__(self, store: "FakeSupabase", table_name: str):
        self._store = store
        self._table = table_name
        self._op = "select"
        self._payload: Any = None
        self._eq_filters: List[tuple] = []
        self._neq_filters: List[tuple] = []
        self._ilike_filters: List[tuple] = []
        self._single = False
        self._maybe_single = False
        self._limit: Optional[int] = None

    def select(self, *_args, **_kwargs):
        self._op = "select"
        return self

    def insert(self, payload: Any):
        self._op = "insert"
        self._payload = payload
        return self

    def upsert(self, payload: Any, **_kwargs):
        self._op = "insert"
        self._payload = payload
        return self

    def update(self, payload: dict):
        self._op = "update"
        self._payload = payload
        return self

    def delete(self):
        self._op = "delete"
        return self

    def eq(self, field: str, value: Any):
        self._eq_filters.append((field, value))
        return self

    def neq(self, field: str, value: Any):
        self._neq_filters.append((field, value))
        return self

    def ilike(self, field: str, pattern: str):
        self._ilike_filters.append((field, pattern))
        return self

    def order(self, *_args, **_kwargs):
        return self

    def limit(self, count: int):
        self._limit = count
        return self

    def single(self):
        self._single = True
        return self

    def maybe_single(self):
        self._maybe_single = True
        return self

    def _matches(self, row: dict) -> bool:
        for f, v in self._eq_filters:
            if row.get(f) != v:
                return False
        for f, v in self._neq_filters:
            if row.get(f) == v:
                return False
        for f, pat in self._ilike_filters:
            val = str(row.get(f) or "").lower()
            clean_pat = str(pat).lower().strip("%")
            if clean_pat not in val:
                return False
        return True

    def execute(self) -> _FakeResponse:
        self._store.operations.append((self._table, self._op))
        if self._store.fail_all or self._table in self._store.fail_tables:
            raise RuntimeError(f"Simulated Supabase outage on {self._table}")

        rows = self._store.tables.setdefault(self._table, [])

        if self._op == "insert":
            items = self._payload if isinstance(self._payload, list) else [self._payload]
            stored = [dict(item) for item in items]
            rows.extend(stored)
            return _FakeResponse(stored)

        matched = [r for r in rows if self._matches(r)]

        if self._op == "update":
            updated = []
            for r in matched:
                r.update(dict(self._payload))
                updated.append(dict(r))
            return _FakeResponse(updated)

        if self._op == "delete":
            self._store.tables[self._table] = [r for r in rows if not self._matches(r)]
            return _FakeResponse([dict(r) for r in matched])

        result = [dict(r) for r in matched]
        if self._limit is not None:
            result = result[: self._limit]
        if self._maybe_single:
            return _FakeResponse(result[0] if result else None)
        if self._single:
            if not result:
                raise RuntimeError("No rows found for single()")
            return _FakeResponse(result[0])
        return _FakeResponse(result)


class FakeSupabase:
    def __init__(self):
        self.tables: Dict[str, List[dict]] = {
            "users": [],
            "sessions": [],
            "campaigns": [],
            "clips": [],
            "participations": [],
            "withdrawals": [],
            "creator_applications": [],
            "notifications": [],
        }
        self.operations: List[tuple] = []
        self.fail_all: bool = False
        self.fail_tables: set = set()

    def table(self, name: str) -> _FakeTableQuery:
        return _FakeTableQuery(self, name)


@pytest.fixture(autouse=True)
def isolated_security_runtime(monkeypatch, tmp_path):
    """Patch Supabase across all routers, isolate SQLite to tmp_path, and reset caches."""
    fake_db = FakeSupabase()
    for mod in (deps, auth_module, campaigns_module, admin_module, wallet_module, social_module):
        if hasattr(mod, "supabase"):
            monkeypatch.setattr(mod, "supabase", fake_db)

    isolated_sqlite = tmp_path / "isolated_local_dev.db"
    monkeypatch.setattr(deps, "LOCAL_DB_PATH", isolated_sqlite)

    deps.invalidate_user_session_cache()

    # Default test setup: production mode with explicit allowlist so security controls are active
    monkeypatch.setenv("ENV", "production")
    monkeypatch.delenv("RENDER", raising=False)
    monkeypatch.setenv(
        "FOUNDER_ALLOWLIST_EMAILS",
        "founder.alpha@example.com,founder.beta@gmail.com,admin.founder@gmail.com",
    )
    monkeypatch.delenv("AUTH_REQUIRE_EMAIL_VERIFIED", raising=False)
    monkeypatch.delenv("INTERNAL_SYNC_TOKEN", raising=False)
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    deps.refresh_security_config_from_env()

    yield fake_db

    deps.invalidate_user_session_cache()
    app.dependency_overrides.clear()


def _mock_emergent_oauth(monkeypatch, payload: dict, status_code: int = 200):
    """Mock httpx.AsyncClient.get used by POST /api/auth/session."""
    mock_resp = MagicMock()
    mock_resp.status_code = status_code
    mock_resp.json.return_value = payload

    async def _fake_get(self, url, headers=None, **kwargs):
        assert url == deps.EMERGENT_AUTH_SESSION_URL
        return mock_resp

    monkeypatch.setattr(httpx.AsyncClient, "get", _fake_get)


def _seed_user_and_session(
    fake_db: FakeSupabase,
    *,
    user_id: str,
    email: str,
    role: str = "EDITOR",
    token: str = "tok_valid_1",
    expires_delta: timedelta = timedelta(days=7),
    wallet_balance: float = 0.0,
    total_earnings: float = 0.0,
    total_withdrawn: float = 0.0,
):
    user = {
        "user_id": user_id,
        "email": email,
        "name": user_id,
        "username": f"{user_id}_u",
        "role": role,
        "wallet_balance": wallet_balance,
        "total_earnings": total_earnings,
        "total_withdrawn": total_withdrawn,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    fake_db.tables["users"].append(dict(user))
    sess = {
        "session_token": token,
        "user_id": user_id,
        "expires_at": (datetime.now(timezone.utc) + expires_delta).isoformat(),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    fake_db.tables["sessions"].append(dict(sess))
    return user, sess


# ---------------------------------------------------------------------------
# 1. Allowlisted account can exchange a valid OAuth session
# ---------------------------------------------------------------------------
def test_01_allowlisted_account_can_exchange_oauth_session(monkeypatch, isolated_security_runtime):
    emergent_token = "emergent_broker_tok_should_not_be_reused"
    _mock_emergent_oauth(
        monkeypatch,
        {
            "id": "google_sub_123",
            "email": "founder.beta@gmail.com",
            "name": "Beta Founder",
            "picture": "https://example.com/avatar.png",
            "session_token": emergent_token,
        },
    )
    client = TestClient(app)
    resp = client.post("/api/auth/session", json={"session_id": "sid_valid_123"})

    assert resp.status_code == 200
    body = resp.json()
    assert body["email"] == "founder.beta@gmail.com"
    assert body["session_token"] != emergent_token
    assert len(body["session_token"]) >= 32
    assert resp.cookies.get("session_token") == body["session_token"]
    assert len(isolated_security_runtime.tables["users"]) == 1
    assert len(isolated_security_runtime.tables["sessions"]) == 1
    assert isolated_security_runtime.tables["sessions"][0]["session_token"] == body["session_token"]


# ---------------------------------------------------------------------------
# 2, 3, 4. Unauthorized account gets 403, creates NO user, creates NO session
# ---------------------------------------------------------------------------
def test_02_03_04_unauthorized_login_rejected_without_user_or_session(monkeypatch, isolated_security_runtime):
    _mock_emergent_oauth(
        monkeypatch,
        {
            "id": "google_sub_intruder",
            "email": "intruder@gmail.com",
            "name": "Intruder",
            "session_token": "emergent_tok_intruder",
        },
    )
    client = TestClient(app)
    # Also attempt to spoof an allowlisted email in the client request body: must be ignored
    resp = client.post(
        "/api/auth/session",
        json={"session_id": "sid_intruder", "email": "founder.beta@gmail.com"},
    )

    assert resp.status_code == 403
    assert "session_token" not in resp.cookies
    # Requirement 3 & 4: zero users created, zero sessions created, zero DB lookups executed
    assert isolated_security_runtime.tables["users"] == []
    assert isolated_security_runtime.tables["sessions"] == []
    assert isolated_security_runtime.operations == []


# ---------------------------------------------------------------------------
# 5 & 6. Missing or empty production allowlist fails closed (including unset ENV)
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "env_value,render_value,allowlist_value",
    [
        ("production", None, None),          # Missing allowlist in ENV=production
        (None, None, None),                  # Missing ENV must NOT default to dev -> fails closed
        ("development", "true", None),       # RENDER=true forces production even if ENV=development
        ("production", None, ""),            # Empty string allowlist
        ("production", None, "   ,  ,  "),   # Whitespace/commas-only allowlist
    ],
)
def test_05_06_missing_or_empty_production_allowlist_fails_closed(
    monkeypatch, isolated_security_runtime, env_value, render_value, allowlist_value
):
    if env_value is None:
        monkeypatch.delenv("ENV", raising=False)
    else:
        monkeypatch.setenv("ENV", env_value)

    if render_value is None:
        monkeypatch.delenv("RENDER", raising=False)
    else:
        monkeypatch.setenv("RENDER", render_value)

    if allowlist_value is None:
        monkeypatch.delenv("FOUNDER_ALLOWLIST_EMAILS", raising=False)
    else:
        monkeypatch.setenv("FOUNDER_ALLOWLIST_EMAILS", allowlist_value)

    deps.refresh_security_config_from_env()
    assert deps.IS_PRODUCTION is True

    _mock_emergent_oauth(
        monkeypatch,
        {"email": "founder.beta@gmail.com", "name": "Founder", "session_token": "tok"},
    )
    _seed_user_and_session(
        isolated_security_runtime,
        user_id="user_existing_founder",
        email="founder.beta@gmail.com",
        token="existing_tok_1",
    )

    client = TestClient(app)
    login_resp = client.post("/api/auth/session", json={"session_id": "sid_1"})
    assert login_resp.status_code == 503

    me_resp = client.get("/api/auth/me", headers={"Authorization": "Bearer existing_tok_1"})
    assert me_resp.status_code == 503


# ---------------------------------------------------------------------------
# 7. Email matching is case-insensitive and whitespace-tolerant
# ---------------------------------------------------------------------------
def test_07_email_matching_case_insensitive_and_whitespace_normalized(monkeypatch, isolated_security_runtime):
    monkeypatch.setenv(
        "FOUNDER_ALLOWLIST_EMAILS",
        "  Founder.MixedCase@Gmail.COM ,  SECOND.USER@Example.com  ",
    )
    deps.refresh_security_config_from_env()

    _mock_emergent_oauth(
        monkeypatch,
        {
            "email": "  founder.mixedcase@GMAIL.com \n",
            "name": "Mixed Case Founder",
            "session_token": "broker_tok",
        },
    )
    client = TestClient(app)
    resp = client.post("/api/auth/session", json={"session_id": "sid_case"})
    assert resp.status_code == 200
    data = resp.json()
    assert data["email"] == "founder.mixedcase@gmail.com"

    me_resp = client.get("/api/auth/me", headers={"Authorization": f"Bearer {data['session_token']}"})
    assert me_resp.status_code == 200
    assert me_resp.json()["user_id"] == data["user_id"]


# ---------------------------------------------------------------------------
# 8. Existing session belonging to an unauthorized email is rejected
# ---------------------------------------------------------------------------
def test_08_existing_session_for_unauthorized_email_rejected(monkeypatch, isolated_security_runtime):
    _seed_user_and_session(
        isolated_security_runtime,
        user_id="user_unauth_legacy",
        email="legacy.outsider@example.com",
        token="tok_outsider_legacy",
    )
    _seed_user_and_session(
        isolated_security_runtime,
        user_id="user_revoked_founder",
        email="founder.alpha@example.com",
        token="tok_alpha_cached",
    )

    client = TestClient(app)

    # Pre-existing outsider session is rejected with 403
    r1 = client.get("/api/auth/me", headers={"Authorization": "Bearer tok_outsider_legacy"})
    assert r1.status_code == 403

    # Warm cache for allowlisted user, then remove from allowlist -> must immediately reject
    r2 = client.get("/api/auth/me", headers={"Authorization": "Bearer tok_alpha_cached"})
    assert r2.status_code == 200

    monkeypatch.setenv("FOUNDER_ALLOWLIST_EMAILS", "founder.beta@gmail.com")
    deps.refresh_security_config_from_env()

    r3 = client.get("/api/auth/me", headers={"Authorization": "Bearer tok_alpha_cached"})
    assert r3.status_code == 403


# ---------------------------------------------------------------------------
# 9. Expired session is rejected (both uncached and across cache boundary)
# ---------------------------------------------------------------------------
def test_09_expired_session_rejected_including_cached(monkeypatch, isolated_security_runtime):
    _seed_user_and_session(
        isolated_security_runtime,
        user_id="user_expired",
        email="founder.beta@gmail.com",
        token="tok_already_expired",
        expires_delta=timedelta(seconds=-5),
    )
    _seed_user_and_session(
        isolated_security_runtime,
        user_id="user_expiring_soon",
        email="founder.beta@gmail.com",
        token="tok_expiring_soon",
        expires_delta=timedelta(seconds=2),
    )
    # Missing expires_at must also fail closed
    isolated_security_runtime.tables["sessions"].append(
        {"session_token": "tok_no_expiry", "user_id": "user_expiring_soon", "expires_at": ""}
    )

    client = TestClient(app)

    assert client.get("/api/auth/me", headers={"Authorization": "Bearer tok_already_expired"}).status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer tok_no_expiry"}).status_code == 401

    # Populate cache while session still has 2s left (much shorter than 30s CACHE_TTL_SECONDS)
    base_now = time.time()
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer tok_expiring_soon"}).status_code == 200

    # Advance clock by 5s (still < 30s cache TTL, but past session expires_at): must reject!
    monkeypatch.setattr(deps.time, "time", lambda: base_now + 5.0)
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer tok_expiring_soon"}).status_code == 401


# ---------------------------------------------------------------------------
# 10. Stale cookie does not prevent valid bearer authentication
# ---------------------------------------------------------------------------
def test_10_stale_cookie_does_not_shadow_valid_bearer(isolated_security_runtime):
    _seed_user_and_session(
        isolated_security_runtime,
        user_id="user_founder_ok",
        email="founder.beta@gmail.com",
        token="tok_good_bearer",
    )
    _seed_user_and_session(
        isolated_security_runtime,
        user_id="user_outsider_cookie",
        email="outsider@example.com",
        token="tok_outsider_cookie",
    )

    client = TestClient(app)

    # Case A: Dead/nonexistent cookie + valid Bearer
    client.cookies.set("session_token", "stale_dead_cookie_token")
    r_dead = client.get("/api/auth/me", headers={"Authorization": "Bearer tok_good_bearer"})
    assert r_dead.status_code == 200
    assert r_dead.json()["user_id"] == "user_founder_ok"

    # Case B: Non-allowlisted (403) cookie + valid Bearer
    client.cookies.set("session_token", "tok_outsider_cookie")
    r_unauth_cookie = client.get("/api/auth/me", headers={"Authorization": "Bearer tok_good_bearer"})
    assert r_unauth_cookie.status_code == 200
    assert r_unauth_cookie.json()["user_id"] == "user_founder_ok"


# ---------------------------------------------------------------------------
# 11. Supabase outage does not trigger production SQLite fallback
# ---------------------------------------------------------------------------
def test_11_supabase_outage_does_not_fallback_to_sqlite_in_production(monkeypatch, isolated_security_runtime):
    # Temporarily switch to dev mode ONLY to populate the local SQLite database with a valid session
    monkeypatch.setenv("ENV", "development")
    deps.refresh_security_config_from_env()
    deps._init_local_db()
    deps.save_local_user(
        {
            "user_id": "sqlite_founder",
            "email": "founder.beta@gmail.com",
            "name": "SQLite Cached Founder",
            "role": "ADMIN",
            "wallet_balance": 9999.0,
        }
    )
    deps.save_local_session(
        "tok_only_in_sqlite",
        "sqlite_founder",
        (datetime.now(timezone.utc) + timedelta(days=5)).isoformat(),
    )

    # Switch back to production mode
    monkeypatch.setenv("ENV", "production")
    deps.refresh_security_config_from_env()
    deps.invalidate_user_session_cache()

    client = TestClient(app)

    # 11a: Session absent in Supabase, present in SQLite -> must return 401 (no SQLite read)
    r_missing = client.get("/api/auth/me", headers={"Authorization": "Bearer tok_only_in_sqlite"})
    assert r_missing.status_code == 401

    # 11b: Supabase throws outage error -> must fail closed with 503 (never fallback to SQLite)
    isolated_security_runtime.fail_all = True
    r_outage = client.get("/api/auth/me", headers={"Authorization": "Bearer tok_only_in_sqlite"})
    assert r_outage.status_code == 503

    # 11c: Login during Supabase outage in production -> must fail closed with 503
    _mock_emergent_oauth(
        monkeypatch,
        {"email": "founder.beta@gmail.com", "name": "Founder", "session_token": "t"},
    )
    r_login_outage = client.post("/api/auth/session", json={"session_id": "sid_outage"})
    assert r_login_outage.status_code == 503


# ---------------------------------------------------------------------------
# 12. Unauthenticated requests to protected application endpoints are rejected
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "method,path,payload",
    [
        ("GET", "/api/auth/me", None),
        ("GET", "/api/profile/me/full", None),
        ("GET", "/api/profile/by-username/someuser", None),
        ("GET", "/api/profile/by-id/user_123", None),
        ("GET", "/api/users/user_123", None),
        ("GET", "/api/campaigns", None),
        ("GET", "/api/campaigns/camp_123", None),
        ("GET", "/api/clips", None),
        ("GET", "/api/leaderboard/lifetime", None),
        ("GET", "/api/leaderboard/monthly", None),
        ("GET", "/api/leaderboard/campaign/camp_123", None),
        ("GET", "/api/dashboard", None),
        ("GET", "/api/talent", None),
        ("GET", "/api/resources", None),
        ("GET", "/api/files/outclip/uploads/u1/secret.mp4", None),
        ("POST", "/api/creator/apply", {"name": "Test", "email": "a@b.com", "content_type": "Tech"}),
        ("GET", "/api/notifications", None),
        ("GET", "/api/wallet/calculate-fees?amount=1000&mode=UPI", None),
        ("GET", "/api/wallet/withdrawals", None),
        ("GET", "/api/earnings", None),
        ("GET", "/api/admin/overview", None),
    ],
)
def test_12_unauthenticated_requests_to_protected_endpoints_rejected(
    isolated_security_runtime, method, path, payload
):
    client = TestClient(app)
    resp = client.request(method, path, json=payload) if payload is not None else client.request(method, path)
    assert resp.status_code == 401, f"Expected 401 for {method} {path}, got {resp.status_code}"


# ---------------------------------------------------------------------------
# 13. Health endpoint remains publicly accessible
# ---------------------------------------------------------------------------
def test_13_health_endpoints_publicly_accessible(monkeypatch, isolated_security_runtime):
    # Even when FOUNDER_ALLOWLIST_EMAILS is missing in production, liveness probes stay 200
    monkeypatch.delenv("FOUNDER_ALLOWLIST_EMAILS", raising=False)
    deps.refresh_security_config_from_env()

    client = TestClient(app)
    for path in ("/health", "/api/health"):
        resp = client.get(path)
        assert resp.status_code == 200
        assert resp.json() == {"status": "ok", "app": "Outclip API"}


# ---------------------------------------------------------------------------
# 14. CORS preflight still works
# ---------------------------------------------------------------------------
@pytest.mark.parametrize("path,req_method", [("/api/campaigns", "GET"), ("/api/auth/session", "POST")])
def test_14_cors_preflight_options_works_without_auth(path, req_method):
    client = TestClient(app)
    resp = client.options(
        path,
        headers={
            "Origin": "https://out-clipped.vercel.app",
            "Access-Control-Request-Method": req_method,
            "Access-Control-Request-Headers": "Authorization, Content-Type",
        },
    )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "https://out-clipped.vercel.app"
    assert resp.headers.get("access-control-allow-credentials") == "true"


# ---------------------------------------------------------------------------
# 15. Internal sync remains protected
# ---------------------------------------------------------------------------
def test_15_internal_sync_protection(monkeypatch, isolated_security_runtime):
    monkeypatch.setenv("INTERNAL_SYNC_TOKEN", "super_secret_sync_key_12345")
    monkeypatch.setattr(
        campaigns_module,
        "sync_clips_internal",
        AsyncMock(return_value={"status": "success", "synced_clips_count": 0}),
    )

    _seed_user_and_session(
        isolated_security_runtime,
        user_id="editor_founder",
        email="founder.beta@gmail.com",
        role="EDITOR",
        token="tok_editor_founder",
    )
    _seed_user_and_session(
        isolated_security_runtime,
        user_id="admin_founder",
        email="admin.founder@gmail.com",
        role="ADMIN",
        token="tok_admin_founder",
    )

    client = TestClient(app)

    # Unauthenticated -> 401
    assert client.post("/api/internal/sync-clips").status_code == 401

    # Wrong internal key -> 401
    assert client.post("/api/internal/sync-clips", headers={"X-Internal-Key": "wrong_key"}).status_code == 401

    # Non-admin allowlisted user -> 401
    assert (
        client.post("/api/internal/sync-clips", headers={"Authorization": "Bearer tok_editor_founder"}).status_code
        == 401
    )

    # Valid internal key -> 200
    r_key = client.post("/api/internal/sync-clips", headers={"X-Internal-Key": "super_secret_sync_key_12345"})
    assert r_key.status_code == 200
    assert r_key.json()["status"] == "success"

    # Allowlisted ADMIN session -> 200
    r_admin = client.post("/api/internal/sync-clips", headers={"Authorization": "Bearer tok_admin_founder"})
    assert r_admin.status_code == 200


# ---------------------------------------------------------------------------
# 16. Admin endpoints remain admin-only
# ---------------------------------------------------------------------------
def test_16_admin_endpoints_restricted_to_allowlisted_admins(isolated_security_runtime):
    _seed_user_and_session(
        isolated_security_runtime,
        user_id="editor_founder",
        email="founder.beta@gmail.com",
        role="EDITOR",
        token="tok_editor",
    )
    _seed_user_and_session(
        isolated_security_runtime,
        user_id="creator_founder",
        email="founder.alpha@example.com",
        role="CREATOR",
        token="tok_creator",
    )
    _seed_user_and_session(
        isolated_security_runtime,
        user_id="admin_founder",
        email="admin.founder@gmail.com",
        role="ADMIN",
        token="tok_admin",
    )

    client = TestClient(app)

    assert client.get("/api/admin/overview").status_code == 401
    assert client.get("/api/admin/overview", headers={"Authorization": "Bearer tok_editor"}).status_code == 403
    assert client.get("/api/admin/overview", headers={"Authorization": "Bearer tok_creator"}).status_code == 403
    assert (
        client.post(
            "/api/admin/withdrawal-requests/req_1/approve",
            headers={"Authorization": "Bearer tok_editor"},
        ).status_code
        == 403
    )
    assert client.get("/api/admin/overview", headers={"Authorization": "Bearer tok_admin"}).status_code == 200


# ---------------------------------------------------------------------------
# 17. Existing authorized founder records retain their IDs, roles, and balances
# ---------------------------------------------------------------------------
def test_17_existing_founder_preserves_id_role_and_balances(monkeypatch, isolated_security_runtime):
    existing_founder = {
        "user_id": "user_founder_immutable_001",
        "email": "admin.founder@gmail.com",
        "name": "Original Name",
        "username": "founder_og",
        "role": "ADMIN",
        "wallet_balance": 42500.75,
        "total_earnings": 85000.50,
        "total_withdrawn": 42499.75,
        "payout_upi": "founder@upi",
        "created_at": "2026-01-15T10:00:00+00:00",
    }
    isolated_security_runtime.tables["users"].append(dict(existing_founder))

    _mock_emergent_oauth(
        monkeypatch,
        {
            "email": "ADMIN.FOUNDER@gmail.com",
            "name": "Updated Display Name",
            "picture": "https://example.com/new.png",
            "session_token": "emergent_tok",
        },
    )

    client = TestClient(app)
    resp = client.post("/api/auth/session", json={"session_id": "sid_founder"})
    assert resp.status_code == 200
    body = resp.json()

    # Exact preservation of user_id, role, balances, username, payout_upi, and row count
    assert len(isolated_security_runtime.tables["users"]) == 1
    assert body["user_id"] == "user_founder_immutable_001"
    assert body["role"] == "ADMIN"
    assert body["wallet_balance"] == 42500.75
    assert body["total_earnings"] == 85000.50
    assert body["total_withdrawn"] == 42499.75
    assert body["username"] == "founder_og"
    assert body["payout_upi"] == "founder@upi"


# ---------------------------------------------------------------------------
# Additional: unverified email claims are rejected
# ---------------------------------------------------------------------------
def test_18_email_verified_claims_enforced(monkeypatch, isolated_security_runtime):
    client = TestClient(app)

    # Explicit False email_verified -> 403 even for allowlisted email
    _mock_emergent_oauth(
        monkeypatch,
        {"email": "founder.beta@gmail.com", "email_verified": False, "session_token": "t"},
    )
    assert client.post("/api/auth/session", json={"session_id": "sid_unv"}).status_code == 403
    assert isolated_security_runtime.tables["users"] == []

    # Strict mode AUTH_REQUIRE_EMAIL_VERIFIED=true rejects missing email_verified claim
    monkeypatch.setenv("AUTH_REQUIRE_EMAIL_VERIFIED", "true")
    deps.refresh_security_config_from_env()
    _mock_emergent_oauth(
        monkeypatch,
        {"email": "founder.beta@gmail.com", "session_token": "t"},
    )
    assert client.post("/api/auth/session", json={"session_id": "sid_missing_claim"}).status_code == 403

    # Strict mode accepts explicit email_verified=True
    _mock_emergent_oauth(
        monkeypatch,
        {"email": "founder.beta@gmail.com", "email_verified": True, "session_token": "t"},
    )
    assert client.post("/api/auth/session", json={"session_id": "sid_verified_true"}).status_code == 200


# ---------------------------------------------------------------------------
# Additional: local development mode & logout revocation
# ---------------------------------------------------------------------------
def test_19_local_dev_mode_and_public_logout_revocation(monkeypatch, isolated_security_runtime):
    # Explicit local development mode without allowlist does not block local dev
    monkeypatch.setenv("ENV", "development")
    monkeypatch.delenv("RENDER", raising=False)
    monkeypatch.delenv("FOUNDER_ALLOWLIST_EMAILS", raising=False)
    deps.refresh_security_config_from_env()
    assert deps.IS_DEV is True
    assert deps.IS_PRODUCTION is False

    _mock_emergent_oauth(
        monkeypatch,
        {"email": "local.dev.tester@gmail.com", "name": "Dev Tester", "session_token": "dev_tok"},
    )
    client = TestClient(app)
    login_resp = client.post("/api/auth/session", json={"session_id": "sid_dev"})
    assert login_resp.status_code == 200
    tok = login_resp.json()["session_token"]

    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {tok}"}).status_code == 200

    # Logout is public without credentials AND revokes active sessions when token is supplied
    assert TestClient(app).post("/api/auth/logout").status_code == 200
    assert client.post("/api/auth/logout", headers={"Authorization": f"Bearer {tok}"}).status_code == 200
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {tok}"}).status_code == 401


# ===========================================================================
# Critical Blocker Tests — CORS (1–7), Email Verification (8–13), Roles (14–17)
# ===========================================================================

def test_cors_01_exact_production_and_configured_preview_origins_accepted(monkeypatch):
    monkeypatch.setenv(
        "CORS_ORIGINS",
        "https://out-clipped-git-staging-team.vercel.app, https://preview.outclipped.com ",
    )
    client = TestClient(app)

    for allowed_origin in (
        "https://out-clipped.vercel.app",
        "https://out-clipped-git-staging-team.vercel.app",
        "https://preview.outclipped.com",
    ):
        resp = client.get("/api/health", headers={"Origin": allowed_origin})
        assert resp.status_code == 200
        assert resp.headers.get("access-control-allow-origin") == allowed_origin
        assert resp.headers.get("access-control-allow-credentials") == "true"


@pytest.mark.parametrize(
    "attacker_origin",
    [
        "https://evil-attacker.vercel.app",
        "https://out-clipped-phishing.vercel.app",
        "https://sub.out-clipped.vercel.app",
    ],
)
def test_cors_02_arbitrary_attacker_vercel_origin_rejected(attacker_origin):
    client = TestClient(app)

    pre = client.options(
        "/api/auth/me",
        headers={
            "Origin": attacker_origin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "Authorization",
        },
    )
    assert pre.status_code == 400
    assert "access-control-allow-origin" not in pre.headers
    assert "access-control-allow-credentials" not in pre.headers

    get_resp = client.get("/api/health", headers={"Origin": attacker_origin})
    assert "access-control-allow-origin" not in get_resp.headers
    assert "access-control-allow-credentials" not in get_resp.headers


def test_cors_03_unrelated_external_origin_rejected():
    client = TestClient(app)
    origin = "https://attacker.example.org"

    pre = client.options(
        "/api/campaigns",
        headers={"Origin": origin, "Access-Control-Request-Method": "GET"},
    )
    assert pre.status_code == 400
    assert "access-control-allow-origin" not in pre.headers

    resp = client.get("/api/health", headers={"Origin": origin})
    assert "access-control-allow-origin" not in resp.headers


@pytest.mark.parametrize("local_origin", ["http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:5173"])
def test_cors_04_localhost_rejected_in_production(monkeypatch, local_origin):
    # Even if mistakenly present in CORS_ORIGINS, localhost/127.0.0.1 must be rejected in production
    monkeypatch.setenv("ENV", "production")
    monkeypatch.setenv("CORS_ORIGINS", local_origin)
    deps.refresh_security_config_from_env()
    assert deps.IS_PRODUCTION is True

    client = TestClient(app)
    pre = client.options(
        "/api/auth/session",
        headers={"Origin": local_origin, "Access-Control-Request-Method": "POST"},
    )
    assert pre.status_code == 400
    assert "access-control-allow-origin" not in pre.headers

    resp = client.get("/api/health", headers={"Origin": local_origin})
    assert "access-control-allow-origin" not in resp.headers


@pytest.mark.parametrize("local_origin", ["http://localhost:3000", "http://127.0.0.1:5173"])
def test_cors_05_localhost_accepted_in_development(monkeypatch, local_origin):
    monkeypatch.setenv("ENV", "development")
    monkeypatch.delenv("RENDER", raising=False)
    deps.refresh_security_config_from_env()
    assert deps.IS_DEV is True

    client = TestClient(app)
    pre = client.options(
        "/api/auth/session",
        headers={
            "Origin": local_origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type, Authorization",
        },
    )
    assert pre.status_code == 200
    assert pre.headers.get("access-control-allow-origin") == local_origin
    assert pre.headers.get("access-control-allow-credentials") == "true"

    resp = client.get("/api/health", headers={"Origin": local_origin})
    assert resp.headers.get("access-control-allow-origin") == local_origin


def test_cors_06_options_preflight_preserves_valid_headers():
    client = TestClient(app)
    resp = client.options(
        "/api/auth/session",
        headers={
            "Origin": "https://out-clipped.vercel.app",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type, Authorization",
        },
    )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "https://out-clipped.vercel.app"
    assert resp.headers.get("access-control-allow-credentials") == "true"
    assert "POST" in (resp.headers.get("access-control-allow-methods") or "")
    allowed_hdrs = (resp.headers.get("access-control-allow-headers") or "").lower()
    assert "authorization" in allowed_hdrs and "content-type" in allowed_hdrs


def test_cors_07_error_responses_do_not_inject_invalid_cors_headers(isolated_security_runtime):
    client = TestClient(app, raise_server_exceptions=False)

    # Disallowed origin hitting 401 -> must NOT get localhost fallback or wildcard headers
    r_unauth_evil = client.get("/api/campaigns", headers={"Origin": "https://evil-attacker.vercel.app"})
    assert r_unauth_evil.status_code == 401
    assert "access-control-allow-origin" not in r_unauth_evil.headers
    assert "access-control-allow-credentials" not in r_unauth_evil.headers
    assert r_unauth_evil.headers.get("access-control-allow-headers") != "*"
    assert r_unauth_evil.headers.get("access-control-allow-methods") != "*"

    # Allowed origin hitting 401 -> gets exact origin + credentials, NEVER wildcard allow-headers/methods
    r_unauth_ok = client.get("/api/campaigns", headers={"Origin": "https://out-clipped.vercel.app"})
    assert r_unauth_ok.status_code == 401
    assert r_unauth_ok.headers.get("access-control-allow-origin") == "https://out-clipped.vercel.app"
    assert r_unauth_ok.headers.get("access-control-allow-credentials") == "true"
    assert "access-control-allow-headers" not in r_unauth_ok.headers
    assert "access-control-allow-methods" not in r_unauth_ok.headers


def test_email_08_gmail_without_verification_claim_accepted_if_allowlisted(monkeypatch, isolated_security_runtime):
    monkeypatch.setenv("FOUNDER_ALLOWLIST_EMAILS", "bangeradhruv@gmail.com")
    deps.refresh_security_config_from_env()
    _mock_emergent_oauth(
        monkeypatch,
        {"email": "bangeradhruv@gmail.com", "name": "Dhruv", "session_token": "tok"},
    )
    resp = TestClient(app).post("/api/auth/session", json={"session_id": "sid_gmail"})
    assert resp.status_code == 200
    assert resp.json()["email"] == "bangeradhruv@gmail.com"


def test_email_09_googlemail_without_verification_claim_accepted_if_allowlisted(monkeypatch, isolated_security_runtime):
    monkeypatch.setenv("FOUNDER_ALLOWLIST_EMAILS", "founder@googlemail.com")
    deps.refresh_security_config_from_env()
    _mock_emergent_oauth(
        monkeypatch,
        {"email": "founder@googlemail.com", "name": "Founder", "session_token": "tok"},
    )
    resp = TestClient(app).post("/api/auth/session", json={"session_id": "sid_googlemail"})
    assert resp.status_code == 200
    assert resp.json()["email"] == "founder@googlemail.com"


@pytest.mark.parametrize("custom_email", ["dhruv@outclipped.com", "founder.alpha@example.com"])
def test_email_10_custom_domain_without_verification_claim_rejected(
    monkeypatch, isolated_security_runtime, custom_email
):
    monkeypatch.setenv("FOUNDER_ALLOWLIST_EMAILS", "dhruv@outclipped.com,founder.alpha@example.com")
    deps.refresh_security_config_from_env()
    _mock_emergent_oauth(
        monkeypatch,
        {"email": custom_email, "name": "Custom Domain User", "session_token": "tok"},
    )
    resp = TestClient(app).post("/api/auth/session", json={"session_id": "sid_custom"})
    assert resp.status_code == 403
    assert isolated_security_runtime.tables["users"] == []
    assert isolated_security_runtime.tables["sessions"] == []
    assert isolated_security_runtime.operations == []


@pytest.mark.parametrize(
    "claims",
    [
        {"email_verified": False},
        {"verified_email": False},
        {"email_verified": "false"},
        {"email_verified": True, "verified_email": False},
        {"email_verified": False, "verified_email": True},
        {"email_verified": None},
    ],
)
def test_email_11_explicitly_false_or_invalid_verification_claim_rejected(
    monkeypatch, isolated_security_runtime, claims
):
    _mock_emergent_oauth(
        monkeypatch,
        {"email": "founder.beta@gmail.com", "session_token": "tok", **claims},
    )
    resp = TestClient(app).post("/api/auth/session", json={"session_id": "sid_false_claim"})
    assert resp.status_code == 403
    assert isolated_security_runtime.tables["users"] == []
    assert isolated_security_runtime.tables["sessions"] == []
    assert isolated_security_runtime.operations == []


@pytest.mark.parametrize("claim_key,claim_val", [("email_verified", True), ("verified_email", True)])
def test_email_12_explicitly_true_verification_claim_accepted_for_allowlisted_custom_domain(
    monkeypatch, isolated_security_runtime, claim_key, claim_val
):
    monkeypatch.setenv("FOUNDER_ALLOWLIST_EMAILS", "dhruv@outclipped.com")
    deps.refresh_security_config_from_env()
    _mock_emergent_oauth(
        monkeypatch,
        {"email": "dhruv@outclipped.com", claim_key: claim_val, "session_token": "tok"},
    )
    resp = TestClient(app).post("/api/auth/session", json={"session_id": "sid_verified_custom"})
    assert resp.status_code == 200
    assert resp.json()["email"] == "dhruv@outclipped.com"


def test_email_13_unauthorized_email_remains_rejected_even_when_verified(monkeypatch, isolated_security_runtime):
    _mock_emergent_oauth(
        monkeypatch,
        {"email": "outsider@gmail.com", "email_verified": True, "session_token": "tok"},
    )
    resp = TestClient(app).post("/api/auth/session", json={"session_id": "sid_outsider"})
    assert resp.status_code == 403
    assert isolated_security_runtime.tables["users"] == []
    assert isolated_security_runtime.tables["sessions"] == []


@pytest.mark.parametrize("target_role", ["EDITOR", "CREATOR"])
def test_admin_14_admin_cannot_self_demote(isolated_security_runtime, target_role):
    _seed_user_and_session(
        isolated_security_runtime,
        user_id="user_admin_1",
        email="admin.founder@gmail.com",
        role="ADMIN",
        token="tok_admin_1",
    )
    client = TestClient(app)
    resp = client.post(
        "/api/auth/set-role",
        json={"role": target_role},
        headers={"Authorization": "Bearer tok_admin_1"},
    )
    assert resp.status_code == 403
    assert isolated_security_runtime.tables["users"][0]["role"] == "ADMIN"


def test_admin_15_editor_can_switch_to_creator(isolated_security_runtime):
    _seed_user_and_session(
        isolated_security_runtime,
        user_id="user_ed_1",
        email="founder.beta@gmail.com",
        role="EDITOR",
        token="tok_ed_1",
    )
    client = TestClient(app)
    resp = client.post(
        "/api/auth/set-role",
        json={"role": "CREATOR"},
        headers={"Authorization": "Bearer tok_ed_1"},
    )
    assert resp.status_code == 200
    assert resp.json()["role"] == "CREATOR"
    assert isolated_security_runtime.tables["users"][0]["role"] == "CREATOR"


def test_admin_16_creator_can_switch_to_editor(isolated_security_runtime):
    _seed_user_and_session(
        isolated_security_runtime,
        user_id="user_cr_1",
        email="founder.beta@gmail.com",
        role="CREATOR",
        token="tok_cr_1",
    )
    client = TestClient(app)
    resp = client.post(
        "/api/auth/set-role",
        json={"role": "EDITOR"},
        headers={"Authorization": "Bearer tok_cr_1"},
    )
    assert resp.status_code == 200
    assert resp.json()["role"] == "EDITOR"
    assert isolated_security_runtime.tables["users"][0]["role"] == "EDITOR"


@pytest.mark.parametrize("initial_role", ["EDITOR", "CREATOR"])
def test_admin_17_non_admin_cannot_promote_to_admin(isolated_security_runtime, initial_role):
    _seed_user_and_session(
        isolated_security_runtime,
        user_id="user_nonadmin",
        email="founder.beta@gmail.com",
        role=initial_role,
        token="tok_nonadmin",
    )
    client = TestClient(app)
    resp = client.post(
        "/api/auth/set-role",
        json={"role": "ADMIN"},
        headers={"Authorization": "Bearer tok_nonadmin"},
    )
    assert resp.status_code == 400
    assert isolated_security_runtime.tables["users"][0]["role"] == initial_role


