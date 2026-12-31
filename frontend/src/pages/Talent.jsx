import React, { useEffect, useState, useRef } from "react";
import { Link } from "react-router-dom";
import { listTalent } from "@/lib/api";
import {
  Search, Award, TrendingUp, Eye, IndianRupee, ChevronRight, AlertCircle, Users
} from "lucide-react";
import HireEmailModal from "@/components/HireEmailModal";
import "@/styles/creator-theme.css";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtViews = (n) => {
  n = Number(n || 0);
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return String(n);
};

const TIERS = ["ALL", "DIAMOND", "PLATINUM", "GOLD", "SILVER", "BRONZE", "ROOKIE"];

const TIER_DOT = {
  DIAMOND: "#B69CFF",
  PLATINUM: "#4CC2FF",
  GOLD: "#F5B942",
  SILVER: "#BEBEBE",
  BRONZE: "#D48B54",
  ROOKIE: "#868686",
};

const formatTierLabel = (t) =>
  t === "ALL" ? "All tiers" : t.charAt(0) + t.slice(1).toLowerCase();

export default function Talent() {
  const [tier, setTier] = useState("ALL");
  const [niche, setNiche] = useState("");
  const [minViews, setMinViews] = useState(0);
  const [minRet, setMinRet] = useState(0);
  const [sort, setSort] = useState("elo_desc");
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);
  const [hireEditor, setHireEditor] = useState(null);

  const timer5000 = useRef(null);

  const load = () => {
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowTimeout(false);
    setError(null);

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
      .catch((err) => {
        console.warn("Failed to load editors:", err?.message || err);
        setError("Failed to load editors. Please try again.");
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
  }, [tier, niche, minViews, minRet, sort]);

  return (
    <div className="space-y-5" data-testid="talent-page">
      {/* Header */}
      <header>
        <h1 className="text-[24px] font-bold leading-[1.33] text-[var(--text)]">
          Discover editors
        </h1>
        <p className="text-[14px] text-[var(--muted)] mt-1 max-w-2xl">
          Browse verified editors by ELO, tier, retention, and lifetime performance. Open any profile to inspect their clips or send a direct collab offer.
        </p>
      </header>

      {/* Filters Card */}
      <div className="cp-card p-5 space-y-4" data-testid="filters">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          <label className="block sm:col-span-2">
            <span className="block text-[12px] font-medium text-[var(--muted)] mb-1.5">
              Search niche or bio
            </span>
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)] pointer-events-none"
              />
              <input
                value={niche}
                onChange={(e) => setNiche(e.target.value)}
                placeholder="Gaming, podcast, sports, commentary…"
                className="cp-input !pl-10"
                data-testid="filter-niche"
              />
            </div>
          </label>

          <label className="block">
            <span className="block text-[12px] font-medium text-[var(--muted)] mb-1.5">
              Min lifetime views
            </span>
            <input
              type="number"
              min="0"
              value={minViews}
              onChange={(e) => setMinViews(Number(e.target.value))}
              className="cp-input tabular-nums"
              data-testid="filter-views"
            />
          </label>

          <label className="block">
            <span className="block text-[12px] font-medium text-[var(--muted)] mb-1.5">
              Min retention %
            </span>
            <input
              type="number"
              min="0"
              max="100"
              value={minRet}
              onChange={(e) => setMinRet(Number(e.target.value))}
              className="cp-input tabular-nums"
              data-testid="filter-retention"
            />
          </label>

          <label className="block">
            <span className="block text-[12px] font-medium text-[var(--muted)] mb-1.5">
              Sort by
            </span>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="cp-input cursor-pointer"
              data-testid="filter-sort"
            >
              <option value="elo_desc">ELO (high → low)</option>
              <option value="views_desc">Lifetime views</option>
              <option value="retention_desc">Retention rate</option>
            </select>
          </label>
        </div>

        {/* Tier Filter Pills */}
        <div className="flex flex-wrap gap-2 pt-1">
          {TIERS.map((t) => {
            const active = tier === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setTier(t)}
                className={
                  active
                    ? "inline-flex items-center gap-2 h-9 px-3.5 rounded-[12px] text-[13px] font-medium bg-[var(--accent-soft)] text-[var(--text)] border border-[var(--accent-mid)] transition-colors"
                    : "inline-flex items-center gap-2 h-9 px-3.5 rounded-[12px] text-[13px] font-medium bg-transparent text-[var(--muted)] hover:text-[var(--text)] border border-[var(--border)] hover:border-[var(--border-hover)] transition-colors"
                }
                data-testid={`tier-${t}`}
              >
                {t !== "ALL" && (
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: TIER_DOT[t] || "#868686" }}
                  />
                )}
                <span>{formatTierLabel(t)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Results Grid */}
      {loading ? (
        showTimeout ? (
          <div
            className="cp-card p-12 text-center flex flex-col items-center justify-center gap-3"
            data-testid="talent-timeout"
          >
            <AlertCircle size={28} style={{ color: "var(--accent)" }} />
            <p className="text-[16px] font-bold text-[var(--text)] cp-heading">
              Still loading... This is taking longer than expected.
            </p>
            <button type="button" onClick={load} className="cp-btn-primary mt-2">
              Retry
            </button>
          </div>
        ) : (
          <div
            className="grid md:grid-cols-2 lg:grid-cols-3 gap-5 animate-pulse"
            data-testid="talent-skeleton"
          >
            {[1, 2, 3].map((i) => (
              <div key={i} className="cp-card p-5 h-[320px] flex flex-col justify-between">
                <div className="flex items-start gap-3.5">
                  <div
                    className="w-14 h-14 rounded-[14px] shrink-0"
                    style={{ background: "var(--elevated)" }}
                  />
                  <div className="flex-1 space-y-2 pt-1">
                    <div
                      className="h-4 rounded w-2/3"
                      style={{ background: "var(--elevated)" }}
                    />
                    <div
                      className="h-3 rounded w-1/3"
                      style={{ background: "var(--elevated)" }}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {[1, 2, 3, 4].map((j) => (
                    <div
                      key={j}
                      className="h-14 rounded-[12px]"
                      style={{ background: "var(--elevated)" }}
                    />
                  ))}
                </div>
                <div className="flex gap-2.5 pt-3 border-t border-[var(--border)]">
                  <div
                    className="h-10 rounded-[12px] flex-1"
                    style={{ background: "var(--elevated)" }}
                  />
                  <div
                    className="h-10 rounded-[12px] flex-1"
                    style={{ background: "var(--elevated)" }}
                  />
                </div>
              </div>
            ))}
          </div>
        )
      ) : error ? (
        <div
          className="cp-card p-12 text-center flex flex-col items-center justify-center gap-3"
          data-testid="talent-error"
        >
          <AlertCircle size={28} style={{ color: "var(--accent)" }} />
          <p className="text-[16px] font-bold text-[var(--text)] cp-heading">{error}</p>
          <button type="button" onClick={load} className="cp-btn-primary mt-2">
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="cp-card p-14 text-center">
          <div
            className="w-11 h-11 rounded-[12px] mx-auto flex items-center justify-center mb-3"
            style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
          >
            <Users size={20} />
          </div>
          <p className="text-[16px] font-bold text-[var(--text)] cp-heading">
            No editors match your filters
          </p>
          <p className="text-[13px] text-[var(--muted)] mt-1">
            Try clearing the niche query or lowering the minimum views/retention thresholds.
          </p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5" data-testid="talent-grid">
          {items.map((ed) => (
            <EditorCard key={ed.user_id} ed={ed} onHire={setHireEditor} />
          ))}
        </div>
      )}

      {/* Hire Modal */}
      <HireEmailModal
        isOpen={!!hireEditor}
        onClose={() => setHireEditor(null)}
        editor={hireEditor}
      />
    </div>
  );
}

