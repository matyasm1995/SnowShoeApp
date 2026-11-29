import { CONFIG } from '../config';
import type { MorningBriefingData } from '../utils/morningBriefingFallback';
import { loadJson, saveJson } from './persistence';

function cacheKeyFor(dateIso: string, initials: string): string {
  const cleanInit = initials.trim().toUpperCase() || 'GUIDE';
  return `cache:morning_briefing_v1:${dateIso}:${cleanInit}`;
}

export async function loadCachedMorningBriefing(
  dateIso: string,
  initials: string
): Promise<MorningBriefingData | null> {
  if (!initials.trim()) return null;
  const cached = await loadJson<MorningBriefingData>(cacheKeyFor(dateIso, initials));
  if (cached && typeof cached.message === 'string' && cached.message.trim().length > 0) {
    return cached;
  }
  return null;
}

export async function fetchMorningBriefingFromServer(params: {
  dateIso: string;
  initials: string;
  fullName?: string;
  forceRefresh?: boolean;
}): Promise<{ supported: boolean; briefing: MorningBriefingData | null }> {
  const initials = params.initials.trim().toUpperCase();
  if (!initials) {
    return { supported: false, briefing: null };
  }

  const qs = [
    'action=morningBriefing',
    `initials=${encodeURIComponent(initials)}`,
    `dateIso=${encodeURIComponent(params.dateIso)}`,
    params.fullName ? `fullName=${encodeURIComponent(params.fullName.trim())}` : '',
    params.forceRefresh ? 'refresh=1' : '',
  ]
    .filter(Boolean)
    .join('&');

  const res = await fetch(`${CONFIG.sheet.scriptUrl}?${qs}`, { method: 'GET' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    status?: string;
    format?: string;
    briefing?: {
      dateIso?: string;
      initials?: string;
      source?: 'ai' | 'rules';
      title?: string;
      message?: string;
      highlights?: string[];
      generatedAt?: string;
    } | null;
  };

  if (data.status === 'success' && data.format === 'morning_briefing') {
    if (!data.briefing || !data.briefing.message) {
      return { supported: true, briefing: null };
    }
    const normalized: MorningBriefingData = {
      dateIso: data.briefing.dateIso || params.dateIso,
      initials: data.briefing.initials || initials,
      source: data.briefing.source === 'ai' ? 'ai' : 'rules',
      title: data.briefing.title || 'Morning Briefing',
      message: data.briefing.message,
      highlights: Array.isArray(data.briefing.highlights) ? data.briefing.highlights : [],
      generatedAt: data.briefing.generatedAt || new Date().toISOString(),
    };
    await saveJson(cacheKeyFor(params.dateIso, initials), normalized);
    return { supported: true, briefing: normalized };
  }

  return { supported: false, briefing: null };
}
