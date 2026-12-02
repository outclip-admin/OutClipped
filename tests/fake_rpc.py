"""In-memory emulation of the Postgres functions in backend/migrations/p1_beta_integrity.sql.

Test-only. It mirrors the SQL's check order, result codes and counter updates so the Python call
sites can be exercised without a database. A process-wide lock plays the role of the row locks
(serialising concurrent submissions); it proves the *application* relies on the function's verdict,
not that the SQL itself is correct -- the SQL must still be validated on a staging Supabase project.
"""
import threading
from datetime import datetime, timezone
from typing import Any, Dict, List

_DB_LOCK = threading.RLock()


class _RpcResponse:
    def __init__(self, data: Any):
        self.data = data


def _is_active(row: dict) -> bool:
    return row.get("is_deleted") is not True


def _parse(ts: Any):
    if not ts:
        return None
    dt = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def submit_clip_atomic(tables: Dict[str, List[dict]], p: dict) -> dict:
    clip = dict(p["p_clip"])
    camp_id, editor_id = p["p_campaign_id"], p["p_editor_id"]
    raw, target = p["p_raw_ocv"], p["p_target_ocv"]
    daily_limit = p.get("p_daily_limit", 10)
    video_id, clip_url = clip.get("video_id"), clip.get("clip_url")

    if not video_id or raw is None or raw < 0 or target is None or target <= 0:
        return {"ok": False, "code": "INVALID_CLIP"}

    camp = next((c for c in tables["campaigns"] if c.get("campaign_id") == camp_id), None)
    if not camp:
        return {"ok": False, "code": "CAMPAIGN_NOT_FOUND"}
    user = next((u for u in tables["users"] if u.get("user_id") == editor_id), None)
    if not user:
        return {"ok": False, "code": "EDITOR_NOT_FOUND"}
    if camp.get("status") != "ACTIVE" or camp.get("escrow_funded") is not True:
        return {"ok": False, "code": "CAMPAIGN_CLOSED"}

    clips = tables["clips"]
    camp_active = [c for c in clips if c.get("campaign_id") == camp_id and _is_active(c)]
    if any(c.get("video_id") == video_id or (clip_url and c.get("clip_url") == clip_url) for c in camp_active):
        return {"ok": False, "code": "DUPLICATE"}

    now = datetime.now(timezone.utc)
    day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    today = [
        c for c in clips
        if c.get("editor_id") == editor_id and _is_active(c)
        and _parse(c.get("submitted_at")) is not None and _parse(c.get("submitted_at")) >= day_start
    ]
    if len(today) >= daily_limit:
        return {"ok": False, "code": "DAILY_LIMIT", "limit": daily_limit}

    max_per_ed = camp.get("max_clips_per_editor")
    if not isinstance(max_per_ed, int) or max_per_ed <= 0:
        max_per_ed = 10
    if len([c for c in camp_active if c.get("editor_id") == editor_id]) >= max_per_ed:
        return {"ok": False, "code": "EDITOR_CLIP_LIMIT", "limit": max_per_ed}

    current = sum(float(c.get("ocv") or 0.0) for c in camp_active)
    remaining = max(0.0, round(target - current, 2))
    if remaining <= 0:
        return {"ok": False, "code": "OCV_EXHAUSTED"}
    capped = round(min(raw, remaining), 2)

    payload = {**clip, "ocv": capped, "points": capped}
    revived = next(
        (c for c in clips if c.get("campaign_id") == camp_id and c.get("is_deleted") is True
         and (c.get("video_id") == video_id or (clip_url and c.get("clip_url") == clip_url))),
        None,
    )
    if revived is not None:
        revived.update({**payload, "clip_id": revived["clip_id"], "is_deleted": False, "deleted_at": None})
        row = revived
    else:
        row = dict(payload)
        clips.append(row)

    camp["total_points"] = round(sum(float(c.get("points") or 0.0) for c in clips
                                     if c.get("campaign_id") == camp_id and _is_active(c)), 2)
    user["lifetime_points"] = round(sum(float(c.get("points") or 0.0) for c in clips
                                        if c.get("editor_id") == editor_id and _is_active(c)), 2)
    return {"ok": True, "clip": dict(row), "raw_ocv": raw, "capped_ocv": capped}


class FakeRpc:
    def __init__(self, store: Any, name: str, params: dict):
        self._store, self._name, self._params = store, name, params

    def execute(self) -> _RpcResponse:
        if ("rpc", self._name) in getattr(self._store, "fail_ops", ()):
            raise RuntimeError(f"Simulated RPC failure: {self._name}")
        with _DB_LOCK:
            if self._name == "submit_clip_atomic":
                return _RpcResponse(submit_clip_atomic(self._store.tables, self._params))
            if self._name == "acquire_job_lease":
                leases = getattr(self._store, "leases", None)
                if leases is None:
                    leases = self._store.leases = {}
                name = self._params["p_job_name"]
                now = datetime.now(timezone.utc).timestamp()
                if leases.get(name, 0) > now:
                    return _RpcResponse(False)
                leases[name] = now + float(self._params["p_ttl_seconds"])
                return _RpcResponse(True)
        raise RuntimeError(f"Function not found: {self._name}")
