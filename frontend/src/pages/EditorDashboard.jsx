import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, X } from "lucide-react";
import {
  getConnectedSocialAccounts,
  getDashboard,
  getEarnings,
  getMyFullProfile,
  getVerifiedChannels,
  listCampaigns,
  updateProfile,
} from "@/lib/api";
// done by freebuff: editor niches use the same shared list as campaigns
import { NICHES, normalizeNiche } from "@/lib/niches";

const BOOKMARKS_KEY = "outclipped_editor_bookmarks";
// done by freebuff: setup-complete celebration shows once per browser
const CELEBRATED_KEY = "outclipped_editor_setup_celebrated";
const CONFETTI = [
  { left: 8, delay: 0, color: "#4c6ef5", rot: 15 },
  { left: 16, delay: 0.15, color: "#3ddc97", rot: -20 },
  { left: 25, delay: 0.05, color: "#7c9cff", rot: 30 },
  { left: 34, delay: 0.3, color: "#ffc94d", rot: -12 },
  { left: 43, delay: 0.1, color: "#4c6ef5", rot: 22 },
  { left: 52, delay: 0.25, color: "#ff949d", rot: -28 },
  { left: 61, delay: 0.02, color: "#3ddc97", rot: 18 },
  { left: 70, delay: 0.2, color: "#7c9cff", rot: -16 },
  { left: 79, delay: 0.08, color: "#4c6ef5", rot: 26 },
  { left: 88, delay: 0.28, color: "#ffc94d", rot: -22 },
];

/* Exact SVG icons from miromiro-clipster.com-page-tailwind.zip */
const CheckZipIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M10.96 4.62494C11.3466 4.23835 11.9864 4.23842 12.3731 4.62494C12.7597 5.01159 12.7597 5.65135 12.3731 6.03802L7.04005 11.372C6.84006 11.5719 6.58631 11.665 6.33302 11.665C6.07991 11.6649 5.82684 11.5717 5.62696 11.372L3.62696 9.37201C3.24029 8.98534 3.24029 8.34461 3.62696 7.95794C4.0136 7.57171 4.65348 7.5716 5.04005 7.95794L6.33302 9.25189L10.96 4.62494Z" fill="currentColor" />
  </svg>
);

const ChevronRightZipIcon = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M5.67463 2.95388C5.46492 3.13359 5.44067 3.44924 5.62038 3.6589L9.34146 8.00017L5.62038 12.3414C5.44067 12.5511 5.46492 12.8668 5.67463 13.0465C5.88434 13.2262 6.19992 13.2019 6.37963 12.9922L10.3796 8.32557C10.5401 8.13832 10.5401 7.86202 10.3796 7.67478L6.37963 3.00811C6.19992 2.79845 5.88434 2.77417 5.67463 2.95388Z" fill="currentColor" />
  </svg>
);

const ChevronLeftZipIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path fillRule="evenodd" clipRule="evenodd" d="M10.3254 2.95388C10.5351 3.13359 10.5593 3.44924 10.3796 3.6589L6.65854 8.00017L10.3796 12.3414C10.5593 12.5511 10.5351 12.8668 10.3254 13.0465C10.1157 13.2262 9.80008 13.2019 9.62037 12.9922L5.62037 8.32557C5.45988 8.13832 5.45988 7.86202 5.62037 7.67478L9.62037 3.00811C9.80008 2.79845 10.1157 2.77417 10.3254 2.95388Z" fill="currentColor" />
  </svg>
);

const SearchZipIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <g transform="translate(1.25 1.25)" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6.45003 12.15C9.59806 12.15 12.15 9.59805 12.15 6.45002C12.15 3.30199 9.59806 0.75 6.45003 0.75C3.30199 0.75 0.75 3.30199 0.75 6.45002C0.75 9.59805 3.30199 12.15 6.45003 12.15Z" />
      <path d="M12.7504 12.7504L10.6504 10.6504" />
    </g>
  </svg>
);

