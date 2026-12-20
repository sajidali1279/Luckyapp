// Change a store's gas price from the app (2026-12-20, the owner): an employee for a store they are assigned to, a manager for any of theirs.
//
// An employee confirms with their PIN. When the phone is not at the store, or its location is not found, they can still do it: they type the
// price twice. Someone with several stores always sees which store it is for, and picks it when the phone cannot tell (Home's own guess falls back
// to their first store, which would change the wrong one). The server checks all of it again (backend employeeMayChange).
import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import * as Location from 'expo-location';
import { useFocusEffect, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from './ScaledText';
import BackButton from './BackButton';
import ErrorState from './ErrorState';
import KeyboardSafe from './KeyboardSafe';
import LargeTitleHeader, { useLargeTitleScroll } from './LargeTitleHeader';
import StoreChips from './StoreChips';
import { CheckCircleIcon, GasPumpIcon, MapPinIcon, TruckIcon } from './Icons';
import { COLORS } from '../constants';
import { storesApi } from '../services/api';
import { useAppSettings } from '../hooks/useAppSettings';
import { useAuthStore } from '../store/authStore';
import { useManagerStorePick } from '../store/managerStorePick';
import { cashText } from '../utils/cashInput';
import { haversineMiles, quickPosition } from '../utils/geo';
import { haptic } from '../utils/haptics';

type Fuel = 'GAS' | 'DIESEL';
interface Store { id: string; name: string; latitude: number | null; longitude: number | null; gasPricePerGallon: number | null; dieselPricePerGallon: number | null; enabledCategories?: string[] }
interface Here { latitude: number; longitude: number; accuracy: number | null }
type Place = { where: 'CHECKING' | 'AT_STORE' | 'AWAY' | 'UNKNOWN'; feet?: number };
interface Change { fuel: Fuel; from: number | null; to: number }

const MIN = 1.5, MAX = 20;         // the server's limits for any gas price (backend storeRules.ts)
const ROUGH_METERS = 300;          // a fix rougher than this says nothing about which store it is
const FIELD = { GAS: 'gasPricePerGallon', DIESEL: 'dieselPricePerGallon' } as const;
const money = (v: number) => `$${v.toFixed(2)}`;
const cents = (v: number) => Math.round(v * 100);
const sells = (s: Store, f: Fuel) => !s.enabledCategories?.length || s.enabledCategories.includes(f);
const feetTo = (s: Store, h: Here) => (s.latitude == null || s.longitude == null ? null : Math.round(haversineMiles(h.latitude, h.longitude, s.latitude, s.longitude) * 5280));

export default function ChangeGasPriceScreen({ role }: { role: 'employee' | 'manager' }) {
  const { t } = useTranslation();
  const router = useRouter();
  const qc = useQueryClient();
  const app = useAppSettings();
  const isEmployee = role === 'employee';
  const accent = isEmployee ? COLORS.secondary : COLORS.managerPrimary;
  const home = isEmployee ? '/(employee)/home' : '/(manager)/home';
  const largeTitle = useLargeTitleScroll();

  const myIds = useAuthStore((st) => st.user?.storeIds);
  const [managerPick, setManagerPick] = useManagerStorePick();
  const prices = useQuery({ queryKey: ['gas-prices'], queryFn: () => storesApi.getGasPrices(), staleTime: 30_000 });
  const mine = useQuery({ queryKey: ['accessible-stores'], queryFn: storesApi.accessible, staleTime: 5 * 60_000, enabled: !isEmployee });
  const stores: Store[] = useMemo(() => {
    const all: Store[] = prices.data?.data?.data ?? [];
    const ids: string[] = isEmployee ? myIds ?? [] : (mine.data?.data?.data ?? []).map((s: { id: string }) => s.id);
    return all.filter((s) => ids.includes(s.id) && (sells(s, 'GAS') || sells(s, 'DIESEL')));
  }, [prices.data, mine.data, myIds, isEmployee]);

  const [here, setHere] = useState<Here | null | undefined>(undefined);   // undefined: still looking
  const [chosen, setChosen] = useState<string | null>(null);
  const [step, setStep] = useState<'type' | 'check' | 'done'>('type');
  const [typed, setTyped] = useState<Record<Fuel, string>>({ GAS: '', DIESEL: '' });
  const [again, setAgain] = useState<Record<Fuel, string>>({ GAS: '', DIESEL: '' });
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<Change[]>([]);
  const lookup = useRef(0);

  const startOver = useCallback(() => {
    setStep('type'); setTyped({ GAS: '', DIESEL: '' }); setAgain({ GAS: '', DIESEL: '' }); setPin(''); setError('');
  }, []);
  const locate = useCallback(async () => {
    if (!isEmployee) return;
    const mineNow = ++lookup.current;
    const say = (h: Here | null) => { if (lookup.current === mineNow) setHere(h); };
    setHere(undefined);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      const pos = status === 'granted' ? await quickPosition(8000, Location.Accuracy.High) : null;
      say(pos ? { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy ?? null } : null);
    } catch { say(null); }
  }, [isEmployee]);
  // A tab stays mounted: every visit starts empty, with a fresh look at where the phone is
  useFocusEffect(useCallback(() => {
    startOver(); setChosen(null); locate();
    qc.invalidateQueries({ queryKey: ['gas-prices'] });
    return () => { lookup.current += 1; };
  }, [startOver, locate, qc]));

  const precise = here && (here.accuracy == null || here.accuracy <= ROUGH_METERS) ? here : null;
  const atId = useMemo(() => {
    if (!precise) return null;
    const near = stores.map((s) => ({ id: s.id, feet: feetTo(s, precise) })).filter((s): s is { id: string; feet: number } => s.feet != null).sort((a, b) => a.feet - b.feet)[0];
    return near && near.feet <= app.limits.staffAtStoreFeet ? near.id : null;
  }, [precise, stores, app.limits.staffAtStoreFeet]);
  const picked = isEmployee ? chosen ?? atId : chosen ?? managerPick;
  const store = stores.length === 1 ? stores[0] : stores.find((s) => s.id === picked) ?? null;

  const place: Place = useMemo(() => {
    if (!isEmployee) return { where: 'AT_STORE' };
    if (here === undefined) return { where: 'CHECKING' };
    const feet = store && precise ? feetTo(store, precise) : null;
    if (feet == null) return { where: 'UNKNOWN' };
    return feet <= app.limits.staffAtStoreFeet ? { where: 'AT_STORE' } : { where: 'AWAY', feet };
  }, [isEmployee, here, precise, store, app.limits.staffAtStoreFeet]);
  const twice = place.where !== 'AT_STORE';

  const changes: Change[] = store
    ? (['GAS', 'DIESEL'] as Fuel[]).filter((f) => sells(store, f) && typed[f] !== '').map((f) => ({ fuel: f, from: store[FIELD[f]], to: Number(typed[f]) })).filter((c) => c.from == null || cents(c.from) !== cents(c.to))
    : [];
  const name = (f: Fuel) => (f === 'GAS' ? t('customerHome.gas') : t('customerHome.diesel'));
  const most = app.limits.gasEmployeeMaxChange;
  const problem = (c: Change) => {
    if (c.to < MIN || c.to > MAX) return t('gasEdit.outOfRange', { min: money(MIN), max: money(MAX) });
    if (isEmployee && c.from && Math.abs(cents(c.to) - cents(c.from)) > cents(most)) return t('gasEdit.tooBig', { most: money(most) });
    return '';
  };
  const ready = changes.length > 0 && changes.every((c) => !problem(c));
  const sameTwice = changes.every((c) => again[c.fuel] !== '' && cents(Number(again[c.fuel])) === cents(c.to));
  const differs = changes.some((c) => again[c.fuel].length >= typed[c.fuel].length && cents(Number(again[c.fuel])) !== cents(c.to));
  const canSave = ready && (!isEmployee || (pin.length === 4 && (!twice || sameTwice)));

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = Object.fromEntries(changes.map((c) => [FIELD[c.fuel], c.to]));
      if (isEmployee) {
        body.pin = pin;
        body.where = place.where === 'CHECKING' ? 'UNKNOWN' : place.where;
        if (place.feet != null) body.distanceFeet = place.feet;
        if (twice) body.again = Object.fromEntries(changes.map((c) => [FIELD[c.fuel], Number(again[c.fuel])]));
      }
      return storesApi.updateGasPrices(store!.id, body);
    },
    onSuccess: () => {
      haptic.success();
      setSaved(changes); setStep('done'); setPin('');
      qc.invalidateQueries({ queryKey: ['gas-prices'] });
      qc.invalidateQueries({ queryKey: ['accessible-stores'] });
    },
    onError: (e: any) => {
      haptic.error();
      const code = e?.response?.data?.code as string | undefined;
      setPin('');
      setError(code ? t(`gasEdit.err_${code}`, { defaultValue: e?.response?.data?.error || t('gasEdit.failed') }) : e?.response?.data?.error || t('gasEdit.failed'));
    },
  });

  const pick = (id: string) => { haptic.select(); startOver(); setChosen(id); if (!isEmployee) setManagerPick(id); };
  const loading = prices.isLoading || (!isEmployee && mine.isLoading);
  const failed = prices.isError || (!isEmployee && mine.isError);
  const off = isEmployee && !app.features.employeeGasPrices;

  const body = () => {
    if (loading) return <View style={s.center}><ActivityIndicator color={accent} size="large" /></View>;
    if (failed && stores.length === 0) return <ErrorState message={t('gasEdit.loadFailed')} onRetry={() => { prices.refetch(); if (!isEmployee) mine.refetch(); }} />;
    if (off) return <View style={s.center}><Text style={s.emptyText}>{t('gasEdit.err_OFF')}</Text></View>;
    if (stores.length === 0) return <View style={s.center}><Text style={s.emptyText}>{t('gasEdit.noStores')}</Text></View>;
    return (
      <KeyboardSafe style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} onScroll={largeTitle.onScroll} scrollEventThrottle={largeTitle.scrollEventThrottle}>
          {step === 'done' ? doneStep() : step === 'check' ? checkStep() : typeStep()}
        </ScrollView>
      </KeyboardSafe>
    );
  };

  const whereLine = () => {
    if (!isEmployee) return null;
    const look = { CHECKING: ['#F1F5F9', '#475569'], AT_STORE: ['#ECFDF5', '#047857'], AWAY: ['#FFF7ED', '#B45309'], UNKNOWN: ['#FFF7ED', '#B45309'] }[place.where];
    const far = place.feet != null ? (place.feet >= 5280 ? t('gasEdit.miles', { n: (place.feet / 5280).toFixed(1) }) : t('gasEdit.feet', { n: place.feet })) : '';
    const words = place.where === 'CHECKING' ? t('gasEdit.checking') : place.where === 'AT_STORE' ? t('gasEdit.atStore') : place.where === 'AWAY' ? t('gasEdit.away', { distance: far }) : t('gasEdit.unknown');
    return (
      <View style={[s.where, { backgroundColor: look[0] }]}>
        {place.where === 'CHECKING' ? <ActivityIndicator size="small" color={look[1]} /> : <MapPinIcon size={18} color={look[1]} strokeWidth={2} />}
        <View style={{ flex: 1 }}>
          <Text style={[s.whereText, { color: look[1] }]}>{words}</Text>
          {(place.where === 'AWAY' || place.where === 'UNKNOWN') && <Text style={[s.whereSub, { color: look[1] }]}>{t('gasEdit.stillOk')}</Text>}
        </View>
        {(place.where === 'AWAY' || place.where === 'UNKNOWN') && (
          <TouchableOpacity onPress={locate} accessibilityRole="button" hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}><Text style={[s.whereRetry, { color: look[1] }]}>{t('gasEdit.tryAgain')}</Text></TouchableOpacity>
        )}
      </View>
    );
  };

  const typeStep = () => (
    <>
      {stores.length > 1 && (
        <View style={s.block}>
          <Text style={s.label}>{t('gasEdit.whichStore')}</Text>
          <View style={s.chips}><StoreChips tone="light" stores={stores} selectedId={store?.id} onSelect={pick} a11yLabel={(n) => n} /></View>
        </View>
      )}
      {!store ? (place.where === 'CHECKING' ? whereLine() : <Text style={s.hint}>{t('gasEdit.pickFirst')}</Text>) : (
        <>
          <Text style={s.storeName} accessibilityRole="header">{store.name}</Text>
          {whereLine()}
          {(['GAS', 'DIESEL'] as Fuel[]).filter((f) => sells(store, f)).map((f) => {
            const c = changes.find((x) => x.fuel === f);
            const bad = c && typed[f].length >= 4 ? problem(c) : '';
            return (
              <View key={f} style={[s.card, !!c && !bad && { borderColor: accent }, !!bad && s.cardBad]}>
                <View style={s.cardTop}>
                  <View style={[s.icon, { backgroundColor: `${accent}14` }]}>{f === 'GAS' ? <GasPumpIcon size={22} color={accent} strokeWidth={2} /> : <TruckIcon size={22} color={accent} strokeWidth={2} />}</View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.fuel}>{name(f)}</Text>
                    <Text style={s.now}>{store[FIELD[f]] != null ? t('gasEdit.now', { price: money(store[FIELD[f]]!) }) : t('gasEdit.notSet')}</Text>
                  </View>
                  <View style={s.inputWrap}>
                    <Text style={s.dollar}>$</Text>
                    <TextInput style={s.input} value={typed[f]} onChangeText={(v) => { setTyped((p) => ({ ...p, [f]: cashText(v, 4) })); setError(''); }} keyboardType="number-pad"
                      placeholder={store[FIELD[f]] != null ? store[FIELD[f]]!.toFixed(2) : '0.00'} placeholderTextColor="#B6BEC8" accessibilityLabel={t('gasEdit.newPriceA11y', { fuel: name(f) })} />
                  </View>
                </View>
                {bad ? <Text style={s.bad}>{bad}</Text> : null}
              </View>
            );
          })}
          <Text style={s.hint}>{t('gasEdit.typeHint')}</Text>
          <TouchableOpacity style={[s.btn, { backgroundColor: accent }, !ready && s.btnOff]} disabled={!ready} onPress={() => { haptic.tap(); setError(''); setStep('check'); }} accessibilityRole="button" accessibilityState={{ disabled: !ready }} activeOpacity={0.85}>
            <Text style={s.btnText}>{t('gasEdit.next')}</Text>
          </TouchableOpacity>
        </>
      )}
    </>
  );

  const changeRow = (c: Change) => {
    const diff = c.from != null ? cents(c.to) - cents(c.from) : null;
    return (
      <View key={c.fuel} style={s.changeRow}>
        <Text style={s.changeFuel}>{name(c.fuel)}</Text>
        <View style={s.changePrices}>
          {c.from != null && <Text style={s.oldPrice}>{money(c.from)}</Text>}
          <Text style={s.arrow}>→</Text>
          <Text style={[s.newPrice, { color: accent }]}>{money(c.to)}</Text>
        </View>
        {diff != null && <View style={[s.diff, diff > 0 ? s.diffUp : s.diffDown]}><Text style={[s.diffText, { color: diff > 0 ? '#B45309' : '#047857' }]}>{t(diff > 0 ? 'gasEdit.up' : 'gasEdit.down', { amount: Math.abs(diff) < 100 ? `${Math.abs(diff)}¢` : money(Math.abs(diff) / 100) })}</Text></View>}
      </View>
    );
  };

  const checkStep = () => (
    <>
      <Text style={s.storeName} accessibilityRole="header">{store!.name}</Text>
      {whereLine()}
      <View style={s.card}>{changes.map(changeRow)}</View>
      {isEmployee && twice && (
        <View style={s.card}>
          <Text style={s.label}>{t('gasEdit.again')}</Text>
          {changes.map((c) => (
            <View key={c.fuel} style={s.againRow}>
              <Text style={s.againFuel}>{name(c.fuel)}</Text>
              <View style={s.inputWrap}>
                <Text style={s.dollar}>$</Text>
                <TextInput style={s.input} value={again[c.fuel]} onChangeText={(v) => { setAgain((p) => ({ ...p, [c.fuel]: cashText(v, 4) })); setError(''); }} keyboardType="number-pad"
                  placeholder="0.00" placeholderTextColor="#B6BEC8" accessibilityLabel={t('gasEdit.againA11y', { fuel: name(c.fuel) })} />
              </View>
            </View>
          ))}
          {differs ? <Text style={s.bad}>{t('gasEdit.notSame')}</Text> : null}
        </View>
      )}
      {isEmployee && (
        <View style={s.card}>
          <Text style={s.label}>{t('gasEdit.pin')}</Text>
          <TextInput style={[s.pin, !!error && { borderColor: '#DC2626' }]} value={pin} onChangeText={(v) => { setPin(v.replace(/\D/g, '').slice(0, 4)); setError(''); }} secureTextEntry keyboardType="number-pad" maxLength={4}
            placeholder="••••" placeholderTextColor="#B6BEC8" accessibilityLabel={t('gasEdit.pin')} />
        </View>
      )}
      {error ? <Text style={s.bad} accessibilityRole="alert">{error}</Text> : null}
      <TouchableOpacity style={[s.btn, { backgroundColor: accent }, (!canSave || save.isPending) && s.btnOff]} disabled={!canSave || save.isPending} onPress={() => save.mutate()} accessibilityRole="button" accessibilityState={{ disabled: !canSave || save.isPending }} activeOpacity={0.85}>
        {save.isPending ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>{t('gasEdit.save')}</Text>}
      </TouchableOpacity>
      <TouchableOpacity style={s.link} disabled={save.isPending} onPress={() => { setStep('type'); setAgain({ GAS: '', DIESEL: '' }); setPin(''); setError(''); }} accessibilityRole="button"><Text style={[s.linkText, { color: accent }]}>{t('gasEdit.back')}</Text></TouchableOpacity>
      {isEmployee && <Text style={s.hint}>{t('gasEdit.managersTold')}</Text>}
    </>
  );

  const doneStep = () => (
    <View style={s.done}>
      <CheckCircleIcon size={64} color="#16A34A" strokeWidth={1.75} />
      <Text style={s.doneTitle} accessibilityRole="header">{t('gasEdit.savedTitle')}</Text>
      <Text style={s.doneStore}>{store?.name}</Text>
      <View style={[s.card, { alignSelf: 'stretch' }]}>{saved.map(changeRow)}</View>
      <View style={s.pump}>
        <GasPumpIcon size={24} color="#B45309" strokeWidth={2} />
        <Text style={s.pumpText}>{t('gasEdit.pumpNow')}</Text>
      </View>
      <TouchableOpacity style={[s.btn, { backgroundColor: accent, alignSelf: 'stretch' }]} onPress={() => { haptic.tap(); router.navigate(home as any); }} accessibilityRole="button" activeOpacity={0.85}><Text style={s.btnText}>{t('gasEdit.done')}</Text></TouchableOpacity>
      {stores.length > 1 && <TouchableOpacity style={s.link} onPress={() => { haptic.tap(); startOver(); setChosen(null); }} accessibilityRole="button"><Text style={[s.linkText, { color: accent }]}>{t('gasEdit.another')}</Text></TouchableOpacity>}
    </View>
  );

  return (
    <View style={s.root}>
      <LargeTitleHeader title={t('gasEdit.title')} scrollY={largeTitle.scrollY} color={accent} left={<BackButton variant="light" />} />
      {body()}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  emptyText: { fontSize: 15, color: COLORS.textMuted, textAlign: 'center', lineHeight: 22 },
  body: { padding: 16, gap: 14, paddingBottom: 60 },
  block: { gap: 8 },
  chips: { marginHorizontal: -16 },
  label: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  hint: { fontSize: 13, color: COLORS.textMuted, lineHeight: 19 },
  storeName: { fontSize: 24, fontWeight: '900', color: COLORS.text },
  where: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11 },
  whereText: { fontSize: 14, fontWeight: '800' },
  whereSub: { fontSize: 13, marginTop: 2, lineHeight: 18 },
  whereRetry: { fontSize: 13, fontWeight: '800', textDecorationLine: 'underline' },
  card: { backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 12, borderWidth: 1.5, borderColor: '#E6EAF0' },
  cardBad: { borderColor: '#DC2626' },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  fuel: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  now: { fontSize: 13, color: COLORS.textMuted, marginTop: 1 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#F6F8FB', borderRadius: 13, borderWidth: 1, borderColor: '#DDE3EA', paddingHorizontal: 12, width: 132, height: 54 },
  dollar: { fontSize: 20, fontWeight: '800', color: COLORS.textMuted },
  input: { flex: 1, minWidth: 0, fontSize: 26, fontWeight: '900', color: COLORS.text, textAlign: 'right', paddingVertical: 0 },
  bad: { fontSize: 13.5, color: '#B91C1C', fontWeight: '700', lineHeight: 19 },
  btn: { borderRadius: 15, height: 54, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  btnOff: { opacity: 0.4 },
  btnText: { color: '#fff', fontSize: 17, fontWeight: '800' },
  link: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 16 },
  linkText: { fontSize: 15, fontWeight: '800' },
  changeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  changeFuel: { fontSize: 15, fontWeight: '800', color: COLORS.text, minWidth: 64 },
  changePrices: { flexDirection: 'row', alignItems: 'center', gap: 8, flexGrow: 1 },
  oldPrice: { fontSize: 18, fontWeight: '700', color: COLORS.textMuted, textDecorationLine: 'line-through' },
  arrow: { fontSize: 18, color: COLORS.textMuted },
  newPrice: { fontSize: 28, fontWeight: '900' },
  diff: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  diffUp: { backgroundColor: '#FFF3DC' },
  diffDown: { backgroundColor: '#E3F9EC' },
  diffText: { fontSize: 13, fontWeight: '800' },
  againRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  againFuel: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  pin: { height: 58, borderRadius: 13, borderWidth: 1.5, borderColor: '#DDE3EA', backgroundColor: '#F6F8FB', fontSize: 28, letterSpacing: 14, textAlign: 'center', color: COLORS.text, fontWeight: '800' },
  done: { alignItems: 'center', gap: 12, paddingTop: 18 },
  doneTitle: { fontSize: 26, fontWeight: '900', color: COLORS.text },
  doneStore: { fontSize: 16, fontWeight: '700', color: COLORS.textMuted, marginTop: -6 },
  pump: { flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch', backgroundColor: '#FFF7ED', borderRadius: 16, borderWidth: 1, borderColor: '#FED7AA', padding: 14 },
  pumpText: { flex: 1, fontSize: 15, fontWeight: '800', color: '#9A3412', lineHeight: 21 },
});
