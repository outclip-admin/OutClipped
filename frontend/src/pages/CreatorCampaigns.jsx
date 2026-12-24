import React, { useEffect, useState, useRef } from "react";
import { listCampaigns, cloneCampaign } from "@/lib/api";
import { useNavigate } from "react-router-dom";
import { Plus, Copy, Eye, Megaphone, IndianRupee, Users, AlertCircle } from "lucide-react";
import { ClapperBrandMark } from "@/components/CreatorLayout";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtOcv = (n) => (n !== undefined && n !== null ? Number(n).toFixed(2) : "0.00");
const fmtViews = (n) => {
  n = Number(n || 0);
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
  return String(n);
};

const STATUS_LABELS = {
  ACTIVE: "Active",
  AWAITING_FUNDING: "Awaiting funding",
  PENDING_APPROVAL: "Pending approval",
  PENDING_REVIEW: "Under review",
  PAUSED: "Paused",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  REJECTED: "Rejected",
  DRAFT: "Draft",
};

const isApprovedStatus = (status) => status === "ACTIVE" || status === "COMPLETED";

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
      .catch((err) => {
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

  const active = items.filter((c) => c.status === "ACTIVE");
  const totalBudget = items
    .filter((c) =>
      ["AWAITING_FUNDING", "PENDING_APPROVAL", "ACTIVE", "PENDING_REVIEW", "COMPLETED"].includes(
        c.status
      )
    )
    .reduce((s, c) => s + (c.bounty_pool || 0), 0);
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
        <div
          className="cp-card p-12 text-center flex flex-col items-center justify-center gap-3"
          data-testid="creator-campaigns-timeout"
        >
          <AlertCircle size={28} style={{ color: "var(--accent)" }} />
          <p className="text-[15px] font-semibold text-[var(--text)]">
            Still loading... This is taking longer than expected.
          </p>
          <button type="button" onClick={() => load(true)} className="cp-btn-primary mt-2">
            Retry
          </button>
        </div>
      );
    }
    return (
      <div className="space-y-5 animate-pulse" data-testid="creator-campaigns-skeleton">
        <div className="h-7 w-36 rounded-lg" style={{ background: "var(--card)" }} />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="cp-card h-24" />
          ))}
        </div>
        <div className="grid md:grid-cols-2 gap-4">
          {[1, 2].map((i) => (
            <div key={i} className="cp-card h-52" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div
        className="cp-card p-12 text-center flex flex-col items-center justify-center gap-3"
        data-testid="creator-campaigns-error"
      >
        <AlertCircle size={28} style={{ color: "var(--accent)" }} />
        <p className="text-[15px] font-semibold text-[var(--text)]">{error}</p>
        <button type="button" onClick={() => load(true)} className="cp-btn-primary mt-2">
          Retry
        </button>
      </div>
    );
  }

  return (
    <div data-testid="creator-campaigns-page">
      <header className="flex items-center justify-between flex-wrap gap-4 mb-5">
        <div>
          <h1 className="text-[24px] font-bold leading-[1.33] text-[var(--text)]">
            Campaigns
          </h1>
          <p className="text-[14px] text-[var(--muted)] mt-1">
            Manage your active drops, drafts, and clip budgets.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/app/campaigns/new")}
          className="cp-btn-primary"
          data-testid="create-campaign-btn"
        >
          <Plus size={16} /> Launch your campaign
        </button>
      </header>

      {actionError && (
        <div
          className="mb-5 p-3.5 rounded-[12px] border border-[var(--accent-mid)] bg-[var(--accent-soft)] text-[var(--text)] text-[13px] flex items-center justify-between gap-3"
          data-testid="creator-campaigns-action-error"
        >
          <div className="flex items-center gap-2">
            <AlertCircle size={15} style={{ color: "var(--accent)" }} className="shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError("")}
            className="text-[var(--accent)] font-semibold shrink-0 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-5" data-testid="campaign-stats">
        <Metric icon={Megaphone} label="Active Campaigns" value={active.length} />
        <Metric icon={IndianRupee} label="Budget Deployed" value={`₹${fmt(totalBudget)}`} />
        <Metric icon={Eye} label="Views Generated" value={fmtViews(totalViews)} />
        <Metric icon={Users} label="Editors Active" value={fmt(totalEditors)} />
      </div>

      {items.length === 0 ? (
        <div className="cp-card p-16 text-center">
          <div
            className="w-12 h-12 rounded-[12px] mx-auto flex items-center justify-center mb-4"
            style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
          >
            <Megaphone size={22} />
          </div>
          <p className="text-[16px] font-bold text-[var(--text)]">No campaigns yet</p>
          <p className="text-[13.5px] text-[var(--muted)] mt-1">
            Launch your first campaign to start sourcing verified clips.
          </p>
          <button
            type="button"
            onClick={() => navigate("/app/campaigns/new")}
            className="cp-btn-primary mt-5"
          >
            <Plus size={15} /> Create your first campaign
          </button>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {items.map((c) => (
            <CreatorCampaignCard
              key={c.campaign_id}
              c={c}
              onClone={handleClone}
              cloning={cloningId === c.campaign_id}
              navigate={navigate}
            />
          ))}
        </div>
      )}
    </div>
  );
}

const Metric = ({ icon: Icon, label, value }) => (
  <div className="cp-card p-5">
    <div
      className="w-9 h-9 rounded-[12px] flex items-center justify-center mb-3"
      style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
    >
      <Icon size={17} strokeWidth={2} />
    </div>
    <p className="text-[12px] text-[var(--muted)]">{label}</p>
    <p className="text-[24px] font-bold leading-[1.33] text-[var(--text)] mt-1 tabular-nums cp-heading">
      {value}
    </p>
  </div>
);

const getThumb = (c) => {
  if (c?.thumbnail_url) return c.thumbnail_url;
  const urls = Array.isArray(c?.source_video_urls) ? c.source_video_urls : [];
  for (const u of urls) {
    const m = String(u || "").match(/(?:shorts\/|v=|\/vi\/|youtu\.be\/|embed\/)([a-zA-Z0-9_-]{11})/);
    if (m && m[1]) return `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg`;
  }
  return null;
};

const CreatorCampaignCard = ({ c, onClone, cloning, navigate }) => {
  const status = c.status || "DRAFT";
  const statusLabel = STATUS_LABELS[status] || status.replace(/_/g, " ");
  const approved = isApprovedStatus(status);
  const currentOcv = Number(c.total_ocv ?? c.current_ocv ?? 0);
  const target = Number(c.target_ocv ?? 0);
  const progress = Math.min(100, Math.max(0, Number(c.progress_percentage ?? 0)));
  const ocvVal = Number(c.ocv_value ?? 0);
  const thumb = getThumb(c);

  return (
    <div
      className="cp-card p-5 w-full max-w-full overflow-hidden flex flex-col justify-between hover:border-[var(--border-hover)] transition-colors"
      data-testid={`creator-camp-${c.campaign_id}`}
    >
      <div>
        <div className="flex items-start gap-3.5 mb-4">
          <div
            className="w-12 h-12 rounded-[12px] shrink-0 overflow-hidden flex items-center justify-center border border-[var(--border)]"
            style={{ background: "var(--elevated)", color: "var(--text)" }}
          >
            {thumb ? (
              <img src={thumb} alt="" className="w-full h-full object-cover" />
            ) : (
              <ClapperBrandMark size={20} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h3
              className="text-[16px] font-bold text-[var(--text)] leading-snug break-words [overflow-wrap:anywhere] line-clamp-2"
              title={c.title}
            >
              {c.title}
            </h3>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <span
                className="inline-flex items-center gap-1.5 text-[12px] font-medium"
                style={{ color: approved ? "var(--success)" : "var(--muted)" }}
              >
                <span
                  className="w-2 h-2 rounded-full inline-block"
                  style={{
                    background: approved
                      ? "var(--success)"
                      : ["PENDING_APPROVAL", "AWAITING_FUNDING", "PENDING_REVIEW"].includes(status)
                      ? "var(--accent)"
                      : "var(--border-hover)",
                  }}
                />
                {statusLabel}
              </span>
              {c.content_type && (
                <>
                  <span className="text-[var(--muted)] text-[12px]">·</span>
                  <span className="text-[12px] text-[var(--muted)]">{c.content_type}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5 tabular-nums">
          <Stat label="Budget" value={`₹${fmt(c.bounty_pool)}`} />
          <Stat label="OCV" value={fmtOcv(currentOcv)} />
          <Stat label="Editors" value={c.participant_count || 0} />
        </div>
      </div>

      <div className="mt-4 tabular-nums">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[12px] text-[var(--muted)]">Campaign progress</span>
          <span className="text-[12px] font-semibold text-[var(--text)]">{progress.toFixed(0)}%</span>
        </div>
        <div className="h-[6px] bg-[var(--border)] rounded-full overflow-hidden">
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-all"
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="flex items-center justify-between mt-1.5 text-[12px] text-[var(--muted)]">
          <span>
            {fmt(currentOcv)} / {fmt(target)} OCV
          </span>
          {ocvVal > 0 && <span>₹{ocvVal.toFixed(2)} / OCV</span>}
        </div>
      </div>

      <div className="mt-4 pt-4 border-t border-[var(--border)] flex items-center justify-between gap-2">
        <span className="text-[12px] text-[var(--muted)]">
          {status === "COMPLETED" ? "Ended" : ""}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onClone(c.campaign_id)}
            disabled={cloning}
            className="cp-btn-ghost !h-9 !px-3.5 !text-[14px]"
            data-testid={`clone-${c.campaign_id}`}
          >
            <Copy size={14} /> {cloning ? "Cloning…" : "Clone"}
          </button>
          <button
            type="button"
            onClick={() => navigate(`/app/campaigns/${c.campaign_id}`)}
            className="cp-btn-primary !h-9 !px-4 !text-[14px]"
            data-testid={`view-${c.campaign_id}`}
          >
            View
          </button>
        </div>
      </div>
    </div>
  );
};

const Stat = ({ label, value }) => (
  <div className="p-3 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
    <p className="text-[12px] text-[var(--muted)]">{label}</p>
    <p className="text-[16px] font-bold text-[var(--text)] mt-0.5 tabular-nums cp-heading">{value}</p>
  </div>
);
