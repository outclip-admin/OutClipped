import React from "react";
import { Share2, Pencil, Plus, Check, X, DollarSign } from "lucide-react";
import {
  PLATFORMS, AVAILABILITY_PRESETS, RATE_TYPES, EDITING_TOOLS_PRESETS, NICHE_PRESETS, normalizeSocialUrl
} from "./profileUtils";

export const EditorSidebarColumn = ({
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
}) => {
  return (
    <div className="lg:col-span-4 space-y-6">
      {/* Profile Hero Card */}
      <div className={`${t.card} relative overflow-hidden flex flex-col items-center text-center`} data-testid="hero">
        <div className="relative group">
          <img
            src={data.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${data.display_name || data.name}`}
            className="w-28 h-28 rounded-full object-cover border-4 border-[#2CFF05]/40 shadow-md group-hover:border-[#2CFF05] transition-all"
            alt="avatar"
            data-testid="profile-avatar"
          />
          {isOwner && (
            <label className="absolute inset-0 bg-black/60 rounded-full flex items-center justify-center cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
              data-testid="avatar-upload">
              <Pencil size={18} className="text-[#2CFF05]" />
              <input type="file" accept="image/*" className="hidden"
                onChange={e => handleAvatarUpload(e.target.files[0])} />
            </label>
          )}
        </div>

        <div className="mt-4 w-full">
          {isOwner && editing.name ? (
            <div className="flex items-center gap-1 justify-center">
              <input value={draft.display_name || ""}
                onChange={e => setDraft({ ...draft, display_name: e.target.value })}
                className={`${t.inputInline} font-display text-lg font-black outline-none w-36 text-center`}
                data-testid="name-input" />
              <button onClick={async () => { await saveField({ display_name: draft.display_name }); setEditing({ ...editing, name: false }); }}
                className="text-[#2CFF05]"><Check size={16} /></button>
              <button onClick={() => setEditing({ ...editing, name: false })} className={t.textHint}><X size={16} /></button>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-1.5 w-full min-w-0">
              <h2 className={`font-display text-xl font-black truncate max-w-full ${t.textPri}`} data-testid="display-name" title={data.display_name || data.name}>
                {data.display_name || data.name}
              </h2>
              {isOwner && (
                <button onClick={() => setEditing({ ...editing, name: true })} className={`${t.textHint} hover:text-[#2CFF05] shrink-0`}
                  data-testid="edit-name-btn"><Pencil size={12} /></button>
              )}
            </div>
          )}
          <p className="font-mono text-xs text-[#BF00FF] font-bold truncate max-w-full" data-testid="username" title={`@${data.username}`}>@{data.username}</p>
        </div>

        {/* Availability Badge & Toggle */}
        <div className="mt-3 w-full">
          {isOwner && editing.availability ? (
            <div className="flex flex-col gap-1.5 bg-gray-50 p-2.5 rounded-xl border border-black/10">
              <p className="font-mono text-[9px] text-gray-500 uppercase">Select Status</p>
              <div className="flex flex-col gap-1">
                {AVAILABILITY_PRESETS.map(opt => (
                  <button
                    key={opt}
                    onClick={() => saveAvailability(opt)}
                    className="text-left text-xs font-mono py-1 px-2 hover:bg-[#2CFF05]/20 rounded transition-colors"
                  >
                    {opt}
                  </button>
                ))}
              </div>
              <button onClick={() => setEditing({ ...editing, availability: false })} className="text-[10px] font-mono text-gray-400 mt-1">CANCEL</button>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-1.5">
              <span className="px-3.5 py-1 rounded-full text-[10px] font-bold bg-[#2CFF05]/15 text-emerald-700 border border-[#2CFF05]/30 shadow-sm shrink-0" data-testid="availability-badge">
                {data.socials?.availability || (isOwner ? "🟢 Available for Gigs" : <span className="text-gray-500 font-mono italic font-normal">Availability not specified</span>)}
              </span>
              {isOwner && (
                <button onClick={() => setEditing({ ...editing, availability: true })} className="text-gray-400 hover:text-black shrink-0" data-testid="edit-availability-btn">
                  <Pencil size={11} />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Bio Section */}
        <div className="mt-4 w-full">
          {isOwner && editing.bio ? (
            <div className="text-left">
              <textarea value={draft.bio || ""}
                maxLength={160}
                onChange={e => setDraft({ ...draft, bio: e.target.value })}
                rows={2}
                className={`${t.bioInput} text-sm`}
                data-testid="bio-input" />
              <div className="flex items-center justify-between mt-1">
                <span className="font-mono text-[9px] text-gray-500">{(draft.bio || "").length}/160</span>
                <div className="flex gap-1.5">
                  <button onClick={() => setEditing({ ...editing, bio: false })} className="font-mono text-[10px] text-gray-400">CANCEL</button>
                  <button onClick={async () => { await saveField({ bio: draft.bio }); setEditing({ ...editing, bio: false }); }}
                    className="font-mono text-[10px] font-bold text-emerald-600">SAVE</button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-start justify-center gap-1 px-2">
              <p className={`text-xs ${t.bodyText} line-clamp-3 break-words break-all [overflow-wrap:anywhere]`} data-testid="bio-text">
                {data.bio || (isOwner ? <span className="italic text-gray-400">Add a bio…</span> : <span className="font-mono text-xs text-gray-400 italic">No bio provided yet</span>)}
              </p>
              {isOwner && (
                <button onClick={() => setEditing({ ...editing, bio: true })} className="text-gray-400 hover:text-[#2CFF05] mt-0.5 shrink-0"
                  data-testid="edit-bio-btn"><Pencil size={10} /></button>
              )}
            </div>
          )}
        </div>

        {/* Social Badges Grid */}
        <div className="mt-5 grid grid-cols-4 gap-2 w-full pt-4 border-t border-black/10" data-testid="socials">
          {PLATFORMS.map(({ key, Icon }) => {
            const rawUrl = (data.socials || {})[key];
            const href = rawUrl ? normalizeSocialUrl(key, rawUrl) : null;
            if (!href && !isOwner) return null;

            return (
              <div key={key} className="flex flex-col items-center">
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer"
                    className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-700 hover:text-emerald-600 hover:bg-[#2CFF05]/20 border border-black/10 transition-colors"
                    title={key.toUpperCase()}
                    data-testid={`social-${key}-saved`}>
                    <Icon size={16} />
                  </a>
                ) : (
                  isOwner && (
                    <button onClick={() => {
                      const val = prompt(`Enter your ${key} profile URL or handle:`);
                      if (val !== null) {
                        const next = { ...(data.socials || {}), [key]: val };
                        saveField({ socials: next });
                      }
                    }}
                      className="w-9 h-9 rounded-full bg-gray-50 border border-dashed border-gray-300 flex items-center justify-center text-gray-400 hover:text-black hover:border-black"
                      title={`Add ${key}`}
                      data-testid={`social-${key}-edit`}>
                      <Plus size={14} />
                    </button>
                  )
                )}
              </div>
            );
          })}
        </div>

        {/* Share Link & Hire Direct Inquiry Action Buttons */}
        <div className="mt-4 flex flex-col gap-2 w-full">
          <button onClick={copyShare} className="w-full py-2 bg-black text-white rounded-xl font-mono text-xs font-bold hover:scale-[1.02] transition-transform flex items-center justify-center gap-1.5 shadow-sm" data-testid="share-btn">
            <Share2 size={13} /> Share Profile
          </button>

          {!isOwner && (
            <button
              onClick={() => setShowInquiryModal(true)}
              className="w-full py-2.5 bg-[#2CFF05] text-black rounded-xl font-mono text-xs font-bold hover:scale-[1.02] transition-transform flex items-center justify-center gap-1.5 border border-black shadow-sm"
              data-testid="hire-btn"
            >
              <DollarSign size={14} /> Hire / Contact Me
            </button>
          )}
        </div>
      </div>

      {/* Base Rate / Pricing Card */}
      <div className={t.card}>
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-mono text-[10px] text-gray-500 uppercase tracking-widest">Base Rate & Pricing</h3>
          {isOwner && !editing.base_rate && (
            <button onClick={() => setEditing({ ...editing, base_rate: true })} className="text-[10px] font-mono text-purple-600 hover:underline">
              Edit
            </button>
          )}
        </div>

        {isOwner && editing.base_rate ? (
          <div className="space-y-3 bg-gray-50 p-3 rounded-2xl border border-black/10">
            <div>
              <label className="block font-mono text-[9px] text-gray-500 uppercase mb-1">Rate Type</label>
              <select value={rateType} onChange={e => setRateType(e.target.value)} className="w-full p-2 border-2 border-black rounded-lg text-xs font-mono bg-white">
                {RATE_TYPES.map(r => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-mono text-[9px] text-gray-500 uppercase mb-1">Amount (e.g. ₹1,500)</label>
              <input
                type="text"
                placeholder="₹1,500"
                value={rateAmount}
                onChange={e => setRateAmount(e.target.value)}
                className="w-full p-2 border-2 border-black rounded-lg text-xs font-mono bg-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setEditing({ ...editing, base_rate: false })} className="text-[10px] font-mono text-gray-500">CANCEL</button>
              <button onClick={() => saveRate(`${rateAmount || "₹1,500"} / ${rateType.toLowerCase().replace("per ", "")}`)} className="px-3 py-1 bg-[#2CFF05] text-black border border-black rounded-lg font-mono text-[10px] font-bold">SAVE</button>
            </div>
          </div>
        ) : (
          <div className="bg-gray-50 rounded-2xl p-4 border border-black/10 text-center shadow-inner" data-testid="base-rate-display">
            {data.socials?.base_rate ? (
              <p className="font-display font-black text-xl text-black">{data.socials.base_rate}</p>
            ) : (
              <p className="font-mono text-xs text-gray-400 italic">Not specified yet</p>
            )}
            <p className="font-mono text-[9px] text-gray-500 mt-1 uppercase tracking-widest">
              Open to Bounty & Direct Contracts
            </p>
          </div>
        )}
      </div>

      {/* Editing Tools & Niches Card */}
      <div className={`${t.card} space-y-5`}>
        {/* Editing Software / Tools */}
        <div className="space-y-2 border-b border-black/10 pb-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-gray-600 font-bold uppercase tracking-wider">Editing Tools</span>
            {isOwner && (
              editing.tools ? (
                <button onClick={saveTools} className="text-[10px] font-mono font-bold text-emerald-600 hover:underline">Done</button>
              ) : (
                <button onClick={() => setEditing({ ...editing, tools: true })} className="text-[10px] font-mono text-purple-600 hover:underline">Edit</button>
              )
            )}
          </div>

          {isOwner && editing.tools ? (
            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap gap-1.5">
                {EDITING_TOOLS_PRESETS.map(tool => {
                  const active = selectedTools.includes(tool);
                  return (
                    <button
                      key={tool}
                      onClick={() => toggleTool(tool)}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-mono transition-colors border ${active
                        ? "bg-purple-600 border-purple-600 text-white"
                        : "bg-gray-100 border-black/10 text-gray-600 hover:bg-gray-200"
                        }`}
                    >
                      {tool}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2 border-t border-black/10 pt-2">
                <p className="text-[10px] font-mono text-gray-500 uppercase">Other Tools</p>
                <div className="flex flex-wrap gap-1.5">
                  {selectedTools.filter(tl => !EDITING_TOOLS_PRESETS.includes(tl)).map(tool => (
                    <span key={tool} className="px-2.5 py-1 rounded-full text-[10px] font-mono bg-purple-600 text-white flex items-center gap-1">
                      {tool}
                      <button type="button" onClick={() => toggleTool(tool)} className="hover:text-red-200 ml-1 font-bold">×</button>
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-1.5 mt-2">
                  <input
                    type="text"
                    placeholder="Add software..."
                    className="px-2.5 py-1 text-[10px] font-mono border border-black/20 bg-white rounded-full flex-1 outline-none text-black"
                    value={otherToolText}
                    onChange={(e) => setOtherToolText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddOtherTool(); } }}
                  />
                  <button type="button" onClick={handleAddOtherTool} className="px-2.5 py-1 bg-purple-600 text-white text-[10px] font-mono rounded-full font-bold">
                    Add
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5" data-testid="tools-list">
              {(data.active_platforms || []).length === 0 ? (
                <span className="font-mono text-xs text-gray-400 italic">Not specified yet</span>
              ) : (
                (data.active_platforms || []).map(tool => (
                  <span key={tool} className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-gray-100 border border-black/10 text-black font-semibold">
                    {tool}
                  </span>
                ))
              )}
            </div>
          )}
        </div>

        {/* Primary Niches / Styles */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-gray-600 font-bold uppercase tracking-wider">Primary Niches & Styles</span>
            {isOwner && (
              editing.niches ? (
                <button onClick={saveNiches} className="text-[10px] font-mono font-bold text-emerald-600 hover:underline">Done</button>
              ) : (
                <button onClick={() => setEditing({ ...editing, niches: true })} className="text-[10px] font-mono text-purple-600 hover:underline">Edit</button>
              )
            )}
          </div>

          {isOwner && editing.niches ? (
            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap gap-1.5">
                {NICHE_PRESETS.map(niche => {
                  const active = selectedNiches.includes(niche);
                  return (
                    <button
                      key={niche}
                      onClick={() => toggleNiche(niche)}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-mono transition-colors border ${active
                        ? "bg-emerald-600 border-emerald-600 text-white"
                        : "bg-gray-100 border-black/10 text-gray-600 hover:bg-gray-200"
                        }`}
                    >
                      {niche}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2 border-t border-black/10 pt-2">
                <p className="text-[10px] font-mono text-gray-500 uppercase">Other Styles</p>
                <div className="flex flex-wrap gap-1.5">
                  {selectedNiches.filter(n => !NICHE_PRESETS.includes(n)).map(niche => (
                    <span key={niche} className="px-2.5 py-1 rounded-full text-[10px] font-mono bg-emerald-600 text-white flex items-center gap-1">
                      {niche}
                      <button type="button" onClick={() => toggleNiche(niche)} className="hover:text-red-200 ml-1 font-bold">×</button>
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-1.5 mt-2">
                  <input
                    type="text"
                    placeholder="Add niche style..."
                    className="px-2.5 py-1 text-[10px] font-mono border border-black/20 bg-white rounded-full flex-1 outline-none text-black"
                    value={otherNicheText}
                    onChange={(e) => setOtherNicheText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddOtherNiche(); } }}
                  />
                  <button type="button" onClick={handleAddOtherNiche} className="px-2.5 py-1 bg-emerald-600 text-white text-[10px] font-mono rounded-full font-bold">
                    Add
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5" data-testid="niches-list">
              {(data.socials?.niches || []).length === 0 ? (
                <span className="font-mono text-xs text-gray-400 italic">Not specified yet</span>
              ) : (
                (data.socials?.niches || []).map(niche => (
                  <span key={niche} className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-purple-500/10 border border-purple-500/20 text-purple-700 font-semibold">
                    {niche}
                  </span>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default EditorSidebarColumn;
