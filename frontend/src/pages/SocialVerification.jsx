import React, { useEffect, useState, useRef } from "react";
import { Youtube, Instagram, CheckCircle, Plus, Trash2, Clock, AlertCircle, RefreshCw, ShieldCheck } from "lucide-react";
import { getConnectedSocialAccounts, getVerifiedChannels, removeVerifiedChannel } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { AddYouTubeModal } from "@/components/social/AddYouTubeModal";
import { ConnectYouTubeModal } from "@/components/social/ConnectYouTubeModal";

export { AddYouTubeModal, ConnectYouTubeModal };

const fmt_date = (iso) => {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  } catch { return iso.slice(0, 10); }
};

/* ─── Coming Soon Platform Card ─── */
const ComingSoonCard = ({ name, icon: Icon, color }) => (
  <div className="oc-card opacity-60" data-testid={`platform-card-${name.toLowerCase()}`}>
    <div className="flex items-center justify-between mb-4">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl flex items-center justify-center border-2 border-black" style={{ background: color }}>
          <Icon size={20} color="#fff" strokeWidth={2.2} />
        </div>
        <div>
          <h3 className="font-display text-lg font-black">{name}</h3>
          <p className="text-xs text-[#2D2D2D]">Coming soon</p>
        </div>
      </div>
      <span className="oc-chip" style={{ background: "#2D2D2D", color: "#fff" }}>
        <Clock size={10} /> COMING SOON
      </span>
    </div>
    <div className="border-t-2 border-black pt-4">
      <p className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">NO ACCOUNTS CONNECTED</p>
      <button disabled className="oc-btn oc-btn-ghost mt-3 text-sm opacity-40 cursor-not-allowed">
        <Plus size={14} /> Connect {name}
      </button>
    </div>
  </div>
);

