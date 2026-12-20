// "What's new in 1.9.7" (2026-12-14): once per app version, after an update, a sheet with HQ's update notes for this version and what is
// coming next (admin Settings > App, GET /app/release-notes). Customers only, on Home, after the seasonal opening. Not for someone who
// joined in the last two days (everything is new to them). Mounted in the customer layout as an in-tree overlay (a native Modal fails to
// draw on this Android build, see home.tsx InlineModal); Cuatro steps away while it is open and comes back after.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Dimensions, Easing, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Text } from './ScaledText';
import { COLORS } from '../constants';
import { useAuthStore } from '../store/authStore';
import { useReleaseNotes } from '../hooks/useReleaseNotes';
import { installedVersion } from '../utils/appUpdate';
import { notesFor, lineText, dateAhead, shortDay, type Release } from '../utils/releaseNotes';
import { introSettled } from './seasonal/introState';
import { useGuideCover } from './cuatro/guideCover';
import { haptic } from '../utils/haptics';

const SEEN_KEY = 'whats_new_seen';            // the version whose notes this phone has shown
const NEW_FOR_MS = 2 * 24 * 3600_000;         // joined this recently: no "what's new"
export const TINTS = ['#FEF3C7', '#DBEAFE', '#FCE7F3', '#DCFCE7', '#EDE9FE', '#FFEDD5'];

export default function WhatsNewHost() {
  const userId = useAuthStore((st) => st.user?.id);
  const joinedAt = useAuthStore((st) => st.user?.joinedAt);
  const pathname = usePathname();
  const onHome = /(^|\/)home$/.test(pathname);
  const notes = useReleaseNotes();
  const mine = installedVersion();
  const [seen, setSeen] = useState<string | null | undefined>(undefined);
  const [settled, setSettled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => { AsyncStorage.getItem(SEEN_KEY).then((v) => setSeen(v ?? null)).catch(() => setSeen(null)); }, []);
  // after the seasonal opening (or none), and just before Cuatro's holiday scene would start, so it is not cut off half way
  useEffect(() => {
    let alive = true;
    introSettled().then(() => setTimeout(() => { if (alive) setSettled(true); }, 250));
    return () => { alive = false; };
  }, []);

  const mineNotes = useMemo(() => notesFor(notes.data, mine), [notes.data, mine]);
  const remember = (v: string) => { setSeen(v); AsyncStorage.setItem(SEEN_KEY, v).catch(() => {}); };

  useEffect(() => {
    if (open || !userId || !mine || seen === undefined || seen === mine || !mineNotes.current) return;
    if (joinedAt === undefined) return;   // not known yet (GET /auth/me): decide once it is
    const joined = joinedAt ? Date.parse(joinedAt) : NaN;
    if (Number.isFinite(joined) && Date.now() - joined < NEW_FOR_MS) { remember(mine); return; }
    if (settled && onHome) setOpen(true);
  }, [open, userId, mine, seen, mineNotes.current, joinedAt, settled, onHome]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!open || !mineNotes.current || !mine) return null;
  const close = () => { remember(mine); setOpen(false); };
  return (
    <WhatsNewSheet
      release={mineNotes.current}
      next={mineNotes.comingNext[0] ?? null}
      onClose={() => { haptic.tap(); close(); }}
      onSeeAll={() => { haptic.tap(); close(); router.navigate('/(customer)/whats-new' as any); }}
    />
  );
}

