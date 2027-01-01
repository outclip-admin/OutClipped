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
  adminSuspendUser,
  adminGetCreatorApplications,
  adminUpdateCreatorApplicationStatus
} from "@/lib/api";
import { Search, X, AlertCircle } from "lucide-react";
import { AdminOverviewCards } from "@/components/admin/AdminOverviewCards";
import { AdminSidebarNav } from "@/components/admin/AdminSidebarNav";
import { AdminCreatorOperations } from "@/components/admin/AdminCreatorOperations";
import { AdminEditorDirectory } from "@/components/admin/AdminEditorDirectory";
import { AdminPayoutLedgerTable } from "@/components/admin/AdminPayoutLedgerTable";
import { AdminCreatorApplications } from "@/components/admin/AdminCreatorApplications";
import {
  AdminCampaignReviewModal,
  AdminCreatorHistoryModal,
  AdminEditorDetailModal
} from "@/components/admin/AdminDetailModals";

export default function AdminDashboard() {
  // Navigation & Tabs
  const [viewMode, setViewMode] = useState("CREATOR"); // CREATOR | EDITOR
  const [creatorTab, setCreatorTab] = useState("FUNDING"); // FUNDING | PENDING | ACTIVE | DIRECTORY | APPLICATIONS
  const [editorTab, setEditorTab] = useState("PAYOUTS"); // PAYOUTS | DIRECTORY | LEADERBOARD

  // Core Data
  const [overview, setOverview] = useState(null);
  const [creators, setCreators] = useState([]);
  const [editors, setEditors] = useState([]);
  const [fundingQueue, setFundingQueue] = useState([]);
  const [pendingCamps, setPendingCamps] = useState([]);
  const [activeCamps, setActiveCamps] = useState([]);
  const [payoutLedger, setPayoutLedger] = useState([]);
  const [creatorApplications, setCreatorApplications] = useState([]);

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
        adminGetCreatorApplications("PENDING", { forceRefresh }),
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
      setCreatorApplications(val(7, []) || []);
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

  // Creator application approve / reject
  const handleApplicationDecision = async (applicationId, status) => {
    setActionBusyId(applicationId);
    setActionError("");
    try {
      await adminUpdateCreatorApplicationStatus(applicationId, status);
      await loadData(true);
    } catch (e) {
      const detail = e?.response?.data?.detail;
      setActionError(typeof detail === "string" ? detail : "Application update failed.");
    } finally {
      setActionBusyId(null);
    }
  };

  const readyPayoutsCount = payoutLedger.filter((p) => p.status === "READY_FOR_PAYOUT").length;

  return (
      <div data-testid="admin-dashboard-page" className="space-y-5 pb-12">
        {/* HEADER SECTION */}
          <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
                <h1 className="text-[24px] font-bold leading-[1.33] text-[var(--text)]">
                  Admin Dashboard
                </h1>
                <p className="text-[14px] text-[var(--muted)] mt-1">
                  Verify UPI funding, approve campaigns, review creators &amp; editors, and settle clipper payouts.
                </p>
            </div>

            {/* VIEW SEGMENTED TOGGLE */}
              <div
                className="inline-flex p-1 rounded-[12px] border border-[var(--border)] self-start md:self-auto gap-1"
                style={{ background: "var(--elevated)" }}
              >
                <button
                  type="button"
                  onClick={() => setViewMode("CREATOR")}
                  className={`px-4 h-9 rounded-[9px] text-[13px] font-medium transition-all ${viewMode === "CREATOR"
                      ? "bg-[var(--card)] text-[var(--text)] border border-[var(--border-hover)]"
                      : "text-[var(--muted)] hover:text-[var(--text)] border border-transparent"
                    }`}
                  data-testid="toggle-creator-ops"
                >
                  Creator Operations
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("EDITOR")}
                  className={`px-4 h-9 rounded-[9px] text-[13px] font-medium transition-all ${viewMode === "EDITOR"
                      ? "bg-[var(--card)] text-[var(--text)] border border-[var(--border-hover)]"
                      : "text-[var(--muted)] hover:text-[var(--text)] border border-transparent"
                    }`}
                  data-testid="toggle-editor-ops"
                >
                  Editor Operations
                </button>
              </div>
          </header>

          {actionError && (
              <div
                className="p-3.5 rounded-[12px] border border-red-500/40 bg-red-500/10 text-red-400 text-[13px] flex items-center justify-between gap-3"
                data-testid="admin-action-error"
              >
                <div className="flex items-center gap-2">
                  <AlertCircle size={16} className="shrink-0" />
                  <span>{actionError}</span>
                </div>
                <button type="button" onClick={() => setActionError("")} className="underline font-medium shrink-0">
                  Dismiss
                </button>
              </div>
      )}

              {/* PLATFORM OVERVIEW CARDS */}
              <AdminOverviewCards overview={overview} readyPayoutsCount={readyPayoutsCount} />

              {loading ? (
                showTimeout ? (
                    <div
                      className="cp-card p-12 text-center flex flex-col items-center justify-center gap-3"
                      data-testid="admin-timeout"
                    >
                      <AlertCircle size={28} style={{ color: "var(--accent)" }} />
                      <p className="text-[16px] font-bold text-[var(--text)] cp-heading">
                        Still loading... This is taking longer than expected.
                      </p>
                      <button type="button" onClick={() => loadData(true)} className="cp-btn-primary mt-2">
                        Retry
                      </button>
                    </div>
                    ) : (
          <div className="space-y-5 animate-pulse" data-testid="admin-skeleton">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="cp-card h-28" />
              ))}
            </div>
            <div className="grid lg:grid-cols-4 gap-5">
              <div className="lg:col-span-1 cp-card h-72" />
              <div className="lg:col-span-3 cp-card h-72" />
            </div>
          </div>
        )
      ) : error ? (
        <div
          className="cp-card p-12 text-center flex flex-col items-center justify-center gap-3"
          data-testid="admin-error"
        >
          <AlertCircle size={28} style={{ color: "var(--accent)" }} />
          <p className="text-[16px] font-bold text-[var(--text)] cp-heading">{error}</p>
          <button type="button" onClick={() => loadData(true)} className="cp-btn-primary mt-2">
            Retry
          </button>
        </div>
      ) : (
        <div className="grid lg:grid-cols-4 gap-5 items-start">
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
            applicationsCount={creatorApplications.length}
          />

          {/* MAIN OPERATIONS WORKSPACE */}
          <main className="lg:col-span-3 space-y-5 min-w-0">
            {/* SEARCH / FILTER SUB-HEADER (only shown for directory views) */}
            {((viewMode === "CREATOR" && creatorTab === "DIRECTORY") ||
              (viewMode === "EDITOR" && editorTab === "DIRECTORY")) && (
              <div className="relative">
                <Search
                  size={16}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)] pointer-events-none"
                />
                <input
                  type="text"
                  placeholder="Search profiles by name or username..."
                  className="cp-input !pl-10 !pr-9"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            )}

            {/* CREATOR OPERATIONS WORKSPACE */}
            {viewMode === "CREATOR" && creatorTab === "APPLICATIONS" && (
              <AdminCreatorApplications
                applications={creatorApplications}
                actionBusyId={actionBusyId}
                handleApplicationDecision={handleApplicationDecision}
              />
            )}
            {viewMode === "CREATOR" && creatorTab !== "APPLICATIONS" && (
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
              <div className="space-y-5">
                {/* 1. Payout Ledger */}
                {editorTab === "PAYOUTS" && (
                  <div className="cp-card p-5" data-testid="payout-ledger-section">
                    <div className="mb-4">
                      <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)]">
                        Clipper Payout Ledger
                      </h2>
                      <p className="text-[13px] text-[var(--muted)] mt-0.5">
                        Transfer settled OCV rewards directly via UPI or Bank and record the outgoing UTR.
                      </p>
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
