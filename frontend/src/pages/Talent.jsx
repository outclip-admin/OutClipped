import React, { useEffect, useState, useRef } from "react";
import { listTalent } from "@/lib/api";
import { Search, Award, TrendingUp, Eye, Wallet, ChevronRight, AlertCircle } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtViews = (n) => {
  n = Number(n || 0);
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
  return String(n);
};

const TIERS = ["ALL", "DIAMOND", "PLATINUM", "GOLD", "SILVER", "BRONZE", "ROOKIE"];
const TIER_BG = {
  DIAMOND:  "#BF00FF", PLATINUM: "#2CFF05", GOLD: "#E8C500",
  SILVER: "#C0C0C0", BRONZE: "#CD7F32", ROOKIE: "#2D2D2D",
};

export default function Talent() {
  const [tier, setTier] = useState("ALL");
  const [niche, setNiche] = useState("");
  const [minViews, setMinViews] = useState(0);
  const [minRet, setMinRet] = useState(0);
  const [sort, setSort] = useState("elo_desc");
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

    const params = { sort_by: sort };
    if (tier !== "ALL") params.tier = tier;
    if (niche) params.niche = niche;
    if (minViews > 0) params.min_lifetime_views = minViews;
    if (minRet > 0) params.min_retention = minRet;
    listTalent(params)
      .then(setItems)
      .catch(err => {
        console.error(err);
        setError("Failed to load editors. Please try again.");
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
  }, [tier, niche, minViews, minRet, sort]);

  return (
    <div data-testid="talent-page">
      <header className="mb-8">
        <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">TALENT</p>
        <h1 className="font-display text-4xl md:text-5xl font-black mt-1">Discover editors.</h1>
        <p className="text-sm text-[#2D2D2D] mt-3 max-w-xl">
          Browse top editors by Elo, tier, retention, and earnings. Click any card to view their full portfolio.
        </p>
      </header>

      {/* FILTERS */}
      <div className="oc-card mb-6" data-testid="filters">
        <div className="grid md:grid-cols-5 gap-3">
          <label className="block md:col-span-2">
            <span className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">SEARCH NICHE / BIO</span>
            <div className="relative mt-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#2D2D2D]" />
              <input value={niche} onChange={e => setNiche(e.target.value)}
                     placeholder="gaming, podcast, sports…"
                     className="w-full pl-9 p-2.5 border-2 border-black rounded-lg text-sm"
                     data-testid="filter-niche" />
            </div>
          </label>
          <label className="block">
            <span className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">MIN LIFETIME VIEWS</span>
            <input type="number" value={minViews} onChange={e => setMinViews(Number(e.target.value))}
                   className="w-full mt-1 p-2.5 border-2 border-black rounded-lg text-sm" data-testid="filter-views" />
          </label>
          <label className="block">
            <span className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">MIN RETENTION %</span>
            <input type="number" value={minRet} onChange={e => setMinRet(Number(e.target.value))}
                   className="w-full mt-1 p-2.5 border-2 border-black rounded-lg text-sm" data-testid="filter-retention" />
          </label>
          <label className="block">
            <span className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">SORT BY</span>
            <select value={sort} onChange={e => setSort(e.target.value)}
                    className="w-full mt-1 p-2.5 border-2 border-black rounded-lg text-sm" data-testid="filter-sort">
              <option value="elo_desc">Elo (high → low)</option>
              <option value="views_desc">Lifetime views</option>
              <option value="retention_desc">Retention rate</option>
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-2 mt-4">
          {TIERS.map(t => (
            <button key={t} onClick={() => setTier(t)}
                    className={`oc-tab ${tier === t ? "active" : ""}`}
                    style={tier === t && t !== "ALL" ? { background: TIER_BG[t], color: t === "PLATINUM" ? "#000" : "#fff", borderColor: "#000" } : undefined}
                    data-testid={`tier-${t}`}>
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* GRID */}
      {loading ? (
        showTimeout ? (
          <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center animate-fade-in" data-testid="talent-timeout">
            <AlertCircle size={36} className="text-[#BF00FF] mb-3 animate-bounce" />
            <p className="font-display text-lg font-black text-black">Still loading... This is taking longer than expected.</p>
            <button onClick={load} className="oc-btn oc-btn-primary mt-4">Retry</button>
          </div>
        ) : showSkeleton ? (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5 animate-fade-in" data-testid="talent-skeleton">
            {[1, 2, 3].map(i => (
              <div key={i} className="oc-card h-[22rem] bg-[#F9F9F9] border-2 border-dashed border-gray-300 flex flex-col justify-between p-5">
                <div>
                  <div className="flex items-start gap-4">
                    <div className="w-16 h-16 rounded-xl bg-gray-200 oc-pulse shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="h-5 bg-gray-200 rounded w-2/3 oc-pulse" />
                      <div className="h-3 bg-gray-200 rounded w-1/2 oc-pulse" />
                      <div className="flex gap-2">
                        <div className="w-12 h-5 bg-gray-200 rounded oc-pulse" />
                        <div className="w-12 h-5 bg-gray-200 rounded oc-pulse" />
                      </div>
                    </div>
                  </div>
                  <div className="h-3 bg-gray-200 rounded w-full mt-4 oc-pulse" />
                  <div className="h-3 bg-gray-200 rounded w-3/4 mt-2 oc-pulse" />
                </div>
                <div className="grid grid-cols-2 gap-2 mt-4">
                  {[1, 2, 3, 4].map(j => (
                    <div key={j} className="h-12 bg-gray-200 rounded oc-pulse" />
                  ))}
                </div>
                <div className="flex gap-2 mt-4 pt-4 border-t border-dashed border-gray-200">
                  <div className="h-8 bg-gray-200 rounded flex-1 oc-pulse" />
                  <div className="h-8 bg-gray-200 rounded flex-1 oc-pulse" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="h-96" /> // spacer for under 300ms
        )
      ) : error ? (
        <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center" data-testid="talent-error">
          <AlertCircle size={36} className="text-[#BF00FF] mb-3" />
          <p className="font-display text-lg font-black text-black">{error}</p>
          <button onClick={load} className="oc-btn oc-btn-primary mt-4">Retry</button>
        </div>
      ) : items.length === 0 ? (
        <div className="oc-card text-center py-16"><p className="font-mono text-xs tracking-[0.25em] text-[#2D2D2D]">NO EDITORS MATCH</p></div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5" data-testid="talent-grid">
          {items.map(ed => <EditorCard key={ed.user_id} ed={ed} />)}
        </div>
      )}
    </div>
  );
}

const EditorCard = ({ ed }) => (
  <div className="oc-card flex flex-col" data-testid={`talent-${ed.user_id}`}>
    <div className="flex items-start gap-4">
      <img src={ed.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${ed.name}`}
           className="w-16 h-16 rounded-xl border-2 border-black flex-shrink-0" alt="" />
      <div className="flex-1 min-w-0">
        <p className="font-display text-lg font-black truncate">{ed.name}</p>
        <p className="font-mono text-[10px] text-[#BF00FF] truncate">@{ed.username}</p>
        <div className="flex items-center gap-2 mt-2">
          <span className="oc-chip" style={{ background: TIER_BG[ed.tier], color: ed.tier === "PLATINUM" ? "#000" : "#fff" }}>
            {ed.tier}
          </span>
          <span className="oc-chip" style={{ background: "#000", color: "#2CFF05" }}>
            <Award size={10}/> ELO {ed.elo}
          </span>
        </div>
      </div>
    </div>

    {ed.bio && <p className="text-xs text-[#2D2D2D] mt-3 line-clamp-2">{ed.bio}</p>}

    <div className="mt-4 grid grid-cols-2 gap-2">
      <Stat icon={Eye}        label="LIFETIME VIEWS"  value={fmtViews(ed.lifetime_views)} />
      <Stat icon={Wallet}     label="LIFETIME EARN"   value={`₹${fmt(ed.lifetime_earnings)}`} />
      <Stat icon={TrendingUp} label="AVG RETENTION"   value={`${ed.avg_retention}%`} />
      <Stat icon={Award}      label="CAMPAIGNS"       value={ed.campaigns_completed} />
    </div>

    <div className="mt-4 flex gap-2 pt-4 border-t-2 border-black">
      <a href={`/u/${ed.username}`} target="_blank" rel="noreferrer"
         className="oc-btn oc-btn-ghost flex-1 text-xs py-2" data-testid={`view-profile-${ed.user_id}`}>
        View Profile
      </a>
      <a href={`mailto:hello@outclip.io?subject=Hire ${ed.name}&body=I'd like to hire @${ed.username} for a campaign.`}
         className="oc-btn oc-btn-primary flex-1 text-xs py-2" data-testid={`hire-${ed.user_id}`}>
        Hire <ChevronRight size={12}/>
      </a>
    </div>
  </div>
);

const Stat = ({ icon: Icon, label, value }) => (
  <div className="p-2 border border-black rounded-md">
    <div className="flex items-center gap-1.5"><Icon size={10} className="text-[#2D2D2D]" />
      <p className="font-mono text-[9px] text-[#2D2D2D] tracking-[0.1em]">{label}</p>
    </div>
    <p className="font-display font-black text-sm mt-1">{value}</p>
  </div>
);
