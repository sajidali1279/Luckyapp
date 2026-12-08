// Receipts for HQ to check (2026-12-08, the owner: "not to annoy a customer"). A customer's scan the reader could not finish (a blurry
// photo, no date, the store not found, the numbers odd) or prepaid gas after the free ones waits here instead of being refused
// (receiptScan.controller.ts sendToHq). HQ reads the photo, puts in the store, the date, the TRAN# and the lines, and gives the points; or
// says why not. The customer is told either way, in their language.
import { Response } from 'express';
import { z } from 'zod';
import { ProductCategory, Role, TransactionStatus } from '@prisma/client';
import prisma from '../config/prisma';
import { AuthRequest } from '../types';
import { refuse } from '../utils/refusal';
import { audit } from '../utils/audit';
import { sendPushToUser } from '../utils/push';
import { computeSaleCashback } from '../utils/saleCashback';
import { gallonsFit } from '../utils/storeRules';
import { noteBudgetUse } from '../utils/offerBudget';
import { storeDateKey, storeDaysBetween, startOfStoreDate, storeTimeText } from '../utils/storeTime';
import { rule } from '../utils/appSettings';
import { approveAndCredit } from '../utils/saleDecision';
import { pushChallengeAwards } from '../utils/challenges';
import { pushReferralAwards } from '../utils/referrals';
import { updateCustomerTierIfNeeded } from '../utils/tier';
import { HQ_CHECK, HQ_ENTERED, factsOf, receiptIdentity, receiptMoment, sameReceipt, saleLines, type ReceiptRead, type SaleLine } from '../utils/receiptScan';
import { usedAtRegister, otherCustomersRegisterSale } from './receiptScan.controller';

const money = (n: number) => `$${n.toFixed(2)}`;
const flagsOf = (s: string | null | undefined): string[] => { try { const f = JSON.parse(s ?? '[]'); return Array.isArray(f) ? f.map(String) : []; } catch { return []; } };
const CATEGORY_WORD: Record<ProductCategory, string> = {
  GROCERIES: 'groceries', FROZEN_FOODS: 'frozen foods', FRESH_FOODS: 'fresh foods', GAS: 'gas', DIESEL: 'diesel', HOT_FOODS: 'hot foods', OTHER: 'other purchases',
};

/** GET /receipt-scan/hq-check (HQ): the receipts waiting, oldest first, with what the reader got and the lines it suggests. */
export async function listHqChecks(_req: AuthRequest, res: Response) {
  const [rows, count] = await Promise.all([
    prisma.receiptScan.findMany({
      where: { status: HQ_CHECK }, orderBy: { createdAt: 'asc' }, take: 100,
      select: { id: true, createdAt: true, imageUrl: true, flags: true, reason: true, total: true, read: true,
        customer: { select: { id: true, name: true, phone: true } }, store: { select: { id: true, name: true, enabledCategories: true } } },
    }),
    prisma.receiptScan.count({ where: { status: HQ_CHECK } }),
  ]);
  res.json({ success: true, data: rows.map((s) => {
    const read = s.read as unknown as ReceiptRead | null;
    const flags = flagsOf(s.flags);
    // As the scan would make them, prepaid gas included; with no store or no items read, the amount on one line for HQ to split
    let lines: SaleLine[] = read && s.store && Array.isArray(read.items) && read.items.length ? saleLines(read, s.store.enabledCategories, { prepayCounts: true }).lines : [];
    if (!lines.length) { const amount = read?.subtotal ?? read?.total ?? s.total; if (amount != null && amount > 0) lines = [{ category: ProductCategory.OTHER, amount, gallons: null }]; }
    return {
      id: s.id, createdAt: s.createdAt, imageUrl: s.imageUrl, why: flags[0] ?? null, flags, customerWasTold: s.reason,
      customer: s.customer, store: s.store ? { id: s.store.id, name: s.store.name } : null,
      read: read ? {
        date: read.date, time: read.time, receiptNumber: read.receiptNumber, subtotal: read.subtotal, tax: read.tax, total: read.total, kind: read.kind,
        items: Array.isArray(read.items) ? read.items.map((it) => ({ name: it.name, amount: it.amount, category: it.category, prepay: it.prepay })) : [],
        paymentMethod: read.paymentMethod, cardLast4: read.cardLast4, readable: read.readable, concerns: read.concerns ?? [],
      } : null,
      suggested: { storeId: s.store?.id ?? null, date: read?.date ?? null, time: read?.time ?? null, receiptNumber: read?.receiptNumber ?? null, total: s.total ?? read?.total ?? null, lines },
    };
  }), count });
}

