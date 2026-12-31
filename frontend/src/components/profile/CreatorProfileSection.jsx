import React, { useEffect, useState } from "react";
import {
  Share2, Pencil, Plus, Check, X, Megaphone, IndianRupee, Film, Activity
} from "lucide-react";
import { ClapperBrandMark } from "@/components/CreatorLayout";
import { fmt, fmtViews, PLATFORMS, normalizeSocialUrl } from "./profileUtils";
import "@/styles/creator-theme.css";

const STATUS_META = {
  ACTIVE: { label: "Active", dot: "var(--success)", color: "var(--success)" },
  COMPLETED: { label: "Completed", dot: "var(--success)", color: "var(--success)" },
  AWAITING_FUNDING: { label: "Awaiting funding", dot: "var(--accent)", color: "var(--accent)" },
  PENDING_APPROVAL: { label: "Pending approval", dot: "var(--accent)", color: "var(--accent)" },
  PENDING_REVIEW: { label: "Under review", dot: "var(--accent)", color: "var(--accent)" },
  PAUSED: { label: "Paused", dot: "var(--border-hover)", color: "var(--muted)" },
  CANCELLED: { label: "Cancelled", dot: "var(--coral)", color: "var(--coral)" },
  REJECTED: { label: "Rejected", dot: "var(--coral)", color: "var(--coral)" },
  DRAFT: { label: "Draft", dot: "var(--border-hover)", color: "var(--muted)" },
};

const CreatorCampaignThumb = ({ url, title }) => {
  const [broken, setBroken] = useState(false);
  if (url && !broken) {
    return (
      <img
        src={url}
        alt={title || ""}
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className="w-11 h-11 rounded-[12px] object-cover border border-[var(--border)] shrink-0"
      />
    );
  }
  return (
    <div
      className="w-11 h-11 rounded-[12px] border border-[var(--border)] flex items-center justify-center shrink-0"
      style={{ background: "var(--elevated)", color: "var(--text)" }}
    >
      <ClapperBrandMark size={18} />
    </div>
  );
};

