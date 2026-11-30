import { useEffect, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { catalogApi, storesApi, labelsApi, pdiInvoicesApi } from '../services/api';
import { pointsForPrice, matchReward, GOOD_MATCH, RewardMatchItem } from '../lib/rewardPoints';
import { guessRewardType, rewardTypeForInventory } from '../lib/rewardTypes';
import { useAuthStore } from '../store/authStore';
import ConfirmModal from '../components/ConfirmModal';
import ErrorState from '../components/ErrorState';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/ui/table';
import TableSkeleton from '../components/TableSkeleton';
import { TEXT_MUTED, PRIMARY } from '../lib/theme';
import { Page, PageHeader, Button, HeaderStat, Badge, Chip, Field, Notice } from '../components/kit';
import Modal from '../components/Modal';
import { INPUT } from '../lib/theme';
import { Plus } from 'lucide-react';
import Glyph from '../components/Glyph';
import { useRewardCosts, RewardCostLine } from '../components/items/ItemsMore';

interface CatalogItem {
  id: string;
  chain: string;
  category: string;
  title: string;
  description?: string;
  emoji: string;
  pointsCost: number;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  /** One store's own reward; null = every store (HQ's) */
  storeId?: string | null;
  store?: { id: string; name: string } | null;
  /** false = HQ's reward, shown to a manager read-only */
  canManage?: boolean;
  redeemedTotal?: number;
  redeemed30d?: number;
  /** The Labels catalog item it is: its points follow that item's price (shelf price x 100, rounded up to the next 25) */
  labelId?: string | null;
  label?: { id: string; productName: string; priceText: string | null; category: string | null } | null;
  /** false = points typed by hand: still linked (to see the item), but they no longer follow its price */
  followPrice?: boolean;
  /** true = the type shown is its shelf item's category (server, 2026-11-29) */
  categoryFollowsItem?: boolean;
}
type StoreOption = { id: string; name: string; city?: string };

// The product types customers filter by in the app, named like the inventory's categories (2026-11-29; same order and words as mobile
// constants/rewardCategories.ts). A reward linked to a shelf item follows that item's category (lib/rewardTypes.ts).
const CATEGORY_OPTIONS = [
  { value: 'DRINKS',       label: '🥤 Cold Beverages', desc: 'Inventory: Cold Beverages, Soda, Water, Juice, Drinks, Fountain, Tea, Protein Drinks' },
  { value: 'ENERGY',       label: '⚡ Energy Drinks',  desc: 'Inventory: Energy Drinks' },
  { value: 'COFFEE',       label: '☕ Coffee',         desc: 'Inventory: Coffee, Hot Beverages' },
  { value: 'SNACKS',       label: '🥔 Snacks',         desc: 'Inventory: Snacks, Chips, Protein Bar' },
  { value: 'CANDY',        label: '🍫 Candy',          desc: 'Inventory: Candy, Gum, Mints, Gummies' },
  { value: 'BAKERY',       label: '🍩 Bakery',         desc: 'Inventory: Bakery' },
  { value: 'JERKY',        label: '🥩 Jerky',          desc: 'Inventory: Jerky' },
  { value: 'FROZEN_FOODS', label: '🍨 Frozen',         desc: 'Inventory: Frozen' },
  { value: 'HOT_FOODS',    label: '🌮 Hot Food',       desc: 'Inventory: Hot Food (select locations)' },
  { value: 'GROCERIES',    label: '🛍️ Groceries',      desc: 'Inventory: Groceries, Grocery Staples' },
  { value: 'FRESH_FOODS',  label: '🥗 Fresh Food',     desc: 'Inventory: Fresh Food' },
  { value: 'GAS',          label: '⛽ Gas',            desc: 'Fuel & pump rewards' },
  { value: 'IN_STORE',     label: '🛒 Other',          desc: 'Anything that fits no type above' },
];

const KNOWN_CHAINS = ['Lucky Stop'];

// The points ranges the filter offers (100 pts = $1)
const POINT_BANDS = [
  { key: 'u300', label: 'Under 300 pts ($3)', min: 0, max: 299 },
  { key: '300', label: '300 to 699 pts', min: 300, max: 699 },
  { key: '700', label: '700 to 1,499 pts', min: 700, max: 1499 },
  { key: '1500', label: '1,500 to 2,999 pts', min: 1500, max: 2999 },
  { key: '3000', label: '3,000 pts and up', min: 3000, max: Number.MAX_SAFE_INTEGER },
];
type SortKey = 'low' | 'high' | 'popular' | 'name' | 'newest';

function CatalogModal({
  item,
  isDevAdmin,
  isHQ,
  stores,
  catalog,
  onClose,
  onSave,
  saving,
}: {
  item?: CatalogItem | null;
  isDevAdmin: boolean;
  isHQ: boolean;
  stores: StoreOption[];
  catalog: RewardMatchItem[];
  onClose: () => void;
  onSave: (data: Partial<CatalogItem>) => void;
  saving: boolean;
}) {
  const [chain, setChain]           = useState(item?.chain || 'Lucky Stop');
  const [customChain, setCustomChain] = useState('');
  const [category, setCategory]     = useState(item?.category || 'IN_STORE');
  // A new reward's type is guessed from its name until HQ picks one
  const [categoryPicked, setCategoryPicked] = useState(!!item);
  const [title, setTitle]           = useState(item?.title || '');
  useEffect(() => { if (!categoryPicked) setCategory(guessRewardType(title) ?? 'IN_STORE'); }, [title, categoryPicked]);
  const [description, setDescription] = useState(item?.description || '');
  const [emoji, setEmoji]           = useState(item?.emoji || '🎁');
  const [pointsCost, setPointsCost] = useState(item ? String(item.pointsCost) : '');
  const [sortOrder, setSortOrder]   = useState(item ? String(item.sortOrder) : '0');
  const [isActive, setIsActive]     = useState(item?.isActive ?? true);
  // Where it can be redeemed: every store (HQ only) or one store. A manager's reward is always one of their stores.
  const [storeId, setStoreId]       = useState<string>(item ? (item.storeId ?? '') : isHQ ? '' : (stores[0]?.id ?? ''));
  // The Labels catalog item it is (its points then follow that item's price), found by name
  const [labelId, setLabelId]       = useState<string | null>(item?.labelId ?? null);
  // Linked: the price sets the points until a number of your own is typed (then they stay yours until "Follow the price again")
  const [followPrice, setFollowPrice] = useState<boolean>(item?.followPrice ?? true);
  const [find, setFind]             = useState('');
  const linked = labelId ? catalog.find(c => c.id === labelId) ?? (item?.label && item.label.id === labelId ? item.label : null) : null;
  const linkedPts = linked ? pointsForPrice(linked.priceText) : null;
  // Linked to a shelf item whose category has a reward type: the type is the item's (the server shows it that way too)
  const itemType = rewardTypeForInventory(linked?.category);
  const shownCategory = itemType ?? category;
  const priceDecides = linkedPts != null && followPrice;
  const shownPts = priceDecides ? String(linkedPts) : pointsCost;
  const found = useMemo(() => {
    const q = find.trim().toLowerCase();
    if (q) {
      const qw = q.split(/\s+/);
      return catalog.filter(c => qw.every(w => c.productName.toLowerCase().includes(w))).slice(0, 6);
    }
    return title.trim() && !labelId ? matchReward(title, catalog, 3).filter(m => m.score >= 0.4).map(m => m.item) : [];
  }, [find, catalog, title, labelId]);
  // No shelf label: PDI items by the same words, at their register price (2026-11-08). Picking one sets the points once; they do not
  // follow later price changes, and a number typed over them is the reward's own.
  const [pdiPick, setPdiPick] = useState<{ name: string; price: string; pts: number } | null>(null);
  const pdiQ = find.trim();
  const pdiFound = useQuery({
    queryKey: ['pdi-reward-search', pdiQ, storeId], enabled: !labelId && pdiQ.length >= 2, staleTime: 60_000, retry: false,
    queryFn: () => pdiInvoicesApi.rewardSearch(pdiQ, storeId || undefined).then((r) => (r.data?.data?.items ?? []) as { code: string; name: string; priceText: string; priceStores: number; stores: number }[]),
  });
  const pdiItems = !labelId && pdiQ.length >= 2 ? (pdiFound.data ?? []) : [];
  const pdiNote = !labelId && pdiPick && pointsCost === String(pdiPick.pts) ? pdiPick : null;
  function pickPdi(p: { name: string; priceText: string }) {
    const pts = pointsForPrice(p.priceText);
    if (pts == null) return;
    setFind('');
    if (!title.trim()) setTitle(p.name.slice(0, 60));
    setPointsCost(String(pts));
    setPdiPick({ name: p.name, price: p.priceText, pts });
  }
  function link(c: RewardMatchItem) {
    setLabelId(c.id);
    setFollowPrice(true);
    setFind('');
    if (!title.trim()) setTitle(c.productName.slice(0, 60));
    const pts = pointsForPrice(c.priceText);
    if (pts != null) setPointsCost(String(pts));
  }

  const showCustomChain = isDevAdmin && chain === '__custom__';
  const finalChain = chain === '__custom__' ? customChain.trim() : chain;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const pts = priceDecides ? linkedPts! : parseInt(pointsCost, 10);
    if (!title.trim()) { toast.error('Title is required'); return; }
    if (isNaN(pts) || pts <= 0) { toast.error('Enter a valid points cost'); return; }
    if (!finalChain) { toast.error('Company name is required'); return; }
    if (!isHQ && !storeId) { toast.error('Pick which of your stores this reward is for'); return; }
    onSave({
      chain: finalChain,
      category: shownCategory,
      title: title.trim(),
      description: description.trim(),
      emoji: emoji.trim() || '🎁',
      pointsCost: pts,
      sortOrder: parseInt(sortOrder) || 0,
      isActive,
      storeId: storeId || null,
      labelId,
      followPrice: labelId ? followPrice : true,
    });
  }

  return (
    <Modal title={item ? 'Edit reward' : 'New reward'} subtitle="Customers redeem rewards with their points." onClose={onClose} busy={saving} maxWidth={620}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Company selector - DevAdmin sees all options; SuperAdmin locked to Lucky Stop */}
        <Field label="Company / store chain" htmlFor="reward-chain">
          {isDevAdmin ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <select id="reward-chain" className="ui-input" style={INPUT} value={chain} onChange={e => setChain(e.target.value)}>
                {KNOWN_CHAINS.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
                <option value="__custom__">+ Add new company…</option>
              </select>
              {showCustomChain && (
                <input className="ui-input" style={INPUT} aria-label="New company name" value={customChain}
                  onChange={e => setCustomChain(e.target.value)} placeholder="e.g. Shell Express" autoFocus />
              )}
            </div>
          ) : (
            <div id="reward-chain" style={{ ...INPUT, background: '#f7f8fa', color: '#5a6472' }}>Lucky Stop</div>
          )}
        </Field>

        <Field label="Where it can be redeemed" htmlFor="reward-store"
          hint={storeId ? 'Only at this store. Other stores refuse it and say where it can be used.' : 'At every store.'}>
          <select id="reward-store" className="ui-input" style={INPUT} value={storeId} onChange={e => setStoreId(e.target.value)}>
            {isHQ && <option value="">Every store</option>}
            {!isHQ && stores.length > 1 && !storeId && <option value="">Pick one of your stores</option>}
            {stores.map(st => <option key={st.id} value={st.id}>{st.name}{st.city ? `, ${st.city}` : ''}</option>)}
          </select>
        </Field>

        <Field label="Catalog item (sets the points from its price)" htmlFor="reward-label"
          hint={linked ? undefined : 'Pick the item from Labels and the points follow its shelf price: price x 100, rounded up to the next 25. No label? Items from PDI show too: picking one starts the points from its register price. Or set the points by hand (a fountain drink, coffee).'}>
          {linked ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '8px 10px', borderRadius: 8, background: '#eef2f7', border: '1px solid #d5dde8' }} data-testid="reward-linked">
              <span style={{ fontWeight: 700, color: '#111827' }}>{linked.productName}</span>
              <span style={{ color: '#374151' }}>{linked.priceText ? `$${linked.priceText} = ${linkedPts!.toLocaleString()} pts` : 'no price yet: set the points by hand'}</span>
              <span style={{ flex: 1 }} />
              <Button size="sm" onClick={() => { setPointsCost(shownPts); setLabelId(null); setFollowPrice(true); }}>Unlink</Button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <input id="reward-label" className="ui-input" style={INPUT} value={find} onChange={e => setFind(e.target.value)} placeholder="Type to find the item, e.g. Coca Cola 20oz" autoComplete="off" />
              {found.length > 0 && (
                <div role="listbox" aria-label="Catalog items" style={{ display: 'flex', flexDirection: 'column', border: '1px solid #e4e7ec', borderRadius: 8, overflow: 'hidden' }}>
                  {!find.trim() && <div style={{ fontSize: 12, color: TEXT_MUTED, padding: '6px 10px', background: '#f7f8fa' }}>Looks like</div>}
                  {found.map(c => (
                    <button key={c.id} type="button" role="option" aria-selected={false} onClick={() => link(c)}
                      style={{ display: 'flex', gap: 8, padding: '7px 10px', border: 'none', borderTop: '1px solid #f0f2f5', background: '#fff', cursor: 'pointer', textAlign: 'left', fontSize: 14 }}>
                      <span style={{ flex: 1, color: '#111827' }}>{c.productName}</span>
                      <span style={{ color: TEXT_MUTED }}>{c.priceText ? `$${c.priceText} = ${pointsForPrice(c.priceText)!.toLocaleString()} pts` : 'no price'}</span>
                    </button>
                  ))}
                </div>
              )}
              {pdiItems.length > 0 && (
                <div role="listbox" aria-label="PDI items" style={{ display: 'flex', flexDirection: 'column', border: '1px solid #e4e7ec', borderRadius: 8, overflow: 'hidden' }}>
                  <div style={{ fontSize: 12, color: TEXT_MUTED, padding: '6px 10px', background: '#f7f8fa' }}>No shelf label? From PDI, at the register price</div>
                  {pdiItems.map(p => (
                    <button key={p.code} type="button" role="option" aria-selected={false} onClick={() => pickPdi(p)}
                      style={{ display: 'flex', gap: 8, padding: '7px 10px', border: 'none', borderTop: '1px solid #f0f2f5', background: '#fff', cursor: 'pointer', textAlign: 'left', fontSize: 14 }}>
                      <span style={{ flex: 1, color: '#111827' }}>{p.name}</span>
                      <span style={{ color: TEXT_MUTED }}>${p.priceText} = {pointsForPrice(p.priceText)!.toLocaleString()} pts</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </Field>

        <div>
          <div style={{ fontSize: 13, fontWeight: 600, color: '#374151', marginBottom: 6 }}>Category <span style={{ fontWeight: 400, color: TEXT_MUTED }}>{itemType ? `(follows its item: ${linked?.category})` : `(customers filter by it in the app${categoryPicked ? '' : '; picked from the name'})`}</span></div>
          <div role="radiogroup" aria-label="Category" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {CATEGORY_OPTIONS.map(opt => (
              <Chip key={opt.value} role="radio" selected={shownCategory === opt.value} disabled={!!itemType && shownCategory !== opt.value} onClick={() => { setCategory(opt.value); setCategoryPicked(true); }} title={opt.desc}>
                {opt.label}
              </Chip>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr', gap: 12 }}>
          <Field label="Emoji" htmlFor="reward-emoji" hint="Shown to customers">
            <input id="reward-emoji" className="ui-input" style={{ ...INPUT, textAlign: 'center', fontSize: 20 }} value={emoji}
              onChange={e => setEmoji(e.target.value)} maxLength={4} />
          </Field>
          <Field label="Item title" htmlFor="reward-title" required>
            <input id="reward-title" className="ui-input" style={INPUT} value={title} onChange={e => setTitle(e.target.value)}
              placeholder="e.g. Free Fountain Drink" autoFocus={!isDevAdmin} maxLength={60} />
          </Field>
        </div>

        <Field label="Description (optional)" htmlFor="reward-desc">
          <input id="reward-desc" className="ui-input" style={INPUT} value={description} onChange={e => setDescription(e.target.value)}
            placeholder="e.g. Any size fountain drink" maxLength={200} />
        </Field>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
          <Field label="Points cost" htmlFor="reward-points" required
            hint={priceDecides ? `Follows the price of ${linked!.productName}. Type your own number to set it yourself.`
              : linkedPts != null ? <>Your own points ({`$${(parseInt(pointsCost || '0') / 100).toFixed(2)}`} value). The price makes {linkedPts.toLocaleString()} pts. <button type="button" onClick={() => setFollowPrice(true)} style={{ background: 'none', border: 'none', padding: 0, color: PRIMARY, fontWeight: 600, cursor: 'pointer', fontSize: 'inherit' }}>Follow the price again</button></>
              : pdiNote ? `Points from register price $${pdiNote.price} (PDI). They stay as they are if the price changes; type your own number to change them.`
              : `= $${(parseInt(pointsCost || '0') / 100).toFixed(2)} value`}>
            <input id="reward-points" className="ui-input" style={INPUT}
              value={shownPts} onChange={e => { setPointsCost(e.target.value); if (linkedPts != null) setFollowPrice(false); }}
              placeholder="e.g. 400" type="number" min={1} />
          </Field>
          <Field label="Sort order" htmlFor="reward-sort" hint="Customers always see rewards from the fewest points to the most; this number only orders rewards with the same points (lower first)">
            <input id="reward-sort" className="ui-input" style={INPUT} value={sortOrder} onChange={e => setSortOrder(e.target.value)} type="number" min={0} placeholder="0" />
          </Field>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: 14, color: '#111827' }}>
          <input type="checkbox" checked={isActive} onChange={e => setIsActive(e.target.checked)} style={{ width: 16, height: 16, accentColor: PRIMARY }} />
          Active (visible to customers)
        </label>

        {!isHQ && <Notice tone="info" style={{ fontSize: 13 }}>HQ is told about rewards you add or change.</Notice>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}>
          <Button onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving…' : item ? 'Save changes' : 'Create reward'}</Button>
        </div>
      </form>
    </Modal>
  );
}

// ─── Chain Section ─────────────────────────────────────────────────────────────

const CHAIN_META: Record<string, { icon: string; color: string }> = {
  'Lucky Stop': { icon: '⛽', color: PRIMARY },
};

function ChainSection({
  chain,
  items,
  onEdit,
  onDelete,
  onRemove,
  deletingId,
  emptyText = 'No items in this company yet',
}: {
  chain: string;
  items: CatalogItem[];
  onEdit: (item: CatalogItem) => void;
  onDelete: (item: CatalogItem) => void;
  onRemove: (item: CatalogItem) => void;
  deletingId: string | null;
  emptyText?: string;
}) {
  const meta = CHAIN_META[chain] || { icon: '🏪', color: '#374151' };
  // what each reward costs the store, from the PDI item lists (2026-11-11; nothing shows while the lists are not uploaded)
  const costs = useRewardCosts();
  return (
    <div style={cs.section}>
      <div style={{ ...cs.chainHeader, borderLeftColor: meta.color }}>
        <span style={cs.chainIcon}><Glyph e={meta.icon} size={18} /></span>
        <div>
          <div style={cs.chainName}>{chain}</div>
          <div style={cs.chainCount}>{items.length} item{items.length !== 1 ? 's' : ''}</div>
        </div>
      </div>
      {items.length === 0 ? (
        <div style={cs.emptyChain}>{emptyText}</div>
      ) : (
        <div style={cs.tableWrap}>
          <Table style={cs.table}>
            <TableHeader>
              <TableRow>
                {/* 2026-11-27: Status went into the title cell ("Inactive" tag) and Description shows only on a wide screen, so Points and
                    Redeemed no longer slide under the pinned Actions on a laptop */}
                {['Title', 'Where', 'Category', 'Description', 'Points cost', 'Redeemed', 'Actions'].map(h => (
                  <TableHead key={h} style={cs.th} className={h === 'Description' ? 'ui-wide-only' : undefined}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item, i) => (
                <TableRow key={item.id} style={{ background: i % 2 === 0 ? '#fff' : '#f7f8fa' }}>
                  {/* the emoji beside the title and the dollar value under the points (2026-11-08): two columns fewer, so the table fits a
                      laptop instead of sliding Points and Status under the pinned Actions */}
                  <TableCell style={{ ...cs.td, whiteSpace: 'normal' }}>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                      <span style={{ fontSize: 22, lineHeight: 1 }} aria-hidden="true">{item.emoji}</span>
                      <div>
                        <span style={cs.itemTitle}>{item.title}{!item.isActive && <span style={{ ...cs.statusBadge, ...cs.statusInactive, marginLeft: 8, fontSize: 12, padding: '2px 8px', whiteSpace: 'nowrap' }}>Inactive</span>}</span>
                        {item.label && <span style={{ display: 'block', fontSize: 12, color: TEXT_MUTED }}>Linked: {item.label.productName}{item.label.priceText ? ` · $${item.label.priceText}` : ''}</span>}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell style={cs.td}>
                    {item.store ? <Badge tone="info">Only {item.store.name}</Badge> : <Badge>Every store</Badge>}
                  </TableCell>
                  <TableCell style={cs.td}>
                    <span style={cs.catBadge}>
                      {CATEGORY_OPTIONS.find((c) => c.value === item.category)?.label || item.category}
                    </span>
                  </TableCell>
                  <TableCell className="ui-wide-only" style={{ ...cs.td, whiteSpace: 'normal' }}><span style={cs.itemDesc}>{item.description}</span></TableCell>
                  <TableCell style={cs.td}>
                    <span style={cs.ptsBadge}>{item.pointsCost.toLocaleString()} pts</span>
                    <span style={{ display: 'block', fontSize: 12, color: TEXT_MUTED, marginTop: 4 }}>${(item.pointsCost / 100).toFixed(2)} value</span>
                    {item.label && (
                      <span style={{ display: 'block', fontSize: 11, color: TEXT_MUTED, marginTop: 2 }}>
                        {item.followPrice === false ? `own points (price makes ${pointsForPrice(item.label.priceText)?.toLocaleString() ?? 'none'})` : 'follows the price'}
                      </span>
                    )}
                    <RewardCostLine cost={costs.data?.get(item.id)} canEdit={item.canManage !== false} />
                  </TableCell>
                  <TableCell style={cs.td}>
                    <span style={{ fontWeight: 600, color: '#111827' }}>{(item.redeemedTotal ?? 0).toLocaleString()}</span>
                    <span style={{ display: 'block', fontSize: 12, color: TEXT_MUTED }}>{(item.redeemed30d ?? 0).toLocaleString()} in 30 days</span>
                  </TableCell>
                  <TableCell style={cs.td}>
                    {item.canManage === false ? (
                      <span style={{ fontSize: 12, color: TEXT_MUTED }} title="Chain-wide rewards are set by HQ">HQ only</span>
                    ) : (
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button style={cs.editBtn} onClick={() => onEdit(item)}>Edit</button>
                        {item.isActive && (
                          <button
                            style={cs.deleteBtn}
                            onClick={() => onDelete(item)}
                            disabled={deletingId === item.id}
                          >
                            {deletingId === item.id ? '…' : 'Deactivate'}
                          </button>
                        )}
                        <button
                          style={cs.removeBtn}
                          onClick={() => onRemove(item)}
                          disabled={deletingId === item.id}
                          aria-label={`Delete ${item.title}`}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

// ─── Main Page ─────────────────────────────────────────────────────────────────

export default function CatalogPage() {
  const { user } = useAuthStore();
  const isDevAdmin = user?.role === 'DEV_ADMIN';
  const isHQ = isDevAdmin || user?.role === 'SUPER_ADMIN';
  const qc = useQueryClient();
  // The stores a reward can be tied to: every store for HQ, a manager's own for a manager
  const { data: storesData } = useQuery({ queryKey: ['accessible-stores'], queryFn: () => storesApi.getAccessible() });
  const stores: StoreOption[] = storesData?.data?.data || [];
  const [modalItem, setModalItem] = useState<CatalogItem | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmItem, setConfirmItem] = useState<CatalogItem | null>(null);
  const [removeItem, setRemoveItem] = useState<CatalogItem | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['catalog-all'],
    queryFn: () => catalogApi.getAll(),
  });
  const items: CatalogItem[] = data?.data?.data || [];
  // The Labels catalog: what a reward can be linked to (its price sets the points)
  const { data: labelsData } = useQuery({ queryKey: ['labels'], queryFn: () => labelsApi.getAll(), staleTime: 60_000 });
  const catalog: RewardMatchItem[] = useMemo(() => (labelsData?.data?.data || []).map((l: any) => ({ id: l.id, productName: l.productName, priceText: l.priceText, category: l.category })), [labelsData]);

  // Filters (2026-11-27, the owner): words, category, on or off, which stores, points, and the order (fewest points first by default,
  // the order customers see)
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [status, setStatus] = useState<'' | 'on' | 'off'>('');
  const [where, setWhere] = useState('');            // '' any, 'ALL' every store, or a store id
  const [band, setBand] = useState('');              // a points range key from POINT_BANDS
  const [link, setLink] = useState<'' | 'linked' | 'own' | 'none'>('');
  const [sort, setSort] = useState<SortKey>('low');
  const filtering = !!(q.trim() || cat || status || where || band || link);
  const clearFilters = () => { setQ(''); setCat(''); setStatus(''); setWhere(''); setBand(''); setLink(''); };
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const range = POINT_BANDS.find((b) => b.key === band);
    const list = items.filter((i) => {
      if (words.length && !words.every((w) => `${i.title} ${i.description ?? ''} ${i.label?.productName ?? ''}`.toLowerCase().includes(w))) return false;
      if (cat && i.category !== cat) return false;
      if (status === 'on' && !i.isActive) return false;
      if (status === 'off' && i.isActive) return false;
      if (where === 'ALL' && i.storeId) return false;
      if (where && where !== 'ALL' && i.storeId !== where) return false;
      if (range && (i.pointsCost < range.min || i.pointsCost > range.max)) return false;
      if (link === 'linked' && !(i.labelId && i.followPrice !== false)) return false;
      if (link === 'own' && !(i.labelId && i.followPrice === false)) return false;
      if (link === 'none' && i.labelId) return false;
      return true;
    });
    const byName = (a: CatalogItem, b: CatalogItem) => a.title.localeCompare(b.title);
    const order: Record<SortKey, (a: CatalogItem, b: CatalogItem) => number> = {
      low: (a, b) => a.pointsCost - b.pointsCost || a.sortOrder - b.sortOrder || byName(a, b),
      high: (a, b) => b.pointsCost - a.pointsCost || byName(a, b),
      popular: (a, b) => (b.redeemed30d ?? 0) - (a.redeemed30d ?? 0) || (b.redeemedTotal ?? 0) - (a.redeemedTotal ?? 0) || byName(a, b),
      name: byName,
      newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
    };
    return [...list].sort(order[sort]);
  }, [items, q, cat, status, where, band, link, sort]);
  const catsInUse = CATEGORY_OPTIONS.filter((c) => items.some((i) => i.category === c.value));
  // Rewards per type under the other filters, for the type chips (like the app's)
  const typeCounts = useMemo(() => {
    const m = new Map<string, number>();
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const range = POINT_BANDS.find((b) => b.key === band);
    for (const i of items) {
      if (!isDevAdmin && i.chain !== 'Lucky Stop') continue;
      if (words.length && !words.every((w) => `${i.title} ${i.description ?? ''} ${i.label?.productName ?? ''}`.toLowerCase().includes(w))) continue;
      if (status === 'on' && !i.isActive) continue;
      if (status === 'off' && i.isActive) continue;
      if (where === 'ALL' && i.storeId) continue;
      if (where && where !== 'ALL' && i.storeId !== where) continue;
      if (range && (i.pointsCost < range.min || i.pointsCost > range.max)) continue;
      if (link === 'linked' && !(i.labelId && i.followPrice !== false)) continue;
      if (link === 'own' && !(i.labelId && i.followPrice === false)) continue;
      if (link === 'none' && i.labelId) continue;
      m.set(i.category, (m.get(i.category) ?? 0) + 1);
      m.set('', (m.get('') ?? 0) + 1);
    }
    return m;
  }, [items, q, status, where, band, link, isDevAdmin]);
  const storesInUse = Array.from(new Map(items.filter((i) => i.store).map((i) => [i.store!.id, i.store!.name])).entries()).sort((a, b) => a[1].localeCompare(b[1]));

  // Group by chain
  const chains = Array.from(new Set(items.map(i => i.chain))).sort();
  // DevAdmin sees all chains; SuperAdmin sees only Lucky Stop
  const visibleChains = isDevAdmin ? chains : ['Lucky Stop'];
  const itemsByChain = (chain: string) => shown.filter(i => i.chain === chain);

  const createMutation = useMutation({
    mutationFn: (d: object) => catalogApi.create(d),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['catalog-all'] }); toast.success('Item created'); setShowModal(false); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to create'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, ...d }: { id: string } & object) => catalogApi.update(id, d),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['catalog-all'] }); toast.success('Item updated'); setShowModal(false); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to update'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => catalogApi.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['catalog-all'] }); toast.success('Item deactivated'); setDeletingId(null); },
    onError: (e: any) => { toast.error(e.response?.data?.error || 'Failed'); setDeletingId(null); },
  });

  // Delete (2026-11-29): gone from this list and the app for good. Never redeemed: removed completely; redeemed before: kept only in
  // customers' history. DELETE /catalog/:id/forever
  const removeMutation = useMutation({
    mutationFn: (id: string) => catalogApi.deleteForever(id),
    onSuccess: (_r, id) => { qc.invalidateQueries({ queryKey: ['catalog-all'] }); toast.success(`${items.find((i) => i.id === id)?.title ?? 'The reward'} was deleted.`); setDeletingId(null); },
    onError: (e: any) => { toast.error(e.response?.data?.error || 'Could not delete it. Nothing was changed.'); setDeletingId(null); },
  });

  function openCreate() { setModalItem(null); setShowModal(true); }
  function openEdit(item: CatalogItem) { setModalItem(item); setShowModal(true); }
  function handleDelete(item: CatalogItem) {
    setConfirmItem(item);
  }
  function handleSave(formData: Partial<CatalogItem>) {
    if (modalItem) {
      updateMutation.mutate({ id: modalItem.id, ...formData });
    } else {
      createMutation.mutate(formData);
    }
  }
  const isMutating = createMutation.isPending || updateMutation.isPending;

  // Total stats across visible chains
  const visibleItems = items.filter(i => isDevAdmin || i.chain === 'Lucky Stop');
  const activeCount = visibleItems.filter(i => i.isActive).length;

  if (isError) return <Page><ErrorState message="Failed to load catalog." onRetry={refetch} /></Page>;

  return (
    <Page>
      <ConfirmModal
        open={!!confirmItem}
        title="Deactivate item"
        message={`Deactivate "${confirmItem?.title}"? It will be hidden from customers but not permanently deleted.`}
        confirmLabel="Deactivate"
        danger
        onConfirm={() => { if (confirmItem) { setDeletingId(confirmItem.id); deleteMutation.mutate(confirmItem.id); } setConfirmItem(null); }}
        onCancel={() => setConfirmItem(null)}
      />
      <ConfirmModal
        open={!!removeItem}
        title={`Delete "${removeItem?.title ?? ''}"?`}
        message={removeItem ? (
          `It leaves this list and the app for good. This cannot be undone: to offer it again, add it as a new reward.`
          + ((removeItem.redeemedTotal ?? 0) > 0
            ? ` Customers redeemed it ${(removeItem.redeemedTotal ?? 0).toLocaleString()} time${removeItem.redeemedTotal === 1 ? '' : 's'}: those stay in their history.`
            : '')
          + (removeItem.isActive ? ' Only want to hide it for now? Use Deactivate instead.' : '')
        ) : ''}
        confirmLabel="Delete"
        danger
        busy={removeMutation.isPending}
        onConfirm={() => { if (removeItem) { setDeletingId(removeItem.id); removeMutation.mutate(removeItem.id); } setRemoveItem(null); }}
        onCancel={() => setRemoveItem(null)}
      />
      <div style={s.inner}>

        {/* Header */}
      <PageHeader
        title="Rewards catalog"
        description={<>Fixed reward items customers redeem with their points{isDevAdmin && chains.length > 0 && ` · ${chains.length} compan${chains.length > 1 ? 'ies' : 'y'}`}</>}
        actions={<Button variant="primary" icon={<Plus />} onClick={openCreate}>New item</Button>}
      >
        {!isLoading && visibleItems.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <HeaderStat label="Total items" value={visibleItems.length} />
            <HeaderStat label="Active" value={activeCount} tone="success" />
            <HeaderStat label="Inactive" value={visibleItems.length - activeCount} />
            {isDevAdmin && <HeaderStat label="Companies" value={chains.length} />}
          </div>
        )}
      </PageHeader>

        {/* Info banner */}
        <div style={s.infoBanner}>
          <Glyph e="ℹ️" size={16} style={{ marginTop: 2 }} />
          <span style={s.infoText}>
            100 pts = $1.00 value · a reward linked to a Labels item costs its shelf price in points, rounded up to the next 25 ($2.29 = 250 pts), and follows that price unless you type your own points · cashback rate is tier-based (Bronze 1% → Platinum 5%) · cashiers process redemptions by scanning the customer's QR code
          </span>
        </div>

        {!isLoading && catalog.length > 0 && <MatchPanel items={visibleItems} catalog={catalog} onEdit={openEdit} />}

        {!isLoading && visibleItems.length > 0 && (
          <>
          <div role="radiogroup" aria-label="Product type" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: -4 }}>
            {[{ value: '', label: 'All types' }, ...catsInUse].map((c) => (
              <Chip key={c.value || 'all'} role="radio" selected={cat === c.value} onClick={() => setCat(c.value)}>
                {c.label} <span style={{ opacity: 0.7, fontWeight: 700 }}>{typeCounts.get(c.value) ?? 0}</span>
              </Chip>
            ))}
          </div>
          <div style={s.filterBar} role="search" aria-label="Filter the rewards">
            <input className="ui-input" style={{ ...INPUT, flex: '1 1 220px', minWidth: 180 }} type="search" value={q} onChange={(e) => setQ(e.target.value)}
              placeholder="Search rewards…" aria-label="Search rewards by name" />
            <select className="ui-input" style={s.filterSelect} value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Active or not">
              <option value="">Active and inactive</option>
              <option value="on">Active only</option>
              <option value="off">Inactive only</option>
            </select>
            <select className="ui-input" style={s.filterSelect} value={where} onChange={(e) => setWhere(e.target.value)} aria-label="Which stores">
              <option value="">Any store</option>
              <option value="ALL">Every store (chain-wide)</option>
              {storesInUse.map(([id, name]) => <option key={id} value={id}>Only {name}</option>)}
            </select>
            <select className="ui-input" style={s.filterSelect} value={band} onChange={(e) => setBand(e.target.value)} aria-label="Points">
              <option value="">Any points</option>
              {POINT_BANDS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
            </select>
            <select className="ui-input" style={s.filterSelect} value={link} onChange={(e) => setLink(e.target.value as typeof link)} aria-label="Points from a price">
              <option value="">Any points source</option>
              <option value="linked">Follows a shelf price</option>
              <option value="own">Linked, own points</option>
              <option value="none">Not linked to an item</option>
            </select>
            <select className="ui-input" style={s.filterSelect} value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Order">
              <option value="low">Fewest points first (as customers see it)</option>
              <option value="high">Most points first</option>
              <option value="popular">Most redeemed (30 days)</option>
              <option value="name">Name A to Z</option>
              <option value="newest">Newest first</option>
            </select>
            <span style={s.filterCount} aria-live="polite">
              {filtering ? `${shown.filter((i) => isDevAdmin || i.chain === 'Lucky Stop').length} of ${visibleItems.length} rewards` : `${visibleItems.length} rewards`}
            </span>
            {filtering && <Button size="sm" onClick={clearFilters}>Clear filters</Button>}
          </div>
          </>
        )}

        {/* Content */}
        {isLoading ? (
          <TableSkeleton columns={8} />
        ) : visibleItems.length === 0 ? (
          <div style={s.emptyBox}>
            <div style={s.emptyIcon}><Glyph e="🏷️" size={28} color="#5a6472" /></div>
            <div style={s.emptyTitle}>No catalog items yet</div>
            <div style={s.emptySub}>Create your first reward item to get started</div>
            <button style={s.createBtn} onClick={openCreate}>+ Create first item</button>
          </div>
        ) : (
          <>
            {visibleChains.map(chain => (
              <ChainSection
                key={chain}
                chain={chain}
                items={itemsByChain(chain)}
                onEdit={openEdit}
                onDelete={handleDelete}
                onRemove={setRemoveItem}
                deletingId={deletingId}
                emptyText={filtering ? 'No rewards match these filters.' : undefined}
              />
            ))}
            {/* Show chains that exist in DB but aren't in our visible list (shouldn't happen but safety) */}
            {isDevAdmin && chains.filter(c => !visibleChains.includes(c)).map(chain => (
              <ChainSection
                key={chain}
                chain={chain}
                items={itemsByChain(chain)}
                onEdit={openEdit}
                onDelete={handleDelete}
                onRemove={setRemoveItem}
                deletingId={deletingId}
              />
            ))}
          </>
        )}
      </div>

      {showModal && (
        <CatalogModal
          item={modalItem}
          isDevAdmin={isDevAdmin}
          isHQ={isHQ}
          stores={stores}
          catalog={catalog}
          saving={isMutating}
          onClose={() => !isMutating && setShowModal(false)}
          onSave={handleSave}
        />
      )}
    </Page>
  );
}

// ─── Styles ────────────────────────────────────────────────────────────────────

const s: Record<string, React.CSSProperties> = {
  inner: { display: 'flex', flexDirection: 'column', gap: 24 },
  filterBar: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: -8 },
  filterSelect: { ...INPUT, width: 'auto', minWidth: 0, flex: '0 1 auto', cursor: 'pointer' },
  filterCount: { fontSize: 13, color: TEXT_MUTED, fontWeight: 600, marginLeft: 4 },

  pageHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' },
  pageTitle: { fontSize: 26, fontWeight: 700, color: PRIMARY, margin: 0 },
  pageSub: { color: '#5a6472', marginTop: 4, fontSize: 14 },
  createBtn: {
    background: PRIMARY, color: '#fff', border: 'none',
    borderRadius: 10, padding: '10px 20px', cursor: 'pointer',
    fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap',
  },

  statsRow: { display: 'flex', gap: 12 },
  statCard: {
    background: '#fff', borderRadius: 12, padding: '14px 20px',
    boxShadow: '0 1px 2px rgba(16, 24, 40, 0.05)', textAlign: 'center', minWidth: 90,
  },
  statVal: { fontSize: 26, fontWeight: 700, color: PRIMARY },
  statLabel: { fontSize: 13, color: TEXT_MUTED, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 2 },

  infoBanner: {
    background: '#EBF5FF', border: '1px solid #bee3f8', borderRadius: 12,
    padding: '12px 16px', display: 'flex', alignItems: 'flex-start', gap: 10,
    fontSize: 18,
  },
  infoText: { fontSize: 15, color: '#1D3557', lineHeight: 1.6 },

  loadingBox: { textAlign: 'center', padding: 40, color: TEXT_MUTED, fontSize: 16 },
  emptyBox: {
    background: '#fff', borderRadius: 12, padding: 60,
    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center',
  },
  emptyIcon: { fontSize: 56 },
  emptyTitle: { fontSize: 20, fontWeight: 700, color: PRIMARY },
  emptySub: { color: TEXT_MUTED, fontSize: 14 },
};

