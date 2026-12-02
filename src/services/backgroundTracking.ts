import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import {
  buildNextTrackPoints,
  getDefaultGeoidOffsetM,
  sanitizePersistedAltitudeOffset,
  type RecordedTrack,
  type RecordedTrackPoint,
  type TrackingPlatform,
  type TrackingSample,
} from '../utils/trackingMath';

export type { RecordedTrack, RecordedTrackPoint, TrackingSample };

export const BACKGROUND_LOCATION_TASK = 'arctic-guide-background-tracking';

const STORAGE_KEY_SESSION = 'tracking:session_v1';
const STORAGE_KEY_LAST_SAMPLE = 'tracking:last_sample_v1';
const STORAGE_KEY_RECORDED_TRACK = 'tracking:recorded_track_v1';
const STORAGE_KEY_LAST_COMPLETED_TRACK = 'tracking:last_completed_track_v1';

export interface PersistedTrackingSession {
  routeId: string;
  trailStartedAtIso: string;
  altitudeOffset: number;
  isCalibrated: boolean;
  autoGatesReached: Record<string, string>;
  manualGatesReached: Record<string, string>;
  isReturning?: boolean;
  returnStartedAtIso?: string | null;
  turnaroundDistanceKm?: number | null;
  turnaroundElevationM?: number | null;
}

type SampleListener = (sample: TrackingSample) => void;
const listeners = new Set<SampleListener>();

export function subscribeBackgroundSamples(listener: SampleListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getPlatform(): TrackingPlatform {
  if (Platform.OS === 'ios') return 'ios';
  if (Platform.OS === 'android') return 'android';
  return 'web';
}

function toSample(loc: Location.LocationObject): TrackingSample {
  return {
    lat: loc.coords.latitude,
    lon: loc.coords.longitude,
    alt: loc.coords.altitude,
    accuracy: loc.coords.accuracy,
    altitudeAccuracy: loc.coords.altitudeAccuracy ?? null,
    timestamp: loc.timestamp ?? Date.now(),
  };
}

if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(BACKGROUND_LOCATION_TASK)) {
  TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
    if (error || !data) return;

    const payload = data as { locations?: Location.LocationObject[] };
    const locs = payload.locations;
    if (!Array.isArray(locs) || locs.length === 0) return;

    const samples = locs
      .map(toSample)
      .sort((a, b) => a.timestamp - b.timestamp);
    const latest = samples[samples.length - 1];
    if (!latest) return;

    try {
      await AsyncStorage.setItem(STORAGE_KEY_LAST_SAMPLE, JSON.stringify(latest));
    } catch {}

    // Persist all batched background breadcrumbs so the recorded GPX track stays complete even when screen is locked
    try {
      const [sessionRaw, trackRaw] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEY_SESSION),
        AsyncStorage.getItem(STORAGE_KEY_RECORDED_TRACK),
      ]);
      if (trackRaw) {
        const track = JSON.parse(trackRaw) as RecordedTrack;
        const platform = getPlatform();
        let altitudeOffset = getDefaultGeoidOffsetM(platform);
        if (sessionRaw) {
          const session = JSON.parse(sessionRaw) as PersistedTrackingSession;
          altitudeOffset = sanitizePersistedAltitudeOffset(
            session.altitudeOffset,
            session.isCalibrated,
            platform
          ).altitudeOffset;
        }

        let points = Array.isArray(track.points) ? track.points : [];
        const prevLen = points.length;
        for (const s of samples) {
          points = buildNextTrackPoints(points, s, altitudeOffset, platform);
        }
        if (points.length !== prevLen) {
          await AsyncStorage.setItem(
            STORAGE_KEY_RECORDED_TRACK,
            JSON.stringify({ ...track, points })
          );
        }
      }
    } catch {}

    for (const sample of samples) {
      listeners.forEach((fn) => {
        try {
          fn(sample);
        } catch {}
      });
    }
  });
}

export async function saveTrackingSession(session: PersistedTrackingSession): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY_SESSION, JSON.stringify(session));
  } catch {}
}

export async function loadTrackingSession(): Promise<PersistedTrackingSession | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY_SESSION);
    if (!raw) return null;
    return JSON.parse(raw) as PersistedTrackingSession;
  } catch {
    return null;
  }
}

export async function clearTrackingSession(): Promise<void> {
  try {
    await AsyncStorage.removeItem(STORAGE_KEY_SESSION);
  } catch {}
}

export async function loadLastTrackingSample(): Promise<TrackingSample | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY_LAST_SAMPLE);
    if (!raw) return null;
    return JSON.parse(raw) as TrackingSample;
  } catch {
    return null;
  }
}

export async function saveRecordedTrack(track: RecordedTrack): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY_RECORDED_TRACK, JSON.stringify(track));
  } catch {}
}

export async function loadRecordedTrack(): Promise<RecordedTrack | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY_RECORDED_TRACK);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RecordedTrack;
    if (!parsed || !Array.isArray(parsed.points)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function clearRecordedTrack(): Promise<void> {
  try {
    await AsyncStorage.removeItem(STORAGE_KEY_RECORDED_TRACK);
  } catch {}
}

export async function saveLastCompletedTrack(track: RecordedTrack): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY_LAST_COMPLETED_TRACK, JSON.stringify(track));
  } catch {}
}

export async function loadLastCompletedTrack(): Promise<RecordedTrack | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY_LAST_COMPLETED_TRACK);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RecordedTrack;
    if (!parsed || !Array.isArray(parsed.points)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function clearLastCompletedTrack(): Promise<void> {
  try {
    await AsyncStorage.removeItem(STORAGE_KEY_LAST_COMPLETED_TRACK);
  } catch {}
}