import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import {
  AlertTriangle,
  Bell,
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RefreshCw,
} from 'lucide-react-native';

import { useActiveTour } from '../context/ActiveTourContext';
import {
  ALL_ROAD_CORRIDOR_IDS,
  corridorIdForRouteId,
  corridorIdsForAssignments,
  getRoadCorridorById,
  ROAD_CORRIDORS,
  type RoadCorridor,
  type RoadCorridorId,
} from '../data/roadRoutes';
import { registerDeviceForPushDispatch } from '../services/notificationService';
import {
  DEFAULT_ROAD_ALERT_PREFERENCES,
  fetchVegvesenRoadStatus,
  loadCachedRoadStatus,
  loadRoadAlertPreferences,
  roadLevelPalette,
  saveRoadAlertPreferences,
  subscribeRoadAlertPreferences,
  type CorridorRoadStatus,
  type RoadAlertItem,
  type RoadAlertPreferences,
  type RoadStatusSnapshot,
} from '../services/roadStatusService';
import { colors, sharedStyles, touchTarget } from '../theme';
import { formatClock } from '../utils/format';

async function openVegvesenUrl(url: string): Promise<void> {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    await Linking.openURL(url);
  } catch {
    Alert.alert('Vegvesen Map', 'Could not open Statens vegvesen map link.');
  }
}

