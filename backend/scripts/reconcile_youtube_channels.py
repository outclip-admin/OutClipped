"""Standalone, idempotent YouTube channel verification reconciliation tool (P01-A2).

SAFETY GUARANTEES:
- Importing this module performs ZERO network, database, or environment-file I/O.
- CLI operates strictly on offline JSON snapshots (`--from-json`) in dry-run mode;
  it never connects to Supabase or modifies database records.
- Backfill proposals NEVER overwrite an existing `public.social_accounts` owner.
- Active `public.social_accounts` rows missing from `users.verified_yt_channels` (empty or
  stale mirror) are NEVER automatically revoked; they are flagged for manual review.
"""
import argparse
import hashlib
import json
import re
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

VALID_YT_CHANNEL_ID_RE = re.compile(r"^UC[A-Za-z0-9_-]{2,}$")


def is_valid_yt_channel_id(value: object) -> bool:
    return isinstance(value, str) and bool(VALID_YT_CHANNEL_ID_RE.fullmatch(value.strip()))


def normalize_iso_timestamp(value: object) -> Optional[str]:
    """Validate and normalize an ISO-8601 timestamp string to UTC; return None if empty or malformed."""
    if not isinstance(value, str):
        return None
    s = value.strip()
    if not s or any(ord(ch) < 32 for ch in s):
        return None
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        else:
            dt = dt.astimezone(timezone.utc)
        return dt.isoformat()
    except (ValueError, TypeError, OverflowError):
        return None


def deterministic_backfill_id(user_id: str, account_id: str, reserved_ids: Set[str]) -> str:
    """Generate a deterministic, collision-resistant primary key for backfill rows."""
    attempt = 0
    while True:
        seed = (
            f"youtube:{user_id}:{account_id}"
            if attempt == 0
            else f"youtube:{user_id}:{account_id}:{attempt}"
        )
        digest = hashlib.sha256(seed.encode("utf-8")).hexdigest()[:24]
        candidate = f"sa_bf_{digest}"
        if candidate not in reserved_ids:
            reserved_ids.add(candidate)
            return candidate
        attempt += 1


def _sql_literal(value: Optional[str]) -> str:
    if value is None:
        return "NULL"
    escaped = str(value).replace("'", "''")
    return f"'{escaped}'"


def _canonical_sa_sort_key(row: Dict[str, Any]) -> tuple:
    platform_rank = 0 if str(row.get("platform") or "").strip().lower() == "youtube" else 1
    verified_rank = 0 if row.get("verified") is True else 1
    return (platform_rank, verified_rank, str(row.get("id") or ""))


@dataclass
class ReconciliationReport:
    users_scanned: int = 0
    social_accounts_scanned: int = 0
    in_both: List[Dict[str, Any]] = field(default_factory=list)
    eligible_backfills: List[Dict[str, Any]] = field(default_factory=list)
    manual_review_social_only: List[Dict[str, Any]] = field(default_factory=list)
    duplicate_platform_variants: List[Dict[str, Any]] = field(default_factory=list)
    invalid_records: List[Dict[str, Any]] = field(default_factory=list)
    cross_user_conflicts: List[Dict[str, Any]] = field(default_factory=list)


