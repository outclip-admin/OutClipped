import React, { useState } from "react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtDate = (iso) => {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const SmallAvatar = ({ url, name }) => {
  const [broken, setBroken] = useState(false);
  const initial = String(name || "?").trim().charAt(0).toUpperCase() || "?";
  if (url && !String(url).includes("api.dicebear.com") && !broken) {
    return (
      <img
        src={url}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className="w-10 h-10 rounded-full border border-[var(--border)] object-cover shrink-0"
      />
    );
  }
  return (
    <span
      className="w-10 h-10 rounded-full flex items-center justify-center text-[14px] font-bold shrink-0"
      style={{
        background: "var(--accent-soft)",
        color: "var(--accent)",
        border: "1px solid var(--accent-mid)",
      }}
    >
      {initial}
    </span>
  );
};

export const AdminCreatorOperations = ({
  creatorTab,
  fundingQueue = [],
  pendingCamps,
  activeCamps,
  creators,
  searchQuery,
  actionBusyId,
  setSelectedCampaign,
  setSelectedCreator,
  handleFundingDecision,
  handleCampaignApproval,
  handleCampaignStatus,
  handleSuspendUser,
}) => {
  const filteredCreators = creators.filter(
    (c) =>
      (c.name || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (c.username || "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-5">
      {/* 0. Direct UPI Funding Queue */}
      {creatorTab === "FUNDING" && (
        <div className="cp-card p-5" data-testid="funding-queue-section">
          <div className="mb-4">
            <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)]">
              Direct UPI Funding Queue
            </h2>
            <p className="text-[13px] text-[var(--muted)] mt-0.5">
              Verify creator 12-digit UPI UTR transfers before moving campaigns to Pending Approval.
            </p>
          </div>
          {fundingQueue.length === 0 ? (
            <p className="text-[13px] text-[var(--muted)] py-10 text-center">
              No campaigns awaiting UPI verification.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table
                className="w-full text-left border-collapse tabular-nums"
                data-testid="funding-queue-table"
              >
                <thead>
                  <tr className="border-b border-[var(--border)] text-[12px] font-medium text-[var(--muted)]">
                    <th className="pb-3 pr-3 font-medium">Campaign</th>
                    <th className="pb-3 pr-3 font-medium">Creator</th>
                    <th className="pb-3 pr-3 text-right font-medium">Payable (incl. 15%)</th>
                    <th className="pb-3 pr-3 font-medium">UPI UTR</th>
                    <th className="pb-3 pr-3 text-center font-medium">Submitted</th>
                    <th className="pb-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {fundingQueue.map((c) => {
                    const bounty = Number(c.bounty_pool || 0);
                    const fee = Number(
                      c.platform_fee_amount != null
                        ? c.platform_fee_amount
                        : (bounty * 0.15) / 0.85
                    );
                    const totalPayable = bounty + fee;
                    const utr = c.payment_utr || c.funding_reference || "—";
                    const submittedAt = c.funding_submitted_at || c.created_at;

                    return (
                      <tr
                        key={c.campaign_id}
                        className="border-b border-[var(--border)] last:border-0 hover:bg-[var(--nav-hover)] transition-colors"
                        data-testid={`funding-queue-row-${c.campaign_id}`}
                      >
                        <td className="py-3.5 pr-3 min-w-[180px] max-w-[260px]">
                          <button
                            type="button"
                            onClick={() => setSelectedCampaign(c)}
                            className="font-semibold text-[var(--text)] hover:underline text-left text-[14px] line-clamp-2 break-words [overflow-wrap:anywhere] block"
                          >
                            {c.title}
                          </button>
                          <span className="text-[11.5px] text-[var(--muted)]">
                            Budget: ₹{fmt(bounty)}
                          </span>
                        </td>
                        <td className="py-3.5 pr-3 text-[13px] text-[var(--text)] truncate max-w-[140px]">
                          {c.creator_name || c.creator?.name || "—"}
                        </td>
                        <td
                          className="py-3.5 pr-3 text-right font-semibold text-[14px]"
                          style={{ color: "var(--accent)" }}
                        >
                          ₹{fmt(totalPayable)}
                        </td>
                        <td
                          className="py-3.5 pr-3 font-mono text-[12.5px] font-medium text-[var(--text)] select-all"
                          data-testid={`funding-utr-${c.campaign_id}`}
                        >
                          {utr}
                        </td>
                        <td className="py-3.5 pr-3 text-center text-[12.5px] text-[var(--muted)] whitespace-nowrap">
                          {fmtDate(submittedAt)}
                        </td>
                        <td className="py-3.5 text-right shrink-0">
                          <div className="flex gap-2 justify-end">
                            <button
                              type="button"
                              disabled={actionBusyId !== null}
                              onClick={() => handleFundingDecision(c.campaign_id, "APPROVE")}
                              className="h-8 px-3 rounded-[9px] text-[12px] font-medium transition-opacity hover:opacity-90 disabled:opacity-40 whitespace-nowrap"
                              style={{ background: "var(--accent)", color: "var(--on-accent)" }}
                              data-testid={`confirm-funding-btn-${c.campaign_id}`}
                            >
                              Confirm Funding
                            </button>
                            <button
                              type="button"
                              disabled={actionBusyId !== null}
                              onClick={() => handleFundingDecision(c.campaign_id, "REJECT")}
                              className="h-8 px-3 rounded-[9px] text-[12px] font-medium border border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20 disabled:opacity-40"
                              data-testid={`reject-funding-btn-${c.campaign_id}`}
                            >
                              Reject
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 1. Pending Campaigns */}
      {creatorTab === "PENDING" && (
        <div className="cp-card p-5" data-testid="pending-campaigns-section">
          <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)] mb-4">
            Pending approvals
          </h2>
          {pendingCamps.length === 0 ? (
            <p className="text-[13px] text-[var(--muted)] py-10 text-center">
              No campaigns awaiting review.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[12px] font-medium text-[var(--muted)]">
                    <th className="pb-3 pr-3 font-medium">Campaign</th>
                    <th className="pb-3 pr-3 font-medium">Creator</th>
                    <th className="pb-3 pr-3 text-right font-medium">Budget</th>
                    <th className="pb-3 pr-3 text-center font-medium">Funding</th>
                    <th className="pb-3 pr-3 text-center font-medium">Submitted</th>
                    <th className="pb-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingCamps.map((c) => {
                    const isUnfunded = c.status === "AWAITING_FUNDING" && !c.escrow_funded;
                    return (
                      <tr
                        key={c.campaign_id}
                        className="border-b border-[var(--border)] last:border-0 hover:bg-[var(--nav-hover)] transition-colors"
                        data-testid={`pending-campaign-row-${c.campaign_id}`}
                      >
                        <td className="py-3.5 pr-3 min-w-[200px] max-w-[280px]">
                          <button
                            type="button"
                            onClick={() => setSelectedCampaign(c)}
                            className="font-semibold text-[var(--text)] hover:underline text-left text-[14px] line-clamp-2 break-words [overflow-wrap:anywhere] block"
                          >
                            {c.title}
                          </button>
                        </td>
                        <td className="py-3.5 pr-3 text-[13px] text-[var(--text)] truncate max-w-[150px]">
                          {c.creator_name || "—"}
                        </td>
                        <td className="py-3.5 pr-3 text-right font-semibold text-[14px] text-[var(--text)]">
                          ₹{fmt(c.bounty_pool)}
                        </td>
                        <td className="py-3.5 pr-3 text-center whitespace-nowrap">
                          {isUnfunded ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-medium bg-amber-500/15 text-amber-400 border border-amber-500/30">
                              Awaiting UTR Verify
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-medium border"
                              style={{
                                background: "rgba(37, 211, 102, 0.14)",
                                color: "var(--success)",
                                borderColor: "rgba(37, 211, 102, 0.32)",
                              }}
                            >
                              Funded ✓
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 pr-3 text-center text-[12.5px] text-[var(--muted)] whitespace-nowrap">
                          {fmtDate(c.created_at)}
                        </td>
                        <td className="py-3.5 text-right shrink-0">
                          <div className="flex gap-2 justify-end">
                            {isUnfunded ? (
                              <button
                                type="button"
                                disabled={actionBusyId !== null}
                                onClick={() => handleFundingDecision(c.campaign_id, "APPROVE")}
                                className="h-8 px-3 rounded-[9px] text-[12px] font-medium transition-opacity hover:opacity-90 disabled:opacity-40 whitespace-nowrap"
                                style={{ background: "var(--accent)", color: "var(--on-accent)" }}
                                data-testid={`verify-funding-inline-btn-${c.campaign_id}`}
                              >
                                Confirm Funding First
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={actionBusyId !== null}
                                onClick={() => handleCampaignApproval(c.campaign_id, "APPROVE")}
                                className="h-8 px-3 rounded-[9px] text-[12px] font-medium transition-opacity hover:opacity-90 disabled:opacity-40"
                                style={{ background: "var(--accent)", color: "var(--on-accent)" }}
                                data-testid={`approve-campaign-btn-${c.campaign_id}`}
                              >
                                Approve
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={actionBusyId !== null}
                              onClick={() =>
                                isUnfunded
                                  ? handleFundingDecision(c.campaign_id, "REJECT")
                                  : handleCampaignApproval(c.campaign_id, "REJECT")
                              }
                              className="h-8 px-3 rounded-[9px] text-[12px] font-medium border border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20 disabled:opacity-40"
                              data-testid={`reject-campaign-btn-${c.campaign_id}`}
                            >
                              Reject
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 2. Active Campaigns */}
      {creatorTab === "ACTIVE" && (
        <div className="cp-card p-5" data-testid="active-campaigns-section">
          <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)] mb-4">
            Active campaigns
          </h2>
          {activeCamps.length === 0 ? (
            <p className="text-[13px] text-[var(--muted)] py-10 text-center">
              No active campaigns.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[12px] font-medium text-[var(--muted)]">
                    <th className="pb-3 pr-3 font-medium">Campaign</th>
                    <th className="pb-3 pr-3 font-medium">Creator</th>
                    <th className="pb-3 pr-3 text-right font-medium">Budget</th>
                    <th className="pb-3 pr-3 text-center font-medium">Launch date</th>
                    <th className="pb-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {activeCamps.map((c) => (
                    <tr
                      key={c.campaign_id}
                      className="border-b border-[var(--border)] last:border-0 hover:bg-[var(--nav-hover)] transition-colors"
                    >
                      <td className="py-3.5 pr-3 min-w-[200px] max-w-[280px]">
                        <button
                          type="button"
                          onClick={() => setSelectedCampaign(c)}
                          className="font-semibold text-[var(--text)] hover:underline text-left text-[14px] line-clamp-2 break-words [overflow-wrap:anywhere] block"
                        >
                          {c.title}
                        </button>
                      </td>
                      <td className="py-3.5 pr-3 text-[13px] text-[var(--text)] truncate max-w-[150px]">
                        {c.creator_name || "—"}
                      </td>
                      <td className="py-3.5 pr-3 text-right font-semibold text-[14px] text-[var(--text)]">
                        ₹{fmt(c.bounty_pool)}
                      </td>
                      <td className="py-3.5 pr-3 text-center text-[12.5px] text-[var(--muted)] whitespace-nowrap">
                        {fmtDate(c.created_at)}
                      </td>
                      <td className="py-3.5 text-right shrink-0">
                        <div className="flex gap-2 justify-end">
                          <button
                            type="button"
                            disabled={actionBusyId !== null}
                            onClick={() => handleCampaignStatus(c.campaign_id, "PAUSED")}
                            className="h-8 px-3 rounded-[9px] text-[12px] font-medium border border-amber-500/40 bg-amber-500/15 text-amber-400 hover:bg-amber-500/25 disabled:opacity-40"
                          >
                            Pause
                          </button>
                          <button
                            type="button"
                            disabled={actionBusyId !== null}
                            onClick={() => handleCampaignStatus(c.campaign_id, "CANCELLED")}
                            className="h-8 px-3 rounded-[9px] text-[12px] font-medium border border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20 disabled:opacity-40"
                          >
                            Cancel
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 3. Creator Directory */}
      {creatorTab === "DIRECTORY" && (
        <div className="cp-card p-5" data-testid="creator-directory-section">
          <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)] mb-4">
            Creator Profiles
          </h2>

          {filteredCreators.length === 0 ? (
            <p className="text-[13px] text-[var(--muted)] py-10 text-center">No creators found.</p>
          ) : (
            <div className="space-y-3">
              {filteredCreators.map((c) => (
                <div
                  key={c.user_id}
                  className="rounded-[16px] border border-[var(--border)] bg-[var(--elevated)] p-4 flex flex-wrap items-center justify-between gap-4 w-full max-w-full overflow-hidden hover:border-[var(--border-hover)] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <SmallAvatar url={c.avatar_url} name={c.name} />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[15px] text-[var(--text)] leading-tight truncate">
                        {c.name}
                      </p>
                      <p className="font-mono text-[12px] text-[var(--muted)] truncate mt-0.5">
                        @{c.username || "no-username"}
                      </p>
                    </div>
                  </div>

                  <div className="flex gap-8 text-center shrink-0 tabular-nums">
                    <div>
                      <span className="text-[11px] text-[var(--muted)] block">Campaigns</span>
                      <span className="font-bold text-[14px] text-[var(--text)]">
                        {c.campaigns_count}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--muted)] block">Total budget</span>
                      <span className="font-bold text-[14px] text-[var(--text)]">
                        ₹{fmt(c.total_spend)}
                      </span>
                    </div>
                  </div>

                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedCreator(c)}
                      className="cp-btn-ghost !h-8 !px-3 !text-[12.5px]"
                    >
                      View History
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSuspendUser(c.user_id)}
                      className="h-8 px-3 rounded-[10px] text-[12.5px] font-medium border border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20"
                      title="Suspend Creator"
                    >
                      Suspend
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AdminCreatorOperations;
