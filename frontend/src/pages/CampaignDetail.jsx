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
import { ArrowLeft, Upload, Youtube, Instagram, Check, AlertCircle } from "lucide-react";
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
