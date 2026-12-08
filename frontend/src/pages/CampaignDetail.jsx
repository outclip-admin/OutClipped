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
  openGoogleLoginPopup
} from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { ArrowLeft, Upload, Youtube, Check, AlertCircle } from "lucide-react";
import CelebrationAnimation from "@/components/CelebrationAnimation";
import AuthModal from "@/components/AuthModal";
import { SubmitClipModal } from "@/pages/CampaignSubmissions";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtOcv = (n) => n !== undefined && n !== null ? Number(n).toFixed(2) : "0.00";
const statusColor = (status) => ({
  DRAFT: { bg: "#2D2D2D", fg: "#fff" },
  PENDING_APPROVAL: { bg: "#E5A93C", fg: "#000" },
  AWAITING_FUNDING: { bg: "#BF00FF", fg: "#fff" },
  ACTIVE: { bg: "#2CFF05", fg: "#000" },
  PAUSED: { bg: "#737373", fg: "#fff" },
  PENDING_REVIEW: { bg: "#E5A93C", fg: "#000" },
  COMPLETED: { bg: "#000", fg: "#2CFF05" },
  CANCELLED: { bg: "#FF0000", fg: "#fff" },
  REJECTED: { bg: "#FF0000", fg: "#fff" },
})[status] || { bg: "#2D2D2D", fg: "#fff" };

