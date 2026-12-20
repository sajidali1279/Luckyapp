import { Tabs } from 'expo-router';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { COLORS } from '../../constants';
import { notificationsApi } from '../../services/api';
import DrawerShell, { NavGroup, NavItem } from '../../components/DrawerShell';
import { useAppSettings } from '../../hooks/useAppSettings';
import { useEngagementFlags } from '../../hooks/useEngagement';
import TierUpHost from '../../components/engagement/TierUpHost';
import CuatroGuide from '../../components/cuatro/CuatroGuide';
import WhatsNewHost from '../../components/WhatsNewHost';
import PermissionAskHost from '../../components/PermissionAskHost';
import {
  HomeIcon, StarIcon, ClockIcon, MegaphoneIcon, TrophyIcon,
  BriefcaseIcon, ShoppingBagIcon, BellIcon, FlameIcon,
  UserIcon, BookOpenIcon, ClipboardIcon, GiftIcon, AlertCircleIcon, SparklesIcon,
} from '../../components/Icons';

export default function CustomerLayout() {
  const { t } = useTranslation();
  const { data: notifData } = useQuery({
    queryKey: ['unread-count'],
    queryFn: () => notificationsApi.getUnreadCount(),
    refetchInterval: 30000,
  });
  const unreadCount: number = notifData?.data?.data?.count ?? 0;

  const appSettings = useAppSettings();   // HQ's switches (admin Settings > Features)
  const eng = useEngagementFlags();   // HQ's engagement switches (admin > Engagement)
  const bottomItems: [NavItem, NavItem] = [
    { route: '/(customer)/home',    icon: (p) => <HomeIcon {...p} strokeWidth={2} />, label: t('nav.home') },
    { route: '/(customer)/rewards', icon: (p) => <StarIcon {...p} strokeWidth={2} />, label: t('nav.rewards') },
  ];

  const groups: NavGroup[] = [
    {
      title: t('nav.groupMain'),
      items: [
        { route: '/(customer)/home',     icon: (p) => <HomeIcon {...p} />,    label: t('nav.home') },
        { route: '/(customer)/rewards',  icon: (p) => <StarIcon {...p} />,    label: t('nav.rewards') },
        { route: '/(customer)/history',  icon: (p) => <ClockIcon {...p} />,   label: t('nav.history') },
        ...(appSettings.features.hotFoodOrdering ? [{ route: '/(customer)/hot-food', icon: (p: any) => <FlameIcon {...p} />, label: t('nav.hotFood') }] : []),
      ],
    },
    {
      title: t('nav.groupDiscover'),
      items: [
        { route: '/(customer)/invite-friends',  icon: (p) => <GiftIcon {...p} />,        label: t('nav.inviteFriends') },
        { route: '/(customer)/ads',             icon: (p) => <MegaphoneIcon {...p} />,   label: t('nav.adsPromos') },
        { route: '/(customer)/leaderboard',     icon: (p) => <TrophyIcon {...p} />,      label: t('nav.leaderboard') },
        ...(eng && (eng.badges || eng.storeGoals || eng.streaks.enabled) ? [{ route: '/(customer)/progress', icon: (p: any) => <StarIcon {...p} />, label: t('nav.myProgress') }] : []),
        ...(eng?.gasAlerts ? [{ route: '/(customer)/gas-alerts', icon: (p: any) => <BellIcon {...p} />, label: t('nav.gasAlerts') }] : []),
        { route: '/(customer)/careers',         icon: (p) => <BriefcaseIcon {...p} />,   label: t('nav.careers') },
        { route: '/(customer)/request-product', icon: (p) => <ShoppingBagIcon {...p} />, label: t('nav.requestProduct') },
        { route: '/(customer)/missing/request', icon: (p) => <AlertCircleIcon {...p} />, label: t('nav.missingRequest') },
      ],
    },
    {
      title: t('nav.groupAccount'),
      items: [
        { route: '/(customer)/notifications', icon: (p) => <BellIcon {...p} />,      label: t('nav.alerts'), badge: unreadCount },
        { route: '/(customer)/my-disputes',   icon: (p) => <ClipboardIcon {...p} />, label: t('nav.myDisputes') },
        { route: '/(customer)/guide',         icon: (p) => <BookOpenIcon {...p} />,  label: t('nav.guide') },
        { route: '/(customer)/whats-new',     icon: (p) => <SparklesIcon {...p} />,  label: t('nav.whatsNew') },
        { route: '/(customer)/profile',       icon: (p) => <UserIcon {...p} />,      label: t('nav.profile') },
      ],
    },
  ];

  return (
    <View style={{ flex: 1 }}>
    {/* Cuatro, the on-screen guide (2026-10-27, HQ switch in admin > Engagement > Cuatro): over the screens, under the side menu */}
    <DrawerShell bottomItems={bottomItems} groups={groups} headerColor={COLORS.primary} floating={<CuatroGuide />}>
      <Tabs screenOptions={{ headerShown: false, tabBarStyle: { display: 'none' } }}>
        <Tabs.Screen name="home" />
        <Tabs.Screen name="scan-receipt" />
        <Tabs.Screen name="receipt-photo" />
        <Tabs.Screen name="missing/[id]" />
        <Tabs.Screen name="missing/request" />
        <Tabs.Screen name="rewards" />
        <Tabs.Screen name="ads" />
        <Tabs.Screen name="history" />
        <Tabs.Screen name="hot-food" />
        <Tabs.Screen name="notifications" />
        <Tabs.Screen name="leaderboard" />
        <Tabs.Screen name="careers" />
        <Tabs.Screen name="request-product" />
        <Tabs.Screen name="my-disputes" />
        <Tabs.Screen name="guide" />
        <Tabs.Screen name="profile" />
        <Tabs.Screen name="invite-friends" />
        <Tabs.Screen name="progress" />
        <Tabs.Screen name="gas-alerts" />
        <Tabs.Screen name="games" />
        <Tabs.Screen name="whats-new" />
      </Tabs>
    </DrawerShell>
    {/* the one-time tier celebration, over every customer screen and the bottom bar (2026-10-24) */}
    <TierUpHost />
    {/* "What's new in 1.9.7": once per version after an update (2026-12-14) */}
    <WhatsNewHost />
    {/* Cuatro asks to turn on notifications or location, now and then, after points land (2026-12-20) */}
    <PermissionAskHost />
    </View>
  );
}