/* ─── TikTok Icon (lucide doesn't have it) ─── */
const TikTokIcon = ({ size = 20, color = "#fff" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
    <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.27 6.27 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V8.69a8.2 8.2 0 004.79 1.53V6.77a4.85 4.85 0 01-1.02-.08z"/>
  </svg>
);

/* ─── X (Twitter) Icon ─── */
const XIcon = ({ size = 20, color = "#fff" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.746l7.73-8.835L1.254 2.25H8.08l4.259 5.63 5.905-5.63zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
  </svg>
);

/* ─── Main Page ─── */
export default function SocialVerification() {
  const auth = useAuth();
  const [channels, setChannels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);
  const [oauthBanner, setOauthBanner] = useState(null);
  const [showOAuthModal, setShowOAuthModal] = useState(false);
  const [isUpgradeModal, setIsUpgradeModal] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [removingId, setRemovingId] = useState(null);

  const timer5000 = useRef(null);

  const load = async (forceRefresh = false) => {
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowTimeout(false);
    setError(null);

    timer5000.current = setTimeout(() => {
      setShowTimeout(true);
    }, 5000);

    try {
      const unified = await getConnectedSocialAccounts("youtube", { forceRefresh });
      const ytList = unified?.by_platform?.youtube || unified?.accounts || [];
      setChannels(ytList);
    } catch (_unifiedErr) {
      try {
        const res = await getVerifiedChannels({ forceRefresh });
        setChannels(res.youtube || []);
      } catch (e) {
        console.error(e);
        setError("Failed to load verified channels. Please try again.");
      }
    } finally {
      if (timer5000.current) clearTimeout(timer5000.current);
      setLoading(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ytStatus = params.get("youtube");
    const ytChannel = params.get("channel");
    const ytMessage = params.get("message");
    if (ytStatus === "connected") {
      setOauthBanner({
        type: "success",
        message: ytChannel
          ? `Connected YouTube channel "${ytChannel}" via Google OAuth.`
          : "YouTube channel connected via Google OAuth.",
      });
      window.history.replaceState({}, "", window.location.pathname);
      load(true);
      if (auth?.refresh) auth.refresh();
    } else if (ytStatus === "error") {
      setOauthBanner({
        type: "error",
        message: ytMessage || "Could not complete YouTube OAuth connection.",
      });
      window.history.replaceState({}, "", window.location.pathname);
      load(false);
    } else {
      load(false);
    }
    return () => {
      if (timer5000.current) clearTimeout(timer5000.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAdded = async (ch) => {
    setChannels((prev) => [...prev, ch]);
    if (auth?.refresh) {
      await auth.refresh();
    }
  };

  const handleRemove = async (channelId) => {
    setRemovingId(channelId);
    try {
      await removeVerifiedChannel(channelId);
      setChannels((prev) => prev.filter((c) => c.id !== channelId));
      if (auth?.refresh) {
        await auth.refresh();
      }
    } catch (e) {
      alert(e.response?.data?.detail || "Failed to remove channel.");
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div data-testid="social-verification-page">
      {/* Header */}
      <div className="mb-8">
        <h1 className="font-display text-4xl md:text-5xl font-black">Social Verification</h1>
        <p className="text-[#2D2D2D] mt-2">Verify social accounts before participating in campaigns.</p>
      </div>

      {oauthBanner && (
        <div
          className={`mb-6 p-4 rounded-xl border-2 flex items-center justify-between gap-3 ${
            oauthBanner.type === "success"
              ? "bg-[#2CFF05]/15 border-black text-black"
              : "bg-red-50 border-red-500 text-red-800"
          }`}
          data-testid="yt-oauth-banner"
        >
          <div className="flex items-center gap-2.5 text-sm font-medium">
            {oauthBanner.type === "success" ? <CheckCircle size={18} /> : <AlertCircle size={18} />}
            <span>{oauthBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setOauthBanner(null)}
            className="font-mono text-xs underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="space-y-6">
        {/* ─── YouTube Card ─── */}
        <div className="oc-card" data-testid="platform-card-youtube">
          <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center border-2 border-black bg-[#FF0000]">
                <Youtube size={20} color="#fff" strokeWidth={2.2} />
              </div>
              <div>
                <h3 className="font-display text-lg font-black">YouTube</h3>
                <p className="text-xs text-[#2D2D2D]">Connect your YouTube channel with Google OAuth (or manual bio fallback).</p>
              </div>
            </div>
            <button
              onClick={() => { setIsUpgradeModal(false); setShowOAuthModal(true); }}
              className="oc-btn oc-btn-primary text-sm"
              data-testid="add-youtube-btn"
            >
              <Plus size={15} /> Connect YouTube
            </button>
          </div>

          <div className="border-t-2 border-black pt-4">
            {loading ? (
              showTimeout ? (
                <div className="py-4 text-center border-2 border-black rounded-xl p-4" data-testid="yt-timeout">
                  <p className="font-display text-sm font-black text-black">Still loading... This is taking longer than expected.</p>
                  <button onClick={load} className="oc-btn oc-btn-primary text-xs mt-2">Retry</button>
                </div>
              ) : (
                <div className="space-y-3 animate-fade-in" data-testid="yt-skeleton">
                  {[1, 2].map((i) => (
                    <div key={i} className="flex items-center gap-4 p-3 rounded-xl border-2 border-dashed border-gray-200 bg-[#F9F9F9]">
                      <div className="w-10 h-10 rounded-full bg-gray-200 oc-pulse" />
                      <div className="flex-1 space-y-2">
                        <div className="h-4 bg-gray-200 rounded w-1/3 oc-pulse" />
                        <div className="h-3 bg-gray-200 rounded w-1/4 oc-pulse" />
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : error ? (
              <div className="py-4 text-center border-2 border-black rounded-xl p-4 text-[#FF0000]" data-testid="yt-error">
                <p className="font-display text-sm font-black">{error}</p>
                <button onClick={load} className="oc-btn oc-btn-primary text-xs mt-2">Retry</button>
              </div>
            ) : channels.length === 0 ? (
              <div className="py-4 flex items-center gap-2 text-[#2D2D2D]" data-testid="no-yt-accounts">
                <AlertCircle size={16} />
                <span className="font-mono text-xs tracking-[0.15em]">NO VERIFIED YOUTUBE ACCOUNTS</span>
              </div>
            ) : (
              <ul className="space-y-3" data-testid="yt-channels-list">
                {channels.map((ch) => (
                  <li
                    key={ch.id}
                    className="flex items-center gap-4 p-3 rounded-xl border-2 border-black"
                    data-testid={`yt-channel-${ch.id}`}
                  >
                    {ch.thumbnail ? (
                      <img src={ch.thumbnail} alt="" className="w-10 h-10 rounded-full border-2 border-black" />
                    ) : (
                      <div className="w-10 h-10 rounded-full border-2 border-black bg-[#FF0000] flex items-center justify-center">
                        <Youtube size={16} color="#fff" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-bold truncate">{ch.title || ch.account_name || ch.handle || ch.account_handle || "YouTube Channel"}</p>
                        {ch.auth_method === "oauth" ? (
                          ch.reauth_required ? (
                            <span className="oc-chip" style={{ background: "#F59E0B", color: "#000", fontSize: "0.6rem" }}>
                              <AlertCircle size={10} /> RECONNECT REQUIRED
                            </span>
                          ) : (
                            <span className="oc-chip" style={{ background: "#2CFF05", color: "#000", fontSize: "0.6rem" }}>
                              <ShieldCheck size={10} /> OAUTH CONNECTED
                            </span>
                          )
                        ) : (
                          <span className="oc-chip" style={{ background: "#2CFF05", color: "#000", fontSize: "0.6rem" }}>
                            <CheckCircle size={10} /> VERIFIED
                          </span>
                        )}
                      </div>
                      <p className="font-mono text-[10px] text-[#2D2D2D] mt-0.5">
                        {(ch.handle || ch.account_handle)
                          ? `@${String(ch.handle || ch.account_handle).replace(/^@+/, "")}`
                          : ch.channel_id || ch.account_id || ""}
                        {(ch.subscribers ?? ch.account_metadata?.subscriber_count) !== undefined &&
                          (ch.subscribers ?? ch.account_metadata?.subscriber_count) !== null && (
                          <span className="ml-2">
                            · {Number(ch.subscribers ?? ch.account_metadata?.subscriber_count).toLocaleString()} subscribers
                          </span>
                        )}
                        {ch.verified_at && <span className="ml-2">· Verified {fmt_date(ch.verified_at)}</span>}
                      </p>
                    </div>
                    {(ch.auth_method !== "oauth" || ch.reauth_required) && (
                      <button
                        type="button"
                        onClick={() => { setIsUpgradeModal(ch.auth_method !== "oauth"); setShowOAuthModal(true); }}
                        className="px-2.5 py-1.5 rounded-lg border-2 border-black bg-[#F8F8F8] hover:bg-[#2CFF05]/20 font-mono text-[10px] font-bold flex items-center gap-1 shrink-0"
                        data-testid={`upgrade-oauth-${ch.id}`}
                      >
                        <RefreshCw size={11} /> {ch.reauth_required ? "Reconnect" : "Upgrade to OAuth"}
                      </button>
                    )}
                    {ch.url && (
                      <a
                        href={ch.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-[10px] text-[#BF00FF] hover:underline hidden sm:block"
                      >
                        Visit ↗
                      </a>
                    )}
                    <button
                      onClick={() => handleRemove(ch.id)}
                      disabled={removingId === ch.id}
                      className="p-2 rounded-lg border-2 border-black hover:bg-red-50 hover:border-red-400 transition-colors"
                      title="Remove channel"
                      data-testid={`remove-yt-${ch.id}`}
                    >
                      {removingId === ch.id
                        ? <span className="font-mono text-[10px]">…</span>
                        : <Trash2 size={14} />
                      }
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* ─── Placeholder cards ─── */}
        <div className="grid md:grid-cols-3 gap-4">
          <ComingSoonCard
            name="Instagram"
            icon={Instagram}
            color="#E1306C"
          />
          <div className="oc-card opacity-60" data-testid="platform-card-tiktok">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center border-2 border-black bg-black">
                  <TikTokIcon size={20} color="#fff" />
                </div>
                <div>
                  <h3 className="font-display text-lg font-black">TikTok</h3>
                  <p className="text-xs text-[#2D2D2D]">Coming soon</p>
                </div>
              </div>
              <span className="oc-chip" style={{ background: "#2D2D2D", color: "#fff" }}>
                <Clock size={10} /> COMING SOON
              </span>
            </div>
            <div className="border-t-2 border-black pt-4">
              <p className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">NO ACCOUNTS CONNECTED</p>
              <button disabled className="oc-btn oc-btn-ghost mt-3 text-sm opacity-40 cursor-not-allowed">
                <Plus size={14} /> Connect TikTok
              </button>
            </div>
          </div>
          <div className="oc-card opacity-60" data-testid="platform-card-x">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center border-2 border-black bg-black">
                  <XIcon size={18} color="#fff" />
                </div>
                <div>
                  <h3 className="font-display text-lg font-black">X (Twitter)</h3>
                  <p className="text-xs text-[#2D2D2D]">Coming soon</p>
                </div>
              </div>
              <span className="oc-chip" style={{ background: "#2D2D2D", color: "#fff" }}>
                <Clock size={10} /> COMING SOON
              </span>
            </div>
            <div className="border-t-2 border-black pt-4">
              <p className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">NO ACCOUNTS CONNECTED</p>
              <button disabled className="oc-btn oc-btn-ghost mt-3 text-sm opacity-40 cursor-not-allowed">
                <Plus size={14} /> Connect X
              </button>
            </div>
          </div>
        </div>
      </div>

      {showOAuthModal && (
        <ConnectYouTubeModal
          isUpgrade={isUpgradeModal}
          onClose={() => setShowOAuthModal(false)}
          onUseManualFallback={() => {
            setShowOAuthModal(false);
            setShowAddModal(true);
          }}
        />
      )}

      {showAddModal && (
        <AddYouTubeModal
          onClose={() => setShowAddModal(false)}
          onAdded={handleAdded}
        />
      )}
    </div>
  );
}
