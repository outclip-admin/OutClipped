import React, { useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  User,
  ShieldCheck,
  Trophy,
  Calculator,
  BookOpen,
  MessageCircle,
  LogOut,
  Menu,
  X,
  Copy,
  Check,
  Banknote,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { getEarnings, previewOcv } from "@/lib/api";
import { NotificationsCenter } from "@/components/NotificationsCenter";
import "@/styles/editor-theme.css";

const THEME_KEY = "outclipped_editor_theme";

/* Exact 5-piece clapperboard mark from miromiro-clipster.com-page-tailwind.zip */
const ClapperMark = ({ width = 20.6, height = 22.4, className = "" }) => (
  <svg
    width={width}
    height={height}
    viewBox="0 0 20.6166 22.42"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path d="M20.6164 22.42H0V11.6602H20.6164V22.42Z" fill="currentColor" />
    <path d="M8.05638 9.86779H0V6.11097H12.2336L8.05638 9.86779Z" fill="currentColor" />
    <path d="M20.6164 9.86779H10.9689L15.1056 6.11097H20.6164V9.86779Z" fill="currentColor" />
    <path d="M12.3517 4.52192L6.66102 5.65896H0V3.59978L8.17549 2.08643L12.3517 4.52192Z" fill="currentColor" />
    <path d="M20.6166 2.88988L15.0632 3.89644L10.9999 1.4948L19.5122 0L20.6166 2.88988Z" fill="currentColor" />
  </svg>
);

const CollapseIcon = ({ rotated = false }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    style={{ transform: rotated ? "rotate(180deg)" : "none", transition: "transform 0.15s ease" }}
    aria-hidden="true"
  >
    <path
      d="M9.6084 5.9873C9.79914 5.79688 10.1081 5.79679 10.2988 5.9873C10.4896 6.17807 10.4896 6.48794 10.2988 6.67871L8.97754 8L10.2988 9.32129C10.4895 9.51207 10.4896 9.82099 10.2988 10.0117C10.2034 10.1071 10.0781 10.1543 9.95312 10.1543C9.82835 10.1542 9.70367 10.1069 9.6084 10.0117L7.94141 8.34473C7.7508 8.15395 7.7507 7.84501 7.94141 7.6543L9.6084 5.9873Z"
      fill="currentColor"
    />
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M9.95312 1C13.4902 1 14.9999 2.50858 15 6.0459V9.95312C15 13.4906 13.4903 15 9.95312 15H6.04688C5.84921 15 5.65969 14.9929 5.47461 14.9834C5.44795 14.9879 5.42342 15 5.39551 15C5.33533 15 5.27882 14.9857 5.22559 14.9658C2.27799 14.7364 1 13.2019 1 9.95312V6.0459C1.00007 2.79731 2.27807 1.26357 5.22559 1.03418C5.27888 1.01423 5.33526 1 5.39551 1C5.42342 1.00004 5.44795 1.0111 5.47461 1.01562C5.65969 1.0061 5.84921 1 6.04688 1H9.95312ZM6.04688 1.97656C5.99038 1.97656 5.93893 1.97971 5.88379 1.98047V14.0195C5.93893 14.0203 5.99038 14.0225 6.04688 14.0225H9.95312C12.9578 14.0225 14.0234 12.9578 14.0234 9.95312V6.0459C14.0234 3.04148 12.9577 1.97656 9.95312 1.97656H6.04688ZM4.90723 2.04297C2.77028 2.31254 1.97662 3.45925 1.97656 6.0459V9.95312C1.97656 12.54 2.7702 13.6865 4.90723 13.9561V2.04297Z"
      fill="currentColor"
    />
  </svg>
);

const DiscoverIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path fillRule="evenodd" clipRule="evenodd" d="M12.0013 7.9957C14.2122 7.99637 16.0047 9.78954 16.0047 12.0006C16.0044 14.2114 14.212 16.0033 12.0013 16.004C9.79005 16.004 7.99678 14.2118 7.99643 12.0006C7.99646 9.78913 9.78985 7.9957 12.0013 7.9957ZM12.0013 9.4957C10.6183 9.4957 9.49646 10.6176 9.49643 12.0006C9.49678 13.3833 10.6185 14.504 12.0013 14.504C13.3836 14.5033 14.5044 13.3829 14.5047 12.0006C14.5047 10.618 13.3838 9.49637 12.0013 9.4957Z" />
    <path fillRule="evenodd" clipRule="evenodd" d="M17.2103 2.06748C18.7703 1.67751 20.2008 1.92914 21.1361 2.86435C22.0713 3.79961 22.3229 5.23021 21.933 6.79013L19.617 16.0318C19.4088 16.8643 18.8957 17.6584 18.2723 18.2818C17.6489 18.9053 16.8548 19.4183 16.0223 19.6266L6.7894 21.9322C5.22613 22.3216 3.79373 22.0728 2.85922 21.1368C1.92493 20.2009 1.67853 18.7697 2.06821 17.211L4.38266 7.97812C4.59057 7.14228 5.10109 6.34864 5.72445 5.72519C6.34824 5.10144 7.14246 4.58965 7.97885 4.38193L17.2103 2.06748ZM20.0755 3.9249C19.6838 3.53325 19.0044 3.28456 18.0174 3.43418L17.575 3.52353L8.34213 5.83799C7.83053 5.96501 7.26522 6.30556 6.785 6.78574C6.30496 7.26586 5.96576 7.82991 5.83871 8.3414L5.83725 8.34287L3.52279 17.5758C3.21552 18.8057 3.47508 19.6292 3.92123 20.0763C4.36734 20.5231 5.191 20.7854 6.42612 20.4776L15.6576 18.172L15.8509 18.1148C16.3045 17.958 16.7894 17.6437 17.2118 17.2213C17.6946 16.7384 18.0359 16.1733 18.1624 15.6671L20.4769 6.42539L20.5663 5.98301C20.7159 4.996 20.4672 4.31661 20.0755 3.9249Z" />
  </svg>
);

const MegaphoneZipIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path fillRule="evenodd" clipRule="evenodd" d="M11.7627 2.18071C12.3462 1.70082 13.0451 1.53468 13.7224 1.69106C14.3996 1.84744 14.9626 2.29606 15.2549 2.93132L20.2697 13.6793C20.5619 14.3048 20.5512 15.0242 20.2277 15.6497C19.9041 16.2644 19.3412 16.7023 18.6531 16.8274L11.2694 17.4231L12.3472 19.737C12.5143 20.0918 12.5349 20.4876 12.399 20.8522C12.2632 21.2167 11.9924 21.509 11.6376 21.6761L10.2195 22.3329C10.0211 22.4267 9.8129 22.4687 9.60474 22.4687V22.5C9.43762 22.5 9.2607 22.4687 9.10433 22.4062C8.7398 22.2703 8.44756 21.9996 8.28042 21.6448L6.84468 18.562L5.75786 19.0714C5.5184 19.1858 5.2682 19.2386 5.018 19.2386L5.02777 19.2161C4.36024 19.2161 3.72497 18.8408 3.43272 18.2045L0.961957 12.8984C0.763556 12.4713 0.743038 12.0022 0.899406 11.5536C1.05578 11.1157 1.3793 10.7609 1.80639 10.5635L4.38149 9.35721L11.7627 2.18071ZM8.52916 17.8326L8.2941 17.883L8.2533 17.902L9.64579 20.8952L10.8861 20.3215L9.62136 17.6156L8.52916 17.8326ZM2.47393 11.9817C2.39086 12.0237 2.33808 12.1586 2.3801 12.2426L4.85087 17.5487C4.8929 17.6318 5.02776 17.6845 5.11182 17.6425L6.84981 16.8294C6.86442 16.8217 6.87935 16.8146 6.89452 16.8079L7.05017 16.7343L4.41301 11.0747L2.47393 11.9817ZM13.3676 3.20303C13.1692 3.161 12.9502 3.20303 12.7939 3.33888L5.73635 10.2087L8.53575 16.2146L9.92825 15.9419C10.0042 15.9285 10.0801 15.9267 10.154 15.9343L18.444 15.2656C18.5691 15.2343 18.7362 15.1092 18.83 14.9216C18.9239 14.7339 18.9346 14.515 18.8408 14.3273L13.8367 3.57834C13.7536 3.39069 13.5757 3.25483 13.3676 3.20303Z" />
    <path d="M20.3117 11.2936C20.4573 10.887 20.9059 10.6789 21.3125 10.8245L22.6886 11.3249C23.0952 11.4705 23.3034 11.9191 23.1578 12.3257C23.0434 12.6384 22.7404 12.8368 22.4277 12.8369V12.8466C22.3339 12.8466 22.2508 12.8359 22.157 12.7948L20.7808 12.2944C20.3743 12.1488 20.1661 11.7002 20.3117 11.2936Z" />
    <path d="M21.5832 5.65327C21.9791 5.46563 22.4384 5.64252 22.6261 6.02857C22.8137 6.42439 22.6368 6.88376 22.2508 7.07142L20.9265 7.68617C20.8219 7.73797 20.7075 7.75947 20.5932 7.75948H20.5922C20.3 7.75948 20.0185 7.59234 19.8836 7.31087C19.696 6.91505 19.8729 6.45568 20.2589 6.26803L21.5832 5.65327Z" />
    <path d="M17.1314 2.01554C17.277 1.60896 17.7256 1.40079 18.1322 1.54641C18.5388 1.69204 18.7469 2.14065 18.6013 2.54722L18.1009 3.92334C17.9866 4.23609 17.6836 4.43449 17.3708 4.4345V4.44428C17.2878 4.44428 17.1939 4.43352 17.1001 4.39248C16.6935 4.24685 16.4854 3.79824 16.631 3.39166L17.1314 2.01554Z" />
  </svg>
);

