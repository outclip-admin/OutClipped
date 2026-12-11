import React, { useEffect, useState } from "react";
import { getAdminPayouts, markAdminPayoutPaid } from "@/lib/api";
import { Search, Filter, AlertCircle, RefreshCw } from "lucide-react";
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
    <div data-testid="admin-withdrawals-page" className="space-y-6 sm:space-y-8 text-black">
      <header className="flex items-end justify-between flex-wrap gap-4 mb-4">
        <div>
          <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D] uppercase font-bold">ADMIN PAYOUT LEDGER</p>
          <h1 className="font-display text-4xl md:text-5xl font-black mt-1">Earnings & Payouts Ledger.</h1>
          <p className="text-sm text-zinc-600 mt-1">
            Immutable OCV settlement ledger. Transfer approved clipper shares via UPI or Bank and record the outgoing UTR.
          </p>
        </div>
        <button
          onClick={() => load(true)}
          disabled={loading}
          className="oc-btn oc-btn-ghost border-2 border-black hover:bg-gray-100 flex items-center gap-2"
        >
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </header>

      {/* Summary Strip */}
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="oc-card border-2 border-black bg-[#BF00FF] text-white">
          <p className="font-mono text-[10px] tracking-[0.2em] uppercase opacity-80">READY FOR PAYOUT</p>
          <p className="font-display text-3xl font-black mt-1">₹{fmt(readyTotal)}</p>
        </div>
        <div className="oc-card border-2 border-black bg-[#2CFF05] text-black">
          <p className="font-mono text-[10px] tracking-[0.2em] uppercase opacity-80">TOTAL PAID OUT</p>
          <p className="font-display text-3xl font-black mt-1">₹{fmt(paidTotal)}</p>
        </div>
        <div className="oc-card border-2 border-black bg-white text-black">
          <p className="font-mono text-[10px] tracking-[0.2em] uppercase text-gray-500">LEDGER ROWS</p>
          <p className="font-display text-3xl font-black mt-1">{payouts.length}</p>
        </div>
      </div>

      {error ? (
        <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center bg-red-50">
          <AlertCircle size={36} className="text-red-500 mb-3" />
          <p className="font-display text-lg font-black text-black">{error}</p>
          <button onClick={() => load(true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* SEARCH & FILTER BAR */}
          <div className="flex flex-wrap gap-4 items-center justify-between border-4 border-black rounded-3xl p-4 bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
            <div className="flex-1 min-w-[260px] relative">
              <span className="absolute left-3 top-3.5 text-gray-400">
                <Search size={18} />
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by editor, campaign, UPI ID, or UTR..."
                className="w-full pl-10 p-3 border-2 border-black rounded-xl font-bold font-mono text-xs text-black"
                data-testid="withdrawals-search-input"
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] tracking-[0.1em] text-gray-500 font-bold uppercase flex items-center gap-1">
                <Filter size={12} /> Status:
              </span>
              <div className="flex rounded-xl border-2 border-black overflow-hidden font-mono text-xs font-black">
                {[
                  { key: "ALL", label: "ALL" },
                  { key: "READY_FOR_PAYOUT", label: "READY" },
                  { key: "PAID", label: "PAID" },
                ].map(({ key, label }) => (
                  <button
                    key={key}
                    onClick={() => setStatusFilter(key)}
                    className={`px-3 py-2 border-r-2 last:border-r-0 border-black transition-all ${
                      statusFilter === key ? "bg-[#BF00FF] text-white" : "bg-white text-black hover:bg-gray-50"
                    }`}
                    data-testid={`filter-btn-${key.toLowerCase()}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="oc-card border-4 border-black rounded-3xl bg-white shadow-[8px_8px_0px_0px_rgba(0,0,0,1)]">
            {loading ? (
              <p className="text-center py-12 font-mono text-xs font-bold text-gray-400">
                LOADING PAYOUT LEDGER…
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
