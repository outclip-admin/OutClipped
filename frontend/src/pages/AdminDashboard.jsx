import React, { useEffect, useState, useRef } from "react";
import {
  adminGetOverview,
  adminGetCreators,
  adminGetEditors,
  adminGetPendingCampaigns,
  adminListAllCampaigns,
  adminSetCampaignStatus,
  adminFundingDecision,
  adminApprovalDecision,
  getAdminPayouts,
  markAdminPayoutPaid,
  adminSuspendUser
} from "@/lib/api";
import { Search, X, AlertCircle } from "lucide-react";
import { AdminOverviewCards } from "@/components/admin/AdminOverviewCards";
import { AdminSidebarNav } from "@/components/admin/AdminSidebarNav";
import { AdminCreatorOperations } from "@/components/admin/AdminCreatorOperations";
import { AdminEditorDirectory } from "@/components/admin/AdminEditorDirectory";
import { AdminPayoutLedgerTable } from "@/components/admin/AdminPayoutLedgerTable";
import {
  AdminCampaignReviewModal,
  AdminCreatorHistoryModal,
  AdminEditorDetailModal
} from "@/components/admin/AdminDetailModals";

export default function AdminDashboard() {
  // Navigation & Tabs
  const [viewMode, setViewMode] = useState("CREATOR"); // CREATOR | EDITOR
  const [creatorTab, setCreatorTab] = useState("FUNDING"); // FUNDING | PENDING | ACTIVE | DIRECTORY
  const [editorTab, setEditorTab] = useState("PAYOUTS"); // PAYOUTS | DIRECTORY | LEADERBOARD

  // Core Data
  const [overview, setOverview] = useState(null);
  const [creators, setCreators] = useState([]);
  const [editors, setEditors] = useState([]);
  const [fundingQueue, setFundingQueue] = useState([]);
  const [pendingCamps, setPendingCamps] = useState([]);
  const [activeCamps, setActiveCamps] = useState([]);
  const [payoutLedger, setPayoutLedger] = useState([]);

  // Loading & Busy States
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState("");
  const [actionBusyId, setActionBusyId] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");

  const timer5000 = useRef(null);

  // Modals / Details Views
  const [selectedCampaign, setSelectedCampaign] = useState(null);
  const [selectedEditor, setSelectedEditor] = useState(null);
  const [selectedCreator, setSelectedCreator] = useState(null);

  // Leaderboard filters
  const [leaderboardRankBy, setLeaderboardRankBy] = useState("earnings"); // earnings | points

  // Load everything initial or on refresh
  const loadData = async (forceRefresh = false) => {
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowTimeout(false);
    setError(null);

    timer5000.current = setTimeout(() => setShowTimeout(true), 5000);

    try {
      const results = await Promise.allSettled([
        adminGetOverview({ forceRefresh }),
        adminGetCreators({ forceRefresh }),
        adminGetEditors({ forceRefresh }),
        adminListAllCampaigns("ACTIVE", { forceRefresh }),
        adminListAllCampaigns("AWAITING_FUNDING", { forceRefresh }),
        adminGetPendingCampaigns({ forceRefresh }),
        getAdminPayouts(null, { forceRefresh }),
      ]);
      const val = (idx, fallback) => (results[idx].status === "fulfilled" ? results[idx].value : fallback);
      if (results.every((r) => r.status === "rejected")) {
        throw results[0].reason || new Error("All admin requests failed");
      }
      setOverview(val(0, null));
      setCreators(val(1, []) || []);
      setEditors(val(2, []) || []);
      setActiveCamps(val(3, []) || []);
      setFundingQueue(val(4, []) || []);
      setPendingCamps(val(5, []) || []);
      setPayoutLedger(val(6, []) || []);
    } catch (e) {
      console.error("Failed to load admin data", e);
      setError("Failed to load platform control panel. Please try again.");
    } finally {
      if (timer5000.current) clearTimeout(timer5000.current);
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    return () => {
      if (timer5000.current) clearTimeout(timer5000.current);
    };
  }, []);

  // Direct UPI Funding Confirmation / Rejection
  const handleFundingDecision = async (id, decision) => {
    setActionBusyId(id);
    setActionError("");
    try {
      await adminFundingDecision(id, decision);
      await loadData(true);
    } catch (e) {
      const detail = e?.response?.data?.detail;
      setActionError(typeof detail === "string" ? detail : "Funding verification action failed.");
    } finally {
      setActionBusyId(null);
    }
  };

  // Campaign Approval/Rejection
  const handleCampaignApproval = async (id, decision) => {
    setActionBusyId(id);
    setActionError("");
    try {
      await adminApprovalDecision(id, decision);
      await loadData(true);
    } catch (e) {
      const detail = e?.response?.data?.detail;
      setActionError(typeof detail === "string" ? detail : "Approval action failed.");
    } finally {
      setActionBusyId(null);
    }
  };

  // Campaign pause / cancel
  const handleCampaignStatus = async (id, newStatus) => {
    setActionBusyId(id);
    setActionError("");
    try {
      await adminSetCampaignStatus(id, newStatus);
      await loadData(true);
    } catch (e) {
      const detail = e?.response?.data?.detail;
      setActionError(typeof detail === "string" ? detail : "Status change failed.");
    } finally {
      setActionBusyId(null);
    }
  };

  // Mark Payout Ledger Row Paid with outgoing UTR
  const handleMarkPayoutPaid = async (payoutId, payoutUtr) => {
    setActionBusyId(payoutId);
    setActionError("");
    try {
      await markAdminPayoutPaid(payoutId, payoutUtr);
      await loadData(true);
    } finally {
      setActionBusyId(null);
    }
  };

  // Suspend Creator / Editor
  const handleSuspendUser = async (userId) => {
    if (!window.confirm("Are you sure you want to suspend this user?")) return;
    setActionBusyId(userId);
    setActionError("");
    try {
      const res = await adminSuspendUser(userId);
      alert(res.message || "User suspended successfully!");
    } catch (e) {
      const detail = e?.response?.data?.detail;
      setActionError(typeof detail === "string" ? detail : "Suspend action failed.");
    } finally {
      setActionBusyId(null);
    }
  };

  const readyPayoutsCount = payoutLedger.filter((p) => p.status === "READY_FOR_PAYOUT").length;

  return (
    <div data-testid="admin-dashboard-page" className="max-w-7xl mx-auto pb-20">
      {/* HEADER SECTION */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-10">
        <div>
          <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">ADMINISTRATIVE PANEL</p>
          <h1 className="font-display text-4xl md:text-5xl font-black mt-1">
            Admin <span className="text-white bg-black px-2 pb-1 rounded">Dashboard</span>.
          </h1>
        </div>

        {/* VIEW SEGMENTED TOGGLE */}
        <div className="flex bg-[#F3F4F6] p-1 border-2 border-black rounded-full max-w-sm self-start md:self-auto shadow-[4px_4px_0_0_#000]">
          <button
            onClick={() => setViewMode("CREATOR")}
            className={`px-4 py-2 rounded-full font-bold text-sm tracking-wider transition-all ${viewMode === "CREATOR"
              ? "bg-black text-[#2CFF05]"
              : "text-gray-500 hover:text-black"
              }`}
            data-testid="toggle-creator-ops"
          >
            Creator Operations
          </button>
          <button
            onClick={() => setViewMode("EDITOR")}
            className={`px-4 py-2 rounded-full font-bold text-sm tracking-wider transition-all ${viewMode === "EDITOR"
              ? "bg-black text-[#2CFF05]"
              : "text-gray-500 hover:text-black"
              }`}
            data-testid="toggle-editor-ops"
          >
            Editor Operations
          </button>
        </div>
      </header>

      {actionError && (
        <div className="mb-6 p-4 rounded-xl bg-red-50 border-2 border-red-500 text-red-700 font-mono text-xs flex items-center justify-between gap-3" data-testid="admin-action-error">
          <div className="flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{actionError}</span>
          </div>
          <button onClick={() => setActionError("")} className="underline font-bold shrink-0">Dismiss</button>
        </div>
      )}

      {/* PLATFORM OVERVIEW CARDS */}
      <AdminOverviewCards overview={overview} readyPayoutsCount={readyPayoutsCount} />

      {loading ? (
        showTimeout ? (
          <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center animate-fade-in" data-testid="admin-timeout">
            <AlertCircle size={36} className="text-[#BF00FF] mb-3 animate-bounce" />
            <p className="font-display text-lg font-black text-black">Still loading... This is taking longer than expected.</p>
            <button onClick={() => loadData(true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
          </div>
        ) : (
          <div className="space-y-8 animate-pulse animate-fade-in p-6" data-testid="admin-skeleton">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="oc-card h-24 bg-gray-100 border border-gray-200" />
              ))}
            </div>
            <div className="grid lg:grid-cols-4 gap-8">
              <div className="lg:col-span-1 h-80 bg-gray-100 rounded-xl" />
              <div className="lg:col-span-3 h-80 bg-gray-100 rounded-xl" />
            </div>
          </div>
        )
      ) : error ? (
        <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center animate-fade-in" data-testid="admin-error">
          <AlertCircle size={36} className="text-[#BF00FF] mb-3" />
          <p className="font-display text-lg font-black text-black">{error}</p>
          <button onClick={() => loadData(true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
        </div>
      ) : (
        <div className="grid lg:grid-cols-4 gap-8">
          {/* TAB SIDE NAVIGATION */}
          <AdminSidebarNav
            viewMode={viewMode}
            creatorTab={creatorTab}
            setCreatorTab={setCreatorTab}
            editorTab={editorTab}
            setEditorTab={setEditorTab}
            fundingQueueCount={fundingQueue.length}
            pendingCampsCount={pendingCamps.length}
            activeCampsCount={activeCamps.length}
            readyPayoutsCount={readyPayoutsCount}
          />

          {/* MAIN OPERATIONS WORKSPACE */}
          <main className="lg:col-span-3 space-y-6">
            {/* SEARCH / FILTER SUB-HEADER (only shown for directory views) */}
            {((viewMode === "CREATOR" && creatorTab === "DIRECTORY") ||
              (viewMode === "EDITOR" && editorTab === "DIRECTORY")) && (
                <div className="flex items-center gap-3 bg-white p-3 border-2 border-black rounded-xl">
                  <Search size={18} className="text-[#2D2D2D]" />
                  <input
                    type="text"
                    placeholder="Search profiles by name or username..."
                    className="flex-1 outline-none text-sm font-medium"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  {searchQuery && (
                    <button onClick={() => setSearchQuery("")} className="p-1 hover:bg-gray-100 rounded">
                      <X size={14} />
                    </button>
                  )}
                </div>
              )}

            {/* CREATOR OPERATIONS WORKSPACE */}
            {viewMode === "CREATOR" && (
              <AdminCreatorOperations
                creatorTab={creatorTab}
                fundingQueue={fundingQueue}
                pendingCamps={pendingCamps}
                activeCamps={activeCamps}
                creators={creators}
                searchQuery={searchQuery}
                actionBusyId={actionBusyId}
                setSelectedCampaign={setSelectedCampaign}
                setSelectedCreator={setSelectedCreator}
                handleFundingDecision={handleFundingDecision}
                handleCampaignApproval={handleCampaignApproval}
                handleCampaignStatus={handleCampaignStatus}
                handleSuspendUser={handleSuspendUser}
              />
            )}

            {/* EDITOR OPERATIONS WORKSPACE */}
            {viewMode === "EDITOR" && (
              <div className="space-y-6">
                {/* 1. Payout Ledger */}
                {editorTab === "PAYOUTS" && (
                  <div className="oc-card" data-testid="payout-ledger-section">
                    <div className="mb-4">
                      <h2 className="font-display text-2xl font-black">Clipper Payout Ledger</h2>
                      <p className="text-xs text-gray-500 mt-0.5">Transfer settled OCV rewards directly via UPI or Bank and record the outgoing UTR.</p>
                    </div>
                    <AdminPayoutLedgerTable
                      payouts={payoutLedger}
                      onMarkPaid={handleMarkPayoutPaid}
                      busyPayoutId={actionBusyId}
                    />
                  </div>
                )}

                {/* 2 & 3. Editor Directory & Leaderboard */}
                <AdminEditorDirectory
                  editorTab={editorTab}
                  editors={editors}
                  searchQuery={searchQuery}
                  setSelectedEditor={setSelectedEditor}
                  handleSuspendUser={handleSuspendUser}
                  leaderboardRankBy={leaderboardRankBy}
                  setLeaderboardRankBy={setLeaderboardRankBy}
                />
              </div>
            )}
          </main>
        </div>
      )}

      {/* MODALS */}
      <AdminCampaignReviewModal
        selectedCampaign={selectedCampaign}
        setSelectedCampaign={setSelectedCampaign}
        handleCampaignApproval={handleCampaignApproval}
        handleFundingDecision={handleFundingDecision}
      />

      <AdminCreatorHistoryModal
        selectedCreator={selectedCreator}
        setSelectedCreator={setSelectedCreator}
        handleSuspendUser={handleSuspendUser}
      />

      <AdminEditorDetailModal
        selectedEditor={selectedEditor}
        setSelectedEditor={setSelectedEditor}
        handleSuspendUser={handleSuspendUser}
      />
    </div>
  );
}