const approveSchema = z.object({
  storeId: z.string().min(1, 'Pick the store.'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Put in the date on the receipt.'),
  time: z.string().regex(/^\d{2}:\d{2}$/, 'The time is like 14:05.').nullable().optional(),
  receiptNumber: z.string().trim().max(30, 'The TRAN# is at most 30 characters.').nullable().optional(),
  total: z.number().positive('The total must be more than $0.').max(20000).nullable().optional(),
  lines: z.array(z.object({
    category: z.nativeEnum(ProductCategory, { message: 'Pick a category for every line.' }),
    amount: z.number().positive('Every line needs an amount over $0.').max(20000),
    gallons: z.number().positive().max(500).nullable().optional(),
  })).min(1, 'Put in at least one line.').max(8, 'At most 8 lines.'),
  confirm: z.boolean().optional(),
});

/**
 * POST /receipt-scan/hq-check/:id/approve (HQ): give the points from a receipt HQ read. Every check the scan makes is made again with HQ's
 * numbers; one that says the receipt may be used already comes back as a warning to confirm. The same TRAN# used before is never allowed.
 */
export async function approveHqCheck(req: AuthRequest, res: Response) {
  const parsed = approveSchema.safeParse(req.body ?? {});
  if (!parsed.success) { refuse(res, parsed.error); return; }
  const b = parsed.data;
  const decided = () => res.status(409).json({ success: false, code: 'DECIDED', error: 'This receipt was already decided, by someone else or a moment ago.' });
  const scan = await prisma.receiptScan.findUnique({ where: { id: req.params.id } });
  if (!scan || scan.status !== HQ_CHECK) { decided(); return; }
  const [customer, store] = await Promise.all([
    prisma.user.findUnique({ where: { id: scan.customerId } }),
    prisma.store.findUnique({ where: { id: b.storeId }, select: { id: true, name: true, enabledCategories: true } }),
  ]);
  if (!customer || customer.role !== Role.CUSTOMER || !customer.isActive) { res.status(409).json({ success: false, error: 'This customer account is switched off or gone: no points can be given.' }); return; }
  if (!store) { res.status(400).json({ success: false, error: 'That store does not exist.' }); return; }
  const age = storeDaysBetween(b.date, storeDateKey());
  if (age < 0) { res.status(400).json({ success: false, error: 'The date is in the future.' }); return; }
  const off = b.lines.find((l) => store.enabledCategories.length > 0 && !store.enabledCategories.includes(l.category));
  if (off) { res.status(400).json({ success: false, error: `${store.name} does not give points on ${CATEGORY_WORD[off.category]}.` }); return; }
  const lines = b.lines.map((l) => {
    const amount = Math.round(l.amount * 100) / 100;
    const fuel = l.category === ProductCategory.GAS || l.category === ProductCategory.DIESEL;
    return { category: l.category, amount, gallons: fuel && l.gallons != null && gallonsFit(amount, l.gallons) ? l.gallons : null };   // no gallons: from the store's price
  });
  const linesTotal = Math.round(lines.reduce((n, l) => n + l.amount, 0) * 100) / 100;
  if (linesTotal > rule('receiptMaxTotal')) { res.status(400).json({ success: false, error: `The lines add up to ${money(linesTotal)}, over the ${money(rule('receiptMaxTotal'))} a scanned receipt can be. Grant it on Grant & Redeem instead.` }); return; }
  const total = b.total ?? linesTotal;
  const receiptNumber = b.receiptNumber?.trim() || null;
  const receiptKey = receiptNumber ? receiptIdentity(store.id, { receiptNumber }) : null;
  if (receiptKey) {
    const other = await prisma.receiptScan.findUnique({ where: { receiptKey }, select: { id: true, customer: { select: { name: true } } } });
    if (other && other.id !== scan.id) { res.status(409).json({ success: false, code: 'ALREADY_USED', error: `This TRAN# at ${store.name} is already used (${other.customer?.name ?? 'a customer'}). One receipt earns once.` }); return; }
  }

  // The receipt as HQ read it: what later scans of the same receipt are compared with
  const ai = (scan.read ?? {}) as any;
  const time = b.time ?? null;
  const read = { ...ai, date: b.date, time, seconds: time && time === ai.time ? ai.seconds ?? null : null, receiptNumber, total, items: Array.isArray(ai.items) ? ai.items : [], hqChecked: true };
  const receiptAt = receiptMoment(read, startOfStoreDate)!;
  const dayStart = startOfStoreDate(b.date);
  const here = factsOf(customer.id, read, total);
  const who = customer.name ?? 'This customer';

  const warnings: string[] = [];
  const sameDay = await prisma.receiptScan.findMany({
    where: { id: { not: scan.id }, storeId: store.id, status: { in: ['HELD', 'AUTO', HQ_ENTERED, HQ_CHECK] }, receiptAt: { gte: dayStart, lt: new Date(dayStart.getTime() + 30 * 3600_000) } },
    select: { customerId: true, read: true, total: true, status: true, customer: { select: { name: true } } },
  });
  const twin = sameDay.find((s) => sameReceipt(here, factsOf(s.customerId, s.read, s.total)));
  if (twin) {
    const name = twin.customer?.name ?? 'a customer';
    warnings.push(twin.status === HQ_CHECK ? `${name} sent what looks like the same receipt; it is waiting here too.`
      : twin.status === HQ_ENTERED ? `HQ already entered what looks like the same receipt, for ${name}.` : `${name} already scanned what looks like the same receipt in the app.`);
  }
  if (await usedAtRegister(store.id, receiptKey ?? '', here, read, receiptAt, dayStart)) warnings.push("The cashier already gave points for this receipt: their receipt photo has the same numbers.");
  else {
    const other = await otherCustomersRegisterSale(store.id, customer.id, read, receiptAt, total);
    if (other) warnings.push(other === 'SAME' ? 'Another customer got points at the register for the same amount at that time.' : 'Another customer got points at the register for about the same amount around then.');
  }
  const given = await prisma.pointsTransaction.findFirst({
    where: { customerId: customer.id, storeId: store.id, status: { notIn: [TransactionStatus.REJECTED, TransactionStatus.CANCELLED] }, grantedById: { not: customer.id }, challengeId: null, referralId: null,
      createdAt: time ? { gte: new Date(receiptAt.getTime() - 45 * 60_000), lte: new Date(receiptAt.getTime() + 120 * 60_000) } : { gte: dayStart, lt: new Date(dayStart.getTime() + 30 * 3600_000) } },
    select: { purchaseAmount: true, createdAt: true },
  });
  if (given) warnings.push(`${who} already got points at ${store.name} around then (${money(given.purchaseAmount)} at ${storeTimeText(given.createdAt)}).`);
  if (age > rule('receiptMaxDays')) warnings.push(`This receipt is ${age} days old; customers can scan receipts up to ${rule('receiptMaxDays')} days old.`);
  if (!receiptKey) warnings.push('No TRAN#: another photo of this receipt could not be caught later.');
  if (warnings.length && !b.confirm) { res.status(409).json({ success: false, code: 'CHECK', warnings, error: 'Check these before giving the points.' }); return; }

  // Taken by this HQ person: a second click, or another HQ person at the same time, stops here
  const claimed = await prisma.receiptScan.updateMany({ where: { id: scan.id, status: HQ_CHECK }, data: { status: 'HELD' } });
  if (claimed.count === 0) { decided(); return; }
  const putBack = () => prisma.receiptScan.updateMany({ where: { id: scan.id, status: 'HELD' }, data: { status: HQ_CHECK } }).catch(() => {});

  const now = new Date();
  type Priced = Awaited<ReturnType<typeof computeSaleCashback>>;
  const priced: { line: (typeof lines)[number]; p: Priced }[] = [];
  const created: { id: string; category: ProductCategory; amount: number; points: number }[] = [];
  try {
    for (const line of lines) priced.push({ line, p: await computeSaleCashback({ customer, storeId: store.id, purchaseAmount: line.amount, category: line.category, gasGallons: line.gallons, now }) });
    // the sales and the scan in one step: all of them or none
    await prisma.$transaction(async (tx) => {
      for (const [i, { line, p }] of priced.entries()) {
        const sale = await tx.pointsTransaction.create({ data: {
          customerId: customer.id, grantedById: customer.id, storeId: store.id,
          purchaseAmount: line.amount, pointsAwarded: p.pointsAwarded, devCut: p.devCut, storeCost: p.storeCost, cashbackRate: p.effectiveCashbackRate,
          category: line.category, status: TransactionStatus.FLAGGED, fraudFlags: JSON.stringify(['RECEIPT_SCAN', 'HQ_CHECKED', ...p.rateCappedFlags]),
          notes: `Receipt scan checked by HQ (${req.user!.name ?? 'HQ'}): ${b.date}${time ? ` ${time}` : ''}${receiptNumber ? `, receipt ${receiptNumber}` : ''}, total ${money(total)}`,
          isGas: p.isGasCategory, gasGallons: p.effectiveGallons ?? null, gasBonusPoints: p.gasBonusPoints,
          offerId: p.promotionApplied ? p.activeOffer!.id : null, offerCashback: p.offerCashback,
          receiptImageUrl: scan.imageUrl, receiptImageHash: i === 0 ? scan.imageHash : null,
        } });
        created.push({ id: sale.id, category: line.category, amount: line.amount, points: Math.round((p.pointsAwarded + p.gasBonusPoints) * 100) });
      }
      if (created.length > 1) await tx.pointsTransaction.updateMany({ where: { id: { in: created.map((c) => c.id) } }, data: { saleId: created[0].id } });
      await tx.receiptScan.update({ where: { id: scan.id }, data: {
        storeId: store.id, receiptKey, receiptAt, total, read: read as any, transactionIds: created.map((c) => c.id), flags: JSON.stringify([...flagsOf(scan.flags), 'HQ_CHECKED']),
      } });
    }, { maxWait: 10_000, timeout: 60_000 });
  } catch (e: any) {
    created.length = 0;
    await putBack();
    if (e?.code === 'P2002') { res.status(409).json({ success: false, code: 'ALREADY_USED', error: 'This TRAN# was just used for another receipt. Nothing was given.' }); return; }
    console.error('[receipt-hq-check] saving failed:', e?.message ?? e);
    res.status(502).json({ success: false, error: 'The points could not be saved. Nothing was given: try again.' });
    return;
  }
  for (const { p } of priced) if (p.promotionApplied && p.activeOffer?.budgetCap != null) noteBudgetUse(p.activeOffer, now).catch(() => {});

  // Credited now; a line that fails to credit stays held in the usual review
  let latest: any = null;
  let points = 0;
  let partial = false;
  try {
    for (const c of created) {
      const sale = await prisma.pointsTransaction.findUnique({ where: { id: c.id } });
      if (!sale) continue;
      const credited = await prisma.$transaction((db) => approveAndCredit(db, sale, TransactionStatus.FLAGGED));
      if (credited) {
        latest = credited; points += c.points;
        pushChallengeAwards(credited.challengeAwards).catch(() => {});
        pushReferralAwards(credited.referralAwards).catch(() => {});
      }
    }
  } catch (e: any) { console.error('[receipt-hq-check] credit failed, the rest left in the review:', e?.message ?? e); partial = true; }
  if (latest) await updateCustomerTierIfNeeded(customer.id, latest.periodPoints, latest.tier).catch(() => {});
  if (points > 0) {
    const es = customer.language === 'es';
    sendPushToUser(customer.id, es ? '💰 Recibo aprobado' : '💰 Receipt approved',
      es ? `Tu recibo de ${money(total)} de ${store.name} fue aprobado. Se agregaron ${points} pts.` : `Your ${money(total)} receipt from ${store.name} was approved. ${points} pts added.`, 'POINTS');
  }
  audit({ actorId: req.user!.id, actorName: req.user!.name, actorRole: req.user!.role, action: 'RECEIPT_SCAN_HQ_APPROVED', entity: 'receipt_scan', entityId: scan.id,
    details: { summary: `Checked ${customer.name ?? 'a customer'}'s receipt from ${store.name} (${b.date}, ${money(total)}) and gave ${points} points${partial ? ' (some lines left in the review)' : ''}${warnings.length ? `. Went ahead past: ${warnings.join(' ')}` : ''}` },
    storeId: store.id });
  res.json({ success: true, data: { points, partial, lines: created.map(({ category, amount, points: pts }) => ({ category, amount, points: pts })) } });
}

const rejectSchema = z.object({ reason: z.string().trim().min(3, 'Say why, in words the customer reads.').max(300, 'At most 300 characters.') });

/** POST /receipt-scan/hq-check/:id/reject { reason } (HQ): no points; the customer is told why and may scan a better photo of it. */
export async function rejectHqCheck(req: AuthRequest, res: Response) {
  const parsed = rejectSchema.safeParse(req.body ?? {});
  if (!parsed.success) { refuse(res, parsed.error); return; }
  const reason = parsed.data.reason;
  const scan = await prisma.receiptScan.findUnique({ where: { id: req.params.id }, select: { id: true, status: true, flags: true, storeId: true, customerId: true, customer: { select: { name: true, language: true } }, store: { select: { name: true } } } });
  if (!scan || scan.status !== HQ_CHECK) { res.status(409).json({ success: false, code: 'DECIDED', error: 'This receipt was already decided, by someone else or a moment ago.' }); return; }
  // The TRAN# is freed: a clearer photo of the same receipt can be scanned again (the photo itself cannot)
  const moved = await prisma.receiptScan.updateMany({ where: { id: scan.id, status: HQ_CHECK }, data: { status: 'REFUSED', reason, receiptKey: null, flags: JSON.stringify([...flagsOf(scan.flags), 'HQ_REJECTED']) } });
  if (moved.count === 0) { res.status(409).json({ success: false, code: 'DECIDED', error: 'This receipt was already decided, by someone else or a moment ago.' }); return; }
  const es = scan.customer?.language === 'es';
  const said = /[.!?]$/.test(reason) ? reason : `${reason}.`;
  const from = scan.store?.name;
  sendPushToUser(scan.customerId, es ? 'Recibo no aprobado' : 'Receipt not approved',
    es ? `Tu recibo${from ? ` de ${from}` : ''} no fue aprobado: ${said}` : `Your receipt${from ? ` from ${from}` : ''} was not approved: ${said}`, 'POINTS');
  audit({ actorId: req.user!.id, actorName: req.user!.name, actorRole: req.user!.role, action: 'RECEIPT_SCAN_HQ_REJECTED', entity: 'receipt_scan', entityId: scan.id,
    details: { summary: `Did not approve ${scan.customer?.name ?? 'a customer'}'s receipt${from ? ` from ${from}` : ''}: ${said}` }, storeId: scan.storeId });
  res.json({ success: true });
}
