import { haversineKm, type TourCategory } from '../data/routes';

export type TrackingPlatform = 'ios' | 'android' | 'web';

export interface TrackingSample {
  lat: number;
  lon: number;
  alt: number | null;
  accuracy: number | null;
  altitudeAccuracy?: number | null;
  timestamp: number;
}

export interface RecordedTrackPoint {
  lat: number;
  lon: number;
  /** Calibrated MSL altitude in meters, or null when unavailable */
  ele: number | null;
  /** Unix epoch timestamp in milliseconds */
  ts: number;
}

export interface RecordedTrack {
  routeId: string;
  routeName: string;
  routeShortLabel: string;
  category: TourCategory;
  startedAtIso: string;
  endedAtIso: string | null;
  points: RecordedTrackPoint[];
}

export interface RecordedTrackSummary {
  pointCount: number;
  distanceKm: number;
  elevationGainM: number;
  minEleM: number | null;
  maxEleM: number | null;
  durationSeconds: number;
}

/**
 * In Tromsø (~69.65°N, 18.45–19.0°E) the EGM96/EGM2008 geoid undulation is ~+31.5 m,
 * meaning WGS84 ellipsoid altitude (Android GNSS & Web Geolocation) reads ~32 m HIGHER
 * than orthometric altitude above mean sea level (MSL).
 * iOS CoreLocation already converts altitude to orthometric MSL internally.
 */
export const TROMSO_ANDROID_GEOID_OFFSET_M = -32;
export const TROMSO_IOS_GEOID_OFFSET_M = 0;

export function getDefaultGeoidOffsetM(platform: TrackingPlatform): number {
  return platform === 'ios' ? TROMSO_IOS_GEOID_OFFSET_M : TROMSO_ANDROID_GEOID_OFFSET_M;
}

/**
 * Plausible bounds for (knownTrailheadEleM - rawAltitudeM) when truly standing at a
 * Tromsø trailhead. Rejects Android's `altitude = 0` sentinel (which would yield +105 m
 * on Tverrfjellet) and prevents zeroing to a standard trailhead elevation from an
 * alternate start at a very different altitude.
 */
export function getValidCalibrationOffsetRange(platform: TrackingPlatform): {
  min: number;
  max: number;
} {
  if (platform === 'ios') {
    return { min: -40, max: 40 };
  }
  // Android / Web WGS84: expected ~-32 m, allow generous ±43 m GPS vertical variance
  return { min: -75, max: 15 };
}

export function isPlausibleCalibrationOffset(
  offsetM: number,
  platform: TrackingPlatform
): boolean {
  if (!Number.isFinite(offsetM)) return false;
  const { min, max } = getValidCalibrationOffsetRange(platform);
  return offsetM >= min && offsetM <= max;
}

/**
 * Sanitizes a persisted altitudeOffset (e.g. from an older buggy app version that saved
 * +105 m from an Android `altitude = 0` fix) back to the platform geoid default.
 */
export function sanitizePersistedAltitudeOffset(
  offsetM: number,
  isCalibrated: boolean,
  platform: TrackingPlatform
): { altitudeOffset: number; isCalibrated: boolean } {
  if (!isPlausibleCalibrationOffset(offsetM, platform)) {
    return {
      altitudeOffset: getDefaultGeoidOffsetM(platform),
      isCalibrated: false,
    };
  }
  return { altitudeOffset: Math.round(offsetM), isCalibrated };
}

/**
 * Extracts a trustworthy raw GPS altitude from a Location sample, returning null when
 * the reading is missing, coarse (network/cell fix), or Android's `0.0` sentinel for
 * "no 3D altitude available".
 */
