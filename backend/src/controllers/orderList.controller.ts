import { Response } from 'express';
import { z } from 'zod';
import prisma from '../config/prisma';
import { fullUpc } from '../utils/pdiInvoice';
import { STORE_TIMEZONE, storeDayStart, storeDateKey, addStoreDays, isRealDateKey } from '../utils/storeTime';
import { AuthRequest } from '../types';
import { Role, OrderListItemStatus, OrderItemPriority, OrderItemSource } from '@prisma/client';
import { hasMinRole } from '../middleware/auth';
import { usableStoreIds } from '../utils/storeAccess';
import { pdiNameSuggestions, type NameSuggestion } from '../utils/pdiNames';
import { TX_LIMITS } from '../utils/txLimits';
import { audit } from '../utils/audit';
import { cleanDays, followingDueDate, nextOrderDate, openListIn, nameKey } from '../utils/orderDays';

// ─── Helpers ─────────────────────────────────────────────────────────────────

// SUPER_ADMIN+ always has access; below that, a StoreManager needs either
// allStoresAccess or an explicit UserStoreRole for this specific store.
async function hasStoreAccess(userId: string, userRole: Role, storeId: string): Promise<boolean> {
  if (hasMinRole(userRole, Role.SUPER_ADMIN)) return true;
  const dbUser = await prisma.user.findUnique({ where: { id: userId }, select: { allStoresAccess: true } });
  if (dbUser?.allStoresAccess) return true;
  const access = await prisma.userStoreRole.findUnique({ where: { userId_storeId: { userId, storeId } } });
  return !!access;
}

export async function generateListName(storeId: string): Promise<string> {
  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { name: true } });
  const storeName = store?.name ?? 'Store';
  const now = new Date();
  // The store's date: on the UTC server a list opened after 7 pm Central was named for tomorrow and the #2 count restarted early
  const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: STORE_TIMEZONE });
  const startOfDay = storeDayStart(now);
  const todayCount = await prisma.orderList.count({ where: { storeId, openedAt: { gte: startOfDay } } });
  const suffix = todayCount > 0 ? ` #${todayCount + 1}` : '';
  return `${storeName} · ${dateStr}${suffix}`;
}

async function trackCategoryUsage(name: string): Promise<void> {
  if (!name?.trim()) return;
  const key = name.trim();
  const existing = await prisma.orderCategory.findFirst({
    where: { name: key, storeId: null },
  });
  if (existing) {
    const newCount = existing.usageCount + 1;
    await prisma.orderCategory.update({
      where: { id: existing.id },
      data: { usageCount: newCount, ...(newCount >= 3 && existing.status === 'PENDING' ? { status: 'APPROVED' } : {}) },
    });
  } else {
    await prisma.orderCategory.create({ data: { name: key, storeId: null, usageCount: 1, status: 'PENDING' } }).catch(() => {});
  }
}

/** Who asked for an item and when (a staff request line): shown on the list as "Asked by Ana, Luis" (2026-12-20) */
const ASK = { quantity: true, request: { select: { createdAt: true, requestType: true, submittedBy: { select: { name: true } } } } } as const;
const ASK_LINES = { select: { id: true, ...ASK }, orderBy: { request: { createdAt: 'asc' as const } } };

// ─── GET /order-lists/suggestions ─────────────────────────────────────────────

export async function getItemSuggestions(req: AuthRequest, res: Response) {
  const q = String(req.query.q || '').trim();
  if (q.length < 1) { res.json({ success: true, data: [] }); return; }

  const results = await prisma.$queryRaw<{ name: string; category: string | null; count: bigint }[]>`
    SELECT name, category, COUNT(*) as count FROM order_list_items
    WHERE name ILIKE ${'%' + q + '%'} AND status != 'REMOVED'
    GROUP BY name, category
    ORDER BY count DESC LIMIT 20
  `;

  // Deduplicate by name, keep top category
  const seen = new Map<string, { name: string; category: string | null; count: number }>();
  for (const r of results) {
    const key = r.name.toLowerCase();
    if (!seen.has(key)) seen.set(key, { name: r.name, category: r.category, count: Number(r.count) });
  }

  const names: NameSuggestion[] = [...seen.values()].slice(0, 8);
  // then items from the stores' PDI item lists, for an app that shows them as such (2026-11-08)
  if (req.query.pdi === '1') names.push(...await pdiNameSuggestions(q, hasMinRole(req.user!.role, Role.SUPER_ADMIN) ? null : (req.user!.storeIds ?? []), new Set(names.map((n) => n.name.toLowerCase())), 8 - names.length));
  res.json({ success: true, data: names });
}

