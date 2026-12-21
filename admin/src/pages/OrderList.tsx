import { useState, useMemo, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { failureMessage } from '../lib/apiError';
import { orderListApi, orderCategoriesApi, storesApi, employeeRequestApi, inventoryAnalyticsApi } from '../services/api';
import { useAuthStore } from '../store/authStore';
import ConfirmModal from '../components/ConfirmModal';
import ErrorState from '../components/ErrorState';
import CardSkeleton from '../components/CardSkeleton';
import OrderListPrint from '../components/OrderListPrint';
import { TEXT_MUTED, PRIMARY } from '../lib/theme';
import { Page, PageHeader, Tabs, Badge, Button, Chip } from '../components/kit';
import Modal from '../components/Modal';

// ─── Types ────────────────────────────────────────────────────────────────────

interface Store { id: string; name: string; orderInstructions?: string | null }

interface OrderListItem {
  id: string;
  name: string;
  quantity?: string;
  category?: string;
  notes?: string;
  priority: 'URGENT' | 'NORMAL' | 'LOW';
  status: 'PENDING' | 'ORDERED' | 'RECEIVED' | 'REMOVED';
  source: 'MANAGER' | 'EMPLOYEE_REQUEST' | 'CUSTOMER_REQUEST';
  addedBy: { id: string; name: string };
  sortOrder: number;
  carriedOver?: boolean;
  requestLine?: Ask | null;
  askLines?: Ask[];
}

/** One staff ask for an item (2026-12-20): who, when, and what quantity they wrote */
interface Ask { id?: string; quantity?: string | null; request?: { createdAt: string; requestType: string; submittedBy: { name: string } } }

/** Each store's order days and its open list's date, from GET /order-lists/schedule */
interface ScheduleStore {
  id: string; name: string; isActive: boolean; orderDays: number[];
  openList: { id: string; dueDate: string | null; toOrder: number } | null;
  awaitingDelivery: { listId: string; closedAt: string; items: number }[];
}
interface Schedule { today: string; stores: ScheduleStore[] }

interface OrderList {
  id: string;
  name: string;
  status: 'OPEN' | 'CLOSED';
  openedAt: string;
  closedAt?: string;
  openedBy: { id: string; name: string };
  closedBy?: { id: string; name: string };
  store: { id: string; name: string; orderInstructions?: string | null };
  items: OrderListItem[];
  _count: { items: number };
  dueDate?: string | null;
  deliveryCheckedAt?: string | null;
}

interface OrderCategory {
  id: string; name: string; status: 'PENDING' | 'APPROVED' | 'REJECTED';
  usageCount: number; storeId: string | null;
}

interface ReqLine {
  id: string; name: string; quantity?: string; category?: string;
  notes?: string; status: string; rejectionReason?: string; rejectionNote?: string;
}

interface EmpRequest {
  id: string; status: string; note?: string; requestType: string; createdAt: string;
  submittedBy: { id: string; name: string; role: string };
  reviewedBy?: { id: string; name: string };
  store: { id: string; name: string };
  lines: ReqLine[];
}

interface QuickItem { name: string; category: string | null; count: number }

// ─── Config ───────────────────────────────────────────────────────────────────

const PRIORITY_CFG = {
  URGENT: { label: 'Urgent', bg: '#fdf2f2', text: '#c42130' },
  NORMAL: { label: 'Normal', bg: '#f1f3f6', text: '#5a6472' },
  LOW:    { label: 'Low',    bg: '#edf7f0', text: '#1a7f45' },
};

// The same words as the printout and the Requests page (2026-11-15): To order, Ordered, Received; only Urgent is tagged; Staff request
const ITEM_STATUS_CFG = {
  PENDING:  { label: 'To order',   bg: '#fdf6e8', text: '#8a5300', border: '#f1dcaf' },
  ORDERED:  { label: 'Ordered',  bg: '#edf7f0', text: '#1a7f45', border: '#c8e6d2' },
  RECEIVED: { label: 'Received', bg: '#eef2f7', text: '#4f6d8f', border: '#C4B5FD' },
  REMOVED:  { label: 'Removed',  bg: '#f1f3f6', text: '#5a6472', border: '#e4e7ec' },
};

const CAT_STATUS_CFG = {
  PENDING:  { label: 'Pending',  bg: '#fdf6e8', text: '#8a5300', border: '#f1dcaf' },
  APPROVED: { label: 'Approved', bg: '#edf7f0', text: '#1a7f45', border: '#c8e6d2' },
  REJECTED: { label: 'Rejected', bg: '#fdf2f2', text: '#c42130', border: '#f3cdd1' },
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** 'Tue, Dec 22' for a store day 'YYYY-MM-DD' */
function dayText(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}
function addDays(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n, 12)).toISOString().slice(0, 10);
}
/** The server's rule (utils/orderDays.ts): the first order day on `from` or later (`after`: later only) */
function nextOrderDate(days: number[], from: string, after = false): string | null {
  if (!days.length) return null;
  for (let i = after ? 1 : 0; i < (after ? 8 : 7); i++) {
    const k = addDays(from, i);
    if (days.includes(new Date(`${k}T12:00:00Z`).getUTCDay())) return k;
  }
  return null;
}
const daysText = (days: number[]) => days.map((d) => WEEKDAYS[d]).join(', ');

/** Who asked for an item: the people (in order, once each), how many asks, the first ask's date, and whether a customer asked */
function askInfo(item: OrderListItem): { names: string[]; count: number; since: string | null; customer: boolean } {
  const asks = [...(item.requestLine?.request ? [item.requestLine] : []), ...(item.askLines ?? [])].filter((a) => a.request);
  const names = [...new Set(asks.map((a) => a.request!.submittedBy?.name || 'Staff'))];
  const since = asks.map((a) => a.request!.createdAt).sort()[0] ?? null;
  return { names, count: asks.length, since, customer: asks.some((a) => a.request!.requestType === 'CUSTOMER_REQUEST') };
}

