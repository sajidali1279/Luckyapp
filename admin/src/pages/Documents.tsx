import { createElement, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import toast from 'react-hot-toast';
import { useAuthStore } from '../store/authStore';
import { useDialog } from '../hooks/useDialog';

// ─── Import all docs as raw markdown strings (bundled at build time) ──────────
import privacyPolicyMd       from '../../../docs/legal/privacy-policy.md?raw';
import termsOfServiceMd      from '../../../docs/legal/terms-of-service.md?raw';
import merchantAgreementMd   from '../../../docs/legal/merchant-agreement.md?raw';
import loyaltyTermsMd        from '../../../docs/legal/loyalty-program-terms.md?raw';
import superAdminManualMd    from '../../../docs/user-manual/super-admin-manual.md?raw';
import storeManagerManualMd  from '../../../docs/user-manual/store-manager-manual.md?raw';
import employeeManualMd      from '../../../docs/user-manual/employee-manual.md?raw';
import customerGuideMd       from '../../../docs/user-manual/customer-guide.md?raw';
import appDocumentationMd    from '../../../docs/technical/app-documentation.md?raw';
import storeOwnerPitchMd     from '../../../docs/business/store-owner-pitch.md?raw';
import storeOwnerOverviewMd  from '../../../docs/business/store-owner-overview.md?raw';
import cashierQuickRefMd     from '../../../docs/operational/cashier-quick-reference.md?raw';
import newStoreChecklistMd   from '../../../docs/operational/new-store-setup-checklist.md?raw';
import changelogMd           from '../../../docs/operational/changelog.md?raw';
import uptimeMonitoringMd    from '../../../docs/operational/uptime-monitoring.md?raw';
import dpaMd                 from '../../../docs/legal/data-processing-agreement.md?raw';
import slaMd                 from '../../../docs/legal/service-level-agreement.md?raw';
import cookiePolicyMd        from '../../../docs/legal/cookie-policy.md?raw';
import aupMd                 from '../../../docs/legal/acceptable-use-policy.md?raw';
import { TEXT_MUTED, PRIMARY } from '../lib/theme';
import { Page, PageHeader } from '../components/kit';
import Glyph from '../components/Glyph';

// ─── Doc manifest ─────────────────────────────────────────────────────────────

type DocRole = 'DEV_ADMIN' | 'SUPER_ADMIN' | 'STORE_MANAGER';

interface Doc {
  id: string;
  title: string;
  description: string;
  icon: string;
  content: string;
  roles: DocRole[];        // which roles can see this doc
  category: 'legal' | 'manual' | 'technical' | 'business' | 'operational';
}

const ALL_DOCS: Doc[] = [
  // Legal
  {
    id: 'privacy-policy',
    title: 'Privacy policy',
    description: 'CCPA/COPPA compliance, data collection, retention, and subprocessors.',
    icon: '🔒',
    content: privacyPolicyMd,
    roles: ['DEV_ADMIN', 'SUPER_ADMIN'],
    category: 'legal',
  },
  {
    id: 'terms-of-service',
    title: 'Terms of service',
    description: 'Customer eligibility, loyalty rules, fraud prohibitions, and arbitration.',
    icon: '📋',
    content: termsOfServiceMd,
    roles: ['DEV_ADMIN', 'SUPER_ADMIN'],
    category: 'legal',
  },
  {
    id: 'merchant-agreement',
    title: 'Merchant agreement',
    description: 'B2B contract between Cliff Industries and store operators: SLA, fees, DPA.',
    icon: '🤝',
    content: merchantAgreementMd,
    roles: ['DEV_ADMIN', 'SUPER_ADMIN'],
    category: 'legal',
  },
  {
    id: 'loyalty-program-terms',
    title: 'Loyalty program terms',
    description: 'Cashback rates, tier system, catalog redemption, and program rules.',
    icon: '🏆',
    content: loyaltyTermsMd,
    roles: ['DEV_ADMIN', 'SUPER_ADMIN'],
    category: 'legal',
  },
  // User Manuals
  {
    id: 'super-admin-manual',
    title: 'Super Admin manual',
    description: 'Full HQ guide: stores and gas prices, held sales, offers, hot food, PDI, settings.',
    icon: '👑',
    content: superAdminManualMd,
    roles: ['DEV_ADMIN', 'SUPER_ADMIN'],
    category: 'manual',
  },
  {
    id: 'store-manager-manual',
    title: 'Store Manager manual',
    description: 'Held sales, gas prices, disputes, order lists, deals, schedule, hot food and reports.',
    icon: '🏪',
    content: storeManagerManualMd,
    roles: ['DEV_ADMIN', 'SUPER_ADMIN', 'STORE_MANAGER'],
    category: 'manual',
  },
  {
    id: 'employee-manual',
    title: 'Employee manual',
    description: 'Everything an employee does in the app, step by step: points, rewards, hot food, gas prices.',
    icon: '👤',
    content: employeeManualMd,
    roles: ['DEV_ADMIN', 'SUPER_ADMIN', 'STORE_MANAGER'],
    category: 'manual',
  },
  {
    id: 'customer-guide',
    title: 'Customer guide',
    description: 'Earning and using points, scanning a receipt, tiers, hot food, and questions with answers.',
    icon: '📱',
    content: customerGuideMd,
    roles: ['DEV_ADMIN', 'SUPER_ADMIN', 'STORE_MANAGER'],
    category: 'manual',
  },
  // Technical
  {
    id: 'app-documentation',
    title: 'Technical documentation',
    description: 'Architecture, API reference, schema, deployment, fraud prevention.',
    icon: '⚙️',
    content: appDocumentationMd,
    roles: ['DEV_ADMIN'],
    category: 'technical',
  },
  // Legal (additional)
  {
    id: 'data-processing-agreement',
    title: 'Data processing agreement',
    description: 'DPA between Cliff Industries (Processor) and store operators (Controller): CCPA/privacy compliance.',
    icon: '🔐',
    content: dpaMd,
    roles: ['DEV_ADMIN', 'SUPER_ADMIN'],
    category: 'legal',
  },
  {
    id: 'service-level-agreement',
    title: 'Service level agreement',
    description: 'Uptime commitment (99.5%), support response times, service credits, and maintenance windows.',
    icon: '📶',
    content: slaMd,
    roles: ['DEV_ADMIN', 'SUPER_ADMIN'],
    category: 'legal',
  },
  {
    id: 'cookie-policy',
    title: 'Cookie policy',
    description: 'Cookies and local storage used by the admin portal: what, why, and how to manage them.',
    icon: '🍪',
    content: cookiePolicyMd,
    roles: ['DEV_ADMIN', 'SUPER_ADMIN'],
    category: 'legal',
  },
  {
    id: 'acceptable-use-policy',
    title: 'Acceptable use policy',
    description: 'Platform rules for all roles: prohibited uses, fraud prevention, enforcement, and reporting.',
    icon: '📜',
    content: aupMd,
    roles: ['DEV_ADMIN', 'SUPER_ADMIN'],
    category: 'legal',
  },
  // Business
  {
    id: 'store-owner-pitch',
    title: 'Store owner pitch',
    description: 'Sales pitch for prospective store owners: value proposition, features, pricing, and onboarding.',
    icon: '📊',
    content: storeOwnerPitchMd,
    roles: ['DEV_ADMIN'],
    category: 'business',
  },
  {
    id: 'store-owner-overview',
    title: 'Store owner overview',
    description: 'Operational overview for onboarded store owners: what they have, how it works, support.',
    icon: '🏬',
    content: storeOwnerOverviewMd,
    roles: ['DEV_ADMIN'],
    category: 'business',
  },
  // Operational
  {
    id: 'cashier-quick-reference',
    title: 'Employee quick guide',
    description: 'Short guide to print and put next to the register: points, rewards, hot food, gas prices, problems.',
    icon: '🖨️',
    content: cashierQuickRefMd,
    roles: ['DEV_ADMIN', 'SUPER_ADMIN', 'STORE_MANAGER'],
    category: 'operational',
  },
  {
    id: 'new-store-setup-checklist',
    title: 'New store setup checklist',
    description: 'Step-by-step onboarding checklist for launching a new store on the platform.',
    icon: '✅',
    content: newStoreChecklistMd,
    roles: ['DEV_ADMIN'],
    category: 'operational',
  },
  {
    id: 'changelog',
    title: 'Platform changelog',
    description: 'Release notes and feature history: what changed, when, and which roles it affects.',
    icon: '📝',
    content: changelogMd,
    roles: ['DEV_ADMIN', 'SUPER_ADMIN', 'STORE_MANAGER'],
    category: 'operational',
  },
  {
    id: 'uptime-monitoring',
    title: 'Uptime monitoring setup',
    description: 'UptimeRobot configuration for the API and admin portal, backing the SLA uptime commitment.',
    icon: '📡',
    content: uptimeMonitoringMd,
    roles: ['DEV_ADMIN'],
    category: 'operational',
  },
];

const CATEGORIES = [
  { id: 'legal',       label: 'Legal documents',  icon: '⚖️',  color: PRIMARY, bg: '#eef2f7' },
  { id: 'manual',      label: 'User manuals',      icon: '📖',  color: '#1a7f45', bg: '#edf7f0' },
  { id: 'technical',   label: 'Technical docs',    icon: '🛠️',  color: '#4f6d8f', bg: '#eef2f7' },
  { id: 'business',    label: 'Business docs',     icon: '📊',  color: '#8a5300', bg: '#fdf6e8' },
  { id: 'operational', label: 'Operations',        icon: '⚙️',  color: '#3c6e8f', bg: '#F0FDFA' },
] as const;

// ─── Links inside a document ──────────────────────────────────────────────────
// A table of contents links to "#4-managing-stores". Headings had no ids, so those links did nothing. Both sides go through slug(), which
// also forgives the old double-dash links.

const slug = (text: string) => text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const textOf = (node: ReactNode): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object' && 'props' in node) return textOf((node.props as { children?: ReactNode }).children);
  return '';
};
const heading = (tag: 'h1' | 'h2' | 'h3' | 'h4') => ({ children }: { children?: ReactNode }) =>
  createElement(tag, { 'data-doc-anchor': slug(textOf(children)) }, children);

