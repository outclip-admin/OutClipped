import React, { useState, useEffect } from "react";
import { Banknote, X, Calculator, Sparkles } from "lucide-react";
import { Sidebar } from "@/components/layout/Sidebar";
import { EditorLayout } from "@/components/layout/EditorLayout";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { NotificationsCenter } from "@/components/NotificationsCenter";
import { useAuth } from "@/contexts/AuthContext";
import { previewOcv } from "@/lib/api";

export const AppLayout = ({ children }) => {
  const { user } = useAuth();
  const [showConversion, setShowConversion] = React.useState(false);
  // done by freebuff — layout follows the real account role
  const role = user?.role;

  if (role === "EDITOR") {
    return <EditorLayout>{children}</EditorLayout>;
  }
  if (role === "ADMIN") {
    return <AdminLayout>{children}</AdminLayout>;
  }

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
                <span>OCV Calculator</span>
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
  const [metrics, setMetrics] = useState({
    engagement_rate: 0,
    engagement_multiplier: 1.0,
    base_payout: 0,
    total_ocv: 0,
  });
  const [calcLoading, setCalcLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const v = Math.max(0, Math.floor(Number(views) || 0));
    const l = Math.max(0, Math.floor(Number(likes) || 0));
    const c = Math.max(0, Math.floor(Number(comments) || 0));

    setCalcLoading(true);
    const timer = setTimeout(() => {
      previewOcv({ views: v, likes: l, comments: c })
        .then((res) => {
          if (active && res) {
            setMetrics({
              engagement_rate: Number(res.engagement_rate ?? 0),
              engagement_multiplier: Number(res.engagement_multiplier ?? 1.0),
              base_payout: Number(res.base_payout ?? 0),
              total_ocv: Number(res.total_ocv ?? 0),
            });
          }
        })
        .catch(() => {})
        .finally(() => {
          if (active) setCalcLoading(false);
        });
    }, 180);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [views, likes, comments]);

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-black/60 backdrop-blur-sm z-50 p-4 overflow-y-auto" onClick={onClose}>
      <div className="bg-white border-2 border-black rounded-2xl max-w-xl w-full p-6 shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] my-auto max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()} data-testid="ocv-calculator-modal">
        <div className="flex items-center justify-between border-b-2 border-black pb-4 mb-4 shrink-0">
          <div className="flex items-center gap-2">
            <div className="p-2 bg-[#2CFF05] border-2 border-black rounded-lg text-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
              <Banknote size={22} />
            </div>
            <div>
              <h2 className="font-display text-xl font-black text-black">OCV Performance Calculator</h2>
              <p className="font-mono text-xs text-gray-600">Authoritative Organic Clip Value & Pool Share Rules</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg border-2 border-black hover:bg-gray-100 transition-all active:translate-y-[1px]" aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto pr-1 flex-1 space-y-5 text-sm">
          {/* Proportional Pool Distribution Banner */}
          <div className="bg-[#BF00FF]/10 border-2 border-[#BF00FF] p-4 rounded-xl text-black">
            <div className="flex items-center gap-2 font-display font-black text-base text-[#BF00FF] mb-1">
              <Sparkles size={18} />
              <span>Proportional Campaign Pool Share</span>
            </div>
            <p className="font-mono text-xs text-gray-700 leading-relaxed">
              Campaign rewards are distributed proportionally from each campaign&apos;s bounty pool:<br/>
              <span className="font-bold text-black font-mono">Your Share = (Your Valid OCV ÷ Total Campaign OCV) × Bounty Pool</span>
            </p>
          </div>

          {/* OCV Calculation Overview */}
          <div className="border-2 border-black p-4 rounded-xl bg-gray-50">
            <h3 className="font-display font-black text-base mb-2">How OCV Is Scored</h3>
            <div className="font-mono text-xs bg-white border border-black p-3 rounded-lg text-center font-bold mb-3 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
              Total OCV = Tiered View Score × Engagement Multiplier
            </div>
            <p className="font-mono text-xs text-gray-700">
              All OCV scores and multipliers are computed authoritatively by the backend from verified YouTube statistics.
            </p>
          </div>

          {/* Interactive Calculator (Backend-computed) */}
          <div className="border-2 border-black p-4 rounded-xl bg-gradient-to-br from-white to-gray-50 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]">
            <div className="flex items-center justify-between gap-2 font-display font-black text-base mb-3">
              <div className="flex items-center gap-2">
                <Calculator size={18} className="text-[#2CFF05] bg-black p-0.5 rounded" />
                <span>Interactive OCV Preview</span>
              </div>
              {calcLoading && <span className="font-mono text-[10px] text-gray-500">Calculating…</span>}
            </div>

            <div className="grid grid-cols-3 gap-3 mb-4">
              <div>
                <label className="font-mono text-[11px] font-bold block mb-1">Views</label>
                <input
                  type="number"
                  min="0"
                  value={views}
                  onChange={e => setViews(e.target.value)}
                  className="w-full font-mono text-xs p-2 border-2 border-black rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2CFF05]"
                />
              </div>
              <div>
                <label className="font-mono text-[11px] font-bold block mb-1">Likes</label>
                <input
                  type="number"
                  min="0"
                  value={likes}
                  onChange={e => setLikes(e.target.value)}
                  className="w-full font-mono text-xs p-2 border-2 border-black rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2CFF05]"
                />
              </div>
              <div>
                <label className="font-mono text-[11px] font-bold block mb-1">Comments</label>
                <input
                  type="number"
                  min="0"
                  value={comments}
                  onChange={e => setComments(e.target.value)}
                  className="w-full font-mono text-xs p-2 border-2 border-black rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2CFF05]"
                />
              </div>
            </div>

            {/* Live Backend Results Display */}
            <div className="grid grid-cols-3 gap-2 pt-3 border-t-2 border-dashed border-gray-300 text-center font-mono">
              <div className="bg-gray-100 p-2 rounded-lg border border-black">
                <span className="text-[10px] text-gray-500 block uppercase font-bold">Engagement Rate</span>
                <span className="font-black text-xs text-black">{metrics.engagement_rate.toFixed(2)}%</span>
              </div>
              <div className="bg-gray-100 p-2 rounded-lg border border-black">
                <span className="text-[10px] text-gray-500 block uppercase font-bold">Multiplier</span>
                <span className="font-black text-xs text-black">{metrics.engagement_multiplier.toFixed(2)}x</span>
              </div>
              <div className="bg-[#2CFF05]/20 p-2 rounded-lg border border-black">
                <span className="text-[10px] text-black block uppercase font-bold">Verified OCV</span>
                <span className="font-black text-xs text-black">
                  {metrics.total_ocv.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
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