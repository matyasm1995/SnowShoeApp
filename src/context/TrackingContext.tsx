import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Platform } from 'react-native';

import {
  getRouteById,
  haversineKm,
  matchPointToTrack,
  type ActivityRoute,
  type CheckpointGate,
} from '../data/routes';
import {
  BACKGROUND_LOCATION_TASK,
  clearLastCompletedTrack as clearStoredLastCompletedTrack,
  clearRecordedTrack,
  clearTrackingSession,
  loadLastCompletedTrack,
  loadLastTrackingSample,
  loadRecordedTrack,
  loadTrackingSession,
  saveLastCompletedTrack,
  saveRecordedTrack,
  saveTrackingSession,
  subscribeBackgroundSamples,
  type RecordedTrack,
  type TrackingSample,
} from '../services/backgroundTracking';
import { colors } from '../theme';
import {
  calculateReturnProgress,
  estimateReturnEta,
  type ReturnEtaEstimate,
} from '../utils/returnPacing';
import {
  buildNextTrackPoints,
  createInitialAltitudeFilterState,
  evaluateTrailheadCalibration,
  extractValidRawAltitudeM,
  getDefaultGeoidOffsetM,
  sanitizePersistedAltitudeOffset,
  shiftRecordedTrackElevations,
  summarizeRecordedTrack,
  updateAltitudeFilter,
  type AltitudeFilterState,
  type CalibrationCheckResult,
  type RecordedTrackSummary,
  type TrackingPlatform,
} from '../utils/trackingMath';

const ASKED_BG_LOCATION_KEY = 'pref:asked_bg_location_v1';
const TRACKING_PLATFORM: TrackingPlatform =
  Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
const DEFAULT_GEOID_OFFSET_M = getDefaultGeoidOffsetM(TRACKING_PLATFORM);

const ELEVATION_GATE_STREAK_REQUIRED = 2;
const DISTANCE_GATE_STREAK_REQUIRED = 2;
const AUTO_CALIBRATION_WINDOW_MS = 5 * 60 * 1000;
const FOREGROUND_WATCHDOG_MS = 20_000;

function getLocationTuning(route: ActivityRoute | null) {
  const isFastActivity = route?.category === 'fatbike';
  return {
    // BestForNavigation without deferredUpdates keeps Android/iOS 3D GNSS locked
    // continuously (preventing low-power duty cycling that drops altitude or stalls updates)
    // while still using a single stream with moderate 8s/8m cadence for battery life.
    accuracy: Location.Accuracy.BestForNavigation,
    timeInterval: isFastActivity ? 5_000 : 8_000,
    distanceInterval: isFastActivity ? 10 : 8,
  };
}

export type GatePaceStatus = 'upcoming' | 'reached' | 'late' | 'turnaround_now';

export interface GateEvaluation {
  gate: CheckpointGate;
  targetClockTime: Date | null;
  reachedAt: Date | null;
  status: GatePaceStatus;
  deltaMinutes: number | null;
  remainingText: string;
}

export interface TrackingContextValue {
  trackingActive: boolean;
  backgroundServiceActive: boolean;
  trackedRoute: ActivityRoute | null;
  gpsError: string | null;
  rawAltitudeM: number | null;
  effectiveAltitudeM: number | null;
  altitudeOffsetM: number;
  isCalibrated: boolean;
  accuracyMeters: number | null;
  distanceAlongTrackKm: number;
  distanceOffRouteMeters: number | null;
  trailStartedAt: Date | null;
  elapsedSeconds: number;
  progressPct: number;
  isReturning: boolean;
  returnStartedAt: Date | null;
  turnaroundDistanceKm: number | null;
  turnaroundElevationM: number | null;
  returnProgressPct: number;
  recordedTrack: RecordedTrack | null;
  recordedStats: RecordedTrackSummary;
  lastCompletedTrack: RecordedTrack | null;
  getReturnEta: (
    route: ActivityRoute,
    tourEndMinutes: number | null,
    now: Date
  ) => ReturnEtaEstimate | null;
  evaluateGatesForRoute: (
    route: ActivityRoute,
    tourStartMinutes: number | null,
    now: Date
  ) => { gates: GateEvaluation[]; isProjectedStart: boolean };
  startTracking: (route: ActivityRoute) => Promise<void>;
  stopTracking: () => Promise<void>;
  startReturnNow: () => void;
  cancelReturnMode: () => void;
  calibrateAtParking: (route: ActivityRoute) => Promise<CalibrationCheckResult>;
  resetAltitudeCalibration: () => void;
  clearLastCompletedTrack: () => Promise<void>;
  toggleManualGate: (gateId: string) => void;
}

const TrackingContext = createContext<TrackingContextValue | null>(null);

function isoMapToDates(map: Record<string, string>): Record<string, Date> {
  const out: Record<string, Date> = {};
  for (const [k, v] of Object.entries(map)) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) out[k] = d;
  }
  return out;
}

function datesMapToIso(map: Record<string, Date>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(map)) {
    out[k] = v.toISOString();
  }
  return out;
}

function mergeRecordedTracks(
  primary: RecordedTrack | null,
  secondary: RecordedTrack | null
): RecordedTrack | null {
  if (!primary) return secondary;
  if (!secondary) return primary;
  if (primary.startedAtIso !== secondary.startedAtIso || primary.routeId !== secondary.routeId) {
    return primary.points.length >= secondary.points.length ? primary : secondary;
  }
  const byTs = new Map<number, RecordedTrack['points'][number]>();
  for (const pt of secondary.points) byTs.set(pt.ts, pt);
  for (const pt of primary.points) byTs.set(pt.ts, pt);
  const mergedPoints = Array.from(byTs.values()).sort((a, b) => a.ts - b.ts);
  return { ...primary, points: mergedPoints };
}

