import React, { useState } from "react";
import { Banknote, X, Calculator, Sparkles } from "lucide-react";
import { Sidebar } from "@/components/layout/Sidebar";
import { NotificationsCenter } from "@/components/NotificationsCenter";
import { useAuth } from "@/contexts/AuthContext";

export const AppLayout = ({ children }) => {
  const { user } = useAuth();
  const [showConversion, setShowConversion] = React.useState(false);
  return (
    <div className="flex bg-white min-h-screen">
      <Sidebar />
      <main className="flex-1 min-w-0 px-4 sm:px-6 md:px-8 lg:px-10 py-6 sm:py-8">
        <div className="w-full max-w-7xl mx-auto">
          {user && (
            <div className="flex justify-end items-center mb-6 space-x-4">
              <button
                type="button"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-black hover:bg-gray-100 text-xs font-mono font-bold transition-all"
                onClick={() => setShowConversion(true)}
                aria-label="OCV to INR conversion"
                data-testid="ocv-to-inr-btn"
              >
                <Banknote size={16} />
                <span>OCV to INR</span>
              </button>
              <NotificationsCenter />
            </div>
          )}
          {children}
        </div>
      </main>
      {showConversion && (
        <OcvModal onClose={() => setShowConversion(false)} />
      )}
    </div>
  );
};

