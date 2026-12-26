import React, { useEffect, useState, useRef } from "react";
import {
  Youtube,
  Instagram,
  CheckCircle,
  Plus,
  Trash2,
  Clock,
  AlertCircle,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  getConnectedSocialAccounts,
  getVerifiedChannels,
  removeVerifiedChannel,
  disconnectSocialAccount,
} from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { AddYouTubeModal } from "@/components/social/AddYouTubeModal";
import { ConnectYouTubeModal } from "@/components/social/ConnectYouTubeModal";
import { ConnectInstagramModal } from "@/components/social/ConnectInstagramModal";

export { AddYouTubeModal, ConnectYouTubeModal, ConnectInstagramModal };

const fmt_date = (iso) => {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return iso.slice(0, 10);
  }
};

/* ─── TikTok Icon (lucide doesn't have it) ─── */
const TikTokIcon = ({ size = 20, color = "#fff" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
    <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.27 6.27 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V8.69a8.2 8.2 0 004.79 1.53V6.77a4.85 4.85 0 01-1.02-.08z" />
  </svg>
);

/* ─── X (Twitter) Icon ─── */
const XIcon = ({ size = 20, color = "#fff" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.746l7.73-8.835L1.254 2.25H8.08l4.259 5.63 5.905-5.63zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

/* ─── Main Page ─── */
export default function SocialVerification() {
  const auth = useAuth();
  const [channels, setChannels] = useState([]);
  const [igAccounts, setIgAccounts] = useState([]);
  const [igAvatarErrors, setIgAvatarErrors] = useState({});
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);
  const [igError, setIgError] = useState(null);
  const [oauthBanner, setOauthBanner] = useState(null);
  const [igBanner, setIgBanner] = useState(null);
  const [showOAuthModal, setShowOAuthModal] = useState(false);
  const [isUpgradeModal, setIsUpgradeModal] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showIgModal, setShowIgModal] = useState(false);
  const [removingId, setRemovingId] = useState(null);
  const [removingIgId, setRemovingIgId] = useState(null);

  const timer5000 = useRef(null);

  const load = async (forceRefresh = false) => {
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowTimeout(false);
    setError(null);
    setIgError(null);

    timer5000.current = setTimeout(() => {
      setShowTimeout(true);
    }, 5000);

    try {
      const [ytUnifiedRes, igRes] = await Promise.allSettled([
        getConnectedSocialAccounts("youtube", { forceRefresh }),
        getConnectedSocialAccounts("instagram", { forceRefresh }),
      ]);

      if (ytUnifiedRes.status === "fulfilled") {
        const ytList = ytUnifiedRes.value?.by_platform?.youtube || ytUnifiedRes.value?.accounts || [];
        setChannels(ytList);
      } else {
        try {
          const fallback = await getVerifiedChannels({ forceRefresh });
          setChannels(fallback?.youtube || []);
        } catch (e) {
          console.error(e);
          setError("Failed to load verified channels. Please try again.");
        }
      }

      if (igRes.status === "fulfilled") {
        const list = Array.isArray(igRes.value?.accounts)
          ? igRes.value.accounts
          : Array.isArray(igRes.value?.by_platform?.instagram)
            ? igRes.value.by_platform.instagram
            : [];
        setIgAccounts(list.filter((a) => a && a.verified !== false));
      } else {
        console.error(igRes.reason);
        setIgError("Failed to load connected Instagram accounts. Please try again.");
      }
    } catch (e) {
      console.error(e);
      setError("Failed to load verified channels. Please try again.");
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
    const igStatus = params.get("instagram");
    const igAccount = params.get("account");
    const igCount = Number(params.get("count") || 1);
    const igMessage = params.get("message");

    let shouldForceRefresh = false;
    let shouldCleanUrl = false;

    if (ytStatus === "connected") {
      shouldForceRefresh = true;
      shouldCleanUrl = true;
      setOauthBanner({
        type: "success",
        message: ytChannel
          ? `Connected YouTube channel "${ytChannel}" via Google OAuth.`
          : "YouTube channel connected via Google OAuth.",
      });
    } else if (ytStatus === "error") {
      shouldCleanUrl = true;
      setOauthBanner({
        type: "error",
        message: ytMessage || "Could not complete YouTube OAuth connection.",
      });
    }

    if (igStatus === "connected") {
      shouldForceRefresh = true;
      shouldCleanUrl = true;
      setIgBanner({
        type: "success",
        message:
          igCount > 1
            ? `Connected ${igCount} Instagram accounts via Meta Unified Login.`
            : igAccount
              ? `Connected Instagram account @${igAccount.replace(/^@+/, "")}.`
              : "Instagram account connected successfully.",
      });
    } else if (igStatus === "error") {
      shouldCleanUrl = true;
      setIgBanner({
        type: "error",
        message: igMessage || "Instagram connection failed. Please try again.",
      });
    }

    if (shouldCleanUrl) {
      window.history.replaceState({}, "", window.location.pathname);
    }
    if (shouldForceRefresh && auth?.refresh) {
      auth.refresh();
    }
    load(shouldForceRefresh);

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

  const handleRemoveIg = async (accountId) => {
    setRemovingIgId(accountId);
    try {
      await disconnectSocialAccount(accountId, "instagram");
      setIgAccounts((prev) => prev.filter((a) => a.id !== accountId));
      if (auth?.refresh) {
        await auth.refresh();
      }
    } catch (e) {
      alert(e.response?.data?.detail || "Failed to disconnect Instagram account.");
    } finally {
      setRemovingIgId(null);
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
              ? "bg-[#2CFF05]/20 border-black text-black"
              : "bg-red-50 border-red-500 text-red-700"
          }`}
          data-testid="youtube-oauth-banner"
        >
          <div className="flex items-center gap-2 text-sm font-bold">
            {oauthBanner.type === "success" ? <CheckCircle size={18} /> : <AlertCircle size={18} />}
            <span>{oauthBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setOauthBanner(null)}
            className="p-1 hover:opacity-70"
            aria-label="Dismiss YouTube notification"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {igBanner && (
        <div
          className={`mb-6 p-4 rounded-xl border-2 flex items-center justify-between gap-3 ${
            igBanner.type === "success"
              ? "bg-[#2CFF05]/20 border-black text-black"
              : "bg-red-50 border-red-500 text-red-700"
          }`}
          data-testid="instagram-oauth-banner"
        >
          <div className="flex items-center gap-2 text-sm font-bold">
            {igBanner.type === "success" ? <CheckCircle size={18} /> : <AlertCircle size={18} />}
            <span>{igBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setIgBanner(null)}
            className="p-1 hover:opacity-70"
            aria-label="Dismiss Instagram notification"
          >
            <X size={16} />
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
                <p className="text-xs text-[#2D2D2D]">
                  Connect your YouTube channel with Google OAuth (or manual bio fallback).
                </p>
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
                  <p className="font-display text-sm font-black text-black">
                    Still loading... This is taking longer than expected.
                  </p>
                  <button onClick={() => load(true)} className="oc-btn oc-btn-primary text-xs mt-2">Retry</button>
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
                <button onClick={() => load(true)} className="oc-btn oc-btn-primary text-xs mt-2">Retry</button>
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
                    className="flex items-center gap-4 p-3 rounded-xl border-2 border-black flex-wrap sm:flex-nowrap"
                    data-testid={`yt-channel-${ch.id}`}
                  >
                    {ch.thumbnail || ch.avatar_url ? (
                      <img src={ch.thumbnail || ch.avatar_url} alt="" className="w-10 h-10 rounded-full border-2 border-black shrink-0" />
                    ) : (
                      <div className="w-10 h-10 rounded-full border-2 border-black bg-[#FF0000] flex items-center justify-center shrink-0">
                        <Youtube size={16} color="#fff" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-bold truncate">
                          {ch.title || ch.account_name || ch.handle || ch.account_handle || "YouTube Channel"}
                        </p>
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
                      {removingId === ch.id ? <span className="font-mono text-[10px]">…</span> : <Trash2 size={14} />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* ─── Instagram Card (Meta Unified Login) ─── */}
        <div className="oc-card" data-testid="platform-card-instagram">
          <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center border-2 border-black bg-[#E1306C]">
                <Instagram size={20} color="#fff" strokeWidth={2.2} />
              </div>
              <div>
                <h3 className="font-display text-lg font-black">Instagram</h3>
                <p className="text-xs text-[#2D2D2D]">
                  Connect an Instagram Creator or Business account via Meta Unified Login.
                </p>
              </div>
            </div>
            <button
              onClick={() => setShowIgModal(true)}
              className="oc-btn oc-btn-primary text-sm"
              data-testid="connect-instagram-btn"
            >
              <Plus size={15} /> Connect Instagram
            </button>
          </div>

          <div className="border-t-2 border-black pt-4">
            {loading ? (
              <div className="space-y-3 animate-fade-in" data-testid="ig-skeleton">
                <div className="flex items-center gap-4 p-3 rounded-xl border-2 border-dashed border-gray-200 bg-[#F9F9F9]">
                  <div className="w-10 h-10 rounded-full bg-gray-200 oc-pulse" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 bg-gray-200 rounded w-1/3 oc-pulse" />
                    <div className="h-3 bg-gray-200 rounded w-1/4 oc-pulse" />
                  </div>
                </div>
              </div>
            ) : igError ? (
              <div className="py-4 text-center border-2 border-black rounded-xl p-4 text-[#FF0000]" data-testid="ig-error">
                <p className="font-display text-sm font-black">{igError}</p>
                <button onClick={() => load(true)} className="oc-btn oc-btn-primary text-xs mt-2">Retry</button>
              </div>
            ) : igAccounts.length === 0 ? (
              <div className="py-4 flex items-center gap-2 text-[#2D2D2D]" data-testid="no-ig-accounts">
                <AlertCircle size={16} />
                <span className="font-mono text-xs tracking-[0.15em]">NO CONNECTED INSTAGRAM ACCOUNTS</span>
              </div>
            ) : (
              <ul className="space-y-3" data-testid="ig-accounts-list">
                {igAccounts.map((acc) => {
                  const cleanHandle = (acc.account_handle || acc.handle || "").replace(/^@+/, "");
                  const displayName =
                    acc.account_name || acc.title || (cleanHandle ? `@${cleanHandle}` : "Instagram Account");
                  const avatarUrl = acc.avatar_url || acc.thumbnail;
                  const profileUrl = acc.url || (cleanHandle ? `https://www.instagram.com/${cleanHandle}/` : null);
                  const followers = acc.account_metadata?.followers_count ?? acc.followers;
                  const needsReauth = Boolean(acc.reauth_required) || acc.token_status !== "active";
                  const showAvatar = avatarUrl && !igAvatarErrors[acc.id];
                  const connectedDate = acc.connected_at || acc.verified_at;

                  return (
                    <li
                      key={acc.id}
                      className="flex items-center gap-4 p-3 rounded-xl border-2 border-black flex-wrap sm:flex-nowrap"
                      data-testid={`ig-account-${acc.id}`}
                    >
                      {showAvatar ? (
                        <img
                          src={avatarUrl}
                          alt=""
                          onError={() => setIgAvatarErrors((prev) => ({ ...prev, [acc.id]: true }))}
                          className="w-10 h-10 rounded-full border-2 border-black object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full border-2 border-black bg-[#E1306C] flex items-center justify-center shrink-0">
                          <Instagram size={16} color="#fff" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-bold truncate">{displayName}</p>
                          {acc.account_type && (
                            <span
                              className="oc-chip"
                              style={{ background: "#000", color: "#fff", fontSize: "0.6rem" }}
                            >
                              {String(acc.account_type).toUpperCase()}
                            </span>
                          )}
                          {needsReauth ? (
                            <span
                              className="oc-chip"
                              style={{
                                background: "#FFF3CD",
                                color: "#92400E",
                                border: "1px solid #D97706",
                                fontSize: "0.6rem",
                              }}
                            >
                              <AlertCircle size={10} /> RECONNECT REQUIRED
                            </span>
                          ) : (
                            <span
                              className="oc-chip"
                              style={{ background: "#2CFF05", color: "#000", fontSize: "0.6rem" }}
                            >
                              <CheckCircle size={10} /> VERIFIED
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-[10px] text-[#2D2D2D] mt-0.5">
                          {cleanHandle ? `@${cleanHandle}` : acc.account_id || ""}
                          {followers !== undefined && followers !== null && (
                            <span className="ml-2">· {Number(followers).toLocaleString()} followers</span>
                          )}
                          {connectedDate && <span className="ml-2">· Connected {fmt_date(connectedDate)}</span>}
                        </p>
                      </div>
                      {needsReauth && (
                        <button
                          onClick={() => setShowIgModal(true)}
                          className="oc-btn oc-btn-primary text-xs py-1.5 px-3 flex items-center gap-1"
                          data-testid={`reconnect-ig-${acc.id}`}
                        >
                          <RefreshCw size={12} /> Reconnect
                        </button>
                      )}
                      {profileUrl && (
                        <a
                          href={profileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono text-[10px] text-[#BF00FF] hover:underline hidden sm:block"
                        >
                          Visit ↗
                        </a>
                      )}
                      <button
                        onClick={() => handleRemoveIg(acc.id)}
                        disabled={removingIgId === acc.id}
                        className="p-2 rounded-lg border-2 border-black hover:bg-red-50 hover:border-red-400 transition-colors"
                        title="Disconnect Instagram account"
                        data-testid={`remove-ig-${acc.id}`}
                      >
                        {removingIgId === acc.id ? (
                          <span className="font-mono text-[10px]">…</span>
                        ) : (
                          <Trash2 size={14} />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* ─── Placeholder cards ─── */}
        <div className="grid md:grid-cols-2 gap-4">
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

      {showIgModal && (
        <ConnectInstagramModal
          onClose={() => setShowIgModal(false)}
        />
      )}
    </div>
  );
}
