import { useState, useCallback } from 'react';
import { cashText } from '../../utils/cashInput';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Modal,
  ActivityIndicator,
  Platform,
  Alert,
} from 'react-native';
import { Text, TextInput } from '../../components/ScaledText';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import Toast from 'react-native-toast-message';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '../../store/authStore';
import { dailyReportApi, storesApi } from '../../services/api';
import { COLORS } from '../../constants';
import {
  FileCheckIcon, CheckCircleIcon, CameraIcon, XIcon,
  ClockIcon, FlameIcon, GasPumpIcon,
} from '../../components/Icons';
import FadeSlideIn from '../../components/FadeSlideIn';
import ErrorState from '../../components/ErrorState';
import { useCurrentStoreId } from '../../utils/geo';
import KeyboardSafe from '../../components/KeyboardSafe';
import ModalToastHost from '../../components/ModalToastHost';
import { showActionSheet } from '../../utils/actionSheet';
import LargeTitleHeader, { useLargeTitleScroll } from '../../components/LargeTitleHeader';
import { sized } from '../../utils/imageUrl';

// ─── Types ────────────────────────────────────────────────────────────────────

interface DailyReport {
  id: string;
  reportDate: string;
  gasPrice: number | null;
  dieselPrice: number | null;
  regGasGal: number | null;
  midGradeGasGal: number | null;
  premiumGasGal: number | null;
  cigsCount: number | null;
  imageUrl: string | null;
  notes: string | null;
  createdAt: string;
  submittedBy: { id: string; name: string; phone: string };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function fmtDate() {
  return new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

function fmtTimeNow() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// ─── Task Box ─────────────────────────────────────────────────────────────────

function TaskBox({ done, lastReport, onPress }: { done: boolean; lastReport?: DailyReport; onPress: () => void }) {
  const { t } = useTranslation();
  return (
    <TouchableOpacity
      style={[tb.card, done && tb.cardDone]}
      onPress={!done ? onPress : undefined}
      activeOpacity={done ? 1 : 0.82}
      accessibilityRole="button"
      accessibilityLabel={
        done
          ? `Daily report submitted by ${lastReport?.submittedBy.name || lastReport?.submittedBy.phone || 'employee'} at ${lastReport ? fmtTime(lastReport.createdAt) : ''}`
          : "Submit today's daily report"
      }
      accessibilityState={{ disabled: done }}
    >
      <View style={tb.left}>
        <View style={[tb.iconRing, done && tb.iconRingDone]}>
          {done
            ? <CheckCircleIcon size={22} color="#16A34A" strokeWidth={2.5} />
            : <FileCheckIcon size={22} color={COLORS.secondary} strokeWidth={2} />
          }
        </View>
        <View>
          <Text style={[tb.title, done && tb.titleDone]}>{t('employeeDailyReport.title')}</Text>
          {done && lastReport ? (
            <Text style={tb.subDone}>
              {t('employeeDailyReport.submittedBy', { name: lastReport.submittedBy.name || lastReport.submittedBy.phone, time: fmtTime(lastReport.createdAt) })}
            </Text>
          ) : (
            <Text style={tb.sub}>{t('employeeDailyReport.tapToSubmit')}</Text>
          )}
        </View>
      </View>

      {done ? (
        <View style={tb.donePill}>
          <Text style={tb.donePillText}>{t('employeeDailyReport.donePill')}</Text>
        </View>
      ) : (
        <View style={tb.duePill}>
          <Text style={tb.duePillText}>{t('employeeDailyReport.dueTodayPill')}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

// ─── Report Card ──────────────────────────────────────────────────────────────

function ReportCard({ report }: { report: DailyReport }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [imgErr, setImgErr] = useState(false);

  return (
    <TouchableOpacity
      style={rc.card}
      onPress={() => setExpanded(v => !v)}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={`${expanded ? 'Collapse' : 'Expand'} report from ${report.submittedBy.name || report.submittedBy.phone}`}
    >
      <View style={rc.top}>
        <View style={rc.topLeft}>
          <View style={rc.avatar}>
            <Text style={rc.avatarText}>{(report.submittedBy.name || report.submittedBy.phone)[0].toUpperCase()}</Text>
          </View>
          <View>
            <Text style={rc.name}>{report.submittedBy.name || report.submittedBy.phone}</Text>
            <View style={rc.timeRow}>
              <ClockIcon size={11} color={COLORS.textMuted} />
              <Text style={rc.time}>{fmtTime(report.createdAt)}</Text>
            </View>
          </View>
        </View>
        <Text style={rc.chevron}>{expanded ? '▲' : '▼'}</Text>
      </View>

      {/* Quick summary - always visible */}
      <View style={rc.pills}>
        {report.gasPrice != null && (
          <View style={rc.pill}><Text style={rc.pillText}>⛽ ${report.gasPrice.toFixed(2)}</Text></View>
        )}
        {report.dieselPrice != null && (
          <View style={rc.pill}><Text style={rc.pillText}>🚛 ${report.dieselPrice.toFixed(2)}</Text></View>
        )}
        {report.cigsCount != null && (
          <View style={rc.pill}><Text style={rc.pillText}>🚬 {report.cigsCount}</Text></View>
        )}
      </View>

      {expanded && (
        <View style={rc.body}>
          <View style={rc.divider} />
          {/* Prices */}
          {(report.gasPrice != null || report.dieselPrice != null) && (
            <>
              <Text style={rc.sectionLabel}>{t('employeeDailyReport.todaysPrices')}</Text>
              {report.gasPrice != null && <Text style={rc.detail}>{t('employeeDailyReport.gasLine', { price: report.gasPrice.toFixed(2) })}</Text>}
              {report.dieselPrice != null && <Text style={rc.detail}>{t('employeeDailyReport.dieselLine', { price: report.dieselPrice.toFixed(2) })}</Text>}
            </>
          )}
          {/* Inventory */}
          {(report.regGasGal != null || report.midGradeGasGal != null || report.premiumGasGal != null || report.cigsCount != null) && (
            <>
              <Text style={[rc.sectionLabel, { marginTop: 10 }]}>{t('employeeDailyReport.todaysInventory')}</Text>
              {report.regGasGal != null && <Text style={rc.detail}>{t('employeeDailyReport.regularGasLine', { value: report.regGasGal })}</Text>}
              {report.midGradeGasGal != null && <Text style={rc.detail}>{t('employeeDailyReport.midGradeGasLine', { value: report.midGradeGasGal })}</Text>}
              {report.premiumGasGal != null && <Text style={rc.detail}>{t('employeeDailyReport.premiumGasLine', { value: report.premiumGasGal })}</Text>}
              {report.cigsCount != null && <Text style={rc.detail}>{t('employeeDailyReport.cigarettesLine', { value: report.cigsCount })}</Text>}
            </>
          )}
          {/* Notes */}
          {report.notes && (
            <>
              <Text style={[rc.sectionLabel, { marginTop: 10 }]}>{t('employeeDailyReport.notesLabel')}</Text>
              <Text style={rc.noteText}>{report.notes}</Text>
            </>
          )}
          {/* Image */}
          {report.imageUrl && !imgErr && (
            <Image
              source={{ uri: sized(report.imageUrl) }}
              style={rc.image}
              onError={() => setImgErr(true)}
              contentFit="cover"
            />
          )}
        </View>
      )}
    </TouchableOpacity>
  );
}

// ─── Submit Form Sheet ────────────────────────────────────────────────────────

interface StoreOption { id: string; name: string; gasPricePerGallon?: number | null; dieselPricePerGallon?: number | null; latitude?: number | null; longitude?: number | null }

interface FormSheetProps {
  visible: boolean;
  stores: StoreOption[];
  defaultStoreId?: string;
  onClose: () => void;
  onSubmitted: () => void;
}

function FormSheet({ visible, stores, defaultStoreId, onClose, onSubmitted }: FormSheetProps) {
  const { t } = useTranslation();
  const now = new Date();

  const [selectedStoreId, setSelectedStoreId] = useState(defaultStoreId || stores[0]?.id || '');
  const [showStorePicker,  setShowStorePicker] = useState(false);

  const selectedStore = stores.find(s => s.id === selectedStoreId) ?? stores[0];

  const [gasPrice,       setGasPrice]       = useState(selectedStore?.gasPricePerGallon != null ? selectedStore.gasPricePerGallon.toFixed(2) : '');
  const [dieselPrice,    setDieselPrice]    = useState(selectedStore?.dieselPricePerGallon != null ? selectedStore.dieselPricePerGallon.toFixed(2) : '');
  const [regGasGal,      setRegGasGal]      = useState('');
  const [midGradeGasGal, setMidGradeGasGal] = useState('');
  const [premiumGasGal,  setPremiumGasGal]  = useState('');
  const [cigsCount,      setCigsCount]      = useState('');
  const [notes,          setNotes]          = useState('');
  const [imageUri,       setImageUri]       = useState<string | null>(null);
  const [submitting,     setSubmitting]     = useState(false);

  function resetForm() {
    setGasPrice(selectedStore?.gasPricePerGallon != null ? selectedStore.gasPricePerGallon.toFixed(2) : '');
    setDieselPrice(selectedStore?.dieselPricePerGallon != null ? selectedStore.dieselPricePerGallon.toFixed(2) : '');
    setRegGasGal(''); setMidGradeGasGal(''); setPremiumGasGal('');
    setCigsCount(''); setNotes(''); setImageUri(null);
  }

  function handleClose() { resetForm(); onClose(); }

  async function pickImage() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'], allowsEditing: true, quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) setImageUri(result.assets[0].uri);
  }

  async function takePhoto() {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') { Toast.show({ type: 'error', text1: t('employeeDailyReport.cameraPermissionDenied') }); return; }
    const result = await ImagePicker.launchCameraAsync({ allowsEditing: true, quality: 0.8 });
    if (!result.canceled && result.assets[0]) setImageUri(result.assets[0].uri);
  }

  function showPhotoOptions() {
    showActionSheet(t('employeeDailyReport.attachPhotoTitle'), undefined, [
      { text: t('employeeDailyReport.takePhoto'),          onPress: takePhoto },
      { text: t('employeeDailyReport.chooseFromLibrary'), onPress: pickImage },
      ...(imageUri ? [{ text: t('employeeDailyReport.remove'), style: 'destructive' as const, onPress: () => setImageUri(null) }] : []),
      { text: t('employeeDailyReport.cancel'), style: 'cancel' },
    ]);
  }

  async function handleSubmit() {
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('reportDate', todayStr());
      if (selectedStoreId) fd.append('storeId', selectedStoreId);
      if (gasPrice.trim())       fd.append('gasPrice',       gasPrice.trim());
      if (dieselPrice.trim())    fd.append('dieselPrice',    dieselPrice.trim());
      if (regGasGal.trim())      fd.append('regGasGal',      regGasGal.trim());
      if (midGradeGasGal.trim()) fd.append('midGradeGasGal', midGradeGasGal.trim());
      if (premiumGasGal.trim())  fd.append('premiumGasGal',  premiumGasGal.trim());
      if (cigsCount.trim())      fd.append('cigsCount',      cigsCount.trim());
      if (notes.trim())          fd.append('notes',          notes.trim());
      if (imageUri) {
        const filename = imageUri.split('/').pop() ?? 'photo.jpg';
        const ext = filename.split('.').pop()?.toLowerCase() ?? 'jpg';
        const mime = ext === 'png' ? 'image/png' : 'image/jpeg';
        (fd as any).append('image', { uri: imageUri, name: filename, type: mime });
      }
      await dailyReportApi.submit(fd);
      Toast.show({ type: 'success', text1: t('employeeDailyReport.reportSubmitted') });
      resetForm();
      onSubmitted();
    } catch (e: any) {
      Toast.show({ type: 'error', text1: e?.response?.data?.error || t('employeeDailyReport.submitFailed') });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
      <KeyboardSafe style={fs.overlay}>
        <View style={fs.sheet}>
          <View style={fs.handle} />

          {/* Header */}
          <View style={fs.header}>
            <Text style={fs.title}>{t('employeeDailyReport.title')}</Text>
            <TouchableOpacity
              onPress={handleClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel={t('staffA11y.closeReportForm')}
            >
              <XIcon size={20} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">

            {/* ── Auto-fill info ── */}
            <View style={fs.infoBlock}>
              {/* Store picker row */}
              <TouchableOpacity
                style={fs.infoRow}
                onPress={() => setShowStorePicker(v => !v)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={t('staffA11y.changeStore', { store: selectedStore?.name || t('staffA11y.notSelected') })}
                hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
              >
                <Text style={fs.infoLabel}>{t('employeeDailyReport.storeLabel')}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[fs.infoVal, { color: COLORS.secondary }]}>{selectedStore?.name || t('employeeDailyReport.selectStore')}</Text>
                  <Text style={{ fontSize: 10, color: COLORS.secondary }}>{showStorePicker ? '▲' : '▼'}</Text>
                </View>
              </TouchableOpacity>

              {/* Inline store list */}
              {showStorePicker && (
                <View style={fs.storePicker}>
                  {stores.map(store => (
                    <TouchableOpacity
                      key={store.id}
                      style={[fs.storeOption, store.id === selectedStoreId && fs.storeOptionSelected]}
                      onPress={() => {
                        setSelectedStoreId(store.id);
                        setGasPrice(store.gasPricePerGallon != null ? store.gasPricePerGallon.toFixed(2) : '');
                        setDieselPrice(store.dieselPricePerGallon != null ? store.dieselPricePerGallon.toFixed(2) : '');
                        setShowStorePicker(false);
                      }}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel={t('staffA11y.selectStore', { store: store.name })}
                      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                    >
                      <Text style={[fs.storeOptionText, store.id === selectedStoreId && fs.storeOptionTextSelected]}>
                        {store.name}
                      </Text>
                      {store.id === selectedStoreId && <Text style={{ fontSize: 12, color: COLORS.secondary }}>✓</Text>}
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <View style={fs.infoRow}>
                <Text style={fs.infoLabel}>{t('employeeDailyReport.dateLabel')}</Text>
                <Text style={fs.infoVal}>{now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</Text>
              </View>
              <View style={fs.infoRow}>
                <Text style={fs.infoLabel}>{t('employeeDailyReport.dayLabel')}</Text>
                <Text style={fs.infoVal}>{now.toLocaleDateString('en-US', { weekday: 'long' })}</Text>
              </View>
              <View style={[fs.infoRow, { borderBottomWidth: 0 }]}>
                <Text style={fs.infoLabel}>{t('employeeDailyReport.timeLabel')}</Text>
                <Text style={fs.infoVal}>{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Text>
              </View>
            </View>

            {/* ── Today's Prices ── */}
            <Text style={fs.sectionLabel}>{t('employeeDailyReport.todaysPrices')}</Text>
            <View style={fs.row}>
              <View style={fs.halfField}>
                <Text style={fs.fieldLabel}>{t('employeeDailyReport.gasFieldLabel')}</Text>
                <TextInput
                  style={fs.input}
                  value={gasPrice}
                  onChangeText={(v) => setGasPrice(cashText(v, 4))}
                  placeholder="0.00"
                  placeholderTextColor="#94A3B8"
                  keyboardType="number-pad"
                  returnKeyType="done"
                  maxLength={6}
                />
              </View>
              <View style={fs.halfField}>
                <Text style={fs.fieldLabel}>{t('employeeDailyReport.dieselFieldLabel')}</Text>
                <TextInput
                  style={fs.input}
                  value={dieselPrice}
                  onChangeText={(v) => setDieselPrice(cashText(v, 4))}
                  placeholder="0.00"
                  placeholderTextColor="#94A3B8"
                  keyboardType="number-pad"
                  returnKeyType="done"
                  maxLength={6}
                />
              </View>
            </View>

            {/* ── Today's Inventory ── */}
            <Text style={fs.sectionLabel}>{t('employeeDailyReport.todaysInventory')}</Text>
            <View style={fs.row}>
              <View style={fs.halfField}>
                <Text style={fs.fieldLabel}>{t('employeeDailyReport.regularGasFieldLabel')}</Text>
                <TextInput
                  style={fs.input}
                  value={regGasGal}
                  onChangeText={setRegGasGal}
                  placeholder={t('employeeDailyReport.regularGasPlaceholder')}
                  placeholderTextColor="#94A3B8"
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  maxLength={8}
                />
              </View>
              <View style={fs.halfField}>
                <Text style={fs.fieldLabel}>{t('employeeDailyReport.midGradeGasFieldLabel')}</Text>
                <TextInput
                  style={fs.input}
                  value={midGradeGasGal}
                  onChangeText={setMidGradeGasGal}
                  placeholder={t('employeeDailyReport.midGradeGasPlaceholder')}
                  placeholderTextColor="#94A3B8"
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  maxLength={8}
                />
              </View>
            </View>
            <View style={fs.row}>
              <View style={fs.halfField}>
                <Text style={fs.fieldLabel}>{t('employeeDailyReport.premiumGasFieldLabel')}</Text>
                <TextInput
                  style={fs.input}
                  value={premiumGasGal}
                  onChangeText={setPremiumGasGal}
                  placeholder={t('employeeDailyReport.premiumGasPlaceholder')}
                  placeholderTextColor="#94A3B8"
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  maxLength={8}
                />
              </View>
              <View style={fs.halfField}>
                <Text style={fs.fieldLabel}>{t('employeeDailyReport.cigsCountFieldLabel')}</Text>
                <TextInput
                  style={fs.input}
                  value={cigsCount}
                  onChangeText={setCigsCount}
                  placeholder={t('employeeDailyReport.cigsCountPlaceholder')}
                  placeholderTextColor="#94A3B8"
                  keyboardType="number-pad"
                  returnKeyType="done"
                  maxLength={6}
                />
              </View>
            </View>

            {/* ── Photo ── */}
            <Text style={fs.sectionLabel}>{t('employeeDailyReport.photoSectionLabel')}</Text>
            <TouchableOpacity
              style={fs.photoArea}
              onPress={showPhotoOptions}
              activeOpacity={0.82}
              accessibilityRole="button"
              accessibilityLabel={imageUri ? 'Change report photo' : 'Add photo to report'}
            >
              {imageUri ? (
                <Image source={{ uri: imageUri }} style={fs.photoPreview} contentFit="cover" />
              ) : (
                <View style={fs.photoPlaceholder}>
                  <CameraIcon size={26} color="#CBD5E1" strokeWidth={1.75} />
                  <Text style={fs.photoPlaceholderText}>{t('employeeDailyReport.tapToAddPhoto')}</Text>
                </View>
              )}
              {imageUri && (
                <View style={fs.photoBadge}>
                  <Text style={fs.photoBadgeText}>{t('employeeDailyReport.changePhotoBadge')}</Text>
                </View>
              )}
            </TouchableOpacity>

            {/* ── Notes ── */}
            <Text style={fs.sectionLabel}>{t('employeeDailyReport.additionalNotesLabel')}</Text>
            <TextInput
              style={[fs.input, fs.notesInput]}
              value={notes}
              onChangeText={setNotes}
              placeholder={t('employeeDailyReport.notesPlaceholder')}
              placeholderTextColor="#94A3B8"
              multiline
              maxLength={500}
              textAlignVertical="top"
            />

            {/* ── Submit ── */}
            <TouchableOpacity
              style={[fs.submitBtn, submitting && { opacity: 0.65 }]}
              onPress={handleSubmit}
              disabled={submitting}
              activeOpacity={0.88}
              accessibilityRole="button"
              accessibilityLabel={t('staffA11y.submitDailyReport')}
            >
              {submitting
                ? <ActivityIndicator color="#fff" />
                : <Text style={fs.submitBtnText}>{t('employeeDailyReport.submitButton')}</Text>}
            </TouchableOpacity>

            <View style={{ height: 32 }} />
          </ScrollView>
        </View>
      </KeyboardSafe>
      <ModalToastHost />
    </Modal>
  );
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function DailyReportScreen() {
  const { t } = useTranslation();
  const largeTitle = useLargeTitleScroll();
  const { user } = useAuthStore();
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const date = todayStr();

  // Store info (for name + pre-fill prices)
  const { data: storesData } = useQuery({
    queryKey: ['stores-gas-prices'],
    queryFn: storesApi.getGasPrices,
    staleTime: 5 * 60 * 1000,
  });
  const allStores: StoreOption[] = storesData?.data?.data || [];
  // GPS-resolved for multi-store employees so the top status card reflects
  // the store they're actually at, not just their first assignment - the
  // submit form itself already lets them pick any store explicitly.
  const storeId = useCurrentStoreId(allStores, user?.storeIds);

  // Today's reports
  const { data: reportData, isLoading, isError, refetch } = useQuery({
    queryKey: ['daily-reports-today', storeId, date],
    queryFn: () => dailyReportApi.getToday(storeId!, date),
    enabled: !!storeId,
    staleTime: 30_000,
  });
  const reports: DailyReport[] = reportData?.data?.data || [];
  const submittedToday = reports.length > 0;

  useFocusEffect(useCallback(() => { refetch(); }, []));

  function handleSubmitted() {
    setShowForm(false);
    qc.invalidateQueries({ queryKey: ['daily-reports-today', storeId, date] });
  }

  return (
    <View style={s.root}>
      <LargeTitleHeader
        title={t('employeeDailyReport.headerTitle')}
        subtitle={fmtDate()}
        scrollY={largeTitle.scrollY}
        color={COLORS.secondary}
        icon={<View style={s.headerIcon}><FileCheckIcon size={20} color="#fff" strokeWidth={2} /></View>}
      />

      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false} onScroll={largeTitle.onScroll} scrollEventThrottle={largeTitle.scrollEventThrottle}>
        <FadeSlideIn style={{ gap: 12 }}>
          {/* Task Box */}
          <TaskBox
            done={submittedToday}
            lastReport={reports[0]}
            onPress={() => setShowForm(true)}
          />

          {/* Today's submissions */}
          {isLoading ? (
            <View style={s.loadingBox}>
              <ActivityIndicator color={COLORS.primary} />
              <Text style={s.loadingText}>{t('employeeDailyReport.loadingSubmissions')}</Text>
            </View>
          ) : isError ? (
            <ErrorState message={t('employeeDailyReport.loadFailed')} onRetry={() => refetch()} />
          ) : reports.length > 0 ? (
            <>
              <Text style={s.sectionLabel}>
                {t('employeeDailyReport.submissionsToday', { count: reports.length })}
              </Text>
              {reports.map(r => <ReportCard key={r.id} report={r} />)}
            </>
          ) : (
            <View style={s.emptyBox}>
              <Text style={s.emptyEmoji}>📋</Text>
              <Text style={s.emptyTitle}>{t('employeeDailyReport.noReportsTitle')}</Text>
              <Text style={s.emptySub}>{t('employeeDailyReport.noReportsSub')}</Text>
            </View>
          )}
        </FadeSlideIn>

        <View style={{ height: 120 }} />
      </ScrollView>

      {/* FAB - always available so any employee can add another report */}
      <TouchableOpacity
        style={s.fab}
        onPress={() => setShowForm(true)}
        activeOpacity={0.88}
        accessibilityRole="button"
        accessibilityLabel={t('staffA11y.newDailyReport')}
      >
        <Text style={s.fabText}>{t('employeeDailyReport.fabButton')}</Text>
      </TouchableOpacity>

      <FormSheet
        visible={showForm}
        stores={allStores}
        defaultStoreId={storeId}
        onClose={() => setShowForm(false)}
        onSubmitted={handleSubmitted}
      />
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F8FAFC' },

  headerBg: { backgroundColor: COLORS.secondary },
  headerRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14 },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: '#fff' },
  headerSub: { fontSize: 12, color: 'rgba(255,255,255,0.6)', marginTop: 1 },

  content: { padding: 16, gap: 12 },

  sectionLabel: { fontSize: 11, fontWeight: '800', color: COLORS.textMuted, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 4, marginBottom: 4 },

  loadingBox: { paddingTop: 40, alignItems: 'center', gap: 12 },
  loadingText: { color: COLORS.textMuted, fontSize: 14 },
  emptyBox: { alignItems: 'center', paddingTop: 48, gap: 8 },
  emptyEmoji: { fontSize: 44 },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  emptySub: { fontSize: 13, color: COLORS.textMuted, textAlign: 'center', lineHeight: 19 },

  fab: {
    position: 'absolute', bottom: 28, left: 20, right: 20,
    backgroundColor: COLORS.secondary, borderRadius: 16,
    paddingVertical: 16, alignItems: 'center',
    shadowColor: COLORS.secondary, shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35, shadowRadius: 10, elevation: 6,
  },
  fabText: { color: '#fff', fontSize: 16, fontWeight: '800' },
});

// ─── Task box styles ──────────────────────────────────────────────────────────

const tb = StyleSheet.create({
  card: {
    backgroundColor: '#fff', borderRadius: 18, padding: 16,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderWidth: 1.5, borderColor: COLORS.secondary,
    shadowColor: COLORS.secondary, shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12, shadowRadius: 8, elevation: 3,
  },
  cardDone: {
    backgroundColor: '#F0FDF4', borderColor: '#86EFAC',
    shadowColor: '#16A34A', shadowOpacity: 0.08,
  },
  left: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  iconRing: {
    width: 44, height: 44, borderRadius: 13,
    backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center',
  },
  iconRingDone: { backgroundColor: '#DCFCE7' },
  title: { fontSize: 16, fontWeight: '800', color: COLORS.text, marginBottom: 3 },
  titleDone: { color: '#15803D' },
  sub: { fontSize: 12, color: COLORS.textMuted },
  subDone: { fontSize: 12, color: '#16A34A', fontWeight: '600' },
  duePill: { backgroundColor: COLORS.secondary, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 5 },
  duePillText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  donePill: { backgroundColor: '#DCFCE7', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 5 },
  donePillText: { color: '#16A34A', fontSize: 12, fontWeight: '800' },
});

// ─── Report card styles ───────────────────────────────────────────────────────

const rc = StyleSheet.create({
  card: {
    backgroundColor: '#fff', borderRadius: 14, padding: 14,
    borderWidth: 1, borderColor: '#F0F1F2',
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05, shadowRadius: 4, elevation: 1,
  },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  topLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.secondary, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  name: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 },
  time: { fontSize: 11, color: COLORS.textMuted },
  chevron: { fontSize: 10, color: COLORS.textMuted },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  pill: { backgroundColor: '#F1F5F9', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  pillText: { fontSize: 12, color: '#374151', fontWeight: '600' },
  body: { marginTop: 6 },
  divider: { height: 1, backgroundColor: '#F3F4F6', marginVertical: 10 },
  sectionLabel: { fontSize: 11, fontWeight: '800', color: COLORS.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 5 },
  detail: { fontSize: 13, color: COLORS.text, marginBottom: 3 },
  noteText: { fontSize: 13, color: COLORS.textMuted, lineHeight: 18 },
  image: { width: '100%', height: 160, borderRadius: 10, marginTop: 10 },
});

// ─── Form sheet styles ────────────────────────────────────────────────────────

const fs = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24,
    padding: 20, maxHeight: '94%',
  },
  handle: { width: 40, height: 4, backgroundColor: '#E5E7EB', borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  title: { fontSize: 18, fontWeight: '800', color: COLORS.text },

  infoBlock: {
    backgroundColor: '#F8FAFC', borderRadius: 12,
    borderWidth: 1, borderColor: '#E5E7EB', marginBottom: 20, overflow: 'hidden',
  },
  infoRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E5E7EB',
  },
  infoLabel: { fontSize: 13, color: COLORS.textMuted, fontWeight: '600' },
  infoVal: { fontSize: 13, color: COLORS.text, fontWeight: '700' },

  sectionLabel: { fontSize: 13, fontWeight: '700', color: COLORS.secondary, marginBottom: 10, marginTop: 4 },
  row: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  halfField: { flex: 1 },
  fieldLabel: { fontSize: 12, fontWeight: '600', color: COLORS.textMuted, marginBottom: 5 },
  input: {
    backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E5E7EB',
    borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11,
    fontSize: 15, color: COLORS.text,
  },

  photoArea: {
    height: 120, borderRadius: 12, borderWidth: 1.5, borderColor: '#E5E7EB',
    borderStyle: 'dashed', overflow: 'hidden', marginBottom: 16,
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#F8FAFC',
  },
  photoPreview: { width: '100%', height: '100%' },
  photoPlaceholder: { alignItems: 'center', gap: 6 },
  photoPlaceholderText: { fontSize: 13, color: '#94A3B8', fontWeight: '600' },
  photoBadge: {
    position: 'absolute', bottom: 8, right: 8,
    backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4,
  },
  photoBadgeText: { fontSize: 11, color: '#fff', fontWeight: '700' },

  storePicker: {
    backgroundColor: '#F8FAFC', borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E5E7EB',
  },
  storeOption: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 14, paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E5E7EB',
  },
  storeOptionSelected: { backgroundColor: '#EFF6FF' },
  storeOptionText: { fontSize: 13.5, color: '#374151', fontWeight: '500' },
  storeOptionTextSelected: { color: COLORS.secondary, fontWeight: '700' },

  notesInput: { minHeight: 80, textAlignVertical: 'top', marginBottom: 20 },

  submitBtn: {
    backgroundColor: COLORS.secondary, borderRadius: 14,
    paddingVertical: 16, alignItems: 'center',
    shadowColor: COLORS.secondary, shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3, shadowRadius: 8, elevation: 4,
  },
  submitBtnText: { color: '#fff', fontSize: 16, fontWeight: '800' },
});