// ─── GET /order-lists/store/:storeId/quick-add ───────────────────────────────
// Top 16 most frequently ordered items for this store, powers the Quick Pad tiles

export async function getQuickAddItems(req: AuthRequest, res: Response) {
  const { storeId } = req.params;
  const results = await prisma.$queryRaw<{ name: string; category: string | null; count: bigint }[]>`
    SELECT oli.name, oli.category, COUNT(*) AS count
    FROM order_list_items oli
    JOIN order_lists ol ON ol.id = oli."listId"
    WHERE ol."storeId" = ${storeId}
      AND oli.status != 'REMOVED'
    GROUP BY oli.name, oli.category
    ORDER BY count DESC
    LIMIT 16
  `;
  res.json({ success: true, data: results.map(r => ({ name: r.name, category: r.category, count: Number(r.count) })) });
}

// ─── GET /order-lists/store/:storeId/active ───────────────────────────────────

export async function getActiveList(req: AuthRequest, res: Response) {
  const { storeId } = req.params;
  const list = await prisma.orderList.findFirst({
    where: { storeId, status: 'OPEN' },
    include: {
      openedBy: { select: { id: true, name: true } },
      items: {
        where: { status: { not: 'REMOVED' } },
        include: { addedBy: { select: { id: true, name: true, role: true } }, requestLine: { select: { id: true, requestId: true, ...ASK } }, askLines: ASK_LINES },
        orderBy: [{ category: 'asc' }, { priority: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
      },
    },
  });
  if (!list) { res.json({ success: true, data: null }); return; }
  const grouped: Record<string, typeof list.items> = {};
  for (const item of list.items) {
    const key = item.category || 'Uncategorized';
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(item);
  }
  res.json({ success: true, data: { ...list, grouped } });
}

// ─── GET /order-lists/store/:storeId/history ─────────────────────────────────

export async function getListHistory(req: AuthRequest, res: Response) {
  const { storeId } = req.params;
  const page = Number(req.query.page) || 1;
  const [lists, total] = await Promise.all([
    prisma.orderList.findMany({
      where: { storeId, status: 'CLOSED' },
      include: {
        openedBy: { select: { id: true, name: true } },
        closedBy: { select: { id: true, name: true } },
        items: {
          where: { status: { not: 'REMOVED' } },
          select: { id: true, name: true, status: true, priority: true, category: true, quantity: true },
        },
        _count: { select: { items: true } },
      },
      orderBy: { closedAt: 'desc' },
      skip: (page - 1) * 10,
      take: 10,
    }),
    prisma.orderList.count({ where: { storeId, status: 'CLOSED' } }),
  ]);
  res.json({ success: true, data: { lists, total, page, pages: Math.ceil(total / 10) } });
}

// ─── GET /order-lists/:listId ─────────────────────────────────────────────────

export async function getListById(req: AuthRequest, res: Response) {
  const { listId } = req.params;
  const list = await prisma.orderList.findUnique({
    where: { id: listId },
    include: {
      openedBy: { select: { id: true, name: true } },
      closedBy: { select: { id: true, name: true } },
      store:    { select: { id: true, name: true, orderInstructions: true } },
      items: {
        where: { status: { not: 'REMOVED' } },
        include: { addedBy: { select: { id: true, name: true, role: true } }, requestLine: { select: { id: true, requestId: true, ...ASK } }, askLines: ASK_LINES },
        orderBy: [{ category: 'asc' }, { priority: 'asc' }, { sortOrder: 'asc' }],
      },
    },
  });
  if (!list) { res.status(404).json({ success: false, error: 'List not found' }); return; }
  const user = req.user!;
  if (!(await hasStoreAccess(user.id, user.role, list.storeId))) {
    res.status(403).json({ success: false, error: 'No access to this store' }); return;
  }
  const grouped: Record<string, typeof list.items> = {};
  for (const item of list.items) {
    const key = item.category || 'Uncategorized';
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(item);
  }
  res.json({ success: true, data: { ...list, grouped } });
}

// ─── POST /order-lists/store/:storeId/open ───────────────────────────────────

// Opening and closing a store's list happen one at a time per store (the store's row is locked): two taps, or a manager on the phone
// and HQ on the admin at the same moment, used to both get through and leave the store with two open lists.
export async function openList(req: AuthRequest, res: Response) {
  const { storeId } = req.params;
  const name = await generateListName(storeId);
  const outcome = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "stores" WHERE id = ${storeId} FOR UPDATE`;
    const existing = await tx.orderList.findFirst({ where: { storeId, status: 'OPEN' } });
    if (existing) return { existing };
    const store = await tx.store.findUnique({ where: { id: storeId }, select: { orderDays: true } });
    const list = await tx.orderList.create({ data: { storeId, name, openedById: req.user!.id, dueDate: nextOrderDate(store?.orderDays ?? [], storeDateKey()) }, include: { openedBy: { select: { id: true, name: true } } } });
    return { list };
  }, TX_LIMITS);
  if ('existing' in outcome) { res.status(409).json({ success: false, error: 'A list is already open for this store', data: outcome.existing }); return; }
  res.status(201).json({ success: true, data: outcome.list });
}

// ─── PATCH /order-lists/:listId/close ────────────────────────────────────────

const closeSchema = z.object({
  notes: z.string().max(300).nullable().optional(),
  // The items the person saw as "to order" when they marked it ordered (the website, 2026-12-20). One added after that (a staff ask a moment
  // before) is not marked ordered: it goes on to the next list. An app that sends none: every item still to order counts as ordered.
  itemIds: z.array(z.string().max(64)).max(5000).optional(),
});

/**
 * Marks the order placed (2026-12-20; "Close list" said so before): the list closes, its items to order become Ordered, and the next list
 * opens, due on the store's next order day. Ticking Received still works on the closed list.
 */
export async function closeList(req: AuthRequest, res: Response) {
  const { listId } = req.params;
  const parsed = closeSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ success: false, error: parsed.error.errors[0].message }); return; }
  const list = await prisma.orderList.findUnique({ where: { id: listId } });
  if (!list) { res.status(404).json({ success: false, error: 'List not found' }); return; }
  if (list.status === 'CLOSED') { res.status(400).json({ success: false, error: 'List is already closed' }); return; }

  const user = req.user!;
  if (!(await hasStoreAccess(user.id, user.role, list.storeId))) {
    res.status(403).json({ success: false, error: 'No access to this store' }); return;
  }
  const newListName = await generateListName(list.storeId);
  const now = new Date();
  const seen = parsed.data.itemIds ? new Set(parsed.data.itemIds) : null;
  const outcome = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "stores" WHERE id = ${list.storeId} FOR UPDATE`;
    const moved = await tx.orderList.updateMany({ where: { id: listId, status: 'OPEN' }, data: { status: 'CLOSED', closedById: user.id, closedAt: now, ...(parsed.data.notes?.trim() ? { notes: parsed.data.notes.trim() } : {}) } });
    if (moved.count === 0) return null;   // someone else closed it a moment ago
    const waiting = await tx.orderListItem.findMany({ where: { listId, status: 'PENDING' }, select: { id: true } });
    const ordered = waiting.filter((i) => !seen || seen.has(i.id)).map((i) => i.id);
    const late = waiting.filter((i) => seen && !seen.has(i.id)).map((i) => i.id);
    if (ordered.length) await tx.orderListItem.updateMany({ where: { id: { in: ordered } }, data: { status: 'ORDERED', orderedAt: now } });
    const closed = await tx.orderList.findUniqueOrThrow({ where: { id: listId } });
    const stillOpen = await tx.orderList.findFirst({ where: { storeId: list.storeId, status: 'OPEN' }, include: { openedBy: { select: { id: true, name: true } } } });
    const store = await tx.store.findUnique({ where: { id: list.storeId }, select: { orderDays: true } });
    const reopened = stillOpen ?? await tx.orderList.create({
      data: { storeId: list.storeId, name: newListName, openedById: user.id, dueDate: followingDueDate(store?.orderDays ?? [], storeDateKey(now), list.dueDate) },
      include: { openedBy: { select: { id: true, name: true } } },
    });
    if (late.length) await tx.orderListItem.updateMany({ where: { id: { in: late } }, data: { listId: reopened.id } });
    return { closed, reopened, ordered: ordered.length, movedOn: late.length };
  }, TX_LIMITS);
  if (!outcome) { res.status(409).json({ success: false, error: 'Someone else just closed this list. Refresh to see the new one.' }); return; }
  res.json({ success: true, data: outcome });
}