def analyze_channel_reconciliation(
    users_rows: List[ Any],
    social_account_rows: List[Any],
) -> ReconciliationReport:
    """Pure, side-effect-free reconciliation analyzer across `users` and `social_accounts`."""
    safe_users = users_rows if isinstance(users_rows, list) else []
    safe_sa = social_account_rows if isinstance(social_account_rows, list) else []

    report = ReconciliationReport(
        users_scanned=len(safe_users),
        social_accounts_scanned=len(safe_sa),
    )

    reserved_ids: Set[str] = set()
    sa_owners_by_account_id: Dict[str, Set[str]] = defaultdict(set)
    sa_group_by_user_and_account: Dict[Tuple[str, str], List[Dict[str, Any]]] = defaultdict(list)

    # 1. Index social_accounts rows deterministically
    for sa in safe_sa:
        if not isinstance(sa, dict):
            report.invalid_records.append({
                "source": "social_accounts",
                "entry": sa,
                "reason": "Non-object row in social_accounts snapshot",
            })
            continue

        raw_sa_id = sa.get("id")
        if isinstance(raw_sa_id, str) and raw_sa_id.strip():
            reserved_ids.add(raw_sa_id.strip())

        platform = str(sa.get("platform") or "").strip().lower()
        if platform not in ("youtube", "yt"):
            continue

        uid = str(sa.get("user_id") or "").strip()
        acc_id = str(sa.get("account_id") or "").strip()
        if not uid or not is_valid_yt_channel_id(acc_id):
            report.invalid_records.append({
                "source": "social_accounts",
                "id": sa.get("id"),
                "user_id": uid or None,
                "account_id": sa.get("account_id"),
                "verified": sa.get("verified"),
                "reason": "Missing user_id or invalid/empty YouTube channel ID (must start with UC)",
            })
            continue

        # Track owner regardless of verified boolean validity so backfill never overwrites existing owner
        sa_owners_by_account_id[acc_id].add(uid)

        raw_verified = sa.get("verified")
        if not isinstance(raw_verified, bool):
            report.invalid_records.append({
                "source": "social_accounts",
                "id": sa.get("id"),
                "user_id": uid,
                "account_id": acc_id,
                "verified": raw_verified,
                "reason": "Non-boolean 'verified' value in social_accounts",
            })
            continue

        sa_group_by_user_and_account[(uid, acc_id)].append(sa)

    # Sort each (user_id, account_id) group deterministically and flag yt/youtube duplicates
    canonical_sa_by_user_and_account: Dict[Tuple[str, str], Dict[str, Any]] = {}
    for (uid, acc_id), group in sorted(sa_group_by_user_and_account.items()):
        ordered = sorted(group, key=_canonical_sa_sort_key)
        canonical_sa_by_user_and_account[(uid, acc_id)] = ordered[0]
        if len(ordered) > 1:
            report.duplicate_platform_variants.append({
                "user_id": uid,
                "account_id": acc_id,
                "row_ids": [r.get("id") for r in ordered],
                "platforms": [r.get("platform") for r in ordered],
                "canonical_id": ordered[0].get("id"),
                "any_verified": any(r.get("verified") is True for r in ordered),
            })

    for acc_id, owners in sorted(sa_owners_by_account_id.items()):
        if len(owners) > 1:
            report.cross_user_conflicts.append({
                "channel_id": acc_id,
                "conflict_type": "multiple_social_accounts_owners",
                "user_ids": sorted(owners),
                "action": "MANUAL_REVIEW_REQUIRED (skipped)",
            })

    # 2. Index users.verified_yt_channels safely
    json_claims_by_channel: Dict[str, Set[str]] = defaultdict(set)
    user_json_valid_ids: Dict[str, Set[str]] = {}
    user_mirror_state: Dict[str, str] = {}
    json_entries_by_user_and_channel: Dict[Tuple[str, str], Dict[str, Any]] = {}

    for u in safe_users:
        if not isinstance(u, dict):
            report.invalid_records.append({
                "source": "users",
                "entry": u,
                "reason": "Non-object row in users snapshot",
            })
            continue

        uid = str(u.get("user_id") or "").strip()
        if not uid:
            report.invalid_records.append({
                "source": "users",
                "entry": u,
                "reason": "Missing user_id in users snapshot",
            })
            continue

        raw_json = u.get("verified_yt_channels")
        if raw_json is None:
            user_mirror_state[uid] = "null_or_missing"
            continue
        if not isinstance(raw_json, list):
            user_mirror_state[uid] = "malformed_non_array"
            report.invalid_records.append({
                "source": "users.verified_yt_channels",
                "user_id": uid,
                "entry": raw_json,
                "reason": "Non-array verified_yt_channels value",
            })
            continue

        user_mirror_state[uid] = "empty_array" if len(raw_json) == 0 else "non_empty_array"
        valid_set = user_json_valid_ids.setdefault(uid, set())

        for entry in raw_json:
            if not isinstance(entry, dict):
                report.invalid_records.append({
                    "source": "users.verified_yt_channels",
                    "user_id": uid,
                    "entry": entry,
                    "reason": "Non-object entry in verified_yt_channels array",
                })
                continue

            if "verified" in entry and entry["verified"] is not None:
                if not isinstance(entry["verified"], bool):
                    report.invalid_records.append({
                        "source": "users.verified_yt_channels",
                        "user_id": uid,
                        "legacy_id": entry.get("id"),
                        "channel_id": entry.get("channel_id"),
                        "verified": entry.get("verified"),
                        "reason": "Non-boolean 'verified' field in verified_yt_channels entry",
                    })
                    continue
                if entry["verified"] is False:
                    continue

            cid = str(entry.get("channel_id") or "").strip()
            if not is_valid_yt_channel_id(cid):
                report.invalid_records.append({
                    "source": "users.verified_yt_channels",
                    "user_id": uid,
                    "legacy_id": entry.get("id"),
                    "channel_id": entry.get("channel_id"),
                    "handle": entry.get("handle"),
                    "reason": "Missing or non-UC channel_id in verified_yt_channels",
                })
                continue

            valid_set.add(cid)
            json_claims_by_channel[cid].add(uid)
            # Keep deterministic first valid entry unless missing title/handle
            if (uid, cid) not in json_entries_by_user_and_channel:
                json_entries_by_user_and_channel[(uid, cid)] = entry

    conflicted_channels: Set[str] = {
        acc_id for acc_id, owners in sa_owners_by_account_id.items() if len(owners) > 1
    }
    for cid, claiming_uids in sorted(json_claims_by_channel.items()):
        sa_owners = sa_owners_by_account_id.get(cid, set())
        all_owners = claiming_uids | sa_owners
        if len(all_owners) > 1:
            conflicted_channels.add(cid)
            report.cross_user_conflicts.append({
                "channel_id": cid,
                "conflict_type": "cross_user_json_vs_social_accounts",
                "json_user_ids": sorted(claiming_uids),
                "social_accounts_user_ids": sorted(sa_owners),
                "action": "DO_NOT_OVERWRITE_OWNER (manual resolution required)",
            })

    # 3. Classify both-store matches vs eligible JSON-only backfills
    for (uid, cid), entry in sorted(json_entries_by_user_and_channel.items()):
        if cid in conflicted_channels:
            continue
        existing_group = sa_group_by_user_and_account.get((uid, cid))
        if existing_group:
            canonical_sa = canonical_sa_by_user_and_account[(uid, cid)]
            if any(r.get("verified") is True for r in existing_group):
                report.in_both.append({
                    "user_id": uid,
                    "channel_id": cid,
                    "social_account_id": canonical_sa.get("id"),
                    "handle": canonical_sa.get("account_handle") or entry.get("handle"),
                })
            # If all existing rows for (uid, cid) have verified=False, respect explicit revocation (do not backfill).
        elif cid not in sa_owners_by_account_id:
            raw_ts = entry.get("verified_at")
            normalized_ts = normalize_iso_timestamp(raw_ts)
            det_id = deterministic_backfill_id(uid, cid, reserved_ids)
            report.eligible_backfills.append({
                "id": det_id,
                "user_id": uid,
                "platform": "youtube",
                "account_id": cid,
                "account_name": str(entry.get("title") or entry.get("handle") or cid),
                "account_handle": str(entry.get("handle") or ""),
                "avatar_url": entry.get("thumbnail") if isinstance(entry.get("thumbnail"), str) else None,
                "verified_at": normalized_ts,
                "raw_verified_at_was_invalid": raw_ts is not None and normalized_ts is None,
            })

    # 4. Flag active social_accounts rows absent from JSON mirror for MANUAL REVIEW (never auto-revoke!)
    for (uid, cid), group in sorted(sa_group_by_user_and_account.items()):
        if not any(r.get("verified") is True for r in group):
            continue
        current_json_ids = user_json_valid_ids.get(uid, set())
        if cid not in current_json_ids:
            canonical_sa = canonical_sa_by_user_and_account[(uid, cid)]
            m_state = user_mirror_state.get(uid, "user_missing_from_snapshot")
            report.manual_review_social_only.append({
                "social_account_id": canonical_sa.get("id"),
                "user_id": uid,
                "account_id": cid,
                "account_handle": canonical_sa.get("account_handle"),
                "mirror_state": m_state,
                "action": "MANUAL_REVIEW_REQUIRED (not automatically revoked; could be stale/empty JSON mirror or legacy UI removal)",
            })

    return report