const WalletZipIcon = () => (
  <svg width="24" height="24" viewBox="0 0 16 16" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M9.33398 7.50027C9.60982 7.50063 9.83398 7.72435 9.83398 8.00027C9.83384 8.27607 9.60973 8.49992 9.33398 8.50027H4.66699C4.39094 8.50027 4.16714 8.27629 4.16699 8.00027C4.16699 7.72413 4.39085 7.50027 4.66699 7.50027H9.33398Z" />
    <path fillRule="evenodd" clipRule="evenodd" d="M8.00977 0.979767C9.16475 0.542309 10.4001 1.3985 10.4004 2.63309V4.66629H11.8271C13.4829 4.66656 14.8338 6.01732 14.834 7.67313V8.23465C15.2486 8.41797 15.5388 8.82916 15.5391 9.31277V10.6868C15.5389 11.1703 15.2483 11.5804 14.834 11.7639V12.1595C14.834 13.8154 13.4831 15.166 11.8271 15.1663H4.17383C2.51769 15.1663 1.16699 13.8156 1.16699 12.1595V5.22684C1.16714 4.22677 1.78155 3.33267 2.7168 2.97879L8.00977 0.979767ZM4.17383 5.66629C3.07009 5.66629 2.16719 6.56944 2.16699 7.67313V12.1595C2.16699 13.2633 3.06997 14.1663 4.17383 14.1663H11.8271C12.9308 14.166 13.834 13.2631 13.834 12.1595V11.8665H13.0664C12.8503 11.8664 12.6362 11.8285 12.4326 11.76C12.3891 11.7454 12.3461 11.7297 12.3037 11.7122C12.1286 11.6399 11.9642 11.5437 11.8164 11.4261C11.7449 11.3691 11.678 11.307 11.6152 11.2405C11.5473 11.1685 11.4836 11.0924 11.4277 11.01C11.4113 10.9858 11.3971 10.96 11.3818 10.9348C11.3363 10.86 11.2942 10.7825 11.2598 10.7005C11.19 10.5342 11.144 10.3535 11.1279 10.1614L11.1289 10.1604C11.1264 10.133 11.1273 10.1056 11.126 10.0784C11.1103 9.74567 11.1826 9.42844 11.3262 9.15067C11.4163 8.97568 11.5326 8.81584 11.6719 8.67899C11.757 8.59218 11.8506 8.51494 11.9502 8.44754C12.05 8.38002 12.1561 8.32219 12.2676 8.27567C12.3233 8.25239 12.3804 8.23188 12.4385 8.21414C12.5546 8.17871 12.6753 8.15506 12.7988 8.14285C12.8606 8.13673 12.9232 8.13311 12.9863 8.13309H13.834V7.67313C13.8338 6.5696 12.9307 5.66656 11.8271 5.66629H4.17383ZM12.8984 9.13797C12.6958 9.15792 12.5176 9.24586 12.3848 9.38211L12.376 9.3909C12.221 9.54231 12.1259 9.75019 12.1211 9.97488L12.125 10.0725V10.0784C12.1604 10.5016 12.5681 10.8665 13.0674 10.8665H14.3555C14.4664 10.8623 14.5389 10.777 14.5391 10.6868V9.31277C14.5388 9.24507 14.4981 9.17961 14.4307 9.14969L14.3555 9.13309H12.9873L12.8984 9.13797ZM9.40039 2.63309C9.40009 2.09514 8.86209 1.72596 8.36426 1.91434L3.07031 3.91434C2.52597 4.12046 2.16714 4.64065 2.16699 5.22684V5.44168C2.70011 4.96179 3.40293 4.66629 4.17383 4.66629H9.40039V2.63309Z" />
  </svg>
);

