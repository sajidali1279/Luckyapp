import { createChallenge, listChallenges, updateChallenge, myChallenges } from '../controllers/challenges.controller';
import { Router } from 'express';
import { Role } from '@prisma/client';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { clientKey } from '../utils/rateLimitKey';

import { authenticate, requireRole, requireStoreAccess } from '../middleware/auth';
import { register, login, changePin, updateProfile, uploadAvatar, deleteAvatar, createStaffAccount, createSuperAdmin, listStaff, editStaffAccount, toggleUserActive, resetUserPin, setUserStores, getAccountFootprint, listCustomers, exportCustomersCsv, getCustomerDetail, grantGoodwillCredit, registerPushToken, removePushToken, setLanguage, setBirthday, getMe, addUserStore, removeUserStore, deleteUser, updateEmail, verifyFirebaseReset, resetPin, confirm21, decline21, deleteOwnAccount } from '../controllers/auth.controller';
import {
  initiateGrant, previewGrant, cancelGrant, getCashierRecent,
  uploadReceiptAndApprove,
  reviewFlaggedTransaction,
  voidTransaction,
  getMyTransactions,
  rejectTransaction,
  getStoreTransactions,
  getStoreSummary,
  getTransactionsPendingCount,
  redeemCredits,
  getPlatformSummary,
  getPlatformTrend,
  getPlatformCompare,
  getStoreHealth,
  getAllTransactions,
  exportTransactionsCsv,
  getCustomerInfo,
  getMyBenefitStatus,
  claimTierBenefit,
  processCatalogRedemption,
  hqFindCustomers,
  hqStoreStaff,
  getMyExpiry, getCustomerExpiry, undoCustomerExpiry,
} from '../controllers/points.controller';
import { getCatalog, getAllCatalog, createCatalogItem, updateCatalogItem, deleteCatalogItem, deleteCatalogItemForever, customerInitiateRedemption, getMyRedemptions, cancelRedemption, getPendingRedemptionsForCustomer, confirmRedemption } from '../controllers/catalog.controller';
import {
  createOffer, getActiveOffers, updateOffer, deleteOffer, getOffersHistory, getOfferResults, setOfferImage, removeOfferImage, translateOffer,
  createBanner, getActiveBanners, deleteBanner, updateBanner,
  estimateOfferCost, getPromotionIdeas, getComboIdeas, dismissComboIdea, restoreComboIdeas,
  listShelfDeals,
  setShelfDealsHidden,
  setShelfDealHidden,
} from '../controllers/offers.controller';
import { getAutopilot, setAutopilot, stopAutopilotOffers } from '../controllers/offerAutopilot.controller';
import { createOfferRequest, listOfferRequests, withdrawOfferRequest, approveOfferRequest, declineOfferRequest } from '../controllers/offerRequests.controller';
import {
  generateReceiptToken,
  getReceiptToken,
  selfGrant,
  getStoreApiKey,
  regenerateStoreApiKey,
} from '../controllers/receipt.controller';
import { getAuditLogs, getAuditStats } from '../controllers/audit.controller';
import { getMappings, addMapping, deleteMapping, getMyMappings } from '../controllers/keywordMappings.controller';
import { getMyNotifications, markAllRead, markOneRead, getUnreadCount, getHomeAnnouncement, broadcastNotification, getBroadcastAudience, listBroadcasts } from '../controllers/notifications.controller';
import { getMyChatStores, getChatPeople, getMessages, sendMessage, clearChat, getUnreadCount as getChatUnreadCount, getUnreadCountByStore as getChatUnreadCountByStore } from '../controllers/chat.controller';
import { submitRequest, getMyRequests, getStoreRequestsList, getPendingCount, getPendingCountByStore, acknowledgeRequest } from '../controllers/storeRequest.controller';
import { submitProductRequest, getMyProductRequests, getStoreProductRequests, respondToProductRequest, getPendingProductRequestCount, getPendingProductRequestCountByStore, checkProductAtStore } from '../controllers/productRequest.controller';
import {
  getActiveList, getListHistory, getListById, getListBarcodes, openList, closeList,
  addItem, updateItem, removeItem, updateItemStatus, reorderItems,
  printList, getPrintHistory, restoreItems, getItemSuggestions, adminGetAllLists, getQuickAddItems,
  checkDelivery, getOrderSchedule, setOrderDays, setDueDate,
} from '../controllers/orderList.controller';
import {
  submitRequest as submitItemRequest,
  getStoreRequests as getStoreItemRequests,
  adminGetAllRequests as adminGetAllItemRequests,
  getMyRequests as getMyItemRequests,
  getRejectedLines,
  reviewRequest,
  getEmployeeSuggestions,
  getItemRequestsPendingCount,
  getItemRequestsPendingCountByStore,
} from '../controllers/employeeRequest.controller';
import {
  getCategories as getOrderCategories,
  submitCategory,
  adminGetCategories,
  getPendingCategoryCount,
  adminUpdateCategory,
  adminDeleteCategory,
} from '../controllers/orderCategory.controller';
import { getInventoryAnalytics } from '../controllers/inventoryAnalytics.controller';
import { getStoreBadges } from '../controllers/storeBadges.controller';
import { getRestockInsights, getDemandInsights, getRewardsHotFoodInsights } from '../controllers/inventoryInsights.controller';
import { getAppVersion, updateAppVersions } from '../controllers/appVersion.controller';
import { getReleaseNotes, putReleaseNotes } from '../controllers/releaseNotes.controller';
import { hqReadReceipt, hqLinkReceipt } from '../controllers/hqReceipt.controller';
import {
  pdiMeta, listPdiInvoices, createPdiInvoice, getPdiInvoice, updatePdiInvoice, rereadPdiInvoice, downloadPdiFile, deletePdiInvoice,
  listPdiVendors, createPdiVendor, updatePdiVendor, deletePdiVendor,
} from '../controllers/pdiInvoice.controller';
import { MAX_PHOTOS as PDI_MAX_PHOTOS } from '../utils/pdiRead';
import { listPdiItemLists, importPdiItems, searchPdiItems, labelPriceCheck, registerPrice, applyRegisterPrices, barcodeInfo, rewardSearch, dealCheck, fillLabelPrices, addLabelsEverywhere } from '../controllers/pdiItems.controller';
import { listItems, getItem, listChanges, labelCandidates, makeLabels, margins, dealIdeasList, rewardCosts, setRewardQuery, hotFoodCheck, setHotFoodQuery, useHotFoodRegisterPrice, useHotFoodRegisterPriceAll } from '../controllers/items.controller';
import { previewWinBack, sendWinBack, listWinBacks } from '../controllers/winBack.controller';
import { getMyReferrals, checkReferralCode, claimReferral, listReferrals, updateReferralSettings } from '../controllers/referral.controller';
import { getCustomerProfile, getCustomerActivity, listCustomerNotes, addCustomerNote, deleteCustomerNote, unlockCustomer, getCustomerHistory, getCustomerReceiptCards, testUserPush } from '../controllers/customerProfile.controller';
import { getCustomerInsights, getPromotionInsights, getPointsInsights, getStaffInsights, getHeatmap, getForecast, getScorecards } from '../controllers/insights.controller';
import { lookupBarcode, saveProduct, listProducts, updateProduct, deleteProduct, fillFromPdi, bulkSetCategory, bulkDeleteProducts } from '../controllers/scannedProduct.controller';
import { extractFromPhoto } from '../controllers/catalogImport.controller';
import { getAllLabels, createLabel, updateLabel, deleteLabel, markLabelsPrinted, getStoreLabels, upsertStoreLabel, updateStoreLabel, removeStoreLabel, getLabelImpact, getLabelsCoverage, pushLabelToAllStores, lookupStoreLabelByBarcode, getLabelsHealthSummary } from '../controllers/labels.controller';
import { setAdminNotificationsRead } from '../controllers/adminNotificationReads.controller';
import { getGasGroups, putGasGroups } from '../controllers/gasGroups.controller';
import { getComingSoon, postRemind } from '../controllers/dealTeasers.controller';
import { listDesigns, createDesign, updateDesign, deleteDesign, listImages, uploadImage, deleteImage, listStickers, createSticker, updateSticker, deleteSticker, getCategoryDesigns, putCategoryDesign, imageFromUrl } from '../controllers/labelDesigns.controller';
import { getBarcodeDuplicates, mergeLabels, importLabels, getDealRecommendations, dismissDealRecommendation, restoreDealRecommendations, getDealSettings, updateDealSettings, setDealsBulk, resetDealLearning } from '../controllers/labelCleanup.controller';
import {
  getStoreSchedule,
  getTodayRoster,
  getDayRoster,
  assignShift,
  removeShift,
  getMySchedule,
  createShiftRequest,
  getStoreRequests,
  getRequestsPendingCount as getShiftRequestsPendingCount,
  getRequestsPendingCountByStore,
  updateShiftRequest,
  getStoreEmployees,
  getVacancies,
} from '../controllers/schedule.controller';
import { getMyStaffToday, staffCheckIn, getStaffAttendance } from '../controllers/staffCheckIn.controller';
import { getScanAccess, scanReceipt, getMyScans, getScanSettings, putScanSettings, getRecentScans } from '../controllers/receiptScan.controller';
import { listHqChecks, approveHqCheck, rejectHqCheck } from '../controllers/receiptHqCheck.controller';
import { listCombos, createCombo, updateCombo, deleteCombo } from '../controllers/hotFoodCombo.controller';
import { listDayparts, createDaypart, updateDaypart, deleteDaypart, setDaypartStore, setDaypartItems } from '../controllers/hotFoodMenus.controller';
import { getActiveFlash, listFlash, createFlash, endFlash, getFlashPresets, putFlashPresets } from '../controllers/engagementFlash.controller';
import { getFriendsBoard, joinFriendsBoard, leaveFriendsBoard } from '../controllers/engagementFriends.controller';
import { getGame, postPlay } from '../controllers/engagementGames.controller';
import { getEngagementConfig, getMyEngagement, postRatePrompt, postTierUp, createWeeklyChallenge, postCheckIn, putGasAlert, deleteGasAlert, getEngagementHq, putEngagement, createGoal, updateGoal } from '../controllers/engagement.controller';
import { getSettings, putRules, putFeatures, putBusiness, putWelcome, putTheme, getAppTheme, putPointsExpiry, getPointsExpiryPreview, getSettingsHistory, getAppSettings } from '../controllers/settings.controller';
import {
  createThread, getThreads, getThread, sendMessage as sendSupportMessage, resolveThread,
  getUnreadCount as getSupportUnreadCount, updatePriority, getSupportStats,
} from '../controllers/support.controller';
import {
  submitPromotionRequest,
  getPublishedPromotions,
  getMyPromotionRequest,
  getAllPromotionRequests,
  getPendingPromotionCount,
  publishPromotion,
  createManualPromotion,
  rejectPromotion,
  deletePromotion,
  getPromotionSettings,
  updatePromotionSettings,
  recordPromotionSeen,
} from '../controllers/promotions.controller';
import {
  getWelcomeBonusStatus,
  claimWelcomeBonus,
  getCustomerWelcomeBonus,
  confirmWelcomeBonus, giveWelcomeBonus,
} from '../controllers/welcome-bonus.controller';
import {
  submitApplication,
  getApplications,
  getNewApplicationCount,
  updateApplication,
  deleteApplication,
} from '../controllers/careers.controller';
import {
  getActiveOpenings,
  getAllOpenings,
  createOpening,
  updateOpening,
  deleteOpening,
} from '../controllers/jobOpenings.controller';
import { submitDispute, getMyDisputes, getStoreDisputes, getStorePendingDisputeCount, getMyStoresPendingDisputeCount, getMyStoresPendingDisputeCountByStore, getAllDisputes, getPendingDisputeCount, resolveDispute } from '../controllers/dispute.controller';
import {
  getMenu as getHotFoodMenu,
  createItem as createHotFoodItem,
  updateItem as updateHotFoodItem,
  deleteItem as deleteHotFoodItem,
  getMenuCategories as getHotFoodMenuCategories,
  getAllOrders as getHotFoodOrders,
  updateOrderStatus,
  customerCancelOrder as cancelMyHotFoodOrder,
  moreTimeForOrder,
  imHereForOrder,
  setHotFoodAutoCancel,
  getStoreMenu,
  getStoreAllItems,
  updateCatalogStoreAvailability,
  placeOrder,
  getMyOrders as getMyHotFoodOrders,
  getStoreOrders,
  getStorePendingCount,
  getMyStoresPendingCount,
  getAdminPendingCount as getHotFoodAdminPendingCount,
  getHotFoodHours,
  updateHotFoodHours,
  clearHotFoodHours,
  getHotFoodStoresStatus,
  getHotFoodPickupStores,
  getCatalog as getHotFoodCatalog,
  createCatalogItem as createHotFoodCatalogItem,
  updateCatalogItem as updateHotFoodCatalogItem,
  updateCatalogItemImage as updateHotFoodCatalogItemImage,
  deleteCatalogItem as deleteHotFoodCatalogItem,
  getCatalogItemStores as getHotFoodCatalogItemStores,
  assignCatalogItemToStore as assignHotFoodCatalogItemToStore,
  removeCatalogItemFromStore as removeHotFoodCatalogItemFromStore,
  ranOutOfItem as ranOutOfHotFoodItem,
  backInStock as hotFoodBackInStock,
  getCategoryOrder as getHotFoodCategoryOrder,
  setCategoryOrder as setHotFoodCategoryOrder,
} from '../controllers/hotFood.controller';
import { getMenuGrid, applyMenuGrid } from '../controllers/hotFoodMenuGrid.controller';
import {
  getCustomerLeaderboard,
  getEmployeeLeaderboard,
  submitRating,
  getPendingRatings,
  getMyRatingSummary,
} from '../controllers/leaderboard.controller';
import { getLabelPrinter, updateLabelPrinter, applyLabelPrinterToAllStores } from '../controllers/labelPrinter.controller';
import { getLaunchStats } from '../controllers/launch.controller';
import { createReport, getTodayReports, getReportsByDate } from '../controllers/dailyReport.controller';
import { getTasks, adminGetTasks, createTask, updateTask, deleteTask, seedDefaultTasks, copyMiddleTasks } from '../controllers/dailyTask.controller';
import { getAccount, updateEmailAlerts, signOutOthers, hqPingRoute, hqSignOutRoute, hqPresenceRoute } from '../controllers/account.controller';
import { createNotice, getAllNotices, deactivateNotice, updateNotice, deleteNotice, getActiveNotices } from '../controllers/adminNotice.controller';
import {
  updateStoreBilling,
  getAllStoresBilling,
  getStoreById,
  getStores,
  createStore,
  getAccessibleStores,
  updateStore,
  updateGasPrices,
  updateOrderInstructions,
  getAllGasPrices,
  createBillingRecord,
  markBillingPaid,
  unmarkBillingPaid,
  recalculateBillingRecord,
  markPeriodPaid,
  getExtraCharges,
  updateBillingRecord,
  deleteBillingRecord,
  getDevRevenue,
  getAnalytics,
  exportAnalyticsCsv,
  getCashbackHealth,
  getCategoryRates,
  updateCategoryRate,
  getDevCutRate,
  updateDevCutRate,
  getTierRates,
  updateTierRate,
  updateTierRates,
  getRatesLastChange,
  generateMonthlyBilling,
  generateAllMissingBills,
  getMonthlyRecords,
  seedTestTransactions,
  sendBillingReport,
  getSuperAdminInvoices,
  getBillingPendingCount,
  getBillingHeartbeat,
  getStorePlanHistory,
  getSuperAdminNotifications,
  getDevAdminNotifications,
} from '../controllers/billing.controller';
import { getAdminBadgeCounts } from '../controllers/adminBadges.controller';
import {
  getStoreHours,
  updateStoreHours,
  addStoreHoliday,
  deleteStoreHoliday,
} from '../controllers/storeHours.controller';