const EditorCard = ({ ed, onHire }) => {
  const [imgBroken, setImgBroken] = useState(false);
  const displayName = ed.display_name || ed.name || "Editor";
  const initial = String(displayName).trim().charAt(0).toUpperCase() || "E";
  const hasAvatar =
    Boolean(ed.avatar_url) &&
    !String(ed.avatar_url).includes("api.dicebear.com") &&
    !imgBroken;
  const tierKey = String(ed.tier || "ROOKIE").toUpperCase();

  return (
    <div
      className="cp-card p-5 flex flex-col justify-between w-full max-w-full overflow-hidden hover:border-[var(--border-hover)] transition-colors"
      data-testid={`talent-${ed.user_id}`}
    >
      <div>
        <div className="flex items-start gap-3.5 min-w-0">
          {hasAvatar ? (
            <img
              src={ed.avatar_url}
              alt={displayName}
              referrerPolicy="no-referrer"
              onError={() => setImgBroken(true)}
              className="w-14 h-14 rounded-[14px] object-cover border border-[var(--border)] shrink-0"
            />
          ) : (
            <div
              className="w-14 h-14 rounded-[14px] flex items-center justify-center text-[20px] font-bold shrink-0 select-none cp-heading"
              style={{
                background: "var(--accent-soft)",
                color: "var(--accent)",
                border: "1px solid var(--accent-mid)",
              }}
            >
              {initial}
            </div>
          )}

          <div className="flex-1 min-w-0">
            <h3 className="text-[16px] font-bold text-[var(--text)] truncate cp-heading">
              {displayName}
            </h3>
            <p className="font-mono text-[12.5px] truncate mt-0.5" style={{ color: "var(--accent)" }}>
              @{ed.username}
            </p>
            <div className="flex items-center gap-1.5 mt-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-medium border border-[var(--border)] bg-[var(--elevated)] text-[var(--text)]">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ background: TIER_DOT[tierKey] || "#868686" }}
                />
                {formatTierLabel(tierKey)}
              </span>
              <span
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11.5px] font-medium tabular-nums"
                style={{
                  background: "var(--accent-soft)",
                  color: "var(--accent)",
                  border: "1px solid var(--accent-mid)",
                }}
              >
                <Award size={11} />
                ELO {ed.elo}
              </span>
            </div>
          </div>
        </div>

        <p className="text-[13px] text-[var(--muted)] mt-3.5 line-clamp-2 break-words [overflow-wrap:anywhere] min-h-[38px]">
          {ed.bio || "Verified short-form video editor on OutClipped."}
        </p>

        <div className="mt-3.5 grid grid-cols-2 gap-2.5 tabular-nums">
          <Stat icon={Eye} label="Lifetime views" value={fmtViews(ed.lifetime_views)} />
          <Stat
            icon={IndianRupee}
            label="Earnings & payouts"
            value={`₹${fmt(ed.lifetime_earnings)}`}
          />
          <Stat icon={TrendingUp} label="Avg retention" value={`${ed.avg_retention || 0}%`} />
          <Stat icon={Award} label="Campaigns" value={ed.campaigns_completed || 0} />
        </div>
      </div>

      <div className="mt-4 pt-4 border-t border-[var(--border)] flex gap-2.5">
        <Link
          to={`/talent/${ed.username}`}
          className="cp-btn-ghost flex-1 !h-10 !px-3 !text-[14px]"
          data-testid={`view-profile-${ed.user_id}`}
        >
          View Profile
        </Link>
        <button
          type="button"
          onClick={() => onHire(ed)}
          className="cp-btn-primary flex-1 !h-10 !px-3 !text-[14px]"
          data-testid={`hire-${ed.user_id}`}
        >
          <span>Hire</span>
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
};

const Stat = ({ icon: Icon, label, value }) => (
  <div className="p-3 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
    <div className="flex items-center gap-1.5 text-[var(--muted)]">
      <Icon size={12} className="shrink-0" />
      <p className="text-[11.5px] truncate">{label}</p>
    </div>
    <p className="text-[16px] font-bold text-[var(--text)] mt-1 tabular-nums cp-heading">
      {value}
    </p>
  </div>
);
