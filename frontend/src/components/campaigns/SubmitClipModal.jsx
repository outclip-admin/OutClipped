import React, { useEffect, useState } from "react";
import { submitClip } from "@/lib/api";
import { AlertCircle } from "lucide-react";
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
      <div className="oc-card w-full max-w-md bg-white max-h-[90vh] overflow-y-auto">
        <h2 className="font-display text-2xl font-black mb-1">Submit a YouTube Short</h2>
        <p className="text-sm text-[#2D2D2D] mb-4">Only public YouTube Shorts links from your verified channel are supported. Views, likes, and comments are fetched automatically from YouTube.</p>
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
