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
import { AlertCircle, ArrowLeft, CheckCircle2, Copy, Check, Smartphone, ShieldCheck, CreditCard } from "lucide-react";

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
  const [provider, setProvider] = useState((process.env.REACT_APP_PAYMENT_PROVIDER || "direct_upi").toLowerCase());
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
      <div className="p-6 max-w-lg mx-auto text-center font-mono text-sm py-20">
        LOADING CAMPAIGN DETAILS...
      </div>
    );
  }

  if (error || !campaign) {
    return (
      <div className="p-6 max-w-lg mx-auto text-center space-y-4 py-20" data-testid="funding-error-container">
        <AlertCircle className="mx-auto text-red-500" size={32} />
        <p className="font-display font-black text-lg">{error || "Campaign not found"}</p>
        <button onClick={() => navigate(-1)} className="oc-btn oc-btn-ghost">Go Back</button>
      </div>
    );
  }

  const campaignId = campaign.campaign_id || id;
  const bounty = Number(campaign.bounty_pool || 0);
  const fee = Number(campaign.platform_fee_amount ?? bounty * 0.15);
  const totalPayable = Number((bounty + fee).toFixed(2));
  const upiId = process.env.REACT_APP_PLATFORM_UPI_ID || "outclipped@upi";
  const upiUri = `upi://pay?pa=${upiId}&pn=OutClipped&am=${totalPayable}&cu=INR&tn=${encodeURIComponent("OutClipped " + campaignId)}`;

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
      setUtrError(typeof detail === "string" ? detail : "Failed to submit UPI UTR. Please check the number and try again.");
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
        setRazorpayError("Failed to load Razorpay checkout. Please check your connection and try again.");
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
      <div className="p-6 max-w-lg mx-auto space-y-6 py-14" data-testid="campaign-funding-razorpay-confirmed">
        <div className="oc-card border-2 border-black text-center space-y-4 p-8">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-green-100 text-green-900 border-2 border-black font-mono text-xs font-bold uppercase" data-testid="razorpay-confirmed-badge">
            <ShieldCheck size={14} /> Funding Confirmed — Pending Admin Approval
          </div>
          <CheckCircle2 className="mx-auto text-[#2CFF05]" size={48} />
          <h1 className="font-display text-3xl md:text-4xl font-black">Funding Confirmed</h1>
          <p className="text-sm text-[#2D2D2D]">
            Your payment for <strong>{campaign.title}</strong> has been verified.
            Your campaign is now queued for admin approval and activation.
          </p>

          <div className="border-2 border-black rounded-xl p-4 bg-[#F8F8F8] text-left font-mono text-xs space-y-2">
            <div className="flex justify-between gap-2">
              <span className="text-gray-500">CAMPAIGN ID</span>
              <span className="font-bold select-all">{campaignId}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-gray-500">AMOUNT PAID</span>
              <span className="font-bold text-[#BF00FF]">₹{fmt(totalPayable)}</span>
            </div>
            {campaign.funding_reference && (
              <div className="flex justify-between gap-2">
                <span className="text-gray-500">PAYMENT REF</span>
                <span className="font-bold select-all">{campaign.funding_reference}</span>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button onClick={() => navigate(`/app/campaigns/${campaignId}`)} className="oc-btn oc-btn-primary flex-1">
              View Campaign
            </button>
            <button onClick={() => navigate("/app/campaigns")} className="oc-btn oc-btn-ghost flex-1">
              All Campaigns
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="p-6 max-w-lg mx-auto space-y-6 py-14" data-testid="campaign-funding-submitted">
        <div className="oc-card border-2 border-black text-center space-y-4 p-8">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-100 text-amber-900 border-2 border-black font-mono text-xs font-bold uppercase" data-testid="payment-verification-pending-badge">
            <ShieldCheck size={14} /> Payment Verification Pending
          </div>
          <CheckCircle2 className="mx-auto text-[#2CFF05]" size={48} />
          <h1 className="font-display text-3xl md:text-4xl font-black">UTR Submitted for Verification</h1>
          <p className="text-sm text-[#2D2D2D]">
            Your Direct UPI transfer for <strong>{campaign.title}</strong> is queued for admin verification.
            Once verified, your campaign budget will be locked for clipper payouts and ready for activation.
          </p>

          <div className="border-2 border-black rounded-xl p-4 bg-[#F8F8F8] text-left font-mono text-xs space-y-2">
            <div className="flex justify-between gap-2">
              <span className="text-gray-500">CAMPAIGN ID</span>
              <span className="font-bold select-all">{campaignId}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-gray-500">AMOUNT PAID</span>
              <span className="font-bold text-[#BF00FF]">₹{fmt(totalPayable)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-gray-500">UPI UTR</span>
              <span className="font-bold select-all" data-testid="submitted-utr-value">{campaign.payment_utr || utrNumber}</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button onClick={() => navigate(`/app/campaigns/${campaignId}`)} className="oc-btn oc-btn-primary flex-1">
              View Campaign
            </button>
            <button onClick={() => navigate("/app/campaigns")} className="oc-btn oc-btn-ghost flex-1">
              All Campaigns
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-xl mx-auto space-y-6" data-testid="campaign-funding-page">
      {campaign.status === "DRAFT" ? (
        <button onClick={() => navigate(`/app/campaigns/new?edit=${campaignId}`)} className="font-mono text-xs tracking-[0.2em] flex items-center gap-1 mb-2" data-testid="back-btn">
          <ArrowLeft size={14} /> BACK TO EDIT
        </button>
      ) : (
        <button onClick={() => navigate(`/app/campaigns/${campaignId}`)} className="font-mono text-xs tracking-[0.2em] flex items-center gap-1 mb-2" data-testid="back-btn">
          <ArrowLeft size={14} /> BACK TO CAMPAIGN
        </button>
      )}

      <div>
        <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">DIRECT UPI CAMPAIGN CHECKOUT</p>
        <h1 className="font-display text-4xl font-black mt-1">Fund campaign budget.</h1>
      </div>

      <div className="oc-card space-y-6">
        <div>
          <h2 className="font-display text-2xl font-black mb-1">{campaign.title}</h2>
          <p className="text-xs text-gray-500">Pay the exact campaign budget + service fee directly via UPI, then enter your 12-digit UPI UTR below.</p>
        </div>

        {/* Cost breakdown + copyable details */}
        <div className="border-2 border-black rounded-xl p-4 bg-[#F8F8F8] space-y-2.5" data-testid="checkout-split">
          <div className="flex justify-between text-sm">
            <span className="text-gray-600 font-medium">Campaign Budget (Clipper Pool):</span>
            <span className="font-bold font-mono">₹{fmt(bounty)}</span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-gray-600 font-medium">Platform Service Fee (15%):</span>
            <span className="font-bold font-mono">₹{fmt(fee)}</span>
          </div>
          <hr className="border-black/10 my-1" />
          <div className="flex items-center justify-between font-display text-lg font-black">
            <span>Total Payable:</span>
            <div className="flex items-center gap-2">
              <span className="text-[#BF00FF] font-mono" data-testid="total-payable-amount">₹{fmt(totalPayable)}</span>
              <button
                type="button"
                onClick={() => copyValue("amount", totalPayable)}
                className="px-2 py-1 text-[10px] font-mono font-bold border border-black rounded bg-white hover:bg-[#2CFF05] flex items-center gap-1"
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
              <div className="p-3 rounded-xl bg-red-50 border-2 border-red-500 text-red-700 font-mono text-xs flex items-start gap-2" data-testid="razorpay-error">
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span>{razorpayError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleRazorpayPay}
              disabled={busy}
              className="oc-btn oc-btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-50"
              data-testid="razorpay-pay-btn"
            >
              <CreditCard size={16} />
              {busy ? "Processing…" : `Pay ₹${fmt(totalPayable)} with Razorpay`}
            </button>
          </div>
        ) : (
          <>
            {/* Dynamic Direct UPI QR & Mobile Deep Link */}
            <div className="p-5 bg-white border-2 border-black rounded-2xl space-y-4">
          <div className="text-center">
            <p className="font-display text-lg font-black">Scan Dynamic UPI QR</p>
            <p className="font-mono text-[11px] text-gray-500 mt-0.5">Pre-filled with ₹{fmt(totalPayable)} & campaign note</p>
          </div>

          <div className="w-52 h-52 mx-auto bg-white border-2 border-black p-3 flex items-center justify-center rounded-2xl shadow-[4px_4px_0_0_#000]" data-testid="upi-qr-container">
            <QRCodeSVG value={upiUri} size={180} level="M" includeMargin={false} />
          </div>

          <a
            href={upiUri}
            className="oc-btn oc-btn-secondary w-full flex items-center justify-center gap-2 text-xs font-mono font-bold"
            data-testid="pay-via-upi-app-link"
          >
            <Smartphone size={15} /> Pay via UPI App (GPay / PhonePe / Paytm)
          </a>

          <div className="space-y-2 pt-2 border-t border-black/10 font-mono text-xs">
            <div className="flex items-center justify-between gap-2 bg-gray-100 p-2.5 rounded-lg border border-black/15">
              <div className="min-w-0">
                <span className="block text-[9px] text-gray-500 uppercase">Platform UPI ID</span>
                <span className="font-bold select-all break-all" data-testid="platform-upi-id">{upiId}</span>
              </div>
              <button
                type="button"
                onClick={() => copyValue("upi", upiId)}
                className="px-2.5 py-1 border border-black rounded bg-white hover:bg-[#2CFF05] font-bold text-[10px] shrink-0 flex items-center gap-1"
                data-testid="copy-upi-btn"
              >
                {copiedField === "upi" ? <Check size={11} /> : <Copy size={11} />}
                {copiedField === "upi" ? "Copied" : "Copy UPI"}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 bg-gray-100 p-2.5 rounded-lg border border-black/15">
              <div className="min-w-0">
                <span className="block text-[9px] text-gray-500 uppercase">Campaign Reference Note</span>
                <span className="font-bold select-all break-all" data-testid="campaign-ref-id">{campaignId}</span>
              </div>
              <button
                type="button"
                onClick={() => copyValue("campaign", campaignId)}
                className="px-2.5 py-1 border border-black rounded bg-white hover:bg-[#2CFF05] font-bold text-[10px] shrink-0 flex items-center gap-1"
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
            <label className="text-xs font-mono font-bold tracking-wider uppercase block">
              12-Digit UPI UTR / Reference Number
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
              className="w-full p-3 border-2 border-black rounded-xl font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#2CFF05]"
              data-testid="utr-input"
            />
            <p className="font-mono text-[10px] text-gray-500">
              {utrNumber.length}/12 digits · Found in your UPI app transaction details
            </p>
          </div>

          {utrError && (
            <div className="p-3 rounded-xl bg-red-50 border-2 border-red-500 text-red-700 font-mono text-xs flex items-start gap-2" data-testid="utr-submit-error">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{utrError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={busy || utrNumber.length !== 12}
            className="oc-btn oc-btn-primary w-full disabled:opacity-50"
            data-testid="checkout-confirm"
          >
            {busy ? "Submitting UTR…" : "Submit 12-Digit UPI UTR"}
          </button>
        </form>
          </>
        )}

        {campaign.status === "DRAFT" && (
          <button
            onClick={() => navigate(`/app/campaigns/new?edit=${campaignId}`)}
            className="oc-btn oc-btn-ghost w-full"
            data-testid="edit-campaign-btn"
          >
            Go Back & Edit Campaign
          </button>
        )}
      </div>
    </div>
  );
}
