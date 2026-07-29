import React, { useEffect, useState, useRef } from "react";
import { listCampaigns } from "@/lib/api";
import { useNavigate } from "react-router-dom";
import { Users, Plus, AlertCircle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const EDITOR_STATUSES = ["ALL", "ACTIVE", "PENDING_REVIEW", "COMPLETED"];
const CREATOR_STATUSES = ["ALL", "DRAFT", "ACTIVE", "COMPLETED", "CANCELLED"];

export default function Campaigns() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const isEditor = user?.role === "EDITOR";

  // Editor filters
  const [editorTab, setEditorTab] = useState("ALL"); // ALL | ENROLLED
  // Creator & general filters
  const [status, setStatus] = useState("ALL");
  const [sort, setSort] = useState("bounty_desc");
  const [mine, setMine] = useState(false);

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);

  const timer300 = useRef(null);
  const timer5000 = useRef(null);

  const load = () => {
    if (timer300.current) clearTimeout(timer300.current);
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowSkeleton(false);
    setShowTimeout(false);
    setError(null);

    timer300.current = setTimeout(() => {
      setShowSkeleton(true);
    }, 300);

    timer5000.current = setTimeout(() => {
      setShowTimeout(true);
    }, 5000);

    const params = {};
    if (isEditor) {
      if (editorTab === "ENROLLED") params.enrolled = true;
      if (status !== "ALL") params.status = status;
      params.sort_by = sort;
    } else {
      params.sort_by = sort;
      if (status !== "ALL") params.status = status;
      if (mine) params.mine = true;
    }
    listCampaigns(params)
      .then(setItems)
      .catch(err => {
        console.error(err);
        setError("Failed to load campaigns. Please try again.");
      })
      .finally(() => {
        if (timer300.current) clearTimeout(timer300.current);
        if (timer5000.current) clearTimeout(timer5000.current);
        setLoading(false);
      });
  };

  useEffect(() => {
    load();
    return () => {
      if (timer300.current) clearTimeout(timer300.current);
      if (timer5000.current) clearTimeout(timer5000.current);
    };
  }, [editorTab, status, sort, mine, isEditor]);

  return (
    <div data-testid="campaigns-page">
      <header className="flex items-end justify-between flex-wrap gap-4 mb-8">
        <div>
          <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">CAMPAIGNS</p>
          <h1 className="font-display text-4xl md:text-5xl font-black mt-1">
            {isEditor
              ? (editorTab === "ENROLLED" ? "Your enrolled campaigns." : "Bounties open right now.")
              : (mine ? "My campaigns." : "Bounties open right now.")}
          </h1>
        </div>
        {user?.role === "CREATOR" ? (
          <button className="oc-btn oc-btn-primary" onClick={() => navigate("/app/campaigns/new")} data-testid="new-campaign-btn">
            <Plus size={16}/> New campaign
          </button>
        ) : (
          <button className="oc-btn oc-btn-primary" onClick={() => navigate("/creator-apply")} data-testid="create-campaign-btn">
            <Plus size={16}/> Create Campaign
          </button>
        )}
      </header>

      <div className="flex flex-wrap items-center gap-3 mb-8">
        {isEditor ? (
          <>
            <button onClick={() => setEditorTab("ALL")}
              className={`oc-tab ${editorTab === "ALL" ? "green active" : ""}`} data-testid="editor-tab-all">
              All
            </button>
            <button onClick={() => setEditorTab("ENROLLED")}
              className={`oc-tab ${editorTab === "ENROLLED" ? "purple active" : ""}`} data-testid="editor-tab-enrolled">
              Enrolled
            </button>
            <div className="h-6 w-px bg-gray-300 mx-1 hidden sm:block" />
            {EDITOR_STATUSES.map(s => (
              <button key={s} onClick={() => setStatus(s)}
                className={`oc-tab ${status === s ? (s === "ACTIVE" ? "green active" : "active") : ""}`}
                data-testid={`editor-status-${s}`}>
                {s === "ALL" ? "All Statuses" : s.replace("_", " ")}
              </button>
            ))}
            <select value={sort} onChange={e => setSort(e.target.value)} data-testid="sort-by"
              className="oc-tab cursor-pointer">
              <option value="bounty_desc">Highest bounty</option>
              <option value="ending_soon">Ending soon</option>
              <option value="newest">Newest</option>
            </select>
          </>
        ) : (
          <>
            {CREATOR_STATUSES.map(s => (
              <button key={s} onClick={() => setStatus(s)}
                className={`oc-tab ${status === s ? (s === "ACTIVE" ? "green active" : "active") : ""}`}
                data-testid={`status-${s}`}>
                {s === "ALL" ? "All Statuses" : s.replace("_", " ")}
              </button>
            ))}
            <select value={sort} onChange={e => setSort(e.target.value)} data-testid="sort-by"
              className="oc-tab cursor-pointer">
              <option value="bounty_desc">Highest bounty</option>
              <option value="ending_soon">Ending soon</option>
              <option value="newest">Newest</option>
            </select>
            {user && (
              <button onClick={() => setMine(!mine)}
                className={`oc-tab ${mine ? "purple active" : ""}`} data-testid="mine-toggle">
                {mine ? "Showing mine" : "Show mine"}
              </button>
            )}
          </>
        )}
      </div>

      {loading ? (
        showTimeout ? (
          <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center animate-fade-in" data-testid="campaigns-timeout">
            <AlertCircle size={36} className="text-[#BF00FF] mb-3 animate-bounce" />
            <p className="font-display text-lg font-black text-black">Still loading... This is taking longer than expected.</p>
            <button onClick={load} className="oc-btn oc-btn-primary mt-4">Retry</button>
          </div>
        ) : showSkeleton ? (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5 animate-fade-in" data-testid="campaigns-skeleton">
            {[1, 2, 3, 4, 5, 6].map(i => (
              <div key={i} className="oc-card h-64 bg-[#F9F9F9] border-2 border-dashed border-gray-300 flex flex-col justify-between p-5">
                <div>
                  <div className="flex justify-between mb-3">
                    <div className="w-16 h-5 bg-gray-200 rounded oc-pulse" />
                    <div className="w-16 h-5 bg-gray-200 rounded oc-pulse" />
                  </div>
                  <div className="h-6 bg-gray-200 rounded w-3/4 oc-pulse" />
                  <div className="flex items-center gap-2 mt-4">
                    <div className="w-6 h-6 rounded-full bg-gray-200 oc-pulse" />
                    <div className="h-4 bg-gray-200 rounded w-1/3 oc-pulse" />
                  </div>
                </div>
                <div>
                  <div className="h-8 bg-gray-200 rounded w-1/2 mt-4 oc-pulse" />
                  <div className="flex justify-between items-center mt-4 pt-4 border-t border-dashed border-gray-200">
                    <div className="w-20 h-4 bg-gray-200 rounded oc-pulse" />
                    <div className="w-12 h-4 bg-gray-200 rounded oc-pulse" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="h-96" /> // spacer for under 300ms
        )
      ) : error ? (
        <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center" data-testid="campaigns-error">
          <AlertCircle size={36} className="text-[#BF00FF] mb-3" />
          <p className="font-display text-lg font-black text-black">{error}</p>
          <button onClick={load} className="oc-btn oc-btn-primary mt-4">Retry</button>
        </div>
      ) : items.length === 0 ? (
        <div className="oc-card text-center py-16" data-testid="empty-state">
          <p className="font-mono text-xs tracking-[0.2em]">
            {isEditor && editorTab === "ENROLLED" ? "YOU HAVEN'T ENROLLED IN ANY CAMPAIGNS" : "NO CAMPAIGNS FOUND"}
          </p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map(c => <CampaignCard key={c.campaign_id} c={c} />)}
        </div>
      )}
    </div>
  );
}

const statusColor = (s) => ({
  ACTIVE: { bg: "#2CFF05", fg: "#000" },
  AWAITING_FUNDING: { bg: "#BF00FF", fg: "#fff" },
  DRAFT: { bg: "#2D2D2D", fg: "#fff" },
  SETTLING: { bg: "#FF9900", fg: "#000" },
  COMPLETED: { bg: "#000", fg: "#2CFF05" },
  CANCELLED: { bg: "#FF0000", fg: "#fff" },
})[s] || { bg: "#000", fg: "#fff" };

const CampaignCard = ({ c }) => {
  const sc = statusColor(c.status);
  const progress = c.progress_percentage !== undefined ? c.progress_percentage : 0;

  return (
    <a href={`/app/campaigns/${c.campaign_id}`} className="oc-card hover:translate-y-[-3px] transition-all block w-full max-w-full overflow-hidden" data-testid={`camp-card-${c.campaign_id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <span className="oc-chip" style={{ background: sc.bg, color: sc.fg }}>{c.status.replace("_", " ")}</span>
        <span className="oc-chip" style={{ background: "#fff", color: "#000", border: "1.5px solid #000" }}>{c.content_type}</span>
      </div>
      
      <h3 className="font-display text-2xl font-black leading-tight break-words">{c.title}</h3>
      
      {c.creator && (
        <div className="flex items-center gap-2 mt-3 min-w-0">
          <img src={c.creator.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${c.creator.name}`}
               className="w-6 h-6 rounded-full border border-black shrink-0" alt="" />
          <p className="text-sm text-[#2D2D2D] truncate">{c.creator.name || c.creator.username}</p>
        </div>
      )}
      
      <div className="mt-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="shrink-0">
          <p className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">BOUNTY POOL</p>
          <p className="font-display text-3xl font-black leading-none mt-1">₹{fmt(c.bounty_pool)}</p>
        </div>
        
        <div className="flex-1 w-full min-w-[120px]">
          <div className="flex items-center justify-between mb-1 text-[10px] font-mono text-[#2D2D2D]">
            <span>PROGRESS</span>
            <span className="font-bold">{progress.toFixed(0)}%</span>
          </div>
          <div className="h-2 bg-[#F0F0F0] rounded-full overflow-hidden border border-black w-full">
            <div className="h-full transition-all" style={{ width: `${progress}%`, background: "linear-gradient(90deg, #2CFF05, #BF00FF)" }} />
          </div>
        </div>
      </div>
      
      <div className="mt-4 pt-4 border-t-2 border-black flex items-center justify-between text-xs font-mono gap-2">
        <span className="flex items-center gap-1 min-w-0"><Users size={12} className="shrink-0"/> <span className="truncate">{c.participant_count || 0} editors</span></span>
        <span className="text-[#BF00FF] shrink-0 font-bold">VIEW →</span>
      </div>
    </a>
  );
};