// ─── POST /order-lists/:listId/delivery-checked ──────────────────────────────

/** The delivery for an ordered list was checked: what was not ticked Received goes onto the store's open list, marked "did not come" */
export async function checkDelivery(req: AuthRequest, res: Response) {
  const { listId } = req.params;
  const list = await prisma.orderList.findUnique({ where: { id: listId }, select: { storeId: true, status: true } });
  if (!list) { res.status(404).json({ success: false, error: 'List not found' }); return; }
  const user = req.user!;
  if (!(await hasStoreAccess(user.id, user.role, list.storeId))) { res.status(403).json({ success: false, error: 'No access to this store' }); return; }
  if (list.status !== 'CLOSED') { res.status(400).json({ success: false, error: 'This list has not been ordered yet.' }); return; }
  const name = await generateListName(list.storeId);
  const now = new Date();
  const out = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "stores" WHERE id = ${list.storeId} FOR UPDATE`;
    const open = await openListIn(tx, list.storeId, user.id, name, now);
    const moved = await tx.orderListItem.updateMany({ where: { listId, status: 'ORDERED' }, data: { listId: open.id, status: 'PENDING', orderedAt: null, carriedOver: true } });
    await tx.orderList.update({ where: { id: listId }, data: { deliveryCheckedAt: now } });
    return { moved: moved.count, listId: open.id };
  }, TX_LIMITS);
  res.json({ success: true, data: out });
}

// ─── Order days ───────────────────────────────────────────────────────────────

/** Lists closed in the last 3 weeks whose delivery nobody checked yet are shown as waiting for delivery */
const DELIVERY_WINDOW_DAYS = 21;

/**
 * GET /order-lists/schedule: each store's order days, its open list's due date and how many items are to order, and ordered lists whose
 * delivery is not checked yet. HQ sees every store (a switched-off one too: it can still order); a manager their own.
 */
export async function getOrderSchedule(req: AuthRequest, res: Response) {
  const user = req.user!;
  const hq = hasMinRole(user.role, Role.SUPER_ADMIN);
  const ids = hq ? (await prisma.store.findMany({ select: { id: true } })).map((s) => s.id) : await usableStoreIds(user.id, user.role);
  const now = new Date();
  const [stores, open, awaiting] = await Promise.all([
    prisma.store.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, isActive: true, orderDays: true } }),
    prisma.orderList.findMany({
      where: { storeId: { in: ids }, status: 'OPEN' },
      select: { id: true, storeId: true, dueDate: true, _count: { select: { items: { where: { status: 'PENDING' } } } } },
      orderBy: { openedAt: 'asc' },
    }),
    prisma.orderList.findMany({
      where: { storeId: { in: ids }, status: 'CLOSED', deliveryCheckedAt: null, closedAt: { gte: new Date(now.getTime() - DELIVERY_WINDOW_DAYS * 86_400_000) }, items: { some: { status: 'ORDERED' } } },
      select: { id: true, storeId: true, closedAt: true, _count: { select: { items: { where: { status: 'ORDERED' } } } } },
      orderBy: { closedAt: 'desc' },
    }),
  ]);
  const rows = stores
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
    .map((st) => {
      const o = open.find((l) => l.storeId === st.id);
      return {
        id: st.id, name: st.name, isActive: st.isActive, orderDays: st.orderDays,
        openList: o ? { id: o.id, dueDate: o.dueDate, toOrder: o._count.items } : null,
        awaitingDelivery: awaiting.filter((l) => l.storeId === st.id).map((l) => ({ listId: l.id, closedAt: l.closedAt, items: l._count.items })),
      };
    });
  res.json({ success: true, data: { today: storeDateKey(now), stores: rows } });
}

const orderDaysSchema = z.object({ orderDays: z.array(z.number().int().min(0).max(6)).max(7) });

/** PATCH /order-lists/store/:storeId/order-days (HQ): the weekdays it orders for the store. The open list's date follows (opened if none). */
export async function setOrderDays(req: AuthRequest, res: Response) {
  const { storeId } = req.params;
  const parsed = orderDaysSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ success: false, error: 'Choose the days of the week (Sunday to Saturday).' }); return; }
  const days = cleanDays(parsed.data.orderDays);
  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { name: true, orderDays: true } });
  if (!store) { res.status(404).json({ success: false, error: 'Store not found' }); return; }
  const user = req.user!;
  const name = await generateListName(storeId);
  const now = new Date();
  const out = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "stores" WHERE id = ${storeId} FOR UPDATE`;
    await tx.store.update({ where: { id: storeId }, data: { orderDays: days } });
    const open = await openListIn(tx, storeId, user.id, name, now);
    const dueDate = nextOrderDate(days, storeDateKey(now));
    await tx.orderList.update({ where: { id: open.id }, data: { dueDate } });
    return { listId: open.id, dueDate };
  }, TX_LIMITS);
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  audit({
    actorId: user.id, actorName: user.name, actorRole: user.role, action: 'ORDER_DAYS_SET', entity: 'store', entityId: storeId, storeId, storeName: store.name,
    details: { from: store.orderDays.map((d) => WD[d]).join(', ') || 'none', to: days.map((d) => WD[d]).join(', ') || 'none', nextOrder: out.dueDate },
  });
  res.json({ success: true, data: { orderDays: days, ...out } });
}

