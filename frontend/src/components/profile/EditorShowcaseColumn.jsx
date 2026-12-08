import React from "react";
import { Plus, Play } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, Cell } from "recharts";
import { SubmissionHeatmap } from "./SubmissionHeatmap";
import { fmtViews } from "./profileUtils";

export const EditorShowcaseColumn = ({
  data,
  t,
  theme,
  isOwner,
  weeklyChartData,
  weeklySubmissions,
  weeklyGoal,
  nearestDeadline,
  recentClips,
  totalClips,
  setShowAddClip,
  activeCampaigns,
  pendingReviewCampaigns,
  completedCampaigns,
}) => {
  return (
    <div className="lg:col-span-5 space-y-6">
      {/* Weekly Performance and Heatmap */}
      <div className="space-y-6">
        {/* Weekly Chart */}
        <div className={t.card} data-testid="points-chart">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display font-black text-sm text-black">Weekly Performance</h3>
              <p className="font-mono text-[9px] text-gray-500">OCV earned last 7 days</p>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
              Live
            </span>
          </div>
          {weeklyChartData.every(x => x.ocv === 0) ? (
            <div className="h-36 flex items-center justify-center border border-dashed border-black/10 rounded-2xl">
              <p className="text-xs text-gray-400 font-mono">No submissions this week</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={150}>
              <BarChart data={weeklyChartData}>
                <XAxis dataKey="name" stroke="#71717a" fontSize={10} axisLine={false} tickLine={false} />
                <YAxis stroke="#71717a" fontSize={10} axisLine={false} tickLine={false} width={25} />
                <Tooltip cursor={{ fill: "transparent" }} contentStyle={{ background: "#000", border: "1px solid #000", color: "#fff", borderRadius: 8, fontSize: 11 }} />
                <Bar dataKey="ocv" name="OCV" radius={[4, 4, 0, 0]} fill="#2CFF05">
                  {weeklyChartData.map((_, i) => <Cell key={i} fill={i % 2 === 0 ? "#2CFF05" : "#BF00FF"} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Submission Activity Heatmap */}
        <div>
          <SubmissionHeatmap
            clips={data.all_clips || []}
            theme={theme}
            t={t}
            weeklySubmissions={weeklySubmissions}
            weeklyGoal={weeklyGoal}
            nearestDeadline={nearestDeadline}
          />
        </div>
      </div>

      {/* Submissions Timeline / Clips Showcase */}
      <div className={t.card}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-display font-black text-lg text-black">Submissions Timeline</h3>
            <p className="font-mono text-[10px] text-gray-500">Chronological history of clip submissions</p>
          </div>
          {isOwner && totalClips < 6 && (
            <button onClick={() => setShowAddClip(true)} className="px-3 py-1 bg-[#2CFF05] text-black border border-black rounded-lg font-mono text-[11px] font-bold hover:scale-[1.02] transition-transform flex items-center gap-1" data-testid="add-clip-btn">
              <Plus size={12} /> Add clip
            </button>
          )}
        </div>

        {recentClips.length === 0 ? (
          <div className="text-center py-12 border border-dashed border-black/10 rounded-2xl">
            <p className="font-mono text-xs text-gray-400">No submissions found</p>
          </div>
        ) : (
          <div className="relative border-l-2 border-black/10 pl-4 ml-2 space-y-6">
            {recentClips.map((clip) => {
              const status = (clip.status || "PENDING").toUpperCase();
              let statusPill = (
                <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-blue-500/10 text-blue-600 border border-blue-500/20">
                  Under Review
                </span>
              );
              if (status === "APPROVED") {
                statusPill = (
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                    Views Verified
                  </span>
                );
              } else if (status === "REJECTED") {
                statusPill = (
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-rose-500/10 text-rose-600 border border-rose-500/20">
                    Rejected
                  </span>
                );
              }

              const campObj = activeCampaigns.find(ac => ac.campaign?.campaign_id === clip.campaign_id)
                || pendingReviewCampaigns.find(ac => ac.campaign?.campaign_id === clip.campaign_id)
                || completedCampaigns.find(ac => ac.campaign?.campaign_id === clip.campaign_id);
              const title = clip.title || campObj?.campaign?.title || `Campaign #${clip.campaign_id?.slice(0, 6)}`;

              return (
                <div key={clip.clip_id} className="relative group flex items-start justify-between gap-4 w-full min-w-0" data-testid={`clip-card-${clip.clip_id}`}>
                  <div className="absolute -left-[23px] top-1.5 w-2.5 h-2.5 rounded-full bg-blue-500 border border-white shrink-0" />

                  <div className="flex gap-3 min-w-0 flex-1 items-center">
                    <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 border border-black/10 shrink-0 overflow-hidden flex items-center justify-center">
                      {clip.thumbnail_url ? (
                        <img src={clip.thumbnail_url} className="w-full h-full object-cover" alt="" />
                      ) : (
                        <Play className="text-white opacity-50" size={16} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className={`text-sm font-bold truncate overflow-hidden text-ellipsis whitespace-nowrap ${t.textPri}`} title={title}>{title}</h4>
                      <p className="text-[10px] font-mono text-gray-500 mt-0.5 truncate">
                        {clip.submitted_at ? new Date(clip.submitted_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""} · {fmtViews(clip.views)} views
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <span className="px-2 py-0.5 bg-gray-100 rounded-lg border border-black/10 font-mono text-[10px] font-bold text-black shrink-0">
                      {Number(clip.ocv || clip.points || 0).toFixed(1)} OCV
                    </span>
                    <div className="shrink-0">{statusPill}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default EditorShowcaseColumn;
