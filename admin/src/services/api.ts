import axios, { type AxiosResponse } from 'axios';
import { refusalText, NO_ANSWER, TOO_SLOW, SERVER_BUSY } from '../lib/apiError';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

// 30 seconds: long enough for the slowest real request (a CSV export, a cold backend waking up), short
// enough that a hung request fails instead of leaving a button stuck on "Saving..." forever.
const api = axios.create({ baseURL: API_URL, timeout: 30_000 });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('jwt_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Auto-logout on 401, clears auth state and redirects to login
api.interceptors.response.use(
  (response) => response,
  (error) => {
    // A refused form can come back as an object of field messages; make it one sentence so no page tries to draw an object
    const body = error.response?.data;
    if (body && body.error !== undefined && typeof body.error !== 'string') body.error = refusalText(body.error);
    // No words from the server (2026-11-15): about half the pages read response.data.error with their own vague fallback ("Failed").
    // A request that got no answer now carries words in that same place, with status 0 (failureMessage and the retry rule in App.tsx
    // know 0 means "no answer"); an answer without words (a 502 page while the server restarts) says the server is busy.
    if (!error.response) {
      const slow = error.code === 'ECONNABORTED' || /timeout/i.test(String(error.message ?? ''));
      error.response = { status: 0, data: { error: slow ? TOO_SLOW : NO_ANSWER }, headers: {}, config: error.config, statusText: '' };
    } else if (typeof error.response.data?.error !== 'string' || !error.response.data.error.trim()) {
      error.response.data = { ...(error.response.data && typeof error.response.data === 'object' ? error.response.data : {}), error: SERVER_BUSY };
    }
    if (error.response?.status === 401) {
      localStorage.removeItem('jwt_token');
      localStorage.removeItem('luckystop-admin-auth');
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = '/login?expired=1';
      }
    }
    return Promise.reject(error);
  }
);

export const authApi = {
  login: (phone: string, pin: string) => api.post('/auth/login', { phone, pin }),
  // HQ presence (2026-11-21): "still here" and Sign out, so the Dev Admin hears when a Super Admin signs in or out
  hqPing: () => api.post('/auth/hq-ping'),
  hqSignOut: () => api.post('/auth/hq-signout'),
  hqPresence: () => api.get('/auth/hq-presence'),   // Dev Admin only: each Super Admin's HQ status
  createSuperAdmin: (phone: string, name: string, pin: string) =>
    api.post('/auth/super-admin', { phone, name, pin }),
  createStaff: (phone: string, name: string, pin: string, role: string, storeId: string) =>
    api.post('/auth/staff', { phone, name, pin, role, storeId }),
  resetPin: (resetToken: string, newPin: string) => api.post('/auth/reset-pin', { resetToken, newPin }),
  updateProfile: (name: string) => api.patch('/auth/profile', { name }),
  changePin: (currentPin: string, newPin: string) => api.patch('/auth/pin', { currentPin, newPin }),
  updateEmail: (email: string) => api.patch('/auth/email', { email }),
  /** The Profile page: role, stores, sign-ins, email switches, recent actions */
  getAccount: () => api.get('/auth/account'),
  setEmailAlerts: (off: string[]) => api.patch('/auth/email-alerts', { off }),
  signOutOthers: () => api.post('/auth/sign-out-others'),
  uploadAvatar: (file: File) => { const fd = new FormData(); fd.append('avatar', file); return api.post('/auth/profile/avatar', fd, { headers: { 'Content-Type': 'multipart/form-data' } }); },
  removeAvatar: () => api.delete('/auth/profile/avatar'),
};

export interface PaymentBody { paidOn?: string; method?: string; note?: string; expectedAmount?: number; expectedTotal?: number }

export const billingApi = {
  getAllStores: () => api.get('/billing/stores'),
  getRevenue: (period?: string) => api.get(`/billing/revenue${period && period !== 'all' ? `?period=${period}` : ''}`),
  getAnalytics: (params: { from?: string; to?: string; range?: string; storeId?: string } = {}) =>
    api.get('/billing/analytics', { params }),
  exportAnalyticsCsv: (params: { from?: string; to?: string; range?: string; storeId?: string } = {}) =>
    api.get('/billing/analytics/export', { params, responseType: 'blob' }),
  getCashbackHealth: () => api.get('/billing/cashback-health'),
  updateStoreBilling: (storeId: string, data: object) => api.patch(`/billing/stores/${storeId}`, data),
  createRecord: (storeId: string, data: object) => api.post(`/billing/stores/${storeId}/records`, data),
  /** Marks ONE record paid. The body says how and when, and what amount the person saw (the server refuses if it changed). */
  markPaid: (recordId: string, body: PaymentBody = {}) => api.patch(`/billing/records/${recordId}/paid`, body),
  /** The way back from a mistaken payment. The reason is kept in the record's history. */
  unmarkPaid: (recordId: string, reason: string) => api.patch(`/billing/records/${recordId}/unpaid`, { reason }),
  /** Marks every UNPAID record of a month paid, all or nothing. */
  markPeriodPaid: (period: string, body: PaymentBody = {}) => api.patch(`/billing/period/${period}/paid`, body),
  /** Rebuilds one UNPAID usage bill from its month's sales. dryRun only says what it would become. */
  recalculateRecord: (recordId: string, dryRun = false) => api.post(`/billing/records/${recordId}/recalculate${dryRun ? '?dryRun=1' : ''}`),
  getTierRates: () => api.get('/billing/tier-rates'),
  updateTierRate: (tier: string, data: { cashbackRate?: number; gasCentsPerGallon?: number | null; pointsThreshold?: number }) =>
    api.put(`/billing/tier-rates/${tier}`, data),
  /** Several tiers in one all-or-nothing save (thresholds are in points). The answer carries every tier as it now stands and the "last changed" line. */
  updateTierRates: (changes: { tier: string; cashbackRate?: number; gasCentsPerGallon?: number | null; pointsThreshold?: number }[]) =>
    api.put('/billing/tier-rates', { changes }),
  /** Who last changed a tier or category rate, when, and what (null if never recorded). */
  getRatesLastChange: () => api.get('/billing/rates/last-change'),
  getCategoryRates: () => api.get('/billing/category-rates'),
  updateCategoryRate: (category: string, cashbackRate: number) =>
    api.patch(`/billing/category-rates/${category}`, { cashbackRate }),
  getDevCutRate: () => api.get('/billing/config/dev-cut-rate'),
  updateDevCutRate: (rate: number) => api.put('/billing/config/dev-cut-rate', { rate }),
  generateMonthlyBilling: (period?: string) =>
    api.post(`/billing/generate-monthly${period ? `?period=${period}` : ''}`),
  generateAllMissingBills: () => api.post('/billing/generate-all'),
  seedTestData: () => api.post('/billing/seed-test-data'),
  sendReport: (period?: string) => api.post(`/billing/send-report${period ? `?period=${period}` : ''}`),
  getHeartbeat: () => api.get('/billing/heartbeat'),
  getStorePlanHistory: (storeId: string) => api.get(`/billing/stores/${storeId}/plan-history`),
  getMonthlyRecords: (period?: string, storeId?: string, isPaid?: boolean) => {
    const params = new URLSearchParams();
    if (period)  params.set('period', period);
    if (storeId) params.set('storeId', storeId);
    if (isPaid !== undefined) params.set('isPaid', String(isPaid));
    const qs = params.toString();
    return api.get(`/billing/monthly-records${qs ? `?${qs}` : ''}`);
  },
  getExtraCharges: (storeId?: string, period?: string, isPaid?: boolean) => {
    const params = new URLSearchParams();
    if (storeId) params.set('storeId', storeId);
    if (period)  params.set('period', period);
    if (isPaid !== undefined) params.set('isPaid', String(isPaid));
    const qs = params.toString();
    return api.get(`/billing/extra-charges${qs ? `?${qs}` : ''}`);
  },
  updateRecord: (recordId: string, data: { description?: string; amount?: number }) =>
    api.patch(`/billing/records/${recordId}`, data),
  deleteRecord: (recordId: string) => api.delete(`/billing/records/${recordId}`),
  getPendingCount: () => api.get('/billing/pending-count'),
};

