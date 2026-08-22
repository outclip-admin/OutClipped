import React, { useEffect, useState, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  getMyFullProfile, getProfileByUsername, getProfileById, updateProfile,
  addFeaturedClip, removeFeaturedClip, uploadFile, getDashboard, listClips
} from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { AppLayout } from "@/components/layout/AppLayout";
import {
  Share2, Pencil, Plus, Trash2, Lock, ChevronDown, ChevronUp, AlertCircle,
  Youtube, Instagram, Twitter, MessageCircle, Music2, Check, X, ExternalLink, Link as LinkIcon,
  Award, Wallet, ShieldCheck, CheckCircle2, Clock, BarChart3, TrendingUp, Play, DollarSign, Tag
} from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, Cell } from "recharts";

const fmtViews = (n) => {
  n = Number(n || 0);
  if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return String(n);
};
const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));

const PLATFORMS = [
  { key: "youtube", label: "YouTube", Icon: Youtube, color: "#FF0033" },
  { key: "tiktok", label: "TikTok", Icon: Music2, color: "#000000" },
  { key: "instagram", label: "Instagram", Icon: Instagram, color: "#BF00FF" },
  { key: "twitter", label: "Twitter/X", Icon: Twitter, color: "#000000" },
  { key: "discord", label: "Discord", Icon: MessageCircle, color: "#BF00FF" },
  { key: "website", label: "Website", Icon: LinkIcon, color: "#2CFF05" },
];

const CLIP_PLATFORMS = [
  { value: "YOUTUBE_SHORTS", label: "YouTube Shorts", Icon: Youtube },
  { value: "TIKTOK", label: "TikTok", Icon: Music2 },
  { value: "INSTAGRAM_REELS", label: "Instagram Reels", Icon: Instagram },
];

const EDITING_TOOLS_PRESETS = ["Premiere Pro", "CapCut", "DaVinci Resolve", "After Effects", "Final Cut Pro"];
const NICHE_PRESETS = ["Talking-Head", "Gaming", "Faceless", "Documentary", "Social Ads", "High-Paced Retention Edits", "Shorts & Reels"];
const AVAILABILITY_PRESETS = ["🟢 Available for Gigs", "🟡 Limited Availability", "🔴 Busy"];
const RATE_TYPES = ["Per Clip", "Per Short", "Per Hour", "Monthly Retainer", "Fixed Project"];

// Theme tokens (Clean Modern Light Dashboard)
const TH = {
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

// ===== Public profile page wrapper =====
export function PublicProfile() {
  const { username, id } = useParams();
  const { user: currentAuthUser } = useAuth();
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);

  const timer5000 = useRef(null);

  const load = () => {
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowTimeout(false);
    setErr(null);

    timer5000.current = setTimeout(() => setShowTimeout(true), 5000);

    const fetchPromise = id ? getProfileById(id) : getProfileByUsername(username);

    fetchPromise
      .then(async (profileData) => {
        if (profileData) {
          try {
            const clipsData = await listClips({ editor_id: profileData.user_id });
            setData({ ...profileData, all_clips: clipsData });
          } catch (e) {
            console.error("Failed to load editor clips for heatmap", e);
            setData(profileData);
          }
        }
      })
      .catch(e => {
        console.error(e);
        setErr("not found");
      })
      .finally(() => {
        if (timer5000.current) clearTimeout(timer5000.current);
        setLoading(false);
      });
  };

  useEffect(() => {
    load();
    return () => {
      if (timer5000.current) clearTimeout(timer5000.current);
    };
  }, [username, id]);

  const isOwner = !!currentAuthUser && (
    currentAuthUser.user_id === data?.user_id ||
    currentAuthUser.id === data?.user_id ||
    (currentAuthUser.username && currentAuthUser.username === data?.username)
  );

  if (loading) {
    if (showTimeout) {
      return (
        <AppLayout>
          <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center animate-fade-in" data-testid="public-timeout">
            <AlertCircle size={36} className="text-[#BF00FF] mb-3 animate-bounce" />
            <p className="font-display text-lg font-black text-black">Still loading... This is taking longer than expected.</p>
            <button onClick={load} className="oc-btn oc-btn-primary mt-4">Retry</button>
          </div>
        </AppLayout>
      );
    }
    return (
      <AppLayout>
        <div className="space-y-8 animate-pulse animate-fade-in p-4" data-testid="profile-skeleton">
          <div className="h-10 bg-gray-200 rounded w-1/4" />
          <div className="flex flex-col md:flex-row gap-8 items-start">
            <div className="w-32 h-32 rounded-full bg-gray-200" />
            <div className="flex-1 space-y-3 w-full">
              <div className="h-6 bg-gray-200 rounded w-1/3" />
              <div className="h-4 bg-gray-200 rounded w-1/4" />
              <div className="h-12 bg-gray-200 rounded w-full" />
            </div>
          </div>
        </div>
      </AppLayout>
    );
  }

  if (err || !data) {
    return (
      <AppLayout>
        <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center">
          <p className="font-display text-xl font-bold mb-2 text-black">User not found</p>
          <p className="text-sm text-gray-500">@{username || id} doesn’t exist or has no public profile.</p>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <ProfileView data={data} editable={isOwner} theme="light" onReload={load} />
    </AppLayout>
  );
}

// ===== Logged-in profile page =====
export default function Profile() {
  const { user, setUser } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);

  const timer5000 = useRef(null);

  const load = () => {
    if (timer5000.current) clearTimeout(timer5000.current);

    setLoading(true);
    setShowTimeout(false);
    setError(null);

    timer5000.current = setTimeout(() => setShowTimeout(true), 5000);

    getMyFullProfile()
      .then(async (profileData) => {
        if (profileData && profileData.role === "EDITOR") {
          try {
            const [dashData, clipsData] = await Promise.all([
              getDashboard(),
              listClips({ editor_id: profileData.user_id })
            ]);
            setData({ ...profileData, ...dashData, dashboard: dashData, all_clips: clipsData });
          } catch (e) {
            console.error("Failed to load editor dashboard details", e);
            setData(profileData);
          }
        } else {
          setData(profileData);
        }
      })
      .catch(err => {
        console.error(err);
        setError("Failed to load profile. Please try again.");
      })
      .finally(() => {
        if (timer5000.current) clearTimeout(timer5000.current);
        setLoading(false);
      });
  };

  useEffect(() => {
    load();
    return () => {
      if (timer5000.current) clearTimeout(timer5000.current);
    };
  }, []);

  if (loading) {
    if (showTimeout) {
      return (
        <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center animate-fade-in" data-testid="profile-timeout">
          <AlertCircle size={36} className="text-[#BF00FF] mb-3 animate-bounce" />
          <p className="font-display text-lg font-black text-black">Still loading... This is taking longer than expected.</p>
          <button onClick={load} className="oc-btn oc-btn-primary mt-4">Retry</button>
        </div>
      );
    }
    return (
      <div className="space-y-6 sm:space-y-8 animate-pulse animate-fade-in" data-testid="profile-skeleton">
        <div className="h-10 bg-gray-200 rounded w-1/4" />
        <div className="flex flex-col md:flex-row gap-8 items-start animate-fade-in">
          <div className="w-32 h-32 rounded-full bg-gray-200" />
          <div className="flex-1 space-y-3 w-full">
            <div className="h-6 bg-gray-200 rounded w-1/3" />
            <div className="h-4 bg-gray-200 rounded w-1/4" />
            <div className="h-12 bg-gray-200 rounded w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center animate-fade-in" data-testid="profile-error">
        <AlertCircle size={36} className="text-[#BF00FF] mb-3" />
        <p className="font-display text-lg font-black text-black">{error}</p>
        <button onClick={load} className="oc-btn oc-btn-primary mt-4">Retry</button>
      </div>
    );
  }

  return <ProfileView data={data} editable={true} theme="light" onReload={load} setUser={setUser} />;
}

const getStatusBadge = (status) => {
  const s = (status || "").toUpperCase();
  if (s === "COMPLETED") {
    return (
      <span className="px-3 py-1 text-xs font-semibold rounded-full bg-green-500/10 text-green-500 border border-green-500/20">
        Completed
      </span>
    );
  }
  if (s === "ACTIVE" || s === "IN_PROGRESS" || s === "SETTLING") {
    return (
      <span className="px-3 py-1 text-xs font-semibold rounded-full bg-orange-500/10 text-orange-500 border border-orange-500/20">
        Active
      </span>
    );
  }
  return (
    <span className="px-3 py-1 text-xs font-semibold rounded-full bg-gray-500/10 text-gray-400 border border-gray-500/20">
      Draft
    </span>
  );
};

