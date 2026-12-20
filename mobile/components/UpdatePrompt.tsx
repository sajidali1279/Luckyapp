import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, AppState, BackHandler, Easing, Keyboard, View, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text } from './ScaledText';
import { COLORS } from '../constants';
import { checkForUpdate, dismissUpdate, startUpdate, installedVersion, compareVersions, type UpdateState } from '../utils/appUpdate';
import { releaseNotesApi } from '../services/api';
import { notesFor, lineText, type Release } from '../utils/releaseNotes';
import { useAuthStore } from '../store/authStore';
import { introSettled } from './seasonal/introState';
import { useGuideCover } from './cuatro/guideCover';
import { haptic } from '../utils/haptics';

const CHECK_EVERY_MS = 10 * 60_000;   // coming back to the front asks again at most every 10 minutes (was an hour: an app left open missed a new release)

type Shown = Exclude<UpdateState, { kind: 'none' }>;

/** "A new version is ready" (Not now allowed) or "Please update" (nothing else opens), from utils/appUpdate.ts. */
export default function UpdatePrompt() {
  const [state, setState] = useState<UpdateState>({ kind: 'none' });
  const lastCheck = useRef(0);
  // HQ's notes for the version waiting in the store (2026-12-14): a reason to update. On Android the store does not say which version
  // it has, so it is the newest one marked out that is newer than this one.
  const [news, setNews] = useState<Release | null>(null);
  useEffect(() => {
    if (state.kind === 'none') return;
    let alive = true;
    releaseNotesApi.get().then((r) => {
      const n = notesFor(r.data?.data?.releases, installedVersion());
      const pick = (state.storeVersion && n.newerOut.find((x) => compareVersions(x.version, state.storeVersion!) === 0)) || n.newerOut[0] || null;
      if (alive) setNews(pick);
    }).catch(() => {});
    return () => { alive = false; };
  }, [state.kind, state.kind === 'none' ? null : state.storeVersion]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const run = () => {
      if (Date.now() - lastCheck.current < CHECK_EVERY_MS) return;
      lastCheck.current = Date.now();
      checkForUpdate().then(async (next) => {
        // A customer's Home may be about to play HQ's seasonal opening: ask after it instead of hiding it behind this
        if (next.kind === 'available' && useAuthStore.getState().user?.role === 'CUSTOMER') await introSettled();
        setState(next);
      });
    };
    run();
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      // Required stays required until they update; check again right away so it clears once they have
      if (state.kind === 'required') lastCheck.current = 0;
      run();
    });
    return () => sub.remove();
  }, [state.kind]);

  const later = useCallback(() => {
    haptic.tap();
    if (state.kind !== 'none') dismissUpdate(state.key);
    setState({ kind: 'none' });
  }, [state]);

  if (state.kind === 'none') return null;
  return <UpdateSheet state={state} news={news} onLater={later} />;
}

