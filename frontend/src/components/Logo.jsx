import React from "react";

export const TrimCutMark = ({ size = 24, width, height, className = "", style }) => {
  const w = width ?? size;
  const h = height ?? size;
  return (
    <svg
      width={w}
      height={h}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`.trim()}
      style={style}
      aria-hidden="true"
    >
      {/* Left bracket [ */}
      <path
        d="M21 9H13.5C9.91015 9 7 11.9101 7 15.5V48.5C7 52.0899 9.91015 55 13.5 55H21V48H14V16H21V9Z"
        fill="currentColor"
      />
      {/* Right bracket ] */}
      <path
        d="M43 9H50.5C54.0899 9 57 11.9101 57 15.5V48.5C57 52.0899 54.0899 55 50.5 55H43V48H50V16H43V9Z"
        fill="currentColor"
      />
      {/* Center play triangle */}
      <path d="M25.5 19.5L44.5 32L25.5 44.5V19.5Z" fill="currentColor" />
    </svg>
  );
};

export const Logo = ({ size = 28, withWordmark = true, dark = true }) => {
  const fg = dark ? "#F4EFE4" : "#141414";
  return (
    <div
      className="inline-flex items-center gap-2.5 select-none"
      style={{ color: fg }}
      data-testid="oc-logo"
    >
      <TrimCutMark size={size} />
      {withWordmark && (
        <span
          className="font-bold text-[18px] tracking-[-0.02em]"
          style={{
            color: fg,
            fontFamily: "'Geist', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
          }}
        >
          OutClipped
        </span>
      )}
    </div>
  );
};

export default Logo;
