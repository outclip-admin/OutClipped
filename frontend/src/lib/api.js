import axios from "axios";

// done by freebuff — local backend resolution (env pointed at a dead port)
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const LOCAL_BACKEND_PORT = 8000; // backend/server.py listens on 8000 by default

const isLocalUrl = (value) => {
  try {
    return LOCAL_HOSTS.has(new URL(value).hostname);
  } catch {
    return false;
  }
};

// Local backend root. Host follows the page so localhost/127.0.0.1 mismatches
// cannot break API calls (and CORS allows both).
const localBackendRoot = () => {
  const pageHost = typeof window !== "undefined" ? window.location.hostname : "";
  const host = LOCAL_HOSTS.has(pageHost) ? pageHost : "localhost";
  return `http://${host}:${LOCAL_BACKEND_PORT}`;
};

const localApiBase = () => `${localBackendRoot()}/api`;

const getBackendUrl = () => {
  const envUrl = process.env.REACT_APP_BACKEND_URL || process.env.REACT_APP_API_URL;
  if (envUrl && envUrl.trim() !== "") {
    return envUrl.trim().replace(/\/+$/, "");
  }
  return localBackendRoot();
};

export const BACKEND_URL = getBackendUrl();
export const API_BASE = BACKEND_URL.endsWith("/api") ? BACKEND_URL : `${BACKEND_URL}/api`;

// ── In-Memory Fast Cache & Deduplication ─────────────────────────────────────
const _CACHE = new Map();
const _IN_FLIGHT = new Map();
let _cacheEpoch = 0;
const DEFAULT_TTL_MS = 25_000; // 25 seconds fast cache

export function clearApiCache(prefix = "") {
  _cacheEpoch += 1;
  if (!prefix) {
    _CACHE.clear();
    _IN_FLIGHT.clear();
  } else {
    for (const key of _CACHE.keys()) {
      if (key.startsWith(prefix) || key.includes(prefix)) {
        _CACHE.delete(key);
      }
    }
    for (const key of _IN_FLIGHT.keys()) {
      if (key.startsWith(prefix) || key.includes(prefix)) {
        _IN_FLIGHT.delete(key);
      }
    }
  }
}