function QuickAddPanel({ list, onItemAdded, pendingRequests, onRequestReviewed, canEdit, part }: {
  list: OrderList;
  onItemAdded: () => void;
  pendingRequests: EmpRequest[];
  onRequestReviewed: () => void;
  canEdit: boolean;
  /** add: the add box and quick add (left); requests: the staff requests waiting (above the items, only when there are some) */
  part: 'add' | 'requests';
}) {
  const qc = useQueryClient();
  const [name, setName]           = useState('');
  const [qty, setQty]             = useState('');
  const [debName, setDebName]     = useState('');
  const [showSugg, setShowSugg]   = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [lineActions, setLineActions] = useState<Record<string, 'ACCEPT' | 'REJECT' | null>>({});
  const [quickSearch, setQuickSearch] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebName(name), 250);
    return () => clearTimeout(t);
  }, [name]);

  const { data: suggData } = useQuery({
    queryKey: ['order-sugg-panel', debName],
    queryFn: () => inventoryAnalyticsApi.getItemSuggestions({ q: debName }),
    enabled: debName.trim().length >= 2,
    staleTime: 60_000,
  });
  const suggs: { name: string; category: string | null }[] = (suggData as any)?.data?.data || [];

  const { data: quickData } = useQuery({
    queryKey: ['quick-items', list.store.id],
    queryFn: () => orderListApi.getQuickItems(list.store.id),
    staleTime: 5 * 60_000,
    enabled: canEdit && part === 'add',
  });
  const quickItems: QuickItem[] = (quickData as any)?.data?.data || [];
  const filteredQuickItems = quickSearch.trim()
    ? quickItems.filter(item => item.name.toLowerCase().includes(quickSearch.trim().toLowerCase()))
    : quickItems;

  const addMut = useMutation({
    mutationFn: (data: { name: string; quantity?: string; category?: string }) =>
      orderListApi.addItem(list.id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-order-list-detail', list.id] });
      qc.invalidateQueries({ queryKey: ['admin-order-lists'] });
      qc.invalidateQueries({ queryKey: ['quick-items', list.store.id] });
      toast.success('Item added');
      onItemAdded();
    },
    onError: (err: any) => toast.error(failureMessage(err, 'Failed to add item')),
  });

  const reviewMut = useMutation({
    mutationFn: (vars: { requestId: string; lines: { id: string; action: 'ACCEPT' | 'REJECT' }[] }) =>
      employeeRequestApi.reviewRequest(vars.requestId, { lines: vars.lines }),
    onSuccess: () => {
      toast.success('Done: accepted items added to the list');
      setLineActions({});
      setExpandedId(null);
      // The Requests hub's Stock tab reviews the same underlying requests:
      // keep it in sync instead of waiting on its own 30s poll.
      qc.invalidateQueries({ queryKey: ['stock-requests'] });
      qc.invalidateQueries({ queryKey: ['stock-requests-all'] });
      onRequestReviewed();
    },
    onError: (err: any) => toast.error(failureMessage(err, 'Failed to submit review')),
  });

  function doAdd() {
    const n = name.trim();
    if (!n) return;
    const found = suggs.find(s => s.name.toLowerCase() === n.toLowerCase());
    addMut.mutate({ name: n, quantity: qty.trim() || undefined, category: found?.category || undefined });
    setName(''); setQty('');
    setTimeout(() => nameRef.current?.focus(), 50);
  }

  function quickAdd(item: QuickItem) {
    addMut.mutate({ name: item.name, quantity: '1', category: item.category || undefined });
  }

  function acceptAll(req: EmpRequest) {
    const lines = req.lines.filter(l => l.status === 'PENDING').map(l => ({ id: l.id, action: 'ACCEPT' as const }));
    if (lines.length) reviewMut.mutate({ requestId: req.id, lines });
  }

  const pending = pendingRequests.filter(r => r.status === 'PENDING');
  if (part === 'requests' && (pending.length === 0 || !canEdit)) return null;
  if (part === 'add' && !canEdit) return null;

  return (
    <div style={p.panel}>

      {/* ── Inline Add Bar ──────────────────────────────────── */}
      {part === 'add' && (
        <div style={p.section}>
          <div style={p.sectionLabel}>+ Add item</div>
          <div style={{ position: 'relative' }}>
            <input
              ref={nameRef}
              style={p.nameInput}
              value={name}
              onChange={e => { setName(e.target.value); setShowSugg(true); }}
              onFocus={() => setShowSugg(true)}
              onBlur={() => setTimeout(() => setShowSugg(false), 150)}
              onKeyDown={e => { if (e.key === 'Enter' && !showSugg) doAdd(); }}
              placeholder="Item name…"
              maxLength={120}
              autoComplete="off"
            />
            {showSugg && suggs.length > 0 && (
              <div style={p.sugg}>
                {suggs.map((sg: any) => (
                  <div key={sg.name} style={p.suggRow}
                    onMouseDown={() => { setName(sg.name); setShowSugg(false); }}>
                    <span style={{ fontWeight: 600 }}>{sg.name}</span>
                    {sg.category && <span style={p.suggCat}>{sg.category}</span>}
                    {sg.source === 'pdi' && <span style={p.suggCat} title="An item in the stores' PDI lists">PDI</span>}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <input
              style={p.qtyInput}
              value={qty}
              onChange={e => setQty(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') doAdd(); }}
              placeholder="Qty (e.g. 2 cases)"
              maxLength={40}
            />
            <button
              style={{ ...p.addBtn, ...(!name.trim() || addMut.isPending ? p.addBtnDim : {}) }}
              onClick={doAdd}
              disabled={!name.trim() || addMut.isPending}
            >
              {addMut.isPending ? '…' : 'Add →'}
            </button>
          </div>
          <div style={p.hint}>Tab to qty · Enter to add · name autocompletes from history</div>
        </div>
      )}

      {/* ── Quick Pad ───────────────────────────────────────── */}
      {part === 'add' && quickItems.length > 0 && (
        <div style={p.section}>
          <div style={p.sectionLabel}>Quick add</div>
          {quickItems.length > 6 && (
            <input
              style={p.quickSearchInput}
              value={quickSearch}
              onChange={e => setQuickSearch(e.target.value)}
              placeholder={`Search ${quickItems.length} items…`}
            />
          )}
          {filteredQuickItems.length === 0 ? (
            <div style={{ fontSize: 13, color: TEXT_MUTED, padding: '8px 0' }}>No matches.</div>
          ) : (
            <div style={p.quickGridScroll}>
              <div style={p.quickGrid}>
                {filteredQuickItems.map(item => (
                  <button
                    key={item.name}
                    style={p.quickTile}
                    onClick={() => quickAdd(item)}
                    disabled={addMut.isPending}
                    title={`Add ${item.name}${item.category ? ` (${item.category})` : ''}`}
                  >
                    <span style={p.tileName}>{item.name}</span>
                    {item.category && <span style={p.tileCat}>{item.category}</span>}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {part === 'add' && quickItems.length === 0 && (
        <div style={p.section}>
          <div style={p.sectionLabel}>Quick add</div>
          <div style={{ fontSize: 13, color: TEXT_MUTED, padding: '12px 0' }}>
            Quick add tiles appear here after items have been ordered. Start adding items manually to build your history.
          </div>
        </div>
      )}

      {/* ── Pending Employee Requests ────────────────────────── */}
      {part === 'requests' && (
        <div style={p.section}>
          <div style={p.sectionLabel}>
            Staff requests waiting
            <span style={p.badge}>{pending.length}</span>
          </div>
          {pending.map(req => {
            const isOpen   = expandedId === req.id;
            const pLines   = req.lines.filter(l => l.status === 'PENDING');
            return (
              <div key={req.id} style={{ ...p.reqCard, marginBottom: 8 }}>
                <div style={p.reqHead} onClick={() => setExpandedId(isOpen ? null : req.id)}
                  role="button" tabIndex={0} aria-expanded={isOpen}
                  onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && setExpandedId(isOpen ? null : req.id)}>
                  <div style={{ flex: 1 }}>
                    <div style={p.reqName}>{req.submittedBy.name}</div>
                    <div style={p.reqMeta}>
                      {pLines.length} item{pLines.length !== 1 ? 's' : ''} ·{' '}
                      {new Date(req.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                      {req.note && ` · "${req.note}"`}
                    </div>
                  </div>
                  <button
                    style={p.acceptAllBtn}
                    onClick={e => { e.stopPropagation(); acceptAll(req); }}
                    disabled={reviewMut.isPending}
                  >
                    ✓ Accept all
                  </button>
                  <span style={{ color: TEXT_MUTED, marginLeft: 8, fontSize: 12 }}>{isOpen ? '▲' : '▼'}</span>
                </div>

                {isOpen && (
                  <div style={p.reqLines}>
                    {pLines.map(line => {
                      const act = lineActions[line.id] ?? null;
                      return (
                        <div key={line.id} style={p.reqLine}>
                          <div style={{ fontWeight: 600, fontSize: 14, color: '#111827' }}>{line.name}</div>
                          {(line.quantity || line.category) && (
                            <div style={{ fontSize: 13, color: '#5a6472', marginTop: 2 }}>
                              {line.quantity && <span>Qty: {line.quantity} </span>}
                              {line.category && <span>{line.category}</span>}
                            </div>
                          )}
                          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                            <button
                              style={{ ...p.lineBtn, ...(act === 'ACCEPT' ? p.lineBtnAccept : {}) }}
                              onClick={() => setLineActions(prev => ({ ...prev, [line.id]: act === 'ACCEPT' ? null : 'ACCEPT' }))}
                            >✓ Accept</button>
                            <button
                              style={{ ...p.lineBtn, ...(act === 'REJECT' ? p.lineBtnReject : {}) }}
                              onClick={() => setLineActions(prev => ({ ...prev, [line.id]: act === 'REJECT' ? null : 'REJECT' }))}
                            >✗ Skip</button>
                          </div>
                        </div>
                      );
                    })}
                    {Object.values(lineActions).some(a => a) && (
                      <button
                        style={p.submitReviewBtn}
                        disabled={reviewMut.isPending}
                        onClick={() => {
                          const lines = pLines
                            .filter(l => lineActions[l.id])
                            .map(l => ({ id: l.id, action: lineActions[l.id]! }));
                          reviewMut.mutate({ requestId: req.id, lines });
                        }}
                      >
                        {reviewMut.isPending ? 'Submitting…' : 'Submit review'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

    </div>
  );
}

/** A phone-width screen (under 800px): one column, the items full width (2026-11-15). */
function useNarrow(): boolean {
  const q = '(max-width: 800px)';
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

// ─── Restore Items Panel (closed list → current open list) ──────────────────

function RestoreItemsPanel({ list }: { list: OrderList }) {
  const qc = useQueryClient();
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});

  // Matches mobile HistoryModal's exact filter: undelivered = not yet received, not removed.
  const restorableItems = list.items?.filter(i => i.status !== 'RECEIVED' && i.status !== 'REMOVED') || [];
  const selectedCount = Object.values(selectedIds).filter(Boolean).length;

  const restoreMutation = useMutation({
    mutationFn: (itemIds: string[]) => orderListApi.restoreItems(list.store.id, list.id, itemIds),
    onSuccess: (res) => {
      const added = res?.data?.data?.added ?? 0;
      toast.success(`Restored ${added} item${added !== 1 ? 's' : ''} to ${list.store.name}'s current open list`);
      setSelectedIds({});
      // No admin view of "this store's current open list" is cached independently of manual
      // navigation (admin only reaches a list via the browse table → getById by that list's
      // own id), so there's nothing stale to refresh there. Invalidate the browse table so its
      // item counts reflect the newly-added items if the admin browses back to it.
      qc.invalidateQueries({ queryKey: ['admin-order-lists'] });
    },
    onError: (err: any) => toast.error(err.response?.data?.error || 'Failed to restore items.'),
  });

  function toggle(id: string) {
    setSelectedIds(prev => ({ ...prev, [id]: !prev[id] }));
  }

  function doRestore() {
    const ids = Object.entries(selectedIds).filter(([, v]) => v).map(([id]) => id);
    if (ids.length === 0) return;
    restoreMutation.mutate(ids);
  }

  return (
    <div style={p.panel}>
      <div style={p.section}>
        <div style={p.sectionLabel}>↺ Restore items</div>
        {restorableItems.length === 0 ? (
          <div style={{ fontSize: 13, color: TEXT_MUTED, padding: '4px 0' }}>
            All items on this list were received, so there is nothing to restore.
          </div>
        ) : (
          <>
            <div style={{ fontSize: 12, color: '#5a6472', marginBottom: 10, lineHeight: 1.5 }}>
              Select items that weren't delivered to add them to this store's currently open list.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
              {restorableItems.map(item => (
                <label
                  key={item.id}
                  style={{ ...p.restoreRow, ...(selectedIds[item.id] ? p.restoreRowSel : {}) }}
                >
                  <input
                    type="checkbox"
                    checked={!!selectedIds[item.id]}
                    onChange={() => toggle(item.id)}
                    style={{ marginRight: 8 }}
                  />
                  <span style={{ flex: 1, fontSize: 13 }}>
                    <span style={{ fontWeight: 600, color: '#111827' }}>{item.name}</span>
                    {item.quantity && <span style={{ color: '#5a6472' }}> · {item.quantity}</span>}
                  </span>
                </label>
              ))}
            </div>
            <button
              style={{
                ...p.submitReviewBtn,
                ...(selectedCount === 0 || restoreMutation.isPending ? p.addBtnDim : {}),
              }}
              onClick={doRestore}
              disabled={selectedCount === 0 || restoreMutation.isPending}
            >
              {restoreMutation.isPending ? 'Restoring…' : `Restore ${selectedCount} item${selectedCount !== 1 ? 's' : ''}`}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Order List Detail (two-column layout) ────────────────────────────────────

function OrderListDetail({ list, canEdit, canClose, onBack, onListChanged, today, orderDays, isHQ }: {
  list: OrderList; canEdit: boolean; canClose: boolean; onBack: () => void; onListChanged: () => void;
  /** the store's day today and its order days, from the schedule (2026-12-20) */
  today: string; orderDays: number[]; isHQ: boolean;
}) {
  const qc = useQueryClient();
  const narrow = useNarrow();
  const [editingQtyId, setEditingQtyId] = useState<string | null>(null);
  const [editingQty,   setEditingQty]   = useState('');
  const [confirmCloseList, setConfirmCloseList] = useState(false);
  const [printing, setPrinting] = useState(false);   // the print options (barcodes, tick boxes), 2026-11-11
  const [confirmRemoveItemId, setConfirmRemoveItemId] = useState<string | null>(null);
  const [editingInstructions, setEditingInstructions] = useState(false);
  const [instructionsDraft,   setInstructionsDraft]   = useState('');
  const [editingDue, setEditingDue] = useState(false);
  const [dueDraft,   setDueDraft]   = useState('');
  const [confirmDelivery, setConfirmDelivery] = useState(false);

  const afterChange = () => {
    qc.invalidateQueries({ queryKey: ['admin-order-lists'] });
    qc.invalidateQueries({ queryKey: ['order-schedule'] });
    qc.invalidateQueries({ queryKey: ['admin-badge-counts'] });
  };
  const dueMutation = useMutation({
    mutationFn: (dueDate: string) => orderListApi.setDueDate(list.id, dueDate),
    onSuccess: () => { toast.success('Order day changed'); setEditingDue(false); afterChange(); onListChanged(); },
    onError: (err: any) => toast.error(failureMessage(err, 'Could not change the order day')),
  });
  const deliveryMutation = useMutation({
    mutationFn: () => orderListApi.deliveryChecked(list.id),
    onSuccess: (res) => {
      const moved = res?.data?.data?.moved ?? 0;
      toast.success(moved ? `${moved} item${moved !== 1 ? 's' : ''} that did not come moved to the next order` : 'Delivery checked: everything came');
      afterChange(); onListChanged();
    },
    onError: (err: any) => toast.error(failureMessage(err, 'Could not save that')),
  });

  const instructionsMutation = useMutation({
    mutationFn: (instructions: string | null) => storesApi.updateOrderInstructions(list.store.id, instructions),
    onSuccess: () => {
      toast.success('Instructions saved');
      qc.invalidateQueries({ queryKey: ['admin-order-list-detail', list.id] });
      setEditingInstructions(false);
    },
    onError: (err: any) => toast.error(failureMessage(err, 'Failed to save instructions')),
  });

  const { data: reqData, refetch: refetchReqs } = useQuery({
    queryKey: ['pending-reqs-panel', list.store.id],
    queryFn: () => employeeRequestApi.getForStore(list.store.id, 'PENDING'),
    refetchInterval: 30_000,
  });
  const pendingRequests: EmpRequest[] = reqData?.data?.data || [];

  // Mark ordered (2026-12-20, was "Close list"): sends the items shown as to order; one a staff member added since goes on to the next list
  const closeMutation = useMutation({
    mutationFn: () => orderListApi.markOrdered(list.id, (list.items ?? []).filter((i) => i.status === 'PENDING').map((i) => i.id)),
    onSuccess: (res) => {
      const later = res?.data?.data?.movedOn ?? 0;
      toast.success(later ? `Marked ordered. ${later} item${later !== 1 ? 's' : ''} added in the meantime went on the next list.` : 'Marked ordered. The next list has started.');
      afterChange();
      onListChanged();
      onBack();
    },
    onError: (err: any) => toast.error(failureMessage(err, 'Could not mark it ordered')),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => orderListApi.updateItemStatus(id, status),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-order-list-detail', list.id] });
      onListChanged();
    },
    onError: (err: any) => toast.error(failureMessage(err, 'Failed to update status')),
  });

  const updateQtyMutation = useMutation({
    mutationFn: ({ id, quantity }: { id: string; quantity: string }) =>
      orderListApi.updateItem(id, { quantity: quantity || null }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-order-list-detail', list.id] });
      setEditingQtyId(null);
    },
    onError: (err: any) => toast.error(failureMessage(err, 'Failed to update quantity')),
  });

  const removeMutation = useMutation({
    mutationFn: (itemId: string) => orderListApi.removeItem(itemId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-order-lists'] });
      qc.invalidateQueries({ queryKey: ['admin-order-list-detail', list.id] });
      onListChanged();
    },
    onError: (err: any) => toast.error(failureMessage(err, 'Failed to remove')),
  });

  const visibleItems = list.items?.filter(i => i.status !== 'REMOVED') || [];
  const grouped = useMemo(() => {
    const map = new Map<string, OrderListItem[]>();
    for (const item of visibleItems) {
      const key = item.category || 'Uncategorized';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    return Array.from(map.entries());
  }, [visibleItems]);

  const pending  = visibleItems.filter(i => i.status === 'PENDING').length;
  const ordered  = visibleItems.filter(i => i.status === 'ORDERED').length;
  const received = visibleItems.filter(i => i.status === 'RECEIVED').length;

  function saveQty(item: OrderListItem) {
    const val = editingQty.trim();
    if (val !== (item.quantity || '')) {
      updateQtyMutation.mutate({ id: item.id, quantity: val });
    } else {
      setEditingQtyId(null);
    }
  }

  const isOpen = list.status === 'OPEN';
  // After it is ordered, Received can still be ticked until someone says the delivery was checked
  const receiving = !isOpen && !list.deliveryCheckedAt;
  const nextDue = nextOrderDate(orderDays, list.dueDate && list.dueDate > today ? list.dueDate : today, true);
  const dueTone: 'danger' | 'warning' | null = isOpen && list.dueDate ? (list.dueDate < today ? 'danger' : list.dueDate === today ? 'warning' : null) : null;

  return (
    <div>
      <ConfirmModal
        open={confirmCloseList}
        title="Mark this order placed?"
        message={`${pending === 0 ? 'Nothing is on the list to order.' : `The ${pending} item${pending !== 1 ? 's' : ''} to order will be marked Ordered.`} A new list starts${nextDue ? ` for the next order day, ${dayText(nextDue)}` : ''}. You can still tick Received here when the delivery comes.`}
        confirmLabel="Mark ordered"
        onConfirm={() => { closeMutation.mutate(); setConfirmCloseList(false); }}
        onCancel={() => setConfirmCloseList(false)}
      />
      <ConfirmModal
        open={confirmDelivery}
        title="Delivery checked?"
        message={ordered > 0 ? `${ordered} item${ordered !== 1 ? 's are' : ' is'} not ticked Received. ${ordered !== 1 ? 'They go' : 'It goes'} on ${list.store.name}'s next order, marked "Did not come".` : 'Everything on this order is ticked Received.'}
        confirmLabel="Delivery checked"
        onConfirm={() => { deliveryMutation.mutate(); setConfirmDelivery(false); }}
        onCancel={() => setConfirmDelivery(false)}
      />
      <ConfirmModal
        open={!!confirmRemoveItemId}
        title="Remove this item?"
        message="Remove this item from the order list?"
        confirmLabel="Remove"
        danger
        onConfirm={() => { if (confirmRemoveItemId) removeMutation.mutate(confirmRemoveItemId); setConfirmRemoveItemId(null); }}
        onCancel={() => setConfirmRemoveItemId(null)}
      />
      {/* Breadcrumb */}
      <div style={s.breadcrumb}>
        <button style={s.breadcrumbBtn} onClick={onBack}>← All lists</button>
        <span style={s.breadcrumbSep}>/</span>
        <span style={s.breadcrumbCur}>{list.store.name}</span>
      </div>

      {/* Header: the store, then when it was opened (the list's name repeated both before 2026-11-15) */}
      <div style={{ ...s.listDetailHeader, ...(narrow ? { flexDirection: 'column' as const } : {}) }}>
        <div>
          <div style={s.listDetailTitle}>{list.store.name}</div>
          <div style={s.listDetailMeta}>
            {isOpen ? 'Open' : 'Ordered'} · opened {new Date(list.openedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} by {list.openedBy.name}
            {list.status === 'CLOSED' && list.closedAt && ` · ordered ${new Date(list.closedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`}
            {list.status === 'CLOSED' && (list.deliveryCheckedAt ? ' · delivery checked' : ordered > 0 ? ' · delivery not checked yet' : '')}
          </div>
          {/* The order day (2026-12-20): HQ can move this one order (a holiday); the store's order days stay */}
          {isOpen && (
            <div style={s.dueRow}>
              {editingDue ? (
                <>
                  <input type="date" style={s.dateInput} value={dueDraft} min={today} max={addDays(today, 90)}
                    onChange={(e) => setDueDraft(e.target.value)} aria-label="Order day for this list" autoFocus />
                  <Button size="sm" variant="primary" disabled={!dueDraft || dueMutation.isPending} onClick={() => dueMutation.mutate(dueDraft)}>
                    {dueMutation.isPending ? 'Saving…' : 'Save'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditingDue(false)}>Cancel</Button>
                </>
              ) : (
                <>
                  <span>{list.dueDate ? <>Order day: <strong style={{ color: '#111827' }}>{dayText(list.dueDate)}</strong></> : 'No order day set for this list'}</span>
                  {dueTone && <Badge tone={dueTone}>{dueTone === 'danger' ? 'Missed' : 'Today'}</Badge>}
                  {isHQ && (
                    <button style={s.linkBtn} onClick={() => { setDueDraft(list.dueDate && list.dueDate >= today ? list.dueDate : today); setEditingDue(true); }}>
                      {list.dueDate ? 'Change' : 'Choose a day'}
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          <div style={s.listDetailStats}>
            <span style={{ color: '#8a5300', fontWeight: 600 }}>{pending} to order</span>
            {ordered  > 0 && <span style={{ color: '#1a7f45', fontWeight: 600 }}>{ordered} ordered</span>}
            {received > 0 && <span style={{ color: '#4f6d8f', fontWeight: 600 }}>{received} received</span>}
            <span style={{ color: TEXT_MUTED }}>{visibleItems.length} total</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button style={s.printBtn} onClick={() => setPrinting(true)}>Print</button>
          {printing && <OrderListPrint list={list as any} onClose={() => setPrinting(false)} />}
          {canClose && isOpen && (
            <button style={s.closeListBtn}
              onClick={() => setConfirmCloseList(true)}
              disabled={closeMutation.isPending}>
              {closeMutation.isPending ? 'Saving…' : 'Mark ordered'}
            </button>
          )}
          {canEdit && receiving && ordered > 0 && (
            <button style={s.closeListBtn} onClick={() => setConfirmDelivery(true)} disabled={deliveryMutation.isPending}>
              {deliveryMutation.isPending ? 'Saving…' : 'Delivery checked'}
            </button>
          )}
        </div>
      </div>

      {/* Standing instructions banner */}
      <div style={s.instructionsBanner}>
        {editingInstructions ? (
          <>
            <textarea
              style={s.instructionsTextarea}
              value={instructionsDraft}
              onChange={e => setInstructionsDraft(e.target.value)}
              maxLength={300}
              placeholder="e.g. Call supplier before ordering dairy"
              autoFocus
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button
                style={s.approveBtn}
                onClick={() => instructionsMutation.mutate(instructionsDraft.trim() || null)}
                disabled={instructionsMutation.isPending}
              >
                {instructionsMutation.isPending ? 'Saving…' : 'Save'}
              </button>
              <button style={s.cancelBtnSm} onClick={() => setEditingInstructions(false)}>Cancel</button>
            </div>
          </>
        ) : (
          <div
            style={{ ...s.instructionsDisplay, cursor: canClose ? 'pointer' : 'default' }}
            onClick={canClose ? () => { setInstructionsDraft(list.store.orderInstructions || ''); setEditingInstructions(true); } : undefined}
          >
            <span style={s.instructionsLabel}>Standing instructions</span>
            <span style={list.store.orderInstructions ? s.instructionsText : s.instructionsEmpty}>
              {list.store.orderInstructions || (canClose ? 'No standing instructions. Click to add.' : 'No standing instructions')}
            </span>
          </div>
        )}
      </div>

      {/* Two columns on a wide screen (adding on the left); one on a phone, the items full width */}
      <div style={{ ...s.detailBody, ...(narrow || !canEdit ? { gridTemplateColumns: '1fr' } : {}) }}>

        {/* Left: Restore items (a closed list) or adding items (an open list) */}
        {canEdit && (
          <div style={narrow ? {} : s.addCol}>
            {list.status === 'CLOSED' && <RestoreItemsPanel list={list} />}
            <QuickAddPanel
              part="add"
              list={list}
              onItemAdded={onListChanged}
              pendingRequests={pendingRequests}
              onRequestReviewed={() => { refetchReqs(); onListChanged(); }}
              canEdit={isOpen}
            />
          </div>
        )}

        {/* Right: staff requests waiting (only when there are some), then the items */}
        <div style={s.itemsCol}>
          {isOpen && (
            <div style={{ marginBottom: pendingRequests.some((r) => r.status === 'PENDING') && canEdit ? 16 : 0 }}>
              <QuickAddPanel
                part="requests"
                list={list}
                onItemAdded={onListChanged}
                pendingRequests={pendingRequests}
                onRequestReviewed={() => { refetchReqs(); onListChanged(); }}
                canEdit={canEdit}
              />
            </div>
          )}
          {grouped.length === 0 ? (
            <div style={s.empty}>
              No items yet.{canEdit && isOpen ? ' Use the panel on the left to add items.' : ''}
            </div>
          ) : (
            grouped.map(([cat, catItems]) => (
              <div key={cat} style={{ marginBottom: 20 }}>
                <div style={s.catHeader}>{cat}</div>
                <div style={s.itemList}>
                  {catItems.map(item => {
                    const pc = PRIORITY_CFG[item.priority];
                    const sc = ITEM_STATUS_CFG[item.status];
                    const acts = canEdit && isOpen;
                    const canReceive = canEdit && (isOpen || receiving);
                    const busy = statusMutation.isPending && statusMutation.variables?.id === item.id;
                    const asked = askInfo(item);
                    const isEditingQty = editingQtyId === item.id;
                    return (
                      <div key={item.id} style={s.itemRow}>
                        <div style={s.itemRowMain}>
                          {/* Where it is: To order, Ordered, Received */}
                          <span style={{ ...s.statusChip, background: sc.bg, color: sc.text, border: `1px solid ${sc.border || 'transparent'}` }}>
                            {sc.label}
                          </span>

                          {/* Item name */}
                          <span style={s.itemRowName}>{item.name}</span>

                          {/* Only Urgent is tagged (a "Normal" tag sat on almost every item) */}
                          {item.priority === 'URGENT' && <span style={{ ...s.priorityPill, background: pc.bg, color: pc.text }}>{pc.label}</span>}

                          {/* The quantity and the buttons stay together (their own line on a phone) */}
                          <span style={s.itemActions}>
                          {/* Qty: click to edit inline */}
                          {isEditingQty ? (
                            <input
                              style={s.qtyEditInput}
                              value={editingQty}
                              onChange={e => setEditingQty(e.target.value)}
                              onBlur={() => saveQty(item)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') saveQty(item);
                                if (e.key === 'Escape') setEditingQtyId(null);
                              }}
                              autoFocus
                              maxLength={40}
                            />
                          ) : (
                            <span
                              style={{
                                ...s.qtyChip,
                                cursor: canEdit && isOpen ? 'pointer' : 'default',
                                color: item.quantity ? '#111827' : '#d5dae1',
                              }}
                              onClick={canEdit && isOpen ? () => { setEditingQtyId(item.id); setEditingQty(item.quantity || ''); } : undefined}
                              title={canEdit && isOpen ? 'Click to edit quantity' : undefined}
                            >
                              {item.quantity || 'qty?'}
                            </span>
                          )}

                          {/* One tap, like the app: Ordered, then Received */}
                          {acts && item.status === 'PENDING' && (
                            <button style={s.stepBtn} disabled={busy} onClick={() => statusMutation.mutate({ id: item.id, status: 'ORDERED' })} aria-label={`Mark ${item.name} ordered`}>Ordered</button>
                          )}
                          {((acts && item.status === 'PENDING') || (canReceive && item.status === 'ORDERED')) && (
                            <button style={{ ...s.stepBtn, ...(item.status === 'ORDERED' ? s.stepBtnMain : {}) }} disabled={busy} onClick={() => statusMutation.mutate({ id: item.id, status: 'RECEIVED' })} aria-label={`Mark ${item.name} received`}>Received</button>
                          )}

                          {/* Remove */}
                          {canEdit && isOpen && (
                            <button style={s.removeBtn}
                              onClick={() => setConfirmRemoveItemId(item.id)}
                              aria-label={`Remove ${item.name}`}>
                              ✕
                            </button>
                          )}
                          </span>
                        </div>

                        {/* Sub-row: notes, who asked (2026-12-20: asks for the same item join it), did not come last time */}
                        {(item.notes || item.source === 'EMPLOYEE_REQUEST' || item.carriedOver) && (
                          <div style={s.itemRowSub}>
                            {item.carriedOver && <span style={s.carriedBadge}>Did not come last time</span>}
                            {asked.count > 0 ? (
                              <span style={s.sourceBadge} title={[item.requestLine, ...(item.askLines ?? [])].filter((a) => a?.request).map((a) => `${a!.request!.submittedBy?.name || 'Staff'}, ${new Date(a!.request!.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}${a!.quantity ? `: ${a!.quantity}` : ''}`).join('\n')}>
                                Asked by {asked.names.join(', ')}{asked.count > 1 ? ` · ${asked.count} times` : ''}{asked.since ? ` · since ${new Date(asked.since).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}
                              </span>
                            ) : item.source === 'EMPLOYEE_REQUEST' && <span style={s.sourceBadge}>Staff request</span>}
                            {asked.customer && <span style={s.customerBadge}>A customer asked</span>}
                            {item.notes && <span>{item.notes}</span>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Tab: Order Lists ─────────────────────────────────────────────────────────

// ─── Order days (2026-12-20) ──────────────────────────────────────────────────

/** Orders due today or missed, and deliveries not checked yet: one line each, with a button to the list */
function OrderDayBanner({ schedule, onOpen }: { schedule: Schedule; onOpen: (listId: string) => void }) {
  const { today } = schedule;
  const due = schedule.stores.filter((st) => st.openList?.dueDate && st.openList.dueDate <= today)
    .sort((a, b) => (a.openList!.dueDate! < b.openList!.dueDate! ? -1 : 1));
  const deliveries = schedule.stores.flatMap((st) => st.awaitingDelivery.map((d) => ({ ...d, store: st.name })));
  if (!due.length && !deliveries.length) return null;
  return (
    <div style={s.dueBanner} role="region" aria-label="Orders due">
      {due.map((st) => {
        const missed = st.openList!.dueDate! < today;
        return (
          <div key={st.id} style={s.dueLine}>
            <Badge tone={missed ? 'danger' : 'warning'}>{missed ? 'Missed' : 'Order day today'}</Badge>
            <span style={s.dueStore}>{st.name}</span>
            <span style={s.dueMeta}>
              {st.openList!.toOrder} item{st.openList!.toOrder !== 1 ? 's' : ''} to order{missed ? ` · was due ${dayText(st.openList!.dueDate!)}` : ''}
            </span>
            <Button size="sm" variant={missed ? 'primary' : 'secondary'} onClick={() => onOpen(st.openList!.id)}>Open list</Button>
          </div>
        );
      })}
      {deliveries.map((d) => (
        <div key={d.listId} style={s.dueLine}>
          <Badge tone="info">Delivery to check</Badge>
          <span style={s.dueStore}>{d.store}</span>
          <span style={s.dueMeta}>ordered {new Date(d.closedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · {d.items} item{d.items !== 1 ? 's' : ''} not ticked Received</span>
          <Button size="sm" onClick={() => onOpen(d.listId)}>Open</Button>
        </div>
      ))}
    </div>
  );
}

/** HQ chooses each store's order days; the store's open list moves to the next of them */
function OrderDaysModal({ schedule, onClose }: { schedule: Schedule; onClose: () => void }) {
  const qc = useQueryClient();
  const [drafts, setDrafts] = useState<Record<string, number[]>>({});
  const save = useMutation({
    mutationFn: ({ storeId, days }: { storeId: string; days: number[] }) => orderListApi.setOrderDays(storeId, days),
    onSuccess: (res, vars) => {
      const due = res?.data?.data?.dueDate as string | null;
      const name = schedule.stores.find((st) => st.id === vars.storeId)?.name ?? 'The store';
      toast.success(due ? `${name}: next order ${dayText(due)}` : `${name}: no order days`);
      setDrafts((d) => { const n = { ...d }; delete n[vars.storeId]; return n; });
      qc.invalidateQueries({ queryKey: ['order-schedule'] });
      qc.invalidateQueries({ queryKey: ['admin-order-lists'] });
      qc.invalidateQueries({ queryKey: ['admin-order-lists-open-check'] });
      qc.invalidateQueries({ queryKey: ['admin-badge-counts'] });
    },
    onError: (err: any) => toast.error(failureMessage(err, 'Could not save the order days')),
  });
  const toggle = (st: ScheduleStore, d: number) => setDrafts((all) => {
    const cur = all[st.id] ?? st.orderDays;
    return { ...all, [st.id]: cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort((a, b) => a - b) };
  });
  return (
    <Modal title="Order days" subtitle="The days HQ orders for each store. On those mornings HQ gets a message, and the store's list shows its order day. One week can be moved on the list itself." onClose={onClose} busy={save.isPending} maxWidth={860}>
      <div style={s.daysTable}>
        {schedule.stores.map((st) => {
          const days = drafts[st.id] ?? st.orderDays;
          const changed = drafts[st.id] !== undefined && drafts[st.id].join() !== st.orderDays.join();
          const next = nextOrderDate(days, schedule.today);
          return (
            <div key={st.id} style={s.daysRow}>
              <div style={s.daysStore}>
                {st.name}
                {!st.isActive && <span style={s.offTag}>switched off</span>}
              </div>
              <div style={s.daysChips} role="group" aria-label={`Order days for ${st.name}`}>
                {WEEKDAYS.map((w, d) => (
                  <Chip key={w} selected={days.includes(d)} onClick={() => toggle(st, d)} aria-label={`${WEEKDAY_NAMES[d]} for ${st.name}`}>{w}</Chip>
                ))}
              </div>
              <div style={s.daysNext}>{next ? `Next: ${dayText(next)}` : 'No order day'}</div>
              <div style={{ width: 70, textAlign: 'right' }}>
                {changed && (
                  <Button size="sm" variant="primary" disabled={save.isPending} onClick={() => save.mutate({ storeId: st.id, days })}>Save</Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

function OrderListsTab({ canEdit, canClose, isHQ }: { canEdit: boolean; canClose: boolean; isHQ: boolean }) {
  const [filterStoreId, setFilterStoreId] = useState('');
  const [editDays, setEditDays] = useState(false);
  const { data: scheduleData } = useQuery({
    queryKey: ['order-schedule'],
    queryFn: () => orderListApi.schedule(),
    refetchInterval: 60_000,
  });
  const schedule: Schedule | null = scheduleData?.data?.data ?? null;
  const today = schedule?.today ?? new Date().toISOString().slice(0, 10);
  const withDays = (schedule?.stores ?? []).filter((st) => st.orderDays.length > 0);
  // Open lists first (2026-11-11, the owner): they are the ones being worked on; "All statuses" shows open and closed in two sections
  const [filterStatus,  setFilterStatus]  = useState('OPEN');
  const [selectedList,  setSelectedList]  = useState<OrderList | null>(null);

  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin-order-lists', filterStoreId, filterStatus],
    queryFn: () => orderListApi.adminGetAll({
      storeId: filterStoreId || undefined,
      status: filterStatus || undefined,
    }),
    refetchInterval: 30000,
  });
  const lists: OrderList[] = data?.data?.data?.lists || [];
  // the stores this person can use (HQ: all; a manager: their own), sent with the lists (2026-11-15)
  const stores: Store[] = data?.data?.data?.stores || [];

  const { data: fullListData, isLoading: fullListLoading, isError: fullListError, refetch: refetchFull } = useQuery({
    queryKey: ['admin-order-list-detail', selectedList?.id],
    queryFn: () => orderListApi.getById(selectedList!.id),
    enabled: !!selectedList,
    refetchInterval: 30000,
  });
  const fullList: OrderList | null = fullListData?.data?.data || null;

  // Independent of filterStoreId/filterStatus: always the true set of currently-open
  // lists, so "which stores need a list opened" is correct no matter what's selected above.
  const { data: openCheckData } = useQuery({
    queryKey: ['admin-order-lists-open-check'],
    queryFn: () => orderListApi.adminGetAll({ status: 'OPEN' }),
    refetchInterval: 30000,
    enabled: canClose,
  });
  const openStoreIds = new Set((openCheckData?.data?.data?.lists || []).map((l: OrderList) => l.store.id));
  const storesMissingOpenList = canClose ? stores.filter(st => !openStoreIds.has(st.id)) : [];

  const refresh = () => { refetch(); setSelectedList(null); };

  const openMutation = useMutation({
    mutationFn: (storeId: string) => orderListApi.openList(storeId),
    onSuccess: (res) => {
      toast.success('List opened');
      qc.invalidateQueries({ queryKey: ['admin-order-lists'] });
      qc.invalidateQueries({ queryKey: ['admin-order-lists-open-check'] });
      setSelectedList(res.data?.data ?? null);
    },
    onError: (err: any) => toast.error(err.response?.data?.error || 'Failed to open list'),
  });

  if (selectedList) {
    return fullListLoading ? (
      <CardSkeleton count={2} />
    ) : fullListError ? (
      <ErrorState message="Failed to load this order list." onRetry={refetchFull} />
    ) : (
      <OrderListDetail
        list={fullList!}
        canEdit={canEdit}
        canClose={canClose}
        onBack={() => setSelectedList(null)}
        onListChanged={() => { refetch(); refetchFull(); }}
        today={today}
        orderDays={schedule?.stores.find((st) => st.id === fullList?.store.id)?.orderDays ?? []}
        isHQ={isHQ}
      />
    );
  }

  return (
    <div>
      {schedule && <OrderDayBanner schedule={schedule} onOpen={(id) => setSelectedList({ id } as OrderList)} />}
      {editDays && schedule && <OrderDaysModal schedule={schedule} onClose={() => setEditDays(false)} />}
      {schedule && (
        <div style={s.daysBar}>
          <span style={s.daysBarLabel}>Order days</span>
          {withDays.length === 0 ? (
            <span style={{ color: TEXT_MUTED }}>None set yet{isHQ ? '. Set them to get a message on each order day.' : '.'}</span>
          ) : withDays.map((st) => (
            <span key={st.id} style={s.daysBarItem}>
              <strong>{st.name}</strong> {daysText(st.orderDays)}
              {st.openList?.dueDate && <span style={{ color: TEXT_MUTED }}> · next {dayText(st.openList.dueDate)}</span>}
            </span>
          ))}
          {isHQ && <Button size="sm" style={{ marginLeft: 'auto' }} onClick={() => setEditDays(true)}>Set order days</Button>}
        </div>
      )}
      {storesMissingOpenList.length > 0 && (
        <div style={s.missingBanner}>
          <div style={s.missingBannerLabel}>
            {storesMissingOpenList.length} store{storesMissingOpenList.length !== 1 ? 's' : ''} with no open list
          </div>
          <div style={s.missingChips}>
            {storesMissingOpenList.map(st => (
              <button
                key={st.id}
                style={s.missingChip}
                onClick={() => openMutation.mutate(st.id)}
                disabled={openMutation.isPending}
              >
                + {st.name}
              </button>
            ))}
          </div>
        </div>
      )}
      <div style={s.filters}>
        <select style={s.filterSelect} aria-label="Store" value={filterStoreId} onChange={e => setFilterStoreId(e.target.value)}>
          <option value="">All stores</option>
          {stores.map(st => <option key={st.id} value={st.id}>{st.name}</option>)}
        </select>
        <select style={s.filterSelect} aria-label="Status" value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="OPEN">Open</option>
          <option value="CLOSED">Ordered</option>
        </select>
        <button style={s.refreshBtn} onClick={() => refetch()}>↺ Refresh</button>
        {canClose && (
          <button
            style={{ ...s.openListBtn, ...(!filterStoreId || openMutation.isPending ? s.openListBtnDim : {}) }}
            onClick={() => filterStoreId && openMutation.mutate(filterStoreId)}
            disabled={!filterStoreId || openMutation.isPending}
          >
            {openMutation.isPending ? 'Opening…' : !filterStoreId ? 'Choose a store first' : '+ Open list'}
          </button>
        )}
      </div>

      {isError ? (
        <ErrorState onRetry={refetch} />
      ) : isLoading ? (
        <CardSkeleton count={4} />
      ) : lists.length === 0 && filterStatus === 'CLOSED' ? (
        <div style={s.empty}>No ordered lists yet.</div>
      ) : (() => {
        // One card per list; with "All statuses" the open ones and the closed ones each under their own heading
        const card = (list: OrderList) => {
            const isOpen    = list.status === 'OPEN';
            const itemCount = list._count?.items ?? list.items?.length ?? 0;
            const pending   = list.items?.filter(i => i.status === 'PENDING').length ?? 0;
            const ordered   = list.items?.filter(i => i.status === 'ORDERED').length ?? 0;
            const received  = list.items?.filter(i => i.status === 'RECEIVED').length ?? 0;
            return (
              <div key={list.id} style={{ ...s.listCard, background: isOpen ? '#fff' : '#f7f8fa' }}
                onClick={() => setSelectedList(list)}
                role="button" tabIndex={0}
                aria-label={`Open list ${list.name} for ${list.store?.name}`}
                onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && setSelectedList(list)}>
                <div style={s.listCardTop}>
                  <span style={{ ...s.statusPill, background: isOpen ? '#edf7f0' : '#f1f3f6', color: isOpen ? '#1a7f45' : '#5a6472' }}>
                    {isOpen ? '● Open' : '✓ Ordered'}
                  </span>
                  {isOpen && list.dueDate && (
                    <Badge tone={list.dueDate < today ? 'danger' : list.dueDate === today ? 'warning' : 'neutral'}>
                      {list.dueDate < today ? `Missed ${dayText(list.dueDate)}` : list.dueDate === today ? 'Order day today' : `Order day ${dayText(list.dueDate)}`}
                    </Badge>
                  )}
                  <span style={s.listCardDate}>
                    {new Date(list.openedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                  </span>
                </div>
                {/* The store big; the date is on the line above (the list's own name repeated the two) */}
                <div style={s.listCardName}>{list.store?.name}</div>
                <div style={s.listCardStats}>
                  {itemCount === 0 ? <span style={{ color: TEXT_MUTED }}>No items yet</span> : <>
                    <span style={{ color: '#8a5300' }}>{pending} to order</span>
                    <span style={{ color: '#1a7f45' }}>{ordered} ordered</span>
                    <span style={{ color: '#4f6d8f' }}>{received} received</span>
                  </>}
                </div>
              </div>
            );
        };
        const openLists = lists.filter((l) => l.status === 'OPEN');
        const closedLists = lists.filter((l) => l.status !== 'OPEN')
          .sort((a, b) => new Date(b.closedAt ?? b.openedAt).getTime() - new Date(a.closedAt ?? a.openedAt).getTime());
        const section = (title: string, items: OrderList[], empty: string) => (
          <section style={{ marginBottom: 22 }} aria-label={title}>
            <h3 style={s.sectionHead}>{title} <span style={s.sectionCount}>{items.length}</span></h3>
            {items.length === 0
              ? <div style={{ ...s.empty, padding: 18 }}>{empty}</div>
              : <div style={s.listsGrid}>{items.map(card)}</div>}
          </section>
        );
        return (
          <>
            {filterStatus !== 'CLOSED' && section('Open lists', openLists, canClose ? 'No open list. Open one with a store button above, or choose a store and "+ Open list".' : 'No open list right now.')}
            {filterStatus !== 'OPEN' && section('Ordered lists', closedLists, 'No ordered lists yet.')}
          </>
        );
      })()}
    </div>
  );
}

// ─── Tab: Categories ──────────────────────────────────────────────────────────

function CategoriesTab() {
  const qc = useQueryClient();
  const [filterStatus, setFilterStatus] = useState('PENDING');
  const [editingId,    setEditingId]    = useState<string | null>(null);
  const [editName,     setEditName]     = useState('');
  const [approvingId,  setApprovingId]  = useState<string | null>(null);
  const [approveEdit,  setApproveEdit]  = useState('');
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['order-categories-admin', filterStatus],
    queryFn: () => orderCategoriesApi.adminGetAll(filterStatus || undefined),
  });
  const categories: OrderCategory[] = data?.data?.data || [];

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: object }) => orderCategoriesApi.adminUpdate(id, data),
    onSuccess: (_r, vars: any) => {
      const wasApprove = (vars.data as any).status === 'APPROVED';
      toast.success(wasApprove ? 'Category approved: all list items updated' : 'Category updated');
      qc.invalidateQueries({ queryKey: ['order-categories-admin'] });
      setEditingId(null);
      setApprovingId(null);
    },
    onError: (err: any) => toast.error(failureMessage(err, 'Failed to update')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => orderCategoriesApi.adminDelete(id),
    onSuccess: () => { toast.success('Category deleted'); qc.invalidateQueries({ queryKey: ['order-categories-admin'] }); },
    onError: (err: any) => toast.error(failureMessage(err, 'Failed to delete')),
  });

  const pendingCount = categories.filter(c => c.status === 'PENDING').length;

  const openApprove = (cat: OrderCategory) => {
    setApprovingId(cat.id);
    setApproveEdit(cat.name);
    setEditingId(null);
  };

  const confirmApprove = (id: string) => {
    if (!approveEdit.trim()) return;
    updateMutation.mutate({ id, data: { name: approveEdit.trim(), status: 'APPROVED' } });
  };

  return (
    <div>
      <ConfirmModal
        open={!!confirmDeleteCatId}
        title="Delete this category?"
        message="This category will be permanently removed."
        confirmLabel="Delete"
        danger
        onConfirm={() => { if (confirmDeleteCatId) deleteMutation.mutate(confirmDeleteCatId); setConfirmDeleteCatId(null); }}
        onCancel={() => setConfirmDeleteCatId(null)}
      />
      <div style={s.filters}>
        <select style={s.filterSelect} aria-label="Status" value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </select>
        <button style={s.refreshBtn} onClick={() => refetch()}>↺ Refresh</button>
        {pendingCount > 0 && (
          <span style={s.pendingBadge}>{pendingCount} awaiting review</span>
        )}
      </div>

      {pendingCount > 0 && (
        <div style={s.approveHint}>
          When approving, you can edit the name to fix typos. The correction will automatically apply to every item on every list.
        </div>
      )}

      {isError ? (
        <ErrorState onRetry={refetch} />
      ) : isLoading ? (
        <CardSkeleton count={4} />
      ) : categories.length === 0 ? (
        <div style={s.empty}>No categories found.</div>
      ) : (
        <div style={s.catTable}>
          <div style={s.catTableHead}>
            <span>Category name</span>
            <span>Uses</span>
            <span>Status</span>
            <span>Actions</span>
          </div>
          {categories.map(cat => {
            const cfg = CAT_STATUS_CFG[cat.status];
            const isApproving = approvingId === cat.id;
            const isEditing   = editingId === cat.id;
            return (
              <div key={cat.id} style={{ ...s.catTableRow, ...(cat.status === 'PENDING' ? { background: '#fdf6e8' } : {}) }}>
                {isApproving ? (
                  <div style={s.editRow}>
                    <input style={{ ...s.input, flex: 1, borderColor: '#1a7f45' }}
                      value={approveEdit} onChange={e => setApproveEdit(e.target.value)} maxLength={80} autoFocus />
                  </div>
                ) : isEditing ? (
                  <div style={s.editRow}>
                    <input style={{ ...s.input, flex: 1 }} value={editName} onChange={e => setEditName(e.target.value)} maxLength={80} autoFocus />
                    <button style={s.saveBtnSm} onClick={() => updateMutation.mutate({ id: cat.id, data: { name: editName } })}
                      disabled={updateMutation.isPending || !editName.trim()}>Save</button>
                    <button style={s.cancelBtnSm} onClick={() => setEditingId(null)}>Cancel</button>
                  </div>
                ) : (
                  <span style={s.catName}>
                    {cat.name}
                    {cat.storeId && <span style={s.storeTag}>store-specific</span>}
                  </span>
                )}

                <span style={s.catUses}>{cat.usageCount}</span>
                <span style={{ ...s.statusPill, background: cfg.bg, color: cfg.text, border: `1px solid ${cfg.border}` }}>
                  {cfg.label}
                </span>

                <div style={s.catActions}>
                  {isApproving ? (
                    <>
                      <button style={s.approveBtn} onClick={() => confirmApprove(cat.id)}
                        disabled={updateMutation.isPending || !approveEdit.trim()}>
                        {updateMutation.isPending ? '…' : approveEdit.trim() !== cat.name ? 'Approve and rename' : 'Approve'}
                      </button>
                      <button style={s.cancelBtnSm} onClick={() => setApprovingId(null)}>Cancel</button>
                    </>
                  ) : (
                    <>
                      {(cat.status === 'PENDING' || cat.status === 'REJECTED') && (
                        <button style={s.approveBtn} onClick={() => openApprove(cat)} disabled={updateMutation.isPending}>
                          {cat.status === 'REJECTED' ? 'Re-approve' : 'Approve…'}
                        </button>
                      )}
                      {cat.status !== 'REJECTED' && (
                        <button style={s.rejectBtnSm}
                          onClick={() => updateMutation.mutate({ id: cat.id, data: { status: 'REJECTED' } })}
                          disabled={updateMutation.isPending}>Reject</button>
                      )}
                      <button style={s.editBtnSm}
                        onClick={() => { setEditingId(cat.id); setEditName(cat.name); setApprovingId(null); }}>
                        Rename
                      </button>
                      <button style={s.deleteBtnSm}
                        onClick={() => setConfirmDeleteCatId(cat.id)}
                        disabled={deleteMutation.isPending}>Delete</button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function OrderListPage() {
  const { user } = useAuthStore();
  const [tab, setTab] = useState<'lists' | 'categories'>('lists');

  const isDevAdmin     = user?.role === 'DEV_ADMIN';
  // HQ and store managers act on lists here too (2026-11-15; only the developer could before); the server keeps a manager to their stores
  const canEdit        = user?.role === 'DEV_ADMIN' || user?.role === 'SUPER_ADMIN' || user?.role === 'STORE_MANAGER';
  const canClose       = canEdit;

  // Same source of truth as the sidebar's own "Order list" badge, shown
  // here too so the Categories tab isn't a blank guess when that badge
  // pointed you at this page.
  const { data: categoriesPendingData } = useQuery({
    queryKey: ['categories-pending-count'],
    queryFn: () => orderCategoriesApi.getPendingCount(),
    enabled: isDevAdmin,
  });
  const categoriesPendingCount: number = categoriesPendingData?.data?.data?.count ?? 0;

  return (
    <Page>
      <PageHeader
        title="Order list"
        description={user?.role === 'STORE_MANAGER' ? "Your store's order list: staff asks land here, add items, mark the order placed, tick what came." : "Each store's order list: staff asks land here on their own. On the order day, check the list, mark it ordered, then tick what came."}
      />
      {/* Tabs only when there is a second one to switch to */}
      {isDevAdmin && (
        <Tabs
          asButtons
          ariaLabel="Order list view"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'lists', label: 'Order lists' },
            { value: 'categories' as const, label: 'Categories', count: categoriesPendingCount > 0 ? categoriesPendingCount : undefined },
          ]}
        />
      )}

      <div style={s.tabContent}>
        {tab === 'lists'      && <OrderListsTab canEdit={canEdit} canClose={canClose} isHQ={user?.role === 'DEV_ADMIN' || user?.role === 'SUPER_ADMIN'} />}
        {tab === 'categories' && isDevAdmin && <CategoriesTab />}
      </div>
    </Page>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s: Record<string, React.CSSProperties> = {
  tabContent: {},

  filters:      { display: 'flex', gap: 10, alignItems: 'center', marginBottom: 20, flexWrap: 'wrap' },
  filterSelect: { padding: '8px 12px', borderRadius: 8, border: '1.5px solid #e4e7ec', fontSize: 14, color: '#374151', background: '#fff', cursor: 'pointer' },
  refreshBtn:   { padding: '8px 14px', borderRadius: 8, border: '1.5px solid #e4e7ec', fontSize: 14, color: '#5a6472', background: '#fff', cursor: 'pointer' },
  pendingBadge: { padding: '4px 12px', borderRadius: 20, background: '#fdf6e8', color: '#8a5300', fontSize: 14, fontWeight: 700 },
  approveHint:  { background: '#ECFDF5', border: '1px solid #c8e6d2', borderRadius: 10, padding: '10px 16px', fontSize: 14, color: '#17663a', marginBottom: 16, lineHeight: 1.5 },

  missingBanner:      { background: '#fdf6e8', border: '1px solid #f1dcaf', borderRadius: 10, padding: '12px 16px', marginBottom: 16 },
  missingBannerLabel: { fontSize: 14, fontWeight: 700, color: '#8a5300', marginBottom: 10 },
  missingChips:       { display: 'flex', gap: 8, flexWrap: 'wrap' as const },
  missingChip:        { padding: '6px 12px', borderRadius: 8, background: '#fff', border: '1.5px solid #8a5300', color: '#8a5300', fontSize: 13, fontWeight: 700, cursor: 'pointer' },

  loading: { padding: 40, textAlign: 'center', color: TEXT_MUTED, fontSize: 14 },
  empty:   { padding: 40, textAlign: 'center', color: TEXT_MUTED, fontSize: 14 },

  // Lists grid
  sectionHead: { display: 'flex', alignItems: 'center', gap: 8, margin: '6px 0 10px', fontSize: 13, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.05em', color: '#374151' },
  sectionCount: { fontSize: 12, fontWeight: 700, color: '#5a6472', background: '#eef1f5', borderRadius: 999, padding: '1px 8px', letterSpacing: 0 },
  listsGrid:    { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16 },
  listCard:     { background: '#fff', borderRadius: 12, padding: 16, cursor: 'pointer', transition: 'box-shadow 0.2s', boxShadow: '0 1px 2px rgba(16, 24, 40, 0.05)', border: '1px solid #e4e7ec' },
  listCardTop:  { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  listCardName: { fontSize: 15, fontWeight: 700, color: '#111827', marginBottom: 4 },
  listCardStore:{ fontSize: 14, color: '#5a6472', marginBottom: 8 },
  listCardDate: { fontSize: 13, color: TEXT_MUTED },
  listCardStats:{ display: 'flex', gap: 12, fontSize: 14, flexWrap: 'wrap' },
  statusPill:   { padding: '3px 10px', borderRadius: 20, fontSize: 13, fontWeight: 600 },

  // Detail view
  breadcrumb:    { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 },
  breadcrumbBtn: { background: 'none', border: 'none', color: PRIMARY, fontWeight: 600, cursor: 'pointer', fontSize: 14, padding: 0 },
  breadcrumbSep: { color: '#d5dae1' },
  breadcrumbCur: { fontSize: 14, color: '#5a6472' },

  listDetailHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginBottom: 24, padding: '20px', background: '#fff', borderRadius: 12, boxShadow: '0 1px 2px rgba(16, 24, 40, 0.05)', border: '1px solid #e4e7ec' },
  listDetailTitle:  { fontSize: 20, fontWeight: 700, color: '#111827', marginBottom: 4 },
  listDetailMeta:   { fontSize: 14, color: '#5a6472', marginBottom: 8 },
  listDetailStats:  { display: 'flex', gap: 16, fontSize: 14 },

  printBtn:    { padding: '8px 16px', borderRadius: 8, border: '1.5px solid #e4e7ec', background: '#fff', color: '#5a6472', fontWeight: 600, fontSize: 14, cursor: 'pointer' },
  closeListBtn:{ padding: '8px 16px', borderRadius: 8, background: '#1D3557', border: 'none', color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer' },
  instructionsBanner:  { background: '#f7f8fa', border: '1px solid #e4e7ec', borderRadius: 10, padding: '12px 16px', marginBottom: 16 },
  instructionsDisplay: { display: 'flex', flexDirection: 'column' as const, gap: 4 },
  instructionsLabel:   { fontSize: 12, fontWeight: 700, color: '#5a6472', textTransform: 'uppercase' as const, letterSpacing: 0.4 },
  instructionsText:    { fontSize: 14, color: '#111827', lineHeight: 1.5 },
  instructionsEmpty:   { fontSize: 14, color: TEXT_MUTED, fontStyle: 'italic' as const },
  instructionsTextarea:{ width: '100%', minHeight: 60, padding: '8px 10px', borderRadius: 8, border: '1.5px solid #e4e7ec', fontSize: 14, fontFamily: 'inherit', resize: 'vertical' as const },
  openListBtn:   { padding: '8px 14px', borderRadius: 8, background: '#1D3557', border: 'none', color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer' },
  openListBtnDim:{ opacity: 0.5, cursor: 'not-allowed' },

  // Two-column detail layout
  detailBody: { display: 'grid', gridTemplateColumns: '340px 1fr', gap: 20, alignItems: 'start' },
  itemsCol:   { minWidth: 0 },
  addCol:     { position: 'sticky' as const, top: 20 },

  // Item list
  catHeader: { fontSize: 12, fontWeight: 700, color: TEXT_MUTED, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8, paddingLeft: 4 },
  itemList:  { display: 'flex', flexDirection: 'column', gap: 4 },
  itemRow:   { background: '#fff', borderRadius: 8, padding: '12px 16px', border: '1px solid #e4e7ec' },
  itemRowMain: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' as const },
  itemRowSub:  { display: 'flex', gap: 10, marginTop: 4, paddingLeft: 4, fontSize: 12, color: TEXT_MUTED, flexWrap: 'wrap' as const },
  itemRowName: { flex: 1, fontSize: 14, fontWeight: 600, color: '#111827', minWidth: 80 },

  statusChip: { padding: '3px 10px', borderRadius: 20, fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap' as const, transition: 'opacity 0.1s', flexShrink: 0 },
  qtyChip:    { padding: '3px 10px', borderRadius: 6, fontSize: 13, background: '#f7f8fa', border: '1px solid #e4e7ec', whiteSpace: 'nowrap' as const, flexShrink: 0 },
  qtyEditInput: { width: 90, padding: '3px 8px', borderRadius: 6, border: '1.5px solid #3c6e8f', fontSize: 13, outline: 'none' },
  priorityPill: { padding: '3px 10px', borderRadius: 20, fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap' as const, flexShrink: 0 },
  itemActions:  { display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto', flexWrap: 'nowrap' as const },
  stepBtn:      { padding: '5px 12px', borderRadius: 8, border: '1.5px solid #d3dcea', background: '#fff', color: '#1D3557', fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' as const, flexShrink: 0 },
  stepBtnMain:  { background: '#1D3557', borderColor: '#1D3557', color: '#fff' },
  removeBtn:    { background: 'none', border: 'none', color: '#d5dae1', cursor: 'pointer', fontSize: 14, lineHeight: 1, padding: '2px 4px', borderRadius: 4 },
  sourceBadge:  { fontSize: 12, color: '#1a7f45', background: '#edf7f0', padding: '2px 6px', borderRadius: 4, fontWeight: 500 },
  customerBadge:{ fontSize: 12, color: '#1D3557', background: '#eef2f7', padding: '2px 6px', borderRadius: 4, fontWeight: 600 },
  carriedBadge: { fontSize: 12, color: '#c42130', background: '#fdf2f2', padding: '2px 6px', borderRadius: 4, fontWeight: 600 },

  // Order days (2026-12-20)
  dueRow:     { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' as const, fontSize: 14, color: '#5a6472', marginBottom: 8 },
  dateInput:  { padding: '5px 8px', borderRadius: 6, border: '1.5px solid #d3dcea', fontSize: 14, fontFamily: 'inherit' },
  linkBtn:    { background: 'none', border: 'none', padding: 0, color: PRIMARY, fontWeight: 700, fontSize: 14, cursor: 'pointer', textDecoration: 'underline' },
  dueBanner:  { background: '#fff', border: '1px solid #e4e7ec', borderLeft: '4px solid #c42130', borderRadius: 10, padding: '10px 14px', marginBottom: 14, display: 'flex', flexDirection: 'column' as const, gap: 8 },
  dueLine:    { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' as const },
  dueStore:   { fontWeight: 700, fontSize: 14, color: '#111827' },
  dueMeta:    { fontSize: 13, color: '#5a6472', flex: 1, minWidth: 160 },
  daysBar:    { display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' as const, background: '#f7f8fa', border: '1px solid #e4e7ec', borderRadius: 10, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: '#374151' },
  daysBarLabel: { fontSize: 12, fontWeight: 800, color: '#1D3557', textTransform: 'uppercase' as const, letterSpacing: '.05em' },
  daysBarItem:  { whiteSpace: 'nowrap' as const },
  daysTable:  { display: 'flex', flexDirection: 'column' as const, gap: 2, maxHeight: '60vh', overflowY: 'auto' as const },
  daysRow:    { display: 'flex', alignItems: 'center', gap: 12, padding: '8px 4px', borderBottom: '1px solid #f1f3f6', flexWrap: 'wrap' as const },
  daysStore:  { width: 180, fontWeight: 700, fontSize: 14, color: '#111827', display: 'flex', flexDirection: 'column' as const },
  offTag:     { fontSize: 11, fontWeight: 600, color: TEXT_MUTED },
  daysChips:  { display: 'flex', gap: 4, flexWrap: 'wrap' as const },
  daysNext:   { flex: 1, minWidth: 110, fontSize: 13, color: '#5a6472' },

  // Category table
  catTable:     { background: '#fff', borderRadius: 12, border: '1px solid #e4e7ec', overflow: 'hidden' },
  catTableHead: { display: 'grid', gridTemplateColumns: '1fr 80px 130px 1fr', gap: 0, padding: '12px 16px', background: '#f7f8fa', fontSize: 13, fontWeight: 700, color: '#5a6472', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid #e4e7ec' },
  catTableRow:  { display: 'grid', gridTemplateColumns: '1fr 80px 130px 1fr', gap: 0, padding: '12px 16px', borderBottom: '1px solid #f1f3f6', alignItems: 'center' },
  catName:      { fontSize: 14, fontWeight: 600, color: '#111827', display: 'flex', alignItems: 'center', gap: 8 },
  catUses:      { fontSize: 14, color: '#5a6472' },
  catActions:   { display: 'flex', gap: 6, flexWrap: 'wrap' },
  storeTag:     { fontSize: 12, padding: '2px 6px', borderRadius: 4, background: '#f1f3f6', color: TEXT_MUTED, fontWeight: 500 },

  editRow:     { display: 'flex', alignItems: 'center', gap: 8 },
  approveBtn:  { padding: '5px 12px', borderRadius: 6, background: '#edf7f0', color: '#1a7f45', border: '1px solid #c8e6d2', fontSize: 14, fontWeight: 700, cursor: 'pointer' },
  rejectBtnSm: { padding: '5px 12px', borderRadius: 6, background: '#fdf2f2', color: '#c42130', border: '1px solid #f3cdd1', fontSize: 14, fontWeight: 700, cursor: 'pointer' },
  editBtnSm:   { padding: '5px 10px', borderRadius: 6, background: '#eef2f7', color: '#1D3557', border: '1px solid #d3dcea', fontSize: 14, fontWeight: 600, cursor: 'pointer' },
  deleteBtnSm: { padding: '5px 10px', borderRadius: 6, background: '#f7f8fa', color: TEXT_MUTED, border: '1px solid #e4e7ec', fontSize: 14, fontWeight: 600, cursor: 'pointer' },
  saveBtnSm:   { padding: '5px 12px', borderRadius: 6, background: PRIMARY, color: '#fff', border: 'none', fontSize: 14, fontWeight: 700, cursor: 'pointer' },
  cancelBtnSm: { padding: '5px 10px', borderRadius: 6, background: '#fff', color: '#5a6472', border: '1px solid #e4e7ec', fontSize: 14, cursor: 'pointer' },

  input: { width: '100%', padding: '9px 12px', borderRadius: 8, border: '1.5px solid #e4e7ec', fontSize: 14, color: '#111827', boxSizing: 'border-box' as const },
};

// Quick Add Panel styles
const p: Record<string, React.CSSProperties> = {
  panel:       { background: '#fff', borderRadius: 12, border: '1px solid #e4e7ec', overflow: 'hidden' },
  section:     { padding: '16px', borderBottom: '1px solid #f1f3f6' },
  sectionLabel:{ fontSize: 11, fontWeight: 700, color: TEXT_MUTED, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 },

  nameInput:   { width: '100%', padding: '10px 14px', borderRadius: 8, border: '1.5px solid #e4e7ec', fontSize: 14, color: '#111827', boxSizing: 'border-box' as const, outline: 'none', transition: 'border-color 0.15s' },
  qtyInput:    { flex: 1, padding: '10px 14px', borderRadius: 8, border: '1.5px solid #e4e7ec', fontSize: 14, color: '#111827', outline: 'none', minWidth: 0 },
  addBtn:      { padding: '10px 18px', borderRadius: 8, background: PRIMARY, color: '#fff', border: 'none', fontSize: 14, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' as const, transition: 'opacity 0.15s' },
  addBtnDim:   { opacity: 0.4, cursor: 'not-allowed' },
  hint:        { fontSize: 11, color: '#d5dae1', marginTop: 8 },

  sugg:        { position: 'absolute', top: '100%', left: 0, right: 0, background: '#fff', border: '1.5px solid #e4e7ec', borderTop: 'none', borderRadius: '0 0 8px 8px', zIndex: 10, boxShadow: '0 8px 20px rgba(0,0,0,0.1)', maxHeight: 200, overflowY: 'auto' },
  suggRow:     { padding: '10px 14px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 14, borderBottom: '1px solid #f7f8fa', transition: 'background 0.1s' },
  suggCat:     { fontSize: 12, color: TEXT_MUTED, marginLeft: 8 },

  quickSearchInput: {
    width: '100%', padding: '8px 12px', borderRadius: 8, border: '1.5px solid #e4e7ec',
    fontSize: 13, color: '#111827', boxSizing: 'border-box' as const, outline: 'none', marginBottom: 10,
  },
  quickGridScroll: { maxHeight: 280, overflowY: 'auto' as const, paddingRight: 2 },
  quickGrid:   { display: 'flex', flexDirection: 'column' as const, gap: 6 },
  quickTile:   {
    padding: '9px 12px', borderRadius: 8, border: '1.5px solid #e4e7ec', background: '#f7f8fa',
    cursor: 'pointer', textAlign: 'left' as const, transition: 'all 0.15s',
    display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 13,
  },
  tileName:    { flex: 1, minWidth: 0, fontWeight: 700, color: '#111827', fontSize: 13, whiteSpace: 'nowrap' as const, overflow: 'hidden', textOverflow: 'ellipsis' },
  tileCat:     { flexShrink: 0, fontSize: 11, color: TEXT_MUTED, whiteSpace: 'nowrap' as const, overflow: 'hidden', textOverflow: 'ellipsis' },

  badge:       { padding: '2px 8px', borderRadius: 10, background: '#fdf6e8', color: '#8a5300', fontSize: 12, fontWeight: 700 },

  reqCard:     { borderRadius: 8, border: '1px solid #f1dcaf', background: '#fdf6e8', overflow: 'hidden' },
  reqHead:     { display: 'flex', alignItems: 'center', padding: '12px 14px', cursor: 'pointer', gap: 8 },
  reqName:     { fontSize: 14, fontWeight: 700, color: '#111827' },
  reqMeta:     { fontSize: 12, color: '#5a6472', marginTop: 2 },
  acceptAllBtn:{ padding: '5px 12px', borderRadius: 6, background: '#edf7f0', color: '#1a7f45', border: '1px solid #c8e6d2', fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' as const, flexShrink: 0 },
  reqLines:    { padding: '10px 14px', borderTop: '1px solid #f1dcaf', display: 'flex', flexDirection: 'column', gap: 8 },
  reqLine:     { background: '#fff', borderRadius: 6, border: '1px solid #e4e7ec', padding: '10px 12px' },
  lineBtn:     { flex: 1, padding: '6px 0', borderRadius: 6, border: '1.5px solid #e4e7ec', background: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: '#374151' },
  lineBtnAccept:{ background: '#edf7f0', borderColor: '#1a7f45', color: '#1a7f45' },
  lineBtnReject:{ background: '#fdf2f2', borderColor: '#c42130', color: '#c42130' },
  submitReviewBtn: { width: '100%', marginTop: 4, padding: '9px 0', borderRadius: 8, background: PRIMARY, color: '#fff', border: 'none', fontSize: 14, fontWeight: 700, cursor: 'pointer' },

  restoreRow:    { display: 'flex', alignItems: 'center', padding: '8px 10px', borderRadius: 6, border: '1px solid #e4e7ec', background: '#f7f8fa', cursor: 'pointer' },
  restoreRowSel: { background: '#eef2f7', borderColor: '#d3dcea' },
};
