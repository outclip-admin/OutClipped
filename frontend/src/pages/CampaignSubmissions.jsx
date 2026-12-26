import React, { useEffect, useState, useRef } from "react";
import { useParams, Link } from "react-router-dom";
import { getCampaign, listClips, lbCampaign, syncCampaignMetrics, deleteClip } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { ArrowLeft, RefreshCw, AlertCircle, ExternalLink, Trash2, Youtube, Instagram } from "lucide-react";
import CelebrationAnimation from "@/components/CelebrationAnimation";
import { SubmitClipModal } from "@/components/campaigns/SubmitClipModal";
import { SubmissionClipCards } from "@/components/campaigns/SubmissionClipCards";

export { SubmitClipModal };

export default function CampaignSubmissions() {
  const { id } = useParams();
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

  // Filter My Clips & verify enrollment before exposing clip submission CTA (Phase 2 guardrail preserved)
  const myClips = user ? clips.filter((cl) => cl.editor_id === user.user_id) : [];
  const isParticipant = Boolean(
    user && (
      lb.some((r) => r.editor?.user_id === user.user_id) ||
      myClips.some((cl) => !cl.is_deleted)
    )
  );

  // Sort Top Clips by OCV descending, excluding soft-deleted ones
  const topClips = [...clips]
    .filter((cl) => !cl.is_deleted)
    .sort((a, b) => (b.ocv || 0) - (a.ocv || 0));

  const getClipRank = (clipId) => {
    const idx = topClips.findIndex((cl) => cl.clip_id === clipId);
    return idx !== -1 ? idx + 1 : "—";
  };

  if (user?.role === "EDITOR") {
    const allowed = Array.isArray(c.allowed_platforms) && c.allowed_platforms.length > 0
      ? c.allowed_platforms
      : ["YOUTUBE_SHORTS"];
    const allowsYt = allowed.includes("YOUTUBE_SHORTS");
    const allowsIg = allowed.includes("INSTAGRAM_REELS");
    const platformLabel = allowsYt && allowsIg
      ? "YouTube Shorts or Instagram Reels"
      : allowsIg
        ? "Instagram Reels"
        : "YouTube Shorts";
    const accountLabel = allowsYt && allowsIg
      ? "verified YouTube channel or Instagram account"
      : allowsIg
        ? "connected Instagram account"
        : "verified YouTube channel";
    const isIgClip = (clip) =>
      clip?.platform === "INSTAGRAM_REELS" ||
      String(clip?.clip_url || "").toLowerCase().includes("instagram.com");
    const getThumb = (clip) => {
      if (isIgClip(clip)) {
        return clip?.yt_meta?.thumbnail_url || clip?.thumbnail_url || null;
      }
      if (clip?.video_id) return `https://i.ytimg.com/vi/${clip.video_id}/mqdefault.jpg`;
      const m = String(clip?.clip_url || "").match(/(?:shorts\/|v=|\/vi\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
      return m && m[1] ? `https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg` : null;
    };

    return (
      <div data-testid="campaign-submissions-page" className="space-y-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <Link
              to={`/app/campaigns/${id}`}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium mb-2"
              style={{ color: "var(--ed-muted)", textDecoration: "none" }}
              data-testid="back-btn"
            >
              <ArrowLeft size={14} />
              <span>Back to campaign</span>
            </Link>
            <p className="text-[12px] truncate" style={{ color: "var(--ed-muted)" }}>{c.title}</p>
            <h1 className="text-[24px] font-bold mt-0.5">Submissions</h1>
          </div>

          <div className="flex items-center gap-2">
            {syncMsg && (
              <span className="ed-chip ed-chip-success">{syncMsg}</span>
            )}
            <button
              type="button"
              onClick={handleSyncMetrics}
              disabled={syncing}
              className="ed-btn-ghost"
              data-testid="sync-metrics-btn"
            >
              <RefreshCw size={13} className={syncing ? "animate-spin" : ""} />
              <span>{syncing ? "Syncing…" : "Sync Metrics"}</span>
            </button>
          </div>
        </div>

        {actionError && (
          <div
            className="p-3.5 rounded-xl text-xs flex items-center justify-between gap-3"
            style={{ background: "var(--ed-danger-soft)", color: "var(--ed-danger)", border: "1px solid var(--ed-danger)" }}
            data-testid="submissions-action-error"
          >
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError("")} className="underline">Dismiss</button>
          </div>
        )}

        {c.status === "ACTIVE" && (
          isParticipant ? (
            <div className="ed-card flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4" data-testid="submit-hero">
              <div>
                <h2 className="text-[16px] font-bold">Submit a new {platformLabel}</h2>
                <p className="text-[12.5px] mt-1" style={{ color: "var(--ed-muted)" }}>
                  Submit from your {accountLabel} to automatically track views and OCV.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSubmit(true)}
                className="ed-btn-cobalt shrink-0"
                data-testid="submit-hero-btn"
              >
                Submit Clip
              </button>
            </div>
          ) : (
            <div className="ed-card flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4" data-testid="join-before-submit-banner">
              <div>
                <h2 className="text-[16px] font-bold">Join this campaign to submit clips</h2>
                <p className="text-[12.5px] mt-1" style={{ color: "var(--ed-muted)" }}>
                  Connect and select your {accountLabel} on the campaign page first.
                </p>
              </div>
              <Link to={`/app/campaigns/${id}`} className="ed-btn-cobalt shrink-0" data-testid="go-join-campaign-btn">
                Go to Campaign
              </Link>
            </div>
          )
        )}

        <div className="grid lg:grid-cols-2 gap-5">
          {/* My Clips */}
          <div className="space-y-3">
            <h3 className="text-[15px] font-semibold">My Clips ({myClips.length})</h3>
            {myClips.length === 0 ? (
              <div className="ed-empty-card" style={{ padding: "40px 20px" }} data-testid="my-clips-empty">
                <p className="text-[13px] font-semibold">No clips submitted yet</p>
              </div>
            ) : (
              myClips.map((cl) => {
                const thumb = getThumb(cl);
                return (
                  <div key={cl.clip_id} className="ed-card flex gap-3.5 items-start" style={{ padding: 14 }} data-testid={`my-clip-${cl.clip_id}`}>
                    <div
                      className="w-24 h-16 rounded-lg overflow-hidden shrink-0 flex items-center justify-center"
                      style={{ background: "var(--ed-elevated)" }}
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt=""
                          onError={(e) => { e.currentTarget.style.display = "none"; }}
                          className="w-full h-full object-cover"
                        />
                      ) : isIgClip(cl) ? (
                        <Instagram size={20} style={{ color: "#E1306C" }} />
                      ) : (
                        <Youtube size={20} style={{ color: "var(--ed-muted)" }} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <a href={cl.clip_url} target="_blank" rel="noreferrer" className="text-[13.5px] font-semibold truncate hover:underline inline-flex items-center gap-1" style={{ color: "var(--ed-text)" }}>
                          <span className="truncate">{cl.title || cl.clip_url}</span>
                          <ExternalLink size={11} style={{ color: "var(--ed-muted)" }} />
                        </a>
                        {!cl.is_deleted && c.status === "ACTIVE" && (
                          <button
                            type="button"
                            onClick={() => handleDeleteClip(cl.clip_id)}
                            disabled={deletingId === cl.clip_id}
                            style={{ color: "var(--ed-danger)", background: "none", border: "none", cursor: "pointer" }}
                            data-testid={`delete-clip-${cl.clip_id}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-[11.5px] flex-wrap" style={{ color: "var(--ed-muted)" }}>
                        <span>{Number(cl.views || 0).toLocaleString("en-IN")} views</span>
                        <span>{Number(cl.likes || 0).toLocaleString("en-IN")} likes</span>
                        <span className="font-semibold" style={{ color: "var(--ed-cobalt-light)" }}>{Number(cl.ocv || 0).toFixed(2)} OCV</span>
                        <span>#{getClipRank(cl.clip_id)}</span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Top Clips */}
          <div className="space-y-3">
            <h3 className="text-[15px] font-semibold">Top Clips ({topClips.length})</h3>
            {topClips.length === 0 ? (
              <div className="ed-empty-card" style={{ padding: "40px 20px" }} data-testid="top-clips-empty">
                <p className="text-[13px] font-semibold">No submissions yet</p>
              </div>
            ) : (
              topClips.map((cl, idx) => {
                const thumb = getThumb(cl);
                return (
                  <div key={cl.clip_id} className="ed-card flex gap-3.5 items-center" style={{ padding: 14 }} data-testid={`top-clip-${cl.clip_id}`}>
                    <span className="text-[14px] font-bold w-7 shrink-0">#{idx + 1}</span>
                    <div
                      className="w-20 h-14 rounded-lg overflow-hidden shrink-0 flex items-center justify-center"
                      style={{ background: "var(--ed-elevated)" }}
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt=""
                          onError={(e) => { e.currentTarget.style.display = "none"; }}
                          className="w-full h-full object-cover"
                        />
                      ) : isIgClip(cl) ? (
                        <Instagram size={18} style={{ color: "#E1306C" }} />
                      ) : (
                        <Youtube size={18} style={{ color: "var(--ed-muted)" }} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold truncate">{cl.editor?.name || "Editor"}</p>
                      <a href={cl.clip_url} target="_blank" rel="noreferrer" className="text-[11.5px] truncate block hover:underline" style={{ color: "var(--ed-cobalt-light)" }}>
                        {cl.title || cl.clip_url}
                      </a>
                      <p className="text-[11px] mt-0.5" style={{ color: "var(--ed-muted)" }}>
                        {Number(cl.views || 0).toLocaleString("en-IN")} views · {Number(cl.ocv || 0).toFixed(2)} OCV
                      </p>
                    </div>
                  </div>
                );
              })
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

  return (
    <div data-testid="campaign-submissions-page" className="space-y-8 w-full max-w-full overflow-hidden">
      <header className="flex items-center justify-between flex-wrap gap-4">
        <div className="min-w-0 flex-1">
          <Link to={`/app/campaigns/${id}`} className="font-mono text-xs tracking-[0.2em] flex items-center gap-1 mb-3 w-fit" data-testid="back-btn">
            <ArrowLeft size={14} /> BACK TO CAMPAIGN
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
      {c.status === "ACTIVE" && user?.role === "EDITOR" && (() => {
        const allowed = Array.isArray(c.allowed_platforms) && c.allowed_platforms.length > 0
          ? c.allowed_platforms
          : ["YOUTUBE_SHORTS"];
        const allowsYt = allowed.includes("YOUTUBE_SHORTS");
        const allowsIg = allowed.includes("INSTAGRAM_REELS");
        const platformLabel = allowsYt && allowsIg
          ? "YouTube Shorts or Instagram Reels"
          : allowsIg
            ? "Instagram Reels"
            : "YouTube Shorts";
        const accountLabel = allowsYt && allowsIg
          ? "verified YouTube channel or Instagram account"
          : allowsIg
            ? "connected Instagram account"
            : "verified YouTube channel";
        return isParticipant ? (
          <div className="oc-card bg-[#2CFF05] text-black border-2 border-black flex flex-col md:flex-row items-center justify-between p-6 gap-4 w-full min-w-0" data-testid="submit-hero">
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-2xl font-black">[ Submit New Clip ]</h2>
              <p className="text-sm mt-1">Submit your verified {platformLabel} link to fetch metrics automatically and earn rewards from the pool.</p>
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
              <p className="text-sm mt-1 text-[#2D2D2D]">Connect a {accountLabel} on the campaign page before submitting {platformLabel}.</p>
            </div>
            <Link
              to={`/app/campaigns/${id}`}
              className="oc-btn oc-btn-primary whitespace-nowrap shrink-0"
              data-testid="go-join-campaign-btn"
            >
              Go to Campaign
            </Link>
          </div>
        );
      })()}

      <SubmissionClipCards
        user={user}
        myClips={myClips}
        topClips={topClips}
        getClipRank={getClipRank}
        deletingId={deletingId}
        handleDeleteClip={handleDeleteClip}
      />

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
