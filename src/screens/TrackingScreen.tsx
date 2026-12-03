import { useIsFocused } from '@react-navigation/native';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  Download,
  Flag,
  Navigation,
  Play,
  RotateCcw,
  Save,
  Square,
  X,
} from 'lucide-react-native';

import { TrailProgressBar } from '../components/TrailProgressBar';
import { useActiveTour } from '../context/ActiveTourContext';
import { useTracking } from '../context/TrackingContext';
import { colors, sharedStyles, touchTarget } from '../theme';
import { formatClock } from '../utils/format';
import { exportRecordedActivityGpx, exportRouteGpx } from '../utils/gpxExport';
import { summarizeRecordedTrack } from '../utils/trackingMath';

function formatElapsed(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function TrackingScreen() {
  const isFocused = useIsFocused();
  const { activeAssignment, activeRoute } = useActiveTour();
  const {
    trackingActive,
    backgroundServiceActive,
    trackedRoute,
    gpsError,
    rawAltitudeM,
    effectiveAltitudeM,
    altitudeOffsetM,
    isCalibrated,
    accuracyMeters,
    distanceAlongTrackKm,
    distanceOffRouteMeters,
    trailStartedAt,
    elapsedSeconds,
    isReturning,
    returnStartedAt,
    turnaroundDistanceKm,
    turnaroundElevationM,
    recordedTrack,
    recordedStats,
    lastCompletedTrack,
    getReturnEta,
    evaluateGatesForRoute,
    startTracking,
    stopTracking,
    startReturnNow,
    cancelReturnMode,
    calibrateAtParking,
    resetAltitudeCalibration,
    clearLastCompletedTrack,
    toggleManualGate,
  } = useTracking();

  const [now, setNow] = useState(() => new Date());
  const [isAppActive, setIsAppActive] = useState(() => AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const active = state === 'active';
      setIsAppActive(active);
      if (active) setNow(new Date());
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!isFocused || !isAppActive) return;
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, [isFocused, isAppActive]);

  const activeForThisRoute = trackingActive && trackedRoute?.id === activeRoute.id;
  const returningForThisRoute = activeForThisRoute && isReturning;
  const isAlternateRoute =
    activeForThisRoute &&
    distanceOffRouteMeters !== null &&
    distanceOffRouteMeters > 150;

  const { gates, isProjectedStart } = evaluateGatesForRoute(
    activeRoute,
    activeAssignment?.startMinutes ?? null,
    now
  );
  const returnEta = returningForThisRoute
    ? getReturnEta(activeRoute, activeAssignment?.endMinutes ?? null, now)
    : null;
  const destinationLabel = activeRoute.driveMinutesEachWay === 0 ? 'Shop' : 'Car';

  const lastCompletedStats = useMemo(
    () => summarizeRecordedTrack(lastCompletedTrack),
    [lastCompletedTrack]
  );

  const handleCalibratePress = () => {
    const result = calibrateAtParking(activeRoute);
    if (!result.ok) {
      Alert.alert('Cannot Zero Altitude Here', result.reason ?? 'Wait for a better 3D GPS lock.');
      return;
    }
    const sign = (result.offsetM ?? 0) >= 0 ? '+' : '';
    Alert.alert(
      'Altitude Calibrated',
      `Zeroed to ${activeRoute.trailhead.elevationMeters} m (offset ${sign}${result.offsetM} m).`
    );
  };

  return (
    <ScrollView style={sharedStyles.screen} contentContainerStyle={sharedStyles.content}>
      {/* Route Header */}
      <View style={styles.headerCard}>
        <View style={styles.headerTop}>
          <Navigation color={returningForThisRoute ? colors.success : colors.accent} size={20} />
          <Text style={styles.headerTitle}>{activeRoute.name}</Text>
          {activeForThisRoute ? (
            <View style={styles.gpsLivePill}>
              <Text style={styles.gpsLiveText}>
                {returningForThisRoute
                  ? 'RETURNING'
                  : backgroundServiceActive
                    ? 'BG LIVE'
                    : 'GPS LIVE'}
              </Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.returnText}>{activeRoute.returnNote}</Text>
      </View>

      {/* Progress Bar (Outbound 0%->100% or Return 0%->100%) */}
      <TrailProgressBar
        route={activeRoute}
        currentDistanceKm={activeForThisRoute ? distanceAlongTrackKm : 0}
        currentElevationM={activeForThisRoute ? effectiveAltitudeM : null}
        gpsActive={activeForThisRoute}
        isReturning={returningForThisRoute}
        turnaroundDistanceKm={turnaroundDistanceKm}
        turnaroundElevationM={turnaroundElevationM}
      />

      {/* Merged Start / Stop Tracking Button */}
      {!activeForThisRoute ? (
        <Pressable
          onPress={() => void startTracking(activeRoute)}
          style={({ pressed }) => [touchTarget, styles.btnPrimary, pressed && styles.pressed]}
        >
          <Play color={colors.background} size={20} />
          <Text style={styles.btnPrimaryText}>
            {trackingActive && trackedRoute
              ? `Switch Tracking to ${activeRoute.shortLabel}`
              : 'Start Tracking'}
          </Text>
        </Pressable>
      ) : (
        <View style={styles.controlsRow}>
          <Pressable
            onPress={handleCalibratePress}
            onLongPress={() => {
              if (isCalibrated) {
                resetAltitudeCalibration();
                Alert.alert('Calibration Reset', 'Switched back to standard Tromsø geoid estimate.');
              }
            }}
            disabled={rawAltitudeM === null}
            style={({ pressed }) => [
              touchTarget,
              styles.btnCalibrate,
              rawAltitudeM === null && styles.btnDisabled,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.btnCalibrateTitle}>Zero at Car</Text>
            <Text style={styles.btnCalibrateSub}>
              Set {activeRoute.trailhead.elevationMeters}m
            </Text>
          </Pressable>

          <Pressable
            onPress={() => void stopTracking()}
            style={({ pressed }) => [touchTarget, styles.btnDanger, pressed && styles.pressed]}
          >
            <Square color={colors.text} size={16} />
            <Text style={styles.btnDangerText}>Stop Tracking</Text>
          </Pressable>
        </View>
      )}

      {/* Last Recorded Activity GPX Card (persists after Stop Tracking) */}
      {!trackingActive && lastCompletedTrack && lastCompletedTrack.points.length >= 2 ? (
        <View style={styles.recordedCard}>
          <View style={styles.recordedCardTop}>
            <View style={styles.recordedCardCopy}>
              <Text style={styles.recordedCardTitle}>
                RECORDED ACTIVITY · {lastCompletedTrack.routeShortLabel.toUpperCase()}
              </Text>
              <Text style={styles.recordedCardSub}>
                {lastCompletedStats.distanceKm.toFixed(1)} km
                {lastCompletedStats.maxEleM !== null
                  ? ` · Max ${lastCompletedStats.maxEleM} m`
                  : ''}
                {lastCompletedStats.elevationGainM > 0
                  ? ` · +${lastCompletedStats.elevationGainM} m`
                  : ''}
                {` · ${formatElapsed(lastCompletedStats.durationSeconds)}`}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss last recorded activity"
              onPress={() => void clearLastCompletedTrack()}
              style={({ pressed }) => [styles.dismissRecordedBtn, pressed && styles.pressed]}
            >
              <X color={colors.textSecondary} size={16} />
            </Pressable>
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={() => void exportRecordedActivityGpx(lastCompletedTrack)}
            style={({ pressed }) => [
              touchTarget,
              styles.btnExportRecorded,
              pressed && styles.pressed,
            ]}
          >
            <Save color={colors.background} size={18} />
            <Text style={styles.btnExportRecordedText}>
              Save GPX (Strava / Norgeskart)
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* Early-Turnaround Return Mode Button or Active Return Card */}
      {activeForThisRoute && !returningForThisRoute ? (
        <Pressable
          accessibilityRole="button"
          onPress={startReturnNow}
          style={({ pressed }) => [touchTarget, styles.btnStartReturn, pressed && styles.pressed]}
        >
          <RotateCcw color={colors.background} size={20} />
          <View style={styles.btnStartReturnCopy}>
            <Text style={styles.btnStartReturnTitle}>Heading Back Now (Start Return)</Text>
            <Text style={styles.btnStartReturnSub}>
              Turn around early from current spot & track ETA to {destinationLabel.toLowerCase()}
            </Text>
          </View>
        </Pressable>
      ) : null}

      {returningForThisRoute && returnEta ? (
        <View style={styles.returnCard}>
          <View style={styles.returnCardTop}>
            <Text style={styles.returnCardTitle}>
              RETURN MODE · BACK TO {destinationLabel.toUpperCase()}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={cancelReturnMode}
              style={({ pressed }) => [styles.undoReturnBtn, pressed && styles.pressed]}
            >
              <Text style={styles.undoReturnText}>Switch to Outbound</Text>
            </Pressable>
          </View>

          <View style={styles.returnMetricsRow}>
            <View style={styles.returnMetricBox}>
              <Text style={styles.returnMetricLabel}>ETA AT {destinationLabel.toUpperCase()}</Text>
              <Text style={styles.returnMetricVal}>
                {returnEta.status === 'arrived'
                  ? 'Arrived'
                  : `~${formatClock(returnEta.estimatedArrivalTime)}`}
              </Text>
              <Text style={styles.returnMetricSub}>
                {returnEta.status === 'arrived'
                  ? `At ${destinationLabel.toLowerCase()}`
                  : `~${returnEta.estimatedMinutesRemaining} min left`}
              </Text>
            </View>

            <View style={styles.returnMetricBox}>
              <Text style={styles.returnMetricLabel}>REMAINING</Text>
              <Text style={styles.returnMetricVal}>
                {activeRoute.trackingMode === 'distance'
                  ? `${(returnEta.remainingDistanceKm ?? 0).toFixed(1)} km`
                  : `${returnEta.remainingDropM ?? 0} m`}
              </Text>
              <Text style={styles.returnMetricSub}>
                {activeRoute.trackingMode === 'distance' ? 'back along track' : 'vertical drop'}
              </Text>
            </View>
          </View>

          <View style={styles.returnFooterRow}>
            <Text style={styles.returnAnchorText}>
              Turned at{' '}
              {activeRoute.trackingMode === 'distance'
                ? `${(turnaroundDistanceKm ?? activeRoute.totalDistanceKm).toFixed(1)} km`
                : `${turnaroundElevationM ?? activeRoute.summit?.elevationMeters ?? activeRoute.trailhead.elevationMeters}m`}
              {returnStartedAt ? ` (${formatClock(returnStartedAt)})` : ''}
            </Text>

            {returnEta.bufferMinutes !== null ? (
              <View
                style={[
                  styles.bufferPill,
                  returnEta.status === 'late' && styles.bufferPillLate,
                  returnEta.status === 'tight' && styles.bufferPillTight,
                ]}
              >
                <Text
                  style={[
                    styles.bufferPillText,
                    returnEta.status === 'late' && styles.bufferPillTextLate,
                    returnEta.status === 'tight' && styles.bufferPillTextTight,
                  ]}
                >
                  {returnEta.bufferMinutes >= 0
                    ? `${returnEta.bufferMinutes}m buffer`
                    : `+${Math.abs(returnEta.bufferMinutes)}m late`}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Live Telemetry */}
      {activeForThisRoute ? (
        <View style={styles.statsRow}>
          <Pressable
            onPress={() => {
              if (isCalibrated) {
                Alert.alert(
                  'Altitude Calibration',
                  `Currently calibrated (offset ${altitudeOffsetM >= 0 ? '+' : ''}${altitudeOffsetM} m). Reset to standard Tromsø geoid estimate?`,
                  [
                    { text: 'Keep', style: 'cancel' },
                    { text: 'Reset to Geoid', onPress: resetAltitudeCalibration },
                  ]
                );
              }
            }}
            style={styles.statBox}
          >
            <Text style={styles.statLabel}>ALTITUDE</Text>
            <Text style={styles.statVal}>
              {effectiveAltitudeM !== null ? `${effectiveAltitudeM} m` : '—'}
            </Text>
            <Text style={styles.statSub}>
              {effectiveAltitudeM === null
                ? 'Acquiring 3D'
                : isCalibrated
                  ? 'Calibrated'
                  : 'Geoid est.'}
            </Text>
          </Pressable>

          <View style={styles.statBox}>
            <Text style={styles.statLabel}>{isAlternateRoute ? 'WALKED' : 'PROGRESS'}</Text>
            <Text style={styles.statVal}>
              {isAlternateRoute
                ? `${recordedStats.distanceKm.toFixed(1)} km`
                : `${distanceAlongTrackKm.toFixed(1)} km`}
            </Text>
            <Text style={styles.statSub}>
              {isAlternateRoute
                ? 'Alt. route'
                : `of ${activeRoute.totalDistanceKm.toFixed(1)} km`}
            </Text>
          </View>

          <View style={styles.statBox}>
            <Text style={styles.statLabel}>ELAPSED</Text>
            <Text style={styles.statVal}>{formatElapsed(elapsedSeconds)}</Text>
            <Text style={styles.statSub}>
              {trailStartedAt ? `From ${formatClock(trailStartedAt)}` : ''}
            </Text>
          </View>
        </View>
      ) : null}

      {activeForThisRoute ? (
        <Text style={styles.offRouteText}>
          {[
            recordedStats.pointCount >= 2 ? `Walked ${recordedStats.distanceKm.toFixed(1)} km` : null,
            recordedStats.elevationGainM > 0 ? `+${recordedStats.elevationGainM} m` : null,
            distanceOffRouteMeters !== null ? `Track offset ${distanceOffRouteMeters} m` : null,
            accuracyMeters !== null ? `GPS ±${accuracyMeters} m` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      ) : null}

      {gpsError ? <Text style={styles.errorText}>{gpsError}</Text> : null}

      {/* Live Recorded Activity GPX Export */}
      {activeForThisRoute && recordedTrack && recordedTrack.points.length >= 2 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => void exportRecordedActivityGpx(recordedTrack)}
          style={({ pressed }) => [styles.gpxRecordedBtn, pressed && styles.pressed]}
        >
          <Save color={colors.accentSoft} size={15} />
          <Text style={styles.gpxRecordedText}>
            Save Recorded Activity GPX ({recordedStats.distanceKm.toFixed(1)} km ·{' '}
            {recordedStats.pointCount} pts)
          </Text>
        </Pressable>
      ) : null}

      {/* Compact Reference GPX Track Download */}
      {activeRoute.track.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => void exportRouteGpx(activeRoute)}
          style={({ pressed }) => [styles.gpxCompactBtn, pressed && styles.pressed]}
        >
          <Download color={colors.textSecondary} size={14} />
          <Text style={styles.gpxCompactText}>
            Download reference GPX track ({activeRoute.shortLabel})
          </Text>
        </Pressable>
      ) : null}

      {/* Checkpoint Gates */}
      <Text style={sharedStyles.sectionTitle}>Checkpoints & Turnaround</Text>
      <View style={styles.gatesList}>
        {gates.map((ev) => {
          const targetStr = ev.targetClockTime ? formatClock(ev.targetClockTime) : null;
          const statusLabel =
            ev.status === 'reached'
              ? `REACHED${ev.reachedAt ? ` ${formatClock(ev.reachedAt)}` : ''}`
              : ev.status === 'turnaround_now'
                ? 'TURN AROUND NOW'
                : ev.status === 'late'
                  ? `BEHIND (+${ev.deltaMinutes ?? 0}m)`
                  : 'ON PACE';

          return (
            <Pressable
              key={ev.gate.id}
              onPress={() => toggleManualGate(ev.gate.id)}
              style={({ pressed }) => [
                touchTarget,
                styles.gateRow,
                ev.status === 'reached' && styles.gateRowReached,
                ev.status === 'turnaround_now' && styles.gateRowTurnaround,
                ev.status === 'late' && styles.gateRowLate,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.gateLeft}>
                <View style={styles.gateTitleRow}>
                  <Flag
                    color={
                      ev.status === 'turnaround_now'
                        ? colors.danger
                        : ev.status === 'reached'
                          ? colors.success
                          : colors.accent
                    }
                    size={18}
                  />
                  <Text style={styles.gateTitle}>{ev.gate.label}</Text>
                </View>
                <Text style={styles.gateDetail}>
                  +{Math.floor(ev.gate.offsetMinutes / 60)}h{' '}
                  {String(ev.gate.offsetMinutes % 60).padStart(2, '0')}m
                  {targetStr
                    ? ` (${isProjectedStart ? '~' : ''}${targetStr})`
                    : ''}{' '}
                  · {ev.remainingText}
                </Text>
              </View>

              <View
                style={[
                  styles.gateStatusPill,
                  ev.status === 'reached' && { backgroundColor: '#064E3B' },
                  ev.status === 'turnaround_now' && { backgroundColor: '#7F1D1D' },
                  ev.status === 'late' && { backgroundColor: '#78350F' },
                ]}
              >
                <Text
                  style={[
                    styles.gateStatusText,
                    ev.status === 'reached' && { color: colors.success },
                    ev.status === 'turnaround_now' && { color: '#FCA5A5' },
                    ev.status === 'late' && { color: colors.warning },
                  ]}
                >
                  {statusLabel}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  headerCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 6,
  },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerTitle: { color: colors.text, fontSize: 18, fontWeight: '800', flex: 1 },
  returnText: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  gpsLivePill: {
    backgroundColor: '#064E3B',
    borderColor: colors.success,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  gpsLiveText: { color: colors.success, fontSize: 10, fontWeight: '800' },
  btnPrimary: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: colors.accent,
    borderRadius: 16,
    paddingHorizontal: 16,
  },
  btnPrimaryText: { color: colors.background, fontSize: 17, fontWeight: '800' },
  controlsRow: { flexDirection: 'row', gap: 10 },
  btnCalibrate: {
    flex: 1,
    backgroundColor: colors.accentDarkBg,
    borderColor: colors.accent,
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 12,
  },
  btnDisabled: { opacity: 0.45 },
  btnCalibrateTitle: { color: colors.accentSoft, fontSize: 14, fontWeight: '800' },
  btnCalibrateSub: { color: colors.text, fontSize: 11, fontWeight: '700' },
  btnDanger: {
    flex: 1,
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#7F1D1D',
    borderColor: colors.danger,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  btnDangerText: { color: colors.text, fontSize: 15, fontWeight: '800' },
  recordedCard: {
    backgroundColor: colors.surface,
    borderColor: colors.accent,
    borderWidth: 1.5,
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  recordedCardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  recordedCardCopy: { flex: 1, gap: 3 },
  recordedCardTitle: {
    color: colors.accentSoft,
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  recordedCardSub: { color: colors.text, fontSize: 13, fontWeight: '700' },
  dismissRecordedBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#18181B',
    borderColor: colors.border,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnExportRecorded: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingHorizontal: 14,
  },
  btnExportRecordedText: { color: colors.background, fontSize: 14, fontWeight: '800' },
  btnStartReturn: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: colors.success,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  btnStartReturnCopy: { flex: 1, gap: 2 },
  btnStartReturnTitle: { color: colors.background, fontSize: 16, fontWeight: '900' },
  btnStartReturnSub: { color: '#052E16', fontSize: 12, fontWeight: '700' },
  returnCard: {
    backgroundColor: '#022C22',
    borderColor: colors.success,
    borderWidth: 1.5,
    borderRadius: 16,
    padding: 14,
    gap: 12,
  },
  returnCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  returnCardTitle: {
    color: colors.success,
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.5,
    flex: 1,
  },
  undoReturnBtn: {
    backgroundColor: '#064E3B',
    borderColor: colors.success,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 34,
    justifyContent: 'center',
  },
  undoReturnText: { color: colors.text, fontSize: 12, fontWeight: '800' },
  returnMetricsRow: { flexDirection: 'row', gap: 10 },
  returnMetricBox: {
    flex: 1,
    backgroundColor: '#09090B',
    borderColor: '#065F46',
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  returnMetricLabel: { color: colors.textSecondary, fontSize: 10, fontWeight: '800' },
  returnMetricVal: { color: colors.text, fontSize: 20, fontWeight: '900', marginTop: 2 },
  returnMetricSub: { color: '#A7F3D0', fontSize: 11, fontWeight: '700', marginTop: 1 },
  returnFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  returnAnchorText: { color: '#D1FAE5', fontSize: 12, fontWeight: '700', flex: 1 },
  bufferPill: {
    backgroundColor: '#064E3B',
    borderColor: colors.success,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  bufferPillTight: {
    backgroundColor: '#78350F',
    borderColor: colors.warning,
  },
  bufferPillLate: {
    backgroundColor: '#7F1D1D',
    borderColor: colors.danger,
  },
  bufferPillText: { color: colors.success, fontSize: 12, fontWeight: '900' },
  bufferPillTextTight: { color: colors.warning },
  bufferPillTextLate: { color: '#FCA5A5' },
  statsRow: { flexDirection: 'row', gap: 8 },
  statBox: {
    flex: 1,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statLabel: { color: colors.textSecondary, fontSize: 10, fontWeight: '800' },
  statVal: { color: colors.text, fontSize: 18, fontWeight: '800', marginTop: 2 },
  statSub: { color: colors.textSecondary, fontSize: 11 },
  offRouteText: { color: colors.textSecondary, fontSize: 12, textAlign: 'center' },
  errorText: { color: colors.danger, fontSize: 14, fontWeight: '700' },
  gpxRecordedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: colors.accentDarkBg,
    borderColor: colors.accent,
    borderWidth: 1.5,
  },
  gpxRecordedText: { color: colors.accentSoft, fontSize: 13, fontWeight: '800' },
  gpxCompactBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
  },
  gpxCompactText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  gatesList: { gap: 10 },
  gateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  gateRowReached: { borderColor: colors.success, backgroundColor: '#022C22' },
  gateRowTurnaround: { borderColor: colors.danger, backgroundColor: '#450A0A' },
  gateRowLate: { borderColor: colors.warning, backgroundColor: '#451A03' },
  gateLeft: { flex: 1, gap: 3 },
  gateTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  gateTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  gateDetail: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  gateStatusPill: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  gateStatusText: { color: colors.ice, fontSize: 11, fontWeight: '800' },
  pressed: { opacity: 0.75 },
});