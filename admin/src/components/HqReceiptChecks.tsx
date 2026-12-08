// Receipts for HQ to check (2026-12-08, the owner: "not to annoy a customer"): customers' receipt photos the app could not finish, and
// prepaid gas after their free ones. HQ reads the photo, fixes what the reader got and gives the points, or says why not; the customer is
// told either way. Shown on Transactions only while some wait.
import { useState, type CSSProperties } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { receiptScanApi, storesApi } from '../services/api';
import { serverMessage } from '../lib/apiError';
import { storeToday } from '../lib/storeDates';
import { C, FONT, INPUT, PRIMARY, TEXT_MUTED } from '../lib/theme';
import { Badge, Button, Card, Chip, Field, FieldRow, Notice, SectionTitle } from './kit';
import Modal from './Modal';
import { FRAUD_FLAG_LABELS } from '../pages/dashboard/shared';

const WHY: Record<string, string> = {
  NOT_A_RECEIPT: 'Not sure it is a receipt', UNREADABLE: 'Hard to read', STORE_UNKNOWN: 'Store not read', NO_DATE: 'No date read',
  DATE_ODD: 'Date looks wrong', NO_TRAN: 'No TRAN# read', NO_TOTAL: 'No total read', ITEMS_UNREAD: 'Items not read',
  NUMBERS_ODD: "Numbers don't fit the register", PREPAY: 'Prepaid gas',
};
const CATEGORIES: [string, string][] = [
  ['GROCERIES', 'Groceries'], ['HOT_FOODS', 'Hot foods'], ['FRESH_FOODS', 'Fresh foods'], ['FROZEN_FOODS', 'Frozen foods'],
  ['GAS', 'Gas'], ['DIESEL', 'Diesel'], ['OTHER', 'Other (cigarettes, beer, the rest)'],
];
// Ready-made answers the customer reads; HQ can change the words
const REASONS: [string, string][] = [
  ['Too blurry', 'The photo is too blurry to read. Please scan the receipt again in good light, with the whole receipt in the photo.'],
  ['Not our receipt', 'This is not a Lucky Stop receipt.'],
  ['Already earned', 'This purchase already earned points.'],
  ['Prepaid gas', 'Prepaid gas did not earn points this time. Show your QR code when you pay, or scan the receipt printed after pumping.'],
];
const fuel = (c: string) => c === 'GAS' || c === 'DIESEL';
const money = (n: number | null | undefined) => (n == null ? '' : `$${Number(n).toFixed(2)}`);
const ago = (at: string) => {
  const m = Math.round((Date.now() - new Date(at).getTime()) / 60_000);
  if (m < 60) return `${Math.max(1, m)} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
};
const phone = (p?: string | null) => { const d = (p ?? '').replace(/\D/g, '').slice(-10); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : ''; };

type Line = { category: string; amount: string; gallons: string };

export default function HqReceiptChecks() {
  const q = useQuery({ queryKey: ['receipt-hq-checks'], queryFn: () => receiptScanApi.hqChecks(), refetchInterval: 60_000 });
  const rows: any[] = q.data?.data?.data ?? [];
  const count: number = q.data?.data?.count ?? rows.length;
  const [openId, setOpenId] = useState<string | null>(null);
  const open = rows.find((r) => r.id === openId) ?? null;
  if (!rows.length) return null;
  return (
    <Card style={{ marginBottom: 16, borderColor: '#e8b04a' }}>
      <SectionTitle count={count}>Receipts for HQ to check</SectionTitle>
      <p style={{ margin: '0 0 12px', fontSize: FONT.small, color: TEXT_MUTED, lineHeight: 1.5 }}>
        Receipt photos the app could not finish, and prepaid gas after a customer's free ones. Check the photo, fix what the reader got, then give the points or say why not. The customer is told either way.
      </p>
      <div role="list" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {rows.map((r) => (
          <div role="listitem" key={r.id} style={s.row}>
            {r.imageUrl
              ? <img src={r.imageUrl} alt="" style={s.thumb} />
              : <div style={{ ...s.thumb, background: C.hover }} />}
            <div style={{ flex: '1 1 180px', minWidth: 0 }}>
              <div style={{ fontWeight: 600, color: C.text }}>{r.customer?.name || 'A customer'} <span style={{ fontWeight: 400, color: TEXT_MUTED }}>{phone(r.customer?.phone)}</span></div>
              <div style={{ fontSize: FONT.small, color: TEXT_MUTED }}>
                {[r.store?.name ?? 'Store not read', r.suggested?.total != null ? money(r.suggested.total) : null, `sent ${ago(r.createdAt)}`].filter(Boolean).join(' · ')}
              </div>
            </div>
            <Badge tone="warning">{WHY[r.why] ?? r.why ?? 'To check'}</Badge>
            <Button size="sm" variant="primary" onClick={() => setOpenId(r.id)} aria-label={`Check ${r.customer?.name || 'the customer'}'s receipt`}>Check</Button>
          </div>
        ))}
      </div>
      {open && <CheckModal item={open} onClose={() => setOpenId(null)} />}
    </Card>
  );
}

