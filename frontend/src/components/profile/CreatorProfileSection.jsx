import React from "react";
import { Share2, Pencil, Plus, Check, X } from "lucide-react";
import {
  fmt, fmtViews, PLATFORMS, normalizeSocialUrl, getStatusBadge, CampaignThumbnail
} from "./profileUtils";

export const CreatorProfileSection = ({
  data,
  t,
  isOwner,
  editing,
  setEditing,
  draft,
  setDraft,
  saveField,
  handleAvatarUpload,
  copyShare,
  navigate,
}) => {
  return (
    <>
      <section className={`${t.card} mb-8 sm:mb-10`} data-testid="hero">
        <div className="flex flex-col md:flex-row items-start gap-10 md:gap-14">
          <div className="relative flex-shrink-0">
            <img src={data.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${data.display_name || data.name}`}
              className="w-40 h-40 md:w-48 md:h-48 rounded-2xl object-cover border-2 border-[#2CFF05]"
              alt="" data-testid="profile-avatar" />
            {isOwner && (
              <label className="absolute -bottom-2 -right-2 w-10 h-10 rounded-full bg-[#2CFF05] text-black border-2 border-black flex items-center justify-center cursor-pointer hover:scale-110 transition-transform"
                data-testid="avatar-upload">
                <Pencil size={16} />
                <input type="file" accept="image/*" className="hidden"
                  onChange={e => handleAvatarUpload(e.target.files[0])} />
              </label>
            )}
          </div>

          <div className="flex-1 min-w-0 w-full">
            {editing.name ? (
              <div className="flex items-center gap-2">
                <input value={draft.display_name || ""}
                  onChange={e => setDraft({ ...draft, display_name: e.target.value })}
                  className={`${t.inputInline} font-display text-3xl md:text-5xl font-black outline-none flex-1`}
                  data-testid="name-input" />
                <button onClick={async () => { await saveField({ display_name: draft.display_name }); setEditing({ ...editing, name: false }); }}
                  className="text-[#2CFF05]"><Check /></button>
                <button onClick={() => setEditing({ ...editing, name: false })} className={t.textHint}><X /></button>
              </div>
            ) : (
              <div className="flex items-center gap-3 flex-wrap">
                <h1 className={`font-display text-3xl md:text-5xl font-black ${t.textPri} tracking-tight uppercase break-words`}
                  data-testid="display-name">{data.display_name || data.name}</h1>
                {isOwner && (
                  <button onClick={() => setEditing({ ...editing, name: true })} className={`${t.textHint} hover:text-[#2CFF05]`}
                    data-testid="edit-name-btn"><Pencil size={16} /></button>
                )}
              </div>
            )}

            <div className="mt-5 flex items-center gap-3 flex-wrap">
              <p className="font-mono text-sm text-[#BF00FF]" data-testid="username">@{data.username}</p>
              <span className="oc-chip" style={{ background: "#000", color: "#2CFF05", border: "1px solid #000" }}>
                {data.role || "—"}
              </span>
            </div>

            <div className="mt-4">
              {editing.bio ? (
                <div>
                  <textarea value={draft.bio || ""}
                    maxLength={160}
                    onChange={e => setDraft({ ...draft, bio: e.target.value })}
                    rows={2}
                    className={`${t.bioInput} resize-none`}
                    data-testid="bio-input" />
                  <div className="flex items-center justify-between mt-2">
                    <span className={`font-mono text-[10px] ${t.textHint}`}>{(draft.bio || "").length}/160</span>
                    <div className="flex gap-2">
                      <button onClick={() => setEditing({ ...editing, bio: false })} className={`font-mono text-xs ${t.textHint}`}>CANCEL</button>
                      <button onClick={async () => { await saveField({ bio: draft.bio }); setEditing({ ...editing, bio: false }); }}
                        className="font-mono text-xs text-[#2CFF05]">SAVE</button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2">
                  <p className={`text-base ${t.bodyText} max-w-2xl`} data-testid="bio-text">
                    {data.bio || (isOwner ? <span className={`italic ${t.textHint}`}>Add a bio…</span> : <span className="italic text-gray-400">No bio provided yet</span>)}
                  </p>
                  {isOwner && (
                    <button onClick={() => setEditing({ ...editing, bio: true })} className={`${t.textHint} hover:text-[#2CFF05] mt-1`}
                      data-testid="edit-bio-btn"><Pencil size={14} /></button>
                  )}
                </div>
              )}
            </div>

            {/* Creator Socials */}
            <div className="mt-4 flex items-center gap-4 text-gray-700">
              {PLATFORMS.map(({ key, Icon }) => {
                const rawUrl = (data.socials || {})[key];
                if (!rawUrl && !isOwner) return null;
                if (!rawUrl) return null;
                const href = normalizeSocialUrl(key, rawUrl);
                return (
                  <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="hover:text-[#BF00FF] transition-colors" title={key.toUpperCase()}>
                    <Icon size={20} />
                  </a>
                );
              })}
            </div>

            <div className="mt-6 flex items-center gap-3 flex-wrap">
              <button onClick={copyShare} className="oc-btn oc-btn-primary" data-testid="share-btn">
                <Share2 size={16} /> Share profile
              </button>
              {isOwner && (
                <span className={`font-mono text-[10px] tracking-[0.2em] ${t.textHint}`}>/talent/{data.username}</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Stats */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-5 mb-12" data-testid="creator-stats">
        <div className={t.card}>
          <p className={`font-mono text-[10px] tracking-[0.3em] ${t.textHint}`}>CAMPAIGNS CREATED</p>
          <p className={`font-display text-3xl md:text-4xl font-black mt-2 ${t.textPri}`}>{data.creator_stats?.campaigns_created || 0}</p>
        </div>
        <div className={t.card}>
          <p className={`font-mono text-[10px] tracking-[0.3em] ${t.textHint}`}>TOTAL BUDGET DISTRIBUTED</p>
          <p className={`font-display text-3xl md:text-4xl font-black mt-2 ${t.textPri}`}>₹{fmt(data.creator_stats?.total_budget_distributed || 0)}</p>
        </div>
        <div className={t.card}>
          <p className={`font-mono text-[10px] tracking-[0.3em] ${t.textHint}`}>TOTAL CLIPS RECEIVED</p>
          <p className={`font-display text-3xl md:text-4xl font-black mt-2 ${t.textPri}`}>{fmtViews(data.creator_stats?.total_clips_received || 0)}</p>
        </div>
        <div className={t.card}>
          <p className={`font-mono text-[10px] tracking-[0.3em] ${t.textHint}`}>ACTIVE CAMPAIGNS</p>
          <p className={`font-display text-3xl md:text-4xl font-black mt-2 ${t.textPri}`}>{data.creator_stats?.active_campaigns || 0}</p>
        </div>
      </section>

      {/* Campaigns */}
      <section className="mb-12" data-testid="creator-campaign-history">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className={`font-display text-2xl font-black ${t.textPri}`}>Campaigns</h2>
            <p className={`font-mono text-xs ${t.textHint} mt-1`}>Campaigns created and managed.</p>
          </div>
          {isOwner && (
            <button onClick={() => navigate("/app/campaigns/new")} className="oc-btn oc-btn-primary" data-testid="new-campaign-btn">
              <Plus size={16} /> New Campaign
            </button>
          )}
        </div>

        <div className={`${t.card} overflow-x-auto`}>
          {(data.campaign_history || []).length === 0 ? (
            <div className="text-center py-14">
              <p className={`font-mono text-xs tracking-[0.25em] ${t.textHint}`}>NO CAMPAIGNS CREATED YET</p>
              {isOwner && <p className={`text-sm ${t.bodyText} mt-2`}>Click "New Campaign" to create one.</p>}
            </div>
          ) : (
            <table className="w-full text-left border-collapse" data-testid="creator-campaigns-table">
              <thead>
                <tr className="border-b border-[#F0F0F0]/10 font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">
                  <th className="pb-4 font-bold text-left">CAMPAIGN</th>
                  <th className="pb-4 font-bold text-left">STATUS</th>
                  <th className="pb-4 font-bold text-right">TOTAL BUDGET</th>
                  <th className="pb-4 font-bold text-right">SPENT</th>
                  <th className="pb-4 font-bold text-right">SUBMITTED CLIPS</th>
                  <th className="pb-4 font-bold text-right">CREATED ON</th>
                </tr>
              </thead>
              <tbody>
                {(data.campaign_history || []).map(c => (
                  <tr key={c.campaign_id} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                    <td className="py-4 flex items-center gap-3">
                      <CampaignThumbnail url={c.thumbnail_url} title={c.title} />
                      <div>
                        <p className={`font-display font-black text-base ${t.textPri}`}>{c.title}</p>
                        <p className={`text-xs ${t.textHint} max-w-xs truncate`}>{c.description || "No description"}</p>
                      </div>
                    </td>
                    <td className="py-4">{getStatusBadge(c.status)}</td>
                    <td className={`py-4 text-right font-semibold ${t.textPri}`}>₹{fmt(c.bounty_pool)}</td>
                    <td className={`py-4 text-right font-semibold ${t.textPri}`}>₹{fmt(c.amount_distributed || 0)}</td>
                    <td className={`py-4 text-right ${t.textPri}`}>{c.submissions_count || 0}</td>
                    <td className={`py-4 text-right ${t.textPri}`}>
                      {c.created_at ? new Date(c.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </>
  );
};

export default CreatorProfileSection;
