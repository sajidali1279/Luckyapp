import { Response } from 'express';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import prisma from '../config/prisma';
import { latestCheckIns } from '../utils/staffCheckIn';
import { canUseStore } from '../utils/storeAccess';
import { storeDateKey } from '../utils/storeTime';
import { AuthRequest } from '../types';
import { OrderItemPriority, OrderItemSource, RejectionReason, EmployeeRequestType, Role } from '@prisma/client';
import { generateListName } from './orderList.controller';
import { sendPushToUser, sendPushToStoreManagers } from '../utils/push';
import { stockRequestUrlEmployee } from '../utils/notificationRoutes';
import { pdiNameSuggestions, type NameSuggestion } from '../utils/pdiNames';
import { hasMinRole } from '../middleware/auth';
import { openListIn, planAsks } from '../utils/orderDays';
import { orderListUrlManager } from '../utils/notificationRoutes';
import { TX_LIMITS } from '../utils/txLimits';

// ─── GET /employee-requests/suggestions ──────────────────────────────────────
//
//  Returns item-name suggestions with their most common category, drawn from
//  real order-list history (what was actually ordered).  Employees can't call
//  the manager-only /order-lists/suggestions endpoint, so this is their path.
//
export async function getEmployeeSuggestions(req: AuthRequest, res: Response) {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) { res.json({ success: true, data: [] }); return; }

  // Pull name + category pairs from real order history, rank by frequency.
  // GROUP BY name + category so "Milk → Dairy" and "Milk → Produce" are
  // separate rows; the front-end picks the top match per name.
  const results = await prisma.$queryRaw<{ name: string; category: string | null; count: bigint }[]>`
    SELECT name, category, COUNT(*) AS count
    FROM order_list_items
    WHERE name ILIKE ${'%' + q + '%'}
      AND status != 'REMOVED'
    GROUP BY name, category
    ORDER BY count DESC
    LIMIT 10
  `;

  // Deduplicate by name, keep the highest-count category for each name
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

// ─── POST /employee-requests ──────────────────────────────────────────────────

const submitSchema = z.object({
  storeId:     z.string().min(1).max(64).optional(),   // the store the request is for (2026-11-11); an older app sends none
  note:        z.string().max(300).optional(),
  requestType: z.enum(['LOW_STOCK', 'CUSTOMER_REQUEST']).default('LOW_STOCK'),
  lines: z.array(z.object({
    name:     z.string().min(1).max(120),
    quantity: z.string().max(60).optional(),
    category: z.string().max(80).optional(),
    notes:    z.string().max(300).optional(),
  // No real cap on how many items one request has (owner 2026-11-26: 30 was too few). 1000 only stops a broken or hostile app from
  // sending a request no store could have; a person never gets near it.
  })).min(1).max(1000, 'A request can have at most 1000 items.'),
});

/**
 * Which store a stock request is for (2026-11-11). It took the person's first assigned store, so everyone assigned to several stores had
 * every request filed under that one (3 requests sent from Lucky Stop #9 went to the Truck Stop). Now: the store the app sends, when it is
 * one of theirs; an older app sends none, so the store they checked in at today; one store, that one; else the first, as before.
 */
export async function requestStoreFor(userId: string, sent: string | undefined, now: Date = new Date()): Promise<{ storeId: string } | { error: string; status: number }> {
  const roles = await prisma.userStoreRole.findMany({ where: { userId }, select: { storeId: true }, orderBy: { storeId: 'asc' } });
  const mine = roles.map((r) => r.storeId);
  if (sent) {
    if (mine.includes(sent)) return { storeId: sent };
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { allStoresAccess: true } });
    if (u?.allStoresAccess && (await prisma.store.count({ where: { id: sent } }))) return { storeId: sent };
    return { error: 'You can only send requests for a store you work at.', status: 403 };
  }
  if (mine.length === 0) return { error: 'Not assigned to a store', status: 403 };
  if (mine.length === 1) return { storeId: mine[0] };
  const checkedIn = (await latestCheckIns([userId], storeDateKey(now))).get(userId)?.storeId;
  if (checkedIn && mine.includes(checkedIn)) return { storeId: checkedIn };
  const first = await prisma.userStoreRole.findFirst({ where: { userId } });
  return { storeId: first!.storeId };
}

/**
 * A staff request goes straight onto the store's open order list (2026-12-20, the owner: no more accepting each request; HQ orders on the
 * store's order days). An item already waiting on the list with the same name gets this ask added to it ("asked 2 times") instead of a
 * second line. The request is saved as it always was, its lines accepted, so the app's "My requests" shows each item on the list.
 */
