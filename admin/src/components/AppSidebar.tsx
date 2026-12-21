import { useMemo } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '../store/authStore';
import { hqSignOutSignal } from '../hooks/useHqPresence';
import { useAdminBadges, type BadgeKey } from '../hooks/useAdminBadges';
import { usePinnedPages } from '../hooks/usePinnedPages';
import { useRecentPages } from '../lib/recentPages';
import { visibleNavItems } from '../lib/navItems';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from '@/components/ui/sidebar';
import {
  LayoutDashboard,
  TrendingUp,
  Package,
  Tag,
  Image,
  Gift,
  MessageSquare,
  Calendar,
  Users,
  UserCircle,
  ScanLine,
  ClipboardList,
  ShoppingCart,
  Briefcase,
  Trophy,
  Percent,
  Megaphone,
  Receipt,
  Activity,
  Store,
  CreditCard,
  Bell,
  Headphones,
  FileText,
  ReceiptText,
  Boxes,
  ClipboardCheck,
  ListChecks,
  LogOut,
  Fuel,
  Flame,
  Pin,
  PinOff,
  ChevronRight,
  Barcode,
  Printer,
  SlidersHorizontal, UserSearch, Sparkles, Clover,
} from 'lucide-react';

const ROLE_LABELS: Record<string, string> = {
  DEV_ADMIN: 'Dev Admin',
  SUPER_ADMIN: 'Super Admin',
  STORE_MANAGER: 'Store Manager',
};


// Visually hidden, still read aloud by screen readers
const SR_ONLY: React.CSSProperties = {
  position: 'absolute', width: 1, height: 1, margin: -1, padding: 0, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0,
};

type NavItem = {
  to: string;
  icon: React.ReactNode;
  label: string;
  badge?: number;
  end?: boolean;
  /** Present only on a row in the "Pinned" group: renders a small unpin control next to the badge. */
  onUnpin?: () => void;
};

function SidebarNavItem({ to, icon, label, badge, end: isEnd, onUnpin }: NavItem) {
  const location = useLocation();
  const toPath = to.split('?')[0];
  const isActive = isEnd
    ? location.pathname === toPath
    : location.pathname === toPath || location.pathname.startsWith(toPath + '/');

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        isActive={isActive}
        tooltip={label}
        style={isActive ? {
          backgroundColor: '#1a2f4d',
          color: '#ffffff',
          fontWeight: 600,
          boxShadow: 'inset 3px 0 0 #c42130',
        } : undefined}
      >
        <NavLink to={to} end={isEnd}>
          {icon}
          <span>{label}</span>
        </NavLink>
      </SidebarMenuButton>
      {badge != null && badge > 0 && (
        <SidebarMenuBadge
          style={{
            backgroundColor: '#D62839',
            color: '#ffffff',
            fontWeight: 600,
            fontSize: 10,
            minWidth: 18,
            height: 18,
            borderRadius: 5,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0 5px',
          }}
        >
          {badge}
          {/* A bare number reads as "Transactions 3": say what it counts */}
          <span style={SR_ONLY}>{badge === 1 ? ' item waiting' : ' items waiting'}</span>
        </SidebarMenuBadge>
      )}
      {onUnpin && (
        <button
          type="button"
          onClick={onUnpin}
          aria-label={`Unpin ${label}`}
          title="Unpin"
          style={{
            // The count badge (SidebarMenuBadge) is itself absolutely positioned at the right edge; when
            // both show on one row, sit to its left instead of underneath it.
            position: 'absolute', right: badge != null && badge > 0 ? 30 : 6, top: '50%', transform: 'translateY(-50%)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            width: 20, height: 20, padding: 0, border: 'none', borderRadius: 5,
            background: 'transparent', color: '#8fa0b8', cursor: 'pointer',
          }}
          onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = '#1f3350'; (e.currentTarget as HTMLButtonElement).style.color = '#ffffff'; }}
          onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent'; (e.currentTarget as HTMLButtonElement).style.color = '#8fa0b8'; }}
        >
          <PinOff size={12} aria-hidden="true" />
        </button>
      )}
    </SidebarMenuItem>
  );
}

