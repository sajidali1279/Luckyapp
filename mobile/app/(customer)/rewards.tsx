import { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  StatusBar,
  FlatList,
  ActivityIndicator,
  Modal,
  Alert,
  Animated,
  TextInput,
} from 'react-native';
import { Text } from '../../components/ScaledText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Toast from 'react-native-toast-message';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../../store/authStore';
import { catalogApi, pointsApi } from '../../services/api';
import { COLORS, TIER_CONFIG } from '../../constants';
import { StarIcon, TagIcon, ClockIcon, XIcon } from '../../components/Icons';
import { REWARD_CATS, REWARD_CAT_ORDER, REWARD_CAT_FALLBACK_COLORS, REWARD_POINT_BANDS } from '../../constants/rewardCategories';
import ErrorState from '../../components/ErrorState';
import { useHighlightParam } from '../../hooks/useHighlightParam';
import PulseHighlight from '../../components/PulseHighlight';
import { useLiveTierConfig } from '../../hooks/useLiveTierConfig';
import ModalToastHost from '../../components/ModalToastHost';
import LargeTitleHeader, { useLargeTitleScroll } from '../../components/LargeTitleHeader';
import { haptic } from '../../utils/haptics';
import ProgressRing from '../../components/ProgressRing';
import { askForRatingSoon } from '../../utils/ratePrompt';
import { tellGuide } from '../../components/cuatro/guideEvents';
import { useLocalSearchParams, useFocusEffect } from 'expo-router';
import { useAppSettings } from '../../hooks/useAppSettings';
import { usePoll } from '../../hooks/usePoll';



// Shown only until the live rate loads (see liveGasBonusCents below) - today's real values, kept only as
// a brief loading-state fallback, never the source of truth.
const GAS_BONUS_FALLBACK: Record<string, number> = { GOLD: 5, DIAMOND: 7, PLATINUM: 10 };

// The gas-bonus line's cents used to be baked into one translation key per specific value
// (benefitGasBonus5/7/10) - a rate change on the admin Rates page could never reach it. `needsGasCents`
// marks the one shared key (customerRewards.benefitGasBonus, "{{cents}}" interpolated) that reads the
// live gasBonusCentsPerGallon at render time instead.
const TIER_BENEFITS: Record<string, { key: string; textKey: string; isDaily: boolean; needsGasCents?: boolean }[]> = {
  BRONZE:   [],
  SILVER:   [{ key: 'silverRefills', textKey: 'customerRewards.benefitSilverRefills', isDaily: true }],
  GOLD:     [
    { key: 'dailyRefill', textKey: 'customerRewards.benefitDailyRefill', isDaily: true },
    { key: 'gasBonus', textKey: 'customerRewards.benefitGasBonus', isDaily: false, needsGasCents: true },
  ],
  DIAMOND:  [
    { key: 'dailyRefill', textKey: 'customerRewards.benefitDailyRefill', isDaily: true },
    { key: 'gasBonus', textKey: 'customerRewards.benefitGasBonus', isDaily: false, needsGasCents: true },
  ],
  PLATINUM: [
    { key: 'dailyRefill', textKey: 'customerRewards.benefitDailyRefill', isDaily: true },
    { key: 'gasBonus', textKey: 'customerRewards.benefitGasBonus', isDaily: false, needsGasCents: true },
  ],
};

// ─── Catalog config ────────────────────────────────────────────────────────────
// The product types (Drinks, Snacks, ...) live in constants/rewardCategories.ts, shared with Home's rewards row
const CAT_DISPLAY = REWARD_CATS;
const CAT_FALLBACK_COLORS = REWARD_CAT_FALLBACK_COLORS;

function getCatCfg(
  key: string,
  t: (key: string, options?: Record<string, unknown>) => string,
  idx = 0
): { label: string; emoji: string; color: string } {
  const known = CAT_DISPLAY[key];
  if (known) return { label: t(known.labelKey), emoji: known.emoji, color: known.color };
  return {
    label: key.replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase()),
    emoji: '🏷️',
    color: CAT_FALLBACK_COLORS[idx % CAT_FALLBACK_COLORS.length],
  };
}

// ─── Countdown hook ────────────────────────────────────────────────────────────
function useCountdown(expiresAt: string | null) {
  // Starts from the real time left, not 0: a 0 for the first moment read as "expired", so the code sheet flashed the expired screen (and the
  // banner vanished) each time it opened, before the first tick put the time in
  const [remaining, setRemaining] = useState(() => (expiresAt ? Math.max(0, new Date(expiresAt).getTime() - Date.now()) : 0));
  useEffect(() => {
    if (!expiresAt) return;
    const tick = () => setRemaining(Math.max(0, new Date(expiresAt).getTime() - Date.now()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);
  const mins = Math.floor(remaining / 60000);
  const secs = Math.floor((remaining % 60000) / 1000);
  return { remaining, mins, secs, expired: remaining === 0 };
}

// ─── Tier progress bar ─────────────────────────────────────────────────────────
// Takes the live-merged tier config as a prop (fetched once by the screen, not re-fetched per component) so
// the "how far to the next tier" math always agrees with the real, current threshold the server will use -
// this used to read a second, separately hardcoded TIER_THRESHOLDS table that could disagree with a rate
// change on the admin Rates page just like the fixed benefit text could.
function TierProgressBar({ tier, periodPts, tierConfig }: { tier: string; periodPts: number; tierConfig: typeof TIER_CONFIG }) {
  const { t } = useTranslation();
  const cfg = tierConfig[tier] || tierConfig.BRONZE;
  const nextTier = cfg.next;
  if (!nextTier) {
    return (
      <View style={pb.container}>
        <View style={pb.row}>
          <Text style={pb.tierLabel}>{cfg.emoji} {cfg.label}</Text>
          <Text style={pb.maxLabel}>{t('customerRewards.maxTier')}</Text>
        </View>
        <View style={pb.track}><View style={[pb.fill, { width: '100%', backgroundColor: cfg.color }]} /></View>
      </View>
    );
  }
  const nextCfg = tierConfig[nextTier];
  const from = cfg.thresholdPts;
  const to = cfg.nextThresholdPts ?? nextCfg.thresholdPts;
  const progress = Math.min(1, Math.max(0, (periodPts - from) / (to - from)));
  const remaining = Math.max(0, to - periodPts);
  return (
    <View style={pb.container}>
      <View style={pb.row}>
        <Text style={pb.tierLabel}>{cfg.emoji} {cfg.label}</Text>
        <Text style={pb.nextLabel}>{nextCfg.emoji} {nextCfg.label}</Text>
      </View>
      <View style={pb.track}>
        <View style={[pb.fill, { width: `${Math.round(progress * 100)}%`, backgroundColor: cfg.color }]} />
      </View>
      <View style={pb.row}>
        <Text style={pb.ptsLabel}>{t('customerRewards.ptsThisPeriod', { points: periodPts.toLocaleString() })}</Text>
        <Text style={pb.remainLabel}>{t('customerRewards.ptsToGo', { points: remaining.toLocaleString() })}</Text>
      </View>
    </View>
  );
}

// ─── Active redemption banner ──────────────────────────────────────────────────
function ActiveRedemptionBanner({ redemption, onCancel }: { redemption: any; onCancel: () => void }) {
  const { t } = useTranslation();
  const { mins, secs, expired } = useCountdown(redemption.expiresAt);
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const anim = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1.03, duration: 800, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 800, useNativeDriver: true }),
    ]));
    anim.start();
    return () => anim.stop();
  }, []);
  if (expired) return null;
  const urgency = mins < 5;
  return (
    <Animated.View style={[r.activeBanner, urgency && r.activeBannerUrgent, { transform: [{ scale: pulse }] }]}>
      <View style={r.activeBannerLeft}>
        <Text style={r.activeBannerEmoji}>{redemption.catalogItem?.emoji || '🎁'}</Text>
        <View style={r.activeBannerInfo}>
          <Text style={r.activeBannerTitle}>{redemption.catalogItem?.title}</Text>
          <Text style={r.activeBannerSub}>{t('customerRewards.showCodeToCashier')}</Text>
        </View>
      </View>
      <View style={r.activeBannerRight}>
        <View style={r.codeBox}><Text style={r.codeText}>{redemption.redemptionCode}</Text></View>
        <Text style={[r.timerText, urgency && { color: '#E63946' }]}>
          {mins}:{secs.toString().padStart(2, '0')}
        </Text>
        <TouchableOpacity
          onPress={onCancel}
          style={r.cancelSmall}
          accessibilityRole="button"
          accessibilityLabel={t('customerRewards.cancelRedemptionA11y', { title: redemption.catalogItem?.title })}
          hitSlop={{ top: 12, bottom: 12, left: 10, right: 10 }}
        >
          <Text style={r.cancelSmallText}>{t('customerRewards.cancel')}</Text>
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}

