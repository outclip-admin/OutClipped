import React, { useState } from "react";
import { Youtube, AlertCircle } from "lucide-react";

/* ─── Verify Prompt Modal (shown when editor has no verified YouTube channels) ─── */
export const VerifyPromptModal = ({ onClose, onGoVerify }) => (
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

export const JoinModal = ({ channels = [], busy, error, onClose, onJoin, onManageChannels }) => {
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
