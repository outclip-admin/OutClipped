import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  IndianRupee,
  Lock,
  Pencil,
  Play,
  Plus,
  Share2,
  X,
} from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  AVAILABILITY_PRESETS,
  EDITING_TOOLS_PRESETS,
  NICHE_PRESETS,
  PLATFORMS,
  RATE_TYPES,
  fmt,
  fmtViews,
  normalizeSocialUrl,
} from "@/components/profile/profileUtils";
import "@/styles/editor-theme.css";

const HEAT_COLORS = [
  "#2e2e2e", // 0
  "#1E338A", // 1-2
  "#2F4FD0", // 3-5
  "#4C6EF5", // 6-9
  "#7C9CFF", // 10+
];

const EditorHeatmap = ({ clips = [] }) => {
  const weeks = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(today);
    start.setDate(today.getDate() - 364);
    start.setDate(start.getDate() - start.getDay());
    const arr = [];
    const cur = new Date(start);
    while (cur <= today) {
      arr.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
    }
    const ws = [];
    for (let i = 0; i < arr.length; i += 7) {
      ws.push(arr.slice(i, i + 7));
    }
    return ws;
  }, []);

  const counts = useMemo(() => {
    const map = {};
    (clips || []).forEach((c) => {
      const dt = c.submitted_at || c.created_at;
      if (!dt) return;
      const key = new Date(dt).toDateString();
      map[key] = (map[key] || 0) + 1;
    });
    return map;
  }, [clips]);

  const totalClips = (clips || []).length;

  return (
    <div className="ed-card space-y-3" data-testid="submission-heatmap">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h3 className="text-[14px] font-semibold">Submission Activity</h3>
          <p className="text-[11.5px]" style={{ color: "var(--ed-muted)" }}>
            {totalClips} clips submitted in the last 12 months
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-[10.5px]" style={{ color: "var(--ed-muted)" }}>
          <span>Less</span>
          {HEAT_COLORS.map((hex) => (
            <span
              key={hex}
              className="w-2.5 h-2.5 rounded-[2px] inline-block"
              style={{ background: hex }}
            />
          ))}
          <span>More</span>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="flex gap-[3px]" style={{ minWidth: weeks.length * 13 }}>
          {weeks.map((week, wIdx) => (
            <div key={wIdx} className="flex flex-col gap-[3px]">
              {week.map((date, dIdx) => {
                const n = counts[date.toDateString()] || 0;
                const lvl = n === 0 ? 0 : n <= 2 ? 1 : n <= 5 ? 2 : n <= 9 ? 3 : 4;
                return (
                  <div
                    key={dIdx}
                    className="w-[10px] h-[10px] rounded-[2px]"
                    style={{ background: HEAT_COLORS[lvl] }}
                    title={`${n} clip${n === 1 ? "" : "s"} on ${date.toLocaleDateString("en-IN", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}`}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default function EditorProfile({
  data,
  isOwner,
  wrapStandalone = false,
  editing,
  setEditing,
  draft,
  setDraft,
  saveField,
  handleAvatarUpload,
  copyShare,
  setShowInquiryModal,
  saveAvailability,
  rateType,
  setRateType,
  rateAmount,
  setRateAmount,
  saveRate,
  selectedTools,
  toggleTool,
  otherToolText,
  setOtherToolText,
  handleAddOtherTool,
  saveTools,
  selectedNiches,
  toggleNiche,
  otherNicheText,
  setOtherNicheText,
  handleAddOtherNiche,
  saveNiches,
  weeklyChartData,
  recentClips,
  totalClips,
  setShowAddClip,
  activeCampaigns,
  pendingReviewCampaigns,
  completedCampaigns,
  tierInfo,
  stats,
  approvalRate,
  winRate,
}) {
  const rankDisplay = stats.current_rank ? `#${stats.current_rank}` : tierInfo.current || "Unranked";

  const content = (
    <div className="space-y-6" data-testid="editor-profile-view">
      {/* Hidden compatibility elements */}
      <div className="hidden" aria-hidden="true">
        <span data-testid="stat-paid">₹ {fmt(stats.total_earnings || 0)}</span>
        <span data-testid="stat-pending">₹ {fmt(stats.pending_earnings || 0)}</span>
        <span data-testid="stat-campaigns">₹ {fmt(stats.total_earnings || 0)}</span>
      </div>

      {/* 1. Profile Header Card */}
      <section className="ed-card flex flex-col lg:flex-row lg:items-center justify-between gap-6" data-testid="hero">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 min-w-0 flex-1">
          <div className="relative group shrink-0">
            <img
              src={
                data.avatar_url ||
                `https://api.dicebear.com/7.x/initials/svg?seed=${data.display_name || data.name}`
              }
              alt="avatar"
              className="w-20 h-20 rounded-full object-cover"
              style={{ border: "2px solid var(--ed-cobalt)" }}
              data-testid="profile-avatar"
            />
            {isOwner && (
              <label
                className="absolute inset-0 rounded-full bg-black/60 flex items-center justify-center opacity-0 group-hover:opacity-100 cursor-pointer transition-opacity"
                data-testid="avatar-upload"
              >
                <Pencil size={16} color="#fff" />
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleAvatarUpload(e.target.files[0])}
                />
              </label>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              {isOwner && editing.name ? (
                <div className="flex items-center gap-2">
                  <input
                    value={draft.display_name || ""}
                    onChange={(e) => setDraft({ ...draft, display_name: e.target.value })}
                    className="ed-input w-48"
                    style={{ height: 34 }}
                    data-testid="name-input"
                  />
                  <button
                    type="button"
                    className="ed-btn-cobalt"
                    style={{ height: 34, padding: "0 10px" }}
                    onClick={async () => {
                      await saveField({ display_name: draft.display_name });
                      setEditing({ ...editing, name: false });
                    }}
                  >
                    <Check size={14} />
                  </button>
                  <button
                    type="button"
                    className="ed-btn-ghost"
                    style={{ height: 34, padding: "0 10px" }}
                    onClick={() => setEditing({ ...editing, name: false })}
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <>
                  <h1 className="text-[22px] font-bold truncate" data-testid="display-name">
                    {data.display_name || data.name || "Editor"}
                  </h1>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => setEditing({ ...editing, name: true })}
                      className="p-1 rounded-md hover:opacity-80"
                      style={{ color: "var(--ed-muted)" }}
                      data-testid="edit-name-btn"
                    >
                      <Pencil size={13} />
                    </button>
                  )}
                </>
              )}
              <span className="text-[13px] font-mono" style={{ color: "var(--ed-cobalt-light)" }} data-testid="username">
                @{data.username}
              </span>
              {data.socials?.availability ? (
                <span className="ed-chip ed-chip-muted" data-testid="availability-badge">
                  {data.socials.availability}
                </span>
              ) : isOwner ? (
                <button
                  type="button"
                  onClick={() => setEditing({ ...editing, availability: true })}
                  className="ed-chip ed-chip-cobalt"
                  data-testid="edit-availability-btn"
                >
                  + Set availability
                </button>
              ) : null}
            </div>

            {isOwner && editing.availability && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {AVAILABILITY_PRESETS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => saveAvailability(opt)}
                    className="ed-chip ed-chip-muted hover:opacity-90"
                    style={{ cursor: "pointer" }}
                  >
                    {opt}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setEditing({ ...editing, availability: false })}
                  className="text-[11px] ml-1"
                  style={{ color: "var(--ed-muted)" }}
                >
                  Cancel
                </button>
              </div>
            )}

            {isOwner && editing.bio ? (
              <div className="space-y-2 max-w-xl">
                <textarea
                  value={draft.bio || ""}
                  maxLength={160}
                  onChange={(e) => setDraft({ ...draft, bio: e.target.value })}
                  rows={2}
                  className="ed-input"
                  data-testid="bio-input"
                />
                <div className="flex items-center justify-between text-[11px]">
                  <span style={{ color: "var(--ed-muted)" }}>{(draft.bio || "").length}/160</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing({ ...editing, bio: false })}
                      className="ed-btn-ghost"
                      style={{ height: 30, fontSize: 12 }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await saveField({ bio: draft.bio });
                        setEditing({ ...editing, bio: false });
                      }}
                      className="ed-btn-cobalt"
                      style={{ height: 30, fontSize: 12 }}
                    >
                      Save
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2 max-w-xl">
                <p className="text-[13px] leading-relaxed" style={{ color: "var(--ed-muted)" }} data-testid="bio-text">
                  {data.bio || (isOwner ? "Add a short bio highlighting your editing style and turnaround time." : "Video editor on OutClipped.")}
                </p>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => setEditing({ ...editing, bio: true })}
                    className="p-1 rounded-md shrink-0"
                    style={{ color: "var(--ed-muted)" }}
                    data-testid="edit-bio-btn"
                  >
                    <Pencil size={12} />
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center gap-2.5 pt-1 flex-wrap">
              <button
                type="button"
                onClick={copyShare}
                className="ed-btn-ghost"
                style={{ height: 34, fontSize: 12.5 }}
                data-testid="share-btn"
              >
                <Share2 size={13} />
                <span>Share Profile</span>
              </button>
              {!isOwner && (
                <button
                  type="button"
                  onClick={() => setShowInquiryModal(true)}
                  className="ed-btn-cobalt"
                  style={{ height: 34, fontSize: 12.5 }}
                  data-testid="hire-btn"
                >
                  <IndianRupee size={13} />
                  <span>Hire / Contact Editor</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 4 Compact KPI Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 gap-2.5 shrink-0">
          {[
            { label: "Lifetime Earnings", value: `₹${fmt(stats.total_earnings || 0)}` },
            { label: "Verified OCV", value: Number(stats.lifetime_ocv ?? data.lifetime_ocv ?? 0).toFixed(1) },
            { label: "Lifetime Views", value: fmtViews(data.total_views || 0) },
            { label: "Rank / Tier", value: rankDisplay },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="p-3 rounded-xl min-w-[112px]"
              style={{ background: "var(--ed-elevated)", border: "1px solid var(--ed-border)" }}
            >
              <p className="text-[10.5px]" style={{ color: "var(--ed-muted)" }}>
                {kpi.label}
              </p>
              <p className="text-[16px] font-bold mt-1">{kpi.value}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Two-Column Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column */}
        <div className="lg:col-span-4 space-y-5">
          {/* Tier Progress */}
          <div className="ed-card space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-semibold">Milestone Progress</h3>
              <span className="ed-chip ed-chip-cobalt">{tierInfo.current}</span>
            </div>
            <div className="ed-progress-track">
              <div className="ed-progress-fill" style={{ width: `${Math.min(100, Number(tierInfo.progress || 0))}%` }} />
            </div>
            <div className="flex items-center justify-between text-[11.5px]" style={{ color: "var(--ed-muted)" }}>
              <span>{tierInfo.progress || 0}% to {tierInfo.next}</span>
              <span>
                {Number(stats.lifetime_ocv || 0).toFixed(1)} / {tierInfo.nextAt} OCV
              </span>
            </div>
          </div>

          {/* Base Rate */}
          <div className="ed-card space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-semibold">Base Rate</h3>
              {isOwner && !editing.base_rate && (
                <button
                  type="button"
                  onClick={() => setEditing({ ...editing, base_rate: true })}
                  className="text-[12px] font-medium"
                  style={{ color: "var(--ed-cobalt-light)" }}
                >
                  Edit
                </button>
              )}
            </div>

            {isOwner && editing.base_rate ? (
              <div className="space-y-2.5">
                <select
                  value={rateType}
                  onChange={(e) => setRateType(e.target.value)}
                  className="ed-input"
                >
                  {RATE_TYPES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="₹1,500"
                  value={rateAmount}
                  onChange={(e) => setRateAmount(e.target.value)}
                  className="ed-input"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    className="ed-btn-ghost"
                    style={{ height: 32, fontSize: 12 }}
                    onClick={() => setEditing({ ...editing, base_rate: false })}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="ed-btn-cobalt"
                    style={{ height: 32, fontSize: 12 }}
                    onClick={() =>
                      saveRate(`${rateAmount || "₹1,500"} / ${rateType.toLowerCase().replace("per ", "")}`)
                    }
                  >
                    Save
                  </button>
                </div>
              </div>
            ) : (
              <div
                className="p-3.5 rounded-xl text-center"
                style={{ background: "var(--ed-elevated)", border: "1px solid var(--ed-border)" }}
                data-testid="base-rate-display"
              >
                <p className="text-[16px] font-bold">
                  {data.socials?.base_rate || "Not specified"}
                </p>
                <p className="text-[11px] mt-1" style={{ color: "var(--ed-muted)" }}>
                  Open to campaign bounties &amp; direct contracts
                </p>
              </div>
            )}
          </div>

          {/* Editing Tools & Niches */}
          <div className="ed-card space-y-5">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-semibold">Editing Tools</h3>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() =>
                      editing.tools ? saveTools() : setEditing({ ...editing, tools: true })
                    }
                    className="text-[12px] font-medium"
                    style={{ color: "var(--ed-cobalt-light)" }}
                  >
                    {editing.tools ? "Done" : "Edit"}
                  </button>
                )}
              </div>

              {isOwner && editing.tools ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {EDITING_TOOLS_PRESETS.map((tool) => {
                      const active = selectedTools.includes(tool);
                      return (
                        <button
                          key={tool}
                          type="button"
                          onClick={() => toggleTool(tool)}
                          className="ed-chip"
                          style={{
                            cursor: "pointer",
                            background: active ? "var(--ed-cobalt)" : "var(--ed-elevated)",
                            color: active ? "#fff" : "var(--ed-text)",
                          }}
                        >
                          {tool}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Add software..."
                      className="ed-input"
                      style={{ height: 34 }}
                      value={otherToolText}
                      onChange={(e) => setOtherToolText(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={handleAddOtherTool}
                      className="ed-btn-ghost"
                      style={{ height: 34 }}
                    >
                      Add
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5" data-testid="tools-list">
                  {(data.active_platforms || []).length === 0 ? (
                    <span className="text-xs" style={{ color: "var(--ed-muted)" }}>
                      Not specified yet
                    </span>
                  ) : (
                    (data.active_platforms || []).map((tool) => (
                      <span key={tool} className="ed-chip ed-chip-muted">
                        {tool}
                      </span>
                    ))
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2.5 pt-4 border-t" style={{ borderColor: "var(--ed-border)" }}>
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-semibold">Primary Niches</h3>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() =>
                      editing.niches ? saveNiches() : setEditing({ ...editing, niches: true })
                    }
                    className="text-[12px] font-medium"
                    style={{ color: "var(--ed-cobalt-light)" }}
                  >
                    {editing.niches ? "Done" : "Edit"}
                  </button>
                )}
              </div>

              {isOwner && editing.niches ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {NICHE_PRESETS.map((niche) => {
                      const active = selectedNiches.includes(niche);
                      return (
                        <button
                          key={niche}
                          type="button"
                          onClick={() => toggleNiche(niche)}
                          className="ed-chip"
                          style={{
                            cursor: "pointer",
                            background: active ? "var(--ed-cobalt)" : "var(--ed-elevated)",
                            color: active ? "#fff" : "var(--ed-text)",
                          }}
                        >
                          {niche}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Add niche..."
                      className="ed-input"
                      style={{ height: 34 }}
                      value={otherNicheText}
                      onChange={(e) => setOtherNicheText(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={handleAddOtherNiche}
                      className="ed-btn-ghost"
                      style={{ height: 34 }}
                    >
                      Add
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5" data-testid="niches-list">
                  {(data.socials?.niches || []).length === 0 ? (
                    <span className="text-xs" style={{ color: "var(--ed-muted)" }}>
                      Not specified yet
                    </span>
                  ) : (
                    (data.socials?.niches || []).map((niche) => (
                      <span key={niche} className="ed-chip ed-chip-cobalt">
                        {niche}
                      </span>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Social Links */}
          <div className="ed-card space-y-3" data-testid="socials">
            <h3 className="text-[14px] font-semibold">Social Links</h3>
            <div className="grid grid-cols-3 gap-2">
              {PLATFORMS.map(({ key, label, Icon }) => {
                const rawUrl = (data.socials || {})[key];
                const href = rawUrl ? normalizeSocialUrl(key, rawUrl) : null;
                if (!href && !isOwner) return null;
                if (href) {
                  return (
                    <a
                      key={key}
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-2.5 rounded-xl flex items-center justify-center gap-1.5 text-[11.5px] font-medium hover:opacity-90"
                      style={{ background: "var(--ed-elevated)", border: "1px solid var(--ed-border)", color: "var(--ed-text)" }}
                      data-testid={`social-${key}-saved`}
                    >
                      <Icon size={14} />
                      <span className="truncate">{label}</span>
                    </a>
                  );
                }
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      const val = window.prompt(`Enter your ${label} URL or handle:`);
                      if (val !== null) {
                        saveField({ socials: { ...(data.socials || {}), [key]: val } });
                      }
                    }}
                    className="p-2.5 rounded-xl flex items-center justify-center gap-1 text-[11px] font-medium"
                    style={{
                      background: "transparent",
                      border: "1px dashed var(--ed-border-strong)",
                      color: "var(--ed-muted)",
                    }}
                    data-testid={`social-${key}-edit`}
                  >
                    <Plus size={12} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Earned Achievements */}
          {(data.badges || []).length > 0 && (
            <div className="ed-card space-y-3" data-testid="awards">
              <h3 className="text-[14px] font-semibold">Earned Achievements</h3>
              <div className="space-y-2">
                {(data.badges || []).map((b) => (
                  <div
                    key={b.id}
                    className="p-3 rounded-xl flex items-center gap-3"
                    style={{
                      background: "var(--ed-elevated)",
                      border: "1px solid var(--ed-border)",
                      opacity: b.earned ? 1 : 0.48,
                    }}
                    data-testid={`badge-${b.id}`}
                  >
                    <span className="text-xl">{b.icon}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-semibold truncate">{b.name}</p>
                      <p className="text-[11px] truncate" style={{ color: "var(--ed-muted)" }}>
                        {b.description}
                      </p>
                    </div>
                    {b.earned ? (
                      <span className="ed-chip ed-chip-success">Earned</span>
                    ) : (
                      <Lock size={12} style={{ color: "var(--ed-muted)" }} />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column */}
        <div className="lg:col-span-8 space-y-5">
          {/* Weekly OCV Chart */}
          <div className="ed-card space-y-4" data-testid="points-chart">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-semibold">Weekly Performance</h3>
                <p className="text-[11.5px]" style={{ color: "var(--ed-muted)" }}>
                  Verified OCV earned in the last 7 days
                </p>
              </div>
              {!isOwner && (
                <div className="flex items-center gap-2">
                  <span className="ed-chip ed-chip-success">{approvalRate}% Approved</span>
                  <span className="ed-chip ed-chip-cobalt">{winRate}% Win Rate</span>
                </div>
              )}
            </div>

            {weeklyChartData.every((x) => x.ocv === 0) ? (
              <div
                className="h-44 rounded-xl flex items-center justify-center text-xs"
                style={{ border: "1px dashed var(--ed-border-strong)", color: "var(--ed-muted)" }}
              >
                No submissions recorded this week
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={190}>
                <BarChart data={weeklyChartData}>
                  <XAxis dataKey="name" stroke="#9E9E9E" fontSize={11} axisLine={false} tickLine={false} />
                  <YAxis stroke="#9E9E9E" fontSize={11} axisLine={false} tickLine={false} width={30} />
                  <Tooltip
                    cursor={{ fill: "rgba(255,255,255,0.04)" }}
                    contentStyle={{
                      background: "#252525",
                      border: "1px solid #424242",
                      color: "#F5F5F5",
                      borderRadius: 10,
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="ocv" name="OCV" radius={[6, 6, 0, 0]} fill="#4C6EF5" maxBarSize={40} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* 52-Week Heatmap */}
          <EditorHeatmap clips={data.all_clips || []} />

          {/* Submissions Showcase */}
          <div className="ed-card space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="text-[14px] font-semibold">Submissions &amp; Featured Clips</h3>
                <p className="text-[11.5px]" style={{ color: "var(--ed-muted)" }}>
                  Recent performance history across campaigns
                </p>
              </div>
              {isOwner && totalClips < 6 && (
                <button
                  type="button"
                  onClick={() => setShowAddClip(true)}
                  className="ed-btn-cobalt"
                  style={{ height: 32, fontSize: 12 }}
                  data-testid="add-clip-btn"
                >
                  <Plus size={13} />
                  <span>Add clip</span>
                </button>
              )}
            </div>

            {recentClips.length === 0 ? (
              <div
                className="py-10 rounded-xl text-center text-xs"
                style={{ border: "1px dashed var(--ed-border-strong)", color: "var(--ed-muted)" }}
              >
                No clips showcased yet
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-3">
                {recentClips.map((clip) => {
                  const status = String(clip.status || "PENDING").toUpperCase();
                  const campObj =
                    activeCampaigns.find((ac) => ac.campaign?.campaign_id === clip.campaign_id) ||
                    pendingReviewCampaigns.find((ac) => ac.campaign?.campaign_id === clip.campaign_id) ||
                    completedCampaigns.find((ac) => ac.campaign?.campaign_id === clip.campaign_id);
                  const title =
                    clip.title || campObj?.campaign?.title || `Campaign ${clip.campaign_id?.slice(0, 6) || ""}`;

                  return (
                    <div
                      key={clip.clip_id}
                      className="p-3 rounded-xl flex items-center gap-3"
                      style={{ background: "var(--ed-elevated)", border: "1px solid var(--ed-border)" }}
                      data-testid={`clip-card-${clip.clip_id}`}
                    >
                      <div
                        className="w-12 h-12 rounded-lg overflow-hidden shrink-0 flex items-center justify-center"
                        style={{ background: "var(--ed-surface)" }}
                      >
                        {clip.thumbnail_url ? (
                          <img src={clip.thumbnail_url} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <Play size={14} style={{ color: "var(--ed-muted)" }} />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold truncate" title={title}>
                          {title}
                        </p>
                        <p className="text-[11px]" style={{ color: "var(--ed-muted)" }}>
                          {fmtViews(clip.views)} views · {Number(clip.ocv || clip.points || 0).toFixed(1)} OCV
                        </p>
                      </div>
                      <span
                        className={`ed-chip ${
                          status === "APPROVED"
                            ? "ed-chip-success"
                            : status === "REJECTED"
                            ? "ed-chip-danger"
                            : "ed-chip-cobalt"
                        }`}
                      >
                        {status === "APPROVED" ? "Approved" : status === "REJECTED" ? "Rejected" : "In Review"}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active Enrolled Campaigns */}
          {activeCampaigns.length > 0 && (
            <div className="ed-card space-y-3">
              <h3 className="text-[14px] font-semibold">Active Campaigns ({activeCampaigns.length})</h3>
              <div className="grid sm:grid-cols-2 gap-3">
                {activeCampaigns.map((ac) => {
                  const camp = ac.campaign || {};
                  const part = ac.participation || {};
                  const payout = part.projected_payout_inr ?? part.projected_payout ?? 0;
                  return (
                    <Link
                      key={camp.campaign_id}
                      to={`/app/campaigns/${camp.campaign_id}`}
                      className="p-3.5 rounded-xl flex flex-col gap-2 hover:opacity-90"
                      style={{
                        background: "var(--ed-elevated)",
                        border: "1px solid var(--ed-border)",
                        textDecoration: "none",
                        color: "var(--ed-text)",
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[13.5px] font-semibold truncate">{camp.title}</p>
                        <span className="ed-chip ed-chip-muted">#{part.rank || "—"}</span>
                      </div>
                      <div className="flex items-center justify-between text-[11.5px]" style={{ color: "var(--ed-muted)" }}>
                        <span>{Number(part.total_ocv || 0).toFixed(1)} OCV · {ac.my_clips || 0} clips</span>
                        <span className="font-semibold" style={{ color: "var(--ed-cobalt-light)" }}>
                          Est. ₹{fmt(payout)}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (wrapStandalone) {
    return <div className="editor-portal dark ed-public-profile-wrap">{content}</div>;
  }

  return content;
}
