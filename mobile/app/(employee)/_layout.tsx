import { Tabs } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { COLORS } from '../../constants';
import { notificationsApi, hotFoodApi, chatApi } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import DrawerShell, { NavGroup, NavItem } from '../../components/DrawerShell';
import ShiftCheckIn from '../../components/ShiftCheckIn';
import { useAppSettings } from '../../hooks/useAppSettings';
import {
  HomeIcon, CameraIcon, CalendarIcon, MessageCircleIcon,
  ClipboardIcon, BellIcon, TrophyIcon, PackageIcon, FlameIcon,
  UserIcon, BookOpenIcon, FileCheckIcon, ListChecksIcon, TagIcon, ClockIcon, DollarSignIcon, GasPumpIcon,
} from '../../components/Icons';

export default function EmployeeLayout() {
  const { t } = useTranslation();
  const { user } = useAuthStore();
  const app = useAppSettings();

  // Across every store the employee is assigned to, not just their first , 
  // otherwise a multi-store employee's badge only ever reflected one store.
  const { data: hotFoodCountData } = useQuery({
    queryKey: ['hot-food-pending-count'],
    queryFn: () => hotFoodApi.getMyStoresPendingCount(),
    refetchInterval: 30_000,
  });
  const hotFoodCount: number = hotFoodCountData?.data?.data?.count ?? 0;

  // (No schedule badge: it counted every unstaffed shift, a manager's job, and sat at 99+ (2026-10-10). Open shifts show on My Schedule.)

  const { data: notifData } = useQuery({
    queryKey: ['unread-count'],
    queryFn: () => notificationsApi.getUnreadCount(),
    refetchInterval: 30000,
  });
  const unreadCount: number = notifData?.data?.data?.count ?? 0;

  const { data: chatUnreadData } = useQuery({
    queryKey: ['chat-unread-count'],
    queryFn: () => chatApi.getUnreadCount(),
    refetchInterval: 30000,
  });
  const chatUnread: number = chatUnreadData?.data?.data?.count ?? 0;

  const bottomItems: [NavItem, NavItem] = [
    { route: '/(employee)/home', icon: (p) => <HomeIcon {...p} strokeWidth={2} />,   label: t('nav.home') },
    { route: '/(employee)/scan', icon: (p) => <CameraIcon {...p} strokeWidth={2} />, label: t('nav.scan') },
  ];

  const groups: NavGroup[] = [
    {
      title: t('nav.groupMain'),
      items: [
        { route: '/(employee)/home', icon: (p) => <HomeIcon {...p} />,   label: t('nav.home') },
        { route: '/(employee)/scan', icon: (p) => <CameraIcon {...p} />, label: t('nav.scanGrant') },
        { route: '/(employee)/recent', icon: (p) => <ClockIcon {...p} />, label: t('nav.recentSales') },
        { route: '/(employee)/price-check', icon: (p) => <DollarSignIcon {...p} />, label: t('nav.priceCheck') },
        ...(app.features.employeeGasPrices ? [{ route: '/(employee)/gas-price', icon: (p: any) => <GasPumpIcon {...p} />, label: t('nav.gasPrice') }] : []),
      ],
    },
    {
      title: t('nav.groupWork'),
      items: [
        { route: '/(employee)/schedule',   icon: (p) => <CalendarIcon {...p} />,      label: t('nav.schedule') },
        { route: '/(employee)/chat',       icon: (p) => <MessageCircleIcon {...p} />, label: t('nav.chat'), badge: chatUnread },
        { route: '/(employee)/requests',   icon: (p) => <ClipboardIcon {...p} />,     label: t('nav.requests') },
        { route: '/(employee)/labels',     icon: (p) => <TagIcon {...p} />,           label: t('nav.labels') },
        { route: '/(employee)/stock-request', icon: (p) => <PackageIcon {...p} />,       label: t('nav.stockRequest') },
        { route: '/(employee)/hot-food',      icon: (p) => <FlameIcon {...p} />,         label: t('nav.hotFoodOrders'), badge: hotFoodCount },
        { route: '/(employee)/daily-report',  icon: (p) => <FileCheckIcon {...p} />,     label: t('nav.dailyReport') },
        { route: '/(employee)/daily-tasks',   icon: (p) => <ListChecksIcon {...p} />,    label: t('nav.dailyTasks') },
      ],
    },
    {
      title: t('nav.groupAccount'),
      items: [
        { route: '/(employee)/notifications', icon: (p) => <BellIcon {...p} />,      label: t('nav.alerts'), badge: unreadCount },
        { route: '/(employee)/leaderboard',   icon: (p) => <TrophyIcon {...p} />,    label: t('nav.staffRankings') },
        { route: '/(employee)/guide',         icon: (p) => <BookOpenIcon {...p} />,  label: t('nav.guide') },
        { route: '/(employee)/profile',       icon: (p) => <UserIcon {...p} />,      label: t('nav.profile') },
      ],
    },
  ];

  return (
    <>
    {/* Checks in at the store they are working at, when the app opens during a shift (2026-10-11) */}
    <ShiftCheckIn />
    <DrawerShell bottomItems={bottomItems} groups={groups} headerColor={COLORS.secondary}>
      <Tabs screenOptions={{ headerShown: false, tabBarStyle: { display: 'none' } }}>
        <Tabs.Screen name="home" />
        <Tabs.Screen name="scan" />
        <Tabs.Screen name="recent" />
        <Tabs.Screen name="price-check" />
        <Tabs.Screen name="gas-price" />
        <Tabs.Screen name="schedule" />
        <Tabs.Screen name="chat" />
        <Tabs.Screen name="requests" />
        <Tabs.Screen name="labels" />
        <Tabs.Screen name="stock-request" />
        <Tabs.Screen name="hot-food" />
        <Tabs.Screen name="daily-report" />
        <Tabs.Screen name="daily-tasks" />
        <Tabs.Screen name="notifications" />
        <Tabs.Screen name="leaderboard" />
        <Tabs.Screen name="guide" />
        <Tabs.Screen name="profile" />
      </Tabs>
    </DrawerShell>
    </>
  );
}