const BookmarkZipIcon = ({ filled = false }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path
      fillRule={filled ? undefined : "evenodd"}
      clipRule={filled ? undefined : "evenodd"}
      d={
        filled
          ? "M4.64085 0.948954C5.49144 0.833357 6.57996 0.833364 7.96167 0.833374H8.03833C9.42004 0.833364 10.5086 0.833357 11.3591 0.948954C12.2325 1.06765 12.9293 1.3165 13.4768 1.86993C14.0235 2.42262 14.2687 3.12472 14.3858 4.00498C14.5 4.86371 14.5 5.96312 14.5 7.36074V10.7594C14.5 11.7644 14.5 12.5602 14.436 13.1592C14.3727 13.7513 14.237 14.2854 13.8494 14.6426C13.5385 14.9291 13.1453 15.1098 12.7256 15.1578C12.2006 15.2179 11.7104 14.9672 11.2275 14.6252C10.7389 14.2791 10.1462 13.7548 9.39835 13.0933L9.37397 13.0718C9.02726 12.7651 8.79252 12.5582 8.59667 12.415C8.40739 12.2766 8.29182 12.2265 8.19441 12.2069C8.06605 12.1811 7.93395 12.1811 7.80559 12.2069C7.70818 12.2265 7.59261 12.2766 7.40333 12.415C7.20748 12.5582 6.97274 12.7651 6.62603 13.0718L6.60169 13.0933C5.85384 13.7548 5.26108 14.2791 4.77246 14.6252C4.28959 14.9672 3.79941 15.2179 3.27443 15.1578C2.85474 15.1098 2.4615 14.9291 2.15056 14.6426C1.76298 14.2854 1.62727 13.7513 1.56401 13.1592C1.49999 12.5602 1.49999 11.7644 1.5 10.7594V7.36075C1.49999 5.96312 1.49998 4.86372 1.6142 4.00498C1.73128 3.12472 1.97646 2.42262 2.52323 1.86993C3.07073 1.3165 3.76748 1.06765 4.64085 0.948954Z"
          : "M7.96167 0.833374C6.57996 0.833364 5.49144 0.833357 4.64085 0.948954C3.76748 1.06765 3.07073 1.3165 2.52323 1.86993C1.97646 2.42262 1.73128 3.12472 1.6142 4.00498C1.49998 4.86372 1.49999 5.96312 1.5 7.36075V10.7594C1.49999 11.7644 1.49999 12.5602 1.56401 13.1592C1.62727 13.7513 1.76298 14.2854 2.15056 14.6426C2.4615 14.9291 2.85474 15.1098 3.27443 15.1578C3.79941 15.2179 4.28959 14.9672 4.77246 14.6252C5.26108 14.2791 5.85384 13.7548 6.60169 13.0933L6.62603 13.0718C6.97274 12.7651 7.20748 12.5582 7.40333 12.415C7.59261 12.2766 7.70818 12.2265 7.80559 12.2069C7.93395 12.1811 8.06605 12.1811 8.19441 12.2069C8.29182 12.2265 8.40739 12.2766 8.59667 12.415C8.79252 12.5582 9.02726 12.7651 9.37397 13.0718L9.39835 13.0933C10.1462 13.7548 10.7389 14.2791 11.2275 14.6252C11.7104 14.9672 12.2006 15.2179 12.7256 15.1578C13.1453 15.1098 13.5385 14.9291 13.8494 14.6426C14.237 14.2854 14.3727 13.7513 14.436 13.1592C14.5 12.5602 14.5 11.7644 14.5 10.7594V7.36074C14.5 5.96312 14.5 4.86371 14.3858 4.00498C14.2687 3.12472 14.0235 2.42262 13.4768 1.86993C12.9293 1.3165 12.2325 1.06765 11.3591 0.948954C10.5086 0.833357 9.42004 0.833364 8.03833 0.833374H7.96167ZM3.23413 2.57322C3.56531 2.23845 4.01501 2.0432 4.77552 1.93985C5.55097 1.83446 6.5715 1.83337 8 1.83337C9.4285 1.83337 10.449 1.83446 11.2245 1.93985C11.985 2.0432 12.4347 2.23845 12.7659 2.57322C13.0978 2.90873 13.2919 3.3655 13.3945 4.13683C13.499 4.92199 13.5 5.95486 13.5 7.39839V10.7273C13.5 11.7715 13.4993 12.5135 13.4417 13.053C13.3826 13.6059 13.2736 13.8134 13.1718 13.9072C13.0159 14.0509 12.8199 14.1405 12.6119 14.1643C12.4788 14.1795 12.2557 14.128 11.8056 13.8092C11.3665 13.4981 10.8141 13.0105 10.0365 12.3227L10.019 12.3073C9.6942 12.02 9.42478 11.7817 9.18693 11.6078C8.93828 11.4259 8.68749 11.2861 8.39188 11.2266C8.13318 11.1745 7.86682 11.1745 7.60812 11.2266C7.31251 11.2861 7.06172 11.4259 6.81307 11.6078C6.57522 11.7817 6.30581 12.02 5.98097 12.3073L5.96351 12.3227C5.18592 13.0105 4.63351 13.4982 4.19443 13.8092C3.7443 14.128 3.52121 14.1795 3.38812 14.1643C3.18012 14.1405 2.98412 14.0509 2.82825 13.9072C2.72642 13.8134 2.61743 13.6059 2.55835 13.053C2.50069 12.5135 2.5 11.7715 2.5 10.7273V7.39839C2.5 5.95486 2.50104 4.92199 2.60547 4.13683C2.70806 3.3655 2.90222 2.90873 3.23413 2.57322Z"
      }
      fill="currentColor"
    />
  </svg>
);

const PlayZipIcon = ({ size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M8 5.5V18.5C8 19.29 8.87 19.77 9.53 19.35L19.93 12.85C20.56 12.46 20.56 11.54 19.93 11.15L9.53 4.65C8.87 4.23 8 4.71 8 5.5Z" fill="currentColor" />
  </svg>
);

const InstagramZipIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M12.5773 4.26391V4.26438C12.5773 4.72838 12.201 5.10416 11.7375 5.10416C11.2739 5.10416 10.8977 4.72792 10.8977 4.26438C10.8977 3.80037 11.2739 3.42459 11.7375 3.42459C12.201 3.42506 12.5768 3.80037 12.5773 4.26391ZM8.00023 10.3338C6.71138 10.3338 5.66667 9.28909 5.66667 8.00023C5.66667 6.71138 6.71138 5.66667 8.00023 5.66667C9.28909 5.66667 10.3338 6.71138 10.3338 8.00023C10.3338 9.28862 9.28955 10.3333 8.00117 10.3333H8.0007L8.00023 10.3338ZM8.00023 4.40582C6.0149 4.40582 4.40582 6.01537 4.40582 8.00023C4.40582 9.9851 6.01537 11.5946 8.00023 11.5946C9.98556 11.5946 11.5946 9.9851 11.5946 8.00023C11.5946 6.0149 9.98556 4.40535 8.00023 4.40535L8.00023 4.40582ZM8.00023 1C6.09846 1 5.86132 1.00887 5.11443 1.04201C4.50058 1.05508 3.91848 1.17365 3.37978 1.37951L3.41526 1.36784C2.92978 1.55317 2.51619 1.82812 2.17542 2.17449L2.17495 2.17495C1.82718 2.51572 1.5527 2.92978 1.37531 3.39192L1.36738 3.41526C1.17319 3.91848 1.05462 4.50105 1.04201 5.10883V5.11443C1.007 5.86132 1 6.09846 1 8.00023C1 9.902 1.00887 10.1391 1.04201 10.886C1.05508 11.4999 1.17365 12.082 1.37951 12.6207L1.36784 12.5852C1.73942 13.5286 2.47184 14.261 3.39098 14.6242L3.41526 14.6326C3.91848 14.8263 4.50105 14.9449 5.10883 14.958H5.11443C5.86132 14.993 6.09846 15 8.00023 15C9.902 15 10.1391 14.9911 10.886 14.958C11.4999 14.9444 12.082 14.8263 12.6207 14.6205L12.5852 14.6326C13.5286 14.261 14.261 13.5286 14.6242 12.6095L14.6326 12.5852C14.8268 12.082 14.9449 11.4994 14.958 10.8916V10.886C14.993 10.1391 15 9.902 15 8.00023C15 6.09846 14.9911 5.86132 14.958 5.11443C14.9444 4.50058 14.8263 3.91848 14.6205 3.37978L14.6326 3.41526C14.4468 2.92978 14.1724 2.51619 13.8255 2.17542L13.825 2.17495C13.4843 1.82718 13.0702 1.5527 12.6081 1.37531L12.5847 1.36738C12.0815 1.17319 11.499 1.05462 10.8912 1.04201H10.8856C10.1387 1.007 9.90154 1 7.99977 1H8.00023Z" />
  </svg>
);

const TikTokZipIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M12.5529 3.9941C12.4584 3.94526 12.3664 3.89173 12.2773 3.83369C12.0181 3.66233 11.7804 3.46042 11.5694 3.23231C11.0415 2.62829 10.8444 2.01553 10.7717 1.58651H10.7747C10.714 1.23041 10.7391 1 10.7429 1H8.3385V10.2973C8.3385 10.4221 8.3385 10.5455 8.33325 10.6674C8.33325 10.6826 8.33179 10.6966 8.33091 10.7129C8.33091 10.7196 8.33091 10.7266 8.32946 10.7336C8.32946 10.7353 8.32946 10.7371 8.32946 10.7388C8.30411 11.0724 8.19718 11.3947 8.01806 11.6772C7.83895 11.9598 7.59314 12.194 7.30226 12.3593C6.9991 12.5317 6.65622 12.6222 6.30743 12.6218C5.1872 12.6218 4.27928 11.7083 4.27928 10.5802C4.27928 9.45208 5.1872 8.53862 6.30743 8.53862C6.51949 8.53843 6.73024 8.5718 6.93186 8.63749L6.93478 6.18937C6.3227 6.1103 5.70089 6.15895 5.10856 6.33223C4.51623 6.50551 3.96624 6.79967 3.49328 7.19615C3.07886 7.55622 2.73046 7.98586 2.46375 8.46571C2.36225 8.6407 1.97931 9.34387 1.93294 10.4851C1.90378 11.1329 2.09831 11.804 2.19105 12.0813V12.0872C2.24938 12.2505 2.47541 12.8078 2.84377 13.2777C3.1408 13.6546 3.49173 13.9857 3.88526 14.2603V14.2544L3.89109 14.2603C5.05508 15.0512 6.34564 14.9993 6.34564 14.9993C6.56904 14.9903 7.31742 14.9993 8.1673 14.5965C9.10992 14.15 9.64656 13.4848 9.64656 13.4848C9.98939 13.0873 10.262 12.6343 10.4527 12.1452C10.6703 11.5733 10.7429 10.8873 10.7429 10.6131V5.68072C10.772 5.69822 11.1605 5.95517 11.1605 5.95517C11.1605 5.95517 11.7202 6.3139 12.5934 6.54751C13.2199 6.71376 14.0639 6.74875 14.0639 6.74875V4.36187C13.7682 4.39396 13.1677 4.30063 12.5529 3.9941Z" />
  </svg>
);

const YouTubeZipIcon = ({ className = "" }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
    <path d="M8 3C8 3 12.3784 3.00015 13.4697 3.29883C14.0723 3.46349 14.5457 3.94666 14.707 4.56152C14.9986 5.67505 15 8 15 8C15 8 14.9998 10.32488 14.707 11.43848C14.5457 12.05334 14.0723 12.53653 13.4697 12.70117C12.3784 12.99987 8 13 8 13C8 13 3.62162 12.99986 2.53027 12.70117C1.92768 12.53653 1.45433 12.05334 1.29297 11.43848C1.00024 10.32488 1 8 1 8C1 8 1.00024 5.67511 1.29297 4.56152C1.45433 3.94666 1.92769 3.4635 2.53027 3.29883C3.62162 3.00015 8 3 8 3ZM6.59863 10.14258L10.23535 8L6.59863 5.85742V10.14258Z" />
  </svg>
);

const XZipIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M9.32633 6.92873L14.5347 1H13.3009L8.77659 6.14678L5.16573 1H1L6.46151 8.78358L1 15H2.23377L7.00846 9.56366L10.8226 15H14.9883M2.67907 1.91111H4.57449L13.2999 14.1337H11.4041" />
  </svg>
);

const fmtInr = (n) => Intl.NumberFormat("en-IN").format(Math.round(Number(n || 0)));

const timeAgo = (iso) => {
  if (!iso) return "Active";
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return "Just now";
  const hrs = Math.floor(diffMs / 3600000);
  if (hrs < 1) return "Just now";
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return `${Math.floor(days / 30)}mo ago`;
};

const extractYtThumb = (campaign) => {
  if (campaign?.thumbnail_url) return campaign.thumbnail_url;
  const urls = Array.isArray(campaign?.source_video_urls) ? campaign.source_video_urls : [];
  for (const u of urls) {
    if (!u || typeof u !== "string") continue;
    const m = u.match(/(?:shorts\/|v=|\/vi\/|youtu\.be\/|embed\/)([a-zA-Z0-9_-]{11})/);
    if (m && m[1]) return `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg`;
  }
  return null;
};

const remainingBudget = (c) => {
  const pool = Number(c?.bounty_pool || 0);
  const progress = Math.min(100, Math.max(0, Number(c?.progress_percentage ?? 0)));
  return Math.max(0, Math.round(pool * (1 - progress / 100)));
};

