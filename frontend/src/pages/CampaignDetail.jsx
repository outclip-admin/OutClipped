import React, { useEffect, useState, useRef } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import {
  getCampaign,
  joinCampaign,
  cancelCampaign,
  adminApprovalDecision,
  adminStartSettlement,
  adminPayEditor,
  listClips,
  lbCampaign,
  getVerifiedChannels,
  getConnectedSocialAccounts,
  openGoogleLoginPopup
} from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { ArrowLeft, Upload, Youtube, Instagram, Check, AlertCircle, Play, ChevronRight } from "lucide-react";
import CelebrationAnimation from "@/components/CelebrationAnimation";
import AuthModal from "@/components/AuthModal";
import { SubmitClipModal } from "@/components/campaigns/SubmitClipModal";
import { VerifyPromptModal, JoinModal } from "@/components/campaigns/CampaignJoinModals";
import { BriefView, AssetsView, getPlatformName } from "@/components/campaigns/CampaignInfoTabs";
import { CampaignHeroCard } from "@/components/campaigns/CampaignHeroCard";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtOcv = (n) => (n !== undefined && n !== null ? Number(n).toFixed(2) : "0.00");
const getAllowedPlatforms = (campaign) =>
  Array.isArray(campaign?.allowed_platforms) && campaign.allowed_platforms.length > 0
    ? campaign.allowed_platforms
    : ["YOUTUBE_SHORTS"];

const buildEligibleJoinAccounts = (ytList, igList, allowed) => {
  const items = [];
  if (allowed.includes("YOUTUBE_SHORTS")) {
    for (const ch of ytList || []) {
      const value = ch.channel_id || ch.handle;
      if (!value) continue;
      items.push({
        key: `yt:${value}`,
        platform: "YOUTUBE_SHORTS",
        value,
        channel_id: ch.channel_id,
        handle: ch.handle,
        title: ch.title,
        thumbnail: ch.thumbnail,
      });
    }
  }
  if (allowed.includes("INSTAGRAM_REELS")) {
    for (const acc of igList || []) {
      if (!acc || acc.verified === false || acc.reauth_required || acc.token_status !== "active") {
        continue;
      }
      const value = acc.account_id || acc.handle;
      if (!value) continue;
      const cleanHandle = (acc.handle || "").replace(/^@+/, "");
      items.push({
        key: `ig:${value}`,
        platform: "INSTAGRAM_REELS",
        value,
        account_id: acc.account_id,
        handle: acc.handle,
        title: acc.title || (cleanHandle ? `@${cleanHandle}` : acc.account_id),
        thumbnail: acc.thumbnail,
      });
    }
  }
  return items;
};