function useRoadStatusState() {
  const { profile, assignments, selectedDate } = useActiveTour();
  const [snapshot, setSnapshot] = useState<RoadStatusSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [prefs, setPrefs] = useState<RoadAlertPreferences>(DEFAULT_ROAD_ALERT_PREFERENCES);

  const assignedCorridors = useMemo(
    () => corridorIdsForAssignments(assignments),
    [assignments]
  );

  const isViewingToday = useMemo(() => {
    const fmt = (d: Date) =>
      d.toLocaleDateString('en-CA', { timeZone: 'Europe/Oslo' });
    return fmt(selectedDate) === fmt(new Date());
  }, [selectedDate]);

  useEffect(() => {
    let active = true;
    void loadRoadAlertPreferences().then((loaded) => {
      if (active) setPrefs(loaded);
    });
    const unsub = subscribeRoadAlertPreferences((next) => {
      if (active) setPrefs(next);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const reload = useCallback(async (isManual = false) => {
    if (isManual) {
      setRefreshing(true);
    }
    try {
      const fresh = await fetchVegvesenRoadStatus();
      if (fresh) {
        setSnapshot(fresh);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void loadCachedRoadStatus().then((cached) => {
      if (active && cached) {
        setSnapshot((prev) => prev ?? cached);
        setLoading(false);
      }
    });
    void reload(false);
    return () => {
      active = false;
    };
  }, [reload]);

  const updatePrefs = useCallback(
    async (next: RoadAlertPreferences) => {
      setPrefs(next);
      const saved = await saveRoadAlertPreferences(next, profile);
      const wantsAnyAlerts = saved.autoAssignedTour || saved.manualCorridors.length > 0;
      if (wantsAnyAlerts && Platform.OS !== 'web' && profile.initials.trim()) {
        void registerDeviceForPushDispatch(profile, true, true);
      }
    },
    [profile]
  );

  const allManualOn = prefs.manualCorridors.length === ALL_ROAD_CORRIDOR_IDS.length;
  const autoOnlyOn = prefs.autoAssignedTour && !allManualOn;

  const toggleAutoAssigned = useCallback(() => {
    void updatePrefs(
      autoOnlyOn
        ? {
            autoAssignedTour: false,
            manualCorridors: [],
            includeOpenRoadIncidents: prefs.includeOpenRoadIncidents,
          }
        : {
            autoAssignedTour: true,
            manualCorridors: [],
            includeOpenRoadIncidents: prefs.includeOpenRoadIncidents,
          }
    );
  }, [autoOnlyOn, prefs.includeOpenRoadIncidents, updatePrefs]);

  const toggleAllManual = useCallback(() => {
    void updatePrefs(
      allManualOn
        ? {
            autoAssignedTour: false,
            manualCorridors: [],
            includeOpenRoadIncidents: prefs.includeOpenRoadIncidents,
          }
        : {
            autoAssignedTour: false,
            manualCorridors: [...ALL_ROAD_CORRIDOR_IDS],
            includeOpenRoadIncidents: prefs.includeOpenRoadIncidents,
          }
    );
  }, [allManualOn, prefs.includeOpenRoadIncidents, updatePrefs]);

  const toggleIncludeOpenRoadIncidents = useCallback(() => {
    void updatePrefs({
      ...prefs,
      includeOpenRoadIncidents: !prefs.includeOpenRoadIncidents,
    });
  }, [prefs, updatePrefs]);

  return {
    snapshot,
    loading,
    refreshing,
    prefs,
    autoOnlyOn,
    allManualOn,
    todayCorridors: assignedCorridors,
    isViewingToday,
    reload,
    toggleAutoAssigned,
    toggleAllManual,
    toggleIncludeOpenRoadIncidents,
  };
}

function RoadAlertNoticeRow({ item }: { item: RoadAlertItem }) {
  const palette = roadLevelPalette(item.level);
  const showOpenRoadChip = item.isActiveNow && item.isRoadOpen && item.category === 'open_incident';
  return (
    <View
      style={[
        styles.noticeItem,
        { backgroundColor: palette.bg, borderColor: palette.border },
      ]}
    >
      <View style={styles.noticeTopRow}>
        <View style={styles.noticeBadgeRow}>
          <View style={[styles.levelPill, { borderColor: palette.color }]}>
            <Text style={[styles.levelPillText, { color: palette.color }]}>{item.badge}</Text>
          </View>
          <Text style={styles.roadCodeText}>{item.roadLabel}</Text>
        </View>
        <View style={styles.noticeRightTags}>
          {showOpenRoadChip ? (
            <View style={styles.openRoadPill}>
              <View style={styles.openRoadDot} />
              <Text style={styles.openRoadPillText}>Open road</Text>
            </View>
          ) : null}
          <Text style={styles.activeTagText}>
            {item.isActiveNow ? 'Active now' : 'Scheduled'}
          </Text>
        </View>
      </View>
      <Text style={styles.noticeLocText}>{item.location}</Text>
      <Text style={styles.noticeDescText}>{item.description}</Text>
    </View>
  );
}

interface RoadStatusCardProps {
  focusCorridorId?: RoadCorridorId | null;
}

export function RoadStatusCard({ focusCorridorId = null }: RoadStatusCardProps) {
  const {
    snapshot,
    loading,
    refreshing,
    autoOnlyOn,
    allManualOn,
    todayCorridors,
    isViewingToday,
    reload,
    toggleAutoAssigned,
    toggleAllManual,
  } = useRoadStatusState();

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const orderedCorridors = useMemo<RoadCorridor[]>(() => {
    if (!focusCorridorId) return [...ROAD_CORRIDORS];
    const focused = ROAD_CORRIDORS.filter((c) => c.id === focusCorridorId);
    const rest = ROAD_CORRIDORS.filter((c) => c.id !== focusCorridorId);
    return [...focused, ...rest];
  }, [focusCorridorId]);

  const urgentCount = useMemo(() => {
    if (!snapshot) return 0;
    return ALL_ROAD_CORRIDOR_IDS.reduce(
      (sum, id) => sum + (snapshot.corridors[id]?.urgentAlerts.length ?? 0),
      0
    );
  }, [snapshot]);

  const hasCritical = useMemo(() => {
    if (!snapshot) return false;
    return ALL_ROAD_CORRIDOR_IDS.some(
      (id) => snapshot.corridors[id]?.overallLevel === 'critical'
    );
  }, [snapshot]);

  const headerPalette = roadLevelPalette(
    hasCritical ? 'critical' : urgentCount > 0 ? 'warning' : 'open'
  );

  const toggleExpand = (id: RoadCorridorId) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <View style={[sharedStyles.card, styles.card]}>
      {/* Header */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Car color={colors.accent} size={18} />
          <Text style={styles.headerTitle}>VEGVESEN ROAD STATUS</Text>
          {snapshot ? (
            <View
              style={[
                styles.summaryBadge,
                { backgroundColor: headerPalette.bg, borderColor: headerPalette.border },
              ]}
            >
              <Text style={[styles.summaryBadgeText, { color: headerPalette.color }]}>
                {urgentCount > 0
                  ? `${urgentCount} ALERT${urgentCount > 1 ? 'S' : ''}`
                  : 'ALL OPEN'}
              </Text>
            </View>
          ) : null}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh Vegvesen road status"
          hitSlop={8}
          disabled={refreshing}
          onPress={() => void reload(true)}
          style={({ pressed }) => [styles.refreshBtn, pressed && styles.pressed]}
        >
          {refreshing ? (
            <ActivityIndicator color={colors.accent} size="small" />
          ) : (
            <RefreshCw color={colors.textSecondary} size={15} />
          )}
        </Pressable>
      </View>

      {/* Notification Mode Bar */}
      <View style={styles.notifBar}>
        <Text style={styles.notifBarLabel}>ROUTE ALERTS</Text>
        <View style={styles.notifPillsRow}>
          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: autoOnlyOn }}
            onPress={toggleAutoAssigned}
            style={({ pressed }) => [
              styles.modePill,
              autoOnlyOn && styles.modePillAutoActive,
              pressed && styles.pressed,
            ]}
          >
            <Bell
              color={autoOnlyOn ? colors.ice : colors.textSecondary}
              size={13}
            />
            <Text
              style={[
                styles.modePillText,
                autoOnlyOn && styles.modePillTextAutoActive,
              ]}
            >
              Auto: Assigned Tour
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: allManualOn }}
            onPress={toggleAllManual}
            style={({ pressed }) => [
              styles.modePill,
              allManualOn && styles.modePillManualActive,
              pressed && styles.pressed,
            ]}
          >
            <Bell
              color={allManualOn ? colors.background : colors.textSecondary}
              size={13}
            />
            <Text
              style={[
                styles.modePillText,
                allManualOn && styles.modePillTextManualActive,
              ]}
            >
              All Tours
            </Text>
          </Pressable>
        </View>
      </View>

      {loading && !snapshot ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator color={colors.accent} size="small" />
          <Text style={styles.loadingText}>Checking Statens vegvesen routes…</Text>
        </View>
      ) : null}

      {/* Corridor Rows */}
      <View style={styles.corridorList}>
        {orderedCorridors.map((corridor) => {
          const status: CorridorRoadStatus | undefined = snapshot?.corridors[corridor.id];
          const palette = roadLevelPalette(status?.overallLevel ?? 'open');
          const isAssignedToday = todayCorridors.includes(corridor.id);
          const isFocused = focusCorridorId === corridor.id;
          const expanded = Boolean(expandedIds[corridor.id]);
          const totalAlerts = status?.allAlerts.length ?? 0;

          return (
            <View
              key={corridor.id}
              style={[
                styles.corridorBox,
                isFocused && styles.corridorBoxFocused,
                status?.overallLevel === 'critical' && styles.corridorBoxCritical,
                status?.overallLevel === 'warning' && styles.corridorBoxWarning,
              ]}
            >
              <Pressable
                accessibilityRole="button"
                onPress={() => toggleExpand(corridor.id)}
                style={styles.corridorTopRow}
              >
                <View style={styles.corridorMainPress}>
                  <View style={styles.corridorTitleRow}>
                    <Text style={styles.corridorTitle} numberOfLines={1}>
                      {corridor.title}
                    </Text>
                    {isAssignedToday ? (
                      <View style={styles.todayTag}>
                        <Text style={styles.todayTagText}>
                          {isViewingToday ? 'TODAY' : 'ASSIGNED'}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  <Text style={styles.corridorSub} numberOfLines={1}>
                    {corridor.fromToLabel}
                  </Text>

                  <View style={styles.corridorStatusRow}>
                    <View
                      style={[
                        styles.statusChip,
                        { backgroundColor: palette.bg, borderColor: palette.border },
                      ]}
                    >
                      {status?.overallLevel === 'critical' ||
                      status?.overallLevel === 'warning' ? (
                        <AlertTriangle color={palette.color} size={12} />
                      ) : (
                        <CheckCircle2 color={palette.color} size={12} />
                      )}
                      <Text style={[styles.statusChipText, { color: palette.color }]}>
                        {status ? status.statusLabel : 'Checking…'}
                      </Text>
                    </View>
                    <Text style={styles.corridorMeta}>
                      {corridor.roadsLabel} · {corridor.distanceLabel}
                    </Text>
                  </View>
                </View>

                <View style={styles.chevronBtn}>
                  {expanded ? (
                    <ChevronUp color={colors.textSecondary} size={17} />
                  ) : (
                    <ChevronDown color={colors.textSecondary} size={17} />
                  )}
                </View>
              </Pressable>

              {/* Always surface urgent closures/convoys/ferry alerts even when collapsed */}
              {!expanded && status && status.urgentAlerts.length > 0 ? (
                <Pressable
                  onPress={() => toggleExpand(corridor.id)}
                  style={styles.urgentPreviewWrap}
                >
                  {status.urgentAlerts.slice(0, 2).map((item) => (
                    <RoadAlertNoticeRow key={item.situationId} item={item} />
                  ))}
                </Pressable>
              ) : null}

              {/* Expanded full details */}
              {expanded ? (
                <View style={styles.expandedSection}>
                  {totalAlerts === 0 ? (
                    <Text style={styles.noAlertsText}>
                      No active closures, convoy driving, ferry disruptions, or roadworks reported along this route.
                    </Text>
                  ) : (
                    status?.allAlerts.map((item) => (
                      <RoadAlertNoticeRow key={item.situationId} item={item} />
                    ))
                  )}

                  <Pressable
                    accessibilityRole="link"
                    onPress={() => void openVegvesenUrl(corridor.vegvesenMapUrl)}
                    style={({ pressed }) => [styles.vegvesenLinkBtn, pressed && styles.pressed]}
                  >
                    <ExternalLink color={colors.ice} size={13} />
                    <Text style={styles.vegvesenLinkText}>
                      Open in Vegvesen Trafikk Map
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>

      {/* Attribution & timestamp */}
      <View style={styles.footerRow}>
        <Text style={styles.footerText}>
          Data: Statens vegvesen
          {snapshot?.fetchedAtIso
            ? ` · Updated ${formatClock(new Date(snapshot.fetchedAtIso))}${
                snapshot.fromCache ? ' (cached)' : ''
              }`
            : ''}
        </Text>
      </View>
    </View>
  );
}

/**
 * Compact corridor strip for TourOverviewScreen (shown for tours that leave Tromsøya, incl. Storelva Ski Stadium).
 */
export function TourRoadStatusBanner({ routeId }: { routeId: string }) {
  const corridorId = corridorIdForRouteId(routeId);
  const { snapshot } = useRoadStatusState();
  const [expanded, setExpanded] = useState(false);

  if (!corridorId) return null;

  const corridor = getRoadCorridorById(corridorId);
  const status = snapshot?.corridors[corridorId];
  const palette = roadLevelPalette(status?.overallLevel ?? 'open');
  const hasUrgent = Boolean(status && status.urgentAlerts.length > 0);

  return (
    <View
      style={[
        styles.tourBanner,
        {
          backgroundColor: hasUrgent ? palette.bg : colors.surface,
          borderColor: hasUrgent ? palette.border : colors.border,
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        onPress={() => setExpanded((v) => !v)}
        style={styles.tourBannerTop}
      >
        <View style={styles.tourBannerLeft}>
          {hasUrgent ? (
            <AlertTriangle color={palette.color} size={19} />
          ) : (
            <Car color={palette.color} size={18} />
          )}
          <View style={styles.tourBannerCopy}>
            <View style={styles.tourBannerTitleRow}>
              <Text style={styles.tourBannerLabel}>
                VEGVESEN · {corridor.roadsLabel.toUpperCase()}
              </Text>
              <Text style={[styles.tourBannerStatus, { color: palette.color }]}>
                {status ? status.statusLabel : 'Checking…'}
              </Text>
            </View>
            <Text style={styles.tourBannerSub} numberOfLines={1}>
              {corridor.fromToLabel}
            </Text>
          </View>
        </View>

        <View style={styles.chevronBtn}>
          {expanded ? (
            <ChevronUp color={colors.textSecondary} size={17} />
          ) : (
            <ChevronDown color={colors.textSecondary} size={17} />
          )}
        </View>
      </Pressable>

      {!expanded && hasUrgent && status ? (
        <Pressable onPress={() => setExpanded(true)} style={styles.urgentPreviewWrap}>
          {status.urgentAlerts.slice(0, 2).map((item) => (
            <RoadAlertNoticeRow key={item.situationId} item={item} />
          ))}
        </Pressable>
      ) : null}

      {expanded ? (
        <View style={styles.expandedSection}>
          {!status || status.allAlerts.length === 0 ? (
            <Text style={styles.noAlertsText}>
              No active closures, convoy driving, ferry disruptions, or roadworks reported along this route.
            </Text>
          ) : (
            status.allAlerts.map((item) => (
              <RoadAlertNoticeRow key={item.situationId} item={item} />
            ))
          )}
          <Pressable
            accessibilityRole="link"
            onPress={() => void openVegvesenUrl(corridor.vegvesenMapUrl)}
            style={({ pressed }) => [styles.vegvesenLinkBtn, pressed && styles.pressed]}
          >
            <ExternalLink color={colors.ice} size={13} />
            <Text style={styles.vegvesenLinkText}>Open in Vegvesen Trafikk Map</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Simplified settings panel for SettingsScreen: Auto (Assigned Tour) or All Tours (tap again to turn off),
 * plus a separate switch for open-road accidents, broken-down vehicles, lane closures, and traffic delays.
 */
export function RoadAlertSettingsCard() {
  const {
    prefs,
    autoOnlyOn,
    allManualOn,
    toggleAutoAssigned,
    toggleAllManual,
    toggleIncludeOpenRoadIncidents,
  } = useRoadStatusState();

  const routeAlertsOn = autoOnlyOn || allManualOn;
  const openRoadOn = prefs.includeOpenRoadIncidents;

  const statusSummary = !routeAlertsOn
    ? 'Road push notifications are off. Tap either option above to enable.'
    : allManualOn
      ? `Monitoring all 3 routes (08:00–18:30 every 5 min) · ${
          openRoadOn ? 'Closures + open-road delays.' : 'Closures & major disruptions only.'
        }`
      : `Monitoring your assigned tour route (08:00–18:30 every 5 min) · ${
          openRoadOn ? 'Closures + open-road delays.' : 'Closures & major disruptions only.'
        }`;

  return (
    <View style={[sharedStyles.card, styles.settingsCard]}>
      <View style={styles.headerLeft}>
        <Car color={colors.accent} size={19} />
        <Text style={styles.settingsHeader}>VEGVESEN ROAD NOTIFICATIONS</Text>
      </View>
      <Text style={styles.settingsSub}>
        Push alerts between 08:00 and 18:30 for road closures, convoy driving, slides, and Breivikeidet ferry disruptions from Fredrik Langes gate 14.
      </Text>

      <View style={styles.notifPillsRow}>
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: autoOnlyOn }}
          onPress={toggleAutoAssigned}
          style={({ pressed }) => [
            touchTarget,
            styles.settingsModeBtn,
            autoOnlyOn && styles.modePillAutoActive,
            pressed && styles.pressed,
          ]}
        >
          <Bell
            color={autoOnlyOn ? colors.ice : colors.textSecondary}
            size={16}
          />
          <Text
            style={[
              styles.settingsModeText,
              autoOnlyOn && styles.modePillTextAutoActive,
            ]}
          >
            Auto (Assigned Tour)
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: allManualOn }}
          onPress={toggleAllManual}
          style={({ pressed }) => [
            touchTarget,
            styles.settingsModeBtn,
            allManualOn && styles.modePillManualActive,
            pressed && styles.pressed,
          ]}
        >
          <Bell
            color={allManualOn ? colors.background : colors.textSecondary}
            size={16}
          />
          <Text
            style={[
              styles.settingsModeText,
              allManualOn && styles.modePillTextManualActive,
            ]}
          >
            All Tours
          </Text>
        </Pressable>
      </View>

      <View style={styles.settingsDivider} />

      <Pressable
        accessibilityRole="switch"
        accessibilityState={{ checked: openRoadOn, disabled: !routeAlertsOn }}
        disabled={!routeAlertsOn}
        onPress={toggleIncludeOpenRoadIncidents}
        style={({ pressed }) => [
          styles.openRoadToggleRow,
          !routeAlertsOn && styles.toggleDisabled,
          pressed && styles.pressed,
        ]}
      >
        <View style={styles.openRoadIconWrap}>
          <AlertTriangle
            color={routeAlertsOn && openRoadOn ? colors.accentSoft : colors.textSecondary}
            size={17}
          />
        </View>
        <View style={styles.openRoadTextCol}>
          <Text style={styles.openRoadTitle}>Accidents, Vehicles & Delays</Text>
          <Text style={styles.openRoadSub}>
            Also alert when roads stay open (broken-down cars, queuing, lane closures).
          </Text>
        </View>
        <Switch
          value={openRoadOn}
          onValueChange={toggleIncludeOpenRoadIncidents}
          disabled={!routeAlertsOn}
          trackColor={{ false: '#27272A', true: colors.accent }}
          thumbColor={openRoadOn ? '#FFFFFF' : '#A1A1AA'}
          ios_backgroundColor="#27272A"
        />
      </Pressable>

      <Text style={styles.settingsStatusLine}>{statusSummary}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexShrink: 1,
  },
  headerTitle: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  summaryBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  summaryBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  refreshBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 2,
  },
  notifBarLabel: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  notifPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElevated,
  },
  modePillAutoActive: {
    backgroundColor: '#0E2436',
    borderColor: colors.ice,
  },
  modePillManualActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  modePillText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  modePillTextAutoActive: {
    color: colors.ice,
    fontWeight: '800',
  },
  modePillTextManualActive: {
    color: colors.background,
    fontWeight: '800',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  loadingText: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  corridorList: {
    gap: 8,
  },
  corridorBox: {
    backgroundColor: '#0E1014',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 11,
    gap: 8,
  },
  corridorBoxFocused: {
    borderColor: '#334155',
  },
  corridorBoxCritical: {
    borderColor: colors.danger,
  },
  corridorBoxWarning: {
    borderColor: '#FB923C',
  },
  corridorTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  corridorMainPress: {
    flex: 1,
    gap: 3,
  },
  corridorTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  corridorTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  todayTag: {
    backgroundColor: '#0E2436',
    borderColor: colors.ice,
    borderWidth: 1,
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  todayTagText: {
    color: colors.ice,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  corridorSub: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  corridorStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 7,
    marginTop: 3,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  statusChipText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  corridorMeta: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  corridorRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  bellBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
  },
  bellBtnManualOn: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  bellBtnAutoOn: {
    backgroundColor: '#0E2436',
    borderColor: colors.ice,
  },
  bellBtnOff: {
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
  },
  bellBtnLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  bellBtnLabelManualOn: {
    color: colors.background,
  },
  bellBtnLabelAutoOn: {
    color: colors.ice,
  },
  bellBtnLabelOff: {
    color: colors.textSecondary,
  },
  chevronBtn: {
    width: 28,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  urgentPreviewWrap: {
    gap: 6,
    paddingTop: 2,
  },
  expandedSection: {
    gap: 7,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  noAlertsText: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  noticeItem: {
    borderWidth: 1,
    borderRadius: 9,
    padding: 9,
    gap: 4,
  },
  noticeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  noticeBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flexShrink: 1,
  },
  noticeRightTags: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  openRoadPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 5,
    backgroundColor: '#062415',
    borderColor: '#14532D',
    borderWidth: 1,
  },
  openRoadDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.success,
  },
  openRoadPillText: {
    color: colors.success,
    fontSize: 9,
    fontWeight: '800',
  },
  levelPill: {
    borderWidth: 1,
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  levelPillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  roadCodeText: {
    color: colors.text,
    fontSize: 11,
    fontWeight: '800',
  },
  activeTagText: {
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: '700',
  },
  noticeLocText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  noticeDescText: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  vegvesenLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingVertical: 4,
  },
  vegvesenLinkText: {
    color: colors.ice,
    fontSize: 12,
    fontWeight: '700',
  },
  footerRow: {
    paddingTop: 2,
  },
  footerText: {
    color: colors.textSecondary,
    fontSize: 11,
  },
  tourBanner: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  tourBannerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tourBannerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  tourBannerCopy: {
    flex: 1,
    gap: 2,
  },
  tourBannerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 7,
  },
  tourBannerLabel: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  tourBannerStatus: {
    fontSize: 12,
    fontWeight: '800',
  },
  tourBannerSub: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  settingsCard: {
    gap: 10,
  },
  settingsHeader: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  settingsSub: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  settingsModeBtn: {
    flex: 1,
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElevated,
  },
  settingsModeText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  settingsDivider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
  },
  openRoadToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 2,
    minHeight: 54,
  },
  toggleDisabled: {
    opacity: 0.45,
  },
  openRoadIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#0E1116',
    borderColor: colors.border,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  openRoadTextCol: {
    flex: 1,
    gap: 2,
  },
  openRoadTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
  },
  openRoadSub: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  settingsStatusLine: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  pressed: {
    opacity: 0.75,
  },
});
