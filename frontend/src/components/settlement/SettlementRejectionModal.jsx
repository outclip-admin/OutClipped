import React from "react";

export const REJECTION_REASONS = [
  "Duplicate Upload",
  "Artificial Views",
  "Wrong Campaign",
  "Spam",
  "Copyright",
  "Other"
];

export const SettlementRejectionModal = ({
  rejectingEditorId,
  rejectingClipId,
  selectedReason,
  setSelectedReason,
  customReason,
  setCustomReason,
  busy,
  closeRejectModal,
  handleRejectConfirm,
}) => {
  if (!rejectingEditorId && !rejectingClipId) return null;

  return (
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="rejection-modal">
      <div className="bg-white text-black w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border-4 border-black p-6 relative shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
        <h2 className="font-display text-2xl font-black mb-1">
          {rejectingClipId ? "Reject Submitted Clip" : "Reject Editor Contribution"}
        </h2>
        <p className="text-xs text-gray-500 mb-4">
          {rejectingClipId
            ? "Select a reason to reject this clip and exclude its OCV from settlement."
            : "Select a reason to record this rejection and block editor payout."}
        </p>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-mono font-bold text-gray-700 uppercase mb-1">REJECTION REASON</label>
            <select
              value={selectedReason}
              onChange={(e) => setSelectedReason(e.target.value)}
              className="w-full p-2.5 rounded-lg border-2 border-black font-mono text-sm focus:outline-none"
              data-testid="rejection-reason-select"
            >
              <option value="">-- Choose Reason --</option>
              {REJECTION_REASONS.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>

          {selectedReason === "Other" && (
            <div>
              <label className="block text-xs font-mono font-bold text-gray-700 uppercase mb-1">CUSTOM REASON DESCRIPTION</label>
              <textarea
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="Type rejection description..."
                rows={3}
                className="w-full p-2.5 rounded-lg border-2 border-black font-mono text-sm focus:outline-none resize-none"
                data-testid="custom-reason-input"
              />
            </div>
          )}

          <div className="flex gap-3 justify-end pt-2">
            <button
              onClick={closeRejectModal}
              disabled={busy}
              className="oc-btn oc-btn-ghost flex-1 text-black font-bold border-2 border-black"
              data-testid="cancel-reject-btn"
            >
              Cancel
            </button>
            <button
              onClick={handleRejectConfirm}
              disabled={busy || !selectedReason}
              className="oc-btn oc-btn-primary flex-1 font-bold text-black border-2 border-black bg-red-500 hover:bg-red-600 disabled:bg-zinc-300 disabled:text-zinc-500 disabled:cursor-not-allowed"
              data-testid="confirm-reject-btn"
            >
              {busy ? "Rejecting..." : "Confirm Reject"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SettlementRejectionModal;
