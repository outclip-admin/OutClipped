import React, { useEffect, useState, useRef } from "react";
import { getDashboard, getMyFullProfile, listClips } from "@/lib/api";
import { useNavigate } from "react-router-dom";
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, Cell } from "recharts";
import { ArrowUpRight, Plus, Wallet as WalletIcon, Receipt, CheckCircle2, X, AlertCircle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { ProfileView, SubmissionHeatmap } from "@/pages/Profile";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtOcv = (n) => n !== undefined && n !== null ? Number(n).toFixed(2) : "0.00";
const fmtDate = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { day: "2-digit", month: "short" }) + " · " +
         d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
};

const Stat = ({ label, value, bg, color, tid, children, className = "" }) => {
  const isDark = color === "#fff" || bg === "#2D2D2D" || bg === "#BF00FF";
  return (
    <div className={`oc-card oc-card-offset relative overflow-visible ${className}`} style={{ background: bg, color, borderColor: "#000" }} data-testid={tid}>
      <div className="relative z-10">
        <p className={`font-mono text-[10px] tracking-[0.25em] uppercase ${isDark ? "text-neutral-400 font-bold" : "opacity-80 font-bold"}`}>{label}</p>
        <p className={`font-display text-4xl md:text-5xl font-black mt-2 ${isDark ? "text-white text-neutral-100 font-semibold" : ""}`}>{value}</p>
      </div>
      {children}
    </div>
  );
};

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);
  const navigate = useNavigate();
  const { user, setUser } = useAuth();

  const timer5000 = useRef(null);

  const load = () => {
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowTimeout(false);
    setError(null);

    timer5000.current = setTimeout(() => {
      setShowTimeout(true);
    }, 5000);

    getMyFullProfile()
      .then(async (profileData) => {
        try {
          const [dashData, clipsData] = await Promise.all([
            getDashboard(),
            listClips({ editor_id: profileData?.user_id })
          ]);
          setData({ ...profileData, ...dashData, dashboard: dashData, all_clips: clipsData });
        } catch (e) {
          console.warn("Failed to load dashboard details:", e?.message || e);
          setError("Failed to load dashboard data. Please try again.");
        }
      })
      .catch(err => {
        console.warn("Failed to load dashboard data:", err?.message || err);
        setError("Failed to load dashboard data. Please try again.");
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
  }, []);

  if (loading) {
    if (showTimeout) {
      return (
        <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center animate-fade-in" data-testid="dashboard-timeout">
          <AlertCircle size={36} className="text-[#BF00FF] mb-3 animate-bounce" />
          <p className="font-display text-lg font-black text-black">Still loading... This is taking longer than expected.</p>
          <button onClick={load} className="oc-btn oc-btn-primary mt-4">Retry</button>
        </div>
      );
    }
    return (
      <div className="space-y-8 animate-fade-in" data-testid="dashboard-skeleton">
          {/* Header skeleton */}
          <div className="h-10 bg-gray-200 rounded w-1/4 oc-pulse" />
          
          {/* Stats grid skeleton */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {[1, 2, 3].map(i => (
              <div key={i} className="oc-card oc-card-offset h-28 bg-[#F9F9F9] border-2 border-dashed border-gray-300 flex flex-col justify-between p-4">
                <div className="w-20 h-3 bg-gray-200 rounded oc-pulse" />
                <div className="w-28 h-8 bg-gray-200 rounded mt-2 oc-pulse" />
              </div>
            ))}
          </div>

          {/* Section skeleton */}
          <div>
            <div className="h-6 bg-gray-200 rounded w-1/5 mb-4 oc-pulse" />
            <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-5">
              {[1, 2, 3].map(i => (
                <div key={i} className="oc-card h-32 bg-[#F9F9F9] border-2 border-dashed border-gray-200 flex flex-col justify-between p-4">
                  <div className="h-5 bg-gray-200 rounded w-2/3 oc-pulse" />
                  <div className="grid grid-cols-3 gap-2 mt-4">
                    <div className="h-6 bg-gray-200 rounded oc-pulse" />
                    <div className="h-6 bg-gray-200 rounded oc-pulse" />
                    <div className="h-6 bg-gray-200 rounded oc-pulse" />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Chart card skeleton */}
          <div className="oc-card h-64 bg-[#F9F9F9] border-2 border-dashed border-gray-200 flex flex-col justify-between p-4">
            <div className="h-5 bg-gray-200 rounded w-1/4 oc-pulse" />
            <div className="h-44 bg-gray-100 rounded w-full mt-4 oc-pulse" />
          </div>
        </div>
      );
  }

  if (error) {
    return (
      <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center" data-testid="dashboard-error">
        <AlertCircle size={36} className="text-[#BF00FF] mb-3" />
        <p className="font-display text-lg font-black text-black">{error}</p>
        <button onClick={load} className="oc-btn oc-btn-primary mt-4">Retry</button>
      </div>
    );
  }

  if (data?.role === "EDITOR") {
    return <EditorDash data={data} onReload={load} />;
  }
  return <CreatorDash data={data} navigate={navigate} />;
}


const EditorDash = ({ data, onReload }) => {
  const { stats, active_campaigns, pending_review_campaigns = [], completed_campaigns = [], recent_clips } = data;
  const chartData = (recent_clips || []).slice(0, 8).reverse().map((c, i) => ({
    name: `C${i + 1}`, ocv: c.ocv || 0, views: c.views || 0,
  }));
  return (
    <div data-testid="editor-dashboard">
      <header className="flex items-end justify-between flex-wrap gap-4 mb-6 sm:mb-8">
        <div>
          <p className="font-mono text-xs tracking-[0.3em] text-[#8C8C8C] uppercase">DASHBOARD</p>
          <h1 className="font-display text-4xl md:text-5xl font-black mt-1">Where you're climbing.</h1>
        </div>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5 mb-8 sm:mb-10">
        <Stat tid="stat-paid" label="Wallet Balance" value={`₹ ${fmt(stats.wallet_balance)}`} bg="#2CFF05" color="#000" />
        <Stat tid="stat-pending" label="Pending Settlement" value={`₹ ${fmt(stats.pending_earnings)}`} bg="#BF00FF" color="#fff" />
        <Stat tid="stat-campaigns" label="Total Earnings" value={`₹ ${fmt(stats.total_earnings)}`} bg="#2D2D2D" color="#fff" />
      </div>

      {/* Active campaigns FIRST */}
      <div className="mb-8 sm:mb-10">
        <h3 className="font-display text-2xl font-black mb-4">Active campaigns</h3>
        {active_campaigns.length === 0 ? (
          <div className="oc-card text-center py-12" data-testid="empty-campaigns">
            <p className="font-mono text-xs tracking-[0.2em]">YOU HAVEN'T JOINED ANY ACTIVE CAMPAIGNS YET</p>
            <a href="/app/campaigns" className="oc-btn oc-btn-primary mt-5">Browse campaigns</a>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-4 sm:gap-5">
            {active_campaigns.map(({ campaign, participation, my_clips }) => (
              <a key={campaign.campaign_id} href={`/app/campaigns/${campaign.campaign_id}`}
                 className="oc-card hover:translate-y-[-2px] transition-transform border-[#2CFF05] flex flex-col justify-between w-full max-w-full overflow-hidden" data-testid={`active-camp-${campaign.campaign_id}`}>
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <h4 className="font-display text-xl font-black break-words [overflow-wrap:anywhere] line-clamp-2 min-w-0 flex-1" title={campaign.title}>{campaign.title}</h4>
                  <span className="oc-chip shrink-0" style={{ background: "#2CFF05", color: "#000" }}>#{participation?.rank || "—"}</span>
                </div>
                <div className="grid grid-cols-3 gap-3 mt-4 text-sm">
                  <div><p className="font-mono text-[10px] text-[#2D2D2D]">OCV</p><p className="font-display font-black text-lg">{fmtOcv(participation?.total_ocv)}</p></div>
                  <div><p className="font-mono text-[10px] text-[#2D2D2D]">CLIPS</p><p className="font-display font-black text-lg">{my_clips}</p></div>
                  <div><p className="font-mono text-[10px] text-[#2D2D2D]">EST. EARN</p><p className="font-display font-black text-lg text-[#BF00FF]">₹{fmt(participation?.projected_payout_inr ?? participation?.projected_payout ?? participation?.estimated_earnings ?? (participation?.total_ocv || 0))}</p></div>
                </div>
              </a>
            ))}
          </div>
        )}
      </div>

      {/* Pending review campaigns */}
      {pending_review_campaigns.length > 0 && (
        <div className="mb-8 sm:mb-10 animate-fade-in">
          <h3 className="font-display text-2xl font-black mb-4">Pending review campaigns</h3>
          <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-4 sm:gap-5">
            {pending_review_campaigns.map(({ campaign, participation, my_clips }) => (
              <a key={campaign.campaign_id} href={`/app/campaigns/${campaign.campaign_id}`}
                 className="oc-card hover:translate-y-[-2px] transition-transform border-[#E5A93C] flex flex-col justify-between w-full max-w-full overflow-hidden" data-testid={`pending-camp-${campaign.campaign_id}`}>
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <h4 className="font-display text-xl font-black break-words [overflow-wrap:anywhere] line-clamp-2 min-w-0 flex-1" title={campaign.title}>{campaign.title}</h4>
                  <span className="oc-chip shrink-0" style={{ background: "#E5A93C", color: "#000" }}>#{participation?.rank || "—"}</span>
                </div>
                <div className="grid grid-cols-3 gap-3 mt-4 text-sm">
                  <div><p className="font-mono text-[10px] text-[#2D2D2D]">OCV</p><p className="font-display font-black text-lg">{fmtOcv(participation?.total_ocv)}</p></div>
                  <div><p className="font-mono text-[10px] text-[#2D2D2D]">CLIPS</p><p className="font-display font-black text-lg">{my_clips}</p></div>
                  <div><p className="font-mono text-[10px] text-[#2D2D2D]">EST. EARN</p><p className="font-display font-black text-lg text-[#BF00FF]">₹{fmt(participation?.projected_payout_inr ?? participation?.projected_payout ?? participation?.estimated_earnings ?? (participation?.total_ocv || 0))}</p></div>
                </div>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Completed campaigns */}
      {completed_campaigns.length > 0 && (
        <div className="mb-8 sm:mb-10 animate-fade-in">
          <h3 className="font-display text-2xl font-black mb-4">Completed campaigns</h3>
          <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-4 sm:gap-5">
            {completed_campaigns.map(({ campaign, participation, my_clips }) => (
              <a key={campaign.campaign_id} href={`/app/campaigns/${campaign.campaign_id}`}
                 className="oc-card hover:translate-y-[-2px] transition-transform border-black flex flex-col justify-between w-full max-w-full overflow-hidden" data-testid={`completed-camp-${campaign.campaign_id}`}>
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <h4 className="font-display text-xl font-black break-words [overflow-wrap:anywhere] line-clamp-2 min-w-0 flex-1" title={campaign.title}>{campaign.title}</h4>
                  <span className="oc-chip shrink-0" style={{ background: "#000", color: "#2CFF05" }}>#{participation?.rank || "—"}</span>
                </div>
                <div className="grid grid-cols-3 gap-3 mt-4 text-sm">
                  <div><p className="font-mono text-[10px] text-[#2D2D2D]">OCV</p><p className="font-display font-black text-lg">{fmtOcv(participation?.total_ocv)}</p></div>
                  <div><p className="font-mono text-[10px] text-[#2D2D2D]">CLIPS</p><p className="font-display font-black text-lg">{my_clips}</p></div>
                  <div><p className="font-mono text-[10px] text-[#2D2D2D]">EARNED</p><p className="font-display font-black text-lg text-[#2CFF05]">₹{fmt(participation?.payout_amount ?? participation?.projected_payout_inr ?? participation?.projected_payout ?? participation?.estimated_earnings ?? (participation?.total_ocv || 0))}</p></div>
                </div>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Recent Clip OCV BELOW Active campaigns */}
      <div className="oc-card" data-testid="points-chart" data-test-ocv-chart="true">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-display text-2xl font-black">Recent clip OCV</h3>
          <span className="oc-chip" style={{ background: "#000", color: "#2CFF05" }}>LAST 8 CLIPS</span>
        </div>
        {chartData.length === 0 ? (
          <p className="text-sm text-[#2D2D2D] py-12 text-center font-mono uppercase">NO CLIPS YET - SUBMIT YOUR FIRST.</p>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={chartData}>
              <XAxis dataKey="name" stroke="#000" fontFamily="JetBrains Mono" fontSize={11} />
              <YAxis stroke="#000" fontFamily="JetBrains Mono" fontSize={11} />
              <Tooltip contentStyle={{ background: "#000", border: "2px solid #2CFF05", color: "#fff", borderRadius: 8 }} />
              <Bar dataKey="ocv" name="OCV" radius={[6, 6, 0, 0]} maxBarSize={48}>
                {chartData.map((_, i) => <Cell key={i} fill={i % 2 === 0 ? "#2CFF05" : "#BF00FF"} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
};

const CreatorDash = ({ data, navigate }) => {
  const { stats, my_campaigns, top_editors } = data;
  return (
    <div data-testid="creator-dashboard">
      <header className="flex items-end justify-between flex-wrap gap-4 mb-6 sm:mb-8">
        <div>
          <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">DASHBOARD · CREATOR</p>
          <h1 className="font-display text-4xl md:text-5xl font-black mt-1">Your campaigns at a glance.</h1>
        </div>
        <button className="oc-btn oc-btn-primary" onClick={() => navigate("/app/campaigns/new")} data-testid="new-campaign-btn">
          <Plus size={16}/> New campaign
        </button>
      </header>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-5 mb-8 sm:mb-10">
        <Stat tid="stat-camps" label="Campaigns Posted" value={stats.campaigns_posted} bg="#2CFF05" color="#000" />
        <Stat tid="stat-clips" label="Total Clips Received" value={fmt(stats.total_clips)} bg="#BF00FF" color="#fff" />
        <Stat tid="stat-paid" label="Total Paid Out" value={`₹ ${fmt(stats.total_paid_out)}`} bg="#2D2D2D" color="#fff" />
        <Stat tid="stat-escrow" label="In Escrow" value={`₹ ${fmt(stats.in_escrow)}`} bg="#fff" color="#000" />
      </div>
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="oc-card lg:col-span-2" data-testid="my-campaigns">
          <h3 className="font-display text-2xl font-black mb-4">My campaigns</h3>
          {my_campaigns.length === 0 ? <p className="font-mono text-xs tracking-[0.2em] py-8 text-center">NO CAMPAIGNS YET</p> :
            <div className="space-y-3">
              {my_campaigns.map(c => (
                <a key={c.campaign_id} href={`/app/campaigns/${c.campaign_id}`}
                   className="flex items-center justify-between p-4 border-2 border-black rounded-lg hover:bg-[#2CFF05] transition-colors group gap-3 min-w-0">
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-lg font-black truncate">{c.title}</p>
                    <p className="font-mono text-[10px] text-[#2D2D2D] tracking-[0.2em] mt-1 truncate">{c.status} · {c.content_type}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-display font-black text-2xl">₹{fmt(c.bounty_pool)}</p>
                    <p className="font-mono text-[10px] text-[#2D2D2D]">BOUNTY</p>
                  </div>
                </a>
              ))}
            </div>}
        </div>
        <div className="oc-card" data-testid="top-editors">
          <h3 className="font-display text-2xl font-black mb-4">Top editors</h3>
          {top_editors.length === 0 ? <p className="font-mono text-xs tracking-[0.2em] py-8 text-center">NO DATA YET</p> :
            <ol className="space-y-3">
              {top_editors.map((t, i) => (
                <li key={t.editor.user_id} className="flex items-center gap-3 p-3 rounded-lg min-w-0"
                    style={{ background: i === 0 ? "#2CFF05" : i === 1 ? "#BF00FF" : "#2D2D2D", color: i === 0 ? "#000" : "#fff" }}>
                  <span className="font-display font-black text-2xl shrink-0">#{i + 1}</span>
                  <img src={t.editor.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${t.editor.name}`}
                       className="w-9 h-9 rounded-full border-2 border-black shrink-0" alt="" />
                  <div className="flex-1 min-w-0">
                    <p className="font-bold truncate">{t.editor.name}</p>
                    <p className="font-mono text-[10px] opacity-80">{fmtOcv(t.ocv)} OCV</p>
                  </div>
                  <ArrowUpRight size={18} className="shrink-0" />
                </li>
              ))}
            </ol>}
        </div>
      </div>
    </div>
  );
};
