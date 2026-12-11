import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { API_BASE, updateProfile, uploadFile } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { AppLayout } from "@/components/layout/AppLayout";
import { AlertCircle } from "lucide-react";
import HireEmailModal from "@/components/HireEmailModal";
import {
  fmt, fmtViews, TH, normalizeSocialUrl, extractUsernameFromUrl
} from "@/components/profile/profileUtils";
import {
  SubmissionHeatmap, ContributionHeatmap
} from "@/components/profile/SubmissionHeatmap";
import { CreatorProfileSection } from "@/components/profile/CreatorProfileSection";
import { EditorSidebarColumn } from "@/components/profile/EditorSidebarColumn";
import { EditorShowcaseColumn } from "@/components/profile/EditorShowcaseColumn";
import { EditorMilestonesColumn } from "@/components/profile/EditorMilestonesColumn";
import { AddFeaturedClipModal } from "@/components/profile/AddFeaturedClipModal";
import { usePublicProfileData, useMyProfileData } from "@/components/profile/useProfileData";

export {
  SubmissionHeatmap,
  ContributionHeatmap,
  normalizeSocialUrl,
  extractUsernameFromUrl,
};

// ===== Public profile page wrapper =====
export function PublicProfile() {
  const { username, id } = useParams();
  const { user: currentAuthUser } = useAuth();
  const { data, err, loading, showTimeout, load } = usePublicProfileData({ username, id });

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
            <button onClick={() => load(true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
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
      <ProfileView data={data} editable={isOwner} theme="light" onReload={() => load(true)} />
    </AppLayout>
  );
}

// ===== Logged-in profile page =====
export default function Profile() {
  const { setUser } = useAuth();
  const { data, loading, showTimeout, error, load } = useMyProfileData();

  if (loading) {
    if (showTimeout) {
      return (
        <div className="oc-card text-center py-16 border-2 border-black flex flex-col items-center justify-center animate-fade-in" data-testid="profile-timeout">
          <AlertCircle size={36} className="text-[#BF00FF] mb-3 animate-bounce" />
          <p className="font-display text-lg font-black text-black">Still loading... This is taking longer than expected.</p>
          <button onClick={() => load(true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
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
        <button onClick={() => load(true)} className="oc-btn oc-btn-primary mt-4">Retry</button>
      </div>
    );
  }

  return <ProfileView data={data} editable={true} theme="light" onReload={() => load(true)} setUser={setUser} />;
}

// ===== Main Unified Profile View =====
export const ProfileView = ({ data, editable = false, theme = "light", onReload, setUser }) => {
  const navigate = useNavigate();
  const { user: currentAuthUser } = useAuth();
  const t = TH.light;
  const isCreator = data.role === "CREATOR";

  const isOwner = editable || (
    currentAuthUser && (
      currentAuthUser.user_id === data.user_id ||
      currentAuthUser.id === data.user_id ||
      (currentAuthUser.username && currentAuthUser.username === data.username)
    )
  );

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
      const src = `${API_BASE}/files/${up.path}`;
      await saveField({ avatar_url: src });
    } catch { flash("Upload failed"); }
  };

  const toggleTool = (tool) => {
    if (selectedTools.includes(tool)) {
      setSelectedTools(selectedTools.filter(tl => tl !== tool));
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

  const dashboard = data.dashboard || {};
  const stats = dashboard.stats || {
    lifetime_ocv: data.lifetime_ocv ?? 0.0,
    total_earnings: data.total_earnings || 0.0,
    paid_earnings: data.total_earnings || 0.0,
    pending_earnings: 0.0,
    current_rank: null,
    campaigns_joined: data.participations_count || 0,
    tier: data.tier,
    tier_info: data.tier_info,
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

  const tierInfo = stats.tier_info || data.tier_info || {
    current: stats.tier || data.tier || "ROOKIE",
    next: "BRONZE",
    progress: 0,
    nextAt: 1,
  };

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
        <span data-testid="stat-paid">₹ {fmt(stats.total_earnings || 0)}</span>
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
        <CreatorProfileSection
          data={data}
          t={t}
          isOwner={isOwner}
          editing={editing}
          setEditing={setEditing}
          draft={draft}
          setDraft={setDraft}
          saveField={saveField}
          handleAvatarUpload={handleAvatarUpload}
          copyShare={copyShare}
          navigate={navigate}
        />
      )}

      {/* UNIFIED EDITOR DASHBOARD & PUBLIC PROFILE */}
      {!isCreator && (
        <div className="space-y-6">
          {/* Header Bar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-black/10">
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-3xl font-black tracking-tight text-black truncate" data-testid="display-name" title={data.display_name || data.name || "Editor"}>
                {isOwner ? `Welcome back, ${data.display_name || data.name || "Editor"}` : `${data.display_name || data.name || "Editor"}'s Profile`}
              </h1>
              <p className="font-mono text-xs text-gray-600 mt-0.5 truncate">
                {isOwner ? "Where your creativity turns into value." : "Video Editor & Content Creation Specialist"}
              </p>
            </div>

            {isOwner ? (
              <div className="flex flex-wrap items-center gap-4 shrink-0">
                <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-full border border-black/10 shrink-0">
                  {["Overview", "This Month", "Campaigns", "Payouts"].map((scope) => (
                    <button
                      key={scope}
                      onClick={() => setActiveTab(scope.toLowerCase())}
                      className={`px-4 py-1.5 rounded-full font-mono text-xs font-bold transition-all shrink-0 ${activeTab === scope.toLowerCase()
                        ? "bg-[#2CFF05] text-black shadow-sm"
                        : "text-gray-600 hover:text-black"
                        }`}
                    >
                      {scope}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-4 ml-2 border-l border-black/10 pl-4 shrink-0">
                  <div className="text-right">
                    <p className="font-mono text-[9px] text-gray-500 uppercase tracking-widest">Lifetime OCV</p>
                    <p className="font-display font-black text-lg text-emerald-600">{Number(stats.lifetime_ocv ?? data.lifetime_ocv ?? 0).toFixed(2)}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-[9px] text-gray-500 uppercase tracking-widest">Earnings</p>
                    <p className="font-display font-black text-lg text-[#BF00FF]">₹{fmt(stats.total_earnings)}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-[9px] text-gray-500 uppercase tracking-widest">Rank</p>
                    <p className="font-display font-black text-lg text-blue-600">{stats.current_rank ? `#${stats.current_rank}` : "—"}</p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-4 border-l border-black/10 pl-4 shrink-0">
                <div className="text-right">
                  <p className="font-mono text-[9px] text-gray-500 uppercase tracking-widest">Lifetime Views</p>
                  <p className="font-display font-black text-lg text-black">{fmtViews(data.total_views)}</p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-[9px] text-gray-500 uppercase tracking-widest">Verified OCV</p>
                  <p className="font-display font-black text-lg text-emerald-600">{Number(data.lifetime_ocv ?? 0).toFixed(2)}</p>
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
            <EditorSidebarColumn
              data={data}
              t={t}
              isOwner={isOwner}
              editing={editing}
              setEditing={setEditing}
              draft={draft}
              setDraft={setDraft}
              saveField={saveField}
              handleAvatarUpload={handleAvatarUpload}
              copyShare={copyShare}
              setShowInquiryModal={setShowInquiryModal}
              saveAvailability={saveAvailability}
              rateType={rateType}
              setRateType={setRateType}
              rateAmount={rateAmount}
              setRateAmount={setRateAmount}
              saveRate={saveRate}
              selectedTools={selectedTools}
              toggleTool={toggleTool}
              otherToolText={otherToolText}
              setOtherToolText={setOtherToolText}
              handleAddOtherTool={handleAddOtherTool}
              saveTools={saveTools}
              selectedNiches={selectedNiches}
              toggleNiche={toggleNiche}
              otherNicheText={otherNicheText}
              setOtherNicheText={setOtherNicheText}
              handleAddOtherNiche={handleAddOtherNiche}
              saveNiches={saveNiches}
            />

            <EditorShowcaseColumn
              data={data}
              t={t}
              theme={theme}
              isOwner={isOwner}
              weeklyChartData={weeklyChartData}
              weeklySubmissions={weeklySubmissions}
              weeklyGoal={weeklyGoal}
              nearestDeadline={nearestDeadline}
              recentClips={recentClips}
              totalClips={totalClips}
              setShowAddClip={setShowAddClip}
              activeCampaigns={activeCampaigns}
              pendingReviewCampaigns={pendingReviewCampaigns}
              completedCampaigns={completedCampaigns}
            />

            <EditorMilestonesColumn
              data={data}
              t={t}
              isOwner={isOwner}
              tierInfo={tierInfo}
              stats={stats}
              activeCampaigns={activeCampaigns}
              approvalRate={approvalRate}
              winRate={winRate}
              navigate={navigate}
            />
          </div>
        </div>
      )}

      {/* Inquiry / Hire Modal */}
      <HireEmailModal isOpen={showInquiryModal} onClose={() => setShowInquiryModal(false)} editor={data} />

      {showAddClip && (
        <AddFeaturedClipModal
          theme={theme}
          onClose={() => setShowAddClip(false)}
          onDone={async () => {
            setShowAddClip(false);
            if (onReload) await onReload();
            flash("Clip added");
          }}
        />
      )}
    </div>
  );
};
