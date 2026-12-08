import React, { useEffect, useState } from "react";
import {
  adminListSettlements,
  adminGetSettlementWorkspace,
  adminReviewEditor,
  adminReviewClip,
  adminFinalizeSettlement,
  adminListSettlementReports
} from "@/lib/api";
import {
  ArrowLeft,
  Trophy,
  User,
  Users,
  Wallet,
  Play,
  Check,
  X,
  Eye,
  AlertTriangle,
  Award,
  Clock,
  ExternalLink
} from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtOcv = (n) => n !== undefined && n !== null ? Number(n).toFixed(2) : "0.00";

const REJECTION_REASONS = [
  "Duplicate Upload",
  "Artificial Views",
  "Wrong Campaign",
  "Spam",
  "Copyright",
  "Other"
];

// Custom Avatar component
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
  const initials = name ? name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() : '?';
  return (
    <div 
      className="w-8 h-8 rounded-full border border-black bg-zinc-800 flex items-center justify-center font-bold text-xs font-mono text-zinc-300"
      data-testid="editor-avatar-placeholder"
    >
      {initials}
    </div>
  );
};

export default function CampaignSettlementDashboard() {
  const [campaigns, setCampaigns] = useState([]);
  const [selectedCampId, setSelectedCampId] = useState(null);
  const [workspace, setWorkspace] = useState(null);
  
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  
  // Expanded editor IDs for View Uploads
  const [expandedEditors, setExpandedEditors] = useState({});

  // Rejection modal state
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
    setExpandedEditors(prev => ({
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
        <p className="font-mono text-sm text-[#2D2D2D] mt-2">Processing atomic transfers to editor wallets. Please wait...</p>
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
    
    const approvedReward = editors.filter(e => e.review_status === "APPROVED").reduce((sum, e) => sum + (e.expected_reward || 0), 0);
    const rejectedReward = editors.filter(e => e.review_status === "REJECTED").reduce((sum, e) => sum + (e.expected_reward || 0), 0);
    const totalReward = approvedReward + rejectedReward;
    
    const hasPendingEditors = editors.some(e => e.review_status === "PENDING");
    const campaignBudget = campaign.bounty_pool || 0;
    const totalAllocated = approvedReward + rejectedReward;
    const walletCredit = approvedReward;
    const discrepancy = Math.abs(campaignBudget - totalAllocated);
    const hasDiscrepancy = discrepancy > 0.05;

    return (
      <div data-testid="settlement-workspace" className="space-y-6 sm:space-y-8">
        {finalizeSuccess && (
          <div className="p-6 border-4 border-black rounded-2xl bg-[#D2FFC4] flex flex-col md:flex-row items-center justify-between gap-6 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]" data-testid="finalize-success-banner">
            <div>
              <h2 className="font-display font-black text-black text-2xl">Settlement Completed</h2>
              <p className="text-sm font-semibold text-zinc-700 mt-2">Wallets Credited Successfully</p>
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
              <p className="text-xs text-zinc-500 uppercase font-bold">Wallet Credit</p>
              <p className="font-black text-[#BF00FF] text-lg mt-1" data-testid="preview-wallet-credit">₹{fmt(walletCredit)}</p>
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
                  <th className="py-3 px-4 text-center">Wallet Status</th>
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

        {/* REJECTION MODAL */}
        {(rejectingEditorId || rejectingClipId) && (
          <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="rejection-modal">
            <div className="bg-white text-black w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border-4 border-black p-6 relative shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
              <h2 className="font-display text-2xl font-black mb-1">
                {rejectingClipId ? "Reject Submitted Clip" : "Reject Editor Contribution"}
              </h2>
              <p className="text-xs text-gray-500 mb-4">
                {rejectingClipId
                  ? "Select a reason to reject this clip and exclude its OCV from settlement."
                  : "Select a reason to record this rejection and block editor payout."}
              </p>
              
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-mono font-bold text-gray-700 uppercase mb-1">REJECTION REASON</label>
                  <select 
                    value={selectedReason} 
                    onChange={(e) => setSelectedReason(e.target.value)} 
                    className="w-full p-2.5 rounded-lg border-2 border-black font-mono text-sm focus:outline-none"
                    data-testid="rejection-reason-select"
                  >
                    <option value="">-- Choose Reason --</option>
                    {REJECTION_REASONS.map(r => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>

                {selectedReason === "Other" && (
                  <div>
                    <label className="block text-xs font-mono font-bold text-gray-700 uppercase mb-1">CUSTOM REASON DESCRIPTION</label>
                    <textarea
                      value={customReason}
                      onChange={(e) => setCustomReason(e.target.value)}
                      placeholder="Type rejection description..."
                      rows={3}
                      className="w-full p-2.5 rounded-lg border-2 border-black font-mono text-sm focus:outline-none resize-none"
                      data-testid="custom-reason-input"
                    />
                  </div>
                )}

                <div className="flex gap-3 justify-end pt-2">
                  <button 
                    onClick={closeRejectModal} 
                    disabled={busy} 
                    className="oc-btn oc-btn-ghost flex-1 text-black font-bold border-2 border-black"
                    data-testid="cancel-reject-btn"
                  >
                    Cancel
                  </button>
                  <button 
                    onClick={handleRejectConfirm} 
                    disabled={busy || !selectedReason} 
                    className="oc-btn oc-btn-primary flex-1 font-bold text-black border-2 border-black bg-red-500 hover:bg-red-600 disabled:bg-zinc-300 disabled:text-zinc-500 disabled:cursor-not-allowed"
                    data-testid="confirm-reject-btn"
                  >
                    {busy ? "Rejecting..." : "Confirm Reject"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* FINALIZE CONFIRMATION MODAL */}
        {showConfirmModal && (
          <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="confirm-settlement-modal">
            <div className="bg-white text-black w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border-4 border-black p-6 relative shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
              <h2 className="font-display text-2xl font-black mb-1">Finalize Settlement</h2>
              <p className="text-sm font-semibold text-zinc-700 mb-4">You are about to permanently settle this campaign.</p>
              
              <div className="space-y-3 text-sm text-[#2D2D2D] mb-6">
                <p className="font-bold">This action will:</p>
                <ul className="list-disc list-inside space-y-1 pl-1 font-semibold">
                  <li>Credit approved editors' wallets</li>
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

  // --- LIST VIEW ---
  const renderTabs = () => {
    return (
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
    );
  };

  const renderReportsList = () => {
    if (reports.length === 0) {
      return (
        <div className="oc-card py-16 text-center text-zinc-500 rounded-xl border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]" data-testid="empty-reports-state">
          <Award size={48} className="mx-auto mb-4 text-[#2D2D2D] opacity-40" />
          <h3 className="font-bold text-lg text-black">No finalized settlement reports</h3>
          <p className="text-sm mt-1 max-w-sm mx-auto text-zinc-600">
            Reports will appear here permanently once you finalize campaign settlements.
          </p>
        </div>
      );
    }

    return (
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
    );
  };

  return (
    <div data-testid="campaign-settlements-list" className="space-y-6 sm:space-y-8">
      <header>
        <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">ADMIN SETTLEMENTS</p>
        <h1 className="font-display text-4xl md:text-5xl font-black mt-1">Review Settlements</h1>
        <p className="text-sm text-[#2D2D2D] mt-3 max-w-xl">
          Inspect campaign stats and approve editor payouts for campaigns awaiting final settlements.
        </p>
      </header>

      {renderTabs()}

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
              const hasStarted = (camp.approved_editors > 0 || camp.rejected_editors > 0);
              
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
      ) : (
        renderReportsList()
      )}
    </div>
  );
}
