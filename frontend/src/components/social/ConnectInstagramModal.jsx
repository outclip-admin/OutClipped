import React, { useState } from "react";
import { Instagram, ShieldCheck, Video, BarChart3, AlertCircle, Info, ExternalLink } from "lucide-react";
import { startInstagramOAuth } from "@/lib/api";

export const ConnectInstagramModal = ({ onClose, returnPath = "/app/social-verification" }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const handleContinue = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await startInstagramOAuth(returnPath);
      const authUrl = res?.authorization_url;
      if (!authUrl) {
        setError("Could not start Instagram authorization. Please try again.");
        setBusy(false);
        return;
      }
      window.location.assign(authUrl);
    } catch (e) {
      const detail = e?.response?.data?.detail;
      setError(
        typeof detail === "string"
          ? detail
          : "Failed to initialize Instagram Login session. Please try again."
      );
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4"
      data-testid="connect-instagram-modal"
    >
      <div className="bg-white w-full max-w-md rounded-2xl border-2 border-black overflow-hidden">
        <div className="px-6 py-4 border-b-2 border-black flex items-center justify-between bg-[#F8F8F8]">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg flex items-center justify-center border-2 border-black bg-[#E1306C]">
              <Instagram size={14} color="#fff" strokeWidth={2.4} />
            </div>
            <span className="font-mono text-[10px] tracking-[0.2em] font-bold text-[#2D2D2D]">
              META UNIFIED LOGIN
            </span>
          </div>
          <span
            className="oc-chip"
            style={{ background: "#2CFF05", color: "#000", fontSize: "0.6rem" }}
          >
            READ-ONLY
          </span>
        </div>

        <div className="p-6 space-y-4">
          <div>
            <h2 className="font-display text-2xl font-black leading-tight">
              Connect Instagram Account
            </h2>
            <p className="text-sm text-[#2D2D2D] mt-1.5">
              Sign in with Instagram or Facebook via Meta&apos;s Unified Login and select your
              professional account to verify ownership and pick your Reels. No Facebook Page required.
            </p>
          </div>

          <div className="p-3.5 rounded-xl border-2 border-black bg-[#FFF8E5] text-xs space-y-1.5">
            <div className="flex items-center gap-1.5 font-bold text-black">
              <Info size={14} className="shrink-0" />
              <span>Instagram Creator or Business account required</span>
            </div>
            <p className="text-[#2D2D2D] leading-relaxed">
              Personal accounts aren&apos;t supported by Meta&apos;s API. To switch for free:{" "}
              <span className="font-semibold">
                Instagram Settings &rarr; Account type and tools &rarr; Switch to professional
                account
              </span>
              .
            </p>
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="flex items-start gap-3 p-3 rounded-xl border-2 border-black/15 bg-[#FAFAFA]">
              <ShieldCheck size={18} className="text-[#16A34A] shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-xs uppercase tracking-wide font-mono">
                  instagram_basic
                </p>
                <p className="text-xs text-[#2D2D2D] mt-0.5">
                  Verifies ownership of the Instagram professional account you select and loads your
                  recent Reels without editing your bio.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 rounded-xl border-2 border-black/15 bg-[#FAFAFA]">
              <Video size={18} className="text-[#E1306C] shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-xs">Recent Reels Picker</p>
                <p className="text-xs text-[#2D2D2D] mt-0.5">
                  Lets you pick your recent public Reels when submitting clips to eligible
                  campaigns.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 rounded-xl border-2 border-black/15 bg-[#FAFAFA]">
              <BarChart3 size={18} className="text-[#BF00FF] shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-xs uppercase tracking-wide font-mono">
                  instagram_manage_insights
                </p>
                <p className="text-xs text-[#2D2D2D] mt-0.5">
                  Reads Reel views, reach, likes, comments, shares, and saves for OCV scoring.
                  OutClipped never posts, messages, modifies content, or sees your password.
                </p>
              </div>
            </div>
          </div>

          {error && (
            <div
              className="p-3 rounded-lg bg-red-50 border-2 border-red-500 text-red-700 font-mono text-xs flex items-start gap-2"
              data-testid="connect-instagram-error"
            >
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="pt-2 flex gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="oc-btn oc-btn-ghost flex-1"
              data-testid="cancel-connect-instagram"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleContinue}
              disabled={busy}
              className="oc-btn oc-btn-primary flex-1 flex items-center justify-center gap-1.5"
              data-testid="continue-instagram-oauth-btn"
            >
              {busy ? "Redirecting…" : (
                <>
                  Continue to Instagram <ExternalLink size={14} />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ConnectInstagramModal;
