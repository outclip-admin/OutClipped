import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, ChevronRight, ExternalLink, Trash2, Youtube } from "lucide-react";
import { deleteClip, getDashboard, listClips } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";

const InstagramZipIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M12.5773 4.26391V4.26438C12.5773 4.72838 12.201 5.10416 11.7375 5.10416C11.2739 5.10416 10.8977 4.72792 10.8977 4.26438C10.8977 3.80037 11.2739 3.42459 11.7375 3.42459C12.201 3.42506 12.5768 3.80037 12.5773 4.26391ZM8.00023 10.3338C6.71138 10.3338 5.66667 9.28909 5.66667 8.00023C5.66667 6.71138 6.71138 5.66667 8.00023 5.66667C9.28909 5.66667 10.3338 6.71138 10.3338 8.00023C10.3338 9.28862 9.28955 10.3333 8.00117 10.3333H8.0007L8.00023 10.3338ZM8.00023 4.40582C6.0149 4.40582 4.40582 6.01537 4.40582 8.00023C4.40582 9.9851 6.01537 11.5946 8.00023 11.5946C9.98556 11.5946 11.5946 9.9851 11.5946 8.00023C11.5946 6.0149 9.98556 4.40535 8.00023 4.40535L8.00023 4.40582ZM8.00023 1C6.09846 1 5.86132 1.00887 5.11443 1.04201C4.50058 1.05508 3.91848 1.17365 3.37978 1.37951L3.41526 1.36784C2.92978 1.55317 2.51619 1.82812 2.17542 2.17449L2.17495 2.17495C1.82718 2.51572 1.5527 2.92978 1.37531 3.39192L1.36738 3.41526C1.17319 3.91848 1.05462 4.50105 1.04201 5.10883V5.11443C1.007 5.86132 1 6.09846 1 8.00023C1 9.902 1.00887 10.1391 1.04201 10.886C1.05508 11.4999 1.17365 12.082 1.37951 12.6207L1.36784 12.5852C1.73942 13.5286 2.47184 14.261 3.39098 14.6242L3.41526 14.6326C3.91848 14.8263 4.50105 14.9449 5.10883 14.958H5.11443C5.86132 14.993 6.09846 15 8.00023 15C9.902 15 10.1391 14.9911 10.886 14.958C11.4999 14.9444 12.082 14.8263 12.6207 14.6205L12.5852 14.6326C13.5286 14.261 14.261 13.5286 14.6242 12.6095L14.6326 12.5852C14.8268 12.082 14.9449 11.4994 14.958 10.8916V10.886C14.993 10.1391 15 9.902 15 8.00023C15 6.09846 14.9911 5.86132 14.958 5.11443C14.9444 4.50058 14.8263 3.91848 14.6205 3.37978L14.6326 3.41526C14.4468 2.92978 14.1724 2.51619 13.8255 2.17542L13.825 2.17495C13.4843 1.82718 13.0702 1.5527 12.6081 1.37531L12.5847 1.36738C12.0815 1.17319 11.499 1.05462 10.8912 1.04201H10.8856C10.1387 1.007 9.90154 1 7.99977 1H8.00023Z" />
  </svg>
);

const TikTokZipIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M12.5529 3.9941C12.4584 3.94526 12.3664 3.89173 12.2773 3.83369C12.0181 3.66233 11.7804 3.46042 11.5694 3.23231C11.0415 2.62829 10.8444 2.01553 10.7717 1.58651H10.7747C10.714 1.23041 10.7391 1 10.7429 1H8.3385V10.2973C8.3385 10.4221 8.3385 10.5455 8.33325 10.6674C8.33325 10.6826 8.33179 10.6966 8.33091 10.7129C8.33091 10.7196 8.33091 10.7266 8.32946 10.7336C8.32946 10.7353 8.32946 10.7371 8.32946 10.7388C8.30411 11.0724 8.19718 11.3947 8.01806 11.6772C7.83895 11.9598 7.59314 12.194 7.30226 12.3593C6.9991 12.5317 6.65622 12.6222 6.30743 12.6218C5.1872 12.6218 4.27928 11.7083 4.27928 10.5802C4.27928 9.45208 5.1872 8.53862 6.30743 8.53862C6.51949 8.53843 6.73024 8.5718 6.93186 8.63749L6.93478 6.18937C6.3227 6.1103 5.70089 6.15895 5.10856 6.33223C4.51623 6.50551 3.96624 6.79967 3.49328 7.19615C3.07886 7.55622 2.73046 7.98586 2.46375 8.46571C2.36225 8.6407 1.97931 9.34387 1.93294 10.4851C1.90378 11.1329 2.09831 11.804 2.19105 12.0813V12.0872C2.24938 12.2505 2.47541 12.8078 2.84377 13.2777C3.1408 13.6546 3.49173 13.9857 3.88526 14.2603V14.2544L3.89109 14.2603C5.05508 15.0512 6.34564 14.9993 6.34564 14.9993C6.56904 14.9903 7.31742 14.9993 8.1673 14.5965C9.10992 14.15 9.64656 13.4848 9.64656 13.4848C9.98939 13.0873 10.262 12.6343 10.4527 12.1452C10.6703 11.5733 10.7429 10.8873 10.7429 10.6131V5.68072C10.772 5.69822 11.1605 5.95517 11.1605 5.95517C11.1605 5.95517 11.7202 6.3139 12.5934 6.54751C13.2199 6.71376 14.0639 6.74875 14.0639 6.74875V4.36187C13.7682 4.39396 13.1677 4.30063 12.5529 3.9941Z" />
  </svg>
);

const YouTubeZipIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M8 3C8 3 12.3784 3.00015 13.4697 3.29883C14.0723 3.46349 14.5457 3.94666 14.707 4.56152C14.9986 5.67505 15 8 15 8C15 8 14.9998 10.32488 14.707 11.43848C14.5457 12.05334 14.0723 12.53653 13.4697 12.70117C12.3784 12.99987 8 13 8 13C8 13 3.62162 12.99986 2.53027 12.70117C1.92768 12.53653 1.45433 12.05334 1.29297 11.43848C1.00024 10.32488 1 8 1 8C1 8 1.00024 5.67511 1.29297 4.56152C1.45433 3.94666 1.92769 3.4635 2.53027 3.29883C3.62162 3.00015 8 3 8 3ZM6.59863 10.14258L10.23535 8L6.59863 5.85742V10.14258Z" />
  </svg>
);

const XZipIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M9.32633 6.92873L14.5347 1H13.3009L8.77659 6.14678L5.16573 1H1L6.46151 8.78358L1 15H2.23377L7.00846 9.56366L10.8226 15H14.9883M2.67907 1.91111H4.57449L13.2999 14.1337H11.4041" />
  </svg>
);

const SearchZipIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <g transform="translate(1.25 1.25)" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6.45003 12.15C9.59806 12.15 12.15 9.59805 12.15 6.45002C12.15 3.30199 9.59806 0.75 6.45003 0.75C3.30199 0.75 0.75 3.30199 0.75 6.45002C0.75 9.59805 3.30199 12.15 6.45003 12.15Z" />
      <path d="M12.7504 12.7504L10.6504 10.6504" />
    </g>
  </svg>
);

const MegaphoneEmptyIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" clipRule="evenodd" d="M11.7627 2.18071C12.3462 1.70082 13.0451 1.53468 13.7224 1.69106C14.3996 1.84744 14.9626 2.29606 15.2549 2.93132L20.2697 13.6793C20.5619 14.3048 20.5512 15.0242 20.2277 15.6497C19.9041 16.2644 19.3412 16.7023 18.6531 16.8274L11.2694 17.4231L12.3472 19.737C12.5143 20.0918 12.5349 20.4876 12.399 20.8522C12.2632 21.2167 11.9924 21.509 11.6376 21.6761L10.2195 22.3329C10.0211 22.4267 9.8129 22.4687 9.60474 22.4687V22.5C9.43762 22.5 9.2607 22.4687 9.10433 22.4062C8.7398 22.2703 8.44756 21.9996 8.28042 21.6448L6.84468 18.562L5.75786 19.0714C5.5184 19.1858 5.2682 19.2386 5.018 19.2386L5.02777 19.2161C4.36024 19.2161 3.72497 18.8408 3.43272 18.2045L0.961957 12.8984C0.763556 12.4713 0.743038 12.0022 0.899406 11.5536C1.05578 11.1157 1.3793 10.7609 1.80639 10.5635L4.38149 9.35721L11.7627 2.18071ZM8.52916 17.8326L8.2941 17.883L8.2533 17.902L9.64579 20.8952L10.8861 20.3215L9.62136 17.6156L8.52916 17.8326ZM2.47393 11.9817C2.39086 12.0237 2.33808 12.1586 2.3801 12.2426L4.85087 17.5487C4.8929 17.6318 5.02776 17.6845 5.11182 17.6425L6.84981 16.8294C6.86442 16.8217 6.87935 16.8146 6.89452 16.8079L7.05017 16.7343L4.41301 11.0747L2.47393 11.9817ZM13.3676 3.20303C13.1692 3.161 12.9502 3.20303 12.7939 3.33888L5.73635 10.2087L8.53575 16.2146L9.92825 15.9419C10.0042 15.9285 10.0801 15.9267 10.154 15.9343L18.444 15.2656C18.5691 15.2343 18.7362 15.1092 18.83 14.9216C18.9239 14.7339 18.9346 14.515 18.8408 14.3273L13.8367 3.57834C13.7536 3.39069 13.5757 3.25483 13.3676 3.20303Z" />
  </svg>
);

