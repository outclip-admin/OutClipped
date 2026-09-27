import React, { useEffect, useState } from "react";
import { adminListWithdrawals } from "@/lib/api";
import { Search, Filter, ShieldCheck, X, Receipt, ArrowLeft, ArrowUpRight, AlertCircle, RefreshCw } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" }) +
         " " + d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
};

export default function AdminWithdrawals() {
  const { toast } = useToast();
  const [withdrawals, setWithdrawals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  
  // Filters & Search
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [selectedReceipt, setSelectedReceipt] = useState(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminListWithdrawals();
      setWithdrawals(data || []);
    } catch (err) {
      console.error(err);
      setError("Failed to load withdrawals. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  // Filter & Search Logic
  const filtered = withdrawals.filter((w) => {
    // 1. Status Filter
    if (statusFilter !== "ALL") {
      const wStatus = (w.status || "").toUpperCase();
      const filterVal = statusFilter.toUpperCase();
      if (filterVal === "REQUESTED" && wStatus !== "REQUESTED") return false;
      if (filterVal === "PROCESSING" && wStatus !== "PROCESSING") return false;
      if (filterVal === "PAID" && wStatus !== "PAID") return false;
      if (filterVal === "FAILED" && wStatus !== "FAILED") return false;
    }

    // 2. Search Query
    if (searchQuery.trim() !== "") {
      const query = searchQuery.toLowerCase();
      const matchUser = (w.username || "").toLowerCase().includes(query) || (w.email || "").toLowerCase().includes(query);
      const matchRef = (w.reference_number || "").toLowerCase().includes(query) || (w.payment_reference || "").toLowerCase().includes(query);
      const matchId = (w.withdrawal_id || "").toLowerCase().includes(query) || (w.request_id || "").toLowerCase().includes(query);
      
      if (!matchUser && !matchRef && !matchId) {
        return false;
      }
    }

    return true;
  });

  return (
    <div data-testid="admin-withdrawals-page" className="space-y-6 sm:space-y-8 text-black">
      <header className="flex items-end justify-between flex-wrap gap-4 mb-4">
        <div>
          <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D] uppercase font-bold">ADMIN ACTIONS</p>
          <h1 className="font-display text-4xl md:text-5xl font-black mt-1">Admin Withdrawals.</h1>
          <p className="text-sm text-zinc-500 mt-1">Operational read-only dashboard for monitoring payout requests.</p>
        </div>
        <button 
          onClick={load}
          disabled={loading}
          className="oc-btn oc-btn-ghost border-2 border-black hover:bg-gray-100 flex items-center gap-2"
        >
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </header>

      {error ? (
        <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center bg-red-50">
          <AlertCircle size={36} className="text-red-500 mb-3" />
          <p className="font-display text-lg font-black text-black">{error}</p>
          <button onClick={load} className="oc-btn oc-btn-primary mt-4">Retry</button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* SEARCH & FILTER BAR */}
          <div className="flex flex-wrap gap-4 items-center justify-between border-4 border-black rounded-3xl p-4 bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
            <div className="flex-1 min-w-[280px] relative">
              <span className="absolute left-3 top-3.5 text-gray-400">
                <Search size={18} />
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by User, UTR Reference, or Request ID..."
                className="w-full pl-10 p-3 border-2 border-black rounded-xl font-bold font-mono text-xs text-black"
                data-testid="withdrawals-search-input"
              />
            </div>
            
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] tracking-[0.1em] text-gray-500 font-bold uppercase flex items-center gap-1">
                <Filter size={12} /> Status:
              </span>
              <div className="flex rounded-xl border-2 border-black overflow-hidden font-mono text-xs font-black">
                {["ALL", "Requested", "Processing", "Paid", "Failed"].map((st) => (
                  <button
                    key={st}
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-2 border-r-2 last:border-r-0 border-black transition-all ${
                      statusFilter === st ? "bg-[#BF00FF] text-white" : "bg-white text-black hover:bg-gray-50"
                    }`}
                    data-testid={`filter-btn-${st.toLowerCase()}`}
                  >
                    {st.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* TABLE CONTAINER */}
          <div className="border-4 border-black rounded-3xl bg-white shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b-4 border-black font-mono text-[10px] uppercase text-gray-500 font-bold">
                    <th className="p-4 border-r-2 border-black">User</th>
                    <th className="p-4 border-r-2 border-black text-right">Amount</th>
                    <th className="p-4 border-r-2 border-black text-right">Charges</th>
                    <th className="p-4 border-r-2 border-black text-right">Net Amount</th>
                    <th className="p-4 border-r-2 border-black">Method</th>
                    <th className="p-4 border-r-2 border-black">Status</th>
                    <th className="p-4 border-r-2 border-black">Reference</th>
                    <th className="p-4 border-r-2 border-black">Requested At</th>
                    <th className="p-4">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y-2 divide-black font-mono text-xs">
                  {loading ? (
                    <tr>
                      <td colSpan="9" className="text-center py-12 font-bold text-gray-400">
                        Loading withdrawal records...
                      </td>
                    </tr>
                  ) : filtered.length === 0 ? (
                    <tr>
                      <td colSpan="9" className="text-center py-12 font-bold text-gray-400">
                        No withdrawals found matching the criteria.
                      </td>
                    </tr>
                  ) : (
                    filtered.map((w) => {
                      const isPaid = w.status === "Paid" || w.status === "PAID";
                      const isFailed = w.status === "Failed" || w.status === "REJECTED";
                      const isProcessing = w.status === "Processing";
                      
                      return (
                        <tr key={w.withdrawal_id || w.request_id} className="hover:bg-gray-50/50">
                          <td className="p-4 border-r-2 border-black font-sans font-bold max-w-[160px]">
                            <span className="block text-black truncate" title={w.username}>{w.username}</span>
                            <span className="block text-[10px] text-gray-400 font-mono font-normal truncate" title={w.email}>{w.email}</span>
                          </td>
                          <td className="p-4 border-r-2 border-black text-right font-black">₹{fmt(w.amount)}</td>
                          <td className="p-4 border-r-2 border-black text-right text-gray-500">₹{(w.transfer_charge || 0).toFixed(2)}</td>
                          <td className="p-4 border-r-2 border-black text-right font-black text-[#BF00FF]">₹{(w.net_amount || w.amount).toFixed(2)}</td>
                          <td className="p-4 border-r-2 border-black font-bold uppercase">{w.method || w.payout_method || "UPI"}</td>
                          <td className="p-4 border-r-2 border-black">
                            <span
                              className="oc-chip font-mono text-[9px] uppercase font-bold text-center inline-block"
                              style={{
                                background: isPaid ? "#2CFF05" : isFailed ? "#FF0000" : isProcessing ? "#3B82F6" : "#BF00FF",
                                color: isPaid ? "#000" : "#fff",
                                minWidth: "65px",
                                padding: "2px 6px",
                                border: "1px solid black"
                              }}
                            >
                              {w.status}
                            </span>
                          </td>
                          <td className="p-4 border-r-2 border-black font-bold text-gray-700 max-w-[140px]">
                            <span className="font-mono break-all text-xs select-all block truncate" title={w.reference_number || w.payment_reference || "—"}>
                              {w.reference_number || w.payment_reference || "—"}
                            </span>
                          </td>
                          <td className="p-4 border-r-2 border-black text-[10px] text-gray-500">
                            {fmtDate(w.date || w.created_at)}
                          </td>
                          <td className="p-4">
                            <button
                              onClick={() => setSelectedReceipt(w)}
                              className="font-sans font-bold text-xs text-[#BF00FF] hover:underline flex items-center gap-1"
                              data-testid={`view-receipt-btn-${w.withdrawal_id || w.request_id}`}
                            >
                              Details <ArrowUpRight size={14} />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* DETAIL RECEIPT MODAL */}
      {selectedReceipt && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="withdrawal-receipt-modal">
          <div className="bg-white text-black w-full max-w-md rounded-3xl border-4 border-black p-6 relative shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] max-h-[90vh] overflow-y-auto">
            <button 
              onClick={() => setSelectedReceipt(null)}
              className="absolute right-4 top-4 w-8 h-8 rounded-full border-2 border-black flex items-center justify-center hover:bg-[#F3F4F6] text-black shrink-0"
              data-testid="close-receipt-modal-btn"
            >
              <X size={16} />
            </button>
            
            <h2 className="font-display text-2xl font-black mb-1">Withdrawal Request Details</h2>
            <p className="text-xs text-gray-500 mb-4 font-mono truncate">Request ID: <span className="font-mono break-all text-xs select-all">{selectedReceipt.withdrawal_id || selectedReceipt.request_id}</span></p>
            
            <div className="border-4 border-black rounded-2xl p-4 bg-gray-50 space-y-2 text-xs font-mono text-black relative mb-6">
              <div className="flex justify-between border-b-2 border-dashed border-black/10 pb-2">
                <span className="font-bold text-gray-500">TRANSACTION RECORD</span>
                <span className="font-bold text-black font-sans uppercase">OutClipped</span>
              </div>
              <div className="flex justify-between gap-2 min-w-0">
                <span className="text-gray-500 shrink-0">User:</span>
                <span className="font-bold text-black font-sans break-words [overflow-wrap:anywhere] text-right">{selectedReceipt.username} ({selectedReceipt.email})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Amount:</span>
                <span className="font-bold text-black">₹{fmt(selectedReceipt.amount || selectedReceipt.withdrawal_amount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Charges:</span>
                <span className="font-bold text-black">₹{(selectedReceipt.transfer_charge || selectedReceipt.fee_amount || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">GST:</span>
                <span className="font-bold text-black">₹{(selectedReceipt.gst || selectedReceipt.gst_amount || 0).toFixed(2)}</span>
              </div>
              <hr className="border-black/10 border-dashed" />
              <div className="flex justify-between text-sm font-black font-sans">
                <span className="text-black">Net Amount:</span>
                <span className="text-[#BF00FF]">₹{(selectedReceipt.net_amount || selectedReceipt.amount || 0).toFixed(2)}</span>
              </div>
              <hr className="border-black/10 border-dashed" />
              <div className="flex justify-between">
                <span className="text-gray-500">Method:</span>
                <span className="font-bold text-black">{selectedReceipt.method || selectedReceipt.payout_method || "UPI"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Date:</span>
                <span className="font-bold text-black">{fmtDate(selectedReceipt.date || selectedReceipt.created_at)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Status:</span>
                <span className="font-bold text-black uppercase">{selectedReceipt.status}</span>
              </div>
              <div className="flex justify-between gap-2 min-w-0">
                <span className="text-gray-500 shrink-0">Reference ID:</span>
                <span className="font-mono break-all text-xs select-all font-bold text-black text-right">{selectedReceipt.reference_number || selectedReceipt.payment_reference || "—"}</span>
              </div>
            </div>

            <button
              onClick={() => setSelectedReceipt(null)}
              className="oc-btn oc-btn-primary w-full"
              data-testid="receipt-modal-done-btn"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