function goToHeading(e: MouseEvent<HTMLAnchorElement>, hash: string) {
  e.preventDefault();
  const wanted = slug(decodeURIComponent(hash.slice(1)));
  e.currentTarget.closest('#doc-reader-content')?.querySelector(`[data-doc-anchor="${wanted}"]`)?.scrollIntoView({ block: 'start' });
}

const DOC_PARTS: Components = {
  h1: heading('h1'), h2: heading('h2'), h3: heading('h3'), h4: heading('h4'),
  a: ({ href, children }) => href?.startsWith('#')
    ? <a href={href} onClick={(e) => goToHeading(e, href)}>{children}</a>
    : <a href={href} target="_blank" rel="noreferrer">{children}</a>,
};

// ─── Reader modal ─────────────────────────────────────────────────────────────

function DocReader({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialog(true, panelRef, onClose, false);

  function handlePrint() {
    const printWindow = window.open('', '_blank');
    if (!printWindow) { toast.error('Allow pop-ups for this site to print'); return; }

    // Convert markdown to a simple plain-text representation for printing
    // We'll inject the rendered HTML
    const el = document.getElementById('doc-reader-content');
    const html = el?.innerHTML ?? '';

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>${doc.title}</title>
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            body {
              font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
              font-size: 13px; line-height: 1.7; color: #111827;
              max-width: 800px; margin: 0 auto; padding: 48px 40px;
            }
            h1 { font-size: 26px; font-weight: 900; color: #1D3557; margin-bottom: 8px; padding-bottom: 12px; border-bottom: 2px solid #c42130; }
            h2 { font-size: 18px; font-weight: 800; color: #1D3557; margin: 28px 0 10px; }
            h3 { font-size: 15px; font-weight: 700; color: #1D3557; margin: 20px 0 8px; }
            h4 { font-size: 13px; font-weight: 700; color: #374151; margin: 16px 0 6px; text-transform: uppercase; letter-spacing: 0.5px; }
            p { margin-bottom: 10px; }
            ul, ol { padding-left: 20px; margin-bottom: 10px; }
            li { margin-bottom: 4px; }
            strong { font-weight: 700; }
            em { font-style: italic; }
            code { font-family: 'Courier New', monospace; background: #e4e7ec; padding: 1px 5px; border-radius: 4px; font-size: 12px; }
            pre { background: #e4e7ec; border-radius: 8px; padding: 14px; margin: 12px 0; overflow-x: auto; }
            pre code { background: none; padding: 0; }
            table { width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 12px; }
            th { background: #1D3557; color: #fff; padding: 8px 12px; text-align: left; font-weight: 700; }
            td { padding: 7px 12px; border-bottom: 1px solid #e4e7ec; }
            tr:nth-child(even) td { background: #f7f8fa; }
            blockquote { border-left: 4px solid #c42130; padding: 8px 16px; margin: 12px 0; color: #374151; background: #fdf2f2; }
            hr { border: none; border-top: 1px solid #e4e7ec; margin: 20px 0; }
            a { color: #c42130; text-decoration: none; }
            @media print {
              body { padding: 20px; }
              @page { margin: 2cm; }
            }
          </style>
        </head>
        <body>${html}</body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => { printWindow.print(); }, 400);
  }

  return (
    <div style={rs.overlay} onClick={onClose}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} style={rs.panel} onClick={e => e.stopPropagation()}>

        {/* Header */}
        <div style={rs.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 22 }}><Glyph e={doc.icon} size={18} /></span>
            <div>
              <h2 id={titleId} style={rs.headerTitle}>{doc.title}</h2>
              <div style={rs.headerSub}>{doc.description}</div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <button type="button" onClick={handlePrint} style={rs.printBtn}>
              Print
            </button>
            <button type="button" onClick={onClose} style={rs.closeBtn} aria-label="Close">✕</button>
          </div>
        </div>

        {/* Content */}
        <div style={rs.body}>
          <div id="doc-reader-content" className="doc-prose" style={rs.prose}>
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={DOC_PARTS}>
              {doc.content}
            </ReactMarkdown>
          </div>
        </div>

      </div>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function Documents() {
  const { user } = useAuthStore();
  const role = (user?.role ?? 'STORE_MANAGER') as DocRole;
  const [activeDoc, setActiveDoc] = useState<Doc | null>(null);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);

  const visibleDocs = ALL_DOCS.filter(d => d.roles.includes(role));
  const filteredDocs = activeCategory
    ? visibleDocs.filter(d => d.category === activeCategory)
    : visibleDocs;

  return (
    <Page>

      {/* Page header */}
      <PageHeader title="Documents" description="Legal agreements, user manuals, and technical documentation." />

      {/* Category filter */}
      <div style={ps.filterRow}>
        <button
          style={{ ...ps.filterBtn, ...(activeCategory === null ? ps.filterBtnActive : {}) }}
          onClick={() => setActiveCategory(null)}
        >
          All ({visibleDocs.length})
        </button>
        {CATEGORIES.map(cat => {
          const count = visibleDocs.filter(d => d.category === cat.id).length;
          if (count === 0) return null;
          return (
            <button
              key={cat.id}
              style={{ ...ps.filterBtn, ...(activeCategory === cat.id ? ps.filterBtnActive : {}) }}
              onClick={() => setActiveCategory(activeCategory === cat.id ? null : cat.id)}
            >
              <Glyph e={cat.icon} size={14} style={{ verticalAlign: -2, marginRight: 4 }} />{cat.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Doc grid */}
      <div style={ps.grid}>
        {filteredDocs.map(doc => {
          const cat = CATEGORIES.find(c => c.id === doc.category)!;
          return (
            <button
              key={doc.id}
              style={ps.card}
              onClick={() => setActiveDoc(doc)}
            >
              <div style={{ ...ps.cardIconWrap, background: cat.bg }}>
                <span style={ps.cardIcon}><Glyph e={doc.icon} size={18} /></span>
              </div>
              <div style={ps.cardBody}>
                <div style={ps.cardTitle}>{doc.title}</div>
                <div style={ps.cardDesc}>{doc.description}</div>
              </div>
              <div style={{ ...ps.cardCatBadge, color: cat.color, background: cat.bg }}>
                <Glyph e={cat.icon} size={14} style={{ verticalAlign: -2, marginRight: 4 }} />{cat.label}
              </div>
              <span style={ps.cardArrow}>→</span>
            </button>
          );
        })}
      </div>

      {/* Reader */}
      {activeDoc && (
        <DocReader doc={activeDoc} onClose={() => setActiveDoc(null)} />
      )}
    </Page>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const ps: Record<string, React.CSSProperties> = {
  hero: {
    marginBottom: 28, display: 'flex', alignItems: 'flex-start',
    justifyContent: 'space-between', gap: 16,
  },
  heroTitle: { fontSize: 28, fontWeight: 700, color: PRIMARY, marginBottom: 6 },
  heroSub: { fontSize: 14, color: TEXT_MUTED, margin: 0 },

  filterRow: { display: 'flex', gap: 8, marginBottom: 24, flexWrap: 'wrap' as const },
  filterBtn: {
    background: '#f1f3f6', border: '1.5px solid #e4e7ec',
    borderRadius: 20, padding: '7px 16px',
    fontSize: 15, fontWeight: 600, color: '#374151',
    cursor: 'pointer', transition: 'all 0.15s ease',
  },
  filterBtnActive: {
    background: PRIMARY, borderColor: PRIMARY, color: '#fff',
  },

  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
    gap: 16,
  },
  card: {
    background: '#fff', border: '1.5px solid #e4e7ec', borderRadius: 12,
    padding: '20px', cursor: 'pointer', textAlign: 'left' as const,
    display: 'flex', flexDirection: 'column' as const, gap: 12,
    transition: 'box-shadow 0.15s ease, border-color 0.15s ease, transform 0.1s ease',
    boxShadow: '0 1px 2px rgba(16, 24, 40, 0.05)',
    position: 'relative' as const,
  },
  cardIconWrap: {
    width: 48, height: 48, borderRadius: 12,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  cardIcon: { fontSize: 22 },
  cardBody: { flex: 1 },
  cardTitle: { fontSize: 15, fontWeight: 700, color: PRIMARY, marginBottom: 4 },
  cardDesc: { fontSize: 15, color: TEXT_MUTED, lineHeight: 1.5 },
  cardCatBadge: {
    fontSize: 13, fontWeight: 700, borderRadius: 8,
    padding: '3px 10px', display: 'inline-flex', alignItems: 'center', gap: 4, width: 'fit-content',
  },
  cardArrow: {
    position: 'absolute' as const, right: 20, top: 20,
    fontSize: 16, color: '#d5dae1', fontWeight: 700,
  },
};

const rs: Record<string, React.CSSProperties> = {
  overlay: {
    position: 'fixed' as const, inset: 0,
    background: 'rgba(0,0,0,0.55)', zIndex: 1000,
    display: 'flex', alignItems: 'stretch',
    justifyContent: 'flex-end',
  },
  panel: {
    background: '#fff', width: '100%', outline: 'none',
    display: 'flex', flexDirection: 'column' as const,
    boxShadow: '-8px 0 40px rgba(0,0,0,0.18)',
  },
  header: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '20px 28px', borderBottom: '1px solid #e4e7ec',
    background: '#fff', flexShrink: 0,
    gap: 16,
  },
  headerTitle: { fontSize: 17, fontWeight: 700, color: PRIMARY, margin: 0 },
  headerSub: { fontSize: 14, color: TEXT_MUTED, marginTop: 2 },
  printBtn: {
    background: PRIMARY, color: '#fff',
    border: 'none', borderRadius: 10,
    padding: '9px 18px', fontSize: 15, fontWeight: 700,
    cursor: 'pointer', whiteSpace: 'nowrap' as const,
  },
  closeBtn: {
    background: '#f1f3f6', color: '#374151',
    border: 'none', borderRadius: 8,
    width: 34, height: 34, fontSize: 14, fontWeight: 700,
    cursor: 'pointer', flexShrink: 0,
  },
  body: {
    flex: 1, overflowY: 'auto' as const,
    padding: '32px 40px 48px',
  },
  prose: {
    fontSize: 14, lineHeight: 1.75, color: '#111827',
    maxWidth: 720,
  },
};
