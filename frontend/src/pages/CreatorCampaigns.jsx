import React, { useEffect, useState, useRef } from "react";
import { listCampaigns, cloneCampaign } from "@/lib/api";
import { useNavigate } from "react-router-dom";
import { Plus, Copy, Eye, Megaphone, IndianRupee, Users, Activity, AlertCircle } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtOcv = (n) => n !== undefined && n !== null ? Number(n).toFixed(2) : "0.00";
const fmtViews = (n) => {
  n = Number(n || 0);
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
  return String(n);
};

export default function CreatorCampaigns() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState("");
  const [cloningId, setCloningId] = useState(null);

  const timer5000 = useRef(null);

  const load = (forceRefresh = false) => {
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowTimeout(false);
    setError(null);

    timer5000.current = setTimeout(() => setShowTimeout(true), 5000);

    listCampaigns({ mine: true }, { forceRefresh })
      .then(setItems)
      .catch(err => {
        console.error(err);
        setError("Failed to load campaigns. Please try again.");
      })
      .finally(() => {
        if (timer5000.current) clearTimeout(timer5000.current);
        setLoading(false);
      });
  };

  useEffect(() => {
    load();
    return () => {
      if (timer5000.current) clearTimeout(timer5000.current);
    };
  }, []);

  const active = items.filter(c => c.status === "ACTIVE");
  const totalBudget = items.filter(c => ["AWAITING_FUNDING", "PENDING_APPROVAL", "ACTIVE", "PENDING_REVIEW", "COMPLETED"].includes(c.status)).reduce((s, c) => s + (c.bounty_pool || 0), 0);
  const totalEditors = items.reduce((s, c) => s + (c.participant_count || 0), 0);
  const totalViews = items.reduce((s, c) => s + (c.total_views || 0), 0);

  const handleClone = async (id) => {
    if (cloningId) return;
    setCloningId(id);
    setActionError("");
    try {
      const c = await cloneCampaign(id);
      navigate(`/app/campaigns/${c.campaign_id}`);
    } catch (err) {
      console.error("Clone campaign failed:", err);
      const detail = err?.response?.data?.detail;
      setActionError(typeof detail === "string" ? detail : "Failed to clone campaign. Please try again.");
    } finally {
      setCloningId(null);
    }
  };

  if (loading) {
    if (showTimeout) {
      return (
        <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center animate-fade-in" data-testid="creator-campaigns-timeout">
          <AlertCircle size={36} className="text-[#BF00FF] mb-3 animate-bounce" />
          <p className="font-display text-lg font-black text-black">Still loading... This is taking longer than expected.</p>
          <button onClick={() => load(true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
        </div>
      );
    }
    return (
      <div className="space-y-8 animate-pulse animate-fade-in p-6" data-testid="creator-campaigns-skeleton">
        <div className="h-10 bg-gray-200 rounded w-1/4" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 animate-fade-in">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="oc-card h-20 bg-gray-100 border border-gray-200" />
            ))}
          </div>
          <div className="space-y-3">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-24 bg-gray-100 rounded-xl border border-gray-200" />
            ))}
          </div>
        </div>
      );
  }

  if (error) {
    return (
      <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center animate-fade-in" data-testid="creator-campaigns-error">
        <AlertCircle size={36} className="text-[#BF00FF] mb-3" />
        <p className="font-display text-lg font-black text-black">{error}</p>
        <button onClick={() => load(true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
      </div>
    );
  }

  return (
    <div data-testid="creator-campaigns-page">
      <header className="flex items-end justify-between flex-wrap gap-4 mb-8">
        <div>
          <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">CAMPAIGNS · CREATOR</p>
          <h1 className="font-display text-4xl md:text-5xl font-black mt-1">Your workspace.</h1>
        </div>
        <button onClick={() => navigate("/app/campaigns/new")} className="oc-btn oc-btn-primary" data-testid="create-campaign-btn">
          <Plus size={16}/> Create Campaign
        </button>
      </header>

      {actionError && (
        <div className="mb-6 p-4 rounded-xl bg-red-50 border-2 border-red-500 text-red-700 font-mono text-xs flex items-center justify-between gap-3" data-testid="creator-campaigns-action-error">
          <div className="flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{actionError}</span>
          </div>
          <button onClick={() => setActionError("")} className="underline font-bold shrink-0">Dismiss</button>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8" data-testid="campaign-stats">
        <Metric icon={Megaphone}   label="Active Campaigns" value={active.length} />
        <Metric icon={IndianRupee} label="Budget Deployed"  value={`₹${fmt(totalBudget)}`} />
        <Metric icon={Eye}         label="Views Generated"  value={fmtViews(totalViews)} />
        <Metric icon={Users}       label="Editors Active"   value={fmt(totalEditors)} />
      </div>

      {items.length === 0 ? (
        <div className="oc-card text-center py-20">
          <Megaphone size={40} className="mx-auto text-[#2D2D2D]" />
          <p className="font-mono text-xs tracking-[0.25em] text-[#2D2D2D] mt-4">NO CAMPAIGNS YET</p>
          <p className="text-sm text-[#2D2D2D] mt-2">Post your first bounty to start sourcing clips.</p>
          <button onClick={() => navigate("/app/campaigns/new")} className="oc-btn oc-btn-primary mt-5">
            <Plus size={16}/> Create your first campaign
          </button>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-5">
          {items.map(c => <CreatorCampaignCard key={c.campaign_id} c={c} onClone={handleClone} cloning={cloningId === c.campaign_id} navigate={navigate} />)}
        </div>
      )}
    </div>
  );
}

const Metric = ({ icon: Icon, label, value }) => (
  <div className="oc-card">
    <Icon size={18} className="text-[#2D2D2D]" />
    <p className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D] mt-3">{label.toUpperCase()}</p>
    <p className="font-display text-2xl font-black mt-1">{value}</p>
  </div>
);

const STATUS_STYLE = {
  ACTIVE: { bg: "#2CFF05", fg: "#000" },
  AWAITING_FUNDING: { bg: "#BF00FF", fg: "#fff" },
  PENDING_APPROVAL: { bg: "#E5A93C", fg: "#000" },
  PENDING_REVIEW: { bg: "#E5A93C", fg: "#000" },
  PAUSED: { bg: "#737373", fg: "#fff" },
  COMPLETED: { bg: "#000", fg: "#2CFF05" },
  CANCELLED: { bg: "#FF0000", fg: "#fff" },
  REJECTED: { bg: "#FF0000", fg: "#fff" },
  DRAFT: { bg: "#2D2D2D", fg: "#fff" },
};

const CreatorCampaignCard = ({ c, onClone, cloning, navigate }) => {
  const status = c.status || "DRAFT";
  const sc = STATUS_STYLE[status] || STATUS_STYLE.DRAFT;
  const currentOcv = Number(c.total_ocv ?? c.current_ocv ?? 0);
  const target = Number(c.target_ocv ?? 0);
  const progress = Number(c.progress_percentage ?? 0);
  const ocvVal = Number(c.ocv_value ?? 0);

  return (
    <div className="oc-card w-full max-w-full overflow-hidden flex flex-col justify-between" data-testid={`creator-camp-${c.campaign_id}`}>
      <div>
        <div className="flex items-start justify-between mb-3 gap-2 flex-wrap">
          <span className="oc-chip shrink-0" style={{ background: sc.bg, color: sc.fg }}>{status.replace(/_/g, " ")}</span>
          <span className="oc-chip shrink-0" style={{ background: "#fff", color: "#000", border: "1.5px solid #000" }}>{c.content_type}</span>
        </div>
        <h3 className="font-display text-xl font-black leading-tight break-words [overflow-wrap:anywhere] line-clamp-2" title={c.title}>{c.title}</h3>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <Stat label="BUDGET" value={`₹${fmt(c.bounty_pool)}`} />
          <Stat label="OCV" value={fmtOcv(currentOcv)} />
          <Stat label="EDITORS" value={c.participant_count || 0} />
        </div>
      </div>

      <div className="mt-4">
        <div className="flex items-center justify-between mb-1.5">
          <span className="font-mono text-[9px] tracking-[0.2em] text-[#2D2D2D]">CAMPAIGN PROGRESS</span>
          <span className="font-mono text-[10px] font-bold">{progress.toFixed(0)}%</span>
        </div>
        <div className="h-2 bg-[#F0F0F0] rounded-full overflow-hidden border border-black">
          <div className="h-full transition-all" style={{ width: `${progress}%`, background: "linear-gradient(90deg, #2CFF05, #BF00FF)" }} />
        </div>
        <div className="flex items-center justify-between mt-1 text-[10px] font-mono text-[#2D2D2D]">
          <span>{fmt(currentOcv)} / {fmt(target)} OCV</span>
        </div>
      </div>

      {ocvVal > 0 && (
        <div className="mt-3 p-3 bg-gray-50 border border-black rounded-lg flex items-center justify-between text-[11px] font-mono text-black">
          <span className="font-bold">TARGET OCV RATE</span>
          <span>₹{ocvVal.toFixed(2)} / OCV (proportional pool share)</span>
        </div>
      )}

      <div className="mt-5 flex items-center justify-between border-t-2 border-black pt-4">
        <div className="font-mono text-[10px] text-[#2D2D2D]">
          {status === "COMPLETED" ? "ENDED" : ""}
        </div>
        <div className="flex gap-2">
          <button onClick={() => onClone(c.campaign_id)} disabled={cloning} className="oc-btn oc-btn-ghost px-3 py-1.5 text-xs"
                  data-testid={`clone-${c.campaign_id}`}>
            <Copy size={12}/> {cloning ? "Cloning…" : "Clone"}
          </button>
          <button onClick={() => navigate(`/app/campaigns/${c.campaign_id}`)}
                  className="oc-btn oc-btn-primary px-3 py-1.5 text-xs"
                  data-testid={`view-${c.campaign_id}`}>
            View
          </button>
        </div>
      </div>
    </div>
  );
};

const Stat = ({ label, value }) => (
  <div className="text-center p-2 border border-black rounded-md">
    <p className="font-mono text-[9px] text-[#2D2D2D]">{label}</p>
    <p className="font-display font-black mt-0.5">{value}</p>
  </div>
);