export function AppSidebar() {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const isDevAdmin = user?.role === 'DEV_ADMIN';
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const initials = (user?.name || user?.phone || '?').slice(0, 2).toUpperCase();
  const roleLabel = ROLE_LABELS[user?.role || ''] || user?.role || '';

  const badges = useAdminBadges();
  const {
    unreadCount, supportUnread, careersNewCount, requestsPendingCount, disputesPendingCount, chatUnreadCount,
    transactionsPendingCount, schedulingPendingCount, promotionsPendingCount, hotFoodPendingCount,
    categoriesPendingCount, billingPendingCount, offerRequestsPendingCount, missingRequestsPendingCount, orderDueCount,
  } = badges;

  // Pinned pages (from the command palette, Shift+Enter) and pages opened recently through it. Both are
  // looked up in navItems.ts's own list purely for their icon/label/badgeKey, the icons and role-gating
  // for the sidebar's own regular groups below stay hand-written here on purpose (see navItems.ts's own
  // comment); this only reuses it as a lookup table so a pinned page shows the same icon it does elsewhere.
  const { pinned, togglePin } = usePinnedPages();
  const recent = useRecentPages();
  const navByPath = useMemo(() => new Map(visibleNavItems(user?.role).map((i) => [i.to, i])), [user?.role]);
  const pinnedItems = pinned.map((p) => navByPath.get(p)).filter((i): i is NonNullable<typeof i> => !!i);
  const recentItems = recent.filter((r) => !pinned.includes(r)).map((r) => navByPath.get(r))
    .filter((i): i is NonNullable<typeof i> => !!i).slice(0, 3);
  const badgeFor = (key?: BadgeKey) => (key ? (badges[key] as number) : undefined);

  // Empty the cache too, so the next person to sign in on this tab never sees the previous session's data
  async function handleLogout() { await hqSignOutSignal(user?.role); queryClient.clear(); logout(); navigate('/login'); }

  return (
    <Sidebar collapsible="icon" variant="sidebar" role="complementary" aria-label="Menu and account">
      {/* Brand */}
      <SidebarHeader style={{ padding: '14px 12px 10px' }}>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              asChild
              tooltip="Lucky Stop Admin"
              style={{ padding: '6px 8px', borderRadius: 10, cursor: 'pointer' }}
            >
              {/* A real link (it was a div with a click handler, so the keyboard could not reach it) */}
              <NavLink to="/" end aria-label="Lucky Stop Admin, go to the Dashboard">
                {/* Logo mark */}
                <div style={{
                  width: 34,
                  height: 34,
                  borderRadius: 9,
                  flexShrink: 0,
                  background: '#D62839',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                  <Fuel style={{ width: 17, height: 17, color: '#fff' }} />
                </div>

                {/* Brand name */}
                <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1, minWidth: 0 }}>
                  <span style={{
                    fontWeight: 700,
                    fontSize: 14,
                    color: '#ffffff',
                  }}>
                    Lucky Stop
                  </span>
                  <span style={{
                    fontSize: 12,
                    color: '#8fa0b8',
                    marginTop: 3,
                    fontWeight: 500,
                  }}>
                    Admin Console
                  </span>
                </div>
              </NavLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent role="navigation" aria-label="Main menu" style={{
        padding: '2px 0',
        scrollbarWidth: 'thin',
        scrollbarColor: '#2a4062 transparent',
      }}>
        {/* Pinned, if any: a page saved from the command palette (Shift+Enter there) */}
        {pinnedItems.length > 0 && (
          <>
            <SidebarGroup>
              <SidebarGroupLabel>Pinned</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {pinnedItems.map((item) => (
                    <SidebarNavItem
                      key={item.to}
                      to={item.to}
                      icon={<item.icon size={16} />}
                      label={item.label}
                      badge={badgeFor(item.badgeKey)}
                      end={item.to === '/'}
                      onUnpin={() => togglePin(item.to)}
                    />
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
            <SidebarSeparator />
          </>
        )}

        {/* Recent, if any: opened through the command palette a moment ago, so it does not have to be found again */}
        {recentItems.length > 0 && (
          <>
            <SidebarGroup>
              <SidebarGroupLabel>Recent</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {recentItems.map((item) => (
                    <SidebarNavItem
                      key={item.to}
                      to={item.to}
                      icon={<item.icon size={16} />}
                      label={item.label}
                      badge={badgeFor(item.badgeKey)}
                      end={item.to === '/'}
                    />
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
            <SidebarSeparator />
          </>
        )}

        {/* Overview */}
        <SidebarGroup>
          <SidebarGroupLabel>Overview</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarNavItem to="/" icon={<LayoutDashboard size={16} />} label="Dashboard" end />
              <SidebarNavItem to="/inventory-analytics" icon={<Package size={16} />} label="Inventory intelligence" />
              {isDevAdmin && (
                <SidebarNavItem to="/analytics" icon={<TrendingUp size={16} />} label="Analytics" />
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarSeparator />

        {/* Menu groups reorganised 2026-11-27 (owner): Cuatro on his own near the top; products and stock together (they were under
            People); hot food on its own; Cashback rates with the other setup pages (it was under Reports). Keep lib/navItems.ts the same. */}

        {(isDevAdmin || isSuperAdmin) && (
          <>
            <SidebarSeparator />
            <SidebarGroup>
              <SidebarGroupLabel>Mascot</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarNavItem to="/cuatro" icon={<Clover size={16} color="#4ade80" />} label="Cuatro" />
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </>
        )}

        <SidebarSeparator />

        <SidebarGroup>
          <SidebarGroupLabel>Customers & rewards</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarNavItem to="/offers" icon={<Tag size={16} />} label="Offers" badge={offerRequestsPendingCount} />
              {(isDevAdmin || isSuperAdmin) && (
                <SidebarNavItem to="/engagement" icon={<Sparkles size={16} />} label="Engagement" />
              )}
              <SidebarNavItem to="/catalog" icon={<Gift size={16} />} label="Rewards catalog" />
              <SidebarNavItem to="/notices" icon={<Pin size={16} />} label="Notices" />
              {isDevAdmin && (
                <SidebarNavItem to="/promotions" icon={<Megaphone size={16} />} label="Promotions" badge={promotionsPendingCount} />
              )}
              {(isDevAdmin || isSuperAdmin) && (
                <SidebarNavItem to="/missing-persons" icon={<UserSearch size={16} />} label="Missing persons" badge={missingRequestsPendingCount} />
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {(isDevAdmin || isSuperAdmin) && (
          <>
            <SidebarSeparator />
            <SidebarGroup>
              <SidebarGroupLabel>Hot food</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarNavItem to="/hot-food" icon={<Flame size={16} />} label="Hot food" badge={hotFoodPendingCount} />
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </>
        )}

        <SidebarSeparator />

        <SidebarGroup>
          <SidebarGroupLabel>Products & stock</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarNavItem to="/items" icon={<Boxes size={16} />} label="Items" />
              <SidebarNavItem to="/labels" icon={<Printer size={16} />} label="Labels" />
              <SidebarNavItem to="/scanned-products" icon={<Barcode size={16} />} label="Scanned products" />
              <SidebarNavItem to="/pdi-invoices" icon={<ReceiptText size={16} />} label="Invoices to PDI" />
              {(isDevAdmin || isSuperAdmin) && (
                <SidebarNavItem to="/order-list" icon={<ShoppingCart size={16} />} label="Order list" badge={categoriesPendingCount + orderDueCount} />
              )}
              <SidebarNavItem to="/store-requests" icon={<ClipboardList size={16} />} label="Requests" badge={requestsPendingCount} />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarSeparator />

        <SidebarGroup>
          <SidebarGroupLabel>People</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarNavItem to="/chat" icon={<MessageSquare size={16} />} label="Chat" badge={chatUnreadCount} />
              <SidebarNavItem to="/scheduling" icon={<Calendar size={16} />} label="Scheduling" badge={schedulingPendingCount} />
              {(isDevAdmin || isSuperAdmin) && (
                <SidebarNavItem to="/staff" icon={<Users size={16} />} label="Staff" />
              )}
              {(isDevAdmin || isSuperAdmin) && (
                <SidebarNavItem to={disputesPendingCount > 0 ? '/customers?tab=disputes' : '/customers'} icon={<UserCircle size={16} />} label="Customers" badge={disputesPendingCount} />
              )}
              {(isDevAdmin || isSuperAdmin) && (
                <SidebarNavItem to="/grant-redeem" icon={<ScanLine size={16} />} label="Grant & Redeem" />
              )}
              {(isDevAdmin || isSuperAdmin) && (
                <SidebarNavItem to="/careers" icon={<Briefcase size={16} />} label="Careers" badge={careersNewCount} />
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarSeparator />

        <SidebarGroup>
          <SidebarGroupLabel>Reports</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarNavItem to="/transactions" icon={<Receipt size={16} />} label="Transactions" badge={transactionsPendingCount} />
              <SidebarNavItem to="/daily-reports" icon={<ClipboardCheck size={16} />} label="Daily reports" />
              <SidebarNavItem to="/daily-tasks" icon={<ListChecks size={16} />} label="Daily tasks" />
              {(isDevAdmin || isSuperAdmin) && (
                <SidebarNavItem to="/leaderboard" icon={<Trophy size={16} />} label="Leaderboard" />
              )}
              {isDevAdmin && (
                <SidebarNavItem to="/activity" icon={<Activity size={16} />} label="Activity log" />
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {(isDevAdmin || isSuperAdmin) && (
          <>
            <SidebarSeparator />
            <SidebarGroup>
              <SidebarGroupLabel>Setup</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarNavItem to="/stores" icon={<Store size={16} />} label="Stores" />
                  <SidebarNavItem to="/rates" icon={<Percent size={16} />} label="Cashback rates" />
                  <SidebarNavItem to="/settings" icon={<SlidersHorizontal size={16} />} label="Settings" />
                  {isDevAdmin && (
                    <SidebarNavItem to="/billing" icon={<CreditCard size={16} />} label="Billing" badge={billingPendingCount} />
                  )}
                  {isSuperAdmin && (
                    <SidebarNavItem to="/my-billing" icon={<CreditCard size={16} />} label="Billing" badge={billingPendingCount} />
                  )}
                  <SidebarNavItem to="/notifications" icon={<Bell size={16} />} label="Notifications" badge={unreadCount} />
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </>
        )}

        <SidebarSeparator />

        {/* Support - StoreManager+ (submits/views own tickets; DevAdmin gets the full inbox) */}
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarNavItem to="/support" icon={<Headphones size={16} />} label="Support" badge={supportUnread} />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarSeparator />

        {/* Docs */}
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarNavItem to="/documents" icon={<FileText size={16} />} label="Docs" />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      {/* Footer: user identity + sign out */}
      <SidebarFooter style={{ padding: '8px 10px 10px' }}>
        {/* Divider */}
        <div style={{
          height: 1,
          background: '#1f3350',
          marginBottom: 8,
        }} />

        {/* Profile link */}
        <NavLink
          to="/profile"
          style={{ textDecoration: 'none', display: 'block' }}
        >
          {({ isActive }) => (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '6px 8px',
              borderRadius: 8,
              cursor: 'pointer',
              transition: 'background 150ms ease',
              background: isActive ? '#1a2f4d' : 'transparent',
            }}
              onMouseEnter={e => {
                if (!isActive) (e.currentTarget as HTMLDivElement).style.background = '#16273f';
              }}
              onMouseLeave={e => {
                if (!isActive) (e.currentTarget as HTMLDivElement).style.background = 'transparent';
              }}
            >
              {/* Avatar */}
              <div style={{
                width: 30,
                height: 30,
                borderRadius: '50%',
                background: '#D62839',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
                fontWeight: 700,
                fontSize: 11,
                letterSpacing: '0.02em',
                flexShrink: 0,
                overflow: 'hidden',
              }}>
                {user?.avatarUrl ? <img src={user.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : initials}
              </div>

              {/* Name + role */}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: '#ffffff',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}>
                  {user?.name || user?.phone}
                </div>
                <div style={{
                  fontSize: 10.5,
                  color: '#8fa0b8',
                  marginTop: 1,
                }}>
                  {roleLabel}
                </div>
              </div>

              <ChevronRight size={12} style={{
                color: '#5d7090',
                flexShrink: 0,
              }} />
            </div>
          )}
        </NavLink>

        {/* Sign out */}
        <button
          onClick={handleLogout}
          style={{
            width: '100%',
            marginTop: 2,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 8px',
            borderRadius: 8,
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            color: '#8fa0b8',
            fontSize: 12.5,
            fontWeight: 500,
            transition: 'color 150ms ease, background 150ms ease',
            fontFamily: 'inherit',
          }}
          onMouseEnter={e => {
            (e.currentTarget as HTMLButtonElement).style.background = 'rgba(214, 40, 57, 0.18)';
            (e.currentTarget as HTMLButtonElement).style.color = '#ff9aa4';
          }}
          onMouseLeave={e => {
            (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
            (e.currentTarget as HTMLButtonElement).style.color = '#8fa0b8';
          }}
        >
          <LogOut size={13} />
          <span>Sign out</span>
        </button>
      </SidebarFooter>
    </Sidebar>
  );
}