// ─── Catalog tile ──────────────────────────────────────────────────────────────
// Every tile the same height: the icon, a two-line title, one line of detail, the cost with a bar of how close the customer is,
// and one full-width button. A tile the customer can afford opens the redeem sheet from anywhere on it.
function CatalogTile({ item, pts, onRedeem }: { item: any; pts: number; onRedeem: (item: any) => void }) {
  const { t } = useTranslation();
  const catCfg = getCatCfg(item.category, t);
  const canAfford = pts >= item.pointsCost;
  const shortage = item.pointsCost - pts;
  const progress = Math.max(0.04, Math.min(1, pts / Math.max(1, item.pointsCost)));
  const open = () => { if (canAfford) { haptic.tap(); onRedeem(item); } };
  return (
    <TouchableOpacity
      style={[ct.tile, canAfford && { borderColor: catCfg.color + '55' }]}
      onPress={open}
      activeOpacity={canAfford ? 0.85 : 1}
      disabled={!canAfford}
      accessibilityRole="button"
      accessibilityState={{ disabled: !canAfford }}
      accessibilityLabel={canAfford
        ? t('customerRewards.redeemItemA11y', { title: item.title, points: item.pointsCost.toLocaleString() })
        : `${item.title}, ${t('customerRewards.shortagePts', { points: shortage.toLocaleString() })}`}
    >
      <View style={[ct.top, { backgroundColor: catCfg.color + '14' }]}>
        <Text style={[ct.catTagText, { color: catCfg.color }]} numberOfLines={1}>{catCfg.emoji} {catCfg.label}</Text>
        <View style={ct.emojiRing}><Text style={ct.emoji}>{item.emoji || '🎁'}</Text></View>
      </View>
      <View style={ct.body}>
        <Text style={ct.title} numberOfLines={2}>{item.title}</Text>
        <Text style={ct.desc} numberOfLines={1}>
          {item.category === 'HOT_FOODS' ? t('customerRewards.selectLocationsNote') : (item.description || ' ')}
        </Text>
        <View style={ct.costRow}>
          <Text style={[ct.costPts, { color: canAfford ? catCfg.color : COLORS.text }]}>{item.pointsCost.toLocaleString()}</Text>
          <Text style={ct.costLabel}>{t('customerRewards.pts')}</Text>
          {!canAfford && <Text style={ct.toGo} numberOfLines={1}>{t('customerRewards.toGoShort', { points: shortage.toLocaleString() })}</Text>}
        </View>
        <View style={ct.track}><View style={[ct.fill, { width: `${progress * 100}%`, backgroundColor: canAfford ? catCfg.color : '#C9CED6' }]} /></View>
        <View style={[ct.btn, canAfford ? { backgroundColor: catCfg.color } : ct.btnLocked]}>
          <Text style={[ct.btnText, !canAfford && { color: COLORS.textMuted }]}>
            {canAfford ? t('customerRewards.redeemBtn') : t('customerRewards.lockedBtn')}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

// ─── Redeem confirmation modal ─────────────────────────────────────────────────
function RedeemModal({ item, pts, onConfirm, onClose, loading }: {
  item: any; pts: number; onConfirm: () => void; onClose: () => void; loading: boolean;
}) {
  const { t } = useTranslation();
  const { limits } = useAppSettings();   // HQ's numbers in these words (Settings, 2026-10-17)
  const catCfg = getCatCfg(item.category, t);
  const remaining = pts - item.pointsCost;
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <View style={md.overlay}>
        <View style={md.sheet}>
          <View style={[md.itemIcon, { backgroundColor: catCfg.color + '18' }]}>
            <Text style={md.itemEmoji}>{item.emoji || '🎁'}</Text>
          </View>
          <Text style={md.itemTitle}>{item.title}</Text>
          {item.description ? <Text style={md.itemDesc}>{item.description}</Text> : null}
          <View style={md.costRow}>
            <View style={md.costBox}>
              <Text style={md.costLabel}>{t('customerRewards.costLabel')}</Text>
              <Text style={md.costVal}>{t('customerRewards.ptsValue', { points: item.pointsCost.toLocaleString() })}</Text>
            </View>
            <View style={md.arrowLine} />
            <View style={md.costBox}>
              <Text style={md.costLabel}>{t('customerRewards.remainingLabel')}</Text>
              <Text style={[md.costVal, { color: remaining < 0 ? '#E63946' : COLORS.success }]}>
                {t('customerRewards.ptsValue', { points: remaining.toLocaleString() })}
              </Text>
            </View>
          </View>
          <View style={md.warningBox}>
            <ClockIcon size={20} color="#F4A226" strokeWidth={2} />
            <Text style={md.warningText}>
              {t('customerRewards.warningPart1')} <Text style={{ fontWeight: '800' }}>{t('customerRewards.warningMinutes', { minutes: limits.rewardHoldMinutes })}</Text> {t('customerRewards.warningPart2')}
            </Text>
          </View>
          <TouchableOpacity
            style={[md.confirmBtn, { backgroundColor: catCfg.color }, loading && { opacity: 0.6 }]}
            onPress={onConfirm} disabled={loading} activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('customerRewards.confirmRedeemA11y', { title: item.title, points: item.pointsCost.toLocaleString() })}
          >
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={md.confirmBtnText}>{t('customerRewards.redeemNowBtn', { points: item.pointsCost.toLocaleString() })}</Text>}
          </TouchableOpacity>
          <TouchableOpacity
            style={md.cancelBtn}
            onPress={onClose}
            disabled={loading}
            accessibilityRole="button"
            accessibilityLabel={t('customerRewards.cancelRedemptionModalA11y')}
            hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
          >
            <Text style={md.cancelBtnText}>{t('customerRewards.cancel')}</Text>
          </TouchableOpacity>
        </View>
      </View>
      <ModalToastHost />
    </Modal>
  );
}

