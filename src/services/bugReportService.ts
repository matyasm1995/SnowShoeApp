import { Platform } from 'react-native';

import { CONFIG } from '../config';

const BUG_FORM_ID = '1FAIpQLSdBPkVDPkJrYCK2LKHsAEi3Lze0x_d-ZMTfdiD-WJz_EYFVRg';
const BUG_FORM_VIEW_URL = `https://docs.google.com/forms/d/e/${BUG_FORM_ID}/viewform`;
const BUG_FORM_RESPONSE_URL = `https://docs.google.com/forms/d/e/${BUG_FORM_ID}/formResponse`;

export const BUG_ENTRY_IDS = {
  guideName: 'entry.647085247',
  initials: 'entry.2147405408',
  versionPlatform: 'entry.417391356',
  typeScreen: 'entry.276572682',
  description: 'entry.1574388655',
} as const;

export const BUG_REPORT_TYPES = [
  'Bug',
  'Schedule / Sheet',
  'Roster / iTicket',
  'GPS / Tracking',
  'Suggestion',
] as const;

export const BUG_REPORT_SCREENS = [
  'Schedule',
  'Tour Overview',
  'Weather',
  'Roster',
  'Tracking',
  'Guide / Manual',
  'Emergency',
  'Settings',
] as const;

export interface BugReportPayload {
  guideName: string;
  initials: string;
  versionPlatform: string;
  typeScreen: string;
  description: string;
}

function encodeFormBody(payload: BugReportPayload): string {
  const safeName = payload.guideName.trim() || 'Unknown Guide';
  const safeInitials = payload.initials.trim() || '-';
  const safeVersion = payload.versionPlatform.trim() || `${CONFIG.app.version} · ${Platform.OS}`;
  const safeType = payload.typeScreen.trim() || 'Bug';
  const safeDesc = payload.description.trim();

  return [
    'fvv=1',
    'pageHistory=0',
    `${BUG_ENTRY_IDS.guideName}=${encodeURIComponent(safeName)}`,
    `${BUG_ENTRY_IDS.initials}=${encodeURIComponent(safeInitials)}`,
    `${BUG_ENTRY_IDS.versionPlatform}=${encodeURIComponent(safeVersion)}`,
    `${BUG_ENTRY_IDS.typeScreen}=${encodeURIComponent(safeType)}`,
    `${BUG_ENTRY_IDS.description}=${encodeURIComponent(safeDesc)}`,
  ].join('&');
}

export function buildPrefilledBugFormUrl(payload: BugReportPayload): string {
  const safeName = payload.guideName.trim() || 'Unknown Guide';
  const safeInitials = payload.initials.trim() || '-';
  const safeVersion = payload.versionPlatform.trim() || `${CONFIG.app.version} · ${Platform.OS}`;
  const safeType = payload.typeScreen.trim() || 'Bug';
  const safeDesc = payload.description.trim();

  const qs = [
    'usp=pp_url',
    `${BUG_ENTRY_IDS.guideName}=${encodeURIComponent(safeName)}`,
    `${BUG_ENTRY_IDS.initials}=${encodeURIComponent(safeInitials)}`,
    `${BUG_ENTRY_IDS.versionPlatform}=${encodeURIComponent(safeVersion)}`,
    `${BUG_ENTRY_IDS.typeScreen}=${encodeURIComponent(safeType)}`,
    `${BUG_ENTRY_IDS.description}=${encodeURIComponent(safeDesc)}`,
  ].join('&');

  return `${BUG_FORM_VIEW_URL}?${qs}`;
}

export async function submitBugReport(
  payload: BugReportPayload
): Promise<{ ok: boolean; via: 'apps_script' | 'direct_form'; message: string }> {
  const normalized: BugReportPayload = {
    guideName: payload.guideName.trim() || 'Unknown Guide',
    initials: payload.initials.trim() || '-',
    versionPlatform: payload.versionPlatform.trim() || `${CONFIG.app.version} · ${Platform.OS}`,
    typeScreen: payload.typeScreen.trim() || 'Bug',
    description: payload.description.trim(),
  };

  // 1. Try Apps Script endpoint first (works on both web and native with verified response)
  try {
    const res = await fetch(CONFIG.sheet.scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'submit_bug_report',
        ...normalized,
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        status?: string;
        format?: string;
        message?: string;
      };
      if (data.status === 'success' && data.format === 'bug_report') {
        return {
          ok: true,
          via: 'apps_script',
          message: 'Bug report submitted. Thank you!',
        };
      }
    }
  } catch {
    // Fall through to direct Google Form submit fallback
  }

  // 2. Fallback: submit directly to Google Forms formResponse (works even before Code.gs redeploy)
  const formBody = encodeFormBody(normalized);
  if (Platform.OS === 'web') {
    await fetch(BUG_FORM_RESPONSE_URL, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: formBody,
    });
    return {
      ok: true,
      via: 'direct_form',
      message: 'Bug report submitted to Google Forms. Thank you!',
    };
  }

  const directRes = await fetch(BUG_FORM_RESPONSE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: formBody,
  });

  if (directRes.ok || directRes.status === 200 || directRes.status === 302) {
    return {
      ok: true,
      via: 'direct_form',
      message: 'Bug report submitted. Thank you!',
    };
  }

  throw new Error(`Google Form returned HTTP ${directRes.status}`);
}
