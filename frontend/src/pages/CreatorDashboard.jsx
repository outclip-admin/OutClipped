import React, { useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { creatorDashboard, listCampaigns } from "@/lib/api";
import {
  BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, Cell,
  AreaChart, Area, PieChart, Pie, Legend
} from "recharts";
import {
  Check, Eye, Film, Users, Activity, IndianRupee, Crown, Play,
  ArrowUpRight, AlertCircle, ChevronRight, Calendar
} from "lucide-react";
import { ClapperBrandMark } from "@/components/CreatorLayout";

const SETUP_STORAGE_KEY = "oc_creator_setup_checks";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtViews = (n) => {
  n = Number(n || 0);
  if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return String(n);
};

const STATUS_LABELS = {
  DRAFT: "Draft",
  AWAITING_FUNDING: "Awaiting funding",
  PENDING_APPROVAL: "Pending approval",
  ACTIVE: "Active",
  PENDING_REVIEW: "Under review",
  COMPLETED: "Completed",
  PAUSED: "Paused",
  CANCELLED: "Cancelled",
  REJECTED: "Rejected",
};

const isApprovedStatus = (status) => status === "ACTIVE" || status === "COMPLETED";

const getCampaignThumb = (c) => {
  if (c?.thumbnail_url) return c.thumbnail_url;
  const urls = Array.isArray(c?.source_video_urls) ? c.source_video_urls : [];
  for (const u of urls) {
    const m = String(u || "").match(/(?:shorts\/|v=|\/vi\/|youtu\.be\/|embed\/)([a-zA-Z0-9_-]{11})/);
    if (m && m[1]) return `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg`;
  }
  return null;
};

/* ── Hero Stage (OutClipped trim-cut logo inside dark hero frame) ───────── */
const WelcomeOrbitStage = () => (
  <div
    className="relative w-full h-[276px] sm:h-[296px] rounded-[16px] overflow-hidden flex items-center justify-center select-none"
    style={{
      background: "#141414",
      border: "1px solid #303030",
    }}
    aria-hidden="true"
  >
    {/* Ambient subtle glow */}
    <div
      className="absolute inset-0 pointer-events-none"
      style={{
        background:
          "radial-gradient(circle at 50% 52%, rgba(76, 110, 245, 0.14) 0%, rgba(20, 20, 20, 0) 64%)",
      }}
    />

    {/* Top-left floating pill */}
    <span
      className="absolute top-4 left-4 px-3.5 py-1.5 rounded-full text-[12px] font-medium z-10"
      style={{
        background: "#252525",
        border: "1px solid #424242",
        color: "#f5f5f5",
      }}
    >
      Welcome to OutClipped
    </span>

    {/* OutClipped Trim-Cut Logo */}
    <svg
      width="172"
      height="148"
      viewBox="0 0 172 148"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="relative z-10"
      aria-label="OutClipped trim cut logo"
    >
      {/* Left bracket [ */}
      <path
        d="M54 22H36C31.5817 22 28 25.5817 28 30V118C28 122.418 31.5817 126 36 126H54V112H42V36H54V22Z"
        fill="#F8F1E5"
      />
      {/* Right bracket ] */}
      <path
        d="M118 22H136C140.418 22 144 25.5817 144 30V118C144 122.418 140.418 126 136 126H118V112H130V36H118V22Z"
        fill="#F8F1E5"
      />
      {/* Center play triangle */}
      <path
        d="M66 44L114 74L66 104V44Z"
        fill="#F8F1E5"
      />
    </svg>
  </div>
);

export default function CreatorDashboard({ view = "overview" }) {
  const navigate = useNavigate();
  const [d, setD] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);

  const [savedChecks, setSavedChecks] = useState(() => {
    try {
      const raw = localStorage.getItem(SETUP_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const timer5000 = useRef(null);

  const persistChecks = (next) => {
    setSavedChecks(next);
    try {
      localStorage.setItem(SETUP_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const toggleCheck = (key) => {
    persistChecks({ ...savedChecks, [key]: !savedChecks[key] });
  };

  const load = (forceRefresh = false) => {
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowTimeout(false);
    setError(null);

    timer5000.current = setTimeout(() => setShowTimeout(true), 5000);

    Promise.all([
      creatorDashboard({ forceRefresh }),
      listCampaigns({ mine: true }, { forceRefresh }).catch(() => []),
    ])
      .then(([dashData, campData]) => {
        setD(dashData);
        setCampaigns(Array.isArray(campData) ? campData : []);
      })
      .catch((err) => {
        console.error(err);
        setError("Failed to load creator dashboard. Please try again.");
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

  if (loading) {
    if (showTimeout) {
      return (
        <div
          className="cp-card p-12 text-center flex flex-col items-center justify-center gap-3"
          data-testid="creator-dashboard-timeout"
        >
          <AlertCircle size={28} style={{ color: "var(--accent)" }} />
          <p className="text-[16px] font-bold text-[var(--text)]">
            Still loading... This is taking longer than expected.
          </p>
          <button type="button" onClick={() => load(true)} className="cp-btn-primary mt-2">
            Retry
          </button>
        </div>
      );
    }
    return (
      <div className="space-y-5 animate-pulse" data-testid="creator-dashboard-skeleton">
        <div className="cp-card h-[410px]" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 cp-card h-44" />
          <div className="lg:col-span-4 cp-card h-44" />
        </div>
      </div>
    );
  }

  if (error || !d) {
    return (
      <div
        className="cp-card p-12 text-center flex flex-col items-center justify-center gap-3"
        data-testid="creator-dashboard-error"
      >
        <AlertCircle size={28} style={{ color: "var(--accent)" }} />
        <p className="text-[16px] font-bold text-[var(--text)]">
          {error || "Unable to load dashboard."}
        </p>
        <button type="button" onClick={() => load(true)} className="cp-btn-primary mt-2">
          Retry
        </button>
      </div>
    );
  }

  if (view === "analytics") {
    const {
      stats = {},
      top_clips = [],
      top_editors = [],
      timeline = [],
      content_type_distribution = [],
    } = d;

    const chartPalette = ["#4C6EF5", "#4CC2FF", "#B69CFF", "#25D366", "#FF949D", "#7C9CFF"];
    // done by freebuff: set item/label colors so tooltip text stays readable in dark mode
    const tooltipStyle = {
      background: "var(--card)",
      border: "1px solid var(--border)",
      color: "var(--text)",
      borderRadius: 12,
      fontSize: 12,
      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
    };
    const tooltipItemStyle = { color: "var(--text)" };
    const tooltipLabelStyle = { color: "var(--text)" };

    return (
      <div className="space-y-5" data-testid="creator-dashboard-page">
        <div className="lg:hidden">
          <h1 className="text-[24px] font-bold leading-[1.33] text-[var(--text)]">Analytics</h1>
          <p className="text-[14px] text-[var(--muted)] mt-1">
            Performance across your campaigns, clips, and editors.
          </p>
        </div>

        {/* Top metrics */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4" data-testid="top-metrics">
          <AnalyticsMetric icon={Eye} label="Total Views" value={fmtViews(stats.total_views)} />
          <AnalyticsMetric icon={Film} label="Clips Submitted" value={fmt(stats.total_clips)} />
          <AnalyticsMetric icon={Users} label="Total Editors" value={fmt(stats.total_editors)} />
          <AnalyticsMetric icon={Activity} label="Avg Retention" value={`${stats.avg_retention || 0}%`} />
          <AnalyticsMetric icon={IndianRupee} label="Campaign Spend" value={`₹${fmt(stats.total_spend)}`} />
        </div>

        {/* Timeline + distribution */}
        <div className="grid lg:grid-cols-3 gap-5">
          <div className="cp-card p-5 lg:col-span-2" data-testid="timeline-chart">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)]">
                  Performance timeline
                </h2>
                <p className="text-[12px] text-[var(--muted)] mt-0.5">
                  Views &amp; OCV across the last 6 months
                </p>
              </div>
              <span
                className="px-3 py-1 rounded-full text-[12px] font-medium"
                style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
              >
                Live
              </span>
            </div>
            {(!timeline || timeline.length === 0) ? (
              <p className="text-[14px] text-[var(--muted)] py-16 text-center">
                No data yet — launch a campaign to track performance.
              </p>
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <AreaChart data={timeline} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="cpViewsGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#4C6EF5" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#4C6EF5" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="cpOcvGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#4CC2FF" stopOpacity={0.28} />
                      <stop offset="100%" stopColor="#4CC2FF" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="month" stroke="#868686" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="#868686" fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tooltipStyle} itemStyle={tooltipItemStyle} labelStyle={tooltipLabelStyle} />
                  <Area type="monotone" dataKey="views" stroke="#4C6EF5" strokeWidth={2} fill="url(#cpViewsGrad)" />
                  <Area type="monotone" name="OCV" dataKey="ocv" stroke="#4CC2FF" strokeWidth={2} fill="url(#cpOcvGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="cp-card p-5" data-testid="distribution-chart">
            <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)]">Content mix</h2>
            <p className="text-[12px] text-[var(--muted)] mt-0.5 mb-4">
              Your campaigns by category
            </p>
            {(!content_type_distribution || content_type_distribution.length === 0) ? (
              <p className="text-[14px] text-[var(--muted)] py-12 text-center">No campaigns yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height={240}>
                <PieChart>
                  <Pie
                    data={content_type_distribution}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={80}
                    stroke="var(--card)"
                    strokeWidth={2}
                  >
                    {content_type_distribution.map((_, i) => (
                      <Cell key={i} fill={chartPalette[i % chartPalette.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} itemStyle={tooltipItemStyle} labelStyle={tooltipLabelStyle} />
                  <Legend wrapperStyle={{ fontSize: 12, color: "var(--muted)", paddingTop: 8 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Monthly throughput */}
        {timeline && timeline.length > 0 && (
          <div className="cp-card p-5" data-testid="clips-bar">
            <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)]">
              Monthly throughput
            </h2>
            <p className="text-[12px] text-[var(--muted)] mt-0.5 mb-4">
              Clips submitted per month
            </p>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={timeline} margin={{ top: 6, right: 16, left: -10, bottom: 0 }}>
                <XAxis dataKey="month" stroke="#868686" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis stroke="#868686" fontSize={12} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} itemStyle={tooltipItemStyle} labelStyle={tooltipLabelStyle} />
                <Bar dataKey="clips" radius={[6, 6, 0, 0]}>
                  {timeline.map((_, i) => (
                    <Cell key={i} fill={i % 2 === 0 ? "#4C6EF5" : "#4CC2FF"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Top clips */}
        <section data-testid="top-clips-section">
          <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)] mb-3">
            Top performing clips
          </h2>
          {top_clips.length === 0 ? (
            <div className="cp-card p-10 text-center">
              <p className="text-[14px] text-[var(--muted)]">No clips submitted yet.</p>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {top_clips.map((cl) => (
                <a
                  key={cl.clip_id}
                  href={cl.clip_url}
                  target="_blank"
                  rel="noreferrer"
                  className="cp-card p-4 hover:border-[var(--border-hover)] transition-colors block"
                  data-testid={`top-clip-${cl.clip_id}`}
                >
                  <div
                    className="aspect-video rounded-[12px] mb-3 flex items-center justify-center overflow-hidden relative border border-[var(--border)]"
                    style={{ background: "var(--stage-bg)" }}
                  >
                    {cl.thumbnail ? (
                      <img src={cl.thumbnail} className="w-full h-full object-cover" alt="" />
                    ) : (
                      <Play size={26} style={{ color: "var(--accent)" }} />
                    )}
                    <span
                      className="absolute top-2 right-2 px-2.5 py-0.5 rounded-full text-[11px] font-medium"
                      style={{ background: "rgba(20,20,20,0.84)", color: "#f5f5f5" }}
                    >
                      {cl.platform?.replace("_", " ")}
                    </span>
                  </div>
                  {cl.editor && (
                    <div className="flex items-center gap-2 mb-3">
                      <img
                        src={cl.editor.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${cl.editor.name}`}
                        className="w-6 h-6 rounded-full border border-[var(--border)]"
                        alt=""
                      />
                      <p className="text-[14px] font-medium text-[var(--text)] truncate">
                        {cl.editor.name}
                      </p>
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[var(--border)] text-center tabular-nums">
                    <div>
                      <p className="text-[12px] text-[var(--muted)]">Views</p>
                      <p className="text-[14px] font-bold text-[var(--text)] mt-0.5">{fmtViews(cl.views)}</p>
                    </div>
                    <div>
                      <p className="text-[12px] text-[var(--muted)]">Retention</p>
                      <p className="text-[14px] font-bold text-[var(--text)] mt-0.5">{cl.retention_pct}%</p>
                    </div>
                    <div>
                      <p className="text-[12px] text-[var(--muted)]">Eng.</p>
                      <p className="text-[14px] font-bold text-[var(--text)] mt-0.5">{cl.engagement_pct}%</p>
                    </div>
                  </div>
                </a>
              ))}
            </div>
          )}
        </section>

        {/* Top editors */}
        <section data-testid="top-editors-section">
          <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)] mb-3">
            Top performing editors
          </h2>
          {top_editors.length === 0 ? (
            <div className="cp-card p-10 text-center">
              <p className="text-[14px] text-[var(--muted)]">No editor data yet.</p>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {top_editors.map((t, i) => (
                <a
                  key={t.editor.user_id}
                  href={`/u/${t.editor.username}`}
                  target="_blank"
                  rel="noreferrer"
                  className="cp-card p-4 flex items-center gap-3.5 hover:border-[var(--border-hover)] transition-colors"
                  data-testid={`top-editor-${t.editor.user_id}`}
                >
                  <div className="relative shrink-0">
                    <img
                      src={t.editor.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${t.editor.name}`}
                      className="w-12 h-12 rounded-[12px] border border-[var(--border)]"
                      alt=""
                    />
                    {i === 0 && (
                      <Crown
                        size={14}
                        className="absolute -top-1.5 -right-1.5"
                        style={{ color: "var(--accent)", fill: "var(--accent)" }}
                      />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-[14px] font-semibold text-[var(--text)] truncate">
                        {t.editor.name}
                      </p>
                      <span
                        className="px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0"
                        style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
                      >
                        {t.tier}
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--muted)] mt-0.5 tabular-nums">ELO {t.elo}</p>
                    <div className="mt-2 grid grid-cols-2 gap-2 text-[12px] tabular-nums">
                      <div>
                        <p className="text-[var(--muted)]">Views</p>
                        <p className="font-semibold text-[var(--text)]">{fmtViews(t.views_generated)}</p>
                      </div>
                      <div>
                        <p className="text-[var(--muted)]">Earned</p>
                        <p className="font-semibold text-[var(--text)]">₹{fmt(t.earnings_generated)}</p>
                      </div>
                    </div>
                  </div>
                  <ArrowUpRight size={16} className="text-[var(--muted)] shrink-0" />
                </a>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  /* ── Overview View (matches client.clipster.com reference screenshot) ──── */
  const hasAnyCampaign = campaigns.length > 0;
  const hasBillingRef = campaigns.some(
    (c) => c.payment_utr || c.funding_reference || c.escrow_funded
  );
  const hasFundedCampaign = campaigns.some(
    (c) =>
      c.escrow_funded ||
      ["PENDING_APPROVAL", "ACTIVE", "PENDING_REVIEW", "COMPLETED"].includes(c.status)
  );
  const unfundedCampaign = campaigns.find(
    (c) => c.status === "DRAFT" || c.status === "AWAITING_FUNDING"
  );

  const setupItems = [
    {
      key: "onboarding",
      label: "Complete onboarding",
      done: true,
      onClick: () => {},
    },
    {
      key: "tour",
      label: "Take a 60-second tour",
      done: Boolean(savedChecks.tour),
      onClick: () => toggleCheck("tour"),
    },
    {
      key: "create",
      label: "Create your campaign",
      done: hasAnyCampaign || Boolean(savedChecks.create),
      onClick: () => {
        if (!hasAnyCampaign) navigate("/app/campaigns/new");
        else toggleCheck("create");
      },
    },
    {
      key: "teammate",
      label: "Invite a teammate",
      done: Boolean(savedChecks.teammate),
      onClick: () => toggleCheck("teammate"),
    },
    {
      key: "billing",
      label: "Add billing details",
      done: hasBillingRef || Boolean(savedChecks.billing),
      onClick: () => {
        if (hasBillingRef) return;
        toggleCheck("billing");
        navigate("/app/wallet");
      },
    },
    {
      key: "fund",
      label: "Fund & launch",
      done: hasFundedCampaign || Boolean(savedChecks.fund),
      onClick: () => {
        if (unfundedCampaign) {
          navigate(`/app/campaigns/${unfundedCampaign.campaign_id}/funding`);
        } else if (!hasFundedCampaign) {
          navigate("/app/campaigns/new");
        } else {
          toggleCheck("fund");
        }
      },
    },
  ];

  const completedCount = setupItems.filter((item) => item.done).length;
  const visibleCampaigns = campaigns.slice(0, 4);

  return (
    <div className="space-y-5" data-testid="creator-dashboard-page">
      {/* Mobile page heading (desktop title lives in CreatorLayout topbar) */}
      <h1 className="lg:hidden text-[24px] font-bold leading-[1.33] text-[var(--text)]">
        Dashboard
      </h1>

      {/* 1. Split Hero Card (Orbit Stage + Launch CTA | Setup Checklist) */}
      <section className="cp-card overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border)]">
          {/* Left Column */}
          <div className="lg:col-span-7 p-5 flex flex-col justify-between gap-5">
            <WelcomeOrbitStage />

            <div className="flex items-center justify-between gap-4 flex-wrap pt-1">
              <div className="min-w-0">
                <h2 className="text-[24px] font-bold leading-[1.33] text-[var(--text)]">
                  Launch your campaign
                </h2>
                <p className="text-[14px] text-[var(--muted)] mt-1">
                  Brief creators, go live and pay only for verified views.
                </p>
              </div>

              <button
                type="button"
                onClick={() => navigate("/app/campaigns/new")}
                className="cp-btn-primary shrink-0"
                data-testid="launch-campaign-btn"
              >
                Launch your campaign
              </button>
            </div>
          </div>

          {/* Right Column: Finish setting up your account */}
          <div className="lg:col-span-5 p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)]">
                  Finish setting up your account
                </h2>
                <span
                  className="px-2.5 py-0.5 rounded-full text-[12px] font-medium tabular-nums shrink-0"
                  style={{
                    background: "var(--nav-active)",
                    border: "1px solid var(--border)",
                    color: "var(--text)",
                  }}
                  data-testid="setup-progress-label"
                >
                  {completedCount} of 6
                </span>
              </div>

              <div className="mt-3 mb-4 h-[6px] w-full rounded-full bg-[var(--border)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                  style={{ width: `${(completedCount / 6) * 100}%` }}
                />
              </div>
            </div>

            <div className="space-y-2">
              {setupItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={item.onClick}
                  className="w-full text-left px-3.5 h-[46px] rounded-[12px] border border-[var(--border)] hover:border-[var(--border-hover)] hover:bg-[var(--nav-hover)] flex items-center gap-3 transition-colors"
                  data-testid={`setup-item-${item.key}`}
                >
                  <span
                    className="w-[20px] h-[20px] rounded-full flex items-center justify-center shrink-0 transition-colors"
                    style={
                      item.done
                        ? {
                            background: "var(--accent-soft)",
                            border: "1.5px solid var(--accent)",
                            color: "var(--text)",
                          }
                        : {
                            background: "transparent",
                            border: "1.5px solid var(--checkbox-border)",
                          }
                    }
                  >
                    {item.done && <Check size={11} strokeWidth={3} />}
                  </span>
                  <span className="text-[14px] font-medium text-[var(--text)] truncate">
                    {item.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Bottom Row (Campaigns | Talk to us) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Campaigns Card */}
        <section className="lg:col-span-8 cp-card p-5">
          <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)] mb-4">
            Campaigns
          </h2>

          <div className="space-y-2.5">
            {visibleCampaigns.length === 0 ? (
              <button
                type="button"
                onClick={() => navigate("/app/campaigns/new")}
                className="w-full text-left rounded-[16px] border border-[var(--border)] hover:border-[var(--border-hover)] p-3 flex items-center justify-between gap-4 transition-colors"
                data-testid="sample-campaign-row"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className="w-12 h-12 rounded-[12px] shrink-0 flex items-center justify-center border border-[var(--border)]"
                    style={{ background: "var(--elevated)", color: "var(--text)" }}
                  >
                    <ClapperBrandMark size={20} />
                  </div>
                  <div className="min-w-0">
                    <p
                      className="text-[16px] font-bold text-[var(--text)] truncate"
                      style={{ fontFamily: "'Geist', sans-serif" }}
                    >
                      Sample campaign
                    </p>
                    <p className="inline-flex items-center gap-1.5 text-[13px] text-[var(--muted)] mt-0.5">
                      <span
                        className="w-2 h-2 rounded-full inline-block"
                        style={{ background: "var(--border-hover)" }}
                      />
                      <span>Draft</span>
                    </p>
                  </div>
                </div>

                <div className="inline-flex items-center gap-2 text-[14px] text-[var(--muted)] tabular-nums shrink-0 pr-1">
                  <Eye size={16} />
                  <span>—</span>
                </div>
              </button>
            ) : (
              visibleCampaigns.map((c) => {
                const statusLabel = STATUS_LABELS[c.status] || "Draft";
                const approved = isApprovedStatus(c.status);
                const thumb = getCampaignThumb(c);
                const views = Number(c.total_views || 0);
                const dotColor = approved
                  ? "var(--success)"
                  : ["PENDING_APPROVAL", "AWAITING_FUNDING", "PENDING_REVIEW"].includes(c.status)
                  ? "var(--accent)"
                  : "var(--border-hover)";

                return (
                  <button
                    key={c.campaign_id}
                    type="button"
                    onClick={() => navigate(`/app/campaigns/${c.campaign_id}`)}
                    className="w-full text-left rounded-[16px] border border-[var(--border)] hover:border-[var(--border-hover)] p-3 flex items-center justify-between gap-4 transition-colors"
                    data-testid={`dashboard-campaign-${c.campaign_id}`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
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
                        <p
                          className="text-[16px] font-bold text-[var(--text)] truncate"
                          style={{ fontFamily: "'Geist', sans-serif" }}
                        >
                          {c.title}
                        </p>
                        <p className="inline-flex items-center gap-1.5 text-[13px] mt-0.5" style={{ color: approved ? "var(--success)" : "var(--muted)" }}>
                          <span
                            className="w-2 h-2 rounded-full inline-block shrink-0"
                            style={{ background: dotColor }}
                          />
                          <span>{statusLabel}</span>
                        </p>
                      </div>
                    </div>

                    <div className="inline-flex items-center gap-2 text-[14px] text-[var(--muted)] tabular-nums shrink-0 pr-1">
                      <Eye size={16} />
                      <span>{views > 0 ? fmtViews(views) : "—"}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <button
            type="button"
            onClick={() => navigate("/app/campaigns")}
            className="mt-4 inline-flex items-center gap-1 text-[14px] font-medium text-[var(--link)] hover:opacity-80 transition-opacity"
          >
            <span>See all campaigns</span>
            <ChevronRight size={16} className="text-[var(--muted)]" />
          </button>
        </section>

        {/* Talk to us Card */}
        <section className="lg:col-span-4 cp-card p-5">
          <div className="flex items-center gap-3">
            <div className="flex -space-x-2">
              {[
                { label: "A", bg: "#4C6EF5", fg: "#FFFFFF" },
                { label: "R", bg: "#4CC2FF", fg: "#1E1E1E" },
                { label: "S", bg: "#B69CFF", fg: "#1E1E1E" },
              ].map((m) => (
                <span
                  key={m.label}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[12px] font-bold"
                  style={{
                    background: m.bg,
                    color: m.fg,
                    border: "2px solid var(--card)",
                  }}
                  aria-hidden="true"
                >
                  {m.label}
                </span>
              ))}
            </div>
            <span className="text-[13px] text-[var(--muted)]">Your launch team</span>
          </div>

          <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)] mt-3.5">
            Talk to us
          </h2>
          <p className="text-[14px] text-[var(--muted)] mt-1.5 leading-[1.45]">
            Prefer a walkthrough? We&apos;ll set up your first campaign with you.
          </p>

          <button
            type="button"
            onClick={() => navigate("/app/contact")}
            className="cp-btn-secondary w-full mt-4"
            data-testid="book-call-btn"
          >
            <Calendar size={16} className="text-[var(--muted)]" />
            <span>Book a launch call</span>
          </button>
        </section>
      </div>
    </div>
  );
}

const AnalyticsMetric = ({ icon: Icon, label, value }) => (
  <div
    className="cp-card p-5"
    data-testid={`metric-${label.toLowerCase().replace(/\s/g, "-")}`}
  >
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