const router = Router();
import { getActiveMissing, getMissingPublic, reportMissing, listMissing, createMissing, updateMissing, replaceMissingPhoto, confirmMissing, endMissing, previewMissingAlert, sendMissingAlert,
  requestMissing, getMyMissingRequest, listMissingRequests, approveMissingRequest, declineMissingRequest } from '../controllers/missingPersons.controller';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }); // 10MB

// ─── Auth ─────────────────────────────────────────────────────────────────────
router.get('/referrals/check', checkReferralCode);                                  // Whose invite code it is (no sign-in: the sign-up screen)
router.get('/app/theme', getAppTheme);                                             // What theme the app shows today (no sign-in: asked when the app opens)
router.get('/app/version', getAppVersion);                                         // Latest + minimum app version per platform (no sign-in: asked when the app opens)
router.get('/app/release-notes', getReleaseNotes);                                 // What each app version brings + what is coming next (no sign-in: the app asks it)
router.post('/auth/register', register);                                          // New customer signup
router.post('/auth/login', login);
router.post('/auth/hq-ping', authenticate, requireRole(Role.STORE_MANAGER), hqPingRoute);        // HQ's "still here" signal (only Super Admins tracked)
router.post('/auth/hq-signout', authenticate, requireRole(Role.STORE_MANAGER), hqSignOutRoute);  // Sign out pressed on HQ
router.get('/auth/hq-presence', authenticate, requireRole(Role.DEV_ADMIN), hqPresenceRoute);    // Dev Admin: which Super Admins are on HQ (Staff page)                                                // Phone + PIN login
router.patch('/auth/pin', authenticate, changePin);                               // Change PIN
router.patch('/auth/profile', authenticate, updateProfile);                       // Update name
router.post('/auth/profile/avatar', authenticate, upload.single('avatar'), uploadAvatar); // Upload profile picture
router.delete('/auth/profile/avatar', authenticate, deleteAvatar);                        // Remove profile picture
router.post('/auth/push-token', authenticate, registerPushToken);
router.put('/auth/language', authenticate, setLanguage);   // The app's language, for promotion pushes
router.put('/auth/birthday', authenticate, setBirthday);   // A customer's birthday (month and day), for birthday-month promotions
router.delete('/auth/push-token', authenticate, removePushToken);   // Sign-out: stop this device's pushes for this account
router.get('/auth/me', authenticate, getMe);
router.patch('/auth/email', authenticate, updateEmail);
router.get('/auth/account', authenticate, requireRole(Role.STORE_MANAGER), getAccount);                 // the admin Profile page
router.patch('/auth/email-alerts', authenticate, requireRole(Role.SUPER_ADMIN), updateEmailAlerts);   // which HQ emails this person gets
router.post('/auth/sign-out-others', authenticate, requireRole(Role.STORE_MANAGER), signOutOthers);   // end every other session                           // Save recovery email
router.post('/auth/verify-firebase-reset', verifyFirebaseReset);                  // Firebase phone OTP verified → get resetToken
router.post('/auth/reset-pin', resetPin);                                         // Reset PIN using resetToken
router.patch('/auth/confirm-21', authenticate, requireRole(Role.CUSTOMER), confirm21); // Customer confirms 21+ for age-restricted stores/offers
router.patch('/auth/decline-21', authenticate, requireRole(Role.CUSTOMER), decline21); // Customer said "not now" at an age-restricted prompt
router.delete('/auth/account', authenticate, requireRole(Role.CUSTOMER), deleteOwnAccount); // Customer self-deletes account
router.post('/auth/super-admin', authenticate, requireRole(Role.DEV_ADMIN), createSuperAdmin);       // Create SuperAdmin (HQ account)
router.post('/auth/staff', authenticate, requireRole(Role.SUPER_ADMIN), createStaffAccount);         // Create employee/manager
router.get('/staff', authenticate, requireRole(Role.SUPER_ADMIN), listStaff);                        // List all staff
router.get('/users/customers', authenticate, requireRole(Role.SUPER_ADMIN), listCustomers);          // List customers
router.get('/users/customers/export', authenticate, requireRole(Role.SUPER_ADMIN), exportCustomersCsv); // Export customers CSV
router.get('/users/customers/:userId/detail', authenticate, requireRole(Role.SUPER_ADMIN), getCustomerDetail); // Customer panel: sales, redemptions, disputes
router.get('/users/customers/:userId/profile', authenticate, requireRole(Role.SUPER_ADMIN), getCustomerProfile);    // Full profile: details, tier, stats, devices, referrals
router.get('/users/customers/:userId/activity', authenticate, requireRole(Role.SUPER_ADMIN), getCustomerActivity);  // Timeline: sales, rewards, redemptions, reports, hot food, credits
router.get('/users/customers/:userId/notes', authenticate, requireRole(Role.SUPER_ADMIN), listCustomerNotes);       // HQ's private support notes
router.post('/users/customers/:userId/notes', authenticate, requireRole(Role.SUPER_ADMIN), addCustomerNote);
router.delete('/users/customers/:userId/notes/:noteId', authenticate, requireRole(Role.SUPER_ADMIN), deleteCustomerNote);
router.post('/users/customers/:userId/unlock', authenticate, requireRole(Role.SUPER_ADMIN), unlockCustomer);        // Clear a wrong-PIN lockout
router.get('/users/customers/:userId/history', authenticate, requireRole(Role.SUPER_ADMIN), getCustomerHistory);    // What staff did on the account
router.get('/users/customers/:userId/receipt-cards', authenticate, requireRole(Role.SUPER_ADMIN), getCustomerReceiptCards); // Cards on their scanned receipts (HQ only)
router.post('/users/:userId/test-push', authenticate, requireRole(Role.SUPER_ADMIN), testUserPush);   // a test notification with Google's or Apple's answer (2026-10-16)
router.post('/users/customers/:userId/goodwill-credit', authenticate, requireRole(Role.SUPER_ADMIN), grantGoodwillCredit); // A small credit outside the dispute flow
router.patch('/users/:userId/edit', authenticate, requireRole(Role.SUPER_ADMIN), editStaffAccount);         // Fix a name/phone typo, promote/demote Employee<->Store Manager, set allStoresAccess
router.patch('/users/:userId/toggle-active', authenticate, requireRole(Role.SUPER_ADMIN), toggleUserActive); // Deactivate/reactivate
router.patch('/users/:userId/reset-pin', authenticate, requireRole(Role.SUPER_ADMIN), resetUserPin); // Reset PIN
router.post('/users/:userId/stores', authenticate, requireRole(Role.SUPER_ADMIN), addUserStore);    // Add store assignment
router.delete('/users/:userId/stores/:storeId', authenticate, requireRole(Role.SUPER_ADMIN), removeUserStore); // Remove store assignment
router.put('/users/:userId/stores', authenticate, requireRole(Role.SUPER_ADMIN), setUserStores);                 // Set the whole list of stores in one save
router.get('/users/:userId/footprint', authenticate, requireRole(Role.DEV_ADMIN), getAccountFootprint);       // What Delete would do (work on record)
router.delete('/users/:userId', authenticate, requireRole(Role.DEV_ADMIN), deleteUser);                       // Delete account (DevAdmin only)

// ─── Receipt QR (Printer Agent → Customer Self-Serve) ────────────────────────
router.post('/points/receipt-token', generateReceiptToken);                                             // Printer agent generates QR token (store API key auth)
router.get('/points/receipt-token/:tokenId', authenticate, getReceiptToken);                            // Customer previews receipt before claiming
router.post('/points/self-grant', authenticate, requireRole(Role.CUSTOMER), selfGrant);                 // Customer claims receipt QR points

