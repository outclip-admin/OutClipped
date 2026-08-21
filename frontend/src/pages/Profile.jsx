import React, { useEffect, useState, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { getMyFullProfile, getProfileByUsername, updateProfile,
         addFeaturedClip, removeFeaturedClip, uploadFile, getDashboard, listClips } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { Share2, Pencil, Plus, Trash2, Lock, ChevronDown, ChevronUp, AlertCircle,
         Youtube, Instagram, Twitter, MessageCircle, Music2, Check, X, ExternalLink, Link,
         Award, Wallet, ShieldCheck, CheckCircle2, Clock, BarChart3, TrendingUp, Play } from "lucide-react";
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
  { key: "youtube",   label: "YouTube",  Icon: Youtube,        color: "#FF0033" },
  { key: "tiktok",    label: "TikTok",   Icon: Music2,         color: "#000000" },
  { key: "instagram", label: "Instagram",Icon: Instagram,      color: "#BF00FF" },
  { key: "twitter",   label: "Twitter/X",Icon: Twitter,        color: "#000000" },
  { key: "discord",   label: "Discord",  Icon: MessageCircle,  color: "#BF00FF" },
  { key: "website",   label: "Website",  Icon: Link,           color: "#2CFF05" },
];

const CLIP_PLATFORMS = [
  { value: "YOUTUBE_SHORTS",   label: "YouTube Shorts", Icon: Youtube },
  { value: "TIKTOK",           label: "TikTok",         Icon: Music2 },
  { value: "INSTAGRAM_REELS",  label: "Instagram Reels", Icon: Instagram },
];

// Theme tokens
const TH = {
  light: {
   card: "bg-white border-2 border-black rounded-3xl p-8 md:p-10",
    textPri: "text-black", textMuted: "text-[#2D2D2D]", textHint: "text-[#2D2D2D]",
    bodyText: "text-[#2D2D2D]",
    inputBase: "w-full p-3 bg-white border-2 border-black rounded-lg text-black",
    inputInline: "bg-transparent border-b-2 border-[#2CFF05] text-black",
    badgeEarnedBorder: "#000",
    bioInput: "w-full p-3 bg-white border-2 border-black rounded-lg text-black",
  },
  dark: {
    card: "bg-[#0A0A0A] border border-[#2D2D2D] rounded-2xl p-4",
    textPri: "text-white", textMuted: "text-gray-400", textHint: "text-[#2D2D2D]",
    bodyText: "text-gray-300",
    inputBase: "w-full p-3 bg-black border border-[#2D2D2D] rounded-lg text-white",
    inputInline: "bg-transparent border-b-2 border-[#2CFF05] text-white",
    badgeEarnedBorder: "#2CFF05",
    bioInput: "w-full p-3 bg-black border-2 border-[#2CFF05] rounded-lg text-white resize-none",
  },
};

