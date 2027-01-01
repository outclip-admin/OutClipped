import React, { useState } from "react";
import { Check, Copy, AlertCircle } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtDate = (iso) => {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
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
      setRowError((prev) => ({
        ...prev,
        [payoutId]: "Enter a valid payout UTR (min 6 chars).",
      }));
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
      <p
        className="text-[13px] text-[var(--muted)] py-10 text-center"
        data-testid="empty-payout-ledger"
      >
        No payout ledger rows found.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table
        className="w-full text-left border-collapse tabular-nums"
        data-testid="payout-ledger-table"
      >
        <thead>
          <tr className="border-b border-[var(--border)] text-[12px] font-medium text-[var(--muted)]">
            <th className="pb-3 pr-3 font-medium">Editor</th>
            <th className="pb-3 pr-3 font-medium">Campaign</th>
            <th className="pb-3 pr-3 font-medium">UPI / Bank destination</th>
            <th className="pb-3 pr-3 text-right font-medium">Amount</th>
            <th className="pb-3 pr-3 text-center font-medium">Status</th>
            <th className="pb-3 text-right font-medium">Outgoing UTR / action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)] text-[13px]">
          {payouts.map((p) => {
            const isPaid = p.status === "PAID";
            const bd = p.bank_details || {};
            const method =
              bd.payout_method || (p.upi_id ? "UPI" : bd.bank_account_number ? "BANK" : "UNSET");
            const destination =
              method === "UPI" && (p.upi_id || bd.upi_id)
                ? p.upi_id || bd.upi_id
                : bd.bank_account_number
                ? `${bd.bank_name || "Bank"} · ${bd.bank_account_number} (${bd.bank_ifsc || "—"})`
                : null;

            return (
              <tr
                key={p.payout_id}
                className="hover:bg-[var(--nav-hover)] transition-colors"
                data-testid={`payout-ledger-row-${p.payout_id}`}
              >
                <td className="py-3.5 pr-3 min-w-[150px] max-w-[200px]">
                  <span className="font-semibold text-[14px] block truncate text-[var(--text)]">
                    {p.editor_name}
                  </span>
                  {p.editor_username && (
                    <span className="font-mono text-[11.5px] text-[var(--muted)] block truncate">
                      @{p.editor_username}
                    </span>
                  )}
                </td>

                <td className="py-3.5 pr-3 min-w-[150px] max-w-[220px]">
                  <span
                    className="font-medium block truncate text-[var(--text)]"
                    title={p.campaign_title}
                  >
                    {p.campaign_title}
                  </span>
                  <span className="text-[11.5px] text-[var(--muted)] block">
                    {fmtDate(p.created_at)}
                  </span>
                </td>

                <td className="py-3.5 pr-3 min-w-[180px] max-w-[240px]">
                  {destination ? (
                    <div className="flex items-center gap-1.5">
                      <span
                        className="px-2 py-0.5 text-[10.5px] font-semibold rounded-[6px] shrink-0"
                        style={{
                          background: "var(--accent-soft)",
                          color: "var(--accent)",
                          border: "1px solid var(--accent-mid)",
                        }}
                      >
                        {method}
                      </span>
                      <span
                        className="truncate select-all font-mono text-[12px] text-[var(--text)]"
                        title={destination}
                      >
                        {destination}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(p.payout_id, destination)}
                        className="p-1 rounded-[6px] border border-[var(--border)] bg-[var(--elevated)] text-[var(--muted)] hover:text-[var(--text)] hover:border-[var(--border-hover)] shrink-0 transition-colors"
                        title="Copy payout destination"
                      >
                        {copiedId === p.payout_id ? <Check size={12} /> : <Copy size={12} />}
                      </button>
                    </div>
                  ) : (
                    <span className="inline-block text-[11.5px] text-amber-400 bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 rounded-full">
                      Payout details not set
                    </span>
                  )}
                </td>

                <td className="py-3.5 pr-3 text-right font-bold text-[15px] text-[var(--text)] whitespace-nowrap cp-heading">
                  ₹{fmt(p.amount_inr)}
                </td>

                <td className="py-3.5 pr-3 text-center whitespace-nowrap">
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border"
                    style={
                      isPaid
                        ? {
                            background: "rgba(37, 211, 102, 0.14)",
                            color: "var(--success)",
                            borderColor: "rgba(37, 211, 102, 0.32)",
                          }
                        : {
                            background: "var(--accent-soft)",
                            color: "var(--accent)",
                            borderColor: "var(--accent-mid)",
                          }
                    }
                  >
                    {isPaid ? "PAID" : "READY FOR PAYOUT"}
                  </span>
                </td>

                <td className="py-3.5 text-right min-w-[230px]">
                  {isPaid ? (
                    <div className="text-right">
                      <span
                        className="font-mono text-[12px] font-semibold select-all"
                        style={{ color: "var(--success)" }}
                        data-testid={`paid-utr-${p.payout_id}`}
                      >
                        UTR: {p.payout_utr || "—"}
                      </span>
                      {p.paid_at && (
                        <span className="block text-[11px] text-[var(--muted)]">
                          Paid {fmtDate(p.paid_at)}
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <div className="flex items-center justify-end gap-2">
                        <input
                          type="text"
                          value={utrInputs[p.payout_id] || ""}
                          onChange={(e) => {
                            setUtrInputs((prev) => ({
                              ...prev,
                              [p.payout_id]: e.target.value,
                            }));
                            if (rowError[p.payout_id]) {
                              setRowError((prev) => ({ ...prev, [p.payout_id]: "" }));
                            }
                          }}
                          placeholder="Outgoing UTR"
                          className="cp-input !w-36 !py-1.5 !px-2.5 !text-[12px] font-mono"
                          data-testid={`payout-utr-input-${p.payout_id}`}
                        />
                        <button
                          type="button"
                          disabled={busyPayoutId === p.payout_id}
                          onClick={() => submitPaid(p.payout_id)}
                          className="h-8 px-3 rounded-[9px] text-[12px] font-medium transition-opacity hover:opacity-90 disabled:opacity-40 whitespace-nowrap"
                          style={{ background: "var(--accent)", color: "var(--on-accent)" }}
                          data-testid={`mark-paid-btn-${p.payout_id}`}
                        >
                          {busyPayoutId === p.payout_id ? "Saving…" : "Mark Paid"}
                        </button>
                      </div>
                      {rowError[p.payout_id] && (
                        <div
                          className="flex items-center justify-end gap-1 text-[11px] text-red-400"
                          data-testid={`payout-utr-error-${p.payout_id}`}
                        >
                          <AlertCircle size={12} />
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
