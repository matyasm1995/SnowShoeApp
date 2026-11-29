import { CONFIG } from '../config';
import { GUIDE_MANUAL_FALLBACK } from '../data/guideManualFallback';
import {
  extractLastReviewed,
  parseGuideManualText,
  type GuideManualDocument,
  type GuideManualSection,
} from '../utils/guideManualParser';
import { loadJson, saveJson } from './persistence';

const STORAGE_KEY_MANUAL = 'cache:guide_manual_v1';

export interface GuideManualSyncResult {
  document: GuideManualDocument;
  status: 'updated' | 'not_modified' | 'unsupported' | 'error';
  message: string;
}

function isValidManualDoc(value: unknown): value is GuideManualDocument {
  if (!value || typeof value !== 'object') return false;
  const doc = value as Partial<GuideManualDocument>;
  return (
    typeof doc.title === 'string' &&
    Array.isArray(doc.sections) &&
    doc.sections.length > 0 &&
    typeof doc.hash === 'string'
  );
}

export async function loadOfflineGuideManual(): Promise<GuideManualDocument> {
  const cached = await loadJson<unknown>(STORAGE_KEY_MANUAL);
  if (isValidManualDoc(cached)) {
    return cached;
  }
  return GUIDE_MANUAL_FALLBACK;
}

export async function syncGuideManualFromServer(
  currentDoc: GuideManualDocument
): Promise<GuideManualSyncResult> {
  const hashParam =
    currentDoc.source === 'synced' && currentDoc.hash
      ? `&hash=${encodeURIComponent(currentDoc.hash)}`
      : '';
  const url = `${CONFIG.sheet.scriptUrl}?action=guideManual${hashParam}`;

  try {
    const res = await fetch(url, { method: 'GET' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const payload = (await res.json()) as {
      status?: string;
      format?: string;
      title?: string;
      lastReviewed?: string | null;
      updatedAt?: string;
      hash?: string;
      rawText?: string;
      sections?: GuideManualSection[];
      message?: string;
    };

    if (payload.status === 'not_modified') {
      const refreshed: GuideManualDocument = {
        ...currentDoc,
        updatedAt: new Date().toISOString(),
        source: 'synced',
      };
      await saveJson(STORAGE_KEY_MANUAL, refreshed);
      return {
        document: refreshed,
        status: 'not_modified',
        message: 'Guide manual is already up to date.',
      };
    }

    if (payload.status === 'success' && payload.format === 'guide_manual') {
      let sections: GuideManualSection[] = [];
      let lastReviewed = payload.lastReviewed ?? null;

      if (typeof payload.rawText === 'string' && payload.rawText.trim().length > 100) {
        sections = parseGuideManualText(payload.rawText);
        if (!lastReviewed) {
          lastReviewed = extractLastReviewed(payload.rawText);
        }
      } else if (Array.isArray(payload.sections) && payload.sections.length > 0) {
        sections = payload.sections;
      }

      if (sections.length === 0) {
        return {
          document: currentDoc,
          status: 'error',
          message: 'Synced manual was empty; kept offline copy.',
        };
      }

      const nextDoc: GuideManualDocument = {
        title: payload.title || 'Tromsø Outdoor Guide Manual',
        lastReviewed,
        updatedAt: payload.updatedAt || new Date().toISOString(),
        hash: payload.hash || `${Date.now()}`,
        source: 'synced',
        sections,
      };
      await saveJson(STORAGE_KEY_MANUAL, nextDoc);
      return {
        document: nextDoc,
        status: 'updated',
        message: `Synced ${sections.length} sections from Google Doc.`,
      };
    }

    // Old Code.gs deployment returns schedule payload instead of format === 'guide_manual'
    return {
      document: currentDoc,
      status: 'unsupported',
      message: 'Using bundled offline copy (deploy updated Code.gs to sync live Google Doc edits).',
    };
  } catch (err) {
    return {
      document: currentDoc,
      status: 'error',
      message:
        err instanceof Error
          ? `Offline (${err.message}) — showing cached manual.`
          : 'Offline — showing cached manual.',
    };
  }
}
