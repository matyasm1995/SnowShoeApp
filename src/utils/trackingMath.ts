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

  // Physical bounds for Tromsø coastal/mountain tours
  if (alt < -50 || alt > 2500) return null;

  // Reject coarse horizontal fixes (cell/Wi-Fi fixes have bogus or zero altitude)
  if (accuracy !== null && accuracy !== undefined && (!Number.isFinite(accuracy) || accuracy > 60)) {
    return null;
  }

  // iOS reports negative altitudeAccuracy when altitude is invalid
  if (altitudeAccuracy !== null && altitudeAccuracy !== undefined) {
    if (!Number.isFinite(altitudeAccuracy) || altitudeAccuracy < 0 || altitudeAccuracy > 50) {
      return null;
    }
  }

  // Android FusedLocationProvider returns literal 0.0 when hasAltitude() is false.
  // In Tromsø, sea level is ~+31.5 m WGS84, so 0.0 m on Android/Web is 31.5 m underwater.
  if (Math.abs(alt) < 0.01) {
    if (platform !== 'ios') {
      return null;
    }
    // On iOS, only accept 0.0 m if vertical & horizontal accuracy confirm a genuine sea-level lock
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

export interface AltitudeWindowEntry {
  rawAltM: number;
  timestamp: number;
}

const MAX_ALTITUDE_WINDOW = 5;
const ALTITUDE_WINDOW_MAX_AGE_MS = 180_000;

export function pushAltitudeSample(
  window: readonly AltitudeWindowEntry[],
  rawAltM: number,
  timestamp: number
): AltitudeWindowEntry[] {
  const cutoff = timestamp - ALTITUDE_WINDOW_MAX_AGE_MS;
  const recent = window.filter((entry) => entry.timestamp >= cutoff && entry.timestamp <= timestamp);
  const next = [...recent, { rawAltM, timestamp }];
  return next.slice(-MAX_ALTITUDE_WINDOW);
}

/**
 * Computes a median-filtered raw altitude to reject single-sample multipath GPS spikes.
 */
export function computeMedianAltitudeM(window: readonly AltitudeWindowEntry[]): number | null {
  if (window.length === 0) return null;
  const sorted = window.map((e) => e.rawAltM).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid]!;
  }
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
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
 * filtering out coarse fixes, duplicate timestamps, and teleport glitches.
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
  const ele = rawAlt !== null ? Math.round(rawAlt + altitudeOffsetM) : null;
  const ts = Number.isFinite(sample.timestamp) ? Math.round(sample.timestamp) : Date.now();

  const candidate: RecordedTrackPoint = {
    lat: Math.round(sample.lat * 1e6) / 1e6,
    lon: Math.round(sample.lon * 1e6) / 1e6,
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