const dueDateSchema = z.object({ dueDate: z.string().refine(isRealDateKey, 'Choose a date.') });

/** PATCH /order-lists/:listId/due-date (HQ): move this one order to another day (a holiday); the store's order days stay as they are */
export async function setDueDate(req: AuthRequest, res: Response) {
  const { listId } = req.params;
  const parsed = dueDateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ success: false, error: parsed.error.errors[0].message }); return; }
  const today = storeDateKey();
  const { dueDate } = parsed.data;
  if (dueDate < today) { res.status(400).json({ success: false, error: 'Choose today or a later day.' }); return; }
  if (dueDate > addStoreDays(today, 90)) { res.status(400).json({ success: false, error: 'Choose a day in the next 3 months.' }); return; }
  const list = await prisma.orderList.findUnique({ where: { id: listId }, select: { status: true, dueDate: true, storeId: true, store: { select: { name: true } } } });
  if (!list) { res.status(404).json({ success: false, error: 'List not found' }); return; }
  if (list.status !== 'OPEN') { res.status(400).json({ success: false, error: 'This list was already ordered.' }); return; }
  await prisma.orderList.update({ where: { id: listId }, data: { dueDate } });
  const user = req.user!;
  audit({ actorId: user.id, actorName: user.name, actorRole: user.role, action: 'ORDER_DATE_MOVED', entity: 'order_list', entityId: listId, storeId: list.storeId, storeName: list.store.name, details: { from: list.dueDate, to: dueDate } });
  res.json({ success: true, data: { dueDate } });
}

