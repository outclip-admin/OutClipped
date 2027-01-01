// done by freebuff: one shared niche list for creators and editors
export const NICHES = [
  "GAMING",
  "MUSIC",
  "PODCAST",
  "COMMENTARY",
  "EDUCATION",
  "TALKING-HEAD",
  "FACELESS",
  "DOCUMENTARY",
  "SOCIAL ADS",
  "UGC",
  "VLOG",
];

// Kept for old campaigns and unclear cases. Not offered as an editor niche.
export const OTHER_CATEGORY = "OTHER";

export const CAMPAIGN_CATEGORIES = [...NICHES, OTHER_CATEGORY];

export const normalizeNiche = (value) => String(value || "").trim().toUpperCase();

export const nicheMatches = (campaignValue, niche) =>
  normalizeNiche(campaignValue) === normalizeNiche(niche);
