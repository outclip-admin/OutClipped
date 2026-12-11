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
        <div className="w-10 h-10 border-4 border-black border-t-[#2CFF05] rounded-full animate-spin mb-4" />
        <p className="font-mono text-sm tracking-widest text-[#2D2D2D]">LOADING WORKSPACE...</p>
      </div>
    );
  }

  if (finalizing) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh]" data-testid="finalizing-state">
        <div className="w-10 h-10 border-4 border-black border-t-[#BF00FF] rounded-full animate-spin mb-4" />
        <h2 className="font-display text-2xl font-black text-black">Finalizing Settlement...</h2>
        <p className="font-mono text-sm text-[#2D2D2D] mt-2">Recording immutable Payout Ledger entries for approved clippers. Please wait...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="oc-card border-red-500 bg-red-50/10 text-red-500 p-6 rounded-xl flex items-center gap-4" data-testid="error-state">
        <AlertTriangle size={24} />
        <div>
          <h3 className="font-bold">Error</h3>
          <p className="text-sm mt-1">{error}</p>
          <button onClick={() => selectedCampId ? loadWorkspace(selectedCampId, true) : (activeTab === "PENDING" ? loadCampaigns(true) : loadReports(true))} className="mt-3 oc-btn oc-btn-secondary text-xs">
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
      <div data-testid="settlement-workspace" className="space-y-6 sm:space-y-8">
        {finalizeSuccess && (
          <div className="p-6 border-4 border-black rounded-2xl bg-[#D2FFC4] flex flex-col md:flex-row items-center justify-between gap-6 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]" data-testid="finalize-success-banner">
            <div>
              <h2 className="font-display font-black text-black text-2xl">Settlement Completed</h2>
              <p className="text-sm font-semibold text-zinc-700 mt-2">Payout Ledger Entries Created (Ready for Payout)</p>
              <p className="text-xs text-zinc-500 mt-1 font-mono">Settlement ID: {finalizeResult?.settlement_id} | Total Paid: ₹{fmt(finalizeResult?.total_paid)}</p>
            </div>
            <button
              onClick={() => setFinalizeSuccess(false)}
              className="oc-btn oc-btn-primary font-bold text-black border-2 border-black bg-white hover:bg-zinc-100"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="flex items-center justify-between gap-4">
          <button onClick={() => { setSelectedCampId(null); setFinalizeSuccess(false); }} className="flex items-center gap-2 text-sm font-semibold hover:text-[#2CFF05] transition-colors" data-testid="back-to-list-btn">
            <ArrowLeft size={16} /> Back to settlements list
          </button>

          {!isReadOnly && (
            <button
              onClick={() => setShowConfirmModal(true)}
              disabled={hasPendingEditors || hasDiscrepancy || busy}
              className="oc-btn oc-btn-primary font-bold text-black border-2 border-black bg-[#BF00FF] hover:bg-[#a600e0] disabled:bg-zinc-300 disabled:text-zinc-500 disabled:border-zinc-400 disabled:cursor-not-allowed shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
              data-testid="finalize-settlement-btn"
            >
              Finalize Settlement
            </button>
          )}
        </div>

        {/* LOCK BANNER */}
        {isReadOnly && (
          <div className="p-4 border-2 border-black rounded-lg bg-[#FAF0FF] flex items-center justify-between shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]" data-testid="settlement-completed-banner">
            <div>
              <p className="font-display font-black text-black text-base">Settlement Completed</p>
              <p className="text-sm text-[#2D2D2D] mt-1">This campaign has been settled and finalized. All review actions are locked.</p>
            </div>
            <span className="inline-block px-3 py-1 font-mono font-bold text-xs uppercase bg-[#2CFF05] text-black border border-black rounded shadow-[1px_1px_0px_0px_rgba(0,0,0,1)]">
              Read Only
            </span>
          </div>
        )}

        {/* CAMPAIGN OVERVIEW */}
        <div className="oc-card" data-testid="campaign-overview">
          <header className="mb-6 min-w-0">
            <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">WORKSPACE</p>
            <h2 className="font-display text-3xl font-black mt-1 break-words [overflow-wrap:anywhere]" data-testid="workspace-title">{campaign.title}</h2>
            <p className="text-sm text-[#2D2D2D] mt-1 truncate">Creator: <span className="font-bold" data-testid="workspace-creator">{campaign.creator_name}</span></p>
          </header>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            <div>
              <p className="text-xs text-zinc-400 font-mono">CAMPAIGN BUDGET</p>
              <p className="text-2xl font-black mt-1" data-testid="workspace-budget">₹{fmt(campaign.bounty_pool)}</p>
            </div>
            <div>
              <p className="text-xs text-zinc-400 font-mono">TARGET OCV</p>
              <p className="text-2xl font-black mt-1" data-testid="workspace-target-ocv">{fmt(campaign.target_ocv)}</p>
            </div>
            <div>
              <p className="text-xs text-zinc-400 font-mono">GENERATED OCV</p>
              <p className="text-2xl font-black mt-1 text-[#2CFF05]" data-testid="workspace-generated-ocv">{fmtOcv(campaign.total_ocv)}</p>
            </div>
            <div>
              <p className="text-xs text-zinc-400 font-mono">COMPLETION</p>
              <p className="text-2xl font-black mt-1" data-testid="workspace-completion">{campaign.completion_pct}%</p>
            </div>

            <div className="border-t border-[#2D2D2D] pt-4 col-span-2 md:col-span-4 grid grid-cols-2 md:grid-cols-4 gap-6">
              <div>
                <p className="text-xs text-zinc-400 font-mono">TOTAL EDITORS</p>
                <p className="text-lg font-bold mt-1" data-testid="workspace-editors-count">{campaign.total_editors}</p>
              </div>
              <div>
                <p className="text-xs text-green-400 font-mono">APPROVED</p>
                <p className="text-lg font-bold mt-1 text-green-400" data-testid="workspace-approved-count">{campaign.approved_editors}</p>
              </div>
              <div>
                <p className="text-xs text-red-400 font-mono">REJECTED</p>
                <p className="text-lg font-bold mt-1 text-red-400" data-testid="workspace-rejected-count">{campaign.rejected_editors}</p>
              </div>
              <div>
                <p className="text-xs text-amber-400 font-mono">PENDING REVIEW</p>
                <p className="text-lg font-bold mt-1 text-amber-400" data-testid="workspace-pending-count">{campaign.pending_reviews}</p>
              </div>
            </div>
          </div>
        </div>

        {/* REVIEW SUMMARY CARD */}
        <div className="oc-card border-l-4 border-l-[#BF00FF] space-y-6" data-testid="review-summary-card">
          <header>
            <p className="font-mono text-xs tracking-[0.3em] text-[#BF00FF]">REVIEW SUMMARY</p>
            <h3 className="font-display text-xl font-bold mt-1">Settlement Payout Verification</h3>
          </header>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-6 border-t border-[#2D2D2D] pt-4">
            <div>
              <p className="text-xs text-zinc-400 font-mono">CAMPAIGN BUDGET</p>
              <p className="text-xl font-black mt-1" data-testid="summary-budget">₹{fmt(campaign.bounty_pool)}</p>
            </div>
            <div>
              <p className="text-xs text-zinc-400 font-mono">TARGET OCV</p>
              <p className="text-xl font-black mt-1" data-testid="summary-target-ocv">{fmt(campaign.target_ocv)}</p>
            </div>
            <div>
              <p className="text-xs text-zinc-400 font-mono">GENERATED OCV</p>
              <p className="text-xl font-black mt-1 text-[#2CFF05]" data-testid="summary-generated-ocv">{fmtOcv(campaign.total_ocv)}</p>
            </div>
            <div>
              <p className="text-xs text-zinc-400 font-mono">EDITORS</p>
              <p className="text-xl font-black mt-1" data-testid="summary-editors">{campaign.total_editors}</p>
            </div>
            <div>
              <p className="text-xs text-green-400 font-mono">APPROVED</p>
              <p className="text-xl font-black mt-1 text-green-400" data-testid="summary-approved">{campaign.approved_editors}</p>
            </div>
            <div>
              <p className="text-xs text-red-400 font-mono">REJECTED</p>
              <p className="text-xl font-black mt-1 text-red-400" data-testid="summary-rejected">{campaign.rejected_editors}</p>
            </div>
            <div>
              <p className="text-xs text-amber-400 font-mono">PENDING REVIEW</p>
              <p className="text-xl font-black mt-1 text-amber-400" data-testid="summary-pending">{campaign.pending_reviews}</p>
            </div>
            <div>
              <p className="text-xs text-green-400 font-mono font-bold">APPROVED REWARD</p>
              <p className="text-xl font-black mt-1 text-green-400" data-testid="summary-approved-reward">₹{fmt(approvedReward)}</p>
            </div>
            <div>
              <p className="text-xs text-red-400 font-mono font-bold">REJECTED REWARD</p>
              <p className="text-xl font-black mt-1 text-red-400" data-testid="summary-rejected-reward">₹{fmt(rejectedReward)}</p>
            </div>
            <div>
              <p className="text-xs text-[#BF00FF] font-mono font-bold">TOTAL REWARD</p>
              <p className="text-xl font-black mt-1 text-[#BF00FF]" data-testid="summary-total-reward">₹{fmt(totalReward)}</p>
            </div>
          </div>
        </div>

        {/* SETTLEMENT PREVIEW CARD */}
        <div className="oc-card bg-zinc-50 border-2 border-black p-5 rounded-xl shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]" data-testid="settlement-preview">
          <header className="mb-4">
            <p className="font-mono text-xs tracking-[0.3em] text-zinc-500">PRE-SETTLEMENT VALIDATION</p>
            <h3 className="font-display text-lg font-black mt-1">Settlement Preview</h3>
          </header>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-4 font-mono text-sm">
            <div>
              <p className="text-xs text-zinc-500 uppercase font-bold">Campaign Budget</p>
              <p className="font-black text-black text-lg mt-1" data-testid="preview-budget">₹{fmt(campaignBudget)}</p>
            </div>
            <div>
              <p className="text-xs text-zinc-500 uppercase font-bold">Approved Reward</p>
              <p className="font-black text-green-600 text-lg mt-1" data-testid="preview-approved">₹{fmt(approvedReward)}</p>
            </div>
            <div>
              <p className="text-xs text-zinc-500 uppercase font-bold">Rejected Reward</p>
              <p className="font-black text-red-600 text-lg mt-1" data-testid="preview-rejected">₹{fmt(rejectedReward)}</p>
            </div>
            <div>
              <p className="text-xs text-zinc-500 uppercase font-bold">Payout Ledger Total</p>
              <p className="font-black text-[#BF00FF] text-lg mt-1" data-testid="preview-wallet-credit">₹{fmt(ledgerPayoutTotal)}</p>
            </div>
            <div>
              <p className="text-xs text-zinc-500 uppercase font-bold">Difference</p>
              <p className={`font-black text-lg mt-1 ${hasDiscrepancy ? "text-red-600 animate-pulse" : "text-zinc-600"}`} data-testid="preview-difference">
                ₹{discrepancy.toFixed(2)}
              </p>
            </div>
          </div>

          {hasDiscrepancy && (
            <div className="p-4 border-2 border-red-500 rounded-lg bg-red-50 text-red-700 flex items-center gap-3 mt-4" data-testid="discrepancy-error-banner">
              <AlertTriangle size={20} className="text-red-500 flex-shrink-0" />
              <div>
                <p className="font-bold">Budget Allocation Discrepancy Detected</p>
                <p className="text-xs mt-0.5">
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

        {/* FINALIZE CONFIRMATION MODAL (preserved untouched in CampaignSettlementDashboard.jsx) */}
        {showConfirmModal && (
          <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="confirm-settlement-modal">
            <div className="bg-white text-black w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border-4 border-black p-6 relative shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
              <h2 className="font-display text-2xl font-black mb-1">Finalize Settlement</h2>
              <p className="text-sm font-semibold text-zinc-700 mb-4">You are about to permanently settle this campaign.</p>

              <div className="space-y-3 text-sm text-[#2D2D2D] mb-6">
                <p className="font-bold">This action will:</p>
                <ul className="list-disc list-inside space-y-1 pl-1 font-semibold">
                  <li>Create immutable Payout Ledger rows (READY FOR PAYOUT)</li>
                  <li>Mark the campaign as COMPLETED</li>
                  <li>Lock further review changes</li>
                  <li>Generate the permanent settlement report</li>
                </ul>
                <p className="font-bold text-red-500 mt-4">This action cannot be undone.</p>
              </div>

              <div className="flex gap-3 justify-end">
                <button
                  onClick={() => setShowConfirmModal(false)}
                  className="oc-btn oc-btn-ghost flex-1 text-black font-bold border-2 border-black"
                  data-testid="cancel-finalize-btn"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    setShowConfirmModal(false);
                    handleFinalize();
                  }}
                  className="oc-btn oc-btn-primary flex-1 font-bold text-black border-2 border-black bg-[#BF00FF] hover:bg-[#a600e0]"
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
