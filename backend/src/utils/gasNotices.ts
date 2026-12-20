// Who hears that a store's gas price changed, and how often (2026-12-20, the owner: prices may change as often as needed, but a customer is told
// at most twice a day). HQ sets the number (Settings > Staff > Gas prices).
//
// One message per round, not per store: HQ saves the stores one after another, so a change within half an hour of someone's last gas message goes
// into that message. Once the day's messages are used up, the last one keeps showing the right prices without telling them again.
// - Customers: the app's inbox only, no phone push. The stores they bought at lately (utils/audience.ts).
// - Employees of one or two stores: a push for every change, always. They have to change the pump display.
// - Employees of three or more stores: the same daily limit, with one push per round (two accounts were getting 12 in a day).
// Gas price alerts a customer set for themselves are separate (utils/engagement-cron.ts).
import prisma from '../config/prisma';
import { Role } from '@prisma/client';
import { rule } from './appSettings';
import { customerRecencyMonths, resolveAudience } from './audience';
import { gasPriceUrlCustomer, gasPriceUrlEmployee } from './notificationRoutes';
import { saveNotificationMany, sendPushToStoreEmployees } from './push';
import { sendExpoBatch } from './pushSend';
import { storeDayStart } from './storeTime';

const TYPE = 'GAS_PRICE_UPDATE';
export const SAME_ROUND_MS = 30 * 60_000;
export const MANY_STORES = 3;
/** The push to someone with many stores waits for the rest of the round, so it can say how many stores changed */
const buzzDelayMs = () => Number(process.env.GAS_BUZZ_DELAY_MS ?? 2 * 60_000);

interface ChangedStore { id: string; name: string; gasPricePerGallon: number | null; dieselPricePerGallon: number | null; gasPriceUpdatedAt: Date | null; dieselPriceUpdatedAt: Date | null }
interface Note { title: string; body: string }
/** The words for one person. `since`: when the message being updated was sent, null for a new one. */
type NoteFor = (since: Date | null) => Note;

const listed = (names: string[], es: boolean) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${es ? 'y' : 'and'} ${names[names.length - 1]}`);
const shortName = (name: string) => name.replace(/^Lucky Stop (?=#)/, '');
const pricesOf = (s: ChangedStore, es: boolean) => [
  s.gasPricePerGallon ? `${es ? 'Gasolina' : 'Gas'} $${s.gasPricePerGallon.toFixed(2)}/gal` : '',
  s.dieselPricePerGallon ? `${es ? 'Diésel' : 'Diesel'} $${s.dieselPricePerGallon.toFixed(2)}/gal` : '',
].filter(Boolean).join(' · ');

export function customerNote(stores: ChangedStore[], es = false): Note {
  return {
    title: es ? '⛽ Cambiaron los precios de gasolina' : '⛽ Gas prices have changed',
    body: stores.length <= 2
      ? stores.map((s) => `${s.name}: ${pricesOf(s, es)}`).join('\n')
      : es ? `En ${listed(stores.map((s) => s.name), true)}. Mira los precios de hoy en Inicio.` : `At ${listed(stores.map((s) => s.name), false)}. See today's prices on Home.`,
  };
}
export function staffNote(stores: ChangedStore[]): Note {
  if (stores.length === 1) return { title: `⛽ Gas prices updated: ${stores[0].name}`, body: `${pricesOf(stores[0], false)}. Update the pump display now.` };
  return { title: `⛽ Gas prices changed at ${stores.length} stores`, body: `${listed(stores.map((s) => shortName(s.name)), false)}. Update the pump displays.` };
}

