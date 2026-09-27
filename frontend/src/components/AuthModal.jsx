import React from "react";
import { X, ShieldCheck, Zap, Coins } from "lucide-react";
import { redirectToGoogleLogin } from "@/lib/api";

export default function AuthModal({ isOpen, onClose, campaignId }) {
  if (!isOpen) return null;

  const handleGoogleLogin = () => {
    if (campaignId) {
      sessionStorage.setItem("redirect_to_campaign", campaignId);
    }
    redirectToGoogleLogin();
  };

  return (
    <div 
      className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4" 
      data-testid="auth-modal-overlay"
      onClick={onClose}
    >
      <div 
        className="oc-card bg-white border-4 border-black rounded-3xl p-6 md:p-8 max-w-md w-full shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] relative animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto"
        data-testid="auth-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button 
          onClick={onClose} 
          className="absolute right-4 top-4 text-[#2D2D2D] hover:text-black transition-colors"
          aria-label="Close modal"
          data-testid="auth-modal-close"
        >
          <X size={20} className="border-2 border-black rounded-full p-0.5 hover:bg-gray-100" />
        </button>

        {/* Header */}
        <div className="text-center mt-2">
          <p className="font-mono text-xs tracking-[0.3em] text-[#BF00FF] font-bold uppercase mb-2">JOIN OUTCLIP</p>
          <h2 className="font-display text-2xl md:text-3xl font-black text-black leading-tight">
            Sign in with Google to join this campaign and start earning!
          </h2>
        </div>

        {/* Value Props */}
        <div className="my-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-6 h-6 rounded-full bg-[#2CFF05]/20 border border-black flex items-center justify-center text-black shrink-0 mt-0.5">
              <Zap size={12} className="fill-black text-black" />
            </div>
            <div>
              <p className="font-display font-black text-sm text-black">1-Click Verify</p>
              <p className="text-xs text-zinc-600 font-mono mt-0.5">Connect your channel instantly without tedious manual proof.</p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="w-6 h-6 rounded-full bg-[#00F0FF]/20 border border-black flex items-center justify-center text-black shrink-0 mt-0.5">
              <Coins size={12} className="fill-black text-black" />
            </div>
            <div>
              <p className="font-display font-black text-sm text-black">Instant UPI / Bank Payout</p>
              <p className="text-xs text-zinc-600 font-mono mt-0.5">Cash out your earnings directly into your UPI or bank account.</p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="w-6 h-6 rounded-full bg-[#BF00FF]/20 border border-black flex items-center justify-center text-black shrink-0 mt-0.5">
              <ShieldCheck size={12} className="fill-white text-black" />
            </div>
            <div>
              <p className="font-display font-black text-sm text-black">Merit-Based Bounties</p>
              <p className="text-xs text-zinc-600 font-mono mt-0.5">Earn strictly on performance and viewership metrics. Clear and transparent rules.</p>
            </div>
          </div>
        </div>

        {/* Action Button */}
        <button 
          onClick={handleGoogleLogin} 
          className="w-full oc-btn oc-btn-primary py-3 rounded-xl border-2 border-black bg-[#2CFF05] text-black font-display font-black text-center shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:translate-y-[-2px] hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] active:translate-y-[1px] active:shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] transition-all flex items-center justify-center gap-2"
          data-testid="auth-modal-login-btn"
        >
          <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
            <path
              fill="currentColor"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="currentColor"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="currentColor"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
            />
            <path
              fill="currentColor"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
            />
          </svg>
          Continue with Google
        </button>

        {/* Branding Footer */}
        <p className="text-[10px] text-zinc-500 font-mono text-center mt-4">
          By signing in, you agree to our Terms of Service & Privacy Policy.
        </p>
      </div>
    </div>
  );
}
