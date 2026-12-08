import React, { useEffect, useState, useRef } from "react";
import { lbLifetime, lbMonthly } from "@/lib/api";
import { Trophy, AlertCircle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

export default function Leaderboard() {
  const { user } = useAuth();
  const [tab, setTab] = useState("LIFETIME");
  const [rows, setRows] = useState([]);
  const [userRanking, setUserRanking] = useState(null);
  
  // Timing / loading states
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);
  
  const timer5000 = useRef(null);

  const load = (forceRefresh = false) => {
    // Clear existing timers
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowTimeout(false);
    setError(null);

    // Start 5000ms delayed timeout loader
    timer5000.current = setTimeout(() => {
      setShowTimeout(true);
    }, 5000);

    const fetchLb = tab === "LIFETIME" ? lbLifetime({ forceRefresh }) : lbMonthly({ forceRefresh });
    fetchLb
      .then(data => {
        if (data && data.rankings) {
          setRows(data.rankings);
          setUserRanking(data.user_ranking);
        } else {
          setRows(data || []);
          setUserRanking(null);
        }
      })
      .catch(err => {
        console.warn("Failed to load rankings:", err?.message || err);
        if (err?.response?.status === 401) {
          setError("Please sign in to view leaderboard rankings.");
        } else {
          setError("Failed to load rankings. Please try again.");
        }
      })
      .finally(() => {
        if (timer5000.current) clearTimeout(timer5000.current);
        setLoading(false);
      });
  };

  useEffect(() => {
    load();
    return () => {
      if (timer5000.current) clearTimeout(timer5000.current);
    };
  }, [tab]);

  const top3 = rows.slice(0, 3);
  const rest = rows.slice(3);

  return (
    <div data-testid="leaderboard-page" className="relative pb-24">
      <header className="flex items-end justify-between flex-wrap gap-4 mb-6 sm:mb-8">
        <div>
          <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">LEADERBOARD</p>
          <h1 className="font-display text-4xl md:text-5xl font-black mt-1">Who's climbing fastest.</h1>
        </div>
      </header>

      <div className="flex gap-2 mb-6 sm:mb-8">
        {["LIFETIME", "MONTHLY"].map(t => (
          <button key={t} onClick={() => setTab(t)} className={`oc-tab ${tab === t ? (t === "LIFETIME" ? "green active" : "purple active") : ""}`}
            data-testid={`lb-tab-${t}`}>{t}</button>
        ))}
      </div>

      {loading ? (
        showTimeout ? (
          <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center" data-testid="lb-timeout">
            <AlertCircle size={36} className="text-[#BF00FF] mb-3 animate-bounce" />
            <p className="font-display text-lg font-black text-black">Still loading... This is taking longer than expected.</p>
            <button onClick={() => load(true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
          </div>
        ) : (
          <div data-testid="leaderboard-skeleton">
            {/* Podium Skeletons */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5 mb-6 sm:mb-8">
              {[1, 2, 3].map(i => (
                <div key={i} className="oc-card oc-card-offset h-44 bg-[#F9F9F9] border-2 border-dashed border-gray-300 flex flex-col justify-between animate-pulse">
                  <div className="w-12 h-8 bg-gray-200 rounded" />
                  <div className="flex items-center gap-3 mt-4">
                    <div className="w-10 h-10 rounded-full bg-gray-200" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 bg-gray-200 rounded w-2/3" />
                      <div className="h-3 bg-gray-200 rounded w-1/2" />
                    </div>
                  </div>
                  <div className="h-6 bg-gray-200 rounded w-1/2 mt-4" />
                </div>
              ))}
            </div>
            {/* List Skeletons */}
            <div className="space-y-2">
              {[1, 2, 3, 4, 5].map(i => (
                <div key={i} className="flex items-center gap-4 p-3 rounded-lg border-2 border-dashed border-gray-200 bg-white animate-pulse">
                  <div className="w-12 h-6 bg-gray-200 rounded" />
                  <div className="w-9 h-9 rounded-full bg-gray-200" />
                  <div className="flex-1">
                    <div className="h-4 bg-gray-200 rounded w-1/3" />
                  </div>
                  <div className="w-20 h-6 bg-gray-200 rounded" />
                </div>
              ))}
            </div>
          </div>
        )
      ) : error ? (
        <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center" data-testid="lb-error">
          <AlertCircle size={36} className="text-[#BF00FF] mb-3" />
          <p className="font-display text-lg font-black text-black">{error}</p>
          <button onClick={() => load(true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
        </div>
      ) : rows.length === 0 ? (
        <div className="oc-card text-center py-16" data-testid="lb-empty">
          <Trophy size={36} className="mx-auto mb-3" />
          <p className="font-mono text-xs tracking-[0.2em]">NO RANKINGS YET</p>
        </div>
      ) : (
        <>
          {top3.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5 mb-6 sm:mb-8">
              {top3.map((r, i) => {
                const palette = [{ bg: "#2CFF05", fg: "#000" }, { bg: "#BF00FF", fg: "#fff" }, { bg: "#2D2D2D", fg: "#fff" }][i];
                const ocv = tab === "LIFETIME" ? r.lifetime_ocv : r.monthly_ocv;
                return (
                  <div key={r.editor.user_id} className="oc-card oc-card-offset w-full max-w-full overflow-hidden" style={{ background: palette.bg, color: palette.fg }}
                    data-testid={`podium-${i + 1}`}>
                    <p className="font-display font-black text-5xl">#{r.rank}</p>
                    <div className="mt-4 flex items-center gap-3 min-w-0">
                      <img src={r.editor.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${r.editor.name}`} className="w-12 h-12 rounded-full border-2 border-black shrink-0" alt="" />
                      <div className="min-w-0 flex-1">
                        <p className="font-bold truncate" title={r.editor.name}>{r.editor.name}</p>
                        <p className="font-mono text-[10px] opacity-80 truncate" title={`@${r.editor.username}`}>@{r.editor.username}</p>
                      </div>
                    </div>
                    <div className="mt-4 space-y-1">
                      <p className="font-display font-black text-3xl">{Number(ocv || 0).toFixed(2)} OCV</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          
          <ol className="space-y-2">
            {rest.map(r => {
              const ocv = tab === "LIFETIME" ? r.lifetime_ocv : r.monthly_ocv;
              const isMe = r.editor?.user_id === user?.user_id;
              return (
                <li key={r.editor.user_id} className="flex items-center gap-4 p-3 rounded-lg border-2 border-black min-w-0"
                  style={{ background: isMe ? "#000" : "#fff", color: isMe ? "#2CFF05" : "#000" }} data-testid={`lb-${r.rank}`}>
                  <span className="font-display font-black text-2xl w-12 shrink-0">#{r.rank}</span>
                  <img src={r.editor.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${r.editor.name}`} className="w-9 h-9 rounded-full border-2 border-black shrink-0" alt="" />
                  <div className="flex-1 min-w-0">
                    <p className="font-bold truncate" title={r.editor.name}>{r.editor.name} {isMe && <span className="font-mono text-[10px] shrink-0">(YOU)</span>}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-display font-black text-lg">{Number(ocv || 0).toFixed(2)} OCV</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}

      {/* Floating sticky card for the current logged-in editor */}
      {!loading && !error && userRanking && (
        <div 
          className="sticky bottom-4 left-0 right-0 z-20 mt-6 sm:mt-8 shadow-2xl p-4 rounded-xl border-4 border-black bg-black text-[#2CFF05] flex items-center justify-between gap-4 transition-all w-full max-w-full overflow-hidden"
          data-testid="sticky-my-rank"
        >
          <div className="flex items-center gap-4 min-w-0 flex-1">
            <span className="font-display font-black text-xl text-white shrink-0">
              {userRanking.rank ? `#${userRanking.rank}` : "Not Ranked Yet"}
            </span>
            <img 
              src={userRanking.editor.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${userRanking.editor.name}`} 
              className="w-10 h-10 rounded-full border-2 border-[#2CFF05] shrink-0" 
              alt="" 
            />
            <div className="min-w-0 flex-1">
              <p className="font-bold text-white truncate">{userRanking.editor.name} <span className="font-mono text-[10px] text-[#2CFF05] shrink-0">(YOU)</span></p>
              <p className="font-mono text-[10px] text-[#888] truncate">@{userRanking.editor.username}</p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <p className="font-display font-black text-xl text-[#2CFF05]">
              {Number((tab === "LIFETIME" ? userRanking.lifetime_ocv : userRanking.monthly_ocv) || 0).toFixed(2)} OCV
            </p>
            {!userRanking.rank && (
              <p className="font-mono text-[9px] text-[#888] mt-0.5">Submit clips to get ranked</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