/** Gives each person their message for today: a new one while the day has any left, otherwise their last one with the new words. Returns who got a new one. */
async function post(people: { id: string; note: NoteFor }[], perDay: number, url: string, opts: { reopen: boolean }, now: Date): Promise<string[]> {
  if (people.length === 0 || perDay < 1) return [];
  const ids = people.map((p) => p.id);
  const today = storeDayStart(now);
  const rows = await prisma.userNotification.findMany({
    where: { userId: { in: ids }, type: TYPE, createdAt: { gte: today } },
    select: { id: true, userId: true, title: true, body: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  });
  const mine = new Map<string, typeof rows>();
  for (const r of rows) mine.set(r.userId, [...(mine.get(r.userId) ?? []), r]);

  const fresh: string[] = [];
  const creates = new Map<string, { note: Note; ids: string[] }>();
  const updates = new Map<string, { note: Note; ids: string[] }>();
  const add = (map: typeof creates, note: Note, id: string) => {
    const key = `${note.title}\n${note.body}`;
    const g = map.get(key) ?? { note, ids: [] };
    g.ids.push(id);
    map.set(key, g);
  };
  for (const p of people) {
    const had = mine.get(p.id) ?? [];
    const last = had[0];
    if (last && (had.length >= perDay || now.getTime() - last.createdAt.getTime() < SAME_ROUND_MS)) {
      const note = p.note(last.createdAt);
      if (opts.reopen || last.title !== note.title || last.body !== note.body) add(updates, note, last.id);
    } else {
      fresh.push(p.id);
      add(creates, p.note(null), p.id);
    }
  }

  for (const u of updates.values()) {
    await prisma.userNotification.updateMany({ where: { id: { in: u.ids } }, data: { ...u.note, ...(opts.reopen ? { isRead: false } : {}) } });
  }
  if (fresh.length > 0) {
    // An old price nobody opened is of no use to them: earlier days go, this morning's counts as read (it is still one of today's messages)
    await prisma.userNotification.deleteMany({ where: { userId: { in: fresh }, type: TYPE, isRead: false, createdAt: { lt: today } } });
    await prisma.userNotification.updateMany({ where: { userId: { in: fresh }, type: TYPE, isRead: false }, data: { isRead: true } });
    for (const c of creates.values()) await saveNotificationMany(c.ids, c.note.title, c.note.body, TYPE, url);
  }
  return fresh;
}

async function changedToday(now: Date): Promise<ChangedStore[]> {
  const today = storeDayStart(now);
  const stores = await prisma.store.findMany({
    where: { OR: [{ gasPriceUpdatedAt: { gte: today } }, { dieselPriceUpdatedAt: { gte: today } }] },
    select: { id: true, name: true, gasPricePerGallon: true, dieselPricePerGallon: true, gasPriceUpdatedAt: true, dieselPriceUpdatedAt: true },
  });
  return stores.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}

async function tellCustomers(storeId: string, now: Date): Promise<void> {
  const perDay = rule('gasNoticesPerDay');
  if (perDay < 1) return;
  const members = await resolveAudience('STORE_CUSTOMERS', storeId, now);
  if (members.length === 0) return;
  const stores = await changedToday(now);
  const since = new Date(now);
  since.setMonth(since.getMonth() - customerRecencyMonths());
  const bought = await prisma.pointsTransaction.findMany({
    where: { customerId: { in: members.map((m) => m.id) }, storeId: { in: stores.map((s) => s.id) }, status: 'APPROVED', createdAt: { gte: since } },
    select: { customerId: true, storeId: true },
    distinct: ['customerId', 'storeId'],
  });
  const storesOf = new Map<string, Set<string>>();
  for (const b of bought) storesOf.set(b.customerId, (storesOf.get(b.customerId) ?? new Set<string>()).add(b.storeId));
  const people = members
    .map((m) => ({ id: m.id, stores: stores.filter((s) => storesOf.get(m.id)?.has(s.id)), es: m.language === 'es' }))
    .filter((p) => p.stores.length > 0)
    .map((p) => ({ id: p.id, note: () => customerNote(p.stores, p.es) }));
  await post(people, perDay, gasPriceUrlCustomer(), { reopen: false }, now);
}

interface StaffMember { id: string; tokens: string[]; storeIds: string[] }

const buzzing = new Set<string>();
/** One push for the round, with what the message says by then */
function buzzSoon(person: StaffMember): void {
  if (person.tokens.length === 0 || buzzing.has(person.id)) return;
  buzzing.add(person.id);
  setTimeout(async () => {
    buzzing.delete(person.id);
    try {
      const last = await prisma.userNotification.findFirst({ where: { userId: person.id, type: TYPE }, orderBy: { createdAt: 'desc' }, select: { title: true, body: true } });
      if (last) await sendExpoBatch(person.tokens, { title: last.title, body: last.body, actionUrl: gasPriceUrlEmployee() });
    } catch (e: any) { console.error('[gas-notices] push failed:', e?.message ?? e); }
  }, buzzDelayMs());
}

// A message goes out a moment after the price it is about was saved
const SAVE_TO_MESSAGE_MS = 5 * 60_000;
const changedAt = (s: ChangedStore) => Math.max(s.gasPriceUpdatedAt?.getTime() ?? 0, s.dieselPriceUpdatedAt?.getTime() ?? 0);

async function tellManyStoreStaff(staff: StaffMember[], storeId: string, now: Date): Promise<void> {
  if (staff.length === 0) return;
  const stores = await changedToday(now);
  // Only the pumps to change now: a new message is about this store, an updated one about every store changed since it was sent
  const noteFor = (p: StaffMember): NoteFor => (since) => staffNote(stores.filter((s) => p.storeIds.includes(s.id) && (s.id === storeId || (since != null && changedAt(s) >= since.getTime() - SAVE_TO_MESSAGE_MS))));
  // reopen: after the day's last push a pump still has to be changed, so the message shows as unread again
  const fresh = await post(staff.map((p) => ({ id: p.id, note: noteFor(p) })), Math.max(1, rule('gasNoticesPerDay')), gasPriceUrlEmployee(), { reopen: true }, now);
  for (const p of staff) if (fresh.includes(p.id)) buzzSoon(p);
}

// One change at a time: two stores saved at the same moment would both find "no message yet today" and use up the day's two
let queue: Promise<unknown> = Promise.resolve();
function inTurn(job: () => Promise<void>): Promise<void> {
  const run = queue.then(job);
  queue = run.catch(() => {});
  return run;
}

/** Called after a price really changed. `what` is the part that changed, as the pump display needs it; the person who changed it is not told. */
export async function tellGasPriceChanged(store: { id: string; name: string }, what: string, actorId: string, now: Date = new Date()): Promise<void> {
  const roles = await prisma.userStoreRole.findMany({
    where: { storeId: store.id, role: Role.EMPLOYEE, user: { isActive: true } },
    select: { user: { select: { id: true, pushTokens: { select: { token: true } }, storeRoles: { select: { storeId: true } } } } },
  });
  const many: StaffMember[] = roles
    .filter((r) => r.user.storeRoles.length >= MANY_STORES)
    .map((r) => ({ id: r.user.id, tokens: r.user.pushTokens.map((t) => t.token), storeIds: r.user.storeRoles.map((s) => s.storeId) }));
  await Promise.all([
    sendPushToStoreEmployees(store.id, `⛽ Gas prices updated: ${store.name}`, `${what}. Update the pump display now.`, TYPE, gasPriceUrlEmployee(), [actorId, ...many.map((m) => m.id)]),
    inTurn(() => tellManyStoreStaff(many.filter((m) => m.id !== actorId), store.id, now)),
    inTurn(() => tellCustomers(store.id, now)),
  ]);
}
