import axios from 'axios';
import * as SecureStore from 'expo-secure-store';
import { API_URL } from '../constants';
import { useTranslation } from 'react-i18next';
import i18next from 'i18next';

/** A photo or form upload over XMLHttpRequest (2026-11-18, Expo 58). Expo 56+ makes its own fetch the app's fetch, and it cannot send
 *  React Native's file parts ({ uri, name, type }: "uri is not supported", expo/src/winter/fetch/convertFormData.ts), which every
 *  upload here uses (receipts, chat, banners, promotions, missing persons). React Native's XMLHttpRequest sends them, as the old fetch
 *  did underneath. Answers the few things uploadForm reads: status, ok, json(). An abort rejects with an AbortError, like fetch. */
function xhrSend(url: string, o: { method: string; headers: Record<string, string>; body: any; signal?: AbortSignal }) {
  return new Promise<{ status: number; ok: boolean; json: () => Promise<any> }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(o.method, url);
    for (const [k, v] of Object.entries(o.headers)) xhr.setRequestHeader(k, v);
    const aborted = () => { const e: any = new Error('Aborted'); e.name = 'AbortError'; reject(e); };
    if (o.signal) {
      if (o.signal.aborted) { aborted(); return; }
      o.signal.addEventListener('abort', () => { xhr.abort(); aborted(); });
    }
    xhr.onload = () => resolve({
      status: xhr.status, ok: xhr.status >= 200 && xhr.status < 300,
      json: async () => JSON.parse(xhr.responseText),
    });
    xhr.onerror = () => reject(new TypeError('Network request failed'));
    xhr.ontimeout = () => reject(new TypeError('Network request failed'));
    xhr.send(o.body);
  });
}