// ─── Points (Customer) ────────────────────────────────────────────────────────
router.get('/points/my-history', authenticate, requireRole(Role.CUSTOMER), getMyTransactions);

// ─── Points (Employee) ────────────────────────────────────────────────────────
// Customer info lookup (cashier use, before grant/redeem)
router.get('/points/customer-info/:qrCode', authenticate, requireRole(Role.EMPLOYEE), getCustomerInfo);
// HQ's Grant & Redeem page (2026-10-15): find a customer when the QR photo will not read, and the store's staff for "Served by"
router.get('/points/hq/customers', authenticate, requireRole(Role.SUPER_ADMIN), hqFindCustomers);
router.get('/points/hq/staff/:storeId', authenticate, requireRole(Role.SUPER_ADMIN), hqStoreStaff);
// Receipt auto-fill on that page (2026-10-16): the AI reads the receipt photo and checks it was not used before; link = HQ granted from it
router.post('/points/hq/receipt-read', authenticate, requireRole(Role.SUPER_ADMIN), upload.single('image'), hqReadReceipt);
router.post('/points/hq/receipt-read/:id/link', authenticate, requireRole(Role.SUPER_ADMIN), hqLinkReceipt);

// Invoices to PDI (2026-10-27): a vendor invoice's photos read into the file PDI imports, the vendor read off it (2026-10-28). HQ for any
// store, a manager for their own (checked in the controller); off until HQ switches it on.
router.get('/pdi-invoices/meta', authenticate, requireRole(Role.STORE_MANAGER), pdiMeta);
router.get('/pdi-invoices', authenticate, requireRole(Role.STORE_MANAGER), listPdiInvoices);
router.post('/pdi-invoices', authenticate, requireRole(Role.STORE_MANAGER), upload.array('photos', PDI_MAX_PHOTOS), createPdiInvoice);
router.get('/pdi-invoices/:id', authenticate, requireRole(Role.STORE_MANAGER), getPdiInvoice);
router.patch('/pdi-invoices/:id', authenticate, requireRole(Role.STORE_MANAGER), updatePdiInvoice);
router.post('/pdi-invoices/:id/read', authenticate, requireRole(Role.STORE_MANAGER), rereadPdiInvoice);
router.get('/pdi-invoices/:id/file', authenticate, requireRole(Role.STORE_MANAGER), downloadPdiFile);
router.delete('/pdi-invoices/:id', authenticate, requireRole(Role.STORE_MANAGER), deletePdiInvoice);
// the vendors whose invoices are read: anyone using the page sees them and adds a new one; HQ edits and deletes them
router.get('/pdi-vendors', authenticate, requireRole(Role.STORE_MANAGER), listPdiVendors);
router.post('/pdi-vendors', authenticate, requireRole(Role.STORE_MANAGER), createPdiVendor);
router.patch('/pdi-vendors/:id', authenticate, requireRole(Role.STORE_MANAGER), updatePdiVendor);   // HQ, or the manager who added it until its first file
router.delete('/pdi-vendors/:id', authenticate, requireRole(Role.SUPER_ADMIN), deletePdiVendor);
// each store's item list as PDI knows it (2026-11-06): HQ uploads PDI's item report; managers of the store search it and see its checks
router.get('/pdi-items/lists', authenticate, requireRole(Role.STORE_MANAGER), listPdiItemLists);
router.post('/pdi-items/import', authenticate, requireRole(Role.SUPER_ADMIN), upload.single('file'), importPdiItems);
router.get('/pdi-items/search', authenticate, requireRole(Role.STORE_MANAGER), searchPdiItems);
router.get('/pdi-items/label-prices', authenticate, requireRole(Role.STORE_MANAGER), labelPriceCheck);
router.post('/pdi-items/label-prices/fill', authenticate, requireRole(Role.SUPER_ADMIN), fillLabelPrices);
router.post('/pdi-items/label-prices/add-everywhere', authenticate, requireRole(Role.SUPER_ADMIN), addLabelsEverywhere);   // HQ: every label on every store that sells it   // HQ: labels with no price get theirs from PDI (2026-11-11)
router.post('/pdi-items/label-prices/apply', authenticate, requireRole(Role.STORE_MANAGER), applyRegisterPrices);   // labels at a store onto the register price
router.get('/pdi-items/price', authenticate, requireRole(Role.EMPLOYEE), registerPrice);
router.get('/pdi-items/barcode', authenticate, requireRole(Role.STORE_MANAGER), barcodeInfo);
router.get('/items', authenticate, requireRole(Role.STORE_MANAGER), listItems);          // Items page: every product in the PDI lists, by store (read only)
// 2026-11-11 (before /items/:key): price history, shelf labels from PDI, margins, deal ideas, reward costs, hot food against the register
router.get('/items/changes', authenticate, requireRole(Role.STORE_MANAGER), listChanges);                 // what changed at a store's upload
router.get('/items/label-candidates', authenticate, requireRole(Role.STORE_MANAGER), labelCandidates);    // a store's PDI items with no shelf label
router.post('/items/make-labels', authenticate, requireRole(Role.SUPER_ADMIN), makeLabels);               // HQ: those labels at the register price
router.get('/items/margins', authenticate, requireRole(Role.STORE_MANAGER), margins);                     // a store's departments and their margins
router.get('/items/deal-ideas', authenticate, requireRole(Role.STORE_MANAGER), dealIdeasList);            // "2 for" deals that keep a fair margin
router.get('/items/reward-costs', authenticate, requireRole(Role.STORE_MANAGER), rewardCosts);            // what each reward costs the store
router.patch('/items/reward-costs/:id', authenticate, requireRole(Role.STORE_MANAGER), setRewardQuery);   // the words that find a reward in PDI
router.get('/items/hot-food-check', authenticate, requireRole(Role.STORE_MANAGER), hotFoodCheck);         // the hot food menu against the register
router.patch('/items/hot-food-check/:id', authenticate, requireRole(Role.SUPER_ADMIN), setHotFoodQuery);   // HQ: the words that find it in PDI
router.post('/items/hot-food-check/use-register-all', authenticate, requireRole(Role.SUPER_ADMIN), useHotFoodRegisterPriceAll);   // HQ: all at once
router.post('/items/hot-food-check/:id/use-register', authenticate, requireRole(Role.SUPER_ADMIN), useHotFoodRegisterPrice);   // HQ: app price = the registers' price
router.get('/items/:key', authenticate, requireRole(Role.STORE_MANAGER), getItem);       // one product at each store, with its label, rewards and deal
router.get('/pdi-items/deal-check', authenticate, requireRole(Role.STORE_MANAGER), dealCheck);   // a deal's price against each store's register
router.get('/pdi-items/reward-search', authenticate, requireRole(Role.STORE_MANAGER), rewardSearch);   // PDI items by name, for a reward's points   // name + usual register price, for a new label in admin   // a barcode's register price at the store, for a new label
// Win-back gifts (2026-10-16): a few points with a push for customers who have not been back, and how many came back
router.get('/winback/preview', authenticate, requireRole(Role.SUPER_ADMIN), previewWinBack);
router.get('/winback', authenticate, requireRole(Role.SUPER_ADMIN), listWinBacks);
router.post('/winback', authenticate, requireRole(Role.SUPER_ADMIN), sendWinBack);
router.get('/points/my-benefit-status', authenticate, requireRole(Role.CUSTOMER), getMyBenefitStatus);

// Tier benefit claiming (Employee)
router.post('/points/tier-benefit', authenticate, requireRole(Role.EMPLOYEE), requireStoreAccess, claimTierBenefit);

// Catalog redemption (Employee)
router.post('/points/catalog-redeem', authenticate, requireRole(Role.EMPLOYEE), requireStoreAccess, processCatalogRedemption);

router.post('/points/grant', authenticate, requireRole(Role.EMPLOYEE), requireStoreAccess, initiateGrant);
router.post('/points/preview', authenticate, requireRole(Role.EMPLOYEE), requireStoreAccess, previewGrant);
router.post('/points/grant/cancel', authenticate, requireRole(Role.EMPLOYEE), cancelGrant);
router.get('/points/cashier/recent', authenticate, requireRole(Role.EMPLOYEE), getCashierRecent);   // the cashier's own sales and redemptions today (Recent tab)   // Cancel after Grant, before the receipt photo   // the cashier's points preview, the grant's own math, nothing saved
router.post('/points/redeem', authenticate, requireRole(Role.EMPLOYEE), requireStoreAccess, redeemCredits);
router.post(
  '/points/grant/:transactionId/receipt',
  authenticate,
  requireRole(Role.EMPLOYEE),
  upload.single('receipt'),
  uploadReceiptAndApprove
);

// ─── Points (Admin) ───────────────────────────────────────────────────────────
router.get('/points/pending-count', authenticate, requireRole(Role.STORE_MANAGER), getTransactionsPendingCount);           // Badge count
router.get('/points/store/:storeId/summary', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, getStoreSummary);
router.get('/points/store/:storeId', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, getStoreTransactions);
router.patch('/points/:transactionId/reject', authenticate, requireRole(Role.STORE_MANAGER), rejectTransaction);
router.patch('/points/:transactionId/review', authenticate, requireRole(Role.STORE_MANAGER), reviewFlaggedTransaction);
router.patch('/points/:transactionId/void', authenticate, requireRole(Role.SUPER_ADMIN), voidTransaction);
router.get('/points/platform-summary', authenticate, requireRole(Role.SUPER_ADMIN), getPlatformSummary);
router.get('/points/platform-trend', authenticate, requireRole(Role.SUPER_ADMIN), getPlatformTrend);
router.get('/points/platform-compare', authenticate, requireRole(Role.SUPER_ADMIN), getPlatformCompare);
router.get('/points/store-health', authenticate, requireRole(Role.SUPER_ADMIN), getStoreHealth);
router.get('/points/launch-stats', authenticate, requireRole(Role.SUPER_ADMIN), getLaunchStats);
router.get('/points/all', authenticate, requireRole(Role.SUPER_ADMIN), getAllTransactions);
router.get('/points/export', authenticate, requireRole(Role.STORE_MANAGER), exportTransactionsCsv);

// ─── Offers ───────────────────────────────────────────────────────────────────
router.get('/offers', authenticate, getActiveOffers); // All authenticated users
router.get('/offers/history', authenticate, requireRole(Role.STORE_MANAGER), getOffersHistory);
router.post('/offers/estimate', authenticate, requireRole(Role.STORE_MANAGER), estimateOfferCost);                 // What a promotion would cost (last 4 weeks of sales)
router.get('/offers/ideas', authenticate, requireRole(Role.SUPER_ADMIN), getPromotionIdeas);           // Promotion ideas from the last 8 weeks of sales, ready to post
router.get('/offers/autopilot', authenticate, requireRole(Role.SUPER_ADMIN), getAutopilot);              // Offers autopilot: the switch, budget, this week's auto offers
router.put('/offers/autopilot', authenticate, requireRole(Role.SUPER_ADMIN), setAutopilot);              // Switch it on or off, budget, offers a week (on: runs at once if it can)
router.post('/offers/autopilot/stop', authenticate, requireRole(Role.SUPER_ADMIN), stopAutopilotOffers); // This week's auto offers end now
router.get('/offers/combo-ideas', authenticate, requireRole(Role.SUPER_ADMIN), getComboIdeas);                 // Combo ideas: two items for one price
router.post('/offers/combo-ideas/dismiss', authenticate, requireRole(Role.SUPER_ADMIN), dismissComboIdea);
router.post('/offers/combo-ideas/restore', authenticate, requireRole(Role.SUPER_ADMIN), restoreComboIdeas);
router.post('/offers/translate', authenticate, requireRole(Role.STORE_MANAGER), translateOffer); // A suggested Spanish version of an offer's words
// Challenges: spend or visit targets with a reward (utils/challenges.ts)
router.get('/challenges/mine', authenticate, myChallenges);                                   // A customer's own, with their progress
router.get('/challenges', authenticate, requireRole(Role.SUPER_ADMIN), listChallenges);        // HQ: all, with what each paid
router.post('/challenges', authenticate, requireRole(Role.SUPER_ADMIN), createChallenge);
router.patch('/challenges/:id', authenticate, requireRole(Role.SUPER_ADMIN), updateChallenge); // Words, last day, End now
router.get('/offers/shelf-deals', authenticate, requireRole(Role.SUPER_ADMIN), listShelfDeals);                    // Label deals shown in the app
router.patch('/offers/shelf-deals/:labelId', authenticate, requireRole(Role.SUPER_ADMIN), setShelfDealHidden);     // Hide or show one
router.post('/offers/shelf-deals/visibility', authenticate, requireRole(Role.SUPER_ADMIN), setShelfDealsHidden);   // Hide or show many (2026-10-18)