const CoverArt = ({ campaign, size = "compact" }) => {
  const thumb = extractYtThumb(campaign);
  const isFeatured = size === "featured";
  const wrapClass = isFeatured ? "ed-featured-cover" : "ed-camp-cover";
  const btnSize = isFeatured ? 48 : 36;
  const iconSize = isFeatured ? 24 : 18;

  if (thumb) {
    return (
      <div className={wrapClass}>
        <img src={thumb} alt={campaign.title || "Campaign"} className="w-full h-full object-cover" />
        <div className="ed-play-overlay">
          <span className="ed-play-btn" style={{ width: btnSize, height: btnSize }}>
            <PlayZipIcon size={iconSize} />
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      className={wrapClass}
      style={{
        background: "radial-gradient(circle at 22% 18%, #7c9cff 0%, #4c6ef5 48%, #2f4fd0 100%)",
      }}
    >
      <svg
        width={isFeatured ? 64 : 34}
        height={isFeatured ? 70 : 37}
        viewBox="0 0 20.6166 22.42"
        fill="none"
        aria-hidden="true"
        style={{ opacity: 0.94 }}
      >
        <path d="M20.6164 22.42H0V11.6602H20.6164V22.42Z" fill="#fff" />
        <path d="M8.05638 9.86779H0V6.11097H12.2336L8.05638 9.86779Z" fill="#fff" />
        <path d="M20.6164 9.86779H10.9689L15.1056 6.11097H20.6164V9.86779Z" fill="#fff" />
        <path d="M12.3517 4.52192L6.66102 5.65896H0V3.59978L8.17549 2.08643L12.3517 4.52192Z" fill="#fff" />
        <path d="M20.6166 2.88988L15.0632 3.89644L10.9999 1.4948L19.5122 0L20.6166 2.88988Z" fill="#fff" />
      </svg>
    </div>
  );
};

const OnboardingRing = ({ done, total }) => {
  const radius = 18.5;
  const circ = 2 * Math.PI * radius;
  const offset = circ * (1 - (total > 0 ? done / total : 0));
  return (
    <div className="relative shrink-0" style={{ width: 40, height: 40 }}>
      <svg width="40" height="40" viewBox="0 0 40 40" className="-rotate-90">
        <circle cx="20" cy="20" r={radius} fill="none" stroke="var(--ed-border)" strokeWidth="3" />
        <circle
          cx="20"
          cy="20"
          r={radius}
          fill="none"
          stroke="var(--ed-success)"
          strokeWidth="3"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 0.3s cubic-bezier(0.4, 0, 0.2, 1)" }}
        />
      </svg>
      <span
        aria-hidden="true"
        className="absolute inset-0 flex items-center justify-center"
        style={{ fontSize: 12, fontWeight: 400, color: "var(--ed-text)" }}
      >
        {done}/{total}
      </span>
    </div>
  );
};

export default function EditorDashboard() {
  const navigate = useNavigate();
  const campaignsAnchorRef = useRef(null);
  const timer5000 = useRef(null);

  const [campaigns, setCampaigns] = useState([]);
  const [dash, setDash] = useState(null);
  const [earnings, setEarnings] = useState(null);
  const [channels, setChannels] = useState([]);
  const [igAccounts, setIgAccounts] = useState([]);
  const [profile, setProfile] = useState(null);

  const [loading, setLoading] = useState(true);
  const [showTimeout, setShowTimeout] = useState(false);
  const [error, setError] = useState(null);

  const [platform, setPlatform] = useState("ALL");
  const [nicheFilter, setNicheFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("popular");
  const [featuredPage, setFeaturedPage] = useState(0);

  const [showCelebration, setShowCelebration] = useState(false);

  const [showNichesModal, setShowNichesModal] = useState(false);
  const [selectedNiches, setSelectedNiches] = useState([]);
  const [savingNiches, setSavingNiches] = useState(false);
  const [nicheError, setNicheError] = useState("");

  const [bookmarks, setBookmarks] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(BOOKMARKS_KEY) || "[]");
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });

  const toggleBookmark = (e, campaignId) => {
    e.preventDefault();
    e.stopPropagation();
    setBookmarks((prev) => {
      const next = prev.includes(campaignId) ? prev.filter((id) => id !== campaignId) : [...prev, campaignId];
      try {
        localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const load = (forceRefresh = false) => {
    if (timer5000.current) clearTimeout(timer5000.current);
    setLoading(true);
    setShowTimeout(false);
    setError(null);

    timer5000.current = setTimeout(() => setShowTimeout(true), 5000);

    Promise.allSettled([
      listCampaigns({ status: "ACTIVE" }, { forceRefresh }),
      getDashboard(20, 0, { forceRefresh }),
      getEarnings({ forceRefresh }),
      getVerifiedChannels({ forceRefresh }),
      getConnectedSocialAccounts("instagram", { forceRefresh }),
      getMyFullProfile({ forceRefresh }),
    ])
      .then(([campRes, dashRes, earnRes, chRes, igRes, profRes]) => {
        if (campRes.status === "fulfilled") {
          const raw = Array.isArray(campRes.value) ? campRes.value : [];
          setCampaigns(
            raw.filter((c) => String(c?.status || "").trim().toUpperCase() === "ACTIVE")
          );
        } else {
          setError("Failed to load campaigns. Please try again.");
        }
        if (dashRes.status === "fulfilled") setDash(dashRes.value);
        if (earnRes.status === "fulfilled") setEarnings(earnRes.value);
        if (chRes.status === "fulfilled") {
          setChannels(Array.isArray(chRes.value?.youtube) ? chRes.value.youtube : []);
        }
        if (igRes.status === "fulfilled") {
          const igList = Array.isArray(igRes.value?.accounts)
            ? igRes.value.accounts
            : Array.isArray(igRes.value?.by_platform?.instagram)
              ? igRes.value.by_platform.instagram
              : [];
          setIgAccounts(igList.filter((a) => a && a.verified !== false));
        }
        if (profRes.status === "fulfilled") {
          setProfile(profRes.value);
          // done by freebuff: stored niches may be old names or lower case
          setSelectedNiches(
            Array.isArray(profRes.value?.socials?.niches)
              ? profRes.value.socials.niches.map(normalizeNiche)
              : []
          );
        }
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

  const userNiches = useMemo(
    () =>
      Array.isArray(profile?.socials?.niches)
        ? profile.socials.niches.map(normalizeNiche)
        : [],
    [profile]
  );

  const hasPayoutMethod = Boolean(
    earnings &&
      ((earnings.payout_method === "UPI" && (earnings.upi_id || earnings.bank_details?.upi_id)) ||
        (earnings.payout_method === "BANK" && earnings.bank_account_number))
  );
  const hasVerifiedAccount = channels.length > 0 || igAccounts.length > 0;
  const connectedLabel = channels[0]?.handle
    ? `@${channels[0].handle.replace(/^@+/, "")}`
    : igAccounts[0]?.account_handle || igAccounts[0]?.handle
      ? `@${String(igAccounts[0].account_handle || igAccounts[0].handle).replace(/^@+/, "")}`
      : channels.length > 0
        ? "YouTube verified"
        : "Instagram connected";
  const hasJoinedCampaign =
    Number(dash?.stats?.campaigns_joined || 0) > 0 ||
    (Array.isArray(dash?.active_campaigns) && dash.active_campaigns.length > 0);

  const steps = [
    {
      id: "niches",
      title: "Pick niches",
      done: userNiches.length > 0,
      sub: userNiches.length > 0 ? userNiches.join(", ") : "Personalize your feed",
      onClick: () => {
        setSelectedNiches(userNiches);
        setNicheError("");
        setShowNichesModal(true);
      },
    },
    {
      id: "payout",
      title: "Set payout method",
      done: hasPayoutMethod,
      sub: hasPayoutMethod
        ? earnings?.payout_method === "UPI"
          ? "UPI transfer"
          : "Bank transfer"
        : "How you want to get paid",
      onClick: () => navigate("/app/earnings"),
    },
    {
      id: "connect",
      title: "Connect an account",
      done: hasVerifiedAccount,
      sub: hasVerifiedAccount ? connectedLabel : "Needed before you can submit",
      onClick: () => navigate("/app/social-verification"),
    },
    {
      id: "join",
      title: "Join a campaign",
      done: hasJoinedCampaign,
      sub: hasJoinedCampaign ? "Active in campaigns" : "Post your first clip",
      onClick: () => campaignsAnchorRef.current?.scrollIntoView({ behavior: "smooth" }),
    },
  ];

  const doneCount = steps.filter((s) => s.done).length;
  const firstIncompleteIdx = steps.findIndex((s) => !s.done);

  // done by freebuff: show a short celebration when all setup steps are done
  useEffect(() => {
    if (loading || error || doneCount !== 4) return;
    let seen = null;
    try {
      seen = localStorage.getItem(CELEBRATED_KEY);
    } catch {}
    if (seen === "1") return;
    setShowCelebration(true);
    try {
      localStorage.setItem(CELEBRATED_KEY, "1");
    } catch {}
  }, [loading, error, doneCount]);

  useEffect(() => {
    if (!showCelebration) return undefined;
    const timer = setTimeout(() => setShowCelebration(false), 6000);
    return () => clearTimeout(timer);
  }, [showCelebration]);

  const saveNiches = async () => {
    setSavingNiches(true);
    setNicheError("");
    try {
      const nextSocials = { ...(profile?.socials || {}), niches: selectedNiches };
      await updateProfile({ socials: nextSocials });
      setProfile((prev) => (prev ? { ...prev, socials: nextSocials } : prev));
      setShowNichesModal(false);
    } catch (e) {
      setNicheError(e.response?.data?.detail || "Failed to save niches.");
    } finally {
      setSavingNiches(false);
    }
  };

  const toggleNicheChoice = (niche) => {
    setSelectedNiches((prev) =>
      prev.includes(niche) ? prev.filter((item) => item !== niche) : [...prev, niche]
    );
  };

  const filteredCampaigns = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = [...campaigns];

    if (platform !== "ALL" && platform !== "YT") {
      list = list.filter((c) =>
        `${c.content_type || ""} ${c.description || ""} ${JSON.stringify(c.brief || {})}`
          .toLowerCase()
          .includes(platform.toLowerCase())
      );
    }

    // done by freebuff: niche filter matches the stored campaign category only
    if (nicheFilter !== "ALL") {
      const wanted = normalizeNiche(nicheFilter);
      list = list.filter((c) => normalizeNiche(c.content_type) === wanted);
    }

    if (q) {
      list = list.filter((c) =>
        `${c.title || ""} ${c.description || ""} ${c.content_type || ""} ${c.creator?.name || ""}`
          .toLowerCase()
          .includes(q)
      );
    }

    if (sortBy === "popular") {
      list.sort((a, b) => Number(b.participant_count || 0) - Number(a.participant_count || 0));
    } else if (sortBy === "pool") {
      list.sort((a, b) => Number(b.bounty_pool || 0) - Number(a.bounty_pool || 0));
    } else if (sortBy === "newest") {
      list.sort((a, b) => new Date(b.created_at || b.start_date || 0) - new Date(a.created_at || a.start_date || 0));
    }

    return list;
  }, [campaigns, platform, nicheFilter, search, sortBy]);

  const featuredList = useMemo(() => {
    const source = filteredCampaigns.length > 0 ? filteredCampaigns : campaigns;
    return [...source]
      .sort((a, b) => Number(b.bounty_pool || 0) - Number(a.bounty_pool || 0))
      .slice(0, 6);
  }, [filteredCampaigns, campaigns]);

  const featuredPages = Math.max(1, Math.ceil(featuredList.length / 2));
  const safeFeaturedPage = featuredPage % featuredPages;
  const visibleFeatured = featuredList.slice(safeFeaturedPage * 2, safeFeaturedPage * 2 + 2);

  const forYouList = useMemo(() => {
    if (userNiches.length === 0) return campaigns.slice(0, 6);
    const wanted = new Set(userNiches);
    // done by freebuff: match the stored campaign category, not free text
    const matched = campaigns.filter((c) => wanted.has(normalizeNiche(c.content_type)));
    return (matched.length > 0 ? matched : campaigns).slice(0, 6);
  }, [campaigns, userNiches]);

  if (loading) {
    if (showTimeout) {
      return (
        <div className="ed-empty-card" data-testid="dashboard-timeout">
          <AlertCircle size={32} style={{ color: "var(--ed-cobalt-light)" }} className="mb-3" />
          <p className="text-base font-semibold">Still loading... This is taking longer than expected.</p>
          <button type="button" onClick={() => load(true)} className="ed-btn-cobalt mt-4">
            Retry
          </button>
        </div>
      );
    }
    return (
      <div className="space-y-4 animate-pulse" data-testid="dashboard-skeleton">
        <div className="h-16 rounded-2xl" style={{ background: "var(--ed-elevated)" }} />
        <div className="h-10 rounded-xl w-2/3" style={{ background: "var(--ed-elevated)" }} />
        <div className="grid md:grid-cols-2 gap-4">
          <div className="h-[280px] rounded-[20px]" style={{ background: "var(--ed-elevated)" }} />
          <div className="h-[280px] rounded-[20px]" style={{ background: "var(--ed-elevated)" }} />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-[204px] rounded-[20px]" style={{ background: "var(--ed-elevated)" }} />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="ed-empty-card" data-testid="dashboard-error">
        <AlertCircle size={32} style={{ color: "var(--ed-cobalt-light)" }} className="mb-3" />
        <p className="text-base font-semibold">{error}</p>
        <button type="button" onClick={() => load(true)} className="ed-btn-cobalt mt-4">
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="editor-dashboard">
      {/* 1. Finish Setting Up Strip */}
      <section className="ed-onboard-bar" aria-label="Finish setting up" data-testid="editor-onboarding-strip">
        <div className="ed-onboard-summary">
          <OnboardingRing done={doneCount} total={4} />
          <div className="flex flex-col gap-0.5">
            <h2 className="text-[16px] leading-[24px] font-bold" style={{ color: "var(--ed-text)" }}>
              {doneCount === 4 ? "Ready to earn" : "Almost ready to earn"}
            </h2>
            <p className="text-[14px] leading-[20px]" style={{ color: "var(--ed-muted)" }}>
              {doneCount === 4
                ? "All setup steps complete"
                : `${4 - doneCount} step${4 - doneCount === 1 ? "" : "s"} to your first payout`}
            </p>
          </div>
        </div>

        <span aria-hidden="true" className="ed-onboard-divider" />

        <ol className="ed-onboard-steps">
          {steps.map((step, idx) => {
            const isCurrent = idx === firstIncompleteIdx;
            return (
              <li
                key={step.id}
                className={`ed-onboard-step-item ${isCurrent ? "is-current" : ""}`}
              >
                <button
                  type="button"
                  onClick={step.onClick}
                  className={`ed-onboard-step ${isCurrent ? "current" : ""}`}
                  data-testid={`onboard-step-${step.id}`}
                >
                  <span className="flex items-center gap-2 min-w-0 flex-1">
                    <span className={`ed-step-icon ${step.done ? "done" : ""}`}>
                      {step.done ? <CheckZipIcon /> : idx + 1}
                    </span>
                    <span className="flex flex-col min-w-0 text-left">
                      <span
                        className="text-[14px] leading-[20px] font-medium truncate"
                        style={{ color: "var(--ed-text)" }}
                      >
                        {step.title}
                      </span>
                      <span
                        className="text-[14px] leading-[20px] truncate"
                        style={{ color: "var(--ed-muted)" }}
                      >
                        {step.sub}
                      </span>
                    </span>
                  </span>
                  {isCurrent && (
                    <span className="flex items-center justify-center w-8 h-8 shrink-0" style={{ color: "var(--ed-muted)" }}>
                      <ChevronRightZipIcon size={18} />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      {/* 2. Filter & Search Bar */}
      <section className="ed-filter-row" ref={campaignsAnchorRef}>
        {/* done by freebuff: All plus one niche dropdown, built from the shared list */}
        <div className="ed-cat-tabs" role="group" aria-label="Filter by niche">
          <button
            type="button"
            onClick={() => {
              setNicheFilter("ALL");
              setFeaturedPage(0);
            }}
            aria-pressed={nicheFilter === "ALL"}
            className={`ed-cat-tab ${nicheFilter === "ALL" ? "active" : ""}`}
            data-testid="discover-cat-all"
          >
            All
          </button>
          <select
            value={nicheFilter === "ALL" ? "ALL" : nicheFilter}
            onChange={(e) => {
              setNicheFilter(e.target.value);
              setFeaturedPage(0);
            }}
            className="ed-select"
            style={{ minWidth: 160 }}
            aria-label="Filter by niche"
            data-testid="discover-niche-select"
          >
            <option value="ALL">Niches</option>
            {NICHES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-4 flex-wrap min-w-0">
          <div className="ed-plat-group" role="group" aria-label="Filter by platform">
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
              placeholder="Search campaigns"
              className="ed-search-input"
              aria-label="Search campaigns"
              data-testid="discover-search"
            />
          </div>
        </div>
      </section>

      {/* 3. Featured Carousel (with exact ambient blurred cover backdrop) */}
      {visibleFeatured.length > 0 && (
        <section className="flex flex-col gap-4" data-testid="featured-campaigns-section">
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] leading-[24px] font-bold" style={{ color: "var(--ed-text)" }}>
                Featured
              </h2>
              {featuredPages > 1 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFeaturedPage((p) => (p - 1 + featuredPages) % featuredPages)}
                    className="ed-icon-btn"
                    aria-label="Previous featured campaigns"
                  >
                    <ChevronLeftZipIcon />
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeaturedPage((p) => (p + 1) % featuredPages)}
                    className="ed-icon-btn"
                    aria-label="Next featured campaigns"
                  >
                    <ChevronRightZipIcon />
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {visibleFeatured.map((c) => {
                const progress = Math.min(100, Math.max(0, Number(c.progress_percentage ?? 0)));
                const leftInr = remainingBudget(c);
                const isSaved = bookmarks.includes(c.campaign_id);
                const thumb = extractYtThumb(c);

                return (
                  <article
                    key={c.campaign_id}
                    className="ed-featured-card"
                    data-testid={`featured-camp-${c.campaign_id}`}
                  >
                    {/* Ambient Blurred Backdrop from zip */}
                    <div aria-hidden="true" className="ed-featured-ambient">
                      {thumb ? (
                        <img src={thumb} alt="" className="ed-featured-ambient-img" />
                      ) : (
                        <div
                          className="ed-featured-ambient-img"
                          style={{
                            background: "radial-gradient(circle at 22% 28%, #7c9cff 0%, #4c6ef5 42%, #1d2754 100%)",
                          }}
                        />
                      )}
                      <div className="ed-featured-ambient-overlay" />
                    </div>

                    <Link to={`/app/campaigns/${c.campaign_id}`} className="shrink-0">
                      <CoverArt campaign={c} size="featured" />
                    </Link>

                    <div className="flex min-w-0 flex-1 flex-col justify-end gap-6">
                      <div className="flex flex-col gap-3 pr-8">
                        <p className="text-[14px] leading-[20px] truncate" style={{ color: "var(--ed-on-media-subtle)" }}>
                          {(c.content_type || "Shorts").replace("_", " ")} · {timeAgo(c.created_at || c.start_date)}
                        </p>
                        <h3 className="text-[24px] leading-[32px] font-bold line-clamp-2 break-words" style={{ color: "#ffffff" }}>
                          {c.title}
                        </h3>
                      </div>

                      <div className="flex flex-col gap-3">
                        <div className="flex items-end justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5" style={{ color: "#ffffff" }}>
                            <YouTubeZipIcon className="w-5 h-5 shrink-0" />
                          </span>
                          <div className="flex flex-col items-end whitespace-nowrap text-right">
                            <span className="text-[20px] leading-[28px] font-bold" style={{ color: "#ffffff" }}>
                              ₹{fmtInr(c.bounty_pool)}
                            </span>
                            <span className="text-[14px] leading-[20px]" style={{ color: "var(--ed-on-media-subtle)" }}>
                              ₹{Number(c.ocv_value || 0.1).toFixed(2)} / OCV
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-col gap-2">
                          <div className="ed-progress-track on-media" aria-hidden="true">
                            <div className="ed-progress-fill" style={{ width: `${Math.max(progress, 3)}%` }} />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[14px] leading-[20px] font-medium" style={{ color: "#ffffff" }}>
                              ₹{fmtInr(leftInr)} left
                            </p>
                            <Link
                              to={`/app/campaigns/${c.campaign_id}`}
                              className="inline-flex items-center gap-2 text-[14px] leading-[20px] font-medium hover:underline"
                              style={{ color: "#ffffff" }}
                            >
                              <span>View campaign</span>
                              <ChevronRightZipIcon />
                            </Link>
                          </div>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => toggleBookmark(e, c.campaign_id)}
                      className={`ed-bookmark-btn on-media absolute right-4 top-4 z-10 ${isSaved ? "saved" : ""}`}
                      aria-label={isSaved ? "Remove bookmark" : "Save to My Campaigns"}
                      aria-pressed={isSaved}
                    >
                      <BookmarkZipIcon filled={isSaved} />
                    </button>
                  </article>
                );
              })}
            </div>
          </div>

          {featuredPages > 1 && (
            <div className="flex items-center justify-center gap-1.5" aria-hidden="true">
              {Array.from({ length: featuredPages }).map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setFeaturedPage(idx)}
                  aria-label={`Featured page ${idx + 1}`}
                  className={`ed-dot ${idx === safeFeaturedPage ? "active" : ""}`}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* 4. For You Horizontal Row */}
      {forYouList.length > 0 && (
        <section className="flex flex-col gap-3 pt-1" data-testid="for-you-section">
          <h2 className="text-[16px] leading-[24px] font-bold" style={{ color: "var(--ed-text)" }}>
            For You
          </h2>
          <ul className="flex gap-4 overflow-x-auto overscroll-x-contain ed-no-scrollbar p-1 -m-1">
            {forYouList.map((c) => (
              <li key={c.campaign_id} className="shrink-0" style={{ width: 276 }}>
                <CompactCampaignCard
                  c={c}
                  isSaved={bookmarks.includes(c.campaign_id)}
                  onBookmark={(e) => toggleBookmark(e, c.campaign_id)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 5. All Campaigns Grid */}
      <section className="flex flex-col gap-4 pt-1" data-testid="all-campaigns-section">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <h2 className="text-[16px] leading-[24px] font-bold inline-flex items-center gap-2" style={{ color: "var(--ed-text)" }}>
            <span>All campaigns</span>
            <span className="ed-count-pill">{filteredCampaigns.length}</span>
          </h2>

          <div className="flex items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="ed-select"
              style={{ minWidth: 160 }}
              aria-label="Sort campaigns"
            >
              <option value="popular">Sort by: Popular</option>
              <option value="pool">Sort by: Highest Pool</option>
              <option value="newest">Sort by: Newest</option>
            </select>
          </div>
        </div>

        {filteredCampaigns.length === 0 ? (
          <div className="ed-empty-card" data-testid="empty-state">
            <p className="text-[15px] font-semibold">No matching campaigns right now</p>
            <p className="text-[13px] mt-1" style={{ color: "var(--ed-muted)" }}>
              Try clearing your filters or check back soon for new creator drops.
            </p>
            {(platform !== "ALL" || nicheFilter !== "ALL" || search) && (
              <button
                type="button"
                className="ed-btn-ghost mt-4"
                onClick={() => {
                  setPlatform("ALL");
                  setNicheFilter("ALL");
                  setSearch("");
                }}
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {filteredCampaigns.map((c) => (
              <CompactCampaignCard
                key={c.campaign_id}
                c={c}
                isSaved={bookmarks.includes(c.campaign_id)}
                onBookmark={(e) => toggleBookmark(e, c.campaign_id)}
                testId={`camp-card-${c.campaign_id}`}
              />
            ))}
          </div>
        )}
      </section>

      {/* Setup complete celebration (done by freebuff) */}
      {showCelebration && (
        <div
          className="ed-celebrate-overlay"
          onClick={() => setShowCelebration(false)}
          data-testid="setup-complete-popup"
        >
          <div
            className="ed-celebrate-card"
            role="dialog"
            aria-modal="true"
            aria-label="Setup complete"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ed-celebrate-confetti" aria-hidden="true">
              {CONFETTI.map((piece, i) => (
                <span
                  key={i}
                  className="ed-confetti-piece"
                  style={{
                    left: `${piece.left}%`,
                    background: piece.color,
                    animationDelay: `${piece.delay}s`,
                    transform: `rotate(${piece.rot}deg)`,
                  }}
                />
              ))}
            </div>
            <span className="ed-celebrate-badge">
              <CheckZipIcon />
            </span>
            <h2 className="text-[18px] leading-[26px] font-bold" style={{ color: "var(--ed-text)" }}>
              You&apos;re all set!
            </h2>
            <p className="text-[13px] leading-[19px]" style={{ color: "var(--ed-muted)" }}>
              All 4 setup steps are complete. Pick a campaign and start earning from your clips.
            </p>
            <button
              type="button"
              className="ed-btn-cobalt w-full"
              onClick={() => setShowCelebration(false)}
              data-testid="setup-complete-close"
            >
              Start earning
            </button>
          </div>
        </div>
      )}

      {/* Pick Niches Modal */}
      {showNichesModal && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={() => setShowNichesModal(false)}
        >
          <div className="ed-card w-full max-w-md space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">Pick your niches</h2>
                <p className="text-xs mt-0.5" style={{ color: "var(--ed-muted)" }}>
                  We&apos;ll prioritize matching campaigns in your For You feed.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNichesModal(false)}
                className="ed-icon-btn"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {NICHES.map((niche) => {
                const active = selectedNiches.includes(niche);
                return (
                  <button
                    key={niche}
                    type="button"
                    onClick={() => toggleNicheChoice(niche)}
                    className="px-3 py-1.5 rounded-full text-xs font-medium transition-colors"
                    style={{
                      background: active ? "var(--ed-cobalt)" : "var(--ed-elevated)",
                      color: active ? "#fff" : "var(--ed-text)",
                      border: `1px solid ${active ? "var(--ed-cobalt)" : "var(--ed-border)"}`,
                    }}
                  >
                    {niche}
                  </button>
                );
              })}
              {/* done by freebuff: keep older saved niches visible and removable */}
              {selectedNiches
                .filter((n) => !NICHES.includes(n))
                .map((niche) => (
                  <button
                    key={niche}
                    type="button"
                    onClick={() => toggleNicheChoice(niche)}
                    className="px-3 py-1.5 rounded-full text-xs font-medium transition-colors"
                    style={{
                      background: "var(--ed-elevated)",
                      color: "var(--ed-muted)",
                      border: "1px dashed var(--ed-border)",
                    }}
                    title="Saved niche. Click to remove."
                  >
                    {niche} ×
                  </button>
                ))}
            </div>

            {nicheError && (
              <p className="text-xs" style={{ color: "var(--ed-danger)" }}>
                {nicheError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="ed-btn-ghost" onClick={() => setShowNichesModal(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="ed-btn-cobalt"
                disabled={savingNiches}
                onClick={saveNiches}
              >
                {savingNiches ? "Saving…" : "Save niches"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const CompactCampaignCard = ({ c, isSaved, onBookmark, testId }) => {
  const progress = Math.min(100, Math.max(0, Number(c.progress_percentage ?? 0)));
  const leftInr = remainingBudget(c);

  return (
    <div className="ed-camp-card-wrap">
      <Link
        to={`/app/campaigns/${c.campaign_id}`}
        className="ed-camp-card"
        data-testid={testId}
      >
        <span className="flex items-start gap-3 w-full">
          <CoverArt campaign={c} size="compact" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5 pt-1 pr-7">
            <span className="text-[12px] leading-[16px] truncate" style={{ color: "var(--ed-muted)" }}>
              {(c.content_type || "Shorts").replace("_", " ")} · {timeAgo(c.created_at || c.start_date)}
            </span>
            <span
              className="text-[14px] leading-[20px] font-medium line-clamp-3 break-words"
              style={{ color: "var(--ed-text)" }}
              title={c.title}
            >
              {c.title}
            </span>
          </span>
        </span>

        <span className="flex flex-col gap-3 w-full">
          <span className="flex items-end justify-between gap-2 w-full">
            <span className="inline-flex items-center gap-1.5" style={{ color: "var(--ed-text)" }}>
              <YouTubeZipIcon className="w-5 h-5 shrink-0" />
            </span>
            <span className="flex flex-col items-end whitespace-nowrap text-right">
              <span className="text-[16px] leading-[24px] font-medium" style={{ color: "var(--ed-text)" }}>
                ₹{fmtInr(c.bounty_pool)}
              </span>
              <span className="text-[12px] leading-[16px]" style={{ color: "var(--ed-muted)" }}>
                ₹{Number(c.ocv_value || 0.1).toFixed(2)} / OCV
              </span>
            </span>
          </span>

          <span className="flex flex-col gap-1 w-full">
            <span className="ed-progress-track" aria-hidden="true">
              <span className="ed-progress-fill" style={{ width: `${Math.max(progress, 3)}%` }} />
            </span>
            <span className="text-[12px] leading-[16px]" style={{ color: "var(--ed-text)" }}>
              ₹{fmtInr(leftInr)} left
            </span>
          </span>
        </span>
      </Link>

      <button
        type="button"
        onClick={onBookmark}
        className={`ed-bookmark-btn absolute right-2 top-2 z-10 ${isSaved ? "saved" : ""}`}
        aria-label={isSaved ? "Remove bookmark" : "Save to My Campaigns"}
        aria-pressed={isSaved}
      >
        <BookmarkZipIcon filled={isSaved} />
      </button>
    </div>
  );
};
