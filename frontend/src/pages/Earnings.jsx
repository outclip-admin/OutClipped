import React, { useEffect, useState, useRef } from "react";
import { getEarnings, saveBankDetails, getWithdrawals, cashout, verifyAccount, calculateFees } from "@/lib/api";
import { Wallet as WalletIcon, ArrowUpRight, Receipt, CheckCircle2, AlertCircle, Check, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtDate = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" }) +
         " · " + d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
};

export default function Earnings() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [withdrawals, setWithdrawals] = useState([]);
  const [withdrawAmt, setWithdrawAmt] = useState("");
  const [withdrawError, setWithdrawError] = useState(null);
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [withdrawalSubmitted, setWithdrawalSubmitted] = useState(null);
  const [selectedReceipt, setSelectedReceipt] = useState(null);
  const [isEditingBank, setIsEditingBank] = useState(false);
  const [showWithdrawDrawer, setShowWithdrawDrawer] = useState(false);
  const [confirmUpiId, setConfirmUpiId] = useState("");
  const [confirmBankAccountNumber, setConfirmBankAccountNumber] = useState("");
  const [showWithdrawConfirm, setShowWithdrawConfirm] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState("UPI");
  const [upiFees, setUpiFees] = useState(null);
  const [bankFees, setBankFees] = useState(null);
  const [selectedFees, setSelectedFees] = useState(null);
  const [loadingFees, setLoadingFees] = useState(false);

  useEffect(() => {
    if (data?.payout_method) {
      setSelectedMethod(data.payout_method);
    }
  }, [data]);

  useEffect(() => {
    const amt = parseFloat(withdrawAmt);
    if (!amt || amt <= 0) {
      setUpiFees(null);
      setBankFees(null);
      setSelectedFees(null);
      return;
    }

    const delayDebounce = setTimeout(async () => {
      setLoadingFees(true);
      try {
        const [upi, bank] = await Promise.all([
          calculateFees(amt, "UPI"),
          calculateFees(amt, "BANK")
        ]);
        setUpiFees(upi);
        setBankFees(bank);
        setSelectedFees(selectedMethod === "UPI" ? upi : bank);
      } catch (err) {
        console.error("Failed to calculate fees:", err);
      } finally {
        setLoadingFees(false);
      }
    }, 300);

    return () => clearTimeout(delayDebounce);
  }, [withdrawAmt, selectedMethod]);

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
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);

  const timer300 = useRef(null);
  const timer5000 = useRef(null);

  const load = async () => {
    if (timer300.current) clearTimeout(timer300.current);
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowSkeleton(false);
    setShowTimeout(false);
    setError(null);

    timer300.current = setTimeout(() => {
      setShowSkeleton(true);
    }, 300);

    timer5000.current = setTimeout(() => {
      setShowTimeout(true);
    }, 5000);

    try {
      const [res, withdrawalsRes] = await Promise.all([
        getEarnings(),
        getWithdrawals()
      ]);
      setData(res);
      setWithdrawals(withdrawalsRes || []);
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
      console.error(e);
      setError("Failed to load earnings data. Please try again.");
    } finally {
      if (timer300.current) clearTimeout(timer300.current);
      if (timer5000.current) clearTimeout(timer5000.current);
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    return () => {
      if (timer300.current) clearTimeout(timer300.current);
      if (timer5000.current) clearTimeout(timer5000.current);
    };
  }, []);

  const handleSaveBank = async (e) => {
    e.preventDefault();
    
    // Validation
    let finalForm = { ...bankForm };
    if (bankForm.payout_method === "UPI") {
      if (!bankForm.upi_id || !bankForm.upi_id.trim()) {
        setMessage({ err: true, text: "UPI ID is required." });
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
    setMessage(null);
    try {
      await saveBankDetails(finalForm);
      const successText = bankForm.payout_method === "UPI" ? "UPI details saved" : "Bank details saved";
      localStorage.setItem("payout_updated_at", new Date().toISOString());
      setMessage({ err: false, text: successText });
      await load();
      setIsEditingBank(false);
    } catch (err) {
      setMessage({ err: true, text: err.response?.data?.detail || "Failed to save payout details." });
    } finally {
      setSaving(false);
    }
  };

  const handleWithdraw = (e) => {
    e.preventDefault();
    setWithdrawError(null);

    const amtStr = withdrawAmt.trim();
    if (!amtStr) {
      setWithdrawError("Please enter an amount to withdraw.");
      return;
    }

    const amt = parseFloat(amtStr);
    if (isNaN(amt) || amt <= 0) {
      setWithdrawError("Amount must be a positive number greater than 0.");
      return;
    }

    if (amt < 100) {
      setWithdrawError("Minimum withdrawal amount is ₹100.");
      return;
    }

    if (amt > data.wallet_balance) {
      setWithdrawError(`Insufficient balance. Available: ₹${fmt(data.wallet_balance)}`);
      return;
    }

    setShowWithdrawConfirm(true);
  };

  const executeWithdrawal = async () => {
    const amt = parseFloat(withdrawAmt);
    setWithdrawBusy(true);
    setShowWithdrawConfirm(false);
    try {
      const res = await cashout({ amount: amt });
      if (res.ok) {
        setWithdrawalSubmitted(res.withdrawal);
        setWithdrawAmt("");
        toast({
          title: "Withdrawal Request Submitted",
          description: `Amount: ₹${fmt(amt)} | Status: Pending Approval`,
        });
        await load();
      } else {
        setWithdrawError(res.message || "Failed to process withdrawal.");
      }
    } catch (err) {
      console.error(err);
      let errMsg = "Failed to submit withdrawal request.";
      const detail = err.response?.data?.detail;
      if (typeof detail === "string") {
        errMsg = detail;
      } else if (Array.isArray(detail)) {
        errMsg = detail.map(d => d.msg || d.message).join(", ");
      } else if (detail && typeof detail === "object") {
        errMsg = detail.message || detail.msg || JSON.stringify(detail);
      } else if (err.response?.data?.message) {
        errMsg = err.response.data.message;
      }
      setWithdrawError(errMsg);
    } finally {
      setWithdrawBusy(false);
    }
  };

  if (loading) {
    if (showTimeout) {
      return (
        <div className="p-6 max-w-7xl mx-auto" data-testid="earnings-timeout">
          <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center animate-fade-in">
            <AlertCircle size={36} className="text-[#BF00FF] mb-3 animate-bounce" />
            <p className="font-display text-lg font-black text-black">Still loading... This is taking longer than expected.</p>
            <button onClick={load} className="oc-btn oc-btn-primary mt-4">Retry</button>
          </div>
        </div>
      );
    }
    if (showSkeleton) {
      return (
        <div className="p-6 max-w-7xl mx-auto space-y-8 animate-fade-in" data-testid="earnings-skeleton">
          {/* Header skeleton */}
          <div className="h-10 bg-gray-200 rounded w-1/4 oc-pulse" />

          {/* Stats grid skeleton */}
          <div className="grid md:grid-cols-3 gap-6">
            {[1, 2, 3].map(i => (
              <div key={i} className="oc-card oc-card-offset h-28 bg-[#F9F9F9] border-2 border-dashed border-gray-300 flex flex-col justify-between p-4">
                <div className="w-20 h-3 bg-gray-200 rounded oc-pulse" />
                <div className="w-28 h-8 bg-gray-200 rounded mt-2 oc-pulse" />
              </div>
            ))}
          </div>

          {/* Grid skeleton */}
          <div className="grid lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              {/* Payout history skeleton */}
              <div className="oc-card h-80 bg-[#F9F9F9] border-2 border-dashed border-gray-300 p-6 flex flex-col justify-between">
                <div className="space-y-4">
                  <div className="h-6 bg-gray-200 rounded w-1/4 oc-pulse" />
                  {[1, 2].map(i => (
                    <div key={i} className="flex justify-between border-b border-dashed border-gray-200 pb-4">
                      <div className="space-y-2 flex-1">
                        <div className="h-4 bg-gray-200 rounded w-1/3 oc-pulse" />
                        <div className="h-3 bg-gray-200 rounded w-1/4 oc-pulse" />
                      </div>
                      <div className="w-16 h-8 bg-gray-200 rounded oc-pulse" />
                    </div>
                  ))}
                </div>
              </div>

              {/* Withdrawal history skeleton */}
              <div className="oc-card h-80 bg-[#F9F9F9] border-2 border-dashed border-gray-300 p-6 flex flex-col justify-between">
                <div className="space-y-4">
                  <div className="h-6 bg-gray-200 rounded w-1/4 oc-pulse" />
                  {[1, 2].map(i => (
                    <div key={i} className="flex justify-between border-b border-dashed border-gray-200 pb-4">
                      <div className="space-y-2 flex-1">
                        <div className="h-4 bg-gray-200 rounded w-1/3 oc-pulse" />
                        <div className="h-3 bg-gray-200 rounded w-1/4 oc-pulse" />
                      </div>
                      <div className="w-16 h-8 bg-gray-200 rounded oc-pulse" />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-6">
              {/* Withdraw funds skeleton */}
              <div className="oc-card h-64 bg-[#F9F9F9] border-2 border-dashed border-gray-300 p-6 flex flex-col justify-between">
                <div className="space-y-4">
                  <div className="h-6 bg-gray-200 rounded w-1/3 oc-pulse" />
                  <div className="h-10 bg-gray-200 rounded w-full oc-pulse" />
                </div>
                <div className="h-10 bg-gray-200 rounded w-full mt-4 oc-pulse" />
              </div>

              {/* Payout details skeleton */}
              <div className="oc-card h-80 bg-[#F9F9F9] border-2 border-dashed border-gray-300 p-6 flex flex-col justify-between">
                <div className="space-y-4">
                  <div className="h-6 bg-gray-200 rounded w-1/3 oc-pulse" />
                  <div className="h-10 bg-gray-200 rounded w-full oc-pulse" />
                </div>
                <div className="h-10 bg-gray-200 rounded w-full mt-4 oc-pulse" />
              </div>
            </div>
          </div>
        </div>
      );
    }
    return <div className="h-96" />; // zero layout shift spacer
  }

  if (error) {
    return (
      <div className="p-6 max-w-7xl mx-auto" data-testid="earnings-error">
        <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center">
          <AlertCircle size={36} className="text-[#BF00FF] mb-3" />
          <p className="font-display text-lg font-black text-black">{error}</p>
          <button onClick={load} className="oc-btn oc-btn-primary mt-4">Retry</button>
        </div>
      </div>
    );
  }

  const hasPayoutDetails = data && (
    (data.payout_method === "UPI" && data.upi_id) ||
    (data.payout_method === "BANK" && data.bank_account_number)
  );

  const isVerified = data?.bank_details?.verified === true;
  const methodMismatch = data && selectedMethod !== data.payout_method;

  const ledger = [];
  if (withdrawals) {
    withdrawals.forEach(w => {
      const isVerification = w.amount === 1;
      ledger.push({
        id: w.withdrawal_id || w.request_id,
        type: isVerification ? "VERIFICATION" : "WITHDRAWAL",
        amount: w.amount,
        status: w.status,
        timestamp: w.created_at || w.date,
        details: isVerification ? "Account Verification Check" : `Withdrawal Transfer (${w.method || "UPI"})`,
        reference: w.reference_number || w.payment_reference || "—",
        raw: w
      });
    });
  }
  if (data && data.history) {
    data.history.forEach(tx => {
      ledger.push({
        id: tx.participation_id,
        type: "SETTLEMENT",
        amount: tx.payout_amount,
        status: tx.payout_status === "PAID" ? "PAID" : "PENDING",
        timestamp: tx.paid_at || tx.created_at || new Date().toISOString(),
        details: `Settlement: ${tx.campaign_title}`,
        reference: tx.payment_reference || "—",
      });
    });
  }
  ledger.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  const hasActiveWithdrawal = withdrawals && withdrawals.some(w => 
    w.amount > 1.0 && (w.status === "Requested" || w.status === "Processing" || w.status === "PENDING" || w.status === "PROCESSING")
  );

  const withdrawAmountVal = parseFloat(withdrawAmt) || 0;

  return (
    <div data-testid="earnings-page" className="p-6 max-w-7xl mx-auto space-y-8">
      <header className="flex items-end justify-between flex-wrap gap-4 mb-4">
        <div>
          <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">MY FINANCES</p>
          <h1 className="font-display text-4xl md:text-5xl font-black mt-1">Earnings dashboard.</h1>
        </div>
      </header>

      {/* TOP GRID: WALLET HERO & STATS */}
      <div className="grid md:grid-cols-3 gap-6">
        
        {/* Available Balance */}
        <div className="oc-card bg-gradient-to-br from-[#0F0F10] to-[#1D1D20] border-2 border-black rounded-3xl p-6 text-white flex flex-col justify-between h-48 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] transition-all hover:translate-y-[-2px]">
          <div>
            <p className="font-mono text-[9px] tracking-[0.2em] text-gray-400 uppercase">AVAILABLE BALANCE</p>
            <h2 className="font-display text-3xl md:text-4xl font-black mt-2 text-[#2CFF05]" data-testid="available-balance">
              ₹ {fmt(data.wallet_balance)}
            </h2>
          </div>
          {hasActiveWithdrawal ? (
            <div className="text-[10px] md:text-xs text-red-400 font-bold font-mono bg-white/5 border border-white/10 p-2.5 rounded-xl flex items-center gap-1.5" data-testid="withdraw-in-progress-msg">
              <span>⚠️ You already have a withdrawal in progress.</span>
            </div>
          ) : (
            <button 
              onClick={() => setShowWithdrawDrawer(true)} 
              className="oc-btn bg-[#2CFF05] text-black border-2 border-black hover:bg-white transition-all text-xs font-black px-4 py-2 rounded-xl flex items-center justify-center gap-2 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
              data-testid="withdraw-hero-btn"
            >
              Withdraw Funds <ArrowUpRight size={14} />
            </button>
          )}
        </div>

        {/* Pending Balance */}
        <div className="oc-card bg-white border-2 border-black rounded-3xl p-6 text-black flex flex-col justify-center h-48 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]" data-testid="stat-pending-earnings">
          <AlertCircle size={24} className="text-[#BF00FF]" />
          <p className="font-mono text-[10px] tracking-[0.25em] mt-3 uppercase text-zinc-500 font-bold">PENDING BALANCE</p>
          <p className="font-display text-3xl font-black mt-1" data-testid="pending-balance">
            ₹ {fmt(data.pending_settlement || data.pending_earnings)}
          </p>
        </div>

        {/* Total Lifetime Earnings */}
        <div className="oc-card bg-white border-2 border-black rounded-3xl p-6 text-black flex flex-col justify-center h-48 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]" data-testid="stat-lifetime-earnings">
          <WalletIcon size={24} className="text-[#2CFF05]" />
          <p className="font-mono text-[10px] tracking-[0.25em] mt-3 uppercase text-zinc-500 font-bold">TOTAL LIFETIME EARNINGS</p>
          <p className="font-display text-3xl font-black mt-1" data-testid="lifetime-earnings">
            ₹ {fmt(data.total_earnings)}
          </p>
        </div>

      </div>

      {/* LOWER GRID: HISTORY & ACCOUNT */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <div className="oc-card" data-testid="earnings-history">
            <h2 className="font-display text-2xl font-black mb-4">Wallet ledger</h2>
            {(!ledger || ledger.length === 0) ? (
              <div className="text-center py-12 border-2 border-dashed border-[#2D2D2D] rounded-lg" data-testid="no-earnings-message">
                <Receipt size={32} className="mx-auto text-[#2D2D2D]" />
                <p className="font-display text-lg font-black mt-3">No withdrawals yet.</p>
                <p className="text-sm text-[#2D2D2D] mt-1">Your withdrawal requests will appear here.</p>
              </div>
            ) : (
              <ul className="space-y-3">
                {ledger.map((item) => {
                  const isVerification = item.type === "VERIFICATION";
                  const isWithdrawal = item.type === "WITHDRAWAL";
                  const isSettlement = item.type === "SETTLEMENT";

                  const isPaid = item.status === "Paid" || item.status === "PAID";
                  const isFailed = item.status === "Failed" || item.status === "REJECTED";
                  const isProcessing = item.status === "Processing";
                  const isRequested = item.status === "Requested" || item.status === "PENDING";

                  return (
                    <li
                      key={item.id}
                      className="border-2 border-black rounded-lg p-4 flex flex-wrap items-center justify-between gap-4 bg-white"
                      data-testid={`payout-item-${item.id}`}
                    >
                      <div className="flex-1 min-w-[200px]">
                        <div className="flex items-center gap-2 mb-2">
                          <span
                            className="font-mono text-[9px] font-bold px-2 py-0.5 rounded border border-black uppercase"
                            style={{
                              background: isSettlement ? "#2CFF05" : isVerification ? "#BF00FF" : "#000",
                              color: isSettlement ? "#000" : "#fff",
                            }}
                          >
                            {item.type}
                          </span>
                          <span className="text-xs text-gray-500 font-mono">{fmtDate(item.timestamp)}</span>
                        </div>

                        {isVerification && (
                          <div className="space-y-1">
                            <p className="font-display font-black text-lg text-black">Verification Transaction</p>
                            <p className="text-xs text-gray-500">{item.details}</p>
                            <div className="text-xs text-[#2D2D2D] font-mono mt-1">
                              <div><span className="text-gray-400">Status:</span> {item.status}</div>
                            </div>
                          </div>
                        )}

                        {isWithdrawal && (
                          <div className="space-y-1">
                            <p className="font-display font-black text-lg text-black">Withdrawal Request</p>
                            <p className="text-xs text-gray-500">Transfer to Payout Account</p>
                            <div className="text-xs text-[#2D2D2D] font-mono mt-1">
                              <div><span className="text-gray-400">Status:</span> {item.status}</div>
                              {item.reference && (
                                <div><span className="text-gray-400">UTR:</span> <span className="font-bold text-[#BF00FF]">{item.reference}</span></div>
                              )}
                            </div>
                          </div>
                        )}

                        {isSettlement && (
                          <div className="space-y-1">
                            <p className="font-display font-black text-lg text-black">Settlement Payout</p>
                            <p className="text-xs text-gray-500">{item.details}</p>
                            {item.reference && (
                              <div className="text-xs font-mono text-gray-400 mt-1">UTR: <span className="text-[#BF00FF] font-bold">{item.reference}</span></div>
                            )}
                          </div>
                        )}
                        {item.type !== "SETTLEMENT" && item.raw && (
                          <button
                            onClick={() => setSelectedReceipt(item.raw)}
                            className="text-[10px] font-bold text-[#BF00FF] hover:underline mt-2 flex items-center gap-1 font-mono uppercase"
                            data-testid={`view-receipt-btn-${item.id}`}
                          >
                            View Receipt <ArrowUpRight size={11} />
                          </button>
                        )}
                      </div>

                      <div className="text-right">
                        <p className={`font-display font-black text-2xl ${isSettlement ? "text-[#2CFF05]" : "text-black"}`}>
                          {isSettlement ? "+" : "-"} ₹{fmt(item.amount)}
                        </p>
                        <span
                          className="oc-chip mt-1.5 inline-block font-mono text-[9px] uppercase font-bold text-center"
                          style={{
                            background: isPaid ? "#2CFF05" : isFailed ? "#FF0000" : isProcessing ? "#3B82F6" : "#BF00FF",
                            color: isPaid ? "#000" : "#fff",
                            minWidth: "60px",
                            padding: "2px 6px"
                          }}
                        >
                          {item.status}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="space-y-6">
          {/* PAYOUT DETAILS CARD */}
          <div className="oc-card" data-testid="bank-details-card">
            <h2 className="font-display text-2xl font-black mb-1">Payout details</h2>
            <p className="text-xs text-[#2D2D2D] mb-4">Payouts are manually wired directly upon campaign completion.</p>

            {hasPayoutDetails && !isEditingBank ? (
              <div className="space-y-4 py-2 text-sm" data-testid="payout-details-view">
                <div className="border-2 border-black rounded-lg p-4 bg-gray-50 space-y-3">
                  <div className="flex justify-between items-start">
                    <div>
                      <span className="font-mono text-[10px] tracking-[0.2em] text-gray-400 block uppercase">Payout Method</span>
                      <span className="font-bold font-display text-lg">{data.payout_method}</span>
                    </div>

                    {isVerified ? (
                      <span className="bg-[#2CFF05] text-black border border-black font-mono text-[9px] font-bold px-2 py-0.5 rounded-full uppercase" data-testid="verified-badge">
                        ✓ Verified
                      </span>
                    ) : (
                      <span className="bg-red-500 text-white border border-black font-mono text-[9px] font-bold px-2 py-0.5 rounded-full uppercase" data-testid="unverified-badge">
                        Unverified
                      </span>
                    )}
                  </div>
                  
                  <div>
                    <span className="font-mono text-[10px] tracking-[0.2em] text-gray-400 block uppercase">Details</span>
                    <div className="flex items-center gap-1.5 font-bold font-mono text-[#2D2D2D] text-sm mt-1">
                      <span className="text-[#2CFF05]">✓</span>
                      <span>{data.payout_method === "UPI" ? data.upi_id : `${data.bank_name} · ${data.bank_account_number}`}</span>
                    </div>
                  </div>
                </div>

                {!isVerified && (
                  <button
                    onClick={async () => {
                      setWithdrawBusy(true);
                      try {
                        const res = await verifyAccount();
                        if (res.ok) {
                          toast({
                            title: "Verification Successful",
                            description: "₹1 deducted. Payout account verified.",
                          });
                          await load();
                        } else {
                          toast({
                            title: "Verification Failed",
                            description: res.message || "Failed to verify account.",
                            variant: "destructive",
                          });
                        }
                      } catch (err) {
                        console.error(err);
                        let errMsg = "Failed to verify payout account.";
                        const detail = err.response?.data?.detail;
                        if (typeof detail === "string") {
                          errMsg = detail;
                        } else if (Array.isArray(detail)) {
                          errMsg = detail.map(d => d.msg || d.message).join(", ");
                        } else if (detail && typeof detail === "object") {
                          errMsg = detail.message || detail.msg || JSON.stringify(detail);
                        } else if (err.response?.data?.message) {
                          errMsg = err.response.data.message;
                        }
                        toast({
                          title: "Verification Error",
                          description: errMsg,
                          variant: "destructive",
                        });
                      } finally {
                        setWithdrawBusy(false);
                      }
                    }}
                    disabled={withdrawBusy}
                    className="oc-btn bg-black text-white w-full text-xs font-black py-2 rounded-xl mt-2 border-2 border-black hover:bg-[#2D2D2D] shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] disabled:opacity-50"
                    data-testid="verify-btn"
                  >
                    {withdrawBusy ? "Processing..." : "Verify Account (Deduct ₹1)"}
                  </button>
                )}

                <button 
                  onClick={() => setIsEditingBank(true)} 
                  className="oc-btn oc-btn-ghost w-full text-xs font-black uppercase tracking-wider"
                  data-testid="edit-payout-btn"
                >
                  Edit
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
                      💡 UPI is recommended for faster payouts.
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

                <button type="submit" disabled={saving} className="oc-btn oc-btn-primary w-full" data-testid="save-bank-btn">
                  {saving ? "Saving…" : "Save payout details"}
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
                    className={`font-mono text-[11px] tracking-[0.1em] mt-2 ${
                      message.err ? "text-[#BF00FF]" : "text-[#2CFF05] bg-black p-2 rounded text-center"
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

      {/* WITHDRAW MODAL DRAWER */}
      {showWithdrawDrawer && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white border-2 border-black rounded-3xl p-6 md:p-8 w-full max-w-md shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] relative animate-scale-up" data-testid="withdraw-funds-card">
            <button 
              onClick={() => {
                setShowWithdrawDrawer(false);
                setWithdrawalSubmitted(null);
                setWithdrawError(null);
              }}
              className="absolute right-4 top-4 w-8 h-8 rounded-full border-2 border-black flex items-center justify-center hover:bg-[#F3F4F6] text-black"
            >
              <X size={16} />
            </button>

            {!hasPayoutDetails ? (
              <div className="space-y-4 py-4 text-center">
                <AlertCircle className="mx-auto text-red-500" size={48} />
                <h3 className="font-display text-xl font-black text-black">Payout Details Required</h3>
                <p className="text-sm text-gray-500">Please configure your payout details first before requesting a withdrawal.</p>
                <button
                  onClick={() => {
                    setShowWithdrawDrawer(false);
                    setIsEditingBank(true);
                  }}
                  className="oc-btn oc-btn-primary w-full text-xs"
                >
                  Configure Payout Details
                </button>
              </div>
            ) : !isVerified ? (
              <div className="space-y-4 py-4 text-center">
                <AlertCircle className="mx-auto text-[#BF00FF]" size={48} />
                <h3 className="font-display text-xl font-black text-black">Verification Required</h3>
                <p className="text-sm text-gray-500">
                  Your payout details must be verified before making a withdrawal. A test transfer of ₹1 will be deducted from your wallet to verify the account.
                </p>
                {withdrawError && (
                  <p className="text-[#FF0000] text-xs font-mono font-bold mt-1" data-testid="withdraw-error">
                    ⚠️ {withdrawError}
                  </p>
                )}
                <button
                  onClick={async () => {
                    setWithdrawBusy(true);
                    setWithdrawError(null);
                    try {
                      const res = await verifyAccount();
                      if (res.ok) {
                        toast({
                          title: "Verification Successful",
                          description: "₹1 deducted. Payout account verified.",
                        });
                        await load();
                      } else {
                        setWithdrawError(res.message || "Failed to verify account.");
                      }
                    } catch (err) {
                      console.error(err);
                      setWithdrawError(err.response?.data?.detail || "Failed to verify payout account.");
                    } finally {
                      setWithdrawBusy(false);
                    }
                  }}
                  disabled={withdrawBusy}
                  className="oc-btn oc-btn-primary w-full text-xs"
                  data-testid="verify-btn"
                >
                  {withdrawBusy ? "Verifying..." : "Verify & Proceed (Deduct ₹1)"}
                </button>
              </div>
            ) : withdrawalSubmitted ? (
              <div className="space-y-4 py-4" data-testid="withdrawal-success-ui">
                <div className="text-center">
                  <div className="mx-auto w-12 h-12 rounded-full bg-[#2CFF05] flex items-center justify-center border-2 border-black mb-2">
                    <Check className="text-black" size={24} />
                  </div>
                  <h3 className="font-display text-xl font-black text-black">Withdrawal Request Submitted</h3>
                </div>

                <div className="border-4 border-black rounded-2xl p-4 bg-gray-50 space-y-2 text-xs font-mono text-black relative">
                  <div className="flex justify-between border-b-2 border-dashed border-black/10 pb-2">
                    <span className="font-bold text-gray-500">WITHDRAWAL RECEIPT</span>
                    <span className="font-bold text-black font-sans uppercase">OutClipped</span>
                  </div>
                  <div className="flex justify-between font-mono">
                    <span className="text-gray-500">Request ID:</span>
                    <span className="font-bold text-black break-all">{withdrawalSubmitted.request_id || withdrawalSubmitted.withdrawal_id}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">User:</span>
                    <span className="font-bold text-black">{user?.username || user?.email || "Editor"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Amount:</span>
                    <span className="font-bold text-black">₹{fmt(withdrawalSubmitted.amount)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Charges:</span>
                    <span className="font-bold text-black">₹{(withdrawalSubmitted.transfer_charge || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">GST:</span>
                    <span className="font-bold text-black">₹{(withdrawalSubmitted.gst || 0).toFixed(2)}</span>
                  </div>
                  <hr className="border-black/10 border-dashed" />
                  <div className="flex justify-between text-sm font-black font-sans">
                    <span className="text-black">Net Amount:</span>
                    <span className="text-[#BF00FF]">₹{(withdrawalSubmitted.net_amount || withdrawalSubmitted.amount).toFixed(2)}</span>
                  </div>
                  <hr className="border-black/10 border-dashed" />
                  <div className="flex justify-between">
                    <span className="text-gray-500">Method:</span>
                    <span className="font-bold text-black">{withdrawalSubmitted.method || withdrawalSubmitted.payout_method || "UPI"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Date:</span>
                    <span className="font-bold text-black">{fmtDate(withdrawalSubmitted.date || withdrawalSubmitted.created_at)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Status:</span>
                    <span className="font-bold text-black uppercase">{withdrawalSubmitted.status}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Reference ID:</span>
                    <span className="font-bold text-black">{withdrawalSubmitted.reference_number || withdrawalSubmitted.payment_reference || "—"}</span>
                  </div>
                </div>

                <button
                  onClick={() => {
                    setWithdrawalSubmitted(null);
                    setShowWithdrawDrawer(false);
                  }}
                  className="oc-btn oc-btn-primary w-full text-xs mt-2"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleWithdraw} className="space-y-4 text-sm text-black">
                <div>
                  <h3 className="font-display text-2xl font-black text-black mb-1">Withdraw Funds</h3>
                  <p className="text-xs text-gray-500">Submit a request to transfer funds to your payout account.</p>
                </div>

                <div className="border-2 border-black rounded-lg p-3 bg-gray-50 flex justify-between items-center">
                  <div>
                    <span className="font-mono text-[9px] text-gray-400 block uppercase">AVAILABLE BALANCE</span>
                    <span className="font-display text-xl font-black text-black">₹ {fmt(data.wallet_balance)}</span>
                  </div>
                  <WalletIcon size={24} className="text-[#2CFF05]" />
                </div>

                <label className="block">
                  <span className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D] block mb-1">AMOUNT (₹)</span>
                  <div className="relative">
                    <span className="absolute left-3 top-3 text-gray-500 font-bold">₹</span>
                    <input
                      type="number"
                      value={withdrawAmt}
                      onChange={(e) => setWithdrawAmt(e.target.value)}
                      placeholder="e.g. 5000"
                      className="w-full pl-8 p-3 border-2 border-black rounded-lg font-bold font-mono text-black"
                      data-testid="withdraw-amount-input"
                    />
                  </div>
                  {withdrawAmt && parseFloat(withdrawAmt) < 100 ? (
                    <span className="text-[10px] text-red-500 font-bold mt-1 block" data-testid="min-withdraw-validation">
                      ⚠️ Minimum withdrawal amount is ₹100
                    </span>
                  ) : (
                    <span className="text-[10px] text-gray-400 mt-1 block">Minimum withdrawal: ₹100</span>
                  )}
                </label>

                {withdrawAmountVal > 0 && (
                  <div className="space-y-2">
                    <span className="font-mono text-[9px] tracking-[0.2em] text-[#2D2D2D] block uppercase">WITHDRAWAL METHOD</span>
                    <div className="grid grid-cols-2 gap-4">
                      <label 
                        className={`border-2 border-black rounded-xl p-3 flex flex-col cursor-pointer transition-all ${
                          selectedMethod === "UPI" ? "bg-[#2CFF05]/10 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]" : "bg-white hover:bg-gray-50"
                        }`}
                        data-testid="withdraw-method-option-upi"
                      >
                        <div className="flex items-center gap-2 font-bold text-black text-xs">
                          <input 
                            type="radio" 
                            name="selected_withdrawal_method" 
                            value="UPI"
                            checked={selectedMethod === "UPI"}
                            onChange={(e) => setSelectedMethod(e.target.value)}
                            className="w-4 h-4 accent-black"
                          />
                          <span>UPI</span>
                        </div>
                        <span className="text-[10px] text-gray-500 mt-1 font-mono">
                          {upiFees ? `Est. Charge: ₹${(upiFees.transfer_charge + upiFees.gst).toFixed(2)}` : "Est. Charge: —"}
                        </span>
                      </label>

                      <label 
                        className={`border-2 border-black rounded-xl p-3 flex flex-col cursor-pointer transition-all ${
                          selectedMethod === "BANK" ? "bg-[#2CFF05]/10 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]" : "bg-white hover:bg-gray-50"
                        }`}
                        data-testid="withdraw-method-option-bank"
                      >
                        <div className="flex items-center gap-2 font-bold text-black text-xs">
                          <input 
                            type="radio" 
                            name="selected_withdrawal_method" 
                            value="BANK"
                            checked={selectedMethod === "BANK"}
                            onChange={(e) => setSelectedMethod(e.target.value)}
                            className="w-4 h-4 accent-black"
                          />
                          <span>Bank Account (IMPS)</span>
                        </div>
                        <span className="text-[10px] text-gray-500 mt-1 font-mono">
                          {bankFees ? `Est. Charge: ₹${(bankFees.transfer_charge + bankFees.gst).toFixed(2)}` : "Est. Charge: —"}
                        </span>
                      </label>
                    </div>
                  </div>
                )}

                {withdrawAmountVal > 0 && selectedFees && (
                  <div className="border-2 border-black rounded-xl p-4 bg-gray-50 space-y-2 text-sm text-black">
                    <div className="flex justify-between items-center">
                      <span className="text-gray-600 font-medium">Withdrawal Amount</span>
                      <span className="font-bold font-mono">₹{fmt(selectedFees.withdrawal_amount)}</span>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-gray-500">Razorpay Transfer Charges</span>
                      <span className="font-mono text-gray-700">₹{selectedFees.transfer_charge.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-gray-500">GST on Transfer Charges</span>
                      <span className="font-mono text-gray-700">₹{selectedFees.gst.toFixed(2)}</span>
                    </div>
                    <hr className="border-black/10 my-1" />
                    <div className="flex justify-between items-center font-bold text-base">
                      <span className="text-black">Amount You'll Receive</span>
                      <span className="font-black font-mono text-[#BF00FF]">₹{selectedFees.net_amount.toFixed(2)}</span>
                    </div>
                    
                    <div className="text-[10px] text-gray-500 leading-normal pt-1 border-t border-black/5 mt-2">
                      OutClipped does not charge any withdrawal fee. The above deduction is the payment processing charge collected by Razorpay for transferring funds to your account.
                    </div>
                  </div>
                )}

                {methodMismatch && (
                  <p className="text-[#FF0000] text-xs font-mono font-bold mt-1" data-testid="withdraw-method-mismatch-error">
                    ⚠️ The selected method ({selectedMethod === "UPI" ? "UPI" : "Bank Transfer"}) does not match your configured payout details. Please configure it first.
                  </p>
                )}

                {withdrawError && (
                  <p className="text-[#FF0000] text-xs font-mono font-bold mt-1" data-testid="withdraw-error">
                    ⚠️ {withdrawError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={withdrawBusy || methodMismatch || withdrawAmountVal < 100}
                  className="oc-btn oc-btn-primary w-full mt-2"
                  data-testid="request-withdrawal-btn"
                >
                  {withdrawBusy ? "Requesting..." : "Request Withdrawal"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {showWithdrawConfirm && selectedFees && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4 animate-fade-in" data-testid="confirm-withdrawal-modal">
          <div className="bg-white text-black w-full max-w-md rounded-3xl border-4 border-black overflow-hidden p-6 relative shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
            <h2 className="font-display text-2xl font-black mb-1">Confirm Withdrawal</h2>
            <p className="text-sm font-semibold text-zinc-700 mb-4">Please review your payout details and charges:</p>
            
            <div className="border-2 border-black rounded-xl p-4 bg-gray-50 space-y-2 text-sm text-black mb-6 font-mono">
              <div className="flex justify-between items-center">
                <span className="text-gray-600 font-medium">Withdrawal Amount</span>
                <span className="font-bold">₹{fmt(selectedFees.withdrawal_amount)}</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-gray-500">Razorpay Transfer Charges</span>
                <span className="text-gray-700">₹{selectedFees.transfer_charge.toFixed(2)}</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-gray-500">GST on Charges</span>
                <span className="text-gray-700">₹{selectedFees.gst.toFixed(2)}</span>
              </div>
              <hr className="border-black/10 my-1" />
              <div className="flex justify-between items-center font-bold text-base">
                <span className="text-black">Amount You'll Receive</span>
                <span className="text-[#BF00FF]">₹{selectedFees.net_amount.toFixed(2)}</span>
              </div>
              
              <div className="text-[10px] text-gray-500 leading-normal pt-2 border-t border-black/5 mt-2 font-sans font-semibold">
                OutClipped does not charge any withdrawal fee. The deduction shown above is charged by Razorpay for transferring your funds.
              </div>
            </div>

            <div className="flex gap-3 justify-end">
              <button 
                onClick={() => setShowWithdrawConfirm(false)} 
                className="oc-btn oc-btn-ghost flex-1 text-black font-bold border-2 border-black"
                data-testid="cancel-withdrawal-btn"
              >
                Cancel
              </button>
              <button 
                onClick={executeWithdrawal}
                disabled={withdrawBusy}
                className="oc-btn oc-btn-primary flex-1 font-bold text-black border-2 border-black bg-[#2CFF05] hover:bg-[#20bd03]"
                data-testid="confirm-withdrawal-btn"
              >
                {withdrawBusy ? "Processing..." : "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}
      {selectedReceipt && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4 animate-fade-in" data-testid="withdrawal-receipt-modal">
          <div className="bg-white text-black w-full max-w-md rounded-3xl border-4 border-black overflow-hidden p-6 relative shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
            <button 
              onClick={() => setSelectedReceipt(null)}
              className="absolute right-4 top-4 w-8 h-8 rounded-full border-2 border-black flex items-center justify-center hover:bg-[#F3F4F6] text-black"
              data-testid="close-receipt-modal-btn"
            >
              <X size={16} />
            </button>
            
            <h2 className="font-display text-2xl font-black mb-1">Withdrawal Receipt</h2>
            <p className="text-xs text-gray-500 mb-4">Permanent record of this transaction.</p>
            
            <div className="border-4 border-black rounded-2xl p-4 bg-gray-50 space-y-2 text-xs font-mono text-black relative mb-6">
              <div className="flex justify-between border-b-2 border-dashed border-black/10 pb-2">
                <span className="font-bold text-gray-500">TRANSACTION RECORD</span>
                <span className="font-bold text-black font-sans uppercase">OutClipped</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Request ID:</span>
                <span className="font-bold text-black break-all">{selectedReceipt.request_id || selectedReceipt.withdrawal_id}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">User:</span>
                <span className="font-bold text-black">{user?.username || user?.email || "Editor"}</span>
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
              <div className="flex justify-between">
                <span className="text-gray-500">Reference ID:</span>
                <span className="font-bold text-black">{selectedReceipt.reference_number || selectedReceipt.payment_reference || "—"}</span>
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
