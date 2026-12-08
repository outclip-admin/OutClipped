import React from "react";

export const getPlatformName = (url) => {
  try {
    let hostname = "";
    if (url.includes("://")) {
      hostname = new URL(url).hostname;
    } else {
      hostname = new URL("https://" + url).hostname;
    }
    hostname = hostname.replace(/^www\./i, "");

    if (hostname.includes("drive.google.com")) {
      return "drive";
    }
    if (hostname.includes("dropbox.com")) {
      return "dropbox";
    }
    if (hostname.includes("youtube.com") || hostname.includes("youtu.be")) {
      return "youtube";
    }
    if (hostname.includes("vimeo.com")) {
      return "vimeo";
    }
    if (hostname.includes("onedrive.live.com") || hostname.includes("onedrive")) {
      return "onedrive";
    }

    const parts = hostname.split(".");
    if (parts.length >= 2) {
      if (parts[0] === "drive") {
        return "drive";
      }
      if (["www", "app", "assets", "dl"].includes(parts[0]) && parts.length > 2) {
        return parts[1];
      }
      return parts[0];
    }
    return hostname || "link";
  } catch (e) {
    return "link";
  }
};

export const BriefView = ({ brief, clipGuidelines }) => {
  const rows = [
    ["Objective", brief.objective],
    ["Target audience", brief.target_audience],
    ["Content style", brief.content_style],
    ["Topics to focus on", brief.topics_focus],
    ["Topics to avoid", brief.topics_avoid],
    ["Hook style", brief.hook_style],
    ["Clip length", brief.length_guidelines],
    ["Caption guidelines", brief.caption_guidelines || clipGuidelines],
    ["Video type wanted", brief.video_type],
  ];
  const hasAny = rows.some(([_, v]) => v);
  return (
    <div className="oc-card" data-testid="brief-view">
      <h3 className="font-display text-xl font-black mb-4">Campaign brief</h3>
      {!hasAny ? (
        <p className="font-mono text-xs tracking-[0.2em] py-6 text-center text-[#2D2D2D]">NO BRIEF PROVIDED</p>
      ) : (
        <div className="space-y-4">
          {rows.map(([label, value]) => value ? (
            <div key={label} className="border-b border-[#2D2D2D] pb-3 last:border-0">
              <p className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">{label.toUpperCase()}</p>
              <p className="text-sm mt-1.5 whitespace-pre-wrap">{value}</p>
            </div>
          ) : null)}
        </div>
      )}
    </div>
  );
};

export const AssetsView = ({ assets, sourceUrls }) => (
  <div className="oc-card" data-testid="assets-view">
    <h3 className="font-display text-xl font-black mb-4">Assets</h3>
    {sourceUrls.length > 0 && (
      <div className="mb-5">
        <p className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D] mb-2">SOURCE VIDEOS</p>
        <ul className="space-y-1.5">
          {sourceUrls.map((u, i) => (
            <li key={i}>
              <a href={u} target="_blank" rel="noreferrer" className="font-mono text-sm break-all text-blue-600 underline hover:text-blue-800">
                {getPlatformName(u)}
              </a>
            </li>
          ))}
        </ul>
      </div>
    )}
    {Object.entries({
      "Raw footage notes": assets.raw_footage,
      "Logos": assets.logos,
      "Brand assets": assets.brand_assets,
      "Additional notes": assets.notes,
    }).map(([k, v]) => v ? (
      <div key={k} className="border-t-2 border-black pt-3 mt-3">
        <p className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">{k.toUpperCase()}</p>
        <p className="text-sm mt-1.5 whitespace-pre-wrap break-words">{v}</p>
      </div>
    ) : null)}
    {sourceUrls.length === 0 && !Object.values(assets).some(Boolean) && (
      <p className="font-mono text-xs tracking-[0.2em] py-6 text-center text-[#2D2D2D]">NO ASSETS UPLOADED</p>
    )}
  </div>
);
