import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { submitCreatorApplication, openGoogleLoginPopup } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { PartyPopper, Home, CheckCircle2 } from "lucide-react";

function PopperAnimation() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const width = (canvas.width = canvas.offsetWidth);
    const height = (canvas.height = canvas.offsetHeight);

    const colors = ["#2CFF05", "#BF00FF", "#00F0FF", "#FFD700", "#FF007F", "#FFFFFF"];
    const particles = [];

    // Burst of 45 colorful confetti particles from the popper
    for (let i = 0; i < 45; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.8;
      const speed = Math.random() * 9 + 4;
      particles.push({
        x: width / 2,
        y: height * 0.35,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: Math.random() * 6 + 4,
        color: colors[Math.floor(Math.random() * colors.length)],
        rotation: Math.random() * 360,
        rotSpeed: (Math.random() - 0.5) * 12,
        opacity: 1,
        decay: Math.random() * 0.015 + 0.008,
      });
    }

    let animId;
    const render = () => {
      ctx.clearRect(0, 0, width, height);
      let alive = false;
      particles.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.22; // gravity
        p.vx *= 0.98;
        p.vy *= 0.98;
        p.rotation += p.rotSpeed;
        p.opacity -= p.decay;

        if (p.opacity > 0) {
          alive = true;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.opacity);
          ctx.translate(p.x, p.y);
          ctx.rotate((p.rotation * Math.PI) / 180);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
          ctx.restore();
        }
      });

      if (alive) {
        animId = requestAnimationFrame(render);
      }
    };

    render();
    return () => cancelAnimationFrame(animId);
  }, []);

  return <canvas ref={canvasRef} className="absolute inset-0 pointer-events-none w-full h-full z-10" />;
}