// ─── Success modal ─────────────────────────────────────────────────────────────
function SuccessModal({ data, onClose }: { data: any; onClose: () => void }) {
  const { limits } = useAppSettings();   // HQ's numbers in these words (Settings, 2026-10-17)
  const { t } = useTranslation();
  const { mins, secs, expired } = useCountdown(data.expiresAt);
  const urgency = mins < 5;
  if (expired) {
    return (
      <Modal transparent animationType="fade" onRequestClose={onClose}>
        <View style={md.overlay}>
          <View style={[md.sheet, { paddingTop: 32 }]}>
            <View style={[md.itemIcon, { backgroundColor: '#FFF0F0', width: 80, height: 80, borderRadius: 24 }]}>
              <Text style={{ fontSize: 40 }}>⏰</Text>
            </View>
            <Text style={[md.itemTitle, { marginTop: 12, color: '#E63946' }]}>{t('customerRewards.expiredTitle')}</Text>
            <Text style={md.itemDesc}>{t('customerRewards.expiredDesc', { minutes: limits.rewardHoldMinutes })}</Text>
            <View style={suc.refundCard}>
              <Text style={suc.refundIcon}>✅</Text>
              <View>
                <Text style={suc.refundTitle}>{t('customerRewards.refundedTitle')}</Text>
                <Text style={suc.refundSub}>{t('customerRewards.refundedSub', { points: data.pointsSpent })}</Text>
              </View>
            </View>
            <TouchableOpacity
              style={[md.confirmBtn, { backgroundColor: COLORS.primary }]}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t('customerRewards.closeExpiredA11y')}
            >
              <Text style={md.confirmBtnText}>{t('customerRewards.redeemAgainBtn')}</Text>
            </TouchableOpacity>
          </View>
        </View>
        <ModalToastHost />
      </Modal>
    );
  }
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <View style={md.overlay}>
        <View style={[md.sheet, { paddingTop: 32 }]}>
          <View style={[md.itemIcon, { backgroundColor: '#2DC65318', width: 80, height: 80, borderRadius: 24 }]}>
            <Text style={{ fontSize: 40 }}>✅</Text>
          </View>
          <Text style={[md.itemTitle, { marginTop: 12 }]}>{t('customerRewards.activeTitle')}</Text>
          <Text style={md.itemDesc}>{t('customerRewards.activeDesc')}</Text>
          <View style={suc.codeCard}>
            <Text style={suc.codeLabel}>{t('customerRewards.yourCodeLabel')}</Text>
            <Text style={suc.code}>{data.redemptionCode}</Text>
            <Text style={suc.codeHint}>{t('customerRewards.codeHint')}</Text>
          </View>
          <View style={[suc.timerCard, urgency && { borderColor: '#E63946', backgroundColor: '#FFF0F0' }]}>
            <Text style={suc.timerLabel}>{t('customerRewards.expiresInLabel')}</Text>
            <Text style={[suc.timer, urgency && { color: '#E63946' }]}>
              {mins}:{secs.toString().padStart(2, '0')}
            </Text>
            <Text style={suc.timerSub}>{t('customerRewards.timerSub')}</Text>
          </View>
          <TouchableOpacity
            style={[md.confirmBtn, { backgroundColor: COLORS.secondary }]}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('customerRewards.closeConfirmationA11y')}
          >
            <Text style={md.confirmBtnText}>{t('customerRewards.done')}</Text>
          </TouchableOpacity>
        </View>
      </View>
      <ModalToastHost />
    </Modal>
  );
}