/** Challenges: spend or visit targets that pay a reward (HQ). */
// Engagement (2026-10-23): HQ's switches and numbers, results, suggestions and store goals
export const engagementApi = {
  hq: () => api.get('/engagement/hq'),
  save: (patch: object) => api.put('/settings/engagement', patch),
  createGoal: (data: object) => api.post('/engagement/goals', data),
  updateGoal: (id: string, data: object) => api.patch(`/engagement/goals/${id}`, data),
  createWeekly: (data: object) => api.post('/engagement/weekly', data),   // make the challenge of the week and put it on its week
  flashList: () => api.get('/engagement/flash'),
  createFlash: (data: object) => api.post('/engagement/flash', data),
  endFlash: (id: string) => api.post(`/engagement/flash/${id}/end`),
  flashPresets: () => api.get('/engagement/flash/presets'),
  saveFlashPresets: (presets: object[]) => api.put('/engagement/flash/presets', { presets }),
};

export const challengesApi = {
  list: () => api.get('/challenges'),
  create: (data: object) => api.post('/challenges', data),
  update: (id: string, data: object) => api.patch(`/challenges/${id}`, data),
};

export const offersApi = {
  create: (formData: FormData) => api.post('/offers', formData),
  update: (offerId: string, data: object) => api.patch(`/offers/${offerId}`, data),
  delete: (offerId: string) => api.delete(`/offers/${offerId}`),
  /** A new picture for an offer already posted, or none. */
  setImage: (offerId: string, file: File) => { const fd = new FormData(); fd.append('image', file); return api.post(`/offers/${offerId}/image`, fd); },
  removeImage: (offerId: string) => api.delete(`/offers/${offerId}/image`),
  /** Offers autopilot (HQ): its switch, weekly budget and offers a week, this week's auto offers, the last runs. */
  autopilot: () => api.get('/offers/autopilot'),
  setAutopilot: (data: { enabled?: boolean; weeklyBudget?: number; perWeek?: number }) => api.put('/offers/autopilot', data),
  stopAutopilot: () => api.post('/offers/autopilot/stop'),
  /** Promotion ideas from the last 8 weeks of sales (HQ), each ready to fill in the form. */
  ideas: () => api.get('/offers/ideas'),
  /** Combo ideas (HQ): two items for one price, from the catalog and what moves; new ones every day. */
  comboIdeas: () => api.get('/offers/combo-ideas'),
  dismissComboIdea: (key: string) => api.post('/offers/combo-ideas/dismiss', { key }),
  restoreComboIdeas: () => api.post('/offers/combo-ideas/restore'),
  /** A suggested Spanish version of an offer's words, to read and change. */
  translate: (words: { title: string; description: string; dealText: string }) => api.post('/offers/translate', words),
  getActive: () => api.get('/offers'),
  /** Live promotions plus the ones switched on that start later (HQ only), so a scheduled promotion is not invisible. */
  getLiveAndScheduled: () => api.get('/offers?includeScheduled=1'),
  getHistory: () => api.get('/offers/history'),
  getResults: (offerId: string) => api.get(`/offers/${offerId}/results`),   // what a promotion did (HQ)
  /** What a promotion would add in cashback, from the last 4 weeks of the same kind of sales. */
  estimate: (data: object) => api.post('/offers/estimate', data),
  /** Label deals the app shows in Today's Deals, and hiding one (HQ). */
  getShelfDeals: () => api.get('/offers/shelf-deals'),
  setShelfDealHidden: (labelId: string, hidden: boolean) => api.patch(`/offers/shelf-deals/${labelId}`, { hidden }),
  setShelfDealsHidden: (labelIds: string[], hidden: boolean) => api.post('/offers/shelf-deals/visibility', { labelIds, hidden }),   // many at once (2026-10-18)
};

/** Store managers' cashback promotion requests, which HQ approves (with any changes) or declines with a reason. */
export const offerRequestsApi = {
  list: (status?: string) => api.get('/offer-requests', { params: status ? { status } : {} }),
  approve: (id: string, changes: object) => api.post(`/offer-requests/${id}/approve`, changes),
  decline: (id: string, reason: string) => api.post(`/offer-requests/${id}/decline`, { reason }),
};

