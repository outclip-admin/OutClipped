import React, { useState } from "react";
import { Check, Copy, AlertCircle } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtDate = (iso) => {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" });
};

export const AdminPayoutLedgerTable = ({
  payouts = [],
  onMarkPaid,
  busyPayoutId = null,
}) => {
  const [utrInputs, setUtrInputs] = useState({});
  const [rowError, setRowError] = useState({});
  const [copiedId, setCopiedId] = useState(null);

  const handleCopy = (id, text) => {
    if (!text) return;
    navigator.clipboard.writeText(String(text));
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const submitPaid = async (payoutId) => {
    const val = (utrInputs[payoutId] || "").trim();
    if (val.length < 6) {
      setRowError((prev) => ({ ...prev, [payoutId]: "Enter a valid payout UTR (min 6 chars)." }));
      return;
    }
    setRowError((prev) => ({ ...prev, [payoutId]: "" }));
    try {
      await onMarkPaid(payoutId, val);
      setUtrInputs((prev) => ({ ...prev, [payoutId]: "" }));
    } catch (err) {
      const detail = err?.response?.data?.detail;
      setRowError((prev) => ({
        ...prev,
        [payoutId]: typeof detail === "string" ? detail : "Failed to mark payout paid.",
      }));
    }
  };

  if (payouts.length === 0) {
    return (
      <p className="text-sm text-gray-500 py-10 text-center font-mono" data-testid="empty-payout-ledger">
        NO PAYOUT LEDGER ROWS FOUND
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse" data-testid="payout-ledger-table">
        <thead>
          <tr className="border-b-2 border-black font-mono text-[9px] tracking-wider text-[#2D2D2D] uppercase">
            <th className="pb-3 pr-3">EDITOR</th>
            <th className="pb-3 pr-3">CAMPAIGN</th>
            <th className="pb-3 pr-3">UPI / BANK DESTINATION</th>
            <th className="pb-3 pr-3 text-right">AMOUNT</th>
            <th className="pb-3 pr-3 text-center">STATUS</th>
            <th className="pb-3 text-right">OUTGOING UTR / ACTION</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 text-xs">
          {payouts.map((p) => {
            const isPaid = p.status === "PAID";
            const bd = p.bank_details || {};
            const method = bd.payout_method || (p.upi_id ? "UPI" : bd.bank_account_number ? "BANK" : "UNSET");
            const destination =
              method === "UPI" && (p.upi_id || bd.upi_id)
                ? p.upi_id || bd.upi_id
                : bd.bank_account_number
                  ? `${bd.bank_name || "Bank"} · ${bd.bank_account_number} (${bd.bank_ifsc || "—"})`
                  : null;

            return (
              <tr key={p.payout_id} className="hover:bg-gray-50/60" data-testid={`payout-ledger-row-${p.payout_id}`}>
                <td className="py-4 pr-3 min-w-[150px] max-w-[200px]">
                  <span className="font-bold text-sm block truncate text-black">{p.editor_name}</span>
                  {p.editor_username && (
                    <span className="font-mono text-[10px] text-gray-500 block truncate">@{p.editor_username}</span>
                  )}
                </td>

                <td className="py-4 pr-3 min-w-[150px] max-w-[220px]">
                  <span className="font-semibold block truncate text-black" title={p.campaign_title}>
                    {p.campaign_title}
                  </span>
                  <span className="font-mono text-[10px] text-gray-400 block">
                    {fmtDate(p.created_at)}
                  </span>
                </td>

                <td className="py-4 pr-3 min-w-[180px] max-w-[240px] font-mono">
                  {destination ? (
                    <div className="flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 text-[9px] font-bold bg-black text-[#2CFF05] rounded shrink-0">
                        {method}
                      </span>
                      <span className="truncate select-all text-[11px] font-bold text-black" title={destination}>
                        {destination}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(p.payout_id, destination)}
                        className="p-1 border border-black/20 rounded hover:bg-[#2CFF05] shrink-0"
                        title="Copy payout destination"
                      >
                        {copiedId === p.payout_id ? <Check size={11} /> : <Copy size={11} />}
                      </button>
                    </div>
                  ) : (
                    <span className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                      Payout details not set
                    </span>
                  )}
                </td>

                <td className="py-4 pr-3 text-right font-display font-black text-base text-black whitespace-nowrap">
                  ₹{fmt(p.amount_inr)}
                </td>

                <td className="py-4 pr-3 text-center whitespace-nowrap">
                  <span
                    className={`px-2.5 py-1 rounded-full font-mono text-[9px] font-bold uppercase border ${
                      isPaid
                        ? "bg-[#2CFF05] text-black border-black"
                        : "bg-[#BF00FF] text-white border-black"
                    }`}
                  >
                    {isPaid ? "PAID" : "READY FOR PAYOUT"}
                  </span>
                </td>

                <td className="py-4 text-right min-w-[230px]">
                  {isPaid ? (
                    <div className="font-mono text-[11px] text-right">
                      <span className="font-bold text-emerald-700 select-all" data-testid={`paid-utr-${p.payout_id}`}>
                        UTR: {p.payout_utr || "—"}
                      </span>
                      {p.paid_at && (
                        <span className="block text-[9px] text-gray-400">Paid {fmtDate(p.paid_at)}</span>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <div className="flex items-center justify-end gap-1.5">
                        <input
                          type="text"
                          value={utrInputs[p.payout_id] || ""}
                          onChange={(e) => {
                            setUtrInputs((prev) => ({ ...prev, [p.payout_id]: e.target.value }));
                            if (rowError[p.payout_id]) {
                              setRowError((prev) => ({ ...prev, [p.payout_id]: "" }));
                            }
                          }}
                          placeholder="Outgoing UTR"
                          className="w-36 p-1.5 border-2 border-black rounded-lg font-mono text-xs text-black"
                          data-testid={`payout-utr-input-${p.payout_id}`}
                        />
                        <button
                          type="button"
                          disabled={busyPayoutId === p.payout_id}
                          onClick={() => submitPaid(p.payout_id)}
                          className="p-1.5 px-3 bg-[#2CFF05] text-black border-2 border-black rounded-lg font-bold text-xs hover:brightness-105 disabled:opacity-50 whitespace-nowrap"
                          data-testid={`mark-paid-btn-${p.payout_id}`}
                        >
                          {busyPayoutId === p.payout_id ? "Saving…" : "Mark Paid"}
                        </button>
                      </div>
                      {rowError[p.payout_id] && (
                        <div className="flex items-center justify-end gap-1 text-[10px] font-mono text-red-600" data-testid={`payout-utr-error-${p.payout_id}`}>
                          <AlertCircle size={11} />
                          <span>{rowError[p.payout_id]}</span>
                        </div>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export default AdminPayoutLedgerTable;