// Missing person posters (2026-10-18): HQ posts them from an official source; customers see them near their store and call the police
router.get('/missing-persons/active', authenticate, getActiveMissing);
// customers ask HQ to post someone (police case number required); HQ checks it with the agency, then posts or declines
router.post('/missing-persons/requests', authenticate, upload.single('photo'), requestMissing);
router.get('/missing-persons/requests/mine', authenticate, getMyMissingRequest);
router.get('/missing-persons/requests', authenticate, requireRole(Role.SUPER_ADMIN), listMissingRequests);
router.post('/missing-persons/requests/:id/approve', authenticate, requireRole(Role.SUPER_ADMIN), upload.single('photo'), approveMissingRequest);
router.post('/missing-persons/requests/:id/decline', authenticate, requireRole(Role.SUPER_ADMIN), declineMissingRequest);
router.get('/missing-persons/:id/public', authenticate, getMissingPublic);
router.post('/missing-persons/:id/report', authenticate, reportMissing);
router.get('/missing-persons', authenticate, requireRole(Role.SUPER_ADMIN), listMissing);
router.post('/missing-persons', authenticate, requireRole(Role.SUPER_ADMIN), upload.single('photo'), createMissing);
router.patch('/missing-persons/:id', authenticate, requireRole(Role.SUPER_ADMIN), updateMissing);
router.post('/missing-persons/:id/photo', authenticate, requireRole(Role.SUPER_ADMIN), upload.single('photo'), replaceMissingPhoto);
router.post('/missing-persons/:id/confirm', authenticate, requireRole(Role.SUPER_ADMIN), confirmMissing);
router.post('/missing-persons/:id/end', authenticate, requireRole(Role.SUPER_ADMIN), endMissing);
router.get('/missing-persons/:id/alert-preview', authenticate, requireRole(Role.SUPER_ADMIN), previewMissingAlert);
router.post('/missing-persons/:id/alert', authenticate, requireRole(Role.SUPER_ADMIN), sendMissingAlert);
router.post('/offer-requests', authenticate, requireRole(Role.STORE_MANAGER), createOfferRequest);                 // A manager asks HQ for a cashback promotion
router.get('/offer-requests', authenticate, requireRole(Role.STORE_MANAGER), listOfferRequests);                   // Manager: own stores; HQ: all
router.post('/offer-requests/:id/withdraw', authenticate, requireRole(Role.STORE_MANAGER), withdrawOfferRequest);  // The manager takes it back
router.post('/offer-requests/:id/approve', authenticate, requireRole(Role.SUPER_ADMIN), approveOfferRequest);      // HQ approves (with any changes)
router.post('/offer-requests/:id/decline', authenticate, requireRole(Role.SUPER_ADMIN), declineOfferRequest);      // HQ declines with a reason
router.get('/offers/:offerId/results', authenticate, requireRole(Role.SUPER_ADMIN), getOfferResults); // What a promotion did (HQ)
router.post('/offers', authenticate, requireRole(Role.STORE_MANAGER), upload.single('image'), createOffer);
router.patch('/offers/:offerId', authenticate, requireRole(Role.STORE_MANAGER), updateOffer);
router.post('/offers/:offerId/image', authenticate, requireRole(Role.STORE_MANAGER), upload.single('image'), setOfferImage);   // A new picture for an offer already posted
router.delete('/offers/:offerId/image', authenticate, requireRole(Role.STORE_MANAGER), removeOfferImage);                     // Take its picture off
router.delete('/offers/:offerId', authenticate, requireRole(Role.STORE_MANAGER), deleteOffer);

// ─── Banners ──────────────────────────────────────────────────────────────────
router.get('/banners', authenticate, getActiveBanners); // All authenticated users
router.post('/banners', authenticate, requireRole(Role.STORE_MANAGER), upload.single('image'), createBanner);
router.patch('/banners/:bannerId', authenticate, requireRole(Role.STORE_MANAGER), upload.single('image'), updateBanner);   // edit and schedule (2026-10-16)
router.delete('/banners/:bannerId', authenticate, requireRole(Role.STORE_MANAGER), deleteBanner);

// ─── Stores (SuperAdmin+) ─────────────────────────────────────────────────────
router.get('/stores', authenticate, requireRole(Role.SUPER_ADMIN), getStores);
router.post('/stores', authenticate, requireRole(Role.DEV_ADMIN), createStore);                          // Add a new store (a system-wide, billing-relevant entity)
router.get('/stores/accessible', authenticate, requireRole(Role.STORE_MANAGER), getAccessibleStores);    // Manager+: own stores (or all if allStoresAccess)
router.patch('/stores/:storeId', authenticate, requireRole(Role.SUPER_ADMIN), updateStore);
router.get('/deals/coming-soon', authenticate, getComingSoon);   // Coming soon offers and hot food combos with their countdown (2026-11-22)
router.post('/deals/remind', authenticate, postRemind);          // Remind me when it starts
router.get('/stores/gas-prices', authenticate, getAllGasPrices);                                             // All authenticated (home screen display)
router.get('/stores/gas-groups', authenticate, requireRole(Role.SUPER_ADMIN), getGasGroups);                 // HQ: stores that share a gas price (above :storeId)
router.put('/stores/gas-groups', authenticate, requireRole(Role.SUPER_ADMIN), putGasGroups);
// Must stay above the GET /stores/:storeId wildcard below, Express matches routes in
// registration order, and ":storeId" matches any single path segment including the
// literal string "my-keyword-mappings", which would otherwise route printer-agent
// requests (X-Store-API-Key auth, no JWT) into getStoreById's authenticate/JWT chain
// and always 401 with "No token provided" before ever reaching getMyMappings.
router.get('/stores/my-keyword-mappings', getMyMappings);                                                    // Printer agent (API key auth, no JWT)
router.get('/stores/:storeId', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, getStoreById); // Manager+: own store info
router.patch('/stores/:storeId/gas-prices', authenticate, requireRole(Role.EMPLOYEE), requireStoreAccess, updateGasPrices); // Anyone at the store; an employee needs their PIN (employeeMayChange)
router.patch('/stores/:storeId/order-instructions', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, updateOrderInstructions); // Manager+ per store, standing note
router.get('/stores/:storeId/label-printer', authenticate, requireRole(Role.EMPLOYEE), requireStoreAccess, getLabelPrinter);        // Anyone at the store: the printer fine-tune the app applies
router.put('/stores/:storeId/label-printer', authenticate, requireRole(Role.SUPER_ADMIN), updateLabelPrinter);                     // HQ only sets it (admin Stores page)
router.put('/label-printer/all-stores', authenticate, requireRole(Role.SUPER_ADMIN), applyLabelPrinterToAllStores);                    // HQ: the same numbers for every open store

// ─── Store Hours (weekly schedule + holiday overrides) ────────────────────────
router.get('/stores/:storeId/hours', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, getStoreHours);
router.put('/stores/:storeId/hours', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, updateStoreHours);
router.post('/stores/:storeId/holidays', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, addStoreHoliday);
router.delete('/stores/:storeId/holidays/:holidayId', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, deleteStoreHoliday);
// Hot food hours: when hot food can be ordered (none set = the store's own hours)
router.get('/stores/:storeId/hot-food-hours', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, getHotFoodHours);
router.put('/stores/:storeId/hot-food-hours', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, updateHotFoodHours);
router.delete('/stores/:storeId/hot-food-hours', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, clearHotFoodHours);
router.put('/stores/:storeId/hot-food-auto-cancel', authenticate, requireRole(Role.SUPER_ADMIN), setHotFoodAutoCancel);   // HQ: this store's cancel minutes

// ─── Store Keyword Mappings (POS → Category classification) ──────────────────
router.get('/stores/:storeId/keyword-mappings', authenticate, requireRole(Role.SUPER_ADMIN), getMappings);
router.post('/stores/:storeId/keyword-mappings', authenticate, requireRole(Role.SUPER_ADMIN), addMapping);
router.delete('/stores/:storeId/keyword-mappings/:id', authenticate, requireRole(Role.SUPER_ADMIN), deleteMapping);

