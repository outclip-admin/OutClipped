import React, { useEffect, useState, useRef } from "react";
import { useParams, Link } from "react-router-dom";
import { getCampaign, listClips, lbCampaign, syncCampaignMetrics, deleteClip } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { ArrowLeft, RefreshCw, AlertCircle } from "lucide-react";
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