// ─── POST /order-lists/:listId/items ─────────────────────────────────────────

const addItemSchema = z.object({
  name:     z.string().min(1).max(120),
  quantity: z.string().max(60).optional(),
  category: z.string().max(80).optional(),
  notes:    z.string().max(300).optional(),
  priority: z.nativeEnum(OrderItemPriority).default('NORMAL'),
});

export async function addItem(req: AuthRequest, res: Response) {
  const { listId } = req.params;
  const parsed = addItemSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ success: false, error: parsed.error.errors[0].message }); return; }
  const list = await prisma.orderList.findUnique({ where: { id: listId }, select: { status: true, storeId: true } });
  if (!list) { res.status(404).json({ success: false, error: 'List not found' }); return; }
  if (list.status === 'CLOSED') { res.status(400).json({ success: false, error: 'Cannot add to a closed list' }); return; }
  const user = req.user!;
  if (!(await hasStoreAccess(user.id, user.role, list.storeId))) {
    res.status(403).json({ success: false, error: 'No access to this store' }); return;
  }
  const max = await prisma.orderListItem.aggregate({ where: { listId }, _max: { sortOrder: true } });
  const item = await prisma.orderListItem.create({
    data: { listId, ...parsed.data, sortOrder: (max._max.sortOrder ?? 0) + 1, addedById: req.user!.id },
    include: { addedBy: { select: { id: true, name: true, role: true } } },
  });
  if (parsed.data.category) trackCategoryUsage(parsed.data.category).catch(() => {});
  res.status(201).json({ success: true, data: item });
}