async function fetchWithAuth(path: string, options: { method: string; body: any; signal?: AbortSignal; headers?: Record<string, string> }) {
  const token = await SecureStore.getItemAsync('jwt_token');
  return xhrSend(`${API_URL}${path}`, {
    method: options.method, body: options.body, signal: options.signal,
    headers: { ...(options.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
}

const api = axios.create({ baseURL: API_URL });

/** A signed-in request was refused (401): the session expired, the PIN was reset or the account was closed. Sign out properly so the app
 *  goes to the sign-in screen. The auth store imports this file, so it is required here, not imported. Shared by axios and the uploads. */
async function endSessionOn401() {
  await SecureStore.deleteItemAsync('jwt_token');
  const { useAuthStore } = require('../store/authStore');
  if (useAuthStore.getState().user) await useAuthStore.getState().endSession();
}

/** A photo or form upload (fetch, not axios: React Native needs it for multipart). It answers like an axios call: `{ data }`, or a thrown
 *  `{ response: { data, status } }`. A page that is not JSON (a 502 while the server restarts, a proxy's 413) is turned into a plain
 *  message instead of a SyntaxError, a 401 signs out like every other call, and a connection that hangs gives up after `timeoutMs`
 *  (2026-11-15: a network failure or the timeout now carries words too, with status 0, like the axios calls). */
async function uploadForm(path: string, body: FormData, timeoutMs = 90_000) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeoutMs);
  try {
    const res = await fetchWithAuth(path, { method: 'POST', body: body as any, signal: stop.signal });
    const json = await res.json().catch(() => null);
    if (res.status === 401 && !path.startsWith('/auth/login')) await endSessionOn401();
    if (!res.ok) {
      const data = json && typeof json === 'object' ? json : { success: false };
      if (data.error && typeof data.error === 'object') data.error = refusalSentence(data.error);
      if (typeof data.error !== 'string' || !data.error.trim()) data.error = i18next.t('sharedErrorState.serverBusy');
      throw { response: { data, status: res.status } };
    }
    return { data: json ?? {} };
  } catch (e: any) {
    if (e?.response) throw e;
    // No answer: the phone lost its connection, or the upload took longer than timeoutMs
    const words = e?.name === 'AbortError' ? i18next.t('sharedErrorState.tooSlow') : i18next.t('sharedErrorState.noConnection');
    throw Object.assign(e && typeof e === 'object' ? e : new Error(String(e)), { response: { status: 0, data: { error: words } } });
  } finally { clearTimeout(timer); }
}

// Attach JWT to every request automatically
api.interceptors.request.use(async (config) => {
  const token = await SecureStore.getItemAsync('jwt_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Auto-handle 401 (token expired, log user out)
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    // No reason from the server (2026-11-15): a customer's reward redeem said only "Redemption failed", because the phone got no answer
    // (a weak signal at the pump, or the server busy for a moment) and every screen falls back to its own vague words. Every failed call
    // now carries words that say what happened, in the place every screen already reads (error.response.data.error). The status stays
    // as it was (0 when nothing came back), so no screen mistakes this for a server "no".
    // A refused form can come back as zod's { formErrors, fieldErrors } object, not a sentence: put into a toast it showed nothing
    // useful (or "[object Object]"). Turned into one sentence here, the way the HQ website does (admin lib/apiError.ts).
    const said0 = error.response?.data?.error;
    if (said0 && typeof said0 === 'object') error.response.data.error = refusalSentence(said0);
    const said = error.response?.data?.error;
    if (typeof said !== 'string' || !said.trim()) {
      const words = error.response ? i18next.t('sharedErrorState.serverBusy') : i18next.t('sharedErrorState.noConnection');
      if (error.response) error.response.data = { ...(error.response.data && typeof error.response.data === 'object' ? error.response.data : {}), error: words };
      else error.response = { status: 0, data: { error: words }, headers: {}, config: error.config, statusText: '' };
    }
    if (error.response?.status === 401) {
      await SecureStore.deleteItemAsync('jwt_token');
      // A signed-in request refused: the session expired, the PIN was reset or the account was closed. Sign out properly so
      // the app goes to the sign-in screen, instead of staying on a screen where nothing loads (staff screens never noticed).
      // Required here, not imported, because the auth store imports this file.
      if (error.config?.headers?.Authorization && !String(error.config?.url ?? '').startsWith('/auth/login')) {
        const { useAuthStore } = require('../store/authStore');
        if (useAuthStore.getState().user) await useAuthStore.getState().endSession();
      }
    }
    return Promise.reject(error);
  }
);

export default api;

/** One sentence from zod's flatten() object (or a list of messages); '' when there is nothing readable in it */
function refusalSentence(error: any): string {
  if (Array.isArray(error)) return error.filter((x) => typeof x === 'string').join(' ');
  const parts: string[] = [];
  if (Array.isArray(error?.formErrors)) parts.push(...error.formErrors.filter((x: unknown) => typeof x === 'string'));
  if (error?.fieldErrors && typeof error.fieldErrors === 'object') {
    for (const msgs of Object.values(error.fieldErrors as Record<string, unknown>)) {
      if (Array.isArray(msgs)) for (const m of msgs) if (typeof m === 'string') parts.push(m);
    }
  }
  return parts.length ? parts.slice(0, 3).join(' ') : i18next.t('sharedErrorState.notAccepted');
}

// ─── API Methods ──────────────────────────────────────────────────────────────

// Refer a friend (2026-10-09): my code and friends, whose code it is (sign-up), adding a code late
export const referralsApi = {
  me: () => api.get('/referrals/me'),
  check: (code: string) => api.get('/referrals/check', { params: { code } }),
  claim: (code: string) => api.post('/referrals/claim', { code }),
};

export const authApi = {
  register: (phone: string, pin: string, name: string, firebaseToken: string, referralCode?: string) =>
    api.post('/auth/register', { phone, pin, name, firebaseToken, ...(referralCode ? { referralCode } : {}) }),
  login: (phone: string, pin: string, pushToken?: string, platform?: string) =>
    api.post('/auth/login', { phone, pin, pushToken, platform }),
  updateProfile: (name: string) =>
    api.patch('/auth/profile', { name }),
  uploadAvatar: (uri: string, mimeType: string) => {
    const form = new FormData();
    form.append('avatar', { uri, name: 'avatar.jpg', type: mimeType } as any);
    return api.post('/auth/profile/avatar', form, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  removeAvatar: () => api.delete('/auth/profile/avatar'),
  changePin: (currentPin: string, newPin: string) =>
    api.patch('/auth/pin', { currentPin, newPin }),
  registerPushToken: (token: string, platform: string, language?: string, appVersion?: string) =>
    api.post('/auth/push-token', { token, platform, language, appVersion }),
  /** The language the app is used in: promotion pushes come in it. */
  setLanguage: (language: string) => api.put('/auth/language', { language }),
  // Sign-out: tell the server this device should stop getting this account's pushes. A best-effort call
  // (an axios instance-level failure here must never block the local sign-out itself).
  removePushToken: (token: string) => api.delete('/auth/push-token', { data: { token } }),
  getMe: () => api.get('/auth/me'),
  /** A customer's birthday, month and day only (both null takes it off), for birthday-month promotions. */
  setBirthday: (month: number | null, day: number | null) => api.put('/auth/birthday', { month, day }),
  updateEmail: (email: string) => api.patch('/auth/email', { email }),
  verifyFirebaseReset: (firebaseToken: string) => api.post('/auth/verify-firebase-reset', { firebaseToken }),
  resetPin: (resetToken: string, newPin: string) => api.post('/auth/reset-pin', { resetToken, newPin }),
  confirm21: () => api.patch('/auth/confirm-21'),
  decline21: () => api.patch('/auth/decline-21'),
  // The PIN is checked by the server; a wrong one answers 403 with code WRONG_PIN (not 401, which would sign the person out)
  deleteAccount: (pin: string) => api.delete('/auth/account', { data: { pin } }),
};

// Missing person posters (2026-10-18)
export const missingApi = {
  active: (storeId?: string) => api.get('/missing-persons/active', { params: storeId ? { storeId } : {} }),
  get: (id: string) => api.get(`/missing-persons/${id}/public`),
  report: (id: string, reason: string) => api.post(`/missing-persons/${id}/report`, { reason }),
  // a customer asks HQ to post someone (police case number required); HQ checks it with the agency first
  mine: () => api.get('/missing-persons/requests/mine'),
  request: async (fields: Record<string, string>, photo: { uri: string; type: string }) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    (fd as any).append('photo', { uri: photo.uri, name: photo.type === 'image/png' ? 'photo.png' : 'photo.jpg', type: photo.type });
    return uploadForm('/missing-persons/requests', fd);
  },
};

export const pointsApi = {
  getMyHistory: (page = 1) =>
    api.get(`/points/my-history?page=${page}`),
  getMyBenefitStatus: () => api.get('/points/my-benefit-status'),
  getMyExpiry: () => api.get('/points/my-expiry'),   // points expiry (2026-10-17)
  // addToSaleId instead of the QR: a receipt the customer left behind, added to their sale from the Recent tab (2026-10-18)
  initiateGrant: (data: { customerQrCode?: string; addToSaleId?: string; storeId: string; purchaseAmount: number; category?: string; notes?: string; isGas?: boolean; gasGallons?: number; gasPricePerGallon?: number; siblingIds?: string[] }) =>
    api.post('/points/grant', data),
  /** What a grant of these lines would pay (the server's own math, promotions included); nothing is saved */
  previewGrant: (data: { customerQrCode: string; storeId: string; lines: { category: string; amount: number; gasGallons?: number }[] }) =>
    api.post('/points/preview', data),
  /** Cancel after Grant, before the receipt photo (2026-10-18): the server cancels these lines if they are still waiting for a photo */
  cancelGrant: (ids: string[]) => api.post('/points/grant/cancel', { ids }),
  /** The cashier's own sales and redemptions today (Recent tab) */
  getCashierRecent: () => api.get('/points/cashier/recent'),
  uploadReceipt: async (transactionId: string, receiptFile: FormData) => {
    return uploadForm(`/points/grant/${transactionId}/receipt`, receiptFile);
  },
  redeemCredits: (data: { customerQrCode: string; storeId: string; amount: number }) =>
    api.post('/points/redeem', data),
  getStoreTransactions: (storeId: string, page = 1, status?: string) =>
    api.get(`/points/store/${storeId}?page=${page}${status ? `&status=${status}` : ''}`),
  rejectTransaction: (transactionId: string) =>
    api.patch(`/points/${transactionId}/reject`),
  getCustomerInfo: (qrCode: string) =>
    api.get(`/points/customer-info/${encodeURIComponent(qrCode)}`),
  claimTierBenefit: (customerQrCode: string, storeId: string) =>
    api.post('/points/tier-benefit', { customerQrCode, storeId }),
  processCatalogRedemption: (customerQrCode: string, catalogItemId: string, storeId: string) =>
    api.post('/points/catalog-redeem', { customerQrCode, catalogItemId, storeId }),
};

export const catalogApi = {
  getActive: () => api.get('/catalog'),
  getAll: () => api.get('/catalog/all'),
  create: (data: object) => api.post('/catalog', data),
  update: (id: string, data: object) => api.patch(`/catalog/${id}`, data),
  delete: (id: string) => api.delete(`/catalog/${id}`),
  // Customer-initiated redemption
  initiateRedemption: (catalogItemId: string) => api.post('/catalog/redeem', { catalogItemId }),
  getMyRedemptions: () => api.get('/catalog/my-redemptions'),
  cancelRedemption: (id: string) => api.delete(`/catalog/redeem/${id}`),
  // Employee
  getPendingForCustomer: (qrCode: string) => api.get(`/catalog/pending/${encodeURIComponent(qrCode)}`),
  confirmRedemption: (id: string, storeId?: string) => api.post(`/catalog/redeem/${id}/confirm`, { storeId }),
};

export const receiptApi = {
  getToken: (tokenId: string) => api.get(`/points/receipt-token/${tokenId}`),
  selfGrant: (tokenId: string) => api.post('/points/self-grant', { tokenId }),
};

/** Challenges: the customer's own, with their progress (spend or visit targets that pay a reward). */
// Coming soon offers and hot food combos with their countdown, and Remind me (2026-11-22)
export const dealsApi = {
  comingSoon: (storeId?: string) => api.get('/deals/coming-soon', { params: storeId ? { storeId } : {} }),
  remind: (kind: 'OFFER' | 'COMBO', id: string, on: boolean) => api.post('/deals/remind', { kind, id, on }),
};

export const engagementApi = {
  config: () => api.get('/engagement/config'),
  me: (storeId?: string) => api.get(`/engagement/me${storeId ? `?storeId=${storeId}` : ''}`),
  checkIn: () => api.post('/engagement/check-in'),
  ratePrompt: () => api.post('/engagement/rate-prompt'),   // { ask: true } at most once per customer
  tierUp: () => api.post('/engagement/tier-up'),           // { show, tier }: the one-time tier celebration
  friends: (when: 'this' | 'last') => api.get(`/engagement/friends?when=${when}`),   // the friends leaderboard (2026-10-24)
  friendsJoin: () => api.post('/engagement/friends/join'),
  friendsLeave: () => api.delete('/engagement/friends/join'),
  game: () => api.get('/engagement/games'),   // the prize game (2026-10-25)
  play: (body: { storeId?: string; pick?: number }) => api.post('/engagement/games/play', body),
  flashActive: (storeId?: string) => api.get(`/engagement/flash/active${storeId ? `?storeId=${storeId}` : ''}`),   // the flash deal running now, or null
  putGasAlert: (body: { storeId: string; fuel: 'GAS' | 'DIESEL'; maxPrice: number }) => api.put('/engagement/gas-alerts', body),
  deleteGasAlert: (id: string) => api.delete(`/engagement/gas-alerts/${id}`),
};

export const challengesApi = {
  mine: (storeId?: string) => api.get(`/challenges/mine${storeId ? `?storeId=${storeId}` : ''}`),
};

export const offersApi = {
  getActive:   (storeId?: string) => api.get(`/offers${storeId ? `?storeId=${storeId}` : ''}`),
  getBanners:  (storeId?: string) => api.get(`/banners${storeId ? `?storeId=${storeId}` : ''}`),
  create:      (data: object) => api.post('/offers', data),
  update:      (offerId: string, data: object) => api.patch(`/offers/${offerId}`, data),
  deleteOffer: (offerId: string) => api.delete(`/offers/${offerId}`),
  /** What a promotion would add in cashback, from the last 4 weeks of the same kind of sales at the store. */
  estimate:    (data: object) => api.post('/offers/estimate', data),
  deleteBanner:(bannerId: string) => api.delete(`/banners/${bannerId}`),
  createBanner: async (formData: FormData) => {
    return uploadForm('/banners', formData);
  },
};

/** A store manager asks HQ for a cashback promotion at their store; HQ approves (maybe with changes) or declines with a reason. */
export const offerRequestsApi = {
  list:     () => api.get('/offer-requests'),
  create:   (data: object) => api.post('/offer-requests', data),
  withdraw: (id: string) => api.post(`/offer-requests/${id}/withdraw`),
};

export const schedulingApi = {
  // Employee
  getMySchedule: () => api.get('/schedule/my'),
  createRequest: (data: object) => api.post('/schedule/requests', data),
  // Manager
  getStoreSchedule: (storeId: string) => api.get(`/schedule/store/${storeId}`),
  getTodayRoster: (storeId: string) => api.get(`/schedule/store/${storeId}/today`),
  getStoreRequests: (storeId: string) => api.get(`/schedule/store/${storeId}/requests`),
  updateRequest: (requestId: string, status: 'APPROVED' | 'DENIED') =>
    api.patch(`/schedule/requests/${requestId}`, { status }),
  getStoreEmployees: (storeId: string) => api.get(`/schedule/store/${storeId}/employees`),
  getDayRoster: (storeId: string, date: string) =>
    api.get(`/schedule/store/${storeId}/day?date=${encodeURIComponent(date)}`),
  getVacancies: () => api.get('/schedule/vacancies'),
  getPendingCount: () => api.get('/schedule/requests/pending-count'),
  getPendingByStore: () => api.get('/schedule/requests/pending-by-store'),   // { [storeId]: count }
};

export const chatApi = {
  getMyStores: () => api.get('/chat/my-stores'),
  getMessages: (storeId: string, after?: string) =>
    api.get(`/chat/${storeId}/messages${after ? `?after=${encodeURIComponent(after)}` : ''}`),
  // toUserId: a private message to one person at the store (2026-10-23); left out = to everyone
  sendMessage: (storeId: string, text: string, toUserId?: string) =>
    api.post(`/chat/${storeId}/messages`, { text, ...(toUserId ? { toUserId } : {}) }),
  getPeople: (storeId: string) => api.get(`/chat/${storeId}/people`),
  // a photo or a PDF, with or without a line of text (2026-10-24); uploadForm is fetch-based, as React Native needs for multipart
  sendAttachment: (storeId: string, file: { uri: string; name: string; type: string }, text: string, toUserId?: string) => {
    const fd = new FormData();
    if (text) fd.append('text', text);
    if (toUserId) fd.append('toUserId', toUserId);
    (fd as any).append('file', { uri: file.uri, name: file.name, type: file.type });
    return uploadForm(`/chat/${storeId}/messages`, fd);
  },
  getUnreadCount: () => api.get('/chat/unread-count'),
  getUnreadByStore: () => api.get('/chat/unread-by-store'),   // { [storeId]: count }
};

export const noticesApi = {
  getActive: () => api.get('/notices/active'),
};

export const disputeApi = {
  submit: (data: { storeId: string; description: string; estimatedAmt?: number } | { transactionId: string; description: string }) =>
    api.post('/disputes', data),
  getMine: () => api.get('/disputes/mine'),
  // Manager
  getForStore: (storeId: string, status?: string) =>
    api.get(`/disputes/store/${storeId}${status ? `?status=${status}` : ''}`),
  getPendingCount: (storeId: string) => api.get(`/disputes/store/${storeId}/pending-count`),
  getMyStoresPendingCount: () => api.get('/disputes/my-stores/pending-count'),
  getMyStoresPendingByStore: () => api.get('/disputes/my-stores/pending-by-store'),   // { [storeId]: count }
  resolve: (id: string, data: { action: 'APPROVED' | 'REJECTED'; resolvedNote?: string; creditedAmt?: number }) =>
    api.patch(`/disputes/${id}/resolve`, data),
};

export const storeRequestApi = {
  // Employee
  submit: (data: { storeId: string; type: string; priority: string; notes?: string }) =>
    api.post('/store-requests', data),
  getMine: () => api.get('/store-requests/mine'),
  // Manager
  getStoreRequests: (storeId: string, status?: string) =>
    api.get(`/store-requests/store/${storeId}${status ? `?status=${status}` : ''}`),
  getPendingCount: () => api.get('/store-requests/pending-count'),
  getPendingByStore: () => api.get('/store-requests/pending-by-store'),   // { [storeId]: count }
  acknowledge: (requestId: string, note?: string) =>
    api.patch(`/store-requests/${requestId}/acknowledge`, { note }),
};

export const notificationsApi = {
  getMyNotifications: (page = 1) => api.get(`/notifications/my?page=${page}`),
  getUnreadCount: () => api.get('/notifications/unread-count'),
  markAllRead: () => api.patch('/notifications/mark-all-read'),
  markOneRead: (id: string) => api.patch(`/notifications/${id}/read`),
  homeAnnouncement: () => api.get('/notifications/home'),   // HQ's announcement for the Home card, or null (2026-11-08)
};

export const storesApi = {
  getAll:         () => api.get('/stores'),
  getGasPrices:   () => api.get('/stores/gas-prices'),
  updateGasPrices: (storeId: string, body: object) => api.patch(`/stores/${storeId}/gas-prices`, body),   // an employee's needs their PIN (ChangeGasPriceScreen)
  getTierRates:   () => api.get('/billing/tier-rates'),
  getCategoryRates: () => api.get('/billing/category-rates'),
  accessible:     () => api.get('/stores/accessible'),  // STORE_MANAGER+: own stores or all if allStoresAccess
  updateOrderInstructions: (storeId: string, instructions: string | null) =>
    api.patch(`/stores/${storeId}/order-instructions`, { instructions }),
  // The store's label printer fine-tune (mm): read by everyone at the store, set by HQ only (admin Stores or Labels > By Store)
  getLabelPrinter: (storeId: string) => api.get(`/stores/${storeId}/label-printer`),
  setLabelPrinter: (storeId: string, layout: { down: number; right: number; width: number; height: number; gapX: number; gapY: number; scale: number }) =>
    api.put(`/stores/${storeId}/label-printer`, layout),
};

export const welcomeBonusApi = {
  // storeId: the store the customer is at (nearest), for that store's items and spend rule
  getStatus: (storeId?: string) => api.get('/welcome-bonus', { params: storeId ? { storeId } : undefined }),
  claim: (rewardType: string) => api.post('/welcome-bonus/claim', { rewardType }),
  // offer=1: also answers for a new customer who has not chosen today's item, so the cashier can give it (give below)
  getForCustomer: (qrCode: string, storeId?: string) => api.get(`/welcome-bonus/customer/${encodeURIComponent(qrCode)}`, { params: { offer: 1, ...(storeId ? { storeId } : {}) } }),
  confirm: (claimCode: string, storeId?: string) => api.post('/welcome-bonus/confirm', { claimCode, storeId }),
  give: (qrCode: string, rewardType: string, storeId?: string) => api.post('/welcome-bonus/give', { qrCode, rewardType, storeId }),
};

export const productRequestApi = {
  submit: (data: { storeId: string; productName: string; category?: string; description?: string }) =>
    api.post('/product-requests', data),
  getMine: () => api.get('/product-requests/mine'),
  // does the store already sell it (the stores' PDI item lists, 2026-11-11): { here: [{ name, priceCents }], elsewhere: [{ storeName }] }
  check: (storeId: string, q: string) => api.get('/product-requests/check', { params: { storeId, q } }),
  getPendingCount: () => api.get('/product-requests/pending-count'),
  getPendingByStore: () => api.get('/product-requests/pending-by-store'),   // { [storeId]: count }
  getStoreRequests: (storeId: string) =>
    api.get(`/product-requests/store/${storeId}`),
  respond: (id: string, status: 'ACCEPTED' | 'DECLINED', responseNote?: string) =>
    api.patch(`/product-requests/${id}/respond`, { status, responseNote }),
};

export const jobOpeningsApi = {
  getActive: () => api.get('/careers/openings'),
};

export const careersApi = {
  apply: (data: {
    name: string; phone: string; email?: string; position: string;
    storeId?: string;
    availability: { type: 'FULL_TIME' | 'PART_TIME'; shifts: string[] };
    experience?: string; message?: string;
  }) => api.post('/careers/apply', data),
};

export const promotionsApi = {
  getPublished: () => api.get('/promotions'),
  // who saw or tapped a promotion (2026-11-08): utils/promoSeen batches these, once a day each
  seen: (items: { id: string; kind: 'VIEW' | 'TAP'; source: 'ads' | 'home' | 'cuatro' }[]) => api.post('/promotions/seen', { items }),
  getMy: () => api.get('/promotions/my'),
  submit: async (data: {
    requesterName: string;
    requesterPhone: string;
    businessName: string;
    businessDescription: string;
    website?: string;
    location?: string;
    imageUri?: string;
  }) => {
    if (data.imageUri) {
      // Build FormData for multipart upload
      const fd = new FormData();
      fd.append('requesterName', data.requesterName);
      fd.append('requesterPhone', data.requesterPhone);
      fd.append('businessName', data.businessName);
      fd.append('businessDescription', data.businessDescription);
      if (data.website) fd.append('website', data.website);
      if (data.location) fd.append('location', data.location);
      const filename = data.imageUri.split('/').pop() ?? 'image.jpg';
      const ext = filename.split('.').pop()?.toLowerCase() ?? 'jpg';
      const mimeMap: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
      (fd as any).append('image', { uri: data.imageUri, name: filename, type: mimeMap[ext] ?? 'image/jpeg' });
      return uploadForm('/promotions/request', fd);
    }
    return api.post('/promotions/request', {
      requesterName: data.requesterName,
      requesterPhone: data.requesterPhone,
      businessName: data.businessName,
      businessDescription: data.businessDescription,
      website: data.website,
      location: data.location,
    });
  },
};

export const leaderboardApi = {
  getCustomers: (storeId?: string) =>
    api.get(`/leaderboard/customers${storeId ? `?storeId=${storeId}` : ''}`),
  getEmployees: (storeId: string) =>
    api.get(`/leaderboard/employees/${storeId}`),
  getMyRatingSummary: () =>
    api.get('/ratings/my'),
};

export const ratingsApi = {
  submit: (transactionId: string, rating: number) =>
    api.post('/ratings', { transactionId, rating }),
  getPending: () =>
    api.get('/ratings/pending'),
};

export const orderListApi = {
  getSuggestions: (q: string) => api.get(`/order-lists/suggestions?q=${encodeURIComponent(q)}`),
  getActive:      (storeId: string) => api.get(`/order-lists/store/${storeId}/active`),
  getHistory:     (storeId: string, page = 1) => api.get(`/order-lists/store/${storeId}/history?page=${page}`),
  getById:        (listId: string) => api.get(`/order-lists/${listId}`),
  // each item's barcode for the printout (2026-11-11): { [itemId]: { barcode, from } }, instead of every scanned product
  barcodes:       (listId: string) => api.get(`/order-lists/${encodeURIComponent(listId)}/barcodes`),
  openList:       (storeId: string) => api.post(`/order-lists/store/${storeId}`, {}),
  // Mark ordered (2026-12-20): the items shown as to order; one a staff member added since goes on to the next list
  closeList:      (listId: string, itemIds?: string[]) => api.patch(`/order-lists/${listId}/close`, { itemIds }),
  addItem:        (listId: string, data: { name: string; quantity?: string; category?: string; notes?: string; priority?: string }) =>
    api.post(`/order-lists/${listId}/items`, data),
  updateItem:     (itemId: string, data: { name?: string; quantity?: string | null; category?: string | null; notes?: string | null; priority?: string }) =>
    api.patch(`/order-lists/items/${itemId}`, data),
  removeItem:     (itemId: string) => api.delete(`/order-lists/items/${itemId}`),
  updateItemStatus: (itemId: string, status: string) => api.patch(`/order-lists/items/${itemId}/status`, { status }),
  reorderItems:   (listId: string, items: { id: string; sortOrder: number }[]) =>
    api.patch(`/order-lists/${listId}/reorder`, { items }),
  printList:      (listId: string, notes?: string) => api.post(`/order-lists/${listId}/print`, { notes }),
  getPrintHistory:(storeId: string, listId: string) => api.get(`/order-lists/store/${storeId}/print-history/${listId}`),
  restoreItems:   (storeId: string, closedListId: string, itemIds: string[]) =>
    api.post(`/order-lists/store/${storeId}/restore-items`, { closedListId, itemIds }),
  getQuickItems:  (storeId: string) => api.get(`/order-lists/store/${storeId}/quick-add`),
  adminGetAll:    (params?: { storeId?: string; status?: string }) => {
    const q = Object.entries(params || {}).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('&');
    return api.get(`/order-lists/admin/all${q ? `?${q}` : ''}`);
  },
};

export const scannedProductApi = {
  lookup: (barcode: string) => api.get(`/scanned-products/barcode/${encodeURIComponent(barcode)}`),
  save:   (data: { barcode: string; name: string; category?: string; brand?: string; source: 'manual' | 'openfoodfacts' }) =>
    api.post('/scanned-products', data),
  list:   (params?: { q?: string }) => {
    const qs = params?.q ? `?q=${encodeURIComponent(params.q)}` : '';
    return api.get(`/scanned-products${qs}`);
  },
  delete: (id: string) => api.delete(`/scanned-products/${id}`),
  // The barcode is the lookup key everywhere, so only the name/category/brand can change.
  update: (id: string, data: { name?: string; category?: string | null; brand?: string | null }) =>
    api.patch(`/scanned-products/${id}`, data),
  extractFromPhoto: (imageUri: string, mimeType = 'image/jpeg') => {
    const fd = new FormData();
    const filename = imageUri.split('/').pop() ?? 'photo.jpg';
    (fd as any).append('image', { uri: imageUri, name: filename, type: mimeType });
    return api.post('/scanned-products/extract-from-photo', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 30000,
    });
  },
};

export const labelsApi = {
  getAll: () => api.get('/labels'),
  // HQ-made label designs and the deal stickers a store can print (2026-11-21)
  designs: () => api.get('/labels/designs'),
  stickers: (storeId: string) => api.get(`/labels/stickers?storeId=${encodeURIComponent(storeId)}`),
  getAllWithMyStore: (myStoreId?: string) =>
    api.get(`/labels${myStoreId ? `?myStoreId=${encodeURIComponent(myStoreId)}` : ''}`),
  getStoreLabels: (storeId: string, unprinted?: boolean) =>
    api.get(`/store-labels?storeId=${encodeURIComponent(storeId)}${unprinted ? '&unprinted=true' : ''}`),
  addToStore: (labelId: string, storeId: string, priceText?: string | null, expiresAt?: string | null) =>
    api.post('/store-labels', { labelId, storeId, priceText, expiresAt }),
  updateStoreLabel: (storeLabelId: string, priceText: string | null, expiresAt?: string | null) =>
    api.patch(`/store-labels/${storeLabelId}`, { priceText, expiresAt }),
  create: (data: { productName: string; priceText: string; dealText?: string | null; barcode?: string | null; category?: string | null; template?: string; storeId?: string }) =>
    api.post('/labels', data),
  update: (labelId: string, data: { productName?: string; priceText?: string; dealText?: string | null; barcode?: string | null; category?: string | null; template?: string }) =>
    api.patch(`/labels/${labelId}`, data),
  print: (items: { storeLabelId: string; quantity: number; printedPrice?: string }[]) => api.post('/labels/print', { items }),
  delete: (labelId: string) => api.delete(`/labels/${labelId}`),
  // what the store's register charges for a barcode, from its PDI item list (2026-11-08): a new label's price
  registerPrice: (storeId: string, barcode: string) => api.get('/pdi-items/price', { params: { storeId, barcode } }),
  lookupByBarcode: (storeId: string, barcode: string) =>
    api.get(`/labels/lookup?storeId=${encodeURIComponent(storeId)}&barcode=${encodeURIComponent(barcode)}`),
};

export const employeeRequestApi = {
  getSuggestions: (q: string) => api.get(`/employee-requests/suggestions?q=${encodeURIComponent(q)}&pdi=1`),   // pdi=1: PDI items too (2026-11-08)
  getPendingCount: () => api.get('/employee-requests/pending-count'),
  getPendingByStore: () => api.get('/employee-requests/pending-by-store'),   // { [storeId]: count }
  submit: (data: { storeId?: string; note?: string; requestType?: 'LOW_STOCK' | 'CUSTOMER_REQUEST'; lines: { name: string; quantity?: string; category?: string; notes?: string }[] }) =>
    api.post('/employee-requests', data),
  mine: () => api.get('/employee-requests/mine'),
  forStore: (storeId: string, status?: string) =>
    api.get(`/employee-requests/store/${storeId}${status ? `?status=${status}` : ''}`),
  rejectedLines: (storeId: string) => api.get(`/employee-requests/store/${storeId}/rejected`),
  review: (requestId: string, data: { listId?: string; lines: { id: string; action: 'ACCEPT' | 'REJECT'; rejectionReason?: string; rejectionNote?: string }[] }) =>
    api.patch(`/employee-requests/${requestId}/review`, data),
};

export const orderCategoriesApi = {
  getApproved: () => api.get('/order-categories'),
  submitNew:   (name: string) => api.post('/order-categories/submit', { name }),
  adminGetAll: (status?: string) => api.get(`/order-categories/admin${status ? `?status=${status}` : ''}`),
  adminUpdate: (id: string, data: { name?: string; status?: 'APPROVED' | 'REJECTED' }) => api.patch(`/order-categories/${id}`, data),
  adminDelete: (id: string) => api.delete(`/order-categories/${id}`),
};

export const dailyReportApi = {
  submit: (data: FormData) =>
    api.post('/daily-reports', data, { headers: { 'Content-Type': 'multipart/form-data' } }),
  getToday: (storeId: string, date: string) =>
    api.get('/daily-reports/today', { params: { storeId, date } }),
};

export const dailyTaskApi = {
  getTasks: (storeId?: string) =>
    api.get('/daily-tasks', { params: storeId ? { storeId } : {} }),
};

export const managerApi = {
  /** What waits at each of my stores, for the store picker's badges (2026-11-15) */
  storeBadges: () => api.get('/manager/store-badges'),
  getStoreStats: (storeId: string) =>
    api.get(`/points/store/${storeId}/summary`),
  getInventoryAnalytics: (params?: { storeId?: string; period?: string; category?: string }) => {
    const q = Object.entries(params || {}).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`).join('&');
    return api.get(`/inventory/analytics${q ? `?${q}` : ''}`);
  },
  getItemSuggestions: (params: { q: string; category?: string }) => {
    const qs = new URLSearchParams({ q: params.q, pdi: '1' });   // pdi=1: PDI items too, tagged (2026-11-08)
    if (params.category) qs.set('category', params.category);
    return api.get(`/order-lists/suggestions?${qs.toString()}`);
  },
};

// Where staff are working (2026-10-11): the check-in when the app opens during a shift, and the "Where staff are" calendar
// What HQ set in admin Settings that the app needs (2026-10-12): features on or off, contact details, a few limits
// The seasonal theme HQ set (no sign-in needed): which preset is on today (2026-10-21)
export const appThemeApi = {
  get: () => api.get('/app/theme'),
};

// What each app version brings and what is coming next (no sign-in needed; HQ writes them in admin Settings > App, 2026-12-14)
export const releaseNotesApi = {
  get: () => api.get('/app/release-notes'),
};

export const settingsAppApi = {
  get: () => api.get('/settings/app'),
};

export const staffApi = {
  today: () => api.get('/staff/today'),
  checkIn: (data: { storeId: string; method: 'AUTO' | 'CHOSEN'; distanceFeet?: number | null }) => api.post('/staff/check-in', data),
  attendance: (params: { from: string; to: string; storeId?: string }) => api.get('/staff/attendance', { params }),
};

// Receipt scanning (2026-10-11, in testing): only the customers HQ allows see it. The photo is read on the server and held for review.
export const receiptScanApi = {
  access: () => api.get('/receipt-scan/access'),
  mine: () => api.get('/receipt-scan/mine'),
  send: async (uri: string) => {
    const form = new FormData();
    form.append('image', { uri, name: 'receipt.jpg', type: 'image/jpeg' } as any);
    return uploadForm('/receipt-scan', form, 90_000);   // reading a receipt can take half a minute
  },
};

export const hotFoodApi = {
  // deals=1: this app knows deals with no drink ("2 corn dogs for $3.50", 2026-10-16); older apps are not sent them
  // menus=1 (2026-11-10): every item with when it is served (menus by time) and the pickup times for ordering ahead
  // options=1 (2026-11-14): items with sizes and add-ons (loaded chips), which an older app is not shown
  getCustomerMenu: (storeId: string) => api.get(`/hot-food/store/${storeId}/menu`, { params: { deals: 1, menus: 1, options: 1 } }),
  // Employee management view, legacy + catalog items merged with availability + source
  getStoreAllItems: (storeId: string) => api.get(`/hot-food/store/${storeId}/all-items`),
  placeOrder:     (data: { storeId: string; items: ({ menuItemId: string; quantity: number } | { comboId: string; drink?: string; quantity: number })[]; note?: string; payWithPoints?: boolean; expectedTotal?: number; pickupAt?: string }) =>
    api.post('/hot-food/orders', data),
  getMyOrders:    () => api.get('/hot-food/orders/mine'),
  // Where a customer can pick up: every store taking hot food, with address, location and open now (2026-10-11)
  getPickupStores: () => api.get('/hot-food/pickup-stores'),
  // ahead=1 (2026-11-10): orders placed ahead come with their pickup and start times (an older app gets them in the note)
  getStoreOrders: (storeId: string) => api.get(`/hot-food/orders/store/${storeId}`, { params: { ahead: 1 } }),
  // Ran out of an item today (2026-11-10): the waiting orders with it are declined, the customers told, and it is off until tomorrow
  ranOut:         (storeId: string, catalogItemId: string) => api.post(`/hot-food/store/${storeId}/ran-out`, { catalogItemId }),
  backInStock:    (storeId: string, catalogItemId: string) => api.post(`/hot-food/store/${storeId}/back-in-stock`, { catalogItemId }),
  updateStatus:   (orderId: string, status: string, estimatedMinutes?: number, reason?: string) =>
    api.patch(`/hot-food/orders/${orderId}`, { status, ...(estimatedMinutes != null && { estimatedMinutes }), ...(reason ? { reason } : {}) }),
  // The customer, while the store has not started it
  cancelMyOrder:  (orderId: string) => api.post(`/hot-food/orders/${orderId}/cancel`),
  /** Kitchen "+5 min" (2026-11-15): the order's ready time moves on and the customer is told */
  moreTime:       (orderId: string, minutes = 5) => api.post(`/hot-food/orders/${orderId}/more-time`, { minutes }),
  /** The customer: "I'm here", at a pump (1 to 40) or inside (0) (2026-11-15) */
  imHere:         (orderId: string, pump: number) => api.post(`/hot-food/orders/${orderId}/here`, { pump }),
  getPendingCount: (storeId: string) => api.get(`/hot-food/orders/store/${storeId}/pending-count`),
  getMyStoresPendingCount: () => api.get('/hot-food/orders/my-stores/pending-count'),
  // Toggle legacy menu item availability
  updateItemAvailability: (itemId: string, isAvailable: boolean) =>
    api.patch(`/hot-food/menu/${itemId}`, { isAvailable }),
  // Toggle catalog item availability at a specific store (employee only)
  updateCatalogItemAvailability: (storeId: string, catalogItemId: string, isAvailable: boolean) =>
    api.patch(`/hot-food/store/${storeId}/catalog/${catalogItemId}/availability`, { isAvailable }),
  createMenuItem: (formData: FormData) =>
    api.post('/hot-food/menu', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  updateMenuItem: (itemId: string, formData: FormData) =>
    api.patch(`/hot-food/menu/${itemId}`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  deleteMenuItem: (itemId: string) =>
    api.delete(`/hot-food/menu/${itemId}`),
  getMenuCategories: (storeId?: string) =>
    api.get(`/hot-food/menu/categories${storeId ? `?storeId=${encodeURIComponent(storeId)}` : ''}`),
};

export const supportApi = {
  createThread: (subject: string, message: string, priority?: string, category?: string) =>
    api.post('/support/threads', { subject, message, priority, category }),
  getMyThreads: (params?: { status?: string; category?: string; priority?: string; search?: string }) =>
    api.get('/support/threads', { params }),
  getThread: (threadId: string) => api.get(`/support/threads/${threadId}`),
  sendMessage: (threadId: string, body: string) =>
    api.post(`/support/threads/${threadId}/messages`, { body }),
  getUnreadCount: () => api.get('/support/unread-count'),
};

export const hotFoodCatalogApi = {
  getAll: () => api.get('/hot-food/catalog'),
  create: (formData: FormData) =>
    api.post('/hot-food/catalog', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  update: (id: string, data: Partial<{ name: string; description: string | null; price: number; estimatedMinutes: number | null }>) =>
    api.patch(`/hot-food/catalog/${id}`, data),
  updateImage: (id: string, formData: FormData) =>
    api.patch(`/hot-food/catalog/${id}/image`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  delete: (id: string) => api.delete(`/hot-food/catalog/${id}`),
  getStoreAssignments: (id: string) => api.get(`/hot-food/catalog/${id}/stores`),
  assignToStore: (id: string, storeId: string) =>
    api.post(`/hot-food/catalog/${id}/stores`, { storeId }),
  removeFromStore: (id: string, storeId: string) =>
    api.delete(`/hot-food/catalog/${id}/stores/${storeId}`),
};