function CheckModal({ item, onClose }: { item: any; onClose: () => void }) {
  const qc = useQueryClient();
  const storesQ = useQuery({ queryKey: ['stores'], queryFn: () => storesApi.getAll() });
  const stores: any[] = storesQ.data?.data?.data ?? [];
  const sug = item.suggested ?? {};
  const [storeId, setStoreId] = useState<string>(sug.storeId ?? '');
  const [date, setDate] = useState<string>(sug.date ?? '');
  const [time, setTime] = useState<string>(sug.time ?? '');
  const [tran, setTran] = useState<string>(sug.receiptNumber ?? '');
  const [lines, setLines] = useState<Line[]>(
    sug.lines?.length ? sug.lines.map((l: any) => ({ category: l.category, amount: Number(l.amount).toFixed(2), gallons: l.gallons != null ? String(l.gallons) : '' }))
      : [{ category: 'GROCERIES', amount: '', gallons: '' }],
  );
  const [warnings, setWarnings] = useState<string[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [zoom, setZoom] = useState(false);

  // Any change after the warnings means they were about other numbers: they are asked again
  const edit = <T,>(set: (v: T) => void) => (v: T) => { set(v); setWarnings(null); setProblem(null); };
  const setLine = (i: number, patch: Partial<Line>) => { setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l))); setWarnings(null); setProblem(null); };
  const store = stores.find((x) => x.id === storeId);
  const allowed: string[] | null = store?.enabledCategories?.length ? store.enabledCategories : null;
  const sum = lines.reduce((n, l) => n + (Number(l.amount) || 0), 0);
  const ready = !!storeId && /^\d{4}-\d{2}-\d{2}$/.test(date) && lines.length > 0 && lines.every((l) => Number(l.amount) > 0);

  const finish = (message: string) => {
    toast.success(message);
    for (const key of ['receipt-hq-checks', 'all-transactions', 'receipt-scan-recent']) qc.invalidateQueries({ queryKey: [key] });
    onClose();
  };
  const fail = (e: any, fallback: string) => {
    if (e?.response?.data?.code === 'DECIDED') qc.invalidateQueries({ queryKey: ['receipt-hq-checks'] });
    setProblem(serverMessage(e, fallback));
  };
  const give = useMutation({
    mutationFn: (confirm: boolean) => receiptScanApi.approveHqCheck(item.id, {
      storeId, date, time: time || null, receiptNumber: tran.trim() || null, confirm,
      lines: lines.map((l) => ({ category: l.category, amount: Number(l.amount), gallons: fuel(l.category) && Number(l.gallons) > 0 ? Number(l.gallons) : null })),
    }),
    onSuccess: (res) => {
      const d = res.data?.data;
      finish(d?.partial ? `${d.points} points given. Some lines wait in the review below.` : `${d?.points ?? 0} points given. The customer is told.`);
    },
    onError: (e: any) => {
      const body = e?.response?.data;
      if (body?.code === 'CHECK') { setWarnings(Array.isArray(body.warnings) ? body.warnings : []); setProblem(null); return; }
      fail(e, 'The points could not be given. Try again.');
    },
  });
  const no = useMutation({
    mutationFn: () => receiptScanApi.rejectHqCheck(item.id, reason.trim()),
    onSuccess: () => finish('Not approved. The customer is told why.'),
    onError: (e: any) => fail(e, 'That could not be saved. Try again.'),
  });
  const busy = give.isPending || no.isPending;
  const read = item.read;
  const otherFlags: string[] = (item.flags ?? []).filter((f: string, i: number) => i > 0 && FRAUD_FLAG_LABELS[f]);

  return (
    <Modal
      title="Check this receipt"
      subtitle={<>{item.customer?.name || 'A customer'}{item.customer?.phone ? ` · ${phone(item.customer.phone)}` : ''} · sent {ago(item.createdAt)} · <Badge tone="warning">{WHY[item.why] ?? item.why}</Badge></>}
      onClose={onClose} busy={busy} maxWidth={1000}
    >
      <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        {/* The photo: click to zoom in, and the reader's lines to compare */}
        <div style={{ flex: '1 1 320px', minWidth: 260, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {item.imageUrl ? (
            <button type="button" onClick={() => setZoom((z) => !z)} aria-label={zoom ? 'Show the whole photo' : 'Zoom in on the photo'} style={{ ...s.photoBox, cursor: zoom ? 'zoom-out' : 'zoom-in', overflow: zoom ? 'auto' : 'hidden' }}>
              <img src={item.imageUrl} alt="The customer's receipt photo" style={zoom ? { width: '220%', display: 'block' } : { width: '100%', maxHeight: '62vh', objectFit: 'contain', display: 'block' }} />
            </button>
          ) : <Notice tone="neutral">No photo was kept.</Notice>}
          {item.imageUrl && <a href={item.imageUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: FONT.small, color: PRIMARY, fontWeight: 600 }}>Open the photo full size</a>}
          {read && (
            <details style={{ fontSize: FONT.small, color: C.text2 }}>
              <summary style={{ cursor: 'pointer', fontWeight: 600 }}>What the reader got</summary>
              <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
                {[read.date && `Date ${read.date}${read.time ? ` ${read.time}` : ''}`, read.receiptNumber && `TRAN# ${read.receiptNumber}`, read.total != null && `Total ${money(read.total)}`,
                  read.paymentMethod && `Paid by ${read.paymentMethod.toLowerCase()}${read.cardLast4 ? ` ****${read.cardLast4}` : ''}`].filter(Boolean).map((t: any) => <div key={t}>{t}</div>)}
                {(read.items ?? []).map((it: any, i: number) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span>{it.name || 'A line'}{it.prepay ? ' (prepaid gas)' : ''}</span><span>{money(it.amount)}</span>
                  </div>
                ))}
                {(read.concerns ?? []).map((c: string) => <div key={c} style={{ color: '#8a5300' }}>Reader noticed: {c}</div>)}
              </div>
            </details>
          )}
        </div>

        {/* What HQ puts in */}
        <div style={{ flex: '1 1 380px', minWidth: 280, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {item.customerWasTold && <div style={{ fontSize: FONT.small, color: TEXT_MUTED, lineHeight: 1.5 }}>The customer was told: "{item.customerWasTold}"</div>}
          {otherFlags.length > 0 && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{otherFlags.map((f) => <Badge key={f} tone="neutral" title={FRAUD_FLAG_LABELS[f]}>{FRAUD_FLAG_LABELS[f]}</Badge>)}</div>}
          <Field label="Store" htmlFor="hq-store">
            <select id="hq-store" style={INPUT} value={storeId} onChange={(e) => edit(setStoreId)(e.target.value)} disabled={busy}>
              <option value="">Pick the store on the receipt</option>
              {stores.filter((x) => x.isActive || x.id === storeId).map((x) => <option key={x.id} value={x.id}>{x.name}{x.city ? ` (${x.city})` : ''}</option>)}
            </select>
          </Field>
          <FieldRow>
            <Field label="Date" htmlFor="hq-date" style={{ flex: '1 1 140px' }}>
              <input id="hq-date" type="date" style={INPUT} value={date} max={storeToday()} onChange={(e) => edit(setDate)(e.target.value)} disabled={busy} />
            </Field>
            <Field label="Time" htmlFor="hq-time" hint="If printed" style={{ flex: '1 1 110px' }}>
              <input id="hq-time" type="time" style={INPUT} value={time} onChange={(e) => edit(setTime)(e.target.value)} disabled={busy} />
            </Field>
            <Field label="TRAN#" htmlFor="hq-tran" hint="Bottom of the receipt" style={{ flex: '1 1 140px' }}>
              <input id="hq-tran" style={INPUT} value={tran} maxLength={30} onChange={(e) => edit(setTran)(e.target.value)} disabled={busy} />
            </Field>
          </FieldRow>

          <div>
            <div style={{ fontSize: FONT.small, fontWeight: 600, color: C.text2, marginBottom: 6 }}>Lines that earn points</div>
            {lines.map((l, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' }}>
                <select aria-label={`Line ${i + 1}: category`} style={{ ...INPUT, flex: '1 1 160px', width: 'auto' }} value={l.category} onChange={(e) => setLine(i, { category: e.target.value })} disabled={busy}>
                  {CATEGORIES.filter(([v]) => !allowed || allowed.includes(v) || v === l.category).map(([v, word]) => <option key={v} value={v}>{word}</option>)}
                </select>
                <input aria-label={`Line ${i + 1}: amount in dollars`} inputMode="decimal" placeholder="0.00" style={{ ...INPUT, width: 100 }} value={l.amount}
                  onChange={(e) => setLine(i, { amount: e.target.value.replace(/[^\d.]/g, '') })} disabled={busy} />
                {fuel(l.category) && (
                  <input aria-label={`Line ${i + 1}: gallons`} inputMode="decimal" placeholder="Gallons" title="If printed; otherwise worked out from the store's price" style={{ ...INPUT, width: 90 }} value={l.gallons}
                    onChange={(e) => setLine(i, { gallons: e.target.value.replace(/[^\d.]/g, '') })} disabled={busy} />
                )}
                <Button size="sm" variant="ghost" aria-label={`Remove line ${i + 1}`} onClick={() => { setLines((ls) => ls.filter((_, j) => j !== i)); setWarnings(null); }} disabled={busy || lines.length === 1}>✕</Button>
              </div>
            ))}
            <Button size="sm" onClick={() => { setLines((ls) => [...ls, { category: 'GROCERIES', amount: '', gallons: '' }]); setWarnings(null); }} disabled={busy || lines.length >= 8}>Add a line</Button>
            <div style={{ fontSize: FONT.small, color: TEXT_MUTED, marginTop: 8, lineHeight: 1.5 }}>
              Earning total {money(sum)}. Lottery, gift cards and money orders never earn: leave them out.
            </div>
          </div>

          {warnings && (
            <Notice tone="warning">
              <strong>Check these first</strong>
              <ul style={{ margin: '6px 0', paddingLeft: 18 }}>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
              Give the points anyway only if you are sure this receipt has not earned before.
            </Notice>
          )}
          {problem && <Notice tone="danger">{problem}</Notice>}

          {rejecting ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Field label="Why not? The customer reads this" htmlFor="hq-reason" after={`${reason.trim().length} of 300`}>
                <textarea id="hq-reason" rows={3} maxLength={300} style={{ ...INPUT, resize: 'vertical' }} value={reason} onChange={(e) => { setReason(e.target.value); setProblem(null); }} disabled={busy} autoFocus />
              </Field>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {REASONS.map(([label, words]) => <Chip key={label} selected={reason === words} onClick={() => setReason(words)} disabled={busy}>{label}</Chip>)}
              </div>
              <div style={s.buttons}>
                <Button onClick={() => { setRejecting(false); setProblem(null); }} disabled={busy}>Back</Button>
                <Button variant="danger-solid" onClick={() => no.mutate()} disabled={busy || reason.trim().length < 3}>{no.isPending ? 'Sending…' : 'Send: not approved'}</Button>
              </div>
            </div>
          ) : (
            <div style={s.buttons}>
              <Button variant="danger" onClick={() => { setRejecting(true); setProblem(null); }} disabled={busy}>Not approved</Button>
              <Button variant="primary" onClick={() => give.mutate(!!warnings)} disabled={busy || !ready}>
                {give.isPending ? 'Giving…' : warnings ? 'Give points anyway' : 'Give points'}
              </Button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

const s: Record<string, CSSProperties> = {
  row: { display: 'flex', alignItems: 'center', gap: 12, padding: 10, border: `1px solid ${C.border}`, borderRadius: 8, flexWrap: 'wrap' },
  thumb: { width: 44, height: 60, objectFit: 'cover', borderRadius: 6, border: `1px solid ${C.border}`, flexShrink: 0 },
  photoBox: { padding: 0, border: `1px solid ${C.border}`, borderRadius: 8, background: '#111827', display: 'block', width: '100%', maxHeight: '62vh' },
  buttons: { display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' },
};