export function TrackingProvider({ children }: { children: ReactNode }) {
  const [trackingActive, setTrackingActive] = useState(false);
  const [backgroundServiceActive, setBackgroundServiceActive] = useState(false);
  const [trackedRouteId, setTrackedRouteId] = useState<string | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [sample, setSample] = useState<TrackingSample | null>(null);
  const [filteredRawAltM, setFilteredRawAltM] = useState<number | null>(null);
  const [altitudeOffset, setAltitudeOffset] = useState<number>(DEFAULT_GEOID_OFFSET_M);
  const [isCalibrated, setIsCalibrated] = useState(false);
  const [trailStartedAt, setTrailStartedAt] = useState<Date | null>(null);
  const [autoGatesReached, setAutoGatesReached] = useState<Record<string, Date>>({});
  const [manualGatesReached, setManualGatesReached] = useState<Record<string, Date>>({});
  const [isReturning, setIsReturning] = useState(false);
  const [returnStartedAt, setReturnStartedAt] = useState<Date | null>(null);
  const [turnaroundDistanceKm, setTurnaroundDistanceKm] = useState<number | null>(null);
  const [turnaroundElevationM, setTurnaroundElevationM] = useState<number | null>(null);
  const [recordedTrack, setRecordedTrack] = useState<RecordedTrack | null>(null);
  const [lastCompletedTrack, setLastCompletedTrack] = useState<RecordedTrack | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isAppActive, setIsAppActive] = useState(() => AppState.currentState === 'active');

  const watcherRef = useRef<Location.LocationSubscription | null>(null);
  const watchdogTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastReceivedAtRef = useRef<number>(0);
  const altitudeFilterRef = useRef<AltitudeFilterState>(createInitialAltitudeFilterState());
  const gateStreakRef = useRef<Record<string, number>>({});
  const autoCalDoneRef = useRef<boolean>(false);

  // Refs synced with latest state so background/foreground GPS callbacks never read stale closures
  const sampleRef = useRef<TrackingSample | null>(sample);
  const trackingActiveRef = useRef(trackingActive);
  const backgroundServiceActiveRef = useRef(backgroundServiceActive);
  const trackedRouteRef = useRef<ActivityRoute | null>(null);
  const trailStartedAtRef = useRef<Date | null>(trailStartedAt);
  const altitudeOffsetRef = useRef(altitudeOffset);
  const isCalibratedRef = useRef(isCalibrated);
  const recordedTrackRef = useRef<RecordedTrack | null>(recordedTrack);

  const trackedRoute: ActivityRoute | null = useMemo(() => {
    return trackedRouteId ? getRouteById(trackedRouteId) : null;
  }, [trackedRouteId]);

  sampleRef.current = sample;
  trackingActiveRef.current = trackingActive;
  backgroundServiceActiveRef.current = backgroundServiceActive;
  trackedRouteRef.current = trackedRoute;
  trailStartedAtRef.current = trailStartedAt;
  altitudeOffsetRef.current = altitudeOffset;
  isCalibratedRef.current = isCalibrated;
  recordedTrackRef.current = recordedTrack;

  const clearForegroundWatchdog = useCallback(() => {
    if (watchdogTimerRef.current) {
      clearTimeout(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }
  }, []);

  const ingestSample = useCallback((incoming: TrackingSample) => {
    // Ignore out-of-order older samples (e.g. a slow cached fix arriving after a live one)
    if (sampleRef.current && incoming.timestamp < sampleRef.current.timestamp - 1000) {
      return;
    }

    lastReceivedAtRef.current = Date.now();
    sampleRef.current = incoming;
    setSample(incoming);

    const validRawAlt = extractValidRawAltitudeM(incoming, TRACKING_PLATFORM);
    let currentOffset = altitudeOffsetRef.current;

    if (validRawAlt !== null) {
      const prevFiltered = altitudeFilterRef.current.filteredRawAltM;
      const nextFilter = updateAltitudeFilter(altitudeFilterRef.current, {
        lat: incoming.lat,
        lon: incoming.lon,
        rawAltM: validRawAlt,
        timestamp: incoming.timestamp,
        altitudeAccuracy: incoming.altitudeAccuracy ?? null,
      });
      altitudeFilterRef.current = nextFilter;

      const acceptedAlt = nextFilter.pendingOutliers.length === 0;
      if (nextFilter.filteredRawAltM !== null && nextFilter.filteredRawAltM !== prevFiltered) {
        setFilteredRawAltM(nextFilter.filteredRawAltM);
      } else if (prevFiltered === null && nextFilter.filteredRawAltM !== null) {
        setFilteredRawAltM(nextFilter.filteredRawAltM);
      }

      // Safe one-time auto-calibration at standard trailhead from a fresh high-accuracy 3D fix
      const route = trackedRouteRef.current;
      const started = trailStartedAtRef.current;
      if (
        acceptedAlt &&
        trackingActiveRef.current &&
        route &&
        started &&
        !isCalibratedRef.current &&
        !autoCalDoneRef.current &&
        Date.now() - started.getTime() <= AUTO_CALIBRATION_WINDOW_MS
      ) {
        const cal = evaluateTrailheadCalibration({
          sample: incoming,
          trailheadLat: route.trailhead.latitude,
          trailheadLon: route.trailhead.longitude,
          trailheadElevationM: route.trailhead.elevationMeters,
          routeShortLabel: route.shortLabel,
          platform: TRACKING_PLATFORM,
          mode: 'auto',
          nowMs: Date.now(),
        });
        if (cal.ok && cal.offsetM !== undefined) {
          const delta = cal.offsetM - currentOffset;
          currentOffset = cal.offsetM;
          altitudeOffsetRef.current = cal.offsetM;
          isCalibratedRef.current = true;
          autoCalDoneRef.current = true;
          setAltitudeOffset(cal.offsetM);
          setIsCalibrated(true);
          if (recordedTrackRef.current && delta !== 0) {
            const shifted: RecordedTrack = {
              ...recordedTrackRef.current,
              points: shiftRecordedTrackElevations(recordedTrackRef.current.points, delta),
            };
            recordedTrackRef.current = shifted;
            setRecordedTrack(shifted);
            void saveRecordedTrack(shifted);
          }
        }
      }
    }

    // Append filtered breadcrumb to the live recorded track
    const activeTrack = recordedTrackRef.current;
    if (trackingActiveRef.current && activeTrack) {
      const nextPoints = buildNextTrackPoints(
        activeTrack.points,
        incoming,
        currentOffset,
        TRACKING_PLATFORM
      );
      if (nextPoints !== activeTrack.points) {
        const updatedTrack: RecordedTrack = {
          ...activeTrack,
          points: nextPoints,
        };
        recordedTrackRef.current = updatedTrack;
        setRecordedTrack(updatedTrack);
        void saveRecordedTrack(updatedTrack);
      }
    }
  }, []);

  const stopForegroundWatcher = useCallback(() => {
    clearForegroundWatchdog();
    if (watcherRef.current) {
      watcherRef.current.remove();
      watcherRef.current = null;
    }
  }, [clearForegroundWatchdog]);

  const attachForegroundWatcher = useCallback(
    async (route: ActivityRoute | null) => {
      stopForegroundWatcher();
      const tuning = getLocationTuning(route);
      watcherRef.current = await Location.watchPositionAsync(
        {
          accuracy: tuning.accuracy,
          timeInterval: tuning.timeInterval,
          distanceInterval: tuning.distanceInterval,
        },
        (loc) => {
          ingestSample({
            lat: loc.coords.latitude,
            lon: loc.coords.longitude,
            alt: loc.coords.altitude,
            accuracy: loc.coords.accuracy,
            altitudeAccuracy: loc.coords.altitudeAccuracy ?? null,
            timestamp: loc.timestamp ?? Date.now(),
          });
        }
      );
    },
    [ingestSample, stopForegroundWatcher]
  );

  const startBackgroundUpdates = useCallback(async (route: ActivityRoute): Promise<boolean> => {
    if (Platform.OS === 'web') return false;
    const tuning = getLocationTuning(route);
    try {
      let bg = await Location.getBackgroundPermissionsAsync();
      if (bg.status !== 'granted') {
        const alreadyAsked = await AsyncStorage.getItem(ASKED_BG_LOCATION_KEY);
        if (alreadyAsked !== 'true') {
          await AsyncStorage.setItem(ASKED_BG_LOCATION_KEY, 'true');
          bg = await Location.requestBackgroundPermissionsAsync();
        }
      }
      if (bg.status === 'granted') {
        await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
          accuracy: tuning.accuracy,
          timeInterval: tuning.timeInterval,
          distanceInterval: tuning.distanceInterval,
          activityType: Location.ActivityType.Fitness,
          pausesUpdatesAutomatically: false,
          foregroundService: {
            notificationTitle: `Tracking ${route.shortLabel}`,
            notificationBody: 'TO Guides is monitoring elevation and recording your GPX track.',
            notificationColor: colors.accent,
          },
        });
        backgroundServiceActiveRef.current = true;
        setBackgroundServiceActive(true);
        return true;
      }
      backgroundServiceActiveRef.current = false;
      setBackgroundServiceActive(false);
      return false;
    } catch {
      backgroundServiceActiveRef.current = false;
      setBackgroundServiceActive(false);
      return false;
    }
  }, []);

  const requestFreshLiveFix = useCallback(async (): Promise<TrackingSample | null> => {
    try {
      const fresh = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.BestForNavigation,
      });
      if (!fresh) return null;
      const s: TrackingSample = {
        lat: fresh.coords.latitude,
        lon: fresh.coords.longitude,
        alt: fresh.coords.altitude,
        accuracy: fresh.coords.accuracy,
        altitudeAccuracy: fresh.coords.altitudeAccuracy ?? null,
        timestamp: fresh.timestamp ?? Date.now(),
      };
      if (trackingActiveRef.current) {
        ingestSample(s);
      }
      return s;
    } catch {
      return null;
    }
  }, [ingestSample]);

  const scheduleForegroundWatchdog = useCallback(() => {
    clearForegroundWatchdog();
    if (!trackingActiveRef.current || Platform.OS === 'web') return;
    const armTime = Date.now();
    watchdogTimerRef.current = setTimeout(() => {
      watchdogTimerRef.current = null;
      if (!trackingActiveRef.current || AppState.currentState !== 'active') return;
      // If background service delivered no updates while screen is active, attach foreground fallback
      if (lastReceivedAtRef.current < armTime && !watcherRef.current) {
        void attachForegroundWatcher(trackedRouteRef.current).catch(() => {});
      }
    }, FOREGROUND_WATCHDOG_MS);
  }, [attachForegroundWatcher, clearForegroundWatchdog]);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const [session, lastSample, storedTrack, storedCompleted] = await Promise.all([
        loadTrackingSession(),
        loadLastTrackingSample(),
        loadRecordedTrack(),
        loadLastCompletedTrack(),
      ]);
      if (!mounted) return;

      if (storedCompleted) {
        setLastCompletedTrack(storedCompleted);
      }

      if (lastSample) {
        sampleRef.current = lastSample;
        setSample(lastSample);
        const validAlt = extractValidRawAltitudeM(lastSample, TRACKING_PLATFORM);
        if (validAlt !== null) {
          const restoredFilter = updateAltitudeFilter(createInitialAltitudeFilterState(), {
            lat: lastSample.lat,
            lon: lastSample.lon,
            rawAltM: validAlt,
            timestamp: lastSample.timestamp,
            altitudeAccuracy: lastSample.altitudeAccuracy ?? null,
          });
          altitudeFilterRef.current = restoredFilter;
          setFilteredRawAltM(restoredFilter.filteredRawAltM);
        }
      }

      if (session) {
        const started = new Date(session.trailStartedAtIso);
        const validStart = Number.isNaN(started.getTime()) ? new Date() : started;
        const route = getRouteById(session.routeId);
        const sanitized = sanitizePersistedAltitudeOffset(
          session.altitudeOffset,
          session.isCalibrated,
          TRACKING_PLATFORM
        );

        setTrackedRouteId(session.routeId);
        setTrailStartedAt(validStart);
        setAltitudeOffset(sanitized.altitudeOffset);
        setIsCalibrated(sanitized.isCalibrated);
        altitudeOffsetRef.current = sanitized.altitudeOffset;
        isCalibratedRef.current = sanitized.isCalibrated;
        autoCalDoneRef.current = sanitized.isCalibrated;
        setAutoGatesReached(isoMapToDates(session.autoGatesReached));
        setManualGatesReached(isoMapToDates(session.manualGatesReached));
        const restoredReturning = Boolean(session.isReturning);
        setIsReturning(restoredReturning);
        if (restoredReturning && session.returnStartedAtIso) {
          const retDate = new Date(session.returnStartedAtIso);
          setReturnStartedAt(Number.isNaN(retDate.getTime()) ? new Date() : retDate);
        } else {
          setReturnStartedAt(null);
        }
        setTurnaroundDistanceKm(
          typeof session.turnaroundDistanceKm === 'number'
            ? session.turnaroundDistanceKm
            : null
        );
        setTurnaroundElevationM(
          typeof session.turnaroundElevationM === 'number'
            ? session.turnaroundElevationM
            : null
        );

        const initialTrack: RecordedTrack | null =
          storedTrack && storedTrack.routeId === session.routeId
            ? storedTrack
            : route
              ? {
                  routeId: route.id,
                  routeName: route.name,
                  routeShortLabel: route.shortLabel,
                  category: route.category,
                  startedAtIso: validStart.toISOString(),
                  endedAtIso: null,
                  points: [],
                }
              : null;
        if (initialTrack) {
          recordedTrackRef.current = initialTrack;
          setRecordedTrack(initialTrack);
        }

        trackingActiveRef.current = true;
        setTrackingActive(true);

        // Run a single GPS stream: restart background service if Android killed it,
        // otherwise use foreground fallback, and grab one fresh fix right away.
        try {
          let isBgRunning = false;
          if (Platform.OS !== 'web') {
            isBgRunning = await Location.hasStartedLocationUpdatesAsync(
              BACKGROUND_LOCATION_TASK
            );
            if (!isBgRunning && route) {
              isBgRunning = await startBackgroundUpdates(route);
            } else if (mounted) {
              backgroundServiceActiveRef.current = isBgRunning;
              setBackgroundServiceActive(isBgRunning);
            }
          }
          if (!isBgRunning) {
            await attachForegroundWatcher(route);
          } else {
            scheduleForegroundWatchdog();
          }
        } catch {
          try {
            await attachForegroundWatcher(route);
          } catch {}
        }

        void requestFreshLiveFix();
      }
    })();

    const unsub = subscribeBackgroundSamples((incoming) => {
      ingestSample(incoming);
    });

    // Re-sync breadcrumbs & latest sample on resume, verify BG service is alive, and get a fresh live fix
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      const active = nextState === 'active';
      setIsAppActive(active);

      if (active) {
        setNowMs(Date.now());
        if (trackingActiveRef.current) {
          void Promise.all([loadRecordedTrack(), loadLastTrackingSample()]).then(
            ([stored, latestBgSample]) => {
              if (!trackingActiveRef.current) return;
              if (stored) {
                const merged = mergeRecordedTracks(recordedTrackRef.current, stored);
                if (
                  merged &&
                  merged.points.length !== (recordedTrackRef.current?.points.length ?? 0)
                ) {
                  recordedTrackRef.current = merged;
                  setRecordedTrack(merged);
                }
              }
              if (
                latestBgSample &&
                (!sampleRef.current || latestBgSample.timestamp > sampleRef.current.timestamp)
              ) {
                ingestSample(latestBgSample);
              }
            }
          );

          // Immediately refresh live elevation & position on unlock
          void requestFreshLiveFix();

          if (Platform.OS !== 'web') {
            void Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK)
              .then(async (running) => {
                if (!trackingActiveRef.current) return;
                if (running) {
                  backgroundServiceActiveRef.current = true;
                  setBackgroundServiceActive(true);
                  scheduleForegroundWatchdog();
                } else {
                  const route = trackedRouteRef.current;
                  const restarted = route ? await startBackgroundUpdates(route) : false;
                  if (restarted) {
                    scheduleForegroundWatchdog();
                  } else if (!watcherRef.current) {
                    await attachForegroundWatcher(route);
                  }
                }
              })
              .catch(() => {
                if (!watcherRef.current) {
                  void attachForegroundWatcher(trackedRouteRef.current).catch(() => {});
                }
              });
          } else if (!watcherRef.current) {
            void attachForegroundWatcher(trackedRouteRef.current).catch(() => {});
          }
        }
      } else {
        // Release any foreground fallback watcher when locking the screen so BG service runs solo
        stopForegroundWatcher();
      }
    });

    return () => {
      mounted = false;
      unsub();
      appStateSub.remove();
      stopForegroundWatcher();
    };
  }, [
    attachForegroundWatcher,
    ingestSample,
    requestFreshLiveFix,
    scheduleForegroundWatchdog,
    startBackgroundUpdates,
    stopForegroundWatcher,
  ]);

  useEffect(() => {
    if (!trackingActive || !isAppActive) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [trackingActive, isAppActive]);

  useEffect(() => {
    if (!trackingActive || !trackedRouteId || !trailStartedAt) return;
    void saveTrackingSession({
      routeId: trackedRouteId,
      trailStartedAtIso: trailStartedAt.toISOString(),
      altitudeOffset,
      isCalibrated,
      autoGatesReached: datesMapToIso(autoGatesReached),
      manualGatesReached: datesMapToIso(manualGatesReached),
      isReturning,
      returnStartedAtIso: returnStartedAt ? returnStartedAt.toISOString() : null,
      turnaroundDistanceKm,
      turnaroundElevationM,
    });
  }, [
    trackingActive,
    trackedRouteId,
    trailStartedAt,
    altitudeOffset,
    isCalibrated,
    autoGatesReached,
    manualGatesReached,
    isReturning,
    returnStartedAt,
    turnaroundDistanceKm,
    turnaroundElevationM,
  ]);

  const rawAltitudeM = useMemo(() => {
    if (filteredRawAltM !== null) return Math.round(filteredRawAltM);
    const valid = extractValidRawAltitudeM(sample, TRACKING_PLATFORM);
    return valid !== null ? Math.round(valid) : null;
  }, [filteredRawAltM, sample]);

  const effectiveAltitudeM = useMemo(() => {
    if (rawAltitudeM === null) return null;
    return Math.round(rawAltitudeM + altitudeOffset);
  }, [rawAltitudeM, altitudeOffset]);

  const trackMatch = useMemo(() => {
    if (!sample || !trackedRoute || trackedRoute.track.length === 0) {
      return {
        distanceAlongTrackKm: 0,
        distanceOffRouteMeters: null as number | null,
        nearestTrackEleM: null as number | null,
      };
    }

    const matched = matchPointToTrack(
      sample.lat,
      sample.lon,
      trackedRoute.track,
      trackedRoute.trailhead.elevationMeters
    );

    return {
      distanceAlongTrackKm: matched.distanceAlongTrackKm,
      distanceOffRouteMeters: matched.distanceOffRouteMeters,
      nearestTrackEleM: matched.nearestTrackEleM,
    };
  }, [sample, trackedRoute]);

  // Only trust nearestTrackEleM as a return-pacing fallback when genuinely ON the standard track
  const onStandardTrack =
    trackMatch.distanceOffRouteMeters !== null && trackMatch.distanceOffRouteMeters <= 120;
  const pacingElevationM =
    effectiveAltitudeM ?? (onStandardTrack ? trackMatch.nearestTrackEleM : null);

  useEffect(() => {
    if (!trackingActive || isReturning || !sample || !trackedRoute) return;

    // Ignore low-accuracy fixes for automatic gate detection
    if (sample.accuracy !== null && sample.accuracy > 50) return;

    const nearRoute =
      trackMatch.distanceOffRouteMeters === null || trackMatch.distanceOffRouteMeters <= 400;

    // For mountain elevation routes, allow alternate routes on the same mountain (within 3.5 km),
    // but ONLY evaluate using real filtered GPS elevation — never nearestTrackEleM!
    const distFromTrailheadKm = haversineKm(
      sample.lat,
      sample.lon,
      trackedRoute.trailhead.latitude,
      trackedRoute.trailhead.longitude
    );
    const distFromSummitKm = trackedRoute.summit
      ? haversineKm(
          sample.lat,
          sample.lon,
          trackedRoute.summit.latitude,
          trackedRoute.summit.longitude
        )
      : distFromTrailheadKm;
    const onMountain = Math.min(distFromTrailheadKm, distFromSummitKm) <= 3.5;

    for (const gate of trackedRoute.gates) {
      if (autoGatesReached[gate.id] || manualGatesReached[gate.id]) continue;

      let meetsCondition = false;
      let requiredStreak = ELEVATION_GATE_STREAK_REQUIRED;

      if (trackedRoute.trackingMode === 'distance') {
        requiredStreak = DISTANCE_GATE_STREAK_REQUIRED;
        if (nearRoute) {
          const targetDist = gate.targetDistanceKm ?? trackedRoute.totalDistanceKm;
          if (gate.lat !== undefined && gate.lon !== undefined) {
            const distToGateM = haversineKm(sample.lat, sample.lon, gate.lat, gate.lon) * 1000;
            if (distToGateM <= 180) meetsCondition = true;
          }
          if (trackMatch.distanceAlongTrackKm >= targetDist - 0.2) meetsCondition = true;
        }
      } else if (trackedRoute.trackingMode === 'elevation') {
        if (onMountain && effectiveAltitudeM !== null) {
          const bufferM = gate.isTurnaround ? 10 : 0;
          if (effectiveAltitudeM >= gate.targetElevationMeters - bufferM) {
            meetsCondition = true;
          }
        }
      }

      if (meetsCondition) {
        const nextStreak = (gateStreakRef.current[gate.id] ?? 0) + 1;
        gateStreakRef.current[gate.id] = nextStreak;
        if (nextStreak >= requiredStreak) {
          setAutoGatesReached((prev) => ({ ...prev, [gate.id]: new Date() }));
        }
      } else {
        gateStreakRef.current[gate.id] = 0;
      }
    }
  }, [
    trackingActive,
    isReturning,
    sample,
    trackedRoute,
    trackMatch,
    effectiveAltitudeM,
    autoGatesReached,
    manualGatesReached,
  ]);

  const startTracking = useCallback(
    async (route: ActivityRoute) => {
      setGpsError(null);

      // Check foreground permission first without prompting if already granted
      let fg = await Location.getForegroundPermissionsAsync();
      if (fg.status !== 'granted') {
        fg = await Location.requestForegroundPermissionsAsync();
      }
      if (fg.status !== 'granted') {
        setGpsError('Location permission denied.');
        return;
      }

      const startNow = new Date();
      altitudeFilterRef.current = createInitialAltitudeFilterState();
      gateStreakRef.current = {};
      autoCalDoneRef.current = false;
      lastReceivedAtRef.current = 0;

      const freshTrack: RecordedTrack = {
        routeId: route.id,
        routeName: route.name,
        routeShortLabel: route.shortLabel,
        category: route.category,
        startedAtIso: startNow.toISOString(),
        endedAtIso: null,
        points: [],
      };

      trackedRouteRef.current = route;
      trailStartedAtRef.current = startNow;
      altitudeOffsetRef.current = DEFAULT_GEOID_OFFSET_M;
      isCalibratedRef.current = false;
      recordedTrackRef.current = freshTrack;
      sampleRef.current = null;
      trackingActiveRef.current = true;

      setTrackedRouteId(route.id);
      setTrailStartedAt(startNow);
      setNowMs(startNow.getTime());
      setFilteredRawAltM(null);
      setSample(null);
      setAutoGatesReached({});
      setManualGatesReached({});
      setIsReturning(false);
      setReturnStartedAt(null);
      setTurnaroundDistanceKm(null);
      setTurnaroundElevationM(null);
      setIsCalibrated(false);
      setAltitudeOffset(DEFAULT_GEOID_OFFSET_M);
      setRecordedTrack(freshTrack);
      setTrackingActive(true);
      void saveRecordedTrack(freshTrack);

      // 1. Prefer a single continuous BestForNavigation background GPS stream (no deferred batching!)
      stopForegroundWatcher();
      const bgStarted = await startBackgroundUpdates(route);

      // 2. Fallback to foreground watcher on web or if background location permission wasn't granted
      if (!bgStarted) {
        try {
          await attachForegroundWatcher(route);
        } catch (err) {
          trackingActiveRef.current = false;
          setTrackingActive(false);
          setGpsError(err instanceof Error ? err.message : 'Unable to start GPS.');
          return;
        }
      } else {
        scheduleForegroundWatchdog();
      }

      // 3. Request one FRESH high-accuracy 3D fix right away
      await requestFreshLiveFix();
    },
    [
      attachForegroundWatcher,
      requestFreshLiveFix,
      scheduleForegroundWatchdog,
      startBackgroundUpdates,
      stopForegroundWatcher,
    ]
  );

  const stopTracking = useCallback(async () => {
    stopForegroundWatcher();
    if (Platform.OS !== 'web') {
      try {
        const started = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
        if (started) {
          await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
        }
      } catch {}
    }

    // Preserve the recorded activity track (merged with any background-captured points) so it can be exported as GPX
    try {
      const storedBgTrack = await loadRecordedTrack();
      const merged = mergeRecordedTracks(recordedTrackRef.current, storedBgTrack);
      if (merged && merged.points.length >= 2) {
        const finalized: RecordedTrack = {
          ...merged,
          endedAtIso: new Date().toISOString(),
        };
        setLastCompletedTrack(finalized);
        await saveLastCompletedTrack(finalized);
      }
    } catch {}

    altitudeFilterRef.current = createInitialAltitudeFilterState();
    gateStreakRef.current = {};
    autoCalDoneRef.current = false;
    lastReceivedAtRef.current = 0;
    sampleRef.current = null;
    trackingActiveRef.current = false;
    backgroundServiceActiveRef.current = false;
    trackedRouteRef.current = null;
    trailStartedAtRef.current = null;
    recordedTrackRef.current = null;

    setBackgroundServiceActive(false);
    setTrackingActive(false);
    setTrackedRouteId(null);
    setTrailStartedAt(null);
    setFilteredRawAltM(null);
    setRecordedTrack(null);
    setAutoGatesReached({});
    setManualGatesReached({});
    setIsReturning(false);
    setReturnStartedAt(null);
    setTurnaroundDistanceKm(null);
    setTurnaroundElevationM(null);
    await Promise.all([clearTrackingSession(), clearRecordedTrack()]);
  }, [stopForegroundWatcher]);

  const startReturnNow = useCallback(() => {
    if (!trackingActive || !trackedRoute) return;
    const nowDate = new Date();
    setIsReturning(true);
    setReturnStartedAt(nowDate);
    setNowMs(nowDate.getTime());

    const capturedDist =
      trackMatch.distanceAlongTrackKm > 0.1
        ? Number(trackMatch.distanceAlongTrackKm.toFixed(2))
        : null;
    setTurnaroundDistanceKm(capturedDist);

    const capturedEle =
      pacingElevationM !== null && pacingElevationM > trackedRoute.trailhead.elevationMeters + 15
        ? Math.round(pacingElevationM)
        : null;
    setTurnaroundElevationM(capturedEle);
  }, [trackingActive, trackedRoute, trackMatch.distanceAlongTrackKm, pacingElevationM]);

  const cancelReturnMode = useCallback(() => {
    setIsReturning(false);
    setReturnStartedAt(null);
    setTurnaroundDistanceKm(null);
    setTurnaroundElevationM(null);
  }, []);

  const calibrateAtParking = useCallback(
    async (route: ActivityRoute): Promise<CalibrationCheckResult> => {
      let currentSample = sampleRef.current;
      const currentRawAlt = extractValidRawAltitudeM(currentSample, TRACKING_PLATFORM);
      const isStale = !currentSample || Date.now() - currentSample.timestamp > 10_000;

      // Always grab a fresh BestForNavigation 3D fix if our last sample is stale or lacked altitude
      if (isStale || currentRawAlt === null) {
        const fresh = await requestFreshLiveFix();
        if (fresh) {
          currentSample = fresh;
        }
      }

      const freshRawAlt = extractValidRawAltitudeM(currentSample, TRACKING_PLATFORM);
      const bestAlt = freshRawAlt ?? altitudeFilterRef.current.filteredRawAltM;
      const calibrationSample: TrackingSample | null =
        currentSample && bestAlt !== null ? { ...currentSample, alt: bestAlt } : currentSample;

      const result = evaluateTrailheadCalibration({
        sample: calibrationSample,
        trailheadLat: route.trailhead.latitude,
        trailheadLon: route.trailhead.longitude,
        trailheadElevationM: route.trailhead.elevationMeters,
        routeShortLabel: route.shortLabel,
        platform: TRACKING_PLATFORM,
        mode: 'manual',
        nowMs: Date.now(),
      });

      if (!result.ok || result.offsetM === undefined) {
        return result;
      }

      const prevOffset = altitudeOffsetRef.current;
      const delta = result.offsetM - prevOffset;
      altitudeOffsetRef.current = result.offsetM;
      isCalibratedRef.current = true;
      autoCalDoneRef.current = true;
      setAltitudeOffset(result.offsetM);
      setIsCalibrated(true);

      if (recordedTrackRef.current && delta !== 0) {
        const shifted: RecordedTrack = {
          ...recordedTrackRef.current,
          points: shiftRecordedTrackElevations(recordedTrackRef.current.points, delta),
        };
        recordedTrackRef.current = shifted;
        setRecordedTrack(shifted);
        void saveRecordedTrack(shifted);
      }

      return result;
    },
    [requestFreshLiveFix]
  );

  const resetAltitudeCalibration = useCallback(() => {
    const prevOffset = altitudeOffsetRef.current;
    const delta = DEFAULT_GEOID_OFFSET_M - prevOffset;
    altitudeOffsetRef.current = DEFAULT_GEOID_OFFSET_M;
    isCalibratedRef.current = false;
    autoCalDoneRef.current = true; // Do not immediately re-auto-calibrate after manual reset
    setAltitudeOffset(DEFAULT_GEOID_OFFSET_M);
    setIsCalibrated(false);

    if (recordedTrackRef.current && delta !== 0) {
      const shifted: RecordedTrack = {
        ...recordedTrackRef.current,
        points: shiftRecordedTrackElevations(recordedTrackRef.current.points, delta),
      };
      recordedTrackRef.current = shifted;
      setRecordedTrack(shifted);
      void saveRecordedTrack(shifted);
    }
  }, []);

  const clearLastCompletedTrack = useCallback(async () => {
    setLastCompletedTrack(null);
    await clearStoredLastCompletedTrack();
  }, []);

  const toggleManualGate = useCallback((gateId: string) => {
    setManualGatesReached((prev) => {
      const next = { ...prev };
      if (next[gateId]) {
        delete next[gateId];
      } else {
        next[gateId] = new Date();
      }
      return next;
    });
  }, []);

  const elapsedSeconds = useMemo(() => {
    if (!trackingActive || !trailStartedAt) return 0;
    return Math.max(0, Math.floor((nowMs - trailStartedAt.getTime()) / 1000));
  }, [trackingActive, trailStartedAt, nowMs]);

  const recordedStats = useMemo(() => summarizeRecordedTrack(recordedTrack), [recordedTrack]);

  const progressPct = useMemo(() => {
    if (!trackingActive || !trackedRoute) return 0;
    if (trackedRoute.trackingMode === 'distance') {
      const maxDist = Math.max(0.5, trackedRoute.totalDistanceKm);
      return Math.round(
        Math.min(100, Math.max(0, (trackMatch.distanceAlongTrackKm / maxDist) * 100))
      );
    }
    const startEle = trackedRoute.trailhead.elevationMeters;
    const topEle = trackedRoute.summit?.elevationMeters ?? startEle;
    const span = Math.max(1, topEle - startEle);
    const curEle = effectiveAltitudeM ?? startEle;
    return Math.round(Math.min(100, Math.max(0, ((curEle - startEle) / span) * 100)));
  }, [trackingActive, trackedRoute, trackMatch.distanceAlongTrackKm, effectiveAltitudeM]);

  const returnProgressPct = useMemo(() => {
    if (!trackingActive || !trackedRoute || !isReturning) return 0;
    return calculateReturnProgress({
      trackingMode: trackedRoute.trackingMode,
      trailheadElevationM: trackedRoute.trailhead.elevationMeters,
      summitElevationM: trackedRoute.summit?.elevationMeters ?? null,
      totalDistanceKm: trackedRoute.totalDistanceKm,
      turnaroundDistanceKm,
      turnaroundElevationM,
      currentDistanceKm: trackMatch.distanceAlongTrackKm,
      currentElevationM: pacingElevationM,
    }).progressPct;
  }, [
    trackingActive,
    trackedRoute,
    isReturning,
    turnaroundDistanceKm,
    turnaroundElevationM,
    trackMatch.distanceAlongTrackKm,
    pacingElevationM,
  ]);

  const getReturnEta = useCallback(
    (route: ActivityRoute, tourEndMinutes: number | null, now: Date): ReturnEtaEstimate | null => {
      if (!trackingActive || trackedRouteId !== route.id || !isReturning || !returnStartedAt) {
        return null;
      }
      return estimateReturnEta({
        trackingMode: route.trackingMode,
        trailheadElevationM: route.trailhead.elevationMeters,
        summitElevationM: route.summit?.elevationMeters ?? null,
        totalDistanceKm: route.totalDistanceKm,
        backAtParkingBeforeEndMinutes: route.backAtParkingBeforeEndMinutes ?? 0,
        turnaroundDistanceKm,
        turnaroundElevationM,
        currentDistanceKm: trackMatch.distanceAlongTrackKm,
        currentElevationM: pacingElevationM,
        trailStartedAt,
        returnStartedAt,
        now,
        tourEndMinutes,
      });
    },
    [
      trackingActive,
      trackedRouteId,
      isReturning,
      returnStartedAt,
      turnaroundDistanceKm,
      turnaroundElevationM,
      trackMatch.distanceAlongTrackKm,
      pacingElevationM,
      trailStartedAt,
    ]
  );

  const evaluateGatesForRoute = useCallback(
    (route: ActivityRoute, tourStartMinutes: number | null, now: Date) => {
      const activeForThisRoute = trackingActive && trackedRouteId === route.id;

      let anchorStart: Date | null = null;
      let isProjectedStart = true;

      if (activeForThisRoute && trailStartedAt) {
        anchorStart = trailStartedAt;
        isProjectedStart = false;
      } else if (tourStartMinutes !== null) {
        const trailStartMin = tourStartMinutes + route.driveMinutesEachWay;
        const d = new Date(now);
        d.setHours(Math.floor(trailStartMin / 60), trailStartMin % 60, 0, 0);
        anchorStart = d;
        isProjectedStart = true;
      }

      const gates: GateEvaluation[] = route.gates.map((gate) => {
        const targetClockTime = anchorStart
          ? new Date(anchorStart.getTime() + gate.offsetMinutes * 60000)
          : null;

        const reachedAt = activeForThisRoute
          ? manualGatesReached[gate.id] ?? autoGatesReached[gate.id] ?? null
          : null;

        let status: GatePaceStatus = 'upcoming';
        let deltaMinutes: number | null = null;

        if (reachedAt) {
          status = 'reached';
          if (targetClockTime) {
            deltaMinutes = Math.round(
              (reachedAt.getTime() - targetClockTime.getTime()) / 60000
            );
          }
        } else if (targetClockTime) {
          const diffMin = Math.round((now.getTime() - targetClockTime.getTime()) / 60000);
          if (diffMin >= 0) {
            status = gate.isTurnaround ? 'turnaround_now' : 'late';
            deltaMinutes = diffMin;
          } else {
            deltaMinutes = diffMin;
          }
        }

        let remainingText = '';
        if (reachedAt) {
          remainingText = 'Reached';
        } else if (route.trackingMode === 'distance') {
          const targetKm = gate.targetDistanceKm ?? route.totalDistanceKm;
          const left = Math.max(0, targetKm - trackMatch.distanceAlongTrackKm);
          remainingText = activeForThisRoute
            ? `${left.toFixed(1)} km left`
            : `${targetKm.toFixed(1)} km (${gate.targetElevationMeters}m)`;
        } else {
          const curEle =
            activeForThisRoute && effectiveAltitudeM !== null
              ? effectiveAltitudeM
              : route.trailhead.elevationMeters;
          const leftM = Math.max(0, gate.targetElevationMeters - curEle);
          remainingText = activeForThisRoute
            ? `+${leftM} m climb left`
            : `${gate.targetElevationMeters} m`;
        }

        return {
          gate,
          targetClockTime,
          reachedAt,
          status,
          deltaMinutes,
          remainingText,
        };
      });

      return { gates, isProjectedStart };
    },
    [
      trackingActive,
      trackedRouteId,
      trailStartedAt,
      manualGatesReached,
      autoGatesReached,
      trackMatch.distanceAlongTrackKm,
      effectiveAltitudeM,
    ]
  );

  const value: TrackingContextValue = {
    trackingActive,
    backgroundServiceActive,
    trackedRoute,
    gpsError,
    rawAltitudeM,
    effectiveAltitudeM,
    altitudeOffsetM: altitudeOffset,
    isCalibrated,
    accuracyMeters:
      sample?.accuracy !== null && sample?.accuracy !== undefined
        ? Math.round(sample.accuracy)
        : null,
    distanceAlongTrackKm: trackMatch.distanceAlongTrackKm,
    distanceOffRouteMeters: trackMatch.distanceOffRouteMeters,
    trailStartedAt,
    elapsedSeconds,
    progressPct,
    isReturning,
    returnStartedAt,
    turnaroundDistanceKm,
    turnaroundElevationM,
    returnProgressPct,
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
  };

  return <TrackingContext.Provider value={value}>{children}</TrackingContext.Provider>;
}

export function useTracking(): TrackingContextValue {
  const ctx = useContext(TrackingContext);
  if (!ctx) {
    throw new Error('useTracking must be used inside TrackingProvider');
  }
  return ctx;
}
