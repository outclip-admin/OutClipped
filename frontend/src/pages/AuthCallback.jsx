import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { authSession } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { Logo } from "@/components/Logo";
import { AlertCircle } from "lucide-react";

export default function AuthCallback() {
  const navigate = useNavigate();
  const { setUser, refresh } = useAuth();
  const processed = useRef(false);
  const [errorMsg, setErrorMsg] = useState(null);

  useEffect(() => {
    if (processed.current) return;
    processed.current = true;

    const extractSessionId = () => {
      // Check hash (#session_id=...)
      const hash = window.location.hash || "";
      const matchHash = hash.match(/session_id=([^&]+)/);
      if (matchHash) return matchHash[1];

      // Check query (?session_id=...)
      const searchParams = new URLSearchParams(window.location.search);
      const querySid = searchParams.get("session_id");
      if (querySid) return querySid;

      return null;
    };

    const sid = extractSessionId();
    if (!sid) {
      console.warn("AuthCallback: No session_id found in URL");
      navigate("/?error=no_session_id", { replace: true });
      return;
    }

    (async () => {
      try {
        const startTime = Date.now();
        const user = await authSession(sid);
        if (user?.session_token) {
          localStorage.setItem("session_token", user.session_token);
        }
        setUser(user);
        console.log("AuthCallback: user authenticated successfully", user);
        // Clear hash and query params from URL history
        window.history.replaceState({}, "", window.location.pathname);
        await refresh();

        // Delay to ensure the "signing in" animation runs for at least 2 seconds
        const elapsed = Date.now() - startTime;
        const remaining = 2000 - elapsed;
        if (remaining > 0) {
          await new Promise((resolve) => setTimeout(resolve, remaining));
        }

        // If this window was opened as a popup (e.g. from CreatorApply or login popup)
        if (window.opener && !window.opener.closed) {
          try {
            window.opener.postMessage({ type: "OAUTH_AUTH_SUCCESS", user }, window.location.origin);
            window.close();
            return;
          } catch (err) {
            console.error("Popup postMessage failed", err);
          }
        }

        const savedCampaignId = sessionStorage.getItem("redirect_to_campaign");
        if (savedCampaignId) {
          sessionStorage.removeItem("redirect_to_campaign");
          navigate(`/campaigns/${savedCampaignId}`, { replace: true });
        } else {
          navigate("/app/dashboard", { replace: true });
        }
      } catch (e) {
        console.error("AuthCallback: Session exchange failed:", e);
        const errMsg = e.response?.data?.detail || e.message || "Authentication failed. Please try again.";
        setErrorMsg(errMsg);

        if (window.opener && !window.opener.closed) {
          try {
            window.opener.postMessage({ type: "OAUTH_AUTH_ERROR", error: errMsg }, window.location.origin);
            window.close();
            return;
          } catch (err) {
            console.error("Popup error postMessage failed", err);
          }
        }

        // Redirect back to landing page after brief feedback
        setTimeout(() => {
          navigate(`/?error=${encodeURIComponent(errMsg)}`, { replace: true });
        }, 1500);
      }
    })();
  }, [navigate, setUser, refresh]);

  if (errorMsg) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center p-6" data-testid="auth-callback-error">
        <div className="text-center max-w-md p-8 border-2 border-red-500 rounded-2xl bg-neutral-900 shadow-2xl">
          <AlertCircle size={48} className="text-red-500 mx-auto mb-4 animate-bounce" />
          <h2 className="font-display font-black text-xl mb-2">Authentication Failed</h2>
          <p className="text-sm text-gray-400 mb-6">{errorMsg}</p>
          <p className="font-mono text-xs text-gray-500">Redirecting you back to home...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black flex items-center justify-center" data-testid="auth-callback">
      <div className="text-center">
        <Logo size={64} />
        <p className="mt-6 font-mono text-xs tracking-[0.3em] text-[#2CFF05] oc-pulse">SIGNING YOU IN…</p>
      </div>
    </div>
  );
}
