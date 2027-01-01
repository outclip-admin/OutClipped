import React from "react";

export const REJECTION_REASONS = [
  "Duplicate Upload",
  "Artificial Views",
  "Wrong Campaign",
  "Spam",
  "Copyright",
  "Other",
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
    <div
      className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      data-testid="rejection-modal"
    >
      <div
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-[24px] p-6 relative"
        style={{
          background: "var(--card, #252525)",
          color: "var(--text, #f5f5f5)",
          border: "1px solid var(--border, #424242)",
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.55)",
        }}
      >
        <h2 className="text-[20px] font-bold mb-1 cp-heading">
          {rejectingClipId ? "Reject Submitted Clip" : "Reject Editor Contribution"}
        </h2>
        <p className="text-[13px] text-[var(--muted)] mb-5">
          {rejectingClipId
            ? "Select a reason to reject this clip and exclude its OCV from settlement."
            : "Select a reason to record this rejection and block editor payout."}
        </p>

        <div className="space-y-4">
          <div>
            <label className="block text-[12px] font-medium text-[var(--muted)] mb-1.5">
              Rejection reason
            </label>
            <select
              value={selectedReason}
              onChange={(e) => setSelectedReason(e.target.value)}
              className="cp-input cursor-pointer"
              data-testid="rejection-reason-select"
            >
              <option value="">-- Choose Reason --</option>
              {REJECTION_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          {selectedReason === "Other" && (
            <div>
              <label className="block text-[12px] font-medium text-[var(--muted)] mb-1.5">
                Custom reason description
              </label>
              <textarea
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="Type rejection description..."
                rows={3}
                className="cp-input resize-none"
                data-testid="custom-reason-input"
              />
            </div>
          )}

          <div className="flex gap-2.5 justify-end pt-2">
            <button
              type="button"
              onClick={closeRejectModal}
              disabled={busy}
              className="cp-btn-ghost flex-1"
              data-testid="cancel-reject-btn"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleRejectConfirm}
              disabled={busy || !selectedReason}
              className="h-10 px-4 rounded-[12px] flex-1 font-medium text-[14px] bg-red-500 text-white hover:bg-red-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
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