const fmtInr = (n) => Intl.NumberFormat("en-IN").format(Math.round(Number(n || 0)));
const fmtCount = (n) => {
  const num = Number(n || 0);
  if (num >= 1e6) return `${(num / 1e6).toFixed(1)}M`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1)}K`;
  return String(Math.round(num));
};

const getClipThumb = (clip) => {
  if (clip?.video_id) return `https://i.ytimg.com/vi/${clip.video_id}/mqdefault.jpg`;
  const url = clip?.clip_url || "";
  const m = url.match(/(?:shorts\/|v=|\/vi\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (m && m[1]) return `https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg`;
  return null;
};

export default function EditorMyCampaigns() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const timer5000 = useRef(null);

  const [mainTab, setMainTab] = useState("POSTS"); // CAMPAIGNS | POSTS
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [platform, setPlatform] = useState("ALL");
  const [search, setSearch] = useState("");

  const [dash, setDash] = useState(null);
  const [clips, setClips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState("");
  const [deletingId, setDeletingId] = useState(null);

  const load = (forceRefresh = false) => {
    if (timer5000.current) clearTimeout(timer5000.current);
    setLoading(true);
    setShowTimeout(false);
    setError(null);
    timer5000.current = setTimeout(() => setShowTimeout(true), 5000);

    Promise.all([
      getDashboard(50, 0, { forceRefresh }),
      user?.user_id
        ? listClips({ editor_id: user.user_id }, { forceRefresh })
        : Promise.resolve([]),
    ])
      .then(([dashData, clipsData]) => {
        setDash(dashData);
        setClips(Array.isArray(clipsData) ? clipsData : []);
      })
      .catch((err) => {
        console.warn("My Campaigns load error:", err?.message || err);
        setError("Failed to load your campaigns & posts. Please try again.");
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
  }, [user?.user_id]);

  const enrolledCampaigns = useMemo(() => {
    const active = (dash?.active_campaigns || []).map((x) => ({ ...x, bucket: "ACTIVE" }));
    const review = (dash?.pending_review_campaigns || []).map((x) => ({ ...x, bucket: "REVIEW" }));
    const completed = (dash?.completed_campaigns || []).map((x) => ({ ...x, bucket: "COMPLETED" }));
    return [...active, ...review, ...completed];
  }, [dash]);

  const campaignMap = useMemo(() => {
    const map = {};
    enrolledCampaigns.forEach((item) => {
      if (item?.campaign?.campaign_id) {
        map[item.campaign.campaign_id] = item.campaign;
      }
    });
    return map;
  }, [enrolledCampaigns]);

  const normalizedClips = useMemo(() => {
    return (clips || []).map((cl) => {
      const s = String(cl.review_status || cl.status || "ELIGIBLE").toUpperCase();
      let bucket = "ELIGIBLE";
      if (cl.is_deleted || s === "REJECTED" || s === "DISQUALIFIED") bucket = "REJECTED";
      else if (s === "APPROVED" || s === "VERIFIED") bucket = "APPROVED";
      return { ...cl, bucket };
    });
  }, [clips]);

  const postCounts = useMemo(
    () => ({
      ALL: normalizedClips.length,
      ELIGIBLE: normalizedClips.filter((c) => c.bucket === "ELIGIBLE").length,
      APPROVED: normalizedClips.filter((c) => c.bucket === "APPROVED").length,
      REJECTED: normalizedClips.filter((c) => c.bucket === "REJECTED").length,
    }),
    [normalizedClips]
  );

  const campCounts = useMemo(
    () => ({
      ALL: enrolledCampaigns.length,
      ACTIVE: enrolledCampaigns.filter((c) => c.bucket === "ACTIVE").length,
      REVIEW: enrolledCampaigns.filter((c) => c.bucket === "REVIEW").length,
      COMPLETED: enrolledCampaigns.filter((c) => c.bucket === "COMPLETED").length,
    }),
    [enrolledCampaigns]
  );

  const visiblePosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return normalizedClips.filter((cl) => {
      if (statusFilter !== "ALL" && cl.bucket !== statusFilter) return false;
      if (platform !== "ALL" && platform !== "YT") {
        if (!String(cl.platform || "").toUpperCase().includes(platform)) return false;
      }
      if (q) {
        const campTitle = campaignMap[cl.campaign_id]?.title || "";
        if (!`${cl.title || ""} ${cl.clip_url || ""} ${campTitle}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [normalizedClips, statusFilter, platform, search, campaignMap]);

  const visibleCampaigns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrolledCampaigns.filter((item) => {
      if (statusFilter !== "ALL" && item.bucket !== statusFilter) return false;
      if (q) {
        if (!`${item.campaign?.title || ""} ${item.campaign?.content_type || ""}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [enrolledCampaigns, statusFilter, search]);

  const handleDelete = async (clipId) => {
    if (!window.confirm("Remove this submitted clip from the campaign?")) return;
    setDeletingId(clipId);
    setActionError("");
    try {
      await deleteClip(clipId);
      load(true);
    } catch (e) {
      setActionError(e.response?.data?.detail || "Could not delete submission.");
    } finally {
      setDeletingId(null);
    }
  };

  if (loading) {
    if (showTimeout) {
      return (
        <div className="ed-empty-card" data-testid="my-campaigns-timeout">
          <AlertCircle size={30} style={{ color: "var(--ed-cobalt-light)" }} className="mb-3" />
          <p className="text-base font-semibold">Still loading... This is taking longer than expected.</p>
          <button type="button" onClick={() => load(true)} className="ed-btn-cobalt mt-4">
            Retry
          </button>
        </div>
      );
    }
    return (
      <div className="space-y-4 animate-pulse" data-testid="my-campaigns-skeleton">
        <div className="h-11 rounded-xl" style={{ background: "var(--ed-elevated)" }} />
        <div className="h-10 rounded-xl w-2/3" style={{ background: "var(--ed-elevated)" }} />
        <div className="h-64 rounded-[20px]" style={{ background: "var(--ed-elevated)" }} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="ed-empty-card" data-testid="my-campaigns-error">
        <AlertCircle size={30} style={{ color: "var(--ed-cobalt-light)" }} className="mb-3" />
        <p className="text-base font-semibold">{error}</p>
        <button type="button" onClick={() => load(true)} className="ed-btn-cobalt mt-4">
          Retry
        </button>
      </div>
    );
  }

  const subTabs =
    mainTab === "POSTS"
      ? [
          { id: "ALL", label: "All", count: postCounts.ALL },
          { id: "ELIGIBLE", label: "Eligible", count: postCounts.ELIGIBLE },
          { id: "APPROVED", label: "Approved", count: postCounts.APPROVED },
          { id: "REJECTED", label: "Rejected", count: postCounts.REJECTED },
        ]
      : [
          { id: "ALL", label: "All", count: campCounts.ALL },
          { id: "ACTIVE", label: "Active", count: campCounts.ACTIVE },
          { id: "REVIEW", label: "In Review", count: campCounts.REVIEW },
          { id: "COMPLETED", label: "Completed", count: campCounts.COMPLETED },
        ];

  return (
    <div className="space-y-4" data-testid="editor-my-campaigns-page">
      {/* Recessed Full-width 2-Tab Segmented Switcher */}
      <div className="ed-seg-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mainTab === "CAMPAIGNS"}
          className={`ed-seg-tab ${mainTab === "CAMPAIGNS" ? "active" : ""}`}
          onClick={() => {
            setMainTab("CAMPAIGNS");
            setStatusFilter("ALL");
          }}
          data-testid="my-tab-campaigns"
        >
          Campaigns
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mainTab === "POSTS"}
          className={`ed-seg-tab ${mainTab === "POSTS" ? "active" : ""}`}
          onClick={() => {
            setMainTab("POSTS");
            setStatusFilter("ALL");
          }}
          data-testid="my-tab-posts"
        >
          Posts
        </button>
      </div>

      {/* Sub-filter & Search Row */}
      <div className="ed-filter-row">
        <div className="ed-cat-tabs" role="tablist">
          {subTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === t.id}
              onClick={() => setStatusFilter(t.id)}
              className={`ed-cat-tab ${statusFilter === t.id ? "active" : ""}`}
              data-testid={`my-filter-${t.id.toLowerCase()}`}
            >
              <span>{t.label}</span>
              <span className="ed-count-pill">{t.count}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-4 flex-wrap">
          <div className="ed-plat-group">
            {[
              { id: "ALL", label: "All" },
              { id: "IG", icon: <InstagramZipIcon />, title: "Instagram" },
              { id: "TT", icon: <TikTokZipIcon />, title: "TikTok" },
              { id: "YT", icon: <YouTubeZipIcon />, title: "YouTube" },
              { id: "X", icon: <XZipIcon />, title: "X" },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                title={p.title || p.label}
                aria-pressed={platform === p.id}
                onClick={() => setPlatform(p.id)}
                className={`ed-plat-btn ${p.icon ? "icon-only" : ""} ${platform === p.id ? "active" : ""}`}
              >
                {p.label || p.icon}
              </button>
            ))}
          </div>

          <div className="ed-search-wrap">
            <SearchZipIcon />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search posts or campaigns"
              className="ed-search-input"
              data-testid="my-campaigns-search"
            />
          </div>
        </div>
      </div>

      {actionError && (
        <div
          className="p-3 rounded-xl text-xs flex items-center justify-between gap-2"
          style={{ background: "var(--ed-danger-soft)", color: "var(--ed-danger)", border: "1px solid var(--ed-danger)" }}
        >
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError("")} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* POSTS VIEW */}
      {mainTab === "POSTS" && (
        visiblePosts.length === 0 ? (
          <div className="ed-empty-card" data-testid="empty-posts-state">
            <div className="ed-empty-icon">
              <MegaphoneEmptyIcon />
            </div>
            <h2 className="text-[20px] leading-[28px] font-bold">No posts yet</h2>
            <p className="text-[14px] leading-[20px] mt-1.5" style={{ color: "var(--ed-muted)" }}>
              Your activity will show up here once you submit content.
            </p>
            <button
              type="button"
              className="ed-btn-cobalt mt-5"
              onClick={() => navigate("/app/dashboard")}
            >
              Go to Discover
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visiblePosts.map((cl) => {
              const thumb = getClipThumb(cl);
              const camp = campaignMap[cl.campaign_id];
              const canDelete = camp?.status === "ACTIVE" && !cl.is_deleted;
              const chipClass =
                cl.bucket === "APPROVED"
                  ? "ed-chip-success"
                  : cl.bucket === "REJECTED"
                  ? "ed-chip-danger"
                  : "ed-chip-cobalt";

              return (
                <div key={cl.clip_id} className="ed-card flex gap-4 items-start" style={{ padding: 14 }}>
                  <div
                    className="w-24 h-16 rounded-xl overflow-hidden shrink-0 flex items-center justify-center"
                    style={{ background: "var(--ed-cover-bg)" }}
                  >
                    {thumb ? (
                      <img src={thumb} alt={cl.title || "Short"} className="w-full h-full object-cover" />
                    ) : (
                      <Youtube size={20} style={{ color: "var(--ed-muted)" }} />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <a
                        href={cl.clip_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[14px] font-medium truncate hover:underline inline-flex items-center gap-1 min-w-0"
                        style={{ color: "var(--ed-text)" }}
                      >
                        <span className="truncate">{cl.title || cl.clip_url?.replace("https://", "")}</span>
                        <ExternalLink size={11} className="shrink-0" style={{ color: "var(--ed-muted)" }} />
                      </a>
                      <span className={`ed-chip ${chipClass}`}>
                        {cl.bucket === "APPROVED"
                          ? "Approved"
                          : cl.bucket === "REJECTED"
                          ? "Rejected"
                          : "Eligible"}
                      </span>
                    </div>

                    <Link
                      to={`/app/campaigns/${cl.campaign_id}`}
                      className="text-[12px] block truncate hover:underline"
                      style={{ color: "var(--ed-cobalt-light)" }}
                    >
                      {camp?.title || `Campaign ${cl.campaign_id}`}
                    </Link>

                    <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: "var(--ed-border)" }}>
                      <div className="flex items-center gap-3 text-[12px]" style={{ color: "var(--ed-muted)" }}>
                        <span>{fmtCount(cl.views)} views</span>
                        <span>{fmtCount(cl.likes)} likes</span>
                        <span style={{ color: "var(--ed-text)", fontWeight: 500 }}>
                          {Number(cl.ocv || 0).toFixed(2)} OCV
                        </span>
                      </div>

                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDelete(cl.clip_id)}
                          disabled={deletingId === cl.clip_id}
                          className="p-1.5 rounded-md hover:opacity-80"
                          style={{ color: "var(--ed-danger)" }}
                          title="Delete clip"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* CAMPAIGNS VIEW */}
      {mainTab === "CAMPAIGNS" && (
        visibleCampaigns.length === 0 ? (
          <div className="ed-empty-card" data-testid="empty-campaigns">
            <div className="ed-empty-icon">
              <MegaphoneEmptyIcon />
            </div>
            <h2 className="text-[20px] leading-[28px] font-bold">No campaigns yet</h2>
            <p className="text-[14px] leading-[20px] mt-1.5" style={{ color: "var(--ed-muted)" }}>
              Join an active campaign in Discover to start submitting clips and earning ₹ rewards.
            </p>
            <button
              type="button"
              className="ed-btn-cobalt mt-5"
              onClick={() => navigate("/app/dashboard")}
            >
              Go to Discover
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleCampaigns.map(({ campaign, participation, my_clips, bucket }) => {
              const payout =
                bucket === "COMPLETED"
                  ? participation?.payout_amount ??
                    participation?.projected_payout_inr ??
                    participation?.projected_payout ??
                    0
                  : participation?.projected_payout_inr ??
                    participation?.projected_payout ??
                    participation?.estimated_earnings ??
                    0;
              const progress = Math.min(100, Math.max(0, Number(campaign.progress_percentage ?? 0)));
              const testId =
                bucket === "ACTIVE"
                  ? `active-camp-${campaign.campaign_id}`
                  : bucket === "REVIEW"
                  ? `pending-camp-${campaign.campaign_id}`
                  : `completed-camp-${campaign.campaign_id}`;

              return (
                <div
                  key={campaign.campaign_id}
                  className="ed-card flex flex-col justify-between gap-4 transition-transform duration-150 hover:scale-[1.01]"
                  data-testid={testId}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`ed-chip ${
                          bucket === "COMPLETED"
                            ? "ed-chip-success"
                            : bucket === "ACTIVE"
                            ? "ed-chip-cobalt"
                            : "ed-chip-muted"
                        }`}
                      >
                        {bucket === "ACTIVE" ? "Active" : bucket === "REVIEW" ? "In Review" : "Completed"}
                      </span>
                      <span className="ed-chip ed-chip-muted">
                        #{participation?.rank || "—"}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-[16px] font-bold leading-snug line-clamp-2" title={campaign.title}>
                        {campaign.title}
                      </h3>
                      <p className="text-[12px] mt-1" style={{ color: "var(--ed-muted)" }}>
                        Budget ₹{fmtInr(campaign.bounty_pool)}
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t" style={{ borderColor: "var(--ed-border)" }}>
                      <div>
                        <p className="text-[11px]" style={{ color: "var(--ed-muted)" }}>OCV</p>
                        <p className="text-[14px] font-bold mt-0.5">
                          {Number(participation?.total_ocv || 0).toFixed(1)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px]" style={{ color: "var(--ed-muted)" }}>Clips</p>
                        <p className="text-[14px] font-bold mt-0.5">{my_clips || 0}</p>
                      </div>
                      <div>
                        <p className="text-[11px]" style={{ color: "var(--ed-muted)" }}>
                          {bucket === "COMPLETED" ? "Earned" : "Est. Earn"}
                        </p>
                        <p className="text-[14px] font-bold mt-0.5" style={{ color: "var(--ed-cobalt-light)" }}>
                          ₹{fmtInr(payout)}
                        </p>
                      </div>
                    </div>

                    <div className="ed-progress-track">
                      <div
                        className={`ed-progress-fill ${bucket === "COMPLETED" ? "success" : ""}`}
                        style={{ width: `${Math.max(progress, 3)}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link
                      to={`/app/campaigns/${campaign.campaign_id}`}
                      className="ed-btn-cobalt flex-1"
                      style={{ height: 36, fontSize: 13 }}
                    >
                      <span>{bucket === "ACTIVE" ? "Submit Clip" : "View campaign"}</span>
                      <ChevronRight size={14} />
                    </Link>
                    <Link
                      to={`/app/campaigns/${campaign.campaign_id}/submissions`}
                      className="ed-btn-ghost"
                      style={{ height: 36, fontSize: 13 }}
                    >
                      Posts
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}
    </div>
  );
}