export const bannersApi = {
  create: (formData: FormData) => api.post('/banners', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  delete: (bannerId: string) => api.delete(`/banners/${bannerId}`),
  getActive: () => api.get('/banners'),
  // The Banners page (2026-10-16): every banner HQ can change, scheduled and ended ones too; and editing one (a new image optional)
  getAll: () => api.get('/banners', { params: { all: 1 } }),
  update: (bannerId: string, formData: FormData) => api.patch(`/banners/${bannerId}`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
};

export const labelsApi = {
  getAll: () => api.get('/labels'),
  create: (data: { productName: string; priceText: string; dealText?: string | null; dealSuggested?: string | null; barcode?: string | null; category?: string | null; template?: string; designId?: string | null }) =>
    api.post('/labels', data),
  update: (labelId: string, data: { productName?: string; priceText?: string; dealText?: string | null; dealSuggested?: string | null; barcode?: string | null; category?: string | null; template?: string; designId?: string | null; textScale?: number | null }) =>
    api.patch(`/labels/${labelId}`, data),
  // printedPrice is the price on the paper: a label counts as printed only if it is still the store's price
  print: (items: { storeLabelId: string; quantity: number; printedPrice?: string }[]) => api.post('/labels/print', { items }),
  delete: (labelId: string) => api.delete(`/labels/${labelId}`),
  // What a price change or a delete would touch: how many stores hold the item and in what state
  impact: (labelId: string) => api.get(`/labels/${labelId}/impact`),
  getStoreLabels: (storeId: string, unprinted?: boolean) =>
    api.get(`/store-labels?storeId=${encodeURIComponent(storeId)}${unprinted ? '&unprinted=true' : ''}`),
  addToStore: (labelId: string, storeId: string, priceText?: string | null, expiresAt?: string | null): Promise<AxiosResponse> =>
    api.post('/store-labels', { labelId, storeId, priceText, expiresAt }),
  updateStoreLabel: (storeLabelId: string, priceText: string | null, expiresAt?: string | null): Promise<AxiosResponse> =>
    api.patch(`/store-labels/${storeLabelId}`, { priceText, expiresAt }),
  // Takes a label that was never printed there out of one store
  removeStoreLabel: (storeLabelId: string) => api.delete(`/store-labels/${storeLabelId}`),
  getCoverage: () => api.get('/labels/coverage'),
  getHealthSummary: () => api.get('/labels/health-summary'),
  pushToAllStores: (labelId: string) => api.post(`/labels/${labelId}/push-to-all`),
  /** Items that share a barcode (with or without the leading 0), and folding them into one. */
  getDuplicates: () => api.get('/labels/duplicates'),
  merge: (keepId: string, mergeIds: string[], priceText?: string | null) => api.post('/labels/merge', { keepId, mergeIds, priceText }),
  /** An edited Labels export: apply false is the preview, apply true makes the changes. */
  importRows: (rows: object[], apply: boolean, dealColumn: boolean) => api.post('/labels/import', { rows, apply, dealColumn }),
  /** Deals to fix, match or try (Labels > Deals), and hiding one for every HQ admin. */
  getDealRecommendations: () => api.get('/labels/deal-recommendations'),
  dismissDealRecommendation: (key: string, dismiss = true) => api.post('/labels/deal-recommendations/dismiss', { key, dismiss }),
  restoreDealRecommendations: () => api.post('/labels/deal-recommendations/restore'),
  /** HQ's max discount per category for deal suggestions, and saving them; many deals at once (Apply all). */
  getDealSettings: () => api.get('/labels/deal-settings'),
  updateDealSettings: (limits: { defaultPct: number; categories: Record<string, number>; excluded: string[] }) => api.put('/labels/deal-settings', limits),
  setDealsBulk: (items: { labelId: string; dealText: string; suggested?: string | null }[]) => api.post('/labels/deals/bulk', { items }),
  resetDealLearning: (category: string) => api.post('/labels/deal-learning/reset', { category }),
  /** HQ-made label designs (2026-11-21): everyone reads them, HQ makes, changes and removes them. */
  designs: () => api.get('/labels/designs'),
  createDesign: (data: { name: string; settings: object }) => api.post('/labels/designs', data),
  updateDesign: (id: string, data: { name: string; settings: object }) => api.put(`/labels/designs/${id}`, data),
  deleteDesign: (id: string) => api.delete(`/labels/designs/${id}`),
  /** A default design per category: its items that have no design of their own follow it */
  categoryDesigns: () => api.get('/labels/category-designs'),
  setCategoryDesign: (category: string, designId: string | null) => api.put('/labels/category-designs', { category, designId }),
  /** The picture library for deal stickers */
  images: () => api.get('/labels/images'),
  uploadImage: (file: File, name: string) => { const f = new FormData(); f.append('image', file); f.append('name', name); return api.post('/labels/images', f); },
  deleteImage: (id: string) => api.delete(`/labels/images/${id}`),
  imageFromUrl: (name: string, url: string) => api.post('/labels/images/from-url', { name, url }),   // a hot food photo into the library
  /** Deal stickers */
  stickers: () => api.get('/labels/stickers'),
  createSticker: (data: object) => api.post('/labels/stickers', data),
  updateSticker: (id: string, data: object) => api.put(`/labels/stickers/${id}`, data),
  deleteSticker: (id: string) => api.delete(`/labels/stickers/${id}`),
};

export interface NoticeInput {
  title?: string; body?: string; storeIds?: string[]; audience?: 'ALL_STAFF' | 'MANAGERS' | 'EMPLOYEES'; priority?: 'NORMAL' | 'URGENT';
  startDate?: string; endDate?: string; notify?: boolean; isActive?: boolean;
}
export const noticesApi = {
  create: (data: NoticeInput) => api.post('/admin/notices', data),
  /** Edit, extend, bring back (isActive: true); notify: true tells staff again */
  update: (id: string, data: NoticeInput) => api.put(`/admin/notices/${id}`, data),
  getAll: () => api.get('/admin/notices'),
  getActive: () => api.get('/notices/active'),
  deactivate: (id: string) => api.patch(`/admin/notices/${id}`, {}),
  delete: (id: string) => api.delete(`/admin/notices/${id}`),
};

export const pointsApi = {
  getStoreSummary: (storeId: string) => api.get(`/points/store/${storeId}/summary`),
  getStoreTransactions: (storeId: string, status?: string, page = 1) =>
    api.get(`/points/store/${storeId}?page=${page}${status ? `&status=${status}` : ''}`),
  reject: (transactionId: string, reason?: string) => api.patch(`/points/${transactionId}/reject`, reason ? { reason } : {}),
  reviewFlagged: (transactionId: string, action: 'APPROVE' | 'REJECT', reason?: string) =>
    api.patch(`/points/${transactionId}/review`, reason ? { action, reason } : { action }),
  /** Undoes an APPROVED sale and claws the points back. A reason is required (unlike a reject's optional one). */
  voidSale: (transactionId: string, reason: string) => api.patch(`/points/${transactionId}/void`, { reason }),
  getPlatformSummary: () => api.get('/points/platform-summary'),
  getPlatformTrend: (days = 30) => api.get(`/points/platform-trend?days=${days}`),
  getPlatformCompare: (range: string) => api.get(`/points/platform-compare?range=${range}`),
  getStoreHealth: () => api.get('/points/store-health'),
  getLaunchStats: () => api.get('/points/launch-stats'),
  getAllTransactions: (params: Record<string, string>) =>
    api.get('/points/all', { params }),
  getPendingCount: () => api.get('/points/pending-count'),
};

export interface CustomerFilters {
  status?: 'active' | 'restricted';
  hasBalance?: boolean;
  hasNote?: boolean;
  joinedWithin?: 'week';
  hideTest?: boolean;
  sort?: 'joined_desc' | 'joined_asc' | 'spend_desc' | 'balance_desc';
}

export const customersApi = {
  list: (search = '', page = 1, filters: CustomerFilters = {}) => {
    const params: Record<string, string> = { search, page: String(page) };
    if (filters.status) params.status = filters.status;
    if (filters.hasBalance) params.hasBalance = 'true';
    if (filters.hasNote) params.hasNote = 'true';
    if (filters.joinedWithin) params.joinedWithin = filters.joinedWithin;
    if (filters.hideTest) params.hideTest = 'true';
    if (filters.sort) params.sort = filters.sort;
    return api.get('/users/customers', { params });
  },
  detail: (userId: string) => api.get(`/users/customers/${userId}/detail`),
  // The full profile page (2026-10-09)
  profile: (userId: string) => api.get(`/users/customers/${userId}/profile`),
  activity: (userId: string, kind: string, page: number) => api.get(`/users/customers/${userId}/activity`, { params: { kind, page } }),
  notes: (userId: string) => api.get(`/users/customers/${userId}/notes`),
  addNote: (userId: string, text: string) => api.post(`/users/customers/${userId}/notes`, { text }),
  deleteNote: (userId: string, noteId: string) => api.delete(`/users/customers/${userId}/notes/${noteId}`),
  unlock: (userId: string) => api.post(`/users/customers/${userId}/unlock`),
  history: (userId: string) => api.get(`/users/customers/${userId}/history`),
  receiptCards: (userId: string) => api.get(`/users/customers/${userId}/receipt-cards`),
  // A test notification to their phones with Google's or Apple's answer (2026-10-16); it waits up to about 20 seconds for it
  testPush: (userId: string) => api.post(`/users/${userId}/test-push`, {}, { timeout: 60_000 }),
  goodwillCredit: (userId: string, amount: number, reason: string) =>
    api.post(`/users/customers/${userId}/goodwill-credit`, { amount, reason }),
  // Points expiry (2026-10-17): what expires next / expired, and HQ giving expired points back
  pointsExpiry: (userId: string) => api.get(`/points/expiry/customer/${userId}`),
  undoPointsExpiry: (userId: string) => api.post(`/points/expiry/undo/${userId}`, {}),
  // Say which state you want: restricting twice, or a double click, cannot switch the account back on
  setActive: (userId: string, isActive: boolean, fraudNote?: string) =>
    api.patch(`/users/${userId}/toggle-active`, { isActive, ...(fraudNote ? { fraudNote } : {}) }),
  delete: (userId: string) => api.delete(`/users/${userId}`),
  exportCsv: (search = '', isActive?: boolean, filters: CustomerFilters = {}) => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (isActive !== undefined) params.set('isActive', String(isActive));
    if (filters.status) params.set('status', filters.status);
    if (filters.hasBalance) params.set('hasBalance', 'true');
    if (filters.hasNote) params.set('hasNote', 'true');
    if (filters.joinedWithin) params.set('joinedWithin', filters.joinedWithin);
    if (filters.hideTest) params.set('hideTest', 'true');
    const qs = params.toString();
    return api.get(`/users/customers/export${qs ? `?${qs}` : ''}`, { responseType: 'blob' });
  },
};

export const disputesApi = {
  getForStore: (storeId: string, status?: string) =>
    api.get(`/disputes/store/${storeId}${status ? `?status=${status}` : ''}`),
  getAll: (params?: { storeId?: string; status?: string }) => {
    const q = Object.entries(params || {}).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('&');
    return api.get(`/disputes/all${q ? `?${q}` : ''}`);
  },
  resolve: (id: string, data: { action: 'APPROVED' | 'REJECTED'; resolvedNote?: string; creditedAmt?: number }) =>
    api.patch(`/disputes/${id}/resolve`, data),
  getPendingCount: () => api.get('/disputes/pending-count'),
};

// Missing person posters (HQ, 2026-10-18)
export const missingApi = {
  list: () => api.get('/missing-persons'),
  create: (fd: FormData) => api.post('/missing-persons', fd, { headers: { 'Content-Type': 'multipart/form-data' } }),
  update: (id: string, data: Record<string, unknown>) => api.patch(`/missing-persons/${id}`, data),
  photo: (id: string, fd: FormData) => api.post(`/missing-persons/${id}/photo`, fd, { headers: { 'Content-Type': 'multipart/form-data' } }),
  confirm: (id: string) => api.post(`/missing-persons/${id}/confirm`, {}),
  end: (id: string, status: 'FOUND' | 'RESOLVED' | 'REMOVED', note?: string) => api.post(`/missing-persons/${id}/end`, { status, note }),
  alertPreview: (id: string) => api.get(`/missing-persons/${id}/alert-preview`),
  alert: (id: string) => api.post(`/missing-persons/${id}/alert`, {}),
  // customer requests: HQ checks the case with the agency, then posts it (the poster form, photo optional) or declines it with a reason
  requests: () => api.get('/missing-persons/requests'),
  approveRequest: (id: string, fd: FormData) => api.post(`/missing-persons/requests/${id}/approve`, fd, { headers: { 'Content-Type': 'multipart/form-data' } }),
  declineRequest: (id: string, reason: string) => api.post(`/missing-persons/requests/${id}/decline`, { reason }),
};

export const storesApi = {
  getAll: () => api.get('/stores'),
  // SuperAdmin+ only. For any store-filter UI a Store Manager might also
  // reach, use getAccessible() instead, it returns everything for
  // SuperAdmin+ but scopes down to just the caller's own store(s) for a
  // Store Manager, so the same query works for both without branching.
  getAccessible: () => api.get('/stores/accessible'),
  getOne: (storeId: string) => api.get(`/stores/${storeId}`),
  create: (data: object) => api.post('/stores', data),
  update: (storeId: string, data: object) => api.patch(`/stores/${storeId}`, data),
  updateGasPrices: (storeId: string, data: object) => api.patch(`/stores/${storeId}/gas-prices`, data),
  getGasGroups: () => api.get('/stores/gas-groups'),
  saveGasGroups: (groups: { id: string; name: string; storeIds: string[] }[]) => api.put('/stores/gas-groups', { groups }),
  getApiKey: (storeId: string) => api.get(`/billing/stores/${storeId}/api-key`),
  regenerateApiKey: (storeId: string) => api.post(`/billing/stores/${storeId}/api-key/regenerate`),
  getKeywordMappings: (storeId: string) => api.get(`/stores/${storeId}/keyword-mappings`),
  addKeywordMapping: (storeId: string, keyword: string, category: string) =>
    api.post(`/stores/${storeId}/keyword-mappings`, { keyword, category }),
  deleteKeywordMapping: (storeId: string, id: string) =>
    api.delete(`/stores/${storeId}/keyword-mappings/${id}`),
  updateOrderInstructions: (storeId: string, instructions: string | null) =>
    api.patch(`/stores/${storeId}/order-instructions`, { instructions }),
  // The store's label printer fine-tune (mm) that every phone printing for the store uses; HQ sets it
  getLabelPrinter: (storeId: string) => api.get(`/stores/${storeId}/label-printer`),
  setLabelPrinter: (storeId: string, layout: { down: number; right: number; width: number; height: number; gapX: number; gapY: number; scale: number }) => api.put(`/stores/${storeId}/label-printer`, layout),
  // HQ: the same numbers for every open store
  setLabelPrinterAllStores: (layout: { down: number; right: number; width: number; height: number; gapX: number; gapY: number; scale: number }) => api.put('/label-printer/all-stores', layout),
  getHours: (storeId: string) => api.get(`/stores/${storeId}/hours`),
  updateHours: (storeId: string, days: object[]) => api.put(`/stores/${storeId}/hours`, { days }),
  // When hot food can be ordered (none set = the store's own hours)
  getHotFoodHours: (storeId: string) => api.get(`/stores/${storeId}/hot-food-hours`),
  updateHotFoodHours: (storeId: string, days: object[]) => api.put(`/stores/${storeId}/hot-food-hours`, { days }),
  clearHotFoodHours: (storeId: string) => api.delete(`/stores/${storeId}/hot-food-hours`),
  /** HQ: this store's minutes before an order nobody accepts is cancelled; null = the chain's (2026-11-15) */
  setHotFoodAutoCancel: (storeId: string, minutes: number | null) => api.put(`/stores/${storeId}/hot-food-auto-cancel`, { minutes }),
  addHoliday: (storeId: string, data: object) => api.post(`/stores/${storeId}/holidays`, data),
  deleteHoliday: (storeId: string, holidayId: string) =>
    api.delete(`/stores/${storeId}/holidays/${holidayId}`),
};

export const staffApi = {
  list: () => api.get('/staff'),
  // Say which state you want: a second identical request changes nothing (a double click can no longer switch the person back on)
  toggleActive: (userId: string, isActive: boolean) => api.patch(`/users/${userId}/toggle-active`, { isActive }),
  resetPin: (userId: string, newPin: string) => api.patch(`/users/${userId}/reset-pin`, { newPin }),
  addStore: (userId: string, storeId: string) => api.post(`/users/${userId}/stores`, { storeId }),
  removeStore: (userId: string, storeId: string) => api.delete(`/users/${userId}/stores/${storeId}`),
  // The person's whole list of stores in one all-or-nothing save
  setStores: (userId: string, storeIds: string[]) => api.put(`/users/${userId}/stores`, { storeIds }),
  // What Delete would do (work on record), Dev Admin only
  footprint: (userId: string) => api.get(`/users/${userId}/footprint`),
  deleteUser: (userId: string) => api.delete(`/users/${userId}`),
  // Fix a name/phone typo, promote/demote Employee<->Store Manager, set chain-wide access. Only the
  // fields present in `patch` are changed.
  edit: (userId: string, patch: { name?: string; phone?: string; role?: 'EMPLOYEE' | 'STORE_MANAGER'; allStoresAccess?: boolean }) =>
    api.patch(`/users/${userId}/edit`, patch),
};

export const superAdminApi = {
  getInvoices: () => api.get('/my-invoices'),
  getNotifications: () => api.get('/notifications'),
  broadcast: (data: { target: string; storeId?: string; title: string; body: string; titleEs?: string; bodyEs?: string; homeDays?: number; test?: boolean }) =>
    api.post('/notifications/broadcast', data),
  // Who a message would reach, in people and phones, before anything is sent
  audience: (target: string, storeId?: string) =>
    api.get(`/notifications/audience?target=${encodeURIComponent(target)}${storeId ? `&storeId=${encodeURIComponent(storeId)}` : ''}`),
  // The last 50 sends, newest first
  broadcasts: () => api.get('/notifications/broadcasts'),
};

export const devAdminApi = {
  getNotifications: () => api.get('/billing/notifications'),
};

export const auditApi = {
  getLogs: (params?: Record<string, string>) =>
    api.get('/audit/logs', { params }),
  getStats: () => api.get('/audit/stats'),
};

// Where staff are working (2026-10-11): scheduled store vs where they checked in, per day
export const staffAttendanceApi = {
  attendance: (params: { from: string; to: string; storeId?: string }) => api.get('/staff/attendance', { params }),
};

export const schedulingApi = {
  getStoreSchedule: (storeId: string) => api.get(`/schedule/store/${storeId}`),
  getTodayRoster: (storeId: string) => api.get(`/schedule/store/${storeId}/today`),
  assignShift: (data: object) => api.post('/schedule/shifts', data),
  removeShift: (shiftId: string) => api.delete(`/schedule/shifts/${shiftId}`),
  getStoreRequests: (storeId: string) => api.get(`/schedule/store/${storeId}/requests`),
  updateRequest: (requestId: string, status: string) => api.patch(`/schedule/requests/${requestId}`, { status }),
  getStoreEmployees: (storeId: string) => api.get(`/schedule/store/${storeId}/employees`),
  getVacancies: () => api.get('/schedule/vacancies'),
  getPendingCount: () => api.get('/schedule/requests/pending-count'),
  getPendingCountByStore: () => api.get('/schedule/requests/pending-by-store'),
};

export const chatApi = {
  getMyStores: () => api.get('/chat/my-stores'),
  getMessages: (storeId: string, after?: string) =>
    api.get(`/chat/${storeId}/messages${after ? `?after=${encodeURIComponent(after)}` : ''}`),
  // toUserId: a private message to one person at the store (2026-10-23); left out = to everyone
  sendMessage: (storeId: string, text: string, toUserId?: string) =>
    api.post(`/chat/${storeId}/messages`, { text, ...(toUserId ? { toUserId } : {}) }),
  getPeople: (storeId: string) => api.get(`/chat/${storeId}/people`),
  // a photo or a PDF, with or without text (2026-10-24)
  sendAttachment: (storeId: string, file: File, text: string, toUserId?: string) => {
    const fd = new FormData();
    if (text) fd.append('text', text);
    if (toUserId) fd.append('toUserId', toUserId);
    fd.append('file', file);
    return api.post(`/chat/${storeId}/messages`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  getUnreadCount: () => api.get('/chat/unread-count'),
  getUnreadCountByStore: () => api.get('/chat/unread-by-store'),
  clearChat: (storeId: string) => api.delete(`/chat/${storeId}/messages`),
};

export const catalogApi = {
  getAll: () => api.get('/catalog/all'),
  create: (data: object) => api.post('/catalog', data),
  update: (id: string, data: object) => api.patch(`/catalog/${id}`, data),
  delete: (id: string) => api.delete(`/catalog/${id}`),                 // switches it off
  deleteForever: (id: string) => api.delete(`/catalog/${id}/forever`),  // deletes it (2026-11-29)
};

export const promotionsApi = {
  getRequests: (status?: string) => api.get(`/promotions/requests${status ? `?status=${status}` : ''}`),
  publish: (id: string, formData: FormData) =>
    api.post(`/promotions/${id}/publish`, formData),
  createManual: (formData: FormData) =>
    api.post('/promotions/manual', formData),
  reject: (id: string, devAdminNote?: string) =>
    api.patch(`/promotions/${id}/reject`, { devAdminNote }),
  delete: (id: string) => api.delete(`/promotions/${id}`),
  getPendingCount: () => api.get('/promotions/requests/pending-count'),
  // How many of the newest live ads the app features (the rest are under All Businesses)
  getSettings: () => api.get('/promotions/settings'),
  setFeaturedLimit: (featuredLimit: number) => api.put('/promotions/settings', { featuredLimit }),
};

export const supportApi = {
  // SuperAdmin
  createThread: (subject: string, message: string, priority?: string, category?: string) =>
    api.post('/support/threads', { subject, message, priority, category }),
  getMyThreads: (params?: { status?: string; category?: string; priority?: string; search?: string }) =>
    api.get('/support/threads', { params }),
  getThread: (threadId: string) => api.get(`/support/threads/${threadId}`),
  sendMessage: (threadId: string, body: string) =>
    api.post(`/support/threads/${threadId}/messages`, { body }),
  // DevAdmin
  getInbox: (params?: { status?: string; category?: string; priority?: string; search?: string }) =>
    api.get('/support/inbox', { params }),
  getInboxThread: (threadId: string) => api.get(`/support/inbox/${threadId}`),
  replyInbox: (threadId: string, body: string) =>
    api.post(`/support/inbox/${threadId}/messages`, { body }),
  resolveThread: (threadId: string, status: 'OPEN' | 'RESOLVED') =>
    api.patch(`/support/threads/${threadId}/resolve`, { status }),
  setPriority: (threadId: string, priority: string) =>
    api.patch(`/support/threads/${threadId}/priority`, { priority }),
  getUnreadCount: () => api.get('/support/unread-count'),
  getStats: () => api.get('/support/stats'),
};

export const leaderboardApi = {
  getCustomers: (storeId?: string) =>
    api.get(`/leaderboard/customers${storeId ? `?storeId=${storeId}` : ''}`),
  getEmployees: (storeId: string) =>
    api.get(`/leaderboard/employees/${storeId}`),
};

export const careersApi = {
  getApplications: (params?: Record<string, string>) =>
    api.get('/careers/applications', { params }),
  getNewCount: () => api.get('/careers/applications/new-count'),
  update: (id: string, data: { status?: string; reviewNotes?: string }) =>
    api.patch(`/careers/applications/${id}`, data),
  delete: (id: string) => api.delete(`/careers/applications/${id}`),
};

export const jobOpeningsApi = {
  getAll:  () => api.get('/careers/openings/all'),
  create:  (data: object) => api.post('/careers/openings', data),
  update:  (id: string, data: object) => api.patch(`/careers/openings/${id}`, data),
  delete:  (id: string) => api.delete(`/careers/openings/${id}`),
};

export const productRequestApi = {
  getStoreRequests: (storeId: string, status?: string) =>
    api.get(`/product-requests/store/${storeId}${status ? `?status=${status}` : ''}`),
  respond: (id: string, status: 'ACCEPTED' | 'DECLINED', responseNote?: string) =>
    api.patch(`/product-requests/${id}/respond`, { status, responseNote }),
  getPendingCount: () => api.get('/product-requests/pending-count'),
  getPendingCountByStore: () => api.get('/product-requests/pending-by-store'),
};

export const storeRequestApi = {
  // Manager/admin
  getStoreRequests: (storeId: string, status?: string) =>
    api.get(`/store-requests/store/${storeId}${status ? `?status=${status}` : ''}`),
  getPendingCount: () => api.get('/store-requests/pending-count'),
  getPendingCountByStore: () => api.get('/store-requests/pending-by-store'),
  acknowledge: (requestId: string, note?: string) =>
    api.patch(`/store-requests/${requestId}/acknowledge`, { note }),
};

export const orderListApi = {
  adminGetAll:      (params?: { storeId?: string; status?: string }) => {
    const q = Object.entries(params || {}).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('&');
    return api.get(`/order-lists/admin/all${q ? `?${q}` : ''}`);
  },
  getById:          (listId: string) => api.get(`/order-lists/${listId}`),
  getActive:        (storeId: string) => api.get(`/order-lists/store/${storeId}/active`),
  getHistory:       (storeId: string, page = 1) => api.get(`/order-lists/store/${storeId}/history?page=${page}`),
  getQuickItems:    (storeId: string) => api.get(`/order-lists/store/${storeId}/quick-add`),
  openList:         (storeId: string) => api.post(`/order-lists/store/${storeId}`, {}),
  // Mark ordered (2026-12-20): the items the person saw as "to order"; one added after that goes on to the next list
  markOrdered:      (listId: string, itemIds: string[]) => api.patch(`/order-lists/${listId}/close`, { itemIds }),
  deliveryChecked:  (listId: string) => api.post(`/order-lists/${listId}/delivery-checked`, {}),
  schedule:         () => api.get('/order-lists/schedule'),
  setOrderDays:     (storeId: string, orderDays: number[]) => api.patch(`/order-lists/store/${storeId}/order-days`, { orderDays }),
  setDueDate:       (listId: string, dueDate: string) => api.patch(`/order-lists/${listId}/due-date`, { dueDate }),
  addItem:          (listId: string, data: object) => api.post(`/order-lists/${listId}/items`, data),
  updateItem:       (itemId: string, data: object) => api.patch(`/order-lists/items/${itemId}`, data),
  removeItem:       (itemId: string) => api.delete(`/order-lists/items/${itemId}`),
  updateItemStatus: (itemId: string, status: string) => api.patch(`/order-lists/items/${itemId}/status`, { status }),
  reorderItems:     (listId: string, items: { id: string; sortOrder: number }[]) =>
    api.patch(`/order-lists/${listId}/reorder`, { items }),
  printList:        (listId: string, notes?: string) => api.post(`/order-lists/${listId}/print`, { notes }),
  // each item's barcode for the printed list (2026-11-11): { [itemId]: { barcode, from } }
  barcodes:         (listId: string) => api.get(`/order-lists/${encodeURIComponent(listId)}/barcodes`),
  getPrintHistory:  (storeId: string, listId: string) => api.get(`/order-lists/store/${storeId}/print-history/${listId}`),
  restoreItems:     (storeId: string, closedListId: string, itemIds: string[]) =>
    api.post(`/order-lists/store/${storeId}/restore-items`, { closedListId, itemIds }),
};

export const orderCategoriesApi = {
  getApproved:    () => api.get('/order-categories'),
  submitNew:      (name: string) => api.post('/order-categories/submit', { name }),
  adminGetAll:    (status?: string) => api.get(`/order-categories/admin${status ? `?status=${status}` : ''}`),
  adminUpdate:    (id: string, data: { name?: string; status?: string }) => api.patch(`/order-categories/${id}`, data),
  adminDelete:    (id: string) => api.delete(`/order-categories/${id}`),
  getPendingCount: () => api.get('/order-categories/admin/pending-count'),
};

export const scannedProductApi = {
  list: (q?: string) => api.get('/scanned-products', { params: q ? { q } : undefined }),
  update: (id: string, data: { name?: string; category?: string | null; brand?: string | null }) =>
    api.patch(`/scanned-products/${id}`, data),
  delete: (id: string) => api.delete(`/scanned-products/${id}`),
  save: (data: { barcode: string; name: string; category?: string; brand?: string }) =>
    api.post('/scanned-products', data),
  fillFromPdi: () => api.post('/scanned-products/from-pdi', {}, { timeout: 180_000 }),   // HQ: every PDI item not in it yet (2026-11-11)
  // pages, filters and bulk changes (2026-11-11: about 18,000 products since the PDI lists went in)
  listPaged: (params: Record<string, string | number>) => api.get('/scanned-products', { params: Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null)) }),
  idsMatching: (params: Record<string, string | number>) => api.get('/scanned-products', { params: { ...Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null)), page: 1, idsOnly: '1' } }),
  bulkCategory: (ids: string[], category: string | null) => api.post('/scanned-products/bulk-category', { ids, category }, { timeout: 120_000 }),
  bulkDelete: (ids: string[]) => api.post('/scanned-products/bulk-delete', { ids }, { timeout: 120_000 }),
};

