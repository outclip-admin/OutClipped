import React, { useState } from "react";
import { Youtube, Instagram, AlertCircle } from "lucide-react";

const normalizeAllowed = (allowedPlatforms) =>
  Array.isArray(allowedPlatforms) && allowedPlatforms.length > 0
    ? allowedPlatforms
    : ["YOUTUBE_SHORTS"];

/* ─── Verify Prompt Modal (shown when editor has no eligible connected accounts) ─── */
export const VerifyPromptModal = ({ onClose, onGoVerify, allowedPlatforms = ["YOUTUBE_SHORTS"] }) => {
  const allowed = normalizeAllowed(allowedPlatforms);
  const allowsYt = allowed.includes("YOUTUBE_SHORTS");
  const allowsIg = allowed.includes("INSTAGRAM_REELS");

  const copy =
    allowsYt && allowsIg
      ? "Please connect a verified YouTube channel or Instagram Creator/Business account before participating in this campaign."
      : allowsIg
        ? "Please connect an Instagram Creator or Business account before participating in this campaign."
        : "Please verify a YouTube account before participating in this campaign.";

  return (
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
            {copy} Go to Social Verification to connect your account.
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
};

export const JoinModal = ({
  channels = [],
  allowedPlatforms = ["YOUTUBE_SHORTS"],
  busy,
  error,
  onClose,
  onJoin,
  onManageChannels,
}) => {
  const allowed = normalizeAllowed(allowedPlatforms);
  const allowsYt = allowed.includes("YOUTUBE_SHORTS");
  const allowsIg = allowed.includes("INSTAGRAM_REELS");

  const normalized = channels.map((ch) => {
    const platform = ch.platform === "INSTAGRAM_REELS" || ch.platform === "instagram"
      ? "INSTAGRAM_REELS"
      : "YOUTUBE_SHORTS";
    const value = ch.value || ch.channel_id || ch.account_id || ch.handle || "";
    const key = ch.key || `${platform}:${value}`;
    return { ...ch, platform, value, key };
  });

  const [selectedKey, setSelectedKey] = useState(() => normalized[0]?.key || "");
  const selectedItem = normalized.find((item) => item.key === selectedKey) || normalized[0] || null;

  const heading =
    allowsYt && allowsIg
      ? "Choose your social account"
      : allowsIg
        ? "Choose your Instagram account"
        : "Choose your YouTube channel";

  const subtitle =
    allowsYt && allowsIg
      ? "Pick which connected YouTube channel or Instagram account you will use for this campaign."
      : allowsIg
        ? "Pick which connected Instagram account you will use to submit Reels for this campaign."
        : "Pick which verified YouTube channel you will use to upload Shorts for this campaign.";

  return (
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="join-modal">
      <div className="bg-white w-full max-w-md rounded-2xl border-2 border-black overflow-hidden">
        <div className="px-6 py-4 border-b-2 border-black flex items-center gap-2.5 bg-[#F8F8F8]">
          {allowsYt && <Youtube size={20} className="text-red-600 shrink-0" />}
          {allowsIg && <Instagram size={18} className="text-[#E1306C] shrink-0" />}
          <span className="font-mono text-xs tracking-[0.15em] text-[#2D2D2D] uppercase font-bold">
            Select Verified Account
          </span>
        </div>

        <div className="p-6">
          <h2 className="font-display text-2xl font-black">{heading}</h2>
          <p className="text-sm text-[#2D2D2D] mt-2">{subtitle}</p>

          <div className="mt-5 space-y-2.5 max-h-64 overflow-y-auto" data-testid="verified-channel-picker">
            {normalized.map((ch) => {
              const isIg = ch.platform === "INSTAGRAM_REELS";
              const cleanHandle = (ch.handle || "").replace(/^@+/, "");
              const isSelected = selectedItem?.key === ch.key;
              return (
                <label
                  key={ch.key}
                  className={`flex items-center gap-3 p-3 rounded-xl border-2 cursor-pointer transition-all ${
                    isSelected ? "border-black bg-[#2CFF05]/15" : "border-gray-200 hover:border-black"
                  }`}
                  data-testid={`channel-option-${ch.channel_id || ch.account_id || cleanHandle}`}
                >
                  <input
                    type="radio"
                    name="verified_social_account"
                    value={ch.key}
                    checked={isSelected}
                    onChange={() => setSelectedKey(ch.key)}
                    className="accent-black w-4 h-4 shrink-0"
                  />
                  {ch.thumbnail ? (
                    <img src={ch.thumbnail} alt="" className="w-9 h-9 rounded-full border border-black object-cover shrink-0" />
                  ) : (
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center font-mono text-xs font-bold shrink-0 ${
                        isIg ? "bg-[#E1306C] text-white" : "bg-black text-[#2CFF05]"
                      }`}
                    >
                      {isIg ? "IG" : "YT"}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm truncate">
                      {ch.title || (cleanHandle ? `@${cleanHandle}` : ch.value)}
                    </p>
                    <p className="font-mono text-[11px] text-[#2D2D2D] truncate">
                      {cleanHandle ? `@${cleanHandle}` : ch.value}
                    </p>
                  </div>
                  <span
                    className="px-2 py-0.5 text-[10px] font-mono font-bold rounded shrink-0"
                    style={
                      isIg
                        ? { background: "#E1306C", color: "#fff" }
                        : { background: "#000", color: "#2CFF05" }
                    }
                  >
                    {isIg ? "IG" : "YT"}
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
              + Connect another account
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
              onClick={() => selectedItem && onJoin(selectedItem.value, selectedItem)}
              disabled={busy || !selectedItem}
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