export const CreatorProfileSection = ({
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
  navigate,
}) => {
  const [avatarBroken, setAvatarBroken] = useState(false);

  useEffect(() => {
    setAvatarBroken(false);
  }, [data?.avatar_url]);

  const displayName = data.display_name || data.name || "Creator";
  const initial = String(displayName).trim().charAt(0).toUpperCase() || "C";
  const hasUsableAvatar =
    Boolean(data.avatar_url) &&
    !String(data.avatar_url).includes("api.dicebear.com") &&
    !avatarBroken;

  const content = (
    <div className="space-y-5">
      {/* 1. Profile Hero Card */}
      <section className="cp-card p-6" data-testid="hero">
        <div className="flex flex-col sm:flex-row items-start gap-6">
          {/* Avatar */}
          <div className="relative shrink-0 group">
            {hasUsableAvatar ? (
              <img
                src={data.avatar_url}
                alt={displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarBroken(true)}
                className="w-24 h-24 sm:w-28 sm:h-28 rounded-[20px] object-cover border border-[var(--border)]"
                data-testid="profile-avatar"
              />
            ) : (
              <div
                className="w-24 h-24 sm:w-28 sm:h-28 rounded-[20px] flex items-center justify-center text-[36px] font-bold select-none cp-heading"
                style={{
                  background: "var(--accent-soft)",
                  color: "var(--accent)",
                  border: "1px solid var(--accent-mid)",
                }}
                data-testid="profile-avatar"
              >
                {initial}
              </div>
            )}

            {isOwner && (
              <label
                className="absolute -bottom-2 -right-2 w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shadow-md transition-transform hover:scale-105"
                style={{
                  background: "var(--accent)",
                  color: "var(--on-accent)",
                  border: "2px solid var(--card)",
                }}
                title="Upload profile image"
                data-testid="avatar-upload"
              >
                <Pencil size={14} />
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleAvatarUpload(e.target.files?.[0])}
                />
              </label>
            )}
          </div>

          {/* Identity, Bio & Actions */}
          <div className="flex-1 min-w-0 w-full space-y-3">
            {editing.name ? (
              <div className="flex items-center gap-2 max-w-md">
                <input
                  value={draft.display_name || ""}
                  onChange={(e) => setDraft({ ...draft, display_name: e.target.value })}
                  className="cp-input !py-2 text-[16px] font-semibold"
                  placeholder="Your display name"
                  data-testid="name-input"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await saveField({ display_name: draft.display_name });
                    setEditing({ ...editing, name: false });
                  }}
                  className="cp-btn-primary !h-10 !px-3.5"
                  aria-label="Save name"
                >
                  <Check size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setEditing({ ...editing, name: false })}
                  className="cp-btn-ghost !h-10 !px-3.5"
                  aria-label="Cancel name edit"
                >
                  <X size={16} />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1
                  className="text-[24px] font-bold leading-[1.33] text-[var(--text)] break-words"
                  data-testid="display-name"
                >
                  {displayName}
                </h1>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => setEditing({ ...editing, name: true })}
                    className="p-1.5 rounded-[8px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover)] transition-colors"
                    aria-label="Edit display name"
                    data-testid="edit-name-btn"
                  >
                    <Pencil size={14} />
                  </button>
                )}
                <span
                  className="px-2.5 py-0.5 rounded-full text-[12px] font-medium"
                  style={{
                    background: "var(--accent-soft)",
                    color: "var(--accent)",
                    border: "1px solid var(--accent-mid)",
                  }}
                >
                  {data.role || "CREATOR"}
                </span>
              </div>
            )}

            <div className="flex items-center gap-2.5 flex-wrap">
              <p
                className="font-mono text-[13px]"
                style={{ color: "var(--accent)" }}
                data-testid="username"
              >
                @{data.username}
              </p>
              {isOwner && (
                <>
                  <span className="text-[var(--border)]">·</span>
                  <span className="font-mono text-[12px] text-[var(--muted)]">
                    /talent/{data.username}
                  </span>
                </>
              )}
            </div>

            {/* Bio */}
            <div>
              {editing.bio ? (
                <div className="max-w-xl space-y-2">
                  <textarea
                    value={draft.bio || ""}
                    maxLength={160}
                    onChange={(e) => setDraft({ ...draft, bio: e.target.value })}
                    rows={2}
                    placeholder="Tell editors about your brand, channel, and content style…"
                    className="cp-input resize-none"
                    data-testid="bio-input"
                  />
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-[var(--muted)] tabular-nums">
                      {(draft.bio || "").length}/160
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setEditing({ ...editing, bio: false })}
                        className="cp-btn-ghost !h-8 !px-3 !text-[13px]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await saveField({ bio: draft.bio });
                          setEditing({ ...editing, bio: false });
                        }}
                        className="cp-btn-primary !h-8 !px-3.5 !text-[13px]"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2 max-w-2xl">
                  <p className="text-[14px] text-[var(--muted)] leading-relaxed" data-testid="bio-text">
                    {data.bio || (
                      <span className="italic opacity-80">
                        {isOwner
                          ? "Add a short bio about your channel or brand…"
                          : "No bio provided yet."}
                      </span>
                    )}
                  </p>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => setEditing({ ...editing, bio: true })}
                      className="p-1 rounded-[8px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover)] transition-colors shrink-0"
                      aria-label="Edit bio"
                      data-testid="edit-bio-btn"
                    >
                      <Pencil size={13} />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Social Links & Share */}
            <div className="pt-1 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={copyShare}
                  className="cp-btn-ghost !h-9 !px-3.5 !text-[13px]"
                  data-testid="share-btn"
                >
                  <Share2 size={14} />
                  <span>Share profile</span>
                </button>

                {PLATFORMS.map(({ key, label, Icon }) => {
                  const rawUrl = (data.socials || {})[key];
                  if (rawUrl) {
                    const href = normalizeSocialUrl(key, rawUrl);
                    return (
                      <a
                        key={key}
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)] text-[13px] font-medium text-[var(--text)] hover:border-[var(--border-hover)] transition-colors"
                        title={label}
                      >
                        <Icon size={14} className="text-[var(--muted)]" />
                        <span>{label}</span>
                      </a>
                    );
                  }
                  if (!isOwner) return null;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        const val = window.prompt(`Enter your ${label} URL or @handle:`);
                        if (val !== null) {
                          saveField({ socials: { ...(data.socials || {}), [key]: val.trim() } });
                        }
                      }}
                      className="inline-flex items-center gap-1 h-9 px-2.5 rounded-[12px] border border-dashed border-[var(--border)] text-[12px] font-medium text-[var(--muted)] hover:text-[var(--text)] hover:border-[var(--border-hover)] transition-colors"
                    >
                      <Plus size={12} />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Creator KPI Grid */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4" data-testid="creator-stats">
        {[
          {
            label: "Campaigns created",
            value: fmt(data.creator_stats?.campaigns_created || 0),
            Icon: Megaphone,
          },
          {
            label: "Total budget distributed",
            value: `₹${fmt(data.creator_stats?.total_budget_distributed || 0)}`,
            Icon: IndianRupee,
          },
          {
            label: "Total clips received",
            value: fmtViews(data.creator_stats?.total_clips_received || 0),
            Icon: Film,
          },
          {
            label: "Active campaigns",
            value: fmt(data.creator_stats?.active_campaigns || 0),
            Icon: Activity,
          },
        ].map(({ label, value, Icon }) => (
          <div key={label} className="cp-card p-5">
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
        ))}
      </section>

      {/* 3. Campaigns History */}
      <section className="space-y-4" data-testid="creator-campaign-history">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)]">
              Campaigns
            </h2>
            <p className="text-[13px] text-[var(--muted)] mt-0.5">
              Campaigns created and managed.
            </p>
          </div>
          {isOwner && (
            <button
              type="button"
              onClick={() => navigate("/app/campaigns/new")}
              className="cp-btn-primary"
              data-testid="new-campaign-btn"
            >
              <Plus size={16} />
              <span>New Campaign</span>
            </button>
          )}
        </div>

        <div className="cp-card p-5 overflow-x-auto">
          {(data.campaign_history || []).length === 0 ? (
            <div className="text-center py-12">
              <div
                className="w-11 h-11 rounded-[12px] mx-auto flex items-center justify-center mb-3"
                style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
              >
                <Megaphone size={20} />
              </div>
              <p className="text-[16px] font-bold text-[var(--text)] cp-heading">
                No campaigns created yet
              </p>
              {isOwner && (
                <p className="text-[13px] text-[var(--muted)] mt-1">
                  Click &ldquo;New Campaign&rdquo; to launch your first drop.
                </p>
              )}
            </div>
          ) : (
            <table
              className="w-full text-left border-collapse tabular-nums"
              data-testid="creator-campaigns-table"
            >
              <thead>
                <tr className="border-b border-[var(--border)] text-[12px] font-medium text-[var(--muted)]">
                  <th className="pb-3 pr-4 font-medium text-left">Campaign</th>
                  <th className="pb-3 px-3 font-medium text-left">Status</th>
                  <th className="pb-3 px-3 font-medium text-right">Total budget</th>
                  <th className="pb-3 px-3 font-medium text-right">Distributed</th>
                  <th className="pb-3 px-3 font-medium text-right">Clips</th>
                  <th className="pb-3 pl-3 font-medium text-right">Created</th>
                </tr>
              </thead>
              <tbody>
                {(data.campaign_history || []).map((c) => {
                  const sKey = String(c.status || "DRAFT").toUpperCase();
                  const meta = STATUS_META[sKey] || {
                    label: sKey.replace(/_/g, " "),
                    dot: "var(--border-hover)",
                    color: "var(--muted)",
                  };
                  return (
                    <tr
                      key={c.campaign_id}
                      onClick={() => navigate(`/app/campaigns/${c.campaign_id}`)}
                      className="border-b border-[var(--border)] last:border-0 hover:bg-[var(--nav-hover)] transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 pr-4">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <CreatorCampaignThumb url={c.thumbnail_url} title={c.title} />
                          <div className="min-w-0">
                            <p className="text-[15px] font-bold text-[var(--text)] truncate max-w-[260px] cp-heading">
                              {c.title}
                            </p>
                            <p className="text-[12px] text-[var(--muted)] max-w-[260px] truncate mt-0.5">
                              {c.description || "No description"}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <span
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-medium border border-[var(--border)] bg-[var(--elevated)]"
                          style={{ color: meta.color }}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ background: meta.dot }}
                          />
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-right font-semibold text-[14px] text-[var(--text)] whitespace-nowrap">
                        ₹{fmt(c.bounty_pool)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-semibold text-[14px] text-[var(--text)] whitespace-nowrap">
                        ₹{fmt(c.amount_distributed || 0)}
                      </td>
                      <td className="py-3.5 px-3 text-right text-[14px] text-[var(--text)] whitespace-nowrap">
                        {c.submissions_count ?? c.clip_count ?? 0}
                      </td>
                      <td className="py-3.5 pl-3 text-right text-[13px] text-[var(--muted)] whitespace-nowrap">
                        {c.created_at
                          ? new Date(c.created_at).toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })
                          : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );

  if (wrapStandalone) {
    return <div className="creator-portal dark rounded-[24px] p-4 sm:p-6">{content}</div>;
  }

  return content;
};

export default CreatorProfileSection;