export async function submitRequest(req: AuthRequest, res: Response) {
  const user = req.user!;
  const parsed = submitSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ success: false, error: parsed.error.errors[0].message }); return; }
  const where = await requestStoreFor(user.id, parsed.data.storeId);
  if ('error' in where) { res.status(where.status).json({ success: false, error: where.error }); return; }
  const storeId = where.storeId;
  const now = new Date();
  const asks = parsed.data.lines.map((l) => ({ id: randomUUID(), name: l.name.trim(), quantity: l.quantity?.trim() || null, category: l.category?.trim() || null, notes: l.notes?.trim() || null }));
  const listName = await generateListName(storeId);

  const { request, listId, added } = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "stores" WHERE id = ${storeId} FOR UPDATE`;
    const list = await openListIn(tx, storeId, user.id, listName, now);
    const waiting = await tx.orderListItem.findMany({ where: { listId: list.id, status: 'PENDING' }, select: { id: true, name: true }, orderBy: { createdAt: 'asc' } });
    const plan = planAsks(asks, waiting, randomUUID);
    if (plan.create.length) {
      const max = await tx.orderListItem.aggregate({ where: { listId: list.id }, _max: { sortOrder: true } });
      const base = max._max.sortOrder ?? 0;
      await tx.orderListItem.createMany({
        data: plan.create.map((c, i) => ({
          id: c.id, listId: list.id, name: c.line.name, quantity: c.line.quantity, category: c.line.category, notes: c.line.notes,
          priority: OrderItemPriority.NORMAL, source: OrderItemSource.EMPLOYEE_REQUEST, addedById: user.id, sortOrder: base + i + 1,
        })),
      });
    }
    const request = await tx.employeeItemRequest.create({
      data: {
        storeId, submittedById: user.id, note: parsed.data.note,
        requestType: parsed.data.requestType as EmployeeRequestType,
        status: 'REVIEWED', reviewedAt: now,
        lines: { createMany: { data: asks.map((l) => ({ ...l, status: 'ACCEPTED' as const, reviewedAt: now, orderItemId: plan.itemFor.get(l.id)! })) } },
      },
      include: { submittedBy: { select: { id: true, name: true } }, lines: true, store: { select: { name: true, orderDays: true } } },
    });
    return { request, listId: list.id, added: plan.create.length };
  }, TX_LIMITS);

  // A store with order days: HQ hears on the order day, not on every request. Without them: its managers hear now, as before.
  if (request.store.orderDays.length === 0) {
    const n = asks.length;
    sendPushToStoreManagers(storeId, '📦 Added to the order list', `${user.name || 'A staff member'} asked for ${n} item${n !== 1 ? 's' : ''} at ${request.store.name}. ${n !== 1 ? 'They are' : 'It is'} on the order list.`, 'STOCK_REQUEST', orderListUrlManager());
  }

  const { orderDays: _days, ...store } = request.store;
  res.status(201).json({ success: true, data: { ...request, store, listId, added, joined: asks.length - added } });
}

// ─── GET /employee-requests/store/:storeId ────────────────────────────────────

export async function getStoreRequests(req: AuthRequest, res: Response) {
  const { storeId } = req.params;
  const { status } = req.query;
  const where: Record<string, unknown> = { storeId };
  if (status === 'PENDING' || status === 'REVIEWED') where.status = status;
  const requests = await prisma.employeeItemRequest.findMany({
    where,
    include: {
      submittedBy: { select: { id: true, name: true, role: true } },
      reviewedBy:  { select: { id: true, name: true } },
      lines: true,
      store: { select: { id: true, name: true } },
    },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
  });
  res.json({ success: true, data: requests });
}

// ─── GET /employee-requests/admin/all ────────────────────────────────────────
// Admin view: all requests across all stores, filterable by status and store

export async function adminGetAllRequests(req: AuthRequest, res: Response) {
  const { status, storeId } = req.query as { status?: string; storeId?: string };
  const where: Record<string, unknown> = {};
  if (status === 'PENDING' || status === 'REVIEWED') where.status = status;
  if (storeId) where.storeId = storeId;
  const requests = await prisma.employeeItemRequest.findMany({
    where,
    include: {
      submittedBy: { select: { id: true, name: true, role: true } },
      reviewedBy:  { select: { id: true, name: true } },
      lines: true,
      store: { select: { id: true, name: true } },
    },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    take: 200,
  });
  res.json({ success: true, data: requests });
}

// ─── GET /employee-requests/mine ─────────────────────────────────────────────

export async function getMyRequests(req: AuthRequest, res: Response) {
  const item = { select: { status: true, orderedAt: true, receivedAt: true } };
  const requests = await prisma.employeeItemRequest.findMany({
    where: { submittedById: req.user!.id },
    include: {
      lines: { include: { listItem: item, orderItem: item } },
      reviewedBy: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'desc' }, take: 30,
  });
  // The app reads each line's `listItem`: since 2026-12-20 a line points at its item through orderItem (several asks can share one item)
  res.json({ success: true, data: requests.map((r) => ({ ...r, lines: r.lines.map(({ orderItem, ...l }) => ({ ...l, listItem: orderItem ?? l.listItem })) })) });
}

// ─── GET /employee-requests/store/:storeId/rejected ──────────────────────────

export async function getRejectedLines(req: AuthRequest, res: Response) {
  const { storeId } = req.params;
  const lines = await prisma.employeeRequestLine.findMany({
    where: { status: 'REJECTED', request: { storeId } },
    include: { request: { select: { id: true, createdAt: true, submittedBy: { select: { id: true, name: true } } } } },
    orderBy: { reviewedAt: 'desc' }, take: 100,
  });
  res.json({ success: true, data: lines });
}

// ─── GET /employee-requests/pending-count ────────────────────────────────────

export async function getItemRequestsPendingCount(req: AuthRequest, res: Response) {
  const user = req.user!;
  const isAdmin = user.role === Role.DEV_ADMIN || user.role === Role.SUPER_ADMIN;

  // Admins see the global count across all stores, no UserStoreRole lookup needed
  if (isAdmin) {
    const count = await prisma.employeeItemRequest.count({ where: { status: 'PENDING' } });
    res.json({ success: true, data: { count } });
    return;
  }

  const storeRoles = await prisma.userStoreRole.findMany({
    where: { userId: user.id },
    select: { storeId: true },
  });
  const storeIds = storeRoles.map(r => r.storeId);
  if (storeIds.length === 0) { res.json({ success: true, data: { count: 0 } }); return; }
  const count = await prisma.employeeItemRequest.count({
    where: { storeId: { in: storeIds }, status: 'PENDING' },
  });
  res.json({ success: true, data: { count } });
}

// Same as getItemRequestsPendingCount, but broken out per store so a
// multi-store viewer's store list can show which store(s) actually have a
// pending request, instead of one combined number with no indication of where.
export async function getItemRequestsPendingCountByStore(req: AuthRequest, res: Response) {
  const user = req.user!;
  const isAdmin = user.role === Role.DEV_ADMIN || user.role === Role.SUPER_ADMIN;

  let storeIds: string[];
  if (isAdmin) {
    const stores = await prisma.store.findMany({ where: { isActive: true }, select: { id: true } });
    storeIds = stores.map((s) => s.id);
  } else {
    const storeRoles = await prisma.userStoreRole.findMany({
      where: { userId: user.id },
      select: { storeId: true },
    });
    storeIds = storeRoles.map(r => r.storeId);
  }
  if (storeIds.length === 0) { res.json({ success: true, data: {} }); return; }

  const grouped = await prisma.employeeItemRequest.groupBy({
    by: ['storeId'],
    where: { storeId: { in: storeIds }, status: 'PENDING' },
    _count: { _all: true },
  });

  res.json({ success: true, data: Object.fromEntries(grouped.map((g) => [g.storeId, g._count._all])) });
}

// ─── PATCH /employee-requests/:requestId/review ───────────────────────────────

const reviewLineSchema = z.object({
  id:              z.string().uuid(),
  action:          z.enum(['ACCEPT', 'REJECT']),
  rejectionReason: z.nativeEnum(RejectionReason).optional(),
  rejectionNote:   z.string().max(300).optional(),
});

const reviewSchema = z.object({
  listId: z.string().uuid().optional(),
  lines:  z.array(reviewLineSchema).min(1),
});

export async function reviewRequest(req: AuthRequest, res: Response) {
  const { requestId } = req.params;
  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ success: false, error: parsed.error.errors[0].message }); return; }

  const request = await prisma.employeeItemRequest.findUnique({ where: { id: requestId }, include: { lines: true } });
  if (!request) { res.status(404).json({ success: false, error: 'Request not found' }); return; }

  const user = req.user!;
  // Only a manager of that store (or HQ, or a manager over all stores) reviews it (2026-11-11: any manager could, for any store)
  if (!(await canUseStore(user.id, user.role, request.storeId))) { res.status(403).json({ success: false, error: 'That request is for a store you do not manage.' }); return; }

  // Resolve the target list, use provided listId, or auto-find/create the store's OPEN list
  let targetListId = parsed.data.listId;
  if (!targetListId) {
    const name = await generateListName(request.storeId);
    targetListId = (await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "stores" WHERE id = ${request.storeId} FOR UPDATE`;
      return openListIn(tx, request.storeId, user.id, name);
    }, TX_LIMITS)).id;
  } else {
    // Validate the explicitly provided listId
    const targetList = await prisma.orderList.findUnique({ where: { id: targetListId } });
    if (!targetList) { res.status(404).json({ success: false, error: 'Target list not found' }); return; }
    if (targetList.status !== 'OPEN') { res.status(400).json({ success: false, error: 'Target list is closed' }); return; }
    if (targetList.storeId !== request.storeId) { res.status(400).json({ success: false, error: 'List belongs to a different store' }); return; }
  }

  const now  = new Date();
  const max  = await prisma.orderListItem.aggregate({ where: { listId: targetListId }, _max: { sortOrder: true } });
  let sortOrder = (max._max.sortOrder ?? 0) + 1;

  // One batch, not a step-by-step transaction (2026-11-14): with a 22-item request the steps took longer than the database's 5-second
  // limit for an open transaction and every attempt failed (error 500). The batch runs all of it at once, all or nothing.
  const ops: any[] = [];
  const plan: { lineId: string; action: 'ACCEPTED' | 'REJECTED'; at: number | null }[] = [];
  for (const line of parsed.data.lines) {
    const src = request.lines.find(l => l.id === line.id);
    if (!src || src.status !== 'PENDING' || plan.some((p) => p.lineId === src.id)) continue;
    if (line.action === 'ACCEPT') {
      plan.push({ lineId: src.id, action: 'ACCEPTED', at: ops.length });
      ops.push(prisma.orderListItem.create({
        data: {
          listId: targetListId, name: src.name, quantity: src.quantity,
          category: src.category, notes: src.notes, priority: OrderItemPriority.NORMAL,
          source: OrderItemSource.EMPLOYEE_REQUEST, requestLineId: src.id,
          addedById: user.id, sortOrder: sortOrder++,
        },
        select: { id: true },
      }));
      ops.push(prisma.employeeRequestLine.updateMany({ where: { id: src.id, status: 'PENDING' }, data: { status: 'ACCEPTED', reviewedAt: now } }));
    } else {
      plan.push({ lineId: src.id, action: 'REJECTED', at: null });
      ops.push(prisma.employeeRequestLine.updateMany({
        where: { id: src.id, status: 'PENDING' },
        data: { status: 'REJECTED', rejectionReason: line.rejectionReason ?? 'OTHER', rejectionNote: line.rejectionNote ?? null, reviewedAt: now },
      }));
    }
  }
  ops.push(prisma.employeeItemRequest.update({ where: { id: requestId }, data: { status: 'REVIEWED', reviewedById: user.id, reviewedAt: now } }));
  let done: any[];
  try {
    done = await prisma.$transaction(ops);
  } catch (e: any) {
    // two people reviewing at once: an item can go on a list only once (requestLineId is unique)
    if (e?.code === 'P2002') { res.status(409).json({ success: false, error: 'Someone else just reviewed this request. Reload to see it.' }); return; }
    throw e;
  }
  const updates = plan.map((p) => ({ lineId: p.lineId, action: p.action, ...(p.at !== null ? { listItemId: done[p.at].id as string } : {}) }));

  const acceptedCount = updates.filter(r => r.action === 'ACCEPTED').length;
  const total = updates.length;
  const notifTitle = acceptedCount === total ? '✅ Stock Request Approved!'
    : acceptedCount === 0 ? '❌ Stock Request Declined'
    : '📦 Stock Request Reviewed';
  const notifBody = acceptedCount === total
    ? `All ${total} item${total !== 1 ? 's' : ''} accepted and added to the order list!`
    : `${acceptedCount} of ${total} item${total !== 1 ? 's' : ''} accepted for ordering.`;
  sendPushToUser(request.submittedById, notifTitle, notifBody, 'STOCK_REQUEST', stockRequestUrlEmployee(requestId));

  res.json({ success: true, data: { requestId, results: updates, listId: targetListId } });
}