const OcvModal = ({ onClose }) => {
  const [views, setViews] = useState(10000);
  const [likes, setLikes] = useState(300);
  const [comments, setComments] = useState(20);

  const v = Math.max(0, Number(views) || 0);
  const l = Math.max(0, Number(likes) || 0);
  const c = Math.max(0, Number(comments) || 0);

  const engagementRate = v > 0 ? ((l + c) / v) * 100 : 0;
  
  let engMult = 1.0;
  if (engagementRate < 0.5) engMult = 0.8;
  else if (engagementRate <= 1.0) engMult = 1.0;
  else if (engagementRate <= 2.5) engMult = 1.15;
  else if (engagementRate <= 5.0) engMult = 1.3;
  else engMult = 1.5;

  const retMult = 1.0;
  const calculatedOcv = Math.round(v * retMult * engMult);
  const projectedInr = Math.floor(calculatedOcv / 10);
  const isEligibleForPayout = v >= 5000;

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-black/60 backdrop-blur-sm z-50 p-4 overflow-y-auto" onClick={onClose}>
      <div className="bg-white border-2 border-black rounded-2xl max-w-xl w-full p-6 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] my-auto max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()} data-testid="ocv-calculator-modal">
        <div className="flex items-center justify-between border-b-2 border-black pb-4 mb-4 shrink-0">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-[#2CFF05] border-2 border-black rounded-lg text-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
              <Banknote size={22} />
            </div>
            <div>
              <h2 className="font-display text-xl font-black text-black">OCV & Earnings Calculator</h2>
              <p className="font-mono text-xs text-gray-600">Organic Clip Value & Payout Formulas</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg border-2 border-black hover:bg-gray-100 transition-all active:translate-y-[1px]" aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto pr-1 flex-1 space-y-5 text-sm">
          {/* Conversion Banner */}
          <div className="bg-[#BF00FF]/10 border-2 border-[#BF00FF] p-4 rounded-xl text-black">
            <div className="flex items-center gap-2 font-display font-black text-base text-[#BF00FF] mb-1">
              <Sparkles size={18} />
              <span>10 OCV = ₹1 INR</span>
            </div>
            <p className="font-mono text-xs text-gray-700 leading-relaxed">
              Your payout is directly calculated from your total OCV: <br/>
              <span className="font-bold text-black font-mono">Estimated Earnings (₹) = OCV ÷ 10</span>
              <span className="block text-[11px] text-gray-600 mt-0.5">(Simply divide your total OCV by 10 to get your earnings in ₹)</span>
            </p>
            <div className="mt-2.5 pt-2 border-t border-[#BF00FF]/30 font-mono text-[11px] font-bold text-black flex items-center gap-2">
              <span className="px-1.5 py-0.5 bg-[#BF00FF] text-white rounded text-[10px] font-black uppercase">NOTE</span>
              <span>Payout starts from 5,000 views.</span>
            </div>
          </div>

          {/* OCV Calculation Formula */}
          <div className="border-2 border-black p-4 rounded-xl bg-gray-50">
            <h3 className="font-display font-black text-base mb-2">OCV Formula</h3>
            <div className="font-mono text-xs bg-white border border-black p-3 rounded-lg text-center font-bold mb-3 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
              OCV = Views × Retention Multiplier × Engagement Multiplier
            </div>
            
            <div className="space-y-2 font-mono text-xs text-gray-700">
              <p><strong className="text-black">• Engagement Rate:</strong> <code className="bg-gray-200 px-1 py-0.5 rounded text-black">((Likes + Comments) / Views) × 100%</code></p>
              <div className="grid grid-cols-2 gap-2 mt-2 pt-2 border-t border-gray-200">
                <div>
                  <p className="font-bold text-black mb-1">Engagement Tiers:</p>
                  <ul className="space-y-0.5 text-[11px]">
                    <li>&lt; 0.5% ➔ 0.80x</li>
                    <li>0.5% – 1.0% ➔ 1.00x</li>
                    <li>1.1% – 2.5% ➔ 1.15x</li>
                    <li>2.6% – 5.0% ➔ 1.30x</li>
                    <li>&gt; 5.0% ➔ 1.50x</li>
                  </ul>
                </div>
                <div>
                  <p className="font-bold text-black mb-1">Retention Multiplier:</p>
                  <p className="text-[11px] leading-relaxed">Standard base is 1.00x. High watch completion boosts performance.</p>
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Calculator */}
          <div className="border-2 border-black p-4 rounded-xl bg-gradient-to-br from-white to-gray-50 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]">
            <div className="flex items-center gap-2 font-display font-black text-base mb-3">
              <Calculator size={18} className="text-[#2CFF05] bg-black p-0.5 rounded" />
              <span>Interactive Quick Calculator</span>
            </div>

            <div className="grid grid-cols-3 gap-3 mb-4">
              <div>
                <label className="font-mono text-[11px] font-bold block mb-1">Views</label>
                <input
                  type="number"
                  value={views}
                  onChange={e => setViews(e.target.value)}
                  className="w-full font-mono text-xs p-2 border-2 border-black rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2CFF05]"
                />
              </div>
              <div>
                <label className="font-mono text-[11px] font-bold block mb-1">Likes</label>
                <input
                  type="number"
                  value={likes}
                  onChange={e => setLikes(e.target.value)}
                  className="w-full font-mono text-xs p-2 border-2 border-black rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2CFF05]"
                />
              </div>
              <div>
                <label className="font-mono text-[11px] font-bold block mb-1">Comments</label>
                <input
                  type="number"
                  value={comments}
                  onChange={e => setComments(e.target.value)}
                  className="w-full font-mono text-xs p-2 border-2 border-black rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2CFF05]"
                />
              </div>
            </div>

            {/* Live Results Display */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t-2 border-dashed border-gray-300 text-center font-mono">
              <div className="bg-gray-100 p-2 rounded-lg border border-black">
                <span className="text-[10px] text-gray-500 block uppercase font-bold">Engagement Rate</span>
                <span className="font-black text-xs text-black">{engagementRate.toFixed(2)}%</span>
              </div>
              <div className="bg-gray-100 p-2 rounded-lg border border-black">
                <span className="text-[10px] text-gray-500 block uppercase font-bold">Multiplier</span>
                <span className="font-black text-xs text-black">{engMult}x</span>
              </div>
              <div className="bg-[#2CFF05]/20 p-2 rounded-lg border border-black">
                <span className="text-[10px] text-black block uppercase font-bold">Calculated OCV</span>
                <span className="font-black text-xs text-black">{calculatedOcv.toLocaleString()}</span>
              </div>
              <div className="bg-[#BF00FF]/20 p-2 rounded-lg border border-black">
                <span className="text-[10px] text-black block uppercase font-bold">Est. Earnings</span>
                <span className="font-black text-xs text-[#BF00FF]">
                  {isEligibleForPayout ? `₹${projectedInr.toLocaleString()}` : "₹0 (Min. 5k views)"}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t-2 border-gray-200 flex justify-end shrink-0">
          <button className="oc-btn oc-btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};