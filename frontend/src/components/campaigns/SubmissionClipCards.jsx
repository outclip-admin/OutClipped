import React from "react";
import { ExternalLink, Calendar, Eye, Award, RefreshCw, Trash2 } from "lucide-react";

export const fmt = (n) => {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return Intl.NumberFormat("en-US").format(Math.round(n || 0));
};

export const fmtOcv = (n) => {
  if (n === undefined || n === null) return "0.00";
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return Number(n).toFixed(2);
};

export const fmtDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" });
};

const FALLBACK_THUMBNAIL = "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=400&q=80";

export const getThumbnail = (clip) => {
  const url = clip.clip_url || "";
  if (clip.platform === "INSTAGRAM_REELS" || url.toLowerCase().includes("instagram.com")) {
    return clip.yt_meta?.thumbnail_url || clip.thumbnail_url || FALLBACK_THUMBNAIL;
  }
  if (clip.video_id) {
    return `https://i.ytimg.com/vi/${clip.video_id}/mqdefault.jpg`;
  }
  const match = url.match(/(?:shorts\/|v=|\/vi\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (match && match[1]) {
    return `https://i.ytimg.com/vi/${match[1]}/mqdefault.jpg`;
  }
  return FALLBACK_THUMBNAIL;
};

export const SubmissionClipCards = ({
  user,
  myClips,
  topClips,
  getClipRank,
  deletingId,
  handleDeleteClip,
}) => {
  return (
    <div className="grid lg:grid-cols-2 gap-8">
      {/* Left: My Clips */}
      <div className="space-y-4">
        <h3 className="font-display text-2xl font-black flex items-center gap-2">
          <Award size={20} /> My Clips
        </h3>

        {!user ? (
          <div className="oc-card text-center py-12">
            <p className="font-mono text-xs tracking-[0.2em]">PLEASE SIGN IN TO VIEW YOUR CLIPS</p>
          </div>
        ) : myClips.length === 0 ? (
          <div className="oc-card text-center py-12" data-testid="my-clips-empty">
            <p className="font-mono text-xs tracking-[0.2em]">YOU HAVEN'T SUBMITTED ANY CLIPS YET</p>
          </div>
        ) : (
          <div className="space-y-4">
            {myClips.map((cl) => {
              const thumbnail = getThumbnail(cl);
              return (
                <div key={cl.clip_id} className={`oc-card border-2 border-black p-4 flex flex-col sm:flex-row gap-4 ${cl.is_deleted ? "opacity-60" : ""}`} data-testid={`my-clip-${cl.clip_id}`}>
                  <div className="w-full sm:w-36 aspect-video rounded-lg overflow-hidden border-2 border-black relative flex-shrink-0 bg-black">
                    <img
                      src={thumbnail}
                      onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = FALLBACK_THUMBNAIL; }}
                      className="w-full h-full object-cover"
                      alt={cl.title || "Clip thumbnail"}
                    />
                    <div className="absolute top-2 left-2 bg-[#BF00FF] text-white px-2 py-0.5 rounded font-display font-black text-xs border border-black shadow-[1px_1px_0px_0px_rgba(0,0,0,1)]">
                      {fmtOcv(cl.ocv)} OCV
                    </div>
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-4 min-w-0">
                        <a href={cl.clip_url} target="_blank" rel="noreferrer" className="font-display font-black text-sm text-black hover:text-[#BF00FF] hover:underline flex items-center gap-1 min-w-0 flex-1 truncate" title={cl.title || cl.clip_url}>
                          <span className="truncate">{cl.title || cl.clip_url.replace("https://", "")}</span> <ExternalLink size={12} className="shrink-0 inline" />
                        </a>
                        <div className="flex items-center gap-2 shrink-0">
                          {cl.is_deleted ? (
                            <span className="font-mono text-[9px] bg-red-600 text-white border border-black px-1.5 py-0.5 rounded shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] font-black uppercase shrink-0">
                              Unavailable
                            </span>
                          ) : (
                            <button
                              onClick={() => handleDeleteClip(cl.clip_id)}
                              disabled={deletingId === cl.clip_id}
                              className="text-red-600 hover:text-red-800 hover:bg-red-50 p-1.5 rounded border border-black/20 hover:border-black transition-colors shrink-0"
                              title="Delete submission"
                              data-testid={`delete-clip-${cl.clip_id}`}
                            >
                              <Trash2 size={14} className={deletingId === cl.clip_id ? "animate-pulse" : ""} />
                            </button>
                          )}
                        </div>
                      </div>
                      {cl.channel_name && (
                        <p className="font-mono text-[10px] text-gray-500 truncate">by {cl.channel_name}</p>
                      )}
                      <div className="flex items-center gap-3 text-gray-400 font-mono text-[10px] mt-1 flex-wrap">
                        <span className="flex items-center gap-1">
                          <Calendar size={12} /> Submitted {fmtDate(cl.submitted_at)}
                        </span>
                        {cl.last_synced_at && (
                          <span className="flex items-center gap-1 text-[#BF00FF] font-semibold">
                            <RefreshCw size={10} /> Synced {fmtDate(cl.last_synced_at)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-black/10">
                      <div className="w-1/2 sm:w-1/3 md:w-1/6">
                        <p className="font-mono text-[9px] text-gray-500">VIEWS</p>
                        <p className="font-display font-black text-xs md:text-sm">{fmt(cl.views)}</p>
                      </div>
                      <div className="w-1/2 sm:w-1/3 md:w-1/6">
                        <p className="font-mono text-[9px] text-gray-500">LIKES</p>
                        <p className="font-display font-black text-xs md:text-sm">{fmt(cl.likes || 0)}</p>
                      </div>
                      <div className="w-1/2 sm:w-1/3 md:w-1/6">
                        <p className="font-mono text-[9px] text-gray-500">COMMENTS</p>
                        <p className="font-display font-black text-xs md:text-sm">{fmt(cl.comments || 0)}</p>
                      </div>
                      <div className="w-1/2 sm:w-1/3 md:w-1/6">
                        <p className="font-mono text-[9px] text-gray-500">OCV</p>
                        <p className="font-display font-black text-xs md:text-sm">{fmtOcv(cl.ocv)}</p>
                      </div>
                      <div className="w-1/2 sm:w-1/3 md:w-1/6">
                        <p className="font-mono text-[9px] text-gray-500">ENGAGEMENT</p>
                        <p className="font-display font-black text-xs md:text-sm">{Number(cl.engagement_pct || 0).toFixed(1)}%</p>
                      </div>
                      <div className="w-1/2 sm:w-1/3 md:w-1/6">
                        <p className="font-mono text-[9px] text-gray-500">RANK</p>
                        <p className="font-display font-black text-xs md:text-sm">#{getClipRank(cl.clip_id)}</p>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Top Clips */}
      <div className="space-y-4">
        <h3 className="font-display text-2xl font-black flex items-center gap-2">
          <Eye size={20} /> Top Clips
        </h3>

        {topClips.length === 0 ? (
          <div className="oc-card text-center py-12" data-testid="top-clips-empty">
            <p className="font-mono text-xs tracking-[0.2em]">NO SUBMISSIONS YET</p>
          </div>
        ) : (
          <div className="space-y-4">
            {topClips.map((cl, idx) => {
              const rank = idx + 1;
              const isMe = user && cl.editor_id === user.user_id;
              const badgeBg = rank === 1 ? "#2CFF05" : rank === 2 ? "#BF00FF" : rank === 3 ? "#2D2D2D" : "#fff";
              const badgeFg = rank === 1 ? "#000" : rank === 2 ? "#fff" : rank === 3 ? "#fff" : "#000";
              const thumbnail = getThumbnail(cl);

              return (
                <div key={cl.clip_id} className={`oc-card border-2 border-black p-4 flex flex-col sm:flex-row items-center gap-4 w-full max-w-full overflow-hidden ${isMe ? "bg-black/5" : ""}`} data-testid={`top-clip-${cl.clip_id}`}>
                  <div className="flex items-center gap-3 w-full sm:w-auto shrink-0">
                    <div
                      className="w-10 h-10 rounded-full border-2 border-black flex items-center justify-center font-display font-black text-xl shrink-0 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
                      style={{ background: badgeBg, color: badgeFg }}
                    >
                      #{rank}
                    </div>

                    <div className="w-28 aspect-video rounded-lg overflow-hidden border-2 border-black relative shrink-0 bg-black sm:hidden block">
                      <img
                        src={thumbnail}
                        onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = FALLBACK_THUMBNAIL; }}
                        className="w-full h-full object-cover"
                        alt={cl.title || "Clip thumbnail"}
                      />
                      <div className="absolute bottom-1 right-1 bg-black/80 text-white px-1 py-0.5 rounded font-mono text-[9px] border border-black/40">
                        {fmt(cl.views)} views
                      </div>
                    </div>
                  </div>

                  <div className="w-28 aspect-video rounded-lg overflow-hidden border-2 border-black relative shrink-0 bg-black hidden sm:block">
                    <img
                      src={thumbnail}
                      onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = FALLBACK_THUMBNAIL; }}
                      className="w-full h-full object-cover"
                      alt={cl.title || "Clip thumbnail"}
                    />
                    <div className="absolute bottom-1 right-1 bg-black/80 text-white px-1 py-0.5 rounded font-mono text-[9px] border border-black/40">
                      {fmt(cl.views)} views
                    </div>
                  </div>

                  <div className="flex-1 min-w-0 w-full sm:w-auto">
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src={cl.editor?.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${cl.editor?.name || "editor"}`}
                        className="w-6 h-6 rounded-full border border-black shrink-0"
                        alt=""
                      />
                      <p className="text-sm font-semibold truncate min-w-0 flex-1">{cl.editor?.name || "Anonymous"}</p>
                      {isMe && (
                        <span className="font-mono text-[9px] bg-[#2CFF05] text-black border border-black px-1 rounded shrink-0">YOU</span>
                      )}
                    </div>
                    <a href={cl.clip_url} target="_blank" rel="noreferrer" className="font-mono text-xs text-[#BF00FF] truncate hover:underline block mt-1.5 min-w-0" title={cl.title || cl.clip_url}>
                      {cl.title || cl.clip_url.replace("https://", "")}
                    </a>
                    <div className="flex items-center gap-2 font-mono text-[10px] text-gray-500 mt-1 flex-wrap">
                      <span><b>{fmt(cl.views)}</b> views</span>
                      <span>•</span>
                      <span><b>{fmt(cl.likes || 0)}</b> likes</span>
                      <span>•</span>
                      <span><b>{fmt(cl.comments || 0)}</b> comments</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0 w-full sm:w-auto flex sm:flex-col justify-between sm:justify-center border-t sm:border-t-0 pt-2 sm:pt-0 border-black/10 sm:min-w-[110px]">
                    <p className="font-mono text-[9px] text-gray-500 hidden sm:block">VERIFIED OCV</p>
                    <span className="font-mono text-[10px] text-gray-500 sm:hidden">VERIFIED OCV</span>
                    <p className="font-display font-black text-sm md:text-base text-[#2CFF05] bg-black px-2 py-0.5 rounded inline-block text-center mt-0.5 shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] border border-black">
                      {fmtOcv(cl.ocv)} OCV
                    </p>
                    <p className="font-mono text-[10px] text-gray-500 mt-1 font-bold">
                      {Number(cl.engagement_pct || 0).toFixed(1)}% ENG
                    </p>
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

export default SubmissionClipCards;
