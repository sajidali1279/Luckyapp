// Order days (2026-12-20): HQ sets the weekdays it orders for each store; each open order list carries the store day it is due
// ('YYYY-MM-DD', Central). Staff asks go straight onto the open list, a repeat of an item already there joins it.

import { Prisma } from '@prisma/client';
import prisma from '../config/prisma';
import { addStoreDays, storeDateKey } from './storeTime';

/** Lower case, single spaces: how two item names are matched */
export const nameKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Day of the week (0 = Sunday) of a 'YYYY-MM-DD' date */
export function weekdayOf(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Weekdays kept once each, 0 to 6, in order */
export function cleanDays(days: unknown): number[] {
  if (!Array.isArray(days)) return [];
  return [...new Set(days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b);
}

/** The first order day on `from` or later (`after`: later only). Null when the store has no order days. */
export function nextOrderDate(days: number[], from: string, after = false): string | null {
  const set = new Set(cleanDays(days));
  if (!set.size) return null;
  for (let i = after ? 1 : 0; i < (after ? 8 : 7); i++) {
    const k = addStoreDays(from, i);
    if (set.has(weekdayOf(k))) return k;
  }
  return null;
}

/** The due date of the list that follows one just ordered: the next order day after today, or after the old list's date when it was ordered early */
export function followingDueDate(days: number[], today: string, lastDue: string | null): string | null {
  return nextOrderDate(days, lastDue && lastDue > today ? lastDue : today, true);
}

type Tx = Prisma.TransactionClient;

/**
 * The store's open list, opened now when it has none (due on its next order day). Call inside a transaction that has locked the store row
 * (`SELECT ... FOR UPDATE`), so two people never open two lists for one store.
 */
export async function openListIn(tx: Tx, storeId: string, openedById: string, name: string, now: Date = new Date()): Promise<{ id: string; created: boolean }> {
  const open = await tx.orderList.findFirst({ where: { storeId, status: 'OPEN' }, select: { id: true }, orderBy: { openedAt: 'asc' } });
  if (open) return { id: open.id, created: false };
  const store = await tx.store.findUnique({ where: { id: storeId }, select: { orderDays: true } });
  const list = await tx.orderList.create({
    data: { storeId, name, openedById, dueDate: nextOrderDate(store?.orderDays ?? [], storeDateKey(now)) },
    select: { id: true },
  });
  return { id: list.id, created: true };
}

export interface AskLine { id: string; name: string; quantity?: string | null; category?: string | null; notes?: string | null }

/**
 * Where each asked line goes: onto an item already waiting on the list with the same name, or onto a new item (one per name, so two lines
 * for the same thing in one request share it). Pure, so it is tested on its own.
 */
export function planAsks(lines: AskLine[], waiting: { id: string; name: string }[], newId: () => string): { create: { id: string; line: AskLine }[]; itemFor: Map<string, string> } {
  const byName = new Map<string, string>();
  for (const w of waiting) if (!byName.has(nameKey(w.name))) byName.set(nameKey(w.name), w.id);
  const create: { id: string; line: AskLine }[] = [];
  const itemFor = new Map<string, string>();
  for (const l of lines) {
    const k = nameKey(l.name);
    let id = byName.get(k);
    if (!id) { id = newId(); byName.set(k, id); create.push({ id, line: l }); }
    itemFor.set(l.id, id);
  }
  return { create, itemFor };
}

export interface DueList { listId: string; storeId: string; storeName: string; dueDate: string; toOrder: number }

/** Open lists due today or earlier (not ordered yet), with how many items are to order */
export async function dueLists(now: Date = new Date()): Promise<{ today: string; dueToday: DueList[]; missed: DueList[] }> {
  const today = storeDateKey(now);
  const rows = await prisma.orderList.findMany({
    where: { status: 'OPEN', dueDate: { not: null, lte: today } },
    select: { id: true, storeId: true, dueDate: true, store: { select: { name: true } }, _count: { select: { items: { where: { status: 'PENDING' } } } } },
    orderBy: [{ dueDate: 'asc' }],
  });
  const all = rows.map((r) => ({ listId: r.id, storeId: r.storeId, storeName: r.store.name, dueDate: r.dueDate!, toOrder: r._count.items }));
  const byName = (a: DueList, b: DueList) => a.storeName.localeCompare(b.storeName, 'en', { numeric: true });
  return { today, dueToday: all.filter((l) => l.dueDate === today).sort(byName), missed: all.filter((l) => l.dueDate < today) };
}

const SHORT_DATE = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
};

/** "Order day today: Lucky Stop #9 (14 items). Not ordered yet: Lucky Stop #12, due Tue, Dec 22 (3 items)." Empty when nothing is due. */
export function dueText(d: { dueToday: DueList[]; missed: DueList[] }): string {
  const n = (c: number) => `${c} item${c === 1 ? '' : 's'}`;
  const parts: string[] = [];
  if (d.dueToday.length) parts.push(`Order day today: ${d.dueToday.map((l) => `${l.storeName} (${n(l.toOrder)})`).join(', ')}.`);
  if (d.missed.length) parts.push(`Not ordered yet: ${d.missed.map((l) => `${l.storeName}, due ${SHORT_DATE(l.dueDate)} (${n(l.toOrder)})`).join('; ')}.`);
  return parts.join(' ');
}
