import { CONFIG } from '../config';
import type { GuideProfile } from './googleSheetsService';
import { loadJson, saveJson } from './persistence';
import type { RoadAlertPreferences } from './roadStatusService';

const PREF_KEY_NOTIFICATION_PREFS = 'pref:notification_prefs_v1';

export interface GuideNotificationPreferences {
  /** 08:30 daily morning briefing push (weather, dressing & today's schedule) */
  morningBriefing: boolean;
  /** 18:30 daily tomorrow schedule dispatch push */
  eveningDispatch: boolean;
  /** Post-trip report reminder push/alarm after guided tours */
  tripReportReminders: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: GuideNotificationPreferences = {
  morningBriefing: true,
  eveningDispatch: true,
  tripReportReminders: true,
};

type PrefListener = (prefs: GuideNotificationPreferences) => void;
const prefListeners = new Set<PrefListener>();

export function subscribeNotificationPreferences(listener: PrefListener): () => void {
  prefListeners.add(listener);
  return () => {
    prefListeners.delete(listener);
  };
}

export function normalizeNotificationPreferences(
  raw: Partial<GuideNotificationPreferences> | null | undefined
): GuideNotificationPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
  return {
    morningBriefing:
      typeof raw.morningBriefing === 'boolean'
        ? raw.morningBriefing
        : DEFAULT_NOTIFICATION_PREFERENCES.morningBriefing,
    eveningDispatch:
      typeof raw.eveningDispatch === 'boolean'
        ? raw.eveningDispatch
        : DEFAULT_NOTIFICATION_PREFERENCES.eveningDispatch,
    tripReportReminders:
      typeof raw.tripReportReminders === 'boolean'
        ? raw.tripReportReminders
        : DEFAULT_NOTIFICATION_PREFERENCES.tripReportReminders,
  };
}

export async function loadNotificationPreferences(): Promise<GuideNotificationPreferences> {
  const saved = await loadJson<Partial<GuideNotificationPreferences>>(
    PREF_KEY_NOTIFICATION_PREFS
  );
  return normalizeNotificationPreferences(saved);
}

export async function syncNotificationPreferencesToServer(
  prefs: GuideNotificationPreferences,
  profile: Pick<GuideProfile, 'initials' | 'fullName'> | null | undefined
): Promise<boolean> {
  const cleanInitials = profile?.initials?.trim();
  if (!cleanInitials) return false;
  try {
    const res = await fetch(CONFIG.sheet.scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'update_notification_prefs',
        initials: cleanInitials,
        fullName: profile?.fullName?.trim() || '',
        notificationPrefs: prefs,
      }),
    });
    if (!res.ok) return false;
    const json = (await res.json().catch(() => null)) as { status?: string } | null;
    return json?.status === 'success';
  } catch {
    return false;
  }
}

export async function saveNotificationPreferences(
  prefs: GuideNotificationPreferences,
  profile?: Pick<GuideProfile, 'initials' | 'fullName'> | null
): Promise<{ prefs: GuideNotificationPreferences; synced: boolean }> {
  const normalized = normalizeNotificationPreferences(prefs);
  await saveJson(PREF_KEY_NOTIFICATION_PREFS, normalized);
  for (const listener of prefListeners) {
    try {
      listener(normalized);
    } catch {}
  }
  const synced = profile?.initials?.trim()
    ? await syncNotificationPreferencesToServer(normalized, profile)
    : false;
  return { prefs: normalized, synced };
}

export function summarizeNotificationPreferences(
  prefs: GuideNotificationPreferences,
  roadPrefs: RoadAlertPreferences
): string {
  const parts: string[] = [];
  if (prefs.morningBriefing) parts.push('Morning');
  if (prefs.eveningDispatch) parts.push('Evening');
  if (prefs.tripReportReminders) parts.push('Reports');

  const delaySuffix = roadPrefs.includeOpenRoadIncidents ? ' + Delays' : ' (Closures)';
  if (roadPrefs.manualCorridors.length >= 3) {
    parts.push(`Road (All${delaySuffix})`);
  } else if (roadPrefs.autoAssignedTour) {
    parts.push(`Road (Auto${delaySuffix})`);
  } else if (roadPrefs.manualCorridors.length > 0) {
    parts.push(`Road (${roadPrefs.manualCorridors.length}${delaySuffix})`);
  }

  return parts.length > 0 ? parts.join(' · ') : 'All notifications paused';
}
