import React, { useState } from "react";
import { Play, Check, X, Eye, ExternalLink } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtOcv = (n) => (n !== undefined && n !== null ? Number(n).toFixed(2) : "0.00");

const EditorAvatar = ({ url, name }) => {
  const [broken, setBroken] = useState(false);
  if (url && !String(url).includes("api.dicebear.com") && !broken) {
    return (
      <img
        src={url}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className="w-8 h-8 rounded-full border border-[var(--border)] object-cover"
        data-testid="editor-avatar-img"
      />
    );
  }
  const initials = name
    ? name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : "?";
  return (
    <div
      className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-[11.5px]"
      style={{
        background: "var(--accent-soft)",
        color: "var(--accent)",
        border: "1px solid var(--accent-mid)",
      }}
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
    <div className="cp-card p-5 overflow-hidden">
      <header className="mb-4">
        <p
          className="text-[12px] font-semibold uppercase tracking-wider"
          style={{ color: "var(--accent)" }}
        >
          Editor Workspace
        </p>
        <h3 className="text-[18px] font-bold mt-0.5 text-[var(--text)] cp-heading">
          Review editor contributions and submissions
        </h3>
      </header>

      <div className="overflow-x-auto">
        <table
          className="w-full text-left border-collapse text-[13.5px] tabular-nums"
          data-testid="editor-table"
        >
          <thead>
            <tr className="border-b border-[var(--border)] text-[var(--muted)] text-[12px] font-medium">
              <th className="py-3 px-3 w-12 font-medium">Rank</th>
              <th className="py-3 px-3 font-medium">Editor</th>
              <th className="py-3 px-3 text-right font-medium">OCV generated</th>
              <th className="py-3 px-3 text-right font-medium">Share %</th>
              <th className="py-3 px-3 text-right font-medium">Expected reward</th>
              <th className="py-3 px-3 text-center font-medium">Clips</th>
              <th className="py-3 px-3 text-center font-medium">Review status</th>
              <th className="py-3 px-3 text-center font-medium">Payout ledger</th>
              <th className="py-3 px-3 text-right w-52 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {editors.map((editor) => {
              const isExpanded = !!expandedEditors[editor.editor_id];

              return (
                <React.Fragment key={editor.editor_id}>
                  <tr
                    className="border-b border-[var(--border)] hover:bg-[var(--nav-hover)] transition-colors"
                    data-testid={`editor-row-${editor.editor_id}`}
                  >
                    <td
                      className="py-3.5 px-3 font-bold"
                      style={{ color: "var(--accent)" }}
                    >
                      #{editor.rank || "—"}
                    </td>
                    <td className="py-3.5 px-3 flex items-center gap-3 min-w-[200px]">
                      <div className="shrink-0">
                        <EditorAvatar url={editor.avatar_url} name={editor.name} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p
                          className="font-semibold text-[14px] text-[var(--text)] leading-snug truncate"
                          title={editor.name}
                        >
                          {editor.name}
                        </p>
                        <a
                          href={`/u/${editor.username}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[12px] text-[var(--muted)] hover:underline font-mono leading-none block truncate mt-0.5"
                        >
                          @{editor.username}
                        </a>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-right font-semibold text-[var(--text)]">
                      {fmtOcv(editor.ocv_generated)}
                    </td>
                    <td className="py-3.5 px-3 text-right font-medium text-[var(--muted)]">
                      {editor.contribution_pct}%
                    </td>
                    <td
                      className="py-3.5 px-3 text-right font-bold"
                      style={{ color: "var(--success)" }}
                    >
                      ₹{fmt(editor.expected_reward)}
                    </td>
                    <td className="py-3.5 px-3 text-center text-[var(--text)]">
                      {editor.clip_count}
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <span
                        className={`inline-block px-2.5 py-0.5 text-[11px] font-semibold rounded-full border ${
                          editor.review_status === "APPROVED"
                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                            : editor.review_status === "REJECTED"
                            ? "bg-red-500/15 text-red-400 border-red-500/30"
                            : "bg-amber-500/15 text-amber-400 border-amber-500/30"
                        }`}
                      >
                        {editor.review_status}
                      </span>
                      {editor.review_status === "REJECTED" && editor.rejection_reason && (
                        <p className="text-[11px] text-[var(--muted)] mt-1 italic leading-tight">
                          Reason: {editor.rejection_reason}
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <span
                        className="inline-block px-2.5 py-0.5 text-[11px] font-semibold rounded-full border"
                        style={
                          editor.wallet_status === "Transferred"
                            ? {
                                background: "rgba(37, 211, 102, 0.14)",
                                color: "var(--success)",
                                borderColor: "rgba(37, 211, 102, 0.35)",
                              }
                            : {
                                background: "var(--elevated)",
                                color: "var(--muted)",
                                borderColor: "var(--border)",
                              }
                        }
                      >
                        {editor.wallet_status}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleExpand(editor.editor_id)}
                        className="h-8 px-2.5 rounded-[9px] border border-[var(--border)] bg-[var(--elevated)] hover:border-[var(--border-hover)] transition-colors inline-flex items-center gap-1.5 text-[12px] text-[var(--text)] font-medium"
                        title="View Uploads"
                        data-testid={`view-uploads-${editor.editor_id}`}
                      >
                        <Eye size={13} />
                        <span>View Uploads</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApprove(editor.editor_id)}
                        disabled={editor.wallet_status === "Transferred" || isReadOnly || busy}
                        className={`h-8 w-8 rounded-[9px] border transition-colors inline-flex items-center justify-center disabled:opacity-40 ${
                          editor.review_status === "APPROVED"
                            ? "bg-emerald-500 text-white border-emerald-500"
                            : "bg-[var(--elevated)] border-[var(--border)] text-emerald-400 hover:bg-emerald-500/15"
                        }`}
                        title="Approve"
                        data-testid={`approve-btn-${editor.editor_id}`}
                      >
                        <Check size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => openRejectModal(editor.editor_id)}
                        disabled={editor.wallet_status === "Transferred" || isReadOnly || busy}
                        className={`h-8 w-8 rounded-[9px] border transition-colors inline-flex items-center justify-center disabled:opacity-40 ${
                          editor.review_status === "REJECTED"
                            ? "bg-red-500 text-white border-red-500"
                            : "bg-[var(--elevated)] border-[var(--border)] text-red-400 hover:bg-red-500/15"
                        }`}
                        title="Reject"
                        data-testid={`reject-btn-${editor.editor_id}`}
                      >
                        <X size={14} />
                      </button>
                    </td>
                  </tr>

                  {/* VIEW UPLOADS DROPDOWN */}
                  {isExpanded && (
                    <tr data-testid={`uploads-dropdown-${editor.editor_id}`}>
                      <td
                        colSpan={9}
                        className="p-4 border-b border-[var(--border)]"
                        style={{ background: "var(--elevated)" }}
                      >
                        <div className="space-y-3.5">
                          <h4 className="text-[12px] font-semibold text-[var(--muted)] uppercase tracking-wider">
                            Submitted clips by {editor.name}
                          </h4>

                          {editor.clips.length === 0 ? (
                            <p className="text-[13px] text-[var(--muted)] italic py-2">
                              No clips submitted.
                            </p>
                          ) : (
                            <div
                              className="grid md:grid-cols-2 lg:grid-cols-3 gap-4"
                              data-testid="clips-grid"
                            >
                              {editor.clips.map((clip) => {
                                const isRejected = clip.is_deleted || clip.status === "REJECTED";
                                const isApproved = clip.status === "APPROVED" && !clip.is_deleted;

                                return (
                                  <div
                                    key={clip.clip_id}
                                    className={`flex flex-col gap-3 rounded-[14px] border p-3.5 bg-[var(--card)] ${
                                      isRejected
                                        ? "border-red-500/40 opacity-80"
                                        : "border-[var(--border)]"
                                    }`}
                                    data-testid={`clip-card-${clip.clip_id}`}
                                  >
                                    <div className="flex gap-3">
                                      <div className="relative w-16 h-24 rounded-[10px] overflow-hidden shrink-0 flex items-center justify-center border border-[var(--border)] bg-[var(--elevated)]">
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
                                          <Play size={18} style={{ color: "var(--accent)" }} />
                                        )}
                                        <span className="absolute top-1 left-1 px-1.5 py-0.5 text-[8px] font-semibold bg-black/80 text-white rounded">
                                          {clip.platform ? clip.platform.replace("_", " ") : "SHORT"}
                                        </span>
                                      </div>

                                      <div className="flex-grow min-w-0 flex flex-col justify-between">
                                        <div>
                                          <div className="flex items-start justify-between gap-1.5 min-w-0">
                                            <p
                                              className="text-[13px] font-semibold truncate text-[var(--text)] min-w-0 flex-1"
                                              title={clip.title}
                                            >
                                              {clip.title || "Untitled Clip"}
                                            </p>
                                            <span
                                              className={`px-2 py-0.5 text-[9.5px] font-semibold rounded-full uppercase shrink-0 border ${
                                                isRejected
                                                  ? "bg-red-500/15 text-red-400 border-red-500/35"
                                                  : isApproved
                                                  ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/35"
                                                  : "bg-amber-500/15 text-amber-400 border-amber-500/35"
                                              }`}
                                            >
                                              {isRejected ? "REJECTED" : clip.status || "APPROVED"}
                                            </span>
                                          </div>
                                          <a
                                            href={clip.clip_url}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="text-[12px] hover:underline truncate inline-flex items-center gap-1 mt-1 font-medium"
                                            style={{ color: "var(--accent)" }}
                                            data-testid="watch-link"
                                          >
                                            <span>Watch Link</span>
                                            <ExternalLink size={11} />
                                          </a>
                                          {clip.rejection_reason && (
                                            <p className="text-[11px] text-red-400 mt-1 italic">
                                              Reason: {clip.rejection_reason}
                                            </p>
                                          )}
                                        </div>

                                        <div className="text-[11px] text-[var(--muted)] mt-1">
                                          <span>Date: </span>
                                          <span
                                            className="font-medium text-[var(--text)]"
                                            data-testid="clip-date"
                                          >
                                            {clip.submitted_at
                                              ? new Date(clip.submitted_at).toLocaleDateString()
                                              : "—"}
                                          </span>
                                        </div>
                                      </div>
                                    </div>

                                    {/* STATS BREAKDOWN */}
                                    <div className="grid grid-cols-5 gap-1 text-[10.5px] text-[var(--muted)] bg-[var(--elevated)] p-2 rounded-[10px] border border-[var(--border)] text-center tabular-nums">
                                      <div>
                                        <p className="text-[9px] uppercase">Views</p>
                                        <p className="font-semibold text-[var(--text)]" data-testid="clip-views">
                                          {fmt(clip.views)}
                                        </p>
                                      </div>
                                      <div>
                                        <p className="text-[9px] uppercase">Likes</p>
                                        <p className="font-semibold text-[var(--text)]" data-testid="clip-likes">
                                          {fmt(clip.likes)}
                                        </p>
                                      </div>
                                      <div>
                                        <p className="text-[9px] uppercase">Comments</p>
                                        <p className="font-semibold text-[var(--text)]" data-testid="clip-comments">
                                          {fmt(clip.comments)}
                                        </p>
                                      </div>
                                      <div>
                                        <p className="text-[9px] uppercase">Shares</p>
                                        <p className="font-semibold text-[var(--text)]" data-testid="clip-shares">
                                          {fmt(clip.shares)}
                                        </p>
                                      </div>
                                      <div>
                                        <p className="text-[9px] uppercase">OCV</p>
                                        <p
                                          className="font-semibold"
                                          style={{ color: "var(--accent)" }}
                                          data-testid="clip-ocv"
                                        >
                                          {fmtOcv(clip.ocv)}
                                        </p>
                                      </div>
                                    </div>

                                    {/* CLIP ACTIONS */}
                                    {!isReadOnly && (
                                      <div className="flex gap-2 justify-end pt-2 border-t border-[var(--border)]">
                                        <button
                                          type="button"
                                          onClick={() => handleApproveClip(clip.clip_id)}
                                          disabled={busy || isApproved}
                                          className="h-7 px-2.5 rounded-[8px] bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 text-[11.5px] font-medium border border-emerald-500/35 disabled:opacity-40"
                                          data-testid={`approve-clip-${clip.clip_id}`}
                                        >
                                          Approve Clip
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => openRejectClipModal(clip.clip_id)}
                                          disabled={busy || isRejected}
                                          className="h-7 px-2.5 rounded-[8px] bg-red-500/15 hover:bg-red-500/25 text-red-400 text-[11.5px] font-medium border border-red-500/35 disabled:opacity-40"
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
