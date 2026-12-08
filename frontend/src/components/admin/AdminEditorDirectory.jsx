import React from "react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));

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
        <div className="oc-card" data-testid="editor-directory-section">
          <h2 className="font-display text-2xl font-black mb-4">Editor Profiles</h2>

          {filteredEditors.length === 0 ? (
            <p className="text-sm text-gray-500 py-10 text-center font-mono">NO EDITORS FOUND</p>
          ) : (
            <div className="space-y-4">
              {filteredEditors.map((e) => (
                <div key={e.user_id} className="border-2 border-black rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 w-full max-w-full overflow-hidden">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <img
                      src={e.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${e.name}`}
                      className="w-10 h-10 rounded-full border-2 border-black shrink-0"
                      alt=""
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-base leading-tight truncate">{e.name}</p>
                      <p className="font-mono text-xs text-gray-500 truncate">@{e.username || "no-username"}</p>
                    </div>
                  </div>

                  <div className="flex gap-6 text-center shrink-0">
                    <div>
                      <span className="font-mono text-[9px] text-gray-400 block uppercase">Total Earned</span>
                      <span className="font-bold text-sm">₹{fmt(e.total_earnings)}</span>
                    </div>
                    <div>
                      <span className="font-mono text-[9px] text-gray-400 block uppercase">Lifetime OCV</span>
                      <span className="font-bold text-sm text-purple-600">{Number(e.lifetime_ocv ?? 0).toFixed(2)}</span>
                    </div>
                  </div>

                  <div className="flex gap-2 shrink-0">
                    <button
                      onClick={() => setSelectedEditor(e)}
                      className="p-1 px-3 bg-black text-white rounded text-xs font-bold hover:bg-gray-800"
                    >
                      Full Details
                    </button>
                    <button
                      onClick={() => handleSuspendUser(e.user_id)}
                      className="p-1 px-2 text-red-600 hover:bg-red-50 border border-red-500 rounded text-xs font-bold"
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
        <div className="oc-card" data-testid="editor-leaderboard-section">
          <div className="flex items-center justify-between flex-wrap gap-4 mb-6">
            <h2 className="font-display text-2xl font-black">Top Editors</h2>

            <div className="flex bg-[#F3F4F6] p-0.5 border border-black rounded-lg text-xs font-semibold">
              <button
                onClick={() => setLeaderboardRankBy("earnings")}
                className={`px-3 py-1.5 rounded-md ${leaderboardRankBy === "earnings" ? "bg-black text-[#2CFF05]" : "text-gray-500"
                  }`}
              >
                Rank by Earnings
              </button>
              <button
                onClick={() => setLeaderboardRankBy("points")}
                className={`px-3 py-1.5 rounded-md ${leaderboardRankBy === "points" ? "bg-black text-[#2CFF05]" : "text-gray-500"
                  }`}
              >
                Rank by OCV
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {[...editors]
              .sort((a, b) => {
                if (leaderboardRankBy === "earnings") return b.total_earnings - a.total_earnings;
                return (b.lifetime_ocv ?? 0) - (a.lifetime_ocv ?? 0);
              })
              .slice(0, 10)
              .map((e, idx) => (
                <div
                  key={e.user_id}
                  className={`border-2 border-black rounded-xl p-3 flex items-center justify-between transition-all w-full max-w-full overflow-hidden ${idx === 0 ? "bg-[#2CFF05]/10 border-[#2CFF05]" : idx === 1 ? "bg-purple-50" : ""
                    }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="font-display font-black text-lg w-6 text-center shrink-0">#{idx + 1}</span>
                    <img
                      src={e.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${e.name}`}
                      className="w-8 h-8 rounded-full border border-black shrink-0"
                      alt=""
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-sm leading-tight truncate">{e.name}</p>
                      <p className="font-mono text-[10px] text-gray-500 truncate">@{e.username}</p>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    {leaderboardRankBy === "earnings" ? (
                      <p className="font-display font-bold text-sm">₹{fmt(e.total_earnings)}</p>
                    ) : (
                      <p className="font-mono font-bold text-xs text-purple-600">{Number(e.lifetime_ocv ?? 0).toFixed(2)} OCV</p>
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
