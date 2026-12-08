import React from "react";
import {
  Youtube, Instagram, Twitter, MessageCircle, Music2, Link as LinkIcon
} from "lucide-react";

export const fmtViews = (n) => {
  n = Number(n || 0);
  if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return String(n);
};

export const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));

export const PLATFORMS = [
  { key: "youtube", label: "YouTube", Icon: Youtube, color: "#FF0033" },
  { key: "tiktok", label: "TikTok", Icon: Music2, color: "#000000" },
  { key: "instagram", label: "Instagram", Icon: Instagram, color: "#BF00FF" },
  { key: "twitter", label: "Twitter/X", Icon: Twitter, color: "#000000" },
  { key: "discord", label: "Discord", Icon: MessageCircle, color: "#BF00FF" },
  { key: "website", label: "Website", Icon: LinkIcon, color: "#2CFF05" },
];

export const CLIP_PLATFORMS = [
  { value: "YOUTUBE_SHORTS", label: "YouTube Shorts", Icon: Youtube },
  { value: "TIKTOK", label: "TikTok", Icon: Music2 },
  { value: "INSTAGRAM_REELS", label: "Instagram Reels", Icon: Instagram },
];

export const EDITING_TOOLS_PRESETS = ["Premiere Pro", "CapCut", "DaVinci Resolve", "After Effects", "Final Cut Pro"];
export const NICHE_PRESETS = ["Talking-Head", "Gaming", "Faceless", "Documentary", "Social Ads", "High-Paced Retention Edits", "Shorts & Reels"];
export const AVAILABILITY_PRESETS = ["🟢 Available for Gigs", "🟡 Limited Availability", "🔴 Busy"];
export const RATE_TYPES = ["Per Clip", "Per Short", "Per Hour", "Monthly Retainer", "Fixed Project"];

// Theme tokens (Clean Modern Light Dashboard)
export const TH = {
  light: {
    card: "bg-white border-2 border-black rounded-3xl p-6 md:p-8 shadow-sm",
    textPri: "text-black", textMuted: "text-[#2D2D2D]", textHint: "text-[#2D2D2D]",
    bodyText: "text-[#2D2D2D]",
    inputBase: "w-full p-3 bg-white border-2 border-black rounded-xl text-black font-mono text-xs outline-none focus:ring-2 focus:ring-[#2CFF05]",
    inputInline: "bg-transparent border-b-2 border-[#2CFF05] text-black font-mono",
    badgeEarnedBorder: "#000",
    bioInput: "w-full p-3 bg-white border-2 border-black rounded-xl text-black text-sm outline-none resize-none focus:ring-2 focus:ring-[#2CFF05]",
  }
};

export const getStatusBadge = (status) => {
  const s = (status || "DRAFT").toUpperCase();
  if (s === "COMPLETED") {
    return (
      <span className="px-3 py-1 text-xs font-semibold rounded-full bg-green-500/10 text-green-600 border border-green-500/20">
        Completed
      </span>
    );
  }
  if (s === "ACTIVE") {
    return (
      <span className="px-3 py-1 text-xs font-semibold rounded-full bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
        Active
      </span>
    );
  }
  if (s === "PENDING_REVIEW") {
    return (
      <span className="px-3 py-1 text-xs font-semibold rounded-full bg-amber-500/10 text-amber-600 border border-amber-500/20">
        Pending Review
      </span>
    );
  }
  if (s === "AWAITING_FUNDING" || s === "PENDING_APPROVAL") {
    return (
      <span className="px-3 py-1 text-xs font-semibold rounded-full bg-purple-500/10 text-purple-600 border border-purple-500/20">
        {s === "AWAITING_FUNDING" ? "Awaiting Funding" : "Pending Approval"}
      </span>
    );
  }
  if (s === "CANCELLED" || s === "REJECTED") {
    return (
      <span className="px-3 py-1 text-xs font-semibold rounded-full bg-red-500/10 text-red-600 border border-red-500/20">
        {s === "CANCELLED" ? "Cancelled" : "Rejected"}
      </span>
    );
  }
  if (s === "PAUSED") {
    return (
      <span className="px-3 py-1 text-xs font-semibold rounded-full bg-gray-500/10 text-gray-600 border border-gray-500/20">
        Paused
      </span>
    );
  }
  return (
    <span className="px-3 py-1 text-xs font-semibold rounded-full bg-gray-500/10 text-gray-500 border border-gray-500/20">
      Draft
    </span>
  );
};

export const CampaignThumbnail = ({ url, title }) => {
  if (url) {
    return <img src={url} className="w-12 h-12 rounded-xl object-cover border border-black/10 flex-shrink-0" alt={title} />;
  }
  const letter = (title || "C").charAt(0).toUpperCase();
  return (
    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-purple-600 to-indigo-600 flex items-center justify-center text-white font-display font-black text-lg border border-black/10 shadow-sm flex-shrink-0">
      {letter}
    </div>
  );
};

// Helper for Social URLs
export const normalizeSocialUrl = (platformKey, input) => {
  if (!input) return "";
  let str = input.trim();
  if (!str) return "";

  if (/^https?:\/\//i.test(str)) {
    return str;
  }

  if (/^(www\.)?[a-zA-Z0-9-]+\.[a-zA-Z]{2,}/i.test(str)) {
    return `https://${str}`;
  }

  const cleanHandle = str.startsWith("@") ? str.slice(1) : str;

  switch (platformKey) {
    case "youtube":
      return `https://youtube.com/@${cleanHandle}`;
    case "instagram":
      return `https://instagram.com/${cleanHandle}`;
    case "tiktok":
      return `https://tiktok.com/@${cleanHandle}`;
    case "twitter":
      return `https://x.com/${cleanHandle}`;
    case "discord":
      return cleanHandle.startsWith("discord.gg/") || cleanHandle.startsWith("discord.com/")
        ? `https://${cleanHandle}`
        : `https://discord.gg/${cleanHandle}`;
    case "website":
    default:
      return `https://${cleanHandle}`;
  }
};

// Helper to extract display username
export const extractUsernameFromUrl = (platformKey, input) => {
  if (!input) return "";
  let str = input.trim();
  if (!str) return "";

  if (!str.includes("/") && !str.includes(".")) {
    if (platformKey === "website") return str;
    return str.startsWith("@") ? str : `@${str}`;
  }

  const cleanStr = str.replace(/[?#].*$/, "").replace(/\/+$/, "");

  try {
    const urlObj = new URL(cleanStr.startsWith("http") ? cleanStr : `https://${cleanStr}`);
    const pathname = urlObj.pathname;
    const parts = pathname.split("/").filter(Boolean);

    if (platformKey === "website") {
      return urlObj.hostname.replace(/^www\./, "");
    }

    if (parts.length > 0) {
      let handle = parts[parts.length - 1];
      if (parts[0] === "c" || parts[0] === "user" || parts[0] === "channel") {
        handle = parts[1] || handle;
      }
      return handle.startsWith("@") ? handle : `@${handle}`;
    }

    return urlObj.hostname.replace(/^www\./, "");
  } catch (e) {
    const clean = cleanStr.replace(/^https?:\/\/(www\.)?/, "");
    const parts = clean.split("/").filter(Boolean);
    if (parts.length > 1) {
      const last = parts[parts.length - 1];
      return last.startsWith("@") ? last : `@${last}`;
    }
    return cleanStr;
  }
};
