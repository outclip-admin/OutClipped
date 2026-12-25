import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AlertTriangle, X } from "lucide-react";
import { Logo } from "@/components/Logo";
import LandingFooter from "@/components/LandingFooter";
import { redirectToGoogleLogin } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import "@/styles/landing.css";

const FRAMES = [
  { cls: "p0", offset: "0px" },
  { cls: "p1", offset: "-150px" },
  { cls: "p2", offset: "-300px" },
  { cls: "p3", offset: "-450px" },
  { cls: "p4", offset: "-600px" },
];

const CUT_LINES = [
  { left: "150px", delay: "0.1s" },
  { left: "300px", delay: "0.2s" },
  { left: "450px", delay: "0.3s" },
  { left: "600px", delay: "0.4s" },
];

const REACTION_CHIPS = [
  {
    cls: "c0",
    style: { left: "-70px", top: "-22px", animationDelay: ".15s" },
    title: "Group chat",
    body: "bro what is this?? 😭",
  },
  {
    cls: "c1",
    style: { left: "265px", top: "318px", animationDelay: ".3s" },
    title: "2:07 am",
    body: "ok I need one 👀",
  },
  {
    cls: "c2",
    style: { right: "-75px", top: "-14px", animationDelay: ".45s" },
    title: "Comments",
    body: "link please 🔗",
  },
  {
    cls: "c3",
    style: { left: "-240px", top: "190px", animationDelay: "0s" },
    title: "Story reply",
    body: "where do I get it? 🔥",
  },
  {
    cls: "c4",
    style: { right: "-250px", top: "200px", animationDelay: ".6s" },
    title: "Shared",
    body: "send it to college gng 🚀",
  },
];

const MARQUEE_ITEMS = [
  "Product launches",
  "Film promos",
  "Music releases",
  "Podcasts",
  "Streamers",
  "App launches",
  "D2C brands",
  "College fests",
];

const INFO_CONTENT = {
  how: {
    title: "How OutClipped works",
    paragraphs: [
      <>
        <strong>1. Launch a drop:</strong> Brands and creators set a campaign budget, share source
        footage, and define clear clip guidelines.
      </>,
      <>
        <strong>2. Editors compete:</strong> Independent short-form editors cut your video into
        punchy vertical clips and post them on their own verified accounts.
      </>,
      <>
        <strong>3. Pay for verified views:</strong> Payouts split transparently across approved
        submissions based on verified performance metrics (OCV).
      </>,
    ],
    showCtas: true,
  },
  about: {
    title: "About OutClipped",
    paragraphs: [
      "OutClipped turns a single flagship video into a coordinated wave of short-form clips across independent editor accounts.",
      "No favoritism, no gatekeepers, no flat retainers for guesswork — creators get measurable distribution and editors earn strictly on verified results.",
    ],
    showCtas: true,
  },
  terms: {
    title: "Terms of Service",
    paragraphs: [
      "Creators must hold distribution rights for all source footage submitted to a campaign.",
      "Editors must post original, watermark-free edits from verified channels and comply with platform policies and campaign briefs. Artificial or manipulated views are disqualified.",
      "Campaign payouts are finalized strictly from approved, verified submissions recorded in the OutClipped settlement ledger.",
    ],
  },
  privacy: {
    title: "Privacy Policy",
    paragraphs: [
      "OutClipped collects only the account, profile, verified channel, and payout details required to operate campaigns, verify clip metrics, and settle earnings.",
      "Authentication is handled via Google OAuth. We do not sell personal user data to third parties. For data removal requests, email hello@outclip.io.",
    ],
  },
  refunds: {
    title: "Refunds & Settlements",
    paragraphs: [
      "Campaign budgets are allocated per campaign and released to editors only after settlement verification.",
      "If a funded campaign is cancelled before clips are settled, unallocated funds are refunded via the original payment method or recorded UPI refund reference.",
      "For billing or settlement questions, reach out to hello@outclip.io with your campaign ID.",
    ],
  },
};

