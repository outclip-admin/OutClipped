import React from "react";
import { X, Check, Clock, Ban } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtDate = (iso) => {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

export const AdminCampaignReviewModal = ({
  selectedCampaign,
  setSelectedCampaign,
  handleCampaignApproval,
  handleFundingDecision,
}) => {
  if (!selectedCampaign) return null;
  const utr = selectedCampaign.payment_utr || selectedCampaign.funding_reference;
  const isUnfunded = selectedCampaign.status === "AWAITING_FUNDING" && !selectedCampaign.escrow_funded;

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
      <div className="bg-white border-2 border-black rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 shadow-[8px_8px_0_0_#000] relative animate-in fade-in zoom-in duration-200">
        <button
          onClick={() => setSelectedCampaign(null)}
          className="absolute top-4 right-4 p-1 hover:bg-gray-100 rounded-full border border-black"
        >
          <X size={16} />
        </button>

        <span className="font-mono text-[9px] text-[#BF00FF] tracking-wider block uppercase mb-1">
          Campaign review
        </span>
        <h3 className="font-display text-xl font-black mb-4 leading-tight break-words [overflow-wrap:anywhere]">{selectedCampaign.title}</h3>

        <div className="space-y-4 text-sm mb-6">
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
              <span className="font-mono text-[9px] text-gray-400 block uppercase">CAMPAIGN BUDGET</span>
              <span className="font-display font-bold text-lg">₹ {fmt(selectedCampaign.bounty_pool)}</span>
            </div>
            <div className="bg-gray-50 p-3 rounded-lg border border-gray-100">
              <span className="font-mono text-[9px] text-gray-400 block uppercase">STATUS</span>
              <span className="font-bold text-sm text-[#BF00FF] block mt-1 uppercase font-mono">
                {selectedCampaign.status}
              </span>
            </div>
          </div>

          {utr && (
            <div className="bg-gray-50 p-3 rounded-lg border border-gray-200 font-mono text-xs">
              <span className="text-[9px] text-gray-400 block uppercase">DIRECT UPI UTR</span>
              <span className="font-bold select-all text-black">{utr}</span>
              {selectedCampaign.funding_submitted_at && (
                <span className="block text-[10px] text-gray-500 mt-0.5">Submitted: {fmtDate(selectedCampaign.funding_submitted_at)}</span>
              )}
            </div>
          )}

          <div>
            <span className="font-mono text-[9px] text-gray-400 block uppercase">CREATOR INFORMATION</span>
            <p className="font-bold">{selectedCampaign.creator_name || "Unknown Creator"}</p>
            <p className="text-xs text-gray-500 font-mono">ID: {selectedCampaign.creator_id}</p>
          </div>

          <div>
            <span className="font-mono text-[9px] text-gray-400 block uppercase">STATUS HISTORY</span>
            <ul className="mt-2 space-y-1.5 font-mono text-xs text-[#2D2D2D]">
              <li className="flex items-center gap-2">
                <Check size={12} className="text-green-500" />
                <span>Created: {fmtDate(selectedCampaign.created_at)}</span>
              </li>
              {["PENDING_APPROVAL", "AWAITING_FUNDING"].includes(selectedCampaign.status) && (
                <li className="flex items-center gap-2">
                  <Clock size={12} className="text-amber-500" />
                  <span>{isUnfunded ? "Awaiting Direct UPI UTR verification" : "Funding verified · Ready for campaign approval"}</span>
                </li>
              )}
            </ul>
          </div>
        </div>

        <div className="flex gap-3 justify-end">
          <button
            onClick={() => setSelectedCampaign(null)}
            className="p-2 px-4 bg-white border border-black rounded-lg text-xs font-bold hover:bg-gray-50"
          >
            Close
          </button>
          {isUnfunded && handleFundingDecision ? (
            <>
              <button
                onClick={() => {
                  handleFundingDecision(selectedCampaign.campaign_id, "APPROVE");
                  setSelectedCampaign(null);
                }}
                className="p-2 px-4 bg-[#2CFF05] text-black border border-black rounded-lg text-xs font-bold hover:brightness-105"
              >
                Confirm Funding
              </button>
              <button
                onClick={() => {
                  handleFundingDecision(selectedCampaign.campaign_id, "REJECT");
                  setSelectedCampaign(null);
                }}
                className="p-2 px-4 bg-red-600 text-white rounded-lg text-xs font-bold hover:bg-red-700"
              >
                Reject Funding
              </button>
            </>
          ) : ["PENDING_APPROVAL", "AWAITING_FUNDING"].includes(selectedCampaign.status) && (
            <>
              <button
                onClick={() => {
                  handleCampaignApproval(selectedCampaign.campaign_id, "APPROVE");
                  setSelectedCampaign(null);
                }}
                className="p-2 px-4 bg-[#2CFF05] text-black border border-black rounded-lg text-xs font-bold hover:brightness-105"
              >
                Approve & Activate
              </button>
              <button
                onClick={() => {
                  handleCampaignApproval(selectedCampaign.campaign_id, "REJECT");
                  setSelectedCampaign(null);
                }}
                className="p-2 px-4 bg-red-600 text-white rounded-lg text-xs font-bold hover:bg-red-700"
              >
                Reject
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export const AdminCreatorHistoryModal = ({
  selectedCreator,
  setSelectedCreator,
  handleSuspendUser,
}) => {
  if (!selectedCreator) return null;

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
      <div className="bg-white border-2 border-black rounded-2xl w-full max-w-xl p-6 shadow-[8px_8px_0_0_#000] relative max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in duration-200">
        <button
          onClick={() => setSelectedCreator(null)}
          className="absolute top-4 right-4 p-1 hover:bg-gray-100 rounded-full border border-black"
        >
          <X size={16} />
        </button>

        <header className="mb-4 min-w-0">
          <span className="font-mono text-[9px] text-[#BF00FF] tracking-wider block uppercase">
            Creator Management Profile
          </span>
          <h3 className="font-display text-xl font-black truncate">{selectedCreator.name}</h3>
          <p className="text-xs text-gray-500 font-mono truncate">@{selectedCreator.username || "no-username"} · {selectedCreator.email}</p>
        </header>

        <div className="grid grid-cols-2 gap-4 mb-4">
          <div className="bg-gray-50 p-3 rounded-lg border border-gray-100 text-center">
            <span className="font-mono text-[9px] text-gray-400 block uppercase">Campaigns Published</span>
            <span className="font-display font-bold text-lg">{selectedCreator.campaigns_count}</span>
          </div>
          <div className="bg-gray-50 p-3 rounded-lg border border-gray-100 text-center">
            <span className="font-mono text-[9px] text-gray-400 block uppercase">Total Campaign Budget</span>
            <span className="font-display font-bold text-lg text-green-600">₹{fmt(selectedCreator.total_spend)}</span>
          </div>
        </div>

        <h4 className="font-mono text-[10px] text-gray-400 tracking-[0.2em] mb-2 uppercase">Campaign History</h4>
        <div className="flex-1 overflow-y-auto border border-gray-100 rounded-lg p-2 space-y-2 mb-4">
          {selectedCreator.campaign_history.length === 0 ? (
            <p className="text-xs text-gray-400 py-6 text-center">No campaign history recorded.</p>
          ) : (
            selectedCreator.campaign_history.map((c) => (
              <div key={c.campaign_id} className="bg-gray-50 p-3 rounded border border-gray-100 flex items-center justify-between text-xs">
                <div>
                  <p className="font-bold">{c.title}</p>
                  <p className="text-[10px] text-gray-400 font-mono">Created: {fmtDate(c.created_at)}</p>
                </div>
                <div className="text-right">
                  <p className="font-bold">₹{fmt(c.bounty_pool)}</p>
                  <span className={`inline-block text-[9px] font-mono font-semibold uppercase ${c.status === "ACTIVE" ? "text-green-600" : c.status === "PENDING_APPROVAL" ? "text-amber-500" : "text-gray-400"
                    }`}>{c.status}</span>
                </div>
              </div>
            ))
          )}
        </div>

        <footer className="flex justify-between items-center mt-auto pt-2 border-t">
          <button
            onClick={() => handleSuspendUser(selectedCreator.user_id)}
            className="flex items-center gap-1.5 p-1.5 px-3 bg-red-100 text-red-700 font-bold text-xs rounded hover:bg-red-200 border border-red-300"
          >
            <Ban size={12} /> Suspend Account
          </button>
          <button
            onClick={() => setSelectedCreator(null)}
            className="p-1.5 px-4 bg-black text-white rounded text-xs font-bold hover:bg-gray-800"
          >
            Close
          </button>
        </footer>
      </div>
    </div>
  );
};

export const AdminEditorDetailModal = ({
  selectedEditor,
  setSelectedEditor,
  handleSuspendUser,
}) => {
  if (!selectedEditor) return null;

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
      <div className="bg-white border-2 border-black rounded-2xl w-full max-w-xl p-6 shadow-[8px_8px_0_0_#000] relative max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in duration-200">
        <button
          onClick={() => setSelectedEditor(null)}
          className="absolute top-4 right-4 p-1 hover:bg-gray-100 rounded-full border border-black"
        >
          <X size={16} />
        </button>

        <header className="mb-4 min-w-0">
          <span className="font-mono text-[9px] text-[#BF00FF] tracking-wider block uppercase">
            Editor Earnings & Payouts Summary
          </span>
          <h3 className="font-display text-xl font-black truncate">{selectedEditor.name}</h3>
          <p className="text-xs text-gray-500 font-mono truncate">@{selectedEditor.username || "no-username"} · {selectedEditor.email}</p>
        </header>

        <div className="grid grid-cols-3 gap-2 mb-4 text-center">
          <div className="bg-gray-50 p-2 rounded border border-gray-100">
            <span className="font-mono text-[8px] text-gray-400 block uppercase leading-none mb-1">Total Earned</span>
            <span className="font-bold text-xs">₹{fmt(selectedEditor.total_earnings)}</span>
          </div>
          <div className="bg-gray-50 p-2 rounded border border-gray-100">
            <span className="font-mono text-[8px] text-gray-400 block uppercase leading-none mb-1">Paid Out</span>
            <span className="font-bold text-xs text-green-600">₹{fmt(selectedEditor.total_withdrawn || selectedEditor.total_earnings)}</span>
          </div>
          <div className="bg-gray-50 p-2 rounded border border-gray-100">
            <span className="font-mono text-[8px] text-gray-400 block uppercase leading-none mb-1">Lifetime OCV</span>
            <span className="font-bold text-xs text-purple-600">{Number(selectedEditor.lifetime_ocv ?? selectedEditor.lifetime_points ?? 0).toFixed(2)}</span>
          </div>
        </div>

        <footer className="flex justify-between items-center mt-auto pt-2 border-t">
          <button
            onClick={() => handleSuspendUser(selectedEditor.user_id)}
            className="flex items-center gap-1.5 p-1.5 px-3 bg-red-100 text-red-700 font-bold text-xs rounded hover:bg-red-200 border border-red-300"
          >
            <Ban size={12} /> Suspend Account
          </button>
          <button
            onClick={() => setSelectedEditor(null)}
            className="p-1.5 px-4 bg-black text-white rounded text-xs font-bold hover:bg-gray-800"
          >
            Close
          </button>
        </footer>
      </div>
    </div>
  );
};
