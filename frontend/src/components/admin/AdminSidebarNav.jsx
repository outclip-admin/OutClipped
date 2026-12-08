import React from "react";
import { Lock, ChevronRight } from "lucide-react";

export const AdminSidebarNav = ({
  viewMode,
  creatorTab,
  setCreatorTab,
  editorTab,
  setEditorTab,
  pendingCampsCount,
  activeCampsCount,
  withdrawalRequestsCount,
}) => {
  return (
    <aside className="lg:col-span-1 space-y-6">
      <div className="oc-card p-4 space-y-1">
        <p className="font-mono text-[10px] text-gray-400 tracking-[0.2em] px-3 mb-2 uppercase">
          {viewMode} OPERATIONS
        </p>

        {viewMode === "CREATOR" ? (
          <>
            <button
              onClick={() => setCreatorTab("PENDING")}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-bold transition-all ${creatorTab === "PENDING"
                ? "bg-black text-[#2CFF05]"
                : "hover:bg-[#F3F4F6] text-black"
                }`}
            >
              <span>Pending Campaigns</span>
              <span className="bg-amber-100 text-amber-800 text-[10px] font-mono px-2 py-0.5 rounded-full font-bold">
                {pendingCampsCount}
              </span>
            </button>

            <button
              onClick={() => setCreatorTab("ACTIVE")}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-bold transition-all ${creatorTab === "ACTIVE"
                ? "bg-black text-[#2CFF05]"
                : "hover:bg-[#F3F4F6] text-black"
                }`}
            >
              <span>Active Campaigns</span>
              <span className="bg-gray-100 text-gray-800 text-[10px] font-mono px-2 py-0.5 rounded-full font-bold">
                {activeCampsCount}
              </span>
            </button>

            <button
              onClick={() => setCreatorTab("DIRECTORY")}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-bold transition-all ${creatorTab === "DIRECTORY"
                ? "bg-black text-[#2CFF05]"
                : "hover:bg-[#F3F4F6] text-black"
                }`}
            >
              <span>Creator Directory</span>
              <ChevronRight size={14} />
            </button>
          </>
        ) : (
          <>
            <button
              onClick={() => setEditorTab("WITHDRAWALS")}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-bold transition-all ${editorTab === "WITHDRAWALS"
                ? "bg-black text-[#2CFF05]"
                : "hover:bg-[#F3F4F6] text-black"
                }`}
            >
              <span>Withdrawal Requests</span>
              <span className="bg-purple-100 text-purple-800 text-[10px] font-mono px-2 py-0.5 rounded-full font-bold">
                {withdrawalRequestsCount}
              </span>
            </button>

            <button
              onClick={() => setEditorTab("DIRECTORY")}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-bold transition-all ${editorTab === "DIRECTORY"
                ? "bg-black text-[#2CFF05]"
                : "hover:bg-[#F3F4F6] text-black"
                }`}
            >
              <span>Editor Directory</span>
              <ChevronRight size={14} />
            </button>

            <button
              onClick={() => setEditorTab("LEADERBOARD")}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-bold transition-all ${editorTab === "LEADERBOARD"
                ? "bg-black text-[#2CFF05]"
                : "hover:bg-[#F3F4F6] text-black"
                }`}
            >
              <span>Top Editors</span>
              <ChevronRight size={14} />
            </button>
          </>
        )}
      </div>

      {/* FUTURE-READY OPERATIONS PANEL (PLACEHOLDERS) */}
      <div className="oc-card p-4 space-y-3">
        <p className="font-mono text-[10px] text-gray-400 tracking-[0.2em] px-3 uppercase">
          Future Operations
        </p>

        <div className="space-y-1.5 text-xs text-[#2D2D2D] opacity-60">
          <div className="flex items-center gap-2 p-2 rounded hover:bg-gray-50 cursor-not-allowed">
            <Lock size={12} />
            <span>User Reports (0)</span>
          </div>
          <div className="flex items-center gap-2 p-2 rounded hover:bg-gray-50 cursor-not-allowed">
            <Lock size={12} />
            <span>Disputes System</span>
          </div>
          <div className="flex items-center gap-2 p-2 rounded hover:bg-gray-50 cursor-not-allowed">
            <Lock size={12} />
            <span>Creator Verification</span>
          </div>
          <div className="flex items-center gap-2 p-2 rounded hover:bg-gray-50 cursor-not-allowed">
            <Lock size={12} />
            <span>Editor Verification</span>
          </div>
          <div className="flex items-center gap-2 p-2 rounded hover:bg-gray-50 cursor-not-allowed">
            <Lock size={12} />
            <span>Platform Announcements</span>
          </div>
          <div className="flex items-center gap-2 p-2 rounded hover:bg-gray-50 cursor-not-allowed">
            <Lock size={12} />
            <span>Featured Campaigns</span>
          </div>
        </div>
      </div>
    </aside>
  );
};

export default AdminSidebarNav;
