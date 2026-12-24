import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { listCampaigns } from "@/lib/api";
import { Plus, Megaphone, ArrowUpRight, RefreshCw, Receipt, CheckCircle2 } from "lucide-react";
import { ClapperBrandMark } from "@/components/CreatorLayout";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" });
};

const STATUS_LABELS = {
  ALL: "All",
  DRAFT: "Draft",
  AWAITING_FUNDING: "Awaiting funding",
  PENDING_APPROVAL: "Pending approval",
  ACTIVE: "Active",
  PENDING_REVIEW: "Under review",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  REJECTED: "Rejected",
  PAUSED: "Paused",
};

const isApprovedStatus = (status) => status === "ACTIVE" || status === "COMPLETED";

export default function CreatorWallet() {
  const navigate = useNavigate();
  const [campaigns, setCampaigns] = useState([]);
  const [filter, setFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const data = await listCampaigns({ mine: true }, { forceRefresh });
      setCampaigns(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Failed to load campaign budgets:", err);
      setError("Failed to load campaign budgets. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (loading && campaigns.length === 0) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-7 w-28 rounded-lg" style={{ background: "var(--card)" }} />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="cp-card h-24" />
          ))}
        </div>
        <div className="cp-card h-64" />
      </div>
    );
  }

  if (error && campaigns.length === 0) {
    return (
      <div className="cp-card p-12 text-center">
        <p className="text-[15px] font-semibold text-[var(--text)]">{error}</p>
        <button type="button" onClick={() => load(true)} className="cp-btn-primary mt-4">
          Retry
        </button>
      </div>
    );
  }

  const activeBudget = campaigns
    .filter((c) => ["ACTIVE", "PENDING_REVIEW", "PENDING_APPROVAL"].includes(c.status))
    .reduce((s, c) => s + Number(c.bounty_pool || 0), 0);
  const awaitingVerification = campaigns
    .filter((c) => c.status === "AWAITING_FUNDING")
    .reduce((s, c) => s + Number(c.bounty_pool || 0), 0);
  const completedSpend = campaigns
    .filter((c) => c.status === "COMPLETED")
    .reduce((s, c) => s + Number(c.bounty_pool || 0), 0);
  const totalCommitted = activeBudget + completedSpend;

  const filtered =
    filter === "ALL" ? campaigns : campaigns.filter((c) => c.status === filter);

  return (
    <div data-testid="creator-wallet-page">
      <header className="flex items-center justify-between flex-wrap gap-4 mb-5">
        <div>
          <h1 className="text-[24px] font-bold leading-[1.33] text-[var(--text)]">
            Balance
          </h1>
          <p className="text-[14px] text-[var(--muted)] mt-1">
            Per-campaign budgets and Direct UPI / Razorpay funding history.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/app/campaigns/new")}
          className="cp-btn-primary"
          data-testid="new-campaign-budget-btn"
        >
          <Plus size={16} /> Launch your campaign
        </button>
      </header>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-5">
        <SummaryStat
          label="Active Campaign Budget"
          value={`₹${fmt(activeBudget)}`}
          icon={Megaphone}
          tid="stat-balance"
        />
        <SummaryStat
          label="Total Committed"
          value={`₹${fmt(totalCommitted)}`}
          icon={ArrowUpRight}
          tid="stat-spend"
        />
        <SummaryStat
          label="Awaiting Verification"
          value={`₹${fmt(awaitingVerification)}`}
          icon={RefreshCw}
          tid="stat-escrow"
        />
        <SummaryStat
          label="Settled Campaigns"
          value={`₹${fmt(completedSpend)}`}
          icon={CheckCircle2}
          tid="stat-pending"
          highlightSuccess={completedSpend > 0}
        />
      </div>

      <div className="cp-card p-5" data-testid="tx-history">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
          <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)]">
            Per-campaign funding history
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {["ALL", "DRAFT", "AWAITING_FUNDING", "ACTIVE", "PENDING_REVIEW", "COMPLETED", "CANCELLED"].map((f) => {
              const isActive = filter === f;
              return (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={
                    isActive
                      ? "px-3 py-1.5 rounded-[12px] text-[12px] font-medium bg-[var(--nav-active)] text-[var(--text)] border border-[var(--border-hover)]"
                      : "px-3 py-1.5 rounded-[12px] text-[12px] font-medium text-[var(--muted)] hover:text-[var(--text)] border border-[var(--border)] transition-colors"
                  }
                  data-testid={`tx-filter-${f}`}
                >
                  {STATUS_LABELS[f] || f.replace("_", " ")}
                </button>
              );
            })}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="text-center py-12">
            <Receipt size={28} className="mx-auto text-[var(--muted)]" />
            <p className="text-[14px] text-[var(--muted)] mt-3">
              No campaigns match this filter.
            </p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {filtered.map((c) => {
              const utr = c.payment_utr || c.funding_reference;
              const approved = isApprovedStatus(c.status);
              return (
                <li
                  key={c.campaign_id}
                  className="rounded-[16px] border border-[var(--border)] p-3.5 flex flex-wrap items-center justify-between gap-3 hover:border-[var(--border-hover)] transition-colors"
                  data-testid={`tx-${c.campaign_id}`}
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <div
                      className="w-11 h-11 rounded-[12px] shrink-0 flex items-center justify-center border border-[var(--border)]"
                      style={{ background: "var(--elevated)", color: "var(--text)" }}
                    >
                      <ClapperBrandMark size={19} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/app/campaigns/${c.campaign_id}`}
                        className="text-[16px] font-bold text-[var(--link)] hover:underline block truncate cp-heading"
                      >
                        {c.title}
                      </Link>
                      <p className="text-[12px] text-[var(--muted)] mt-0.5 truncate tabular-nums">
                        <span style={{ color: approved ? "var(--success)" : "var(--muted)" }}>
                          {STATUS_LABELS[c.status] || c.status.replace("_", " ")}
                        </span>
                        {" · "}Created {fmtDate(c.created_at)}
                        {utr ? ` · Ref: ${utr}` : ""}
                        {c.refund_utr ? ` · Refund UTR: ${c.refund_utr}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 tabular-nums">
                    <p className="text-[16px] font-bold text-[var(--text)] cp-heading">
                      ₹{fmt(c.bounty_pool)}
                    </p>
                    {c.status === "DRAFT" && (
                      <Link
                        to={`/app/campaigns/${c.campaign_id}/funding`}
                        className="cp-btn-primary !h-9 !px-3.5 !text-[14px]"
                      >
                        Fund campaign
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

const SummaryStat = ({ label, value, icon: Icon, tid, highlightSuccess = false }) => (
  <div className="cp-card p-5 min-w-0 overflow-hidden" data-testid={tid}>
    <div
      className="w-9 h-9 rounded-[12px] flex items-center justify-center mb-3"
      style={{
        background: "var(--accent-soft)",
        color: highlightSuccess ? "var(--success)" : "var(--accent)",
      }}
    >
      <Icon size={17} strokeWidth={2} />
    </div>
    <p className="text-[12px] text-[var(--muted)] truncate">{label}</p>
    <p className="text-[24px] font-bold leading-[1.33] text-[var(--text)] mt-1 truncate tabular-nums cp-heading">
      {value}
    </p>
  </div>
);