export default function CampaignDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, setUser, refresh: refreshUser } = useAuth();
  const [c, setC] = useState(null);
  const [clips, setClips] = useState([]);
  const [lb, setLb] = useState([]);
  const [tab, setTab] = useState("OVERVIEW");
  const [showSubmit, setShowSubmit] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [showVerifyPrompt, setShowVerifyPrompt] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showCheckout, setShowCheckout] = useState(false);
  const [showCelebration, setShowCelebration] = useState(false);
  const [celebrationMsg, setCelebrationMsg] = useState({
    title: "Clip Submitted Successfully! 🎉",
    subtitle: "Your clip is live in the campaign. Track your views and climb the leaderboard!"
  });
  const [toast, setToast] = useState(null);
  const [actionError, setActionError] = useState("");
  const [joinError, setJoinError] = useState("");
  const [verifiedChannels, setVerifiedChannels] = useState([]);
  const [igAccounts, setIgAccounts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);

  const timer5000 = useRef(null);

  const refresh = async (forceRefresh = false, showLoader = true) => {
    if (timer5000.current) clearTimeout(timer5000.current);

    if (showLoader) {
      setLoading(true);
      setShowTimeout(false);
    }
    setError(null);

    timer5000.current = setTimeout(() => {
      setShowTimeout(true);
    }, 5000);

    try {
      const [cc, cl, l] = await Promise.all([
        getCampaign(id, { forceRefresh }),
        listClips({ campaign_id: id }, { forceRefresh }),
        lbCampaign(id, { forceRefresh })
      ]);
      setC(cc);
      setClips(cl || []);
      setLb(l || []);
    } catch (err) {
      console.error(err);
      if (err?.response?.status === 401) {
        setError("Please sign in to view campaign details.");
      } else {
        const detail = err?.response?.data?.detail;
        setError(typeof detail === "string" ? detail : "Failed to load campaign details. Please try again.");
      }
    } finally {
      if (timer5000.current) clearTimeout(timer5000.current);
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh(false, true);
    return () => {
      if (timer5000.current) clearTimeout(timer5000.current);
    };
  }, [id]);

  useEffect(() => {
    let active = true;
    if (!user?.user_id || user?.role !== "EDITOR") {
      setVerifiedChannels([]);
      setIgAccounts([]);
      return () => { active = false; };
    }
    Promise.allSettled([
      getVerifiedChannels(),
      getConnectedSocialAccounts("instagram"),
    ]).then(([ytRes, igRes]) => {
      if (!active) return;
      if (ytRes.status === "fulfilled") {
        setVerifiedChannels(Array.isArray(ytRes.value?.youtube) ? ytRes.value.youtube : []);
      } else {
        setVerifiedChannels([]);
      }
      if (igRes.status === "fulfilled") {
        const list = Array.isArray(igRes.value?.accounts)
          ? igRes.value.accounts
          : Array.isArray(igRes.value?.instagram)
            ? igRes.value.instagram
            : [];
        setIgAccounts(list);
      } else {
        setIgAccounts([]);
      }
    });
    return () => { active = false; };
  }, [user?.user_id, user?.role]);

  useEffect(() => {
    if (c && location.state?.triggerCheckout) {
      setShowCheckout(true);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [c, location.state]);

  if (loading) {
    if (user?.role === "CREATOR") {
      if (showTimeout) {
        return (
          <div className="cp-card p-12 text-center flex flex-col items-center justify-center gap-3" data-testid="campaign-detail-timeout">
            <AlertCircle size={28} style={{ color: "var(--accent)" }} />
            <p className="text-[16px] font-bold text-[var(--text)]">Still loading... This is taking longer than expected.</p>
            <button type="button" onClick={() => refresh(true, true)} className="cp-btn-primary mt-2">Retry</button>
          </div>
        );
      }
      return (
        <div className="space-y-5 animate-pulse" data-testid="campaign-detail-skeleton">
          <div className="h-8 w-56 rounded-[12px]" style={{ background: "var(--card)" }} />
          <div className="cp-card h-52" />
          <div className="cp-card h-64" />
        </div>
      );
    }
    if (showTimeout) {
      return (
        <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center animate-fade-in" data-testid="campaign-detail-timeout">
          <AlertCircle size={36} className="text-[#BF00FF] mb-3 animate-bounce" />
          <p className="font-display text-lg font-black text-black">Still loading... This is taking longer than expected.</p>
          <button onClick={() => refresh(true, true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
        </div>
      );
    }
    return (
      <div className="space-y-8 animate-fade-in" data-testid="campaign-detail-skeleton">
        <div className="h-6 bg-gray-200 rounded w-1/6 oc-pulse" />
        <div className="flex justify-between items-start flex-wrap gap-4">
          <div className="space-y-2 flex-1">
            <div className="h-10 bg-gray-200 rounded w-1/3 oc-pulse" />
            <div className="h-4 bg-gray-200 rounded w-1/4 oc-pulse" />
          </div>
          <div className="w-32 h-10 bg-gray-200 rounded oc-pulse" />
        </div>

        <div className="grid lg:grid-cols-3 gap-8 mt-8">
          <div className="lg:col-span-2 space-y-6">
            <div className="oc-card h-80 bg-[#F9F9F9] border-2 border-dashed border-gray-300 p-6 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="h-6 bg-gray-200 rounded w-1/4 oc-pulse" />
                <div className="h-4 bg-gray-200 rounded w-full oc-pulse" />
                <div className="h-4 bg-gray-200 rounded w-5/6 oc-pulse" />
              </div>
              <div className="h-12 bg-gray-200 rounded w-full oc-pulse" />
            </div>
            <div className="flex gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="w-24 h-8 bg-gray-200 rounded oc-pulse" />
              ))}
            </div>
          </div>

          <div className="space-y-6">
            <div className="oc-card h-96 bg-[#F9F9F9] border-2 border-dashed border-gray-300 p-6 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="h-5 bg-gray-200 rounded w-1/3 oc-pulse" />
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="flex justify-between border-b border-dashed border-gray-200 pb-2">
                    <div className="w-16 h-4 bg-gray-200 rounded oc-pulse" />
                    <div className="w-12 h-4 bg-gray-200 rounded oc-pulse" />
                  </div>
                ))}
              </div>
              <div className="h-10 bg-gray-200 rounded w-full oc-pulse" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    if (user?.role === "CREATOR") {
      return (
        <div className="cp-card p-12 text-center flex flex-col items-center justify-center gap-3" data-testid="campaign-detail-error">
          <AlertCircle size={28} style={{ color: "var(--accent)" }} />
          <p className="text-[16px] font-bold text-[var(--text)]">{error}</p>
          <button type="button" onClick={() => refresh(true, true)} className="cp-btn-primary mt-2">Retry</button>
        </div>
      );
    }
    return (
      <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center" data-testid="campaign-detail-error">
        <AlertCircle size={36} className="text-[#BF00FF] mb-3" />
        <p className="font-display text-lg font-black text-black">{error}</p>
        <button onClick={() => refresh(true, true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
      </div>
    );
  }

  const myPart = (lb || []).find((r) => r.editor?.user_id === user?.user_id);
  const isCreator = user?.user_id === c.creator_id;
  const isCreatorPortal = user?.role === "CREATOR";
  const isEditor = user?.role === "EDITOR";
  const isAdmin = user?.role === "ADMIN";
  const joined = !!myPart;
  const acceptingClips = c.status === "ACTIVE";
  const campaignOcv = Number(c.total_ocv ?? c.current_ocv ?? 0);
  const targetOcv = Number(c.target_ocv ?? 0);
  const progressPct = Number(c.progress_percentage ?? 0);

  const allowedPlatforms = getAllowedPlatforms(c);
  const eligibleJoinAccounts = buildEligibleJoinAccounts(verifiedChannels, igAccounts, allowedPlatforms);
  const activeIgCount = igAccounts.filter(
    (a) => a && a.verified !== false && !a.reauth_required && a.token_status === "active"
  ).length;

  const handleJoin = async (valueOrItem, maybeItem = null) => {
    const item = maybeItem || (valueOrItem && typeof valueOrItem === "object" ? valueOrItem : null);
    const val = typeof valueOrItem === "string" ? valueOrItem : item?.value;
    if (!val) return;
    setBusy(true);
    setJoinError("");
    setActionError("");
    try {
      if (item?.platform === "INSTAGRAM_REELS") {
        await joinCampaign(id, null, { instagram_account: val, platform: "INSTAGRAM_REELS" });
      } else {
        await joinCampaign(id, val);
      }
      setShowJoin(false);
      setToast("Joined campaign!");
      setTimeout(() => setToast(null), 3500);
      await refresh(true, false);
    } catch (e) {
      const detail = e.response?.data?.detail;
      const msg = typeof detail === "string" ? detail : "Failed to join campaign.";
      setJoinError(msg);
      if (!showJoin) setActionError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleJoinClick = async () => {
    setActionError("");
    if (!user) {
      openGoogleLoginPopup(
        async (loggedInUser) => {
          setUser(loggedInUser);
          await refreshUser();
          navigate(`/app/campaigns/${id}`, { replace: true });
        },
        (err) => {
          setActionError(err || "Google sign-in was cancelled or failed.");
        }
      );
      return;
    }

    setBusy(true);
    try {
      const needYt = allowedPlatforms.includes("YOUTUBE_SHORTS");
      const needIg = allowedPlatforms.includes("INSTAGRAM_REELS");
      const [ytRes, igRes] = await Promise.allSettled([
        needYt ? getVerifiedChannels({ forceRefresh: true }) : Promise.resolve({ youtube: [] }),
        needIg ? getConnectedSocialAccounts("instagram", { forceRefresh: true }) : Promise.resolve({ accounts: [] }),
      ]);

      const liveYt = ytRes.status === "fulfilled" && Array.isArray(ytRes.value?.youtube) ? ytRes.value.youtube : [];
      const liveIg = igRes.status === "fulfilled"
        ? (Array.isArray(igRes.value?.accounts)
            ? igRes.value.accounts
            : Array.isArray(igRes.value?.instagram)
              ? igRes.value.instagram
              : [])
        : [];

      if (needYt && ytRes.status === "rejected" && (!needIg || igRes.status === "rejected")) {
        throw ytRes.reason;
      }
      if (needIg && igRes.status === "rejected" && !needYt) {
        throw igRes.reason;
      }

      if (needYt) setVerifiedChannels(liveYt);
      if (needIg) setIgAccounts(liveIg);

      const eligible = buildEligibleJoinAccounts(liveYt, liveIg, allowedPlatforms);
      if (eligible.length === 0) {
        setShowVerifyPrompt(true);
        return;
      }
      if (eligible.length === 1) {
        const only = eligible[0];
        await handleJoin(only.value, only);
        return;
      }
      setJoinError("");
      setShowJoin(true);
    } catch (e) {
      const detail = e.response?.data?.detail;
      setActionError(typeof detail === "string" ? detail : "Could not verify your connected social accounts. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setBusy(true);
    setActionError("");
    try {
      await cancelCampaign(id);
      await refresh(true, false);
    } catch (e) {
      const detail = e.response?.data?.detail;
      setActionError(typeof detail === "string" ? detail : "Failed to cancel campaign.");
    } finally {
      setBusy(false);
    }
  };
  const handleApproveCampaign = async () => {
    setBusy(true);
    setActionError("");
    try {
      await adminApprovalDecision(id, "APPROVE");
      await refresh(true, false);
    } catch (e) {
      const detail = e.response?.data?.detail;
      setActionError(typeof detail === "string" ? detail : "Failed to approve campaign.");
    } finally {
      setBusy(false);
    }
  };
  const handleStartSettlement = async () => {
    setBusy(true);
    setActionError("");
    try {
      await adminStartSettlement(id);
      await refresh(true, false);
    } catch (e) {
      const detail = e.response?.data?.detail;
      setActionError(typeof detail === "string" ? detail : "Failed to settle campaign.");
    } finally {
      setBusy(false);
    }
  };

  const handlePayEditor = async (participationId, utr) => {
    setBusy(true);
    setActionError("");
    try {
      await adminPayEditor(participationId, utr);
      await refresh(true, false);
    } catch (e) {
      const detail = e.response?.data?.detail;
      setActionError(typeof detail === "string" ? detail : "Failed to mark payout paid.");
    } finally {
      setBusy(false);
    }
  };

  if (isCreatorPortal) {
    return (
      <CreatorCampaignDetailView
        c={c}
        id={id}
        isCreator={isCreator}
        lb={lb}
        tab={tab}
        setTab={setTab}
        busy={busy}
        actionError={actionError}
        setActionError={setActionError}
        campaignOcv={campaignOcv}
        targetOcv={targetOcv}
        progressPct={progressPct}
        meId={user?.user_id}
        handleCancel={handleCancel}
        navigate={navigate}
        toast={toast}
      />
    );
  }

  const leftInr = Math.max(0, Math.round(Number(c.bounty_pool || 0) * (1 - Math.min(100, Math.max(0, progressPct)) / 100)));
  const coverMatch = (c.source_video_urls || []).map((u) => String(u || "").match(/(?:shorts\/|v=|\/vi\/|youtu\.be\/|embed\/)([a-zA-Z0-9_-]{11})/)).find(Boolean);
  const coverThumb = c.thumbnail_url || (coverMatch ? `https://i.ytimg.com/vi/${coverMatch[1]}/hqdefault.jpg` : null);

  if (isEditor) {
    return (
      <div className="space-y-6" data-testid="campaign-detail">
        {/* Top Breadcrumb & Primary Action */}
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <button
            type="button"
            onClick={() => navigate("/app/dashboard")}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium"
            style={{ color: "var(--ed-muted)", background: "none", border: "none", cursor: "pointer" }}
            data-testid="back-btn"
          >
            <ArrowLeft size={15} />
            <span>Back to Discover</span>
          </button>

          <div className="flex items-center gap-2.5 flex-wrap">
            {verifiedChannels.length > 0 && (
              <span className="ed-chip ed-chip-success" data-testid="verified-yt-indicator">
                <Check size={11} strokeWidth={3} />
                {verifiedChannels.length} Verified YouTube Channel{verifiedChannels.length > 1 ? "s" : ""}
              </span>
            )}
            {activeIgCount > 0 && allowedPlatforms.includes("INSTAGRAM_REELS") && (
              <span className="ed-chip ed-chip-success" data-testid="verified-ig-indicator">
                <Instagram size={11} />
                {activeIgCount} Instagram Account{activeIgCount > 1 ? "s" : ""}
              </span>
            )}
            {acceptingClips && !joined && (
              <button
                type="button"
                onClick={handleJoinClick}
                disabled={busy}
                className="ed-btn-cobalt"
                data-testid="header-join-btn"
              >
                {busy ? "Joining…" : "Join campaign"}
              </button>
            )}
            {joined && acceptingClips && (
              <button
                type="button"
                onClick={() => setShowSubmit(true)}
                className="ed-btn-cobalt"
                data-testid="submit-clip-btn"
              >
                <Upload size={14} />
                <span>Submit Clip</span>
              </button>
            )}
          </div>
        </div>

        {actionError && (
          <div
            className="p-3.5 rounded-xl text-xs flex items-center justify-between gap-3"
            style={{ background: "var(--ed-danger-soft)", color: "var(--ed-danger)", border: "1px solid var(--ed-danger)" }}
            data-testid="campaign-action-error"
          >
            <div className="flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" />
              <span>{actionError}</span>
            </div>
            <button type="button" onClick={() => setActionError("")} className="underline font-medium shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {/* Hero + Editor Status Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div
            className="lg:col-span-2 ed-card relative isolate overflow-hidden flex flex-col sm:flex-row gap-5"
            style={coverThumb ? { color: "#ffffff" } : undefined}
          >
            {coverThumb && (
              <div className="ed-featured-ambient" aria-hidden="true">
                <img src={coverThumb} alt="" className="ed-featured-ambient-img" />
                <div className="ed-featured-ambient-overlay" />
              </div>
            )}
            <div
              className="w-full sm:w-48 h-48 rounded-[16px] overflow-hidden relative shrink-0 flex items-center justify-center"
              style={{
                background: coverThumb
                  ? "var(--ed-cover-bg)"
                  : "linear-gradient(145deg, var(--ed-cobalt-deep) 0%, var(--ed-cobalt) 55%, var(--ed-cobalt-light) 100%)",
                border: coverThumb ? "1px solid rgba(255,255,255,0.12)" : "1px solid var(--ed-border)",
                boxShadow: "0 6px 6px 0 #14141426",
              }}
            >
              {coverThumb ? (
                <>
                  <img src={coverThumb} alt={c.title} className="w-full h-full object-cover" />
                  <div className="ed-play-overlay">
                    <span className="ed-play-btn w-12 h-12">
                      <Play size={17} fill="currentColor" style={{ marginLeft: 2 }} />
                    </span>
                  </div>
                </>
              ) : (
                <Youtube size={42} color="#fff" style={{ opacity: 0.9 }} />
              )}
            </div>

            <div className="flex-1 min-w-0 flex flex-col justify-between gap-4 relative z-10">
              <div className="space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`ed-chip ${c.status === "ACTIVE" ? "ed-chip-cobalt" : c.status === "COMPLETED" ? "ed-chip-success" : "ed-chip-muted"}`}>
                    {c.status.replace("_", " ")}
                  </span>
                  <span
                    className="ed-chip ed-chip-muted"
                    style={coverThumb ? { background: "rgba(255,255,255,0.12)", color: "#ffffff", borderColor: "rgba(255,255,255,0.18)" } : undefined}
                  >
                    {c.content_type}
                  </span>
                  {allowedPlatforms.includes("YOUTUBE_SHORTS") && (
                    <span
                      className="ed-chip"
                      style={{ background: "#FF0000", color: "#fff", border: "none" }}
                      data-testid="campaign-platform-youtube"
                    >
                      YouTube Shorts
                    </span>
                  )}
                  {allowedPlatforms.includes("INSTAGRAM_REELS") && (
                    <span
                      className="ed-chip"
                      style={{ background: "#E1306C", color: "#fff", border: "none" }}
                      data-testid="campaign-platform-instagram"
                    >
                      Instagram Reels
                    </span>
                  )}
                </div>
                <h1 className="text-[24px] font-bold leading-tight break-words">{c.title}</h1>
                {c.creator?.name && (
                  <p className="text-[12.5px]" style={{ color: coverThumb ? "var(--ed-on-media-subtle)" : "var(--ed-muted)" }}>
                    by {c.creator.name}
                  </p>
                )}
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <p className="text-[10.5px]" style={{ color: coverThumb ? "var(--ed-on-media-subtle)" : "var(--ed-muted)" }}>Bounty Pool</p>
                    <p className="text-[16px] font-bold">₹{fmt(c.bounty_pool)}</p>
                  </div>
                  <div>
                    <p className="text-[10.5px]" style={{ color: coverThumb ? "var(--ed-on-media-subtle)" : "var(--ed-muted)" }}>Target Rate</p>
                    <p className="text-[16px] font-bold">₹{Number(c.ocv_value || 0.1).toFixed(2)}</p>
                  </div>
                  <div>
                    <p className="text-[10.5px]" style={{ color: coverThumb ? "var(--ed-on-media-subtle)" : "var(--ed-muted)" }}>Editors</p>
                    <p className="text-[16px] font-bold">{c.participant_count ?? 0}</p>
                  </div>
                  <div data-testid="campaign-ocv">
                    <p className="text-[10.5px]" style={{ color: coverThumb ? "var(--ed-on-media-subtle)" : "var(--ed-muted)" }}>Campaign OCV</p>
                    <p className="text-[16px] font-bold">{fmtOcv(campaignOcv)}</p>
                  </div>
                </div>

                <div className={coverThumb ? "ed-progress-track on-media" : "ed-progress-track"}>
                  <div className="ed-progress-fill" style={{ width: `${Math.max(progressPct, 3)}%` }} />
                </div>

                <div className="flex items-center justify-between text-[12px]" style={{ color: coverThumb ? "var(--ed-on-media-subtle)" : "var(--ed-muted)" }}>
                  <span>₹{fmt(leftInr)} left</span>
                  <span>{fmt(campaignOcv)} / {fmt(targetOcv)} OCV ({progressPct.toFixed(0)}%)</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Status Card */}
          <div className="ed-card flex flex-col justify-between gap-4" data-testid={joined && myPart ? "my-status" : undefined}>
            {joined && myPart ? (
              <>
                <div className="space-y-1">
                  <span className="ed-chip ed-chip-success">Joined</span>
                  <div className="flex items-baseline justify-between pt-2">
                    <p className="text-[12.5px]" style={{ color: "var(--ed-muted)" }}>Your Rank</p>
                    <p className="text-[28px] font-bold">{myPart.rank ? `#${myPart.rank}` : "—"}</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-xl" style={{ background: "var(--ed-elevated)" }}>
                    <p className="text-[10.5px]" style={{ color: "var(--ed-muted)" }}>Your OCV</p>
                    <p className="text-[15px] font-bold mt-0.5">{fmtOcv(myPart.total_ocv)}</p>
                  </div>
                  <div className="p-3 rounded-xl" style={{ background: "var(--ed-elevated)" }}>
                    <p className="text-[10.5px]" style={{ color: "var(--ed-muted)" }}>Projected</p>
                    <p className="text-[15px] font-bold mt-0.5" style={{ color: "var(--ed-cobalt-light)" }}>
                      ₹{fmt(myPart.projected_payout_inr ?? myPart.projected_payout ?? 0)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  {acceptingClips && (
                    <button type="button" onClick={() => setShowSubmit(true)} className="ed-btn-cobalt w-full">
                      <Upload size={14} /> Submit YouTube Short
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => navigate(`/app/campaigns/${id}/submissions`)}
                    className="ed-btn-ghost w-full"
                  >
                    View Submissions <ChevronRight size={14} />
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <h3 className="text-[15px] font-bold">Ready to clip this drop?</h3>
                  <p className="text-[12.5px] leading-relaxed" style={{ color: "var(--ed-muted)" }}>
                    Connect your verified YouTube channel, upload punchy vertical Shorts, and earn your share of the ₹{fmt(c.bounty_pool)} bounty pool based on verified OCV.
                  </p>
                </div>
                {acceptingClips && (
                  <button
                    type="button"
                    onClick={handleJoinClick}
                    disabled={busy}
                    className="ed-btn-cobalt w-full"
                  >
                    {busy ? "Joining…" : "Join campaign"}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Underline Tabs */}
        <div className="ed-cat-tabs border-b" style={{ borderColor: "var(--ed-border)" }}>
          {["OVERVIEW", "BRIEF", "ASSETS", "LEADERBOARD", "SUBMISSIONS"].map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => (t === "SUBMISSIONS" ? navigate(`/app/campaigns/${id}/submissions`) : setTab(t))}
              className={`ed-cat-tab ${tab === t ? "active" : ""}`}
              style={{ paddingBottom: 12 }}
              data-testid={`tab-${t}`}
            >
              {t.charAt(0) + t.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        {tab === "LEADERBOARD" && (
          <div className="ed-card" data-testid="campaign-leaderboard">
            {lb.length === 0 ? (
              <p className="text-xs text-center py-8" style={{ color: "var(--ed-muted)" }}>
                No submissions yet — be the first to climb.
              </p>
            ) : (
              <ol className="space-y-2.5">
                {lb.map((r, idx) => {
                  const isMe = r.editor?.user_id === user?.user_id;
                  const hasRank = Number.isInteger(r.rank) && r.rank > 0;
                  const ch = r.yt_channel || {};
                  const cleanHandle = (ch.handle || "").replace(/^@+/, "");
                  const payoutVal = r.payout_amount ?? r.projected_payout_inr ?? r.projected_payout ?? 0;
                  return (
                    <li
                      key={r.editor?.user_id || r.participation_id || idx}
                      className="p-3.5 rounded-xl flex items-center gap-3.5 flex-wrap sm:flex-nowrap"
                      style={{
                        background: isMe ? "rgba(76, 110, 245, 0.12)" : "var(--ed-elevated)",
                        border: `1px solid ${isMe ? "var(--ed-cobalt)" : "var(--ed-border)"}`,
                      }}
                      data-testid={`lb-row-${hasRank ? r.rank : `unranked-${idx}`}`}
                    >
                      <span className="text-[15px] font-bold w-8 shrink-0">{hasRank ? `#${r.rank}` : "—"}</span>
                      <img
                        src={r.editor?.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${r.editor?.name}`}
                        alt=""
                        className="w-9 h-9 rounded-full shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-semibold truncate">
                          {r.editor?.name} {isMe && <span style={{ color: "var(--ed-cobalt-light)" }}>(You)</span>}
                        </p>
                        <p className="text-[11.5px]" style={{ color: "var(--ed-muted)" }}>
                          {r.clips_submitted} clips {cleanHandle ? `· @${cleanHandle}` : ""}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[14.5px] font-bold">₹{fmt(payoutVal)}</p>
                        <p className="text-[11px]" style={{ color: "var(--ed-muted)" }}>
                          {fmtOcv(r.total_ocv)} OCV · {Number(r.reward_share_pct ?? 0).toFixed(1)}%
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}

        {tab === "OVERVIEW" && (
          <div className="ed-card space-y-5">
            <div>
              <h3 className="text-[14px] font-semibold">Description</h3>
              <p className="text-[13.5px] whitespace-pre-wrap leading-relaxed mt-2" style={{ color: "var(--ed-muted)" }}>
                {c.description || "—"}
              </p>
            </div>
            {c.clip_guidelines && (
              <div className="pt-4 border-t" style={{ borderColor: "var(--ed-border)" }}>
                <h3 className="text-[14px] font-semibold">Clip guidelines</h3>
                <p className="text-[13.5px] whitespace-pre-wrap leading-relaxed mt-2" style={{ color: "var(--ed-muted)" }}>
                  {c.clip_guidelines}
                </p>
              </div>
            )}
            <div className="grid sm:grid-cols-3 gap-3 pt-4 border-t" style={{ borderColor: "var(--ed-border)" }}>
              <div>
                <p className="text-[11px]" style={{ color: "var(--ed-muted)" }}>Start Date</p>
                <p className="text-[13.5px] font-semibold mt-0.5">{(c.start_date || "").slice(0, 10) || "Live"}</p>
              </div>
              <div>
                <p className="text-[11px]" style={{ color: "var(--ed-muted)" }}>Daily Limit</p>
                <p className="text-[13.5px] font-semibold mt-0.5">10 Clips / Day</p>
              </div>
              <div>
                <p className="text-[11px]" style={{ color: "var(--ed-muted)" }}>Lock Window</p>
                <p className="text-[13.5px] font-semibold mt-0.5">{c.min_duration_days || 7} days</p>
              </div>
            </div>
          </div>
        )}

        {tab === "BRIEF" && <BriefView brief={c.brief || {}} clipGuidelines={c.clip_guidelines} />}
        {tab === "ASSETS" && <AssetsView assets={c.assets || {}} sourceUrls={c.source_video_urls || []} />}

        {showSubmit && (
          <SubmitClipModal
            campaign={c}
            onClose={() => setShowSubmit(false)}
            onDone={async () => {
              setShowSubmit(false);
              setCelebrationMsg({
                title: "Clip Submitted Successfully! 🎉",
                subtitle: "Your clip is live in the campaign. Track your views and climb the leaderboard!",
              });
              setShowCelebration(true);
              await refresh(true, false);
            }}
          />
        )}
        {showJoin && (
          <JoinModal
            channels={eligibleJoinAccounts}
            allowedPlatforms={allowedPlatforms}
            busy={busy}
            error={joinError}
            onClose={() => { setShowJoin(false); setJoinError(""); }}
            onJoin={handleJoin}
            onManageChannels={() => { setShowJoin(false); navigate("/app/social-verification"); }}
          />
        )}
        {showVerifyPrompt && (
          <VerifyPromptModal
            allowedPlatforms={allowedPlatforms}
            onClose={() => setShowVerifyPrompt(false)}
            onGoVerify={() => navigate("/app/social-verification")}
          />
        )}
        <CelebrationAnimation
          isOpen={showCelebration}
          onClose={() => setShowCelebration(false)}
          title={celebrationMsg.title}
          subtitle={celebrationMsg.subtitle}
        />
        {toast && (
          <div
            className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-xl text-xs font-semibold"
            style={{ background: "var(--ed-cobalt)", color: "#fff" }}
            data-testid="toast"
          >
            {toast}
          </div>
        )}
      </div>
    );
  }

  return (
    <div data-testid="campaign-detail" className="w-full max-w-full overflow-hidden">
      <div className="flex items-center justify-between gap-4 mb-6 flex-wrap">
        <button onClick={() => navigate(-1)} className="font-mono text-xs tracking-[0.2em] flex items-center gap-1" data-testid="back-btn">
          <ArrowLeft size={14} /> BACK
        </button>
        {(!user || (isEditor && acceptingClips && !joined)) && (
          <button onClick={handleJoinClick} disabled={busy} className="oc-btn oc-btn-primary shrink-0" data-testid="header-join-btn">
            {busy ? "Joining…" : (!user ? "Participate" : "Join campaign")}
          </button>
        )}
      </div>

      {actionError && (
        <div className="mb-6 p-4 rounded-xl bg-red-50 border-2 border-red-500 text-red-700 font-mono text-xs flex items-center justify-between gap-3" data-testid="campaign-action-error">
          <div className="flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{actionError}</span>
          </div>
          <button onClick={() => setActionError("")} className="underline font-bold shrink-0">Dismiss</button>
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-6 mb-8">
        <CampaignHeroCard
          c={c}
          id={id}
          isCreator={isCreator}
          campaignOcv={campaignOcv}
          targetOcv={targetOcv}
          progressPct={progressPct}
          getPlatformName={getPlatformName}
          navigate={navigate}
        />

        <div className="space-y-4">
          {user?.role === "EDITOR" && verifiedChannels.length > 0 && (
            <div className="flex items-center gap-2 mt-2" data-testid="verified-yt-indicator">
              <span className="font-mono text-xs tracking-[0.2em] text-[#2CFF05]">
                ✔ {verifiedChannels.length} Verified YouTube Channel{verifiedChannels.length > 1 ? "s" : ""} Connected
              </span>
            </div>
          )}
          {user?.role === "EDITOR" && activeIgCount > 0 && allowedPlatforms.includes("INSTAGRAM_REELS") && (
            <div className="flex items-center gap-2 mt-1" data-testid="verified-ig-indicator">
              <span className="font-mono text-xs tracking-[0.2em] text-[#E1306C]">
                ✔ {activeIgCount} Instagram Account{activeIgCount > 1 ? "s" : ""} Connected
              </span>
            </div>
          )}

          {joined && myPart && (
            <div className="oc-card" style={{ background: "#2CFF05", color: "#000" }} data-testid="my-status">
              <p className="font-mono text-[10px] tracking-[0.25em]">YOUR STATUS</p>
              <p className="font-display text-4xl font-black mt-2">{myPart.rank ? `#${myPart.rank}` : "—"}</p>
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div><p className="font-mono text-[9px]">OCV</p><p className="font-display font-black">{fmtOcv(myPart.total_ocv)}</p></div>
                <div><p className="font-mono text-[9px]">PROJECTED</p><p className="font-display font-black">₹{fmt(myPart.projected_payout_inr ?? myPart.projected_payout ?? 0)}</p></div>
              </div>
            </div>
          )}
          {isEditor && joined && acceptingClips && (
            <button onClick={() => setShowSubmit(true)} className="oc-btn oc-btn-primary w-full" data-testid="submit-clip-btn">
              <Upload size={16} /> Submit Clip
            </button>
          )}
          {isCreator && (c.status === "DRAFT" || (c.status === "AWAITING_FUNDING" && !c.payment_utr && !c.escrow_funded)) && (
            <button onClick={() => navigate(`/app/campaigns/${id}/funding`)} disabled={busy} className="oc-btn oc-btn-primary w-full" data-testid="publish-btn">
              {c.status === "AWAITING_FUNDING" ? "Submit UPI Payment UTR" : "Fund Campaign Budget"}
            </button>
          )}
          {isAdmin && c.status === "AWAITING_FUNDING" && !c.escrow_funded && (
            <button onClick={() => navigate("/app/admin")} disabled={busy} className="oc-btn oc-btn-secondary w-full" data-testid="verify-funding-nav-btn">
              Verify UPI Funding in Admin Queue
            </button>
          )}
          {isAdmin && (c.status === "PENDING_APPROVAL" || (c.status === "AWAITING_FUNDING" && c.escrow_funded)) && (
            <button onClick={handleApproveCampaign} disabled={busy} className="oc-btn oc-btn-primary w-full" data-testid="activate-campaign-btn">
              {busy ? "Activating..." : "Approve & Activate"}
            </button>
          )}
          {isAdmin && c.status === "PENDING_REVIEW" && (
            <button onClick={handleStartSettlement} disabled={busy} className="oc-btn oc-btn-secondary w-full" data-testid="start-settlement-btn">
              {busy ? "Settling..." : "Approve & Settle"}
            </button>
          )}
          {isCreator && c.status === "DRAFT" && (
            <button onClick={handleCancel} disabled={busy} className="oc-btn oc-btn-ghost w-full" data-testid="cancel-btn">
              Cancel campaign
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-2 mb-6 flex-wrap">
        {["OVERVIEW", "BRIEF", "ASSETS", "LEADERBOARD", "SUBMISSIONS"].map((t) => (
          <button key={t} onClick={() => t === "SUBMISSIONS" ? navigate(`/app/campaigns/${id}/submissions`) : setTab(t)} className={`oc-tab ${tab === t ? "active" : ""}`} data-testid={`tab-${t}`}>{t}</button>
        ))}
      </div>

      {tab === "LEADERBOARD" && (
        <CampaignBoard
          rows={lb}
          meId={user?.user_id}
          isAdmin={isAdmin}
          campaignStatus={c.status}
          onPayEditor={handlePayEditor}
          campaign={c}
        />
      )}
      {tab === "OVERVIEW" && (
        <div className="oc-card space-y-4">
          <div>
            <h3 className="font-display text-xl font-black">Description</h3>
            <p className="text-sm whitespace-pre-wrap mt-2">{c.description || "—"}</p>
          </div>
          <div className="grid sm:grid-cols-2 gap-3 pt-3 border-t-2 border-black">
            <div><p className="font-mono text-[10px] text-[#2D2D2D]">START</p><p className="font-display font-black">{(c.start_date || "").slice(0, 10)}</p></div>
            <div><p className="font-mono text-[10px] text-[#2D2D2D]">DAILY LIMIT</p><p className="font-display font-black">10 Clips / Day</p></div>
          </div>
          {(c.min_duration_days || c.early_close_penalty_pct) && (
            <div className="pt-3 border-t-2 border-black">
              <h3 className="font-display text-xl font-black">Lock window</h3>
              <p className="text-sm text-[#2D2D2D] mt-2">
                Minimum duration: <b>{c.min_duration_days || 7} days</b> · Early-close penalty: <b>{c.early_close_penalty_pct || 20}%</b>
              </p>
            </div>
          )}
        </div>
      )}
      {tab === "BRIEF" && <BriefView brief={c.brief || {}} clipGuidelines={c.clip_guidelines} />}
      {tab === "ASSETS" && <AssetsView assets={c.assets || {}} sourceUrls={c.source_video_urls || []} />}

      {showSubmit && (
        <SubmitClipModal
          campaign={c}
          onClose={() => setShowSubmit(false)}
          onDone={async () => {
            setShowSubmit(false);
            setCelebrationMsg({
              title: "Clip Submitted Successfully! 🎉",
              subtitle: "Your clip is live in the campaign. Track your views and climb the leaderboard!",
            });
            setShowCelebration(true);
            await refresh(true, false);
          }}
        />
      )}
      {showJoin && (
        <JoinModal
          channels={eligibleJoinAccounts}
          allowedPlatforms={allowedPlatforms}
          busy={busy}
          error={joinError}
          onClose={() => { setShowJoin(false); setJoinError(""); }}
          onJoin={handleJoin}
          onManageChannels={() => { setShowJoin(false); navigate("/app/social-verification"); }}
        />
      )}
      {showVerifyPrompt && (
        <VerifyPromptModal
          allowedPlatforms={allowedPlatforms}
          onClose={() => setShowVerifyPrompt(false)}
          onGoVerify={() => navigate("/app/social-verification")}
        />
      )}
      <CelebrationAnimation
        isOpen={showCelebration}
        onClose={() => setShowCelebration(false)}
        title={celebrationMsg.title}
        subtitle={celebrationMsg.subtitle}
      />
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 px-5 py-3 rounded-xl border-2 border-black font-mono text-sm tracking-wide"
          style={{ background: "#2CFF05", color: "#000" }} data-testid="toast">
          {toast}
        </div>
      )}

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        campaignId={id}
      />
    </div>
  );
}

/* CampaignBoard preserved in-place in CampaignDetail.jsx (includes admin UTR confirmation fields) */
const CampaignBoard = ({ rows, meId, isAdmin, campaignStatus, onPayEditor, campaign }) => {
  const [utrs, setUtrs] = useState({});

  return (
    <div className="oc-card" data-testid="campaign-leaderboard">
      {rows.length === 0 ? <p className="font-mono text-xs tracking-[0.2em] py-8 text-center">EMPTY — BE FIRST TO SUBMIT</p> :
        <ol className="space-y-3">
          {rows.map((r, idx) => {
            const isMe = r.editor?.user_id === meId;
            const hasRank = Number.isInteger(r.rank) && r.rank > 0;
            const isSettling = campaignStatus === "COMPLETED";
            const bg = r.rank === 1 ? "#2CFF05" : r.rank === 2 ? "#BF00FF" : r.rank === 3 ? "#2D2D2D" : (isMe ? "#000" : "#fff");
            const fg = (hasRank && r.rank <= 3) ? (r.rank === 1 ? "#000" : "#fff") : (isMe ? "#2CFF05" : "#000");
            const ch = r.yt_channel || {};
            const isIgChannel = ch.platform === "instagram" || ch.platform === "INSTAGRAM_REELS";
            const cleanHandle = (ch.handle || "").replace(/^@+/, "");
            const chLabel = ch.title || (cleanHandle ? `@${cleanHandle}` : null);
            const chipBg = (hasRank && r.rank <= 3) ? "rgba(0,0,0,0.55)" : (isMe ? "#2D2D2D" : "#000");

            const isUpi = r.editor?.bank_details?.payout_method !== "BANK";
            const payoutConfigured = isUpi
              ? !!(r.editor?.bank_details?.upi_id || r.editor?.upi_id || r.editor?.payout_upi)
              : !!(r.editor?.bank_details?.bank_account_name && r.editor?.bank_details?.bank_account_number && r.editor?.bank_details?.bank_ifsc);
            const projectedEarningVal = r.projected_payout_inr ?? r.projected_payout ?? 0;
            const payoutAmountVal = r.payout_amount !== null && r.payout_amount !== undefined ? r.payout_amount : projectedEarningVal;

            const contrib = Number(r.reward_share_pct ?? 0);
            const getUnicodeBar = (pct) => {
              const len = 10;
              const filled = Math.min(len, Math.max(0, Math.round((pct / 100) * len)));
              return "█".repeat(filled) + "─".repeat(len - filled);
            };

            return (
              <li key={r.editor?.user_id || r.participation_id || idx} className="border-2 border-black rounded-lg overflow-hidden" data-testid={`lb-row-${hasRank ? r.rank : `unranked-${idx}`}`}>
                <div className="flex items-center gap-4 p-3 flex-wrap sm:flex-nowrap min-w-0" style={{ background: bg, color: fg }}>
                  <span className="font-display font-black text-2xl w-10 shrink-0">{hasRank ? `#${r.rank}` : "—"}</span>
                  <img src={r.editor?.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${r.editor?.name}`} className="w-9 h-9 rounded-full border-2 border-black shrink-0" alt="" />
                  <div className="flex-1 min-w-0">
                    <p className="font-bold truncate">{r.editor?.name} {isMe && <span className="font-mono text-[10px] shrink-0">(YOU)</span>}</p>
                    <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                      <p className="font-mono text-[10px] opacity-80">{r.clips_submitted} clips</p>
                      {chLabel && (
                        <a href={ch.url || (cleanHandle ? (isIgChannel ? `https://www.instagram.com/${cleanHandle}/` : `https://youtube.com/@${cleanHandle}`) : "#")}
                          target="_blank" rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="oc-chip inline-flex items-center gap-1 shrink-0"
                          style={{ background: chipBg, color: isIgChannel ? "#FF8DB8" : "#2CFF05", fontSize: "0.6rem" }}
                          data-testid={`lb-channel-${hasRank ? r.rank : idx}`}>
                          {isIgChannel ? <Instagram size={10} /> : <Youtube size={10} />} {chLabel}
                          {ch.verified && <span title="API-verified">✓</span>}
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="text-right min-w-[100px] shrink-0">
                    <p className="font-display font-black text-xl leading-tight">₹{fmt(payoutAmountVal)}</p>
                    <p className="font-mono text-[10px] opacity-80">{fmtOcv(r.total_ocv)} OCV</p>
                  </div>

                  <div className="text-right min-w-[120px] border-l border-current/20 pl-3 shrink-0">
                    <span className="font-mono text-[9px] opacity-80 block uppercase leading-none">Pool Share</span>
                    <span className="font-display font-black text-sm">{contrib.toFixed(1)}%</span>
                    <p className="font-mono text-[9px] tracking-tight mt-0.5 leading-none">{getUnicodeBar(contrib)}</p>
                  </div>
                </div>

                {isSettling && (
                  <div className="bg-[#FAF0FF] border-t border-black p-3 text-sm text-black">
                    {r.payout_status === "PAID" ? (
                      <div className="flex items-center gap-2 text-[#2CFF05] bg-black p-2 rounded">
                        <Check size={16} strokeWidth={3} className="shrink-0" />
                        <span className="font-mono break-all text-[11px] font-bold select-all">PAID VIA {isUpi ? "UPI" : "BANK WIRE"} (UTR: {r.payment_reference})</span>
                      </div>
                    ) : (
                      <>
                        {isAdmin ? (
                          <div className="space-y-2">
                            {isUpi ? (
                              <div className="bg-white p-2.5 rounded border border-black text-xs font-mono">
                                <div>
                                  <span className="text-[#2D2D2D] block text-[9px] uppercase">Payout Method</span>
                                  <strong>UPI</strong>
                                </div>
                                <div className="mt-1">
                                  <span className="text-[#2D2D2D] block text-[9px] uppercase">UPI ID</span>
                                  <strong className="font-mono break-all text-xs select-all font-bold text-[#BF00FF]">
                                    {r.editor?.bank_details?.upi_id || r.editor?.upi_id || r.editor?.payout_upi || "—"}
                                  </strong>
                                </div>
                              </div>
                            ) : (
                              <div className="grid md:grid-cols-2 gap-2 bg-white p-2.5 rounded border border-black text-xs font-mono">
                                <div>
                                  <span className="text-[#2D2D2D] block text-[9px] uppercase">Payout Method</span>
                                  <strong>BANK TRANSFER</strong>
                                </div>
                                <div>
                                  <span className="text-[#2D2D2D] block text-[9px] uppercase">Bank Name</span>
                                  <strong className="break-all">{r.editor?.bank_details?.bank_name || r.editor?.bank_name || "—"}</strong>
                                </div>
                                <div>
                                  <span className="text-[#2D2D2D] block text-[9px] uppercase">Account Holder</span>
                                  <strong className="break-all">{r.editor?.bank_details?.bank_account_name || r.editor?.bank_account_name || "—"}</strong>
                                </div>
                                <div>
                                  <span className="text-[#2D2D2D] block text-[9px] uppercase">Account Number</span>
                                  <strong className="break-all">{r.editor?.bank_details?.bank_account_number || r.editor?.bank_account_number || "—"}</strong>
                                </div>
                                <div>
                                  <span className="text-[#2D2D2D] block text-[9px] uppercase">IFSC Code</span>
                                  <strong className="break-all">{r.editor?.bank_details?.bank_ifsc || r.editor?.bank_ifsc || "—"}</strong>
                                </div>
                              </div>
                            )}

                            {!payoutConfigured ? (
                              <p className="text-[#BF00FF] font-mono text-[10px] tracking-wider font-bold">⚠️ EDITOR PAYOUT DETAILS NOT CONFIGURED YET</p>
                            ) : (
                              <div className="flex items-center gap-2 mt-2">
                                <input
                                  type="text"
                                  value={utrs[r.participation_id] || ""}
                                  onChange={(e) => setUtrs({ ...utrs, [r.participation_id]: e.target.value })}
                                  placeholder="Enter payment wire UTR reference"
                                  className="flex-1 p-2 text-xs border border-black rounded font-mono"
                                  data-testid={`utr-input-${r.participation_id}`}
                                />
                                <button
                                  onClick={() => {
                                    if (!utrs[r.participation_id]) {
                                      alert("Please enter a payment reference UTR");
                                      return;
                                    }
                                    onPayEditor(r.participation_id, utrs[r.participation_id]);
                                  }}
                                  className="oc-btn oc-btn-primary py-1 px-3 text-xs"
                                  data-testid={`pay-confirm-btn-${r.participation_id}`}
                                >
                                  Confirm Paid
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="font-mono text-[10px] text-[#BF00FF] font-bold">
                            ⏳ Payout pending {isUpi ? "UPI" : "bank wire"} transfer by admin.
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>}
    </div>
  );
};

const CREATOR_STATUS_LABELS = {
  DRAFT: "Draft",
  PENDING_APPROVAL: "Pending approval",
  AWAITING_FUNDING: "Awaiting funding",
  ACTIVE: "Active",
  PAUSED: "Paused",
  PENDING_REVIEW: "Under review",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  REJECTED: "Rejected",
};

const CreatorCampaignDetailView = ({
  c,
  id,
  isCreator,
  lb,
  tab,
  setTab,
  busy,
  actionError,
  setActionError,
  campaignOcv,
  targetOcv,
  progressPct,
  meId,
  handleCancel,
  navigate,
  toast,
}) => {
  const status = c.status || "DRAFT";
  const statusLabel = CREATOR_STATUS_LABELS[status] || status.replace(/_/g, " ");
  const isApproved = status === "ACTIVE" || status === "COMPLETED";
  const clampedProgress = Math.min(100, Math.max(0, Number(progressPct || 0)));

  const brief = c.brief || {};
  const briefRows = [
    ["Objective", brief.objective],
    ["Target audience", brief.target_audience],
    ["Content style", brief.content_style],
    ["Topics to focus on", brief.topics_focus],
    ["Topics to avoid", brief.topics_avoid],
    ["Hook style", brief.hook_style],
    ["Clip length", brief.length_guidelines],
    ["Caption guidelines", brief.caption_guidelines || c.clip_guidelines],
    ["Video type wanted", brief.video_type],
  ];
  const hasBrief = briefRows.some(([, v]) => Boolean(v));
  const assets = c.assets || {};
  const sourceUrls = c.source_video_urls || [];

  return (
    <div data-testid="campaign-detail" className="w-full max-w-full space-y-5">
      {/* Header row */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="text-[13px] font-medium text-[var(--muted)] hover:text-[var(--text)] flex items-center gap-1.5 mb-3 transition-colors"
            data-testid="back-btn"
          >
            <ArrowLeft size={14} /> Back
          </button>
          <div className="flex items-center gap-2.5 flex-wrap">
            {c.thumbnail_url && (
              <img
                src={c.thumbnail_url}
                alt=""
                className="w-12 h-12 rounded-[12px] object-cover border border-[var(--border)] shrink-0"
                data-testid="campaign-thumbnail"
              />
            )}
            <h1 className="text-[24px] font-bold leading-[1.33] text-[var(--text)] break-words">
              {c.title}
            </h1>
            <span
              className="px-2.5 py-0.5 rounded-full text-[12px] font-medium border"
              style={
                isApproved
                  ? { color: "var(--success)", borderColor: "var(--success)", background: "transparent" }
                  : { color: "var(--muted)", borderColor: "var(--border)", background: "var(--card)" }
              }
            >
              {statusLabel}
            </span>
            {c.content_type && (
              <span className="px-2.5 py-0.5 rounded-full text-[12px] font-medium text-[var(--muted)] border border-[var(--border)]">
                {c.content_type}
              </span>
            )}
          </div>
          {c.creator?.name && (
            <p className="text-[13px] text-[var(--muted)] mt-1">by {c.creator.name}</p>
          )}
        </div>

        {/* Creator actions */}
        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          {isCreator &&
            (c.status === "DRAFT" ||
              (c.status === "AWAITING_FUNDING" && !c.payment_utr && !c.escrow_funded)) && (
              <button
                type="button"
                onClick={() => navigate(`/app/campaigns/${id}/funding`)}
                disabled={busy}
                className="cp-btn-primary"
                data-testid="publish-btn"
              >
                {c.status === "AWAITING_FUNDING"
                  ? "Submit UPI Payment UTR"
                  : "Fund Campaign Budget"}
              </button>
            )}
          {isCreator && c.status === "DRAFT" && (
            <button
              type="button"
              onClick={handleCancel}
              disabled={busy}
              className="cp-btn-ghost"
              data-testid="cancel-btn"
            >
              Cancel campaign
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div
          className="p-3.5 rounded-[12px] border border-[var(--accent-mid)] bg-[var(--accent-soft)] text-[var(--text)] text-[13px] flex items-center justify-between gap-3"
          data-testid="campaign-action-error"
        >
          <div className="flex items-center gap-2">
            <AlertCircle size={15} style={{ color: "var(--accent)" }} className="shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError("")}
            className="text-[var(--accent)] font-semibold shrink-0 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Status callout banners */}
      {c.status === "AWAITING_FUNDING" && (
        <div
          className="p-4 rounded-[12px] bg-[var(--accent-soft)] border border-[var(--accent-mid)] space-y-1"
          data-testid="payment-pending-notice"
        >
          <p className="text-[14px] font-bold text-[var(--text)]">Payment Verification Pending</p>
          <p className="text-[13px] text-[var(--muted)]">
            Direct UPI UTR:{" "}
            <span className="font-mono font-semibold text-[var(--text)] select-all">
              {c.payment_utr || c.funding_reference || "Not submitted yet"}
            </span>
          </p>
          <p className="text-[12.5px] text-[var(--muted)]">
            Admin verifies payments before campaign activation.
          </p>
        </div>
      )}

      {isCreator && c.status === "DRAFT" && (
        <div
          className="p-4 rounded-[12px] bg-[var(--accent-soft)] border border-[var(--accent-mid)] flex items-center justify-between gap-4 flex-wrap"
          data-testid="draft-notice"
        >
          <div>
            <p className="text-[14px] font-bold text-[var(--text)]">Campaign is in Draft status</p>
            <p className="text-[13px] text-[var(--muted)] mt-0.5">
              It must be funded before activation to make it visible to editors.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate(`/app/campaigns/${id}/funding`)}
            className="cp-btn-primary text-[12.5px] py-2 px-4"
            data-testid="proceed-to-funding-banner-btn"
          >
            Proceed to Funding
          </button>
        </div>
      )}

      {c.status === "PENDING_REVIEW" && (
        <div
          className="p-4 rounded-[12px] bg-[var(--accent-soft)] border border-[var(--accent-mid)] space-y-1"
          data-testid="review-pending-notice"
        >
          <p className="text-[14px] font-bold text-[var(--text)]">Campaign is under review</p>
          <p className="text-[13px] text-[var(--muted)]">
            Our team is verifying campaign results before settlement. Typical review time: 24–48 hours.
          </p>
        </div>
      )}

      {/* KPIs + Progress */}
      <div className="cp-card p-5 space-y-5 tabular-nums">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
            <p className="text-[12px] text-[var(--muted)]">Campaign budget</p>
            <p className="text-[24px] font-bold leading-[1.33] text-[var(--text)] mt-1 cp-heading">
              ₹{fmt(c.bounty_pool)}
            </p>
          </div>
          <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
            <p className="text-[12px] text-[var(--muted)]">Editors</p>
            <p className="text-[24px] font-bold leading-[1.33] text-[var(--text)] mt-1 cp-heading">
              {c.participant_count ?? 0}
            </p>
          </div>
          <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]">
            <p className="text-[12px] text-[var(--muted)]">Clips</p>
            <p className="text-[24px] font-bold leading-[1.33] text-[var(--text)] mt-1 cp-heading">
              {c.clip_count ?? 0}
            </p>
          </div>
          <div
            className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--elevated)]"
            data-testid="campaign-ocv"
          >
            <p className="text-[12px] text-[var(--muted)]">Campaign OCV</p>
            <p className="text-[24px] font-bold leading-[1.33] text-[var(--text)] mt-1 cp-heading">
              {fmtOcv(campaignOcv)}
            </p>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-2 text-[12.5px]">
            <span className="text-[var(--muted)]">Campaign progress</span>
            <span className="font-semibold text-[var(--text)]">{clampedProgress.toFixed(0)}%</span>
          </div>
          <div className="h-[6px] w-full rounded-full bg-[var(--border)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all"
              style={{ width: `${clampedProgress}%` }}
            />
          </div>
          <div className="flex items-center justify-between mt-2 text-[12px] text-[var(--muted)] flex-wrap gap-2">
            <span>
              {fmt(campaignOcv)} / {fmt(targetOcv)} OCV
            </span>
            <span>
              Proportional to valid OCV share
              {c.ocv_value > 0 ? ` · Target rate: ₹${Number(c.ocv_value).toFixed(2)} / OCV` : ""}
            </span>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 flex-wrap">
        {["OVERVIEW", "BRIEF", "ASSETS", "LEADERBOARD", "SUBMISSIONS"].map((t) => {
          const active = tab === t;
          const label = t.charAt(0) + t.slice(1).toLowerCase();
          return (
            <button
              key={t}
              type="button"
              onClick={() =>
                t === "SUBMISSIONS" ? navigate(`/app/campaigns/${id}/submissions`) : setTab(t)
              }
              className={
                active
                  ? "px-4 h-10 rounded-[12px] text-[14px] font-medium bg-[var(--nav-active)] text-[var(--text)] border border-[var(--border-hover)]"
                  : "px-4 h-10 rounded-[12px] text-[14px] font-medium text-[var(--muted)] hover:text-[var(--text)] border border-[var(--border)] transition-colors"
              }
              data-testid={`tab-${t}`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {tab === "OVERVIEW" && (
        <div className="cp-card p-6 space-y-5">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--text)]">Description</h2>
            <p className="text-[13.5px] text-[var(--muted)] whitespace-pre-wrap mt-2 leading-relaxed">
              {c.description || "—"}
            </p>
          </div>
          {c.clip_guidelines && (
            <div className="pt-4 border-t border-[var(--border)]">
              <h3 className="text-[14px] font-bold text-[var(--text)]">Clip guidelines</h3>
              <p className="text-[13.5px] text-[var(--muted)] whitespace-pre-wrap mt-1.5 leading-relaxed">
                {c.clip_guidelines}
              </p>
            </div>
          )}
          <div className="grid sm:grid-cols-3 gap-4 pt-4 border-t border-[var(--border)]">
            <div>
              <p className="text-[11.5px] text-[var(--muted)]">Start date</p>
              <p className="text-[14px] font-semibold text-[var(--text)] mt-0.5">
                {(c.start_date || "").slice(0, 10) || "—"}
              </p>
            </div>
            <div>
              <p className="text-[11.5px] text-[var(--muted)]">Daily limit</p>
              <p className="text-[14px] font-semibold text-[var(--text)] mt-0.5">10 Clips / Day</p>
            </div>
            <div>
              <p className="text-[11.5px] text-[var(--muted)]">Lock window</p>
              <p className="text-[14px] font-semibold text-[var(--text)] mt-0.5">
                {c.min_duration_days || 7} days · {c.early_close_penalty_pct || 20}% penalty
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === "BRIEF" && (
        <div className="cp-card p-6" data-testid="brief-view">
          <h2 className="text-[16px] font-bold text-[var(--text)] mb-4">Campaign brief</h2>
          {!hasBrief ? (
            <p className="text-[13px] text-[var(--muted)] py-6 text-center">No brief provided.</p>
          ) : (
            <div className="space-y-4">
              {briefRows.map(([label, value]) =>
                value ? (
                  <div
                    key={label}
                    className="border-b border-[var(--border)] pb-3.5 last:border-0 last:pb-0"
                  >
                    <p className="text-[11.5px] font-medium text-[var(--muted)]">{label}</p>
                    <p className="text-[13.5px] text-[var(--text)] mt-1 whitespace-pre-wrap leading-relaxed">
                      {value}
                    </p>
                  </div>
                ) : null
              )}
            </div>
          )}
        </div>
      )}

      {tab === "ASSETS" && (
        <div className="cp-card p-6" data-testid="assets-view">
          <h2 className="text-[16px] font-bold text-[var(--text)] mb-4">Assets</h2>
          {sourceUrls.length > 0 && (
            <div className="mb-4">
              <p className="text-[11.5px] font-medium text-[var(--muted)] mb-2">Source videos</p>
              <ul className="space-y-1.5">
                {sourceUrls.map((u, i) => (
                  <li key={i}>
                    <a
                      href={u}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[13.5px] font-medium underline break-all"
                      style={{ color: "var(--accent)" }}
                      data-testid={`source-${i}`}
                    >
                      {getPlatformName(u)}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {Object.entries({
            "Raw footage notes": assets.raw_footage,
            Logos: assets.logos,
            "Brand assets": assets.brand_assets,
            "Additional notes": assets.notes,
          }).map(([k, v]) =>
            v ? (
              <div key={k} className="border-t border-[var(--border)] pt-3.5 mt-3.5">
                <p className="text-[11.5px] font-medium text-[var(--muted)]">{k}</p>
                <p className="text-[13.5px] text-[var(--text)] mt-1 whitespace-pre-wrap break-words">
                  {v}
                </p>
              </div>
            ) : null
          )}
          {sourceUrls.length === 0 && !Object.values(assets).some(Boolean) && (
            <p className="text-[13px] text-[var(--muted)] py-6 text-center">No assets uploaded.</p>
          )}
        </div>
      )}

      {tab === "LEADERBOARD" && (
        <div className="cp-card p-6" data-testid="campaign-leaderboard">
          <h2 className="text-[16px] font-bold text-[var(--text)] mb-4">Leaderboard</h2>
          {!lb || lb.length === 0 ? (
            <p className="text-[13px] text-[var(--muted)] py-8 text-center">
              No editors have submitted clips yet.
            </p>
          ) : (
            <ol className="space-y-2.5">
              {lb.map((r, idx) => {
                const isMe = r.editor?.user_id === meId;
                const hasRank = Number.isInteger(r.rank) && r.rank > 0;
                const ch = r.yt_channel || {};
                const cleanHandle = (ch.handle || "").replace(/^@+/, "");
                const chLabel = ch.title || (cleanHandle ? `@${cleanHandle}` : null);
                const projectedEarningVal = r.projected_payout_inr ?? r.projected_payout ?? 0;
                const payoutAmountVal =
                  r.payout_amount !== null && r.payout_amount !== undefined
                    ? r.payout_amount
                    : projectedEarningVal;
                const sharePct = Number(r.reward_share_pct ?? 0);
                const isPaid = r.payout_status === "PAID";

                return (
                  <li
                    key={r.editor?.user_id || r.participation_id || idx}
                    className={`rounded-[12px] border p-3.5 flex items-center gap-3.5 flex-wrap sm:flex-nowrap ${
                      hasRank && r.rank === 1
                        ? "border-[var(--accent-mid)] bg-[var(--accent-soft)]"
                        : "border-[var(--border)] bg-[var(--bg)]"
                    }`}
                    data-testid={`lb-row-${hasRank ? r.rank : `unranked-${idx}`}`}
                  >
                    <span className="text-[15px] font-bold w-8 shrink-0 text-[var(--text)]">
                      {hasRank ? `#${r.rank}` : "—"}
                    </span>
                    <img
                      src={
                        r.editor?.avatar_url ||
                        `https://api.dicebear.com/7.x/initials/svg?seed=${r.editor?.name}`
                      }
                      className="w-9 h-9 rounded-full border border-[var(--border)] shrink-0"
                      alt=""
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-[14px] font-semibold text-[var(--text)] truncate">
                        {r.editor?.name}{" "}
                        {isMe && <span className="text-[11px] text-[var(--muted)]">(You)</span>}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5 flex-wrap text-[12px] text-[var(--muted)]">
                        <span>{r.clips_submitted} clips</span>
                        {chLabel && (
                          <a
                            href={ch.url || (cleanHandle ? `https://youtube.com/@${cleanHandle}` : "#")}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 hover:underline"
                            style={{ color: "var(--accent)" }}
                          >
                            <Youtube size={12} /> {chLabel}
                            {ch.verified && <span>✓</span>}
                          </a>
                        )}
                        {isPaid && (
                          <span
                            className="inline-flex items-center gap-1 font-semibold"
                            style={{ color: "var(--success)" }}
                          >
                            <Check size={12} /> Paid
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0 min-w-[90px]">
                      <p className="text-[15px] font-bold text-[var(--text)]">
                        ₹{fmt(payoutAmountVal)}
                      </p>
                      <p className="text-[11.5px] text-[var(--muted)]">
                        {fmtOcv(r.total_ocv)} OCV · {sharePct.toFixed(1)}%
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}

      {toast && (
        <div
          className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-[10px] border border-[var(--accent-mid)] bg-[var(--accent-soft)] text-[var(--text)] text-[13px] font-semibold"
          data-testid="toast"
        >
          {toast}
        </div>
      )}
    </div>
  );
};