def render_proposed_sql(report: ReconciliationReport) -> str:
    """Generate idempotent, non-destructive SQL statements for manual operator review."""
    lines: List[str] = [
        "-- ============================================================================",
        "-- OutClipped P01-A2 YouTube Channel Verification Reconciliation (PROPOSED SQL)",
        "-- REVIEW MANUALLY BEFORE EXECUTING. DO NOT RUN BLINDLY.",
        "-- Guarantees:",
        "--   1. Never overwrites existing social_accounts owners.",
        "--   2. Never automatically revokes active social_accounts rows due to empty/stale JSON.",
        "--   3. Safe timestamp handling and collision-resistant primary keys.",
        "-- ============================================================================",
        "BEGIN;",
        "",
        "-- 1. Revoke malformed/empty YouTube account_id rows (if any)",
        "UPDATE public.social_accounts",
        "   SET verified = FALSE",
        " WHERE LOWER(platform) IN ('youtube', 'yt')",
        "   AND verified IS TRUE",
        "   AND (account_id IS NULL OR BTRIM(account_id) = '' OR account_id !~ '^UC[A-Za-z0-9_-]{2,}$');",
        "",
        "-- 2. Active social_accounts rows absent from users.verified_yt_channels (MANUAL REVIEW ONLY — NOT AUTO-REVOKED)",
    ]

    if not report.manual_review_social_only:
        lines.append("-- (None identified in dataset)")
    else:
        for item in report.manual_review_social_only:
            lines.append(
                f"-- MANUAL REVIEW: user_id={item['user_id']} account_id={item['account_id']} "
                f"mirror_state={item['mirror_state']} (verify whether removed pre-P01-A2 or unmirrored active row)"
            )
    lines.append("")

    lines.append("-- 3. Backfill valid legacy JSON-only channels (idempotent; preserves all existing owners)")
    if not report.eligible_backfills:
        lines.append("-- (None identified in dataset)")
    else:
        for b in report.eligible_backfills:
            ts_sql = f"{_sql_literal(b['verified_at'])}::timestamptz" if b["verified_at"] else "NOW()"
            lines.append(
                "INSERT INTO public.social_accounts "
                "(id, user_id, platform, account_id, account_name, account_handle, avatar_url, verified, verified_at) "
                f"SELECT {_sql_literal(b['id'])}, {_sql_literal(b['user_id'])}, 'youtube', "
                f"{_sql_literal(b['account_id'])}, {_sql_literal(b['account_name'])}, "
                f"{_sql_literal(b['account_handle'])}, {_sql_literal(b['avatar_url'])}, TRUE, {ts_sql} "
                "WHERE NOT EXISTS ("
                "SELECT 1 FROM public.social_accounts existing "
                "WHERE LOWER(existing.platform) IN ('youtube', 'yt') "
                f"AND existing.account_id = {_sql_literal(b['account_id'])}"
                ") "
                "ON CONFLICT DO NOTHING;"
            )
    lines.append("")
    lines.append("COMMIT;")
    return "\n".join(lines)