// ─── PATCH /order-lists/:listId/items/:itemId ────────────────────────────────

const updateItemSchema = z.object({
  name:     z.string().min(1).max(120).optional(),
  quantity: z.string().max(60).nullable().optional(),
  category: z.string().max(80).nullable().optional(),
  notes:    z.string().max(300).nullable().optional(),
  priority: z.nativeEnum(OrderItemPriority).optional(),
});

export async function updateItem(req: AuthRequest, res: Response) {
  const { itemId } = req.params;
  const parsed = updateItemSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ success: false, error: parsed.error.errors[0].message }); return; }
  const item = await prisma.orderListItem.findUnique({ where: { id: itemId }, include: { list: { select: { storeId: true } } } });
  if (!item) { res.status(404).json({ success: false, error: 'Item not found' }); return; }
  const user = req.user!;
  if (!(await hasStoreAccess(user.id, user.role, item.list.storeId))) {
    res.status(403).json({ success: false, error: 'No access to this store' }); return;
  }
  if (item.status !== 'PENDING') { res.status(400).json({ success: false, error: 'Can only edit PENDING items' }); return; }
  const updated = await prisma.orderListItem.update({ where: { id: itemId }, data: parsed.data });
  if (parsed.data.category) trackCategoryUsage(parsed.data.category).catch(() => {});
  res.json({ success: true, data: updated });
}

// ─── DELETE /order-lists/items/:itemId ────────────────────────────────────────

export async function removeItem(req: AuthRequest, res: Response) {
  const { itemId } = req.params;
  const item = await prisma.orderListItem.findUnique({ where: { id: itemId }, include: { list: { select: { storeId: true } } } });
  if (!item) { res.status(404).json({ success: false, error: 'Item not found' }); return; }
  const user = req.user!;
  if (!(await hasStoreAccess(user.id, user.role, item.list.storeId))) {
    res.status(403).json({ success: false, error: 'No access to this store' }); return;
  }
  await prisma.orderListItem.update({ where: { id: itemId }, data: { status: 'REMOVED' } });
  res.json({ success: true });
}

// ─── PATCH /order-lists/items/:itemId/status ──────────────────────────────────

export async function updateItemStatus(req: AuthRequest, res: Response) {
  const { itemId } = req.params;
  const { status } = req.body;
  if (!['ORDERED', 'RECEIVED'].includes(status)) {
    res.status(400).json({ success: false, error: 'status must be ORDERED or RECEIVED' }); return;
  }
  const item = await prisma.orderListItem.findUnique({ where: { id: itemId }, include: { list: { select: { storeId: true } } } });
  if (!item) { res.status(404).json({ success: false, error: 'Item not found' }); return; }
  const user = req.user!;
  if (!(await hasStoreAccess(user.id, user.role, item.list.storeId))) {
    res.status(403).json({ success: false, error: 'No access to this store' }); return;
  }
  const data: Partial<{ status: OrderListItemStatus; orderedAt: Date; receivedAt: Date }> = { status };
  if (status === 'ORDERED')  data.orderedAt  = new Date();
  if (status === 'RECEIVED') data.receivedAt = new Date();
  const updated = await prisma.orderListItem.update({ where: { id: itemId }, data });
  res.json({ success: true, data: updated });
}

// ─── POST /order-lists/:listId/reorder ───────────────────────────────────────