export const employeeRequestApi = {
  adminGetAll: (params?: { storeId?: string; status?: string }) => {
    const q = Object.entries(params || {}).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('&');
    return api.get(`/employee-requests/admin/all${q ? `?${q}` : ''}`);
  },
  getForStore: (storeId: string, status?: string) =>
    api.get(`/employee-requests/store/${storeId}${status ? `?status=${status}` : ''}`),
  submit: (data: { requestType: string; note?: string; lines: { name: string; quantity?: string; category?: string; notes?: string }[] }) =>
    api.post('/employee-requests', data),
  getMine: () => api.get('/employee-requests/mine'),
  getSuggestions: (q: string) => api.get(`/employee-requests/suggestions?q=${encodeURIComponent(q)}`),
  reviewRequest: (requestId: string, data: { lines: { id: string; action: 'ACCEPT' | 'REJECT'; rejectionReason?: string; rejectionNote?: string }[] }) =>
    api.patch(`/employee-requests/${requestId}/review`, data),
  getPendingCount: () => api.get('/employee-requests/pending-count'),
  getPendingCountByStore: () => api.get('/employee-requests/pending-by-store'),
};

export const hotFoodApi = {
  // Menu management
  getMenu:       (storeId?: string) => api.get(`/hot-food/menu${storeId ? `?storeId=${storeId}` : ''}`),
  createItem:    (data: { storeId?: string; name: string; description?: string; price: number; isAvailable?: boolean; estimatedMinutes?: number }) =>
    api.post('/hot-food/menu', data),
  updateItem:    (id: string, data: { name?: string; description?: string; price?: number; isAvailable?: boolean; estimatedMinutes?: number; storeId?: string }) =>
    api.patch(`/hot-food/menu/${id}`, data),
  deleteItem:    (id: string) => api.delete(`/hot-food/menu/${id}`),
  // Orders management
  getAllOrders:  (params?: { storeId?: string; status?: string }) => {
    const q = Object.entries(params || {}).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('&');
    return api.get(`/hot-food/orders/admin${q ? `?${q}` : ''}`);
  },
  updateStatus:  (orderId: string, status: string, estimatedMinutes?: number, reason?: string) =>
    api.patch(`/hot-food/orders/${orderId}`, { status, ...(estimatedMinutes != null && { estimatedMinutes }), ...(reason ? { reason } : {}) }),
  getAdminPendingCount: () => api.get('/hot-food/orders/admin/pending-count'),
  getStoresStatus: () => api.get('/hot-food/stores-status'),
};

