import React, { useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { Menu, X, User, Users, LogOut } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { AppLayout } from "@/components/layout/AppLayout";
import "@/styles/creator-theme.css";

const THEME_STORAGE_KEY = "oc_creator_dark_mode";

const CREATOR_NAV = [
  { to: "/app/dashboard", label: "Dashboard", tid: "nav-dashboard" },
  { to: "/app/campaigns", label: "Campaigns", tid: "nav-campaigns" },
  { to: "/app/analytics", label: "Analytics", tid: "nav-analytics" },
  { to: "/app/wallet", label: "Wallet", tid: "nav-wallet" },
];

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

  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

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

  const brandLabel = user?.brand_name || "Your brand";
  const displayName = user?.display_name || user?.name || "Your name";

  return (
    <div className={`creator-portal ${isDark ? "dark" : ""} flex min-h-screen w-full`}>
      {/* Mobile top bar */}
      <div
        className="md:hidden fixed top-0 left-0 right-0 z-40 h-[56px] flex items-center justify-between px-4 border-b border-[var(--border)] bg-[var(--bg)]"
        data-testid="mobile-topbar"
      >
        <button
          type="button"
          onClick={() => {
            navigate("/app/dashboard");
            closeAll();
          }}
          className="text-[17px] font-bold tracking-[-0.025em] text-[var(--text)]"
          data-testid="mobile-logo"
        >
          OutClipped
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
          className="md:hidden fixed inset-0 bg-black/60 z-40"
          onClick={() => setMobileOpen(false)}
          data-testid="sidebar-overlay"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`w-[224px] shrink-0 h-screen bg-[var(--bg)] border-r border-[var(--border)]
          flex flex-col justify-between px-4 py-6 select-none
          fixed md:sticky top-0 left-0 z-50 transition-transform duration-200
          ${mobileOpen ? "translate-x-0" : "-translate-x-full"} md:translate-x-0`}
        data-testid="sidebar"
      >
        {/* Top section */}
        <div>
          <div className="flex items-center justify-between px-2 mb-4">
            <button
              type="button"
              onClick={() => {
                navigate("/app/dashboard");
                closeAll();
              }}
              className="text-[18px] font-bold tracking-[-0.025em] text-[var(--text)] text-left"
              data-testid="sidebar-logo"
            >
              OutClipped
            </button>
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="md:hidden p-1 text-[var(--muted)] hover:text-[var(--text)]"
              aria-label="Close menu"
              data-testid="sidebar-close"
            >
              <X size={18} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              navigate("/app/profile");
              closeAll();
            }}
            className="w-full text-left px-3.5 py-2.5 mb-3.5 rounded-[10px] bg-[var(--card)] border border-[var(--border)] text-[13.5px] font-semibold text-[var(--text)] hover:border-[var(--accent-mid)] transition-colors truncate"
            title={brandLabel}
            data-testid="creator-brand-pill"
          >
            {brandLabel}
          </button>

          <nav className="space-y-1">
            {CREATOR_NAV.map((item) => {
              const active = isNavActive(item.to);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  data-testid={item.tid}
                  className={
                    active
                      ? "block w-full px-3.5 py-2.5 rounded-[10px] bg-[var(--accent-soft)] text-[var(--text)] text-[14px] font-semibold"
                      : "block w-full px-3.5 py-2.5 rounded-[10px] text-[var(--muted)] hover:text-[var(--text)] text-[14px] font-medium transition-colors"
                  }
                >
                  {item.label}
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Bottom section */}
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => {
              navigate("/app/contact");
              closeAll();
            }}
            className="w-full text-left p-3.5 rounded-[12px] border border-[var(--border)] bg-transparent hover:bg-[var(--card)] transition-colors"
            data-testid="nav-contact"
          >
            <p className="text-[13px] font-bold text-[var(--text)] leading-tight">Chat with us</p>
            <p className="text-[12px] text-[var(--muted)] mt-1 leading-[1.35]">
              Questions? Message us on WhatsApp.
            </p>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="w-full text-left px-1.5 py-0.5 text-[13px] font-medium text-[var(--muted)] hover:text-[var(--text)] transition-colors"
            data-testid="creator-theme-toggle"
          >
            Dark mode: {isDark ? "on" : "off"}
          </button>

          <div className="relative" ref={menuRef}>
            {menuOpen && (
              <div
                className="absolute bottom-full left-0 right-0 mb-2 bg-[var(--card)] border border-[var(--border)] rounded-[12px] p-1.5 shadow-xl z-50 space-y-0.5"
                data-testid="creator-user-menu"
              >
                <button
                  type="button"
                  onClick={() => {
                    navigate("/app/profile");
                    closeAll();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[8px] text-[13px] font-medium text-[var(--text)] hover:bg-[var(--accent-soft)] transition-colors text-left"
                  data-testid="nav-profile"
                >
                  <User size={14} className="text-[var(--muted)]" />
                  <span>Profile</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigate("/app/talent");
                    closeAll();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[8px] text-[13px] font-medium text-[var(--text)] hover:bg-[var(--accent-soft)] transition-colors text-left"
                  data-testid="nav-talent"
                >
                  <Users size={14} className="text-[var(--muted)]" />
                  <span>Talent</span>
                </button>
                <div className="my-1 border-t border-[var(--border)]" />
                <button
                  type="button"
                  onClick={() => {
                    closeAll();
                    logout();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[8px] text-[13px] font-medium text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--accent-soft)] transition-colors text-left"
                  data-testid="nav-logout"
                >
                  <LogOut size={14} />
                  <span>Log out</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className="w-full text-left px-1.5 py-0.5 text-[13.5px] font-bold text-[var(--text)] hover:opacity-80 truncate transition-opacity"
              title={displayName}
              data-testid="sidebar-user"
            >
              {displayName}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 bg-[var(--bg)] text-[var(--text)] pt-[72px] md:pt-7 px-5 sm:px-8 lg:px-11 pb-10">
        <div className="w-full max-w-[1060px] mx-auto">{children}</div>
      </main>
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
