import React, { useEffect, useState } from "react";
import {
  adminListSettlements,
  adminGetSettlementWorkspace,
  adminReviewEditor,
  adminReviewClip,
  adminFinalizeSettlement,
  adminListSettlementReports
} from "@/lib/api";
import { ArrowLeft, AlertTriangle } from "lucide-react";
import { SettlementEditorReviewTable } from "@/components/settlement/SettlementEditorReviewTable";
import { SettlementRejectionModal } from "@/components/settlement/SettlementRejectionModal";
import { SettlementQueueAndReportsView } from "@/components/settlement/SettlementQueueAndReportsView";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtOcv = (n) => (n !== undefined && n !== null ? Number(n).toFixed(2) : "0.00");

export default function CampaignSettlementDashboard() {
  const [campaigns, setCampaigns] = useState([]);
  const [selectedCampId, setSelectedCampId] = useState(null);
  const [workspace, setWorkspace] = useState(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // Expanded editor IDs for View Uploads
  const [expandedEditors, setExpandedEditors] = useState({});

  // Rejection modal state (Phase 2 fix preserved: rejectingEditorId + rejectingClipId)
  const [rejectingEditorId, setRejectingEditorId] = useState(null);
  const [rejectingClipId, setRejectingClipId] = useState(null);
  const [selectedReason, setSelectedReason] = useState("");
  const [customReason, setCustomReason] = useState("");

  // Sprint 4 states
  const [activeTab, setActiveTab] = useState("PENDING"); // PENDING | REPORTS
  const [reports, setReports] = useState([]);
  const [finalizing, setFinalizing] = useState(false);
  const [finalizeSuccess, setFinalizeSuccess] = useState(false);
  const [finalizeResult, setFinalizeResult] = useState(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  useEffect(() => {
    if (!selectedCampId) {
      if (activeTab === "PENDING") {
        loadCampaigns();
      } else {
        loadReports();
      }
    } else {
      loadWorkspace(selectedCampId);
    }
  }, [selectedCampId, activeTab]);

  const loadCampaigns = async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminListSettlements({ forceRefresh });
      setCampaigns(data);
    } catch (err) {
      console.error(err);
      setError("Failed to load campaign settlements.");
    } finally {
      setLoading(false);
    }
  };

  const loadReports = async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminListSettlementReports({ forceRefresh });
      setReports(data);
    } catch (err) {
      console.error(err);
      setError("Failed to load settlement reports.");
    } finally {
      setLoading(false);
    }
  };

  const loadWorkspace = async (campaignId, forceRefresh = false) => {
    setLoading(true);
    setError(null);
    setExpandedEditors({});
    try {
      const data = await adminGetSettlementWorkspace(campaignId, { forceRefresh });
      setWorkspace(data);
    } catch (err) {
      console.error(err);
      setError("Failed to load settlement workspace.");
    } finally {
      setLoading(false);
    }
  };

  // Preserved untouched in CampaignSettlementDashboard.jsx
  const handleFinalize = async () => {
    if (busy || finalizing) return;
    setFinalizing(true);
    setError(null);
    try {
      const res = await adminFinalizeSettlement(selectedCampId);
      setFinalizeResult(res);
      setFinalizeSuccess(true);
      await loadWorkspace(selectedCampId);
    } catch (err) {
      console.error(err);
      const errMsg = err.response?.data?.detail || "Failed to finalize settlement.";
      alert(errMsg);
    } finally {
      setFinalizing(false);
    }
  };

  const handleApprove = async (editorId) => {
    if (busy) return;
    setBusy(true);
    try {
      await adminReviewEditor(selectedCampId, editorId, "APPROVED");
      await loadWorkspace(selectedCampId, true);
    } catch (err) {
      console.error(err);
      alert("Failed to approve editor.");
    } finally {
      setBusy(false);
    }
  };

  const handleApproveClip = async (clipId) => {
    if (busy) return;
    setBusy(true);
    try {
      await adminReviewClip(selectedCampId, clipId, "APPROVED");
      await loadWorkspace(selectedCampId, true);
    } catch (err) {
      console.error(err);
      alert("Failed to approve clip.");
    } finally {
      setBusy(false);
    }
  };

  const openRejectClipModal = (clipId) => {
    setRejectingClipId(clipId);
    setRejectingEditorId(null);
    setSelectedReason("");
    setCustomReason("");
  };

  const openRejectModal = (editorId) => {
    setRejectingEditorId(editorId);
    setRejectingClipId(null);
    setSelectedReason("");
    setCustomReason("");
  };

  const closeRejectModal = () => {
    setRejectingEditorId(null);
    setRejectingClipId(null);
    setSelectedReason("");
    setCustomReason("");
  };

  const handleRejectConfirm = async () => {
    if (!selectedReason) {
      alert("Please select a reason for rejection.");
      return;
    }
    const finalReason = selectedReason === "Other" ? customReason : selectedReason;
    if (selectedReason === "Other" && !customReason.trim()) {
      alert("Please type a custom reason.");
      return;
    }

    setBusy(true);
    try {
      if (rejectingClipId) {
        await adminReviewClip(selectedCampId, rejectingClipId, "REJECTED", finalReason);
      } else if (rejectingEditorId) {
        await adminReviewEditor(selectedCampId, rejectingEditorId, "REJECTED", finalReason);
      }
      closeRejectModal();
      await loadWorkspace(selectedCampId, true);
    } catch (err) {
      console.error(err);
      alert("Failed to record rejection.");
    } finally {
      setBusy(false);
    }
  };

  const toggleExpand = (editorId) => {
    setExpandedEditors((prev) => ({
      ...prev,
      [editorId]: !prev[editorId]
    }));
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh]" data-testid="loading-state">
        <div
          className="w-9 h-9 border-2 rounded-full animate-spin mb-4"
          style={{ borderColor: "var(--border)", borderTopColor: "var(--accent)" }}
        />
        <p className="text-[13.5px] text-[var(--muted)]">Loading settlement workspace…</p>
      </div>
    );
  }

  if (finalizing) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] text-center" data-testid="finalizing-state">
        <div
          className="w-9 h-9 border-2 rounded-full animate-spin mb-4"
          style={{ borderColor: "var(--border)", borderTopColor: "var(--accent)" }}
        />
        <h2 className="text-[20px] font-bold text-[var(--text)] cp-heading">Finalizing settlement…</h2>
        <p className="text-[13.5px] text-[var(--muted)] mt-1.5 max-w-md">
          Recording immutable Payout Ledger entries for approved clippers. Please wait…
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="cp-card p-6 border-red-500/40 flex items-center gap-4" data-testid="error-state">
        <AlertTriangle size={22} className="text-red-400 shrink-0" />
        <div>
          <h3 className="font-semibold text-[15px] text-[var(--text)]">Error</h3>
          <p className="text-[13px] text-[var(--muted)] mt-1">{error}</p>
          <button
            type="button"
            onClick={() =>
              selectedCampId
                ? loadWorkspace(selectedCampId, true)
                : activeTab === "PENDING"
                ? loadCampaigns(true)
                : loadReports(true)
            }
            className="mt-3 cp-btn-ghost !h-8 !px-3.5 !text-[12.5px]"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  // --- WORKSPACE VIEW ---
  if (selectedCampId && workspace) {
    const { campaign, editors } = workspace;
    const isReadOnly = campaign.status === "COMPLETED" || campaign.status === "CANCELLED";

    const approvedReward = editors.filter((e) => e.review_status === "APPROVED").reduce((sum, e) => sum + (e.expected_reward || 0), 0);
    const rejectedReward = editors.filter((e) => e.review_status === "REJECTED").reduce((sum, e) => sum + (e.expected_reward || 0), 0);
    const totalReward = approvedReward + rejectedReward;

    const hasPendingEditors = editors.some((e) => e.review_status === "PENDING");
    const campaignBudget = campaign.bounty_pool || 0;
    const totalAllocated = approvedReward + rejectedReward;
    const ledgerPayoutTotal = approvedReward;
    const discrepancy = Math.abs(campaignBudget - totalAllocated);
    const hasDiscrepancy = discrepancy > 0.05;

    return (
      <div data-testid="settlement-workspace" className="space-y-5 pb-12">
        {finalizeSuccess && (
          <div
            className="p-5 rounded-[20px] flex flex-col md:flex-row items-center justify-between gap-4 border"
            style={{
              background: "rgba(37, 211, 102, 0.12)",
              borderColor: "rgba(37, 211, 102, 0.35)",
            }}
            data-testid="finalize-success-banner"
          >
            <div>
              <h2 className="text-[20px] font-bold text-[var(--text)] cp-heading">
                Settlement Completed
              </h2>
              <p className="text-[13.5px] font-medium mt-1" style={{ color: "var(--success)" }}>
                Payout Ledger Entries Created (Ready for Payout)
              </p>
              <p className="text-[12px] text-[var(--muted)] mt-1 font-mono tabular-nums">
                Settlement ID: {finalizeResult?.settlement_id} · Total Paid: ₹{fmt(finalizeResult?.total_paid)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFinalizeSuccess(false)}
              className="cp-btn-ghost !h-9 !px-4 !text-[13px]"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="flex items-center justify-between gap-4 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setSelectedCampId(null);
              setFinalizeSuccess(false);
            }}
            className="inline-flex items-center gap-2 text-[13.5px] font-medium text-[var(--muted)] hover:text-[var(--text)] transition-colors"
            data-testid="back-to-list-btn"
          >
            <ArrowLeft size={16} /> Back to settlements list
          </button>

          {!isReadOnly && (
            <button
              type="button"
              onClick={() => setShowConfirmModal(true)}
              disabled={hasPendingEditors || hasDiscrepancy || busy}
              className="cp-btn-primary"
              data-testid="finalize-settlement-btn"
            >
              Finalize Settlement
            </button>
          )}
        </div>

        {/* LOCK BANNER */}
        {isReadOnly && (
          <div
            className="p-4 rounded-[16px] flex items-center justify-between gap-4 flex-wrap border"
            style={{
              background: "var(--accent-soft)",
              borderColor: "var(--accent-mid)",
            }}
            data-testid="settlement-completed-banner"
          >
            <div>
              <p className="text-[15px] font-bold text-[var(--text)] cp-heading">Settlement Completed</p>
              <p className="text-[13px] text-[var(--muted)] mt-0.5">
                This campaign has been settled and finalized. All review actions are locked.
              </p>
            </div>
            <span
              className="px-3 py-1 rounded-full text-[11.5px] font-semibold border"
              style={{
                background: "rgba(37, 211, 102, 0.14)",
                color: "var(--success)",
                borderColor: "rgba(37, 211, 102, 0.35)",
              }}
            >
              Read Only
            </span>
          </div>
        )}

        {/* CAMPAIGN OVERVIEW */}
        <div className="cp-card p-5 space-y-5 tabular-nums" data-testid="campaign-overview">
          <header className="min-w-0">
            <p className="text-[12px] font-semibold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
              Workspace
            </p>
            <h2
              className="text-[24px] font-bold leading-[1.33] text-[var(--text)] mt-1 break-words [overflow-wrap:anywhere]"
              data-testid="workspace-title"
            >
              {campaign.title}
            </h2>
            <p className="text-[13.5px] text-[var(--muted)] mt-1 truncate">
              Creator: <span className="font-semibold text-[var(--text)]" data-testid="workspace-creator">{campaign.creator_name}</span>
            </p>
          </header>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
            <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
              <p className="text-[11.5px] text-[var(--muted)]">Campaign budget</p>
              <p className="text-[22px] font-bold mt-1 text-[var(--text)] cp-heading" data-testid="workspace-budget">
                ₹{fmt(campaign.bounty_pool)}
              </p>
            </div>
            <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
              <p className="text-[11.5px] text-[var(--muted)]">Target OCV</p>
              <p className="text-[22px] font-bold mt-1 text-[var(--text)] cp-heading" data-testid="workspace-target-ocv">
                {fmt(campaign.target_ocv)}
              </p>
            </div>
            <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
              <p className="text-[11.5px] text-[var(--muted)]">Generated OCV</p>
              <p className="text-[22px] font-bold mt-1 cp-heading" style={{ color: "var(--accent)" }} data-testid="workspace-generated-ocv">
                {fmtOcv(campaign.total_ocv)}
              </p>
            </div>
            <div className="p-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
              <p className="text-[11.5px] text-[var(--muted)]">Completion</p>
              <p className="text-[22px] font-bold mt-1 text-[var(--text)] cp-heading" data-testid="workspace-completion">
                {campaign.completion_pct}%
              </p>
            </div>
          </div>

          <div className="border-t border-[var(--border)] pt-4 grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <p className="text-[12px] text-[var(--muted)]">Total editors</p>
              <p className="text-[18px] font-bold mt-0.5 text-[var(--text)] cp-heading" data-testid="workspace-editors-count">
                {campaign.total_editors}
              </p>
            </div>
            <div>
              <p className="text-[12px]" style={{ color: "var(--success)" }}>Approved</p>
              <p className="text-[18px] font-bold mt-0.5 cp-heading" style={{ color: "var(--success)" }} data-testid="workspace-approved-count">
                {campaign.approved_editors}
              </p>
            </div>
            <div>
              <p className="text-[12px] text-red-400">Rejected</p>
              <p className="text-[18px] font-bold mt-0.5 text-red-400 cp-heading" data-testid="workspace-rejected-count">
                {campaign.rejected_editors}
              </p>
            </div>
            <div>
              <p className="text-[12px] text-amber-400">Pending review</p>
              <p className="text-[18px] font-bold mt-0.5 text-amber-400 cp-heading" data-testid="workspace-pending-count">
                {campaign.pending_reviews}
              </p>
            </div>
          </div>
        </div>

        {/* REVIEW SUMMARY CARD */}
        <div className="cp-card p-5 space-y-4 tabular-nums" data-testid="review-summary-card">
          <header>
            <p className="text-[12px] font-semibold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
              Review Summary
            </p>
            <h3 className="text-[18px] font-bold mt-0.5 text-[var(--text)] cp-heading">
              Settlement Payout Verification
            </h3>
          </header>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4 border-t border-[var(--border)] pt-4">
            <div>
              <p className="text-[11.5px] text-[var(--muted)]">Campaign budget</p>
              <p className="text-[18px] font-bold mt-0.5 text-[var(--text)] cp-heading" data-testid="summary-budget">
                ₹{fmt(campaign.bounty_pool)}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-[var(--muted)]">Target OCV</p>
              <p className="text-[18px] font-bold mt-0.5 text-[var(--text)] cp-heading" data-testid="summary-target-ocv">
                {fmt(campaign.target_ocv)}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-[var(--muted)]">Generated OCV</p>
              <p className="text-[18px] font-bold mt-0.5 cp-heading" style={{ color: "var(--accent)" }} data-testid="summary-generated-ocv">
                {fmtOcv(campaign.total_ocv)}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-[var(--muted)]">Editors</p>
              <p className="text-[18px] font-bold mt-0.5 text-[var(--text)] cp-heading" data-testid="summary-editors">
                {campaign.total_editors}
              </p>
            </div>
            <div>
              <p className="text-[11.5px]" style={{ color: "var(--success)" }}>Approved</p>
              <p className="text-[18px] font-bold mt-0.5 cp-heading" style={{ color: "var(--success)" }} data-testid="summary-approved">
                {campaign.approved_editors}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-red-400">Rejected</p>
              <p className="text-[18px] font-bold mt-0.5 text-red-400 cp-heading" data-testid="summary-rejected">
                {campaign.rejected_editors}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-amber-400">Pending review</p>
              <p className="text-[18px] font-bold mt-0.5 text-amber-400 cp-heading" data-testid="summary-pending">
                {campaign.pending_reviews}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] font-medium" style={{ color: "var(--success)" }}>Approved reward</p>
              <p className="text-[18px] font-bold mt-0.5 cp-heading" style={{ color: "var(--success)" }} data-testid="summary-approved-reward">
                ₹{fmt(approvedReward)}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] font-medium text-red-400">Rejected reward</p>
              <p className="text-[18px] font-bold mt-0.5 text-red-400 cp-heading" data-testid="summary-rejected-reward">
                ₹{fmt(rejectedReward)}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] font-medium" style={{ color: "var(--accent)" }}>Total reward</p>
              <p className="text-[18px] font-bold mt-0.5 cp-heading" style={{ color: "var(--accent)" }} data-testid="summary-total-reward">
                ₹{fmt(totalReward)}
              </p>
            </div>
          </div>
        </div>

        {/* SETTLEMENT PREVIEW CARD */}
        <div className="cp-card p-5 space-y-4 tabular-nums" data-testid="settlement-preview">
          <header>
            <p className="text-[12px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Pre-Settlement Validation
            </p>
            <h3 className="text-[18px] font-bold mt-0.5 text-[var(--text)] cp-heading">
              Settlement Preview
            </h3>
          </header>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3.5">
            <div className="p-3 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
              <p className="text-[11px] text-[var(--muted)]">Campaign budget</p>
              <p className="font-bold text-[17px] text-[var(--text)] mt-0.5 cp-heading" data-testid="preview-budget">
                ₹{fmt(campaignBudget)}
              </p>
            </div>
            <div className="p-3 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
              <p className="text-[11px] text-[var(--muted)]">Approved reward</p>
              <p className="font-bold text-[17px] mt-0.5 cp-heading" style={{ color: "var(--success)" }} data-testid="preview-approved">
                ₹{fmt(approvedReward)}
              </p>
            </div>
            <div className="p-3 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
              <p className="text-[11px] text-[var(--muted)]">Rejected reward</p>
              <p className="font-bold text-[17px] text-red-400 mt-0.5 cp-heading" data-testid="preview-rejected">
                ₹{fmt(rejectedReward)}
              </p>
            </div>
            <div className="p-3 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
              <p className="text-[11px] text-[var(--muted)]">Payout ledger total</p>
              <p className="font-bold text-[17px] mt-0.5 cp-heading" style={{ color: "var(--accent)" }} data-testid="preview-wallet-credit">
                ₹{fmt(ledgerPayoutTotal)}
              </p>
            </div>
            <div className="p-3 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
              <p className="text-[11px] text-[var(--muted)]">Difference</p>
              <p
                className={`font-bold text-[17px] mt-0.5 cp-heading ${
                  hasDiscrepancy ? "text-red-400 animate-pulse" : "text-[var(--muted)]"
                }`}
                data-testid="preview-difference"
              >
                ₹{discrepancy.toFixed(2)}
              </p>
            </div>
          </div>

          {hasDiscrepancy && (
            <div
              className="p-4 rounded-[12px] border border-red-500/40 bg-red-500/10 text-red-400 flex items-start gap-3"
              data-testid="discrepancy-error-banner"
            >
              <AlertTriangle size={18} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-[13.5px]">Budget Allocation Discrepancy Detected</p>
                <p className="text-[12px] mt-0.5 opacity-90">
                  The sum of Approved Reward (₹{fmt(approvedReward)}) and Rejected Reward (₹{fmt(rejectedReward)}) does not equal the Campaign Budget (₹{fmt(campaignBudget)}). Finalization is disabled to prevent accidental overpayment or underpayment.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* EDITOR REVIEW TABLE */}
        <SettlementEditorReviewTable
          editors={editors}
          expandedEditors={expandedEditors}
          toggleExpand={toggleExpand}
          isReadOnly={isReadOnly}
          busy={busy}
          handleApprove={handleApprove}
          openRejectModal={openRejectModal}
          handleApproveClip={handleApproveClip}
          openRejectClipModal={openRejectClipModal}
        />

        {/* REJECTION MODAL */}
        <SettlementRejectionModal
          rejectingEditorId={rejectingEditorId}
          rejectingClipId={rejectingClipId}
          selectedReason={selectedReason}
          setSelectedReason={setSelectedReason}
          customReason={customReason}
          setCustomReason={setCustomReason}
          busy={busy}
          closeRejectModal={closeRejectModal}
          handleRejectConfirm={handleRejectConfirm}
        />

        {/* FINALIZE CONFIRMATION MODAL */}
        {showConfirmModal && (
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4"
            data-testid="confirm-settlement-modal"
          >
            <div
              className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-[24px] p-6 relative"
              style={{
                background: "var(--card, #252525)",
                color: "var(--text, #f5f5f5)",
                border: "1px solid var(--border, #424242)",
                boxShadow: "0 24px 64px rgba(0, 0, 0, 0.55)",
              }}
            >
              <h2 className="text-[20px] font-bold mb-1 cp-heading">Finalize Settlement</h2>
              <p className="text-[13.5px] text-[var(--muted)] mb-4">
                You are about to permanently settle this campaign.
              </p>

              <div className="space-y-3 text-[13.5px] text-[var(--text)] mb-6">
                <p className="font-semibold">This action will:</p>
                <ul className="list-disc list-inside space-y-1.5 pl-1 text-[var(--muted)]">
                  <li>Create immutable Payout Ledger rows (READY FOR PAYOUT)</li>
                  <li>Mark the campaign as COMPLETED</li>
                  <li>Lock further review changes</li>
                  <li>Generate the permanent settlement report</li>
                </ul>
                <p className="font-semibold text-red-400 pt-1">This action cannot be undone.</p>
              </div>

              <div className="flex gap-2.5 justify-end">
                <button
                  type="button"
                  onClick={() => setShowConfirmModal(false)}
                  className="cp-btn-ghost flex-1"
                  data-testid="cancel-finalize-btn"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowConfirmModal(false);
                    handleFinalize();
                  }}
                  className="cp-btn-primary flex-1 !text-[14px]"
                  data-testid="confirm-finalize-btn"
                >
                  Finalize Settlement
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <SettlementQueueAndReportsView
      activeTab={activeTab}
      setActiveTab={setActiveTab}
      campaigns={campaigns}
      reports={reports}
      setSelectedCampId={setSelectedCampId}
      setFinalizeSuccess={setFinalizeSuccess}
    />
  );
}