// Hot food combos (HQ, 2026-10-12): an item with a drink the customer chooses, one price; featured ones lead the app's menu
export type HotFoodComboInput = {
  name: string; nameEs?: string | null; description?: string | null; catalogItemId: string; itemQuantity: number; drinks: string[]; price: number;
  regularPrice?: number | null; storeIds: string[]; fromTime?: string | null; toTime?: string | null; days?: number[]; isFeatured: boolean; isActive: boolean;
  startsAt?: string | null; teaseFrom?: string | null;   // its first moment, and when Coming soon begins before it (2026-11-22)
};
export const hotFoodCombosApi = {
  list: () => api.get('/hot-food/combos'),
  create: (data: HotFoodComboInput) => api.post('/hot-food/combos', data),
  update: (id: string, data: HotFoodComboInput | { isActive?: boolean; isFeatured?: boolean }) => api.patch(`/hot-food/combos/${id}`, data),
  remove: (id: string) => api.delete(`/hot-food/combos/${id}`),
};

// HQ settings (2026-10-12): rules, feature switches, business details and the history of every settings change
export const settingsApi = {
  get: () => api.get('/settings'),
  saveRules: (values: Record<string, number>) => api.put('/settings/rules', { values }),
  saveFeatures: (features: Record<string, boolean>) => api.put('/settings/features', { features }),
  saveBusiness: (data: { supportPhone: string; supportEmail: string; supportHours: string }) => api.put('/settings/business', data),
  // The joining bonus (2026-10-17): on/off, days, items (an item without a key is new)
  saveTheme: (data: { preset?: 'NONE' | 'HALLOWEEN' | 'THANKSGIVING' | 'CHRISTMAS' | 'NEW_YEAR' | 'GAME_DAY'; startsOn?: string | null; endsOn?: string | null; intro?: boolean; background?: boolean }) => api.put('/settings/theme', data),
  saveWelcome: (data: {
    enabled?: boolean; days?: number; items?: { key?: string; name: string; nameEs: string; emoji: string; active: boolean }[];
    minSpend?: number; stores?: Record<string, { enabled: boolean; minSpend: number | null; items: string[] | null }>;
  }) => api.put('/settings/welcome', data),
  history: (limit = 100) => api.get('/settings/history', { params: { limit } }),
  // What any signed-in screen may read (the numbers HQ set that words on the page repeat)
  app: () => api.get('/settings/app'),
  savePointsExpiry: (data: { enabled?: boolean; days?: number; warnDays?: number }) => api.put('/settings/points-expiry', data),
  pointsExpiryPreview: (days: number) => api.get('/settings/points-expiry/preview', { params: { days } }),
};