export function extractValidRawAltitudeM(
  sample: TrackingSample | null,
  platform: TrackingPlatform
): number | null {
  if (!sample) return null;
  const { alt, accuracy, altitudeAccuracy } = sample;
  if (alt === null || alt === undefined || !Number.isFinite(alt)) return null;

  // Physical bounds for Tromsø coastal/mountain tours.
  // On Android/Web (WGS84), sea level in Tromsø is ~+31.5 m, so < 10 m WGS84 is >20 m underwater.
  const minRawAltM = platform === 'ios' ? -20 : 10;
  if (alt < minRawAltM || alt > 2500) return null;

  // Reject coarse horizontal fixes (cell/Wi-Fi fixes have bogus or stale altitude)
  if (accuracy !== null && accuracy !== undefined && (!Number.isFinite(accuracy) || accuracy > 50)) {
    return null;
  }

  // Reject missing/negative or overly coarse vertical accuracy (>30 m)
  if (altitudeAccuracy !== null && altitudeAccuracy !== undefined) {
    if (!Number.isFinite(altitudeAccuracy) || altitudeAccuracy < 0 || altitudeAccuracy > 30) {
      return null;
    }
  }

  // Android FusedLocationProvider returns literal 0.0 when hasAltitude() is false.
  if (Math.abs(alt) < 0.01) {
    if (platform !== 'ios') {
      return null;
    }
    const hasTightVertical =
      altitudeAccuracy !== null &&
      altitudeAccuracy !== undefined &&
      altitudeAccuracy > 0 &&
      altitudeAccuracy <= 15;
    const hasTightHorizontal = accuracy !== null && accuracy !== undefined && accuracy <= 20;
    if (!hasTightVertical || !hasTightHorizontal) {
      return null;
    }
  }

  return alt;
}

export interface AltitudePointRef {
  lat: number;
  lon: number;
  altM: number;
  timestamp: number;
}

/**
 * Checks whether an elevation change between two points is physically plausible for
 * hiking / snowshoeing / skiing / fatbiking, rejecting Android FLP fallback glitches
 * (e.g., sudden 100–400 m drops to a stale low-altitude cell/tile value).
 */
export function isPlausibleAltitudeTransition(
  prev: AltitudePointRef,
  next: AltitudePointRef
): boolean {
  const dtSec = Math.max(1, (next.timestamp - prev.timestamp) / 1000);
  const absDeltaAlt = Math.abs(next.altM - prev.altM);

  // Max vertical speed: 2.5 m/s (~900 m in 6 min) + 30 m GPS noise margin
  const maxByTime = 30 + 2.5 * dtSec;
  if (absDeltaAlt > maxByTime) {
    return false;
  }

  // For recent fixes (<= 3 min), also enforce slope plausibility (~50° max + noise margin)
  if (dtSec <= 180) {
    const horizDistM = haversineKm(prev.lat, prev.lon, next.lat, next.lon) * 1000;
    const maxBySlope = Math.max(45, 30 + 1.2 * horizDistM);
    if (absDeltaAlt > maxBySlope) {
      return false;
    }
  }

  return true;
}

export interface PendingAltitudeOutlier {
  rawAltM: number;
  lat: number;
  lon: number;
  timestamp: number;
  tightAccuracy: boolean;
}

export interface AltitudeFilterState {
  filteredRawAltM: number | null;
  lastLat: number | null;
  lastLon: number | null;
  lastRawAltM: number | null;
  lastTimestamp: number | null;
  pendingOutliers: PendingAltitudeOutlier[];
}

export function createInitialAltitudeFilterState(): AltitudeFilterState {
  return {
    filteredRawAltM: null,
    lastLat: null,
    lastLon: null,
    lastRawAltM: null,
    lastTimestamp: null,
    pendingOutliers: [],
  };
}

/**
 * Updates the live altitude filter using a responsive time-weighted EMA (virtually zero
 * climbing lag) protected by physical vertical-jump rejection and consensus recovery.
 */