export default function Landing() {
  const { user } = useAuth();
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [activeInfo, setActiveInfo] = useState(null);
  const signInDetailsRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();

  const searchParams = new URLSearchParams(location.search);
  const authError = searchParams.get("error");

  const closeSignInMenu = () => {
    if (signInDetailsRef.current) {
      signInDetailsRef.current.open = false;
    }
  };

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (signInDetailsRef.current && signInDetailsRef.current.open && !signInDetailsRef.current.contains(e.target)) {
        signInDetailsRef.current.open = false;
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        if (activeInfo) {
          setActiveInfo(null);
        }
        closeSignInMenu();
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeInfo]);

  const handleStartEarning = () => {
    closeSignInMenu();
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
    closeSignInMenu();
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

  const handleSignInCreator = () => {
    closeSignInMenu();
    if (user && (user.role === "CREATOR" || user.role === "ADMIN")) {
      navigate("/app/dashboard");
    } else {
      navigate("/creator-apply");
    }
  };

  const handleContactOrCall = () => {
    closeSignInMenu();
    if (user) {
      navigate("/app/contact");
    } else {
      window.open(
        // done by freebuff: Book a call mails the founder
        "https://mail.google.com/mail/?view=cm&fs=1&to=founder@outclipped.com&su=" +
        encodeURIComponent("Book a call with OutClipped"),
        "_blank",
        "noopener,noreferrer"
      );
    }
  };

  const handleNavigateProtected = (targetPath) => {
    closeSignInMenu();
    if (!user) {
      redirectToGoogleLogin();
      return;
    }
    if (targetPath === "/app/earnings" && user.role !== "EDITOR" && user.role !== "ADMIN") {
      navigate("/app/dashboard");
      return;
    }
    navigate(targetPath);
  };

  const handleFooterSignIn = () => {
    if (user) {
      navigate("/app/dashboard");
      return;
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => {
      if (signInDetailsRef.current) {
        signInDetailsRef.current.open = true;
        const summary = signInDetailsRef.current.querySelector("summary");
        if (summary) summary.focus();
      }
    }, 300);
  };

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

  const infoData = activeInfo ? INFO_CONTENT[activeInfo] : null;

  return (
    <div className="oc-landing" data-testid="landing-page">
      {/* Keep tan(atan2(...)) container-query scaling outside cssnano/postcss-calc */}
      <style>{`@media (min-width:861px){.oc-landing .oc-rig{transform:scale(tan(atan2(min(100cqh,44cqw),405px)))}}`}</style>

      {authError && (
        <div className="oc-banner-error" data-testid="auth-error-banner">
          <AlertTriangle size={16} />
          <span>Login failed: {decodeURIComponent(authError)}</span>
        </div>
      )}
      {location.state?.fromDashboard && (
        <div className="oc-banner-info" data-testid="dashboard-cta">
          Sign in to access your dashboard
        </div>
      )}

      <section className="oc-hero">
        <nav className="oc-nav" aria-label="Primary navigation">
          <Link to="/" className="oc-brand">
            OutClipped
          </Link>

          <div className="oc-nav-links">
            <button type="button" className="oc-link-btn" onClick={handleCreateCampaign}>
              For brands
            </button>
            <button type="button" className="oc-link-btn" onClick={handleCreateCampaign}>
              For creators
            </button>
            <button type="button" className="oc-link-btn" onClick={handleStartEarning}>
              For editors
            </button>
            <button type="button" className="oc-link-btn" onClick={() => setActiveInfo("how")}>
              How it works
            </button>
          </div>

          <div className="oc-nav-acts">
            <details className="oc-signin" ref={signInDetailsRef}>
              <summary>Sign in</summary>
              <div className="oc-signin-menu">
                <button
                  type="button"
                  onClick={handleSignInCreator}
                  data-testid="signin-creator-btn"
                >
                  Sign in as creator
                </button>
                <button
                  type="button"
                  onClick={handleStartEarning}
                  data-testid="header-login-btn"
                >
                  Sign in as editor
                </button>
              </div>
            </details>
            <button type="button" className="oc-btn oc-btn-line" onClick={handleContactOrCall}>
              Book a call
            </button>
            {/* top-right "Launch a campaign" button removed done by freebuff */}
          </div>
        </nav>

        <h1 className="oc-hero-title">The new era of distribution</h1>

        <p className="oc-hero-sub">
          We cut your video into clips that independent editors post on their own accounts. You pay
          for verified views.
        </p>

        <div className="oc-hero-ctas">
          <button
            type="button"
            className="oc-btn oc-btn-lime oc-btn-hero"
            onClick={handleCreateCampaign}
            data-testid="hero-creator-btn"
          >
            Launch a campaign
          </button>
          <button
            type="button"
            className="oc-btn oc-btn-line oc-btn-hero"
            onClick={handleStartEarning}
            data-testid="hero-login-btn"
          >
            Earn as an editor
          </button>
        </div>

        <div
          className="oc-wrap"
          role="img"
          aria-label="A new drop video is sliced into five film frames that spread apart and draw reactions"
        >
          <div className="oc-rig">
            {FRAMES.map((frame) => (
              <div key={frame.cls} className={`oc-ph ${frame.cls}`}>
                <div className="oc-scene" style={{ left: frame.offset }}>
                  <div className="oc-sun" />
                  <svg className="oc-big" viewBox="0 0 750 360" aria-hidden="true">
                    <text x="34" y="248" textLength="248" lengthAdjust="spacingAndGlyphs">
                      NEW
                    </text>
                    <text x="420" y="248" textLength="296" lengthAdjust="spacingAndGlyphs">
                      DROP
                    </text>
                  </svg>
                  <div className="oc-can">
                    <b>
                      YOUR
                      <br />
                      PRODUCT
                    </b>
                  </div>
                </div>
              </div>
            ))}

            {CUT_LINES.map((cut, i) => (
              <i
                key={i}
                className="oc-cut"
                style={{ left: cut.left, animationDelay: cut.delay }}
              />
            ))}

            {REACTION_CHIPS.map((chip) => (
              <div
                key={chip.cls}
                className={`oc-reaction-chip ${chip.cls}`}
                style={chip.style}
              >
                <b>{chip.title}</b>
                <br />
                {chip.body}
              </div>
            ))}
          </div>
        </div>

        <div className="oc-band">
          <div className="oc-run">
            {MARQUEE_ITEMS.map((item) => (
              <span key={item}>{item}</span>
            ))}
          </div>
          <div className="oc-run" aria-hidden="true">
            {MARQUEE_ITEMS.map((item) => (
              <span key={item}>{item}</span>
            ))}
          </div>
        </div>
      </section>

      <LandingFooter
        onLaunchCampaign={handleCreateCampaign}
        onBookCall={handleContactOrCall}
        onEditorAuth={handleStartEarning}
        onNavigateProtected={handleNavigateProtected}
        onOpenInfo={setActiveInfo}
        onContact={handleContactOrCall}
        onSignInClick={handleFooterSignIn}
      />

      {infoData && (
        <div
          className="oc-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="oc-info-modal-title"
          onClick={() => setActiveInfo(null)}
        >
          <div className="oc-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="oc-modal-header">
              <h2 id="oc-info-modal-title" className="oc-modal-title">
                {infoData.title}
              </h2>
              <button
                type="button"
                className="oc-modal-close"
                aria-label="Close modal"
                onClick={() => setActiveInfo(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="oc-modal-body">
              {infoData.paragraphs.map((para, idx) => (
                <p key={idx} style={{ margin: 0 }}>
                  {para}
                </p>
              ))}
            </div>
            {infoData.showCtas && (
              <div className="oc-modal-actions">
                <button
                  type="button"
                  className="oc-btn oc-btn-lime"
                  onClick={() => {
                    setActiveInfo(null);
                    handleCreateCampaign();
                  }}
                >
                  Launch a campaign
                </button>
                <button
                  type="button"
                  className="oc-btn oc-btn-line"
                  onClick={() => {
                    setActiveInfo(null);
                    handleStartEarning();
                  }}
                >
                  Earn as an editor
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