// ─── Billing (DevAdmin only) ──────────────────────────────────────────────────
router.get('/billing/stores', authenticate, requireRole(Role.DEV_ADMIN), getAllStoresBilling);
router.get('/billing/revenue', authenticate, requireRole(Role.DEV_ADMIN), getDevRevenue);
router.get('/billing/analytics', authenticate, requireRole(Role.DEV_ADMIN), getAnalytics);
router.get('/billing/analytics/export', authenticate, requireRole(Role.DEV_ADMIN), exportAnalyticsCsv);
router.get('/referrals/me', authenticate, requireRole(Role.CUSTOMER), getMyReferrals);          // Invite friends: code, deal, friends
router.post('/referrals/claim', authenticate, requireRole(Role.CUSTOMER), claimReferral);        // Add an invite code late (7 days, before a purchase)
router.get('/referrals', authenticate, requireRole(Role.SUPER_ADMIN), listReferrals);            // HQ: every referral with totals
router.put('/referrals/settings', authenticate, requireRole(Role.SUPER_ADMIN), updateReferralSettings);
router.put('/app/versions', authenticate, requireRole(Role.DEV_ADMIN), updateAppVersions);   // Set them (Billing > Platform Settings)
router.put('/app/release-notes', authenticate, requireRole(Role.SUPER_ADMIN), putReleaseNotes);   // HQ writes them (Settings, 2026-12-14)
router.get('/analytics/customers',  authenticate, requireRole(Role.DEV_ADMIN), getCustomerInsights);   // Active, new, repeat, cohorts, lapsed
router.get('/analytics/promotions', authenticate, requireRole(Role.DEV_ADMIN), getPromotionInsights);  // Per promotion sales + lift, challenges
router.get('/analytics/points',     authenticate, requireRole(Role.DEV_ADMIN), getPointsInsights);     // Earned vs redeemed, outstanding
router.get('/analytics/staff',      authenticate, requireRole(Role.DEV_ADMIN), getStaffInsights);      // Per cashier, disputes per store
router.get('/analytics/heatmap',    authenticate, requireRole(Role.DEV_ADMIN), getHeatmap);            // Weekday x hour
router.get('/analytics/forecast',   authenticate, requireRole(Role.DEV_ADMIN), getForecast);           // Next 7 store days
router.get('/analytics/scorecards', authenticate, requireRole(Role.DEV_ADMIN), getScorecards);         // Every store, last 30 days vs the 30 before
router.get('/billing/cashback-health', authenticate, requireRole(Role.DEV_ADMIN), getCashbackHealth);
router.patch('/billing/stores/:storeId', authenticate, requireRole(Role.DEV_ADMIN), updateStoreBilling);
router.post('/billing/stores/:storeId/records', authenticate, requireRole(Role.DEV_ADMIN), createBillingRecord);
router.get('/billing/extra-charges', authenticate, requireRole(Role.DEV_ADMIN), getExtraCharges);
router.patch('/billing/records/:recordId/paid', authenticate, requireRole(Role.DEV_ADMIN), markBillingPaid);
router.patch('/billing/records/:recordId/unpaid', authenticate, requireRole(Role.DEV_ADMIN), unmarkBillingPaid);
router.post('/billing/records/:recordId/recalculate', authenticate, requireRole(Role.DEV_ADMIN), recalculateBillingRecord);
router.patch('/billing/records/:recordId', authenticate, requireRole(Role.DEV_ADMIN), updateBillingRecord);
router.delete('/billing/records/:recordId', authenticate, requireRole(Role.DEV_ADMIN), deleteBillingRecord);
router.patch('/billing/period/:period/paid', authenticate, requireRole(Role.DEV_ADMIN), markPeriodPaid);
router.get('/billing/tier-rates', authenticate, requireRole(Role.CUSTOMER), getTierRates);      // R3: customers read live rates too, not just staff
router.put('/billing/tier-rates', authenticate, requireRole(Role.SUPER_ADMIN), updateTierRates);
router.put('/billing/tier-rates/:tier', authenticate, requireRole(Role.SUPER_ADMIN), updateTierRate);
router.get('/billing/rates/last-change', authenticate, requireRole(Role.SUPER_ADMIN), getRatesLastChange);
router.get('/billing/category-rates', authenticate, requireRole(Role.EMPLOYEE), getCategoryRates);
router.patch('/billing/category-rates/:category', authenticate, requireRole(Role.SUPER_ADMIN), updateCategoryRate);
router.get('/billing/config/dev-cut-rate', authenticate, requireRole(Role.DEV_ADMIN), getDevCutRate);
router.put('/billing/config/dev-cut-rate', authenticate, requireRole(Role.DEV_ADMIN), updateDevCutRate);
router.post('/billing/generate-monthly', authenticate, requireRole(Role.DEV_ADMIN), generateMonthlyBilling);
router.post('/billing/generate-all', authenticate, requireRole(Role.DEV_ADMIN), generateAllMissingBills);
router.get('/billing/monthly-records', authenticate, requireRole(Role.DEV_ADMIN), getMonthlyRecords);
router.post('/billing/seed-test-data', authenticate, requireRole(Role.DEV_ADMIN), seedTestTransactions);
router.post('/billing/send-report', authenticate, requireRole(Role.DEV_ADMIN), sendBillingReport);
router.get('/billing/heartbeat', authenticate, requireRole(Role.DEV_ADMIN), getBillingHeartbeat);           // Is the monthly job actually alive
router.get('/billing/stores/:storeId/plan-history', authenticate, requireRole(Role.DEV_ADMIN), getStorePlanHistory); // Billing-plan changes over time
router.get('/billing/notifications', authenticate, requireRole(Role.DEV_ADMIN), getDevAdminNotifications);
router.get('/billing/stores/:storeId/api-key', authenticate, requireRole(Role.DEV_ADMIN), getStoreApiKey);
router.post('/billing/stores/:storeId/api-key/regenerate', authenticate, requireRole(Role.DEV_ADMIN), regenerateStoreApiKey);

// ─── SuperAdmin, invoices & notifications ────────────────────────────────────
router.get('/my-invoices', authenticate, requireRole(Role.SUPER_ADMIN), getSuperAdminInvoices);
router.get('/billing/pending-count', authenticate, requireRole(Role.SUPER_ADMIN), getBillingPendingCount); // Badge count
router.get('/notifications', authenticate, requireRole(Role.SUPER_ADMIN), getSuperAdminNotifications);
router.post('/admin/notifications/read', authenticate, requireRole(Role.SUPER_ADMIN), setAdminNotificationsRead);   // HQ alerts read (or unread) for every HQ admin

// ─── Admin shell, every sidebar badge count in one request (shell audit batch S3) ────────────────────────
router.get('/admin/badges', authenticate, requireRole(Role.SUPER_ADMIN), getAdminBadgeCounts);

// ─── Push Broadcast (SuperAdmin+) ────────────────────────────────────────────
router.post('/notifications/broadcast', authenticate, requireRole(Role.SUPER_ADMIN), broadcastNotification);
router.get('/notifications/audience', authenticate, requireRole(Role.SUPER_ADMIN), getBroadcastAudience);   // Who a message would reach (people and phones)
router.get('/notifications/broadcasts', authenticate, requireRole(Role.SUPER_ADMIN), listBroadcasts);       // The last 50 sends

// ─── In-App Notifications (all authenticated users) ──────────────────────────
router.get('/notifications/my', authenticate, getMyNotifications);
router.get('/notifications/unread-count', authenticate, getUnreadCount);
router.get('/notifications/home', authenticate, getHomeAnnouncement);   // the HQ announcement on the customer's Home card, or null (2026-11-08)
router.patch('/notifications/mark-all-read', authenticate, markAllRead);
router.patch('/notifications/:id/read', authenticate, markOneRead);

// ─── Audit Log ───────────────────────────────────────────────────────────────
router.get('/audit/logs', authenticate, requireRole(Role.SUPER_ADMIN), getAuditLogs);
router.get('/audit/stats', authenticate, requireRole(Role.SUPER_ADMIN), getAuditStats);

// ─── Scheduling ───────────────────────────────────────────────────────────────
router.get('/schedule/store/:storeId/employees', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, getStoreEmployees);
router.get('/schedule/store/:storeId/today', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, getTodayRoster);
router.get('/schedule/store/:storeId/requests', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, getStoreRequests);
router.get('/schedule/store/:storeId', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, getStoreSchedule);
router.post('/schedule/shifts', authenticate, requireRole(Role.STORE_MANAGER), assignShift);
router.delete('/schedule/shifts/:shiftId', authenticate, requireRole(Role.STORE_MANAGER), removeShift);
router.get('/schedule/store/:storeId/day', authenticate, requireRole(Role.EMPLOYEE), getDayRoster);
router.get('/schedule/my', authenticate, requireRole(Role.EMPLOYEE), getMySchedule);
router.post('/schedule/requests', authenticate, requireRole(Role.EMPLOYEE), createShiftRequest);
router.get('/schedule/requests/pending-count', authenticate, requireRole(Role.STORE_MANAGER), getShiftRequestsPendingCount); // Badge count
router.get('/schedule/requests/pending-by-store', authenticate, requireRole(Role.STORE_MANAGER), getRequestsPendingCountByStore); // Per-store breakdown for multi-store sidebar
// Where staff are working (2026-10-11): the app's check-in, and the "Where staff are" calendar (employees see only their own days)
router.get('/staff/today', authenticate, requireRole(Role.EMPLOYEE), getMyStaffToday);
router.post('/staff/check-in', authenticate, requireRole(Role.EMPLOYEE), staffCheckIn);
router.get('/staff/attendance', authenticate, requireRole(Role.EMPLOYEE), getStaffAttendance);
// Receipt scanning (2026-10-11, in testing): customers photograph their receipt, it is held for review; HQ decides who can use it
router.get('/receipt-scan/access', authenticate, getScanAccess);
router.post('/receipt-scan', authenticate, requireRole(Role.CUSTOMER), upload.single('image'), scanReceipt);
router.get('/receipt-scan/mine', authenticate, getMyScans);
router.get('/receipt-scan/settings', authenticate, requireRole(Role.SUPER_ADMIN), getScanSettings);
router.put('/receipt-scan/settings', authenticate, requireRole(Role.SUPER_ADMIN), putScanSettings);
router.get('/receipt-scan/recent', authenticate, requireRole(Role.SUPER_ADMIN), getRecentScans);
// Receipts for HQ to check (2026-12-08): scans the reader could not finish, and prepaid gas after the free ones; HQ gives the points or says why not
router.get('/receipt-scan/hq-check', authenticate, requireRole(Role.SUPER_ADMIN), listHqChecks);
router.post('/receipt-scan/hq-check/:id/approve', authenticate, requireRole(Role.SUPER_ADMIN), approveHqCheck);
router.post('/receipt-scan/hq-check/:id/reject', authenticate, requireRole(Role.SUPER_ADMIN), rejectHqCheck);
router.patch('/schedule/requests/:requestId', authenticate, requireRole(Role.STORE_MANAGER), updateShiftRequest);
router.get('/schedule/vacancies', authenticate, getVacancies);                                       // Vacant shift slots (all roles)

// ─── Store Chat ───────────────────────────────────────────────────────────────
router.get('/chat/my-stores', authenticate, getMyChatStores);                                        // Stores user can chat in
router.get('/chat/unread-count', authenticate, getChatUnreadCount);                                  // Badge count across accessible stores
router.get('/chat/unread-by-store', authenticate, getChatUnreadCountByStore);                        // Per-store breakdown for multi-store sidebar
router.get('/chat/:storeId/people',   authenticate, getChatPeople);                                    // Who a private message can go to (2026-10-23)
router.get('/chat/:storeId/messages', authenticate, getMessages);                                    // Fetch messages (polling)
router.post('/chat/:storeId/messages', authenticate, upload.single('file'), sendMessage);                                   // Send message
router.delete('/chat/:storeId/messages', authenticate, requireRole(Role.SUPER_ADMIN), clearChat);    // Permanently clear a store's chat history (SuperAdmin+ only)

// ─── Redemption Catalog ───────────────────────────────────────────────────────
router.get('/catalog', authenticate, getCatalog);
router.get('/catalog/all', authenticate, requireRole(Role.STORE_MANAGER), getAllCatalog);
router.post('/catalog', authenticate, requireRole(Role.STORE_MANAGER), createCatalogItem);
router.patch('/catalog/:id', authenticate, requireRole(Role.STORE_MANAGER), updateCatalogItem);
router.delete('/catalog/:id', authenticate, requireRole(Role.STORE_MANAGER), deleteCatalogItem);   // switches it off (older apps)
router.delete('/catalog/:id/forever', authenticate, requireRole(Role.STORE_MANAGER), deleteCatalogItemForever);   // deletes it (2026-11-29)
// Customer-initiated redemption (hold + 30-min expiry)
router.post('/catalog/redeem', authenticate, customerInitiateRedemption);
router.get('/catalog/my-redemptions', authenticate, getMyRedemptions);
router.delete('/catalog/redeem/:id', authenticate, cancelRedemption);
// Employee confirms a pending redemption
router.get('/catalog/pending/:qrCode', authenticate, requireRole(Role.EMPLOYEE), getPendingRedemptionsForCustomer);
router.post('/catalog/redeem/:id/confirm', authenticate, requireRole(Role.EMPLOYEE), confirmRedemption);

// ─── Business Promotions ──────────────────────────────────────────────────────
router.post('/promotions/request', authenticate, requireRole(Role.CUSTOMER), upload.single('image'), submitPromotionRequest);    // Customer submits (optional logo)
router.get('/promotions', authenticate, getPublishedPromotions);                                                                  // All authenticated, see published ads
router.post('/promotions/seen', authenticate, recordPromotionSeen);                                                                // Who saw or tapped a promotion (customers; once a day each)
router.get('/promotions/settings', authenticate, requireRole(Role.DEV_ADMIN), getPromotionSettings);                                // Featured-ads limit (DevAdmin)
router.put('/promotions/settings', authenticate, requireRole(Role.DEV_ADMIN), updatePromotionSettings);                             // Set it
router.get('/promotions/my', authenticate, requireRole(Role.CUSTOMER), getMyPromotionRequest);                                    // Customer checks their own request
router.get('/promotions/requests', authenticate, requireRole(Role.DEV_ADMIN), getAllPromotionRequests);                           // DevAdmin sees all requests
router.get('/promotions/requests/pending-count', authenticate, requireRole(Role.DEV_ADMIN), getPendingPromotionCount);            // Badge count
router.post('/promotions/:id/publish', authenticate, requireRole(Role.DEV_ADMIN), upload.single('image'), publishPromotion);     // DevAdmin publishes (optional banner image)
router.post('/promotions/manual', authenticate, requireRole(Role.DEV_ADMIN), upload.single('image'), createManualPromotion);     // DevAdmin adds a promotion directly, no customer request needed
router.patch('/promotions/:id/reject', authenticate, requireRole(Role.DEV_ADMIN), rejectPromotion);                              // DevAdmin rejects
router.delete('/promotions/:id', authenticate, requireRole(Role.DEV_ADMIN), deletePromotion);                                    // DevAdmin deletes