export async function reorderItems(req: AuthRequest, res: Response) {
  const { listId } = req.params;
  const { items } = req.body as { items: { id: string; sortOrder: number }[] };
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ success: false, error: 'items array required' }); return;
  }
  const list = await prisma.orderList.findUnique({ where: { id: listId }, select: { storeId: true } });
  if (!list) { res.status(404).json({ success: false, error: 'List not found' }); return; }
  const user = req.user!;
  if (!(await hasStoreAccess(user.id, user.role, list.storeId))) {
    res.status(403).json({ success: false, error: 'No access to this store' }); return;
  }
  await prisma.$transaction(
    items.map(({ id, sortOrder }) => prisma.orderListItem.updateMany({ where: { id, listId }, data: { sortOrder } }))
  );
  res.json({ success: true });
}

// ─── POST /order-lists/:listId/print ─────────────────────────────────────────

export async function printList(req: AuthRequest, res: Response) {
  const { listId } = req.params;
  const { notes } = req.body;
  const list = await prisma.orderList.findUnique({
    where: { id: listId },
    include: { items: { where: { status: 'PENDING' } } },
  });
  if (!list) { res.status(404).json({ success: false, error: 'List not found' }); return; }
  const user = req.user!;
  if (!(await hasStoreAccess(user.id, user.role, list.storeId))) {
    res.status(403).json({ success: false, error: 'No access to this store' }); return;
  }
  if (list.items.length === 0) { res.status(400).json({ success: false, error: 'No pending items to print' }); return; }
  const job = await prisma.printJob.create({
    data: {
      listId, storeId: list.storeId, printedById: req.user!.id,
      notes: notes || null, itemCount: list.items.length,
      items: {
        create: list.items.map(item => ({
          listItemId: item.id,
          snapshot: { name: item.name, quantity: item.quantity, category: item.category, notes: item.notes, priority: item.priority },
        })),
      },
    },
    include: { printedBy: { select: { id: true, name: true } }, items: true },
  });
  res.json({ success: true, data: job });
}

/**
 * The barcode of each item on a list, by its name (2026-11-11, for the printed list with barcodes): the store's PDI item list first (the
 * register's own code, the check digit added back), then Scanned products, then Labels. Each item's name is matched whole, ignoring case
 * and extra spaces. Was done in the app by downloading every scanned product (about 18,000 since the PDI lists) on each print.
 */
export async function listBarcodes(listId: string): Promise<{ storeId: string; map: Record<string, { barcode: string; from: 'PDI' | 'SCANNED' | 'LABEL' }> } | null> {
  const list = await prisma.orderList.findUnique({ where: { id: listId }, select: { storeId: true, items: { where: { status: { not: 'REMOVED' } }, select: { id: true, name: true } } } });
  if (!list) return null;
  const wanted = new Map<string, string[]>();   // name key -> item ids
  for (const it of list.items) { const k = nameKey(it.name); if (k) wanted.set(k, [...(wanted.get(k) ?? []), it.id]); }
  const map: Record<string, { barcode: string; from: 'PDI' | 'SCANNED' | 'LABEL' }> = {};
  const give = (name: string, barcode: string, from: 'PDI' | 'SCANNED' | 'LABEL') => {
    const ids = wanted.get(nameKey(name));
    if (!ids || !barcode) return;
    for (const id of ids) if (!map[id]) map[id] = { barcode, from };
  };
  const names = [...wanted.keys()].slice(0, 500);
  if (!names.length) return { storeId: list.storeId, map };
  const nameOr = (field: string) => ({ OR: names.map((n) => ({ [field]: { equals: n, mode: 'insensitive' as const } })) });
  const pdi = await prisma.pdiItem.findMany({ where: { storeId: list.storeId, ...nameOr('name') }, select: { name: true, code: true }, orderBy: { code: 'asc' } });
  for (const p of pdi) if (/^\d{11}$/.test(p.code)) give(p.name, fullUpc(p.code), 'PDI');
  const scanned = await prisma.scannedProduct.findMany({ where: nameOr('name'), select: { name: true, barcode: true }, orderBy: { scanCount: 'desc' } });
  for (const s of scanned) give(s.name, s.barcode, 'SCANNED');
  const labels = await prisma.label.findMany({ where: { barcode: { not: null }, ...nameOr('productName') }, select: { productName: true, barcode: true } });
  for (const l of labels) give(l.productName, l.barcode!, 'LABEL');
  return { storeId: list.storeId, map };
}

