// Cuatro asks to turn on notifications, or location (2026-12-20, the owner: an occasional request that does not nag).
//
// Only when this phone has it off, only right after something nice (points landed), on Home, with nothing else open. One permission at a time,
// at most once in 30 days whichever it is, and never more than 3 times for each. Someone who joined in the last two days was just asked by the
// phone itself. The camera is not here: the app asks for it when they scan. No points for saying yes: the app stores do not allow it.
// An in-tree overlay like WhatsNewHost (a native Modal fails to draw on this Android build).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, AppState, BackHandler, Easing, Linking, StyleSheet, TouchableOpacity, View } from 'react-native';
import * as Location from 'expo-location';
import { usePathname } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Text } from './ScaledText';
import { COLORS } from '../constants';
import { useAuthStore } from '../store/authStore';
import { useEngagementFlags } from '../hooks/useEngagement';
import { useNotificationPermission } from '../hooks/useNotificationPermission';
import { useGuideCover, useGuideCovered } from './cuatro/guideCover';
import Cuatro from './engagement/Cuatro';
import { introSettled } from './seasonal/introState';
import { ratingAskedAt } from '../utils/ratePrompt';
import { haptic } from '../utils/haptics';

const KEY = 'permission_ask';
const DAY = 24 * 3600_000;
const EVERY_MS = 30 * DAY;
const MOST = 3;
const NEW_FOR_MS = 2 * DAY;
const SETTLE_MS = 3500;        // the points and the rating sheet (2.2 s after the moment) come first
const MOMENT_MS = 10 * 60_000; // a nice moment is stale after this

type Kind = 'notif' | 'loc';
interface Asked { at: number; notif: number; loc: number }
const NEVER: Asked = { at: 0, notif: 0, loc: 0 };

/** Which permission to ask for now, if any. */
export function nextAsk(off: Record<Kind, boolean>, asked: Asked, now: number): Kind | null {
  if (now - asked.at < EVERY_MS) return null;
  return (['notif', 'loc'] as Kind[]).find((k) => off[k] && asked[k] < MOST) ?? null;
}

async function locationIsOff(): Promise<boolean> {
  try { return (await Location.getForegroundPermissionsAsync()).status !== 'granted'; } catch { return false; }
}