const cs: Record<string, React.CSSProperties> = {
  section: { display: 'flex', flexDirection: 'column', gap: 0 },
  chainHeader: {
    display: 'flex', alignItems: 'center', gap: 12,
    background: '#fff', borderRadius: '14px 14px 0 0',
    padding: '16px 20px', borderLeft: '5px solid #1D3557',
    borderBottom: '1px solid #e4e7ec',
    boxShadow: '0 1px 2px rgba(16, 24, 40, 0.05)',
  },
  chainIcon: { fontSize: 28 },
  chainName: { fontSize: 18, fontWeight: 700, color: PRIMARY },
  chainCount: { fontSize: 14, color: TEXT_MUTED, fontWeight: 600, marginTop: 2 },
  emptyChain: {
    background: '#fff', borderRadius: '0 0 14px 14px',
    padding: '24px', textAlign: 'center', color: '#5a6472', fontSize: 14,
    borderBottom: '1px solid #e4e7ec', borderLeft: '1px solid #e4e7ec', borderRight: '1px solid #e4e7ec',
  },
  tableWrap: {
    background: '#fff', borderRadius: '0 0 14px 14px', overflowX: 'auto',
    boxShadow: '0 1px 2px rgba(16, 24, 40, 0.05)',
    border: '1px solid #e4e7ec', borderTop: 'none',
  },
  table: { width: '100%', borderCollapse: 'collapse' },
  th: {
    padding: '10px 12px', textAlign: 'left',
    fontSize: 13, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5,
    color: TEXT_MUTED, background: '#f7f8fa', borderBottom: '1px solid #e4e7ec',
  },
  td: { padding: '12px 12px', borderBottom: '1px solid #f1f3f6', verticalAlign: 'middle' },
  // titles and descriptions wrap (2026-11-08): on one line they pushed Points, Value and Status under the pinned Actions at 1440 px
  itemTitle: { fontWeight: 700, fontSize: 14, color: PRIMARY, display: 'block', minWidth: 130, maxWidth: 260 },
  itemDesc: { fontSize: 14, color: TEXT_MUTED, display: 'block', minWidth: 120, maxWidth: 240 },
  catBadge: {
    background: '#eef2f7', color: PRIMARY,
    borderRadius: 8, padding: '3px 10px', fontSize: 14, fontWeight: 600,
  },
  ptsBadge: {
    background: PRIMARY, color: '#fff',
    borderRadius: 8, padding: '3px 10px', fontSize: 15, fontWeight: 700,
  },
  valueBadge: {
    background: '#edf7f0', color: '#17663a',
    borderRadius: 8, padding: '3px 10px', fontSize: 15, fontWeight: 700,
  },
  orderBadge: { fontSize: 15, color: TEXT_MUTED, fontWeight: 600 },
  statusBadge: { borderRadius: 8, padding: '3px 10px', fontSize: 14, fontWeight: 700 },
  statusActive: { background: '#edf7f0', color: '#17663a' },
  statusInactive: { background: '#f8d7da', color: '#721c24' },
  editBtn: {
    background: '#eef2f7', color: PRIMARY, border: 'none',
    borderRadius: 8, padding: '6px 10px', cursor: 'pointer', fontSize: 13.5, fontWeight: 600,
  },
  deleteBtn: {
    background: '#fdf2f2', color: '#c42130', border: 'none',
    borderRadius: 8, padding: '6px 10px', cursor: 'pointer', fontSize: 13.5, fontWeight: 600,
  },
  removeBtn: {
    background: '#c42130', color: '#fff', border: 'none',
    borderRadius: 8, padding: '6px 10px', cursor: 'pointer', fontSize: 13.5, fontWeight: 600,
  },
};

