import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  ExternalLink,
  HelpCircle,
  Info,
  MapPin,
  Navigation,
  Phone,
  RotateCcw,
  Ship,
  Utensils,
  Wind,
} from 'lucide-react-native';

import { LefseAllergensModal } from './LefseAllergensModal';
import {
  BREIVIKEIDET_FERRY_POINT,
  buildGoogleMapsLegUrl,
  buildStopNavigationUrl,
  LYNGEN_FERRY,
  LYNGEN_QUICK_FAQ,
  LYNGEN_ROUTE_LEGS,
  LYNGEN_STOPS,
  VOLLAN_LUNCH,
  type LyngenStop,
  type LyngenStopTag,
  type VollanMealId,
} from '../data/lyngenTour';
import { useDualForecast } from '../hooks/useDualForecast';
import { loadJson, saveJson } from '../services/persistence';
import { summarizeForecastWindow } from '../services/weatherService';
import { colors, touchTarget } from '../theme';
import { windCardinal } from '../utils/environmental';

interface PersistedLyngenState {
  doneStops: Record<string, boolean>;
  meals: Record<VollanMealId, number>;
}

const DEFAULT_STATE: PersistedLyngenState = {
  doneStops: {},
  meals: { fish: 0, chicken: 0, vegan: 0 },
};

interface Props {
  tourKey: string;
  dateKey: string;
  guestCount: number;
  dietaryNotes: string[];
}

function tagBadgeStyle(tag: LyngenStopTag): { bg: string; fg: string; label: string } {
  switch (tag) {
    case 'ferry':
      return { bg: '#0C4A6E', fg: colors.ice, label: 'FERRY' };
    case 'toilets':
      return { bg: '#064E3B', fg: colors.success, label: 'TOILETS' };
    case 'lunch':
      return { bg: '#451A03', fg: colors.warning, label: 'LUNCH' };
    case 'snack':
      return { bg: '#431407', fg: colors.accentSoft, label: 'LEFSE' };
    case 'town':
      return { bg: '#1E293B', fg: '#CBD5E1', label: 'TOWN' };
    case 'photo':
      return { bg: '#27272A', fg: colors.textSecondary, label: 'PHOTO' };
    case 'start':
      return { bg: '#1E293B', fg: colors.accentSoft, label: 'START' };
    case 'finish':
      return { bg: '#064E3B', fg: colors.success, label: 'FINISH' };
  }
}

async function openExternalUrl(url: string, fallbackTitle: string): Promise<void> {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    await Linking.openURL(url);
  } catch {
    Alert.alert(fallbackTitle, 'Could not open this link on your device.');
  }
}

