import { useRoute, type RouteProp } from '@react-navigation/native';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Info,
  Minus,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react-native';

import { LefseAllergensModal } from '../components/LefseAllergensModal';
import { CONFIG } from '../config';
import { useActiveTour } from '../context/ActiveTourContext';
import { getGuestMembers, useRoster } from '../hooks/useRoster';
import {
  formatGuestCountCompact,
  parseCompanyDayOperations,
  type CompanyDayTour,
  type GuideAssignment,
} from '../services/googleSheetsService';
import { loadJson, saveJson } from '../services/persistence';
import { colors, sharedStyles, touchTarget } from '../theme';
import {
  filterAutoFillCandidates,
  parseGuestsFromCommentBlocks,
} from '../utils/commentParser';
import { formatClock, osloDateKey } from '../utils/format';
import {
  parseIticketManifestXlsx,
  parseIticketPastedText,
  type ManifestGuest,
  type ManifestTourSheet,
} from '../utils/iticketManifestParser';
import {
  buildSharedRosterKey,
  sortGuestsByCommentOrder,
} from '../utils/rosterMerge';
import {
  calculateClassicSkiSizing,
  getSuspiciousWeightWarning,
} from '../utils/skiSizing';

type RosterRouteParams = { companyTourId?: string; ts?: number } | undefined;

const InputFocusContext = createContext<((input: TextInput | null) => void) | null>(null);

function showFeedback(title: string, message: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}