export const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("session_token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// done by freebuff — If a local API base is unreachable (stale port in env,
// backend restarted on another port, localhost vs 127.0.0.1), retry once
// against the canonical local backend instead of failing the whole request.
const retryAgainstLocalBackend = (error) => {
  const config = error.config;
  if (!config || config._localBackendRetry) return null;
  if (error.code !== "ERR_NETWORK" && error.code !== "ECONNREFUSED") return null;

  const base = (config.baseURL || API_BASE || "").replace(/\/+$/, "");
  const fallback = localApiBase();
  if (!isLocalUrl(base) || base === fallback) return null;

  config._localBackendRetry = true;
  return api.request({ ...config, baseURL: fallback }).catch(() => null);
};

// Invalidate on mutations
api.interceptors.response.use(
  (response) => {
    const method = response.config?.method?.toLowerCase();
    if (["post", "put", "patch", "delete"].includes(method)) {
      clearApiCache();
    }
    return response;
  },
  async (error) => {
    const recovered = await retryAgainstLocalBackend(error);
    if (recovered) return recovered;

    if (error.code === "ERR_NETWORK" || !error.response) {
      console.warn(
        `[API] Network Error / Unreachable: ${error.config?.baseURL || ""}${error.config?.url || ""}`,
        error.message
      );
    }
    return Promise.reject(error);
  }
);

export async function cachedGet(url, config = {}, ttlMs = DEFAULT_TTL_MS) {
  const { forceRefresh = false, ...axiosConfig } = config || {};
  const tokenScope = localStorage.getItem("session_token") || "anon";
  const cacheKey = `${tokenScope}::${url}?${JSON.stringify(axiosConfig.params || {})}`;
  const now = Date.now();

  if (forceRefresh) {
    _CACHE.delete(cacheKey);
    _IN_FLIGHT.delete(cacheKey);
  } else {
    const cached = _CACHE.get(cacheKey);
    if (cached && now - cached.timestamp < ttlMs) {
      return cached.data;
    }

    if (_IN_FLIGHT.has(cacheKey)) {
      return _IN_FLIGHT.get(cacheKey);
    }
  }

  const reqEpoch = _cacheEpoch;
  const promise = api
    .get(url, axiosConfig)
    .then((r) => {
      if (_cacheEpoch === reqEpoch) {
        _CACHE.set(cacheKey, { data: r.data, timestamp: Date.now() });
      }
      _IN_FLIGHT.delete(cacheKey);
      return r.data;
    })
    .catch((err) => {
      _IN_FLIGHT.delete(cacheKey);
      throw err;
    });

  _IN_FLIGHT.set(cacheKey, promise);
  return promise;
}

// Auth Helpers
export const getGoogleAuthUrl = (redirectPath = "/auth/callback") => {
  const redirectUrl = `${window.location.origin}${redirectPath}`;
  return `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;
};

export const redirectToGoogleLogin = (redirectPath = "/auth/callback") => {
  window.location.href = getGoogleAuthUrl(redirectPath);
};

export const openGoogleLoginPopup = (onSuccess, onError) => {
  const width = 500;
  const height = 600;
  const left = window.screenX + (window.outerWidth - width) / 2;
  const top = window.screenY + (window.outerHeight - height) / 2;
  const authUrl = getGoogleAuthUrl("/auth/callback?popup=true");

  const popup = window.open(
    authUrl,
    "google_oauth_popup",
    `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes,status=yes`
  );

  if (!popup) {
    if (onError) onError("Popup was blocked by your browser. Please allow popups and try again.");
    return null;
  }

  let settled = false;
  let timer = null;

  const handleMessage = (event) => {
    if (event.origin !== window.location.origin) return;
    if (event.data?.type === "OAUTH_AUTH_SUCCESS") {
      if (settled) return;
      settled = true;
      if (timer) clearInterval(timer);
      window.removeEventListener("message", handleMessage);
      clearApiCache();
      if (onSuccess) onSuccess(event.data.user);
    } else if (event.data?.type === "OAUTH_AUTH_ERROR") {
      if (settled) return;
      settled = true;
      if (timer) clearInterval(timer);
      window.removeEventListener("message", handleMessage);
      if (onError) onError(event.data.error || "Google sign-in failed.");
    }
  };

  window.addEventListener("message", handleMessage);

  timer = setInterval(() => {
    if (popup.closed) {
      clearInterval(timer);
      setTimeout(() => {
        if (!settled) {
          settled = true;
          window.removeEventListener("message", handleMessage);
          if (onError) onError("Sign-in window was closed before completing authentication.");
        }
      }, 150);
    }
  }, 500);

  return popup;
};

// Auth
export const authMe = (options = {}) => cachedGet("/auth/me", { forceRefresh: Boolean(options.forceRefresh) }, 5000);
export const authSession = (session_id) => api.post("/auth/session", { session_id }).then(r => r.data);
export const authLogout = () => api.post("/auth/logout").then(r => r.data).finally(() => { localStorage.removeItem("session_token"); clearApiCache(); });
export const setRole = (role) => api.post("/auth/set-role", { role }).then(r => r.data);
export const updateProfile = (data) => api.put("/auth/profile", data).then(r => r.data);

// Dashboard
export const getDashboard = (limit = 20, offset = 0, options = {}) => cachedGet(`/dashboard?limit=${limit}&offset=${offset}`, { forceRefresh: Boolean(options.forceRefresh) }, 15000);

// Campaigns
export const listCampaigns = (params = {}, options = {}) => cachedGet("/campaigns", { params, forceRefresh: Boolean(options.forceRefresh) }, 15000);
export const getCampaign = (id, options = {}) => cachedGet(`/campaigns/${id}`, { forceRefresh: Boolean(options.forceRefresh) }, 15000);
export const createCampaign = (data) => api.post("/campaigns", data).then(r => r.data);
export const updateCampaign = (id, data) => api.patch(`/campaigns/${id}`, data).then(r => r.data);
export const publishCampaign = (id, payment_reference = "DIRECT_UPI_PENDING") => api.post(`/campaigns/${id}/publish`, { payment_reference }).then(r => r.data);
export const submitCampaignPaymentRef = (campaignId, paymentUtr) => api.post(`/campaigns/${campaignId}/submit-payment-ref`, { payment_utr: paymentUtr }).then(r => r.data);
export const getPaymentConfig = () => api.get("/payments/config").then(r => r.data);
export const createRazorpayOrder = (campaignId) => api.post(`/campaigns/${campaignId}/razorpay/create-order`).then(r => r.data);
export const verifyRazorpayPayment = (campaignId, payload) => api.post(`/campaigns/${campaignId}/razorpay/verify-payment`, payload).then(r => r.data);
export const cancelCampaign = (id, refundUtr = null) => api.post(`/campaigns/${id}/cancel`, refundUtr ? { refund_utr: refundUtr } : {}).then(r => r.data);
export const adminSetCampaignStatus = (id, status) => api.post(`/admin/campaigns/${id}/status`, { status }).then(r => r.data);
export const adminStartSettlement = (id) => api.post(`/admin/campaigns/${id}/start-settlement`).then(r => r.data);
export const adminPayEditor = (partId, payment_reference) => api.post(`/admin/participations/${partId}/pay`, { payment_reference }).then(r => r.data);
export const adminGetPendingCampaigns = (options = {}) => cachedGet("/admin/pending-campaigns", { forceRefresh: Boolean(options.forceRefresh) }, 10000);
export const adminGetFundingQueue = (options = {}) => cachedGet("/admin/funding-queue", { forceRefresh: Boolean(options.forceRefresh) }, 10000);
export const adminFundingDecision = (id, decision) => api.post(`/admin/campaigns/${id}/funding-decision`, { decision }).then(r => r.data);
export const adminApprovalDecision = (id, decision) => api.post(`/admin/campaigns/${id}/approval-decision`, { decision }).then(r => r.data);
export const saveBankDetails = (data) => api.post("/profile/bank-details", data).then(r => r.data);
export const getEarnings = (options = {}) => cachedGet("/earnings", { forceRefresh: Boolean(options.forceRefresh) }, 15000);
export const joinCampaign = (id, youtube_channel, extra = {}) => {
  const payload = { ...extra };
  if (youtube_channel !== undefined && youtube_channel !== null) {
    payload.youtube_channel = youtube_channel;
  }
  return api.post(`/campaigns/${id}/join`, payload).then(r => r.data);
};
export const submitShort = (id, short_url) => api.post(`/campaigns/${id}/submit-short`, { short_url }).then(r => r.data);
export const syncCampaignMetrics = (id) => api.post(`/campaigns/${id}/sync-metrics`).then(r => r.data);


// Clips & OCV Preview
export const submitClip = (data) => api.post("/clips", data).then(r => r.data);
export const listClips = (params = {}, options = {}) => cachedGet("/clips", { params, forceRefresh: Boolean(options.forceRefresh) }, 15000);
export const deleteClip = (clipId) => api.delete(`/clips/${clipId}`).then(r => r.data);
export const previewOcv = (data) => api.post("/ocv/calculate", data).then(r => r.data);
export const ytFetch = (clip_url) => api.post("/youtube/fetch", { clip_url }).then(r => r.data);


// Leaderboard
export const lbCampaign = (id, options = {}) => cachedGet(`/leaderboard/campaign/${id}`, { forceRefresh: Boolean(options.forceRefresh) }, 15000);
export const lbLifetime = (options = {}) => cachedGet("/leaderboard/lifetime", { forceRefresh: Boolean(options.forceRefresh) }, 20000);
export const lbMonthly = (options = {}) => cachedGet("/leaderboard/monthly", { forceRefresh: Boolean(options.forceRefresh) }, 20000);

// Resources / profile
export const listResources = (options = {}) => cachedGet("/resources", { forceRefresh: Boolean(options.forceRefresh) }, 30000);
export const getUser = (id, options = {}) => cachedGet(`/users/${id}`, { forceRefresh: Boolean(options.forceRefresh) }, 30000);
export const getMyFullProfile = (options = {}) => cachedGet("/profile/me/full", { forceRefresh: Boolean(options.forceRefresh) }, 15000);
export const getProfileByUsername = (u, options = {}) => cachedGet(`/profile/by-username/${u}`, { forceRefresh: Boolean(options.forceRefresh) }, 15000);
export const getProfileById = (id, options = {}) => cachedGet(`/profile/by-id/${id}`, { forceRefresh: Boolean(options.forceRefresh) }, 15000);
export const addFeaturedClip = (data) => api.post("/profile/featured-clips", data).then(r => r.data);
export const removeFeaturedClip = (clipId) => api.delete(`/profile/featured-clips/${clipId}`).then(r => r.data);

// Creator Application
export const submitCreatorApplication = (data) => api.post("/creator/apply", data).then(r => r.data);

// Upload
export const uploadFile = (file) => {
  const fd = new FormData(); fd.append("file", file);
  return api.post("/upload", fd, { headers: { "Content-Type": "multipart/form-data" } }).then(r => r.data);
};


// Creator
export const creatorDashboard = (options = {}) => cachedGet("/dashboard/creator", { forceRefresh: Boolean(options.forceRefresh) }, 15000);
export const cloneCampaign = (id) => api.post(`/campaigns/${id}/clone`).then(r => r.data);

// Talent
export const listTalent = (params = {}, options = {}) => cachedGet("/talent", { params, forceRefresh: Boolean(options.forceRefresh) }, 20000);

// Social Verification & Unified Social OAuth
export const getVerifiedChannels = (options = {}) => cachedGet("/social/verified-channels", { forceRefresh: Boolean(options.forceRefresh) }, 15000);
export const startYoutubeVerification = (youtube_channel) => api.post("/social/start-youtube-verification", { youtube_channel }).then(r => r.data);
export const verifyYoutube = (youtube_channel) => api.post("/social/verify-youtube", { youtube_channel }).then(r => r.data);
export const removeVerifiedChannel = (channelId) => api.delete(`/social/verified-channels/${channelId}`).then(r => r.data);
export const getVerificationStatus = (options = {}) => cachedGet("/social/verification-status", { forceRefresh: Boolean(options.forceRefresh) }, 15000);
export const getConnectedSocialAccounts = (platform = null, options = {}) =>
  cachedGet("/social/accounts", { params: platform ? { platform } : {}, forceRefresh: Boolean(options.forceRefresh) }, 15000);
export const disconnectSocialAccount = (accountRef, platform = null) =>
  api.delete(`/social/accounts/${encodeURIComponent(accountRef)}`, { params: platform ? { platform } : {} }).then(r => r.data);
export const startYouTubeOAuth = (returnPath = "/app/social-verification") => api.post("/social/youtube/oauth/start", { return_path: returnPath }).then(r => r.data);
export const getConnectedYouTubeVideos = (channelId = null, limit = 25, options = {}) => cachedGet("/social/youtube/videos", { params: { ...(channelId ? { channel_id: channelId } : {}), limit }, forceRefresh: Boolean(options.forceRefresh) }, 30000);
export const getYouTubeVideoAnalytics = (videoId, channelId = null, days = 90) => api.get(`/social/youtube/analytics/${videoId}`, { params: { ...(channelId ? { channel_id: channelId } : {}), days } }).then(r => r.data);

// Instagram Unified Login OAuth
export const startInstagramOAuth = (returnPath = "/app/social-verification") =>
  api.post("/social/instagram/oauth/start", { return_path: returnPath }).then(r => r.data);
export const getConnectedInstagramReels = (accountId = null, limit = 25, options = {}) =>
  cachedGet(
    "/social/instagram/reels",
    {
      params: {
        ...(accountId ? { account_id: accountId } : {}),
        limit,
        ...(options.after ? { after: options.after } : {}),
      },
      forceRefresh: Boolean(options.forceRefresh),
    },
    15000
  );
export const getInstagramReelInsights = (mediaId, accountId = null, options = {}) =>
  cachedGet(
    `/social/instagram/insights/${encodeURIComponent(mediaId)}`,
    { params: accountId ? { account_id: accountId } : {}, forceRefresh: Boolean(options.forceRefresh) },
    15000
  );
export const getInstagramAccountInsights = (accountId = null, period = "day", options = {}) =>
  cachedGet(
    "/social/instagram/account-insights",
    { params: { ...(accountId ? { account_id: accountId } : {}), period }, forceRefresh: Boolean(options.forceRefresh) },
    15000
  );

// Wallet and Admin
export const getWithdrawals = () => cachedGet("/wallet/withdrawals", {}, 10000);
export const adminGetOverview = (options = {}) => cachedGet("/admin/overview", { forceRefresh: Boolean(options.forceRefresh) }, 10000);
export const adminGetCreators = (options = {}) => cachedGet("/admin/creators", { forceRefresh: Boolean(options.forceRefresh) }, 10000);
export const adminGetEditors = (options = {}) => cachedGet("/admin/editors", { forceRefresh: Boolean(options.forceRefresh) }, 10000);
export const adminSuspendUser = (userId) => api.post(`/admin/users/${userId}/suspend`).then(r => r.data);
export const adminListWithdrawalRequests = (status) => cachedGet("/admin/withdrawal-requests", { params: { status } }, 10000);
export const adminSetWithdrawalStatus = (requestId, status) => api.post(`/admin/withdrawal-requests/${requestId}/status`, { status }).then(r => r.data);
export const adminListAllCampaigns = (status, options = {}) => cachedGet("/admin/campaigns", { params: { status }, forceRefresh: Boolean(options.forceRefresh) }, 10000);
export const adminListSettlements = (options = {}) => cachedGet("/admin/settlements", { forceRefresh: Boolean(options.forceRefresh) }, 10000);
export const adminGetSettlementWorkspace = (campaignId, options = {}) => cachedGet(`/admin/settlements/${campaignId}/workspace`, { forceRefresh: Boolean(options.forceRefresh) }, 10000);
export const adminReviewEditor = (campaignId, editorId, status, rejectionReason) => api.post(`/admin/settlements/${campaignId}/review`, { editor_id: editorId, status, rejection_reason: rejectionReason }).then(r => r.data);
export const adminFinalizeSettlement = (campaignId) => api.post(`/admin/settlements/${campaignId}/finalize`).then(r => r.data);
export const adminListSettlementReports = (options = {}) => cachedGet("/admin/settlement-reports", { forceRefresh: Boolean(options.forceRefresh) }, 10000);
export const adminListWithdrawals = () => cachedGet("/admin/withdrawals", {}, 10000);
export const adminReviewClip = (campaignId, clipId, status, rejectionReason) => api.post(`/admin/settlements/${campaignId}/clips/${clipId}/review`, { status, rejection_reason: rejectionReason }).then(r => r.data);


// Manual Verification Flow
export const manualDeposit = (data) => api.post("/wallet/manual-deposit", data).then(r => r.data);
export const requestPayout = (data) => api.post("/wallet/request-payout", data).then(r => r.data);

// Admin Manual Actions
export const adminApproveDeposit = (data) => api.post("/admin/approve-deposit", data).then(r => r.data);
export const adminRejectDeposit = (data) => api.post("/admin/reject-deposit", data).then(r => r.data);
export const adminCompleteWithdrawal = (data) => api.post("/admin/complete-withdrawal", data).then(r => r.data);
export const adminRejectWithdrawal = (data) => api.post("/admin/reject-withdrawal", data).then(r => r.data);

// Notifications
export const getNotifications = () => api.get("/notifications").then(r => r.data);
export const markNotificationRead = (id) => api.post(`/notifications/${id}/read`).then(r => r.data);
export const markAllNotificationsRead = () => api.post("/notifications/read-all").then(r => r.data);

// UPI & Payout Ledger Settlement
export const saveUpiDetails = (upi_id) => api.post("/wallet/save-upi", { upi_id }).then(r => r.data);
export const getAdminPayouts = (status = null, options = {}) => cachedGet("/admin/payouts", { params: status ? { status } : {}, forceRefresh: Boolean(options.forceRefresh) }, 10000);
export const markAdminPayoutPaid = (payoutId, payoutUtr) => api.post(`/admin/payouts/${payoutId}/mark-paid`, { payout_utr: payoutUtr }).then(r => r.data);
export const adminGetPendingPayouts = () => api.get("/admin/pending-payouts").then(r => r.data);
export const adminSettlePayout = (payout_id, bank_utr) => api.post("/admin/settle-payout", { payout_id, bank_utr }).then(r => r.data);

// Creator Wallet Helpers
export const creatorWalletSummary = () => cachedGet("/dashboard/creator", {}, 10000).then(data => ({
  balance: data?.wallet_balance || 0,
  total_spend: data?.total_spend || 0,
  in_escrow: data?.in_escrow || 0,
  pending_payouts: data?.pending_payouts || 0,
})).catch(() => ({ balance: 0, total_spend: 0, in_escrow: 0, pending_payouts: 0 }));
export const walletTransactions = () => cachedGet("/wallet/withdrawals", {}, 10000).catch(() => []);
export const addFunds = (amount) => api.post("/wallet/manual-deposit", { amount }).then(r => r.data);
export const createPaymentOrder = (data) => api.post("/payments/create-order", data).then(r => r.data).catch(() => ({}));
export const verifyPaymentSignature = (data) => api.post("/payments/verify", data).then(r => r.data).catch(() => ({}));