def format_dry_run_report(report: ReconciliationReport) -> str:
    summary = {
        "users_scanned": report.users_scanned,
        "social_accounts_scanned": report.social_accounts_scanned,
        "in_both_count": len(report.in_both),
        "eligible_backfills_count": len(report.eligible_backfills),
        "manual_review_social_only_count": len(report.manual_review_social_only),
        "duplicate_platform_variants_count": len(report.duplicate_platform_variants),
        "invalid_records_count": len(report.invalid_records),
        "cross_user_conflicts_count": len(report.cross_user_conflicts),
        "in_both": report.in_both,
        "eligible_backfills": report.eligible_backfills,
        "manual_review_social_only": report.manual_review_social_only,
        "duplicate_platform_variants": report.duplicate_platform_variants,
        "invalid_records": report.invalid_records,
        "cross_user_conflicts": report.cross_user_conflicts,
    }
    return (
        "=== P01-A2 RECONCILIATION DRY-RUN REPORT ===\n"
        + json.dumps(summary, indent=2)
        + "\n\n"
        + render_proposed_sql(report)
    )


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Dry-run analyzer for OutClipped YouTube channel verification stores."
    )
    parser.add_argument(
        "--from-json",
        type=str,
        help="Path to an offline JSON snapshot containing {'users': [...], 'social_accounts': [...]}.",
    )
    args = parser.parse_args()

    if not args.from_json:
        print(
            "Dry-run safety guard: provide `--from-json <snapshot.json>` to analyze an exported snapshot offline.\n"
            "Direct production database connections and automatic writes are disabled by policy."
        )
        return 0

    with open(args.from_json, "r", encoding="utf-8") as fh:
        snapshot = json.load(fh)

    report = analyze_channel_reconciliation(
        users_rows=snapshot.get("users") or [],
        social_account_rows=snapshot.get("social_accounts") or [],
    )
    print(format_dry_run_report(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
