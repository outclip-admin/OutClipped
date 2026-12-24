import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { useAuth } from "@/contexts/AuthContext";
import {
  getCampaign,
  publishCampaign,
  submitCampaignPaymentRef,
  getPaymentConfig,
  createRazorpayOrder,
  verifyRazorpayPayment,
} from "@/lib/api";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Check,
  Smartphone,
  ShieldCheck,
  CreditCard,
} from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));

const loadRazorpayScript = () => {
  if (typeof window !== "undefined" && window.Razorpay) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
};

export default function CampaignFunding() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [campaign, setCampaign] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [utrNumber, setUtrNumber] = useState("");
  const [utrError, setUtrError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [copiedField, setCopiedField] = useState(null);
  const [provider, setProvider] = useState(
    (process.env.REACT_APP_PAYMENT_PROVIDER || "direct_upi").toLowerCase()
  );
  const [razorpayError, setRazorpayError] = useState("");
  const [razorpayConfirmed, setRazorpayConfirmed] = useState(false);

  const loadCampaign = (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    getCampaign(id, { forceRefresh })
      .then((res) => {
        setCampaign(res);
        const existingUtr = res.payment_utr || res.funding_reference || "";
        if (res.status === "ACTIVE") {
          navigate(`/app/campaigns/${id}`, { replace: true });
        } else if (
          res.escrow_funded ||
          res.status === "PENDING_APPROVAL" ||
          (res.status === "AWAITING_FUNDING" && /^\d{12}$/.test(String(existingUtr).trim()))
        ) {
          setUtrNumber(String(existingUtr).trim());
          setSubmitted(true);
        } else if (existingUtr && /^\d{12}$/.test(String(existingUtr).trim())) {
          setUtrNumber(String(existingUtr).trim());
        }
      })
      .catch((err) => {
        console.error(err);
        setError("Failed to load campaign details.");
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    getPaymentConfig()
      .then((cfg) => {
        if (cfg?.provider) {
          setProvider(String(cfg.provider).toLowerCase());
        }
      })
      .catch(() => {});
    loadCampaign();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const copyValue = (key, val) => {
    navigator.clipboard.writeText(String(val));
    setCopiedField(key);
    setTimeout(() => setCopiedField(null), 1800);
  };

  if (loading) {
    return (
      <div className="max-w-lg mx-auto py-16 text-center text-[13.5px] text-[var(--muted)]">
        Loading campaign details…
      </div>
    );
  }

  if (error || !campaign) {
    return (
      <div
        className="cp-card p-10 max-w-lg mx-auto text-center space-y-4 my-12"
        data-testid="funding-error-container"
      >
        <AlertCircle className="mx-auto" size={28} style={{ color: "var(--accent)" }} />
        <p className="text-[15px] font-semibold text-[var(--text)]">
          {error || "Campaign not found"}
        </p>
        <button type="button" onClick={() => navigate(-1)} className="cp-btn-ghost">
          Go Back
        </button>
      </div>
    );
  }

  const campaignId = campaign.campaign_id || id;
  // done by freebuff: bounty_pool is the editor pool; the 15% platform fee is the rest of the creator's budget
  const bounty = Number(campaign.bounty_pool || 0);
  const fee = Number(campaign.platform_fee_amount != null ? campaign.platform_fee_amount : (bounty * 0.15) / 0.85);
  const totalPayable = Number((bounty + fee).toFixed(2));
  const upiId = process.env.REACT_APP_PLATFORM_UPI_ID || "outclipped@upi";
  const upiUri = `upi://pay?pa=${upiId}&pn=OutClipped&am=${totalPayable}&cu=INR&tn=${encodeURIComponent(
    "OutClipped " + campaignId
  )}`;

  const handlePay = async (e) => {
    e.preventDefault();
    setUtrError("");
    const cleanedUtr = (utrNumber || "").trim();
    if (!/^\d{12}$/.test(cleanedUtr)) {
      setUtrError("Please enter a valid 12-digit numeric UPI UTR.");
      return;
    }

    setBusy(true);
    try {
      // Transition DRAFT -> AWAITING_FUNDING first so submit-payment-ref accepts the UTR
      if (campaign.status === "DRAFT") {
        await publishCampaign(campaignId, cleanedUtr);
      }
      await submitCampaignPaymentRef(campaignId, cleanedUtr);
      const updated = await getCampaign(campaignId, { forceRefresh: true });
      setCampaign(updated);
      setUtrNumber(cleanedUtr);
      setSubmitted(true);
    } catch (err) {
      const detail = err?.response?.data?.detail;
      setUtrError(
        typeof detail === "string"
          ? detail
          : "Failed to submit UPI UTR. Please check the number and try again."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRazorpayPay = async () => {
    setRazorpayError("");
    setBusy(true);
    try {
      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        setRazorpayError(
          "Failed to load Razorpay checkout. Please check your connection and try again."
        );
        setBusy(false);
        return;
      }
      if (campaign.status === "DRAFT") {
        await publishCampaign(campaignId, "");
      }
      const order = await createRazorpayOrder(campaignId);
      const rzp = new window.Razorpay({
        key: order.key_id,
        amount: order.amount_paise,
        currency: order.currency || "INR",
        order_id: order.order_id,
        name: "OutClipped",
        description: campaign.title || "Campaign Funding",
        prefill: {
          name: user?.name || "",
          email: user?.email || "",
        },
        handler: async (response) => {
          try {
            await verifyRazorpayPayment(campaignId, {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });
            const updated = await getCampaign(campaignId, { forceRefresh: true });
            setCampaign(updated);
            setRazorpayConfirmed(true);
          } catch (err) {
            const detail = err?.response?.data?.detail;
            setRazorpayError(
              typeof detail === "string"
                ? detail
                : "Payment verification failed. Please contact support."
            );
          } finally {
            setBusy(false);
          }
        },
        modal: {
          ondismiss: () => {
            setBusy(false);
            setRazorpayError("Payment cancelled. You can retry anytime.");
          },
        },
      });
      rzp.on("payment.failed", (resp) => {
        setBusy(false);
        setRazorpayError(resp?.error?.description || "Payment failed. Please try again.");
      });
      rzp.open();
    } catch (err) {
      const detail = err?.response?.data?.detail;
      setRazorpayError(typeof detail === "string" ? detail : "Failed to initiate Razorpay checkout.");
      setBusy(false);
    }
  };

  if (razorpayConfirmed) {
    return (
      <div
        className="max-w-lg mx-auto py-10"
        data-testid="campaign-funding-razorpay-confirmed"
      >
        <div className="cp-card text-center space-y-4 p-8">
          <div
            className="inline-flex items-center gap-2 px-3 py-1 rounded-full border text-[12px] font-semibold"
            style={{
              color: "var(--success)",
              borderColor: "var(--success)",
              background: "transparent",
            }}
            data-testid="razorpay-confirmed-badge"
          >
            <ShieldCheck size={14} /> Funding Confirmed — Pending Admin Approval
          </div>
          <CheckCircle2 className="mx-auto" size={44} style={{ color: "var(--success)" }} />
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text)]">
            Funding Confirmed
          </h1>
          <p className="text-[13.5px] text-[var(--muted)] leading-relaxed">
            Your payment for <strong className="text-[var(--text)]">{campaign.title}</strong> has
            been verified. Your campaign is now queued for admin approval and activation.
          </p>

          <div className="border border-[var(--border)] bg-[var(--bg)] rounded-[12px] p-4 text-left text-[12.5px] space-y-2">
            <div className="flex justify-between gap-2">
              <span className="text-[var(--muted)]">Campaign ID</span>
              <span className="font-mono font-semibold text-[var(--text)] select-all">
                {campaignId}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--muted)]">Amount paid</span>
              <span className="font-semibold text-[var(--text)]">₹{fmt(totalPayable)}</span>
            </div>
            {campaign.funding_reference && (
              <div className="flex justify-between gap-2">
                <span className="text-[var(--muted)]">Payment ref</span>
                <span className="font-mono font-semibold text-[var(--text)] select-all">
                  {campaign.funding_reference}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => navigate(`/app/campaigns/${campaignId}`)}
              className="cp-btn-primary flex-1"
            >
              View Campaign
            </button>
            <button
              type="button"
              onClick={() => navigate("/app/campaigns")}
              className="cp-btn-ghost flex-1"
            >
              All Campaigns
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="max-w-lg mx-auto py-10" data-testid="campaign-funding-submitted">
        <div className="cp-card text-center space-y-4 p-8">
          <div
            className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[var(--accent-mid)] bg-[var(--accent-soft)] text-[var(--accent)] text-[12px] font-semibold"
            data-testid="payment-verification-pending-badge"
          >
            <ShieldCheck size={14} /> Payment Verification Pending
          </div>
          <CheckCircle2 className="mx-auto" size={44} style={{ color: "var(--accent)" }} />
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text)]">
            UTR Submitted for Verification
          </h1>
          <p className="text-[13.5px] text-[var(--muted)] leading-relaxed">
            Your Direct UPI transfer for{" "}
            <strong className="text-[var(--text)]">{campaign.title}</strong> is queued for admin
            verification. Once verified, your campaign budget will be locked for clipper payouts
            and ready for activation.
          </p>

          <div className="border border-[var(--border)] bg-[var(--bg)] rounded-[12px] p-4 text-left text-[12.5px] space-y-2">
            <div className="flex justify-between gap-2">
              <span className="text-[var(--muted)]">Campaign ID</span>
              <span className="font-mono font-semibold text-[var(--text)] select-all">
                {campaignId}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--muted)]">Amount paid</span>
              <span className="font-semibold text-[var(--text)]">₹{fmt(totalPayable)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--muted)]">UPI UTR</span>
              <span
                className="font-mono font-semibold text-[var(--text)] select-all"
                data-testid="submitted-utr-value"
              >
                {campaign.payment_utr || utrNumber}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => navigate(`/app/campaigns/${campaignId}`)}
              className="cp-btn-primary flex-1"
            >
              View Campaign
            </button>
            <button
              type="button"
              onClick={() => navigate("/app/campaigns")}
              className="cp-btn-ghost flex-1"
            >
              All Campaigns
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto space-y-5" data-testid="campaign-funding-page">
      {campaign.status === "DRAFT" ? (
        <button
          type="button"
          onClick={() => navigate(`/app/campaigns/new?edit=${campaignId}`)}
          className="text-[13px] font-medium text-[var(--muted)] hover:text-[var(--text)] flex items-center gap-1.5 transition-colors"
          data-testid="back-btn"
        >
          <ArrowLeft size={14} /> Back to edit
        </button>
      ) : (
        <button
          type="button"
          onClick={() => navigate(`/app/campaigns/${campaignId}`)}
          className="text-[13px] font-medium text-[var(--muted)] hover:text-[var(--text)] flex items-center gap-1.5 transition-colors"
          data-testid="back-btn"
        >
          <ArrowLeft size={14} /> Back to campaign
        </button>
      )}

      <div>
        <h1 className="text-[24px] font-bold leading-[1.33] text-[var(--text)]">
          Fund campaign budget
        </h1>
        <p className="text-[14px] text-[var(--muted)] mt-1">
          {provider === "razorpay"
            ? "Complete payment via Razorpay to queue your campaign for activation."
            : "Pay the exact campaign budget (editor pool + service fee) directly via UPI, then submit your 12-digit UTR."}
        </p>
      </div>

      <div className="cp-card p-5 sm:p-6 space-y-5">
        <div>
          <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)]">{campaign.title}</h2>
          <p className="text-[12px] text-[var(--muted)] mt-0.5">
            {provider === "razorpay" ? "Razorpay secure checkout" : "Direct UPI campaign checkout"}
          </p>
        </div>

        {/* Cost breakdown */}
        <div
          className="border border-[var(--border)] rounded-[12px] p-4 bg-[var(--elevated)] space-y-2.5 tabular-nums"
          data-testid="checkout-split"
        >
          <div className="flex justify-between text-[13.5px]">
            <span className="text-[var(--muted)]">Editor campaign pool</span>
            <span className="font-semibold text-[var(--text)]">₹{fmt(bounty)}</span>
          </div>
          <div className="flex justify-between text-[13.5px]">
            <span className="text-[var(--muted)]">Platform service fee (15%)</span>
            <span className="font-semibold text-[var(--text)]">₹{fmt(fee)}</span>
          </div>
          <hr className="border-[var(--border)] my-1" />
          <div className="flex items-center justify-between text-[16px] font-bold">
            <span className="text-[var(--text)]">Total payable</span>
            <div className="flex items-center gap-2">
              <span style={{ color: "var(--accent)" }} data-testid="total-payable-amount">
                ₹{fmt(totalPayable)}
              </span>
              <button
                type="button"
                onClick={() => copyValue("amount", totalPayable)}
                className="px-2 py-1 text-[11px] font-medium border border-[var(--border)] rounded-[7px] bg-[var(--card)] text-[var(--text)] hover:border-[var(--accent-mid)] flex items-center gap-1 transition-colors"
                data-testid="copy-amount-btn"
              >
                {copiedField === "amount" ? <Check size={11} /> : <Copy size={11} />}
                {copiedField === "amount" ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        </div>

        {provider === "razorpay" ? (
          <div className="space-y-4" data-testid="razorpay-checkout-card">
            {razorpayError && (
              <div
                className="p-3 rounded-[10px] border border-red-500/40 bg-red-500/10 text-red-400 text-[12.5px] flex items-start gap-2"
                data-testid="razorpay-error"
              >
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span>{razorpayError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleRazorpayPay}
              disabled={busy}
              className="cp-btn-primary w-full"
              data-testid="razorpay-pay-btn"
            >
              <CreditCard size={16} />
              {busy ? "Processing…" : `Pay ₹${fmt(totalPayable)} with Razorpay`}
            </button>
          </div>
        ) : (
          <>
            {/* Dynamic Direct UPI QR & Mobile Deep Link */}
            <div className="p-5 bg-[var(--bg)] border border-[var(--border)] rounded-[12px] space-y-4">
              <div className="text-center">
                <p className="text-[15px] font-bold text-[var(--text)]">Scan Dynamic UPI QR</p>
                <p className="text-[12px] text-[var(--muted)] mt-0.5">
                  Pre-filled with ₹{fmt(totalPayable)} &amp; campaign note
                </p>
              </div>

              {/* Clean white contrast pad for QR scannability in dark mode */}
              <div
                className="w-52 h-52 mx-auto bg-white p-3.5 rounded-[12px] border border-[var(--border)] flex items-center justify-center"
                data-testid="upi-qr-container"
              >
                <QRCodeSVG value={upiUri} size={180} level="M" includeMargin={false} />
              </div>

              <a
                href={upiUri}
                className="cp-btn-outline w-full text-[13px]"
                data-testid="pay-via-upi-app-link"
              >
                <Smartphone size={15} /> Pay via UPI App (GPay / PhonePe / Paytm)
              </a>

              <div className="space-y-2 pt-2 border-t border-[var(--border)] text-[12.5px]">
                <div className="flex items-center justify-between gap-2 bg-[var(--card)] p-3 rounded-[10px] border border-[var(--border)]">
                  <div className="min-w-0">
                    <span className="block text-[11px] text-[var(--muted)]">Platform UPI ID</span>
                    <span
                      className="font-mono font-semibold text-[var(--text)] select-all break-all"
                      data-testid="platform-upi-id"
                    >
                      {upiId}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyValue("upi", upiId)}
                    className="px-2.5 py-1.5 border border-[var(--border)] rounded-[7px] bg-[var(--bg)] text-[var(--text)] hover:border-[var(--accent-mid)] font-medium text-[11px] shrink-0 flex items-center gap-1 transition-colors"
                    data-testid="copy-upi-btn"
                  >
                    {copiedField === "upi" ? <Check size={11} /> : <Copy size={11} />}
                    {copiedField === "upi" ? "Copied" : "Copy UPI"}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 bg-[var(--card)] p-3 rounded-[10px] border border-[var(--border)]">
                  <div className="min-w-0">
                    <span className="block text-[11px] text-[var(--muted)]">
                      Campaign reference note
                    </span>
                    <span
                      className="font-mono font-semibold text-[var(--text)] select-all break-all"
                      data-testid="campaign-ref-id"
                    >
                      {campaignId}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyValue("campaign", campaignId)}
                    className="px-2.5 py-1.5 border border-[var(--border)] rounded-[7px] bg-[var(--bg)] text-[var(--text)] hover:border-[var(--accent-mid)] font-medium text-[11px] shrink-0 flex items-center gap-1 transition-colors"
                    data-testid="copy-campaign-id-btn"
                  >
                    {copiedField === "campaign" ? <Check size={11} /> : <Copy size={11} />}
                    {copiedField === "campaign" ? "Copied" : "Copy ID"}
                  </button>
                </div>
              </div>
            </div>

            {/* 12-Digit UTR Submission Form */}
            <form onSubmit={handlePay} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-[var(--muted)] block">
                  12-digit UPI UTR / Reference number
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={12}
                  required
                  value={utrNumber}
                  onChange={(e) => {
                    const digitsOnly = e.target.value.replace(/\D/g, "").slice(0, 12);
                    setUtrNumber(digitsOnly);
                    if (utrError) setUtrError("");
                  }}
                  placeholder="Enter 12-digit UTR (e.g. 412345678901)"
                  className="cp-input font-mono"
                  data-testid="utr-input"
                />
                <p className="text-[11.5px] text-[var(--muted)]">
                  {utrNumber.length}/12 digits · Found in your UPI app transaction details
                </p>
              </div>

              {utrError && (
                <div
                  className="p-3 rounded-[10px] border border-red-500/40 bg-red-500/10 text-red-400 text-[12.5px] flex items-start gap-2"
                  data-testid="utr-submit-error"
                >
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{utrError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy || utrNumber.length !== 12}
                className="cp-btn-primary w-full"
                data-testid="checkout-confirm"
              >
                {busy ? "Submitting UTR…" : "Submit 12-Digit UPI UTR"}
              </button>
            </form>
          </>
        )}

        {campaign.status === "DRAFT" && (
          <button
            type="button"
            onClick={() => navigate(`/app/campaigns/new?edit=${campaignId}`)}
            className="cp-btn-ghost w-full"
            data-testid="edit-campaign-btn"
          >
            Go Back &amp; Edit Campaign
          </button>
        )}
      </div>
    </div>
  );
}
