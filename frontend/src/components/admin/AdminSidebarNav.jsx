import React from "react";
import { Lock, ChevronRight } from "lucide-react";

const NavTabButton = ({ active, label, count, onClick, testId }) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full flex items-center justify-between px-3 h-10 rounded-[12px] text-[13.5px] font-medium transition-colors ${
      active
        ? "bg-[var(--accent-soft)] text-[var(--text)] border border-[var(--accent-mid)]"
        : "text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover)] border border-transparent"
    }`}
    data-testid={testId}
  >
    <span className="truncate">{label}</span>
    {count !== undefined ? (
      <span
        className="px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums shrink-0"
        style={
          active
            ? { background: "var(--accent)", color: "var(--on-accent)" }
            : {
                background: "var(--elevated)",
                color: "var(--muted)",
                border: "1px solid var(--border)",
              }
        }
      >
        {count}
      </span>
    ) : (
      <ChevronRight size={14} className="shrink-0 opacity-60" />
    )}
  </button>
);

export const AdminSidebarNav = ({
  viewMode,
  creatorTab,
  setCreatorTab,
  editorTab,
  setEditorTab,
  fundingQueueCount = 0,
  pendingCampsCount,
  activeCampsCount,
  readyPayoutsCount = 0,
  applicationsCount = 0,
}) => {
  return (
    <aside className="lg:col-span-1 space-y-5">
      <div className="cp-card p-4 space-y-1.5">
        <p className="text-[11px] font-semibold tracking-wider text-[var(--muted)] px-2 mb-2 uppercase">
          {viewMode} Operations
        </p>

        {viewMode === "CREATOR" ? (
          <>
            <NavTabButton
              active={creatorTab === "FUNDING"}
              label="Funding Queue"
              count={fundingQueueCount}
              onClick={() => setCreatorTab("FUNDING")}
              testId="tab-funding-queue"
            />
            <NavTabButton
              active={creatorTab === "PENDING"}
              label="Pending Approvals"
              count={pendingCampsCount}
              onClick={() => setCreatorTab("PENDING")}
            />
            <NavTabButton
              active={creatorTab === "ACTIVE"}
              label="Active Campaigns"
              count={activeCampsCount}
              onClick={() => setCreatorTab("ACTIVE")}
            />
            <NavTabButton
              active={creatorTab === "DIRECTORY"}
              label="Creator Directory"
              onClick={() => setCreatorTab("DIRECTORY")}
            />
            <NavTabButton
              active={creatorTab === "APPLICATIONS"}
              label="Applications"
              count={applicationsCount}
              onClick={() => setCreatorTab("APPLICATIONS")}
              testId="tab-applications"
            />
          </>
        ) : (
          <>
            <NavTabButton
              active={editorTab === "PAYOUTS"}
              label="Payout Ledger"
              count={readyPayoutsCount}
              onClick={() => setEditorTab("PAYOUTS")}
              testId="tab-payout-ledger"
            />
            <NavTabButton
              active={editorTab === "DIRECTORY"}
              label="Editor Directory"
              onClick={() => setEditorTab("DIRECTORY")}
            />
            <NavTabButton
              active={editorTab === "LEADERBOARD"}
              label="Top Editors"
              onClick={() => setEditorTab("LEADERBOARD")}
            />
          </>
        )}
      </div>

      {/* FUTURE-READY OPERATIONS PANEL */}
      <div className="cp-card p-4 space-y-2.5">
        <p className="text-[11px] font-semibold tracking-wider text-[var(--muted)] px-2 uppercase">
          Future Operations
        </p>

        <div className="space-y-1 text-[12.5px] text-[var(--muted)] opacity-60">
          {[
            "User Reports (0)",
            "Disputes System",
            "Creator Verification",
            "Editor Verification",
            "Platform Announcements",
            "Featured Campaigns",
          ].map((item) => (
            <div
              key={item}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] cursor-not-allowed"
            >
              <Lock size={12} className="shrink-0" />
              <span className="truncate">{item}</span>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
};

export default AdminSidebarNav;
