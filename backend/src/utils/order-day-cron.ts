// Order day message to HQ (2026-12-20): on the morning a store's order list is due, one push to HQ: "Order day today: Lucky Stop #9 (14
// items)", and stores whose order day passed without the list being marked ordered. Like the morning summary it checks every hour and once
// after start-up, and sends at most once per store day (the Activity Log entry is the record): the free server sleeps, so it goes out the
// first time it is awake after 8 am. The admin's Order list page always shows the same thing.

import cron from 'node-cron';
import { Role } from '@prisma/client';
import prisma from '../config/prisma';
import { audit } from './audit';
import { sendPushToUsers } from './push';
import { storeDayStart, storeHour } from './storeTime';
import { dueLists, dueText } from './orderDays';
import { orderListUrlManager } from './notificationRoutes';

export type OrderDayResult = 'not-yet' | 'already' | 'nothing-due' | 'sent';

export async function runOrderDayReminder(now: Date = new Date()): Promise<OrderDayResult> {
  if (storeHour(now) < 8) return 'not-yet';
  const done = await prisma.auditLog.findFirst({ where: { action: 'ORDER_DAY_REMINDER', createdAt: { gte: storeDayStart(now) } }, select: { id: true } });
  if (done) return 'already';
  const due = await dueLists(now);
  if (!due.dueToday.length && !due.missed.length) return 'nothing-due';
  const body = dueText(due);
  const hq = await prisma.user.findMany({ where: { role: { in: [Role.SUPER_ADMIN, Role.DEV_ADMIN] }, isActive: true }, select: { id: true } });
  await sendPushToUsers(hq.map((u) => u.id), due.dueToday.length ? '🛒 Order day' : '🛒 Order not placed yet', body, 'ORDER_DAY', orderListUrlManager());
  audit({
    actorId: 'system', actorName: 'Order day message (automatic)', actorRole: 'DEV_ADMIN',
    action: 'ORDER_DAY_REMINDER', entity: 'notification', entityId: null,
    details: { summary: body, dueToday: due.dueToday.length, missed: due.missed.length, sentTo: hq.length },
  });
  return 'sent';
}

export function startOrderDayCron() {
  cron.schedule('35 * * * *', () => {
    runOrderDayReminder().catch((e) => console.error('[order-day] run failed:', e?.message ?? e));
  }, { timezone: 'UTC' });
  setTimeout(() => {
    runOrderDayReminder().catch((e) => console.error('[order-day] start-up run failed:', e?.message ?? e));
  }, 180_000);
  console.log('[order-day] Order day message scheduled (checks every hour at :35 UTC, once a day after 8 am Central; also once after start-up)');
}