export function LyngenTourCompanion({
  tourKey,
  dateKey,
  guestCount,
  dietaryNotes,
}: Props) {
  const storageKey = `lyngen:state_v1:${tourKey}`;
  const [state, setState] = useState<PersistedLyngenState>(DEFAULT_STATE);
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);
  const [expandedStopId, setExpandedStopId] = useState<string | null>('breivikeidet-ferry');
  const [showFaq, setShowFaq] = useState(false);
  const [showLefseModal, setShowLefseModal] = useState(false);

  // Live wind forecast at Breivikeidet Ferry Terminal around 09:00-11:00
  const ferryForecast = useDualForecast(BREIVIKEIDET_FERRY_POINT, null);
  const ferryWindow = useMemo(
    () => summarizeForecastWindow(ferryForecast.bottom?.hourly, dateKey, 9 * 60, 11 * 60),
    [ferryForecast.bottom?.hourly, dateKey]
  );

  useEffect(() => {
    let active = true;
    setState(DEFAULT_STATE);
    setHydratedKey(null);
    void loadJson<PersistedLyngenState>(storageKey).then((saved) => {
      if (!active) return;
      if (saved && typeof saved === 'object') {
        setState({
          doneStops: saved.doneStops && typeof saved.doneStops === 'object' ? saved.doneStops : {},
          meals: {
            fish: Number(saved.meals?.fish) || 0,
            chicken: Number(saved.meals?.chicken) || 0,
            vegan: Number(saved.meals?.vegan) || 0,
          },
        });
      }
      setHydratedKey(storageKey);
    });
    return () => {
      active = false;
    };
  }, [storageKey]);

  const commitState = (updater: (prev: PersistedLyngenState) => PersistedLyngenState) => {
    setState((prev) => {
      const next = updater(prev);
      if (hydratedKey === storageKey) {
        void saveJson(storageKey, next);
      }
      return next;
    });
  };

  const toggleStopDone = (stopId: string) => {
    commitState((prev) => {
      const nextDone = { ...prev.doneStops };
      if (nextDone[stopId]) {
        delete nextDone[stopId];
      } else {
        nextDone[stopId] = true;
      }
      return { ...prev, doneStops: nextDone };
    });
  };

  const adjustMeal = (mealId: VollanMealId, delta: number) => {
    commitState((prev) => ({
      ...prev,
      meals: {
        ...prev.meals,
        [mealId]: Math.max(0, Math.min(30, (prev.meals[mealId] ?? 0) + delta)),
      },
    }));
  };

  const resetStops = () => {
    commitState((prev) => ({ ...prev, doneStops: {} }));
  };

  const navigableStops = useMemo(
    () => LYNGEN_STOPS.filter((s) => !s.tags.includes('start')),
    []
  );

  const nextStop: LyngenStop | null = useMemo(
    () => navigableStops.find((s) => !state.doneStops[s.id]) ?? null,
    [navigableStops, state.doneStops]
  );

  const completedCount = useMemo(
    () => navigableStops.filter((s) => Boolean(state.doneStops[s.id])).length,
    [navigableStops, state.doneStops]
  );

  const totalMeals = state.meals.fish + state.meals.chicken + state.meals.vegan;

  const ferryGust = ferryWindow.hasData ? ferryWindow.peakGustMs : null;
  const ferryWindWarning = ferryGust !== null && ferryGust >= LYNGEN_FERRY.gustWarningMs;
  const ferryWindDir = ferryWindow.dirDeg !== null ? windCardinal(ferryWindow.dirDeg) : '';

  const dialVollan = async () => {
    try {
      await Linking.openURL(`tel:${VOLLAN_LUNCH.phone}`);
    } catch {
      Alert.alert('Vollan Gjestestue', `Call reception manually: ${VOLLAN_LUNCH.phoneDisplay}`);
    }
  };

  return (
    <View style={styles.wrap}>
      {/* 1. Ferry & Vollan Lunch Action Card */}
      <View style={styles.card}>
        <View style={styles.sectionHeaderRow}>
          <Ship color={colors.ice} size={18} />
          <Text style={styles.cardHeading}>FERRY & LUNCH LOGISTICS</Text>
        </View>

        {/* Breivikeidet Ferry Box */}
        <View style={[styles.subBox, ferryWindWarning && styles.subBoxWarn]}>
          <View style={styles.ferryTopRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.subTitle}>
                {LYNGEN_FERRY.from} → {LYNGEN_FERRY.to} ({LYNGEN_FERRY.routeCode})
              </Text>
              <Text style={styles.subMeta}>
                Target ferry: <Text style={styles.boldText}>{LYNGEN_FERRY.targetDeparture}</Text>{' '}
                (arrive 09:30 · {LYNGEN_FERRY.crossingMinutes}m crossing · backup{' '}
                {LYNGEN_FERRY.backupDeparture})
              </Text>
            </View>
          </View>

          <View style={styles.ferryWindRow}>
            {ferryWindWarning ? (
              <AlertTriangle color={colors.warning} size={15} />
            ) : (
              <Wind color={colors.ice} size={15} />
            )}
            <Text
              style={[
                styles.ferryWindText,
                ferryWindWarning && { color: colors.warning, fontWeight: '800' },
              ]}
            >
              {ferryWindow.hasData
                ? `Breivikeidet 09–11: ${ferryWindow.peakWindMs.toFixed(1)} m/s (gust ${Math.round(ferryWindow.peakGustMs)} m/s) ${ferryWindDir}${ferryWindWarning ? ' · Check ferry!' : ''}`
                : 'Breivikeidet wind forecast unavailable for this date'}
            </Text>
          </View>

          <View style={styles.btnRow}>
            <Pressable
              onPress={() => void openExternalUrl(LYNGEN_FERRY.timetableUrl, 'Ferry Timetable')}
              style={({ pressed }) => [styles.smallActionBtn, pressed && styles.pressed]}
            >
              <Ship color={colors.ice} size={14} />
              <Text style={styles.smallActionText}>191 Timetable</Text>
              <ExternalLink color={colors.textSecondary} size={12} />
            </Pressable>
            <Pressable
              onPress={() => void openExternalUrl(LYNGEN_FERRY.vegvesenTrafficUrl, 'Vegvesen')}
              style={({ pressed }) => [styles.smallActionBtn, pressed && styles.pressed]}
            >
              <AlertTriangle color={colors.warning} size={14} />
              <Text style={styles.smallActionText}>Vegvesen Roads</Text>
              <ExternalLink color={colors.textSecondary} size={12} />
            </Pressable>
          </View>
        </View>

        {/* Vollan Gjestestue Lunch Helper */}
        <View style={styles.subBox}>
          <View style={styles.vollanHeaderRow}>
            <Utensils color={colors.accentSoft} size={16} />
            <View style={{ flex: 1 }}>
              <Text style={styles.subTitle}>
                Lunch · {VOLLAN_LUNCH.name} (13:30–14:30)
              </Text>
              <Text style={styles.subMeta}>{VOLLAN_LUNCH.callHours}</Text>
            </View>
          </View>

          <Text style={styles.invoiceNote}>{VOLLAN_LUNCH.paymentNote}</Text>

          {/* Meal Tally */}
          <View style={styles.mealList}>
            {VOLLAN_LUNCH.meals.map((meal) => {
              const count = state.meals[meal.id];
              return (
                <View key={meal.id} style={styles.mealRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.mealLabel}>{meal.label}</Text>
                    <Text style={styles.mealSub}>{meal.note}</Text>
                  </View>
                  <View style={styles.stepperRow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Decrease ${meal.label}`}
                      onPress={() => adjustMeal(meal.id, -1)}
                      style={({ pressed }) => [styles.stepBtn, pressed && styles.pressed]}
                    >
                      <Text style={styles.stepBtnText}>−</Text>
                    </Pressable>
                    <Text style={styles.stepCount}>{count}</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Increase ${meal.label}`}
                      onPress={() => adjustMeal(meal.id, 1)}
                      style={({ pressed }) => [styles.stepBtn, pressed && styles.pressed]}
                    >
                      <Text style={styles.stepBtnText}>+</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>

          <Text style={styles.mealSummaryLine}>
            Tallied: {totalMeals} meal{totalMeals === 1 ? '' : 's'}
            {guestCount > 0 ? ` (Sheet: ${guestCount} guests)` : ''} · Bread, coffee & water included
          </Text>

          {dietaryNotes.length > 0 ? (
            <View style={styles.allergyBox}>
              <AlertTriangle color={colors.warning} size={14} />
              <Text style={styles.allergyText}>
                Roster dietary notes: {dietaryNotes.join(' · ')}
              </Text>
            </View>
          ) : null}

          <Pressable
            accessibilityRole="button"
            onPress={() => setShowLefseModal(true)}
            style={({ pressed }) => [styles.lefseShortcutBtn, pressed && styles.pressed]}
          >
            <Info color={colors.warning} size={15} />
            <Text style={styles.lefseShortcutText}>
              Lefse Ingredients & Allergens (Gluten · Cow&apos;s Milk · Soy)
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => void dialVollan()}
            style={({ pressed }) => [touchTarget, styles.callVollanBtn, pressed && styles.pressed]}
          >
            <Phone color={colors.background} size={18} />
            <Text style={styles.callVollanText}>
              Call Vollan ({VOLLAN_LUNCH.phoneDisplay})
            </Text>
          </Pressable>
        </View>
      </View>

      {/* 2. Car Navigation & Stop-by-Stop Guiding Timeline */}
      <View style={styles.card}>
        <View style={styles.sectionHeaderRow}>
          <Navigation color={colors.accent} size={18} />
          <Text style={[styles.cardHeading, { flex: 1 }]}>
            LOOP NAVIGATION & STOPS ({completedCount}/{navigableStops.length})
          </Text>
          {completedCount > 0 ? (
            <Pressable
              onPress={resetStops}
              style={({ pressed }) => [styles.resetSmallBtn, pressed && styles.pressed]}
            >
              <RotateCcw color={colors.textSecondary} size={13} />
              <Text style={styles.resetSmallText}>Reset</Text>
            </Pressable>
          ) : null}
        </View>

        {/* Next Stop Spotlight */}
        {nextStop ? (
          <View style={styles.nextStopCard}>
            <Text style={styles.nextStopBadge}>
              NEXT STOP · TARGET {nextStop.targetTime}
            </Text>
            <Text style={styles.nextStopTitle}>
              {nextStop.order}. {nextStop.title}
            </Text>
            <Text style={styles.nextStopSub}>{nextStop.subtitle}</Text>
            <View style={styles.btnRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  void openExternalUrl(
                    buildStopNavigationUrl(nextStop.lat, nextStop.lon, nextStop.title),
                    'Navigation'
                  )
                }
                style={({ pressed }) => [
                  touchTarget,
                  styles.navPrimaryBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Compass color={colors.background} size={18} />
                <Text style={styles.navPrimaryText}>Navigate</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => toggleStopDone(nextStop.id)}
                style={({ pressed }) => [
                  touchTarget,
                  styles.markDoneBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Check color={colors.success} size={18} />
                <Text style={styles.markDoneText}>Done</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={styles.allDoneBanner}>
            <Check color={colors.success} size={18} />
            <Text style={styles.allDoneText}>
              All {navigableStops.length} Lyngen stops completed! Safe drive back to Tromsø Outdoor.
            </Text>
          </View>
        )}

        {/* Multi-Stop Google Maps Legs */}
        <Text style={styles.subSectionLabel}>GOOGLE MAPS MULTI-STOP LEGS</Text>
        <View style={styles.legsGrid}>
          {LYNGEN_ROUTE_LEGS.map((leg) => (
            <Pressable
              key={leg.id}
              accessibilityRole="button"
              onPress={() => void openExternalUrl(buildGoogleMapsLegUrl(leg), leg.label)}
              style={({ pressed }) => [styles.legChip, pressed && styles.pressed]}
            >
              <MapPin color={colors.accentSoft} size={13} />
              <Text style={styles.legChipText} numberOfLines={1}>
                {leg.shortLabel}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Full Ordered Stops List with Talking Points */}
        <Text style={styles.subSectionLabel}>STOP-BY-STOP SCRIPT (TAP TO EXPAND)</Text>
        <View style={styles.stopsList}>
          {LYNGEN_STOPS.map((stop) => {
            const isStart = stop.tags.includes('start');
            const done = Boolean(state.doneStops[stop.id]);
            const isNext = nextStop?.id === stop.id;
            const expanded = expandedStopId === stop.id;

            return (
              <View
                key={stop.id}
                style={[
                  styles.stopCard,
                  isNext && styles.stopCardNext,
                  done && styles.stopCardDone,
                ]}
              >
                <View style={styles.stopHeaderRow}>
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: done }}
                    onPress={() => toggleStopDone(stop.id)}
                    style={[styles.checkCircle, done && styles.checkCircleDone]}
                  >
                    {done ? (
                      <Check color={colors.background} size={14} />
                    ) : (
                      <Text style={styles.orderNum}>{stop.order}</Text>
                    )}
                  </Pressable>

                  <Pressable
                    onPress={() => setExpandedStopId(expanded ? null : stop.id)}
                    style={styles.stopMainTap}
                  >
                    <View style={styles.stopTitleLine}>
                      <Text style={styles.stopTime}>{stop.targetTime}</Text>
                      <Text
                        style={[styles.stopTitle, done && styles.stopTitleDone]}
                        numberOfLines={2}
                      >
                        {stop.title}
                      </Text>
                    </View>
                    <View style={styles.tagsRow}>
                      {stop.tags.map((t) => {
                        const st = tagBadgeStyle(t);
                        return (
                          <View key={t} style={[styles.tagPill, { backgroundColor: st.bg }]}>
                            <Text style={[styles.tagText, { color: st.fg }]}>{st.label}</Text>
                          </View>
                        );
                      })}
                    </View>
                  </Pressable>

                  {!isStart ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Navigate to ${stop.title}`}
                      onPress={() =>
                        void openExternalUrl(
                          buildStopNavigationUrl(stop.lat, stop.lon, stop.title),
                          stop.title
                        )
                      }
                      style={({ pressed }) => [styles.goBtn, pressed && styles.pressed]}
                    >
                      <Navigation color={colors.accentSoft} size={15} />
                      <Text style={styles.goBtnText}>Go</Text>
                    </Pressable>
                  ) : null}
                </View>

                {expanded ? (
                  <View style={styles.stopExpandedBody}>
                    <Text style={styles.coordCaption}>
                      {stop.lat.toFixed(6)}° N, {stop.lon.toFixed(6)}° E
                    </Text>
                    <Text style={styles.logisticsText}>{stop.logistics}</Text>
                    <View style={styles.pointsWrap}>
                      <Text style={styles.pointsHeading}>TALKING POINTS</Text>
                      {stop.talkingPoints.map((pt, idx) => (
                        <Text key={idx} style={styles.pointText}>
                          • {pt}
                        </Text>
                      ))}
                    </View>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      </View>

      {/* 3. Drone Rule + Quick-Fire Guest FAQ */}
      <View style={styles.card}>
        <View style={styles.droneBanner}>
          <AlertTriangle color={colors.warning} size={16} />
          <Text style={styles.droneText}>
            No drones inside Lyngsalpan Landscape Protection Area (961 km²).
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          onPress={() => setShowFaq((v) => !v)}
          style={({ pressed }) => [styles.faqToggleRow, pressed && styles.pressed]}
        >
          <HelpCircle color={colors.ice} size={18} />
          <Text style={styles.faqToggleTitle}>
            Lyngen Quick-Fire Guest FAQ ({LYNGEN_QUICK_FAQ.length})
          </Text>
          {showFaq ? (
            <ChevronUp color={colors.accent} size={20} />
          ) : (
            <ChevronDown color={colors.textSecondary} size={20} />
          )}
        </Pressable>

        {showFaq ? (
          <View style={styles.faqList}>
            {LYNGEN_QUICK_FAQ.map((item, idx) => (
              <View key={idx} style={styles.faqItem}>
                <Text style={styles.faqQ}>{item.question}</Text>
                <Text style={styles.faqA}>{item.answer}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      <LefseAllergensModal
        visible={showLefseModal}
        onClose={() => setShowLefseModal(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 12,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardHeading: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  subBox: {
    backgroundColor: '#09090B',
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  subBoxWarn: {
    borderColor: colors.warning,
    backgroundColor: '#1C1406',
  },
  ferryTopRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  subTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  subMeta: { color: colors.textSecondary, fontSize: 12, lineHeight: 17, marginTop: 2 },
  boldText: { color: colors.text, fontWeight: '800' },
  ferryWindRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ferryWindText: { color: colors.ice, fontSize: 12, fontWeight: '700', flex: 1 },
  btnRow: { flexDirection: 'row', gap: 8 },
  smallActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 10,
  },
  smallActionText: { color: colors.text, fontSize: 12, fontWeight: '800' },
  vollanHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  invoiceNote: {
    color: colors.success,
    fontSize: 12,
    fontWeight: '700',
  },
  mealList: { gap: 8, marginTop: 2 },
  mealRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
    borderTopWidth: 1,
    borderTopColor: '#18181B',
  },
  mealLabel: { color: colors.text, fontSize: 14, fontWeight: '800' },
  mealSub: { color: colors.textSecondary, fontSize: 11 },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: { color: colors.text, fontSize: 18, fontWeight: '800', lineHeight: 20 },
  stepCount: {
    color: colors.accentSoft,
    fontSize: 16,
    fontWeight: '900',
    minWidth: 22,
    textAlign: 'center',
  },
  mealSummaryLine: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  allergyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#2B1B05',
    borderColor: colors.warning,
    borderWidth: 1,
    borderRadius: 9,
    padding: 8,
  },
  allergyText: { color: colors.warning, fontSize: 12, fontWeight: '700', flex: 1 },
  lefseShortcutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: colors.warningDarkBg,
    borderColor: colors.warning,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  lefseShortcutText: { color: '#FDE68A', fontSize: 12, fontWeight: '800', flex: 1 },
  callVollanBtn: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingHorizontal: 14,
  },
  callVollanText: { color: colors.background, fontSize: 15, fontWeight: '900' },
  resetSmallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#09090B',
    borderColor: colors.border,
    borderWidth: 1,
  },
  resetSmallText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  nextStopCard: {
    backgroundColor: colors.accentDarkBg,
    borderColor: colors.accent,
    borderWidth: 1.5,
    borderRadius: 14,
    padding: 12,
    gap: 6,
  },
  nextStopBadge: {
    color: colors.accentSoft,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  nextStopTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
  nextStopSub: { color: colors.textSecondary, fontSize: 12, marginBottom: 4 },
  navPrimaryBtn: {
    flex: 1.4,
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingHorizontal: 14,
  },
  navPrimaryText: { color: colors.background, fontSize: 15, fontWeight: '900' },
  markDoneBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    backgroundColor: '#022C22',
    borderColor: colors.success,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  markDoneText: { color: colors.success, fontSize: 14, fontWeight: '800' },
  allDoneBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#022C22',
    borderColor: colors.success,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  allDoneText: { color: colors.success, fontSize: 13, fontWeight: '800', flex: 1 },
  subSectionLabel: {
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginTop: 2,
  },
  legsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  legChip: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#09090B',
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 10,
  },
  legChipText: { color: colors.text, fontSize: 12, fontWeight: '800', flex: 1 },
  stopsList: { gap: 8 },
  stopCard: {
    backgroundColor: '#09090B',
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  stopCardNext: {
    borderColor: colors.accent,
  },
  stopCardDone: {
    opacity: 0.62,
    borderColor: '#065F46',
  },
  stopHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCircleDone: {
    backgroundColor: colors.success,
    borderColor: colors.success,
  },
  orderNum: { color: colors.textSecondary, fontSize: 12, fontWeight: '800' },
  stopMainTap: { flex: 1, gap: 4 },
  stopTitleLine: { flexDirection: 'row', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' },
  stopTime: { color: colors.accentSoft, fontSize: 12, fontWeight: '900' },
  stopTitle: { color: colors.text, fontSize: 14, fontWeight: '800', flexShrink: 1 },
  stopTitleDone: { textDecorationLine: 'line-through', color: colors.textSecondary },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  tagPill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 },
  tagText: { fontSize: 9, fontWeight: '900', letterSpacing: 0.4 },
  goBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.accentDarkBg,
    borderColor: colors.accent,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  goBtnText: { color: colors.accentSoft, fontSize: 12, fontWeight: '900' },
  stopExpandedBody: {
    borderTopWidth: 1,
    borderTopColor: '#18181B',
    paddingTop: 8,
    gap: 6,
  },
  coordCaption: { color: colors.ice, fontSize: 11, fontWeight: '700' },
  logisticsText: { color: colors.text, fontSize: 12.5, lineHeight: 18, fontWeight: '600' },
  pointsWrap: { gap: 4, marginTop: 2 },
  pointsHeading: { color: colors.accentSoft, fontSize: 10, fontWeight: '900', letterSpacing: 0.5 },
  pointText: { color: colors.textSecondary, fontSize: 12.5, lineHeight: 18 },
  droneBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#2B1B05',
    borderColor: colors.warning,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  droneText: { color: colors.warning, fontSize: 12, fontWeight: '800', flex: 1 },
  faqToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  faqToggleTitle: { color: colors.text, fontSize: 14, fontWeight: '800', flex: 1 },
  faqList: { gap: 10, marginTop: 2 },
  faqItem: {
    backgroundColor: '#09090B',
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  faqQ: { color: colors.accentSoft, fontSize: 13, fontWeight: '800' },
  faqA: { color: colors.textSecondary, fontSize: 12.5, lineHeight: 18 },
  pressed: { opacity: 0.78 },
});