// ─── Support (StoreManager+ submit/view own threads → DevAdmin inbox) ────────
router.post('/support/threads', authenticate, requireRole(Role.STORE_MANAGER), createThread);
router.get('/support/threads', authenticate, requireRole(Role.STORE_MANAGER), getThreads);
router.get('/support/unread-count', authenticate, requireRole(Role.STORE_MANAGER), getSupportUnreadCount);
router.get('/support/threads/:threadId', authenticate, requireRole(Role.STORE_MANAGER), getThread);
router.post('/support/threads/:threadId/messages', authenticate, requireRole(Role.STORE_MANAGER), sendSupportMessage);
router.patch('/support/threads/:threadId/resolve', authenticate, requireRole(Role.DEV_ADMIN), resolveThread);
// DevAdmin also needs to read threads and send messages
router.get('/support/inbox', authenticate, requireRole(Role.DEV_ADMIN), getThreads);
router.get('/support/inbox/:threadId', authenticate, requireRole(Role.DEV_ADMIN), getThread);
router.post('/support/inbox/:threadId/messages', authenticate, requireRole(Role.DEV_ADMIN), sendSupportMessage);
router.patch('/support/threads/:threadId/priority', authenticate, requireRole(Role.DEV_ADMIN), updatePriority);
router.get('/support/stats', authenticate, requireRole(Role.DEV_ADMIN), getSupportStats);

// ─── Leaderboard & Ratings ────────────────────────────────────────────────────
router.get('/leaderboard/customers', authenticate, getCustomerLeaderboard);                                           // Chain or store customer leaderboard
router.get('/leaderboard/employees/:storeId', authenticate, requireRole(Role.EMPLOYEE), getEmployeeLeaderboard);     // Employee leaderboard for a store
router.post('/ratings', authenticate, requireRole(Role.CUSTOMER), submitRating);                                      // Customer rates employee after transaction
router.get('/ratings/pending', authenticate, requireRole(Role.CUSTOMER), getPendingRatings);                          // Customer: unrated approved transactions
router.get('/ratings/my', authenticate, requireRole(Role.EMPLOYEE), getMyRatingSummary);                              // Employee: own rating summary (aggregated across all assigned stores)

// ─── Careers ─────────────────────────────────────────────────────────────────
router.post('/careers/apply', authenticate, requireRole(Role.CUSTOMER), submitApplication);
router.get('/careers/applications', authenticate, requireRole(Role.SUPER_ADMIN), getApplications);
router.get('/careers/applications/new-count', authenticate, requireRole(Role.SUPER_ADMIN), getNewApplicationCount);
router.patch('/careers/applications/:id', authenticate, requireRole(Role.SUPER_ADMIN), updateApplication);
router.delete('/careers/applications/:id', authenticate, requireRole(Role.DEV_ADMIN), deleteApplication);

// ─── Job Openings ─────────────────────────────────────────────────────────────
router.get('/careers/openings', authenticate, getActiveOpenings);                                        // All authenticated, customers see active openings
router.get('/careers/openings/all', authenticate, requireRole(Role.SUPER_ADMIN), getAllOpenings);        // Admin, all openings incl. inactive
router.post('/careers/openings', authenticate, requireRole(Role.SUPER_ADMIN), createOpening);            // Admin creates opening
router.patch('/careers/openings/:id', authenticate, requireRole(Role.SUPER_ADMIN), updateOpening);       // Admin edits opening
router.delete('/careers/openings/:id', authenticate, requireRole(Role.SUPER_ADMIN), deleteOpening);      // Admin deletes opening

// ─── Welcome / Joining Bonus ─────────────────────────────────────────────────
router.get('/welcome-bonus',                    authenticate, requireRole(Role.CUSTOMER),  getWelcomeBonusStatus);
router.post('/welcome-bonus/claim',             authenticate, requireRole(Role.CUSTOMER),  claimWelcomeBonus);
router.get('/welcome-bonus/customer/:qrCode',   authenticate, requireRole(Role.EMPLOYEE),  getCustomerWelcomeBonus);
router.post('/welcome-bonus/confirm',           authenticate, requireRole(Role.EMPLOYEE),  confirmWelcomeBonus);
router.post('/welcome-bonus/give',              authenticate, requireRole(Role.EMPLOYEE),  giveWelcomeBonus);     // Cashier gives today's item from the scan

// ─── Store Requests ───────────────────────────────────────────────────────────
router.post('/store-requests', authenticate, requireRole(Role.EMPLOYEE), submitRequest);             // Employee submits a request
router.get('/store-requests/mine', authenticate, requireRole(Role.EMPLOYEE), getMyRequests);         // Employee views their own requests
router.get('/store-requests/pending-count', authenticate, requireRole(Role.STORE_MANAGER), getPendingCount);  // Badge count for managers+
router.get('/store-requests/pending-by-store', authenticate, requireRole(Role.STORE_MANAGER), getPendingCountByStore); // Per-store breakdown for multi-store sidebar
router.get('/store-requests/store/:storeId', authenticate, requireRole(Role.STORE_MANAGER), getStoreRequestsList); // Manager/admin views store requests
router.patch('/store-requests/:requestId/acknowledge', authenticate, requireRole(Role.STORE_MANAGER), acknowledgeRequest); // Acknowledge a request

// ─── Product Requests (Customer) ─────────────────────────────────────────────
router.post('/product-requests', authenticate, requireRole(Role.CUSTOMER), submitProductRequest);
router.get('/product-requests/mine', authenticate, requireRole(Role.CUSTOMER), getMyProductRequests);
router.get('/product-requests/check', authenticate, requireRole(Role.CUSTOMER), checkProductAtStore);   // does the store already sell it (PDI lists)
router.get('/product-requests/pending-count', authenticate, requireRole(Role.STORE_MANAGER), getPendingProductRequestCount);
router.get('/product-requests/pending-by-store', authenticate, requireRole(Role.STORE_MANAGER), getPendingProductRequestCountByStore); // Per-store breakdown for multi-store sidebar
router.get('/product-requests/store/:storeId', authenticate, requireRole(Role.STORE_MANAGER), getStoreProductRequests);
router.patch('/product-requests/:id/respond', authenticate, requireRole(Role.STORE_MANAGER), respondToProductRequest);

// ─── Order Lists (Procurement Ticketing) ─────────────────────────────────────
router.get('/order-lists/suggestions',                          authenticate, requireRole(Role.STORE_MANAGER), getItemSuggestions);                    // Item name autocomplete, all stores combined, no store filter needed
router.get('/order-lists/admin/all',                            authenticate, requireRole(Role.STORE_MANAGER), adminGetAllLists);                          // All lists across stores (HQ); a manager's own stores (2026-11-15)
router.get('/order-lists/schedule',                             authenticate, requireRole(Role.STORE_MANAGER), getOrderSchedule);                          // Order days, due dates, deliveries to check (2026-12-20)
router.patch('/order-lists/store/:storeId/order-days',          authenticate, requireRole(Role.SUPER_ADMIN),   setOrderDays);                              // HQ sets a store's order days
router.get('/order-lists/store/:storeId/quick-add',             authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, getQuickAddItems);       // Top 16 items for Quick Pad
router.get('/order-lists/store/:storeId/active',                authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, getActiveList);         // Current OPEN list with items
router.get('/order-lists/store/:storeId/history',               authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, getListHistory);         // Closed lists (paginated)
router.get('/order-lists/store/:storeId/print-history/:listId', authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, getPrintHistory);        // Print jobs for a list
router.get('/order-lists/:listId/barcodes',                     authenticate, requireRole(Role.STORE_MANAGER), getListBarcodes);   // each item's barcode, for the printed list
router.get('/order-lists/:listId',                              authenticate, requireRole(Role.STORE_MANAGER), getListById);                                // Single list detail
router.post('/order-lists/store/:storeId',                      authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, openList);               // Open a new list for store
router.post('/order-lists/store/:storeId/restore-items',        authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, restoreItems);            // Add undelivered items to active list
router.post('/order-lists/:listId/items',                       authenticate, requireRole(Role.STORE_MANAGER), addItem);                                    // Add item to a list
router.post('/order-lists/:listId/print',                       authenticate, requireRole(Role.STORE_MANAGER), printList);                                  // Print/snapshot current list
router.patch('/order-lists/:listId/close',                      authenticate, requireRole(Role.STORE_MANAGER), closeList);                                  // Mark ordered: closes the list, its items Ordered, next list opens
router.patch('/order-lists/:listId/due-date',                   authenticate, requireRole(Role.SUPER_ADMIN),   setDueDate);                                // HQ moves this one order to another day
router.post('/order-lists/:listId/delivery-checked',            authenticate, requireRole(Role.STORE_MANAGER), checkDelivery);                             // What did not come goes on the next list
router.patch('/order-lists/:listId/reorder',                    authenticate, requireRole(Role.STORE_MANAGER), reorderItems);                               // Drag reorder items
router.patch('/order-lists/items/:itemId',                      authenticate, requireRole(Role.STORE_MANAGER), updateItem);                                 // Edit item (name/qty/category/notes)
router.patch('/order-lists/items/:itemId/status',               authenticate, requireRole(Role.STORE_MANAGER), updateItemStatus);                           // Mark ORDERED / RECEIVED
router.delete('/order-lists/items/:itemId',                     authenticate, requireRole(Role.STORE_MANAGER), removeItem);                                 // Soft-delete item (status → REMOVED)

// ─── Employee Item Requests ───────────────────────────────────────────────────
router.get('/employee-requests/suggestions',                     authenticate, requireRole(Role.EMPLOYEE),      getEmployeeSuggestions);              // Item name + category autocomplete
router.get('/employee-requests/pending-count',                   authenticate, requireRole(Role.STORE_MANAGER), getItemRequestsPendingCount);          // Badge count, all stores for admin, own stores for manager
router.get('/employee-requests/pending-by-store',                authenticate, requireRole(Role.STORE_MANAGER), getItemRequestsPendingCountByStore);   // Per-store breakdown for multi-store sidebar
router.get('/employee-requests/admin/all',                       authenticate, requireRole(Role.SUPER_ADMIN),   adminGetAllItemRequests);              // Admin: all requests across stores
router.post('/employee-requests',                                authenticate, requireRole(Role.EMPLOYEE),      submitItemRequest);                    // Employee submits multi-item form
router.get('/employee-requests/mine',                            authenticate, requireRole(Role.EMPLOYEE),      getMyItemRequests);                    // Employee views own requests
router.get('/employee-requests/store/:storeId',                  authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, getStoreItemRequests);   // Manager views store requests
router.get('/employee-requests/store/:storeId/rejected',         authenticate, requireRole(Role.STORE_MANAGER), requireStoreAccess, getRejectedLines);        // Rejection log for a store
router.patch('/employee-requests/:requestId/review',             authenticate, requireRole(Role.STORE_MANAGER), reviewRequest);                        // Accept/reject each line → adds to list

