import React from "react";
import { X, Check, Clock, Ban } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtDate = (iso) => {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const modalShellStyle = {
  background: "var(--card, #252525)",
  color: "var(--text, #f5f5f5)",
  border: "1px solid var(--border, #424242)",
  boxShadow: "0 24px 64px rgba(0, 0, 0, 0.55)",
};

export const AdminCampaignReviewModal = ({
  selectedCampaign,
  setSelectedCampaign,
  handleCampaignApproval,
  handleFundingDecision,
}) => {
  if (!selectedCampaign) return null;
  const utr = selectedCampaign.payment_utr || selectedCampaign.funding_reference;
  const isUnfunded =
    selectedCampaign.status === "AWAITING_FUNDING" && !selectedCampaign.escrow_funded;

  return (
        <div
          className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={() => setSelectedCampaign(null)}
        >
          <div
            className="rounded-[24px] w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 relative"
            style={modalShellStyle}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setSelectedCampaign(null)}
              className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover)] transition-colors"
              aria-label="Close"
            >
              <X size={16} />
            </button>

              <span
                className="text-[12px] font-semibold uppercase tracking-wide block mb-1"
                style={{ color: "var(--accent)" }}
              >
                Campaign Review
              </span>
              <h3 className="text-[20px] font-bold leading-[1.35] mb-4 pr-8 break-words [overflow-wrap:anywhere] cp-heading">
                {selectedCampaign.title}
              </h3>

                    <div className="space-y-4 text-[13.5px] mb-6 tabular-nums">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
                          <span className="text-[11.5px] text-[var(--muted)] block">Campaign budget</span>
                          <span className="font-bold text-[18px] text-[var(--text)] cp-heading mt-0.5 block">
                            ₹{fmt(selectedCampaign.bounty_pool)}
                          </span>
                        </div>
                            <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
                              <span className="text-[11.5px] text-[var(--muted)] block">Status</span>
                              <span
                                className="font-semibold text-[13px] block mt-1.5"
                                style={{ color: "var(--accent)" }}
                              >
                                {selectedCampaign.status}
                              </span>
                            </div>
                        </div>

                        {utr && (
            <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
              <span className="text-[11.5px] text-[var(--muted)] block">Direct UPI UTR</span>
              <span className="font-mono text-[13px] font-semibold select-all text-[var(--text)] mt-0.5 block">
                {utr}
              </span>
              {selectedCampaign.funding_submitted_at && (
                <span className="block text-[11.5px] text-[var(--muted)] mt-0.5">
                  Submitted: {fmtDate(selectedCampaign.funding_submitted_at)}
                </span>
              )}
            </div>
          )}

          <div>
            <span className="text-[11.5px] text-[var(--muted)] block">Creator information</span>
            <p className="font-semibold text-[var(--text)] mt-0.5">
              {selectedCampaign.creator_name || "Unknown Creator"}
            </p>
            <p className="text-[12px] text-[var(--muted)] font-mono">
              ID: {selectedCampaign.creator_id}
            </p>
          </div>

          <div>
            <span className="text-[11.5px] text-[var(--muted)] block">Status history</span>
            <ul className="mt-2 space-y-1.5 text-[12.5px] text-[var(--muted)]">
              <li className="flex items-center gap-2">
                <Check size={13} style={{ color: "var(--success)" }} />
                <span>Created: {fmtDate(selectedCampaign.created_at)}</span>
              </li>
              {["PENDING_APPROVAL", "AWAITING_FUNDING"].includes(selectedCampaign.status) && (
                <li className="flex items-center gap-2">
                  <Clock size={13} className="text-amber-400" />
                  <span>
                    {isUnfunded
                      ? "Awaiting Direct UPI UTR verification"
                      : "Funding verified · Ready for campaign approval"}
                  </span>
                </li>
              )}
            </ul>
          </div>
        </div>

        <div className="flex gap-2.5 justify-end flex-wrap">
          <button
            type="button"
            onClick={() => setSelectedCampaign(null)}
            className="cp-btn-ghost !h-9 !px-4 !text-[13px]"
          >
            Close
          </button>
          {isUnfunded && handleFundingDecision ? (
            <>
              <button
                type="button"
                onClick={() => {
                  handleFundingDecision(selectedCampaign.campaign_id, "APPROVE");
                  setSelectedCampaign(null);
                }}
                className="cp-btn-primary !h-9 !px-4 !text-[13px]"
              >
                Confirm Funding
              </button>
              <button
                type="button"
                onClick={() => {
                  handleFundingDecision(selectedCampaign.campaign_id, "REJECT");
                  setSelectedCampaign(null);
                }}
                className="h-9 px-4 rounded-[10px] text-[13px] font-medium border border-red-500/40 bg-red-500/15 text-red-400 hover:bg-red-500/25"
              >
                Reject Funding
              </button>
            </>
          ) : (
            ["PENDING_APPROVAL", "AWAITING_FUNDING"].includes(selectedCampaign.status) && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    handleCampaignApproval(selectedCampaign.campaign_id, "APPROVE");
                    setSelectedCampaign(null);
                  }}
                  className="cp-btn-primary !h-9 !px-4 !text-[13px]"
                >
                  Approve &amp; Activate
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleCampaignApproval(selectedCampaign.campaign_id, "REJECT");
                    setSelectedCampaign(null);
                  }}
                  className="h-9 px-4 rounded-[10px] text-[13px] font-medium border border-red-500/40 bg-red-500/15 text-red-400 hover:bg-red-500/25"
                >
                  Reject
                </button>
              </>
            )
          )}
        </div>
      </div>
    </div>
                      );
};

                      export const AdminCreatorHistoryModal = ({
                        selectedCreator,
                        setSelectedCreator,
                        handleSuspendUser,
}) => {
  if (!selectedCreator) return null;

                      return (
                          <div
                            className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4"
                            onClick={() => setSelectedCreator(null)}
                          >
                            <div
                              className="rounded-[24px] w-full max-w-xl p-6 relative max-h-[90vh] flex flex-col overflow-hidden"
                              style={modalShellStyle}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => setSelectedCreator(null)}
                                className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover)] transition-colors"
                                aria-label="Close"
                              >
                                <X size={16} />
                              </button>

                                  <header className="mb-4 pr-8 min-w-0">
                                    <span
                                      className="text-[12px] font-semibold uppercase tracking-wide block mb-1"
                                      style={{ color: "var(--accent)" }}
                                    >
                                      Creator Management Profile
                                    </span>
                                    <h3 className="text-[20px] font-bold truncate cp-heading">{selectedCreator.name}</h3>
                                    <p className="text-[12.5px] text-[var(--muted)] font-mono truncate mt-0.5">
                                      @{selectedCreator.username || "no-username"} · {selectedCreator.email}
                                    </p>
                                  </header>

                                      <div className="grid grid-cols-2 gap-3 mb-4 tabular-nums">
                                        <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)] text-center">
                                          <span className="text-[11.5px] text-[var(--muted)] block">Campaigns published</span>
                                          <span className="font-bold text-[18px] text-[var(--text)] cp-heading mt-0.5 block">
                                            {selectedCreator.campaigns_count}
                                          </span>
                                        </div>
                                          <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)] text-center">
                                            <span className="text-[11.5px] text-[var(--muted)] block">Total campaign budget</span>
                                            <span
                                              className="font-bold text-[18px] cp-heading mt-0.5 block"
                                              style={{ color: "var(--success)" }}
                                            >
                                              ₹{fmt(selectedCreator.total_spend)}
                                            </span>
                                          </div>
                                        </div>

                                          <h4 className="text-[12px] font-semibold text-[var(--muted)] uppercase tracking-wider mb-2">
                                            Campaign History
                                          </h4>
                                          <div className="flex-1 overflow-y-auto rounded-[12px] border border-[var(--border)] bg-[var(--elevated)] p-2.5 space-y-2 mb-4 tabular-nums">
                                            {selectedCreator.campaign_history.length === 0 ? (
            <p className="text-[13px] text-[var(--muted)] py-6 text-center">
              No campaign history recorded.
            </p>
                                            ) : (
                                              selectedCreator.campaign_history.map((c) => (
                                                    <div
                                                      key={c.campaign_id}
                                                      className="p-3 rounded-[10px] border border-[var(--border)] bg-[var(--card)] flex items-center justify-between gap-3 text-[13px]"
                                                    >
                                                      <div className="min-w-0">
                                                        <p className="font-semibold text-[var(--text)] truncate">{c.title}</p>
                                                        <p className="text-[11.5px] text-[var(--muted)] mt-0.5">
                                                          Created: {fmtDate(c.created_at)}
                                                        </p>
                                                      </div>
                                                        <div className="text-right shrink-0">
                                                          <p className="font-bold text-[var(--text)]">₹{fmt(c.bounty_pool)}</p>
                                                          <span
                                                            className="inline-block text-[11px] font-medium"
                                                            style={{
                                                              color:
                                                                c.status === "ACTIVE" || c.status === "COMPLETED"
                                                                  ? "var(--success)"
                                                                  : c.status === "PENDING_APPROVAL"
                                                                    ? "#f5b942"
                                                                    : "var(--muted)",
                                                            }}
                                                          >
                                                            {c.status}
                                                          </span>
                                                        </div>
                                                      </div>
                                                      ))
          )}
                                                    </div>

                                                      <footer className="flex justify-between items-center mt-auto pt-3 border-t border-[var(--border)]">
                                                        <button
                                                          type="button"
                                                          onClick={() => handleSuspendUser(selectedCreator.user_id)}
                                                          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] text-[12.5px] font-medium border border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20"
                                                        >
                                                          <Ban size={13} /> Suspend Account
                                                        </button>
                                                        <button
                                                          type="button"
                                                          onClick={() => setSelectedCreator(null)}
                                                          className="cp-btn-ghost !h-9 !px-4 !text-[13px]"
                                                        >
                                                          Close
                                                        </button>
                                                      </footer>
                                                  </div>
                                                </div>
                                              );
};

                                            export const AdminEditorDetailModal = ({
                                              selectedEditor,
                                              setSelectedEditor,
                                              handleSuspendUser,
}) => {
  if (!selectedEditor) return null;

                                            return (
                                                <div
                                                  className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4"
                                                  onClick={() => setSelectedEditor(null)}
                                                >
                                                  <div
                                                    className="rounded-[24px] w-full max-w-xl p-6 relative max-h-[90vh] flex flex-col overflow-hidden"
                                                    style={modalShellStyle}
                                                    onClick={(e) => e.stopPropagation()}
                                                  >
                                                    <button
                                                      type="button"
                                                      onClick={() => setSelectedEditor(null)}
                                                      className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover)] transition-colors"
                                                      aria-label="Close"
                                                    >
                                                      <X size={16} />
                                                    </button>

                                                        <header className="mb-4 pr-8 min-w-0">
                                                          <span
                                                            className="text-[12px] font-semibold uppercase tracking-wide block mb-1"
                                                            style={{ color: "var(--accent)" }}
                                                          >
                                                            Editor Earnings &amp; Payouts Summary
                                                          </span>
                                                          <h3 className="text-[20px] font-bold truncate cp-heading">{selectedEditor.name}</h3>
                                                          <p className="text-[12.5px] text-[var(--muted)] font-mono truncate mt-0.5">
                                                            @{selectedEditor.username || "no-username"} · {selectedEditor.email}
                                                          </p>
                                                        </header>

                                                            <div className="grid grid-cols-3 gap-3 mb-5 text-center tabular-nums">
                                                              <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
                                                                <span className="text-[11px] text-[var(--muted)] block mb-1">Total earned</span>
                                                                <span className="font-bold text-[16px] text-[var(--text)] cp-heading">
                                                                  ₹{fmt(selectedEditor.total_earnings)}
                                                                </span>
                                                              </div>
                                                                <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
                                                                  <span className="text-[11px] text-[var(--muted)] block mb-1">Paid out</span>
                                                                  <span className="font-bold text-[16px] cp-heading" style={{ color: "var(--success)" }}>
                                                                    ₹{fmt(selectedEditor.total_withdrawn || selectedEditor.total_earnings)}
                                                                  </span>
                                                                </div>
                                                                  <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
                                                                    <span className="text-[11px] text-[var(--muted)] block mb-1">Lifetime OCV</span>
                                                                    <span className="font-bold text-[16px] cp-heading" style={{ color: "var(--accent)" }}>
                                                                      {Number(selectedEditor.lifetime_ocv ?? selectedEditor.lifetime_points ?? 0).toFixed(2)}
                                                                    </span>
                                                                  </div>
                                                                </div>

                                                                  <footer className="flex justify-between items-center mt-auto pt-3 border-t border-[var(--border)]">
                                                                    <button
                                                                      type="button"
                                                                      onClick={() => handleSuspendUser(selectedEditor.user_id)}
                                                                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] text-[12.5px] font-medium border border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20"
                                                                    >
                                                                      <Ban size={13} /> Suspend Account
                                                                    </button>
                                                                    <button
                                                                      type="button"
                                                                      onClick={() => setSelectedEditor(null)}
                                                                      className="cp-btn-ghost !h-9 !px-4 !text-[13px]"
                                                                    >
                                                                      Close
                                                                    </button>
                                                                  </footer>
                                                              </div>
                                                            </div>
                                                            );
};
