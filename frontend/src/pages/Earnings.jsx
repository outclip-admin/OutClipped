import React, { useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { getEarnings, saveBankDetails } from "@/lib/api";
import {
  AlertCircle,
  Building2,
  Check,
  ChevronRight,
  Clock,
  Receipt,
  ShieldCheck,
} from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-IN").format(Math.round(n || 0));
const fmtDec = (n) =>
  Number(n || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const fmtDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return (
    d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) +
    " · " +
    d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
  );
};

const RankShieldIcon = () => (
  <div
    className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
    style={{
      background: "linear-gradient(145deg, #2e2e2e 0%, #252525 100%)",
      border: "1px solid var(--ed-border-strong)",
    }}
  >
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2.5L20 7V17L12 21.5L4 17V7L12 2.5Z"
        fill="#2e2e2e"
        stroke="#424242"
        strokeWidth="1.5"
      />
      <path d="M8 10.5H16V15C16 15.6 15.6 16 15 16H9C8.4 16 8 15.6 8 15V10.5Z" fill="#bebebe" />
      <path d="M7.8 9.2L15.4 7.2L15.8 8.8L8.2 10.8L7.8 9.2Z" fill="#f5f5f5" />
    </svg>
  </div>
);

export default function Earnings() {
  const navigate = useNavigate();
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
  const formRef = useRef(null);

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

  const selectMethod = (method) => {
    setBankForm((prev) => ({ ...prev, payout_method: method }));
    setIsEditingBank(true);
    setMessage(null);
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  };

  if (loading) {
    if (showTimeout) {
      return (
        <div className="ed-balance-wrap" data-testid="earnings-timeout">
          <div className="ed-empty-card">
            <AlertCircle size={32} style={{ color: "var(--ed-cobalt-light)" }} className="mb-3" />
            <p className="text-base font-semibold">Still loading... This is taking longer than expected.</p>
            <button type="button" onClick={() => load(true)} className="ed-btn-cobalt mt-4">
              Retry
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="ed-balance-wrap animate-pulse" data-testid="earnings-skeleton">
        <div className="h-44 rounded-2xl" style={{ background: "var(--ed-surface)", border: "1px solid var(--ed-border)" }} />
        <div className="h-20 rounded-2xl" style={{ background: "var(--ed-surface)", border: "1px solid var(--ed-border)" }} />
        <div className="h-40 rounded-2xl" style={{ background: "var(--ed-surface)", border: "1px solid var(--ed-border)" }} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="ed-balance-wrap" data-testid="earnings-error">
        <div className="ed-empty-card">
          <AlertCircle size={32} style={{ color: "var(--ed-cobalt-light)" }} className="mb-3" />
          <p className="text-base font-semibold">{error}</p>
          <button type="button" onClick={() => load(true)} className="ed-btn-cobalt mt-4">
            Retry
          </button>
        </div>
      </div>
    );
  }

  const hasPayoutDetails = Boolean(
    data &&
      ((data.payout_method === "UPI" && (data.upi_id || data.bank_details?.upi_id)) ||
        (data.payout_method === "BANK" && data.bank_account_number))
  );

  const pendingSettlementTotal = Number(
    data?.pending_settlement_total ?? data?.pending_settlement ?? data?.pending_earnings ?? 0
  );
  const readyForPayoutRows = Array.isArray(data?.ready_for_payout) ? data.ready_for_payout : [];
  const paidRows = Array.isArray(data?.paid) ? data.paid : [];
  const readyForPayoutTotal = Number(
    data?.ready_for_payout_total ?? readyForPayoutRows.reduce((s, r) => s + Number(r.amount_inr || 0), 0)
  );
  const paidTotal = Number(
    data?.paid_total ??
      (paidRows.length > 0
        ? paidRows.reduce((s, r) => s + Number(r.amount_inr || 0), 0)
        : data?.paid_earnings ?? 0)
  );

  const progressBase = Math.max(readyForPayoutTotal + pendingSettlementTotal + paidTotal, 1);
  const readyProgressPct = readyForPayoutTotal > 0 ? Math.min(100, Math.round((readyForPayoutTotal / progressBase) * 100)) : 0;

  const rankLabel =
    paidTotal > 50000
      ? "Diamond"
      : paidTotal > 20000
      ? "Platinum"
      : paidTotal > 10000
      ? "Gold"
      : paidTotal > 3000
      ? "Silver"
      : paidTotal > 0
      ? "Bronze"
      : "Unranked";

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
    <div className="ed-balance-wrap" data-testid="earnings-page">
      {/* 1. Balance Hero Card */}
      <section className="ed-card space-y-4" data-testid="stat-ready-payout">
        <div className="flex items-baseline gap-2.5 flex-wrap">
          <h2
            className="text-[32px] font-bold tracking-tight leading-none"
            data-testid="available-balance"
          >
            ₹{fmtDec(readyForPayoutTotal)}
          </h2>
          <span className="text-[13px]" style={{ color: "var(--ed-muted)" }}>
            available
          </span>
        </div>

        <div className="ed-progress-track">
          <div className="ed-progress-fill" style={{ width: `${readyProgressPct}%` }} />
        </div>

        <div className="flex items-center justify-between gap-2 text-[12.5px] flex-wrap">
          <span className="font-semibold" data-testid="pending-balance">
            ₹{fmt(pendingSettlementTotal)} pending settlement
          </span>
          <span style={{ color: "var(--ed-muted)" }}>
            {readyForPayoutTotal > 0 ? "Queued for direct UPI / Bank transfer" : "No pending transfer yet"}
          </span>
        </div>

        <p className="text-[12.5px]" style={{ color: "var(--ed-muted)" }}>
          Your earnings land here once your posts are approved.
        </p>

        <button
          type="button"
          className="ed-btn-cobalt w-full"
          onClick={() => navigate("/app/dashboard")}
          data-testid="find-campaign-btn"
        >
          Find a campaign
        </button>
      </section>

      {/* 2. Rank / Tier Card */}
      <button
        type="button"
        className="ed-rank-card"
        onClick={() => navigate("/app/profile")}
        data-testid="stat-lifetime-earnings"
      >
        <RankShieldIcon />
        <div className="flex-1 min-w-0">
          <p className="text-[15px] font-semibold leading-tight">{rankLabel}</p>
          <p className="text-[12.5px] mt-0.5" style={{ color: "var(--ed-muted)" }} data-testid="lifetime-earnings">
            ₹{fmt(paidTotal)} lifetime earnings
          </p>
        </div>
        <ChevronRight size={17} style={{ color: "var(--ed-muted)" }} className="shrink-0" />
      </button>

      {/* 3. How you get paid (UPI & Bank Transfer) */}
      <section className="ed-card space-y-4" data-testid="bank-details-card" ref={formRef}>
        <h3 className="text-[14.5px] font-semibold">How you get paid</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => selectMethod("UPI")}
            className={`ed-pay-tile ${bankForm.payout_method === "UPI" ? "active" : ""}`}
            data-testid="pay-tile-upi"
          >
            <div
              className="w-10 h-7 rounded-md flex items-center justify-center font-extrabold text-[10px] tracking-wider shrink-0"
              style={{ background: "#4C6EF5", color: "#FFFFFF" }}
            >
              UPI
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold leading-tight">UPI Transfer</p>
              <p className="text-[11px] truncate" style={{ color: "var(--ed-muted)" }}>
                GPay, PhonePe, Paytm, BHIM
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => selectMethod("BANK")}
            className={`ed-pay-tile ${bankForm.payout_method === "BANK" ? "active" : ""}`}
            data-testid="pay-tile-bank"
          >
            <div
              className="w-10 h-7 rounded-md flex items-center justify-center shrink-0"
              style={{ background: "var(--ed-elevated)", color: "var(--ed-text)", border: "1px solid var(--ed-border-strong)" }}
            >
              <Building2 size={15} />
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold leading-tight">Bank Transfer</p>
              <p className="text-[11px] truncate" style={{ color: "var(--ed-muted)" }}>
                IMPS / NEFT direct deposit
              </p>
            </div>
          </button>
        </div>

        {/* Saved Payout Destination */}
        {hasPayoutDetails && !isEditingBank ? (
          <div
            className="p-4 rounded-xl space-y-3"
            style={{ background: "var(--ed-elevated)", border: "1px solid var(--ed-border)" }}
            data-testid="payout-details-view"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-[11px]" style={{ color: "var(--ed-muted)" }}>
                  Saved destination · {data.payout_method}
                </span>
                <p className="text-[13.5px] font-semibold font-mono break-all select-all mt-0.5">
                  {data.payout_method === "UPI"
                    ? data.upi_id || data.bank_details?.upi_id
                    : `${data.bank_name} · ${data.bank_account_number}`}
                </p>
              </div>
              <span className="ed-chip ed-chip-success" data-testid="verified-badge">
                <Check size={11} strokeWidth={3} /> Saved
              </span>
            </div>

            <button
              type="button"
              onClick={() => setIsEditingBank(true)}
              className="ed-btn-ghost w-full"
              data-testid="edit-payout-btn"
            >
              Update payout destination
            </button>
          </div>
        ) : (
          <form onSubmit={handleSaveBank} className="space-y-3.5 pt-2 border-t" style={{ borderColor: "var(--ed-border)" }}>
            <div className="flex items-center gap-5 text-[13px]">
              <label className="flex items-center gap-2 cursor-pointer font-medium">
                <input
                  type="radio"
                  name="payout_method"
                  value="UPI"
                  checked={bankForm.payout_method === "UPI"}
                  onChange={(e) => setBankForm({ ...bankForm, payout_method: e.target.value })}
                  data-testid="payout-method-upi"
                />
                <span>UPI</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer font-medium">
                <input
                  type="radio"
                  name="payout_method"
                  value="BANK"
                  checked={bankForm.payout_method === "BANK"}
                  onChange={(e) => setBankForm({ ...bankForm, payout_method: e.target.value })}
                  data-testid="payout-method-bank"
                />
                <span>Bank Transfer</span>
              </label>
            </div>

            {bankForm.payout_method === "UPI" ? (
              <>
                <p className="text-[12px]" style={{ color: "var(--ed-cobalt-light)" }} data-testid="upi-helper-text">
                  UPI is recommended for faster direct INR payouts with zero deduction.
                </p>
                <label className="block space-y-1">
                  <span className="text-[11.5px] font-medium" style={{ color: "var(--ed-muted)" }}>
                    UPI ID
                  </span>
                  <input
                    type="text"
                    value={bankForm.upi_id}
                    onChange={(e) => setBankForm({ ...bankForm, upi_id: e.target.value })}
                    placeholder="yourname@okhdfc"
                    className="ed-input font-mono"
                    data-testid="upi-id-input"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11.5px] font-medium" style={{ color: "var(--ed-muted)" }}>
                    Confirm UPI ID
                  </span>
                  <input
                    type="text"
                    value={confirmUpiId}
                    onChange={(e) => setConfirmUpiId(e.target.value)}
                    placeholder="Re-enter your UPI ID"
                    className="ed-input font-mono"
                    data-testid="confirm-upi-id-input"
                  />
                </label>
              </>
            ) : (
              <>
                <label className="block space-y-1">
                  <span className="text-[11.5px] font-medium" style={{ color: "var(--ed-muted)" }}>
                    Bank Name
                  </span>
                  <select
                    value={bankForm.bank_name}
                    onChange={(e) => setBankForm({ ...bankForm, bank_name: e.target.value })}
                    className="ed-input"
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
                <label className="block space-y-1">
                  <span className="text-[11.5px] font-medium" style={{ color: "var(--ed-muted)" }}>
                    Account Holder Name
                  </span>
                  <input
                    type="text"
                    value={bankForm.bank_account_name}
                    onChange={(e) => setBankForm({ ...bankForm, bank_account_name: e.target.value })}
                    placeholder="Name as in bank record"
                    className="ed-input"
                    data-testid="bank-account-name-input"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11.5px] font-medium" style={{ color: "var(--ed-muted)" }}>
                    Account Number
                  </span>
                  <input
                    type="text"
                    value={bankForm.bank_account_number}
                    onChange={(e) => setBankForm({ ...bankForm, bank_account_number: e.target.value })}
                    placeholder="Account number"
                    className="ed-input font-mono"
                    data-testid="bank-account-number-input"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11.5px] font-medium" style={{ color: "var(--ed-muted)" }}>
                    Confirm Account Number
                  </span>
                  <input
                    type="text"
                    value={confirmBankAccountNumber}
                    onChange={(e) => setConfirmBankAccountNumber(e.target.value)}
                    placeholder="Re-enter account number"
                    className="ed-input font-mono"
                    data-testid="confirm-bank-account-number-input"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11.5px] font-medium" style={{ color: "var(--ed-muted)" }}>
                    IFSC Code
                  </span>
                  <input
                    type="text"
                    value={bankForm.bank_ifsc}
                    onChange={(e) => setBankForm({ ...bankForm, bank_ifsc: e.target.value })}
                    placeholder="e.g. HDFC0001234"
                    className="ed-input font-mono"
                    data-testid="bank-ifsc-input"
                  />
                </label>
              </>
            )}

            <div className="flex gap-2.5 pt-1">
              {hasPayoutDetails && (
                <button
                  type="button"
                  onClick={() => setIsEditingBank(false)}
                  className="ed-btn-ghost flex-1"
                  data-testid="cancel-payout-btn"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                className="ed-btn-cobalt flex-1"
                data-testid="save-bank-btn"
              >
                {saving ? "Saving…" : "Save payout destination"}
              </button>
            </div>

            {message && (
              <p
                className="text-xs font-medium text-center p-2.5 rounded-lg"
                style={{
                  background: message.err ? "var(--ed-danger-soft)" : "var(--ed-success-soft)",
                  color: message.err ? "var(--ed-danger)" : "var(--ed-success)",
                }}
                data-testid="bank-msg"
              >
                {message.text}
              </p>
            )}
          </form>
        )}

        <p className="text-[11.5px]" style={{ color: "var(--ed-muted)" }}>
          0% payout deduction. Settlements are sent directly to your saved UPI ID or Indian bank account.
        </p>
      </section>

      {/* 4. Payout Ledger */}
      <section className="ed-card space-y-4" data-testid="earnings-history">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h3 className="text-[14.5px] font-semibold">Payout Ledger</h3>
          <div className="ed-cat-tabs" style={{ gap: 14 }}>
            {[
              { key: "ALL", label: "All" },
              { key: "PENDING", label: "Pending" },
              { key: "READY", label: "Ready" },
              { key: "PAID", label: "Paid" },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveBucket(tab.key)}
                className={`ed-cat-tab ${activeBucket === tab.key ? "active" : ""}`}
                style={{ padding: "5px 2px", fontSize: 12 }}
                data-testid={`ledger-filter-${tab.key.toLowerCase()}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {visibleItems.length === 0 ? (
          <div className="py-10 text-center space-y-2" data-testid="no-earnings-message">
            <Receipt size={26} className="mx-auto" style={{ color: "var(--ed-muted)" }} />
            <p className="text-[13.5px] font-semibold">No payout entries yet</p>
            <p className="text-[12px]" style={{ color: "var(--ed-muted)" }}>
              Approved campaign rewards and UTR receipts appear here automatically.
            </p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {visibleItems.map((item) => {
              const isPaid = item.bucket === "PAID";
              const isReady = item.bucket === "READY";
              return (
                <li
                  key={`${item.bucket}-${item.id}`}
                  className="p-3.5 rounded-xl flex items-center justify-between gap-3 flex-wrap"
                  style={{ background: "var(--ed-elevated)", border: "1px solid var(--ed-border)" }}
                  data-testid={`payout-item-${item.id}`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`ed-chip ${
                          isPaid ? "ed-chip-success" : isReady ? "ed-chip-cobalt" : "ed-chip-muted"
                        }`}
                      >
                        {isPaid ? (
                          <Check size={10} strokeWidth={3} />
                        ) : isReady ? (
                          <ShieldCheck size={10} />
                        ) : (
                          <Clock size={10} />
                        )}
                        {item.label}
                      </span>
                      {item.timestamp && (
                        <span className="text-[11px]" style={{ color: "var(--ed-muted)" }}>
                          {fmtDate(item.timestamp)}
                        </span>
                      )}
                    </div>
                    <p className="text-[13.5px] font-semibold truncate">{item.title}</p>
                    {isPaid && item.utr && (
                      <p className="text-[11.5px] font-mono" style={{ color: "var(--ed-muted)" }} data-testid={`payout-utr-${item.id}`}>
                        UTR:{" "}
                        <span className="select-all font-semibold" style={{ color: "var(--ed-cobalt-light)" }}>
                          {item.utr}
                        </span>
                      </p>
                    )}
                  </div>

                  <p className="text-[16px] font-bold shrink-0">₹{fmt(item.amount)}</p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