// Hot food menus by time (HQ, 2026-11-10): Breakfast and the like, a store's own times, the items in each
export type DaypartInput = { name: string; nameEs?: string | null; fromTime: string; toTime: string; days: number[]; lastCallMinutes: number; isActive: boolean };
export const hotFoodMenusApi = {
  list: () => api.get('/hot-food/dayparts'),
  create: (data: DaypartInput) => api.post('/hot-food/dayparts', data),
  update: (id: string, data: Partial<DaypartInput>) => api.patch(`/hot-food/dayparts/${encodeURIComponent(id)}`, data),
  remove: (id: string) => api.delete(`/hot-food/dayparts/${encodeURIComponent(id)}`),
  setStore: (id: string, storeId: string, data: { mode: 'chain' | 'own' | 'off'; fromTime?: string; toTime?: string; days?: number[] }) =>
    api.put(`/hot-food/dayparts/${encodeURIComponent(id)}/stores/${encodeURIComponent(storeId)}`, data),
  setItems: (id: string, itemIds: string[]) => api.put(`/hot-food/dayparts/${encodeURIComponent(id)}/items`, { itemIds }),
};

// Store menus grid (2026-10-20): which stores carry which item and what is in stock, read and changed for many at once
export const hotFoodGridApi = {
  get: () => api.get('/hot-food/menu-grid'),
  apply: (changes: { itemId: string; storeId: string; carried?: boolean; available?: boolean }[]) => api.post('/hot-food/menu-grid', { changes }),
};

