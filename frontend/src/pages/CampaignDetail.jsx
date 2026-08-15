import React, { useEffect, useState, useRef } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import {
  getCampaign,
  joinCampaign,
  publishCampaign,
  cancelCampaign,
  adminSetCampaignStatus,
  adminVerifyFunding,
  adminStartSettlement,
  adminPayEditor,
  submitClip,
  submitShort,
  listClips,
  lbCampaign,
  ytFetch,
  uploadFile,
  getVerificationStatus,
  createPaymentOrder,
  verifyPaymentSignature,
  redirectToGoogleLogin,
  openGoogleLoginPopup
} from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { ArrowLeft, Upload, Play, Trophy, Youtube, Check, AlertCircle } from "lucide-react";
import CelebrationAnimation from "@/components/CelebrationAnimation";
import AuthModal from "@/components/AuthModal";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtOcv = (n) => n !== undefined && n !== null ? Number(n).toFixed(2) : "0.00";
const statusColor = (status) => ({
  DRAFT: { bg: "#2D2D2D", fg: "#fff" },
  AWAITING_FUNDING: { bg: "#BF00FF", fg: "#fff" },
  ACTIVE: { bg: "#2CFF05", fg: "#000" },
  PENDING_REVIEW: { bg: "#E5A93C", fg: "#000" },
  SETTLING: { bg: "#FF9900", fg: "#000" },
  COMPLETED: { bg: "#000", fg: "#2CFF05" },
  CANCELLED: { bg: "#FF0000", fg: "#fff" },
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
  const [showShortModal, setShowShortModal] = useState(false);
  const [showCheckout, setShowCheckout] = useState(false);
  const [showCelebration, setShowCelebration] = useState(false);
  const [celebrationMsg, setCelebrationMsg] = useState({
    title: "Clip Submitted Successfully! 🎉",
    subtitle: "Your clip is live in the campaign. Track your views and climb the leaderboard!"
  });
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);

  const timer5000 = useRef(null);

  const refresh = async () => {
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowTimeout(false);
    setError(null);

    timer5000.current = setTimeout(() => {
      setShowTimeout(true);
    }, 5000);

    try {
      const [cc, cl, l] = await Promise.all([getCampaign(id), listClips({ campaign_id: id }), lbCampaign(id)]);
      setC(cc); setClips(cl || []); setLb(l || []);
    } catch (err) {
      console.error(err);
      setError("Failed to load campaign details. Please try again.");
    } finally {
      if (timer5000.current) clearTimeout(timer5000.current);
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
    return () => {
      if (timer5000.current) clearTimeout(timer5000.current);
    };
  }, [id]);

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
          <button onClick={refresh} className="oc-btn oc-btn-primary mt-4">Retry</button>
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
        <button onClick={refresh} className="oc-btn oc-btn-primary mt-4">Retry</button>
      </div>
    );
  }

  const myPart = (lb || []).find(r => r.editor?.user_id === user?.user_id);
  const isCreator = user?.user_id === c.creator_id;
  const isEditor = user?.role === "EDITOR";
  const isAdmin = user?.role === "ADMIN";
  const joined = !!myPart;
  const acceptingClips = c.status === "ACTIVE";
  const campaignOcv = (lb || []).reduce((acc, r) => acc + (r.total_ocv || 0), 0);

  const handleJoin = async (channel) => {
    setBusy(true);
    try {
      await joinCampaign(id, channel);
      setShowJoin(false);
      await refresh();
    } catch (e) { alert(e.response?.data?.detail || "Failed"); }
    finally { setBusy(false); }
  };

  const handleJoinClick = async () => {
    if (!user) {
      openGoogleLoginPopup(
        async (loggedInUser) => {
          setUser(loggedInUser);
          await refreshUser();
          // Redirect to the authenticated version of this page
          navigate(`/app/campaigns/${id}`, { replace: true });
        },
        (err) => {
          console.error("Login popup failed:", err);
        }
      );
      return;
    }
  // If user already has verified YouTube channels, join directly using the first one
  const verifiedChannels = user?.verified_yt_channels || [];
  if (verifiedChannels.length > 0) {
    // Use the first verified channel URL or handle
    const channel = verifiedChannels[0].url || verifiedChannels[0].handle || verifiedChannels[0].channel_id;
    await handleJoin(channel);
    return;
  }
  // Otherwise, check verification status via backend
  try {
    const status = await getVerificationStatus();
    if (status.youtube_verified) {
      setShowJoin(true);
    } else {
      setShowVerifyPrompt(true);
    }
  } catch {
    // If check fails (e.g., network), fall through to join modal
    setShowJoin(true);
  }
};
    /* Duplicate verification block removed */  
  const handlePublish = async () => { setBusy(true); try { await publishCampaign(id); await refresh(); } finally { setBusy(false); } };
  const handleCancel = async () => { setBusy(true); try { await cancelCampaign(id); await refresh(); } finally { setBusy(false); } };
  const handleVerifyFunding = async () => { setBusy(true); try { await adminVerifyFunding(id); await refresh(); } finally { setBusy(false); } };
  const handleStartSettlement = async () => { setBusy(true); try { await adminStartSettlement(id); await refresh(); } finally { setBusy(false); } };
  
  const handlePayEditor = async (participationId, utr) => {
    setBusy(true);
    try {
      await adminPayEditor(participationId, utr);
      await refresh();
    } catch (e) {
      alert(e.response?.data?.detail || "Failed to mark payout paid");
    } finally {
      setBusy(false);
    }
  };

  const sc = statusColor(c.status);

  return (
    <div data-testid="campaign-detail">
      <div className="flex items-center justify-between gap-4 mb-6 flex-wrap">
        <button onClick={() => navigate(-1)} className="font-mono text-xs tracking-[0.2em] flex items-center gap-1" data-testid="back-btn">
          <ArrowLeft size={14}/> BACK
        </button>
        {(!user || (isEditor && acceptingClips && !joined)) && (
          <button onClick={handleJoinClick} disabled={busy} className="oc-btn oc-btn-primary shrink-0" data-testid="header-join-btn">
            {busy ? "Joining…" : (!user ? "Participate" : "Join campaign")}
          </button>
        )}
      </div>

      <div className="grid lg:grid-cols-3 gap-6 mb-8">
        <div className="lg:col-span-2 oc-card">
          <div className="flex items-center gap-2 mb-3 flex-wrap">
            <span className="oc-chip" style={{ background: sc.bg, color: sc.fg }}>{c.status.replace("_", " ")}</span>
            <span className="oc-chip" style={{ background: "#fff", color: "#000", border: "1.5px solid #000" }}>{c.content_type}</span>
          </div>
          <h1 className="font-display text-4xl md:text-5xl font-black">{c.title}</h1>
          {c.status === "AWAITING_FUNDING" && (
            <div className="mt-4 p-4 border-2 border-black rounded-lg bg-[#FAF0FF]" data-testid="payment-pending-notice">
              <p className="font-display font-black">Campaign awaiting funding verification.</p>
              <p className="text-sm text-[#2D2D2D] mt-1">UTR / Ref: <span className="font-mono font-bold">{c.funding_reference || "None"}</span></p>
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
            <div><p className="font-mono text-[10px] text-[#2D2D2D]">EDITORS</p><p className="font-display font-black text-2xl">{c.participant_count}</p></div>
            <div><p className="font-mono text-[10px] text-[#2D2D2D]">CLIPS</p><p className="font-display font-black text-2xl">{c.clip_count}</p></div>
            <div data-testid="campaign-ocv"><p className="font-mono text-[10px] text-[#2D2D2D]">CAMPAIGN OCV</p><p className="font-display font-black text-2xl">{fmtOcv(campaignOcv)}</p></div>
          </div>

          {/* Campaign Progress Section */}
          <div className="mt-6 border-t-2 border-black pt-5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="font-mono text-[9px] tracking-[0.2em] text-[#2D2D2D]">CAMPAIGN PROGRESS</span>
              <span className="font-mono text-[10px] font-bold">{(c.progress_percentage !== undefined ? c.progress_percentage : Math.min(100, ((c.current_ocv || c.total_ocv || campaignOcv || 0) / (c.target_ocv || Math.max(1, (c.bounty_pool || 0) * 10.0))) * 100)).toFixed(0)}%</span>
            </div>
            <div className="h-2 bg-[#F0F0F0] rounded-full overflow-hidden border border-black">
              <div className="h-full transition-all" style={{ width: `${c.progress_percentage !== undefined ? c.progress_percentage : Math.min(100, ((c.current_ocv || c.total_ocv || campaignOcv || 0) / (c.target_ocv || Math.max(1, (c.bounty_pool || 0) * 10.0))) * 100)}%`, background: "linear-gradient(90deg, #2CFF05, #BF00FF)" }} />
            </div>
            <div className="flex items-center justify-between mt-1 text-[10px] font-mono text-[#2D2D2D]">
              <span>{fmt(c.current_ocv || c.total_ocv || campaignOcv || 0)} / {fmt(c.target_ocv || (c.bounty_pool * 10))} OCV</span>
            </div>
          </div>

          {/* OCV Conversion Card — dynamic per-campaign rate */}
          {(() => {
            const targetOcv = c.target_ocv || ((c.bounty_pool || 0) * 10);
            const ocvVal = targetOcv > 0 ? (c.bounty_pool || 0) / targetOcv : null;
            if (!ocvVal) return null;
            const per1000 = (ocvVal * 1000).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
            const per10   = (ocvVal * 10).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
            return (
              <div className="mt-3 p-3 bg-gray-50 border border-black rounded-lg flex items-center justify-between text-[11px] font-mono text-black">
                <span className="font-bold">OCV ➔ MONEY</span>
                <div className="flex gap-4">
                  <span>1,000 OCV = ₹{per1000}</span>
                  <span>10 OCV = ₹{per10}</span>
                </div>
              </div>
            );
          })()}

          <div className="mt-6 border-t-2 border-black pt-5">
            <h3 className="font-display text-xl font-black mb-2">Brief</h3>
            <p className="text-sm whitespace-pre-wrap">{c.description}</p>
            <h3 className="font-display text-xl font-black mt-5 mb-2">Clip guidelines</h3>
            <p className="text-sm whitespace-pre-wrap">{c.clip_guidelines}</p>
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
          {user && user.verified_yt_channels && user.verified_yt_channels.length > 0 && (
            <div className="flex items-center gap-2 mt-2" data-testid="verified-yt-indicator">
              <span className="font-mono text-xs tracking-[0.2em] text-[#2CFF05]">✔ Verified YouTube Channel Connected</span>
            </div>
          )}



          {joined && myPart && (
            <div className="oc-card" style={{ background: "#2CFF05", color: "#000" }} data-testid="my-status">
              <p className="font-mono text-[10px] tracking-[0.25em]">YOUR STATUS</p>
              <p className="font-display text-4xl font-black mt-2">#{myPart.rank}</p>
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div><p className="font-mono text-[9px]">OCV</p><p className="font-display font-black">{fmtOcv(myPart.total_ocv)}</p></div>
                <div><p className="font-mono text-[9px]">PROJECTED</p><p className="font-display font-black">₹{fmt(myPart.projected_payout_inr ?? myPart.projected_payout ?? Math.floor((myPart.total_ocv || 0) / 10))}</p></div>
              </div>
            </div>
          )}
          {isEditor && joined && acceptingClips && (
            <button onClick={() => setShowSubmit(true)} className="oc-btn oc-btn-primary w-full" data-testid="submit-clip-btn">
              <Upload size={16}/> Submit Clip
            </button>
          )}
          {isCreator && c.status === "DRAFT" && (
            <button onClick={() => navigate(`/app/campaigns/${id}/funding`)} disabled={busy} className="oc-btn oc-btn-primary w-full" data-testid="publish-btn">
              Proceed to Funding
            </button>
          )}
          {isAdmin && c.status === "AWAITING_FUNDING" && (
            <button onClick={handleVerifyFunding} disabled={busy} className="oc-btn oc-btn-primary w-full" data-testid="activate-campaign-btn">
              {busy ? "Activating..." : "Verify Funding & Activate"}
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
            <div><p className="font-mono text-[10px] text-[#2D2D2D]">START</p><p className="font-display font-black">{(c.start_date || "").slice(0,10)}</p></div>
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
            await refresh();
          }}
        />
      )}
      {showJoin && <JoinModal busy={busy} onClose={() => setShowJoin(false)} onJoin={handleJoin} />}
      {showVerifyPrompt && <VerifyPromptModal onClose={() => setShowVerifyPrompt(false)} onGoVerify={() => navigate("/app/social-verification")} />}
      {showShortModal && (
        <SubmitShortModal
          campaignId={id}
          onClose={() => setShowShortModal(false)}
          onDone={async () => {
            setShowShortModal(false);
            setCelebrationMsg({
              title: "Short Submitted Successfully! 🚀",
              subtitle: "Verified & submitted! Your metrics will be tracked automatically as you climb the leaderboard.",
            });
            setShowCelebration(true);
            await refresh();
          }}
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

const JoinModal = ({ busy, onClose, onJoin }) => {
  const [stage, setStage] = useState("intro"); // intro | connect
  const [channel, setChannel] = useState("");
  return (
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="join-modal">
      <div className="bg-white w-full max-w-md rounded-2xl border-2 border-black overflow-hidden">
        {/* OAuth-style header */}
        <div className="px-6 py-4 border-b-2 border-black flex items-center gap-3 bg-[#F8F8F8]">
          <svg width="20" height="20" viewBox="0 0 48 48">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
          </svg>
          <span className="font-mono text-xs tracking-[0.15em] text-[#2D2D2D]">accounts.google.com</span>
        </div>

        {stage === "intro" ? (
          <div className="p-6">
            <h2 className="font-display text-2xl font-black">Connect your YouTube channel</h2>
            <p className="text-sm text-[#2D2D2D] mt-2">
              Outclip will use your channel to verify that submitted clips were uploaded by you.
              You can use a different channel for each campaign.
            </p>
            <div className="mt-5 p-4 border-2 border-black rounded-lg bg-[#FAFAFA]">
              <p className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D] mb-2">OUTCLIP WILL BE ABLE TO:</p>
              <ul className="text-sm space-y-1.5">
                <li className="flex items-start gap-2"><span className="text-[#2CFF05] mt-0.5">✓</span> See your YouTube channel ID & display name</li>
                <li className="flex items-start gap-2"><span className="text-[#2CFF05] mt-0.5">✓</span> Verify clip uploads originate from your channel</li>
                <li className="flex items-start gap-2"><span className="text-[#2D2D2D] mt-0.5">✗</span> Post, edit or delete videos on your behalf</li>
              </ul>
            </div>
            <div className="mt-6 flex gap-3">
              <button onClick={onClose} className="oc-btn oc-btn-ghost flex-1" data-testid="join-cancel">Cancel</button>
              <button onClick={() => setStage("connect")} className="oc-btn oc-btn-primary flex-1" data-testid="join-continue">
                Continue with Google
              </button>
            </div>
          </div>
        ) : (
          <div className="p-6">
            <h2 className="font-display text-2xl font-black">Choose your channel</h2>
            <p className="text-sm text-[#2D2D2D] mt-2">
              Paste your channel URL or <span className="font-mono">@handle</span>. We'll verify it against YouTube.
            </p>
            <label className="block mt-5">
              <span className="font-mono text-[10px] tracking-[0.2em]">YOUTUBE CHANNEL</span>
              <input value={channel} onChange={e => setChannel(e.target.value)}
                     placeholder="@scortamo  or  https://youtube.com/@scortamo"
                     className="w-full mt-1 p-3 border-2 border-black rounded-lg font-mono text-sm"
                     data-testid="join-channel-input" autoFocus />
            </label>
            <div className="mt-2 p-2.5 rounded-md bg-[#FFF8E5] border border-[#E8C500]">
              <p className="font-mono text-[10px] tracking-[0.1em] text-[#7A5A00]">
                MVP NOTE: full Google consent flow ships when OAuth credentials are configured. For now, we verify your handle directly via YouTube Data API.
              </p>
            </div>
            <div className="mt-6 flex gap-3">
              <button onClick={() => setStage("intro")} className="oc-btn oc-btn-ghost flex-1" data-testid="join-back">← Back</button>
              <button onClick={() => onJoin(channel)} disabled={busy || !channel.trim()}
                      className="oc-btn oc-btn-primary flex-1" data-testid="join-confirm">
                {busy ? "Verifying…" : "Connect & join"}
              </button>
            </div>
          </div>
        )}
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
          {rows.map(r => {
            const isMe = r.editor?.user_id === meId;
            const isSettling = campaignStatus === "SETTLING" || campaignStatus === "COMPLETED";
            const bg = r.rank === 1 ? "#2CFF05" : r.rank === 2 ? "#BF00FF" : r.rank === 3 ? "#2D2D2D" : (isMe ? "#000" : "#fff");
            const fg = r.rank <= 3 ? (r.rank === 1 ? "#000" : "#fff") : (isMe ? "#2CFF05" : "#000");
            const ch = r.yt_channel || {};
            const chLabel = ch.title || (ch.handle ? `@${ch.handle}` : null);
            const chipBg = r.rank <= 3 ? "rgba(0,0,0,0.55)" : (isMe ? "#2D2D2D" : "#000");
            
            const isUpi = r.editor?.bank_details?.payout_method !== "BANK";
            const payoutConfigured = isUpi 
              ? !!(r.editor?.bank_details?.upi_id || r.editor?.upi_id || r.editor?.payout_upi)
              : !!(r.editor?.bank_details?.bank_account_name && r.editor?.bank_details?.bank_account_number && r.editor?.bank_details?.bank_ifsc);
            const projectedEarningVal = r.projected_payout_inr ?? r.projected_payout ?? Math.floor((r.total_ocv || 0) / 10);
            const payoutAmountVal = r.payout_amount !== null && r.payout_amount !== undefined ? r.payout_amount : projectedEarningVal;

            const targetOcv = campaign ? (campaign.target_ocv || ((campaign.bounty_pool || 0) * 10.0)) : 1;
            const contrib = targetOcv > 0 ? ((r.total_ocv || 0) / targetOcv * 100) : 0;
            const getUnicodeBar = (pct) => {
              const len = 10;
              const filled = Math.min(len, Math.max(0, Math.round((pct / 100) * len)));
              return "█".repeat(filled) + "─".repeat(len - filled);
            };

            return (
              <li key={r.editor?.user_id} className="border-2 border-black rounded-lg overflow-hidden" data-testid={`lb-row-${r.rank}`}>
                <div className="flex items-center gap-4 p-3 flex-wrap sm:flex-nowrap" style={{ background: bg, color: fg }}>
                  <span className="font-display font-black text-2xl w-10">#{r.rank}</span>
                  <img src={r.editor?.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${r.editor?.name}`} className="w-9 h-9 rounded-full border-2 border-black" alt="" />
                  <div className="flex-1 min-w-0">
                    <p className="font-bold truncate">{r.editor?.name} {isMe && <span className="font-mono text-[10px]">(YOU)</span>}</p>
                    <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                      <p className="font-mono text-[10px] opacity-80">{r.clips_submitted} clips</p>
                      {chLabel && (
                        <a href={ch.url || (ch.handle ? `https://youtube.com/@${ch.handle}` : "#")}
                           target="_blank" rel="noreferrer"
                           onClick={(e) => e.stopPropagation()}
                           className="oc-chip inline-flex items-center gap-1"
                           style={{ background: chipBg, color: "#2CFF05", fontSize: "0.6rem" }}
                           data-testid={`lb-channel-${r.rank}`}>
                          <Youtube size={10}/> {chLabel}
                          {ch.verified && <span title="API-verified">✓</span>}
                        </a>
                      )}
                    </div>
                  </div>
                  
                  {/* Expected Earnings & OCV */}
                  <div className="text-right min-w-[100px]">
                    <p className="font-display font-black text-xl leading-tight">₹{fmt(payoutAmountVal)}</p>
                    <p className="font-mono text-[10px] opacity-80">{fmt(r.total_ocv)} OCV</p>
                  </div>

                  {/* Contribution */}
                  <div className="text-right min-w-[120px] border-l border-current/20 pl-3">
                    <span className="font-mono text-[9px] opacity-80 block uppercase leading-none">Contribution</span>
                    <span className="font-display font-black text-sm">{contrib.toFixed(1)}%</span>
                    <p className="font-mono text-[9px] tracking-tight mt-0.5 leading-none">{getUnicodeBar(contrib)}</p>
                  </div>
                </div>

                {/* Settlement audit checklist for admin or paid details for editor */}
                {isSettling && (
                  <div className="bg-[#FAF0FF] border-t border-black p-3 text-sm text-black">
                    {r.payout_status === "PAID" ? (
                      <div className="flex items-center gap-2 text-[#2CFF05] bg-black p-2 rounded">
                        <Check size={16} strokeWidth={3} />
                        <span className="font-mono text-[11px] font-bold">PAID VIA {isUpi ? "UPI" : "BANK WIRE"} (UTR: {r.payment_reference})</span>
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
                                  <strong className="break-all text-sm font-bold text-[#BF00FF]">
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

const SubmitClipModal = ({ campaign, onClose, onDone }) => {
  const [clipUrl, setClipUrl] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!clipUrl.trim()) return;
    setBusy(true);
    try {
      await submitClip({
        campaign_id: campaign.campaign_id,
        platform: "YOUTUBE_SHORTS",
        clip_url: clipUrl.trim(),
        views: 0,
        likes: 0,
        comments: 0,
        shares: 0,
        uploaded_at: new Date().toISOString(),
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
      alert(errMsg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="submit-modal">
      <div className="oc-card w-full max-w-md bg-white max-h-[90vh] overflow-y-auto">
        <h2 className="font-display text-2xl font-black mb-1">Submit a clip</h2>
        <p className="text-sm text-[#2D2D2D] mb-4">Enter your clip URL below to submit.</p>
        <div className="space-y-4 text-sm">
          <label className="block">
            <span className="font-mono text-[10px] tracking-[0.2em]">CLIP URL</span>
            <input
              value={clipUrl}
              onChange={e => setClipUrl(e.target.value)}
              placeholder="https://youtube.com/shorts/... or video link"
              className="w-full mt-1 p-3 border-2 border-black rounded-lg font-mono text-sm"
              data-testid="clip-url"
              autoFocus
            />
          </label>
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

/* ─── Submit Short Modal (YouTube Shorts URL-only submission with channel verification) ─── */
const SubmitShortModal = ({ campaignId, onClose, onDone }) => {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async () => {
    if (!url.trim()) return;
    setBusy(true);
    setError("");
    try {
      await submitShort(campaignId, url.trim());
      onDone();
    } catch (e) {
      let errMsg = "Submission failed. Please try again.";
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
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="submit-short-modal">
      <div className="bg-white w-full max-w-md rounded-2xl border-2 border-black overflow-hidden">
        <div className="px-6 py-4 border-b-2 border-black flex items-center gap-3 bg-[#F8F8F8]">
          <Youtube size={20} className="text-red-600" />
          <h2 className="font-display text-xl font-black">Submit YouTube Short</h2>
        </div>
        <div className="p-6">
          <p className="text-sm text-[#2D2D2D] mb-4">
            Paste the URL of your YouTube Short. We'll verify it was uploaded on the channel you used to join this campaign.
          </p>
          <label className="block">
            <span className="font-mono text-[10px] tracking-[0.2em]">YOUTUBE SHORTS URL</span>
            <input
              value={url}
              onChange={e => { setUrl(e.target.value); setError(""); }}
              placeholder="https://youtube.com/shorts/..."
              className="w-full mt-1 p-3 border-2 border-black rounded-lg font-mono text-sm"
              data-testid="short-url-input"
              autoFocus
            />
          </label>
          {error && (
            <div className="mt-3 p-3 rounded-lg bg-red-50 border border-red-300" data-testid="short-error">
              <p className="font-mono text-xs text-red-700">{error}</p>
            </div>
          )}
          <div className="mt-6 flex gap-3">
            <button onClick={onClose} className="oc-btn oc-btn-ghost flex-1" data-testid="short-cancel">
              Cancel
            </button>
            <button
              onClick={handleSubmit}
              disabled={busy || !url.trim()}
              className="oc-btn oc-btn-primary flex-1"
              data-testid="short-confirm"
            >
              {busy ? "Verifying…" : "Submit"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};


