import React, { useEffect, useState, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { getCampaign, submitClip, listClips, lbCampaign, syncCampaignMetrics, deleteClip } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { ArrowLeft, ExternalLink, Calendar, Eye, Award, RefreshCw, Trash2, AlertCircle } from "lucide-react";
import CelebrationAnimation from "@/components/CelebrationAnimation";

const fmt = (n) => {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return Intl.NumberFormat("en-US").format(Math.round(n || 0));
};
const fmtOcv = (n) => {
  if (n === undefined || n === null) return "0.00";
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return Number(n).toFixed(2);
};
const fmtDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" });
};

const getThumbnail = (clip) => {
  if (clip.video_id) {
    return `https://i.ytimg.com/vi/${clip.video_id}/mqdefault.jpg`;
  }
  const url = clip.clip_url || "";
  const match = url.match(/(?:shorts\/|v=|\/vi\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (match && match[1]) {
    return `https://i.ytimg.com/vi/${match[1]}/mqdefault.jpg`;
  }
  return `https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=400&q=80`;
};

export const SubmitClipModal = ({ campaign, onClose, onDone }) => {
  const [clipUrl, setClipUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (!clipUrl.trim()) return;
    setBusy(true);
    setError("");
    try {
      await submitClip({
        campaign_id: campaign.campaign_id,
        platform: "YOUTUBE_SHORTS",
        clip_url: clipUrl.trim(),
      });
      onDone();
    } catch (e) {
      let errMsg = "Failed to submit clip.";
      const detail = e.response?.data?.detail;
      if (typeof detail === "string") {
        errMsg = detail;
      } else if (Array.isArray(detail)) {
        errMsg = detail.map(d => d.msg || d.message).join(", ");
      } else if (detail && typeof detail === "object") {
        errMsg = detail.message || detail.msg || JSON.stringify(detail);
      } else if (e.response?.data?.message) {
        errMsg = e.response.data.message;
      } else if (e.message) {
        errMsg = e.message;
      }
      setError(errMsg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="submit-modal">
      <div className="oc-card w-full max-w-md bg-white max-h-[90vh] overflow-y-auto">
        <h2 className="font-display text-2xl font-black mb-1">Submit a YouTube Short</h2>
        <p className="text-sm text-[#2D2D2D] mb-4">Only public YouTube Shorts links from your verified channel are supported. Views, likes, and comments are fetched automatically from YouTube.</p>
        <div className="space-y-4 text-sm">
          <label className="block">
            <span className="font-mono text-[10px] tracking-[0.2em]">YOUTUBE SHORTS URL</span>
            <input
              value={clipUrl}
              onChange={e => { setClipUrl(e.target.value); if (error) setError(""); }}
              placeholder="https://youtube.com/shorts/..."
              className="w-full mt-1 p-3 border-2 border-black rounded-lg font-mono text-sm"
              data-testid="clip-url"
              autoFocus
            />
          </label>
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border-2 border-red-500 text-red-700 font-mono text-xs flex items-start gap-2" data-testid="submit-clip-error">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>
        <div className="mt-6 flex gap-3 justify-end">
          <button onClick={onClose} className="oc-btn oc-btn-ghost" data-testid="cancel-submit">Cancel</button>
          <button onClick={submit} disabled={busy || !clipUrl.trim()} className="oc-btn oc-btn-primary" data-testid="confirm-submit">
            {busy ? "Submitting…" : "Submit clip"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default function CampaignSubmissions() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [c, setC] = useState(null);
  const [clips, setClips] = useState([]);
  const [lb, setLb] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState("");
  const [showSubmit, setShowSubmit] = useState(false);
  const [showCelebration, setShowCelebration] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState("");
  const [deletingId, setDeletingId] = useState(null);

  const timer5000 = useRef(null);

  const refresh = async (forceRefresh = false, showLoader = false) => {
    if (timer5000.current) clearTimeout(timer5000.current);
    if (showLoader) {
      setLoading(true);
      setShowTimeout(false);
    }
    setLoadError(null);

    timer5000.current = setTimeout(() => {
      setShowTimeout(true);
    }, 5000);

    try {
      const [campaignData, clipsData, lbData] = await Promise.all([
        getCampaign(id, { forceRefresh }),
        listClips({ campaign_id: id }, { forceRefresh }),
        lbCampaign(id, { forceRefresh })
      ]);
      setC(campaignData);
      setClips(Array.isArray(clipsData) ? clipsData : []);
      setLb(Array.isArray(lbData) ? lbData : []);
    } catch (e) {
      console.error("Failed to load submissions page data:", e);
      const detail = e.response?.data?.detail;
      if (e?.response?.status === 401) {
        setLoadError("Please sign in to view campaign submissions.");
      } else {
        setLoadError(typeof detail === "string" ? detail : "Could not load campaign submissions.");
      }
    } finally {
      if (timer5000.current) clearTimeout(timer5000.current);
      setLoading(false);
    }
  };

  const handleSyncMetrics = async () => {
    setSyncing(true);
    setSyncMsg("");
    setActionError("");
    try {
      const res = await syncCampaignMetrics(id);
      setSyncMsg(`Synced ${res.synced_clips_count || 0} clip(s)`);
      await refresh(true, false);
    } catch (e) {
      console.error("Failed to sync metrics:", e);
      const detail = e.response?.data?.detail;
      let msg = "Sync failed";
      if (typeof detail === "string") msg = detail;
      else if (e.message) msg = e.message;
      setSyncMsg(msg);
    } finally {
      setSyncing(false);
      setTimeout(() => setSyncMsg(""), 5000);
    }
  };

  const handleDeleteClip = async (clipId) => {
    if (!window.confirm("Are you sure you want to delete this submission?")) {
      return;
    }
    setDeletingId(clipId);
    setActionError("");
    try {
      await deleteClip(clipId);
      await refresh(true, false);
    } catch (e) {
      console.error("Failed to delete clip:", e);
      const detail = e.response?.data?.detail;
      setActionError(typeof detail === "string" ? detail : "Failed to delete submission.");
    } finally {
      setDeletingId(null);
    }
  };

  useEffect(() => {
    refresh(false, true);
    return () => {
      if (timer5000.current) clearTimeout(timer5000.current);
    };
  }, [id]);

  if (loading) {
    if (showTimeout) {
      return (
        <div className="oc-card text-center py-16 border-2 border-black max-w-xl mx-auto my-8 flex flex-col items-center justify-center animate-fade-in" data-testid="submissions-timeout">
          <AlertCircle size={36} className="text-[#BF00FF] mb-3 animate-bounce" />
          <p className="font-display text-lg font-black text-black">Still loading... This is taking longer than expected.</p>
          <button onClick={() => refresh(true, true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
        </div>
      );
    }
    return <p className="font-mono text-sm oc-pulse p-10">LOADING SUBMISSIONS…</p>;
  }
  if (!c || loadError) {
    return (
      <div className="oc-card text-center py-14 border-2 border-black max-w-xl mx-auto my-8 space-y-4" data-testid="submissions-load-error">
        <AlertCircle size={36} className="text-[#BF00FF] mx-auto" />
        <p className="font-display text-xl font-black text-black">{loadError || "Campaign not found."}</p>
        <div className="flex justify-center gap-3">
          <Link to="/app/campaigns" className="oc-btn oc-btn-ghost text-xs">Back to Campaigns</Link>
          <button onClick={() => refresh(true, true)} className="oc-btn oc-btn-primary text-xs">Retry</button>
        </div>
      </div>
    );
  }

  // Filter My Clips & verify enrollment before exposing clip submission CTA
  const myClips = user ? clips.filter(cl => cl.editor_id === user.user_id) : [];
  const isParticipant = Boolean(
    user && (
      lb.some(r => r.editor?.user_id === user.user_id) ||
      myClips.some(cl => !cl.is_deleted)
    )
  );

  // Sort Top Clips by OCV descending, excluding soft-deleted ones
  const topClips = [...clips]
    .filter(cl => !cl.is_deleted)
    .sort((a, b) => (b.ocv || 0) - (a.ocv || 0));

  const getClipRank = (clipId) => {
    const idx = topClips.findIndex(cl => cl.clip_id === clipId);
    return idx !== -1 ? idx + 1 : "—";
  };

  return (
    <div data-testid="campaign-submissions-page" className="space-y-8 w-full max-w-full overflow-hidden">
      <header className="flex items-center justify-between flex-wrap gap-4">
        <div className="min-w-0 flex-1">
          <Link to={`/app/campaigns/${id}`} className="font-mono text-xs tracking-[0.2em] flex items-center gap-1 mb-3 w-fit" data-testid="back-btn">
            <ArrowLeft size={14}/> BACK TO CAMPAIGN
          </Link>
          <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D] uppercase truncate max-w-xl" title={c.title}>{c.title}</p>
          <h1 className="font-display text-4xl md:text-5xl font-black mt-1">Submissions</h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {syncMsg && (
            <span className="font-mono text-xs text-[#2CFF05] bg-black px-2.5 py-1 rounded border border-black shadow-[1px_1px_0px_0px_rgba(0,0,0,1)]">
              {syncMsg}
            </span>
          )}
          <button
            onClick={handleSyncMetrics}
            disabled={syncing}
            className="oc-btn text-xs flex items-center gap-1.5 py-2 px-3 whitespace-nowrap bg-[#00F0FF] text-black border-2 border-black font-display font-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] hover:bg-[#00D8FF] transition-all"
            data-testid="sync-metrics-btn"
            title="Refresh latest views, likes & comments from YouTube & Instagram"
          >
            <RefreshCw size={14} className={syncing ? "animate-spin" : ""} />
            {syncing ? "Syncing..." : "Sync Metrics"}
          </button>

        </div>
      </header>


      {actionError && (
        <div className="p-4 rounded-xl bg-red-50 border-2 border-red-500 text-red-700 font-mono text-xs flex items-center justify-between gap-3" data-testid="submissions-action-error">
          <div className="flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{actionError}</span>
          </div>
          <button onClick={() => setActionError("")} className="underline font-bold shrink-0">Dismiss</button>
        </div>
      )}

      {/* Submit New Clip Hero Box (only shown when editor has joined the active campaign) */}
      {c.status === "ACTIVE" && user?.role === "EDITOR" && (
        isParticipant ? (
          <div className="oc-card bg-[#2CFF05] text-black border-2 border-black flex flex-col md:flex-row items-center justify-between p-6 gap-4 w-full min-w-0" data-testid="submit-hero">
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-2xl font-black">[ Submit New Clip ]</h2>
              <p className="text-sm mt-1">Submit your verified YouTube Shorts link to fetch metrics automatically and earn rewards from the pool.</p>
            </div>
            <button 
              onClick={() => setShowSubmit(true)} 
              className="oc-btn oc-btn-secondary whitespace-nowrap shrink-0"
              data-testid="submit-hero-btn"
            >
              Submit Clip
            </button>
          </div>
        ) : (
          <div className="oc-card bg-[#FAF0FF] text-black border-2 border-black flex flex-col md:flex-row items-center justify-between p-6 gap-4 w-full min-w-0" data-testid="join-before-submit-banner">
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-2xl font-black">Join this campaign to submit clips</h2>
              <p className="text-sm mt-1 text-[#2D2D2D]">Connect a verified YouTube channel on the campaign page before submitting Shorts.</p>
            </div>
            <Link
              to={`/app/campaigns/${id}`}
              className="oc-btn oc-btn-primary whitespace-nowrap shrink-0"
              data-testid="go-join-campaign-btn"
            >
              Go to Campaign
            </Link>
          </div>
        )
      )}

      {/* Grid for My Clips & Top Clips */}
      <div className="grid lg:grid-cols-2 gap-8">
        {/* Left: My Clips */}
        <div className="space-y-4">
          <h3 className="font-display text-2xl font-black flex items-center gap-2">
            <Award size={20}/> My Clips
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
              {myClips.map(cl => {
                const thumbnail = getThumbnail(cl);
                return (
                  <div key={cl.clip_id} className={`oc-card border-2 border-black p-4 flex flex-col sm:flex-row gap-4 ${cl.is_deleted ? "opacity-60" : ""}`} data-testid={`my-clip-${cl.clip_id}`}>
                    <div className="w-full sm:w-36 aspect-video rounded-lg overflow-hidden border-2 border-black relative flex-shrink-0 bg-black">
                      <img src={thumbnail} className="w-full h-full object-cover" alt={cl.title || "Clip thumbnail"} />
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
                            <Calendar size={12}/> Submitted {fmtDate(cl.submitted_at)}
                          </span>
                          {cl.last_synced_at && (
                            <span className="flex items-center gap-1 text-[#BF00FF] font-semibold">
                              <RefreshCw size={10}/> Synced {fmtDate(cl.last_synced_at)}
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
            <Eye size={20}/> Top Clips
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
                        <img src={thumbnail} className="w-full h-full object-cover" alt={cl.title || "Clip thumbnail"} />
                        <div className="absolute bottom-1 right-1 bg-black/80 text-white px-1 py-0.5 rounded font-mono text-[9px] border border-black/40">
                          {fmt(cl.views)} views
                        </div>
                      </div>
                    </div>
                    
                    <div className="w-28 aspect-video rounded-lg overflow-hidden border-2 border-black relative shrink-0 bg-black hidden sm:block">
                      <img src={thumbnail} className="w-full h-full object-cover" alt={cl.title || "Clip thumbnail"} />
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

      {showSubmit && isParticipant && (
        <SubmitClipModal 
          campaign={c} 
          onClose={() => setShowSubmit(false)} 
          onDone={async () => { 
            setShowSubmit(false); 
            setShowCelebration(true);
            await refresh(true, false); 
          }} 
        />
      )}

      <CelebrationAnimation
        isOpen={showCelebration}
        onClose={() => setShowCelebration(false)}
        title="Clip Submitted Successfully! 🎉"
        subtitle="Your clip is live in the campaign! Real-time metrics and leaderboard sync will begin shortly."
      />
    </div>
  );
}