export default function CreatorApply() {
  const { user, setUser, refresh } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    name: "",
    email: "",
    youtube: "",
    instagram: "",
    tiktok: "",
    twitter: "",
    linkedin: "",
    website: "",
    content_type: "",
    how_heard_about_us: ""
  });
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleAuthError, setGoogleAuthError] = useState("");
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");

  // Sync if already logged in
  useEffect(() => {
    if (user?.email) {
      setForm(prev => ({
        ...prev,
        email: prev.email || user.email,
        name: prev.name || user.name || "",
      }));
    }
  }, [user]);

  const handleGooglePopup = (redirectIfApproved = false) => {
    setGoogleLoading(true);
    setGoogleAuthError("");
    openGoogleLoginPopup(
      (loggedInUser) => {
        setGoogleLoading(false);
        if (loggedInUser) {
          if (setUser) setUser(loggedInUser);
          setForm(prev => ({
            ...prev,
            email: loggedInUser.email || prev.email,
            name: prev.name || loggedInUser.name || "",
          }));
          if (refresh) refresh();
          if (redirectIfApproved && (loggedInUser.role === "CREATOR" || loggedInUser.role === "ADMIN")) {
            navigate("/app/dashboard", { replace: true });
          }
        }
      },
      (err) => {
        setGoogleLoading(false);
        setGoogleAuthError(err || "Google sign-in was cancelled or failed.");
      }
    );
  };

  const login = () => {
    handleGooglePopup(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      await submitCreatorApplication(form);
      setSuccess(true);
    } catch (err) {
      setError(err.response?.data?.detail || "Failed to submit application");
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center p-6" data-testid="creator-apply-success">
        <div className="max-w-md w-full text-center bg-[#111111] border-2 border-[#2CFF05] rounded-2xl p-8 shadow-[0_0_35px_rgba(44,255,5,0.2)] relative overflow-hidden">
          <PopperAnimation />

          {/* Popper Icon */}
          <div className="relative mx-auto mb-5 w-16 h-16 flex items-center justify-center z-20">
            <div className="w-16 h-16 rounded-full bg-[#2CFF05]/10 border-2 border-[#2CFF05] flex items-center justify-center">
              <PartyPopper size={30} className="text-[#2CFF05] animate-bounce" />
            </div>
          </div>

          <h1 className="font-display text-2xl sm:text-3xl font-black mb-3 text-white relative z-20">
            Application Submitted! 🎉
          </h1>
          <p className="text-gray-300 text-sm font-sans mb-8 leading-relaxed relative z-20">
            Thank you for applying. We've received your details and our team will review your application shortly.
          </p>

          <Link
            to="/"
            className="oc-btn oc-btn-primary w-full justify-center relative z-20"
            data-testid="return-home-btn"
          >
            Return Home <Home size={16} />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white py-8 sm:py-12 px-4 sm:px-6" data-testid="creator-apply-page">
      <div className="max-w-xl mx-auto">
        <Link to="/" className="font-mono text-xs tracking-[0.2em] text-[#2D2D2D] hover:text-[#2CFF05] mb-8 inline-block" data-testid="back-to-home">
          ← BACK TO HOME
        </Link>
        <h1 className="font-display text-4xl md:text-5xl font-black mb-2">Apply as Creator</h1>
        <p className="text-gray-400 mb-6">Join the merit-based bounty marketplace and start sourcing the best clips for your content.</p>
        
        <p className="mb-8 font-mono text-sm">
          <button onClick={login} className="text-[#2CFF05] hover:underline" data-testid="already-creator-signin">Already an approved creator? Sign in</button>
        </p>

        {error && <div className="bg-red-500/20 border border-red-500 text-red-200 p-3 mb-6 text-sm">{error}</div>}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-mono tracking-widest text-gray-400 mb-2">FULL NAME *</label>
            <input
              required
              type="text"
              placeholder="Your full name"
              className="oc-input w-full"
              value={form.name}
              onChange={e => setForm({...form, name: e.target.value})}
              data-testid="apply-name"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs font-mono tracking-widest text-gray-400">EMAIL ADDRESS *</label>
              {form.email && user?.email === form.email && (
                <span className="inline-flex items-center gap-1.5 text-[#2CFF05] text-[11px] font-mono font-medium">
                  <CheckCircle2 size={13} /> Verified with Google
                </span>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  required
                  type="email"
                  placeholder="you@example.com"
                  className="oc-input flex-1"
                  value={form.email}
                  onChange={e => setForm({...form, email: e.target.value})}
                  data-testid="apply-email"
                />
                <button
                  type="button"
                  onClick={() => handleGooglePopup(false)}
                  disabled={googleLoading}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-white text-black font-semibold text-xs border-2 border-black hover:bg-gray-100 active:scale-[0.98] transition-all shadow-sm flex-shrink-0 cursor-pointer disabled:opacity-60"
                  data-testid="google-signin-popup-btn"
                  title="Sign in with Google to auto-fill your email"
                >
                  <svg className="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                  <span>{googleLoading ? "Signing in..." : "Sign in with Google"}</span>
                </button>
              </div>

              {googleAuthError && (
                <p className="text-red-400 text-xs font-mono">{googleAuthError}</p>
              )}
            </div>
          </div>
          <div>
            <label className="block text-xs font-mono tracking-widest text-gray-400 mb-2">CONTENT TYPE / NICHE *</label>
            <input
              required
              type="text"
              className="oc-input w-full"
              placeholder="e.g. Gaming, Podcasts, IRL"
              value={form.content_type}
              onChange={e => setForm({...form, content_type: e.target.value})}
              data-testid="apply-content-type"
            />
          </div>
          
          <div className="pt-4 border-t border-[#2D2D2D]">
            <label className="block text-xs font-mono tracking-widest text-gray-400 mb-4">SOCIAL LINKS (Provide at least one)</label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <input
                type="url"
                className="oc-input w-full"
                placeholder="YouTube URL"
                value={form.youtube}
                onChange={e => setForm({...form, youtube: e.target.value})}
                data-testid="apply-youtube"
              />
              <input
                type="url"
                className="oc-input w-full"
                placeholder="Instagram URL"
                value={form.instagram}
                onChange={e => setForm({...form, instagram: e.target.value})}
                data-testid="apply-instagram"
              />
              <input
                type="url"
                className="oc-input w-full"
                placeholder="TikTok URL"
                value={form.tiktok}
                onChange={e => setForm({...form, tiktok: e.target.value})}
                data-testid="apply-tiktok"
              />
              <input
                type="url"
                className="oc-input w-full"
                placeholder="Twitter/X URL"
                value={form.twitter}
                onChange={e => setForm({...form, twitter: e.target.value})}
                data-testid="apply-twitter"
              />
              <input
                type="url"
                className="oc-input w-full"
                placeholder="LinkedIn URL"
                value={form.linkedin}
                onChange={e => setForm({...form, linkedin: e.target.value})}
                data-testid="apply-linkedin"
              />
              <input
                type="url"
                className="oc-input w-full"
                placeholder="Personal Website"
                value={form.website}
                onChange={e => setForm({...form, website: e.target.value})}
                data-testid="apply-website"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-[#2D2D2D]">
            <label className="block text-xs font-mono tracking-widest text-gray-400 mb-2">HOW DID YOU HEAR ABOUT US?</label>
            <input
              type="text"
              placeholder="e.g. Twitter, YouTube, a friend"
              className="oc-input w-full"
              value={form.how_heard_about_us}
              onChange={e => setForm({...form, how_heard_about_us: e.target.value})}
              data-testid="apply-how-heard"
            />
          </div>

          <div className="pt-4">
            <button type="submit" disabled={loading} className="oc-btn oc-btn-primary w-full justify-center" data-testid="apply-submit">
              {loading ? "SUBMITTING..." : "SUBMIT APPLICATION"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
