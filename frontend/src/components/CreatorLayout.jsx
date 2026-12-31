import React, { useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { Menu, X, User, Users, LogOut } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { AppLayout } from "@/components/layout/AppLayout";
import "@/styles/creator-theme.css";

const THEME_STORAGE_KEY = "oc_creator_dark_mode";
const COLLAPSE_STORAGE_KEY = "oc_creator_sidebar_collapsed";

/* ── Exact Clipster Outline & Brand SVGs ─────────────────────────────────── */
export const ClapperBrandMark = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
    <path
      d="M4 11H20V19C20 20.1046 19.1046 21 18 21H6C4.89543 21 4 20.1046 4 19V11Z"
      fill="currentColor"
    />
    <path
      d="M4.3 6.2L6.8 5.5L8.7 9.2L5.1 9.9C4.4 10 3.8 9.5 3.7 8.8L3.4 7.3C3.3 6.7 3.7 6.3 4.3 6.2Z"
      fill="currentColor"
    />
    <path d="M8.5 5.1L12.1 4.4L14 8.1L10.4 8.8L8.5 5.1Z" fill="currentColor" />
    <path d="M13.8 4.1L17.4 3.4L19.3 7.1L15.7 7.8L13.8 4.1Z" fill="currentColor" />
  </svg>
);

const CollapseRailIcon = ({ collapsed }) => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{
      transform: collapsed ? "rotate(180deg)" : "none",
      transition: "transform 0.18s cubic-bezier(0.4, 0, 0.2, 1)",
    }}
    aria-hidden="true"
  >
    <rect x="3" y="4" width="18" height="16" rx="4" />
    <path d="M9 4V20" />
    <path d="M15 9.5L12.5 12L15 14.5" />
  </svg>
);

const HomeNavIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
    <path d="M4 10.5L12 4L20 10.5V19C20 20.1 19.1 21 18 21H6C4.9 21 4 20.1 4 19V10.5Z" />
  </svg>
);

const MegaphoneNavIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
    <path d="M18 4L8 8.5H5C3.9 8.5 3 9.4 3 10.5V12.5C3 13.6 3.9 14.5 5 14.5H8L18 19V4Z" />
    <path d="M8 14.5L9.5 19.5C9.7 20.1 10.3 20.5 11 20.3C11.7 20.1 12.1 19.4 11.9 18.7L10.8 14.5" />
    <path d="M21 9.5C21.7 10.2 21.7 12.8 21 13.5" />
  </svg>
);

const AnalyticsNavIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
    <path d="M4 4V18C4 19.1 4.9 20 6 20H20" />
    <path d="M7.5 14.5L11.5 10.5L14.5 13.5L19.5 8.5" />
  </svg>
);

const WalletNavIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
    <path d="M19 7V5.5C19 4.67 18.33 4 17.5 4H5.5C4.12 4 3 5.12 3 6.5V17.5C3 18.88 4.12 20 5.5 20H19.5C20.33 20 21 19.33 21 18.5V8.5C21 7.67 20.33 7 19.5 7H5.5C4.67 7 4 6.33 4 5.5" />
    <circle cx="17" cy="13.5" r="1.25" fill="currentColor" stroke="none" />
  </svg>
);

const BoltNavIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
    <path d="M13 3L5 14H12L11 21L19 10H12L13 3Z" />
  </svg>
);

const WhatsAppBadgeIcon = () => (
  <span
    className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
    style={{ background: "var(--whatsapp)" }}
    aria-hidden="true"
  >
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
      <path
        d="M12 3.2C7.14 3.2 3.2 7.06 3.2 11.83C3.2 13.38 3.62 14.88 4.41 16.19L3.15 20.8L7.92 19.57C9.18 20.23 10.57 20.57 12 20.57C16.86 20.57 20.8 16.71 20.8 11.94C20.8 7.17 16.86 3.2 12 3.2Z"
        stroke="#ffffff"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path
        d="M9.4 8.7C9.2 8.25 9.02 8.24 8.84 8.23H8.37C8.2 8.23 7.93 8.29 7.7 8.54C7.47 8.79 6.83 9.39 6.83 10.6C6.83 11.81 7.72 12.98 7.85 13.15C7.98 13.32 9.58 15.88 12.12 16.87C14.23 17.7 14.66 17.53 15.12 17.49C15.58 17.45 16.6 16.89 16.81 16.3C17.02 15.71 17.02 15.21 16.96 15.11C16.9 15.01 16.73 14.95 16.48 14.82C16.23 14.69 15.02 14.1 14.79 14.01C14.56 13.92 14.4 13.88 14.23 14.13C14.06 14.38 13.58 14.95 13.43 15.11C13.28 15.28 13.14 15.3 12.89 15.17C12.64 15.04 11.83 14.78 10.88 13.93C10.14 13.27 9.64 12.46 9.49 12.21C9.34 11.96 9.47 11.82 9.6 11.7C9.71 11.59 9.85 11.41 9.98 11.26C10.11 11.11 10.15 11 10.23 10.83C10.31 10.66 10.27 10.51 10.21 10.39C10.15 10.26 9.63 9.04 9.4 8.7Z"
        fill="#ffffff"
      />
    </svg>
  </span>
);

const MoonIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
    <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5A8.5 8.5 0 1 0 20.5 14.5Z" />
  </svg>
);

const ChevronSmallIcon = ({ up = false }) => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="shrink-0"
    style={{
      transform: up ? "rotate(180deg)" : "none",
      transition: "transform 0.15s ease",
    }}
    aria-hidden="true"
  >
    <path d="M6 9L12 15L18 9" />
  </svg>
);

const CREATOR_NAV = [
  { to: "/app/dashboard", label: "Dashboard", tid: "nav-dashboard", Icon: HomeNavIcon },
  { to: "/app/campaigns", label: "Campaigns", tid: "nav-campaigns", Icon: MegaphoneNavIcon },
  { to: "/app/analytics", label: "Analytics", tid: "nav-analytics", Icon: AnalyticsNavIcon },
  { to: "/app/wallet", label: "Balance", tid: "nav-wallet", Icon: WalletNavIcon },
  { to: "/app/talent", label: "Talent", tid: "nav-talent-rail", Icon: BoltNavIcon },
];

const resolveTopbarTitle = (pathname) => {
  if (pathname === "/app/dashboard") return "Dashboard";
  if (pathname === "/app/analytics") return "Analytics";
  if (pathname === "/app/wallet") return "Balance";
  if (pathname === "/app/campaigns/new") return "Create campaign";
  if (/^\/(?:app\/)?campaigns\/[^/]+\/funding/.test(pathname)) return "Fund campaign";
  if (/^\/(?:app\/)?campaigns\/[^/]+\/submissions/.test(pathname)) return "Submissions";
  if (/^\/(?:app\/)?campaigns\/[^/]+/.test(pathname)) return "Campaign details";
  if (pathname.startsWith("/app/campaigns") || pathname.startsWith("/campaigns")) return "Campaigns";
  if (pathname.startsWith("/app/talent")) return "Talent";
  if (pathname.startsWith("/app/profile")) return "Profile";
  if (pathname.startsWith("/app/contact")) return "Contact";
  if (pathname.startsWith("/app/resources")) return "Resources";
  return "Dashboard";
};

