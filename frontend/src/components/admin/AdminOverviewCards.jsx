import React from "react";
import { Users, Megaphone, Clock, Wallet as WalletIcon } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));

export const AdminOverviewCards = ({ overview, readyPayoutsCount }) => {
  if (!overview) return null;
  const pendingPayoutCount = readyPayoutsCount !== undefined ? readyPayoutsCount : (overview.pending_withdrawals || 0);

  return (
    <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 mb-6 sm:mb-8" data-testid="platform-overview">
      <div className="oc-card oc-card-offset flex flex-col justify-between" style={{ minHeight: "110px" }}>
        <div className="flex items-center justify-between text-gray-500">
          <Users size={16} />
          <span className="font-mono text-[9px] tracking-wider uppercase">Creators</span>
        </div>
        <div>
          <p className="font-display text-2xl font-black mt-2">{overview.total_creators}</p>
          <p className="text-[10px] text-gray-400 font-mono">registered</p>
        </div>
      </div>

      <div className="oc-card oc-card-offset flex flex-col justify-between" style={{ minHeight: "110px" }}>
        <div className="flex items-center justify-between text-gray-500">
          <Users size={16} />
          <span className="font-mono text-[9px] tracking-wider uppercase">Editors</span>
        </div>
        <div>
          <p className="font-display text-2xl font-black mt-2">{overview.total_editors}</p>
          <p className="text-[10px] text-gray-400 font-mono">registered</p>
        </div>
      </div>

      <div className="oc-card oc-card-offset flex flex-col justify-between" style={{ minHeight: "110px" }}>
        <div className="flex items-center justify-between text-gray-500">
          <Megaphone size={16} />
          <span className="font-mono text-[9px] tracking-wider uppercase">Active Camps</span>
        </div>
        <div>
          <p className="font-display text-2xl font-black mt-2">{overview.active_campaigns}</p>
          <p className="text-[10px] text-gray-400 font-mono">running</p>
        </div>
      </div>

      <div className="oc-card oc-card-offset flex flex-col justify-between" style={{ minHeight: "110px" }} data-testid="overview-pending-campaigns">
        <div className="flex items-center justify-between text-gray-500">
          <Clock size={16} />
          <span className="font-mono text-[9px] tracking-wider uppercase">Pending Camps</span>
        </div>
        <div>
          <p className="font-display text-2xl font-black mt-2 text-amber-500">{overview.pending_campaigns}</p>
          <p className="text-[10px] text-gray-400 font-mono">funding & approval</p>
        </div>
      </div>

      <div className="oc-card oc-card-offset flex flex-col justify-between" style={{ minHeight: "110px", background: "#2CFF05" }}>
        <div className="flex items-center justify-between text-black/60">
          <WalletIcon size={16} />
          <span className="font-mono text-[9px] tracking-wider uppercase font-bold text-black font-semibold">Earnings</span>
        </div>
        <div>
          <p className="font-display text-xl font-black mt-2">₹ {fmt(overview.total_platform_earnings)}</p>
          <p className="text-[10px] text-black/60 font-mono font-semibold">total settled</p>
        </div>
      </div>

      <div className="oc-card oc-card-offset flex flex-col justify-between" style={{ minHeight: "110px", background: pendingPayoutCount > 0 ? "#BF00FF" : "#fff", color: pendingPayoutCount > 0 ? "#fff" : "#000" }}>
        <div className="flex items-center justify-between opacity-80">
          <Clock size={16} />
          <span className="font-mono text-[9px] tracking-wider uppercase">Ready Payouts</span>
        </div>
        <div>
          <p className="font-display text-2xl font-black mt-2">{pendingPayoutCount}</p>
          <p className="text-[10px] opacity-75 font-mono">awaiting transfer</p>
        </div>
      </div>
    </section>
  );
};

export default AdminOverviewCards;
