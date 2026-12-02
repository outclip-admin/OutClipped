import axios from "axios";

const getBackendUrl = () => {
  const envUrl = process.env.REACT_APP_BACKEND_URL || process.env.REACT_APP_API_URL;
  if (envUrl && envUrl.trim() !== "") {
    return envUrl.trim().replace(/\/+$/, "");
  }
  return "http://localhost:8000";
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

// Invalidate on mutations
api.interceptors.response.use(
  (response) => {
    const method = response.config?.method?.toLowerCase();
    if (["post", "put", "patch", "delete"].includes(method)) {
      clearApiCache();
    }
    return response;
  },
  (error) => {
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
  const cacheKey = `${url}?${JSON.stringify(config.params || {})}`;
  const now = Date.now();

  const cached = _CACHE.get(cacheKey);
  if (cached && now - cached.timestamp < ttlMs) {
    return cached.data;
  }

  if (_IN_FLIGHT.has(cacheKey)) {
    return _IN_FLIGHT.get(cacheKey);
  }

  const reqEpoch = _cacheEpoch;
  const promise = api
    .get(url, config)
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

  const handleMessage = (event) => {
    if (event.origin !== window.location.origin) return;
    if (event.data?.type === "OAUTH_AUTH_SUCCESS") {
      window.removeEventListener("message", handleMessage);
      clearApiCache();
      if (onSuccess) onSuccess(event.data.user);
    } else if (event.data?.type === "OAUTH_AUTH_ERROR") {
      window.removeEventListener("message", handleMessage);
      if (onError) onError(event.data.error);
    }
  };

  window.addEventListener("message", handleMessage);

  const timer = setInterval(() => {
    if (!popup || popup.closed) {
      clearInterval(timer);
      window.removeEventListener("message", handleMessage);
    }
  }, 1000);

  return popup;
};

// Auth
export const authMe = () => cachedGet("/auth/me", {}, 5000);
export const authSession = (session_id) => api.post("/auth/session", { session_id }).then(r => r.data);
export const authLogout = () => api.post("/auth/logout").then(r => r.data).finally(() => { localStorage.removeItem("session_token"); clearApiCache(); });
export const setRole = (role) => api.post("/auth/set-role", { role }).then(r => r.data);
export const updateProfile = (data) => api.put("/auth/profile", data).then(r => r.data);

// Dashboard
export const getDashboard = (limit = 20, offset = 0) => cachedGet(`/dashboard?limit=${limit}&offset=${offset}`, {}, 15000);

// Campaigns
export const listCampaigns = (params = {}) => cachedGet("/campaigns", { params }, 15000);
export const getCampaign = (id) => cachedGet(`/campaigns/${id}`, {}, 15000);
export const createCampaign = (data) => api.post("/campaigns", data).then(r => r.data);
export const updateCampaign = (id, data) => api.patch(`/campaigns/${id}`, data).then(r => r.data);
export const publishCampaign = (id) => api.post(`/campaigns/${id}/publish`).then(r => r.data);
export const cancelCampaign = (id) => api.post(`/campaigns/${id}/cancel`).then(r => r.data);
export const adminSetCampaignStatus = (id, status) => api.post(`/admin/campaigns/${id}/status`, { status }).then(r => r.data);
export const adminVerifyFunding = (id) => api.post(`/admin/campaigns/${id}/verify-funding`).then(r => r.data);
export const adminStartSettlement = (id) => api.post(`/admin/campaigns/${id}/start-settlement`).then(r => r.data);
export const adminPayEditor = (partId, payment_reference) => api.post(`/admin/participations/${partId}/pay`, { payment_reference }).then(r => r.data);
export const adminGetPendingCampaigns = () => cachedGet("/admin/pending-campaigns", {}, 10000);
export const adminApprovalDecision = (id, decision) => api.post(`/admin/campaigns/${id}/approval-decision`, { decision }).then(r => r.data);
export const saveBankDetails = (data) => api.post("/profile/bank-details", data).then(r => r.data);
export const getEarnings = () => cachedGet("/earnings", {}, 15000);
export const joinCampaign = (id, youtube_channel) => api.post(`/campaigns/${id}/join`, { youtube_channel }).then(r => r.data);
export const submitShort = (id, short_url) => api.post(`/campaigns/${id}/submit-short`, { short_url }).then(r => r.data);
export const syncCampaignMetrics = (id) => api.post(`/campaigns/${id}/sync-metrics`).then(r => r.data);


// Clips
export const submitClip = (data) => api.post("/clips", data).then(r => r.data);
export const listClips = (params = {}) => cachedGet("/clips", { params }, 15000);
export const deleteClip = (clipId) => api.delete(`/clips/${clipId}`).then(r => r.data);
export const ytFetch = (clip_url) => api.post("/youtube/fetch", { clip_url }).then(r => r.data);


// Leaderboard
export const lbCampaign = (id) => cachedGet(`/leaderboard/campaign/${id}`, {}, 15000);
export const lbLifetime = () => cachedGet("/leaderboard/lifetime", {}, 20000);
export const lbMonthly = () => cachedGet("/leaderboard/monthly", {}, 20000);

// Resources / profile
export const listResources = () => cachedGet("/resources", {}, 30000);
export const getUser = (id) => cachedGet(`/users/${id}`, {}, 30000);
export const getMyFullProfile = () => cachedGet("/profile/me/full", {}, 15000);
export const getProfileByUsername = (u) => cachedGet(`/profile/by-username/${u}`, {}, 15000);
export const getProfileById = (id) => cachedGet(`/profile/by-id/${id}`, {}, 15000);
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
export const creatorDashboard = () => cachedGet("/dashboard/creator", {}, 15000);
export const cloneCampaign = (id) => api.post(`/campaigns/${id}/clone`).then(r => r.data);

// Talent
export const listTalent = (params = {}) => cachedGet("/talent", { params }, 20000);

// Social Verification
export const getVerifiedChannels = () => cachedGet("/social/verified-channels", {}, 15000);
export const startYoutubeVerification = (youtube_channel) => api.post("/social/start-youtube-verification", { youtube_channel }).then(r => r.data);
export const verifyYoutube = (youtube_channel) => api.post("/social/verify-youtube", { youtube_channel }).then(r => r.data);
export const removeVerifiedChannel = (channelId) => api.delete(`/social/verified-channels/${channelId}`).then(r => r.data);
export const getVerificationStatus = () => cachedGet("/social/verification-status", {}, 15000);

// Wallet and Admin
export const getWithdrawals = () => cachedGet("/wallet/withdrawals", {}, 10000);
export const adminGetOverview = () => cachedGet("/admin/overview", {}, 10000);
export const adminGetCreators = () => cachedGet("/admin/creators", {}, 10000);
export const adminGetEditors = () => cachedGet("/admin/editors", {}, 10000);
export const adminSuspendUser = (userId) => api.post(`/admin/users/${userId}/suspend`).then(r => r.data);
export const adminListWithdrawalRequests = (status) => cachedGet("/admin/withdrawal-requests", { params: { status } }, 10000);
export const adminSetWithdrawalStatus = (requestId, status) => api.post(`/admin/withdrawal-requests/${requestId}/status`, { status }).then(r => r.data);
export const adminListAllCampaigns = (status) => cachedGet("/admin/campaigns", { params: { status } }, 10000);
export const adminListSettlements = () => cachedGet("/admin/settlements", {}, 10000);
export const adminGetSettlementWorkspace = (campaignId) => cachedGet(`/admin/settlements/${campaignId}/workspace`, {}, 10000);
export const adminReviewEditor = (campaignId, editorId, status, rejectionReason) => api.post(`/admin/settlements/${campaignId}/review`, { editor_id: editorId, status, rejection_reason: rejectionReason }).then(r => r.data);
export const adminFinalizeSettlement = (campaignId) => api.post(`/admin/settlements/${campaignId}/finalize`).then(r => r.data);
export const adminListSettlementReports = () => cachedGet("/admin/settlement-reports", {}, 10000);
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

// UPI & Payout Settlement
export const saveUpiDetails = (upi_id) => api.post("/wallet/save-upi", { upi_id }).then(r => r.data);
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

