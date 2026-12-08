import React from "react";
import { Link } from "react-router-dom";
import { ShieldCheck, Lock } from "lucide-react";
import { fmt } from "./profileUtils";

export const EditorMilestonesColumn = ({
  data,
  t,
  isOwner,
  tierInfo,
  stats,
  activeCampaigns,
  approvalRate,
  winRate,
  navigate,
}) => {
  return (
    <div className="lg:col-span-3 space-y-6">
      {/* Rank & Level Progress Card */}
      <div className={t.card}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-display font-black text-sm text-black">Milestone Progress</h3>
          <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-purple-500/10 text-purple-600 border border-purple-500/20">
            Tier Progress
          </span>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between items-baseline">
            <span className="font-display font-black text-lg text-purple-700">{tierInfo.current}</span>
            <span className="font-mono text-xs text-gray-500">Next: {tierInfo.next}</span>
          </div>

          <div className="w-full bg-gray-100 rounded-full h-2.5 overflow-hidden border border-black/10">
            <div
              className="bg-gradient-to-r from-purple-500 to-indigo-500 h-full rounded-full transition-all duration-500"
              style={{ width: `${tierInfo.progress}%` }}
            />
          </div>

          <div className="flex justify-between items-center text-[10px] font-mono text-gray-500 pt-0.5">
            <span>{tierInfo.progress}% completed</span>
            <span>{Number(stats.lifetime_ocv).toFixed(1)} / {tierInfo.nextAt} OCV</span>
          </div>
        </div>
      </div>

      {/* Active Submissions (Owner) vs Credibility (Visitor) */}
      {isOwner ? (
        <div className="rounded-3xl p-5 bg-[#0B132B] border border-[#1C2541] text-white shadow-xl space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display font-black text-sm text-white">Active Submissions</h3>
              <p className="font-mono text-[9px] text-gray-400">Enrolled campaigns ({activeCampaigns.length}/5)</p>
            </div>
            <ShieldCheck className="text-[#2CFF05]" size={18} />
          </div>

          {activeCampaigns.length === 0 ? (
            <div className="text-center py-8 border border-dashed border-[#1C2541] rounded-2xl">
              <p className="font-mono text-xs text-gray-400 mb-3">Not enrolled in any active bounties</p>
              <button onClick={() => navigate("/app/campaigns")} className="px-3.5 py-1.5 bg-[#2CFF05] text-black rounded-xl font-mono text-[10px] font-bold hover:scale-[1.02] transition-transform">
                Browse Active
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {activeCampaigns.map((ac) => {
                const camp = ac.campaign || {};
                const part = ac.participation || {};
                const payout = part.projected_payout_inr ?? part.projected_payout ?? Math.floor((part.total_ocv || 0) / 10);

                return (
                  <div key={camp.campaign_id} className="p-3 bg-[#1C2541] rounded-2xl border border-white/5 space-y-2 flex flex-col justify-between w-full max-w-full overflow-hidden" data-testid={`active-camp-${camp.campaign_id}`}>
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <h4 className="font-display font-black text-xs text-white truncate min-w-0 flex-1" title={camp.title}>{camp.title}</h4>
                      <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-[#2CFF05]/10 text-[#2CFF05] border border-[#2CFF05]/20 font-bold shrink-0">
                        #{part.rank || "—"}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
                      <div className="bg-black/20 p-1 rounded-lg">
                        <p className="text-[8px] font-mono text-gray-400">OCV</p>
                        <p className="font-mono font-bold text-white text-xs">{Number(part.total_ocv || 0).toFixed(1)}</p>
                      </div>
                      <div className="bg-black/20 p-1 rounded-lg">
                        <p className="text-[8px] font-mono text-gray-400">Clips</p>
                        <p className="font-mono font-bold text-white text-xs">{ac.my_clips || 0}</p>
                      </div>
                      <div className="bg-black/20 p-1 rounded-lg">
                        <p className="text-[8px] font-mono text-gray-400">Est. Payout</p>
                        <p className="font-mono font-bold text-[#2CFF05] text-xs">₹{fmt(payout)}</p>
                      </div>
                    </div>

                    <div className="pt-1 flex items-center gap-2">
                      <Link to={`/app/campaigns/${camp.campaign_id}`} className="w-full py-1.5 bg-[#2CFF05] text-black rounded-lg font-mono text-[9px] font-bold text-center hover:scale-[1.02] transition-transform">
                        Submit Clips
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className={`${t.card} space-y-4`}>
          <h3 className="font-display font-black text-sm text-black">Editor Credibility</h3>
          <div className="grid grid-cols-2 gap-3 text-center">
            <div className="bg-gray-50 p-3 rounded-2xl border border-black/10">
              <p className="text-[9px] font-mono text-gray-500 uppercase">Approval Rate</p>
              <p className="font-display font-black text-lg text-emerald-600">{approvalRate}%</p>
            </div>
            <div className="bg-gray-50 p-3 rounded-2xl border border-black/10">
              <p className="text-[9px] font-mono text-gray-500 uppercase">Win Rate</p>
              <p className="font-display font-black text-lg text-blue-600">{winRate}%</p>
            </div>
          </div>
        </div>
      )}

      {/* Earned Achievements */}
      <div className={`${t.card} space-y-4`} data-testid="awards">
        <h3 className="font-display font-black text-sm text-black">Earned Achievements</h3>
        <div className="space-y-2.5">
          {(data.badges || []).map(b => (
            <div key={b.id}
              className="p-3 rounded-2xl border border-black/10 bg-gray-50 flex items-center gap-3 relative"
              style={{ opacity: b.earned ? 1 : 0.45 }}
              data-testid={`badge-${b.id}`}>
              <div className="text-2xl">{b.icon}</div>
              <div className="min-w-0 flex-1">
                <p className="font-display font-black text-xs text-black">{b.name}</p>
                <p className="text-[10px] text-gray-500 line-clamp-1">{b.description}</p>
              </div>
              {b.earned ? (
                <span className="px-2 py-0.5 rounded-full text-[8px] font-mono font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">EARNED</span>
              ) : (
                <Lock size={12} className="text-gray-400" />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default EditorMilestonesColumn;
