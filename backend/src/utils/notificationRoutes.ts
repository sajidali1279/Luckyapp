// Every notification destination URL, built once here instead of re-derived
// (and drifting out of sync) by three separate mobile role-switches and an
// admin page. Optional ids are omitted from the query string when absent , 
// the destination screen's highlight hook just no-ops if nothing matches.

function withHighlight(base: string, id?: string): string {
  return id ? `${base}?highlightId=${id}` : base;
}

// ─── Mobile: Customer ──────────────────────────────────────────────────────
export function offerUrl(offerId?: string): string {
  // The id lets the server tell that a promotion has already been announced; the home screen only reads scrollTo
  return `/(customer)/home?scrollTo=offers${offerId ? `&offerId=${offerId}` : ''}`;
}
/** The manager app's Labels screen (2026-11-11: shelf labels to reprint after a PDI list upload moved their prices). */
export function labelsUrlManager(): string {
  return '/(manager)/labels';
}
export function careersUrl(): string {
  return '/(customer)/careers';
}
export function gasPriceUrlCustomer(): string {
  return '/(customer)/home?scrollTo=gas';
}
export function pointsUrl(transactionId?: string): string {
  return withHighlight('/(customer)/history', transactionId);
}
export function redemptionUrl(redemptionId?: string): string {
  return withHighlight('/(customer)/rewards', redemptionId);
}
export function productRequestUrlCustomer(requestId: string): string {
  return withHighlight('/(customer)/request-product', requestId);
}
export function disputeResolvedUrl(disputeId: string): string {
  return withHighlight('/(customer)/my-disputes', disputeId);
}

// ─── Mobile: Employee ──────────────────────────────────────────────────────
export function hotFoodOrderUrl(orderId: string, storeId?: string): string {
  // The store too (2026-10-11): someone assigned to several stores sees that store's orders when they open it, wherever the phone is
  return `/(employee)/hot-food?tab=PENDING&highlightId=${orderId}${storeId ? `&storeId=${storeId}` : ''}`;
}
export function gasPriceUrlEmployee(): string {
  return '/(employee)/home';
}
export function shiftRequestUrlEmployee(date?: string): string {
  return date ? `/(employee)/schedule?highlightDate=${encodeURIComponent(date)}` : '/(employee)/schedule';
}
export function storeRequestUrlEmployee(requestId: string): string {
  return withHighlight('/(employee)/requests', requestId);
}
// Managers can be on the schedule too; their app has its own schedule screen, and the employee one is a different part of the app
export function scheduleUrl(recipientRole?: string): string {
  return recipientRole === 'STORE_MANAGER' ? '/(manager)/schedule' : '/(employee)/schedule';
}
export function stockRequestUrlEmployee(requestId: string): string {
  return `/(employee)/stock-request?tab=mine&highlightId=${requestId}`;
}
export function disputeSubmittedUrlEmployee(): string {
  return '/(employee)/home';
}

// ─── Mobile: Store Manager ─────────────────────────────────────────────────
export function managerHomeUrl(): string {
  return '/(manager)/home';
}
export function stockRequestUrlManager(requestId: string): string {
  return `/(manager)/requests?tab=stock&highlightId=${requestId}`;
}
export function orderListUrlManager(): string {
  return '/(manager)/order-list';
}
export function productRequestUrlManager(requestId: string): string {
  return `/(manager)/requests?tab=products&highlightId=${requestId}`;
}
export function alertUrlManager(requestId: string): string {
  const base = '/(manager)/requests?tab=alerts';
  return `${base}&highlightId=${requestId}`;
}

// ─── Admin web ──────────────────────────────────────────────────────────────
export function adminDisputeUrl(disputeId: string): string {
  return `/customers?tab=disputes&highlightId=${disputeId}`;
}
export function adminAlertUrl(storeId: string, requestId: string): string {
  return `/store-requests?storeId=${storeId}&tab=alert&highlightId=${requestId}`;
}
export function adminProductRequestUrl(storeId: string, requestId: string): string {
  return `/store-requests?storeId=${storeId}&tab=product&highlightId=${requestId}`;
}
export function adminStockRequestUrl(storeId: string, requestId: string): string {
  return `/store-requests?storeId=${storeId}&tab=stock&highlightId=${requestId}`;
}

// ─── Mobile: staff notices (HQ and manager announcements) ──────────────────
// A notice shows at the top of the home screen, so a tap goes there, in the part of the app the person uses
export function noticeUrl(recipientRole?: string, noticeId?: string): string {
  const base = recipientRole === 'STORE_MANAGER' ? '/(manager)/home' : '/(employee)/home';
  return noticeId ? `${base}?noticeId=${noticeId}` : base;
}

// ─── Mobile: Customer hot food orders ──────────────────────────────────────
export function customerHotFoodUrl(): string {
  return '/(customer)/hot-food';
}
