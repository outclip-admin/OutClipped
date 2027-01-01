import React, { useState } from "react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));

const SmallAvatar = ({ url, name, size = "md" }) => {
  const [broken, setBroken] = useState(false);
  const initial = String(name || "?").trim().charAt(0).toUpperCase() || "?";
  const dim = size === "sm" ? "w-8 h-8 text-[12px]" : "w-10 h-10 text-[14px]";
  if (url && !String(url).includes("api.dicebear.com") && !broken) {
    return (
      <img
        src={url}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className={`${dim} rounded-full border border-[var(--border)] object-cover shrink-0`}
      />
    );
  }
  return (
    <span
      className={`${dim} rounded-full flex items-center justify-center font-bold shrink-0`}
      style={{
        background: "var(--accent-soft)",
        color: "var(--accent)",
        border: "1px solid var(--accent-mid)",
      }}
    >
      {initial}
    </span>
  );
};

export const AdminEditorDirectory = ({
  editorTab,
  editors,
  searchQuery,
  setSelectedEditor,
  handleSuspendUser,
  leaderboardRankBy,
  setLeaderboardRankBy,
}) => {
  const filteredEditors = editors.filter(
    (e) =>
      (e.name || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (e.username || "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <>
      {/* 2. Editor Directory */}
      {editorTab === "DIRECTORY" && (
        <div className="cp-card p-5" data-testid="editor-directory-section">
          <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)] mb-4">
            Editor Profiles
          </h2>

          {filteredEditors.length === 0 ? (
            <p className="text-[13px] text-[var(--muted)] py-10 text-center">No editors found.</p>
          ) : (
            <div className="space-y-3">
              {filteredEditors.map((e) => (
                <div
                  key={e.user_id}
                  className="rounded-[16px] border border-[var(--border)] bg-[var(--elevated)] p-4 flex flex-wrap items-center justify-between gap-4 w-full max-w-full overflow-hidden hover:border-[var(--border-hover)] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <SmallAvatar url={e.avatar_url} name={e.name} />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[15px] text-[var(--text)] leading-tight truncate">
                        {e.name}
                      </p>
                      <p className="font-mono text-[12px] text-[var(--muted)] truncate mt-0.5">
                        @{e.username || "no-username"}
                      </p>
                    </div>
                  </div>

                  <div className="flex gap-6 text-center shrink-0 tabular-nums">
                    <div>
                      <span className="text-[11px] text-[var(--muted)] block">Total earned</span>
                      <span className="font-bold text-[14px] text-[var(--text)]">
                        ₹{fmt(e.total_earnings)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--muted)] block">Lifetime OCV</span>
                      <span className="font-bold text-[14px]" style={{ color: "var(--accent)" }}>
                        {Number(e.lifetime_ocv ?? 0).toFixed(2)}
                      </span>
                    </div>
                  </div>

                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedEditor(e)}
                      className="cp-btn-ghost !h-8 !px-3 !text-[12.5px]"
                    >
                      Full Details
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSuspendUser(e.user_id)}
                      className="h-8 px-3 rounded-[10px] text-[12.5px] font-medium border border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20"
                      title="Suspend Editor"
                    >
                      Suspend
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. Top Editors (Leaderboard) */}
      {editorTab === "LEADERBOARD" && (
        <div className="cp-card p-5" data-testid="editor-leaderboard-section">
          <div className="flex items-center justify-between flex-wrap gap-4 mb-5">
            <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)]">Top Editors</h2>

            <div
              className="inline-flex p-1 rounded-[10px] border border-[var(--border)] gap-1 text-[12px] font-medium"
              style={{ background: "var(--elevated)" }}
            >
              <button
                type="button"
                onClick={() => setLeaderboardRankBy("earnings")}
                className={`px-3 py-1.5 rounded-[7px] transition-colors ${
                  leaderboardRankBy === "earnings"
                    ? "bg-[var(--card)] text-[var(--text)] border border-[var(--border-hover)]"
                    : "text-[var(--muted)] hover:text-[var(--text)] border border-transparent"
                }`}
              >
                Rank by Earnings
              </button>
              <button
                type="button"
                onClick={() => setLeaderboardRankBy("points")}
                className={`px-3 py-1.5 rounded-[7px] transition-colors ${
                  leaderboardRankBy === "points"
                    ? "bg-[var(--card)] text-[var(--text)] border border-[var(--border-hover)]"
                    : "text-[var(--muted)] hover:text-[var(--text)] border border-transparent"
                }`}
              >
                Rank by OCV
              </button>
            </div>
          </div>

          <div className="space-y-2.5 tabular-nums">
            {[...editors]
              .sort((a, b) => {
                if (leaderboardRankBy === "earnings") return b.total_earnings - a.total_earnings;
                return (b.lifetime_ocv ?? 0) - (a.lifetime_ocv ?? 0);
              })
              .slice(0, 10)
              .map((e, idx) => (
                <div
                  key={e.user_id}
                  className="rounded-[14px] border p-3.5 flex items-center justify-between gap-3 w-full max-w-full overflow-hidden"
                  style={
                    idx === 0
                      ? {
                          background: "var(--accent-soft)",
                          borderColor: "var(--accent-mid)",
                        }
                      : {
                          background: "var(--elevated)",
                          borderColor: "var(--border)",
                        }
                  }
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="font-bold text-[15px] w-7 text-center shrink-0 text-[var(--text)] cp-heading">
                      #{idx + 1}
                    </span>
                    <SmallAvatar url={e.avatar_url} name={e.name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[14px] text-[var(--text)] leading-tight truncate">
                        {e.name}
                      </p>
                      <p className="font-mono text-[11.5px] text-[var(--muted)] truncate mt-0.5">
                        @{e.username}
                      </p>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    {leaderboardRankBy === "earnings" ? (
                      <p className="font-bold text-[15px] text-[var(--text)] cp-heading">
                        ₹{fmt(e.total_earnings)}
                      </p>
                    ) : (
                      <p className="font-semibold text-[13.5px]" style={{ color: "var(--accent)" }}>
                        {Number(e.lifetime_ocv ?? 0).toFixed(2)} OCV
                      </p>
                    )}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}
    </>
  );
};

export default AdminEditorDirectory;
