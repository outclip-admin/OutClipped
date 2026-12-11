import React from "react";
import { Play, Check, X, Eye, ExternalLink } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtOcv = (n) => (n !== undefined && n !== null ? Number(n).toFixed(2) : "0.00");

const EditorAvatar = ({ url, name }) => {
  if (url) {
    return (
      <img
        src={url}
        alt={name}
        className="w-8 h-8 rounded-full border border-black object-cover"
        data-testid="editor-avatar-img"
      />
    );
  }
  const initials = name ? name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase() : "?";
  return (
    <div
      className="w-8 h-8 rounded-full border border-black bg-zinc-800 flex items-center justify-center font-bold text-xs font-mono text-zinc-300"
      data-testid="editor-avatar-placeholder"
    >
      {initials}
    </div>
  );
};

export const SettlementEditorReviewTable = ({
  editors,
  expandedEditors,
  toggleExpand,
  isReadOnly,
  busy,
  handleApprove,
  openRejectModal,
  handleApproveClip,
  openRejectClipModal,
}) => {
  return (
    <div className="oc-card overflow-hidden">
      <header className="mb-6">
        <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">EDITOR WORKSPACE</p>
        <h3 className="font-display text-xl font-bold mt-1">Review editor contributions and submissions</h3>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm" data-testid="editor-table">
          <thead>
            <tr className="border-b border-[#2D2D2D] text-zinc-400 font-mono text-[10px] uppercase tracking-wider">
              <th className="py-3 px-4 w-12">Rank</th>
              <th className="py-3 px-4">Editor</th>
              <th className="py-3 px-4 text-right">OCV Generated</th>
              <th className="py-3 px-4 text-right">Contribution %</th>
              <th className="py-3 px-4 text-right">Expected Reward</th>
              <th className="py-3 px-4 text-center">Clip Count</th>
              <th className="py-3 px-4 text-center">Review Status</th>
              <th className="py-3 px-4 text-center">Payout Ledger</th>
              <th className="py-3 px-4 text-right w-48">Actions</th>
            </tr>
          </thead>
          <tbody>
            {editors.map((editor) => {
              const isExpanded = !!expandedEditors[editor.editor_id];

              return (
                <React.Fragment key={editor.editor_id}>
                  <tr className="border-b border-[#2D2D2D] hover:bg-zinc-900/20 transition-colors" data-testid={`editor-row-${editor.editor_id}`}>
                    <td className="py-4 px-4 font-mono font-bold text-[#2CFF05]">
                      #{editor.rank || "—"}
                    </td>
                    <td className="py-4 px-4 flex items-center gap-3 min-w-[200px]">
                      <div className="shrink-0">
                        <EditorAvatar url={editor.avatar_url} name={editor.name} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-sm leading-snug truncate" title={editor.name}>{editor.name}</p>
                        <a href={`/u/${editor.username}`} target="_blank" rel="noreferrer" className="text-xs text-zinc-500 hover:text-[#2CFF05] font-mono leading-none block truncate">
                          @{editor.username}
                        </a>
                      </div>
                    </td>
                    <td className="py-4 px-4 text-right font-mono font-semibold">
                      {fmtOcv(editor.ocv_generated)}
                    </td>
                    <td className="py-4 px-4 text-right font-mono font-semibold">
                      {editor.contribution_pct}%
                    </td>
                    <td className="py-4 px-4 text-right font-bold text-[#2CFF05]">
                      ₹{fmt(editor.expected_reward)}
                    </td>
                    <td className="py-4 px-4 text-center font-mono">
                      {editor.clip_count}
                    </td>
                    <td className="py-4 px-4 text-center">
                      <span className={`inline-block px-2.5 py-1 text-[10px] font-bold rounded-full font-mono uppercase ${editor.review_status === "APPROVED" ? "bg-green-500/10 text-green-400 border border-green-500/30" : editor.review_status === "REJECTED" ? "bg-red-500/10 text-red-400 border border-red-500/30" : "bg-amber-500/10 text-amber-400 border border-amber-500/30"}`}>
                        {editor.review_status}
                      </span>
                      {editor.review_status === "REJECTED" && editor.rejection_reason && (
                        <p className="text-[10px] text-zinc-500 mt-1 italic leading-tight">Reason: {editor.rejection_reason}</p>
                      )}
                    </td>
                    <td className="py-4 px-4 text-center">
                      <span className={`inline-block px-2.5 py-1 text-[10px] font-bold rounded-full font-mono uppercase ${editor.wallet_status === "Transferred" ? "bg-[#2CFF05]/10 text-[#2CFF05] border border-[#2CFF05]/30" : "bg-zinc-800 text-zinc-400"}`}>
                        {editor.wallet_status}
                      </span>
                    </td>
                    <td className="py-4 px-4 text-right space-x-1">
                      <button
                        onClick={() => toggleExpand(editor.editor_id)}
                        className="p-2 bg-zinc-800 hover:bg-[#2D2D2D] rounded-lg transition-colors inline-flex items-center gap-1 text-xs text-zinc-300 font-medium"
                        title="View Uploads"
                        data-testid={`view-uploads-${editor.editor_id}`}
                      >
                        <Eye size={13} />
                        <span>View Uploads</span>
                      </button>
                      <button
                        onClick={() => handleApprove(editor.editor_id)}
                        disabled={editor.wallet_status === "Transferred" || isReadOnly || busy}
                        className={`p-2 rounded-lg transition-colors inline-flex ${editor.review_status === "APPROVED" ? "bg-green-500 text-black border border-green-600" : "bg-zinc-800 hover:bg-green-500/20 text-green-400"}`}
                        title="Approve"
                        data-testid={`approve-btn-${editor.editor_id}`}
                      >
                        <Check size={13} />
                      </button>
                      <button
                        onClick={() => openRejectModal(editor.editor_id)}
                        disabled={editor.wallet_status === "Transferred" || isReadOnly || busy}
                        className={`p-2 rounded-lg transition-colors inline-flex ${editor.review_status === "REJECTED" ? "bg-red-500 text-black border border-red-600" : "bg-zinc-800 hover:bg-red-500/20 text-red-400"}`}
                        title="Reject"
                        data-testid={`reject-btn-${editor.editor_id}`}
                      >
                        <X size={13} />
                      </button>
                    </td>
                  </tr>

                  {/* VIEW UPLOADS DROPDOWN */}
                  {isExpanded && (
                    <tr data-testid={`uploads-dropdown-${editor.editor_id}`}>
                      <td colSpan={9} className="p-4 bg-zinc-955/40 border-b border-[#2D2D2D]">
                        <div className="space-y-4">
                          <h4 className="font-mono text-xs font-bold text-zinc-400 tracking-wider">
                            SUBMITTED CLIPS BY {editor.name.toUpperCase()}
                          </h4>

                          {editor.clips.length === 0 ? (
                            <p className="text-xs text-zinc-500 italic py-2">No clips submitted.</p>
                          ) : (
                            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4" data-testid="clips-grid">
                              {editor.clips.map((clip) => {
                                const isRejected = clip.is_deleted || clip.status === "REJECTED";
                                const isApproved = clip.status === "APPROVED" && !clip.is_deleted;

                                return (
                                  <div
                                    key={clip.clip_id}
                                    className={`flex flex-col gap-3 bg-[#1e1e1e] border p-3 rounded-lg ${isRejected ? "border-red-900/60 opacity-80" : "border-zinc-800"}`}
                                    data-testid={`clip-card-${clip.clip_id}`}
                                  >
                                    <div className="flex gap-3">
                                      <div className="relative w-16 h-24 bg-zinc-900 rounded overflow-hidden flex-shrink-0 flex items-center justify-center border border-zinc-800">
                                        {clip.video_id ? (
                                          <img
                                            src={`https://img.youtube.com/vi/${clip.video_id}/hqdefault.jpg`}
                                            alt="Thumbnail"
                                            className="w-full h-full object-cover"
                                            data-testid="youtube-thumbnail"
                                            onError={(e) => {
                                              e.target.onerror = null;
                                              e.target.style.display = "none";
                                            }}
                                          />
                                        ) : (
                                          <Play size={20} className="text-[#2CFF05]" />
                                        )}
                                        <span className="absolute top-1 left-1 px-1 py-0.5 text-[7px] font-mono font-bold bg-black/80 text-white rounded border border-white/20">
                                          {clip.platform ? clip.platform.replace("_", " ") : "SHORT"}
                                        </span>
                                      </div>

                                      <div className="flex-grow min-w-0 flex flex-col justify-between">
                                        <div>
                                          <div className="flex items-start justify-between gap-1 min-w-0">
                                            <p className="text-xs font-bold truncate text-white min-w-0 flex-1" title={clip.title}>{clip.title || "Untitled Clip"}</p>
                                            <span className={`px-1.5 py-0.5 text-[8px] font-bold font-mono rounded-full uppercase shrink-0 ${isRejected ? "bg-red-500/20 text-red-400 border border-red-500/40" : isApproved ? "bg-green-500/20 text-green-400 border border-green-500/40" : "bg-amber-500/20 text-amber-400 border border-amber-500/40"}`}>
                                              {isRejected ? "REJECTED" : (clip.status || "APPROVED")}
                                            </span>
                                          </div>
                                          <a href={clip.clip_url} target="_blank" rel="noreferrer" className="text-[10px] text-[#2CFF05] hover:underline font-mono truncate flex items-center gap-1 mt-1 font-bold" data-testid="watch-link">
                                            <span>Watch Link</span>
                                            <ExternalLink size={10} />
                                          </a>
                                          {clip.rejection_reason && (
                                            <p className="text-[9px] text-red-400 mt-1 font-mono italic">Reason: {clip.rejection_reason}</p>
                                          )}
                                        </div>

                                        <div className="text-[9px] font-mono text-zinc-400 mt-1">
                                          <span className="text-zinc-500">Date: </span>
                                          <span className="font-bold text-zinc-300" data-testid="clip-date">
                                            {clip.submitted_at ? new Date(clip.submitted_at).toLocaleDateString() : "—"}
                                          </span>
                                        </div>
                                      </div>
                                    </div>

                                    {/* STATS BREAKDOWN */}
                                    <div className="grid grid-cols-5 gap-1 text-[9px] font-mono text-zinc-400 bg-zinc-900/60 p-2 rounded border border-zinc-800/80 text-center">
                                      <div>
                                        <p className="text-[7px] text-zinc-500 uppercase font-bold">Views</p>
                                        <p className="font-bold text-zinc-200" data-testid="clip-views">{fmt(clip.views)}</p>
                                      </div>
                                      <div>
                                        <p className="text-[7px] text-zinc-500 uppercase font-bold">Likes</p>
                                        <p className="font-bold text-zinc-200" data-testid="clip-likes">{fmt(clip.likes)}</p>
                                      </div>
                                      <div>
                                        <p className="text-[7px] text-zinc-500 uppercase font-bold">Comments</p>
                                        <p className="font-bold text-zinc-200" data-testid="clip-comments">{fmt(clip.comments)}</p>
                                      </div>
                                      <div>
                                        <p className="text-[7px] text-zinc-500 uppercase font-bold">Shares</p>
                                        <p className="font-bold text-zinc-200" data-testid="clip-shares">{fmt(clip.shares)}</p>
                                      </div>
                                      <div>
                                        <p className="text-[7px] text-zinc-500 uppercase font-bold">OCV</p>
                                        <p className="font-bold text-[#2CFF05]" data-testid="clip-ocv">{fmtOcv(clip.ocv)}</p>
                                      </div>
                                    </div>

                                    {/* CLIP ACTIONS */}
                                    {!isReadOnly && (
                                      <div className="flex gap-2 justify-end pt-1 border-t border-zinc-800">
                                        <button
                                          onClick={() => handleApproveClip(clip.clip_id)}
                                          disabled={busy || isApproved}
                                          className="px-2 py-1 bg-green-500/10 hover:bg-green-500/20 text-green-400 text-[10px] font-mono font-bold rounded border border-green-500/30 disabled:opacity-40"
                                          data-testid={`approve-clip-${clip.clip_id}`}
                                        >
                                          Approve Clip
                                        </button>
                                        <button
                                          onClick={() => openRejectClipModal(clip.clip_id)}
                                          disabled={busy || isRejected}
                                          className="px-2 py-1 bg-red-500/10 hover:bg-red-500/20 text-red-400 text-[10px] font-mono font-bold rounded border border-red-500/30 disabled:opacity-40"
                                          data-testid={`reject-clip-${clip.clip_id}`}
                                        >
                                          Reject Clip
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default SettlementEditorReviewTable;
