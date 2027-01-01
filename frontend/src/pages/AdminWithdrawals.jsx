import React, { useEffect, useState } from "react";
import { getAdminPayouts, markAdminPayoutPaid } from "@/lib/api";
import {
  Search,
  Filter,
  AlertCircle,
  RefreshCw,
  Clock,
  CheckCircle2,
  Receipt,
} from "lucide-react";
import { AdminPayoutLedgerTable } from "@/components/admin/AdminPayoutLedgerTable";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));

export default function AdminWithdrawals() {
  const [payouts, setPayouts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busyPayoutId, setBusyPayoutId] = useState(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const load = async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const data = await getAdminPayouts(null, { forceRefresh });
      setPayouts(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error(err);
      setError("Failed to load payout ledger. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleMarkPaid = async (payoutId, payoutUtr) => {
    setBusyPayoutId(payoutId);
    try {
      await markAdminPayoutPaid(payoutId, payoutUtr);
      await load(true);
    } finally {
      setBusyPayoutId(null);
    }
  };

  const filtered = payouts.filter((p) => {
    if (statusFilter !== "ALL") {
      if ((p.status || "").toUpperCase() !== statusFilter) return false;
    }
    if (searchQuery.trim() !== "") {
      const q = searchQuery.toLowerCase();
      const matchEditor =
        (p.editor_name || "").toLowerCase().includes(q) ||
        (p.editor_username || "").toLowerCase().includes(q);
      const matchCamp = (p.campaign_title || "").toLowerCase().includes(q);
      const matchUtr = (p.payout_utr || "").toLowerCase().includes(q);
      const matchUpi = (p.upi_id || "").toLowerCase().includes(q);
      if (!matchEditor && !matchCamp && !matchUtr && !matchUpi) return false;
    }
    return true;
  });

  const readyTotal = payouts
    .filter((p) => p.status === "READY_FOR_PAYOUT")
    .reduce((sum, p) => sum + Number(p.amount_inr || 0), 0);
  const paidTotal = payouts
    .filter((p) => p.status === "PAID")
    .reduce((sum, p) => sum + Number(p.amount_inr || 0), 0);

  return (
    <div data-testid="admin-withdrawals-page" className="space-y-5 pb-12">
      <header className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-[24px] font-bold leading-[1.33] text-[var(--text)]">
            Earnings &amp; Payouts Ledger
          </h1>
          <p className="text-[14px] text-[var(--muted)] mt-1">
            Immutable OCV settlement ledger. Transfer approved clipper shares via UPI or Bank and record the outgoing UTR.
          </p>
        </div>
        <button
          type="button"
          onClick={() => load(true)}
          disabled={loading}
          className="cp-btn-ghost"
        >
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
          <span>Refresh</span>
        </button>
      </header>

      {/* Summary Strip */}
      <div className="grid sm:grid-cols-3 gap-4 tabular-nums">
        <div
          className="cp-card p-5"
          style={
            readyTotal > 0
              ? { borderColor: "var(--accent-mid)", background: "var(--accent-soft)" }
              : undefined
          }
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[12px] font-medium text-[var(--muted)]">Ready for payout</span>
            <span
              className="w-8 h-8 rounded-[10px] flex items-center justify-center"
              style={{ background: "var(--elevated)", color: "var(--accent)" }}
            >
              <Clock size={15} />
            </span>
          </div>
          <p className="text-[24px] font-bold leading-[1.33] text-[var(--text)] cp-heading">
            ₹{fmt(readyTotal)}
          </p>
        </div>

        <div className="cp-card p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[12px] font-medium text-[var(--muted)]">Total paid out</span>
            <span
              className="w-8 h-8 rounded-[10px] flex items-center justify-center"
              style={{ background: "var(--elevated)", color: "var(--success)" }}
            >
              <CheckCircle2 size={15} />
            </span>
          </div>
          <p className="text-[24px] font-bold leading-[1.33] text-[var(--text)] cp-heading">
            ₹{fmt(paidTotal)}
          </p>
        </div>

        <div className="cp-card p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[12px] font-medium text-[var(--muted)]">Ledger rows</span>
            <span
              className="w-8 h-8 rounded-[10px] flex items-center justify-center"
              style={{ background: "var(--elevated)", color: "var(--muted)" }}
            >
              <Receipt size={15} />
            </span>
          </div>
          <p className="text-[24px] font-bold leading-[1.33] text-[var(--text)] cp-heading">
            {payouts.length}
          </p>
        </div>
      </div>

      {error ? (
        <div className="cp-card p-12 text-center flex flex-col items-center justify-center gap-3">
          <AlertCircle size={28} style={{ color: "var(--accent)" }} />
          <p className="text-[16px] font-bold text-[var(--text)] cp-heading">{error}</p>
          <button type="button" onClick={() => load(true)} className="cp-btn-primary mt-2">
            Retry
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {/* SEARCH & FILTER BAR */}
          <div className="cp-card p-4 flex flex-wrap gap-3.5 items-center justify-between">
            <div className="flex-1 min-w-[260px] relative">
              <Search
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)] pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by editor, campaign, UPI ID, or UTR..."
                className="cp-input !pl-10"
                data-testid="withdrawals-search-input"
              />
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-[12px] text-[var(--muted)] font-medium inline-flex items-center gap-1.5">
                <Filter size={13} /> Status
              </span>
              <div
                className="inline-flex p-1 rounded-[12px] border border-[var(--border)] gap-1"
                style={{ background: "var(--elevated)" }}
              >
                {[
                  { key: "ALL", label: "All" },
                  { key: "READY_FOR_PAYOUT", label: "Ready" },
                  { key: "PAID", label: "Paid" },
                ].map(({ key, label }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`px-3 h-8 rounded-[8px] text-[12.5px] font-medium transition-colors ${
                      statusFilter === key
                        ? "bg-[var(--card)] text-[var(--text)] border border-[var(--border-hover)]"
                        : "text-[var(--muted)] hover:text-[var(--text)] border border-transparent"
                    }`}
                    data-testid={`filter-btn-${key.toLowerCase()}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="cp-card p-5">
            {loading ? (
              <p className="text-center py-12 text-[13px] text-[var(--muted)]">
                Loading payout ledger…
              </p>
            ) : (
              <AdminPayoutLedgerTable
                payouts={filtered}
                onMarkPaid={handleMarkPaid}
                busyPayoutId={busyPayoutId}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