export default function PermissionAskHost() {
  const userId = useAuthStore((st) => st.user?.id);
  const points = useAuthStore((st) => st.user?.pointsBalance);
  const joinedAt = useAuthStore((st) => st.user?.joinedAt);
  const onHome = /(^|\/)home$/.test(usePathname());
  const notif = useNotificationPermission();
  const covered = useGuideCovered();
  const [moment, setMoment] = useState(0);
  const [kind, setKind] = useState<Kind | null>(null);
  const before = useRef<{ user?: string; points?: number }>({});

  // Points landed: the balance went up for the same person
  useEffect(() => {
    const was = before.current;
    before.current = { user: userId, points };
    if (userId && was.user === userId && was.points != null && points != null && points > was.points) setMoment(Date.now());
  }, [userId, points]);

  useEffect(() => {
    if (!moment || !userId || !onHome || covered || kind || !notif.supported || notif.status === 'unknown') return;
    if (Date.now() - moment > MOMENT_MS) return;
    const joined = joinedAt ? Date.parse(joinedAt) : NaN;
    if (!(Date.now() - joined >= NEW_FOR_MS)) return;   // not known yet, or just joined
    let alive = true;
    const timer = setTimeout(async () => {
      await introSettled();
      if (!alive || AppState.currentState !== 'active' || Date.now() - ratingAskedAt() < 60_000) return;
      let asked = NEVER;
      try { asked = { ...NEVER, ...JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') }; } catch { /* unreadable: as never asked */ }
      const next = nextAsk({ notif: notif.isOff, loc: await locationIsOff() }, asked, Date.now());
      if (!alive) return;
      setMoment(0);
      if (!next) return;
      AsyncStorage.setItem(KEY, JSON.stringify({ ...asked, at: Date.now(), [next]: asked[next] + 1 })).catch(() => {});
      setKind(next);
    }, SETTLE_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [moment, userId, onHome, covered, kind, notif.supported, notif.status, notif.isOff, joinedAt]);

  const close = useCallback(() => { haptic.tap(); setKind(null); }, []);
  const yes = useCallback(async () => {
    haptic.tap();
    const which = kind;
    setKind(null);
    if (which === 'notif') { await notif.turnOn(); return; }
    try {
      const now = await Location.getForegroundPermissionsAsync();
      if (now.canAskAgain !== false) { await Location.requestForegroundPermissionsAsync(); return; }
    } catch { /* to the phone's settings instead */ }
    Linking.openSettings().catch(() => {});
  }, [kind, notif.turnOn]);   // eslint-disable-line react-hooks/exhaustive-deps

  return kind ? <AskCard kind={kind} onYes={yes} onNo={close} /> : null;
}

const LINES: Record<Kind, [string, string][]> = {
  notif: [['⭐', 'permissionAsk.notif1'], ['🔥', 'permissionAsk.notif2'], ['🍔', 'permissionAsk.notif3']],
  loc: [['⛽', 'permissionAsk.loc1'], ['🏷️', 'permissionAsk.loc2'], ['🍔', 'permissionAsk.loc3']],
};

function AskCard({ kind, onYes, onNo }: { kind: Kind; onYes: () => void; onNo: () => void }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const mascotOn = !!useEngagementFlags()?.mascot;
  const progress = useRef(new Animated.Value(0)).current;
  useGuideCover();
  useEffect(() => {
    Animated.timing(progress, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => progress.setValue(1));
  }, [progress]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onNo(); return true; });
    return () => sub.remove();
  }, [onNo]);
  return (
    <Animated.View style={[s.overlay, { opacity: progress }]} accessibilityViewIsModal>
      <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onNo} accessibilityRole="button" accessibilityLabel={t('permissionAsk.notNow')} />
      <Animated.View style={[s.sheet, { paddingBottom: insets.bottom + 14, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [80, 0] }) }] }]}>
        <View style={s.handle} />
        <View style={s.hero}>{mascotOn ? <Cuatro pose={kind === 'notif' ? 'phone' : 'point'} size={128} /> : <Text style={s.emoji} maxFontSizeMultiplier={1.2}>{kind === 'notif' ? '🔔' : '📍'}</Text>}</View>
        <Text style={s.title} accessibilityRole="header">{t(`permissionAsk.${kind}Title`)}</Text>
        <View style={s.lines}>
          {LINES[kind].map(([emoji, key]) => (
            <View key={key} style={s.line}>
              <View style={s.tile}><Text style={s.tileEmoji} maxFontSizeMultiplier={1.2}>{emoji}</Text></View>
              <Text style={s.lineText}>{t(key)}</Text>
            </View>
          ))}
        </View>
        <Text style={s.note}>{t(`permissionAsk.${kind}Note`)}</Text>
        <TouchableOpacity style={s.btn} onPress={onYes} accessibilityRole="button" activeOpacity={0.85}><Text style={s.btnText}>{t(`permissionAsk.${kind}Yes`)}</Text></TouchableOpacity>
        <TouchableOpacity style={s.no} onPress={onNo} accessibilityRole="button" hitSlop={{ top: 6, bottom: 6, left: 10, right: 10 }}><Text style={s.noText}>{t('permissionAsk.notNow')}</Text></TouchableOpacity>
      </Animated.View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  // no elevation (it would sit under other views on Android); zIndex keeps it above the screens and the bottom bar
  overlay: { ...StyleSheet.absoluteFill, zIndex: 1000, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'flex-end' },
  sheet: { width: '100%', backgroundColor: '#fff', borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 22, paddingTop: 10 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#E2E8F0', marginBottom: 8 },
  hero: { alignItems: 'center', marginBottom: 6 },
  emoji: { fontSize: 64 },
  title: { fontSize: 23, fontWeight: '900', color: COLORS.text, textAlign: 'center', marginBottom: 14 },
  lines: { gap: 10 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tile: { width: 42, height: 42, borderRadius: 13, backgroundColor: '#FFF4D6', alignItems: 'center', justifyContent: 'center' },
  tileEmoji: { fontSize: 21 },
  lineText: { flex: 1, fontSize: 15.5, lineHeight: 21, color: COLORS.text, fontWeight: '600' },
  note: { fontSize: 13, color: COLORS.textMuted, textAlign: 'center', marginTop: 14, lineHeight: 18 },
  btn: { marginTop: 14, backgroundColor: COLORS.primary, borderRadius: 14, paddingVertical: 15, alignItems: 'center' },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  no: { alignSelf: 'center', paddingVertical: 12, marginTop: 2 },
  noText: { color: COLORS.textMuted, fontSize: 15, fontWeight: '700' },
});