/* Exact 3D Referral Coin from assets/images/referral-coin.svg recolored from pink to Cobalt */
const ReferralCoinSvg = () => (
  <svg width="24" height="24" viewBox="0 0 46 46" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className="shrink-0">
    <g>
      <g filter="url(#ed_coin_shadow)">
        <circle cx="23" cy="22" r="21.5" fill="url(#ed_coin_rim)" stroke="#9BB2FF" />
      </g>
      <circle cx="23" cy="22" r="17" fill="url(#ed_coin_ring)" />
      <circle cx="23" cy="22" r="14.5" fill="url(#ed_coin_face)" />
      <path
        d="M26.7702 14.0406C27.4923 14.0406 28.1848 14.3278 28.6954 14.8384C29.2058 15.3489 29.4931 16.0416 29.4932 16.7636C29.4931 17.2871 29.342 17.7952 29.0644 18.2298H29.9121C30.7219 18.2298 31.3783 18.8862 31.3783 19.696V20.9527C31.3783 21.7625 30.7219 22.4189 29.9121 22.4189H29.7026V27.6553C29.7026 28.9278 28.6711 29.9594 27.3986 29.9594H18.6014C17.3289 29.9594 16.2974 28.9279 16.2974 27.6553V22.4189H16.0879C15.2782 22.4189 14.6217 21.7625 14.6217 20.9527V19.696C14.6217 18.8862 15.2782 18.2298 16.0879 18.2298H16.9356C16.658 17.7952 16.5069 17.2871 16.5068 16.7636C16.5069 16.0416 16.7941 15.3489 17.3046 14.8384C17.8152 14.3278 18.5077 14.0406 19.2298 14.0406V14.0423C20.2588 14.0282 21.2104 14.5304 21.9699 15.3743C22.3709 15.8198 22.7159 16.3568 23 16.9591C23.2841 16.3568 23.6291 15.8198 24.0301 15.3743C24.7896 14.5304 25.7412 14.0282 26.7702 14.0423V14.0406ZM17.5541 27.6553C17.5541 28.2338 18.023 28.7026 18.6014 28.7026H22.3716V22.4189H17.5541V27.6553ZM23.6284 28.7026H27.3986C27.977 28.7026 28.4459 28.2338 28.4459 27.6553V22.4189H23.6284V28.7026ZM16.0879 19.4865C15.9722 19.4865 15.8785 19.5803 15.8785 19.696V20.9527C15.8785 21.0684 15.9722 21.1622 16.0879 21.1622H22.3716V19.4865H16.0879ZM23.6284 21.1622H29.9121C30.0278 21.1622 30.1215 21.0684 30.1215 20.9527V19.696C30.1215 19.5803 30.0278 19.4865 29.9121 19.4865H23.6284V21.1622ZM26.7596 15.2974C26.1762 15.2873 25.5474 15.5677 24.9645 16.2154C24.5135 16.7166 24.1251 17.4042 23.8395 18.2298H26.7702C27.1588 18.2298 27.5319 18.0758 27.8069 17.801C28.0817 17.5261 28.2363 17.1523 28.2364 16.7636C28.2363 16.3749 28.0816 16.0018 27.8069 15.7269C27.5319 15.4521 27.1589 15.2974 26.7702 15.2974H26.7596ZM19.2298 15.2982C18.841 15.2982 18.4681 15.4521 18.1931 15.7269C17.9184 16.0018 17.7637 16.3749 17.7636 16.7636C17.7637 17.1523 17.9182 17.5262 18.1931 17.801C18.468 18.0757 18.8411 18.2298 19.2298 18.2298H22.1605C21.8749 17.4042 21.4865 16.7166 21.0355 16.2154C20.4526 15.5677 19.8238 15.2873 19.2404 15.2974L19.2298 15.2982Z"
        fillRule="evenodd"
        clipRule="evenodd"
        fill="#1E338A"
      />
    </g>
    <defs>
      <filter id="ed_coin_shadow" x="0" y="0" width="46" height="46" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
        <feFlood floodOpacity="0" result="BackgroundImageFix" />
        <feColorMatrix in="SourceAlpha" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0" result="hardAlpha" />
        <feOffset dy="1" />
        <feGaussianBlur stdDeviation="0.5" />
        <feComposite in2="hardAlpha" operator="out" />
        <feColorMatrix type="matrix" values="0 0 0 0 0.0784314 0 0 0 0 0.0784314 0 0 0 0 0.0784314 0 0 0 0.15 0" />
        <feBlend mode="normal" in2="BackgroundImageFix" result="effect1_dropShadow" />
        <feBlend mode="normal" in="SourceGraphic" in2="effect1_dropShadow" result="shape" />
      </filter>
      <linearGradient id="ed_coin_rim" x1="7.28571" y1="6.28571" x2="38.7143" y2="37.7143" gradientUnits="userSpaceOnUse">
        <stop stopColor="#9BB2FF" />
        <stop offset="0.5" stopColor="#4C6EF5" />
        <stop offset="1" stopColor="#1E338A" />
      </linearGradient>
      <linearGradient id="ed_coin_ring" x1="10.8571" y1="9.85714" x2="35.1429" y2="34.1429" gradientUnits="userSpaceOnUse">
        <stop stopColor="#1E338A" />
        <stop offset="1" stopColor="#9BB2FF" />
      </linearGradient>
      <linearGradient id="ed_coin_face" x1="12.6429" y1="11.6429" x2="33.3571" y2="32.3571" gradientUnits="userSpaceOnUse">
        <stop stopColor="#9BB2FF" />
        <stop offset="1" stopColor="#4C6EF5" />
      </linearGradient>
    </defs>
  </svg>
);

const MoonZipIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className="shrink-0">
    <path fillRule="evenodd" clipRule="evenodd" d="M11.1515 2.40272C11.3876 2.38084 11.6143 2.50059 11.7302 2.7074C11.846 2.91423 11.8296 3.16935 11.6877 3.35926C10.7675 4.59083 10.3221 6.11343 10.4323 7.64686C10.5427 9.18045 11.2011 10.6245 12.2883 11.7118C13.3754 12.7989 14.8197 13.4573 16.3532 13.5678C17.8865 13.6779 19.4093 13.2325 20.6408 12.3124C20.8305 12.1706 21.0859 12.1529 21.2927 12.2684C21.4993 12.3842 21.6189 12.6112 21.5973 12.8471C21.4291 14.6622 20.7467 16.3929 19.6315 17.8348C18.5162 19.2766 17.013 20.3725 15.2985 20.9916C13.5838 21.6106 11.7267 21.7283 9.94744 21.3314C8.16842 20.9344 6.53862 20.0392 5.24968 18.7504C3.96059 17.4612 3.06554 15.8305 2.66863 14.0512C2.2719 12.272 2.38951 10.4161 3.00847 8.70154C3.62751 6.9872 4.72216 5.48387 6.16374 4.36854C7.60563 3.2533 9.3365 2.57111 11.1515 2.40272ZM10.0046 3.81336C8.88109 4.09379 7.82233 4.60372 6.8991 5.31776C5.63754 6.29369 4.67812 7.60859 4.1364 9.10877C3.59481 10.6091 3.49185 12.2336 3.83904 13.7904C4.18634 15.3473 4.96989 16.7742 6.09783 17.9022C7.22574 19.0301 8.65285 19.8137 10.2096 20.161C11.7662 20.5081 13.3898 20.4036 14.8898 19.8622C16.3901 19.3205 17.7063 18.3626 18.6823 17.101C19.3971 16.1767 19.905 15.116 20.1852 13.9911C18.9785 14.5895 17.6267 14.8623 16.2668 14.7645C14.4455 14.6334 12.7313 13.8511 11.4401 12.5599C10.1489 11.2687 9.3666 9.55464 9.23552 7.73328C9.13772 6.37344 9.40636 5.02008 10.0046 3.81336Z" />
  </svg>
);

const ChevronZipIcon = ({ rotated = false }) => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    style={{
      color: "var(--ed-muted)",
      transform: rotated ? "rotate(180deg)" : "none",
      transition: "transform 0.15s cubic-bezier(0.4, 0, 0.2, 1)",
    }}
    className="shrink-0"
    aria-hidden="true"
  >
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M2.95371 5.6746C3.13342 5.46494 3.44907 5.44066 3.65873 5.62037L8 9.34146L12.3413 5.62037C12.5509 5.44066 12.8666 5.46494 13.0463 5.6746C13.226 5.88427 13.2017 6.19992 12.9921 6.37963L8.3254 10.3796C8.13815 10.5401 7.86185 10.5401 7.6746 10.3796L3.00794 6.37963C2.79827 6.19992 2.77399 5.88427 2.95371 5.6746Z"
      fill="currentColor"
    />
  </svg>
);

const fmtInrPill = (value) => {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return "0";
  return Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.round(num));
};

const getPageTitle = (pathname) => {
  if (pathname.startsWith("/app/my-campaigns")) return "My Campaigns";
  if (pathname.startsWith("/app/earnings")) return "Balance";
  if (
    pathname.startsWith("/app/profile") ||
    pathname.startsWith("/talent/") ||
    pathname.startsWith("/u/") ||
    pathname.startsWith("/profile/")
  ) {
    return "Profile";
  }
  if (pathname.startsWith("/app/social-verification")) return "Connected Accounts";
  if (pathname.startsWith("/app/leaderboard")) return "Leaderboard";
  if (pathname.startsWith("/app/resources")) return "Resources";
  if (pathname.startsWith("/app/contact")) return "Contact & Support";
  if (pathname.includes("/submissions")) return "Submissions";
  if (/^\/(?:app\/)?campaigns\/[^/]+/.test(pathname)) return "Campaign";
  return "Discover";
};