// ─── Scanned Product Catalog ──────────────────────────────────────────────────
router.get   ('/scanned-products/barcode/:barcode', authenticate, requireRole(Role.EMPLOYEE),  lookupBarcode);  // Look up by barcode (employee + manager)
router.post  ('/scanned-products',                  authenticate, requireRole(Role.EMPLOYEE),  saveProduct);    // Save/upsert a barcode→name mapping
router.get   ('/scanned-products',                  authenticate, requireRole(Role.STORE_MANAGER), listProducts);   // Browse catalog (managers+)
router.patch ('/scanned-products/:id',              authenticate, requireRole(Role.STORE_MANAGER), updateProduct);  // Edit name/category/brand (managers+), barcode not editable
router.delete('/scanned-products/:id',              authenticate, requireRole(Role.STORE_MANAGER), deleteProduct);  // Remove bad entry (managers+)
router.post  ('/scanned-products/bulk-category',     authenticate, requireRole(Role.STORE_MANAGER), bulkSetCategory);      // one category for many (2026-11-11)
router.post  ('/scanned-products/bulk-delete',       authenticate, requireRole(Role.STORE_MANAGER), bulkDeleteProducts);   // remove many (2026-11-11)
router.post  ('/scanned-products/from-pdi',          authenticate, requireRole(Role.SUPER_ADMIN), fillFromPdi);   // HQ: every PDI item not in it yet (2026-11-11)
router.post  ('/scanned-products/extract-from-photo', authenticate, requireRole(Role.STORE_MANAGER), upload.single('image'), extractFromPhoto); // AI photo import

// ─── Labels (printable shelf/price tags, chain-wide catalog) ────────────────────
// Label designs, the sticker picture library and deal stickers (2026-11-21): everyone who prints reads them, HQ makes them
router.get   ('/labels/designs',        authenticate, requireRole(Role.EMPLOYEE), listDesigns);
router.post  ('/labels/designs',        authenticate, requireRole(Role.SUPER_ADMIN), createDesign);
router.put   ('/labels/designs/:id',    authenticate, requireRole(Role.SUPER_ADMIN), updateDesign);
router.delete('/labels/designs/:id',    authenticate, requireRole(Role.SUPER_ADMIN), deleteDesign);
router.get   ('/labels/category-designs', authenticate, requireRole(Role.SUPER_ADMIN), getCategoryDesigns);   // a default design per category
router.put   ('/labels/category-designs', authenticate, requireRole(Role.SUPER_ADMIN), putCategoryDesign);
router.get   ('/labels/images',         authenticate, requireRole(Role.EMPLOYEE), listImages);
router.post  ('/labels/images',         authenticate, requireRole(Role.SUPER_ADMIN), upload.single('image'), uploadImage);
router.post  ('/labels/images/from-url', authenticate, requireRole(Role.SUPER_ADMIN), imageFromUrl);   // a hot food photo into the library
router.delete('/labels/images/:id',     authenticate, requireRole(Role.SUPER_ADMIN), deleteImage);
router.get   ('/labels/stickers',       authenticate, requireRole(Role.EMPLOYEE), listStickers);
router.post  ('/labels/stickers',       authenticate, requireRole(Role.SUPER_ADMIN), createSticker);
router.put   ('/labels/stickers/:id',   authenticate, requireRole(Role.SUPER_ADMIN), updateSticker);
router.delete('/labels/stickers/:id',   authenticate, requireRole(Role.SUPER_ADMIN), deleteSticker);
router.get   ('/labels',                authenticate, requireRole(Role.EMPLOYEE), getAllLabels);
router.get   ('/labels/lookup',         authenticate, requireRole(Role.EMPLOYEE), lookupStoreLabelByBarcode);
router.get   ('/labels/coverage',       authenticate, requireRole(Role.SUPER_ADMIN), getLabelsCoverage);
router.get   ('/labels/health-summary', authenticate, requireRole(Role.SUPER_ADMIN), getLabelsHealthSummary);
router.post  ('/labels',                authenticate, requireRole(Role.EMPLOYEE), createLabel);
router.post  ('/labels/print',          authenticate, requireRole(Role.EMPLOYEE), markLabelsPrinted);
router.get   ('/labels/duplicates',     authenticate, requireRole(Role.SUPER_ADMIN), getBarcodeDuplicates);   // Items that share a barcode
router.post  ('/labels/merge',          authenticate, requireRole(Role.SUPER_ADMIN), mergeLabels);            // Keep one, fold the others into it
router.post  ('/labels/import',         authenticate, requireRole(Role.SUPER_ADMIN), importLabels);           // An edited Labels export: preview, then apply
router.get   ('/labels/deal-recommendations',          authenticate, requireRole(Role.SUPER_ADMIN), getDealRecommendations);      // Deals to fix, match or try
router.post  ('/labels/deal-recommendations/dismiss',  authenticate, requireRole(Role.SUPER_ADMIN), dismissDealRecommendation);   // Hide one (or show it again)
router.post  ('/labels/deal-recommendations/restore',  authenticate, requireRole(Role.SUPER_ADMIN), restoreDealRecommendations);  // Show every dismissed one again
router.get   ('/labels/deal-settings',  authenticate, requireRole(Role.SUPER_ADMIN), getDealSettings);       // Max discount per category for deal suggestions
router.put   ('/labels/deal-settings',  authenticate, requireRole(Role.SUPER_ADMIN), updateDealSettings);    // Save them
router.post  ('/labels/deals/bulk',     authenticate, requireRole(Role.SUPER_ADMIN), setDealsBulk);          // Apply all: many deals at once
router.post  ('/labels/deal-learning/reset', authenticate, requireRole(Role.SUPER_ADMIN), resetDealLearning);   // A category's suggestions start over (changes kept)
router.post  ('/labels/:labelId/push-to-all', authenticate, requireRole(Role.SUPER_ADMIN), pushLabelToAllStores);
router.get   ('/labels/:labelId/impact', authenticate, requireRole(Role.SUPER_ADMIN), getLabelImpact);  // What a price change or a delete would touch
router.patch ('/labels/:labelId',       authenticate, requireRole(Role.EMPLOYEE), updateLabel);
router.delete('/labels/:labelId',       authenticate, requireRole(Role.EMPLOYEE), deleteLabel);
router.get   ('/store-labels',          authenticate, requireRole(Role.EMPLOYEE), getStoreLabels);
router.post  ('/store-labels',          authenticate, requireRole(Role.EMPLOYEE), upsertStoreLabel);
router.patch ('/store-labels/:storeLabelId', authenticate, requireRole(Role.EMPLOYEE), updateStoreLabel);
router.delete('/store-labels/:storeLabelId', authenticate, requireRole(Role.SUPER_ADMIN), removeStoreLabel);  // Takes a never-printed label out of one store

// ─── Inventory Analytics ─────────────────────────────────────────────────────
router.get('/manager/store-badges',          authenticate, requireRole(Role.STORE_MANAGER), getStoreBadges);   // what waits at each store: the store picker's badges (2026-11-15)
router.get('/inventory/analytics',         authenticate, requireRole(Role.STORE_MANAGER), getInventoryAnalytics);   // Top items, category breakdown, store comparison
router.get('/inventory/analytics/restock', authenticate, requireRole(Role.STORE_MANAGER), getRestockInsights);      // Order list speed, fill rate, stuck items
router.get('/inventory/analytics/demand',  authenticate, requireRole(Role.STORE_MANAGER), getDemandInsights);       // Customer + staff asks, scanned items not in Labels
router.get('/inventory/analytics/rewards-hotfood', authenticate, requireRole(Role.STORE_MANAGER), getRewardsHotFoodInsights);   // Rewards taken, hot food orders

// ─── Order Categories ─────────────────────────────────────────────────────────
router.get('/order-categories',          authenticate, requireRole(Role.EMPLOYEE),     getOrderCategories);    // Approved categories for dropdown
router.post('/order-categories/submit',  authenticate, requireRole(Role.EMPLOYEE), submitCategory);            // Employee/Manager submits new → DevAdmin notified
router.get('/order-categories/admin',    authenticate, requireRole(Role.DEV_ADMIN),    adminGetCategories);    // All categories with status filter
router.get('/order-categories/admin/pending-count', authenticate, requireRole(Role.DEV_ADMIN), getPendingCategoryCount); // Badge count
router.patch('/order-categories/:id',    authenticate, requireRole(Role.DEV_ADMIN),    adminUpdateCategory);   // Approve / edit name (cascades to items) / reject
router.delete('/order-categories/:id',   authenticate, requireRole(Role.DEV_ADMIN),    adminDeleteCategory);   // Hard delete

