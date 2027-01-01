import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { authSession } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import AuthLoadingScreen from "@/components/AuthLoadingScreen";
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
          return;
        }
        // done by freebuff — send each account to the page for its real role
        if (!user?.role) {
          navigate("/onboarding", { replace: true });
        } else if (user.role === "ADMIN") {
          navigate("/app/admin", { replace: true });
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
      <div
        className="min-h-screen flex items-center justify-center p-6"
        style={{
          background:
            "radial-gradient(ellipse 55% 45% at 50% 46%, #1f211a 0%, #141414 58%, #0b0b0c 100%)",
          color: "#f4efe4",
        }}
        data-testid="auth-callback-error"
      >
        <div
          className="text-center max-w-md w-full p-7 rounded-[24px]"
          style={{
            background: "#1b1b1d",
            border: "1px solid rgba(255, 107, 107, 0.35)",
            boxShadow: "0 20px 50px rgba(0, 0, 0, 0.5)",
          }}
        >
          <div
            className="w-12 h-12 rounded-[14px] mx-auto mb-4 flex items-center justify-center"
            style={{ background: "rgba(255, 107, 107, 0.14)", color: "#ff6b6b" }}
          >
            <AlertCircle size={24} />
          </div>
          <h2 className="text-[20px] font-bold tracking-[-0.02em] mb-2">
            Authentication failed
          </h2>
          <p className="text-[14px] mb-5 leading-relaxed" style={{ color: "#bebebe" }}>
            {errorMsg}
          </p>
          <p className="text-[12px]" style={{ color: "#868686" }}>
            Redirecting back to home…
          </p>
        </div>
      </div>
    );
  }

  return <AuthLoadingScreen label="Signing you in…" testId="auth-callback" />;
}