export function RosterScreen() {
  const route = useRoute<RouteProp<{ Roster: RosterRouteParams }, 'Roster'>>();
  const scrollRef = useRef<ScrollView>(null);
  const scrollOffsetRef = useRef(0);
  const focusedInputRef = useRef<TextInput | null>(null);
  const keyboardHeightRef = useRef(0);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const scrollInputIntoView = useCallback((input: TextInput | null, kbHeight: number) => {
    if (!input || Platform.OS === 'web' || kbHeight <= 0) return;
    if (typeof input.measureInWindow !== 'function') return;
    input.measureInWindow((_x, y, _width, height) => {
      if (!Number.isFinite(y) || !Number.isFinite(height)) return;
      const windowHeight = Dimensions.get('window').height;
      const visibleBottom = windowHeight - kbHeight - 28;
      const inputBottom = y + height;
      if (inputBottom > visibleBottom) {
        const delta = inputBottom - visibleBottom;
        scrollRef.current?.scrollTo({
          y: Math.max(0, scrollOffsetRef.current + delta),
          animated: true,
        });
      }
    });
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      const h = Math.max(0, Math.round(e.endCoordinates?.height ?? 0));
      keyboardHeightRef.current = h;
      setKeyboardHeight(h);
      if (focusedInputRef.current && h > 0) {
        setTimeout(() => {
          scrollInputIntoView(focusedInputRef.current, h);
        }, 80);
      }
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      keyboardHeightRef.current = 0;
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [scrollInputIntoView]);

  const handleInputFocus = useCallback(
    (input: TextInput | null) => {
      focusedInputRef.current = input;
      if (keyboardHeightRef.current > 0) {
        setTimeout(() => {
          scrollInputIntoView(input, keyboardHeightRef.current);
        }, 60);
      }
    },
    [scrollInputIntoView]
  );

  const {
    profile,
    syncData,
    assignments,
    selectedAssignmentIdx,
    activeAssignment,
    activeRoute,
    selectedDate,
    tourKey,
    selectAssignment,
    shiftDate,
    resetToToday,
  } = useActiveTour();

  const [rosterScope, setRosterScope] = useState<'mine' | 'company'>('mine');
  const [selectedCompanyTourId, setSelectedCompanyTourId] = useState<string | null>(null);

  const incomingCompanyTourId = route.params?.companyTourId;
  const incomingTs = route.params?.ts;

  useEffect(() => {
    if (!incomingCompanyTourId) return;
    setRosterScope('company');
    setSelectedCompanyTourId(incomingCompanyTourId);
  }, [incomingCompanyTourId, incomingTs]);

  const companyTours = useMemo<CompanyDayTour[]>(() => {
    if (!syncData) return [];
    return parseCompanyDayOperations(
      syncData.values,
      syncData.notes,
      syncData.comments,
      syncData.backgrounds,
      syncData.fontLines,
      profile.initials,
      selectedDate
    ).tours;
  }, [syncData, profile.initials, selectedDate]);

  const selectedCompanyTour = useMemo<CompanyDayTour | null>(() => {
    if (companyTours.length === 0) return null;
    if (selectedCompanyTourId) {
      const exact = companyTours.find((t) => t.id === selectedCompanyTourId);
      if (exact) return exact;
    }
    return companyTours[0] ?? null;
  }, [companyTours, selectedCompanyTourId]);

  const effectiveTour: GuideAssignment | CompanyDayTour | null =
    rosterScope === 'company' ? selectedCompanyTour : activeAssignment;

  const isSkiTour = effectiveTour
    ? ('activity' in effectiveTour && effectiveTour.activity === 'ski') ||
      effectiveTour.tourCategory === 'ski' ||
      effectiveTour.tourName.toLowerCase().includes('ski')
    : activeRoute.category === 'ski';

  const dayKey = useMemo(() => osloDateKey(selectedDate), [selectedDate]);
  const coGuides = useMemo(
    () => (effectiveTour?.assignedGuides ?? []).filter(Boolean),
    [effectiveTour]
  );
  const isDoubleDeparture = coGuides.length > 1;
  const sharedKey = useMemo(
    () => (effectiveTour ? buildSharedRosterKey(dayKey, effectiveTour) : null),
    [effectiveTour, dayKey]
  );
  const isHelpingOtherTour = Boolean(
    rosterScope === 'company' && selectedCompanyTour && !selectedCompanyTour.isMine
  );

  const effectiveTourKey = useMemo(() => {
    if (rosterScope === 'mine') return tourKey;
    if (!selectedCompanyTour) return `company_empty_${dayKey}`;
    if (sharedKey) {
      const matchedIdx = assignments.findIndex(
        (a) => buildSharedRosterKey(dayKey, a) === sharedKey
      );
      if (matchedIdx >= 0) {
        return `${dayKey}_${assignments[matchedIdx]!.tourName.replace(/\s+/g, '_')}_${matchedIdx}`;
      }
      return `company_${sharedKey}`;
    }
    return `company_${dayKey}_${selectedCompanyTour.id}`;
  }, [rosterScope, tourKey, selectedCompanyTour, sharedKey, assignments, dayKey]);

  const [shareOverrides, setShareOverrides] = useState<Record<string, boolean>>({});
  const [guideFilter, setGuideFilter] = useState<string>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [expandedGuestId, setExpandedGuestId] = useState<string | null>(null);
  const [autoFillBanner, setAutoFillBanner] = useState<string | null>(null);

  useEffect(() => {
    setGuideFilter('all');
    setExpandedGuestId(null);
    setShowAddForm(false);
    setAutoFillBanner(null);
  }, [effectiveTourKey]);

  const sharedEnabled = Boolean(sharedKey && (shareOverrides[sharedKey] ?? true));

  const roster = useRoster(effectiveTourKey, {
    sharedKey,
    sharedEnabled,
    guideInitials: profile.initials || profile.fullName,
  });

  const [showImportModal, setShowImportModal] = useState(false);
  const [showLefseModal, setShowLefseModal] = useState(false);
  const [pastedManifest, setPastedManifest] = useState('');
  const [parsedXlsxSheets, setParsedXlsxSheets] = useState<ManifestTourSheet[] | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [partySize, setPartySize] = useState(1);
  const [phone, setPhone] = useState('');
  const [bootSize, setBootSize] = useState('');
  const [height, setHeight] = useState('');
  const [weight, setWeight] = useState('');
  const [medicalNotes, setMedicalNotes] = useState('');

  const parsedCandidates = useMemo(() => {
    if (!effectiveTour) return [];

    const commentBlocks: string[] = [];
    for (const c of effectiveTour.commentsList || []) {
      if (c.content) commentBlocks.push(c.content);
      for (const r of c.replies || []) {
        if (r.content) commentBlocks.push(r.content);
      }
    }

    if (effectiveTour.cellNote) {
      commentBlocks.push(effectiveTour.cellNote);
    }

    return parseGuestsFromCommentBlocks(commentBlocks);
  }, [effectiveTour]);

  const autoFillCandidates = useMemo(
    () => filterAutoFillCandidates(parsedCandidates),
    [parsedCandidates]
  );

  const displayedGuests = useMemo(
    () =>
      sortGuestsByCommentOrder(
        roster.guests,
        parsedCandidates.map((c) => c.name)
      ),
    [roster.guests, parsedCandidates]
  );

  const unimportedCandidates = useMemo(() => {
    if (parsedCandidates.length === 0) return [];
    const existingNames = new Set(
      roster.guests.map((g) => g.name.trim().toLowerCase())
    );
    return parsedCandidates.filter(
      (c) => !existingNames.has(c.name.trim().toLowerCase())
    );
  }, [parsedCandidates, roster.guests]);

  const sharedSyncSettled =
    !sharedEnabled ||
    roster.syncStatus === 'synced' ||
    roster.syncStatus === 'offline' ||
    roster.syncStatus === 'unsupported';

  // Auto-fill empty tour roster from Sheet comment guest lists once per effectiveTourKey
  useEffect(() => {
    if (
      !effectiveTour ||
      !roster.ready ||
      !sharedSyncSettled ||
      roster.guests.length > 0 ||
      autoFillCandidates.length === 0
    ) {
      return;
    }

    let active = true;
    const markerKey = `roster:autofilled:v1:${effectiveTourKey}`;
    void loadJson<boolean>(markerKey).then((alreadyAutoFilled) => {
      if (!active || alreadyAutoFilled) return;
      void saveJson(markerKey, true);
      const added = roster.importGuests(
        autoFillCandidates.map((c) => ({ ...c, partySize: 1 }))
      );
      if (added > 0 && active) {
        setAutoFillBanner(`Auto-filled ${added} guest(s) from Sheet comments`);
      }
    });

    return () => {
      active = false;
    };
  }, [
    effectiveTour,
    effectiveTourKey,
    roster.ready,
    roster.guests.length,
    roster.importGuests,
    sharedSyncSettled,
    autoFillCandidates,
  ]);

  const handleImportCandidates = () => {
    const toImport = unimportedCandidates.length > 0 ? unimportedCandidates : parsedCandidates;
    if (toImport.length === 0) return;
    const added = roster.importGuests(
      toImport.map((c) => ({ ...c, partySize: 1 }))
    );
    setAutoFillBanner(null);
    showFeedback('Roster Updated', `Imported ${added} guest(s) from sheet notes.`);
  };

  const commitManifestGuests = (incoming: ManifestGuest[], sourceLabel: string) => {
    if (incoming.length === 0) {
      setImportNotice('No guest bookings found in that manifest.');
      return;
    }
    // Manifest is the source of truth: drop guests that were only auto-filled from
    // Sheet comments (and never edited), and stop comment auto-fill for this tour.
    const commentNames = new Set(parsedCandidates.map((c) => c.name.trim().toLowerCase()));
    const manifestNames = new Set(incoming.map((g) => g.name.trim().toLowerCase()));
    const removeIds = roster.guests
      .filter((g) => {
        const key = g.name.trim().toLowerCase();
        return (
          commentNames.has(key) &&
          !manifestNames.has(key) &&
          !g.checkedIn &&
          !g.bookingRef &&
          !g.skiLength &&
          !g.poleLength &&
          !g.assignedGuide
        );
      })
      .map((g) => g.id);
    void saveJson(`roster:autofilled:v1:${effectiveTourKey}`, true);
    setAutoFillBanner(null);

    const added = roster.importGuests(
      incoming.map((g) => ({
        name: g.name,
        partySize: g.partySize,
        phone: g.phone,
        bookingRef: g.bookingRef,
        bootSize: '',
        height: '',
        weight: '',
        medicalNotes: g.notes,
      })),
      { removeIds }
    );
    const totalPax = incoming.reduce((s, g) => s + g.partySize, 0);
    const notesCount = incoming.filter((g) => Boolean(g.notes.trim())).length;
    setShowImportModal(false);
    setParsedXlsxSheets(null);
    setPastedManifest('');
    setImportNotice(null);
    showFeedback(
      'iTicket Manifest Imported',
      `Added ${added} booking(s) (${totalPax} pax) from ${sourceLabel}${
        notesCount > 0 ? ` · ${notesCount} note/allergy imported.` : '.'
      }${removeIds.length > 0 ? ` Replaced ${removeIds.length} guest(s) auto-filled from Sheet comments.` : ''}`
    );
  };

  const handleXlsxBytes = (bytes: Uint8Array) => {
    try {
      const sheets = parseIticketManifestXlsx(bytes);
      if (sheets.length === 0) {
        setImportNotice('No guest bookings found inside that .xlsx file.');
        return;
      }
      if (sheets.length === 1) {
        const only = sheets[0]!;
        commitManifestGuests(only.guests, only.tourName);
        return;
      }
      setImportNotice(null);
      setParsedXlsxSheets(sheets);
    } catch (err) {
      setImportNotice(
        err instanceof Error ? err.message : 'Could not read that manifest.xlsx file.'
      );
    }
  };

  const handlePickManifestFile = async () => {
    setImportNotice(null);
    if (Platform.OS === 'web') {
      if (typeof document === 'undefined') return;
      const input = document.createElement('input');
      input.type = 'file';
      input.accept =
        '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        const buf = await file.arrayBuffer();
        handleXlsxBytes(new Uint8Array(buf));
      };
      input.click();
      return;
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const DocumentPicker = require('expo-document-picker') as {
        getDocumentAsync: (opts: {
          type?: string | string[];
          copyToCacheDirectory?: boolean;
        }) => Promise<{ canceled: boolean; assets?: { uri: string }[] }>;
      };
      const res = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/octet-stream',
          '*/*',
        ],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.[0]?.uri) return;
      const response = await fetch(res.assets[0].uri);
      const buf = await response.arrayBuffer();
      handleXlsxBytes(new Uint8Array(buf));
    } catch {
      setImportNotice(
        'Picking manifest.xlsx directly on Android requires the next Google Play app update. For now, copy & paste the guest cards from iTicket below!'
      );
    }
  };

  const handleImportPasted = () => {
    const parsed = parseIticketPastedText(pastedManifest);
    if (parsed.length === 0) {
      setImportNotice(
        'Could not detect any bookings. Copy the guest cards from iTicket Manifests and paste them above.'
      );
      return;
    }
    commitManifestGuests(parsed, 'pasted iTicket manifest');
  };

  const handleClearAll = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm('Clear all guests from this tour roster?')) {
        setAutoFillBanner(null);
        roster.clearRoster();
      }
      return;
    }
    Alert.alert(
      'Clear Tour Roster?',
      'Remove all guests from this tour scratchpad?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: () => {
            setAutoFillBanner(null);
            roster.clearRoster();
          },
        },
      ]
    );
  };

  const addGuest = () => {
    if (!name.trim()) return;
    roster.addGuest({
      name,
      partySize,
      phone,
      bootSize,
      height,
      weight,
      medicalNotes,
    });
    setName('');
    setPartySize(1);
    setPhone('');
    setBootSize('');
    setHeight('');
    setWeight('');
    setMedicalNotes('');
    setShowAddForm(false);
  };

  const dateLabel = selectedDate.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const isToday = new Date().toDateString() === selectedDate.toDateString();

  const sheetPaxMismatch =
    Boolean(effectiveTour?.guestCount) &&
    roster.totalGuestsCount > 0 &&
    roster.totalGuestsCount !== effectiveTour!.guestCount;

  return (
    <InputFocusContext.Provider value={handleInputFocus}>
      <KeyboardAvoidingView
        style={sharedStyles.screen}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={scrollRef}
          style={sharedStyles.screen}
          contentContainerStyle={[
            styles.compactContent,
            keyboardHeight > 0 && { paddingBottom: keyboardHeight + 72 },
          ]}
          onScroll={(e) => {
            scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={16}
          keyboardShouldPersistTaps="handled"
        >
        <View style={styles.dateBar}>
          <Pressable
            onPress={() => shiftDate(-1)}
            style={({ pressed }) => [styles.dateArrow, pressed && styles.pressed]}
          >
            <ChevronLeft color={colors.text} size={20} />
          </Pressable>

          <Pressable onPress={resetToToday} style={styles.dateCenter}>
            <Text style={styles.dateLabelText}>
              {dateLabel}
              {!isToday ? ' · Tap for Today' : ''}
            </Text>
            {effectiveTour ? (
              <Text style={styles.activeTourSub} numberOfLines={1}>
                {effectiveTour.tourName} (
                {formatGuestCountCompact(
                  effectiveTour.guestCount,
                  effectiveTour.guestBreakdown
                )}
                )
                {rosterScope === 'company' && coGuides.length > 0
                  ? ` · ${coGuides.join('+')}`
                  : ''}
              </Text>
            ) : (
              <Text style={styles.activeTourSub}>
                {rosterScope === 'company'
                  ? 'No company tours scheduled'
                  : 'No tour assigned'}
              </Text>
            )}
          </Pressable>

          <Pressable
            onPress={() => shiftDate(1)}
            style={({ pressed }) => [styles.dateArrow, pressed && styles.pressed]}
          >
            <ChevronRight color={colors.text} size={20} />
          </Pressable>
        </View>

        <View style={styles.scopeToggleRow}>
          <Pressable
            onPress={() => setRosterScope('mine')}
            style={[
              styles.scopeToggleBtn,
              rosterScope === 'mine' && styles.scopeToggleBtnActive,
            ]}
          >
            <Text
              style={[
                styles.scopeToggleText,
                rosterScope === 'mine' && styles.scopeToggleTextActive,
              ]}
            >
              My Tours ({assignments.length})
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setRosterScope('company')}
            style={[
              styles.scopeToggleBtn,
              rosterScope === 'company' && styles.scopeToggleBtnActiveCompany,
            ]}
          >
            <Text
              style={[
                styles.scopeToggleText,
                rosterScope === 'company' && styles.scopeToggleTextActive,
              ]}
            >
              All Company ({companyTours.length})
            </Text>
          </Pressable>
        </View>

        {rosterScope === 'mine' && assignments.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tourTabsScroll}
          >
            {assignments.map((tour, idx) => {
              const isSelected = idx === selectedAssignmentIdx;
              return (
                <Pressable
                  key={`${tour.tourName}-${idx}`}
                  onPress={() => selectAssignment(idx)}
                  style={[styles.tourPill, isSelected && styles.tourPillActive]}
                >
                  <Text style={[styles.tourPillText, isSelected && styles.tourPillTextActive]}>
                    {tour.startTimeLabel ?? `${idx + 1}.`} {tour.tourName.slice(0, 18)} (
                    {tour.guestCount})
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {rosterScope === 'company' && companyTours.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tourTabsScroll}
          >
            {companyTours.map((tour) => {
              const isSelected = selectedCompanyTour?.id === tour.id;
              const guideTag =
                tour.assignedGuides.length > 0 ? ` · ${tour.assignedGuides.join('+')}` : '';
              return (
                <Pressable
                  key={tour.id}
                  onPress={() => setSelectedCompanyTourId(tour.id)}
                  style={[
                    styles.tourPill,
                    tour.isMine && !isSelected && styles.tourPillMine,
                    isSelected &&
                      (tour.isMine ? styles.tourPillActive : styles.tourPillActiveCompany),
                  ]}
                >
                  <Text style={[styles.tourPillText, isSelected && styles.tourPillTextActive]}>
                    {tour.startTimeLabel ? `${tour.startTimeLabel} ` : ''}
                    {tour.tourName.slice(0, 18)}
                    {guideTag} ({tour.guestCount})
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        <View style={styles.actionRow}>
          <Pressable
            onPress={() => setShowAddForm((v) => !v)}
            style={({ pressed }) => [
              touchTarget,
              styles.addToggleBtn,
              pressed && styles.pressed,
            ]}
          >
            {showAddForm ? (
              <>
                <X color={colors.text} size={18} />
                <Text style={styles.addToggleText}>Close</Text>
              </>
            ) : (
              <>
                <Plus color={colors.background} size={18} />
                <Text style={styles.addToggleTextDark}>Add Guest</Text>
              </>
            )}
          </Pressable>

          <Pressable
            onPress={() => {
              setParsedXlsxSheets(null);
              setImportNotice(null);
              setShowImportModal(true);
            }}
            style={({ pressed }) => [
              touchTarget,
              styles.manifestBtn,
              pressed && styles.pressed,
            ]}
          >
            <Upload color={colors.background} size={16} />
            <Text style={styles.manifestBtnText}>Manifest</Text>
          </Pressable>

          <Pressable
            onPress={() => void Linking.openURL(CONFIG.links.iticketPortal)}
            style={({ pressed }) => [
              touchTarget,
              styles.iticketBtn,
              pressed && styles.pressed,
            ]}
          >
            <ExternalLink color={colors.ice} size={15} />
            <Text style={styles.iticketBtnText}>iTicket</Text>
          </Pressable>
        </View>

        {autoFillBanner ? (
          <View style={styles.autoFillBanner}>
            <Text style={styles.autoFillBannerText}>{autoFillBanner}</Text>
            <Pressable hitSlop={8} onPress={() => setAutoFillBanner(null)}>
              <X color={colors.success} size={14} />
            </Pressable>
          </View>
        ) : null}

        {unimportedCandidates.length > 0 ? (
          <Pressable
            onPress={handleImportCandidates}
            style={({ pressed }) => [styles.sheetNotesImportBar, pressed && styles.pressed]}
          >
            <Download color={colors.ice} size={15} />
            <Text style={styles.sheetNotesImportText}>
              Import {unimportedCandidates.length} guest(s) from Sheet notes
            </Text>
          </Pressable>
        ) : null}

        {showAddForm ? (
          <View style={[sharedStyles.card, styles.addFormCard]}>
            <View style={styles.nameAndPaxRow}>
              <View style={styles.nameCol}>
                <Field
                  label="Lead Name"
                  value={name}
                  onChangeText={setName}
                  placeholder="e.g. John Smith"
                />
              </View>
              <View style={styles.paxCol}>
                <Text style={styles.fieldLabel}>Persons</Text>
                <View style={styles.stepperBox}>
                  <Pressable
                    onPress={() => setPartySize((n) => Math.max(1, n - 1))}
                    style={styles.stepperBtn}
                  >
                    <Minus color={colors.text} size={16} />
                  </Pressable>
                  <Text style={styles.stepperVal}>{partySize}</Text>
                  <Pressable
                    onPress={() => setPartySize((n) => Math.min(30, n + 1))}
                    style={styles.stepperBtn}
                  >
                    <Plus color={colors.text} size={16} />
                  </Pressable>
                </View>
              </View>
            </View>

            <Field
              label="Phone (optional)"
              value={phone}
              onChangeText={setPhone}
              placeholder="+47..."
            />

            <View style={styles.specRow}>
              <View style={styles.specCol}>
                <Field label="Shoe" value={bootSize} onChangeText={setBootSize} placeholder="42" />
              </View>
              <View style={styles.specCol}>
                <Field label="Height" value={height} onChangeText={setHeight} placeholder="180 cm" />
              </View>
              <View style={styles.specCol}>
                <Field label="Weight" value={weight} onChangeText={setWeight} placeholder="75 kg" />
              </View>
            </View>
            <Field
              label="Medical / Dietary Notes"
              value={medicalNotes}
              onChangeText={setMedicalNotes}
              placeholder="e.g. Asthma, vegan"
            />
            <Pressable
              onPress={addGuest}
              style={({ pressed }) => [touchTarget, styles.saveGuestBtn, pressed && styles.pressed]}
            >
              <Text style={styles.saveGuestText}>
                Save ({partySize} {partySize === 1 ? 'person' : 'persons'})
              </Text>
            </Pressable>
          </View>
        ) : null}

        {effectiveTour ? (
          <View style={[styles.sharedBar, isHelpingOtherTour && styles.sharedBarHelping]}>
            <View style={styles.sharedBarLeft}>
              <View style={styles.sharedTitleRow}>
                <Share2 color={isHelpingOtherTour ? colors.ice : colors.accent} size={15} />
                <Text
                  style={[
                    styles.sharedBarTitle,
                    isHelpingOtherTour && styles.sharedBarTitleHelping,
                  ]}
                  numberOfLines={1}
                >
                  {isHelpingOtherTour
                    ? coGuides.length > 0
                      ? `Helping on ${coGuides.join(' + ')}'s Tour · Shared Live`
                      : 'Company Tour · Shared Live'
                    : isDoubleDeparture
                      ? `Shared Departure · ${coGuides.join(' + ')}`
                      : sharedEnabled
                        ? 'Team Shared Roster'
                        : 'Team Sharing Paused'}
                </Text>
              </View>
              <Text style={styles.sharedBarSub}>
                {roster.syncStatus === 'syncing'
                  ? 'Syncing guest list…'
                  : roster.syncStatus === 'synced'
                    ? `Synced${roster.lastSyncedAt ? ` ${formatClock(roster.lastSyncedAt)}` : ''}${roster.lastSyncedBy ? ` · last edit ${roster.lastSyncedBy}` : ''}`
                    : roster.syncStatus === 'offline'
                      ? 'Offline · saved locally, will merge when back online'
                      : roster.syncStatus === 'unsupported'
                        ? 'Local only · deploy updated Code.gs to enable live sync'
                        : sharedEnabled
                          ? isHelpingOtherTour
                            ? 'Edits sync live back to the assigned guide'
                            : 'Open to all guides · edits sync live'
                          : 'Sharing paused (local only)'}
              </Text>
            </View>

            <View style={styles.sharedBarActions}>
              {sharedEnabled ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void roster.syncNow()}
                  disabled={roster.syncStatus === 'syncing'}
                  style={({ pressed }) => [
                    styles.sharedSyncBtn,
                    isHelpingOtherTour && styles.sharedSyncBtnHelping,
                    pressed && styles.pressed,
                  ]}
                >
                  {roster.syncStatus === 'syncing' ? (
                    <ActivityIndicator color={colors.background} size="small" />
                  ) : (
                    <RefreshCw color={colors.background} size={14} />
                  )}
                  <Text style={styles.sharedSyncBtnText}>Sync</Text>
                </Pressable>
              ) : null}

              {sharedKey ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    setShareOverrides((prev) => ({
                      ...prev,
                      [sharedKey]: !sharedEnabled,
                    }))
                  }
                  style={({ pressed }) => [
                    styles.sharedTogglePill,
                    !sharedEnabled && styles.sharedTogglePillOff,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.sharedToggleText}>
                    {sharedEnabled ? 'On' : 'Off'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}

        <View style={styles.rosterHeader}>
          <View style={styles.rosterCountRow}>
            <Users color={isHelpingOtherTour ? colors.ice : colors.accent} size={18} />
            <Text style={styles.rosterTitle}>
              Guests ({roster.totalGuestsCount}
              {effectiveTour?.guestCount ? ` / ${effectiveTour.guestCount}` : ''})
            </Text>
            {roster.checkedInCount > 0 ? (
              <View style={styles.checkedCountPill}>
                <Text style={styles.checkedCountText}>
                  ✓ {roster.checkedInCount}/{roster.totalGuestsCount}
                </Text>
              </View>
            ) : null}
          </View>
          <View style={styles.rosterHeaderRight}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowLefseModal(true)}
              style={({ pressed }) => [styles.lefsePillBtn, pressed && styles.pressed]}
            >
              <Info color={colors.warning} size={13} />
              <Text style={styles.lefsePillText}>Lefse</Text>
            </Pressable>
            {roster.guests.length > 0 ? (
              <Pressable onPress={handleClearAll} style={styles.resetBtn}>
                <RotateCcw color={colors.textSecondary} size={14} />
                <Text style={styles.resetText}>Reset</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {isDoubleDeparture && roster.guests.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.guideFilterRow}
          >
            {[
              { id: 'all', label: `All (${roster.totalGuestsCount})` },
              ...coGuides.map((gCode) => {
                const paxSum = roster.guests
                  .filter((g) => g.assignedGuide === gCode)
                  .reduce((s, g) => s + (g.partySize || 1), 0);
                return { id: gCode, label: `${gCode} (${paxSum})` };
              }),
              {
                id: 'unassigned',
                label: `Unassigned (${roster.guests
                  .filter((g) => !g.assignedGuide)
                  .reduce((s, g) => s + (g.partySize || 1), 0)})`,
              },
            ].map((chip) => {
              const active = guideFilter === chip.id;
              return (
                <Pressable
                  key={chip.id}
                  onPress={() => setGuideFilter(chip.id)}
                  style={[styles.guideFilterPill, active && styles.guideFilterPillActive]}
                >
                  <Text
                    style={[
                      styles.guideFilterText,
                      active && styles.guideFilterTextActive,
                    ]}
                  >
                    {chip.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {sheetPaxMismatch ? (
          <View style={styles.mismatchBanner}>
            <Text style={styles.mismatchText}>
              Sheet 1.6 shows {effectiveTour!.guestCount} pax vs {roster.totalGuestsCount} in
              roster — check moved or manual bookings.
            </Text>
          </View>
        ) : null}

        {roster.guests.length === 0 ? (
          <Text style={sharedStyles.secondary}>
            {rosterScope === 'mine' && !activeAssignment && companyTours.length > 0
              ? 'No tour assigned to you on this date. Tap All Company above to view or edit another guide’s roster.'
              : 'No guests yet. Tap Manifest to import from iTicket or + Add Guest above.'}
          </Text>
        ) : (
          <View style={styles.guestList}>
            {displayedGuests
              .filter((guest) => {
                if (!isDoubleDeparture || guideFilter === 'all') return true;
                if (guideFilter === 'unassigned') return !guest.assignedGuide;
                return guest.assignedGuide === guideFilter;
              })
              .map((guest, index) => {
              const isExpanded = expandedGuestId === guest.id;
              const pax = guest.partySize || 1;
              const members = getGuestMembers(guest);
              const filledMemberCount = members.filter((m) =>
                Boolean(m.bootSize.trim() || m.height.trim() || m.weight.trim())
              ).length;

              const memberBootSizes = members
                .map((m) => m.bootSize.trim())
                .filter(Boolean);

              const specs =
                pax === 1
                  ? [
                      guest.bookingRef,
                      guest.bootSize && `EU${guest.bootSize}`,
                      guest.height,
                      guest.weight,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : [
                      guest.bookingRef,
                      memberBootSizes.length > 0 && `EU ${memberBootSizes.join(', ')}`,
                      filledMemberCount > 0
                        ? `${filledMemberCount}/${pax} sized`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ');

              const skiSizing =
                isSkiTour && pax === 1
                  ? calculateClassicSkiSizing(guest.height, guest.weight)
                  : null;
              const weightWarning =
                pax === 1
                  ? getSuspiciousWeightWarning(guest.height, guest.weight)
                  : null;
              const hasMemberWeightWarning =
                pax > 1 &&
                members.some((m) => Boolean(getSuspiciousWeightWarning(m.height, m.weight)));

              const formatCmValue = (
                customRaw: string | undefined,
                autoCm: number | null
              ): string | null => {
                const clean = (customRaw || '').trim();
                if (clean) {
                  return /cm$/i.test(clean) ? clean : `${clean} cm`;
                }
                return autoCm !== null ? `~${autoCm} cm` : null;
              };

              const singleSkiLabel =
                isSkiTour && pax === 1
                  ? formatCmValue(guest.skiLength, skiSizing?.skiCm ?? null)
                  : null;
              const singlePoleLabel =
                isSkiTour && pax === 1
                  ? formatCmValue(guest.poleLength, skiSizing?.poleCm ?? null)
                  : null;
              const singleSkiSummaryLine =
                singleSkiLabel || singlePoleLabel
                  ? [
                      singleSkiLabel ? `Skis ${singleSkiLabel}` : null,
                      singlePoleLabel ? `Poles ${singlePoleLabel}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : null;

              const memberSkiSummaries =
                isSkiTour && pax > 1
                  ? members
                      .map((m, mIdx) => {
                        const calc = calculateClassicSkiSizing(m.height, m.weight);
                        const skiStr = (m.skiLength || '').trim() || (calc ? String(calc.skiCm) : '');
                        const poleStr = (m.poleLength || '').trim() || (calc ? String(calc.poleCm) : '');
                        if (!skiStr && !poleStr) return null;
                        const tag = (m.label || '').trim() || `#${mIdx + 1}`;
                        return `${tag} ${skiStr || '—'}/${poleStr || '—'}`;
                      })
                      .filter((s): s is string => Boolean(s))
                  : [];

              return (
                <View
                  key={guest.id}
                  style={[
                    styles.guestRowCard,
                    guest.checkedIn && styles.guestRowCardChecked,
                  ]}
                >
                  <View style={styles.guestCompactRow}>
                    <Pressable
                      onPress={() => roster.toggleCheckedIn(guest.id)}
                      hitSlop={6}
                      style={({ pressed }) => [styles.checkBtn, pressed && styles.pressed]}
                    >
                      {guest.checkedIn ? (
                        <CheckCircle2 color={colors.success} size={22} />
                      ) : (
                        <Circle color={colors.textSecondary} size={22} />
                      )}
                    </Pressable>

                    <Pressable
                      onPress={() =>
                        setExpandedGuestId(isExpanded ? null : guest.id)
                      }
                      style={({ pressed }) => [styles.guestTapArea, pressed && styles.pressed]}
                    >
                      <View style={styles.guestMainCol}>
                        <View style={styles.guestNameRow}>
                          <Text
                            style={[
                              styles.guestName,
                              guest.checkedIn && styles.guestNameChecked,
                            ]}
                            numberOfLines={1}
                          >
                            {index + 1}. {guest.name}
                          </Text>
                          {pax > 1 ? (
                            <View style={styles.paxBadge}>
                              <Text style={styles.paxBadgeText}>{pax} pax</Text>
                            </View>
                          ) : null}
                          {isDoubleDeparture && guest.assignedGuide ? (
                            <View style={styles.guideTagBadge}>
                              <Text style={styles.guideTagText}>{guest.assignedGuide}</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.guestSpecs} numberOfLines={1}>
                          {specs ||
                            (pax > 1
                              ? `Tap to add sizes for ${pax} people`
                              : 'Tap to add sizes or notes')}
                        </Text>
                        {singleSkiSummaryLine ? (
                          <Text style={styles.skiSizingText} numberOfLines={1}>
                            {singleSkiSummaryLine}
                          </Text>
                        ) : memberSkiSummaries.length > 0 ? (
                          <Text style={styles.skiSizingText} numberOfLines={1}>
                            Skis/Poles: {memberSkiSummaries.join(' · ')}
                          </Text>
                        ) : null}
                        {weightWarning ? (
                          <View style={styles.medPill}>
                            <Text style={styles.medPillText} numberOfLines={1}>
                              Check kg/lbs? ({weightWarning.weightKg} lbs ≈ {weightWarning.possibleKgFromLbs} kg)
                            </Text>
                          </View>
                        ) : hasMemberWeightWarning ? (
                          <View style={styles.medPill}>
                            <Text style={styles.medPillText} numberOfLines={1}>
                              Check kg/lbs? (unusually high weight)
                            </Text>
                          </View>
                        ) : null}
                        {guest.medicalNotes ? (
                          <View style={styles.medPill}>
                            <Text style={styles.medPillText} numberOfLines={2}>
                              {guest.medicalNotes}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </Pressable>

                    {guest.phone ? (
                      <Pressable
                        onPress={() =>
                          void Linking.openURL(`tel:${guest.phone.replace(/\s+/g, '')}`)
                        }
                        hitSlop={6}
                        style={({ pressed }) => [styles.callBtn, pressed && styles.pressed]}
                      >
                        <Phone color={colors.ice} size={16} />
                      </Pressable>
                    ) : null}

                    <Pressable
                      onPress={() =>
                        setExpandedGuestId(isExpanded ? null : guest.id)
                      }
                      hitSlop={6}
                      style={styles.expandChevron}
                    >
                      {isExpanded ? (
                        <ChevronUp color={colors.accent} size={18} />
                      ) : (
                        <ChevronDown color={colors.textSecondary} size={18} />
                      )}
                    </Pressable>
                  </View>

                  {isExpanded ? (
                    <View style={styles.expandedEdit}>
                      <Field
                        label="Guest Name"
                        value={guest.name}
                        onChangeText={(nextName) =>
                          roster.updateGuest(guest.id, { name: nextName })
                        }
                        placeholder="Guest name"
                      />

                      {isDoubleDeparture ? (
                        <View style={styles.assignGuideRow}>
                          <Text style={styles.fieldLabel}>Group / Guide</Text>
                          <View style={styles.assignGuidePills}>
                            <Pressable
                              onPress={() =>
                                roster.updateGuest(guest.id, { assignedGuide: '' })
                              }
                              style={[
                                styles.assignGuidePill,
                                !guest.assignedGuide && styles.assignGuidePillActive,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.assignGuidePillText,
                                  !guest.assignedGuide && styles.assignGuidePillTextActive,
                                ]}
                              >
                                Any
                              </Text>
                            </Pressable>
                            {coGuides.map((gCode) => {
                              const active = guest.assignedGuide === gCode;
                              return (
                                <Pressable
                                  key={gCode}
                                  onPress={() =>
                                    roster.updateGuest(guest.id, { assignedGuide: gCode })
                                  }
                                  style={[
                                    styles.assignGuidePill,
                                    active && styles.assignGuidePillActive,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.assignGuidePillText,
                                      active && styles.assignGuidePillTextActive,
                                    ]}
                                  >
                                    {gCode}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        </View>
                      ) : null}

                      <View style={styles.expandedPaxRow}>
                        <Text style={styles.fieldLabel}>Party Size (Persons)</Text>
                        <View style={styles.stepperBox}>
                          <Pressable
                            onPress={() =>
                              roster.updateGuest(guest.id, {
                                partySize: Math.max(1, pax - 1),
                              })
                            }
                            style={styles.stepperBtn}
                          >
                            <Minus color={colors.text} size={16} />
                          </Pressable>
                          <Text style={styles.stepperVal}>{pax}</Text>
                          <Pressable
                            onPress={() =>
                              roster.updateGuest(guest.id, {
                                partySize: Math.min(30, pax + 1),
                              })
                            }
                            style={styles.stepperBtn}
                          >
                            <Plus color={colors.text} size={16} />
                          </Pressable>
                        </View>
                      </View>

                      <View style={styles.specRow}>
                        <View style={styles.specCol}>
                          <Field
                            label="Phone"
                            value={guest.phone}
                            onChangeText={(p) => roster.updateGuest(guest.id, { phone: p })}
                            placeholder="+47..."
                          />
                        </View>
                        <View style={styles.specCol}>
                          <Field
                            label="Booking Ref"
                            value={guest.bookingRef}
                            onChangeText={(ref) =>
                              roster.updateGuest(guest.id, { bookingRef: ref })
                            }
                            placeholder="Ref"
                          />
                        </View>
                      </View>

                      {pax === 1 ? (
                        <>
                          <View style={styles.specRow}>
                            <View style={styles.specCol}>
                              <Field
                                label="Shoe"
                                value={guest.bootSize}
                                onChangeText={(boot) =>
                                  roster.updateGuest(guest.id, { bootSize: boot })
                                }
                                placeholder="EU"
                              />
                            </View>
                            <View style={styles.specCol}>
                              <Field
                                label="Height"
                                value={guest.height}
                                onChangeText={(h) =>
                                  roster.updateGuest(guest.id, { height: h })
                                }
                                placeholder="cm"
                              />
                            </View>
                            <View style={styles.specCol}>
                              <Field
                                label="Weight"
                                value={guest.weight}
                                onChangeText={(w) =>
                                  roster.updateGuest(guest.id, { weight: w })
                                }
                                placeholder="kg"
                              />
                            </View>
                          </View>
                          {isSkiTour ? (
                            <View style={styles.specRow}>
                              <View style={styles.specCol}>
                                <Field
                                  label="Skis (cm)"
                                  value={guest.skiLength || ''}
                                  onChangeText={(ski) =>
                                    roster.updateGuest(guest.id, { skiLength: ski })
                                  }
                                  placeholder={skiSizing ? `~${skiSizing.skiCm}` : 'cm'}
                                />
                              </View>
                              <View style={styles.specCol}>
                                <Field
                                  label="Poles (cm)"
                                  value={guest.poleLength || ''}
                                  onChangeText={(pole) =>
                                    roster.updateGuest(guest.id, { poleLength: pole })
                                  }
                                  placeholder={skiSizing ? `~${skiSizing.poleCm}` : 'cm'}
                                />
                              </View>
                            </View>
                          ) : null}
                          {skiSizing ? (
                            <View style={styles.skiSizingBanner}>
                              <Text style={styles.skiSizingBannerText}>
                                Auto recommendation (Madshus Voss): Skis ~{skiSizing.skiCm} cm · Poles ~
                                {skiSizing.poleCm} cm
                              </Text>
                            </View>
                          ) : null}
                          {weightWarning ? (
                            <View style={styles.mismatchBanner}>
                              <Text style={styles.mismatchText}>
                                Check kg/lbs: {weightWarning.weightKg} kg looks high for{' '}
                                {weightWarning.heightCm} cm (BMI {weightWarning.bmi}). If{' '}
                                {weightWarning.weightKg} was lbs, that’s ~
                                {weightWarning.possibleKgFromLbs} kg.
                              </Text>
                            </View>
                          ) : null}
                        </>
                      ) : (
                        <View style={styles.membersSection}>
                          <View style={styles.membersHeaderRow}>
                            <Text style={styles.membersHeaderTitle}>SIZES PER PERSON</Text>
                            <View
                              style={[
                                styles.membersProgressPill,
                                filledMemberCount === pax && styles.membersProgressPillDone,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.membersProgressText,
                                  filledMemberCount === pax && styles.membersProgressTextDone,
                                ]}
                              >
                                {filledMemberCount}/{pax} filled
                              </Text>
                            </View>
                          </View>

                          {members.map((member, mIdx) => {
                            const memberSki = isSkiTour
                              ? calculateClassicSkiSizing(member.height, member.weight)
                              : null;
                            const memberWeightWarning = getSuspiciousWeightWarning(
                              member.height,
                              member.weight
                            );
                            const mSkiDisp =
                              (member.skiLength || '').trim() ||
                              (memberSki ? `~${memberSki.skiCm}` : '');
                            const mPoleDisp =
                              (member.poleLength || '').trim() ||
                              (memberSki ? `~${memberSki.poleCm}` : '');
                            return (
                              <View key={`${guest.id}-m-${mIdx}`} style={styles.memberCard}>
                                <View style={styles.memberTopRow}>
                                  <MemberLabelInput
                                    value={member.label || ''}
                                    onChangeText={(lbl) =>
                                      roster.updateGuestMember(guest.id, mIdx, { label: lbl })
                                    }
                                    placeholder={
                                      mIdx === 0 ? 'Person 1 (Lead)' : `Person ${mIdx + 1}`
                                    }
                                  />
                                  {isSkiTour && (mSkiDisp || mPoleDisp) ? (
                                    <Text style={styles.memberSkiPill}>
                                      Skis {mSkiDisp || '—'} · Poles {mPoleDisp || '—'}
                                    </Text>
                                  ) : null}
                                </View>

                                <View style={styles.specRow}>
                                  <View style={styles.specCol}>
                                    <CompactField
                                      label="Shoe"
                                      value={member.bootSize}
                                      onChangeText={(boot) =>
                                        roster.updateGuestMember(guest.id, mIdx, {
                                          bootSize: boot,
                                        })
                                      }
                                      placeholder="EU"
                                    />
                                  </View>
                                  <View style={styles.specCol}>
                                    <CompactField
                                      label="Height"
                                      value={member.height}
                                      onChangeText={(h) =>
                                        roster.updateGuestMember(guest.id, mIdx, { height: h })
                                      }
                                      placeholder="cm"
                                    />
                                  </View>
                                  <View style={styles.specCol}>
                                    <CompactField
                                      label="Weight"
                                      value={member.weight}
                                      onChangeText={(w) =>
                                        roster.updateGuestMember(guest.id, mIdx, { weight: w })
                                      }
                                      placeholder="kg"
                                    />
                                  </View>
                                </View>

                                {isSkiTour ? (
                                  <View style={styles.specRow}>
                                    <View style={styles.specCol}>
                                      <CompactField
                                        label="Skis (cm)"
                                        value={member.skiLength || ''}
                                        onChangeText={(ski) =>
                                          roster.updateGuestMember(guest.id, mIdx, {
                                            skiLength: ski,
                                          })
                                        }
                                        placeholder={memberSki ? `~${memberSki.skiCm}` : 'cm'}
                                      />
                                    </View>
                                    <View style={styles.specCol}>
                                      <CompactField
                                        label="Poles (cm)"
                                        value={member.poleLength || ''}
                                        onChangeText={(pole) =>
                                          roster.updateGuestMember(guest.id, mIdx, {
                                            poleLength: pole,
                                          })
                                        }
                                        placeholder={memberSki ? `~${memberSki.poleCm}` : 'cm'}
                                      />
                                    </View>
                                  </View>
                                ) : null}
                                {memberWeightWarning ? (
                                  <View style={styles.mismatchBanner}>
                                    <Text style={styles.mismatchText}>
                                      Check kg/lbs: {memberWeightWarning.weightKg} kg looks high for{' '}
                                      {memberWeightWarning.heightCm} cm (BMI {memberWeightWarning.bmi}). If{' '}
                                      {memberWeightWarning.weightKg} was lbs, that’s ~
                                      {memberWeightWarning.possibleKgFromLbs} kg.
                                    </Text>
                                  </View>
                                ) : null}
                              </View>
                            );
                          })}
                        </View>
                      )}
                      <View style={styles.expandedBottomRow}>
                        <View style={styles.medInputWrap}>
                          <Field
                            label="Medical / Dietary"
                            value={guest.medicalNotes}
                            onChangeText={(notes) =>
                              roster.updateGuest(guest.id, { medicalNotes: notes })
                            }
                            placeholder="None"
                          />
                        </View>
                        <Pressable
                          onPress={() => roster.removeGuest(guest.id)}
                          style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}
                        >
                          <Trash2 color={colors.danger} size={18} />
                        </Pressable>
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Import iTicket Manifest Modal (.xlsx File Picker + Paste Fallback) */}
      <Modal
        visible={showImportModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowImportModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Import iTicket Manifest</Text>
              <Pressable
                onPress={() => setShowImportModal(false)}
                style={styles.modalClose}
              >
                <X color={colors.text} size={22} />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={styles.modalBody}
              keyboardShouldPersistTaps="handled"
            >
              {parsedXlsxSheets ? (
                <>
                  <Text style={styles.modalHint}>
                    Found {parsedXlsxSheets.length} tours in manifest.xlsx — tap the tour to import:
                  </Text>
                  {parsedXlsxSheets.map((sheet, idx) => {
                    const matchesTime =
                      Boolean(effectiveTour?.startTimeLabel) &&
                      sheet.startTime === effectiveTour?.startTimeLabel;
                    return (
                      <Pressable
                        key={`${sheet.sheetName}-${idx}`}
                        onPress={() => commitManifestGuests(sheet.guests, sheet.tourName)}
                        style={({ pressed }) => [
                          styles.sheetChoiceCard,
                          matchesTime && styles.sheetChoiceCardMatch,
                          pressed && styles.pressed,
                        ]}
                      >
                        <View style={styles.sheetChoiceTop}>
                          <Text style={styles.sheetChoiceTitle} numberOfLines={1}>
                            {sheet.tourName}
                          </Text>
                          {matchesTime ? (
                            <View style={styles.matchPill}>
                              <Text style={styles.matchPillText}>THIS TOUR</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.sheetChoiceSub}>
                          {sheet.dateIso} · {sheet.startTime} · {sheet.guests.length} booking(s) ·{' '}
                          {sheet.totalPax} pax
                        </Text>
                      </Pressable>
                    );
                  })}
                </>
              ) : (
                <>
                  <Text style={styles.modalHint}>
                    {sharedEnabled
                      ? 'Syncs live with the team roster (auto-deleted after 48h). Keeps Sheet 1.6 as headcount truth.'
                      : 'Saved locally on your phone. Keeps Sheet 1.6 as headcount truth.'}
                  </Text>

                  <Pressable
                    onPress={() => void handlePickManifestFile()}
                    style={({ pressed }) => [
                      touchTarget,
                      styles.pickFileBtn,
                      pressed && styles.pressed,
                    ]}
                  >
                    <FileSpreadsheet color={colors.background} size={18} />
                    <Text style={styles.pickFileBtnText}>Pick manifest.xlsx File</Text>
                  </Pressable>

                  {importNotice ? (
                    <View style={styles.noticeBox}>
                      <Text style={styles.noticeText}>{importNotice}</Text>
                    </View>
                  ) : null}

                  <Text style={styles.modalSubHeading}>OR PASTE FROM iTICKET MANIFEST</Text>
                  <TextInput
                    value={pastedManifest}
                    onChangeText={setPastedManifest}
                    placeholder="Select & copy guest cards from iTicket Manifests, then paste here…"
                    placeholderTextColor={colors.textSecondary}
                    multiline
                    numberOfLines={5}
                    textAlignVertical="top"
                    style={styles.pasteInput}
                  />
                  <Pressable
                    onPress={handleImportPasted}
                    disabled={!pastedManifest.trim()}
                    style={({ pressed }) => [
                      touchTarget,
                      styles.pasteImportBtn,
                      !pastedManifest.trim() && styles.pasteImportBtnDisabled,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.pasteImportText}>Import Pasted Guests</Text>
                  </Pressable>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

        <LefseAllergensModal
          visible={showLefseModal}
          onClose={() => setShowLefseModal(false)}
        />
      </KeyboardAvoidingView>
    </InputFocusContext.Provider>
  );
}

function MemberLabelInput({
  value,
  onChangeText,
  placeholder,
}: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
}) {
  const inputRef = useRef<TextInput>(null);
  const notifyFocus = useContext(InputFocusContext);
  return (
    <TextInput
      ref={inputRef}
      value={value}
      onChangeText={onChangeText}
      onFocus={() => notifyFocus?.(inputRef.current)}
      placeholder={placeholder}
      placeholderTextColor={colors.textSecondary}
      style={styles.memberLabelInput}
      autoCorrect={false}
    />
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
}) {
  const inputRef = useRef<TextInput>(null);
  const notifyFocus = useContext(InputFocusContext);
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChangeText}
        onFocus={() => notifyFocus?.(inputRef.current)}
        placeholder={placeholder}
        placeholderTextColor={colors.textSecondary}
        style={styles.input}
        autoCorrect={false}
      />
    </View>
  );
}

function CompactField({
  label,
  value,
  onChangeText,
  placeholder,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
}) {
  const inputRef = useRef<TextInput>(null);
  const notifyFocus = useContext(InputFocusContext);
  return (
    <View style={styles.field}>
      <Text style={styles.compactFieldLabel}>{label}</Text>
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChangeText}
        onFocus={() => notifyFocus?.(inputRef.current)}
        placeholder={placeholder}
        placeholderTextColor={colors.textSecondary}
        style={styles.compactInput}
        autoCorrect={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  compactContent: {
    padding: 12,
    paddingBottom: 28,
    gap: 8,
  },
  dateBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 4,
    minHeight: 48,
  },
  dateArrow: { width: 42, height: 44, justifyContent: 'center', alignItems: 'center' },
  dateCenter: { flex: 1, alignItems: 'center', paddingVertical: 4 },
  dateLabelText: { color: colors.text, fontSize: 14, fontWeight: '800' },
  activeTourSub: { color: colors.accentSoft, fontSize: 11, fontWeight: '700' },
  scopeToggleRow: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 3,
    gap: 4,
  },
  scopeToggleBtn: {
    flex: 1,
    minHeight: 36,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  scopeToggleBtnActive: {
    backgroundColor: colors.accent,
  },
  scopeToggleBtnActiveCompany: {
    backgroundColor: colors.ice,
  },
  scopeToggleText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '800',
  },
  scopeToggleTextActive: {
    color: colors.background,
  },
  tourTabsScroll: { gap: 6, paddingVertical: 2 },
  tourPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
  },
  tourPillMine: { borderColor: colors.accent },
  tourPillActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  tourPillActiveCompany: { backgroundColor: colors.ice, borderColor: colors.ice },
  tourPillText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  tourPillTextActive: { color: colors.background, fontWeight: '800' },
  actionRow: { flexDirection: 'row', gap: 8 },
  addToggleBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    backgroundColor: colors.accent,
    borderRadius: 12,
    minHeight: 44,
  },
  addToggleTextDark: { color: colors.background, fontSize: 14, fontWeight: '800' },
  addToggleText: { color: colors.text, fontSize: 14, fontWeight: '800' },
  manifestBtn: {
    flexDirection: 'row',
    gap: 5,
    backgroundColor: colors.ice,
    borderRadius: 12,
    minHeight: 44,
    paddingHorizontal: 12,
  },
  manifestBtnText: { color: colors.background, fontSize: 13, fontWeight: '800' },
  iticketBtn: {
    flexDirection: 'row',
    gap: 5,
    backgroundColor: colors.iceDarkBg,
    borderColor: colors.ice,
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 44,
    paddingHorizontal: 11,
  },
  iticketBtnText: { color: colors.ice, fontSize: 13, fontWeight: '800' },
  sheetNotesImportBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.iceDarkBg,
    borderColor: colors.ice,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  sheetNotesImportText: { color: colors.ice, fontSize: 12, fontWeight: '800' },
  autoFillBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: colors.successDarkBg,
    borderColor: colors.success,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 7,
    paddingHorizontal: 10,
  },
  autoFillBannerText: { color: colors.success, fontSize: 12, fontWeight: '800', flex: 1 },
  addFormCard: { padding: 12, gap: 8 },
  nameAndPaxRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-end' },
  nameCol: { flex: 1 },
  paxCol: { gap: 3 },
  stepperBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#09090B',
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    height: 42,
    paddingHorizontal: 4,
    gap: 6,
  },
  stepperBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepperVal: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
    minWidth: 22,
    textAlign: 'center',
  },
  saveGuestBtn: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    minHeight: 48,
    marginTop: 4,
  },
  saveGuestText: { color: colors.background, fontSize: 15, fontWeight: '800' },
  rosterHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 2,
    marginTop: 2,
  },
  rosterCountRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rosterTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  checkedCountPill: {
    backgroundColor: colors.successDarkBg,
    borderColor: colors.success,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  checkedCountText: { color: colors.success, fontSize: 11, fontWeight: '800' },
  resetBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 4 },
  resetText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  mismatchBanner: {
    backgroundColor: colors.warningDarkBg,
    borderColor: colors.warning,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  mismatchText: { color: colors.warning, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  guestList: { gap: 6 },
  guestRowCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  guestRowCardChecked: {
    borderColor: colors.success,
    backgroundColor: '#0E1C14',
  },
  guestCompactRow: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 8,
  },
  checkBtn: { padding: 2 },
  guestTapArea: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  guestMainCol: { flex: 1 },
  guestNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  guestName: { color: colors.text, fontSize: 15, fontWeight: '800', flexShrink: 1 },
  guestNameChecked: { color: colors.success },
  paxBadge: {
    backgroundColor: colors.accentDarkBg,
    borderColor: colors.accent,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  paxBadgeText: { color: colors.accentSoft, fontSize: 11, fontWeight: '800' },
  guestSpecs: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  skiSizingText: { color: colors.ice, fontSize: 12, fontWeight: '800', marginTop: 2 },
  skiSizingBanner: {
    backgroundColor: colors.iceDarkBg,
    borderColor: colors.ice,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  skiSizingBannerText: { color: colors.ice, fontSize: 12, fontWeight: '800' },
  callBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: colors.iceDarkBg,
    borderColor: colors.ice,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  expandChevron: { padding: 2 },
  medPill: {
    alignSelf: 'flex-start',
    marginTop: 4,
    backgroundColor: '#451A03',
    borderColor: colors.warning,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  medPillText: { color: '#FDE68A', fontSize: 11, fontWeight: '800' },
  expandedEdit: {
    borderTopColor: colors.border,
    borderTopWidth: 1,
    padding: 10,
    gap: 8,
    backgroundColor: '#09090B',
  },
  expandedPaxRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  expandedBottomRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  medInputWrap: { flex: 1 },
  deleteBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  field: { gap: 3 },
  fieldLabel: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  input: {
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 15,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  specRow: { flexDirection: 'row', gap: 6 },
  specCol: { flex: 1 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  modalTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  modalClose: { width: 34, height: 34, justifyContent: 'center', alignItems: 'center' },
  modalBody: { padding: 14, gap: 10, paddingBottom: 28 },
  modalHint: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  pickFileBtn: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.ice,
    borderRadius: 12,
    minHeight: 48,
  },
  pickFileBtnText: { color: colors.background, fontSize: 15, fontWeight: '800' },
  noticeBox: {
    backgroundColor: colors.warningDarkBg,
    borderColor: colors.warning,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  noticeText: { color: colors.warning, fontSize: 12, lineHeight: 17, fontWeight: '600' },
  modalSubHeading: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginTop: 4,
  },
  pasteInput: {
    minHeight: 105,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#09090B',
    color: colors.text,
    fontSize: 13,
    padding: 10,
  },
  pasteImportBtn: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    minHeight: 46,
  },
  pasteImportBtnDisabled: { opacity: 0.45 },
  pasteImportText: { color: colors.background, fontSize: 15, fontWeight: '800' },
  sheetChoiceCard: {
    backgroundColor: '#09090B',
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  sheetChoiceCardMatch: {
    borderColor: colors.accent,
    backgroundColor: colors.accentDarkBg,
  },
  sheetChoiceTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sheetChoiceTitle: { color: colors.text, fontSize: 15, fontWeight: '800', flex: 1 },
  sheetChoiceSub: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  matchPill: {
    backgroundColor: colors.accent,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  matchPillText: { color: colors.background, fontSize: 10, fontWeight: '900' },
  sharedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: colors.accentDarkBg,
    borderColor: colors.accent,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  sharedBarHelping: {
    backgroundColor: colors.iceDarkBg,
    borderColor: colors.ice,
  },
  sharedBarLeft: { flex: 1, gap: 2 },
  sharedTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sharedBarTitle: { color: colors.accentSoft, fontSize: 13, fontWeight: '800', flexShrink: 1 },
  sharedBarTitleHelping: { color: colors.ice },
  sharedBarSub: { color: colors.textSecondary, fontSize: 11, fontWeight: '600' },
  sharedBarActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sharedSyncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.accent,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 34,
  },
  sharedSyncBtnHelping: {
    backgroundColor: colors.ice,
  },
  sharedSyncBtnText: { color: colors.background, fontSize: 12, fontWeight: '800' },
  sharedTogglePill: {
    backgroundColor: '#064E3B',
    borderColor: colors.success,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
    minHeight: 34,
    justifyContent: 'center',
  },
  sharedTogglePillOff: {
    backgroundColor: '#18181B',
    borderColor: colors.border,
  },
  sharedToggleText: { color: colors.text, fontSize: 11, fontWeight: '800' },
  rosterHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  lefsePillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.warningDarkBg,
    borderColor: colors.warning,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  lefsePillText: { color: colors.warning, fontSize: 11, fontWeight: '800' },
  guideFilterRow: { gap: 6, paddingVertical: 2 },
  guideFilterPill: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  guideFilterPillActive: {
    backgroundColor: colors.accentDarkBg,
    borderColor: colors.accent,
  },
  guideFilterText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  guideFilterTextActive: { color: colors.accentSoft, fontWeight: '800' },
  guideTagBadge: {
    backgroundColor: colors.accentDarkBg,
    borderColor: colors.accent,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  guideTagText: { color: colors.accentSoft, fontSize: 10, fontWeight: '900' },
  assignGuideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  assignGuidePills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  assignGuidePill: {
    backgroundColor: '#09090B',
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 34,
    justifyContent: 'center',
  },
  assignGuidePillActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  assignGuidePillText: { color: colors.text, fontSize: 12, fontWeight: '800' },
  assignGuidePillTextActive: { color: colors.background },
  membersSection: { gap: 6, marginTop: 2 },
  membersHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  membersHeaderTitle: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  membersProgressPill: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  membersProgressPillDone: {
    backgroundColor: colors.successDarkBg,
    borderColor: colors.success,
  },
  membersProgressText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
  },
  membersProgressTextDone: {
    color: colors.success,
  },
  memberCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    padding: 8,
    gap: 6,
  },
  memberTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  memberLabelInput: {
    flex: 1,
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
    paddingVertical: 0,
    paddingHorizontal: 0,
  },
  memberSkiPill: {
    color: colors.ice,
    fontSize: 11,
    fontWeight: '800',
    backgroundColor: colors.iceDarkBg,
    borderColor: colors.ice,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  compactFieldLabel: {
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: '700',
  },
  compactInput: {
    minHeight: 36,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#09090B',
    color: colors.text,
    fontSize: 14,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  pressed: { opacity: 0.75 },
});