// Drawn inside the app's own window, not a native Modal (2026-12-20): since Expo 58 (1.9.0) a native Modal can draw nothing on Android
// (My QR, 2026-11-22), and no one was asked to update to 1.9.8. Sits under the opening loading screen and over every screen.
function UpdateSheet({ state, news, onLater }: { state: Shown; news: Release | null; onLater: () => void }) {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const required = state.kind === 'required';
  const progress = useRef(new Animated.Value(0)).current;
  useGuideCover();
  useEffect(() => {
    Keyboard.dismiss();   // in the app's own window, an open keyboard would hide the buttons
    Animated.timing(progress, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => progress.setValue(1));
  }, [progress]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (!required) onLater(); return true; });
    return () => sub.remove();
  }, [required, onLater]);

  const update = () => { haptic.press(); startUpdate(state); };
  const body = (
    <>
      <View style={[s.iconWrap, required && s.iconWrapRequired]}>
        <Ionicons name={required ? 'alert-circle' : 'sparkles'} size={30} color={required ? COLORS.primary : COLORS.secondary} />
      </View>
      <Text style={s.title} accessibilityRole="header">{required ? t('appUpdate.requiredTitle') : t('appUpdate.availableTitle')}</Text>
      <Text style={s.body}>{required ? t('appUpdate.requiredBody') : t('appUpdate.availableBody')}</Text>
      <Text style={s.version}>{state.storeVersion
        ? t('appUpdate.versions', { mine: installedVersion() ?? '?', latest: state.storeVersion })
        : t('appUpdate.yourVersion', { mine: installedVersion() ?? '?' })}</Text>
      {news ? (
        <View style={s.news}>
          <Text style={s.newsTitle}>{t('appUpdate.inVersion', { version: news.version })}</Text>
          {news.lines.slice(0, 4).map((l, k) => <Text key={k} style={s.newsLine}>{l.emoji}  {lineText(l, i18n.language)}</Text>)}
        </View>
      ) : null}
      <TouchableOpacity style={s.primaryBtn} onPress={update} accessibilityRole="button" activeOpacity={0.85}>
        <Text style={s.primaryText}>{t('appUpdate.update')}</Text>
      </TouchableOpacity>
      {!required && (
        <TouchableOpacity style={s.laterBtn} onPress={onLater} accessibilityRole="button">
          <Text style={s.laterText}>{t('appUpdate.notNow')}</Text>
        </TouchableOpacity>
      )}
    </>
  );

  if (required) {
    return (
      <Animated.View style={[s.full, { opacity: progress, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]} accessibilityViewIsModal>
        <View style={s.fullBody}>{body}</View>
      </Animated.View>
    );
  }
  // A tap on the dimmed area does nothing, as before: "Not now" is a choice, not a stray tap
  return (
    <Animated.View style={[s.backdrop, { opacity: progress }]} accessibilityViewIsModal>
      <Animated.View style={[s.sheet, { paddingBottom: insets.bottom + 20, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [80, 0] }) }] }]}>
        {body}
      </Animated.View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  // No elevation (on this Android build it sits the view under others and squeezes a moving child); zIndex under the loading screen (999)
  backdrop: { ...StyleSheet.absoluteFill, zIndex: 900, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { width: '100%', backgroundColor: COLORS.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 24, paddingTop: 24, alignItems: 'center' },
  full: { ...StyleSheet.absoluteFill, zIndex: 900, backgroundColor: COLORS.white, justifyContent: 'center', paddingHorizontal: 28 },
  fullBody: { alignItems: 'center' },
  iconWrap: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#EEF2F7', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  iconWrapRequired: { backgroundColor: '#FDECEE' },
  title: { fontSize: 20, fontWeight: '800', color: COLORS.text, textAlign: 'center' },
  body: { fontSize: 15, color: COLORS.textMuted, textAlign: 'center', marginTop: 8, lineHeight: 21 },
  version: { fontSize: 13, color: COLORS.textMuted, marginTop: 10, textAlign: 'center' },
  news: { alignSelf: 'stretch', marginTop: 14, backgroundColor: '#F8FAFC', borderRadius: 14, padding: 12, gap: 6, borderWidth: 1, borderColor: '#E2E8F0' },
  newsTitle: { fontSize: 12, fontWeight: '900', color: COLORS.secondary, letterSpacing: 0.5, textTransform: 'uppercase' },
  newsLine: { fontSize: 14, color: COLORS.text, lineHeight: 20 },
  primaryBtn: { marginTop: 20, backgroundColor: COLORS.primary, borderRadius: 14, paddingVertical: 15, alignSelf: 'stretch', alignItems: 'center' },
  primaryText: { color: COLORS.white, fontSize: 16, fontWeight: '800' },
  laterBtn: { marginTop: 6, paddingVertical: 12, alignSelf: 'stretch', alignItems: 'center' },
  laterText: { color: COLORS.textMuted, fontSize: 15, fontWeight: '600' },
});
