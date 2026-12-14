// What's new (2026-12-14, menu): HQ's update notes. The version on this phone, any newer one already in the stores (with Update), what
// is coming next with its rough date, and the earlier ones. Notes from GET /app/release-notes (admin Settings > App).
import { View, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator, Platform } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '../../components/ScaledText';
import RefreshControl from '../../components/AppRefreshControl';
import { COLORS } from '../../constants';
import BackButton from '../../components/BackButton';
import ErrorState from '../../components/ErrorState';
import LargeTitleHeader, { useLargeTitleScroll } from '../../components/LargeTitleHeader';
import { usePullRefresh } from '../../hooks/usePullRefresh';
import { useReleaseNotes } from '../../hooks/useReleaseNotes';
import { installedVersion, openStore, STORE_URLS } from '../../utils/appUpdate';
import { notesFor, lineText, dateAhead, shortDay, type Release } from '../../utils/releaseNotes';
import { TINTS } from '../../components/WhatsNewHost';
import { haptic } from '../../utils/haptics';

export default function WhatsNewScreen() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const largeTitle = useLargeTitleScroll();
  const notes = useReleaseNotes();
  const { refreshing, onRefresh } = usePullRefresh([() => notes.refetch()]);
  const mine = installedVersion();
  const n = notesFor(notes.data, mine);
  const nothing = !n.current && !n.newerOut.length && !n.comingNext.length && !n.earlier.length;

  const Lines = ({ r, small }: { r: Release; small?: boolean }) => (
    <View style={{ gap: small ? 8 : 10 }}>
      {r.lines.map((l, k) => (
        <View key={k} style={s.line}>
          <View style={[small ? s.tileSmall : s.tile, { backgroundColor: TINTS[k % TINTS.length] }]}><Text style={small ? s.emojiSmall : s.emoji} maxFontSizeMultiplier={1.2}>{l.emoji}</Text></View>
          <Text style={small ? s.textSmall : s.text}>{lineText(l, lang)}</Text>
        </View>
      ))}
    </View>
  );

  return (
    <View style={s.root}>
      <LargeTitleHeader title={t('whatsNew.screenTitle')} subtitle={mine ? t('whatsNew.yourVersion', { version: mine }) : undefined} scrollY={largeTitle.scrollY} left={<BackButton variant="light" />} />
      {notes.isLoading ? (
        <View style={s.center}><ActivityIndicator color={COLORS.primary} size="large" /></View>
      ) : notes.isError ? (
        <ErrorState message={t('whatsNew.loadError')} onRetry={() => notes.refetch()} />
      ) : (
        <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false} onScroll={largeTitle.onScroll} scrollEventThrottle={largeTitle.scrollEventThrottle}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} colors={[COLORS.primary]} />}>
          {nothing ? <View style={s.center}><Text style={s.muted}>{t('whatsNew.empty')}</Text></View> : null}

          {n.newerOut.map((r) => (
            <View key={r.version} style={[s.card, s.outCard]}>
              <View style={s.head}>
                <Text style={s.version}>{t('whatsNew.version', { version: r.version })}</Text>
                <View style={[s.pill, { backgroundColor: '#16A34A' }]}><Text style={s.pillText} maxFontSizeMultiplier={1.3}>{t('whatsNew.outNowPill')}</Text></View>
              </View>
              <Text style={s.muted}>{t('whatsNew.outNow')}</Text>
              <Lines r={r} />
              <TouchableOpacity style={s.btn} onPress={() => { haptic.press(); openStore(STORE_URLS[Platform.OS === 'ios' ? 'ios' : 'android']); }} accessibilityRole="button" activeOpacity={0.85}>
                <Text style={s.btnText}>{t('whatsNew.update')}</Text>
              </TouchableOpacity>
            </View>
          ))}

          {n.current ? (
            <View style={s.card}>
              <View style={s.head}>
                <Text style={s.version}>{t('whatsNew.thisUpdate')}</Text>
                <View style={[s.pill, { backgroundColor: COLORS.secondary }]}><Text style={s.pillText} maxFontSizeMultiplier={1.3}>{n.current.version}</Text></View>
              </View>
              <Lines r={n.current} />
            </View>
          ) : null}

          {n.comingNext.map((r) => {
            const when = dateAhead(r.date);
            return (
              <View key={r.version} style={[s.card, s.nextCard]}>
                <View style={s.head}>
                  <View style={[s.pill, { backgroundColor: '#EA580C' }]}><Text style={s.pillText} maxFontSizeMultiplier={1.3}>{t('whatsNew.comingNext')}</Text></View>
                  <Text style={s.when}>{when ? t('whatsNew.around', { date: shortDay(when, lang) }) : t('whatsNew.soon')}</Text>
                </View>
                <Lines r={r} small />
              </View>
            );
          })}

          {n.earlier.length ? <Text style={s.section}>{t('whatsNew.earlier')}</Text> : null}
          {n.earlier.map((r) => (
            <View key={r.version} style={s.card}>
              <View style={s.head}>
                <Text style={s.versionSmall}>{t('whatsNew.version', { version: r.version })}</Text>
                {r.date ? <Text style={s.muted}>{shortDay(r.date, lang)}</Text> : null}
              </View>
              <Lines r={r} small />
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  body: { padding: 16, gap: 12, paddingBottom: 60 },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 12, borderWidth: 1, borderColor: '#EEF1F5' },
  outCard: { borderColor: '#BBF7D0', backgroundColor: '#F0FDF4' },
  nextCard: { borderColor: '#FED7AA', backgroundColor: '#FFF7ED' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between' },
  version: { fontSize: 17, fontWeight: '900', color: COLORS.text },
  versionSmall: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  pillText: { color: '#fff', fontSize: 11, fontWeight: '900', letterSpacing: 0.6, textTransform: 'uppercase' },
  when: { fontSize: 13, fontWeight: '800', color: '#9A3412' },
  section: { fontSize: 16, fontWeight: '800', color: COLORS.text, marginTop: 6 },
  muted: { fontSize: 13, color: COLORS.textMuted },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tileSmall: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 20 },
  emojiSmall: { fontSize: 16 },
  text: { flex: 1, fontSize: 15, lineHeight: 21, color: COLORS.text, fontWeight: '600' },
  textSmall: { flex: 1, fontSize: 14, lineHeight: 20, color: COLORS.text },
  btn: { backgroundColor: COLORS.primary, borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
