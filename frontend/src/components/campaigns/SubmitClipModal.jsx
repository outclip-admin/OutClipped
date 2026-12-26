import React, { useEffect, useState } from "react";
import { getConnectedYouTubeVideos, submitClip } from "@/lib/api";
import { AlertCircle, Youtube, RefreshCw, Check } from "lucide-react";
import { ClipSubmitted, primeSound } from "./ClipSubmittedAnimation";

export const SubmitClipModal = ({ campaign, onClose, onDone }) => {
  const [clipUrl, setClipUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (!submitted) return;
    const timer = setTimeout(() => {
      onDone();
    }, 2200);
    return () => clearTimeout(timer);
  }, [submitted, onDone]);

  // Optional video picker for OAuth-connected YouTube channels
  const [videos, setVideos] = useState([]);
  const [loadingVideos, setLoadingVideos] = useState(false);
  const [pickerAvailable, setPickerAvailable] = useState(false);
  const [pickerHint, setPickerHint] = useState("");

  const loadVideos = async (forceRefresh = false) => {
    setLoadingVideos(true);
    setPickerHint("");
    try {
      const res = await getConnectedYouTubeVideos(null, 25, { forceRefresh });
      setVideos(Array.isArray(res?.videos) ? res.videos : []);
      setPickerAvailable(true);
    } catch (e) {
      setPickerAvailable(false);
      setVideos([]);
      if (e?.response?.status === 401) {
        setPickerHint("Your YouTube OAuth session needs reconnecting in Social Verification to browse videos.");
      }
    } finally {
      setLoadingVideos(false);
    }
  };

  useEffect(() => {
    loadVideos(false);
  }, []);

  const submit = async () => {
    if (!clipUrl.trim()) return;
    primeSound();
    setBusy(true);
    setError("");
    try {
      await submitClip({
        campaign_id: campaign.campaign_id,
        platform: "YOUTUBE_SHORTS",
        clip_url: clipUrl.trim(),
      });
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

  return (
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="submit-modal">
      <div className="oc-card w-full max-w-lg bg-white max-h-[90vh] overflow-y-auto">
        <h2 className="font-display text-2xl font-black mb-1">Submit a YouTube Short</h2>
        <p className="text-sm text-[#2D2D2D] mb-4">
          Select a recent upload from your connected YouTube channel or paste a public YouTube Shorts URL. Views, likes, and comments are fetched automatically from YouTube.
        </p>

        {pickerAvailable && (
          <div className="mb-4" data-testid="yt-video-picker">
            <div className="flex items-center justify-between mb-2">
              <span className="font-mono text-[10px] tracking-[0.2em] uppercase text-[#2D2D2D] flex items-center gap-1.5">
                <Youtube size={13} className="text-red-600" /> Recent Channel Uploads
              </span>
              <button
                type="button"
                onClick={() => loadVideos(true)}
                disabled={loadingVideos}
                className="font-mono text-[10px] text-[#BF00FF] hover:underline flex items-center gap-1"
              >
                <RefreshCw size={10} className={loadingVideos ? "animate-spin" : ""} /> Refresh
              </button>
            </div>
            {loadingVideos ? (
              <p className="font-mono text-xs text-gray-500 py-3">Loading recent YouTube videos…</p>
            ) : videos.length === 0 ? (
              <p className="font-mono text-xs text-gray-500 py-2">No recent public uploads found on your connected channel.</p>
            ) : (
              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {videos.map((v) => {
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

        {pickerHint && (
          <p className="mb-3 font-mono text-[10px] text-amber-800 bg-amber-50 border border-amber-300 rounded-lg p-2">
            {pickerHint}
          </p>
        )}

        <div className="space-y-4 text-sm">
          <label className="block">
            <span className="font-mono text-[10px] tracking-[0.2em]">YOUTUBE SHORTS URL</span>
            <input
              value={clipUrl}
              onChange={(e) => { setClipUrl(e.target.value); if (error) setError(""); }}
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

export default SubmitClipModal;
