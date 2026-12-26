import React, { useEffect, useState } from "react";
import {
  submitClip,
  getConnectedYouTubeVideos,
  getConnectedInstagramReels,
} from "@/lib/api";
import {
  AlertCircle,
  Youtube,
  Instagram,
  Film,
  Heart,
  MessageCircle,
  RefreshCw,
  Check,
} from "lucide-react";
import { ClipSubmitted, primeSound } from "./ClipSubmittedAnimation";

export const SubmitClipModal = ({ campaign, onClose, onDone }) => {
  const allowedPlatforms =
    Array.isArray(campaign?.allowed_platforms) && campaign.allowed_platforms.length > 0
      ? campaign.allowed_platforms
      : ["YOUTUBE_SHORTS"];
  const allowsYt = allowedPlatforms.includes("YOUTUBE_SHORTS");
  const allowsIg = allowedPlatforms.includes("INSTAGRAM_REELS");

  const [platform, setPlatform] = useState(() =>
    allowsYt ? "YOUTUBE_SHORTS" : allowedPlatforms[0]
  );
  const [clipUrl, setClipUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  // YouTube OAuth video picker
  const [ytVideos, setYtVideos] = useState([]);
  const [loadingYtVideos, setLoadingYtVideos] = useState(false);
  const [ytPickerAvailable, setYtPickerAvailable] = useState(false);
  const [ytPickerHint, setYtPickerHint] = useState("");

  // Instagram Unified Login paginated Reels picker
  const [selectedMediaId, setSelectedMediaId] = useState("");
  const [selectedPermalink, setSelectedPermalink] = useState("");
  const [reels, setReels] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [reelsLoading, setReelsLoading] = useState(false);
  const [loadingMoreReels, setLoadingMoreReels] = useState(false);
  const [reelsError, setReelsError] = useState("");
  const [thumbErrors, setThumbErrors] = useState({});

  useEffect(() => {
    if (!submitted) return;
    const timer = setTimeout(() => {
      onDone();
    }, 2200);
    return () => clearTimeout(timer);
  }, [submitted, onDone]);

  const loadYtVideos = async (forceRefresh = false) => {
    setLoadingYtVideos(true);
    setYtPickerHint("");
    try {
      const res = await getConnectedYouTubeVideos(null, 25, { forceRefresh });
      setYtVideos(Array.isArray(res?.videos) ? res.videos : []);
      setYtPickerAvailable(true);
    } catch (e) {
      setYtPickerAvailable(false);
      setYtVideos([]);
      if (e?.response?.status === 401) {
        setYtPickerHint("Your YouTube OAuth session needs reconnecting in Social Verification to browse videos.");
      }
    } finally {
      setLoadingYtVideos(false);
    }
  };

  const loadReels = async (forceRefresh = false, afterCursor = null) => {
    const isLoadMore = Boolean(afterCursor);
    if (isLoadMore) {
      setLoadingMoreReels(true);
    } else {
      setReelsLoading(true);
      setReelsError("");
    }
    try {
      const res = await getConnectedInstagramReels(null, 25, {
        forceRefresh,
        after: afterCursor,
      });
      const list = Array.isArray(res?.reels)
        ? res.reels
        : Array.isArray(res?.items)
          ? res.items
          : [];
      setReels((prev) => {
        if (!isLoadMore) return list;
        const seen = new Set(prev.map((r) => r.media_id || r.id));
        return [...prev, ...list.filter((r) => !seen.has(r.media_id || r.id))];
      });
      setNextCursor(res?.next_cursor || null);
    } catch (e) {
      const detail = e?.response?.data?.detail;
      setReelsError(
        typeof detail === "string"
          ? detail
          : "Could not load recent Reels. You can still paste an Instagram Reel URL below."
      );
      if (!isLoadMore) {
        setReels([]);
        setNextCursor(null);
      }
    } finally {
      if (isLoadMore) {
        setLoadingMoreReels(false);
      } else {
        setReelsLoading(false);
      }
    }
  };

  useEffect(() => {
    if (platform === "YOUTUBE_SHORTS" && allowsYt) {
      loadYtVideos(false);
    } else if (platform === "INSTAGRAM_REELS" && allowsIg) {
      loadReels(false);
    }
  }, [platform, allowsYt, allowsIg]);

  const switchPlatform = (nextPlatform) => {
    if (nextPlatform === platform) return;
    setPlatform(nextPlatform);
    setClipUrl("");
    setSelectedMediaId("");
    setSelectedPermalink("");
    setError("");
  };

  const handleSelectReel = (reel) => {
    setSelectedMediaId(reel.media_id || reel.id || "");
    const link = reel.permalink || "";
    setSelectedPermalink(link);
    setClipUrl(link);
    if (error) setError("");
  };

  const handleUrlChange = (val) => {
    setClipUrl(val);
    if (selectedPermalink && val.trim() !== selectedPermalink.trim()) {
      setSelectedMediaId("");
      setSelectedPermalink("");
    }
    if (error) setError("");
  };

  const submit = async () => {
    if (!clipUrl.trim()) return;
    primeSound();
    setBusy(true);
    setError("");
    try {
      const payload = {
        campaign_id: campaign.campaign_id,
        platform,
        clip_url: clipUrl.trim(),
      };
      if (platform === "INSTAGRAM_REELS" && selectedMediaId) {
        payload.media_id = selectedMediaId;
      }
      await submitClip(payload);
      setSubmitted(true);
    } catch (e) {
      let errMsg = "Failed to submit clip.";
      const detail = e.response?.data?.detail;
      if (typeof detail === "string") {
        errMsg = detail;
      } else if (Array.isArray(detail)) {
        errMsg = detail.map((d) => d.msg || d.message).join(", ");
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

  if (submitted) {
    return (
      <div className="fixed inset-0 bg-black/85 z-50 flex items-center justify-center p-4" data-testid="submit-modal">
        <div className="w-full max-w-sm rounded-2xl bg-[#0B0B0C] border border-[#2C2C2C] shadow-2xl flex flex-col items-center pb-6">
          <ClipSubmitted sound />
          <button
            type="button"
            onClick={onDone}
            className="px-5 py-2 rounded-full border border-[#4A453D] text-[#F4EFE4] text-xs font-medium hover:bg-white/5 transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    );
  }

  const isIg = platform === "INSTAGRAM_REELS";

  return (
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="submit-modal">
      <div className="oc-card w-full max-w-lg bg-white max-h-[90vh] overflow-y-auto">
        <h2 className="font-display text-2xl font-black mb-1">
          {isIg ? "Submit an Instagram Reel" : "Submit a YouTube Short"}
        </h2>
        <p className="text-sm text-[#2D2D2D] mb-4">
          {isIg
            ? "Pick a recent Reel or paste a public Instagram Reel URL from your connected account. Metrics are fetched automatically from Instagram."
            : "Select a recent upload from your connected YouTube channel or paste a public YouTube Shorts URL. Views, likes, and comments are fetched automatically from YouTube."}
        </p>

        {allowsYt && allowsIg && (
          <div className="grid grid-cols-2 gap-2 mb-4" data-testid="submit-platform-tabs">
            <button
              type="button"
              onClick={() => switchPlatform("YOUTUBE_SHORTS")}
              className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border-2 border-black font-mono text-xs font-bold transition-all ${
                platform === "YOUTUBE_SHORTS" ? "bg-[#FF0000] text-white" : "bg-white text-black hover:bg-[#F8F8F8]"
              }`}
              data-testid="submit-platform-YOUTUBE_SHORTS"
            >
              <Youtube size={14} /> YouTube Shorts
            </button>
            <button
              type="button"
              onClick={() => switchPlatform("INSTAGRAM_REELS")}
              className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border-2 border-black font-mono text-xs font-bold transition-all ${
                platform === "INSTAGRAM_REELS" ? "bg-[#E1306C] text-white" : "bg-white text-black hover:bg-[#F8F8F8]"
              }`}
              data-testid="submit-platform-INSTAGRAM_REELS"
            >
              <Instagram size={14} /> Instagram Reels
            </button>
          </div>
        )}

        {!isIg && ytPickerAvailable && (
          <div className="mb-4" data-testid="yt-video-picker">
            <div className="flex items-center justify-between mb-2">
              <span className="font-mono text-[10px] tracking-[0.2em] uppercase text-[#2D2D2D] flex items-center gap-1.5">
                <Youtube size={13} className="text-red-600" /> Recent Channel Uploads
              </span>
              <button
                type="button"
                onClick={() => loadYtVideos(true)}
                disabled={loadingYtVideos}
                className="font-mono text-[10px] text-[#BF00FF] hover:underline flex items-center gap-1"
              >
                <RefreshCw size={10} className={loadingYtVideos ? "animate-spin" : ""} /> Refresh
              </button>
            </div>
            {loadingYtVideos ? (
              <p className="font-mono text-xs text-gray-500 py-3">Loading recent YouTube videos…</p>
            ) : ytVideos.length === 0 ? (
              <p className="font-mono text-xs text-gray-500 py-2">No recent public uploads found on your connected channel.</p>
            ) : (
              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {ytVideos.map((v) => {
                  const selected = clipUrl.trim() === v.url;
                  return (
                    <button
                      type="button"
                      key={v.video_id}
                      onClick={() => { setClipUrl(v.url); if (error) setError(""); }}
                      className={`w-full text-left flex items-center gap-3 p-2 rounded-xl border-2 transition-colors ${
                        selected ? "border-black bg-[#2CFF05]/15" : "border-black/15 hover:border-black"
                      }`}
                      data-testid={`pick-yt-video-${v.video_id}`}
                    >
                      {v.thumbnail_url ? (
                        <img src={v.thumbnail_url} alt="" className="w-16 h-10 object-cover rounded border border-black shrink-0" />
                      ) : (
                        <div className="w-16 h-10 rounded border border-black bg-gray-100 flex items-center justify-center shrink-0">
                          <Youtube size={16} className="text-red-600" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-xs truncate text-black">{v.title}</p>
                        <div className="flex items-center gap-2 mt-0.5 font-mono text-[10px] text-[#2D2D2D]">
                          {v.duration_label && <span>{v.duration_label}</span>}
                          <span>· {Number(v.views || 0).toLocaleString()} views</span>
                          <span
                            className={`px-1.5 py-0.2 rounded font-bold ${
                              v.is_short_candidate
                                ? "bg-black text-[#2CFF05]"
                                : "bg-gray-200 text-gray-700"
                            }`}
                          >
                            {v.is_short_candidate ? "SHORT" : "VIDEO"}
                          </span>
                        </div>
                      </div>
                      {selected && <Check size={16} className="text-black shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {!isIg && ytPickerHint && (
          <p className="mb-3 font-mono text-[10px] text-amber-800 bg-amber-50 border border-amber-300 rounded-lg p-2">
            {ytPickerHint}
          </p>
        )}

        {isIg && (
          <div className="space-y-2 mb-4" data-testid="instagram-reels-picker">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] tracking-[0.2em]">SELECT FROM RECENT REELS</span>
              <button
                type="button"
                onClick={() => loadReels(true)}
                disabled={reelsLoading}
                className="font-mono text-[10px] text-[#BF00FF] hover:underline flex items-center gap-1"
              >
                <RefreshCw size={10} className={reelsLoading ? "animate-spin" : ""} /> Refresh
              </button>
            </div>
            {reelsLoading ? (
              <div className="p-4 border-2 border-dashed border-gray-300 rounded-lg text-center font-mono text-xs text-[#2D2D2D]">
                Loading recent Reels…
              </div>
            ) : reelsError ? (
              <div className="p-3 rounded-lg bg-[#FFF8E5] border-2 border-[#D97706] text-[#92400E] font-mono text-[11px]">
                {reelsError}
              </div>
            ) : reels.length === 0 ? (
              <div className="p-3 rounded-lg border-2 border-dashed border-gray-300 text-center font-mono text-[11px] text-[#2D2D2D]">
                No recent Reels found on your connected Instagram account.
              </div>
            ) : (
              <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                {reels.map((reel) => {
                  const id = reel.media_id || reel.id;
                  const active = selectedMediaId && selectedMediaId === id;
                  const title =
                    reel.title || (reel.caption || "").split("\n")[0] || reel.shortcode || "Instagram Reel";
                  const showThumb = reel.thumbnail_url && !thumbErrors[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSelectReel(reel)}
                      className={`w-full text-left flex items-center gap-3 p-2 rounded-lg border-2 transition-all ${
                        active ? "border-black bg-[#2CFF05]/20" : "border-gray-200 hover:border-black"
                      }`}
                      data-testid={`reel-option-${id}`}
                    >
                      {showThumb ? (
                        <img
                          src={reel.thumbnail_url}
                          alt=""
                          onError={() => setThumbErrors((prev) => ({ ...prev, [id]: true }))}
                          className="w-11 h-14 object-cover rounded border border-black shrink-0 bg-black"
                        />
                      ) : (
                        <div className="w-11 h-14 rounded border border-black bg-[#E1306C]/15 flex items-center justify-center shrink-0">
                          <Film size={16} className="text-[#E1306C]" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-xs truncate">{title}</p>
                        <div className="flex items-center gap-3 mt-1 font-mono text-[10px] text-[#2D2D2D]">
                          <span className="flex items-center gap-1">
                            <Heart size={10} /> {Number(reel.likes ?? reel.like_count ?? 0).toLocaleString()}
                          </span>
                          <span className="flex items-center gap-1">
                            <MessageCircle size={10} /> {Number(reel.comments ?? reel.comments_count ?? 0).toLocaleString()}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
                {nextCursor && (
                  <button
                    type="button"
                    onClick={() => loadReels(true, nextCursor)}
                    disabled={loadingMoreReels}
                    className="w-full py-2 px-3 rounded-lg border-2 border-black font-mono text-[11px] font-bold hover:bg-[#F8F8F8] transition-all"
                    data-testid="load-more-reels-btn"
                  >
                    {loadingMoreReels ? "Loading more…" : "Load more Reels"}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div className="space-y-4 text-sm">
          <label className="block">
            <span className="font-mono text-[10px] tracking-[0.2em]">
              {isIg ? "INSTAGRAM REEL URL" : "YOUTUBE SHORTS URL"}
            </span>
            <input
              value={clipUrl}
              onChange={(e) => handleUrlChange(e.target.value)}
              placeholder={isIg ? "https://www.instagram.com/reel/..." : "https://youtube.com/shorts/..."}
              className="w-full mt-1 p-3 border-2 border-black rounded-lg font-mono text-sm"
              data-testid="clip-url"
              autoFocus={!isIg}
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

export default SubmitClipModal;
