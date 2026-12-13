import React, { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Logo } from "@/components/Logo";
import { ArrowRight, Coins, Sparkles, Megaphone, Instagram, AlertTriangle } from "lucide-react";
import { listCampaigns, redirectToGoogleLogin } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";

const heroTitleContainer = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.08,
      delayChildren: 0.02,
    },
  },
};

const heroWordVariant = {
  hidden: {
    opacity: 0,
    y: 18,
    filter: "blur(4px)",
    scale: 0.98,
  },
  visible: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    scale: 1,
    transition: {
      duration: 0.38,
      ease: [0.22, 1, 0.36, 1], // Snappy fast easeOut
    },
  },
};

const heroFadeUp = {
  hidden: { opacity: 0, y: 14 },
  visible: (customDelay = 0.28) => ({
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.35,
      delay: customDelay,
      ease: [0.22, 1, 0.36, 1],
    },
  }),
};


const DiscordIcon = ({ size = 22, className = "" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.893.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/>
  </svg>
);

const SOCIALS = [
  {
    Icon: Instagram,
    label: "Instagram",
    handle: "@out.clippedu",
    href: "https://www.instagram.com/out.clippedu?igsh=YzI3eTYyY3NxODNn",
    iconBg: "bg-gradient-to-tr from-[#f09433] via-[#dc2743] to-[#bc1888]",
  },
  {
    Icon: DiscordIcon,
    label: "Discord",
    handle: "@outclip",
    href: "https://discord.gg/outclip",
    iconBg: "bg-[#5865F2]",
  },
];

export default function Landing() {
  const { user } = useAuth();
  const [isSigningIn, setIsSigningIn] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const searchParams = new URLSearchParams(location.search);
  const authError = searchParams.get("error");

  const login = () => {
    redirectToGoogleLogin();
  };

  const handleStartEarning = () => {
    if (user) {
      setIsSigningIn(true);
      setTimeout(() => {
        navigate("/app/dashboard");
      }, 2000);
    } else {
      redirectToGoogleLogin();
    }
  };

  const handleCreateCampaign = () => {
    if (user) {
      setIsSigningIn(true);
      setTimeout(() => {
        if (user.role === "CREATOR" || user.role === "ADMIN") {
          navigate("/app/campaigns/new");
        } else {
          navigate("/creator-apply");
        }
      }, 2000);
    } else {
      navigate("/creator-apply");
    }
  };

  const [liveCampaigns, setLiveCampaigns] = useState([]);

  useEffect(() => {
    if (!user) {
      setLiveCampaigns([]);
      return;
    }
    // Fetch active campaigns (status = ACTIVE) once authenticated
    listCampaigns({ status: "ACTIVE" })
      .then((data) => {
        // Ensure we have an array and only active/approved campaigns
        const raw = Array.isArray(data) ? data : [];
        const campaigns = raw.filter(c => ["active", "published", "approved"].includes(String(c?.status).trim().toLowerCase()));
        setLiveCampaigns(campaigns);
      })
      .catch(() => {
        setLiveCampaigns([]);
      });
  }, [user]);

  // Build ticker items based on the number of active campaigns
  const ticker = (() => {
    const count = liveCampaigns.length;
    if (count === 0) {
      return [{ name: "Campaigns launching soon.", bounty: 0 }];
    }
    if (count === 1) {
      return [
        { name: liveCampaigns[0].title, bounty: liveCampaigns[0].bounty_pool },
        { name: "More campaigns coming soon.", bounty: 0 },
        { name: "More campaigns coming soon.", bounty: 0 },
      ];
    }
    if (count === 2) {
      return [
        { name: liveCampaigns[0].title, bounty: liveCampaigns[0].bounty_pool },
        { name: liveCampaigns[1].title, bounty: liveCampaigns[1].bounty_pool },
        { name: "More campaigns coming soon.", bounty: 0 },
      ];
    }
    // 3 or more
    return liveCampaigns.slice(0, 3).map(c => ({ name: c.title, bounty: c.bounty_pool }));
  })();

  if (isSigningIn) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center z-[9999]" data-testid="auth-callback">
        <div className="text-center animate-in fade-in duration-200">
          <Logo size={80} />
          <p className="mt-8 font-mono text-sm tracking-[0.3em] text-[#2CFF05] oc-pulse">SIGNING YOU IN…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white overflow-x-hidden" data-testid="landing-page">
      {authError && (
        <div className="bg-red-600 text-white font-mono text-xs tracking-[0.1em] text-center py-3 px-4 flex items-center justify-center gap-2" data-testid="auth-error-banner">
          <AlertTriangle size={16} />
          <span>Login failed: {decodeURIComponent(authError)}</span>
        </div>
      )}
      {location.state?.fromDashboard && (
        <div className="bg-[#BF00FF] text-white font-mono text-xs tracking-[0.1em] text-center py-2 px-4 uppercase" data-testid="dashboard-cta">
          Sign in to access your dashboard
        </div>
      )}
      {/* nav */}
      <header className="w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-10 py-5 sm:py-6 flex items-center justify-between">
        <Logo size={40} />
        <button onClick={login} className="oc-btn oc-btn-primary" data-testid="header-login-btn">
          Sign in with Google <ArrowRight size={16} />
        </button>
      </header>

      {/* hero */}
      <section className="w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-10 pt-10 sm:pt-14 pb-8 sm:pb-10">
        <div className="max-w-4xl">
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: "easeOut" }}
          >
            <span className="oc-chip" style={{ background: "#2CFF05", color: "#000" }}>MERIT-BASED · NO GATEKEEPERS</span>
          </motion.div>

          <motion.h1
            className="font-display font-black text-4xl sm:text-5xl md:text-6xl lg:text-7xl mt-5 sm:mt-6 leading-[0.95] tracking-tight"
            variants={heroTitleContainer}
            initial="hidden"
            animate="visible"
          >
            <motion.span variants={heroWordVariant} className="inline-block text-white">
              Outperform.
            </motion.span>
            <br />
            <motion.span
              variants={heroWordVariant}
              className="inline-block text-[#2CFF05] drop-shadow-[0_0_30px_rgba(44,255,5,0.35)]"
            >
              Climb.
            </motion.span>
            <br />
            <motion.span
              variants={heroWordVariant}
              className="inline-block text-[#BF00FF] drop-shadow-[0_0_30px_rgba(191,0,255,0.35)]"
            >
              Earn.
            </motion.span>
          </motion.h1>

          <motion.p
            variants={heroFadeUp}
            custom={0.28}
            initial="hidden"
            animate="visible"
            className="mt-5 sm:mt-6 text-base sm:text-lg text-gray-300 max-w-xl"
          >
            The first bounty marketplace for short-form video editors where pay is a pure
            function of performance. Views × Retention × Engagement × Hit Multiplier.
            That's it.
          </motion.p>
          <motion.div
            variants={heroFadeUp}
            custom={0.35}
            initial="hidden"
            animate="visible"
            className="mt-8 flex flex-wrap gap-3"
          >
            <button onClick={handleStartEarning} className="oc-btn oc-btn-primary" data-testid="hero-login-btn">
              Start earning <ArrowRight size={16} />
            </button>
            <button onClick={handleCreateCampaign} className="oc-btn oc-btn-secondary" data-testid="hero-creator-btn">
              Create Campaign
            </button>
          </motion.div>
        </div>
      </section>

      {/* live ticker */}
      <section className="border-y-2 border-[#2D2D2D] bg-black" data-testid="live-ticker">
        <div className="flex items-stretch">
          <div className="flex items-center gap-2 px-5 py-4 bg-[#2CFF05] text-black font-mono text-xs tracking-[0.25em] flex-shrink-0 border-r-2 border-black z-10">
            <span className="oc-live-dot" />
            LIVE
          </div>
          <div className="flex-1 overflow-hidden relative">
            <div className="oc-ticker-track flex gap-8 py-4 px-6 whitespace-nowrap">
              {ticker.map((c, i) => (
                <span key={i} className="font-mono text-sm tracking-wider text-white" data-testid={`ticker-item-${i}`}>
                  {c.name} <span className="text-[#2CFF05] font-bold">${c.bounty.toLocaleString()}</span>
                  <span className="text-[#2D2D2D] ml-8">|</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* how */}
      <section className="bg-white text-black py-12 sm:py-16 md:py-20" data-testid="how-section">
        <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-10">
          <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">HOW IT WORKS</p>
          <h2 className="font-display text-3xl sm:text-4xl md:text-5xl font-black mt-3">A formula, not an opinion.</h2>
          <div className="mt-8 sm:mt-12 grid sm:grid-cols-2 md:grid-cols-3 gap-5 sm:gap-6">
            {[
              { icon: Megaphone, color: "#2CFF05", title: "Creators post a bounty", body: "Set a pool, drop source video links from Drive, pick guidelines. Escrow funds instantly." },
              { icon: Sparkles, color: "#BF00FF", title: "Editors compete", body: "Submit unlimited clips. Every view, retention point and engagement % gets weighed and scored." },
              { icon: Coins, color: "#2D2D2D", title: "Pool splits by performance", body: "Reward = your OCV ÷ campaign OCV × pool. Hit a million? +50% multiplier on top." },
            ].map((s, i) => (
              <div key={i} className="oc-card" style={{ background: s.color, color: s.color === "#2D2D2D" ? "#fff" : (s.color === "#2CFF05" ? "#000" : "#fff") }}>
                <s.icon size={28} />
                <h3 className="font-display text-2xl font-black mt-4">{s.title}</h3>
                <p className="text-sm mt-2 opacity-90">{s.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* footer cta */}
      <section className="bg-black py-16 sm:py-20 text-center">
        <h2 className="font-display text-3xl sm:text-4xl md:text-6xl font-black px-6">
          Start <span className="text-[#2CFF05]">Outclipping</span> Today
        </h2>
        <p className="text-gray-400 mt-4 max-w-xl mx-auto px-4 text-sm sm:text-base">No favouritism. No gatekeepers. Just throughput.</p>
        <button onClick={handleStartEarning} className="oc-btn oc-btn-primary mt-8" data-testid="footer-login-btn">
          Get in <ArrowRight size={16} />
        </button>
      </section>

      {/* socials */}
      <section className="bg-black pt-12 sm:pt-16 pb-10 sm:pb-12 border-t-2 border-[#2D2D2D]" data-testid="socials-section">
        <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-10">
          <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">FOLLOW · CONNECT · BUILD</p>
          <h3 className="font-display text-2xl sm:text-3xl md:text-4xl font-black mt-3 text-white">Stay in the loop.</h3>
          <div className="mt-6 sm:mt-8 flex flex-wrap items-center gap-4 sm:gap-6">
            {SOCIALS.map(({ Icon, label, handle, href, iconBg }) => (
              <a
                key={label}
                href={href}
                target="_blank"
                rel="noreferrer"
                className="group inline-flex items-center gap-4 p-2 pr-7 rounded-full bg-[#00F0FF] border-2 border-black hover:scale-105 active:scale-95 transition-all shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:shadow-[5px_5px_0px_0px_#2CFF05]"
                data-testid={`social-${label.toLowerCase().replace(/[^a-z]/g, "")}`}
              >
                <div className={`w-11 h-11 rounded-full ${iconBg} flex items-center justify-center text-white shadow-md flex-shrink-0 group-hover:rotate-6 transition-transform`}>
                  <Icon size={22} className="text-white" />
                </div>
                <div className="flex flex-col text-left">
                  <span className="font-mono text-[9px] uppercase font-bold tracking-widest text-black/70 leading-none">{label}</span>
                  <span className="font-display font-black text-base sm:text-lg text-black tracking-tight mt-0.5">{handle}</span>
                </div>
              </a>
            ))}
          </div>
          <p className="text-xs text-gray-600 mt-10 sm:mt-14 font-mono">© OUTCLIPPED · OUTPERFORM. CLIMB. EARN.</p>
        </div>
      </section>

      <style>{`
        @keyframes oc-ticker { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
        .oc-ticker-track { animation: oc-ticker 38s linear infinite; width: max-content; }
        @keyframes oc-blink { 0%,100%{opacity:1} 50%{opacity:.25} }
        .oc-live-dot { width:10px; height:10px; border-radius:50%; background:#FF0033; animation: oc-blink 1s ease-in-out infinite; box-shadow: 0 0 8px #FF0033; }
      `}</style>
    </div>
  );
}
