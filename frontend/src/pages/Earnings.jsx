import React, { useEffect, useState, useRef } from "react";
import { getEarnings, saveBankDetails } from "@/lib/api";
import { Receipt, CheckCircle2, AlertCircle, Clock, ShieldCheck } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return (
    d.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" }) +
    " · " +
    d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })
  );
};

export default function Earnings() {
  const [data, setData] = useState(null);
  const [activeBucket, setActiveBucket] = useState("ALL"); // ALL | READY | PAID | PENDING
  const [isEditingBank, setIsEditingBank] = useState(false);
  const [confirmUpiId, setConfirmUpiId] = useState("");
  const [confirmBankAccountNumber, setConfirmBankAccountNumber] = useState("");

  const [bankForm, setBankForm] = useState({
    payout_method: "UPI",
    upi_id: "",
    bank_name: "",
    bank_account_number: "",
    bank_account_name: "",
    bank_ifsc: "",
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);

  const timer5000 = useRef(null);

  const load = async (forceRefresh = false) => {
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowTimeout(false);
    setError(null);

    timer5000.current = setTimeout(() => {
      setShowTimeout(true);
    }, 5000);

    try {
      const res = await getEarnings({ forceRefresh });
      setData(res);
      if (res) {
        setBankForm({
          payout_method: res.payout_method || "UPI",
          upi_id: res.upi_id || "",
          bank_name: res.bank_name || "",
          bank_account_number: res.bank_account_number || "",
          bank_account_name: res.bank_account_name || "",
          bank_ifsc: res.bank_ifsc || "",
        });
        setConfirmUpiId(res.upi_id || "");
        setConfirmBankAccountNumber(res.bank_account_number || "");
      }
    } catch (e) {
      console.warn("Earnings load error:", e?.message || e);
      setError("Failed to load earnings & payouts data. Please try again.");
    } finally {
      if (timer5000.current) clearTimeout(timer5000.current);
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    return () => {
      if (timer5000.current) clearTimeout(timer5000.current);
    };
  }, []);

  const handleSaveBank = async (e) => {
    e.preventDefault();
    setMessage(null);
    setError(null);

    const finalForm = { ...bankForm };
    if (bankForm.payout_method === "UPI") {
      if (!bankForm.upi_id || !bankForm.upi_id.trim()) {
        setMessage({ err: true, text: "UPI ID is required." });
        return;
      }
      const upiPattern = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;
      if (!upiPattern.test(bankForm.upi_id.trim())) {
        setMessage({ err: true, text: "Invalid UPI ID format. E.g. yourname@okhdfc" });
        return;
      }
      if (!confirmUpiId || !confirmUpiId.trim()) {
        setMessage({ err: true, text: "Please confirm your UPI ID." });
        return;
      }
      if (bankForm.upi_id.trim() !== confirmUpiId.trim()) {
        setMessage({ err: true, text: "UPI IDs do not match." });
        return;
      }
      finalForm.upi_id = bankForm.upi_id.trim();
    } else {
      if (!bankForm.bank_name || !bankForm.bank_name.trim()) {
        setMessage({ err: true, text: "Bank name is required." });
        return;
      }
      if (!bankForm.bank_account_name || !bankForm.bank_account_name.trim()) {
        setMessage({ err: true, text: "Account holder name is required." });
        return;
      }
      if (!bankForm.bank_account_number || !bankForm.bank_account_number.trim()) {
        setMessage({ err: true, text: "Account number cannot be blank." });
        return;
      }
      if (!confirmBankAccountNumber || !confirmBankAccountNumber.trim()) {
        setMessage({ err: true, text: "Please confirm your account number." });
        return;
      }
      if (bankForm.bank_account_number.trim() !== confirmBankAccountNumber.trim()) {
        setMessage({ err: true, text: "Account numbers do not match." });
        return;
      }
      if (!bankForm.bank_ifsc || !bankForm.bank_ifsc.trim()) {
        setMessage({ err: true, text: "IFSC cannot be blank." });
        return;
      }
    }

    setSaving(true);
    try {
      const res = await saveBankDetails(finalForm);
      const successText = res?.message || "Payout destination saved.";
      localStorage.setItem("payout_updated_at", new Date().toISOString());
      setMessage({ err: false, text: successText });
      await load(true);
      setIsEditingBank(false);
    } catch (err) {
      setMessage({
        err: true,
        text: err.response?.data?.detail || err.response?.data?.message || "Failed to save payout details.",
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    if (showTimeout) {
      return (
        <div data-testid="earnings-timeout">
          <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center animate-fade-in">
            <AlertCircle size={36} className="text-[#BF00FF] mb-3 animate-bounce" />
            <p className="font-display text-lg font-black text-black">Still loading... This is taking longer than expected.</p>
            <button onClick={() => load(true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
          </div>
        </div>
      );
    }
    return (
      <div className="space-y-6 sm:space-y-8 animate-fade-in" data-testid="earnings-skeleton">
        <div className="h-10 bg-gray-200 rounded w-1/4 oc-pulse" />
        <div className="grid md:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="oc-card oc-card-offset h-28 bg-[#F9F9F9] border-2 border-dashed border-gray-300 flex flex-col justify-between p-4">
              <div className="w-20 h-3 bg-gray-200 rounded oc-pulse" />
              <div className="w-28 h-8 bg-gray-200 rounded mt-2 oc-pulse" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div data-testid="earnings-error">
        <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center">
          <AlertCircle size={36} className="text-[#BF00FF] mb-3" />
          <p className="font-display text-lg font-black text-black">{error}</p>
          <button onClick={() => load(true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
        </div>
      </div>
    );
  }

  const hasPayoutDetails = Boolean(
    data &&
      ((data.payout_method === "UPI" && (data.upi_id || data.bank_details?.upi_id)) ||
        (data.payout_method === "BANK" && data.bank_account_number))
  );

  const pendingSettlementTotal = Number(data?.pending_settlement_total ?? data?.pending_settlement ?? data?.pending_earnings ?? 0);
  const readyForPayoutRows = Array.isArray(data?.ready_for_payout) ? data.ready_for_payout : [];
  const paidRows = Array.isArray(data?.paid) ? data.paid : [];
  const readyForPayoutTotal = Number(
    data?.ready_for_payout_total ?? readyForPayoutRows.reduce((s, r) => s + Number(r.amount_inr || 0), 0)
  );
  const paidTotal = Number(
    data?.paid_total ?? (paidRows.length > 0 ? paidRows.reduce((s, r) => s + Number(r.amount_inr || 0), 0) : (data?.paid_earnings ?? 0))
  );

  // Build unified Payout Ledger items across the 3 buckets
  const pendingHistoryRows = (data?.history || []).filter((h) => h.payout_status !== "PAID");
  const ledgerItems = [
    ...readyForPayoutRows.map((r) => ({
      id: r.payout_id,
      bucket: "READY",
      label: "READY FOR PAYOUT",
      title: r.campaign_title || `Campaign ${r.campaign_id}`,
      amount: Number(r.amount_inr || 0),
      utr: null,
      timestamp: r.created_at,
    })),
    ...paidRows.map((r) => ({
      id: r.payout_id,
      bucket: "PAID",
      label: "PAID",
      title: r.campaign_title || `Campaign ${r.campaign_id}`,
      amount: Number(r.amount_inr || 0),
      utr: r.payout_utr || "—",
      timestamp: r.paid_at || r.created_at,
    })),
    ...pendingHistoryRows.map((h) => ({
      id: h.participation_id,
      bucket: "PENDING",
      label: "PENDING SETTLEMENT",
      title: h.campaign_title || `Campaign ${h.campaign_id}`,
      amount: Number(h.payout_amount || 0),
      utr: null,
      timestamp: h.created_at,
    })),
  ];

  const visibleItems =
    activeBucket === "ALL" ? ledgerItems : ledgerItems.filter((item) => item.bucket === activeBucket);

  return (
    <div data-testid="earnings-page" className="space-y-6 sm:space-y-8">
      <header className="flex items-end justify-between flex-wrap gap-4 mb-4">
        <div>
          <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">EARNINGS & PAYOUTS</p>
          <h1 className="font-display text-4xl md:text-5xl font-black mt-1">Earnings & Payouts.</h1>
          <p className="text-sm text-[#2D2D2D] mt-1">
            Approved campaign OCV rewards are settled directly to your UPI ID or Bank account—no manual withdrawal needed.
          </p>
        </div>
      </header>

      {/* THREE CLEAR BUCKETS: PENDING SETTLEMENT · READY FOR PAYOUT · PAID */}
      <div className="grid md:grid-cols-3 gap-6">
        {/* 1. Pending Settlement */}
        <div
          className="oc-card bg-white border-2 border-black rounded-3xl p-6 text-black flex flex-col justify-between h-44 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]"
          data-testid="stat-pending-earnings"
        >
          <div className="flex items-center justify-between">
            <Clock size={22} className="text-amber-600" />
            <span className="font-mono text-[9px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-bold">
              ACTIVE / IN REVIEW
            </span>
          </div>
          <div>
            <p className="font-mono text-[10px] tracking-[0.25em] uppercase text-zinc-500 font-bold">PENDING SETTLEMENT</p>
            <p className="font-display text-3xl font-black mt-1" data-testid="pending-balance">
              ₹ {fmt(pendingSettlementTotal)}
            </p>
          </div>
        </div>

        {/* 2. Ready for Payout */}
        <div
          className="oc-card bg-gradient-to-br from-[#0F0F10] to-[#1D1D20] border-2 border-black rounded-3xl p-6 text-white flex flex-col justify-between h-44 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]"
          data-testid="stat-ready-payout"
        >
          <div className="flex items-center justify-between">
            <ShieldCheck size={22} className="text-[#BF00FF]" />
            <span className="font-mono text-[9px] px-2 py-0.5 rounded-full bg-[#BF00FF] text-white font-bold">
              QUEUED FOR UPI/BANK
            </span>
          </div>
          <div>
            <p className="font-mono text-[10px] tracking-[0.25em] uppercase text-gray-400 font-bold">READY FOR PAYOUT</p>
            <h2 className="font-display text-3xl font-black mt-1 text-[#2CFF05]" data-testid="available-balance">
              ₹ {fmt(readyForPayoutTotal)}
            </h2>
          </div>
        </div>

        {/* 3. Paid */}
        <div
          className="oc-card bg-[#2CFF05] border-2 border-black rounded-3xl p-6 text-black flex flex-col justify-between h-44 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]"
          data-testid="stat-lifetime-earnings"
        >
          <div className="flex items-center justify-between">
            <CheckCircle2 size={22} className="text-black" />
            <span className="font-mono text-[9px] px-2 py-0.5 rounded-full bg-black text-[#2CFF05] font-bold">
              TRANSFERRED WITH UTR
            </span>
          </div>
          <div>
            <p className="font-mono text-[10px] tracking-[0.25em] uppercase text-black/75 font-bold">PAID</p>
            <p className="font-display text-3xl font-black mt-1" data-testid="lifetime-earnings">
              ₹ {fmt(paidTotal)}
            </p>
          </div>
        </div>
      </div>

      {/* LOWER GRID: PAYOUT LEDGER & PAYOUT DESTINATION */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <div className="oc-card" data-testid="earnings-history">
            <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
              <h2 className="font-display text-2xl font-black">Payout Ledger</h2>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { key: "ALL", label: "All" },
                  { key: "PENDING", label: "Pending Settlement" },
                  { key: "READY", label: "Ready for Payout" },
                  { key: "PAID", label: "Paid" },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveBucket(tab.key)}
                    className={`oc-tab text-xs ${activeBucket === tab.key ? "active" : ""}`}
                    data-testid={`ledger-filter-${tab.key.toLowerCase()}`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {visibleItems.length === 0 ? (
              <div className="text-center py-12 border-2 border-dashed border-[#2D2D2D] rounded-lg" data-testid="no-earnings-message">
                <Receipt size={32} className="mx-auto text-[#2D2D2D]" />
                <p className="font-display text-lg font-black mt-3">No payout entries in this bucket yet.</p>
                <p className="text-sm text-[#2D2D2D] mt-1">
                  Submit verified YouTube Shorts on active campaigns—settled payouts appear here automatically.
                </p>
              </div>
            ) : (
              <ul className="space-y-3">
                {visibleItems.map((item) => {
                  const isPaid = item.bucket === "PAID";
                  const isReady = item.bucket === "READY";
                  return (
                    <li
                      key={`${item.bucket}-${item.id}`}
                      className="border-2 border-black rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 bg-white min-w-0"
                      data-testid={`payout-item-${item.id}`}
                    >
                      <div className="flex-1 min-w-[200px]">
                        <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                          <span
                            className="font-mono text-[9px] font-bold px-2 py-0.5 rounded border border-black uppercase shrink-0"
                            style={{
                              background: isPaid ? "#2CFF05" : isReady ? "#BF00FF" : "#FFF8E5",
                              color: isPaid ? "#000" : isReady ? "#fff" : "#000",
                            }}
                          >
                            {item.label}
                          </span>
                          {item.timestamp && (
                            <span className="text-xs text-gray-500 font-mono truncate">{fmtDate(item.timestamp)}</span>
                          )}
                        </div>
                        <p className="font-display font-black text-lg text-black truncate">{item.title}</p>
                        {isPaid && item.utr && (
                          <p className="text-xs font-mono text-gray-600 mt-1" data-testid={`payout-utr-${item.id}`}>
                            Bank / UPI UTR:{" "}
                            <span className="font-bold text-[#BF00FF] select-all break-all">{item.utr}</span>
                          </p>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <p className="font-display font-black text-2xl text-black">₹{fmt(item.amount)}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* PAYOUT DESTINATION CARD */}
        <div className="space-y-6">
          <div className="oc-card" data-testid="bank-details-card">
            <h2 className="font-display text-2xl font-black mb-1">Payout destination</h2>
            <p className="text-xs text-[#2D2D2D] mb-4">
              Where OutClipped sends your settled campaign rewards (0% payout deduction).
            </p>

            {hasPayoutDetails && !isEditingBank ? (
              <div className="space-y-4 py-2 text-sm" data-testid="payout-details-view">
                <div className="border-2 border-black rounded-lg p-4 bg-gray-50 space-y-3">
                  <div className="flex justify-between items-start">
                    <div>
                      <span className="font-mono text-[10px] tracking-[0.2em] text-gray-400 block uppercase">Payout Method</span>
                      <span className="font-bold font-display text-lg">{data.payout_method}</span>
                    </div>
                    <span className="bg-[#2CFF05] text-black border border-black font-mono text-[9px] font-bold px-2 py-0.5 rounded-full uppercase" data-testid="verified-badge">
                      ✓ Saved
                    </span>
                  </div>

                  <div>
                    <span className="font-mono text-[10px] tracking-[0.2em] text-gray-400 block uppercase">Destination</span>
                    <div className="flex items-center gap-1.5 font-bold font-mono text-[#2D2D2D] text-sm mt-1 min-w-0">
                      <span className="text-[#2CFF05] shrink-0">✓</span>
                      <span className="font-mono break-all text-xs select-all">
                        {data.payout_method === "UPI"
                          ? data.upi_id || data.bank_details?.upi_id
                          : `${data.bank_name} · ${data.bank_account_number}`}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => setIsEditingBank(true)}
                  className="oc-btn oc-btn-ghost w-full text-xs font-black uppercase tracking-wider"
                  data-testid="edit-payout-btn"
                >
                  Update Payout Destination
                </button>
              </div>
            ) : (
              <form onSubmit={handleSaveBank} className="space-y-4 text-sm">
                <div>
                  <span className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D] block mb-1">PAYOUT METHOD</span>
                  <div className="flex gap-6 mb-2">
                    <label className="flex items-center gap-2 cursor-pointer font-bold">
                      <input
                        type="radio"
                        name="payout_method"
                        value="UPI"
                        checked={bankForm.payout_method === "UPI"}
                        onChange={(e) => setBankForm({ ...bankForm, payout_method: e.target.value })}
                        className="w-4 h-4"
                        data-testid="payout-method-upi"
                      />
                      <span>UPI</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer font-bold">
                      <input
                        type="radio"
                        name="payout_method"
                        value="BANK"
                        checked={bankForm.payout_method === "BANK"}
                        onChange={(e) => setBankForm({ ...bankForm, payout_method: e.target.value })}
                        className="w-4 h-4"
                        data-testid="payout-method-bank"
                      />
                      <span>Bank Transfer</span>
                    </label>
                  </div>
                </div>

                {bankForm.payout_method === "UPI" ? (
                  <>
                    <p className="text-xs text-[#BF00FF] font-mono mb-2" data-testid="upi-helper-text">
                      💡 UPI is recommended for faster direct payouts.
                    </p>

                    <label className="block mb-2">
                      <span className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D] block mb-1">UPI ID</span>
                      <input
                        type="text"
                        value={bankForm.upi_id}
                        onChange={(e) => setBankForm({ ...bankForm, upi_id: e.target.value })}
                        placeholder="e.g. yourname@okhdfc"
                        className="w-full p-3 border-2 border-black rounded-lg font-bold font-mono"
                        data-testid="upi-id-input"
                      />
                    </label>

                    <label className="block">
                      <span className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D] block mb-1">Confirm UPI ID</span>
                      <input
                        type="text"
                        value={confirmUpiId}
                        onChange={(e) => setConfirmUpiId(e.target.value)}
                        placeholder="Confirm your UPI ID"
                        className="w-full p-3 border-2 border-black rounded-lg font-bold font-mono"
                        data-testid="confirm-upi-id-input"
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <label className="block">
                      <span className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">BANK NAME (PROVIDER)</span>
                      <select
                        value={bankForm.bank_name}
                        onChange={(e) => setBankForm({ ...bankForm, bank_name: e.target.value })}
                        className="w-full mt-1 p-3 border-2 border-black rounded-lg font-bold bg-white"
                        data-testid="bank-name-input"
                      >
                        <option value="">Select your bank</option>
                        <option value="HDFC Bank">HDFC Bank</option>
                        <option value="ICICI Bank">ICICI Bank</option>
                        <option value="State Bank of India">State Bank of India (SBI)</option>
                        <option value="Axis Bank">Axis Bank</option>
                        <option value="Kotak Mahindra Bank">Kotak Mahindra Bank</option>
                        <option value="Punjab National Bank">Punjab National Bank</option>
                        <option value="Bank of Baroda">Bank of Baroda</option>
                        <option value="IndusInd Bank">IndusInd Bank</option>
                        <option value="Federal Bank">Federal Bank</option>
                        <option value="IDFC First Bank">IDFC First Bank</option>
                      </select>
                    </label>

                    <label className="block">
                      <span className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">ACCOUNT HOLDER NAME</span>
                      <input
                        type="text"
                        value={bankForm.bank_account_name}
                        onChange={(e) => setBankForm({ ...bankForm, bank_account_name: e.target.value })}
                        placeholder="Name as in bank record"
                        className="w-full mt-1 p-3 border-2 border-black rounded-lg font-bold"
                        data-testid="bank-account-name-input"
                      />
                    </label>

                    <label className="block">
                      <span className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">ACCOUNT NUMBER</span>
                      <input
                        type="text"
                        value={bankForm.bank_account_number}
                        onChange={(e) => setBankForm({ ...bankForm, bank_account_number: e.target.value })}
                        placeholder="Account number"
                        className="w-full mt-1 p-3 border-2 border-black rounded-lg font-bold font-mono"
                        data-testid="bank-account-number-input"
                      />
                    </label>

                    <label className="block">
                      <span className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">CONFIRM ACCOUNT NUMBER</span>
                      <input
                        type="text"
                        value={confirmBankAccountNumber}
                        onChange={(e) => setConfirmBankAccountNumber(e.target.value)}
                        placeholder="Confirm account number"
                        className="w-full mt-1 p-3 border-2 border-black rounded-lg font-bold font-mono"
                        data-testid="confirm-bank-account-number-input"
                      />
                    </label>

                    <label className="block">
                      <span className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">IFSC CODE</span>
                      <input
                        type="text"
                        value={bankForm.bank_ifsc}
                        onChange={(e) => setBankForm({ ...bankForm, bank_ifsc: e.target.value })}
                        placeholder="IFSC code"
                        className="w-full mt-1 p-3 border-2 border-black rounded-lg font-bold font-mono"
                        data-testid="bank-ifsc-input"
                      />
                    </label>
                  </>
                )}

                <button
                  type="submit"
                  disabled={saving}
                  className="oc-btn oc-btn-primary w-full disabled:opacity-50"
                  data-testid="save-bank-btn"
                >
                  {saving ? "Saving…" : "Save payout destination"}
                </button>

                {hasPayoutDetails && (
                  <button
                    type="button"
                    onClick={() => setIsEditingBank(false)}
                    className="oc-btn oc-btn-ghost w-full mt-2"
                    data-testid="cancel-payout-btn"
                  >
                    Cancel
                  </button>
                )}

                {message && (
                  <p
                    className={`font-mono text-xs mt-3 ${
                      message.err
                        ? "text-[#FF0000] font-bold text-center"
                        : "text-[#2CFF05] bg-black p-2.5 rounded-lg border border-black text-center font-bold"
                    }`}
                    data-testid="bank-msg"
                  >
                    {message.text}
                  </p>
                )}
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
