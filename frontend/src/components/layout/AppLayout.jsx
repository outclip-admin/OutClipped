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
  
  let engMult = 1.00;
  if (engagementRate < 0.5) engMult = 0.85;
  else if (engagementRate < 1.0) engMult = 0.90;
  else if (engagementRate < 2.0) engMult = 0.95;
  else if (engagementRate < 4.0) engMult = 1.00;
  else if (engagementRate < 5.5) engMult = 1.05;
  else if (engagementRate < 7.0) engMult = 1.10;
  else engMult = 1.15;

  let basePayout = 0;
  if (v <= 1000) {
    basePayout = v * 0.02;
  } else if (v <= 100000) {
    basePayout = (1000 * 0.02) + ((v - 1000) * 0.10);
  } else {
    const excess = v - 100000;
    basePayout = 9920 + 0.04 * excess + 0.06 * 800000 * Math.log(1 + excess / 800000);
  }

  const calculatedOcv = Math.round(basePayout * engMult * 100) / 100;
  const projectedInr = calculatedOcv; // 1 OCV = ₹1 INR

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
              <span>1 OCV = ₹1 INR</span>
            </div>
            <p className="font-mono text-xs text-gray-700 leading-relaxed">
              Your payout is directly calculated from your total OCV: <br/>
              <span className="font-bold text-black font-mono">Estimated Earnings (₹) = Total OCV</span>
              <span className="block text-[11px] text-gray-600 mt-0.5">(Direct 1:1 conversion: 1 OCV equals ₹1 INR)</span>
            </p>
          </div>

          {/* OCV Calculation Formula */}
          <div className="border-2 border-black p-4 rounded-xl bg-gray-50">
            <h3 className="font-display font-black text-base mb-2">OCV Formula</h3>
            <div className="font-mono text-xs bg-white border border-black p-3 rounded-lg text-center font-bold mb-3 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
              Final Payout (₹) = Base Payout (Views) × Engagement Multiplier
            </div>
            
            <div className="space-y-2 font-mono text-xs text-gray-700">
              <p><strong className="text-black">• Base Payout Tiers:</strong></p>
              <ul className="space-y-0.5 text-[11px] pl-2">
                <li>≤ 1,000 views ➔ ₹0.02 / view</li>
                <li>1,001 – 100,000 views ➔ ₹0.10 / view (after first 1,000)</li>
                <li>&gt; 100,000 views ➔ Logarithmic taper toward ₹0.04 / view</li>
              </ul>
              <p className="mt-2"><strong className="text-black">• Engagement Rate:</strong> <code className="bg-gray-200 px-1 py-0.5 rounded text-black">((Likes + Comments + Shares) / Views) × 100%</code></p>
              <div className="mt-2 pt-2 border-t border-gray-200">
                <p className="font-bold text-black mb-1">Engagement Multipliers:</p>
                <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-[11px]">
                  <span>&lt; 0.5% ➔ 0.85x</span>
                  <span>0.5% – 1.0% ➔ 0.90x</span>
                  <span>1.0% – 2.0% ➔ 0.95x</span>
                  <span>2.0% – 4.0% ➔ 1.00x</span>
                  <span>4.0% – 5.5% ➔ 1.05x</span>
                  <span>5.5% – 7.0% ➔ 1.10x</span>
                  <span>≥ 7.0% ➔ 1.15x</span>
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
                <span className="font-black text-xs text-black">{engMult.toFixed(2)}x</span>
              </div>
              <div className="bg-[#2CFF05]/20 p-2 rounded-lg border border-black">
                <span className="text-[10px] text-black block uppercase font-bold">Calculated OCV</span>
                <span className="font-black text-xs text-black">{calculatedOcv.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
              <div className="bg-[#BF00FF]/20 p-2 rounded-lg border border-black">
                <span className="text-[10px] text-black block uppercase font-bold">Est. Earnings</span>
                <span className="font-black text-xs text-[#BF00FF]">
                  ₹{projectedInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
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