// ─── Main screen ───────────────────────────────────────────────────────────────
export default function RewardsScreen() {
  const { limits } = useAppSettings();   // HQ's numbers in these words (Settings, 2026-10-17)
  const { t } = useTranslation();
  const largeTitle = useLargeTitleScroll();
  const { user } = useAuthStore();
  // The balance as it is now each time Rewards comes into view: what a reward costs is checked against it
  useFocusEffect(useCallback(() => { useAuthStore.getState().refreshAccount(); }, []));
  const qc = useQueryClient();
  const highlightedId = useHighlightParam();
  const { tierConfig, liveRates } = useLiveTierConfig();
  const pts = Math.round(Number(user?.pointsBalance || 0) * 100);
  const tier = user?.tier || 'BRONZE';
  const periodPts = Math.round(Number(user?.periodPoints || 0) * 100);
  const tierCfg = tierConfig[tier] || tierConfig.BRONZE;
  const benefits = TIER_BENEFITS[tier] || [];
  const liveGasBonusCents = liveRates?.[tier]?.gasBonusCentsPerGallon;

  const [activeCategory, setActiveCategory] = useState('ALL');
  // Filters (2026-11-29, the owner): words and a points range, on top of the type chips
  const [search, setSearch] = useState('');
  const [band, setBand] = useState('');
  const [selectedItem, setSelectedItem] = useState<any>(null);
  const [successData, setSuccessData] = useState<any>(null);
  const [benefitModal, setBenefitModal] = useState(false);

  const { data: benefitData } = useQuery({
    queryKey: ['my-benefit-status'],
    queryFn: () => pointsApi.getMyBenefitStatus(),
    enabled: tier !== 'BRONZE',
    refetchInterval: usePoll(60000),
  });
  const benefitStatus = benefitData?.data?.data;

  const { data: catalogData, isLoading: catalogLoading, isError: catalogIsError, refetch, isRefetching } = useQuery({
    queryKey: ['catalog'],
    queryFn: () => catalogApi.getActive(),
  });

  const { data: redemptionsData } = useQuery({
    queryKey: ['my-redemptions'],
    queryFn: () => catalogApi.getMyRedemptions(),
    refetchInterval: usePoll(15000),
  });

  // Set on the first tap: redeemMutation.isPending only disables the button on the next render, so a quick double tap sent two redemptions
  const redeemingRef = useRef(false);
  const redeemMutation = useMutation({
    mutationFn: (catalogItemId: string) => catalogApi.initiateRedemption(catalogItemId),
    onSuccess: (res) => {
      setSelectedItem(null);
      setSuccessData(res.data.data);
      askForRatingSoon();   // a reward just redeemed is the best moment to ask (once ever, HQ's switch)
      tellGuide('redeemed');   // Cuatro, if he is on: heart eyes once the code's pop-up is closed
      qc.invalidateQueries({ queryKey: ['my-redemptions'] });
      qc.invalidateQueries({ queryKey: ['catalog'] });
    },
    onError: async (e: any, catalogItemId) => {
      // The answer may have been lost after the server made the code (a weak signal), or a code for this reward is already held:
      // look, and show that code instead of an error (2026-11-15)
      const status = e.response?.status;
      if (status === 0 || status === 400 || (status ?? 0) >= 500) {
        try {
          const mine = await catalogApi.getMyRedemptions();
          const held = (mine.data?.data || []).find((r: any) => r.catalogItemId === catalogItemId && r.status === 'PENDING' && new Date(r.expiresAt) > new Date());
          if (held) {
            setSelectedItem(null);
            setSuccessData({ redemptionId: held.id, redemptionCode: held.redemptionCode, expiresAt: held.expiresAt, pointsSpent: held.pointsSpent });
            qc.invalidateQueries({ queryKey: ['my-redemptions'] });
            return;
          }
        } catch { /* still no connection: say so below */ }
      }
      Toast.show({ type: 'error', text1: e.response?.data?.error || t('customerRewards.redemptionFailedError') });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => catalogApi.cancelRedemption(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-redemptions'] });
      qc.invalidateQueries({ queryKey: ['catalog'] });
      Toast.show({ type: 'success', text1: t('customerRewards.redemptionCancelledTitle'), text2: t('customerRewards.pointsRefundedBody') });
    },
    onError: (e: any) => Toast.show({ type: 'error', text1: e.response?.data?.error || t('customerRewards.cancelFailedError') }),
  });

  const allItems: any[] = catalogData?.data?.data || [];

  // Derive filter tabs from live data, new categories appear automatically (known types in a fixed order, then any others)
  const rank = (k: string) => { const n = REWARD_CAT_ORDER.indexOf(k); return n < 0 ? REWARD_CAT_ORDER.length : n; };
  const categoryKeys = (Array.from(new Set(allItems.map((i: any) => i.category).filter(Boolean))) as string[]).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const categories = [
    { key: 'ALL', label: t('customerRewards.allCategoriesLabel'), emoji: '🏷️', color: COLORS.secondary },
    { key: 'READY', label: t('customerRewards.readyNow'), emoji: '✅', color: COLORS.success },
    ...categoryKeys.map((key, idx) => ({ key, ...getCatCfg(key, t, idx) })),
  ];

  // Redeemable first (cheapest first), then the closest to reach
  const sortedItems = [...allItems].sort((a: any, b: any) => (pts >= a.pointsCost ? 0 : 1) - (pts >= b.pointsCost ? 0 : 1) || a.pointsCost - b.pointsCost);
  const readyItems = sortedItems.filter((i: any) => pts >= i.pointsCost);
  const nextItem = sortedItems.find((i: any) => pts < i.pointsCost);
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const range = REWARD_POINT_BANDS.find((b) => b.key === band);
  const matches = (i: any) => (!range || (i.pointsCost >= range.min && i.pointsCost <= range.max))
    && (words.length === 0 || words.every((w) => `${i.title} ${i.description ?? ''}`.toLowerCase().includes(w)));
  const byCategory = activeCategory === 'READY' ? readyItems : activeCategory === 'ALL' ? sortedItems : sortedItems.filter(i => i.category === activeCategory);
  const filtered = byCategory.filter(matches);
  const narrowing = words.length > 0 || !!range;
  const clearFilters = () => { setSearch(''); setBand(''); setActiveCategory('ALL'); };

  // From Home's rewards row: open that reward's redeem sheet straight away when the customer can afford it
  const { redeem: redeemParam } = useLocalSearchParams<{ redeem?: string }>();
  const openedParamRef = useRef<string | null>(null);
  useEffect(() => {
    if (!redeemParam || openedParamRef.current === redeemParam || allItems.length === 0) return;
    openedParamRef.current = redeemParam;
    const it = allItems.find((i: any) => i.id === redeemParam);
    if (it && pts >= it.pointsCost) setSelectedItem(it);
  }, [redeemParam, allItems.length]);
  const now = new Date();
  const pendingRedemptions: any[] = (redemptionsData?.data?.data || [])
    .filter((r: any) => r.status === 'PENDING' && new Date(r.expiresAt) > now);

  function handleCancelRedemption(redemption: any) {
    Alert.alert(
      t('customerRewards.cancelRedemptionTitle'),
      t('customerRewards.cancelRedemptionMessage', { title: redemption.catalogItem?.title, points: redemption.pointsSpent }),
      [
        { text: t('customerRewards.keepIt'), style: 'cancel' },
        { text: t('customerRewards.cancelRedemptionBtn'), style: 'destructive', onPress: () => cancelMutation.mutate(redemption.id) },
      ]
    );
  }

  return (
    <View style={r.root}>

      {/* ── Header: iPhone-style large title that shrinks as the list scrolls ── */}
      <LargeTitleHeader
        title={t('customerRewards.headerTitle')}
        scrollY={largeTitle.scrollY}
        icon={<StarIcon size={24} color="rgba(255,255,255,0.85)" strokeWidth={1.75} />}
        right={
          <View style={[r.ptsPill, { backgroundColor: tierCfg.color }]}>
            <Text style={r.ptsPillText} maxFontSizeMultiplier={1.2}>{t('customerRewards.ptsValue', { points: pts.toLocaleString() })}</Text>
          </View>
        }
      />

      <FlatList
        data={filtered}
        keyExtractor={item => item.id}
        numColumns={2}
        columnWrapperStyle={r.row}
        contentContainerStyle={r.body}
        onRefresh={() => {   // the balance too (2026-10-16), and the tier benefit and redemptions (2026-10-17)
          refetch(); useAuthStore.getState().refreshAccount();
          qc.invalidateQueries({ queryKey: ['my-benefit-status'] }); qc.invalidateQueries({ queryKey: ['my-redemptions'] });
        }}
        refreshing={isRefetching}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScroll={largeTitle.onScroll}
        scrollEventThrottle={largeTitle.scrollEventThrottle}
        ListHeaderComponent={
          <>
            {/* ── Balance card + tier ── */}
            <View style={[r.balanceCard, { backgroundColor: tierCfg.color }]}>
              <View style={r.balanceCardTop}>
                <View>
                  <Text style={r.balanceLabel}>{t('customerRewards.balanceLabel')}</Text>
                  <Text style={r.balanceAmount}>{pts.toLocaleString()}</Text>
                  <Text style={r.balanceSub}>{t('customerRewards.pointsWord')}</Text>
                </View>
                <View style={r.tierBadgeLarge}>
                  <Text style={r.tierBadgeLargeEmoji}>{tierCfg.emoji}</Text>
                  <Text style={r.tierBadgeLargeLabel}>{tierCfg.label}</Text>
                </View>
              </View>
              <TierProgressBar tier={tier} periodPts={periodPts} tierConfig={tierConfig} />
            </View>

            {/* ── Tier benefits ── */}
            {benefits.length > 0 && (
              <TouchableOpacity
                style={r.sectionCard}
                onPress={() => setBenefitModal(true)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('customerRewards.viewBenefitsA11y', { tier: tierCfg.label })}
              >
                <View style={r.sectionTitleRow}>
                  <Text style={[r.sectionTitle, { color: tierCfg.color }]}>{tierCfg.emoji} {t('customerRewards.yourTierBenefits', { tier: tierCfg.label })}</Text>
                  <Text style={[r.howToUse, { color: tierCfg.color }]}>{t('customerRewards.howToUseLink')}</Text>
                </View>
                {benefits.map((b) => {
                  const isDaily = b.isDaily;
                  const available = benefitStatus?.available;
                  const remaining = benefitStatus?.silverRemaining;
                  return (
                    <View key={b.key} style={r.benefitRow}>
                      <Text style={[r.benefitDot, { color: tierCfg.color }]}>●</Text>
                      <Text style={r.benefitText}>{b.needsGasCents ? t(b.textKey, { cents: liveGasBonusCents ?? GAS_BONUS_FALLBACK[tier] }) : t(b.textKey, { count: b.key === 'silverRefills' ? limits.refillSilverPerPeriod : limits.refillDailyPerDay })}</Text>
                      {isDaily && benefitStatus && (
                        <View style={[r.benefitStatusPill, { backgroundColor: available ? '#E8F5E9' : '#FFF3E0' }]}>
                          <Text style={[r.benefitStatusText, { color: available ? COLORS.success : '#F4A226' }]}>
                            {tier === 'SILVER' ? t('customerRewards.refillsLeft', { count: remaining }) : available ? t('customerRewards.available') : t('customerRewards.usedToday')}
                          </Text>
                        </View>
                      )}
                    </View>
                  );
                })}
              </TouchableOpacity>
            )}

            {/* ── Active redemption banners ── */}
            {pendingRedemptions.map(rd => (
              <PulseHighlight key={rd.id} active={rd.id === highlightedId}>
                <ActiveRedemptionBanner redemption={rd} onCancel={() => handleCancelRedemption(rd)} />
              </PulseHighlight>
            ))}

            {/* ── Next reward as a ring (2026-10-24) ── */}
            {!catalogLoading && (nextItem || readyItems.length > 0) && (
              <View style={r.ringCard} accessible accessibilityLabel={nextItem ? t('customerRewards.ringA11y', { points: (nextItem.pointsCost - pts).toLocaleString(), title: nextItem.title }) : t('customerRewards.ringReadyA11y', { count: readyItems.length })}>
                <ProgressRing size={88} stroke={10} progress={nextItem ? pts / Math.max(1, nextItem.pointsCost) : 1} color={nextItem ? COLORS.primary : COLORS.success}>
                  {nextItem ? <Text style={r.ringPct} maxFontSizeMultiplier={1.15}>{Math.min(99, Math.floor((pts / Math.max(1, nextItem.pointsCost)) * 100))}%</Text> : <Text style={{ fontSize: 28 }}>🎁</Text>}
                </ProgressRing>
                <View style={{ flex: 1 }}>
                  <Text style={r.ringTitle}>{nextItem ? t('customerRewards.ringTitle', { points: (nextItem.pointsCost - pts).toLocaleString() }) : t('customerRewards.ringAllReady')}</Text>
                  <Text style={r.ringSub} numberOfLines={2}>{nextItem ? `${nextItem.emoji || '🎁'} ${nextItem.title}` : t('customerRewards.ringReadySub', { count: readyItems.length })}</Text>
                  {nextItem && readyItems.length > 0 && <Text style={r.ringReady}>{t('customerRewards.ringAlsoReady', { count: readyItems.length })}</Text>}
                </View>
              </View>
            )}

            {/* ── Redeem Rewards header + category filter ── */}
            <View style={r.redeemHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                <TagIcon size={16} color={COLORS.text} strokeWidth={2} />
                <Text style={r.redeemTitle}>{t('customerRewards.redeemRewardsTitle')}</Text>
              </View>
              <Text style={r.redeemSub}>
                {readyItems.length > 0
                  ? t('customerRewards.readySummary', { count: readyItems.length })
                  : nextItem ? t('customerRewards.readySummaryNone', { points: (nextItem.pointsCost - pts).toLocaleString() }) : t('customerRewards.redeemRewardsSub')}
              </Text>
            </View>

            {allItems.length > 0 && (
              <View style={r.searchBox}>
                <Text style={r.searchIcon} accessibilityElementsHidden importantForAccessibility="no">🔍</Text>
                <TextInput
                  style={r.searchInput}
                  value={search}
                  onChangeText={setSearch}
                  placeholder={t('customerRewards.searchPlaceholder')}
                  placeholderTextColor="#9AA1AC"
                  returnKeyType="search"
                  autoCorrect={false}
                  maxLength={40}
                  accessibilityLabel={t('customerRewards.searchA11y')}
                />
                {search.length > 0 && (
                  <TouchableOpacity onPress={() => setSearch('')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={t('customerRewards.clearSearchA11y')}>
                    <XIcon size={18} color={COLORS.textMuted} strokeWidth={2} />
                  </TouchableOpacity>
                )}
              </View>
            )}

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={r.catRow} keyboardShouldPersistTaps="handled">
              {categories.map(cat => {
                const active = activeCategory === cat.key;
                const inCat = cat.key === 'ALL' ? allItems : cat.key === 'READY' ? readyItems : allItems.filter(i => i.category === cat.key);
                const count = inCat.filter(matches).length;
                return (
                  <TouchableOpacity
                    key={cat.key}
                    style={[r.catPill, active && { backgroundColor: cat.color, borderColor: cat.color }]}
                    onPress={() => { if (!active) haptic.select(); setActiveCategory(cat.key); }}
                    activeOpacity={0.75}
                    accessibilityRole="tab"
                    accessibilityLabel={active ? t('customerRewards.filterByCategorySelectedA11y', { category: cat.label }) : t('customerRewards.filterByCategoryA11y', { category: cat.label })}
                    hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                  >
                    <Text style={r.catPillEmoji}>{cat.emoji}</Text>
                    <Text style={[r.catPillLabel, active && { color: '#fff' }]}>{cat.label}</Text>
                    {count > 0 && (
                      <View style={[r.catCount, active && { backgroundColor: 'rgba(255,255,255,0.25)' }]}>
                        <Text style={[r.catCountText, active && { color: '#fff' }]}>{count}</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {allItems.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={r.bandRow} keyboardShouldPersistTaps="handled">
                {[{ key: '', label: t('customerRewards.pointsAny') }, ...REWARD_POINT_BANDS.map((b) => ({ key: b.key, label: t(b.labelKey, { min: (b.min).toLocaleString(), points: b.n.toLocaleString() }) }))].map((b) => {
                  const active = band === b.key;
                  return (
                    <TouchableOpacity
                      key={b.key || 'any'}
                      style={[r.bandPill, active && r.bandPillActive]}
                      onPress={() => { if (!active) haptic.select(); setBand(b.key); }}
                      activeOpacity={0.75}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={t('customerRewards.pointsFilterA11y', { range: b.label })}
                      hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
                    >
                      <Text style={[r.bandPillLabel, active && { color: '#fff' }]}>{b.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            {catalogLoading && (
              <View style={r.loadingRow}>
                <ActivityIndicator size="small" color={COLORS.primary} />
                <Text style={r.loadingText}>{t('customerRewards.loadingRewards')}</Text>
              </View>
            )}
          </>
        }
        ListEmptyComponent={
          !catalogLoading ? (
            catalogIsError ? (
              <ErrorState message={t('customerRewards.loadError')} onRetry={() => refetch()} />
            ) : narrowing && byCategory.length > 0 ? (
              <View style={r.emptyBox}>
                <Text style={r.emptyEmoji}>🔍</Text>
                <Text style={r.emptyTitle}>{t('customerRewards.noMatchTitle')}</Text>
                <Text style={r.emptySub}>{t('customerRewards.noMatchSub')}</Text>
                <TouchableOpacity style={r.clearBtn} onPress={clearFilters} accessibilityRole="button">
                  <Text style={r.clearBtnText}>{t('customerRewards.clearFilters')}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={r.emptyBox}>
                <Text style={r.emptyEmoji}>{activeCategory === 'ALL' || activeCategory === 'READY' ? '🏷️' : getCatCfg(activeCategory, t).emoji}</Text>
                <Text style={r.emptyTitle}>
                  {activeCategory === 'READY' ? t('customerRewards.emptyReady') : activeCategory === 'ALL' ? t('customerRewards.emptyTitleAll') : t('customerRewards.emptyTitleCategory', { category: getCatCfg(activeCategory, t).label })}
                </Text>
                <Text style={r.emptySub}>{activeCategory === 'READY' ? t('customerRewards.emptyReadySub') : t('customerRewards.emptySubtitle')}</Text>
              </View>
            )
          ) : undefined
        }
        ListFooterComponent={
          filtered.length > 0 ? (
            <View style={r.hint}>
              <View style={r.hintIconWrap}>
                <ClockIcon size={16} color={COLORS.secondary} strokeWidth={2} />
              </View>
              <Text style={r.hintText}>{t('customerRewards.hintText')}</Text>
            </View>
          ) : <View style={{ height: 32 }} />
        }
        renderItem={({ item }) => (
          <CatalogTile item={item} pts={pts} onRedeem={setSelectedItem} />
        )}
      />

      {selectedItem && (
        <RedeemModal
          item={selectedItem} pts={pts}
          loading={redeemMutation.isPending}
          onConfirm={() => {
            if (redeemingRef.current) return;
            redeemingRef.current = true;
            redeemMutation.mutate(selectedItem.id, { onSettled: () => { redeemingRef.current = false; } });
          }}
          onClose={() => setSelectedItem(null)}
        />
      )}
      {successData && (
        <SuccessModal data={successData} onClose={() => setSuccessData(null)} />
      )}

      {/* ── Benefit How-to Modal ── */}
      <Modal transparent animationType="slide" visible={benefitModal} onRequestClose={() => setBenefitModal(false)}>
        <View style={md.overlay}>
          <View style={[md.sheet, { paddingTop: 28 }]}>
            <View style={[md.itemIcon, { backgroundColor: tierCfg.color + '18', width: 72, height: 72, borderRadius: 22 }]}>
              <Text style={{ fontSize: 36 }}>{tierCfg.emoji}</Text>
            </View>
            <Text style={[md.itemTitle, { color: tierCfg.color }]}>{t('customerRewards.tierBenefitsTitle', { tier: tierCfg.label })}</Text>

            {/* Status pill */}
            {benefitStatus && (
              <View style={[bm.statusPill, { backgroundColor: benefitStatus.available ? '#E8F5E9' : '#FFF3E0' }]}>
                <Text style={[bm.statusText, { color: benefitStatus.available ? COLORS.success : '#F4A226' }]}>
                  {tier === 'SILVER'
                    ? t('customerRewards.refillsRemainingPeriod', { count: benefitStatus.silverRemaining })
                    : benefitStatus.available ? t('customerRewards.refillAvailableToday') : t('customerRewards.refillUsedToday')}
                </Text>
              </View>
            )}

            {/* Steps */}
            <View style={bm.stepsBox}>
              <Text style={bm.stepsTitle}>{t('customerRewards.stepsTitle')}</Text>
              {[
                { n: '1', text: t('customerRewards.step1') },
                { n: '2', text: t('customerRewards.step2') },
                { n: '3', text: t('customerRewards.step3') },
              ].map(step => (
                <View key={step.n} style={bm.stepRow}>
                  <View style={[bm.stepNum, { backgroundColor: tierCfg.color }]}>
                    <Text style={bm.stepNumText}>{step.n}</Text>
                  </View>
                  <Text style={bm.stepText}>{step.text}</Text>
                </View>
              ))}
            </View>

            <TouchableOpacity
              style={[md.confirmBtn, { backgroundColor: tierCfg.color }]}
              onPress={() => setBenefitModal(false)}
              accessibilityRole="button"
              accessibilityLabel={t('customerRewards.closeBenefitsInfoA11y')}
            >
              <Text style={md.confirmBtnText}>{t('customerRewards.gotIt')}</Text>
            </TouchableOpacity>
          </View>
        </View>
        <ModalToastHost />
      </Modal>
    </View>
  );
}

// ─── Styles ────────────────────────────────────────────────────────────────────

const pb = StyleSheet.create({
  container: { gap: 6, marginTop: 14 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tierLabel: { fontSize: 13, fontWeight: '800', color: 'rgba(255,255,255,0.9)' },
  nextLabel: { fontSize: 13, fontWeight: '700', color: 'rgba(255,255,255,0.6)' },
  maxLabel: { fontSize: 12, color: 'rgba(255,255,255,0.6)', fontWeight: '600' },
  track: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.2)', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
  ptsLabel: { fontSize: 11, color: 'rgba(255,255,255,0.65)', fontWeight: '600' },
  remainLabel: { fontSize: 11, fontWeight: '800', color: 'rgba(255,255,255,0.9)' },
});

const r = StyleSheet.create({
  ringCard: { flexDirection: 'row', alignItems: 'center', gap: 16, marginHorizontal: 16, marginBottom: 14, padding: 14, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: '#EEF1F5' },
  ringPct: { fontSize: 20, fontWeight: '900', color: COLORS.text },
  ringTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  ringSub: { fontSize: 13, color: COLORS.textMuted, marginTop: 2 },
  ringReady: { fontSize: 12, fontWeight: '800', color: COLORS.success, marginTop: 4 },
  root: { flex: 1, backgroundColor: COLORS.background },
  headerBg: { backgroundColor: COLORS.secondary },
  headerInner: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingTop: 14, paddingBottom: 16,
  },
  headerTitle: { color: '#fff', fontSize: 24, fontWeight: '800' },
  ptsPill: { borderRadius: 20, paddingHorizontal: 14, paddingVertical: 6 },
  ptsPillText: { color: '#fff', fontWeight: '800', fontSize: 14 },

  body: { padding: 12, paddingBottom: 40 },
  row: { gap: 10, marginBottom: 10 },

  // Balance card
  balanceCard: {
    borderRadius: 22, padding: 22, marginBottom: 14,
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 12, elevation: 5,
  },
  balanceCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  balanceLabel: { color: 'rgba(255,255,255,0.65)', fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
  balanceAmount: { fontSize: 52, fontWeight: '900', color: '#fff', marginTop: 4, letterSpacing: -1.5 },
  balanceSub: { color: 'rgba(255,255,255,0.6)', fontSize: 13, fontWeight: '600', marginTop: 2 },
  tierBadgeLarge: {
    alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10,
  },
  tierBadgeLargeEmoji: { fontSize: 28 },
  tierBadgeLargeLabel: { color: '#fff', fontSize: 12, fontWeight: '800', marginTop: 4, textTransform: 'uppercase', letterSpacing: 0.5 },

  // Section card (benefits)
  sectionCard: {
    backgroundColor: COLORS.white, borderRadius: 18, padding: 18, gap: 10, marginBottom: 14,
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 1,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  sectionTitleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  howToUse: { fontSize: 12, fontWeight: '700' },
  benefitRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  benefitDot: { fontSize: 10, fontWeight: '800' },
  benefitText: { flex: 1, fontSize: 14, color: COLORS.text, lineHeight: 21 },
  benefitStatusPill: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  benefitStatusText: { fontSize: 11, fontWeight: '800' },

  // Active redemption banner
  activeBanner: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    backgroundColor: '#E8F5E9', borderRadius: 16, padding: 14, marginBottom: 10,
    borderWidth: 2, borderColor: COLORS.success + '60',
  },
  activeBannerUrgent: { backgroundColor: '#FFF3E0', borderColor: '#F4A226' },
  activeBannerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  activeBannerEmoji: { fontSize: 26 },
  activeBannerInfo: { flex: 1 },
  activeBannerTitle: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  activeBannerSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  activeBannerRight: { alignItems: 'center', gap: 4, marginLeft: 8 },
  codeBox: { backgroundColor: COLORS.secondary, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6 },
  codeText: { color: '#fff', fontSize: 18, fontWeight: '900', letterSpacing: 3 },
  timerText: { fontSize: 14, fontWeight: '900', color: COLORS.success },
  cancelSmall: { paddingVertical: 2, paddingHorizontal: 6 },
  cancelSmallText: { fontSize: 11, color: COLORS.error, fontWeight: '700' },

  // Redeem section header
  redeemHeader: { marginBottom: 12, marginTop: 4 },
  redeemTitle: { fontSize: 18, fontWeight: '900', color: COLORS.text },
  redeemSub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2, fontWeight: '600' },

  // Category pills
  catRow: { gap: 8, paddingBottom: 14, flexDirection: 'row' },
  catPill: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: COLORS.white, borderRadius: 20,
    paddingHorizontal: 12, paddingVertical: 7,
    borderWidth: 1.5, borderColor: COLORS.border,
  },
  catPillEmoji: { fontSize: 13 },
  catPillLabel: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
  catCount: {
    backgroundColor: COLORS.border, borderRadius: 10,
    paddingHorizontal: 6, paddingVertical: 1, minWidth: 20, alignItems: 'center',
  },
  catCountText: { color: COLORS.textMuted, fontSize: 10, fontWeight: '800' },

  // Search and points chips (2026-11-29)
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: COLORS.white, borderRadius: 14,
    borderWidth: 1.5, borderColor: COLORS.border, paddingHorizontal: 12, marginBottom: 12, minHeight: 46,
  },
  searchIcon: { fontSize: 15 },
  searchInput: { flex: 1, fontSize: 15, color: COLORS.text, paddingVertical: 10 },
  bandRow: { gap: 8, paddingBottom: 14, flexDirection: 'row', marginTop: -4 },
  bandPill: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: '#F1F3F6' },
  bandPillActive: { backgroundColor: COLORS.secondary },
  bandPillLabel: { color: COLORS.text, fontSize: 12.5, fontWeight: '700' },
  clearBtn: { marginTop: 6, backgroundColor: COLORS.secondary, borderRadius: 14, paddingHorizontal: 18, paddingVertical: 10 },
  clearBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },

  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 16, justifyContent: 'center' },
  loadingText: { color: COLORS.textMuted, fontSize: 13 },

  emptyBox: { alignItems: 'center', padding: 40, gap: 10 },
  emptyEmoji: { fontSize: 52 },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: COLORS.text, textAlign: 'center' },
  emptySub: { fontSize: 14, color: COLORS.textMuted, textAlign: 'center', lineHeight: 20 },

  hint: {
    flexDirection: 'row', gap: 10, alignItems: 'flex-start',
    backgroundColor: COLORS.secondary + '0d', borderRadius: 14,
    padding: 14, borderWidth: 1, borderColor: COLORS.secondary + '18',
    marginTop: 4,
  },
  hintIconWrap: { marginTop: 1 },
  hintText: { flex: 1, fontSize: 13, color: COLORS.text, lineHeight: 19 },
});

const ct = StyleSheet.create({
  tile: {
    flex: 1, backgroundColor: COLORS.white, borderRadius: 20, overflow: 'hidden',
    borderWidth: 1.5, borderColor: COLORS.border,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 6, elevation: 2,
  },
  top: { alignItems: 'center', paddingTop: 10, paddingBottom: 12, gap: 8 },
  catTagText: { fontSize: 10.5, fontWeight: '800', alignSelf: 'flex-start', marginLeft: 12 },
  emojiRing: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 3, elevation: 1 },
  emoji: { fontSize: 30 },
  body: { padding: 12, paddingTop: 10, gap: 6 },
  title: { fontSize: 14, fontWeight: '800', color: COLORS.text, lineHeight: 18, height: 36 },
  desc: { fontSize: 11, color: COLORS.textMuted, lineHeight: 15 },
  costRow: { flexDirection: 'row', alignItems: 'baseline', gap: 3, marginTop: 2 },
  costPts: { fontSize: 18, fontWeight: '900' },
  costLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted },
  toGo: { flex: 1, textAlign: 'right', fontSize: 10.5, fontWeight: '700', color: COLORS.textMuted },
  track: { height: 5, borderRadius: 3, backgroundColor: '#EEF0F3', overflow: 'hidden' },
  fill: { height: 5, borderRadius: 3 },
  btn: { marginTop: 4, borderRadius: 12, paddingVertical: 9, alignItems: 'center' },
  btnLocked: { backgroundColor: '#F1F3F6' },
  btnText: { color: '#fff', fontSize: 13, fontWeight: '800' },
});

const md = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.white, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    padding: 24, paddingBottom: 36, alignItems: 'center', gap: 12,
  },
  itemIcon: { width: 72, height: 72, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  itemEmoji: { fontSize: 36 },
  itemTitle: { fontSize: 22, fontWeight: '900', color: COLORS.text, textAlign: 'center' },
  itemDesc: { fontSize: 14, color: COLORS.textMuted, textAlign: 'center', lineHeight: 20 },
  costRow: { flexDirection: 'row', alignItems: 'center', gap: 12, width: '100%', justifyContent: 'center', marginTop: 4 },
  costBox: { alignItems: 'center', flex: 1 },
  costLabel: { fontSize: 11, color: COLORS.textMuted, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  costVal: { fontSize: 20, fontWeight: '900', color: COLORS.text, marginTop: 4 },
  arrowLine: { width: 24, height: 1.5, backgroundColor: COLORS.border },
  warningBox: {
    flexDirection: 'row', gap: 10, alignItems: 'center',
    backgroundColor: '#FFF8E1', borderRadius: 14, padding: 14,
    borderWidth: 1, borderColor: '#FFE082', width: '100%',
  },
  warningText: { flex: 1, fontSize: 13, color: '#5D4037', lineHeight: 19 },
  confirmBtn: {
    width: '100%', borderRadius: 16, padding: 17, alignItems: 'center', marginTop: 4,
    shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.15, shadowRadius: 6, elevation: 4,
  },
  confirmBtnText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  cancelBtn: { padding: 12, alignItems: 'center' },
  cancelBtnText: { color: COLORS.textMuted, fontSize: 14, fontWeight: '700' },
});

const suc = StyleSheet.create({
  codeCard: {
    width: '100%', backgroundColor: COLORS.secondary, borderRadius: 18,
    padding: 20, alignItems: 'center', gap: 6,
  },
  codeLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 11, fontWeight: '800', letterSpacing: 2, textTransform: 'uppercase' },
  code: { color: '#fff', fontSize: 40, fontWeight: '900', letterSpacing: 8 },
  codeHint: { color: 'rgba(255,255,255,0.55)', fontSize: 11, textAlign: 'center', marginTop: 4 },
  timerCard: {
    width: '100%', backgroundColor: '#F0FFF4', borderRadius: 16,
    padding: 16, alignItems: 'center', gap: 4,
    borderWidth: 1.5, borderColor: COLORS.success + '50',
  },
  timerLabel: { fontSize: 11, color: COLORS.textMuted, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  timer: { fontSize: 36, fontWeight: '900', color: COLORS.success },
  timerSub: { fontSize: 12, color: COLORS.textMuted, textAlign: 'center' },
  refundCard: {
    width: '100%', flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: '#F0FFF4', borderRadius: 16, padding: 16,
    borderWidth: 1.5, borderColor: COLORS.success + '50',
  },
  refundIcon: { fontSize: 28 },
  refundTitle: { fontSize: 15, fontWeight: '800', color: COLORS.success },
  refundSub: { fontSize: 13, color: COLORS.textMuted, marginTop: 2 },
});

const bm = StyleSheet.create({
  statusPill: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8, width: '100%', alignItems: 'center' },
  statusText: { fontSize: 13, fontWeight: '800', textAlign: 'center' },
  stepsBox: {
    width: '100%', backgroundColor: COLORS.background, borderRadius: 16,
    padding: 16, gap: 14,
  },
  stepsTitle: { fontSize: 13, fontWeight: '800', color: COLORS.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 2 },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  stepNum: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  stepNumText: { color: '#fff', fontSize: 13, fontWeight: '900' },
  stepText: { flex: 1, fontSize: 14, color: COLORS.text, lineHeight: 20 },
});
