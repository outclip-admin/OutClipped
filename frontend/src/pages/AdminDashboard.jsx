import React, { useEffect, useState, useRef } from "react";
import {
  adminGetOverview,
  adminGetCreators,
  adminGetEditors,
  adminGetPendingCampaigns,
  adminListAllCampaigns,
  adminSetCampaignStatus,
  adminApprovalDecision,
  adminListWithdrawalRequests,
  adminSetWithdrawalStatus,
  adminSuspendUser
} from "@/lib/api";
import { Search, X, AlertCircle } from "lucide-react";
import { AdminOverviewCards } from "@/components/admin/AdminOverviewCards";
import { AdminSidebarNav } from "@/components/admin/AdminSidebarNav";
import { AdminCreatorOperations } from "@/components/admin/AdminCreatorOperations";
import { AdminEditorDirectory } from "@/components/admin/AdminEditorDirectory";
import {
  AdminCampaignReviewModal,
  AdminCreatorHistoryModal,
  AdminEditorDetailModal
} from "@/components/admin/AdminDetailModals";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtDate = (iso) => {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

export default function AdminDashboard() {
  // Navigation & Tabs
  const [viewMode, setViewMode] = useState("CREATOR"); // CREATOR | EDITOR
  const [creatorTab, setCreatorTab] = useState("PENDING"); // PENDING | ACTIVE | DIRECTORY
  const [editorTab, setEditorTab] = useState("WITHDRAWALS"); // WITHDRAWALS | DIRECTORY | LEADERBOARD

  // Core Data
  const [overview, setOverview] = useState(null);
  const [creators, setCreators] = useState([]);
  const [editors, setEditors] = useState([]);
  const [pendingCamps, setPendingCamps] = useState([]);
  const [activeCamps, setActiveCamps] = useState([]);
  const [withdrawalRequests, setWithdrawalRequests] = useState([]);

  // Loading & Busy States
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);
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
      const [over, crs, eds, acs, wds, pendingRes] = await Promise.all([
        adminGetOverview({ forceRefresh }),
        adminGetCreators({ forceRefresh }),
        adminGetEditors({ forceRefresh }),
        adminListAllCampaigns("ACTIVE", { forceRefresh }),
        adminListWithdrawalRequests("PENDING"),
        adminGetPendingCampaigns({ forceRefresh })
      ]);
      setOverview(over);
      setCreators(crs);
      setEditors(eds);
      setActiveCamps(acs);
      setWithdrawalRequests(wds);
      setPendingCamps(pendingRes);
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
  }, []);

  // Campaign Approval/Rejection
  const handleCampaignApproval = async (id, decision) => {
    setActionBusyId(id);
    try {
      await adminApprovalDecision(id, decision);
      await loadData(true);
    } catch (e) {
      alert(e.response?.data?.detail || "Action failed");
    } finally {
      setActionBusyId(null);
    }
  };

  // Campaign pause / cancel
  const handleCampaignStatus = async (id, newStatus) => {
    setActionBusyId(id);
    try {
      await adminSetCampaignStatus(id, newStatus);
      await loadData(true);
    } catch (e) {
      alert(e.response?.data?.detail || "Action failed");
    } finally {
      setActionBusyId(null);
    }
  };

  // Withdrawal approve / reject (preserved untouched in AdminDashboard.jsx)
  const handleWithdrawal = async (requestId, status) => {
    setActionBusyId(requestId);
    try {
      await adminSetWithdrawalStatus(requestId, status);
      await loadData();
    } catch (e) {
      alert(e.response?.data?.detail || "Action failed");
    } finally {
      setActionBusyId(null);
    }
  };

  // Suspend Creator / Editor
  const handleSuspendUser = async (userId) => {
    if (!window.confirm("Are you sure you want to suspend this user?")) return;
    setActionBusyId(userId);
    try {
      const res = await adminSuspendUser(userId);
      alert(res.message || "User suspended successfully!");
    } catch (e) {
      alert(e.response?.data?.detail || "Action failed");
    } finally {
      setActionBusyId(null);
    }
  };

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

      {/* PLATFORM OVERVIEW CARDS */}
      <AdminOverviewCards overview={overview} />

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
              {[1, 2, 3, 4].map(i => (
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
            pendingCampsCount={pendingCamps.length}
            activeCampsCount={activeCamps.length}
            withdrawalRequestsCount={withdrawalRequests.length}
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
                pendingCamps={pendingCamps}
                activeCamps={activeCamps}
                creators={creators}
                searchQuery={searchQuery}
                actionBusyId={actionBusyId}
                setSelectedCampaign={setSelectedCampaign}
                setSelectedCreator={setSelectedCreator}
                handleCampaignApproval={handleCampaignApproval}
                handleCampaignStatus={handleCampaignStatus}
                handleSuspendUser={handleSuspendUser}
              />
            )}

            {/* EDITOR OPERATIONS WORKSPACE */}
            {viewMode === "EDITOR" && (
              <div className="space-y-6">
                {/* 1. Withdrawal Requests (kept in-place in AdminDashboard.jsx) */}
                {editorTab === "WITHDRAWALS" && (
                  <div className="oc-card" data-testid="withdrawal-requests-section">
                    <h2 className="font-display text-2xl font-black mb-4">Pending withdrawals</h2>
                    {withdrawalRequests.length === 0 ? (
                      <p className="text-sm text-gray-500 py-10 text-center font-mono">NO PENDING PAYOUT REQUESTS</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse" data-testid="withdrawals-table">
                          <thead>
                            <tr className="border-b-2 border-black font-mono text-[9px] tracking-wider text-[#2D2D2D]">
                              <th className="pb-3">EDITOR</th>
                              <th className="pb-3 text-right">AMOUNT</th>
                              <th className="pb-3 text-center">REQUEST DATE</th>
                              <th className="pb-3 text-center">STATUS</th>
                              <th className="pb-3 text-right">ACTIONS</th>
                            </tr>
                          </thead>
                          <tbody>
                            {withdrawalRequests.map((r) => (
                              <tr key={r.request_id} className="border-b border-gray-100 hover:bg-gray-50/50" data-testid={`withdrawal-row-${r.request_id}`}>
                                <td className="py-4 font-bold text-sm min-w-[180px] max-w-[240px]">
                                  <span className="block truncate">{r.editor_name}</span>
                                  <span className="font-mono text-xs font-normal text-gray-400 block truncate">@{r.editor_username}</span>
                                </td>
                                <td className="py-4 text-right font-display font-bold text-sm">₹{fmt(r.amount)}</td>
                                <td className="py-4 text-center font-mono text-[11px] text-gray-500">{fmtDate(r.created_at)}</td>
                                <td className="py-4 text-center">
                                  <span className="oc-chip bg-amber-100 text-amber-700 text-[10px] tracking-wide py-0.5">{r.status}</span>
                                </td>
                                <td className="py-4 text-right">
                                  <div className="flex gap-2 justify-end">
                                    <button
                                      disabled={actionBusyId !== null}
                                      onClick={() => handleWithdrawal(r.request_id, "PAID")}
                                      className="p-1 px-3 bg-[#2CFF05] text-black border border-black font-bold text-xs rounded hover:brightness-105"
                                      data-testid={`approve-wd-btn-${r.request_id}`}
                                    >
                                      Approve
                                    </button>
                                    <button
                                      disabled={actionBusyId !== null}
                                      onClick={() => handleWithdrawal(r.request_id, "REJECTED")}
                                      className="p-1 px-3 bg-white text-red-600 border border-red-500 font-bold text-xs rounded hover:bg-red-50"
                                      data-testid={`reject-wd-btn-${r.request_id}`}
                                    >
                                      Reject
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