export function updateAltitudeFilter(
  state: AltitudeFilterState,
  sample: {
    lat: number;
    lon: number;
    rawAltM: number;
    timestamp: number;
    altitudeAccuracy?: number | null;
  }
): AltitudeFilterState {
  const { lat, lon, rawAltM, timestamp, altitudeAccuracy } = sample;
  const tightAccuracy =
    altitudeAccuracy !== null &&
    altitudeAccuracy !== undefined &&
    altitudeAccuracy > 0 &&
    altitudeAccuracy <= 15;

  // First valid altitude sample initializes the filter immediately
  if (
    state.filteredRawAltM === null ||
    state.lastLat === null ||
    state.lastLon === null ||
    state.lastRawAltM === null ||
    state.lastTimestamp === null
  ) {
    return {
      filteredRawAltM: rawAltM,
      lastLat: lat,
      lastLon: lon,
      lastRawAltM: rawAltM,
      lastTimestamp: timestamp,
      pendingOutliers: [],
    };
  }

  // Ignore out-of-order older samples
  if (timestamp < state.lastTimestamp) {
    return state;
  }

  const plausible = isPlausibleAltitudeTransition(
    {
      lat: state.lastLat,
      lon: state.lastLon,
      altM: state.filteredRawAltM,
      timestamp: state.lastTimestamp,
    },
    { lat, lon, altM: rawAltM, timestamp }
  );

  if (!plausible) {
    // Hold rejected spike; if 2+ recent readings form a genuine varying 3D cluster
    // (recovering from a bogus startup lock), snap to the new altitude.
    const recentOutliers = state.pendingOutliers
      .filter((o) => timestamp - o.timestamp <= 120_000)
      .slice(-3);
    const nextPending = [
      ...recentOutliers,
      { rawAltM, lat, lon, timestamp, tightAccuracy },
    ];
    const cluster = nextPending.filter((o) => Math.abs(o.rawAltM - rawAltM) <= 25);
    const minC = Math.min(...cluster.map((o) => o.rawAltM));
    const maxC = Math.max(...cluster.map((o) => o.rawAltM));
    // Reject stuck identical fallback floats (e.g. repeated exact 12.0 m FLP values)
    const hasGenuineVariation = maxC - minC >= 0.5;

    if (cluster.length >= 2 && hasGenuineVariation) {
      const avgAlt = cluster.reduce((sum, o) => sum + o.rawAltM, 0) / cluster.length;
      return {
        filteredRawAltM: avgAlt,
        lastLat: lat,
        lastLon: lon,
        lastRawAltM: rawAltM,
        lastTimestamp: timestamp,
        pendingOutliers: [],
      };
    }

    return {
      ...state,
      pendingOutliers: nextPending,
    };
  }

  // Responsive time-weighted EMA (tau = 10s -> <1.5m lag during climbing, smooths jitter)
  const dtSec = Math.max(1, (timestamp - state.lastTimestamp) / 1000);
  let alpha = 1 - Math.exp(-dtSec / 10);
  alpha = Math.min(0.85, Math.max(0.35, alpha));
  if (tightAccuracy && alpha < 0.7) {
    alpha = 0.7;
  }

  const nextFiltered = state.filteredRawAltM + alpha * (rawAltM - state.filteredRawAltM);
  return {
    filteredRawAltM: nextFiltered,
    lastLat: lat,
    lastLon: lon,
    lastRawAltM: rawAltM,
    lastTimestamp: timestamp,
    pendingOutliers: [],
  };
}

export interface CalibrationCheckResult {
  ok: boolean;
  offsetM?: number;
  distanceFromTrailheadM?: number;
  reason?: string;
}

