import React from "react";
import { Users, Megaphone, Clock, Wallet as WalletIcon } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));

export const AdminOverviewCards = ({ overview, readyPayoutsCount }) => {
  if (!overview) return null;
  const pendingPayoutCount =
    readyPayoutsCount !== undefined ? readyPayoutsCount : overview.pending_withdrawals || 0;

  const cards = [
    {
      label: "Creators",
      value: fmt(overview.total_creators),
      sub: "Registered",
      Icon: Users,
      accent: "var(--accent)",
    },
    {
      label: "Editors",
      value: fmt(overview.total_editors),
      sub: "Registered",
      Icon: Users,
      accent: "var(--brand-cyan)",
    },
    {
      label: "Active camps",
      value: fmt(overview.active_campaigns),
      sub: "Running",
      Icon: Megaphone,
      accent: "var(--success)",
    },
    {
      label: "Pending camps",
      value: fmt(overview.pending_campaigns),
      sub: "Funding & approval",
      Icon: Clock,
      accent: "#f5b942",
      testId: "overview-pending-campaigns",
    },
    {
      label: "Platform earnings",
      value: `₹${fmt(overview.total_platform_earnings)}`,
      sub: "Total settled",
      Icon: WalletIcon,
      accent: "var(--success)",
    },
    {
      label: "Ready payouts",
      value: fmt(pendingPayoutCount),
      sub: "Awaiting transfer",
      Icon: Clock,
      accent: pendingPayoutCount > 0 ? "var(--accent)" : "var(--muted)",
      highlight: pendingPayoutCount > 0,
    },
  ];

  return (
    <section
      className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4"
      data-testid="platform-overview"
    >
      {cards.map(({ label, value, sub, Icon, accent, highlight, testId }) => (
        <div
          key={label}
          className="cp-card p-4 flex flex-col justify-between min-h-[118px]"
          style={
            highlight
              ? {
                  borderColor: "var(--accent-mid)",
                  background: "var(--accent-soft)",
                }
              : undefined
          }
          data-testid={testId}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--muted)] truncate">{label}</span>
            <span
              className="w-7 h-7 rounded-[9px] flex items-center justify-center shrink-0"
              style={{
                background: "var(--elevated)",
                border: "1px solid var(--border)",
                color: accent,
              }}
            >
              <Icon size={14} />
            </span>
          </div>
          <div className="mt-2.5">
            <p className="text-[22px] font-bold leading-tight text-[var(--text)] tabular-nums cp-heading truncate">
              {value}
            </p>
            <p className="text-[11.5px] text-[var(--muted)] mt-0.5 truncate">{sub}</p>
          </div>
        </div>
      ))}
    </section>
  );
};

export default AdminOverviewCards;