export const hotFoodCatalogApi = {
  getAll: () => api.get('/hot-food/catalog'),
  create: (formData: FormData) =>
    api.post('/hot-food/catalog', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  update: (id: string, data: Partial<{ name: string; description: string | null; price: number; estimatedMinutes: number | null; category: string | null; isFeatured: boolean; options: unknown }>) =>
    api.patch(`/hot-food/catalog/${id}`, data),
  // The order of the app menu's sections (2026-11-10); [] = the suggested order
  getCategoryOrder: () => api.get('/hot-food/category-order'),
  setCategoryOrder: (order: string[]) => api.put('/hot-food/category-order', { order }),
  updateImage: (id: string, formData: FormData) =>
    api.patch(`/hot-food/catalog/${id}/image`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  delete: (id: string) => api.delete(`/hot-food/catalog/${id}`),
  getStoreAssignments: (id: string) => api.get(`/hot-food/catalog/${id}/stores`),
  assignToStore: (id: string, storeId: string) =>
    api.post(`/hot-food/catalog/${id}/stores`, { storeId }),
  removeFromStore: (id: string, storeId: string) =>
    api.delete(`/hot-food/catalog/${id}/stores/${storeId}`),
};

export const welcomeBonusApi = {
  getStatus:       () => api.get('/welcome-bonus'),
  getForCustomer:  (qrCode: string) => api.get(`/welcome-bonus/customer/${encodeURIComponent(qrCode)}`),
  confirm:         (claimCode: string, storeId?: string) => api.post('/welcome-bonus/confirm', { claimCode, storeId }),
};

// Win-back gifts (2026-10-16, Customers > Win back): a few points with a push for customers who have not been back
export type WinBackSend = { quietDays: number; storeId: string | null; title: string; titleEs?: string | null; message: string; messageEs?: string | null; amount: number; expectedCount: number };
export const winBackApi = {
  preview: (quietDays: number, storeId: string | null) => api.get('/winback/preview', { params: { quietDays, ...(storeId ? { storeId } : {}) } }),
  list: () => api.get('/winback'),
  send: (data: WinBackSend) => api.post('/winback', data, { timeout: 120_000 }),
};

export type GrantLine ={ category: string; amount: number; gasGallons?: number; gasPricePerGallon?: number };

// HQ's Grant & Redeem page (2026-10-15): the cashier's scan screen on the admin site, for an employee with no phone who sends HQ photos of
// the customer's QR and the receipt. The same server calls as the app; each one names the employee who served (servedById).
export const counterApi = {
  findCustomers: (q: string) => api.get('/points/hq/customers', { params: { q } }),
  storeStaff: (storeId: string) => api.get(`/points/hq/staff/${storeId}`),
  stores: () => api.get('/stores/gas-prices'),
  customerInfo: (qrCode: string) => api.get(`/points/customer-info/${encodeURIComponent(qrCode)}`),
  heldRewards: (qrCode: string) => api.get(`/catalog/pending/${encodeURIComponent(qrCode)}`),
  welcomeGift: (qrCode: string, storeId?: string) => api.get(`/welcome-bonus/customer/${encodeURIComponent(qrCode)}`, { params: { offer: 1, ...(storeId ? { storeId } : {}) } }),
  rewards: () => api.get('/catalog'),
  preview: (customerQrCode: string, storeId: string, lines: { category: string; amount: number; gasGallons?: number }[]) =>
    api.post('/points/preview', { customerQrCode, storeId, lines }),
  // One line of the sale; siblingIds = the lines of this sale already created, so this one is not taken for a duplicate
  grant: (customerQrCode: string, storeId: string, servedById: string, line: GrantLine, siblingIds: string[]) =>
    api.post('/points/grant', {
      customerQrCode, storeId, servedById, siblingIds, purchaseAmount: line.amount, category: line.category,
      ...(line.gasGallons ? { isGas: true, gasGallons: line.gasGallons, ...(line.gasPricePerGallon ? { gasPricePerGallon: line.gasPricePerGallon } : {}) } : {}),
    }),
  // file null = HQ enters the sale without a receipt photo (2026-10-20): the server credits it and the Activity Log says so
  uploadReceipt: (transactionId: string, file: File | null) => {
    if (!file) return api.post(`/points/grant/${transactionId}/receipt`, { noReceipt: true });
    const fd = new FormData();
    fd.append('receipt', file);
    return api.post(`/points/grant/${transactionId}/receipt`, fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60_000 });
  },
  // Receipt auto-fill (2026-10-16): a smaller copy for the reader, the original photo's fingerprint for the "already used" checks
  readReceipt: (image: Blob, customerQrCode: string, storeId: string, originalHash: string) => {
    const fd = new FormData();
    fd.append('image', image, 'receipt.jpg');
    fd.append('customerQrCode', customerQrCode);
    fd.append('storeId', storeId);
    fd.append('originalHash', originalHash);
    return api.post('/points/hq/receipt-read', fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 75_000 });
  },
  linkReceipt: (readId: string, transactionIds: string[]) => api.post(`/points/hq/receipt-read/${readId}/link`, { transactionIds }),
  redeem: (customerQrCode: string, storeId: string, servedById: string, amount: number) =>
    api.post('/points/redeem', { customerQrCode, storeId, servedById, amount }),
  tierBenefit: (customerQrCode: string, storeId: string, servedById: string) =>
    api.post('/points/tier-benefit', { customerQrCode, storeId, servedById }),
  catalogRedeem: (customerQrCode: string, storeId: string, servedById: string, catalogItemId: string) =>
    api.post('/points/catalog-redeem', { customerQrCode, storeId, servedById, catalogItemId }),
  confirmHeld: (redemptionId: string, storeId: string, servedById: string) =>
    api.post(`/catalog/redeem/${redemptionId}/confirm`, { storeId, servedById }),
  confirmWelcome: (claimCode: string, storeId: string, servedById: string) =>
    api.post('/welcome-bonus/confirm', { claimCode, storeId, servedById }),
  giveWelcome: (qrCode: string, rewardType: string, storeId: string, servedById: string) =>
    api.post('/welcome-bonus/give', { qrCode, rewardType, storeId, servedById }),
};

export const dailyReportApi = {
  getByDate: (storeId?: string, date?: string) => {
    const params = new URLSearchParams();
    if (storeId) params.set('storeId', storeId);
    if (date) params.set('date', date);
    const qs = params.toString();
    return api.get(`/daily-reports${qs ? `?${qs}` : ''}`);
  },
};

export const dailyTaskApi = {
  getAll: (storeId?: string) => {
    const q = storeId ? `?storeId=${encodeURIComponent(storeId)}` : '';
    return api.get(`/admin/daily-tasks${q}`);
  },
  create: (data: { shift: string; title: string; description?: string; storeId?: string; sortOrder?: number }) =>
    api.post('/admin/daily-tasks', data),
  update: (id: string, data: Partial<{ shift: string; title: string; description: string | null; storeId: string | null; sortOrder: number; isActive: boolean }>) =>
    api.patch(`/admin/daily-tasks/${id}`, data),
  delete: (id: string) => api.delete(`/admin/daily-tasks/${id}`),
  seedDefaults: () => api.post('/admin/daily-tasks/seed'),
  /** A 2-shift store: copy the chain's Middle tasks into its own Opening or Closing list (ones it already has are skipped) */
  copyMiddle: (storeId: string, to: 'OPENING' | 'CLOSING') => api.post('/admin/daily-tasks/copy-middle', { storeId, to }),
};

// Refer a friend (HQ): every referral with totals, and the amounts and limits
export type ReferralSettings = { enabled: boolean; referrerReward: number; friendReward: number; minPurchase: number; monthlyLimit: number; windowDays: number };
export const referralsApi = {
  list: (status?: string, page = 1) => api.get('/referrals', { params: { ...(status ? { status } : {}), page } }),
  saveSettings: (s: ReferralSettings) => api.put('/referrals/settings', s),
};

// App versions the phones compare themselves with (read: anyone; save: Dev Admin)
// Receipt scanning (HQ, in testing 2026-10-11): who can scan (off, test phones, everyone) and the latest scans with what the AI read
export const receiptScanApi = {
  getSettings: () => api.get('/receipt-scan/settings'),
  saveSettings: (data: { mode: 'OFF' | 'TEST' | 'ALL'; testPhones: string[] }) => api.put('/receipt-scan/settings', data),
  recent: (limit = 30) => api.get('/receipt-scan/recent', { params: { limit } }),
  // Receipts for HQ to check (2026-12-08)
  hqChecks: () => api.get('/receipt-scan/hq-check'),
  approveHqCheck: (id: string, data: { storeId: string; date: string; time?: string | null; receiptNumber?: string | null; total?: number | null; lines: { category: string; amount: number; gallons?: number | null }[]; confirm?: boolean }) =>
    api.post(`/receipt-scan/hq-check/${id}/approve`, data),
  rejectHqCheck: (id: string, reason: string) => api.post(`/receipt-scan/hq-check/${id}/reject`, { reason }),
};

export const appVersionApi = {
  get: () => api.get('/app/version'),
  save: (data: { android: string; ios: string }) => api.put('/app/versions', data),   // the oldest version allowed per platform
};

// Update notes for customers (2026-12-14, Settings > App): what each app version brings and what is coming next
export interface NoteRelease { version: string; out: boolean; date: string | null; lines: { emoji: string; en: string; es: string }[] }
export const releaseNotesApi = {
  get: () => api.get('/app/release-notes'),
  save: (data: { releases: NoteRelease[]; updatedAt: string | null }) => api.put('/app/release-notes', data),
};