function WhatsNewSheet({ release, next, onClose, onSeeAll }: { release: Release; next: Release | null; onClose: () => void; onSeeAll: () => void }) {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const progress = useRef(new Animated.Value(0)).current;
  // It opens right after HQ's seasonal opening, which a tap skips: a second tap must not close it unseen (it shows once per version)
  const openedAt = useRef(Date.now()).current;
  const tapOutside = () => { if (Date.now() - openedAt > 1000) onClose(); };
  useGuideCover();
  useEffect(() => {
    haptic.success();
    Animated.timing(progress, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => progress.setValue(1));
  }, [progress]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => sub.remove();
  }, [onClose]);
  const lang = i18n.language;
  const when = next ? dateAhead(next.date) : null;
  return (
    <Animated.View style={[s.overlay, { opacity: progress }]} accessibilityViewIsModal>
      <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={tapOutside} accessibilityRole="button" accessibilityLabel={t('whatsNew.a11yClose')} />
      <Animated.View style={[s.sheet, { paddingBottom: insets.bottom + 16, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [80, 0] }) }] }]}>
        <View style={s.handle} />
        <View style={s.hero}><Text style={s.heroEmoji} maxFontSizeMultiplier={1.2}>✨</Text></View>
        <Text style={s.title} accessibilityRole="header">{t('whatsNew.title', { version: release.version })}</Text>
        <Text style={s.sub}>{t('whatsNew.thanks')}</Text>
        <ScrollView style={{ maxHeight: Dimensions.get('window').height * 0.46 }} contentContainerStyle={{ gap: 10, paddingVertical: 4 }} showsVerticalScrollIndicator={false}>
          {release.lines.map((l, k) => (
            <View key={k} style={s.line}>
              <View style={[s.tile, { backgroundColor: TINTS[k % TINTS.length] }]}><Text style={s.tileEmoji} maxFontSizeMultiplier={1.2}>{l.emoji}</Text></View>
              <Text style={s.lineText}>{lineText(l, lang)}</Text>
            </View>
          ))}
          {next ? (
            <View style={s.next}>
              <View style={s.nextHead}>
                <View style={s.pill}><Text style={s.pillText} maxFontSizeMultiplier={1.3}>{t('whatsNew.comingNext')}</Text></View>
                <Text style={s.nextWhen} maxFontSizeMultiplier={1.3}>{when ? t('whatsNew.around', { date: shortDay(when, lang) }) : t('whatsNew.soon')}</Text>
              </View>
              {next.lines.map((l, k) => (
                <View key={k} style={s.nextLine}>
                  <Text style={s.nextEmoji} maxFontSizeMultiplier={1.2}>{l.emoji}</Text>
                  <Text style={s.nextText}>{lineText(l, lang)}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </ScrollView>
        <TouchableOpacity style={s.btn} onPress={onClose} accessibilityRole="button" activeOpacity={0.85}>
          <Text style={s.btnText}>{t('whatsNew.gotIt')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.link} onPress={onSeeAll} accessibilityRole="button" hitSlop={{ top: 6, bottom: 6, left: 10, right: 10 }}>
          <Text style={s.linkText}>{t('whatsNew.seeAll')}</Text>
        </TouchableOpacity>
      </Animated.View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  // no elevation (it would sit under other views on Android); zIndex keeps it above the screens and the bottom bar
  overlay: { ...StyleSheet.absoluteFill, zIndex: 1000, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'flex-end' },
  sheet: { width: '100%', backgroundColor: '#fff', borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 22, paddingTop: 10 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#E2E8F0', marginBottom: 14 },
  hero: { alignSelf: 'center', width: 64, height: 64, borderRadius: 32, backgroundColor: '#FFF4D6', borderWidth: 2, borderColor: '#FFC533', alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  heroEmoji: { fontSize: 30 },
  title: { fontSize: 22, fontWeight: '900', color: COLORS.text, textAlign: 'center' },
  sub: { fontSize: 14, color: COLORS.textMuted, textAlign: 'center', marginTop: 4, marginBottom: 14 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tile: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  tileEmoji: { fontSize: 21 },
  lineText: { flex: 1, fontSize: 15, lineHeight: 21, color: COLORS.text, fontWeight: '600' },
  next: { marginTop: 6, backgroundColor: '#FFF7ED', borderColor: '#FED7AA', borderWidth: 1, borderRadius: 16, padding: 12, gap: 8 },
  nextHead: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  pill: { backgroundColor: '#EA580C', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  pillText: { color: '#fff', fontSize: 11, fontWeight: '900', letterSpacing: 0.6, textTransform: 'uppercase' },
  nextWhen: { fontSize: 13, fontWeight: '800', color: '#9A3412' },
  nextLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  nextEmoji: { fontSize: 17 },
  nextText: { flex: 1, fontSize: 14, lineHeight: 20, color: '#431407', fontWeight: '600' },
  btn: { marginTop: 16, backgroundColor: COLORS.primary, borderRadius: 14, paddingVertical: 15, alignItems: 'center' },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  link: { alignSelf: 'center', paddingVertical: 10, marginTop: 2 },
  linkText: { color: COLORS.secondary, fontSize: 14, fontWeight: '800' },
});
