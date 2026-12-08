import React from "react";
import { Trophy, Award } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtOcv = (n) => (n !== undefined && n !== null ? Number(n).toFixed(2) : "0.00");

export const SettlementQueueAndReportsView = ({
  activeTab,
  setActiveTab,
  campaigns,
  reports,
  setSelectedCampId,
  setFinalizeSuccess,
}) => {
  return (
    <div data-testid="campaign-settlements-list" className="space-y-6 sm:space-y-8">
      <header>
        <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">ADMIN SETTLEMENTS</p>
        <h1 className="font-display text-4xl md:text-5xl font-black mt-1">Review Settlements</h1>
        <p className="text-sm text-[#2D2D2D] mt-3 max-w-xl">
          Inspect campaign stats and approve editor payouts for campaigns awaiting final settlements.
        </p>
      </header>

      <div className="flex gap-4 border-b-2 border-black pb-2 mb-6" data-testid="dashboard-tabs">
        <button
          onClick={() => {
            setActiveTab("PENDING");
            setSelectedCampId(null);
            setFinalizeSuccess(false);
          }}
          className={`pb-2 px-4 font-display font-black text-lg border-b-4 -mb-[10px] transition-all duration-300 ${
            activeTab === "PENDING"
              ? "border-[#2CFF05] text-black"
              : "border-transparent text-zinc-400 hover:text-zinc-600"
          }`}
          data-testid="tab-pending-settlements"
        >
          Pending Review
        </button>
        <button
          onClick={() => {
            setActiveTab("REPORTS");
            setSelectedCampId(null);
            setFinalizeSuccess(false);
          }}
          className={`pb-2 px-4 font-display font-black text-lg border-b-4 -mb-[10px] transition-all duration-300 ${
            activeTab === "REPORTS"
              ? "border-[#BF00FF] text-black"
              : "border-transparent text-zinc-400 hover:text-zinc-600"
          }`}
          data-testid="tab-settlement-reports"
        >
          Settlement Reports
        </button>
      </div>

      {activeTab === "PENDING" ? (
        campaigns.length === 0 ? (
          <div className="oc-card py-16 text-center text-zinc-500 rounded-xl border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]" data-testid="empty-state">
            <Trophy size={48} className="mx-auto mb-4 text-[#2D2D2D] opacity-40" />
            <h3 className="font-bold text-lg text-black">No settlements pending review</h3>
            <p className="text-sm mt-1 max-w-sm mx-auto text-zinc-600">
              Campaigns will appear here automatically once they reach 100% of their target OCV.
            </p>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6" data-testid="campaigns-grid">
            {campaigns.map((camp) => {
              const hasStarted = camp.approved_editors > 0 || camp.rejected_editors > 0;

              return (
                <div
                  key={camp.campaign_id}
                  onClick={() => setSelectedCampId(camp.campaign_id)}
                  className="oc-card cursor-pointer group hover:border-[#2CFF05] hover:shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] transition-all duration-300 border-2 border-black flex flex-col justify-between w-full max-w-full overflow-hidden"
                  data-testid={`campaign-card-${camp.campaign_id}`}
                >
                  <div>
                    <div className="flex justify-between items-start gap-2 mb-4">
                      <span className="inline-block px-2 py-0.5 text-[9px] font-mono font-bold bg-[#E5A93C] text-black rounded border border-black shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] shrink-0">
                        PENDING REVIEW
                      </span>
                      <span className="text-xs font-bold font-mono text-[#2CFF05] group-hover:translate-x-1 transition-transform shrink-0">
                        Open Workspace &rarr;
                      </span>
                    </div>

                    <h3 className="font-display font-black text-xl line-clamp-2 break-words [overflow-wrap:anywhere]" data-testid={`campaign-title-${camp.campaign_id}`}>{camp.title}</h3>
                    <p className="text-xs text-zinc-500 mt-1 truncate">Creator: <span className="font-bold text-zinc-700" data-testid={`campaign-creator-${camp.campaign_id}`}>{camp.creator_name}</span></p>

                    <div className="border-t border-[#2D2D2D] my-4 pt-4 grid grid-cols-2 gap-4 text-sm font-mono">
                      <div>
                        <p className="text-[9px] text-zinc-500 uppercase font-bold">Bounty Pool</p>
                        <p className="font-black text-base" data-testid={`campaign-bounty-${camp.campaign_id}`}>₹{fmt(camp.bounty_pool)}</p>
                      </div>
                      <div>
                        <p className="text-[9px] text-zinc-500 uppercase font-bold">Target OCV</p>
                        <p className="font-black text-base" data-testid={`campaign-target-ocv-${camp.campaign_id}`}>{fmt(camp.target_ocv)}</p>
                      </div>
                      <div>
                        <p className="text-[9px] text-zinc-500 uppercase font-bold">Generated OCV</p>
                        <p className="font-black text-base text-[#2CFF05]" data-testid={`campaign-generated-ocv-${camp.campaign_id}`}>{fmtOcv(camp.total_ocv)}</p>
                      </div>
                      <div>
                        <p className="text-[9px] text-zinc-500 uppercase font-bold">Completion</p>
                        <p className="font-black text-base text-[#BF00FF]" data-testid={`campaign-completion-${camp.campaign_id}`}>{camp.completion_pct}%</p>
                      </div>
                      <div>
                        <p className="text-[9px] text-zinc-500 uppercase font-bold">Editors</p>
                        <p className="font-black text-base text-zinc-700" data-testid={`campaign-editors-count-${camp.campaign_id}`}>{camp.total_editors}</p>
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-black/10 pt-3 mt-2 grid grid-cols-2 gap-2 text-xs font-mono">
                    <div>
                      <span className="text-[8px] text-zinc-500 block uppercase">Review Status</span>
                      <span className="font-bold text-amber-500" data-testid={`campaign-review-status-${camp.campaign_id}`}>
                        {camp.pending_reviews === 0 ? "All Reviewed" : `Pending (${camp.pending_reviews} left)`}
                      </span>
                    </div>
                    <div>
                      <span className="text-[8px] text-zinc-500 block uppercase">Review Started</span>
                      <span className={`font-bold ${hasStarted ? "text-green-500" : "text-zinc-400"}`} data-testid={`campaign-review-started-${camp.campaign_id}`}>
                        {hasStarted ? "Yes" : "No"}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : reports.length === 0 ? (
        <div className="oc-card py-16 text-center text-zinc-500 rounded-xl border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]" data-testid="empty-reports-state">
          <Award size={48} className="mx-auto mb-4 text-[#2D2D2D] opacity-40" />
          <h3 className="font-bold text-lg text-black">No finalized settlement reports</h3>
          <p className="text-sm mt-1 max-w-sm mx-auto text-zinc-600">
            Reports will appear here permanently once you finalize campaign settlements.
          </p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6" data-testid="reports-grid">
          {reports.map((rep) => (
            <div
              key={rep.settlement_id}
              onClick={() => setSelectedCampId(rep.campaign_id)}
              className="oc-card cursor-pointer group hover:border-[#BF00FF] hover:shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] transition-all duration-300 border-2 border-black flex flex-col justify-between w-full max-w-full overflow-hidden"
              data-testid={`report-card-${rep.settlement_id}`}
            >
              <div>
                <div className="flex justify-between items-start gap-2 mb-4">
                  <span className="inline-block px-2 py-0.5 text-[9px] font-mono font-bold bg-[#2CFF05] text-black rounded border border-black shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] shrink-0">
                    SETTLED
                  </span>
                  <span className="text-xs font-bold font-mono text-[#BF00FF] group-hover:translate-x-1 transition-transform shrink-0">
                    View Report &rarr;
                  </span>
                </div>

                <h3 className="font-display font-black text-xl line-clamp-2 break-words [overflow-wrap:anywhere]" data-testid={`report-title-${rep.settlement_id}`}>
                  {rep.campaign_title}
                </h3>
                <p className="text-xs text-zinc-500 mt-1 truncate">Creator: <span className="font-bold text-zinc-700">{rep.creator_name}</span></p>

                <div className="border-t border-[#2D2D2D] my-4 pt-4 grid grid-cols-2 gap-4 text-sm font-mono">
                  <div className="min-w-0">
                    <p className="text-[9px] text-zinc-500 uppercase font-bold">Settlement ID</p>
                    <p className="font-mono break-all text-xs select-all text-zinc-300" title={rep.settlement_id} data-testid={`report-id-${rep.settlement_id}`}>
                      {rep.settlement_id}
                    </p>
                  </div>
                  <div>
                    <p className="text-[9px] text-zinc-500 uppercase font-bold">Budget</p>
                    <p className="font-black text-sm">₹{fmt(rep.campaign_budget)}</p>
                  </div>
                  <div>
                    <p className="text-[9px] text-zinc-500 uppercase font-bold">Total Paid</p>
                    <p className="font-black text-sm text-[#2CFF05]">₹{fmt(rep.total_paid)}</p>
                  </div>
                  <div>
                    <p className="text-[9px] text-zinc-500 uppercase font-bold">Date</p>
                    <p className="font-bold text-xs">
                      {rep.created_at ? new Date(rep.created_at).toLocaleDateString() : "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[9px] text-zinc-500 uppercase font-bold">Approved</p>
                    <p className="font-black text-sm text-green-500">{rep.approved_editors} Eds</p>
                  </div>
                  <div>
                    <p className="text-[9px] text-zinc-500 uppercase font-bold">Rejected</p>
                    <p className="font-black text-sm text-red-500">{rep.rejected_editors} Eds</p>
                  </div>
                </div>
              </div>

              <div className="border-t border-black/10 pt-3 mt-2 text-[10px] font-mono text-zinc-500 flex justify-between">
                <span>Admin: {rep.admin_name}</span>
                <span>{rep.created_at ? new Date(rep.created_at).toLocaleTimeString() : ""}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default SettlementQueueAndReportsView;