export const CreatorLayout = ({ children }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [isDark, setIsDark] = useState(() => {
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === null) return true;
      return stored === "true";
    } catch {
      return true;
    }
  });

  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });

  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    setAvatarBroken(false);
  }, [user?.avatar_url]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) {
      document.addEventListener("mousedown", handleOutside);
    }
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [menuOpen]);

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(THEME_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSE_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const isNavActive = (to) => {
    if (to === "/app/dashboard") return location.pathname === "/app/dashboard";
    if (to === "/app/campaigns") {
      return (
        location.pathname.startsWith("/app/campaigns") ||
        location.pathname.startsWith("/campaigns")
      );
    }
    return location.pathname === to;
  };

  const closeAll = () => {
    setMobileOpen(false);
    setMenuOpen(false);
  };

  const brandLabel = user?.brand_name || user?.display_name || user?.name || "Your brand";
  const displayName = user?.display_name || user?.name || "Creator";
  const userInitial = String(displayName).trim().charAt(0).toUpperCase() || "C";
  const brandInitial = String(brandLabel).trim().charAt(0).toUpperCase() || "B";
  const hasCustomAvatar =
    Boolean(user?.avatar_url) &&
    !String(user.avatar_url).includes("api.dicebear.com") &&
    !avatarBroken;
  const topbarTitle = resolveTopbarTitle(location.pathname);

  return (
    <div className={`creator-portal ${isDark ? "dark" : ""} flex min-h-screen w-full`}>
      {/* Mobile top bar (<1024px) */}
      <div
        className="lg:hidden fixed top-0 left-0 right-0 z-40 h-[56px] flex items-center justify-between px-4 border-b border-[var(--border)] bg-[var(--bg)]"
        data-testid="mobile-topbar"
      >
        <button
          type="button"
          onClick={() => {
            navigate("/app/dashboard");
            closeAll();
          }}
          className="inline-flex items-center gap-2 text-[14px] font-extrabold tracking-[0.04em] uppercase text-[var(--text)]"
          style={{ fontFamily: "'Geist', sans-serif" }}
          data-testid="mobile-logo"
        >
          <ClapperBrandMark size={20} />
          <span>OUTCLIPPED</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="p-2 text-[var(--text)]"
          aria-label="Open menu"
          data-testid="hamburger-btn"
        >
          <Menu size={22} />
        </button>
      </div>

      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/60 z-40"
          onClick={() => setMobileOpen(false)}
          data-testid="sidebar-overlay"
        />
      )}

      {/* Desktop Fixed / Mobile Drawer Sidebar */}
      <aside
        className={`cp-sidebar ${collapsed ? "lg:w-[76px]" : "lg:w-[240px]"} w-[240px] shrink-0
          flex flex-col px-4 py-4 select-none
          fixed top-0 left-0 bottom-0 z-50
          ${mobileOpen ? "translate-x-0" : "-translate-x-full"} lg:translate-x-0`}
        data-testid="sidebar"
      >
        {/* Top section: Logo + Collapse + Brand Switcher */}
        <div className="shrink-0">
          <div
            className={`flex items-center ${
              collapsed ? "lg:flex-col lg:gap-3" : "justify-between"
            } px-1 pt-1 pb-4`}
          >
            <button
              type="button"
              onClick={() => {
                navigate("/app/dashboard");
                closeAll();
              }}
              className="inline-flex items-center gap-2 text-[var(--text)] text-left"
              style={{ fontFamily: "'Geist', sans-serif" }}
              title="OutClipped"
              data-testid="sidebar-logo"
            >
              <ClapperBrandMark size={22} />
              {!collapsed && (
                <span className="text-[14px] font-extrabold tracking-[0.04em] uppercase">
                  OUTCLIPPED
                </span>
              )}
            </button>

            {/* Desktop collapse button */}
            <button
              type="button"
              onClick={toggleCollapsed}
              className="hidden lg:inline-flex w-8 h-8 rounded-full items-center justify-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover)] transition-colors"
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              <CollapseRailIcon collapsed={collapsed} />
            </button>

            {/* Mobile close button */}
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="lg:hidden p-1 text-[var(--muted)] hover:text-[var(--text)]"
              aria-label="Close menu"
              data-testid="sidebar-close"
            >
              <X size={18} />
            </button>
          </div>

          {/* Brand / Workspace Switcher Pill (50px tall secondary button spec) */}
          <button
            type="button"
            onClick={() => {
              navigate("/app/profile");
              closeAll();
            }}
            className={`cp-brand-switcher mb-4 ${collapsed ? "lg:justify-center lg:px-0" : ""}`}
            title={brandLabel}
            data-testid="creator-brand-pill"
          >
            {hasCustomAvatar ? (
              <img
                src={user.avatar_url}
                alt=""
                referrerPolicy="no-referrer"
                onError={() => setAvatarBroken(true)}
                className="w-8 h-8 rounded-[8px] object-cover shrink-0 border border-[var(--border)]"
              />
            ) : (
              <span
                className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[13px] font-bold shrink-0"
                style={{
                  background: "var(--accent-soft)",
                  color: "var(--accent)",
                  border: "1px solid var(--accent-mid)",
                }}
              >
                {brandInitial}
              </span>
            )}
            {!collapsed && (
              <>
                <span className="flex-1 min-w-0 text-left text-[14px] font-medium text-[var(--text)] truncate">
                  {brandLabel}
                </span>
                <span className="text-[var(--muted)]">
                  <ChevronSmallIcon />
                </span>
              </>
            )}
          </button>
        </div>

        {/* Middle nav section (scrolls internally only on very short viewports) */}
        <nav className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
          {CREATOR_NAV.map((item) => {
            const active = isNavActive(item.to);
            const Icon = item.Icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                title={collapsed ? item.label : undefined}
                data-testid={item.tid}
                className={`cp-nav-link ${active ? "active" : ""} ${
                  collapsed ? "lg:justify-center lg:px-0" : ""
                }`}
              >
                <Icon />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        {/* Bottom section: WhatsApp card, Dark mode switch, User menu */}
        <div className="shrink-0 pt-4 space-y-3">
          <button
            type="button"
            onClick={() => {
              navigate("/app/contact");
              closeAll();
            }}
            title={collapsed ? "Chat with us on WhatsApp" : undefined}
            className={`w-full text-left p-3 rounded-[12px] border border-[var(--border)] bg-transparent hover:bg-[var(--card)] hover:border-[var(--border-hover)] transition-colors flex items-start gap-3 ${
              collapsed ? "lg:justify-center lg:p-2.5" : ""
            }`}
            data-testid="nav-contact"
          >
            <WhatsAppBadgeIcon />
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold text-[var(--text)] leading-tight">
                  Chat with us
                </p>
                <p className="text-[12px] text-[var(--muted)] mt-1 leading-[1.35]">
                  Questions? Message us on WhatsApp.
                </p>
              </div>
            )}
          </button>

          {/* Dark mode switch row */}
          <div
            onClick={toggleTheme}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                toggleTheme();
              }
            }}
            title="Toggle dark mode"
            className={`w-full flex items-center ${
              collapsed ? "lg:justify-center" : "justify-between"
            } px-2 py-1.5 rounded-[12px] text-[14px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover)] cursor-pointer transition-colors`}
            data-testid="creator-theme-toggle"
          >
            {!collapsed && (
              <span className="inline-flex items-center gap-2.5">
                <MoonIcon />
                <span>Dark mode</span>
              </span>
            )}
            <span
              className={`cp-switch ${isDark ? "on" : ""}`}
              aria-checked={isDark}
              role="switch"
            >
              <span className="cp-switch-knob" />
            </span>
          </div>

          {/* User footer row */}
          <div className="relative" ref={menuRef}>
            {menuOpen && (
              <div
                className="absolute bottom-full left-0 right-0 mb-2 bg-[var(--card)] border border-[var(--border)] rounded-[12px] p-1.5 shadow-xl z-50 space-y-0.5 min-w-[180px]"
                data-testid="creator-user-menu"
              >
                <button
                  type="button"
                  onClick={() => {
                    navigate("/app/profile");
                    closeAll();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[8px] text-[14px] font-medium text-[var(--text)] hover:bg-[var(--nav-active)] transition-colors text-left"
                  data-testid="nav-profile"
                >
                  <User size={15} className="text-[var(--muted)]" />
                  <span>Profile</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigate("/app/talent");
                    closeAll();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[8px] text-[14px] font-medium text-[var(--text)] hover:bg-[var(--nav-active)] transition-colors text-left"
                  data-testid="nav-talent"
                >
                  <Users size={15} className="text-[var(--muted)]" />
                  <span>Talent</span>
                </button>
                <div className="my-1 border-t border-[var(--border)]" />
                <button
                  type="button"
                  onClick={() => {
                    closeAll();
                    logout();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[8px] text-[14px] font-medium text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--nav-active)] transition-colors text-left"
                  data-testid="nav-logout"
                >
                  <LogOut size={15} />
                  <span>Log out</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className={`w-full flex items-center ${
                collapsed ? "lg:justify-center lg:px-0" : "justify-between px-2"
              } py-1.5 rounded-[12px] hover:bg-[var(--nav-hover)] transition-colors text-left gap-2.5`}
              title={displayName}
              data-testid="sidebar-user"
            >
              {hasCustomAvatar ? (
                <img
                  src={user.avatar_url}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarBroken(true)}
                  className="w-8 h-8 rounded-full object-cover shrink-0 border border-[var(--border)]"
                />
              ) : (
                <span
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[13px] font-bold shrink-0"
                  style={{ background: "var(--brand-cyan)", color: "#1e1e1e" }}
                >
                  {userInitial}
                </span>
              )}
              {!collapsed && (
                <>
                  <span className="flex-1 min-w-0 text-[14px] font-medium text-[var(--text)] truncate uppercase">
                    {displayName}
                  </span>
                  <span className="text-[var(--muted)]">
                    <ChevronSmallIcon up={menuOpen} />
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column (Topbar + Scrollable Content) */}
      <div
        className={`flex-1 min-w-0 flex flex-col bg-[var(--bg)] text-[var(--text)] pt-[56px] lg:pt-0 transition-[margin] duration-200 ${
          collapsed ? "lg:ml-[76px]" : "lg:ml-[240px]"
        }`}
      >
        {/* Desktop Top Header Bar (64px tall, 1px #424242 bottom divider) */}
        <header className="hidden lg:flex cp-topbar sticky top-0 z-30">
          <span
            className="text-[20px] font-bold tracking-[-0.02em]"
            style={{
              fontFamily: "'Geist', sans-serif",
              color: isDark ? "var(--muted)" : "var(--text)",
            }}
          >
            {topbarTitle}
          </span>
        </header>

        {/* Page Body */}
        <main className="flex-1 min-w-0 p-5 lg:p-6">
          <div className="w-full max-w-[1536px]">{children}</div>
        </main>
      </div>
    </div>
  );
};

export const RoleAwareLayout = ({ children }) => {
  const { user } = useAuth();
  if (user?.role === "CREATOR") {
    return <CreatorLayout>{children}</CreatorLayout>;
  }
  return <AppLayout>{children}</AppLayout>;
};

export default CreatorLayout;