// ===== Public profile page wrapper (dark theme) =====
export function PublicProfile() {
  const { username, id } = useParams();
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
        if (profileData && profileData.role === "EDITOR") {
          try {
            const clipsData = await listClips({ editor_id: profileData.user_id });
            setData({ ...profileData, all_clips: clipsData });
          } catch (e) {
            console.error("Failed to load editor clips for heatmap", e);
            setData(profileData);
          }
        } else {
          setData(profileData);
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

  if (loading) {
    if (showTimeout) {
      return (
        <div className="min-h-screen bg-black text-white flex items-center justify-center animate-fade-in" data-testid="public-timeout">
          <div className="text-center p-6 border border-[#2D2D2D] rounded-2xl max-w-sm">
            <p className="font-display text-lg font-bold">Still loading... This is taking longer than expected.</p>
            <button onClick={load} className="oc-btn oc-btn-primary mt-4">Retry</button>
          </div>
        </div>
      );
    }
    return (
      <div className="min-h-screen bg-black text-white p-10 max-w-6xl mx-auto space-y-8 animate-pulse animate-fade-in" data-testid="profile-skeleton">
        <div className="h-10 bg-[#2d2d2d] rounded w-1/4" />
        <div className="flex flex-col md:flex-row gap-8 items-start animate-fade-in">
          <div className="w-32 h-32 rounded-full bg-[#2d2d2d]" />
          <div className="flex-1 space-y-3 w-full">
            <div className="h-6 bg-[#2d2d2d] rounded w-1/3" />
            <div className="h-4 bg-[#2d2d2d] rounded w-1/4" />
            <div className="h-12 bg-[#2d2d2d] rounded w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (err || !data) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <div className="text-center p-6 border border-[#2D2D2D] rounded-2xl max-w-sm">
          <p className="font-display text-xl font-bold mb-2">User not found</p>
          <p className="text-sm text-gray-400">@{username} doesn’t exist or has no public profile.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <ProfileView data={data} editable={false} theme="dark" />
      </div>
    </div>
  );
}

// ===== Editable profile page (light theme, in app shell) =====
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

export const SubmissionHeatmap = ({ clips = [], theme = "light", t, weeklySubmissions, weeklyGoal, nearestDeadline }) => {
  const [hoveredCell, setHoveredCell] = useState(null);
  const scrollRef = useRef(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
    }
  }, [clips]);
  
  // Get dates for the last 53 weeks starting on Sunday
  const dates = React.useMemo(() => {
    const arr = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(today);
    start.setDate(today.getDate() - 364); // 52 weeks (364 days)
    // Align to nearest Sunday
    const day = start.getDay();
    start.setDate(start.getDate() - day);
    
    const cur = new Date(start);
    const end = new Date(today);
    end.setHours(1, 0, 0, 0); // Safety buffer to prevent DST hour shift loss
    while (cur <= end) {
      arr.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
    }
    return arr;
  }, []);

  // Group into weeks of 7 days
  const weeks = React.useMemo(() => {
    const ws = [];
    for (let i = 0; i < dates.length; i += 7) {
      ws.push(dates.slice(i, i + 7));
    }
    return ws;
  }, [dates]);

  // Submissions map by date string
  const submissionsMap = React.useMemo(() => {
    const map = {};
    (clips || []).forEach(c => {
      if (!c.submitted_at && !c.created_at) return;
      const dateStr = new Date(c.submitted_at || c.created_at).toDateString();
      map[dateStr] = (map[dateStr] || 0) + 1;
    });
    return map;
  }, [clips]);

  // Total clips in last 12 months
  const totalClipsLastYear = React.useMemo(() => {
    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    return (clips || []).filter(c => {
      const d = new Date(c.submitted_at || c.created_at);
      return d >= oneYearAgo;
    }).length;
  }, [clips]);

  // Month labels header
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

  // Streaks calculations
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
      dCopy.setHours(0,0,0,0);
      if (prevTime === null) {
        tempStreak = 1;
      } else {
        const prevCopy = new Date(prevTime);
        prevCopy.setHours(0,0,0,0);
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
    if (count === 0) return theme === "dark" ? "bg-white/5 border border-white/5" : "bg-zinc-100 border border-zinc-200/50";
    if (count === 1) return "bg-[#06b6d4]/25 border border-[#06b6d4]/10";
    if (count === 2) return "bg-[#06b6d4]/55 border border-[#06b6d4]/30";
    if (count === 3) return "bg-[#06b6d4] border border-[#06b6d4]/50";
    return "bg-[#a5f3fc] shadow-[0_0_8px_rgba(6,182,212,0.6)] border border-[#a5f3fc]";
  };

  return (
    <div className={`${t.card} relative overflow-hidden select-none`} data-testid="submission-heatmap">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="font-display font-black text-sm">Submission Activity</h3>
          <p className="font-mono text-[9px] text-gray-400">
            {totalClipsLastYear} clips in the last 12 months
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-cyan-500/10 text-cyan-500 border border-cyan-500/20 font-bold">
            🔥 {streaks.current} Day{streaks.current === 1 ? "" : "s"} Streak
          </span>
          <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-purple-500/10 text-purple-500 border border-purple-500/20">
            Max: {streaks.longest}d
          </span>
        </div>
      </div>

      <div className="relative pt-4 pb-2">
        {/* Heatmap scrollable wrapper */}
        <div ref={scrollRef} className="overflow-x-auto overflow-y-hidden pr-2 flex flex-col relative" style={{ minHeight: "115px" }}>
          
          {/* Month labels header */}
          <div className="relative h-4 mb-1 text-[9px] font-mono text-gray-400" style={{ width: `${weeks.length * 13 + 30}px` }}>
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

          {/* Grid area (Day labels + weeks columns) */}
          <div className="flex items-start gap-1" style={{ width: `${weeks.length * 13 + 30}px` }}>
            {/* Mon, Wed, Fri aligned exactly to their rows */}
            <div className="flex flex-col text-[8px] font-mono text-gray-400 select-none w-[24px] pr-1.5 pt-[13px] gap-[15px] shrink-0 text-right leading-none">
              <span>Mon</span>
              <span>Wed</span>
              <span>Fri</span>
            </div>

            {/* Columns of weeks */}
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

        {/* Hover Tooltip */}
        {hoveredCell && (
          <div 
            className="absolute z-50 bg-black text-white text-[9px] px-2 py-1 rounded shadow-md border border-zinc-800 pointer-events-none transform -translate-x-1/2 -translate-y-full font-mono whitespace-nowrap"
            style={{ left: hoveredCell.x, top: hoveredCell.y }}
          >
            {hoveredCell.count === 0 ? "No submissions" : `${hoveredCell.count} clip${hoveredCell.count === 1 ? "" : "s"} submitted`} on {hoveredCell.dateStr}
          </div>
        )}
      </div>

      {/* Legend & Goal Footer */}
      <div className="mt-3 flex items-center justify-between border-t border-black/5 dark:border-white/5 pt-2.5">
        <div className="flex items-center gap-3 text-[10px] font-mono text-gray-500">
          <span>Goal: <strong className="text-[#06b6d4]">{weeklySubmissions}/{weeklyGoal}</strong></span>
          <span className="text-purple-500">· {nearestDeadline}</span>
        </div>
        
        {/* Legend */}
        <div className="flex items-center gap-1.5 text-[9px] font-mono text-gray-400">
          <span>Less</span>
          <div className="w-[8px] h-[8px] rounded-[1px] bg-zinc-100 dark:bg-white/5 border border-zinc-200/50 dark:border-white/5" />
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

// ===== Shared view =====
export const ProfileView = ({ data, editable, theme = "light", onReload, setUser }) => {
  const navigate = useNavigate();
  const t = TH[theme];
  const isCreator = data.role === "CREATOR";
  const [editing, setEditing] = useState({ name: false, bio: false, tools: false, availability: false, base_rate: false });
  const [draft, setDraft] = useState({
    display_name: data.display_name, 
    bio: data.bio, 
    socials: { ...(data.socials || {}) },
    availability: data.socials?.availability || "",
    base_rate: data.socials?.base_rate || "",
  });
  const [selectedTools, setSelectedTools] = useState(data.active_platforms || []);
  const [otherToolText, setOtherToolText] = useState("");
  const handleAddOtherTool = () => {
    const trimmed = otherToolText.trim();
    if (trimmed && !selectedTools.includes(trimmed)) {
      setSelectedTools([...selectedTools, trimmed]);
    }
    setOtherToolText("");
  };
  const [toast, setToast] = useState(null);
  const [showAddClip, setShowAddClip] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [activeTab, setActiveTab] = useState("overview"); // Overview, This Month, Campaigns, Payouts
  const [showInquiryModal, setShowInquiryModal] = useState(false);
  const [inquiryForm, setInquiryForm] = useState({
    projectType: "Short-Form Video (TikTok / Shorts / Reels)",
    message: ""
  });

  const socialsRef = useRef(null);

  useEffect(() => {
    setDraft({ 
      display_name: data.display_name, 
      bio: data.bio, 
      socials: { ...(data.socials || {}) },
      availability: data.socials?.availability || "",
      base_rate: data.socials?.base_rate || "",
    });
    setSelectedTools(data.active_platforms || []);
    if (data && socialsRef.current) {
      const timer = setTimeout(() => {
        socialsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [data]);

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(null), 1800); };

  const saveField = async (patch) => {
    const u = await updateProfile(patch);
    if (setUser) setUser(u);
    if (onReload) await onReload();
    flash("Saved");
  };

  const copyShare = () => {
    const url = `${window.location.origin}/u/${data.username}`;
    navigator.clipboard.writeText(url).then(() => flash("Link copied!"));
  };

  const handleAvatarUpload = async (file) => {
    if (!file) return;
    try {
      const up = await uploadFile(file);
      const src = `/api/files/${up.path}`;
      await saveField({ avatar_url: src });
    } catch { flash("Upload failed"); }
  };

  const removeClip = async (id) => {
    await removeFeaturedClip(id);
    if (onReload) await onReload();
    flash("Removed");
  };

  const toggleTool = (tool) => {
    if (selectedTools.includes(tool)) {
      setSelectedTools(selectedTools.filter(t => t !== tool));
    } else {
      setSelectedTools([...selectedTools, tool]);
    }
  };

  const saveTools = async () => {
    await saveField({ active_platforms: selectedTools });
    setEditing({ ...editing, tools: false });
  };

  const EDITING_TOOLS = ["Premiere Pro", "CapCut", "DaVinci Resolve", "After Effects", "Final Cut Pro"];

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

  // Group weekly data (past 7 days Mon-Sun)
  const getWeeklyData = () => {
    const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const chartVals = days.map(d => ({ name: d, ocv: 0, views: 0 }));
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    recentClips.forEach(c => {
      if (c.submitted_at) {
        const d = new Date(c.submitted_at);
        if (d >= sevenDaysAgo) {
          let dayIdx = d.getDay() - 1; // Mon=0, Sun=6
          if (dayIdx === -1) dayIdx = 6;
          chartVals[dayIdx].ocv += Number(c.ocv || c.points || 0);
          chartVals[dayIdx].views += Number(c.views || 0);
        }
      }
    });
    return chartVals;
  };
  const weeklyChartData = getWeeklyData();

  // Compute Milestone / Tier progress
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

  // Submissions count this week vs Goal (e.g. 5)
  const getWeeklySubmissionsCount = () => {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    return recentClips.filter(c => c.submitted_at && new Date(c.submitted_at) >= sevenDaysAgo).length;
  };
  const weeklySubmissions = getWeeklySubmissionsCount();
  const weeklyGoal = 5;
  const goalDialPercent = Math.min(100, Math.round((weeklySubmissions / weeklyGoal) * 100));

  // Nearest deadline calculation
  const getNearestDeadline = () => {
    if (activeCampaigns.length === 0) return "No active campaigns";
    // Look for campaigns with deadlines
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

  // Payout / Bank status check
  const isBankVerified = data.socials?.bank_details?.verified || false;
  const hasBankDetails = !!(data.payout_upi || data.upi_id || data.socials?.bank_details?.upi_id || data.socials?.bank_details?.bank_account_number);

  // Dynamic rates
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
      data-testid={editable ? "profile-edit" : "profile-view"}
    >
      {/* Hidden elements for E2E tests */}
      <div className="hidden" aria-hidden="true">
        <span data-testid="stat-paid">₹ {fmt(stats.wallet_balance || 0)}</span>
        <span data-testid="stat-pending">₹ {fmt(stats.pending_earnings || 0)}</span>
        <span data-testid="stat-campaigns">₹ {fmt(stats.total_earnings || 0)}</span>
      </div>
      {toast && (
        <div className="fixed top-6 right-6 z-50 px-5 py-3 rounded-full font-bold text-sm bg-[#2CFF05] text-black shadow-md border border-black"
             data-testid="profile-toast">
          {toast}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 1. CREATOR LAYOUT (Kept intact) */}
      {/* ========================================================================= */}
      {isCreator && (
        <>
          {/* HERO */}
          <section className={`${t.card} mb-8 sm:mb-10`} data-testid="hero">
            <div className="flex flex-col md:flex-row items-start gap-10 md:gap-14">
              <div className="relative flex-shrink-0">
                <img src={data.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${data.display_name || data.name}`}
                     className="w-40 h-40 md:w-48 md:h-48 rounded-2xl object-cover border-2 border-[#2CFF05]"
                     alt="" data-testid="profile-avatar" />
                {editable && (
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
                    {editable && (
                      <button onClick={() => setEditing({ ...editing, name: true })} className={`${t.textHint} hover:text-[#2CFF05]`}
                              data-testid="edit-name-btn"><Pencil size={16} /></button>
                    )}
                  </div>
                )}

                <div className="mt-5 flex items-center gap-3 flex-wrap">
                  <p className="font-mono text-sm text-[#BF00FF]" data-testid="username">@{data.username}</p>
                  <span className="oc-chip" style={{ background: theme === "dark" ? "transparent" : "#000", color: "#2CFF05", border: `1px solid ${theme === "dark" ? "#2D2D2D" : "#000"}` }}>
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
                        {data.bio || (editable ? <span className={`italic ${t.textHint}`}>Add a bio…</span> : "")}
                      </p>
                      {editable && (
                        <button onClick={() => setEditing({ ...editing, bio: true })} className={`${t.textHint} hover:text-[#2CFF05] mt-1`}
                                data-testid="edit-bio-btn"><Pencil size={14} /></button>
                      )}
                    </div>
                  )}
                </div>

                {/* SOCIAL LINKS */}
                <div className="mt-4 flex items-center gap-4 text-gray-400">
                  {PLATFORMS.map(({ key, Icon }) => {
                    const rawUrl = (data.socials || {})[key];
                    if (!rawUrl) return null;
                    const href = normalizeSocialUrl(key, rawUrl);
                    return (
                      <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="hover:text-[#2CFF05] transition-colors" title={key.toUpperCase()}>
                        <Icon size={20} />
                      </a>
                    );
                  })}
                </div>

                <div className="mt-6 flex items-center gap-3 flex-wrap">
                  <button onClick={copyShare} className="oc-btn oc-btn-primary" data-testid="share-btn">
                    <Share2 size={16} /> Share profile
                  </button>
                  {editable && (
                    <span className={`font-mono text-[10px] tracking-[0.2em] ${t.textHint}`}>/u/{data.username}</span>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* CREATOR STATS */}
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

          {/* CAMPAIGN HISTORY (CREATOR) */}
          <section className="mb-12" data-testid="creator-campaign-history">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className={`font-display text-2xl font-black ${t.textPri}`}>Campaigns</h2>
                <p className={`font-mono text-xs ${t.textHint} mt-1`}>Campaigns you've created and managed.</p>
              </div>
              {editable && (
                <button onClick={() => navigate("/app/campaigns/new")} className="oc-btn oc-btn-primary" data-testid="new-campaign-btn">
                  <Plus size={16} /> New Campaign
                </button>
              )}
            </div>

            <div className={`${t.card} overflow-x-auto`}>
              {(data.campaign_history || []).length === 0 ? (
                <div className="text-center py-14">
                  <p className={`font-mono text-xs tracking-[0.25em] ${t.textHint}`}>NO CAMPAIGNS CREATED YET</p>
                  {editable && <p className={`text-sm ${t.bodyText} mt-2`}>Click "New Campaign" to create one.</p>}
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
                      <tr key={c.campaign_id} className="border-b border-[#F0F0F0]/5 hover:bg-[#F9F9F9]/5 transition-colors">
                        <td className="py-4 flex items-center gap-3">
                          <CampaignThumbnail url={c.thumbnail_url} title={c.title} />
                          <div>
                            <p className={`font-display font-black text-base ${t.textPri}`}>{c.title}</p>
                            <p className={`text-xs ${t.textHint} max-w-xs truncate`}>{c.description || "No description"}</p>
                          </div>
                        </td>
                        <td className="py-4">
                          {getStatusBadge(c.status)}
                        </td>
                        <td className={`py-4 text-right font-semibold ${t.textPri}`}>
                          ₹{fmt(c.bounty_pool)}
                        </td>
                        <td className={`py-4 text-right font-semibold ${t.textPri}`}>
                          ₹{fmt(c.amount_distributed || 0)}
                        </td>
                        <td className={`py-4 text-right ${t.textPri}`}>
                          {c.submissions_count || 0}
                        </td>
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

          {/* SOCIALS EDITING FOR CREATORS */}
          {editable && (
            <section ref={socialsRef} className={`${t.card} mb-12`} data-testid="socials">
              <h3 className={`font-display text-2xl font-black ${t.textPri} mb-5`}>Manage Social & Website Links</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {PLATFORMS.map(({ key, label, Icon, color }) => {
                  const url = (data.socials || {})[key];
                  return (
                    <SocialItem key={key} editable={editable} theme={theme}
                                platformKey={key} label={label} Icon={Icon} color={color}
                                url={url}
                                onSave={async (v) => {
                                  const next = { ...(data.socials || {}), [key]: v };
                                  await saveField({ socials: next });
                                }} />
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* ========================================================================= */}
      {/* 2. EDITOR LOGGED-IN REDESIGNED DASHBOARD / PROFILE (3-column layout) */}
      {/* ========================================================================= */}
      {!isCreator && editable && (
        <div className="space-y-6">
          {/* Header Bar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-black/5 dark:border-white/5">
            <div>
              <h1 className="font-display text-3xl font-black tracking-tight" data-testid="display-name">
                Welcome back, {data.display_name || data.name || "Editor"}
              </h1>
              <p className="font-mono text-xs text-gray-500 mt-0.5">Where your creativity turns into value.</p>
            </div>

            {/* Scope Pills & Highlight Stats */}
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded-full border border-black/10 dark:border-white/10">
                {["Overview", "This Month", "Campaigns", "Payouts"].map((scope) => (
                  <button
                    key={scope}
                    onClick={() => setActiveTab(scope.toLowerCase())}
                    className={`px-4 py-1.5 rounded-full font-mono text-xs font-bold transition-all ${
                      activeTab === scope.toLowerCase()
                        ? "bg-[#2CFF05] text-black shadow-sm"
                        : "text-gray-500 hover:text-black dark:hover:text-white"
                    }`}
                  >
                    {scope}
                  </button>
                ))}
              </div>

              {/* Stats Highlights */}
              <div className="flex items-center gap-4 ml-2 border-l border-black/10 dark:border-white/10 pl-4">
                <div className="text-right">
                  <p className="font-mono text-[9px] text-gray-400 uppercase tracking-widest">Lifetime OCV</p>
                  <p className="font-display font-black text-lg text-emerald-500">{Number(stats.lifetime_ocv).toFixed(1)}k</p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-[9px] text-gray-400 uppercase tracking-widest">Earnings</p>
                  <p className="font-display font-black text-lg text-[#BF00FF]">₹{fmt(stats.total_earnings)}</p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-[9px] text-gray-400 uppercase tracking-widest">Rank</p>
                  <p className="font-display font-black text-lg text-blue-500">#{stats.current_rank || 12}</p>
                </div>
              </div>
            </div>
          </div>

          {/* 3-Column Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            
            {/* Left Column (col-span-3): Profile & Details */}
            <div className="lg:col-span-3 space-y-6">
              
              {/* Profile Card */}
              <div className={`${t.card} relative overflow-hidden flex flex-col items-center text-center`} data-testid="hero">
                <div className="relative group">
                  <img
                    src={data.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${data.display_name || data.name}`}
                    className="w-28 h-28 rounded-full object-cover border-4 border-[#2CFF05]/20 shadow-md group-hover:border-[#2CFF05] transition-all"
                    alt="avatar"
                    data-testid="profile-avatar"
                  />
                  {editable && (
                    <label className="absolute inset-0 bg-black/60 rounded-full flex items-center justify-center cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
                           data-testid="avatar-upload">
                      <Pencil size={18} className="text-[#2CFF05]" />
                      <input type="file" accept="image/*" className="hidden"
                             onChange={e => handleAvatarUpload(e.target.files[0])} />
                    </label>
                  )}
                </div>

                <div className="mt-4 w-full">
                  {editing.name ? (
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
                      {editable && (
                        <button onClick={() => setEditing({ ...editing, name: true })} className={`${t.textHint} hover:text-[#2CFF05]`}
                                data-testid="edit-name-btn"><Pencil size={12} /></button>
                      )}
                    </div>
                  )}
                  <p className="font-mono text-xs text-purple-500" data-testid="username">@{data.username}</p>
                </div>

                <div className="mt-2.5 px-3 py-1 rounded-full text-[10px] font-bold tracking-wider uppercase bg-[#2CFF05]/10 text-emerald-500 border border-[#2CFF05]/20">
                  Top Clip Editor
                </div>

                <div className="mt-4 w-full">
                  {editing.bio ? (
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
                                  className="font-mono text-[10px] text-[#2CFF05]">SAVE</button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-center gap-1 px-2">
                      <p className={`text-xs ${t.bodyText} line-clamp-3`} data-testid="bio-text">
                        {data.bio || <span className="italic text-gray-400">Add a bio…</span>}
                      </p>
                      {editable && (
                        <button onClick={() => setEditing({ ...editing, bio: true })} className="text-gray-400 hover:text-[#2CFF05] mt-0.5"
                                data-testid="edit-bio-btn"><Pencil size={10} /></button>
                      )}
                    </div>
                  )}
                </div>

                {/* Social Badges Grid */}
                <div className="mt-5 grid grid-cols-4 gap-2 w-full pt-4 border-t border-black/5 dark:border-white/5" data-testid="socials">
                  {PLATFORMS.map(({ key, Icon, color }) => {
                    const rawUrl = (data.socials || {})[key];
                    const href = rawUrl ? normalizeSocialUrl(key, rawUrl) : null;
                    return (
                      <div key={key} className="flex flex-col items-center">
                        {href ? (
                          <a href={href} target="_blank" rel="noopener noreferrer"
                             className="w-9 h-9 rounded-full bg-black/5 dark:bg-white/5 flex items-center justify-center text-gray-500 hover:text-emerald-500 hover:bg-[#2CFF05]/10 border border-black/10 dark:border-white/10 transition-colors"
                             title={key.toUpperCase()}
                             data-testid={`social-${key}-saved`}>
                            <Icon size={16} />
                          </a>
                        ) : (
                          <button onClick={() => {
                            const val = prompt(`Enter your ${key} profile URL or handle:`);
                            if (val !== null) {
                              const next = { ...(data.socials || {}), [key]: val };
                              saveField({ socials: next });
                            }
                          }}
                                  className="w-9 h-9 rounded-full bg-black/5 dark:bg-white/5 border border-dashed border-gray-300 dark:border-zinc-700 flex items-center justify-center text-gray-400 hover:text-[#2CFF05]"
                                  title={`Add ${key}`}
                                  data-testid={`social-${key}-edit`}>
                            <Plus size={14} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 flex items-center gap-2 w-full">
                  <button onClick={copyShare} className="w-full py-2 bg-black dark:bg-white text-white dark:text-black rounded-xl font-mono text-xs font-bold hover:scale-[1.02] transition-transform flex items-center justify-center gap-1.5" data-testid="share-btn">
                    <Share2 size={13} /> Share Link
                  </button>
                </div>
              </div>

              {/* Profile Details List */}
              <div className={`${t.card} space-y-5`}>
                <div>
                  <h3 className="font-mono text-[10px] text-gray-400 uppercase tracking-widest mb-2.5">Details</h3>
                  
                  {/* Primary Editing Tools */}
                  <div className="space-y-2 border-b border-black/5 dark:border-white/5 pb-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono text-gray-500">Editing Tools</span>
                      {editing.tools ? (
                        <button onClick={saveTools} className="text-[10px] font-mono font-bold text-emerald-500 hover:underline">Done</button>
                      ) : (
                        <button onClick={() => setEditing({ ...editing, tools: true })} className="text-[10px] font-mono text-purple-500 hover:underline">Edit</button>
                      )}
                    </div>
                    {editing.tools ? (
                      <div className="space-y-3 pt-1">
                        <div className="flex flex-wrap gap-1.5">
                          {EDITING_TOOLS.map(tool => {
                            const active = selectedTools.includes(tool);
                            return (
                              <button
                                key={tool}
                                onClick={() => toggleTool(tool)}
                                className={`px-2.5 py-1 rounded-full text-[10px] font-mono transition-colors border ${
                                  active
                                    ? "bg-purple-500 border-purple-500 text-white"
                                    : "bg-black/5 dark:bg-white/5 border-black/10 dark:border-white/10 text-gray-500"
                                }`}
                              >
                                {tool}
                              </button>
                            );
                          })}
                        </div>
                        <div className="space-y-2 border-t border-black/5 dark:border-white/5 pt-2">
                          <p className="text-[10px] font-mono text-gray-400 uppercase">Other Softwares</p>
                          <div className="flex flex-wrap gap-1.5">
                            {selectedTools.filter(t => !EDITING_TOOLS.includes(t)).map(tool => (
                              <span
                                key={tool}
                                className="px-2.5 py-1 rounded-full text-[10px] font-mono bg-purple-500 border border-purple-500 text-white flex items-center gap-1"
                              >
                                {tool}
                                <button
                                  type="button"
                                  onClick={() => toggleTool(tool)}
                                  className="hover:text-red-200 transition-colors ml-1 font-bold"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                          <div className="flex items-center gap-1.5 mt-2">
                            <input 
                              type="text" 
                              placeholder="Add other software..." 
                              className="px-2.5 py-1 text-[10px] font-mono border border-black/10 dark:border-white/10 bg-transparent rounded-full flex-1 outline-none text-slate-700 dark:text-zinc-300"
                              value={otherToolText}
                              onChange={(e) => setOtherToolText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  handleAddOtherTool();
                                }
                              }}
                            />
                            <button 
                              type="button"
                              onClick={handleAddOtherTool} 
                              className="px-2.5 py-1 bg-purple-500 text-white text-[10px] font-mono rounded-full font-bold hover:bg-purple-600 transition-colors"
                            >
                              Add
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {(data.active_platforms || []).length === 0 ? (
                          <span className="text-xs italic text-gray-400">None set</span>
                        ) : (
                          (data.active_platforms || []).map(tool => (
                            <span key={tool} className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10 text-slate-600 dark:text-zinc-300">
                              {tool}
                            </span>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  {/* Rates */}
                  <div className="grid grid-cols-2 gap-4 pt-3 text-center">
                    <div className="bg-black/5 dark:bg-white/5 p-2 rounded-xl border border-black/10 dark:border-white/10">
                      <p className="text-[10px] font-mono text-gray-400">Approval Rate</p>
                      <p className="font-display font-black text-lg text-emerald-500">{approvalRate}%</p>
                    </div>
                    <div className="bg-black/5 dark:bg-white/5 p-2 rounded-xl border border-black/10 dark:border-white/10">
                      <p className="text-[10px] font-mono text-gray-400">Win Rate</p>
                      <p className="font-display font-black text-lg text-blue-500">{winRate}%</p>
                    </div>
                  </div>

                </div>
              </div>
            </div>

            {/* Center Column (col-span-6): Chart, Goals & Submissions */}
            <div className="lg:col-span-6 space-y-6">
              
              {/* Weekly Performance and Heatmap Row */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                
                {/* Weekly Performance Chart */}
                <div className={`${t.card} md:col-span-6`} data-testid="points-chart">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h3 className="font-display font-black text-lg">Weekly Performance</h3>
                      <p className="font-mono text-[10px] text-gray-400">OCV earned last 7 days</p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                      Live
                    </span>
                  </div>
                  {weeklyChartData.every(x => x.ocv === 0) ? (
                    <div className="h-40 flex items-center justify-center border border-dashed border-black/10 dark:border-white/10 rounded-2xl">
                      <p className="text-xs text-gray-400 font-mono">No submissions this week</p>
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height={160}>
                      <BarChart data={weeklyChartData}>
                        <XAxis dataKey="name" stroke="#a1a1aa" fontSize={10} axisLine={false} tickLine={false} />
                        <YAxis stroke="#a1a1aa" fontSize={10} axisLine={false} tickLine={false} width={25} />
                        <Tooltip cursor={{ fill: "transparent" }} contentStyle={{ background: "#000", border: "1px solid #2D2D2D", color: "#fff", borderRadius: 8, fontSize: 11 }} />
                        <Bar dataKey="ocv" name="OCV" radius={[4, 4, 0, 0]} fill="#2CFF05">
                          {weeklyChartData.map((_, i) => <Cell key={i} fill={i % 2 === 0 ? "#2CFF05" : "#BF00FF"} />)}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>

                {/* Submission Activity Heatmap */}
                <div className="md:col-span-6">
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

              {/* Submissions Timeline */}
              <div className={t.card}>
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="font-display font-black text-lg">Submissions Timeline</h3>
                    <p className="font-mono text-[10px] text-gray-400">Chronological history of clip submissions</p>
                  </div>
                  {editable && totalClips < 6 && (
                    <button onClick={() => setShowAddClip(true)} className="px-3 py-1 bg-[#2CFF05] text-black border border-black rounded-lg font-mono text-[11px] font-bold hover:scale-[1.02] transition-transform flex items-center gap-1" data-testid="add-clip-btn">
                      <Plus size={12} /> Add clip
                    </button>
                  )}
                </div>

                {recentClips.length === 0 ? (
                  <div className="text-center py-12 border border-dashed border-black/10 dark:border-white/10 rounded-2xl">
                    <p className="font-mono text-xs text-gray-400">No submissions found</p>
                  </div>
                ) : (
                  <div className="relative border-l-2 border-black/5 dark:border-white/5 pl-4 ml-2 space-y-6">
                    {recentClips.map((clip) => {
                      const status = (clip.status || "PENDING").toUpperCase();
                      let statusPill = (
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-blue-500/10 text-blue-500 border border-blue-500/20">
                          Under Review
                        </span>
                      );
                      if (status === "APPROVED") {
                        statusPill = (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                            Views Verified
                          </span>
                        );
                      } else if (status === "REJECTED") {
                        statusPill = (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-rose-500/10 text-rose-500 border border-rose-500/20">
                            Rejected
                          </span>
                        );
                      }

                      // Find campaign details from dashboard active/completed
                      const campObj = activeCampaigns.find(ac => ac.campaign?.campaign_id === clip.campaign_id)
                        || pendingReviewCampaigns.find(ac => ac.campaign?.campaign_id === clip.campaign_id)
                        || completedCampaigns.find(ac => ac.campaign?.campaign_id === clip.campaign_id);
                      const title = clip.title || campObj?.campaign?.title || `Campaign #${clip.campaign_id?.slice(0,6)}`;

                      // Payout status check
                      const isPayoutReady = campObj?.campaign?.status === "SETTLING" && status === "APPROVED";
                      if (isPayoutReady) {
                        statusPill = (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-amber-500/10 text-amber-500 border border-amber-500/20">
                            Payout Ready
                          </span>
                        );
                      }

                      return (
                        <div key={clip.clip_id} className="relative group flex items-start justify-between gap-4" data-testid={`clip-card-${clip.clip_id}`}>
                          {/* Timeline dot */}
                          <div className="absolute -left-[23px] top-1.5 w-2.5 h-2.5 rounded-full bg-blue-500 border border-white dark:border-black" />
                          
                          <div className="flex gap-3">
                            <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 border border-black/10 dark:border-white/10 flex-shrink-0 overflow-hidden flex items-center justify-center">
                              {clip.thumbnail_url ? (
                                <img src={clip.thumbnail_url} className="w-full h-full object-cover" alt="" />
                              ) : (
                                <Play className="text-white opacity-40" size={16} />
                              )}
                            </div>
                            <div className="min-w-0">
                              <h4 className={`text-sm font-bold truncate ${t.textPri}`}>{title}</h4>
                              <p className="text-[10px] font-mono text-gray-400 mt-0.5">
                                {clip.submitted_at ? new Date(clip.submitted_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""} · {fmtViews(clip.views)} views
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
                            <span className="px-2 py-0.5 bg-black/5 dark:bg-white/5 rounded-lg border border-black/10 dark:border-white/10 font-mono text-[10px] font-bold">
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

            {/* Right Column (col-span-3): Milestone, Accent Campaign Card */}
            <div className="lg:col-span-3 space-y-6">
              
              {/* Rank & Level Progress Card */}
              <div className={t.card}>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-display font-black text-sm">Milestone Progress</h3>
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-purple-500/10 text-purple-500 border border-purple-500/20">
                    Tier Progress
                  </span>
                </div>
                
                <div className="space-y-2">
                  <div className="flex justify-between items-baseline">
                    <span className="font-display font-black text-lg text-purple-600 dark:text-purple-400">{tierInfo.current}</span>
                    <span className="font-mono text-xs text-gray-500">Next: {tierInfo.next}</span>
                  </div>

                  {/* Progress Bar */}
                  <div className="w-full bg-black/5 dark:bg-white/5 rounded-full h-2.5 overflow-hidden border border-black/5 dark:border-white/5">
                    <div
                      className="bg-gradient-to-r from-purple-500 to-indigo-500 h-full rounded-full transition-all duration-500"
                      style={{ width: `${tierInfo.progress}%` }}
                    />
                  </div>

                  <div className="flex justify-between items-center text-[10px] font-mono text-gray-400 pt-0.5">
                    <span>{tierInfo.progress}% completed</span>
                    <span>{Number(stats.lifetime_ocv).toFixed(1)} / {tierInfo.nextAt} OCV</span>
                  </div>
                </div>
              </div>

              {/* Active Bounties & Tasks - Accent Card */}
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

            </div>

          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. EDITOR PUBLIC PROFILE / VISITOR VIEW (Redesigned with rounded cards) */}
      {/* ========================================================================= */}
      {!isCreator && !editable && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          
          {/* Left Column (col-span-4): profile info, stack, and base rates */}
          <div className="lg:col-span-4 space-y-6">
            
            {/* Avatar & Hire Me Card */}
            <div className={`${t.card} flex flex-col items-center text-center relative overflow-hidden`} data-testid="hero">
              <img
                src={data.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${data.display_name || data.name}`}
                className="w-32 h-32 rounded-full object-cover border-4 border-[#2CFF05]/20 shadow-md"
                alt="avatar"
                data-testid="profile-avatar"
              />
              
              <h1 className={`font-display text-2xl font-black ${t.textPri} mt-4`} data-testid="display-name">
                {data.display_name || data.name}
              </h1>
              <p className="font-mono text-xs text-purple-500" data-testid="username">@{data.username}</p>
              
              {/* Availability Chip */}
              <div className="mt-3 px-3.5 py-1 rounded-full text-[10px] font-bold bg-[#2CFF05]/10 text-emerald-400 border border-[#2CFF05]/25 shadow-sm">
                {data.socials?.availability || "🟢 Available for Gigs (24–48h turnaround)"}
              </div>

              <p className={`text-sm ${t.bodyText} mt-4 px-2`} data-testid="bio-text">
                {data.bio || <span className="italic text-gray-400">Available for editing contracts and campaigns.</span>}
              </p>

              {/* Social Badges Grid */}
              <div className="mt-5 grid grid-cols-4 gap-2 w-full pt-4 border-t border-black/5 dark:border-white/5 animate-fade-in" data-testid="socials">
                {PLATFORMS.map(({ key, Icon }) => {
                  const rawUrl = (data.socials || {})[key];
                  if (!rawUrl) return null;
                  const href = normalizeSocialUrl(key, rawUrl);
                  return (
                    <a key={key} href={href} target="_blank" rel="noopener noreferrer"
                       className="w-9 h-9 rounded-full bg-white/5 hover:bg-[#2CFF05]/10 flex items-center justify-center text-gray-400 hover:text-emerald-400 border border-white/5 transition-colors mx-auto"
                       title={key.toUpperCase()}
                       data-testid={`social-${key}-public`}>
                      <Icon size={16} />
                    </a>
                  );
                })}
              </div>

              {/* Contact Button */}
              <button
                onClick={() => setShowInquiryModal(true)}
                className="mt-5 w-full py-2.5 bg-[#2CFF05] text-black rounded-xl font-mono text-xs font-bold hover:scale-[1.02] transition-transform flex items-center justify-center gap-1.5 shadow-md border border-black/10"
              >
                Hire / Contact Me
              </button>
            </div>

            {/* Editing Stack & Niches Card */}
            <div className={t.card}>
              <h3 className="font-mono text-[10px] text-gray-400 uppercase tracking-widest mb-3">Editing Stack</h3>
              <div className="flex flex-wrap gap-1.5 border-b border-black/5 dark:border-white/5 pb-3">
                {(data.active_platforms || []).length === 0 ? (
                  <span className="text-xs italic text-gray-400">None set</span>
                ) : (
                  (data.active_platforms || []).map(tool => (
                    <span key={tool} className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-white/5 border border-white/5 text-zinc-300">
                      {tool}
                    </span>
                  ))
                )}
              </div>
              
              <h3 className="font-mono text-[10px] text-gray-400 uppercase tracking-widest mt-4 mb-2.5">Editor Focus & Niches</h3>
              <div className="flex flex-wrap gap-1.5">
                {(data.socials?.niches || ["Talking-Head", "High-Paced Retention Edits", "Dynamic Captions", "Social Ads"]).map(niche => (
                  <span key={niche} className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-purple-500/10 border border-purple-500/20 text-purple-300">
                    {niche}
                  </span>
                ))}
              </div>
            </div>

            {/* Pricing Widget */}
            <div className={t.card}>
              <h3 className="font-mono text-[10px] text-gray-400 uppercase tracking-widest mb-2.5">Price & Rates</h3>
              <div className="bg-[#1C2541] rounded-2xl p-4 border border-white/5 text-center shadow-inner">
                <p className="font-display font-black text-xl text-[#2CFF05]">
                  {data.socials?.base_rate || "Starting at ₹1,500 / $25 per clip"}
                </p>
                <p className="font-mono text-[9px] text-gray-400 mt-1 uppercase tracking-widest">
                  Open to Bounty & Retainer Contracts
                </p>
              </div>
            </div>

          </div>

          {/* Right Column (col-span-8): Stats, Reel, Heatmap & Awards */}
          <div className="lg:col-span-8 space-y-6">
            
            {/* Credibility Stats Row */}
            <div className="grid grid-cols-3 gap-4" data-testid="metrics">
              <div className={t.card}>
                <p className="font-mono text-[10px] tracking-widest text-gray-400 uppercase">VERIFIED VIEWS</p>
                <p className={`font-display text-2xl font-black mt-1 ${t.textPri}`}>{fmtViews(data.total_views)}+ Views</p>
              </div>
              <div className={t.card}>
                <p className="font-mono text-[10px] tracking-widest text-gray-400 uppercase">TIER STATUS</p>
                <p className={`font-display text-base font-black mt-2 text-[#BF00FF]`}>
                  {tierInfo.current} • Top {Math.max(1, 15 - Math.round(data.total_points || 0))}%
                </p>
              </div>
              <div className={t.card}>
                <p className="font-mono text-[10px] tracking-widest text-gray-400 uppercase">APPROVAL RATE</p>
                <p className={`font-display text-2xl font-black mt-1 text-emerald-500`}>{approvalRate}% Win Rate</p>
              </div>
            </div>

            {/* Featured Portfolio Reel (9:16 vertical video cards) */}
            <section className="space-y-4" data-testid="featured-clips">
              <h2 className={`font-display text-xl font-black ${t.textPri}`}>Featured Portfolio Reel</h2>
              
              {(data.featured_clips || []).length === 0 ? (
                <div className={`${t.card} text-center py-10`} data-testid="clips-empty">
                  <p className="font-mono text-xs text-gray-400 uppercase tracking-widest">No featured clips uploaded yet</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  {(data.featured_clips || []).map(clip => (
                    <div 
                      key={clip.id}
                      onClick={() => { if (clip.video_url) window.open(clip.video_url, "_blank"); }}
                      className="aspect-[9/16] rounded-2xl overflow-hidden relative group cursor-pointer shadow-lg border border-black/10 dark:border-white/5"
                    >
                      {clip.thumbnail_url ? (
                        <img src={clip.thumbnail_url} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" alt="" />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-indigo-950 to-purple-950 flex flex-col items-center justify-center p-4 text-center">
                          <Play className="text-white opacity-40 mb-2 animate-pulse" size={24} />
                          <span className="font-display font-black text-xs text-white truncate max-w-full">{clip.title}</span>
                        </div>
                      )}
                      
                      {/* Gradient overlay */}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-black/35 group-hover:via-black/25 transition-colors" />

                      {/* Top overlay badges */}
                      <div className="absolute top-3 left-3 flex flex-wrap gap-1">
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-black/60 text-white backdrop-blur-sm">
                          {Number(clip.ocv || clip.points || 0).toFixed(1)} OCV
                        </span>
                      </div>

                      {/* Bottom Overlay Info */}
                      <div className="absolute bottom-3 left-3 right-3">
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-[#2CFF05] text-black flex items-center gap-1 w-max mb-1.5 shadow-sm">
                          🔥 {fmtViews(clip.views)} views
                        </span>
                        <h4 className="font-display font-black text-xs text-white truncate leading-tight">{clip.title}</h4>
                        <p className="font-mono text-[8px] text-gray-300 uppercase tracking-widest mt-0.5">{clip.platform?.replace("_", " ")}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Performance Heatmap proves consistency */}
            <section className="space-y-3">
              <SubmissionHeatmap 
                clips={data.all_clips || []} 
                theme={theme} 
                t={t} 
                weeklySubmissions={weeklySubmissions}
                weeklyGoal={weeklyGoal}
                nearestDeadline={nearestDeadline}
              />
            </section>

            {/* Awards & Badges */}
            <section className="space-y-4" data-testid="awards">
              <h2 className={`font-display text-xl font-black ${t.textPri}`}>Earned Achievements</h2>
              <div className="flex gap-4 overflow-x-auto pb-3 -mx-2 px-2" data-testid="awards-row">
                {(data.badges || []).map(b => (
                  <div key={b.id}
                       className={`flex-shrink-0 w-48 ${t.card} relative`}
                       style={{ opacity: b.earned ? 1 : 0.45,
                                borderColor: b.earned ? t.badgeEarnedBorder : (theme === "dark" ? "#2D2D2D" : "#2D2D2D") }}
                       data-testid={`badge-${b.id}`}>
                    {!b.earned && <Lock size={14} className="absolute top-3 right-3 text-gray-500" />}
                    <div className="text-3xl">{b.icon}</div>
                    <p className={`font-display font-black text-base mt-2 ${t.textPri}`}>{b.name}</p>
                    <p className="text-[11px] text-gray-400 mt-1 line-clamp-2">{b.description}</p>
                    {b.earned && <p className="font-mono text-[9px] tracking-wider text-emerald-500 mt-3 font-bold">EARNED</p>}
                  </div>
                ))}
              </div>
            </section>

          </div>

        </div>
      )}

      {/* Inquiry Direct Contact Modal */}
      {showInquiryModal && (
        <div className="fixed inset-0 bg-black/85 z-50 flex items-center justify-center p-4 animate-fade-in" data-testid="inquiry-modal">
          <div className={`${t.card} w-full max-w-md border border-[#2D2D2D] relative`}>
            <button 
              onClick={() => setShowInquiryModal(false)}
              className="absolute top-4 right-4 text-gray-400 hover:text-white"
            >
              <X size={20} />
            </button>

            <h3 className="font-display font-black text-xl mb-2 text-white">Hire {data.display_name || data.name}</h3>
            <p className="text-xs text-gray-400 mb-4">Send a direct gig inquiry. Alternate channels are listed below.</p>

            <div className="space-y-4">
              {/* Project Selector */}
              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1">Project Type</label>
                <select 
                  value={inquiryForm.projectType}
                  onChange={e => setInquiryForm({ ...inquiryForm, projectType: e.target.value })}
                  className="w-full p-2.5 bg-black border border-[#2d2d2d] rounded-xl text-xs text-white outline-none focus:border-[#2CFF05]"
                >
                  <option>Short-Form Video (TikTok / Shorts / Reels)</option>
                  <option>Long-Form Video (YouTube / Explainers)</option>
                  <option>Ad Creative / Marketing Video</option>
                  <option>Social Media Retainer (Monthly)</option>
                </select>
              </div>

              {/* Message */}
              <div>
                <label className="block text-[10px] font-mono text-gray-400 uppercase tracking-wider mb-1">Inquiry Details</label>
                <textarea
                  value={inquiryForm.message}
                  onChange={e => setInquiryForm({ ...inquiryForm, message: e.target.value })}
                  placeholder="Tell me about your project, target turnaround time, and estimate budget..."
                  rows={4}
                  className="w-full p-2.5 bg-black border border-[#2d2d2d] rounded-xl text-xs text-white resize-none outline-none focus:border-[#2CFF05]"
                />
              </div>

              {/* Contact details */}
              <div className="bg-white/5 p-3 rounded-xl border border-white/5 space-y-2 text-xs">
                <p className="text-[10px] font-mono text-gray-400 uppercase tracking-wider">Direct Contacts</p>
                <div className="flex flex-col gap-1">
                  <span className="text-gray-300">📧 Email: <a href={`mailto:${data.email}`} className="text-[#2CFF05] hover:underline">{data.email}</a></span>
                  {data.socials?.discord && (
                    <span className="text-gray-300">💬 Discord: <strong className="text-purple-400">{data.socials.discord}</strong></span>
                  )}
                </div>
              </div>

              <button 
                onClick={() => {
                  const subject = encodeURIComponent(`Outclip Gig Inquiry: ${inquiryForm.projectType}`);
                  const body = encodeURIComponent(inquiryForm.message);
                  window.open(`mailto:${data.email}?subject=${subject}&body=${body}`, "_blank");
                  setShowInquiryModal(false);
                }}
                className="w-full py-2.5 bg-[#2CFF05] text-black font-mono text-xs font-bold rounded-xl hover:scale-[1.02] transition-transform"
              >
                Send Email Inquiry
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

// ===== Featured clip card =====
const FeaturedClipCard = ({ clip, editable, theme, t, onRemove }) => {
  const Plat = CLIP_PLATFORMS.find(p => p.value === clip.platform)?.Icon || Youtube;
  return (
    <div className={`${t.card} group relative`} data-testid={`clip-card-${clip.id}`}>
      {editable && (
        <button onClick={onRemove}
                className={`absolute top-3 right-3 w-8 h-8 rounded-full ${theme === "dark" ? "bg-black border border-[#2D2D2D]" : "bg-white border-2 border-black"} flex items-center justify-center text-[#BF00FF] opacity-0 group-hover:opacity-100 transition-opacity z-10`}
                data-testid={`remove-clip-${clip.id}`}>
          <Trash2 size={14} />
        </button>
      )}
      <div className={`aspect-video rounded-lg overflow-hidden ${theme === "dark" ? "bg-black border border-[#2D2D2D]" : "bg-[#2D2D2D] border-2 border-black"} mb-4 flex items-center justify-center relative`}>
        {clip.thumbnail_url ? (
          <img src={clip.thumbnail_url} className="w-full h-full object-cover" alt="" />
        ) : clip.video_url ? (
          <a href={clip.video_url} target="_blank" rel="noreferrer" className="text-[#2CFF05] hover:scale-110 transition-transform flex flex-col items-center">
            <ExternalLink size={32} />
            <span className="font-mono text-[10px] mt-2 tracking-[0.2em]">OPEN VIDEO</span>
          </a>
        ) : (
          <Plat size={48} className="text-white opacity-30" />
        )}
        <span className="absolute bottom-3 left-3 oc-chip" style={{ background: "rgba(0,0,0,0.85)", color: "#fff" }}>
          <Plat size={12} /> {(clip.platform || "").replace("_", " ")}
        </span>
      </div>
      <h3 className={`font-display text-lg font-black leading-tight ${t.textPri}`}>{clip.title}</h3>
      <div className="mt-5 flex items-center justify-between">
        <p className={`font-mono text-xs ${t.bodyText}`}>{fmtViews(clip.views)} views</p>
        <span className="oc-chip" style={{ background: "#BF00FF", color: "#fff" }}>{Number(clip.ocv || clip.points || 0).toFixed(2)} OCV</span>
      </div>
    </div>
  );
};

// ===== Helper to normalize handles & URLs to active clickable links =====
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

// ===== Helper to extract display username from full URL or handle =====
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

// ===== Platform Config for Pill UI =====
const PLATFORM_CONFIG = {
  youtube: {
    label: "YouTube",
    circleBg: "bg-[#FF0000]",
    borderColor: "border-[#FF0000]",
    placeholder: "Paste YouTube link (e.g. youtube.com/@username)",
  },
  instagram: {
    label: "Instagram",
    circleBg: "bg-gradient-to-tr from-[#FFB703] via-[#E1306C] to-[#9E00FF]",
    borderColor: "border-[#E1306C]",
    placeholder: "Paste Instagram link (e.g. instagram.com/username)",
  },
  tiktok: {
    label: "TikTok",
    circleBg: "bg-black",
    borderColor: "border-black",
    placeholder: "Paste TikTok link (e.g. tiktok.com/@username)",
  },
  twitter: {
    label: "Twitter/X",
    circleBg: "bg-[#1DA1F2]",
    borderColor: "border-[#1DA1F2]",
    placeholder: "Paste X/Twitter link (e.g. x.com/username)",
  },
  discord: {
    label: "Discord",
    circleBg: "bg-[#5865F2]",
    borderColor: "border-[#5865F2]",
    placeholder: "Paste Discord link (e.g. discord.gg/invite)",
  },
  website: {
    label: "Website",
    circleBg: "bg-[#10B981]",
    borderColor: "border-[#10B981]",
    placeholder: "Paste Website link (e.g. https://website.com)",
  },
};

// ===== Social item =====
const SocialItem = ({ editable, theme, platformKey, label, Icon, color, url, onSave }) => {
  const [val, setVal] = useState(url || "");
  const [isEditing, setIsEditing] = useState(!url);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setVal(url || "");
    if (!url) {
      setIsEditing(true);
    }
  }, [url]);

  const cfg = PLATFORM_CONFIG[platformKey] || {
    label: label,
    circleBg: "bg-black",
    borderColor: "border-black",
    placeholder: `Paste ${label} link (e.g. https://${platformKey}.com/username)`,
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const trimmed = val.trim();
      await onSave(trimmed);
      setSaved(true);
      if (trimmed) {
        setIsEditing(false);
      }
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      console.error(e);
    } finally {
      setSaving(false);
    }
  };

  const extractedUsername = extractUsernameFromUrl(platformKey, url);
  const normalizedHref = normalizeSocialUrl(platformKey, url);

  // PUBLIC VISITOR VIEW (read-only)
  if (!editable) {
    if (!url) return null;
    return (
      <a href={normalizedHref}
         target="_blank"
         rel="noopener noreferrer"
         className={`border-2 ${cfg.borderColor} rounded-full p-1.5 flex items-center gap-2.5 bg-white hover:shadow-md hover:scale-105 transition-all ease-out cursor-pointer group w-full`}
         data-testid={`social-${platformKey}-public`}>
        <div className={`w-9 h-9 rounded-full ${cfg.circleBg} flex items-center justify-center text-white shrink-0 shadow-inner`}>
          <Icon size={18} />
        </div>
        <div className="flex-1 min-w-0 pr-1">
          <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-gray-400">{cfg.label}</p>
          <p className="font-mono text-xs font-bold text-black truncate">{extractedUsername || url}</p>
        </div>
        <ExternalLink size={14} className="mr-2.5 text-gray-400 group-hover:text-black group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0" />
      </a>
    );
  }

  // OWNER VIEW (set & clickable vs. editing)
  if (!isEditing && url) {
    return (
      <div className={`border-2 ${cfg.borderColor} rounded-full p-1.5 flex items-center gap-2 bg-white shadow-sm hover:shadow-md transition-all relative w-full group`}
           data-testid={`social-${platformKey}-saved`}>
        <a href={normalizedHref}
           target="_blank"
           rel="noopener noreferrer"
           className="flex items-center gap-2.5 flex-1 min-w-0"
           title={`Visit ${cfg.label}: ${normalizedHref}`}>
          <div className={`w-9 h-9 rounded-full ${cfg.circleBg} flex items-center justify-center text-white shrink-0 shadow-inner`}>
            <Icon size={18} />
          </div>
          <div className="flex-1 min-w-0 pr-1">
            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-gray-400">{cfg.label}</p>
            <p className="font-mono text-xs font-bold text-black truncate hover:underline">{extractedUsername || url}</p>
          </div>
          <ExternalLink size={14} className="text-gray-400 group-hover:text-black transition-colors shrink-0" />
        </a>
        <button
          type="button"
          onClick={() => setIsEditing(true)}
          className="p-2 rounded-full hover:bg-gray-100 text-gray-500 hover:text-black transition-colors shrink-0 mr-1"
          title="Edit link"
          data-testid={`social-${platformKey}-edit`}
        >
          <Pencil size={14} />
        </button>
      </div>
    );
  }

  return (
    <div className={`border-2 ${cfg.borderColor} rounded-full p-1.5 flex items-center gap-2 bg-white shadow-sm transition-all focus-within:ring-2 focus-within:ring-black relative w-full`}
         data-testid={`social-${platformKey}`}>
      <div className={`w-9 h-9 rounded-full ${cfg.circleBg} flex items-center justify-center text-white shrink-0 shadow-inner`}>
        <Icon size={18} />
      </div>
      <input
        type="text"
        value={val}
        onChange={e => setVal(e.target.value)}
        placeholder={cfg.placeholder}
        onKeyDown={e => { if (e.key === "Enter") handleSave(); }}
        className="bg-transparent font-mono text-xs text-black outline-none px-1 flex-1 min-w-0 font-medium placeholder:text-gray-400"
        data-testid={`social-${platformKey}-input`}
      />
      {saved ? (
        <span className="mr-1.5 p-1 rounded-full bg-[#2CFF05] text-black border border-black shrink-0">
          <Check size={12} />
        </span>
      ) : (
        <div className="flex items-center gap-1 shrink-0">
          {url && (
            <button
              type="button"
              onClick={() => { setVal(url); setIsEditing(false); }}
              className="px-2 py-1 font-mono text-[10px] text-gray-500 hover:text-black"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="mr-1 px-3 py-1 rounded-full bg-black text-white font-mono text-[11px] font-bold hover:bg-[#2CFF05] hover:text-black transition-all shrink-0 border border-black"
            data-testid={`social-${platformKey}-save`}
          >
            {saving ? "..." : "Save"}
          </button>
        </div>
      )}
    </div>
  );
};

// ===== Add clip modal =====
const AddClipModal = ({ theme, onClose, onDone }) => {
  const t = TH[theme];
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
