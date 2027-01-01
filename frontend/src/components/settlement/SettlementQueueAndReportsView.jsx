import React from "react";
import { Trophy, Award, ChevronRight } from "lucide-react";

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
    <div data-testid="campaign-settlements-list" className="space-y-5 pb-12">
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold leading-[1.33] text-[var(--text)]">
            Review Settlements
          </h1>
          <p className="text-[14px] text-[var(--muted)] mt-1 max-w-xl">
            Inspect campaign OCV metrics and approve editor payouts for campaigns awaiting final settlement.
          </p>
        </div>

        <div
          className="inline-flex p-1 rounded-[12px] border border-[var(--border)] self-start md:self-auto gap-1"
          style={{ background: "var(--elevated)" }}
          data-testid="dashboard-tabs"
        >
          <button
            type="button"
            onClick={() => {
              setActiveTab("PENDING");
              setSelectedCampId(null);
              setFinalizeSuccess(false);
            }}
            className={`px-4 h-9 rounded-[9px] text-[13px] font-medium transition-all ${
              activeTab === "PENDING"
                ? "bg-[var(--card)] text-[var(--text)] border border-[var(--border-hover)]"
                : "text-[var(--muted)] hover:text-[var(--text)] border border-transparent"
            }`}
            data-testid="tab-pending-settlements"
          >
            Pending Review
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("REPORTS");
              setSelectedCampId(null);
              setFinalizeSuccess(false);
            }}
            className={`px-4 h-9 rounded-[9px] text-[13px] font-medium transition-all ${
              activeTab === "REPORTS"
                ? "bg-[var(--card)] text-[var(--text)] border border-[var(--border-hover)]"
                : "text-[var(--muted)] hover:text-[var(--text)] border border-transparent"
            }`}
            data-testid="tab-settlement-reports"
          >
            Settlement Reports
          </button>
        </div>
      </header>

      {activeTab === "PENDING" ? (
        campaigns.length === 0 ? (
          <div className="cp-card py-16 px-6 text-center" data-testid="empty-state">
            <div
              className="w-12 h-12 rounded-[14px] mx-auto mb-3.5 flex items-center justify-center"
              style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
            >
              <Trophy size={22} />
            </div>
            <h3 className="text-[17px] font-bold text-[var(--text)] cp-heading">
              No settlements pending review
            </h3>
            <p className="text-[13.5px] mt-1 max-w-sm mx-auto text-[var(--muted)]">
              Campaigns appear here automatically once they reach 100% of their target OCV.
            </p>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5" data-testid="campaigns-grid">
            {campaigns.map((camp) => {
              const hasStarted = camp.approved_editors > 0 || camp.rejected_editors > 0;

              return (
                <div
                  key={camp.campaign_id}
                  onClick={() => setSelectedCampId(camp.campaign_id)}
                  className="cp-card p-5 cursor-pointer group hover:border-[var(--border-hover)] transition-colors flex flex-col justify-between w-full max-w-full overflow-hidden tabular-nums"
                  data-testid={`campaign-card-${camp.campaign_id}`}
                >
                  <div>
                    <div className="flex justify-between items-center gap-2 mb-3.5">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0">
                        Pending Review
                      </span>
                      <span
                        className="inline-flex items-center gap-1 text-[12px] font-medium group-hover:translate-x-0.5 transition-transform shrink-0"
                        style={{ color: "var(--accent)" }}
                      >
                        Open Workspace <ChevronRight size={14} />
                      </span>
                    </div>

                    <h3
                      className="text-[17px] font-bold text-[var(--text)] leading-snug line-clamp-2 break-words [overflow-wrap:anywhere] cp-heading"
                      data-testid={`campaign-title-${camp.campaign_id}`}
                    >
                      {camp.title}
                    </h3>
                    <p className="text-[12.5px] text-[var(--muted)] mt-1 truncate">
                      Creator:{" "}
                      <span
                        className="font-medium text-[var(--text)]"
                        data-testid={`campaign-creator-${camp.campaign_id}`}
                      >
                        {camp.creator_name}
                      </span>
                    </p>

                    <div className="border-t border-[var(--border)] my-4 pt-4 grid grid-cols-2 gap-3 text-[13px]">
                      <div>
                        <p className="text-[11px] text-[var(--muted)]">Bounty pool</p>
                        <p className="font-bold text-[15px] text-[var(--text)]" data-testid={`campaign-bounty-${camp.campaign_id}`}>
                          ₹{fmt(camp.bounty_pool)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[var(--muted)]">Target OCV</p>
                        <p className="font-bold text-[15px] text-[var(--text)]" data-testid={`campaign-target-ocv-${camp.campaign_id}`}>
                          {fmt(camp.target_ocv)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[var(--muted)]">Generated OCV</p>
                        <p
                          className="font-bold text-[15px]"
                          style={{ color: "var(--accent)" }}
                          data-testid={`campaign-generated-ocv-${camp.campaign_id}`}
                        >
                          {fmtOcv(camp.total_ocv)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[var(--muted)]">Completion</p>
                        <p className="font-bold text-[15px] text-[var(--text)]" data-testid={`campaign-completion-${camp.campaign_id}`}>
                          {camp.completion_pct}%
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[var(--muted)]">Editors</p>
                        <p className="font-bold text-[15px] text-[var(--text)]" data-testid={`campaign-editors-count-${camp.campaign_id}`}>
                          {camp.total_editors}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-[var(--border)] pt-3 mt-2 grid grid-cols-2 gap-2 text-[12px]">
                    <div>
                      <span className="text-[11px] text-[var(--muted)] block">Review status</span>
                      <span className="font-semibold text-amber-400" data-testid={`campaign-review-status-${camp.campaign_id}`}>
                        {camp.pending_reviews === 0 ? "All Reviewed" : `Pending (${camp.pending_reviews} left)`}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--muted)] block">Review started</span>
                      <span
                        className="font-semibold"
                        style={{ color: hasStarted ? "var(--success)" : "var(--muted)" }}
                        data-testid={`campaign-review-started-${camp.campaign_id}`}
                      >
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
        <div className="cp-card py-16 px-6 text-center" data-testid="empty-reports-state">
          <div
            className="w-12 h-12 rounded-[14px] mx-auto mb-3.5 flex items-center justify-center"
            style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
          >
            <Award size={22} />
          </div>
          <h3 className="text-[17px] font-bold text-[var(--text)] cp-heading">
            No finalized settlement reports
          </h3>
          <p className="text-[13.5px] mt-1 max-w-sm mx-auto text-[var(--muted)]">
            Reports appear here permanently once you finalize campaign settlements.
          </p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5" data-testid="reports-grid">
          {reports.map((rep) => (
            <div
              key={rep.settlement_id}
              onClick={() => setSelectedCampId(rep.campaign_id)}
              className="cp-card p-5 cursor-pointer group hover:border-[var(--border-hover)] transition-colors flex flex-col justify-between w-full max-w-full overflow-hidden tabular-nums"
              data-testid={`report-card-${rep.settlement_id}`}
            >
              <div>
                <div className="flex justify-between items-center gap-2 mb-3.5">
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold rounded-full border shrink-0"
                    style={{
                      background: "rgba(37, 211, 102, 0.14)",
                      color: "var(--success)",
                      borderColor: "rgba(37, 211, 102, 0.35)",
                    }}
                  >
                    Settled
                  </span>
                  <span
                    className="inline-flex items-center gap-1 text-[12px] font-medium group-hover:translate-x-0.5 transition-transform shrink-0"
                    style={{ color: "var(--accent)" }}
                  >
                    View Report <ChevronRight size={14} />
                  </span>
                </div>

                <h3
                  className="text-[17px] font-bold text-[var(--text)] leading-snug line-clamp-2 break-words [overflow-wrap:anywhere] cp-heading"
                  data-testid={`report-title-${rep.settlement_id}`}
                >
                  {rep.campaign_title}
                </h3>
                <p className="text-[12.5px] text-[var(--muted)] mt-1 truncate">
                  Creator: <span className="font-medium text-[var(--text)]">{rep.creator_name}</span>
                </p>

                <div className="border-t border-[var(--border)] my-4 pt-4 grid grid-cols-2 gap-3 text-[13px]">
                  <div className="min-w-0">
                    <p className="text-[11px] text-[var(--muted)]">Settlement ID</p>
                    <p
                      className="font-mono break-all text-[11.5px] select-all text-[var(--text)]"
                      title={rep.settlement_id}
                      data-testid={`report-id-${rep.settlement_id}`}
                    >
                      {rep.settlement_id}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[var(--muted)]">Budget</p>
                    <p className="font-bold text-[14px] text-[var(--text)]">₹{fmt(rep.campaign_budget)}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[var(--muted)]">Total paid</p>
                    <p className="font-bold text-[14px]" style={{ color: "var(--success)" }}>
                      ₹{fmt(rep.total_paid)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[var(--muted)]">Date</p>
                    <p className="font-medium text-[12.5px] text-[var(--text)]">
                      {rep.created_at ? new Date(rep.created_at).toLocaleDateString() : "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[var(--muted)]">Approved</p>
                    <p className="font-semibold text-[13.5px]" style={{ color: "var(--success)" }}>
                      {rep.approved_editors} Eds
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[var(--muted)]">Rejected</p>
                    <p className="font-semibold text-[13.5px] text-red-400">
                      {rep.rejected_editors} Eds
                    </p>
                  </div>
                </div>
              </div>

              <div className="border-t border-[var(--border)] pt-3 mt-2 text-[11.5px] text-[var(--muted)] flex justify-between">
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
