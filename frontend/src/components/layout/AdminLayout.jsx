import React, { useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  ShieldCheck,
  Trophy,
  Wallet,
  Megaphone,
  Users,
  User,
  LogOut,
  Menu,
  X,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { TrimCutMark } from "@/components/Logo";
import { NotificationsCenter } from "@/components/NotificationsCenter";
import "@/styles/creator-theme.css";

const THEME_STORAGE_KEY = "oc_admin_dark_mode";
const COLLAPSE_STORAGE_KEY = "oc_admin_sidebar_collapsed";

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

const MoonIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="shrink-0"
    aria-hidden="true"
  >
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

const ADMIN_PRIMARY_NAV = [
  { to: "/app/admin", label: "Admin Dashboard", tid: "nav-admin", Icon: ShieldCheck },
  { to: "/app/admin/settlements", label: "Settlements", tid: "nav-settlements", Icon: Trophy },
  { to: "/app/admin/withdrawals", label: "Payout Ledger", tid: "nav-withdrawals", Icon: Wallet },
];

const ADMIN_SECONDARY_NAV = [
  { to: "/app/campaigns", label: "Campaigns", tid: "nav-campaigns", Icon: Megaphone },
  { to: "/app/talent", label: "Talent", tid: "nav-talent", Icon: Users },
  { to: "/app/profile", label: "Profile", tid: "nav-profile", Icon: User },
];

const resolveTopbarTitle = (pathname) => {
  if (pathname === "/app/admin" || pathname === "/admin") return "Admin Dashboard";
  if (pathname.startsWith("/app/admin/settlements")) return "Campaign Settlements";
  if (pathname.startsWith("/app/admin/withdrawals")) return "Payout Ledger";
  if (pathname.startsWith("/app/campaigns") || pathname.startsWith("/campaigns")) return "Campaigns";
  if (pathname.startsWith("/app/talent")) return "Talent";
  if (pathname.startsWith("/app/profile")) return "Profile";
  if (pathname.startsWith("/app/leaderboard")) return "Leaderboard";
  return "Admin Control";
};

export const AdminLayout = ({ children }) => {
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
    if (menuOpen) document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [menuOpen]);

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(THEME_STORAGE_KEY, String(next));
      } catch {}
      return next;
    });
  };

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSE_STORAGE_KEY, String(next));
      } catch {}
      return next;
    });
  };

  const closeAll = () => {
    setMobileOpen(false);
    setMenuOpen(false);
  };

  const isNavActive = (to) => {
    if (to === "/app/admin") return location.pathname === "/app/admin" || location.pathname === "/admin";
    return location.pathname === to || location.pathname.startsWith(`${to}/`);
  };

  const displayName = user?.display_name || user?.name || "Admin";
  const userInitial = String(displayName).trim().charAt(0).toUpperCase() || "A";
  const hasCustomAvatar =
    Boolean(user?.avatar_url) &&
    !String(user.avatar_url).includes("api.dicebear.com") &&
    !avatarBroken;
  const topbarTitle = resolveTopbarTitle(location.pathname);

  return (
    <div className={`creator-portal ${isDark ? "dark" : ""} flex min-h-screen w-full`}>
      {/* Mobile top bar */}
      <div
        className="lg:hidden fixed top-0 left-0 right-0 z-40 h-[56px] flex items-center justify-between px-4 border-b border-[var(--border)] bg-[var(--bg)]"
        data-testid="mobile-topbar"
      >
        <button
          type="button"
          onClick={() => {
            navigate("/app/admin");
            closeAll();
          }}
          className="inline-flex items-center gap-2 text-[14px] font-extrabold tracking-[0.04em] uppercase text-[var(--text)]"
          style={{ fontFamily: "'Geist', sans-serif" }}
          data-testid="mobile-logo"
        >
          <TrimCutMark size={20} />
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

      {/* Sidebar */}
      <aside
        className={`cp-sidebar ${collapsed ? "lg:w-[76px]" : "lg:w-[240px]"} w-[240px] shrink-0
          flex flex-col px-4 py-4 select-none
          fixed top-0 left-0 bottom-0 z-50
          ${mobileOpen ? "translate-x-0" : "-translate-x-full"} lg:translate-x-0`}
        data-testid="sidebar"
      >
        {/* Top brand header */}
        <div className="shrink-0">
          <div
            className={`flex items-center ${
              collapsed ? "lg:flex-col lg:gap-3" : "justify-between"
            } px-1 pt-1 pb-4`}
          >
            <button
              type="button"
              onClick={() => {
                navigate("/app/admin");
                closeAll();
              }}
              className="inline-flex items-center gap-2 text-[var(--text)] text-left"
              style={{ fontFamily: "'Geist', sans-serif" }}
              title="OutClipped Admin"
              data-testid="sidebar-logo"
            >
              <TrimCutMark size={22} />
              {!collapsed && (
                <span className="text-[14px] font-extrabold tracking-[0.04em] uppercase">
                  OUTCLIPPED
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={toggleCollapsed}
              className="hidden lg:inline-flex w-8 h-8 rounded-full items-center justify-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--nav-hover)] transition-colors"
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              <CollapseRailIcon collapsed={collapsed} />
            </button>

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

          {!collapsed && (
            <div
              className="mb-4 px-3 py-2 rounded-[12px] flex items-center justify-between"
              style={{
                background: "var(--accent-soft)",
                border: "1px solid var(--accent-mid)",
              }}
            >
              <span className="text-[12px] font-semibold" style={{ color: "var(--accent)" }}>
                Admin Console
              </span>
              <span className="w-2 h-2 rounded-full" style={{ background: "var(--success)" }} />
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
          {ADMIN_PRIMARY_NAV.map(({ to, label, tid, Icon }) => {
            const active = isNavActive(to);
            return (
              <NavLink
                key={to}
                to={to}
                onClick={() => setMobileOpen(false)}
                title={collapsed ? label : undefined}
                data-testid={tid}
                className={`cp-nav-link ${active ? "active" : ""} ${
                  collapsed ? "lg:justify-center lg:px-0" : ""
                }`}
              >
                <Icon size={18} className="shrink-0" />
                {!collapsed && <span className="truncate">{label}</span>}
              </NavLink>
            );
          })}

          <div className="my-3 border-t border-[var(--border)]" />

          {ADMIN_SECONDARY_NAV.map(({ to, label, tid, Icon }) => {
            const active = isNavActive(to);
            return (
              <NavLink
                key={to}
                to={to}
                onClick={() => setMobileOpen(false)}
                title={collapsed ? label : undefined}
                data-testid={tid}
                className={`cp-nav-link ${active ? "active" : ""} ${
                  collapsed ? "lg:justify-center lg:px-0" : ""
                }`}
              >
                <Icon size={18} className="shrink-0" />
                {!collapsed && <span className="truncate">{label}</span>}
              </NavLink>
            );
          })}
        </nav>

        {/* Bottom footer */}
        <div className="shrink-0 pt-4 space-y-3">
          {/* Dark mode switch */}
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
            data-testid="admin-theme-toggle"
          >
            {!collapsed && (
              <span className="inline-flex items-center gap-2.5">
                <MoonIcon />
                <span>Dark mode</span>
              </span>
            )}
            <span className={`cp-switch ${isDark ? "on" : ""}`} aria-checked={isDark} role="switch">
              <span className="cp-switch-knob" />
            </span>
          </div>

          {/* User menu */}
          <div className="relative" ref={menuRef}>
            {menuOpen && (
              <div
                className="absolute bottom-full left-0 right-0 mb-2 bg-[var(--card)] border border-[var(--border)] rounded-[12px] p-1.5 shadow-xl z-50 space-y-0.5 min-w-[180px]"
                data-testid="admin-user-menu"
              >
                <button
                  type="button"
                  onClick={() => {
                    navigate("/app/profile");
                    closeAll();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[8px] text-[14px] font-medium text-[var(--text)] hover:bg-[var(--nav-active)] transition-colors text-left"
                >
                  <User size={15} className="text-[var(--muted)]" />
                  <span>Profile</span>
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
                  <div className="flex-1 min-w-0">
                    <span className="block text-[13.5px] font-medium text-[var(--text)] truncate uppercase">
                      {displayName}
                    </span>
                    <span className="block text-[11px] font-medium" style={{ color: "var(--accent)" }}>
                      ADMIN
                    </span>
                  </div>
                  <span className="text-[var(--muted)]">
                    <ChevronSmallIcon up={menuOpen} />
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div
        className={`flex-1 min-w-0 flex flex-col bg-[var(--bg)] text-[var(--text)] pt-[56px] lg:pt-0 transition-[margin] duration-200 ${
          collapsed ? "lg:ml-[76px]" : "lg:ml-[240px]"
        }`}
      >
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
          <div className="flex items-center gap-3">
            <NotificationsCenter />
          </div>
        </header>

        <main className="flex-1 min-w-0 p-5 lg:p-6">
          <div className="w-full max-w-[1536px]">{children}</div>
        </main>
      </div>
    </div>
  );
};

export default AdminLayout;