export function evaluateTrailheadCalibration(params: {
  sample: TrackingSample | null;
  trailheadLat: number;
  trailheadLon: number;
  trailheadElevationM: number;
  routeShortLabel: string;
  platform: TrackingPlatform;
  mode: 'auto' | 'manual';
  nowMs: number;
}): CalibrationCheckResult {
  const {
    sample,
    trailheadLat,
    trailheadLon,
    trailheadElevationM,
    routeShortLabel,
    platform,
    mode,
    nowMs,
  } = params;

  if (!sample) {
    return {
      ok: false,
      reason: 'Waiting for GPS fix before calibrating altitude.',
    };
  }

  // Reject stale cached fixes for auto-calibration
  if (mode === 'auto' && nowMs - sample.timestamp > 30_000) {
    return { ok: false, reason: 'GPS fix is stale.' };
  }

  const maxAccuracyM = mode === 'auto' ? 25 : 40;
  if (sample.accuracy === null || sample.accuracy === undefined || sample.accuracy > maxAccuracyM) {
    return {
      ok: false,
      reason: `GPS accuracy is too low (±${sample.accuracy ? Math.round(sample.accuracy) : '?'} m). Wait a few seconds outside and try again.`,
    };
  }

  const rawAlt = extractValidRawAltitudeM(sample, platform);
  if (rawAlt === null) {
    return {
      ok: false,
      reason: 'Waiting for a 3D GPS altitude lock. Step outside with clear sky and try again.',
    };
  }

  const distM = Math.round(haversineKm(sample.lat, sample.lon, trailheadLat, trailheadLon) * 1000);
  const maxTrailheadDistM = mode === 'auto' ? 200 : 400;
  if (distM > maxTrailheadDistM) {
    return {
      ok: false,
      distanceFromTrailheadM: distM,
      reason: `You are ${distM} m from the standard ${routeShortLabel} trailhead (${trailheadElevationM} m). If starting from another route or side, keep Geoid est. instead of zeroing to ${trailheadElevationM} m.`,
    };
  }

  const offsetM = Math.round(trailheadElevationM - rawAlt);
  if (!isPlausibleCalibrationOffset(offsetM, platform)) {
    return {
      ok: false,
      offsetM,
      distanceFromTrailheadM: distM,
      reason: `GPS altitude (${Math.round(rawAlt)} m) is too far from ${trailheadElevationM} m to calibrate safely. Keeping Geoid estimate.`,
    };
  }

  return {
    ok: true,
    offsetM,
    distanceFromTrailheadM: distM,
  };
}

const MAX_RECORDED_POINTS = 3000;
const MIN_POINT_DISTANCE_M = 8;
const HEARTBEAT_INTERVAL_MS = 30_000;
const HEARTBEAT_MIN_DISTANCE_M = 3;
const MAX_PLAUSIBLE_SPEED_MS = 35; // ~126 km/h teleport filter

/**
 * Decides whether a GPS sample should be appended to the recorded activity track,
 * filtering out coarse fixes, duplicate timestamps, impossible vertical glitches,
 * and teleport outliers.
 */
