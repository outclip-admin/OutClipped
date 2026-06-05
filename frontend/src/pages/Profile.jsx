import React from "react";
import { useAuth } from "@/contexts/AuthContext";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));

export default function Profile() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <div data-testid="profile-page">
      <header className="mb-8 flex items-end justify-between flex-wrap gap-4">
        <div>
          <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">PROFILE</p>
          <h1 className="font-display text-4xl md:text-5xl font-black mt-1">{user.name}</h1>
          <p className="font-mono text-xs tracking-[0.2em] mt-1">@{user.username} · <span className="text-[#BF00FF]">{user.role}</span></p>
        </div>
        <img src={user.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${user.name}`} className="w-24 h-24 rounded-full border-4 border-black" alt="" />
      </header>

      <div className="grid md:grid-cols-4 gap-5 mb-8">
        <div className="oc-card oc-card-offset" style={{ background: "#2CFF05", color: "#000" }}>
          <p className="font-mono text-[10px] tracking-[0.25em]">LIFETIME POINTS</p>
          <p className="font-display text-4xl font-black mt-2">{fmt(user.lifetime_points)}</p>
        </div>
        <div className="oc-card oc-card-offset" style={{ background: "#BF00FF", color: "#fff" }}>
          <p className="font-mono text-[10px] tracking-[0.25em]">TOTAL EARNINGS</p>
          <p className="font-display text-4xl font-black mt-2">₹{fmt(user.total_earnings)}</p>
        </div>
        <div className="oc-card oc-card-offset" style={{ background: "#2D2D2D", color: "#fff" }}>
          <p className="font-mono text-[10px] tracking-[0.25em]">EMAIL</p>
          <p className="font-display text-lg font-black mt-2 truncate">{user.email}</p>
        </div>
        <div className="oc-card">
          <p className="font-mono text-[10px] tracking-[0.25em] text-[#2D2D2D]">JOINED</p>
          <p className="font-display text-lg font-black mt-2">{(user.created_at || "").slice(0, 10)}</p>
        </div>
      </div>

      <div className="oc-card max-w-3xl">
        <h3 className="font-display text-xl font-black mb-3">Bio</h3>
        <p className="text-sm text-[#2D2D2D]">{user.bio || "No bio yet — update from Settings."}</p>
      </div>
    </div>
  );
}