/** GET /order-lists/:listId/barcodes: { [itemId]: { barcode, from } } for the items that have one */
export async function getListBarcodes(req: AuthRequest, res: Response) {
  const found = await listBarcodes(req.params.listId);
  if (!found) { res.status(404).json({ success: false, error: 'List not found' }); return; }
  if (!(await hasStoreAccess(req.user!.id, req.user!.role, found.storeId))) { res.status(403).json({ success: false, error: 'No access to this store' }); return; }
  res.json({ success: true, data: found.map });
}

// ─── GET /order-lists/:listId/print-history ──────────────────────────────────

export async function getPrintHistory(req: AuthRequest, res: Response) {
  const { listId } = req.params;
  const jobs = await prisma.printJob.findMany({
    where: { listId },
    include: { printedBy: { select: { id: true, name: true } }, items: true },
    orderBy: { printedAt: 'desc' },
  });
  res.json({ success: true, data: jobs });
}

// ─── POST /order-lists/store/:storeId/restore-items ──────────────────────────

export async function restoreItems(req: AuthRequest, res: Response) {
  const { storeId } = req.params;
  const { closedListId, itemIds } = req.body as { closedListId: string; itemIds: string[] };
  if (!closedListId || !Array.isArray(itemIds) || itemIds.length === 0) {
    res.status(400).json({ success: false, error: 'closedListId and itemIds[] required' }); return;
  }
  const openList = await prisma.orderList.findFirst({ where: { storeId, status: 'OPEN' } });
  if (!openList) { res.status(400).json({ success: false, error: 'No open list for this store. Open one first.' }); return; }

  const sourceItems = await prisma.orderListItem.findMany({
    where: { id: { in: itemIds }, listId: closedListId, status: { not: 'REMOVED' } },
  });
  if (sourceItems.length === 0) { res.status(404).json({ success: false, error: 'No matching items in closed list' }); return; }

  const max = await prisma.orderListItem.aggregate({ where: { listId: openList.id }, _max: { sortOrder: true } });
  let sortOrder = (max._max.sortOrder ?? 0) + 1;

  const created = await prisma.$transaction(
    sourceItems.map(item =>
      prisma.orderListItem.create({
        data: {
          listId: openList.id, name: item.name, quantity: item.quantity,
          category: item.category, notes: item.notes, priority: item.priority,
          source: OrderItemSource.MANAGER, addedById: req.user!.id, sortOrder: sortOrder++,
        },
      })
    )
  );
  res.json({ success: true, data: { added: created.length, items: created } });
}

// ─── Admin: GET /admin/order-lists ────────────────────────────────────────────

export async function adminGetAllLists(req: AuthRequest, res: Response) {
  const { storeId, status, page: pageStr } = req.query;
  const page = Number(pageStr) || 1;
  const where: Record<string, unknown> = {};
  // The website's Order list page (2026-11-15): HQ sees every store, a store manager only the stores they can use
  const hq = hasMinRole(req.user!.role, Role.SUPER_ADMIN);
  const usable = await usableStoreIds(req.user!.id, req.user!.role);
  if (storeId && typeof storeId === 'string' && !hq && !usable.includes(storeId)) { res.status(403).json({ success: false, error: 'No access to this store' }); return; }
  if (storeId) where.storeId = storeId;
  else if (!hq) where.storeId = { in: usable };
  if (status === 'OPEN' || status === 'CLOSED') where.status = status;

  const [lists, total] = await Promise.all([
    prisma.orderList.findMany({
      where,
      include: {
        store:    { select: { id: true, name: true } },
        openedBy: { select: { id: true, name: true } },
        closedBy: { select: { id: true, name: true } },
        items:    { where: { status: { not: 'REMOVED' } }, select: { status: true } },
        _count:   { select: { items: { where: { status: { not: 'REMOVED' } } } } },
      },
      orderBy: [{ status: 'asc' }, { openedAt: 'desc' }],
      skip: (page - 1) * 20, take: 20,
    }),
    prisma.orderList.count({ where }),
  ]);
  const stores = await prisma.store.findMany({ where: { id: { in: usable } }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  res.json({ success: true, data: { lists, total, page, pages: Math.ceil(total / 20), stores } });
}
