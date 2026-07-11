import React, { useEffect, useState, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { getCampaign, createCampaignPaymentOrder, verifyCampaignPayment } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { CreditCard, AlertCircle, ArrowLeft, ArrowUpRight, CheckCircle2 } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));

export default function CampaignFunding() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  
  const [campaign, setCampaign] = useState(null);
  const [method, setMethod] = useState("India");
  const [busy, setBusy] = useState(false);
  const [showIntMsg, setShowIntMsg] = useState(false);
  
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    getCampaign(id)
      .then(res => {
        setCampaign(res);
        if (res.status === "ACTIVE") {
          // Already funded & active
          navigate(`/app/campaigns/${id}`, { replace: true });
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

  const handlePay = async () => {
    if (method === "International") {
      setShowIntMsg(true);
      return;
    }

    setBusy(true);
    try {
      const order = await createCampaignPaymentOrder(campaign.campaign_id);
      
      const loadScript = () => {
        return new Promise((resolve) => {
          if (window.Razorpay) {
            resolve(true);
            return;
          }
          const script = document.createElement("script");
          script.src = "https://checkout.razorpay.com/v1/checkout.js";
          script.onload = () => resolve(true);
          script.onerror = () => resolve(false);
          document.body.appendChild(script);
        });
      };
      
      const loaded = await loadScript();
      if (!loaded) {
        alert("Failed to load payment gateway script.");
        setBusy(false);
        return;
      }
      
      const options = {
        key: order.razorpay_key_id,
        amount: order.amount,
        currency: order.currency,
        name: "OutClipped",
        description: `Fund campaign: ${campaign.title}`,
        order_id: order.razorpay_order_id,
        handler: async function (response) {
          try {
            const verifyRes = await verifyCampaignPayment(campaign.campaign_id, {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature
            });
            if (verifyRes.ok) {
              alert("Payment successful! Campaign is now ACTIVE.");
              navigate(`/app/campaigns/${campaign.campaign_id}`, { replace: true });
            } else {
              alert("Payment verification failed.");
            }
          } catch (e) {
            alert(e.response?.data?.detail || "Verification failed");
          }
        },
        prefill: {
          name: user?.name || "",
          email: user?.email || "",
        },
        theme: {
          color: "#2CFF05"
        }
      };

      if (order.mock) {
        const fakePaymentId = "pay_mock_" + Math.random().toString(36).substring(2, 10);
        const fakeSignature = "mock_sig_" + Math.random().toString(36).substring(2, 10);
        
        const confirmPay = window.confirm(
          `[SANDBOX] Proceed to simulate successful checkout of ₹${(total).toLocaleString()}?\n` +
          `Order ID: ${order.razorpay_order_id}`
        );
        if (confirmPay) {
          const verifyRes = await verifyCampaignPayment(campaign.campaign_id, {
            razorpay_order_id: order.razorpay_order_id,
            razorpay_payment_id: fakePaymentId,
            razorpay_signature: fakeSignature
          });
          if (verifyRes.ok) {
            alert("Payment simulated successfully! Campaign is now ACTIVE.");
            navigate(`/app/campaigns/${campaign.campaign_id}`, { replace: true });
          } else {
            alert("Payment simulation failed.");
          }
        }
      } else {
        const rzp = new window.Razorpay(options);
        rzp.open();
      }
    } catch (e) {
      alert(e.response?.data?.detail || "Checkout initiation failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-6 max-w-lg mx-auto space-y-6" data-testid="campaign-funding-page">
      <button onClick={() => navigate(-1)} className="font-mono text-xs tracking-[0.2em] flex items-center gap-1 mb-2" data-testid="back-btn">
        <ArrowLeft size={14}/> BACK
      </button>

      <div>
        <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">CAMPAIGN CHECKOUT</p>
        <h1 className="font-display text-4xl font-black mt-1">Fund campaign.</h1>
      </div>

      <div className="oc-card space-y-4">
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

        {showIntMsg ? (
          <div className="space-y-4" data-testid="international-warning">
            <div className="p-4 bg-[#FFF8E5] border-2 border-black rounded-xl space-y-2">
              <p className="text-sm text-black font-bold">
                International Campaign Payments
              </p>
              <p className="text-xs text-gray-700 leading-relaxed">
                International payments are currently handled manually.
                Please contact <a href="mailto:support@outclipped.com" className="underline font-bold text-black">support@outclipped.com</a> and our team will help fund your campaign.
              </p>
            </div>
            <button onClick={() => setShowIntMsg(false)} className="oc-btn oc-btn-ghost w-full" data-testid="back-to-selection">
              Back to payment selection
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <p className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D] uppercase font-bold mb-2">CHOOSE YOUR PAYMENT METHOD</p>
              <div className="space-y-3">
                <label 
                  className={`flex items-center gap-3 p-3 rounded-xl border-2 border-black cursor-pointer transition-all ${
                    method === "India" ? "bg-[#2CFF05]/10 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]" : "bg-white"
                  }`} 
                  data-testid="pay-method-india"
                >
                  <input 
                    type="radio" 
                    name="payment_method" 
                    value="India" 
                    checked={method === "India"} 
                    onChange={() => setMethod("India")} 
                    className="w-4 h-4 accent-black" 
                    data-testid="radio-india" 
                  />
                  <div>
                    <p className="text-sm font-bold text-black">India</p>
                    <p className="text-xs text-[#5D5D5D]">Pay instantly via UPI, Cards, Netbanking using Razorpay</p>
                  </div>
                </label>

                <label 
                  className={`flex items-center gap-3 p-3 rounded-xl border-2 border-black cursor-pointer transition-all ${
                    method === "International" ? "bg-[#2CFF05]/10 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]" : "bg-white"
                  }`} 
                  data-testid="pay-method-intl"
                >
                  <input 
                    type="radio" 
                    name="payment_method" 
                    value="International" 
                    checked={method === "International"} 
                    onChange={() => setMethod("International")} 
                    className="w-4 h-4 accent-black" 
                    data-testid="radio-intl" 
                  />
                  <div>
                    <p className="text-sm font-bold text-black">International</p>
                    <p className="text-xs text-[#5D5D5D]">Manual checkout handling via support desk</p>
                  </div>
                </label>
              </div>
            </div>

            <button 
              onClick={handlePay} 
              disabled={busy} 
              className="oc-btn oc-btn-primary w-full mt-4" 
              data-testid="checkout-confirm"
            >
              {busy ? "Processing..." : method === "India" ? "Proceed to Pay" : "Proceed"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