// Analytics tabs (Dev Admin): the same window as the Analytics page (range, or from/to) and an optional store
export type InsightParams = { from?: string; to?: string; range?: string; storeId?: string };
export const insightsApi = {
  customers:  (params: InsightParams) => api.get('/analytics/customers', { params }),
  promotions: (params: InsightParams) => api.get('/analytics/promotions', { params }),
  points:     (params: InsightParams) => api.get('/analytics/points', { params }),
  staff:      (params: InsightParams) => api.get('/analytics/staff', { params }),
  heatmap:    (params: InsightParams) => api.get('/analytics/heatmap', { params }),
  forecast:   (params: { storeId?: string }) => api.get('/analytics/forecast', { params }),
  scorecards: () => api.get('/analytics/scorecards'),
};

export const inventoryAnalyticsApi = {
  restock:        (params: { storeId?: string; period: string }) => api.get('/inventory/analytics/restock', { params }),
  demand:         (params: { storeId?: string; period: string }) => api.get('/inventory/analytics/demand', { params }),
  rewardsHotFood: (params: { storeId?: string; period: string }) => api.get('/inventory/analytics/rewards-hotfood', { params }),
  get: (params?: { storeId?: string; period?: string; category?: string }) => {
    const q = Object.entries(params || {}).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`).join('&');
    return api.get(`/inventory/analytics${q ? `?${q}` : ''}`);
  },
  getItemSuggestions: (params: { q: string; category?: string }) => {
    const qs = new URLSearchParams({ q: params.q, pdi: '1' });   // pdi=1: the stores' PDI item names too, tagged (2026-11-11, as the app since 2026-11-08)
    if (params.category) qs.set('category', params.category);
    return api.get(`/order-lists/suggestions?${qs.toString()}`);
  },
};

// The admin shell's sidebar badges and command palette bell: every "something is waiting" count in one
// request. See useAdminBadges.ts.
export const adminApi = {
  getBadgeCounts: () => api.get('/admin/badges'),
  /** HQ alerts read (or unread) for every HQ admin, on every computer. */
  setNotificationsRead: (ids: string[], read = true) => api.post('/admin/notifications/read', { ids, read }),
};

// Invoices to PDI (2026-10-27): a vendor invoice's photos read into the file PDI imports (pages/PdiInvoices.tsx, pages/PdiInvoice.tsx)
// The Items page (2026-11-10): every product in the stores' PDI item lists, read only
export const itemsApi = {
  list: (params: Record<string, string | number>) => api.get('/items', { params: Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null)) }),
  get: (key: string) => api.get(`/items/${encodeURIComponent(key)}`),
  // 2026-11-11: price history, shelf labels from PDI, margins, deal ideas, reward costs, hot food against the register
  changes: (params: Record<string, string | number>) => api.get('/items/changes', { params: Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null)) }),
  labelCandidates: (params: Record<string, string | number>) => api.get('/items/label-candidates', { params: Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null)) }),
  makeLabels: (storeId: string, keys: string[]) => api.post('/items/make-labels', { storeId, keys }, { timeout: 180_000 }),
  margins: (storeId: string) => api.get('/items/margins', { params: { storeId } }),
  dealIdeas: (params: Record<string, string | number>) => api.get('/items/deal-ideas', { params: Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null)) }),
  rewardCosts: () => api.get('/items/reward-costs'),
  setRewardQuery: (id: string, pdiQuery: string | null) => api.patch(`/items/reward-costs/${encodeURIComponent(id)}`, { pdiQuery }),
  hotFoodCheck: () => api.get('/items/hot-food-check'),
  setHotFoodQuery: (id: string, pdiQuery: string | null) => api.patch(`/items/hot-food-check/${encodeURIComponent(id)}`, { pdiQuery }),
  useHotFoodRegisterPrice: (id: string) => api.post(`/items/hot-food-check/${encodeURIComponent(id)}/use-register`, {}),
  useHotFoodRegisterPriceAll: () => api.post('/items/hot-food-check/use-register-all', {}, { timeout: 120_000 }),
};

export const pdiInvoicesApi = {
  meta: () => api.get('/pdi-invoices/meta'),
  /** vendorId 'none': the invoices still waiting for someone to say which vendor they are from */
  list: (params: { storeId?: string; vendorId?: string; page?: number }) => api.get('/pdi-invoices', { params }),
  /** The photos in the order the person put them; the reading starts on the server (the vendor is read off the invoice) and the page asks
   *  until it is done. */
  create: (storeId: string, photos: Blob[]) => {
    const fd = new FormData();
    fd.append('storeId', storeId);
    photos.forEach((p, i) => fd.append('photos', p, `photo${i + 1}.jpg`));
    return api.post('/pdi-invoices', fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 });
  },
  get: (id: string) => api.get(`/pdi-invoices/${id}`),
  update: (id: string, body: { vendorId?: string; paper?: unknown; check?: { key: string; on: boolean }[]; units?: { upc: string; unitsPerCase: number; description?: string }[] }) =>
    api.patch(`/pdi-invoices/${id}`, body),
  read: (id: string) => api.post(`/pdi-invoices/${id}/read`),
  file: (id: string) => api.get(`/pdi-invoices/${id}/file`, { responseType: 'blob' }),
  remove: (id: string) => api.delete(`/pdi-invoices/${id}`),
  // the vendors whose invoices are read (2026-10-28): anyone using the page adds one; HQ edits and deletes
  vendors: () => api.get('/pdi-vendors'),
  createVendor: (body: PdiVendorInput & { invoiceId?: string }) => api.post('/pdi-vendors', body),
  updateVendor: (id: string, body: Partial<PdiVendorInput> & { aliases?: string[] }) => api.patch(`/pdi-vendors/${id}`, body),
  removeVendor: (id: string) => api.delete(`/pdi-vendors/${id}`),
  // each store's item list as PDI knows it (2026-11-06): HQ uploads PDI's item report; the invoice lines are checked against it
  itemLists: () => api.get('/pdi-items/lists'),
  importItems: (storeId: string, file: File, anyway = false) => {
    const fd = new FormData();
    fd.append('storeId', storeId);
    if (anyway) fd.append('anyway', 'true');   // the file does not look like the store's last list, and HQ said it is (2026-11-11)
    fd.append('file', file, file.name);
    return api.post('/pdi-items/import', fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 180_000 });
  },
  searchItems: (storeId: string, q: string) => api.get('/pdi-items/search', { params: { storeId, q } }),
  labelPrices: (storeId: string) => api.get('/pdi-items/label-prices', { params: { storeId } }),
  // a barcode's name and usual register price in the PDI item lists, for a new label (2026-11-08)
  barcodeInfo: (barcode: string) => api.get('/pdi-items/barcode', { params: { barcode } }),
  // PDI items by name with their usual register price, for a reward with no shelf label (2026-11-08)
  rewardSearch: (q: string, storeId?: string) => api.get('/pdi-items/reward-search', { params: { q, ...(storeId ? { storeId } : {}) } }),
  // a deal's price against each store's register, for the deal form (2026-11-10)
  dealCheck: (q: string, dealText: string) => api.get('/pdi-items/deal-check', { params: { q, dealText } }),
  // labels at a store onto the register price from its PDI list (2026-11-08); addMissing also adds the ones not on the store's list
  applyLabelPrices: (storeId: string, labelIds: string[], addMissing: boolean) =>
    api.post('/pdi-items/label-prices/apply', { storeId, labelIds, addMissing }, { timeout: 180_000 }),
  // HQ (2026-11-11): every label with no price (or those given) gets its chain price from PDI, then each store's copy its register price
  fillLabelPrices: (labelIds?: string[]) => api.post('/pdi-items/label-prices/fill', labelIds ? { labelIds } : {}, { timeout: 300_000 }),
  // HQ: every catalog label on every store that sells it, at that store's register price (stand-in stores left out)
  addLabelsEverywhere: () => api.post('/pdi-items/label-prices/add-everywhere', {}, { timeout: 900_000 }),
};
export interface PdiVendorInput {
  name: string; pdiCode: string; sellsBy: 'CASE' | 'EACH'; itemDigits: 'FIRST6' | 'LAST6' | 'NONE'; itemLength?: number | null; readerNotes?: string;
}

export default api;
