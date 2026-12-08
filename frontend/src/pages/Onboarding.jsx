import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { setRole, clearApiCache } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { Logo } from "@/components/Logo";
import { Scissors, Megaphone, AlertCircle } from "lucide-react";

export default function Onboarding() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(null);
  const [error, setError] = useState(null);

  const pick = async (role) => {
    setLoading(role);
    setError(null);
    try {
      const u = await setRole(role);
      clearApiCache();
      setUser(u);
      navigate("/app/dashboard", { replace: true });
    } catch (e) {
      const detail = e.response?.data?.detail;
      setError(typeof detail === "string" ? detail : (e.message || "Failed to save role. Please try again."));
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="min-h-screen bg-black text-white flex items-center justify-center p-6" data-testid="onboarding">
      <div className="max-w-4xl w-full">
        <Logo size={48} />
        <h1 className="font-display text-4xl md:text-5xl font-black mt-8">Who are you on Outclipped?</h1>
        <p className="text-gray-400 mt-3 max-w-xl">Pick the role that matches what you'll do most.</p>
        {error && (
          <div className="mt-6 p-4 rounded-xl border-2 border-red-500 bg-red-500/20 text-red-200 flex items-center gap-3 font-mono text-xs" data-testid="onboarding-error">
            <AlertCircle size={18} className="text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        <div className="mt-10 grid md:grid-cols-2 gap-6">
          <button onClick={() => pick("EDITOR")} disabled={loading}
            data-testid="role-editor-btn"
            className="oc-card text-left" style={{ background: "#2CFF05", color: "#000" }}>
            <Scissors size={36} />
            <h2 className="font-display text-3xl font-black mt-4">I'm an Editor</h2>
            <p className="text-sm mt-2">Hunt bounties, submit clips, climb leaderboards, get paid by performance.</p>
            <p className="font-mono text-xs mt-6 tracking-[0.2em]">{loading === "EDITOR" ? "PICKING…" : "PICK EDITOR →"}</p>
          </button>
          <button onClick={() => pick("CREATOR")} disabled={loading}
            data-testid="role-creator-btn"
            className="oc-card text-left" style={{ background: "#BF00FF", color: "#fff" }}>
            <Megaphone size={36} />
            <h2 className="font-display text-3xl font-black mt-4">I'm a Creator</h2>
            <p className="text-sm mt-2">Post campaigns, fund escrow, source high-quality clips from a global editor pool.</p>
            <p className="font-mono text-xs mt-6 tracking-[0.2em]">{loading === "CREATOR" ? "PICKING…" : "PICK CREATOR →"}</p>
          </button>
        </div>
      </div>
    </div>
  );
}