export function buildNextTrackPoints(
  existing: readonly RecordedTrackPoint[],
  sample: TrackingSample,
  altitudeOffsetM: number,
  platform: TrackingPlatform
): RecordedTrackPoint[] {
  if (!Number.isFinite(sample.lat) || !Number.isFinite(sample.lon)) {
    return existing as RecordedTrackPoint[];
  }
  if (sample.accuracy !== null && sample.accuracy !== undefined && sample.accuracy > 55) {
    return existing as RecordedTrackPoint[];
  }

  const rawAlt = extractValidRawAltitudeM(sample, platform);
  let ele = rawAlt !== null ? Math.round(rawAlt + altitudeOffsetM) : null;
  const ts = Number.isFinite(sample.timestamp) ? Math.round(sample.timestamp) : Date.now();

  const latRounded = Math.round(sample.lat * 1e6) / 1e6;
  const lonRounded = Math.round(sample.lon * 1e6) / 1e6;

  // Reject physically impossible vertical jumps (e.g. Android FLP dropping 448 m -> 12 m)
  if (ele !== null && existing.length > 0) {
    for (let i = existing.length - 1; i >= 0; i--) {
      const prevPt = existing[i]!;
      if (prevPt.ele !== null) {
        if (
          !isPlausibleAltitudeTransition(
            { lat: prevPt.lat, lon: prevPt.lon, altM: prevPt.ele, timestamp: prevPt.ts },
            { lat: latRounded, lon: lonRounded, altM: ele, timestamp: ts }
          )
        ) {
          ele = null;
        }
        break;
      }
    }
  }

  const candidate: RecordedTrackPoint = {
    lat: latRounded,
    lon: lonRounded,
    ele,
    ts,
  };

  if (existing.length === 0) {
    return [candidate];
  }

  const last = existing[existing.length - 1]!;
  if (candidate.ts <= last.ts) {
    return existing as RecordedTrackPoint[];
  }

  const distM = haversineKm(last.lat, last.lon, candidate.lat, candidate.lon) * 1000;
  const dtMs = candidate.ts - last.ts;
  const dtSec = dtMs / 1000;

  // Reject GPS teleport outliers
  if (dtSec > 0 && distM > 60 && distM / dtSec > MAX_PLAUSIBLE_SPEED_MS) {
    return existing as RecordedTrackPoint[];
  }

  const movedEnough = distM >= MIN_POINT_DISTANCE_M;
  const heartbeatMoved = dtMs >= HEARTBEAT_INTERVAL_MS && distM >= HEARTBEAT_MIN_DISTANCE_M;

  if (!movedEnough && !heartbeatMoved) {
    return existing as RecordedTrackPoint[];
  }

  const next = [...existing, candidate];
  if (next.length <= MAX_RECORDED_POINTS) {
    return next;
  }

  // Thin interior points if a very long tour exceeds MAX_RECORDED_POINTS
  const thinned: RecordedTrackPoint[] = [next[0]!];
  for (let i = 1; i < next.length - 1; i += 2) {
    thinned.push(next[i]!);
  }
  thinned.push(next[next.length - 1]!);
  return thinned;
}

/**
 * Re-adjusts elevations of points already recorded in the current session when
 * trailhead calibration shifts `altitudeOffsetM` by `deltaOffsetM`.
 */
export function shiftRecordedTrackElevations(
  points: readonly RecordedTrackPoint[],
  deltaOffsetM: number
): RecordedTrackPoint[] {
  if (!Number.isFinite(deltaOffsetM) || Math.round(deltaOffsetM) === 0) {
    return points as RecordedTrackPoint[];
  }
  const delta = Math.round(deltaOffsetM);
  return points.map((pt) => (pt.ele !== null ? { ...pt, ele: pt.ele + delta } : pt));
}

export function summarizeRecordedTrack(track: RecordedTrack | null): RecordedTrackSummary {
  if (!track || track.points.length === 0) {
    return {
      pointCount: 0,
      distanceKm: 0,
      elevationGainM: 0,
      minEleM: null,
      maxEleM: null,
      durationSeconds: 0,
    };
  }

  let distKm = 0;
  let gainM = 0;
  let minEleM: number | null = null;
  let maxEleM: number | null = null;
  let refEle: number | null = null;

  for (let i = 0; i < track.points.length; i++) {
    const pt = track.points[i]!;
    if (i > 0) {
      const prev = track.points[i - 1]!;
      distKm += haversineKm(prev.lat, prev.lon, pt.lat, pt.lon);
    }
    if (pt.ele !== null) {
      if (minEleM === null || pt.ele < minEleM) minEleM = pt.ele;
      if (maxEleM === null || pt.ele > maxEleM) maxEleM = pt.ele;
      if (refEle === null) {
        refEle = pt.ele;
      } else if (pt.ele - refEle >= 4) {
        gainM += pt.ele - refEle;
        refEle = pt.ele;
      } else if (refEle - pt.ele >= 4) {
        refEle = pt.ele;
      }
    }
  }

  const firstTs = track.points[0]!.ts;
  const lastTs = track.points[track.points.length - 1]!.ts;
  const durationSeconds = Math.max(0, Math.round((lastTs - firstTs) / 1000));

  return {
    pointCount: track.points.length,
    distanceKm: Math.round(distKm * 100) / 100,
    elevationGainM: Math.round(gainM),
    minEleM,
    maxEleM,
    durationSeconds,
  };
}
