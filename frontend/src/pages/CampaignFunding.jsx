import React, { useEffect, useState, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { getCampaign, manualDeposit } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { CreditCard, AlertCircle, ArrowLeft, CheckCircle2 } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));

export default function CampaignFunding() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  
  const [campaign, setCampaign] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [utrNumber, setUtrNumber] = useState("");
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    getCampaign(id)
      .then(res => {
        setCampaign(res);
        if (res.status === "ACTIVE") {
          navigate(`/app/campaigns/${id}`, { replace: true });
        } else if (res.status === "PENDING_PAYMENT") {
          setSubmitted(true);
        }
      })
      .catch(err => {
        console.error(err);
        setError("Failed to load campaign details.");
      })
      .finally(() => setLoading(false));
  }, [id, navigate]);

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

  const bounty = campaign.bounty_pool || 0;
  const fee = campaign.platform_fee_amount || (bounty * 0.15);
  const total = bounty + fee;

  const handlePay = async (e) => {
    e.preventDefault();
    if (!utrNumber || utrNumber.length < 6) {
      alert("Please enter a valid UTR or Reference Number");
      return;
    }
    
    setBusy(true);
    try {
      await manualDeposit({
        campaign_id: campaign.campaign_id,
        amount: total,
        utr_number: utrNumber
      });
      setSubmitted(true);
      alert("Payment submitted. Your campaign will go live once verified by our team (typically 2-4 hours).");
    } catch (e) {
      alert(e.response?.data?.detail || "Payment submission failed");
    } finally {
      setBusy(false);
    }
  };

  if (submitted) {
    return (
      <div className="p-6 max-w-lg mx-auto text-center space-y-4 py-20">
        <CheckCircle2 className="mx-auto text-[#2CFF05]" size={48} />
        <h1 className="font-display text-4xl font-black mt-1">Payment Under Review</h1>
        <p className="text-gray-600">
          Your payment (UTR: {campaign.utr_number || utrNumber}) is being verified by our team. 
          Your campaign will go live automatically once approved.
        </p>
        <button onClick={() => navigate("/app/campaigns")} className="oc-btn oc-btn-primary w-full mt-4">
          Go to Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-lg mx-auto space-y-6" data-testid="campaign-funding-page">
      <button onClick={() => navigate(`/app/campaigns/new?edit=${campaign.campaign_id}`)} className="font-mono text-xs tracking-[0.2em] flex items-center gap-1 mb-2" data-testid="back-btn">
        <ArrowLeft size={14}/> BACK TO EDIT
      </button>

      <div>
        <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">MANUAL PAYMENT & UPI TRANSFER</p>
        <h1 className="font-display text-4xl font-black mt-1">Fund campaign.</h1>
      </div>

      <div className="oc-card space-y-6">
        <div>
          <h2 className="font-display text-2xl font-black mb-1">{campaign.title}</h2>
          <p className="text-xs text-gray-500">Complete payment to activate your campaign and make it visible to editors.</p>
        </div>

        <div className="border-2 border-black rounded-xl p-4 bg-[#F8F8F8] space-y-2" data-testid="checkout-split">
          <div className="flex justify-between text-sm">
            <span className="text-gray-600 font-medium">Campaign Bounty:</span>
            <span className="font-bold font-mono">₹{fmt(bounty)}</span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-gray-600 font-medium">Platform Service Fee (15%):</span>
            <span className="font-bold font-mono">₹{fmt(fee)}</span>
          </div>
          <hr className="border-black/10 my-1" />
          <div className="flex justify-between font-display text-lg font-black">
            <span>Total Payable:</span>
            <span className="text-[#BF00FF]">₹{fmt(total)}</span>
          </div>
        </div>

        <div className="p-4 bg-white border-2 border-black rounded-xl space-y-4">
          <p className="text-sm font-bold text-center">Scan QR or Pay to UPI ID</p>
          <div className="w-48 h-48 mx-auto bg-gray-200 border-2 border-dashed border-gray-400 flex items-center justify-center rounded-xl">
             <span className="text-gray-500 text-xs font-mono">QR PLACEHOLDER</span>
          </div>
          <p className="text-center font-mono font-bold text-lg bg-gray-100 p-2 rounded-lg select-all">
            pay@outclip
          </p>
        </div>

        <form onSubmit={handlePay} className="space-y-4">
          <div className="space-y-1">
            <label className="text-sm font-bold">Enter 12-digit UPI Reference / UTR Number</label>
            <input
              type="text"
              required
              value={utrNumber}
              onChange={(e) => setUtrNumber(e.target.value)}
              placeholder="e.g. 123456789012"
              className="w-full p-3 border-2 border-black rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-[#2CFF05]"
            />
          </div>
          
          <button 
            type="submit"
            disabled={busy} 
            className="oc-btn oc-btn-primary w-full" 
            data-testid="checkout-confirm"
          >
            {busy ? "Submitting..." : "Submit Payment UTR"}
          </button>
        </form>

        <button 
          onClick={() => navigate(`/app/campaigns/new?edit=${campaign.campaign_id}`)}
          className="oc-btn oc-btn-ghost w-full" 
          data-testid="edit-campaign-btn"
        >
          Go Back & Edit Campaign
        </button>
      </div>
    </div>
  );
}