// ─── Matching rewards to the Labels catalog ───────────────────────────────────
// The rewards not linked to a catalog item yet, each with the item it most likely is and the points its price makes. Link sets the
// link (the server then keeps the points following the price); Turn off hides one from customers (nothing is deleted); Keep as is
// hides it here, on this computer, for a reward with no label (a fountain drink, coffee) whose points are set by hand.

const KEPT_KEY = 'luckystop-reward-match-kept';
function readKept(): string[] { try { return JSON.parse(localStorage.getItem(KEPT_KEY) || '[]'); } catch { return []; } }

function MatchPanel({ items, catalog, onEdit }: { items: CatalogItem[]; catalog: RewardMatchItem[]; onEdit: (item: CatalogItem) => void }) {
  const qc = useQueryClient();
  const [kept, setKept] = useState<string[]>(readKept);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [own, setOwn] = useState<Record<string, string>>({});   // points typed over the price's, by reward
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const rows = useMemo(() => items
    .filter(i => !i.labelId && i.isActive && i.canManage !== false && !kept.includes(i.id))
    .map(i => ({ item: i, matches: matchReward(i.title, catalog, 3) })), [items, catalog, kept]);
  if (rows.length === 0) return null;
  const choice = (r: (typeof rows)[number]) => {
    // only a sure match starts picked: an unsure one (another size, a loose word) waits for a choice, so one click cannot link the wrong item
    const id = picked[r.item.id] ?? (r.matches[0] && r.matches[0].score >= GOOD_MATCH ? r.matches[0].item.id : '');
    return catalog.find(c => c.id === id) ?? null;
  };
  const sure = rows.filter(r => r.matches[0]?.score >= GOOD_MATCH && (picked[r.item.id] ?? r.matches[0].item.id));
  // What Link sends: the item, and the points typed over the price's (then they stay, not following the price)
  const body = (r: (typeof rows)[number], c: RewardMatchItem) => {
    const typed = own[r.item.id]?.trim();
    const n = typed ? parseInt(typed, 10) : NaN;
    return Number.isFinite(n) && n > 0 && n !== pointsForPrice(c.priceText) ? { labelId: c.id, followPrice: false, pointsCost: n } : { labelId: c.id };
  };
  const ownOk = (r: (typeof rows)[number]) => { const v = own[r.item.id]?.trim(); return !v || (/^\d+$/.test(v) && Number(v) > 0 && Number(v) <= 100_000); };
  const keep = (id: string) => { const next = [...kept, id]; setKept(next); try { localStorage.setItem(KEPT_KEY, JSON.stringify(next)); } catch { /* kept for this visit */ } };
  async function link(r: (typeof rows)[number]) {
    const c = choice(r);
    if (!c) return;
    setBusy(r.item.id);
    try {
      const res = await catalogApi.update(r.item.id, body(r, c));
      toast.success(`${r.item.title}: linked to ${c.productName}, ${(res.data?.data?.pointsCost ?? pointsForPrice(c.priceText) ?? r.item.pointsCost).toLocaleString()} pts.`);
      qc.invalidateQueries({ queryKey: ['catalog-all'] });
    } catch (e: any) { toast.error(e.response?.data?.error || 'Could not link it.'); }
    finally { setBusy(null); }
  }
  async function turnOff(r: (typeof rows)[number]) {
    setBusy(r.item.id);
    try { await catalogApi.delete(r.item.id); toast.success(`${r.item.title} is off (hidden from customers, not deleted).`); qc.invalidateQueries({ queryKey: ['catalog-all'] }); }
    catch (e: any) { toast.error(e.response?.data?.error || 'Could not turn it off.'); }
    finally { setBusy(null); }
  }
  async function linkAll() {
    setConfirmAll(false);
    setBusy('*');
    let done = 0;
    for (const r of sure) {
      const c = choice(r);
      if (!c) continue;
      if (!ownOk(r)) continue;
      try { await catalogApi.update(r.item.id, body(r, c)); done += 1; } catch { /* counted below */ }
    }
    toast[done === sure.length ? 'success' : 'error'](`${done} of ${sure.length} rewards linked; their points follow the price now.`);
    qc.invalidateQueries({ queryKey: ['catalog-all'] });
    setBusy(null);
  }
  return (
    <div style={{ background: '#fff', border: '1px solid #e4e7ec', borderRadius: 12, marginBottom: 20, overflow: 'hidden' }} data-testid="reward-match">
      <ConfirmModal
        open={confirmAll}
        title={`Link ${sure.length} rewards?`}
        message={`Each gets the item shown next to it and its price in points (${sure.slice(0, 3).map(r => `${r.item.title}: ${choice(r)?.productName}`).join('; ')}${sure.length > 3 ? '; ...' : ''}). Their points then follow the price.`}
        confirmLabel="Link them"
        onConfirm={linkAll}
        onCancel={() => setConfirmAll(false)}
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid #eef0f3', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <div style={{ fontWeight: 700, color: '#111827', fontSize: 15 }}>Price rewards from the catalog <Badge>{rows.length}</Badge></div>
          <div style={{ fontSize: 13, color: TEXT_MUTED, marginTop: 2 }}>These rewards have points set by hand. Link each to the item it is in Labels and it costs that item's shelf price in points, following any price change, or change the points first and they stay as you set them. Turn off the ones you do not sell; keep the ones with no label (fountain drinks, coffee) as they are.</div>
        </div>
        {sure.length > 0 && <Button variant="primary" disabled={busy !== null} onClick={() => setConfirmAll(true)}>Link every sure match ({sure.length})</Button>}
      </div>
      {rows.map(r => {
        const c = choice(r);
        const pts = c ? pointsForPrice(c.priceText) : null;
        const isSure = r.matches[0]?.score >= GOOD_MATCH;
        return (
          <div key={r.item.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', borderTop: '1px solid #f3f4f6', flexWrap: 'wrap' }} data-testid="reward-match-row">
            <div style={{ minWidth: 220, flex: '1 1 220px' }}>
              <div style={{ fontWeight: 600, color: '#111827' }}>{r.item.emoji} {r.item.title}</div>
              <div style={{ fontSize: 12, color: TEXT_MUTED }}>now {r.item.pointsCost.toLocaleString()} pts{isSure ? '' : r.matches.length ? ' · not sure which item it is' : ' · nothing like it in Labels'}</div>
            </div>
            {r.matches.length > 0 ? (
              <select className="ui-input" style={{ ...INPUT, maxWidth: 360, flex: '1 1 240px' }} aria-label={`Catalog item for ${r.item.title}`}
                value={c?.id ?? ''} onChange={e => setPicked(p => ({ ...p, [r.item.id]: e.target.value }))}>
                <option value="">Pick an item…</option>
                {r.matches.map(m => <option key={m.item.id} value={m.item.id}>{m.item.productName}{m.item.priceText ? ` · $${m.item.priceText}` : ''}</option>)}
              </select>
            ) : <span style={{ flex: '1 1 240px', fontSize: 13, color: TEXT_MUTED }}>Find it with Edit, or keep the points set by hand.</span>}
            <span style={{ minWidth: 150, fontSize: 13, color: '#111827', display: 'flex', alignItems: 'center', gap: 6 }}>
              {c && (pts != null || own[r.item.id]) ? (
                <>to <input className="ui-input" aria-label={`Points for ${r.item.title}`} inputMode="numeric" value={own[r.item.id] ?? String(pts ?? '')}
                  onChange={e => setOwn(o => ({ ...o, [r.item.id]: e.target.value.replace(/[^0-9]/g, '') }))}
                  style={{ ...INPUT, width: 80, padding: '4px 8px', fontWeight: 700, ...(own[r.item.id] && Number(own[r.item.id]) !== pts ? { borderColor: PRIMARY } : {}) }} /> pts</>
              ) : c ? 'no price in Labels' : ''}
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <Button size="sm" variant="primary" disabled={!c || busy !== null || !ownOk(r)} onClick={() => link(r)} aria-label={`Link ${r.item.title}`}>{busy === r.item.id ? 'Saving…' : 'Link'}</Button>
              <Button size="sm" disabled={busy !== null} onClick={() => onEdit(r.item)}>Edit</Button>
              <Button size="sm" disabled={busy !== null} onClick={() => turnOff(r)} aria-label={`Turn off ${r.item.title}`}>Turn off</Button>
              <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => keep(r.item.id)} aria-label={`Keep ${r.item.title} as it is`}>Keep as is</Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
