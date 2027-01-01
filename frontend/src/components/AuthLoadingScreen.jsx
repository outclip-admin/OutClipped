import React from "react";
import { TrimCutMark } from "@/components/Logo";

const loaderCss = `
@keyframes oc-loader-slide {
  0% { transform: translateX(-110%); }
  100% { transform: translateX(240%); }
}
@keyframes oc-loader-pulse {
  0%, 100% { opacity: 0.88; transform: scale(1); }
  50% { opacity: 1; transform: scale(1.03); }
}
.oc-auth-loader-bar {
  animation: oc-loader-slide 1.35s cubic-bezier(0.4, 0, 0.2, 1) infinite;
}
.oc-auth-loader-mark {
  animation: oc-loader-pulse 1.9s ease-in-out infinite;
}
@media (prefers-reduced-motion: reduce) {
  .oc-auth-loader-bar,
  .oc-auth-loader-mark {
    animation: none !important;
  }
}
`;

export default function AuthLoadingScreen({
  label = "Signing you in…",
  testId = "auth-callback",
}) {
  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-6 select-none z-[9999]"
      style={{
        background:
          "radial-gradient(ellipse 55% 45% at 50% 46%, #1d1e24 0%, #141417 58%, #0b0b0c 100%)",
        color: "#f4efe4",
        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
      }}
      data-testid={testId}
    >
      <style>{loaderCss}</style>

      <div className="flex flex-col items-center text-center">
        {/* OutClipped Trim-Cut Brand Badge */}
        <div
          className="oc-auth-loader-mark w-16 h-16 rounded-[18px] flex items-center justify-center mb-4"
          style={{
            background: "#18191e",
            color: "#F4EFE4",
            border: "1px solid rgba(244, 239, 228, 0.14)",
            boxShadow: "0 18px 44px rgba(0, 0, 0, 0.55)",
          }}
          data-testid="oc-logo"
        >
          <TrimCutMark size={36} />
        </div>

        {/* Brand Wordmark */}
        <span
          className="text-[20px] font-bold tracking-[-0.02em]"
          style={{ color: "#f4efe4" }}
        >
          OutClipped
        </span>

        {/* Subtle Status Label */}
        <p className="mt-1.5 text-[13.5px] font-normal" style={{ color: "#a8a399" }}>
          {label}
        </p>

        {/* Indeterminate Shimmer Track */}
        <div
          className="mt-5 w-36 h-[3px] rounded-full overflow-hidden relative"
          style={{ background: "rgba(244, 239, 228, 0.12)" }}
          aria-hidden="true"
        >
          <div
            className="oc-auth-loader-bar h-full w-16 rounded-full"
            style={{ background: "#F4EFE4" }}
          />
        </div>
      </div>
    </div>
  );
}