export const EditorLayout = ({ children }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const menuRef = useRef(null);

  const [isDark, setIsDark] = useState(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      return saved === null ? true : saved === "dark";
    } catch {
      return true;
    }
  });
  // done by freebuff: keep sidebar collapsed state between tab changes
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("outclipped_editor_sidebar_collapsed") === "1"
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  // done by freebuff: promo card starts as a small bar, opens on click
  const [promoExpanded, setPromoExpanded] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [showOcvCalc, setShowOcvCalc] = useState(false);
  const [balanceInr, setBalanceInr] = useState(0);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(THEME_KEY, next ? "dark" : "light");
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    let active = true;
    getEarnings()
      .then((res) => {
        if (!active || !res) return;
        const readyTotal = Number(
          res.ready_for_payout_total ??
            (Array.isArray(res.ready_for_payout)
              ? res.ready_for_payout.reduce((s, r) => s + Number(r.amount_inr || 0), 0)
              : 0)
        );
        setBalanceInr(readyTotal);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [location.pathname]);

  useEffect(() => {
    setMobileOpen(false);
    setUserMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const onDocClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setUserMenuOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [userMenuOpen]);

  const isDiscoverActive =
    location.pathname === "/app/dashboard" ||
    location.pathname === "/app/campaigns" ||
    location.pathname === "/campaigns" ||
    /^\/(?:app\/)?campaigns\/[^/]+/.test(location.pathname);

  const displayName = user?.username || user?.display_name || user?.name || "Editor";
  const initial = (displayName[0] || "E").toUpperCase();
  const inviteUrl = user?.username
    ? `${window.location.origin}/talent/${user.username}`
    : window.location.origin;

  const copyInvite = () => {
    navigator.clipboard
      .writeText(inviteUrl)
      .then(() => {
        setCopiedInvite(true);
        setTimeout(() => setCopiedInvite(false), 2000);
      })
      .catch(() => {});
  };

  return (
    <div className={`editor-portal ${isDark ? "dark" : ""}`}>
      <div className="ed-shell">
        {mobileOpen && (
          <div
            className="fixed inset-0 bg-black/60 z-30 lg:hidden"
            onClick={() => setMobileOpen(false)}
          />
        )}

        <aside
          className={`ed-sidebar ${collapsed ? "collapsed" : ""} ${mobileOpen ? "mobile-open" : ""}`}
          data-testid="sidebar"
        >
          {/* Brand Row */}
          <div className="ed-sidebar-brand">
            <button
              type="button"
              className="ed-brand-btn"
              onClick={() => navigate("/app/dashboard")}
              data-testid="sidebar-logo"
            >
              <ClapperMark width={20.6} height={22.4} />
              {!collapsed && <span>OUTCLIPPED</span>}
            </button>

            <button
              type="button"
              className="ed-collapse-btn hidden lg:inline-flex"
              onClick={() =>
                setCollapsed((v) => {
                  const next = !v;
                  localStorage.setItem("outclipped_editor_sidebar_collapsed", next ? "1" : "0");
                  return next;
                })
              }
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              <CollapseIcon rotated={collapsed} />
            </button>
          </div>

          {/* Primary Nav */}
          <nav className="ed-nav" aria-label="Editor navigation">
            <NavLink
              to="/app/dashboard"
              className={`ed-nav-item ${isDiscoverActive ? "active" : ""}`}
              data-testid="nav-dashboard"
              title="Discover"
            >
              <DiscoverIcon />
              {!collapsed && <span className="min-w-0 flex-1 truncate">Discover</span>}
            </NavLink>

            <NavLink
              to="/app/my-campaigns"
              className={({ isActive }) => `ed-nav-item ${isActive ? "active" : ""}`}
              data-testid="nav-campaigns"
              title="My Campaigns"
            >
              <MegaphoneZipIcon />
              {!collapsed && <span className="min-w-0 flex-1 truncate">My Campaigns</span>}
            </NavLink>

            <NavLink
              to="/app/earnings"
              className={({ isActive }) => `ed-nav-item ${isActive ? "active" : ""}`}
              data-testid="nav-earnings"
              title="Balance"
            >
              <WalletZipIcon />
              {!collapsed && <span className="min-w-0 flex-1 truncate">Balance</span>}
            </NavLink>
          </nav>

          {/* Footer Controls */}
          <div className="ed-sidebar-footer">
            {!collapsed && (
              <div className={`ed-promo ${promoExpanded ? "expanded" : ""}`}>
                {promoExpanded && (
                  <button
                    type="button"
                    className="ed-promo-card"
                    onClick={() => setShowHowItWorks(true)}
                    data-testid="how-it-works-card"
                  >
                    <div className="ed-promo-banner">
                  <div className="relative z-10 flex items-center gap-2 font-extrabold text-[13px] tracking-wide">
                    <ClapperMark width={18} height={19.5} />
                    <span>OUTCLIPPED</span>
                  </div>
                  <span className="relative z-10 text-[7px] tracking-[0.14em] uppercase opacity-90 font-semibold">
                    The Performance-Based Clipper Network
                  </span>
                </div>
                    <span className="flex flex-col gap-1 min-w-0">
                      <span className="ed-promo-title">See how OutClipped works</span>
                      <span className="ed-promo-sub">From campaign to payout in 3 steps</span>
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  className="ed-promo-toggle"
                  onClick={() => setPromoExpanded((v) => !v)}
                  aria-expanded={promoExpanded}
                  aria-label={promoExpanded ? "Hide how OutClipped works" : "Show how OutClipped works"}
                  data-testid="how-it-works-toggle"
                >
                  <span>See how OutClipped works</span>
                  <ChevronZipIcon rotated={!promoExpanded} />
                </button>
              </div>
            )}

            <div className="ed-footer-list">
              <button
                type="button"
                className="ed-footer-row"
                onClick={() => setShowInvite(true)}
                title="Invite & Earn"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <ReferralCoinSvg />
                  {!collapsed && <span className="truncate">Invite &amp; Earn</span>}
                </span>
              </button>

              <div
                className="ed-footer-row"
                onClick={toggleTheme}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") toggleTheme();
                }}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <MoonZipIcon />
                  {!collapsed && <span className="truncate">Dark mode</span>}
                </span>
                {!collapsed && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isDark}
                    aria-label="Dark mode"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleTheme();
                    }}
                    className={`ed-switch ${isDark ? "on" : ""}`}
                    data-testid="editor-theme-toggle"
                  >
                    <span className="ed-switch-knob" />
                  </button>
                )}
              </div>
            </div>

            {/* User Profile Footer */}
            <div className="ed-user-wrap" ref={menuRef}>
              <button
                type="button"
                className="ed-user-btn"
                aria-haspopup="menu"
                aria-expanded={userMenuOpen}
                onClick={() => setUserMenuOpen((v) => !v)}
                data-testid="sidebar-user"
              >
                <span className="ed-avatar-circle" aria-hidden="true">
                  <span>{initial}</span>
                  {user?.avatar_url && (
                    <img
                      src={user.avatar_url}
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  )}
                </span>
                {!collapsed && (
                  <>
                    <span className="flex-1 min-w-0 truncate" title={displayName}>
                      {displayName}
                    </span>
                    <ChevronZipIcon rotated={userMenuOpen} />
                  </>
                )}
              </button>

              {userMenuOpen && (
                <div className="ed-user-menu" role="menu">
                  <NavLink to="/app/profile" className="ed-user-menu-item" data-testid="nav-profile">
                    <User size={15} style={{ color: "var(--ed-muted)" }} />
                    <span>My Profile</span>
                  </NavLink>
                  <NavLink to="/app/social-verification" className="ed-user-menu-item" data-testid="nav-social-verification">
                    <ShieldCheck size={15} style={{ color: "var(--ed-muted)" }} />
                    <span>Connected Accounts</span>
                  </NavLink>
                  <NavLink to="/app/leaderboard" className="ed-user-menu-item" data-testid="nav-leaderboard">
                    <Trophy size={15} style={{ color: "var(--ed-muted)" }} />
                    <span>Leaderboard</span>
                  </NavLink>
                  <button
                    type="button"
                    className="ed-user-menu-item"
                    onClick={() => {
                      setUserMenuOpen(false);
                      setShowOcvCalc(true);
                    }}
                    data-testid="ocv-to-inr-btn"
                  >
                    <Calculator size={15} style={{ color: "var(--ed-muted)" }} />
                    <span>OCV Calculator</span>
                  </button>
                  <NavLink to="/app/resources" className="ed-user-menu-item" data-testid="nav-resources">
                    <BookOpen size={15} style={{ color: "var(--ed-muted)" }} />
                    <span>Resources</span>
                  </NavLink>
                  <NavLink to="/app/contact" className="ed-user-menu-item" data-testid="nav-contact">
                    <MessageCircle size={15} style={{ color: "var(--ed-muted)" }} />
                    <span>Contact &amp; Support</span>
                  </NavLink>
                  <div className="my-1 border-t" style={{ borderColor: "var(--ed-border)" }} />
                  <button
                    type="button"
                    className="ed-user-menu-item"
                    onClick={logout}
                    data-testid="nav-logout"
                    style={{ color: "var(--ed-danger)" }}
                  >
                    <LogOut size={15} />
                    <span>Log out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* Main Column */}
        <div className="ed-main">
          <header className="ed-topbar">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                className="ed-mobile-menu-btn"
                onClick={() => setMobileOpen(true)}
                aria-label="Open menu"
                data-testid="hamburger-btn"
              >
                <Menu size={17} />
              </button>
              <h1 className="ed-topbar-title">{getPageTitle(location.pathname)}</h1>
            </div>

            <div className="flex items-center gap-4 shrink-0">
              <button
                type="button"
                className="ed-balance-pill"
                onClick={() => navigate("/app/earnings")}
                title="View Balance & Payouts"
                data-testid="topbar-balance-pill"
              >
                <span>₹{fmtInrPill(balanceInr)}</span>
              </button>
              <NotificationsCenter />
            </div>
          </header>

          <main className="ed-content">{children}</main>
        </div>
      </div>

      {/* How OutClipped Works Modal */}
      {showHowItWorks && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={() => setShowHowItWorks(false)}
        >
          <div className="ed-card w-full max-w-md space-y-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">How OutClipped works</h2>
                <p className="text-xs mt-0.5" style={{ color: "var(--ed-muted)" }}>
                  From campaign discovery to direct UPI payout in 3 steps
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowHowItWorks(false)}
                className="ed-icon-btn"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3">
              {[
                {
                  step: "1",
                  title: "Verify your YouTube channel",
                  desc: "Connect your channel once under Connected Accounts so views sync automatically.",
                },
                {
                  step: "2",
                  title: "Join & submit Shorts",
                  desc: "Pick an active campaign in Discover, edit crisp vertical clips, and post your Short link.",
                },
                {
                  step: "3",
                  title: "Get paid via UPI or Bank",
                  desc: "Earnings are scored by verified OCV and settled straight to your UPI ID with UTR proof.",
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="flex items-start gap-3 p-3 rounded-xl"
                  style={{ background: "var(--ed-elevated)", border: "1px solid var(--ed-border)" }}
                >
                  <span
                    className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0"
                    style={{ background: "var(--ed-cobalt)", color: "#fff" }}
                  >
                    {item.step}
                  </span>
                  <div>
                    <p className="text-sm font-semibold">{item.title}</p>
                    <p className="text-xs mt-0.5" style={{ color: "var(--ed-muted)" }}>
                      {item.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                className="ed-btn-ghost flex-1"
                onClick={() => {
                  setShowHowItWorks(false);
                  setShowOcvCalc(true);
                }}
              >
                <Calculator size={14} />
                <span>OCV Calculator</span>
              </button>
              <button
                type="button"
                className="ed-btn-cobalt flex-1"
                onClick={() => {
                  setShowHowItWorks(false);
                  navigate("/app/dashboard");
                }}
              >
                Find a campaign
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invite & Share Profile Modal */}
      {showInvite && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={() => setShowInvite(false)}
        >
          <div className="ed-card w-full max-w-md space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">Invite &amp; Share Profile</h2>
                <p className="text-xs mt-0.5" style={{ color: "var(--ed-muted)" }}>
                  Share your verified OutClipped portfolio link with creators and fellow editors.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowInvite(false)}
                className="ed-icon-btn"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input type="text" readOnly value={inviteUrl} className="ed-input flex-1 text-xs font-mono" />
              <button type="button" className="ed-btn-cobalt" onClick={copyInvite}>
                {copiedInvite ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedInvite ? "Copied" : "Copy"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Backend-authoritative OCV Calculator Modal */}
      {showOcvCalc && <EditorOcvModal onClose={() => setShowOcvCalc(false)} />}
    </div>
  );
};

const EditorOcvModal = ({ onClose }) => {
  const [views, setViews] = useState(10000);
  const [likes, setLikes] = useState(300);
  const [comments, setComments] = useState(20);
  const [metrics, setMetrics] = useState({
    engagement_rate: 0,
    engagement_multiplier: 1.0,
    total_ocv: 0,
  });
  const [calcLoading, setCalcLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const v = Math.max(0, Math.floor(Number(views) || 0));
    const l = Math.max(0, Math.floor(Number(likes) || 0));
    const c = Math.max(0, Math.floor(Number(comments) || 0));

    setCalcLoading(true);
    const timer = setTimeout(() => {
      previewOcv({ views: v, likes: l, comments: c })
        .then((res) => {
          if (active && res) {
            setMetrics({
              engagement_rate: Number(res.engagement_rate ?? 0),
              engagement_multiplier: Number(res.engagement_multiplier ?? 1.0),
              total_ocv: Number(res.total_ocv ?? 0),
            });
          }
        })
        .catch(() => {})
        .finally(() => {
          if (active) setCalcLoading(false);
        });
    }, 180);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [views, likes, comments]);

  return (
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="ed-card w-full max-w-lg space-y-5"
        onClick={(e) => e.stopPropagation()}
        data-testid="ocv-calculator-modal"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{ background: "rgba(76,110,245,0.16)", color: "var(--ed-cobalt-light)" }}
            >
              <Banknote size={18} />
            </span>
            <div>
              <h2 className="text-base font-bold">OCV Performance Calculator</h2>
              <p className="text-xs" style={{ color: "var(--ed-muted)" }}>
                Authoritative Organic Clip Value &amp; Pool Share formula
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="ed-icon-btn" aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div
          className="p-3.5 rounded-xl text-xs leading-relaxed"
          style={{ background: "var(--ed-elevated)", border: "1px solid var(--ed-border)", color: "var(--ed-muted)" }}
        >
          <span className="font-semibold block mb-1" style={{ color: "var(--ed-text)" }}>
            Proportional Campaign Pool Share
          </span>
          Your Share = (Your Valid OCV ÷ Total Campaign OCV) × Bounty Pool
        </div>

        <div className="grid grid-cols-3 gap-3">
          <label className="block space-y-1">
            <span className="text-[11px] font-medium" style={{ color: "var(--ed-muted)" }}>Views</span>
            <input type="number" min="0" value={views} onChange={(e) => setViews(e.target.value)} className="ed-input" />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium" style={{ color: "var(--ed-muted)" }}>Likes</span>
            <input type="number" min="0" value={likes} onChange={(e) => setLikes(e.target.value)} className="ed-input" />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium" style={{ color: "var(--ed-muted)" }}>Comments</span>
            <input type="number" min="0" value={comments} onChange={(e) => setComments(e.target.value)} className="ed-input" />
          </label>
        </div>

        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="p-3 rounded-xl" style={{ background: "var(--ed-elevated)" }}>
            <span className="text-[10px] uppercase tracking-wider block" style={{ color: "var(--ed-muted)" }}>
              Eng. Rate
            </span>
            <span className="text-sm font-bold mt-1 block">{metrics.engagement_rate.toFixed(2)}%</span>
          </div>
          <div className="p-3 rounded-xl" style={{ background: "var(--ed-elevated)" }}>
            <span className="text-[10px] uppercase tracking-wider block" style={{ color: "var(--ed-muted)" }}>
              Multiplier
            </span>
            <span className="text-sm font-bold mt-1 block">{metrics.engagement_multiplier.toFixed(2)}x</span>
          </div>
          <div className="p-3 rounded-xl" style={{ background: "rgba(76,110,245,0.16)" }}>
            <span className="text-[10px] uppercase tracking-wider block" style={{ color: "var(--ed-cobalt-light)" }}>
              {calcLoading ? "Calculating…" : "Verified OCV"}
            </span>
            <span className="text-sm font-bold mt-1 block" style={{ color: "var(--ed-text)" }}>
              {metrics.total_ocv.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
        </div>

        <div className="flex justify-end">
          <button type="button" className="ed-btn-cobalt" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default EditorLayout;
