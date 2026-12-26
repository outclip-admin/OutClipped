import React from "react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));
const fmtOcv = (n) => (n !== undefined && n !== null ? Number(n).toFixed(2) : "0.00");

const statusColor = (status) => ({
  DRAFT: { bg: "#2D2D2D", fg: "#fff" },
  PENDING_APPROVAL: { bg: "#E5A93C", fg: "#000" },
  AWAITING_FUNDING: { bg: "#BF00FF", fg: "#fff" },
  ACTIVE: { bg: "#2CFF05", fg: "#000" },
  PAUSED: { bg: "#737373", fg: "#fff" },
  PENDING_REVIEW: { bg: "#E5A93C", fg: "#000" },
  COMPLETED: { bg: "#000", fg: "#2CFF05" },
  CANCELLED: { bg: "#FF0000", fg: "#fff" },
  REJECTED: { bg: "#FF0000", fg: "#fff" },
})[status] || { bg: "#2D2D2D", fg: "#fff" };

export const CampaignHeroCard = ({
  c,
  id,
  isCreator,
  campaignOcv,
  targetOcv,
  progressPct,
  getPlatformName,
  navigate,
}) => {
  const sc = statusColor(c.status);
  const allowedPlatforms =
    Array.isArray(c.allowed_platforms) && c.allowed_platforms.length > 0
      ? c.allowed_platforms
      : ["YOUTUBE_SHORTS"];

  return (
    <div className="lg:col-span-2 oc-card w-full max-w-full overflow-hidden">
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <span className="oc-chip shrink-0" style={{ background: sc.bg, color: sc.fg }}>{c.status.replace("_", " ")}</span>
        <span className="oc-chip shrink-0" style={{ background: "#fff", color: "#000", border: "1.5px solid #000" }}>{c.content_type}</span>
        {allowedPlatforms.includes("YOUTUBE_SHORTS") && (
          <span
            className="oc-chip shrink-0"
            style={{ background: "#FF0000", color: "#fff", fontSize: "0.62rem" }}
            data-testid="campaign-platform-youtube"
          >
            YouTube Shorts
          </span>
        )}
        {allowedPlatforms.includes("INSTAGRAM_REELS") && (
          <span
            className="oc-chip shrink-0"
            style={{ background: "#E1306C", color: "#fff", fontSize: "0.62rem" }}
            data-testid="campaign-platform-instagram"
          >
            Instagram Reels
          </span>
        )}
      </div>
      {c.thumbnail_url && (
        <img
          src={c.thumbnail_url}
          alt=""
          className="w-20 h-20 rounded-xl object-cover border-2 border-black mb-3"
          data-testid="campaign-thumbnail"
        />
      )}
      <h1 className="font-display text-3xl md:text-5xl font-black break-words break-all [overflow-wrap:anywhere]">{c.title}</h1>
      {c.status === "AWAITING_FUNDING" && (
        <div className="mt-4 p-4 border-2 border-black rounded-lg bg-[#FAF0FF]" data-testid="payment-pending-notice">
          <p className="font-display font-black">Payment Verification Pending.</p>
          <p className="text-sm text-[#2D2D2D] mt-1">Direct UPI UTR: <span className="font-mono break-all text-xs select-all font-bold">{c.payment_utr || c.funding_reference || "Not submitted yet"}</span></p>
          <p className="text-sm text-[#2D2D2D] mt-1">Admin verifies Direct UPI transfers before campaign activation.</p>
        </div>
      )}
      {isCreator && c.status === "DRAFT" && (
        <div className="mt-4 p-4 border-2 border-black rounded-lg bg-[#FAF0FF]" data-testid="draft-notice">
          <p className="font-display font-black">Campaign is in DRAFT status.</p>
          <p className="text-sm text-[#2D2D2D] mt-1">It must be funded before activation to make it visible to editors.</p>
          <button
            onClick={() => navigate(`/app/campaigns/${id}/funding`)}
            className="oc-btn oc-btn-primary mt-3 text-xs py-1.5"
            data-testid="proceed-to-funding-banner-btn"
          >
            Proceed to Funding
          </button>
        </div>
      )}
      {c.status === "PENDING_REVIEW" && (
        <div className="mt-4 p-4 border-2 border-black rounded-lg bg-[#FAF0FF]" data-testid="review-pending-notice">
          {isCreator ? (
            <div className="space-y-1">
              <p className="font-display font-black text-black text-base">Campaign is under review.</p>
              <p className="text-sm text-[#2D2D2D]">
                Our team is verifying campaign results before settlement.
              </p>
              <p className="text-xs font-mono font-bold mt-2 text-[#BF00FF]">
                Typical review time: 24–48 hours.
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              <p className="font-display font-black text-black text-base">Settlement Pending</p>
              <p className="text-sm text-[#2D2D2D]">
                Your earnings are currently being verified.
              </p>
              <p className="text-sm text-[#2D2D2D]">
                Direct UPI / Bank payout will be queued in your Earnings & Payouts ledger once review is completed.
              </p>
              <p className="text-xs font-mono font-bold mt-2 text-[#BF00FF]">
                Typical review time: 24–48 hours.
              </p>
            </div>
          )}
        </div>
      )}
      {c.creator && <p className="text-[#2D2D2D] mt-3">by {c.creator.name}</p>}
      <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-4">
        <div><p className="font-mono text-[10px] text-[#2D2D2D]">CAMPAIGN BUDGET</p><p className="font-display font-black text-2xl">₹{fmt(c.bounty_pool)}</p></div>
        <div><p className="font-mono text-[10px] text-[#2D2D2D]">EDITORS</p><p className="font-display font-black text-2xl">{c.participant_count ?? 0}</p></div>
        <div><p className="font-mono text-[10px] text-[#2D2D2D]">CLIPS</p><p className="font-display font-black text-2xl">{c.clip_count ?? 0}</p></div>
        <div data-testid="campaign-ocv"><p className="font-mono text-[10px] text-[#2D2D2D]">CAMPAIGN OCV</p><p className="font-display font-black text-2xl">{fmtOcv(campaignOcv)}</p></div>
      </div>

      {/* Campaign Progress Section */}
      <div className="mt-6 border-t-2 border-black pt-5">
        <div className="flex items-center justify-between mb-1.5">
          <span className="font-mono text-[9px] tracking-[0.2em] text-[#2D2D2D]">CAMPAIGN PROGRESS</span>
          <span className="font-mono text-[10px] font-bold">{progressPct.toFixed(0)}%</span>
        </div>
        <div className="h-2 bg-[#F0F0F0] rounded-full overflow-hidden border border-black">
          <div className="h-full transition-all" style={{ width: `${progressPct}%`, background: "linear-gradient(90deg, #2CFF05, #BF00FF)" }} />
        </div>
        <div className="flex items-center justify-between mt-1 text-[10px] font-mono text-[#2D2D2D]">
          <span>{fmt(campaignOcv)} / {fmt(targetOcv)} OCV</span>
        </div>
      </div>

      {/* Backend-derived Pool Distribution Info */}
      <div className="mt-3 p-3 bg-gray-50 border border-black rounded-lg flex items-center justify-between flex-wrap gap-2 text-[11px] font-mono text-black">
        <span className="font-bold">POOL DISTRIBUTION</span>
        <div className="flex gap-4 flex-wrap">
          <span>Proportional to valid OCV share</span>
          {c.ocv_value > 0 && <span>Target rate: ₹{Number(c.ocv_value).toFixed(2)} / OCV</span>}
        </div>
      </div>

      <div className="mt-6 border-t-2 border-black pt-5">
        <h3 className="font-display text-xl font-black mb-2">Brief</h3>
        <p className="text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{c.description}</p>
        <h3 className="font-display text-xl font-black mt-5 mb-2">Clip guidelines</h3>
        <p className="text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{c.clip_guidelines}</p>
        {c.source_video_urls?.length > 0 && (
          <>
            <h3 className="font-display text-xl font-black mt-5 mb-2">Source videos</h3>
            <ul className="space-y-2">
              {c.source_video_urls.map((u, i) => (
                <li key={i}>
                  <a href={u} target="_blank" rel="noreferrer"
                    className="font-mono text-sm break-all text-blue-600 underline hover:text-blue-800" data-testid={`source-${i}`}>{getPlatformName(u)}</a>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
};

export default CampaignHeroCard;