// ─── Hot Food ─────────────────────────────────────────────────────────────────
// Menu, admin CRUD (STORE_MANAGER = read-only, SUPER_ADMIN+ = write)
router.get('/hot-food/menu/categories', authenticate, requireRole(Role.EMPLOYEE),      getHotFoodMenuCategories);
router.get('/hot-food/menu',            authenticate, requireRole(Role.STORE_MANAGER), getHotFoodMenu);
router.post('/hot-food/menu',           authenticate, requireRole(Role.EMPLOYEE),      upload.single('image'), createHotFoodItem);
router.patch('/hot-food/menu/:id',      authenticate, requireRole(Role.EMPLOYEE),      upload.single('image'), updateHotFoodItem);
router.delete('/hot-food/menu/:id',     authenticate, requireRole(Role.EMPLOYEE),      deleteHotFoodItem);
// Orders, admin board (specific routes before :id param)
router.get('/hot-food/orders/admin/pending-count', authenticate, requireRole(Role.SUPER_ADMIN), getHotFoodAdminPendingCount); // Badge count, all stores
router.get('/hot-food/stores-status', authenticate, requireRole(Role.SUPER_ADMIN), getHotFoodStoresStatus); // On/off and open-now for every store
router.get('/hot-food/pickup-stores', authenticate, getHotFoodPickupStores);     // Where a customer can pick up hot food: address, location, open now
router.get('/hot-food/orders/admin', authenticate, requireRole(Role.STORE_MANAGER), getHotFoodOrders);
router.get('/hot-food/orders/mine',  authenticate, requireRole(Role.CUSTOMER),      getMyHotFoodOrders);
router.patch('/hot-food/orders/:id', authenticate, requireRole(Role.EMPLOYEE),      updateOrderStatus);
router.post('/hot-food/orders/:id/cancel', authenticate, requireRole(Role.CUSTOMER), cancelMyHotFoodOrder);   // the customer, while it is still waiting
router.post('/hot-food/orders/:id/more-time', authenticate, requireRole(Role.EMPLOYEE), moreTimeForOrder);    // kitchen "+5 min" (2026-11-15)
router.post('/hot-food/orders/:id/here', authenticate, requireRole(Role.CUSTOMER), imHereForOrder);          // "I'm here at pump N" (2026-11-15)
// Orders, employee per-store board
router.get('/hot-food/orders/store/:storeId/pending-count', authenticate, requireRole(Role.EMPLOYEE), requireStoreAccess, getStorePendingCount);
router.get('/hot-food/orders/my-stores/pending-count',       authenticate, requireRole(Role.EMPLOYEE), getMyStoresPendingCount);
router.get('/hot-food/orders/store/:storeId',               authenticate, requireRole(Role.EMPLOYEE), requireStoreAccess, getStoreOrders);  // names and phone numbers: own store only
// Employee availability management (all items + catalog availability toggle)
router.get('/hot-food/store/:storeId/all-items',                                  authenticate, requireRole(Role.EMPLOYEE), requireStoreAccess, getStoreAllItems);
router.patch('/hot-food/store/:storeId/catalog/:catalogItemId/availability',      authenticate, requireRole(Role.EMPLOYEE), requireStoreAccess, updateCatalogStoreAvailability);
router.post('/hot-food/store/:storeId/ran-out',        authenticate, requireRole(Role.EMPLOYEE), requireStoreAccess, ranOutOfHotFoodItem);   // declines the waiting orders with it, off for today
router.post('/hot-food/store/:storeId/back-in-stock',  authenticate, requireRole(Role.EMPLOYEE), requireStoreAccess, hotFoodBackInStock);
// Menu + orders, customer / mobile
router.get('/hot-food/store/:storeId/menu', authenticate, requireRole(Role.CUSTOMER), getStoreMenu);
router.post('/hot-food/orders',             authenticate, requireRole(Role.CUSTOMER), placeOrder);
// Catalog, admin (global item library with store assignment)
// Store menus grid (2026-10-20): which stores carry which item, and what is in stock today, set for many at once
router.get('/hot-food/menu-grid',                      authenticate, requireRole(Role.SUPER_ADMIN),   getMenuGrid);
router.post('/hot-food/menu-grid',                     authenticate, requireRole(Role.SUPER_ADMIN),   applyMenuGrid);
router.get('/hot-food/category-order',                  authenticate, requireRole(Role.SUPER_ADMIN),   getHotFoodCategoryOrder);   // the app's menu sections in order
router.put('/hot-food/category-order',                  authenticate, requireRole(Role.SUPER_ADMIN),   setHotFoodCategoryOrder);
router.get('/hot-food/catalog',                         authenticate, requireRole(Role.SUPER_ADMIN),   getHotFoodCatalog);
router.post('/hot-food/catalog',                        authenticate, requireRole(Role.SUPER_ADMIN),   upload.single('image'), createHotFoodCatalogItem);
router.patch('/hot-food/catalog/:id',                   authenticate, requireRole(Role.SUPER_ADMIN),   updateHotFoodCatalogItem);
router.patch('/hot-food/catalog/:id/image',             authenticate, requireRole(Role.SUPER_ADMIN),   upload.single('image'), updateHotFoodCatalogItemImage);
router.delete('/hot-food/catalog/:id',                  authenticate, requireRole(Role.SUPER_ADMIN),   deleteHotFoodCatalogItem);
router.get('/hot-food/catalog/:id/stores',              authenticate, requireRole(Role.SUPER_ADMIN),   getHotFoodCatalogItemStores);
router.post('/hot-food/catalog/:id/stores',             authenticate, requireRole(Role.SUPER_ADMIN),   assignHotFoodCatalogItemToStore);
router.delete('/hot-food/catalog/:id/stores/:storeId',  authenticate, requireRole(Role.SUPER_ADMIN),   removeHotFoodCatalogItemFromStore);
// Hot food combos (2026-10-12): an item with a drink the customer chooses, one price; HQ makes them, the app's menu shows them
// HQ settings (2026-10-12): the rules, the feature switches, the business details, the history; the app reads /settings/app
router.get('/settings',                 authenticate, requireRole(Role.SUPER_ADMIN),   getSettings);
router.put('/settings/rules',           authenticate, requireRole(Role.SUPER_ADMIN),   putRules);
router.put('/settings/features',        authenticate, requireRole(Role.SUPER_ADMIN),   putFeatures);
router.put('/settings/business',        authenticate, requireRole(Role.SUPER_ADMIN),   putBusiness);
router.get('/engagement/config',        authenticate,                                   getEngagementConfig);
router.get('/engagement/me',            authenticate,                                   getMyEngagement);   // streak, check-in, badges, goals (2026-10-23)
router.post('/engagement/check-in',      authenticate,                                   postCheckIn);
router.post('/engagement/rate-prompt',   authenticate,                                   postRatePrompt);
router.post('/engagement/tier-up',       authenticate,                                   postTierUp);       // the app's one-time tier celebration (2026-10-24)   // yes once per customer, after a good moment (2026-10-24)
router.put('/engagement/gas-alerts',     authenticate,                                   putGasAlert);
router.delete('/engagement/gas-alerts/:id', authenticate,                                deleteGasAlert);
router.get('/engagement/hq',             authenticate, requireRole(Role.SUPER_ADMIN),   getEngagementHq);   // HQ: switches, results, suggestions, goals
router.put('/settings/engagement',       authenticate, requireRole(Role.SUPER_ADMIN),   putEngagement);
router.post('/engagement/goals',         authenticate, requireRole(Role.SUPER_ADMIN),   createGoal);
router.patch('/engagement/goals/:id',    authenticate, requireRole(Role.SUPER_ADMIN),   updateGoal);
router.post('/engagement/weekly',        authenticate, requireRole(Role.SUPER_ADMIN),   createWeeklyChallenge);
router.get('/engagement/flash/active',   authenticate,                                   getActiveFlash);   // flash deals (2026-10-24): the one running now for this customer
router.get('/engagement/flash',          authenticate, requireRole(Role.SUPER_ADMIN),   listFlash);
router.get('/engagement/flash/presets',  authenticate, requireRole(Role.SUPER_ADMIN),   getFlashPresets);   // HQ's saved presets (2026-11-29)
router.put('/engagement/flash/presets',  authenticate, requireRole(Role.SUPER_ADMIN),   putFlashPresets);
router.post('/engagement/flash',         authenticate, requireRole(Role.SUPER_ADMIN),   createFlash);
router.post('/engagement/flash/:id/end', authenticate, requireRole(Role.SUPER_ADMIN),   endFlash);
router.get('/engagement/friends',        authenticate,                                   getFriendsBoard);   // friends leaderboard (2026-10-24)
router.post('/engagement/friends/join',  authenticate,                                   joinFriendsBoard);
router.delete('/engagement/friends/join', authenticate,                                  leaveFriendsBoard);
router.get('/engagement/games',          authenticate,                                   getGame);   // the prize game (2026-10-25)
router.post('/engagement/games/play',    authenticate,                                   postPlay);   // make and schedule the challenge of the week (2026-10-24)
router.put('/settings/theme',           authenticate, requireRole(Role.SUPER_ADMIN),   putTheme);         // the seasonal app theme (2026-10-21)
router.put('/settings/welcome',         authenticate, requireRole(Role.SUPER_ADMIN),   putWelcome);       // the joining bonus (2026-10-17)
router.put('/settings/points-expiry',   authenticate, requireRole(Role.SUPER_ADMIN),   putPointsExpiry);  // points expiry (2026-10-17)
router.get('/settings/points-expiry/preview', authenticate, requireRole(Role.SUPER_ADMIN), getPointsExpiryPreview);
router.get('/points/my-expiry',          authenticate, requireRole(Role.CUSTOMER),      getMyExpiry);
router.get('/points/expiry/customer/:userId', authenticate, requireRole(Role.SUPER_ADMIN), getCustomerExpiry);
router.post('/points/expiry/undo/:userId', authenticate, requireRole(Role.SUPER_ADMIN), undoCustomerExpiry);
router.get('/settings/history',         authenticate, requireRole(Role.SUPER_ADMIN),   getSettingsHistory);
router.get('/settings/app',             authenticate,                                   getAppSettings);
// Menus by time (2026-11-10): Breakfast and the like, a store's own times, which items are in each (HQ)
router.get('/hot-food/dayparts',                        authenticate, requireRole(Role.SUPER_ADMIN),   listDayparts);
router.post('/hot-food/dayparts',                       authenticate, requireRole(Role.SUPER_ADMIN),   createDaypart);
router.patch('/hot-food/dayparts/:id',                  authenticate, requireRole(Role.SUPER_ADMIN),   updateDaypart);
router.delete('/hot-food/dayparts/:id',                 authenticate, requireRole(Role.SUPER_ADMIN),   deleteDaypart);
router.put('/hot-food/dayparts/:id/stores/:storeId',    authenticate, requireRole(Role.SUPER_ADMIN),   setDaypartStore);
router.put('/hot-food/dayparts/:id/items',              authenticate, requireRole(Role.SUPER_ADMIN),   setDaypartItems);
router.get('/hot-food/combos',          authenticate, requireRole(Role.SUPER_ADMIN),   listCombos);
router.post('/hot-food/combos',         authenticate, requireRole(Role.SUPER_ADMIN),   createCombo);
router.patch('/hot-food/combos/:id',    authenticate, requireRole(Role.SUPER_ADMIN),   updateCombo);
router.delete('/hot-food/combos/:id',   authenticate, requireRole(Role.SUPER_ADMIN),   deleteCombo);

// ─── Daily Reports ────────────────────────────────────────────────────────────
router.post('/daily-reports',       authenticate, requireRole(Role.EMPLOYEE), upload.single('image'), createReport);
router.get('/daily-reports/today',  authenticate, requireRole(Role.EMPLOYEE), getTodayReports);
router.get('/daily-reports',        authenticate, requireRole(Role.STORE_MANAGER), getReportsByDate);

// ─── Daily Tasks ──────────────────────────────────────────────────────────────
router.get('/daily-tasks',               authenticate, getTasks);
router.get('/admin/daily-tasks',         authenticate, requireRole(Role.STORE_MANAGER), adminGetTasks);
router.post('/admin/daily-tasks/seed',   authenticate, requireRole(Role.DEV_ADMIN), seedDefaultTasks);
router.post('/admin/daily-tasks/copy-middle', authenticate, requireRole(Role.STORE_MANAGER), copyMiddleTasks);   // 2-shift stores
router.post('/admin/daily-tasks',        authenticate, requireRole(Role.STORE_MANAGER), createTask);
router.patch('/admin/daily-tasks/:id',   authenticate, requireRole(Role.STORE_MANAGER), updateTask);
router.delete('/admin/daily-tasks/:id',  authenticate, requireRole(Role.STORE_MANAGER), deleteTask);

// ─── Admin Notices (HQ broadcast → pinned banner in store chat) ──────────────
router.get('/notices/active',        authenticate, requireRole(Role.EMPLOYEE),    getActiveNotices);
router.get('/admin/notices',         authenticate, requireRole(Role.STORE_MANAGER), getAllNotices);
router.post('/admin/notices',        authenticate, requireRole(Role.STORE_MANAGER), createNotice);
router.patch('/admin/notices/:id',   authenticate, requireRole(Role.STORE_MANAGER), deactivateNotice);
router.put('/admin/notices/:id',     authenticate, requireRole(Role.STORE_MANAGER), updateNotice);     // edit, extend, bring back
router.delete('/admin/notices/:id',  authenticate, requireRole(Role.STORE_MANAGER), deleteNotice);

// ─── Points Disputes ──────────────────────────────────────────────────────────
// Scoped to this one route (not app.use('/api/disputes', ...)) so it only limits
// customer submissions, not admin/manager reads sharing the same path prefix.
const disputeSubmitRateLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, keyGenerator: clientKey, message: { success: false, error: 'Too many dispute submissions. Try again in 1 hour.' } });
router.post('/disputes',                          authenticate, requireRole(Role.CUSTOMER),     disputeSubmitRateLimit, submitDispute);
router.get('/disputes/mine',                      authenticate, requireRole(Role.CUSTOMER),     getMyDisputes);
router.get('/disputes/store/:storeId',            authenticate, requireRole(Role.STORE_MANAGER), getStoreDisputes);
router.get('/disputes/store/:storeId/pending-count', authenticate, requireRole(Role.STORE_MANAGER), getStorePendingDisputeCount); // Badge count
router.get('/disputes/my-stores/pending-count',      authenticate, requireRole(Role.STORE_MANAGER), getMyStoresPendingDisputeCount); // Badge count, all assigned stores
router.get('/disputes/my-stores/pending-by-store',   authenticate, requireRole(Role.STORE_MANAGER), getMyStoresPendingDisputeCountByStore); // Per-store breakdown for the app's store picker
router.get('/disputes/all',                       authenticate, requireRole(Role.SUPER_ADMIN),   getAllDisputes);
router.get('/disputes/pending-count',              authenticate, requireRole(Role.SUPER_ADMIN),   getPendingDisputeCount);
router.patch('/disputes/:id/resolve',             authenticate, requireRole(Role.STORE_MANAGER), resolveDispute);

export default router;
