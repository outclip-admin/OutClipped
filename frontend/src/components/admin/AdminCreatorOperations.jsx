import React from "react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtDate = (iso) => {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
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
    <div className="space-y-6">
      {/* 0. Direct UPI Funding Queue */}
      {creatorTab === "FUNDING" && (
        <div className="oc-card" data-testid="funding-queue-section">
          <div className="mb-4">
            <h2 className="font-display text-2xl font-black">Direct UPI Funding Queue</h2>
            <p className="text-xs text-gray-500 mt-0.5">Verify creator 12-digit UPI UTR transfers before moving campaigns to Pending Approval.</p>
          </div>
          {fundingQueue.length === 0 ? (
            <p className="text-sm text-gray-500 py-10 text-center font-mono">NO CAMPAIGNS AWAITING UPI VERIFICATION</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse" data-testid="funding-queue-table">
                <thead>
                  <tr className="border-b-2 border-black font-mono text-[9px] tracking-wider text-[#2D2D2D]">
                    <th className="pb-3">CAMPAIGN</th>
                    <th className="pb-3">CREATOR</th>
                    <th className="pb-3 text-right">PAYABLE (INCL. 15%)</th>
                    <th className="pb-3">UPI UTR</th>
                    <th className="pb-3 text-center">SUBMITTED AT</th>
                    <th className="pb-3 text-right">ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {fundingQueue.map((c) => {
                    const bounty = Number(c.bounty_pool || 0);
                    // done by freebuff: bounty is the editor pool; 15% fee is derived from the total budget
                    const fee = Number(c.platform_fee_amount != null ? c.platform_fee_amount : (bounty * 0.15) / 0.85);
                    const totalPayable = bounty + fee;
                    const utr = c.payment_utr || c.funding_reference || "—";
                    const submittedAt = c.funding_submitted_at || c.created_at;

                    return (
                      <tr key={c.campaign_id} className="border-b border-gray-100 hover:bg-gray-50/50" data-testid={`funding-queue-row-${c.campaign_id}`}>
                        <td className="py-4 min-w-[180px] max-w-[260px]">
                          <button
                            onClick={() => setSelectedCampaign(c)}
                            className="font-bold hover:underline text-left text-sm line-clamp-2 break-words [overflow-wrap:anywhere] block"
                          >
                            {c.title}
                          </button>
                          <span className="font-mono text-[10px] text-gray-400">Budget: ₹{fmt(bounty)}</span>
                        </td>
                        <td className="py-4 text-xs font-semibold truncate max-w-[140px]">{c.creator_name || c.creator?.name || "—"}</td>
                        <td className="py-4 text-right font-bold text-sm font-mono text-[#BF00FF]">₹{fmt(totalPayable)}</td>
                        <td className="py-4 font-mono text-xs font-bold select-all" data-testid={`funding-utr-${c.campaign_id}`}>
                          {utr}
                        </td>
                        <td className="py-4 text-center font-mono text-[11px]">{fmtDate(submittedAt)}</td>
                        <td className="py-4 text-right shrink-0">
                          <div className="flex gap-2 justify-end">
                            <button
                              disabled={actionBusyId !== null}
                              onClick={() => handleFundingDecision(c.campaign_id, "APPROVE")}
                              className="p-1 px-2.5 bg-[#2CFF05] text-black border border-black font-bold text-xs rounded hover:brightness-105"
                              data-testid={`confirm-funding-btn-${c.campaign_id}`}
                            >
                              Confirm Funding
                            </button>
                            <button
                              disabled={actionBusyId !== null}
                              onClick={() => handleFundingDecision(c.campaign_id, "REJECT")}
                              className="p-1 px-2.5 bg-white text-red-600 border border-red-500 font-bold text-xs rounded hover:bg-red-50"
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
        <div className="oc-card" data-testid="pending-campaigns-section">
          <h2 className="font-display text-2xl font-black mb-4">Pending approvals</h2>
          {pendingCamps.length === 0 ? (
            <p className="text-sm text-gray-500 py-10 text-center font-mono">NO CAMPAIGNS AWAITING REVIEW</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b-2 border-black font-mono text-[9px] tracking-wider text-[#2D2D2D]">
                    <th className="pb-3">CAMPAIGN NAME</th>
                    <th className="pb-3">CREATOR</th>
                    <th className="pb-3 text-right">BUDGET</th>
                    <th className="pb-3 text-center">FUNDING</th>
                    <th className="pb-3 text-center">SUBMITTED</th>
                    <th className="pb-3 text-right">ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingCamps.map((c) => {
                    const isUnfunded = c.status === "AWAITING_FUNDING" && !c.escrow_funded;
                    return (
                      <tr key={c.campaign_id} className="border-b border-gray-100 hover:bg-gray-50/50" data-testid={`pending-campaign-row-${c.campaign_id}`}>
                        <td className="py-4 min-w-[200px] max-w-[280px]">
                          <button
                            onClick={() => setSelectedCampaign(c)}
                            className="font-bold hover:underline text-left text-sm line-clamp-2 break-words [overflow-wrap:anywhere] block"
                          >
                            {c.title}
                          </button>
                        </td>
                        <td className="py-4 text-xs font-semibold truncate max-w-[150px]">{c.creator_name || "—"}</td>
                        <td className="py-4 text-right font-bold text-sm">₹{fmt(c.bounty_pool)}</td>
                        <td className="py-4 text-center">
                          {isUnfunded ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-amber-100 text-amber-800 border border-amber-300 font-bold">
                              Awaiting UTR Verify
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold">
                              Funded ✓
                            </span>
                          )}
                        </td>
                        <td className="py-4 text-center font-mono text-[11px]">{fmtDate(c.created_at)}</td>
                        <td className="py-4 text-right shrink-0">
                          <div className="flex gap-2 justify-end">
                            {isUnfunded ? (
                              <button
                                disabled={actionBusyId !== null}
                                onClick={() => handleFundingDecision(c.campaign_id, "APPROVE")}
                                className="p-1 px-2.5 bg-[#BF00FF] text-white border border-black font-bold text-xs rounded hover:brightness-105"
                                data-testid={`verify-funding-inline-btn-${c.campaign_id}`}
                              >
                                Confirm Funding First
                              </button>
                            ) : (
                              <button
                                disabled={actionBusyId !== null}
                                onClick={() => handleCampaignApproval(c.campaign_id, "APPROVE")}
                                className="p-1 px-2.5 bg-[#2CFF05] text-black border border-black font-bold text-xs rounded hover:brightness-105"
                                data-testid={`approve-campaign-btn-${c.campaign_id}`}
                              >
                                Approve
                              </button>
                            )}
                            <button
                              disabled={actionBusyId !== null}
                              onClick={() => isUnfunded ? handleFundingDecision(c.campaign_id, "REJECT") : handleCampaignApproval(c.campaign_id, "REJECT")}
                              className="p-1 px-2.5 bg-white text-red-600 border border-red-500 font-bold text-xs rounded hover:bg-red-50"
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
        <div className="oc-card" data-testid="active-campaigns-section">
          <h2 className="font-display text-2xl font-black mb-4">Active campaigns</h2>
          {activeCamps.length === 0 ? (
            <p className="text-sm text-gray-500 py-10 text-center font-mono">NO ACTIVE CAMPAIGNS</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b-2 border-black font-mono text-[9px] tracking-wider text-[#2D2D2D]">
                    <th className="pb-3">CAMPAIGN NAME</th>
                    <th className="pb-3">CREATOR</th>
                    <th className="pb-3 text-right">BUDGET</th>
                    <th className="pb-3 text-center">LAUNCH DATE</th>
                    <th className="pb-3 text-right">ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {activeCamps.map((c) => (
                    <tr key={c.campaign_id} className="border-b border-gray-100 hover:bg-gray-50/50">
                      <td className="py-4 min-w-[200px] max-w-[280px]">
                        <button
                          onClick={() => setSelectedCampaign(c)}
                          className="font-bold hover:underline text-left text-sm line-clamp-2 break-words [overflow-wrap:anywhere] block"
                        >
                          {c.title}
                        </button>
                      </td>
                      <td className="py-4 text-xs font-semibold truncate max-w-[150px]">{c.creator_name || "—"}</td>
                      <td className="py-4 text-right font-bold text-sm">₹{fmt(c.bounty_pool)}</td>
                      <td className="py-4 text-center font-mono text-[11px]">{fmtDate(c.created_at)}</td>
                      <td className="py-4 text-right shrink-0">
                        <div className="flex gap-2 justify-end">
                          <button
                            disabled={actionBusyId !== null}
                            onClick={() => handleCampaignStatus(c.campaign_id, "PAUSED")}
                            className="p-1 px-2.5 bg-amber-100 text-amber-700 font-bold text-xs rounded hover:bg-amber-200"
                          >
                            Pause
                          </button>
                          <button
                            disabled={actionBusyId !== null}
                            onClick={() => handleCampaignStatus(c.campaign_id, "CANCELLED")}
                            className="p-1 px-2.5 bg-red-100 text-red-700 font-bold text-xs rounded hover:bg-red-200"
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
        <div className="oc-card" data-testid="creator-directory-section">
          <h2 className="font-display text-2xl font-black mb-4">Creator Profiles</h2>

          {filteredCreators.length === 0 ? (
            <p className="text-sm text-gray-500 py-10 text-center font-mono">NO CREATORS FOUND</p>
          ) : (
            <div className="space-y-4">
              {filteredCreators.map((c) => (
                <div key={c.user_id} className="border-2 border-black rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 w-full max-w-full overflow-hidden">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <img
                      src={c.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${c.name}`}
                      className="w-10 h-10 rounded-full border-2 border-black shrink-0"
                      alt=""
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-base leading-tight truncate">{c.name}</p>
                      <p className="font-mono text-xs text-gray-500 truncate">@{c.username || "no-username"}</p>
                    </div>
                  </div>

                  <div className="flex gap-8 text-center shrink-0">
                    <div>
                      <span className="font-mono text-[9px] text-gray-400 block uppercase">Campaigns</span>
                      <span className="font-bold text-sm">{c.campaigns_count}</span>
                    </div>
                    <div>
                      <span className="font-mono text-[9px] text-gray-400 block uppercase">Total Budget</span>
                      <span className="font-bold text-sm">₹{fmt(c.total_spend)}</span>
                    </div>
                  </div>

                  <div className="flex gap-2 shrink-0">
                    <button
                      onClick={() => setSelectedCreator(c)}
                      className="p-1 px-3 bg-black text-white rounded text-xs font-bold hover:bg-gray-800"
                    >
                      View History
                    </button>
                    <button
                      onClick={() => handleSuspendUser(c.user_id)}
                      className="p-1 px-2 text-red-600 hover:bg-red-50 border border-red-500 rounded text-xs font-bold"
                      title="Suspend Creator (Future-Ready UI)"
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
