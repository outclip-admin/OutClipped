import React, { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, Megaphone, Wallet, ArrowDownCircle, ShieldCheck, X, CheckCheck } from "lucide-react";
import { getNotifications, markNotificationRead, markAllNotificationsRead } from "@/lib/api";

// ── Helpers ──────────────────────────────────────────────────────────────────

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

function formatRelativeTime(dateString) {
  const now = Date.now();
  const then = new Date(dateString).getTime();
  const diffMs = now - then;
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHr = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHr / 24);

  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHr < 24) return `${diffHr}h ago`;
  if (diffDay < 7) return `${diffDay}d ago`;

  const d = new Date(dateString);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

function getDateGroup(dateString) {
  const d = new Date(dateString);
  const now = new Date();

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);

  if (d >= startOfToday) return "Today";
  if (d >= startOfYesterday) return "Yesterday";
  return "Earlier";
}

function getNotificationIcon(type) {
  if (!type) return Bell;
  if (type.startsWith("CAMPAIGN_")) return Megaphone;
  if (type.startsWith("WALLET_") || type.startsWith("SETTLEMENT_")) return Wallet;
  if (type.startsWith("WITHDRAWAL_")) return ArrowDownCircle;
  if (type.startsWith("SOCIAL_")) return ShieldCheck;
  return Bell;
}

function getNotificationColor(type) {
  const map = {
    CAMPAIGN_PUBLISHED: "text-green-500",
    CAMPAIGN_STARTED: "text-green-500",
    CAMPAIGN_ACTIVE: "text-green-500",
    CAMPAIGN_PAYMENT: "text-emerald-500",
    WALLET_CREDITED: "text-emerald-500",
    SETTLEMENT_COMPLETED: "text-emerald-500",
    CAMPAIGN_REACHED_TARGET: "text-amber-500",
    CAMPAIGN_UNDER_REVIEW: "text-amber-500",
    WITHDRAWAL_REQUESTED: "text-blue-500",
    WITHDRAWAL_PROCESSING: "text-blue-500",
    WITHDRAWAL_SUCCESSFUL: "text-green-500",
    WITHDRAWAL_FAILED: "text-red-500",
    SOCIAL_VERIFICATION_FAILED: "text-red-500",
    SOCIAL_VERIFIED: "text-purple-500",
  };
  return map[type] || "text-gray-500";
}

function getEntityPath(relatedEntity) {
  if (!relatedEntity) return null;
  const { type, id } = relatedEntity;
  if (type === "campaign" && id) return `/app/campaigns/${id}`;
  if (type === "wallet") return "/app/earnings";
  if (type === "social") return "/app/social-verification";
  return null;
}

// ── Component ────────────────────────────────────────────────────────────────

export const NotificationsCenter = () => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const panelRef = useRef(null);

  // Fetch notifications
  const fetchNotifications = useCallback(async () => {
    try {
      const data = await getNotifications();
      setNotifications(Array.isArray(data) ? data : data?.notifications ?? []);
    } catch {
      // silently fail – non-critical
    }
  }, []);

  // Initial load + polling
  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 30_000);
    return () => clearInterval(interval);
  }, [fetchNotifications]);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handler = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch { /* ignore */ }
  };

  const handleNotificationClick = async (notification) => {
    // Mark as read
    if (!notification.is_read) {
      try {
        await markNotificationRead(notification.notification_id);
        setNotifications((prev) =>
          prev.map((n) => (n.notification_id === notification.notification_id ? { ...n, is_read: true } : n))
        );
      } catch { /* ignore */ }
    }
    // Navigate
    const path = getEntityPath(notification.related_entity);
    if (path) {
      setOpen(false);
      navigate(path);
    }
  };

  // Group notifications
  const grouped = notifications.reduce((acc, n) => {
    const group = getDateGroup(n.created_at);
    if (!acc[group]) acc[group] = [];
    acc[group].push(n);
    return acc;
  }, {});

  const groupOrder = ["Today", "Yesterday", "Earlier"];

  return (
    <>
      {/* Bell trigger */}
      <button
        onClick={() => setOpen(true)}
        className="relative p-2 rounded-lg hover:bg-gray-100 transition-colors"
        aria-label="Open notifications"
      >
        <Bell size={22} className="text-gray-600" />
        {unreadCount > 0 && (
          <span className="absolute top-0 right-0 flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-red-500 text-white text-[10px] font-bold px-1 leading-none">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {/* Backdrop + Drawer */}
      {open && (
        <div className="fixed inset-0 z-50">
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/20 transition-opacity"
            aria-hidden
          />

          {/* Panel */}
          <div
            ref={panelRef}
            className="absolute top-0 right-0 h-full w-full sm:w-96 bg-white shadow-2xl flex flex-col animate-slide-in-right"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 flex-shrink-0">
              <h2 className="text-lg font-semibold text-gray-900">Notifications</h2>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <button
                    onClick={handleMarkAllRead}
                    className="flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 transition-colors px-2 py-1 rounded-md hover:bg-blue-50"
                  >
                    <CheckCheck size={14} />
                    Mark all as read
                  </button>
                )}
                <button
                  onClick={() => setOpen(false)}
                  className="p-1 rounded-md hover:bg-gray-100 transition-colors text-gray-400 hover:text-gray-600"
                  aria-label="Close notifications"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto">
              {notifications.length === 0 ? (
                /* Empty state */
                <div className="flex flex-col items-center justify-center h-full px-8 text-center">
                  <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mb-4">
                    <Bell size={28} className="text-gray-400" />
                  </div>
                  <p className="text-sm font-medium text-gray-500 mb-1">No notifications yet</p>
                  <p className="text-xs text-gray-400 max-w-[240px]">
                    We'll notify you when something important happens.
                  </p>
                </div>
              ) : (
                groupOrder.map((group) => {
                  const items = grouped[group];
                  if (!items || items.length === 0) return null;
                  return (
                    <div key={group}>
                      <div className="text-xs font-semibold uppercase tracking-wider text-gray-400 px-6 py-2 bg-gray-50/80 sticky top-0">
                        {group}
                      </div>
                      {items.map((notification) => {
                        const Icon = getNotificationIcon(notification.type);
                        const color = getNotificationColor(notification.type);
                        const isUnread = !notification.is_read;
                        const hasLink = !!getEntityPath(notification.related_entity);

                        return (
                          <button
                            key={notification.notification_id}
                            onClick={() => handleNotificationClick(notification)}
                            className={`w-full text-left flex items-start gap-3 px-6 py-4 transition-colors border-b border-gray-100 last:border-b-0
                              ${hasLink ? "cursor-pointer" : "cursor-default"}
                              ${isUnread ? "bg-blue-50/50 hover:bg-blue-50/80" : "hover:bg-gray-50"}`}
                          >
                            {/* Icon */}
                            <div className={`flex-shrink-0 mt-0.5 w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center ${color}`}>
                              <Icon size={16} />
                            </div>

                            {/* Text */}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-start justify-between gap-2">
                                <p className={`text-sm leading-snug ${isUnread ? "font-semibold text-gray-900" : "font-medium text-gray-700"}`}>
                                  {notification.title}
                                </p>
                                {isUnread && (
                                  <span className="flex-shrink-0 mt-1.5 w-2 h-2 rounded-full bg-blue-500" />
                                )}
                              </div>
                              {notification.description && (
                                <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">
                                  {notification.description}
                                </p>
                              )}
                              <p className="text-[11px] text-gray-400 mt-1">
                                {formatRelativeTime(notification.created_at)}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
