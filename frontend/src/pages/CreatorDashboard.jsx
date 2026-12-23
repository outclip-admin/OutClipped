import React, { useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { creatorDashboard, listCampaigns } from "@/lib/api";
import {
  BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, Cell,
  AreaChart, Area, PieChart, Pie, Legend
} from "recharts";
import {
  Check, Eye, Film, Users, Activity, IndianRupee, Crown, Play, ArrowUpRight, AlertCircle
} from "lucide-react";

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

const FilmstripsArtwork = () => (
  <div
    className="rounded-[12px] h-[220px] w-full flex items-center justify-center overflow-hidden"
    style={{ background: "var(--stage-bg)" }}
    aria-hidden="true"
  >
    <svg
      viewBox="0 0 380 200"
      className="w-full h-full max-w-[360px]"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      {[
        { x: 64, y: 29, h: 142, rot: -9, fill: "var(--strip-outer)" },
        { x: 115, y: 29, h: 142, rot: -4.5, fill: "var(--accent-mid)" },
        { x: 166, y: 26, h: 148, rot: 0, fill: "var(--accent)" },
        { x: 217, y: 29, h: 142, rot: 4.5, fill: "var(--accent-mid)" },
        { x: 268, y: 29, h: 142, rot: 9, fill: "var(--strip-outer)" },
      ].map((s, idx) => (
        <g
          key={idx}
          transform={`rotate(${s.rot} ${s.x + 24} ${s.y + s.h / 2})`}
        >
          <rect
            x={s.x}
            y={s.y}
            width="48"
            height={s.h}
            rx="6"
            fill={s.fill}
          />
          {/* Top sprocket holes */}
          {[7, 21, 35].map((dx) => (
            <rect
              key={`t-${dx}`}
              x={s.x + dx}
              y={s.y + 6}
              width="6"
              height="4"
              rx="1.2"
              fill="#F4EFE4"
            />
          ))}
          {/* Bottom sprocket holes */}
          {[7, 21, 35].map((dx) => (
            <rect
              key={`b-${dx}`}
              x={s.x + dx}
              y={s.y + s.h - 10}
              width="6"
              height="4"
              rx="1.2"
              fill="#F4EFE4"
            />
          ))}
        </g>
      ))}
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
      <div className="space-y-5 animate-pulse" data-testid="creator-dashboard-skeleton">
        <div className="h-7 w-32 rounded-lg" style={{ background: "var(--card)" }} />
        <div className="cp-card h-[360px]" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 cp-card h-36" />
          <div className="lg:col-span-4 cp-card h-36" />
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
        <p className="text-[15px] font-semibold text-[var(--text)]">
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

    const chartPalette = ["#7C9CFF", "#3C4A7A", "#A9B6EC", "#6FBF8B", "#5C554C", "#2F4FD0"];
    const tooltipStyle = {
      background: "var(--card)",
      border: "1px solid var(--border)",
      color: "var(--text)",
      borderRadius: 10,
      fontSize: 12,
    };

    return (
      <div data-testid="creator-dashboard-page">
        <header className="mb-5">
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text)]">
            Analytics
          </h1>
          <p className="text-[13.5px] text-[var(--muted)] mt-1">
            Performance across your campaigns, clips, and editors.
          </p>
        </header>

        {/* Top metrics */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-5" data-testid="top-metrics">
          <AnalyticsMetric icon={Eye} label="Total Views" value={fmtViews(stats.total_views)} />
          <AnalyticsMetric icon={Film} label="Clips Submitted" value={fmt(stats.total_clips)} />
          <AnalyticsMetric icon={Users} label="Total Editors" value={fmt(stats.total_editors)} />
          <AnalyticsMetric icon={Activity} label="Avg Retention" value={`${stats.avg_retention || 0}%`} />
          <AnalyticsMetric icon={IndianRupee} label="Campaign Spend" value={`₹${fmt(stats.total_spend)}`} />
        </div>

        {/* Timeline + distribution */}
        <div className="grid lg:grid-cols-3 gap-5 mb-5">
          <div className="cp-card p-6 lg:col-span-2" data-testid="timeline-chart">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-[17px] font-bold text-[var(--text)]">Performance timeline</h2>
                <p className="text-[12.5px] text-[var(--muted)] mt-0.5">
                  Views &amp; OCV across the last 6 months
                </p>
              </div>
              <span
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold"
                style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
              >
                Live
              </span>
            </div>
            {(!timeline || timeline.length === 0) ? (
              <p className="text-[13px] text-[var(--muted)] py-16 text-center">
                No data yet — launch a campaign to track performance.
              </p>
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <AreaChart data={timeline} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="cpViewsGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#7C9CFF" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#7C9CFF" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="cpOcvGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#A9B6EC" stopOpacity={0.28} />
                      <stop offset="100%" stopColor="#A9B6EC" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="month" stroke="#A8A196" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="#A8A196" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Area type="monotone" dataKey="views" stroke="#7C9CFF" strokeWidth={2} fill="url(#cpViewsGrad)" />
                  <Area type="monotone" name="OCV" dataKey="ocv" stroke="#A9B6EC" strokeWidth={2} fill="url(#cpOcvGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="cp-card p-6" data-testid="distribution-chart">
            <h2 className="text-[17px] font-bold text-[var(--text)]">Content mix</h2>
            <p className="text-[12.5px] text-[var(--muted)] mt-0.5 mb-4">
              Your campaigns by category
            </p>
            {(!content_type_distribution || content_type_distribution.length === 0) ? (
              <p className="text-[13px] text-[var(--muted)] py-12 text-center">No campaigns yet.</p>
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
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 11, color: "var(--muted)", paddingTop: 8 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Monthly throughput */}
        {timeline && timeline.length > 0 && (
          <div className="cp-card p-6 mb-5" data-testid="clips-bar">
            <h2 className="text-[17px] font-bold text-[var(--text)]">Monthly throughput</h2>
            <p className="text-[12.5px] text-[var(--muted)] mt-0.5 mb-4">
              Clips submitted per month
            </p>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={timeline} margin={{ top: 6, right: 16, left: -10, bottom: 0 }}>
                <XAxis dataKey="month" stroke="#A8A196" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#A8A196" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="clips" radius={[6, 6, 0, 0]}>
                  {timeline.map((_, i) => (
                    <Cell key={i} fill={i % 2 === 0 ? "#7C9CFF" : "#3C4A7A"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Top clips */}
        <section className="mb-5" data-testid="top-clips-section">
          <h2 className="text-[17px] font-bold text-[var(--text)] mb-3">Top performing clips</h2>
          {top_clips.length === 0 ? (
            <div className="cp-card p-10 text-center">
              <p className="text-[13px] text-[var(--muted)]">No clips submitted yet.</p>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {top_clips.map((cl) => (
                <a
                  key={cl.clip_id}
                  href={cl.clip_url}
                  target="_blank"
                  rel="noreferrer"
                  className="cp-card p-4 hover:border-[var(--accent-mid)] transition-colors block"
                  data-testid={`top-clip-${cl.clip_id}`}
                >
                  <div
                    className="aspect-video rounded-[10px] mb-3 flex items-center justify-center overflow-hidden relative border border-[var(--border)]"
                    style={{ background: "var(--stage-bg)" }}
                  >
                    {cl.thumbnail ? (
                      <img src={cl.thumbnail} className="w-full h-full object-cover" alt="" />
                    ) : (
                      <Play size={26} style={{ color: "var(--accent)" }} />
                    )}
                    <span
                      className="absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-semibold"
                      style={{ background: "rgba(18,16,14,0.82)", color: "#F4EFE4" }}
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
                      <p className="text-[13px] font-medium text-[var(--text)] truncate">
                        {cl.editor.name}
                      </p>
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[var(--border)] text-center">
                    <div>
                      <p className="text-[11px] text-[var(--muted)]">Views</p>
                      <p className="text-[14px] font-bold text-[var(--text)] mt-0.5">{fmtViews(cl.views)}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[var(--muted)]">Retention</p>
                      <p className="text-[14px] font-bold text-[var(--text)] mt-0.5">{cl.retention_pct}%</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[var(--muted)]">Eng.</p>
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
          <h2 className="text-[17px] font-bold text-[var(--text)] mb-3">Top performing editors</h2>
          {top_editors.length === 0 ? (
            <div className="cp-card p-10 text-center">
              <p className="text-[13px] text-[var(--muted)]">No editor data yet.</p>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {top_editors.map((t, i) => (
                <a
                  key={t.editor.user_id}
                  href={`/u/${t.editor.username}`}
                  target="_blank"
                  rel="noreferrer"
                  className="cp-card p-4 flex items-center gap-3.5 hover:border-[var(--accent-mid)] transition-colors"
                  data-testid={`top-editor-${t.editor.user_id}`}
                >
                  <div className="relative shrink-0">
                    <img
                      src={t.editor.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${t.editor.name}`}
                      className="w-12 h-12 rounded-[10px] border border-[var(--border)]"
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
                        className="px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0"
                        style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
                      >
                        {t.tier}
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--muted)] mt-0.5">ELO {t.elo}</p>
                    <div className="mt-2 grid grid-cols-2 gap-2 text-[12px]">
                      <div>
                        <p className="text-[10.5px] text-[var(--muted)]">Views</p>
                        <p className="font-semibold text-[var(--text)]">{fmtViews(t.views_generated)}</p>
                      </div>
                      <div>
                        <p className="text-[10.5px] text-[var(--muted)]">Earned</p>
                        <p className="font-semibold text-[var(--text)]">₹{fmt(t.earnings_generated)}</p>
                      </div>
                    </div>
                  </div>
                  <ArrowUpRight size={15} className="text-[var(--muted)] shrink-0" />
                </a>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  // Overview view (Dark Cobalt reference mockup)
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
      key: "leagues",
      label: "Choose editor leagues",
      done: Boolean(savedChecks.leagues),
      onClick: () => toggleCheck("leagues"),
    },
    {
      key: "fund",
      label: "Fund and launch",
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
    <div data-testid="creator-dashboard-page">
      <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text)] mb-5">
        Dashboard
      </h1>

      {/* Hero Card */}
      <section className="cp-card p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-center">
          {/* Left Column */}
          <div className="lg:col-span-6">
            <FilmstripsArtwork />
            <h2 className="mt-5 text-[21px] font-bold tracking-[-0.02em] text-[var(--text)]">
              Start your first drop
            </h2>
            <p className="mt-1 text-[13.5px] text-[var(--muted)]">
              Upload once. Editors clip it. Pay for verified views.
            </p>
            <button
              type="button"
              onClick={() => navigate("/app/campaigns/new")}
              className="mt-4 cp-btn-primary"
              data-testid="launch-campaign-btn"
            >
              Launch a campaign
            </button>
          </div>

          {/* Right Column: Finish your setup */}
          <div className="lg:col-span-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[17px] font-bold text-[var(--text)]">
                Finish your setup
              </h2>
              <span className="text-[12.5px] text-[var(--muted)]" data-testid="setup-progress-label">
                {completedCount} of 6
              </span>
            </div>

            <div className="mt-2.5 mb-3.5 h-[5px] w-full rounded-full bg-[var(--border)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                style={{ width: `${(completedCount / 6) * 100}%` }}
              />
            </div>

            <div className="space-y-2">
              {setupItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={item.onClick}
                  className="w-full text-left px-3.5 py-2.5 rounded-[10px] border border-[var(--border)] hover:border-[var(--accent-mid)] flex items-center gap-3 transition-colors"
                  data-testid={`setup-item-${item.key}`}
                >
                  <span
                    className={`w-[18px] h-[18px] rounded-[5px] flex items-center justify-center shrink-0 transition-colors ${
                      item.done
                        ? "bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border-[1.5px] border-[var(--checkbox-border)] bg-transparent"
                    }`}
                  >
                    {item.done && <Check size={12} strokeWidth={3} />}
                  </span>
                  <span className="text-[13.5px] font-medium text-[var(--text)]">
                    {item.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Bottom Row */}
      <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Campaigns Card */}
        <section className="lg:col-span-8 cp-card p-6">
          <div className="flex items-center justify-between mb-3.5">
            <h2 className="text-[17px] font-bold text-[var(--text)]">Campaigns</h2>
            {campaigns.length > 3 && (
              <button
                type="button"
                onClick={() => navigate("/app/campaigns")}
                className="text-[12.5px] font-medium text-[var(--accent)] hover:underline"
              >
                View all
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            {visibleCampaigns.length === 0 ? (
              <button
                type="button"
                onClick={() => navigate("/app/campaigns/new")}
                className="w-full text-left rounded-[12px] border border-[var(--border)] p-3 flex items-center gap-3.5 hover:border-[var(--accent-mid)] transition-colors"
                data-testid="sample-campaign-row"
              >
                <div
                  className="w-[44px] h-[44px] rounded-[10px] shrink-0"
                  style={{ background: "var(--accent-mid)" }}
                />
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[var(--text)] truncate">
                    Sample campaign
                  </p>
                  <p className="text-[12.5px] text-[var(--muted)] mt-0.5">Draft</p>
                </div>
              </button>
            ) : (
              visibleCampaigns.map((c) => {
                const statusLabel = STATUS_LABELS[c.status] || "Draft";
                const approved = isApprovedStatus(c.status);
                return (
                  <button
                    key={c.campaign_id}
                    type="button"
                    onClick={() => navigate(`/app/campaigns/${c.campaign_id}`)}
                    className="w-full text-left rounded-[12px] border border-[var(--border)] p-3 flex items-center gap-3.5 hover:border-[var(--accent-mid)] transition-colors"
                    data-testid={`dashboard-campaign-${c.campaign_id}`}
                  >
                    <div
                      className="w-[44px] h-[44px] rounded-[10px] shrink-0"
                      style={{ background: "var(--accent-mid)" }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-semibold text-[var(--text)] truncate">
                        {c.title}
                      </p>
                      <p
                        className="text-[12.5px] mt-0.5"
                        style={{ color: approved ? "var(--success)" : "var(--muted)" }}
                      >
                        {statusLabel}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Talk to us Card */}
        <section className="lg:col-span-4 cp-card p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-[17px] font-bold text-[var(--text)]">Talk to us</h2>
            <p className="text-[13.5px] text-[var(--muted)] mt-1.5 leading-relaxed">
              We can set up your first campaign with you.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate("/app/contact")}
            className="cp-btn-outline mt-5 self-start"
            data-testid="book-call-btn"
          >
            Book a call
          </button>
        </section>
      </div>
    </div>
  );
}

const AnalyticsMetric = ({ icon: Icon, label, value }) => (
  <div
    className="cp-card p-4"
    data-testid={`metric-${label.toLowerCase().replace(/\s/g, "-")}`}
  >
    <div
      className="w-8 h-8 rounded-[8px] flex items-center justify-center mb-3"
      style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
    >
      <Icon size={16} strokeWidth={2.2} />
    </div>
    <p className="text-[12px] text-[var(--muted)]">{label}</p>
    <p className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text)] mt-0.5">
      {value}
    </p>
  </div>
);
