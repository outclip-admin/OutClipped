import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { listCampaigns } from "@/lib/api";
import { Plus, Megaphone, ArrowUpRight, RefreshCw, Receipt, CheckCircle2 } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" });
};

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

  if (loading && campaigns.length === 0) return <p className="font-mono text-sm oc-pulse p-8">LOADING CAMPAIGN BUDGETS…</p>;

  if (error && campaigns.length === 0) {
    return (
      <div className="oc-card text-center py-12 border-2 border-black">
        <p className="font-display text-lg font-black">{error}</p>
        <button onClick={() => load(true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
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
      <header className="flex items-end justify-between flex-wrap gap-4 mb-8">
        <div>
          <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">CAMPAIGN BUDGETS</p>
          <h1 className="font-display text-4xl md:text-5xl font-black mt-1">Campaign Budgets.</h1>
          <p className="text-sm text-[#2D2D2D] mt-1">
            Each campaign is funded individually via Direct UPI QR & 12-digit UTR verification.
          </p>
        </div>
        <button onClick={() => navigate("/app/campaigns/new")} className="oc-btn oc-btn-primary" data-testid="new-campaign-budget-btn">
          <Plus size={16} /> New Campaign
        </button>
      </header>

      <div className="grid md:grid-cols-4 gap-4 mb-8">
        <BigStat color="#2CFF05" fg="#000" label="ACTIVE CAMPAIGN BUDGET" value={`₹ ${fmt(activeBudget)}`} icon={Megaphone} tid="stat-balance" />
        <BigStat color="#BF00FF" fg="#fff" label="TOTAL COMMITTED" value={`₹ ${fmt(totalCommitted)}`} icon={ArrowUpRight} tid="stat-spend" />
        <BigStat color="#2D2D2D" fg="#fff" label="AWAITING UTR VERIFY" value={`₹ ${fmt(awaitingVerification)}`} icon={RefreshCw} tid="stat-escrow" />
        <BigStat color="#fff" fg="#000" label="SETTLED CAMPAIGNS" value={`₹ ${fmt(completedSpend)}`} icon={CheckCircle2} tid="stat-pending" />
      </div>

      <div className="oc-card" data-testid="tx-history">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
          <h2 className="font-display text-2xl font-black">Per-campaign funding history</h2>
          <div className="flex flex-wrap gap-2">
            {["ALL", "DRAFT", "AWAITING_FUNDING", "ACTIVE", "PENDING_REVIEW", "COMPLETED", "CANCELLED"].map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`oc-tab text-xs ${filter === f ? "active" : ""}`}
                data-testid={`tx-filter-${f}`}
              >
                {f.replace("_", " ")}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="text-center py-12">
            <Receipt size={32} className="mx-auto text-[#2D2D2D]" />
            <p className="font-mono text-[10px] tracking-[0.25em] text-[#2D2D2D] mt-3">NO CAMPAIGNS IN THIS FILTER</p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {filtered.map((c) => {
              const utr = c.payment_utr || c.funding_reference;
              return (
                <li
                  key={c.campaign_id}
                  className="border-2 border-black rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 bg-white"
                  data-testid={`tx-${c.campaign_id}`}
                >
                  <div className="min-w-0 flex-1">
                    <Link to={`/app/campaigns/${c.campaign_id}`} className="font-display font-black text-base hover:underline block truncate">
                      {c.title}
                    </Link>
                    <p className="font-mono text-[10px] text-[#2D2D2D] mt-0.5">
                      {c.status.replace("_", " ")} · Created {fmtDate(c.created_at)}
                      {utr ? ` · UPI UTR: ${utr}` : ""}
                      {c.refund_utr ? ` · Refund UTR: ${c.refund_utr}` : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <p className="font-display font-black text-lg">₹{fmt(c.bounty_pool)}</p>
                    {c.status === "DRAFT" && (
                      <Link
                        to={`/app/campaigns/${c.campaign_id}/funding`}
                        className="oc-btn oc-btn-primary text-xs py-1.5 px-3"
                      >
                        Fund via UPI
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

const BigStat = ({ color, fg, label, value, icon: Icon, tid }) => (
  <div className="oc-card oc-card-offset min-w-0 overflow-hidden" style={{ background: color, color: fg, borderColor: "#000" }} data-testid={tid}>
    <Icon size={18} />
    <p className="font-mono text-[10px] tracking-[0.25em] mt-3 opacity-80 truncate">{label}</p>
    <p className="font-display text-3xl font-black mt-1.5 truncate">{value}</p>
  </div>
);