const getPlatformName = (url) => {
  try {
    let hostname = "";
    if (url.includes("://")) {
      hostname = new URL(url).hostname;
    } else {
      hostname = new URL("https://" + url).hostname;
    }
    // Remove 'www.' if present
    hostname = hostname.replace(/^www\./i, "");

    // Specific mapping for well-known platforms
    if (hostname.includes("drive.google.com")) {
      return "drive";
    }
    if (hostname.includes("dropbox.com")) {
      return "dropbox";
    }
    if (hostname.includes("youtube.com") || hostname.includes("youtu.be")) {
      return "youtube";
    }
    if (hostname.includes("vimeo.com")) {
      return "vimeo";
    }
    if (hostname.includes("onedrive.live.com") || hostname.includes("onedrive")) {
      return "onedrive";
    }

    const parts = hostname.split(".");
    if (parts.length >= 2) {
      if (parts[0] === "drive") {
        return "drive";
      }
      if (["www", "app", "assets", "dl"].includes(parts[0]) && parts.length > 2) {
        return parts[1];
      }
      return parts[0];
    }
    return hostname || "link";
  } catch (e) {
    return "link";
  }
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
      return () => { active = false; };
    }
    getVerifiedChannels()
      .then((res) => {
        if (active) {
          setVerifiedChannels(Array.isArray(res?.youtube) ? res.youtube : []);
        }
      })
      .catch(() => {
        if (active) setVerifiedChannels([]);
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
        {/* Back button and title skeleton */}
        <div className="h-6 bg-gray-200 rounded w-1/6 oc-pulse" />
        <div className="flex justify-between items-start flex-wrap gap-4">
          <div className="space-y-2 flex-1">
            <div className="h-10 bg-gray-200 rounded w-1/3 oc-pulse" />
            <div className="h-4 bg-gray-200 rounded w-1/4 oc-pulse" />
          </div>
          <div className="w-32 h-10 bg-gray-200 rounded oc-pulse" />
        </div>

        {/* Two column grid skeleton */}
        <div className="grid lg:grid-cols-3 gap-8 mt-8">
          {/* Main content area skeleton */}
          <div className="lg:col-span-2 space-y-6">
            <div className="oc-card h-80 bg-[#F9F9F9] border-2 border-dashed border-gray-300 p-6 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="h-6 bg-gray-200 rounded w-1/4 oc-pulse" />
                <div className="h-4 bg-gray-200 rounded w-full oc-pulse" />
                <div className="h-4 bg-gray-200 rounded w-5/6 oc-pulse" />
              </div>
              <div className="h-12 bg-gray-200 rounded w-full oc-pulse" />
            </div>
            {/* Tabs skeleton */}
            <div className="flex gap-4">
              {[1, 2, 3, 4].map(i => (
                <div key={i} className="w-24 h-8 bg-gray-200 rounded oc-pulse" />
              ))}
            </div>
          </div>

          {/* Sidebar content area skeleton */}
          <div className="space-y-6">
            <div className="oc-card h-96 bg-[#F9F9F9] border-2 border-dashed border-gray-300 p-6 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="h-5 bg-gray-200 rounded w-1/3 oc-pulse" />
                {[1, 2, 3, 4].map(i => (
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

  const myPart = (lb || []).find(r => r.editor?.user_id === user?.user_id);
  const isCreator = user?.user_id === c.creator_id;
  const isEditor = user?.role === "EDITOR";
  const isAdmin = user?.role === "ADMIN";
  const joined = !!myPart;
  const acceptingClips = c.status === "ACTIVE";
  const campaignOcv = Number(c.total_ocv ?? c.current_ocv ?? 0);
  const targetOcv = Number(c.target_ocv ?? 0);
  const progressPct = Number(c.progress_percentage ?? 0);

  const handleJoin = async (channel) => {
    if (!channel) return;
    setBusy(true);
    setJoinError("");
    setActionError("");
    try {
      await joinCampaign(id, channel);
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
      const res = await getVerifiedChannels({ forceRefresh: true });
      const liveChannels = Array.isArray(res?.youtube) ? res.youtube : [];
      setVerifiedChannels(liveChannels);

      if (liveChannels.length === 0) {
        setShowVerifyPrompt(true);
        return;
      }
      if (liveChannels.length === 1) {
        const only = liveChannels[0];
        await handleJoin(only.channel_id || only.handle);
        return;
      }
      setJoinError("");
      setShowJoin(true);
    } catch (e) {
      const detail = e.response?.data?.detail;
      setActionError(typeof detail === "string" ? detail : "Could not verify your connected YouTube channels. Please try again.");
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

  const sc = statusColor(c.status);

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
        <div className="lg:col-span-2 oc-card w-full max-w-full overflow-hidden">
          <div className="flex items-center gap-2 mb-3 flex-wrap">
            <span className="oc-chip shrink-0" style={{ background: sc.bg, color: sc.fg }}>{c.status.replace("_", " ")}</span>
            <span className="oc-chip shrink-0" style={{ background: "#fff", color: "#000", border: "1.5px solid #000" }}>{c.content_type}</span>
          </div>
          <h1 className="font-display text-3xl md:text-5xl font-black break-words break-all [overflow-wrap:anywhere]">{c.title}</h1>
          {c.status === "AWAITING_FUNDING" && (
            <div className="mt-4 p-4 border-2 border-black rounded-lg bg-[#FAF0FF]" data-testid="payment-pending-notice">
              <p className="font-display font-black">Campaign awaiting funding verification.</p>
              <p className="text-sm text-[#2D2D2D] mt-1">UTR / Ref: <span className="font-mono break-all text-xs select-all font-bold">{c.funding_reference || "None"}</span></p>
              <p className="text-sm text-[#2D2D2D] mt-1">Admin manually verifies bank transfers before activation.</p>
            </div>
          )}
          {isCreator && c.status === "DRAFT" && (
            <div className="mt-4 p-4 border-2 border-black rounded-lg bg-[#FAF0FF]" data-testid="draft-notice">
              <p className="font-display font-black">Campaign is in DRAFT status.</p>
              <p className="text-sm text-[#2D2D2D] mt-1">It must be funded before activation to make it visible to editors.</p>
              <button
                onClick={() => navigate(`/app/campaigns/${id}/funding`)}
                className="oc-btn oc-btn-primary mt-3 text-xs py-1.5"
                data-testid="proceed-to-funding-banner-btn"
              >
                Proceed to Funding
              </button>
            </div>
          )}
          {c.status === "PENDING_REVIEW" && (
            <div className="mt-4 p-4 border-2 border-black rounded-lg bg-[#FAF0FF]" data-testid="review-pending-notice">
              {isCreator ? (
                <div className="space-y-1">
                  <p className="font-display font-black text-black text-base">Campaign is under review.</p>
                  <p className="text-sm text-[#2D2D2D]">
                    Our team is verifying campaign results before settlement.
                  </p>
                  <p className="text-xs font-mono font-bold mt-2 text-[#BF00FF]">
                    Typical review time: 24–48 hours.
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <p className="font-display font-black text-black text-base">Settlement Pending</p>
                  <p className="text-sm text-[#2D2D2D]">
                    Your earnings are currently being verified.
                  </p>
                  <p className="text-sm text-[#2D2D2D]">
                    Wallet credit will happen once the review is completed.
                  </p>
                  <p className="text-xs font-mono font-bold mt-2 text-[#BF00FF]">
                    Typical review time: 24–48 hours.
                  </p>
                </div>
              )}
            </div>
          )}
          {c.creator && <p className="text-[#2D2D2D] mt-3">by {c.creator.name}</p>}
          <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-4">
            <div><p className="font-mono text-[10px] text-[#2D2D2D]">BOUNTY POOL</p><p className="font-display font-black text-2xl">₹{fmt(c.bounty_pool)}</p></div>
            <div><p className="font-mono text-[10px] text-[#2D2D2D]">EDITORS</p><p className="font-display font-black text-2xl">{c.participant_count ?? 0}</p></div>
            <div><p className="font-mono text-[10px] text-[#2D2D2D]">CLIPS</p><p className="font-display font-black text-2xl">{c.clip_count ?? 0}</p></div>
            <div data-testid="campaign-ocv"><p className="font-mono text-[10px] text-[#2D2D2D]">CAMPAIGN OCV</p><p className="font-display font-black text-2xl">{fmtOcv(campaignOcv)}</p></div>
          </div>

          {/* Campaign Progress Section */}
          <div className="mt-6 border-t-2 border-black pt-5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="font-mono text-[9px] tracking-[0.2em] text-[#2D2D2D]">CAMPAIGN PROGRESS</span>
              <span className="font-mono text-[10px] font-bold">{progressPct.toFixed(0)}%</span>
            </div>
            <div className="h-2 bg-[#F0F0F0] rounded-full overflow-hidden border border-black">
              <div className="h-full transition-all" style={{ width: `${progressPct}%`, background: "linear-gradient(90deg, #2CFF05, #BF00FF)" }} />
            </div>
            <div className="flex items-center justify-between mt-1 text-[10px] font-mono text-[#2D2D2D]">
              <span>{fmt(campaignOcv)} / {fmt(targetOcv)} OCV</span>
            </div>
          </div>

          {/* Backend-derived Pool Distribution Info */}
          <div className="mt-3 p-3 bg-gray-50 border border-black rounded-lg flex items-center justify-between flex-wrap gap-2 text-[11px] font-mono text-black">
            <span className="font-bold">POOL DISTRIBUTION</span>
            <div className="flex gap-4 flex-wrap">
              <span>Proportional to valid OCV share</span>
              {c.ocv_value > 0 && <span>Target rate: ₹{Number(c.ocv_value).toFixed(2)} / OCV</span>}
            </div>
          </div>

          <div className="mt-6 border-t-2 border-black pt-5">
            <h3 className="font-display text-xl font-black mb-2">Brief</h3>
            <p className="text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{c.description}</p>
            <h3 className="font-display text-xl font-black mt-5 mb-2">Clip guidelines</h3>
            <p className="text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{c.clip_guidelines}</p>
            {c.source_video_urls?.length > 0 && (
              <>
                <h3 className="font-display text-xl font-black mt-5 mb-2">Source videos</h3>
                <ul className="space-y-2">
                  {c.source_video_urls.map((u, i) => (
                    <li key={i}><a href={u} target="_blank" rel="noreferrer"
                      className="font-mono text-sm break-all text-blue-600 underline hover:text-blue-800" data-testid={`source-${i}`}>{getPlatformName(u)}</a></li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>

        <div className="space-y-4">
          {/* Indicator for verified YouTube channel */}
          {user?.role === "EDITOR" && verifiedChannels.length > 0 && (
            <div className="flex items-center gap-2 mt-2" data-testid="verified-yt-indicator">
              <span className="font-mono text-xs tracking-[0.2em] text-[#2CFF05]">
                ✔ {verifiedChannels.length} Verified YouTube Channel{verifiedChannels.length > 1 ? "s" : ""} Connected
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
          {isCreator && c.status === "DRAFT" && (
            <button onClick={() => navigate(`/app/campaigns/${id}/funding`)} disabled={busy} className="oc-btn oc-btn-primary w-full" data-testid="publish-btn">
              Proceed to Funding
            </button>
          )}
          {isAdmin && ["AWAITING_FUNDING", "PENDING_APPROVAL"].includes(c.status) && (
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
        {["OVERVIEW", "BRIEF", "ASSETS", "LEADERBOARD", "SUBMISSIONS"].map(t => (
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
          channels={verifiedChannels}
          busy={busy}
          error={joinError}
          onClose={() => { setShowJoin(false); setJoinError(""); }}
          onJoin={handleJoin}
          onManageChannels={() => { setShowJoin(false); navigate("/app/social-verification"); }}
        />
      )}
      {showVerifyPrompt && <VerifyPromptModal onClose={() => setShowVerifyPrompt(false)} onGoVerify={() => navigate("/app/social-verification")} />}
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

      {/* Google Sign-in Gate Modal */}
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        campaignId={id}
      />
    </div>
  );
}

/* ─── Verify Prompt Modal (shown when editor has no verified YouTube channels) ─── */
const VerifyPromptModal = ({ onClose, onGoVerify }) => (
  <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="verify-prompt-modal">
    <div className="bg-white w-full max-w-md rounded-2xl border-2 border-black overflow-hidden">
      <div className="p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-[#FFF8E5] border-2 border-[#E8C500] flex items-center justify-center flex-shrink-0">
            <span className="text-xl">🔗</span>
          </div>
          <h2 className="font-display text-2xl font-black">Verification required</h2>
        </div>
        <p className="text-sm text-[#2D2D2D]">
          Please verify a YouTube account before participating in this campaign.
          Go to Social Verification to connect your channel.
        </p>
        <div className="mt-6 flex gap-3">
          <button onClick={onClose} className="oc-btn oc-btn-ghost flex-1" data-testid="verify-prompt-cancel">Cancel</button>
          <button onClick={onGoVerify} className="oc-btn oc-btn-primary flex-1" data-testid="verify-prompt-go">
            Go To Verification
          </button>
        </div>
      </div>
    </div>
  </div>
);

const JoinModal = ({ channels = [], busy, error, onClose, onJoin, onManageChannels }) => {
  const [selectedChannel, setSelectedChannel] = useState(
    () => channels[0]?.channel_id || channels[0]?.handle || ""
  );

  return (
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="join-modal">
      <div className="bg-white w-full max-w-md rounded-2xl border-2 border-black overflow-hidden">
        <div className="px-6 py-4 border-b-2 border-black flex items-center gap-3 bg-[#F8F8F8]">
          <Youtube size={20} className="text-red-600 shrink-0" />
          <span className="font-mono text-xs tracking-[0.15em] text-[#2D2D2D] uppercase font-bold">Select Verified Channel</span>
        </div>

        <div className="p-6">
          <h2 className="font-display text-2xl font-black">Choose your YouTube channel</h2>
          <p className="text-sm text-[#2D2D2D] mt-2">
            Pick which verified YouTube channel you will use to upload Shorts for this campaign.
          </p>

          <div className="mt-5 space-y-2.5 max-h-64 overflow-y-auto" data-testid="verified-channel-picker">
            {channels.map((ch) => {
              const value = ch.channel_id || ch.handle;
              const cleanHandle = (ch.handle || "").replace(/^@+/, "");
              const isSelected = selectedChannel === value;
              return (
                <label
                  key={value}
                  className={`flex items-center gap-3 p-3 rounded-xl border-2 cursor-pointer transition-all ${
                    isSelected ? "border-black bg-[#2CFF05]/15" : "border-gray-200 hover:border-black"
                  }`}
                  data-testid={`channel-option-${ch.channel_id || cleanHandle}`}
                >
                  <input
                    type="radio"
                    name="verified_yt_channel"
                    value={value}
                    checked={isSelected}
                    onChange={() => setSelectedChannel(value)}
                    className="accent-black w-4 h-4 shrink-0"
                  />
                  {ch.thumbnail ? (
                    <img src={ch.thumbnail} alt="" className="w-9 h-9 rounded-full border border-black shrink-0" />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-black text-[#2CFF05] flex items-center justify-center font-mono text-xs font-bold shrink-0">
                      YT
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm truncate">{ch.title || (cleanHandle ? `@${cleanHandle}` : ch.channel_id)}</p>
                    <p className="font-mono text-[11px] text-[#2D2D2D] truncate">
                      {cleanHandle ? `@${cleanHandle}` : ch.channel_id}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 text-[10px] font-mono font-bold bg-black text-[#2CFF05] rounded shrink-0">
                    Verified
                  </span>
                </label>
              );
            })}
          </div>

          {onManageChannels && (
            <button
              type="button"
              onClick={onManageChannels}
              className="mt-3 font-mono text-xs text-[#BF00FF] hover:underline"
              data-testid="manage-verified-channels-btn"
            >
              + Verify another YouTube channel
            </button>
          )}

          {error && (
            <div className="mt-4 p-3 rounded-lg bg-red-50 border-2 border-red-500 text-red-700 font-mono text-xs flex items-start gap-2" data-testid="join-modal-error">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="mt-6 flex gap-3">
            <button onClick={onClose} className="oc-btn oc-btn-ghost flex-1" data-testid="join-cancel">Cancel</button>
            <button
              onClick={() => onJoin(selectedChannel)}
              disabled={busy || !selectedChannel}
              className="oc-btn oc-btn-primary flex-1"
              data-testid="join-confirm"
            >
              {busy ? "Joining…" : "Join campaign"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};



const BriefView = ({ brief, clipGuidelines }) => {
  const rows = [
    ["Objective", brief.objective],
    ["Target audience", brief.target_audience],
    ["Content style", brief.content_style],
    ["Topics to focus on", brief.topics_focus],
    ["Topics to avoid", brief.topics_avoid],
    ["Hook style", brief.hook_style],
    ["Clip length", brief.length_guidelines],
    ["Caption guidelines", brief.caption_guidelines || clipGuidelines],
    ["Video type wanted", brief.video_type],
  ];
  const hasAny = rows.some(([_, v]) => v);
  return (
    <div className="oc-card" data-testid="brief-view">
      <h3 className="font-display text-xl font-black mb-4">Campaign brief</h3>
      {!hasAny ? (
        <p className="font-mono text-xs tracking-[0.2em] py-6 text-center text-[#2D2D2D]">NO BRIEF PROVIDED</p>
      ) : (
        <div className="space-y-4">
          {rows.map(([label, value]) => value ? (
            <div key={label} className="border-b border-[#2D2D2D] pb-3 last:border-0">
              <p className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">{label.toUpperCase()}</p>
              <p className="text-sm mt-1.5 whitespace-pre-wrap">{value}</p>
            </div>
          ) : null)}
        </div>
      )}
    </div>
  );
};

const AssetsView = ({ assets, sourceUrls }) => (
  <div className="oc-card" data-testid="assets-view">
    <h3 className="font-display text-xl font-black mb-4">Assets</h3>
    {sourceUrls.length > 0 && (
      <div className="mb-5">
        <p className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D] mb-2">SOURCE VIDEOS</p>
        <ul className="space-y-1.5">
          {sourceUrls.map((u, i) => (
            <li key={i}>
              <a href={u} target="_blank" rel="noreferrer" className="font-mono text-sm break-all text-blue-600 underline hover:text-blue-800">
                {getPlatformName(u)}
              </a>
            </li>
          ))}
        </ul>
      </div>
    )}
    {Object.entries({
      "Raw footage notes": assets.raw_footage,
      "Logos": assets.logos,
      "Brand assets": assets.brand_assets,
      "Additional notes": assets.notes,
    }).map(([k, v]) => v ? (
      <div key={k} className="border-t-2 border-black pt-3 mt-3">
        <p className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">{k.toUpperCase()}</p>
        <p className="text-sm mt-1.5 whitespace-pre-wrap break-words">{v}</p>
      </div>
    ) : null)}
    {sourceUrls.length === 0 && !Object.values(assets).some(Boolean) && (
      <p className="font-mono text-xs tracking-[0.2em] py-6 text-center text-[#2D2D2D]">NO ASSETS UPLOADED</p>
    )}
  </div>
);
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
                        <a href={ch.url || (cleanHandle ? `https://youtube.com/@${cleanHandle}` : "#")}
                          target="_blank" rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="oc-chip inline-flex items-center gap-1 shrink-0"
                          style={{ background: chipBg, color: "#2CFF05", fontSize: "0.6rem" }}
                          data-testid={`lb-channel-${hasRank ? r.rank : idx}`}>
                          <Youtube size={10} /> {chLabel}
                          {ch.verified && <span title="API-verified">✓</span>}
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Expected Earnings & OCV */}
                  <div className="text-right min-w-[100px] shrink-0">
                    <p className="font-display font-black text-xl leading-tight">₹{fmt(payoutAmountVal)}</p>
                    <p className="font-mono text-[10px] opacity-80">{fmtOcv(r.total_ocv)} OCV</p>
                  </div>

                  {/* Pool Share (backend reward_share_pct) */}
                  <div className="text-right min-w-[120px] border-l border-current/20 pl-3 shrink-0">
                    <span className="font-mono text-[9px] opacity-80 block uppercase leading-none">Pool Share</span>
                    <span className="font-display font-black text-sm">{contrib.toFixed(1)}%</span>
                    <p className="font-mono text-[9px] tracking-tight mt-0.5 leading-none">{getUnicodeBar(contrib)}</p>
                  </div>
                </div>

                {/* Settlement audit checklist for admin or paid details for editor */}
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



