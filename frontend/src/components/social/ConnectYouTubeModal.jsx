import React, { useState } from "react";
import { Youtube, ShieldCheck, BarChart3, Video, AlertCircle, KeyRound } from "lucide-react";
import { startYouTubeOAuth } from "@/lib/api";

export const ConnectYouTubeModal = ({
  onClose,
  onUseManualFallback,
  returnPath = "/app/social-verification",
  isUpgrade = false,
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const handleContinueWithGoogle = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await startYouTubeOAuth(returnPath);
      if (!res?.authorization_url) {
        throw new Error("Server did not return a Google authorization URL.");
      }
      window.location.assign(res.authorization_url);
    } catch (e) {
      const detail = e?.response?.data?.detail || e?.message || "Could not start Google OAuth connection.";
      setError(typeof detail === "string" ? detail : "Could not start Google OAuth connection.");
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4"
      data-testid="connect-youtube-oauth-modal"
    >
      <div className="bg-white w-full max-w-md rounded-2xl border-2 border-black overflow-hidden">
        <div className="px-6 py-4 border-b-2 border-black flex items-center justify-between bg-[#F8F8F8]">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-[#FF0000] border border-black flex items-center justify-center">
              <Youtube size={15} color="#fff" />
            </div>
            <span className="font-mono text-xs font-bold tracking-[0.12em] uppercase text-black">
              Google OAuth 2.0
            </span>
          </div>
          <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#2CFF05] border border-black font-bold">
            READ-ONLY
          </span>
        </div>

        <div className="p-6">
          <h2 className="font-display text-2xl font-black">
            {isUpgrade ? "Upgrade YouTube to OAuth" : "Connect YouTube Account"}
          </h2>
          <p className="text-sm text-[#2D2D2D] mt-2">
            Authorize OutClipped through Google&apos;s official sign-in page to verify channel ownership instantly.
          </p>

          <ul className="mt-5 space-y-3 text-xs text-[#2D2D2D]">
            <li className="flex items-start gap-2.5 p-2.5 rounded-lg border border-black/15 bg-[#FAFAFA]">
              <ShieldCheck size={16} className="text-emerald-600 shrink-0 mt-0.5" />
              <span>
                <strong className="text-black">Instant channel ownership:</strong> Verifies your YouTube channel directly via Google without editing your channel bio.
              </span>
            </li>
            <li className="flex items-start gap-2.5 p-2.5 rounded-lg border border-black/15 bg-[#FAFAFA]">
              <Video size={16} className="text-[#BF00FF] shrink-0 mt-0.5" />
              <span>
                <strong className="text-black">Direct video picker:</strong> Browse and select your recent public uploads when submitting clips to campaigns.
              </span>
            </li>
            <li className="flex items-start gap-2.5 p-2.5 rounded-lg border border-black/15 bg-[#FAFAFA]">
              <BarChart3 size={16} className="text-blue-600 shrink-0 mt-0.5" />
              <span>
                <strong className="text-black">Optional performance analytics:</strong> Enables read-only YouTube Analytics insights. OutClipped never posts, edits, or deletes videos and never sees your password.
              </span>
            </li>
          </ul>

          {error && (
            <div
              className="mt-4 p-3 rounded-lg bg-red-50 border-2 border-red-500 text-red-700 font-mono text-xs flex items-start gap-2"
              data-testid="yt-oauth-error"
            >
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="mt-6 flex gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="oc-btn oc-btn-ghost flex-1"
              data-testid="yt-oauth-cancel"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleContinueWithGoogle}
              disabled={busy}
              className="oc-btn oc-btn-primary flex-1"
              data-testid="continue-google-oauth-btn"
            >
              {busy ? "Redirecting…" : "Continue with Google"}
            </button>
          </div>

          {onUseManualFallback && (
            <div className="mt-4 pt-3 border-t border-black/10 text-center">
              <button
                type="button"
                onClick={onUseManualFallback}
                disabled={busy}
                className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#2D2D2D] hover:text-black underline"
                data-testid="use-manual-bio-fallback-btn"
              >
                <KeyRound size={12} /> Use manual bio-code verification instead
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ConnectYouTubeModal;