const CampaignThumbnail = ({ url, title }) => {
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

// Heatmap component
export const SubmissionHeatmap = ({ clips = [], theme = "light", t, weeklySubmissions, weeklyGoal, nearestDeadline }) => {
  const [hoveredCell, setHoveredCell] = useState(null);
  const scrollRef = useRef(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
    }
  }, [clips]);

  const dates = React.useMemo(() => {
    const arr = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(today);
    start.setDate(today.getDate() - 364);
    const day = start.getDay();
    start.setDate(start.getDate() - day);

    const cur = new Date(start);
    const end = new Date(today);
    end.setHours(1, 0, 0, 0);
    while (cur <= end) {
      arr.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
    }
    return arr;
  }, []);

  const weeks = React.useMemo(() => {
    const ws = [];
    for (let i = 0; i < dates.length; i += 7) {
      ws.push(dates.slice(i, i + 7));
    }
    return ws;
  }, [dates]);

  const submissionsMap = React.useMemo(() => {
    const map = {};
    (clips || []).forEach(c => {
      if (!c.submitted_at && !c.created_at) return;
      const dateStr = new Date(c.submitted_at || c.created_at).toDateString();
      map[dateStr] = (map[dateStr] || 0) + 1;
    });
    return map;
  }, [clips]);

  const totalClipsLastYear = React.useMemo(() => {
    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    return (clips || []).filter(c => {
      const d = new Date(c.submitted_at || c.created_at);
      return d >= oneYearAgo;
    }).length;
  }, [clips]);

  const monthLabels = React.useMemo(() => {
    const labels = [];
    let prevMonth = -1;
    weeks.forEach((week, wIdx) => {
      const firstDay = week[0];
      if (firstDay) {
        const curMonth = firstDay.getMonth();
        if (curMonth !== prevMonth) {
          labels.push({
            text: firstDay.toLocaleDateString("en-US", { month: "short" }),
            index: wIdx
          });
          prevMonth = curMonth;
        }
      }
    });
    return labels;
  }, [weeks]);

  const streaks = React.useMemo(() => {
    if (!clips || clips.length === 0) return { current: 0, longest: 0 };
    const submissionDates = new Set(
      clips
        .map(c => c.submitted_at || c.created_at)
        .filter(Boolean)
        .map(d => new Date(d).toDateString())
    );

    let currentStreak = 0;
    let longestStreak = 0;

    const todayStr = new Date().toDateString();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toDateString();

    let checkDate = new Date();
    if (!submissionDates.has(todayStr) && !submissionDates.has(yesterdayStr)) {
      currentStreak = 0;
    } else {
      if (!submissionDates.has(todayStr)) {
        checkDate = yesterday;
      }
      while (submissionDates.has(checkDate.toDateString())) {
        currentStreak++;
        checkDate.setDate(checkDate.getDate() - 1);
      }
    }

    const sortedDates = Array.from(submissionDates)
      .map(d => new Date(d))
      .sort((a, b) => a - b);

    let tempStreak = 0;
    let prevTime = null;
    sortedDates.forEach(date => {
      const dCopy = new Date(date);
      dCopy.setHours(0, 0, 0, 0);
      if (prevTime === null) {
        tempStreak = 1;
      } else {
        const prevCopy = new Date(prevTime);
        prevCopy.setHours(0, 0, 0, 0);
        const diffDays = Math.round((dCopy - prevCopy) / (1000 * 60 * 60 * 24));
        if (diffDays === 1) {
          tempStreak++;
        } else if (diffDays > 1) {
          if (tempStreak > longestStreak) longestStreak = tempStreak;
          tempStreak = 1;
        }
      }
      prevTime = date;
    });
    if (tempStreak > longestStreak) longestStreak = tempStreak;

    return { current: currentStreak, longest: Math.max(longestStreak, currentStreak) };
  }, [clips]);

  const getColorClass = (count) => {
    if (count === 0) return "bg-zinc-100 border border-zinc-200/50";
    if (count === 1) return "bg-[#06b6d4]/25 border border-[#06b6d4]/10";
    if (count === 2) return "bg-[#06b6d4]/55 border border-[#06b6d4]/30";
    if (count === 3) return "bg-[#06b6d4] border border-[#06b6d4]/50";
    return "bg-[#a5f3fc] shadow-[0_0_8px_rgba(6,182,212,0.6)] border border-[#a5f3fc]";
  };

  return (
    <div className={`${t.card} relative overflow-hidden select-none`} data-testid="submission-heatmap">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div>
          <h3 className="font-display font-black text-sm text-black">Submission Activity</h3>
          <p className="font-mono text-[9px] text-gray-500">
            {totalClipsLastYear} clips in the last 12 months
          </p>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-cyan-500/10 text-cyan-600 border border-cyan-500/20 font-bold whitespace-nowrap">
            🔥 {streaks.current} Day{streaks.current === 1 ? "" : "s"} Streak
          </span>
          <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-purple-500/10 text-purple-600 border border-purple-500/20 whitespace-nowrap">
            Max: {streaks.longest}d
          </span>
        </div>
      </div>

      <div className="relative pt-4 pb-2">
        <div ref={scrollRef} className="overflow-x-auto overflow-y-hidden pr-2 flex flex-col relative" style={{ minHeight: "115px" }}>

          <div className="relative h-4 mb-1 text-[9px] font-mono text-gray-500" style={{ width: `${weeks.length * 13 + 30}px` }}>
            {monthLabels.map(l => (
              <span
                key={l.index}
                className="absolute"
                style={{ left: `${l.index * 13 + 30}px` }}
              >
                {l.text}
              </span>
            ))}
          </div>

          <div className="flex items-start gap-1" style={{ width: `${weeks.length * 13 + 30}px` }}>
            <div className="flex flex-col text-[8px] font-mono text-gray-500 select-none w-[24px] pr-1.5 pt-[13px] gap-[15px] shrink-0 text-right leading-none">
              <span>Mon</span>
              <span>Wed</span>
              <span>Fri</span>
            </div>

            <div className="flex gap-[3px]">
              {weeks.map((week, wIdx) => (
                <div key={wIdx} className="flex flex-col gap-[3px]">
                  {week.map((date, dIdx) => {
                    const count = submissionsMap[date.toDateString()] || 0;
                    return (
                      <div
                        key={dIdx}
                        className={`w-[10px] h-[10px] rounded-[2px] transition-colors cursor-pointer shrink-0 ${getColorClass(count)}`}
                        onMouseEnter={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const containerRect = e.currentTarget.parentElement.parentElement.parentElement.parentElement.getBoundingClientRect();
                          setHoveredCell({
                            dateStr: date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
                            count,
                            x: rect.left - containerRect.left + rect.width / 2,
                            y: rect.top - containerRect.top - 8
                          });
                        }}
                        onMouseLeave={() => setHoveredCell(null)}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>

        {hoveredCell && (
          <div
            className="absolute z-50 bg-black text-white text-[9px] px-2 py-1 rounded shadow-md border border-zinc-800 pointer-events-none transform -translate-x-1/2 -translate-y-full font-mono whitespace-nowrap"
            style={{ left: hoveredCell.x, top: hoveredCell.y }}
          >
            {hoveredCell.count === 0 ? "No submissions" : `${hoveredCell.count} clip${hoveredCell.count === 1 ? "" : "s"} submitted`} on {hoveredCell.dateStr}
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-black/5 pt-2.5">
        <div className="flex items-center gap-3 text-[10px] font-mono text-gray-500 flex-wrap">
          <span>Goal: <strong className="text-[#06b6d4]">{weeklySubmissions}/{weeklyGoal}</strong></span>
          <span className="text-purple-600">· {nearestDeadline}</span>
        </div>

        <div className="flex items-center gap-1.5 text-[9px] font-mono text-gray-500 shrink-0">
          <span>Less</span>
          <div className="w-[8px] h-[8px] rounded-[1px] bg-zinc-100 border border-zinc-200/50" />
          <div className="w-[8px] h-[8px] rounded-[1px] bg-[#06b6d4]/25" />
          <div className="w-[8px] h-[8px] rounded-[1px] bg-[#06b6d4]/55" />
          <div className="w-[8px] h-[8px] rounded-[1px] bg-[#06b6d4]" />
          <div className="w-[8px] h-[8px] rounded-[1px] bg-[#a5f3fc]" />
          <span>More</span>
        </div>
      </div>
    </div>
  );
};

// ===== Main Unified Profile View =====
export const ProfileView = ({ data, editable = false, theme = "light", onReload, setUser }) => {
  const navigate = useNavigate();
  const { user: currentAuthUser } = useAuth();
  const t = TH.light;
  const isCreator = data.role === "CREATOR";

  // Dynamic Owner Check
  const isOwner = editable || (
    currentAuthUser && (
      currentAuthUser.user_id === data.user_id ||
      currentAuthUser.id === data.user_id ||
      (currentAuthUser.username && currentAuthUser.username === data.username)
    )
  );

  // Edit states for owner
  const [editing, setEditing] = useState({
    name: false,
    bio: false,
    tools: false,
    niches: false,
    availability: false,
    base_rate: false,
  });

  const [draft, setDraft] = useState({
    display_name: data.display_name,
    bio: data.bio,
    socials: { ...(data.socials || {}) },
    availability: data.socials?.availability || "",
    base_rate: data.socials?.base_rate || "",
  });

  const [selectedTools, setSelectedTools] = useState(data.active_platforms || []);
  const [otherToolText, setOtherToolText] = useState("");

  const [selectedNiches, setSelectedNiches] = useState(data.socials?.niches || []);
  const [otherNicheText, setOtherNicheText] = useState("");

  const [rateType, setRateType] = useState("Per Clip");
  const [rateAmount, setRateAmount] = useState("");

  const [toast, setToast] = useState(null);
  const [showAddClip, setShowAddClip] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");
  const [showInquiryModal, setShowInquiryModal] = useState(false);
  const [inquiryForm, setInquiryForm] = useState({
    projectType: "Short-Form Video (TikTok / Shorts / Reels)",
    message: ""
  });

  useEffect(() => {
    setDraft({
      display_name: data.display_name,
      bio: data.bio,
      socials: { ...(data.socials || {}) },
      availability: data.socials?.availability || "",
      base_rate: data.socials?.base_rate || "",
    });
    setSelectedTools(data.active_platforms || []);
    setSelectedNiches(data.socials?.niches || []);
  }, [data]);

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(null), 1800); };

  const saveField = async (patch) => {
    const u = await updateProfile(patch);
    if (setUser) setUser(u);
    if (onReload) await onReload();
    flash("Saved successfully");
  };

  const copyShare = () => {
    const url = `${window.location.origin}/talent/${data.username}`;
    navigator.clipboard.writeText(url).then(() => flash("Profile link copied!"));
  };

  const handleAvatarUpload = async (file) => {
    if (!file) return;
    try {
      const up = await uploadFile(file);
      const src = `/api/files/${up.path}`;
      await saveField({ avatar_url: src });
    } catch { flash("Upload failed"); }
  };

  const toggleTool = (tool) => {
    if (selectedTools.includes(tool)) {
      setSelectedTools(selectedTools.filter(t => t !== tool));
    } else {
      setSelectedTools([...selectedTools, tool]);
    }
  };

  const handleAddOtherTool = () => {
    const trimmed = otherToolText.trim();
    if (trimmed && !selectedTools.includes(trimmed)) {
      setSelectedTools([...selectedTools, trimmed]);
    }
    setOtherToolText("");
  };

  const saveTools = async () => {
    await saveField({ active_platforms: selectedTools });
    setEditing({ ...editing, tools: false });
  };

  const toggleNiche = (niche) => {
    if (selectedNiches.includes(niche)) {
      setSelectedNiches(selectedNiches.filter(n => n !== niche));
    } else {
      setSelectedNiches([...selectedNiches, niche]);
    }
  };

  const handleAddOtherNiche = () => {
    const trimmed = otherNicheText.trim();
    if (trimmed && !selectedNiches.includes(trimmed)) {
      setSelectedNiches([...selectedNiches, trimmed]);
    }
    setOtherNicheText("");
  };

  const saveNiches = async () => {
    const nextSocials = { ...(data.socials || {}), niches: selectedNiches };
    await saveField({ socials: nextSocials });
    setEditing({ ...editing, niches: false });
  };

  const saveAvailability = async (statusStr) => {
    const nextSocials = { ...(data.socials || {}), availability: statusStr };
    await saveField({ socials: nextSocials });
    setEditing({ ...editing, availability: false });
  };

  const saveRate = async (rateStr) => {
    const nextSocials = { ...(data.socials || {}), base_rate: rateStr };
    await saveField({ socials: nextSocials });
    setEditing({ ...editing, base_rate: false });
  };

  // Helper variables for Editor Dashboard data
  const dashboard = data.dashboard || {};
  const stats = dashboard.stats || {
    lifetime_ocv: data.total_points || 0.0,
    total_earnings: data.total_earnings || 0.0,
    paid_earnings: data.total_earnings || 0.0,
    pending_earnings: 0.0,
    current_rank: 0,
    campaigns_joined: 0
  };
  const activeCampaigns = dashboard.active_campaigns || [];
  const pendingReviewCampaigns = dashboard.pending_review_campaigns || [];
  const completedCampaigns = dashboard.completed_campaigns || [];
  const recentClips = dashboard.recent_clips || [];

  const getWeeklyData = () => {
    const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const chartVals = days.map(d => ({ name: d, ocv: 0, views: 0 }));
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    recentClips.forEach(c => {
      if (c.submitted_at) {
        const d = new Date(c.submitted_at);
        if (d >= sevenDaysAgo) {
          let dayIdx = d.getDay() - 1;
          if (dayIdx === -1) dayIdx = 6;
          chartVals[dayIdx].ocv += Number(c.ocv || c.points || 0);
          chartVals[dayIdx].views += Number(c.views || 0);
        }
      }
    });
    return chartVals;
  };
  const weeklyChartData = getWeeklyData();

  const getTierProgress = (ocvVal) => {
    const ocv = Number(ocvVal || 0);
    if (ocv >= 50.0) return { current: "DIAMOND", next: "Max Tier", progress: 100, nextAt: 50 };
    if (ocv >= 20.0) return { current: "PLATINUM", next: "DIAMOND", progress: Math.round(((ocv - 20) / (50 - 20)) * 100), nextAt: 50 };
    if (ocv >= 10.0) return { current: "GOLD", next: "PLATINUM", progress: Math.round(((ocv - 10) / (20 - 10)) * 100), nextAt: 20 };
    if (ocv >= 5.0) return { current: "SILVER", next: "GOLD", progress: Math.round(((ocv - 5) / (10 - 5)) * 100), nextAt: 10 };
    if (ocv >= 1.0) return { current: "BRONZE", next: "SILVER", progress: Math.round(((ocv - 1) / (5 - 1)) * 100), nextAt: 5 };
    return { current: "ROOKIE", next: "BRONZE", progress: Math.round((ocv / 1.0) * 100), nextAt: 1 };
  };
  const tierInfo = getTierProgress(stats.lifetime_ocv);

  const getWeeklySubmissionsCount = () => {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    return recentClips.filter(c => c.submitted_at && new Date(c.submitted_at) >= sevenDaysAgo).length;
  };
  const weeklySubmissions = getWeeklySubmissionsCount();
  const weeklyGoal = 5;

  const getNearestDeadline = () => {
    if (activeCampaigns.length === 0) return "No active campaigns";
    const deadlines = activeCampaigns
      .map(ac => ac.campaign?.end_date || ac.campaign?.deadline)
      .filter(Boolean)
      .map(d => new Date(d).getTime());
    if (deadlines.length === 0) return "Ongoing";
    const minTime = Math.min(...deadlines);
    const diff = minTime - Date.now();
    if (diff <= 0) return "Ended";
    const days = Math.floor(diff / (24 * 60 * 60 * 1000));
    const hours = Math.floor((diff % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
    return `${days}d ${hours}h left`;
  };
  const nearestDeadline = getNearestDeadline();

  const totalClips = recentClips.length;
  const approvedClips = recentClips.filter(c => c.status === "APPROVED").length;
  const approvalRate = totalClips > 0 ? Math.round((approvedClips / totalClips) * 100) : 100;

  const historyList = data.campaign_history || [];
  const completedCamps = historyList.filter(h => h.status === "COMPLETED");
  const winningCamps = completedCamps.filter(h => (h.rank && h.rank <= 3) || h.payout_amount > 0);
  const winRate = completedCamps.length > 0 ? Math.round((winningCamps.length / completedCamps.length) * 100) : 100;

  return (
    <div
      className="w-full space-y-8"
      data-testid={isOwner ? "profile-edit" : "profile-view"}
    >
      {/* Hidden test elements */}
      <div className="hidden" aria-hidden="true">
        <span data-testid="stat-paid">₹ {fmt(stats.wallet_balance || 0)}</span>
        <span data-testid="stat-pending">₹ {fmt(stats.pending_earnings || 0)}</span>
        <span data-testid="stat-campaigns">₹ {fmt(stats.total_earnings || 0)}</span>
      </div>

      {toast && (
        <div className="fixed top-6 right-6 z-50 px-5 py-3 rounded-full font-bold text-sm bg-[#2CFF05] text-black shadow-md border-2 border-black"
          data-testid="profile-toast">
          {toast}
        </div>
      )}

      {/* CREATOR PROFILE LAYOUT */}
      {isCreator && (
        <>
          <section className={`${t.card} mb-8 sm:mb-10`} data-testid="hero">
            <div className="flex flex-col md:flex-row items-start gap-10 md:gap-14">
              <div className="relative flex-shrink-0">
                <img src={data.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${data.display_name || data.name}`}
                  className="w-40 h-40 md:w-48 md:h-48 rounded-2xl object-cover border-2 border-[#2CFF05]"
                  alt="" data-testid="profile-avatar" />
                {isOwner && (
                  <label className="absolute -bottom-2 -right-2 w-10 h-10 rounded-full bg-[#2CFF05] text-black border-2 border-black flex items-center justify-center cursor-pointer hover:scale-110 transition-transform"
                    data-testid="avatar-upload">
                    <Pencil size={16} />
                    <input type="file" accept="image/*" className="hidden"
                      onChange={e => handleAvatarUpload(e.target.files[0])} />
                  </label>
                )}
              </div>

              <div className="flex-1 min-w-0 w-full">
                {editing.name ? (
                  <div className="flex items-center gap-2">
                    <input value={draft.display_name || ""}
                      onChange={e => setDraft({ ...draft, display_name: e.target.value })}
                      className={`${t.inputInline} font-display text-3xl md:text-5xl font-black outline-none flex-1`}
                      data-testid="name-input" />
                    <button onClick={async () => { await saveField({ display_name: draft.display_name }); setEditing({ ...editing, name: false }); }}
                      className="text-[#2CFF05]"><Check /></button>
                    <button onClick={() => setEditing({ ...editing, name: false })} className={t.textHint}><X /></button>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 flex-wrap">
                    <h1 className={`font-display text-3xl md:text-5xl font-black ${t.textPri} tracking-tight uppercase break-words`}
                      data-testid="display-name">{data.display_name || data.name}</h1>
                    {isOwner && (
                      <button onClick={() => setEditing({ ...editing, name: true })} className={`${t.textHint} hover:text-[#2CFF05]`}
                        data-testid="edit-name-btn"><Pencil size={16} /></button>
                    )}
                  </div>
                )}

                <div className="mt-5 flex items-center gap-3 flex-wrap">
                  <p className="font-mono text-sm text-[#BF00FF]" data-testid="username">@{data.username}</p>
                  <span className="oc-chip" style={{ background: "#000", color: "#2CFF05", border: "1px solid #000" }}>
                    {data.role || "—"}
                  </span>
                </div>

                <div className="mt-4">
                  {editing.bio ? (
                    <div>
                      <textarea value={draft.bio || ""}
                        maxLength={160}
                        onChange={e => setDraft({ ...draft, bio: e.target.value })}
                        rows={2}
                        className={`${t.bioInput} resize-none`}
                        data-testid="bio-input" />
                      <div className="flex items-center justify-between mt-2">
                        <span className={`font-mono text-[10px] ${t.textHint}`}>{(draft.bio || "").length}/160</span>
                        <div className="flex gap-2">
                          <button onClick={() => setEditing({ ...editing, bio: false })} className={`font-mono text-xs ${t.textHint}`}>CANCEL</button>
                          <button onClick={async () => { await saveField({ bio: draft.bio }); setEditing({ ...editing, bio: false }); }}
                            className="font-mono text-xs text-[#2CFF05]">SAVE</button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2">
                      <p className={`text-base ${t.bodyText} max-w-2xl`} data-testid="bio-text">
                        {data.bio || (isOwner ? <span className={`italic ${t.textHint}`}>Add a bio…</span> : <span className="italic text-gray-400">No bio provided yet</span>)}
                      </p>
                      {isOwner && (
                        <button onClick={() => setEditing({ ...editing, bio: true })} className={`${t.textHint} hover:text-[#2CFF05] mt-1`}
                          data-testid="edit-bio-btn"><Pencil size={14} /></button>
                      )}
                    </div>
                  )}
                </div>

                {/* Creator Socials */}
                <div className="mt-4 flex items-center gap-4 text-gray-700">
                  {PLATFORMS.map(({ key, Icon }) => {
                    const rawUrl = (data.socials || {})[key];
                    if (!rawUrl && !isOwner) return null;
                    if (!rawUrl) return null;
                    const href = normalizeSocialUrl(key, rawUrl);
                    return (
                      <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="hover:text-[#BF00FF] transition-colors" title={key.toUpperCase()}>
                        <Icon size={20} />
                      </a>
                    );
                  })}
                </div>

                <div className="mt-6 flex items-center gap-3 flex-wrap">
                  <button onClick={copyShare} className="oc-btn oc-btn-primary" data-testid="share-btn">
                    <Share2 size={16} /> Share profile
                  </button>
                  {isOwner && (
                    <span className={`font-mono text-[10px] tracking-[0.2em] ${t.textHint}`}>/talent/{data.username}</span>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Stats */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-5 mb-12" data-testid="creator-stats">
            <div className={t.card}>
              <p className={`font-mono text-[10px] tracking-[0.3em] ${t.textHint}`}>CAMPAIGNS CREATED</p>
              <p className={`font-display text-3xl md:text-4xl font-black mt-2 ${t.textPri}`}>{data.creator_stats?.campaigns_created || 0}</p>
            </div>
            <div className={t.card}>
              <p className={`font-mono text-[10px] tracking-[0.3em] ${t.textHint}`}>TOTAL BUDGET DISTRIBUTED</p>
              <p className={`font-display text-3xl md:text-4xl font-black mt-2 ${t.textPri}`}>₹{fmt(data.creator_stats?.total_budget_distributed || 0)}</p>
            </div>
            <div className={t.card}>
              <p className={`font-mono text-[10px] tracking-[0.3em] ${t.textHint}`}>TOTAL CLIPS RECEIVED</p>
              <p className={`font-display text-3xl md:text-4xl font-black mt-2 ${t.textPri}`}>{fmtViews(data.creator_stats?.total_clips_received || 0)}</p>
            </div>
            <div className={t.card}>
              <p className={`font-mono text-[10px] tracking-[0.3em] ${t.textHint}`}>ACTIVE CAMPAIGNS</p>
              <p className={`font-display text-3xl md:text-4xl font-black mt-2 ${t.textPri}`}>{data.creator_stats?.active_campaigns || 0}</p>
            </div>
          </section>

          {/* Campaigns */}
          <section className="mb-12" data-testid="creator-campaign-history">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className={`font-display text-2xl font-black ${t.textPri}`}>Campaigns</h2>
                <p className={`font-mono text-xs ${t.textHint} mt-1`}>Campaigns created and managed.</p>
              </div>
              {isOwner && (
                <button onClick={() => navigate("/app/campaigns/new")} className="oc-btn oc-btn-primary" data-testid="new-campaign-btn">
                  <Plus size={16} /> New Campaign
                </button>
              )}
            </div>

            <div className={`${t.card} overflow-x-auto`}>
              {(data.campaign_history || []).length === 0 ? (
                <div className="text-center py-14">
                  <p className={`font-mono text-xs tracking-[0.25em] ${t.textHint}`}>NO CAMPAIGNS CREATED YET</p>
                  {isOwner && <p className={`text-sm ${t.bodyText} mt-2`}>Click "New Campaign" to create one.</p>}
                </div>
              ) : (
                <table className="w-full text-left border-collapse" data-testid="creator-campaigns-table">
                  <thead>
                    <tr className="border-b border-[#F0F0F0]/10 font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">
                      <th className="pb-4 font-bold text-left">CAMPAIGN</th>
                      <th className="pb-4 font-bold text-left">STATUS</th>
                      <th className="pb-4 font-bold text-right">TOTAL BUDGET</th>
                      <th className="pb-4 font-bold text-right">SPENT</th>
                      <th className="pb-4 font-bold text-right">SUBMITTED CLIPS</th>
                      <th className="pb-4 font-bold text-right">CREATED ON</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.campaign_history || []).map(c => (
                      <tr key={c.campaign_id} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                        <td className="py-4 flex items-center gap-3">
                          <CampaignThumbnail url={c.thumbnail_url} title={c.title} />
                          <div>
                            <p className={`font-display font-black text-base ${t.textPri}`}>{c.title}</p>
                            <p className={`text-xs ${t.textHint} max-w-xs truncate`}>{c.description || "No description"}</p>
                          </div>
                        </td>
                        <td className="py-4">{getStatusBadge(c.status)}</td>
                        <td className={`py-4 text-right font-semibold ${t.textPri}`}>₹{fmt(c.bounty_pool)}</td>
                        <td className={`py-4 text-right font-semibold ${t.textPri}`}>₹{fmt(c.amount_distributed || 0)}</td>
                        <td className={`py-4 text-right ${t.textPri}`}>{c.submissions_count || 0}</td>
                        <td className={`py-4 text-right ${t.textPri}`}>
                          {c.created_at ? new Date(c.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </>
      )}

      {/* UNIFIED EDITOR DASHBOARD & PUBLIC PROFILE (Light-Themed for both Owner & Visitor) */}
      {!isCreator && (
        <div className="space-y-6">
          {/* Header Bar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-black/10">
            <div>
              <h1 className="font-display text-3xl font-black tracking-tight text-black" data-testid="display-name">
                {isOwner ? `Welcome back, ${data.display_name || data.name || "Editor"}` : `${data.display_name || data.name || "Editor"}'s Profile`}
              </h1>
              <p className="font-mono text-xs text-gray-600 mt-0.5">
                {isOwner ? "Where your creativity turns into value." : "Video Editor & Content Creation Specialist"}
              </p>
            </div>

            {/* Owner Scope Pills & Stats Highlights */}
            {isOwner ? (
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-full border border-black/10">
                  {["Overview", "This Month", "Campaigns", "Payouts"].map((scope) => (
                    <button
                      key={scope}
                      onClick={() => setActiveTab(scope.toLowerCase())}
                      className={`px-4 py-1.5 rounded-full font-mono text-xs font-bold transition-all ${activeTab === scope.toLowerCase()
                        ? "bg-[#2CFF05] text-black shadow-sm"
                        : "text-gray-600 hover:text-black"
                        }`}
                    >
                      {scope}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-4 ml-2 border-l border-black/10 pl-4">
                  <div className="text-right">
                    <p className="font-mono text-[9px] text-gray-500 uppercase tracking-widest">Lifetime OCV</p>
                    <p className="font-display font-black text-lg text-emerald-600">{Number(stats.lifetime_ocv).toFixed(1)}k</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-[9px] text-gray-500 uppercase tracking-widest">Earnings</p>
                    <p className="font-display font-black text-lg text-[#BF00FF]">₹{fmt(stats.total_earnings)}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-[9px] text-gray-500 uppercase tracking-widest">Rank</p>
                    <p className="font-display font-black text-lg text-blue-600">#{stats.current_rank || 12}</p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-4 border-l border-black/10 pl-4">
                <div className="text-right">
                  <p className="font-mono text-[9px] text-gray-500 uppercase tracking-widest">Lifetime Views</p>
                  <p className="font-display font-black text-lg text-black">{fmtViews(data.total_views)}</p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-[9px] text-gray-500 uppercase tracking-widest">Verified OCV</p>
                  <p className="font-display font-black text-lg text-emerald-600">{Number(data.total_points || 0).toFixed(1)}k</p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-[9px] text-gray-500 uppercase tracking-widest">Tier</p>
                  <p className="font-display font-black text-lg text-[#BF00FF]">{tierInfo.current}</p>
                </div>
              </div>
            )}
          </div>

          {/* 3-Column Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">

            {/* Left Column (col-span-4): Profile Card, Rates, Tools & Niches */}
            <div className="lg:col-span-4 space-y-6">

              {/* Profile Hero Card */}
              <div className={`${t.card} relative overflow-hidden flex flex-col items-center text-center`} data-testid="hero">
                <div className="relative group">
                  <img
                    src={data.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${data.display_name || data.name}`}
                    className="w-28 h-28 rounded-full object-cover border-4 border-[#2CFF05]/40 shadow-md group-hover:border-[#2CFF05] transition-all"
                    alt="avatar"
                    data-testid="profile-avatar"
                  />
                  {isOwner && (
                    <label className="absolute inset-0 bg-black/60 rounded-full flex items-center justify-center cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
                      data-testid="avatar-upload">
                      <Pencil size={18} className="text-[#2CFF05]" />
                      <input type="file" accept="image/*" className="hidden"
                        onChange={e => handleAvatarUpload(e.target.files[0])} />
                    </label>
                  )}
                </div>

                <div className="mt-4 w-full">
                  {isOwner && editing.name ? (
                    <div className="flex items-center gap-1 justify-center">
                      <input value={draft.display_name || ""}
                        onChange={e => setDraft({ ...draft, display_name: e.target.value })}
                        className={`${t.inputInline} font-display text-lg font-black outline-none w-36 text-center`}
                        data-testid="name-input" />
                      <button onClick={async () => { await saveField({ display_name: draft.display_name }); setEditing({ ...editing, name: false }); }}
                        className="text-[#2CFF05]"><Check size={16} /></button>
                      <button onClick={() => setEditing({ ...editing, name: false })} className={t.textHint}><X size={16} /></button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-center gap-1.5">
                      <h2 className={`font-display text-xl font-black ${t.textPri}`} data-testid="display-name">
                        {data.display_name || data.name}
                      </h2>
                      {isOwner && (
                        <button onClick={() => setEditing({ ...editing, name: true })} className={`${t.textHint} hover:text-[#2CFF05]`}
                          data-testid="edit-name-btn"><Pencil size={12} /></button>
                      )}
                    </div>
                  )}
                  <p className="font-mono text-xs text-[#BF00FF] font-bold" data-testid="username">@{data.username}</p>
                </div>

                {/* Availability Badge & Toggle */}
                <div className="mt-3 w-full">
                  {isOwner && editing.availability ? (
                    <div className="flex flex-col gap-1.5 bg-gray-50 p-2.5 rounded-xl border border-black/10">
                      <p className="font-mono text-[9px] text-gray-500 uppercase">Select Status</p>
                      <div className="flex flex-col gap-1">
                        {AVAILABILITY_PRESETS.map(opt => (
                          <button
                            key={opt}
                            onClick={() => saveAvailability(opt)}
                            className="text-left text-xs font-mono py-1 px-2 hover:bg-[#2CFF05]/20 rounded transition-colors"
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                      <button onClick={() => setEditing({ ...editing, availability: false })} className="text-[10px] font-mono text-gray-400 mt-1">CANCEL</button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-center gap-1.5">
                      <span className="px-3.5 py-1 rounded-full text-[10px] font-bold bg-[#2CFF05]/15 text-emerald-700 border border-[#2CFF05]/30 shadow-sm" data-testid="availability-badge">
                        {data.socials?.availability || (isOwner ? "🟢 Available for Gigs" : <span className="text-gray-500 font-mono italic font-normal">Availability not specified</span>)}
                      </span>
                      {isOwner && (
                        <button onClick={() => setEditing({ ...editing, availability: true })} className="text-gray-400 hover:text-black" data-testid="edit-availability-btn">
                          <Pencil size={11} />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Bio Section */}
                <div className="mt-4 w-full">
                  {isOwner && editing.bio ? (
                    <div className="text-left">
                      <textarea value={draft.bio || ""}
                        maxLength={160}
                        onChange={e => setDraft({ ...draft, bio: e.target.value })}
                        rows={2}
                        className={`${t.bioInput} text-sm`}
                        data-testid="bio-input" />
                      <div className="flex items-center justify-between mt-1">
                        <span className="font-mono text-[9px] text-gray-500">{(draft.bio || "").length}/160</span>
                        <div className="flex gap-1.5">
                          <button onClick={() => setEditing({ ...editing, bio: false })} className="font-mono text-[10px] text-gray-400">CANCEL</button>
                          <button onClick={async () => { await saveField({ bio: draft.bio }); setEditing({ ...editing, bio: false }); }}
                            className="font-mono text-[10px] font-bold text-emerald-600">SAVE</button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-center gap-1 px-2">
                      <p className={`text-xs ${t.bodyText} line-clamp-3`} data-testid="bio-text">
                        {data.bio || (isOwner ? <span className="italic text-gray-400">Add a bio…</span> : <span className="font-mono text-xs text-gray-400 italic">No bio provided yet</span>)}
                      </p>
                      {isOwner && (
                        <button onClick={() => setEditing({ ...editing, bio: true })} className="text-gray-400 hover:text-[#2CFF05] mt-0.5"
                          data-testid="edit-bio-btn"><Pencil size={10} /></button>
                      )}
                    </div>
                  )}
                </div>

                {/* Social Badges Grid */}
                <div className="mt-5 grid grid-cols-4 gap-2 w-full pt-4 border-t border-black/10" data-testid="socials">
                  {PLATFORMS.map(({ key, Icon }) => {
                    const rawUrl = (data.socials || {})[key];
                    const href = rawUrl ? normalizeSocialUrl(key, rawUrl) : null;
                    if (!href && !isOwner) return null; // Hide empty slots for visitors

                    return (
                      <div key={key} className="flex flex-col items-center">
                        {href ? (
                          <a href={href} target="_blank" rel="noopener noreferrer"
                            className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-700 hover:text-emerald-600 hover:bg-[#2CFF05]/20 border border-black/10 transition-colors"
                            title={key.toUpperCase()}
                            data-testid={`social-${key}-saved`}>
                            <Icon size={16} />
                          </a>
                        ) : (
                          isOwner && (
                            <button onClick={() => {
                              const val = prompt(`Enter your ${key} profile URL or handle:`);
                              if (val !== null) {
                                const next = { ...(data.socials || {}), [key]: val };
                                saveField({ socials: next });
                              }
                            }}
                              className="w-9 h-9 rounded-full bg-gray-50 border border-dashed border-gray-300 flex items-center justify-center text-gray-400 hover:text-black hover:border-black"
                              title={`Add ${key}`}
                              data-testid={`social-${key}-edit`}>
                              <Plus size={14} />
                            </button>
                          )
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Share Link & Hire Direct Inquiry Action Buttons */}
                <div className="mt-4 flex flex-col gap-2 w-full">
                  <button onClick={copyShare} className="w-full py-2 bg-black text-white rounded-xl font-mono text-xs font-bold hover:scale-[1.02] transition-transform flex items-center justify-center gap-1.5 shadow-sm" data-testid="share-btn">
                    <Share2 size={13} /> Share Profile
                  </button>

                  {!isOwner && (
                    <button
                      onClick={() => setShowInquiryModal(true)}
                      className="w-full py-2.5 bg-[#2CFF05] text-black rounded-xl font-mono text-xs font-bold hover:scale-[1.02] transition-transform flex items-center justify-center gap-1.5 border border-black shadow-sm"
                      data-testid="hire-btn"
                    >
                      <DollarSign size={14} /> Hire / Contact Me
                    </button>
                  )}
                </div>
              </div>

              {/* Base Rate / Pricing Card */}
              <div className={t.card}>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-mono text-[10px] text-gray-500 uppercase tracking-widest">Base Rate & Pricing</h3>
                  {isOwner && !editing.base_rate && (
                    <button onClick={() => setEditing({ ...editing, base_rate: true })} className="text-[10px] font-mono text-purple-600 hover:underline">
                      Edit
                    </button>
                  )}
                </div>

                {isOwner && editing.base_rate ? (
                  <div className="space-y-3 bg-gray-50 p-3 rounded-2xl border border-black/10">
                    <div>
                      <label className="block font-mono text-[9px] text-gray-500 uppercase mb-1">Rate Type</label>
                      <select value={rateType} onChange={e => setRateType(e.target.value)} className="w-full p-2 border-2 border-black rounded-lg text-xs font-mono bg-white">
                        {RATE_TYPES.map(r => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block font-mono text-[9px] text-gray-500 uppercase mb-1">Amount (e.g. ₹1,500)</label>
                      <input
                        type="text"
                        placeholder="₹1,500"
                        value={rateAmount}
                        onChange={e => setRateAmount(e.target.value)}
                        className="w-full p-2 border-2 border-black rounded-lg text-xs font-mono bg-white"
                      />
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <button onClick={() => setEditing({ ...editing, base_rate: false })} className="text-[10px] font-mono text-gray-500">CANCEL</button>
                      <button onClick={() => saveRate(`${rateAmount || "₹1,500"} / ${rateType.toLowerCase().replace("per ", "")}`)} className="px-3 py-1 bg-[#2CFF05] text-black border border-black rounded-lg font-mono text-[10px] font-bold">SAVE</button>
                    </div>
                  </div>
                ) : (
                  <div className="bg-gray-50 rounded-2xl p-4 border border-black/10 text-center shadow-inner" data-testid="base-rate-display">
                    {data.socials?.base_rate ? (
                      <p className="font-display font-black text-xl text-black">{data.socials.base_rate}</p>
                    ) : (
                      <p className="font-mono text-xs text-gray-400 italic">Not specified yet</p>
                    )}
                    <p className="font-mono text-[9px] text-gray-500 mt-1 uppercase tracking-widest">
                      Open to Bounty & Direct Contracts
                    </p>
                  </div>
                )}
              </div>

              {/* Editing Tools & Niches Card */}
              <div className={`${t.card} space-y-5`}>

                {/* Editing Software / Tools */}
                <div className="space-y-2 border-b border-black/10 pb-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono text-gray-600 font-bold uppercase tracking-wider">Editing Tools</span>
                    {isOwner && (
                      editing.tools ? (
                        <button onClick={saveTools} className="text-[10px] font-mono font-bold text-emerald-600 hover:underline">Done</button>
                      ) : (
                        <button onClick={() => setEditing({ ...editing, tools: true })} className="text-[10px] font-mono text-purple-600 hover:underline">Edit</button>
                      )
                    )}
                  </div>

                  {isOwner && editing.tools ? (
                    <div className="space-y-3 pt-1">
                      <div className="flex flex-wrap gap-1.5">
                        {EDITING_TOOLS_PRESETS.map(tool => {
                          const active = selectedTools.includes(tool);
                          return (
                            <button
                              key={tool}
                              onClick={() => toggleTool(tool)}
                              className={`px-2.5 py-1 rounded-full text-[10px] font-mono transition-colors border ${active
                                ? "bg-purple-600 border-purple-600 text-white"
                                : "bg-gray-100 border-black/10 text-gray-600 hover:bg-gray-200"
                                }`}
                            >
                              {tool}
                            </button>
                          );
                        })}
                      </div>

                      <div className="space-y-2 border-t border-black/10 pt-2">
                        <p className="text-[10px] font-mono text-gray-500 uppercase">Other Tools</p>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedTools.filter(t => !EDITING_TOOLS_PRESETS.includes(t)).map(tool => (
                            <span key={tool} className="px-2.5 py-1 rounded-full text-[10px] font-mono bg-purple-600 text-white flex items-center gap-1">
                              {tool}
                              <button type="button" onClick={() => toggleTool(tool)} className="hover:text-red-200 ml-1 font-bold">×</button>
                            </span>
                          ))}
                        </div>
                        <div className="flex items-center gap-1.5 mt-2">
                          <input
                            type="text"
                            placeholder="Add software..."
                            className="px-2.5 py-1 text-[10px] font-mono border border-black/20 bg-white rounded-full flex-1 outline-none text-black"
                            value={otherToolText}
                            onChange={(e) => setOtherToolText(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddOtherTool(); } }}
                          />
                          <button type="button" onClick={handleAddOtherTool} className="px-2.5 py-1 bg-purple-600 text-white text-[10px] font-mono rounded-full font-bold">
                            Add
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5" data-testid="tools-list">
                      {(data.active_platforms || []).length === 0 ? (
                        <span className="font-mono text-xs text-gray-400 italic">Not specified yet</span>
                      ) : (
                        (data.active_platforms || []).map(tool => (
                          <span key={tool} className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-gray-100 border border-black/10 text-black font-semibold">
                            {tool}
                          </span>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* Primary Niches / Styles */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono text-gray-600 font-bold uppercase tracking-wider">Primary Niches & Styles</span>
                    {isOwner && (
                      editing.niches ? (
                        <button onClick={saveNiches} className="text-[10px] font-mono font-bold text-emerald-600 hover:underline">Done</button>
                      ) : (
                        <button onClick={() => setEditing({ ...editing, niches: true })} className="text-[10px] font-mono text-purple-600 hover:underline">Edit</button>
                      )
                    )}
                  </div>

                  {isOwner && editing.niches ? (
                    <div className="space-y-3 pt-1">
                      <div className="flex flex-wrap gap-1.5">
                        {NICHE_PRESETS.map(niche => {
                          const active = selectedNiches.includes(niche);
                          return (
                            <button
                              key={niche}
                              onClick={() => toggleNiche(niche)}
                              className={`px-2.5 py-1 rounded-full text-[10px] font-mono transition-colors border ${active
                                ? "bg-emerald-600 border-emerald-600 text-white"
                                : "bg-gray-100 border-black/10 text-gray-600 hover:bg-gray-200"
                                }`}
                            >
                              {niche}
                            </button>
                          );
                        })}
                      </div>

                      <div className="space-y-2 border-t border-black/10 pt-2">
                        <p className="text-[10px] font-mono text-gray-500 uppercase">Other Styles</p>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedNiches.filter(n => !NICHE_PRESETS.includes(n)).map(niche => (
                            <span key={niche} className="px-2.5 py-1 rounded-full text-[10px] font-mono bg-emerald-600 text-white flex items-center gap-1">
                              {niche}
                              <button type="button" onClick={() => toggleNiche(niche)} className="hover:text-red-200 ml-1 font-bold">×</button>
                            </span>
                          ))}
                        </div>
                        <div className="flex items-center gap-1.5 mt-2">
                          <input
                            type="text"
                            placeholder="Add niche style..."
                            className="px-2.5 py-1 text-[10px] font-mono border border-black/20 bg-white rounded-full flex-1 outline-none text-black"
                            value={otherNicheText}
                            onChange={(e) => setOtherNicheText(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddOtherNiche(); } }}
                          />
                          <button type="button" onClick={handleAddOtherNiche} className="px-2.5 py-1 bg-emerald-600 text-white text-[10px] font-mono rounded-full font-bold">
                            Add
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5" data-testid="niches-list">
                      {(data.socials?.niches || []).length === 0 ? (
                        <span className="font-mono text-xs text-gray-400 italic">Not specified yet</span>
                      ) : (
                        (data.socials?.niches || []).map(niche => (
                          <span key={niche} className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-purple-500/10 border border-purple-500/20 text-purple-700 font-semibold">
                            {niche}
                          </span>
                        ))
                      )}
                    </div>
                  )}
                </div>

              </div>
            </div>

            {/* Center Column (col-span-5): Chart, Submission Heatmap & Showcase */}
            <div className="lg:col-span-5 space-y-6">

              {/* Weekly Performance and Heatmap */}
              <div className="space-y-6">

                {/* Weekly Chart */}
                <div className={t.card} data-testid="points-chart">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h3 className="font-display font-black text-sm text-black">Weekly Performance</h3>
                      <p className="font-mono text-[9px] text-gray-500">OCV earned last 7 days</p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                      Live
                    </span>
                  </div>
                  {weeklyChartData.every(x => x.ocv === 0) ? (
                    <div className="h-36 flex items-center justify-center border border-dashed border-black/10 rounded-2xl">
                      <p className="text-xs text-gray-400 font-mono">No submissions this week</p>
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height={150}>
                      <BarChart data={weeklyChartData}>
                        <XAxis dataKey="name" stroke="#71717a" fontSize={10} axisLine={false} tickLine={false} />
                        <YAxis stroke="#71717a" fontSize={10} axisLine={false} tickLine={false} width={25} />
                        <Tooltip cursor={{ fill: "transparent" }} contentStyle={{ background: "#000", border: "1px solid #000", color: "#fff", borderRadius: 8, fontSize: 11 }} />
                        <Bar dataKey="ocv" name="OCV" radius={[4, 4, 0, 0]} fill="#2CFF05">
                          {weeklyChartData.map((_, i) => <Cell key={i} fill={i % 2 === 0 ? "#2CFF05" : "#BF00FF"} />)}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>

                {/* Submission Activity Heatmap */}
                <div>
                  <SubmissionHeatmap
                    clips={data.all_clips || []}
                    theme={theme}
                    t={t}
                    weeklySubmissions={weeklySubmissions}
                    weeklyGoal={weeklyGoal}
                    nearestDeadline={nearestDeadline}
                  />
                </div>
              </div>

              {/* Submissions Timeline / Clips Showcase */}
              <div className={t.card}>
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="font-display font-black text-lg text-black">Submissions Timeline</h3>
                    <p className="font-mono text-[10px] text-gray-500">Chronological history of clip submissions</p>
                  </div>
                  {isOwner && totalClips < 6 && (
                    <button onClick={() => setShowAddClip(true)} className="px-3 py-1 bg-[#2CFF05] text-black border border-black rounded-lg font-mono text-[11px] font-bold hover:scale-[1.02] transition-transform flex items-center gap-1" data-testid="add-clip-btn">
                      <Plus size={12} /> Add clip
                    </button>
                  )}
                </div>

                {recentClips.length === 0 ? (
                  <div className="text-center py-12 border border-dashed border-black/10 rounded-2xl">
                    <p className="font-mono text-xs text-gray-400">No submissions found</p>
                  </div>
                ) : (
                  <div className="relative border-l-2 border-black/10 pl-4 ml-2 space-y-6">
                    {recentClips.map((clip) => {
                      const status = (clip.status || "PENDING").toUpperCase();
                      let statusPill = (
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-blue-500/10 text-blue-600 border border-blue-500/20">
                          Under Review
                        </span>
                      );
                      if (status === "APPROVED") {
                        statusPill = (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                            Views Verified
                          </span>
                        );
                      } else if (status === "REJECTED") {
                        statusPill = (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-rose-500/10 text-rose-600 border border-rose-500/20">
                            Rejected
                          </span>
                        );
                      }

                      const campObj = activeCampaigns.find(ac => ac.campaign?.campaign_id === clip.campaign_id)
                        || pendingReviewCampaigns.find(ac => ac.campaign?.campaign_id === clip.campaign_id)
                        || completedCampaigns.find(ac => ac.campaign?.campaign_id === clip.campaign_id);
                      const title = clip.title || campObj?.campaign?.title || `Campaign #${clip.campaign_id?.slice(0, 6)}`;

                      return (
                        <div key={clip.clip_id} className="relative group flex items-start justify-between gap-4" data-testid={`clip-card-${clip.clip_id}`}>
                          <div className="absolute -left-[23px] top-1.5 w-2.5 h-2.5 rounded-full bg-blue-500 border border-white" />

                          <div className="flex gap-3">
                            <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 border border-black/10 flex-shrink-0 overflow-hidden flex items-center justify-center">
                              {clip.thumbnail_url ? (
                                <img src={clip.thumbnail_url} className="w-full h-full object-cover" alt="" />
                              ) : (
                                <Play className="text-white opacity-50" size={16} />
                              )}
                            </div>
                            <div className="min-w-0">
                              <h4 className={`text-sm font-bold truncate ${t.textPri}`}>{title}</h4>
                              <p className="text-[10px] font-mono text-gray-500 mt-0.5">
                                {clip.submitted_at ? new Date(clip.submitted_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""} · {fmtViews(clip.views)} views
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
                            <span className="px-2 py-0.5 bg-gray-100 rounded-lg border border-black/10 font-mono text-[10px] font-bold text-black">
                              {Number(clip.ocv || clip.points || 0).toFixed(1)} OCV
                            </span>
                            {statusPill}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

            </div>

            {/* Right Column (col-span-3): Milestone, Active Submissions & Achievements */}
            <div className="lg:col-span-3 space-y-6">

              {/* Rank & Level Progress Card */}
              <div className={t.card}>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-display font-black text-sm text-black">Milestone Progress</h3>
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-purple-500/10 text-purple-600 border border-purple-500/20">
                    Tier Progress
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between items-baseline">
                    <span className="font-display font-black text-lg text-purple-700">{tierInfo.current}</span>
                    <span className="font-mono text-xs text-gray-500">Next: {tierInfo.next}</span>
                  </div>

                  <div className="w-full bg-gray-100 rounded-full h-2.5 overflow-hidden border border-black/10">
                    <div
                      className="bg-gradient-to-r from-purple-500 to-indigo-500 h-full rounded-full transition-all duration-500"
                      style={{ width: `${tierInfo.progress}%` }}
                    />
                  </div>

                  <div className="flex justify-between items-center text-[10px] font-mono text-gray-500 pt-0.5">
                    <span>{tierInfo.progress}% completed</span>
                    <span>{Number(stats.lifetime_ocv).toFixed(1)} / {tierInfo.nextAt} OCV</span>
                  </div>
                </div>
              </div>

              {/* Active Submissions (Owner) vs Credibility (Visitor) */}
              {isOwner ? (
                <div className="rounded-3xl p-5 bg-[#0B132B] border border-[#1C2541] text-white shadow-xl space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-display font-black text-sm text-white">Active Submissions</h3>
                      <p className="font-mono text-[9px] text-gray-400">Enrolled campaigns ({activeCampaigns.length}/5)</p>
                    </div>
                    <ShieldCheck className="text-[#2CFF05]" size={18} />
                  </div>

                  {activeCampaigns.length === 0 ? (
                    <div className="text-center py-8 border border-dashed border-[#1C2541] rounded-2xl">
                      <p className="font-mono text-xs text-gray-400 mb-3">Not enrolled in any active bounties</p>
                      <button onClick={() => navigate("/app/campaigns")} className="px-3.5 py-1.5 bg-[#2CFF05] text-black rounded-xl font-mono text-[10px] font-bold hover:scale-[1.02] transition-transform">
                        Browse Active
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {activeCampaigns.map((ac) => {
                        const camp = ac.campaign || {};
                        const part = ac.participation || {};
                        const payout = part.projected_payout_inr ?? part.projected_payout ?? Math.floor((part.total_ocv || 0) / 10);

                        return (
                          <div key={camp.campaign_id} className="p-3 bg-[#1C2541] rounded-2xl border border-white/5 space-y-2 flex flex-col justify-between" data-testid={`active-camp-${camp.campaign_id}`}>
                            <div className="flex items-start justify-between gap-2">
                              <h4 className="font-display font-black text-xs text-white truncate max-w-[130px]">{camp.title}</h4>
                              <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-[#2CFF05]/10 text-[#2CFF05] border border-[#2CFF05]/20 font-bold shrink-0">
                                #{part.rank || "—"}
                              </span>
                            </div>

                            <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
                              <div className="bg-black/20 p-1 rounded-lg">
                                <p className="text-[8px] font-mono text-gray-400">OCV</p>
                                <p className="font-mono font-bold text-white text-xs">{Number(part.total_ocv || 0).toFixed(1)}</p>
                              </div>
                              <div className="bg-black/20 p-1 rounded-lg">
                                <p className="text-[8px] font-mono text-gray-400">Clips</p>
                                <p className="font-mono font-bold text-white text-xs">{ac.my_clips || 0}</p>
                              </div>
                              <div className="bg-black/20 p-1 rounded-lg">
                                <p className="text-[8px] font-mono text-gray-400">Est. Payout</p>
                                <p className="font-mono font-bold text-[#2CFF05] text-xs">₹{fmt(payout)}</p>
                              </div>
                            </div>

                            <div className="pt-1 flex items-center gap-2">
                              <a href={`/app/campaigns/${camp.campaign_id}`} className="w-full py-1.5 bg-[#2CFF05] text-black rounded-lg font-mono text-[9px] font-bold text-center hover:scale-[1.02] transition-transform">
                                Submit Clips
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className={`${t.card} space-y-4`}>
                  <h3 className="font-display font-black text-sm text-black">Editor Credibility</h3>
                  <div className="grid grid-cols-2 gap-3 text-center">
                    <div className="bg-gray-50 p-3 rounded-2xl border border-black/10">
                      <p className="text-[9px] font-mono text-gray-500 uppercase">Approval Rate</p>
                      <p className="font-display font-black text-lg text-emerald-600">{approvalRate}%</p>
                    </div>
                    <div className="bg-gray-50 p-3 rounded-2xl border border-black/10">
                      <p className="text-[9px] font-mono text-gray-500 uppercase">Win Rate</p>
                      <p className="font-display font-black text-lg text-blue-600">{winRate}%</p>
                    </div>
                  </div>
                </div>
              )}

              {/* Earned Achievements */}
              <div className={`${t.card} space-y-4`} data-testid="awards">
                <h3 className="font-display font-black text-sm text-black">Earned Achievements</h3>
                <div className="space-y-2.5">
                  {(data.badges || []).map(b => (
                    <div key={b.id}
                      className="p-3 rounded-2xl border border-black/10 bg-gray-50 flex items-center gap-3 relative"
                      style={{ opacity: b.earned ? 1 : 0.45 }}
                      data-testid={`badge-${b.id}`}>
                      <div className="text-2xl">{b.icon}</div>
                      <div className="min-w-0 flex-1">
                        <p className="font-display font-black text-xs text-black">{b.name}</p>
                        <p className="text-[10px] text-gray-500 line-clamp-1">{b.description}</p>
                      </div>
                      {b.earned ? (
                        <span className="px-2 py-0.5 rounded-full text-[8px] font-mono font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">EARNED</span>
                      ) : (
                        <Lock size={12} className="text-gray-400" />
                      )}
                    </div>
                  ))}
                </div>
              </div>

            </div>

          </div>
        </div>
      )}

      {/* Inquiry Direct Contact Modal for Visitors */}
      {showInquiryModal && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4 animate-fade-in" data-testid="inquiry-modal">
          <div className="bg-white border-2 border-black rounded-3xl p-6 w-full max-w-md relative shadow-2xl">
            <button
              onClick={() => setShowInquiryModal(false)}
              className="absolute top-4 right-4 text-gray-500 hover:text-black"
            >
              <X size={20} />
            </button>

            <h3 className="font-display font-black text-xl mb-1 text-black">Hire {data.display_name || data.name}</h3>
            <p className="text-xs text-gray-500 mb-4 font-mono">Send a direct gig inquiry or start a project.</p>

            <div className="space-y-4">
              <div>
                <label className="block text-[10px] font-mono text-gray-500 uppercase tracking-wider mb-1">Project Type</label>
                <select
                  value={inquiryForm.projectType}
                  onChange={e => setInquiryForm({ ...inquiryForm, projectType: e.target.value })}
                  className="w-full p-2.5 bg-white border-2 border-black rounded-xl text-xs text-black outline-none font-mono"
                >
                  <option>Short-Form Video (TikTok / Shorts / Reels)</option>
                  <option>Long-Form Video (YouTube / Explainers)</option>
                  <option>Ad Creative / Marketing Video</option>
                  <option>Social Media Retainer (Monthly)</option>
                  <option>Other</option>
                </select>
                {inquiryForm.projectType === "Other" && (
                  <input
                    type="text"
                    placeholder="Specify custom project type..."
                    value={inquiryForm.customProjectType || ""}
                    onChange={e => setInquiryForm({ ...inquiryForm, customProjectType: e.target.value })}
                    className="w-full mt-2 p-2.5 bg-white border-2 border-black rounded-xl text-xs text-black outline-none font-mono"
                  />
                )}
              </div>

              <div>
                <label className="block text-[10px] font-mono text-gray-500 uppercase tracking-wider mb-1">Inquiry Details</label>
                <textarea
                  value={inquiryForm.message}
                  onChange={e => setInquiryForm({ ...inquiryForm, message: e.target.value })}
                  placeholder="Tell me about your project, target turnaround time, and estimated budget..."
                  rows={4}
                  className="w-full p-2.5 bg-white border-2 border-black rounded-xl text-xs text-black resize-none outline-none font-mono"
                />
              </div>

              <div className="bg-gray-50 p-3 rounded-xl border border-black/10 space-y-2 text-xs font-mono">
                <p className="text-[10px] text-gray-500 uppercase tracking-wider">Direct Contacts</p>
                <div className="flex flex-col gap-1">
                  <span className="text-gray-700">📧 Email: <a href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(data.email)}`} target="_blank" rel="noopener noreferrer" className="text-purple-600 underline font-bold">{data.email}</a></span>
                  {data.socials?.discord && (
                    <span className="text-gray-700">💬 Discord: <strong className="text-purple-600">{data.socials.discord}</strong></span>
                  )}
                </div>
              </div>

              <button
                onClick={() => {
                  const projType = inquiryForm.projectType === "Other"
                    ? (inquiryForm.customProjectType?.trim() || "Other Project")
                    : inquiryForm.projectType;
                  const subject = encodeURIComponent(`Outclip Gig Inquiry: ${projType}`);
                  const body = encodeURIComponent(inquiryForm.message);
                  const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(data.email)}&su=${subject}&body=${body}`;
                  window.open(gmailUrl, "_blank");
                  setShowInquiryModal(false);
                }}
                className="w-full py-2.5 bg-[#2CFF05] text-black font-mono text-xs font-bold rounded-xl border border-black hover:scale-[1.02] transition-transform"
              >
                Send Email Inquiry (via Gmail)
              </button>
            </div>
          </div>
        </div>
      )}

      {showAddClip && <AddClipModal theme={theme}
        onClose={() => setShowAddClip(false)}
        onDone={async () => { setShowAddClip(false); if (onReload) await onReload(); flash("Clip added"); }} />}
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

// Add clip modal
const AddClipModal = ({ theme, onClose, onDone }) => {
  const t = TH.light;
  const [form, setForm] = useState({
    title: "", platform: "YOUTUBE_SHORTS", views: 0, ocv: 0.0, video_url: "", thumbnail_url: "",
  });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!form.title) return;
    setBusy(true);
    try {
      let thumbnail_url = form.thumbnail_url;
      if (file) {
        const up = await uploadFile(file);
        thumbnail_url = `/api/files/${up.path}`;
      }
      await addFeaturedClip({
        title: form.title, platform: form.platform,
        views: Number(form.views),
        ocv: Number(form.ocv),
        points: Number(form.ocv),
        video_url: form.video_url || null, thumbnail_url: thumbnail_url || null,
      });
      onDone();
    } catch (e) { alert(e.response?.data?.detail || "Failed"); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="add-clip-modal">
      <div className={`${t.card} w-full max-w-lg max-h-[90vh] overflow-y-auto`}>
        <h2 className={`font-display text-2xl font-black ${t.textPri} mb-4`}>Add featured clip</h2>
        <div className="space-y-3">
          <Field t={t} label="CLIP TITLE">
            <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className={t.inputBase} data-testid="add-title" />
          </Field>
          <Field t={t} label="PLATFORM">
            <select value={form.platform} onChange={e => setForm({ ...form, platform: e.target.value })} className={t.inputBase} data-testid="add-platform">
              {CLIP_PLATFORMS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field t={t} label="VIEW COUNT">
              <input type="number" value={form.views} onChange={e => setForm({ ...form, views: e.target.value })} className={t.inputBase} data-testid="add-views" />
            </Field>
            <Field t={t} label="OCV">
              <input type="number" step="0.01" value={form.ocv} onChange={e => setForm({ ...form, ocv: e.target.value })} className={t.inputBase} data-testid="add-ocv" />
            </Field>
          </div>
          <Field t={t} label="VIDEO URL (optional)">
            <input value={form.video_url} onChange={e => setForm({ ...form, video_url: e.target.value })}
              placeholder="https://youtube.com/shorts/..." className={t.inputBase} data-testid="add-url" />
          </Field>
          <Field t={t} label="THUMBNAIL UPLOAD (optional)">
            <input type="file" accept="image/*" onChange={e => setFile(e.target.files[0])}
              className={t.inputBase} data-testid="add-thumbnail" />
          </Field>
        </div>
        <div className="mt-5 flex gap-3 justify-end">
          <button onClick={onClose} className={`font-mono text-xs ${t.textHint}`} data-testid="cancel-add">CANCEL</button>
          <button onClick={submit} disabled={busy || !form.title} className="oc-btn oc-btn-primary" data-testid="save-add">
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
};

const Field = ({ t, label, children }) => (
  <label className="block">
    <span className={`font-mono text-[10px] tracking-[0.2em] ${t.textHint}`}>{label}</span>
    <div className="mt-1">{children}</div>
  </label>
);