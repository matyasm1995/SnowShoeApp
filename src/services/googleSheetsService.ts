import AsyncStorage from '@react-native-async-storage/async-storage';
import { CONFIG } from '../config';
import { SHIP_CONTACTS } from '../data/contacts';
import type { TourCategory } from '../data/routes';
import { osloDateKey } from '../utils/format';

const STORAGE_KEY_COMPACT_V9 = 'cache:schedule_compact_v9';
const STORAGE_KEY_RAW_MATRIX = 'cache:schedule_matrix_v8';
const STORAGE_KEY_NOTES_MATRIX = 'cache:schedule_notes_v8';
const STORAGE_KEY_COMMENTS_LIST = 'cache:schedule_comments_v8';
const STORAGE_KEY_MANAGER_NOTES = 'cache:schedule_manager_notes_v8';
const STORAGE_KEY_BG_COLORS = 'cache:schedule_bg_colors_v8';
const STORAGE_KEY_FONT_LINES = 'cache:schedule_font_lines_v8';
const STORAGE_KEY_SYNC_TIME = 'cache:schedule_synced_at';
const STORAGE_KEY_SYNC_HASH = 'cache:schedule_hash_v8';
const STORAGE_KEY_GUIDE_PROFILE = 'pref:guide_profile_v1';

const RENTAL_CENTER_COL_INDEX = 2; // Column C
const GUIDE_NOTES_COL_INDEX = 11; // Column L
const GUIDES_ON_DUTY_COL_INDEX = 41; // Column AP
const STAFF_COL_START = 68;
const STAFF_COL_END = 105;
const MICHAL_CR_COL_INDEX = 95;
const SHIP_COL_BB_INDEX = 53; // Column BB

export type ContractType = 'full-time' | 'part-time';
export type TourColorStatus = 'confirmed' | 'pending' | 'closed' | 'open';

export interface GuideProfile {
  initials: string;
  fullName: string;
  contractType: ContractType;
  defaultMountain: string;
}

export interface CommentPost {
  postId?: string;
  content: string;
  author: string;
  createdTime?: string;
}

export interface SheetCommentItem {
  commentId: string;
  comment: string;
  author: string;
  row: number | null;
  column: number | null;
  cell: string | null;
  replyCount?: number;
  replies?: CommentPost[];
}

export interface ThreadedComment {
  author: string;
  content: string;
  cell?: string | null;
  columnLabel?: string | null;
  replies: CommentPost[];
}

export interface ShipGuestBreakdown {
  boatCount: number;
  boatSource: 'on_board' | 'forecast';
  shopCount: number;
}

export type GuideAssignmentRole = 'guide' | 'driver';

export interface GuideAssignment {
  dateString: string;
  guideCode: string;
  role: GuideAssignmentRole;
  assignedGuides: string[];
  drivers: string[];
  driverLabel: string | null;
  tourName: string;
  activity: 'snowshoe' | 'ski' | 'fatbike' | 'hiking';
  tourCategory: TourCategory;
  guestCount: number;
  guestBreakdown?: ShipGuestBreakdown | null;
  vehicle: string | null;
  vehicles: string[];
  meetingPoint: string | null;
  shipName: string | null;
  startTimeLabel: string | null;
  endTimeLabel: string | null;
  startMinutes: number | null;
  endMinutes: number | null;
  cellNote: string | null;
  commentsList: ThreadedComment[];
  isCharter: boolean;
  rawText: string;
  sheetColumnHeader: string;
  statusColor: TourColorStatus;
  cellBgHex: string;
  isStrikethrough: boolean;
}

export type DutyStatusType = 'tour' | 'base' | 'day_off';

export interface DutyStatus {
  type: DutyStatusType;
  title: string;
  detail: string;
  alsoRentalCenter?: boolean;
  rentalCenterNote?: string;
  isGuideSupervisor?: boolean;
}

export interface UpcomingDayOff {
  dateLabel: string;
  isoKey: string;
  reason: string;
}

export interface SyncPayload {
  values: string[][];
  notes: string[][];
  comments: SheetCommentItem[];
  backgrounds: string[][];
  fontLines: string[][];
  managerNotes: string[][];
  syncedAt: string;
  fromCache: boolean;
}

export interface CompanyDayTour {
  id: string;
  tourName: string;
  sheetColumnHeader: string;
  tourCategory: TourCategory;
  guestCount: number;
  guestBreakdown?: ShipGuestBreakdown | null;
  assignedGuides: string[];
  drivers: string[];
  driverLabel: string | null;
  isMine: boolean;
  myRole: GuideAssignmentRole | null;
  vehicle: string | null;
  vehicles: string[];
  meetingPoint: string | null;
  shipName: string | null;
  startTimeLabel: string | null;
  endTimeLabel: string | null;
  startMinutes: number | null;
  endMinutes: number | null;
  statusColor: TourColorStatus;
  isCharter: boolean;
  rawText: string;
  cellNote: string | null;
  commentsList: ThreadedComment[];
}

export interface CompanyVehicleItem {
  vehicle: string;
  summary: string;
}

export interface CompanyDayOperations {
  tours: CompanyDayTour[];
  vehicles: CompanyVehicleItem[];
  rentalCenterRaw: string;
  guidesOnDutyRaw: string;
  minibusDriversRaw: string;
}

export interface GuideDayNotes {
  text: string;
  cellNote: string | null;
  commentsList: ThreadedComment[];
}

interface CompactV2Row {
  v?: Record<string, string>;
  n?: Record<string, string>;
  b?: Record<string, string>;
  f?: number[];
}

function inflateCompactV2(
  rows: CompactV2Row[],
  totalColumns: number
): {
  values: string[][];
  notes: string[][];
  backgrounds: string[][];
  fontLines: string[][];
} {
  const colCount = Math.max(1, totalColumns || 120);
  const values: string[][] = [];
  const notes: string[][] = [];
  const backgrounds: string[][] = [];
  const fontLines: string[][] = [];

  for (let r = 0; r < rows.length; r++) {
    const src = rows[r] ?? {};
    const vRow: string[] = new Array<string>(colCount).fill('');
    const nRow: string[] = new Array<string>(colCount).fill('');
    const bRow: string[] = new Array<string>(colCount).fill('');
    const fRow: string[] = new Array<string>(colCount).fill('');

    if (src.v) {
      for (const key of Object.keys(src.v)) {
        const c = parseInt(key, 10);
        if (c >= 0 && c < colCount) {
          vRow[c] = src.v[key] ?? '';
        }
      }
    }

    if (src.n) {
      for (const key of Object.keys(src.n)) {
        const c = parseInt(key, 10);
        if (c >= 0 && c < colCount) {
          nRow[c] = src.n[key] ?? '';
        }
      }
    }

    if (src.b) {
      for (const key of Object.keys(src.b)) {
        const c = parseInt(key, 10);
        if (c >= 0 && c < colCount) {
          bRow[c] = src.b[key] ?? '';
        }
      }
    }

    if (Array.isArray(src.f)) {
      for (const c of src.f) {
        if (c >= 0 && c < colCount) {
          fRow[c] = 'line-through';
        }
      }
    }

    values.push(vRow);
    notes.push(nRow);
    backgrounds.push(bRow);
    fontLines.push(fRow);
  }

  return { values, notes, backgrounds, fontLines };
}

interface StoredCompactScheduleV9 {
  totalColumns: number;
  rows: CompactV2Row[];
  comments: SheetCommentItem[];
  managerNotes: string[][];
}

let memoryScheduleCache: SyncPayload | null = null;
let memoryHashCache: string | null = null;

export async function downloadSchedule(options?: { force?: boolean }): Promise<SyncPayload> {
  const force = options?.force === true;

  // Use in-memory cache/hash when available so fetch() starts in 0ms without hitting SQLite
  let cachedPayload = memoryScheduleCache;
  let prevHash = memoryHashCache;
  if (!cachedPayload) {
    const [loadedPayload, loadedHash] = await Promise.all([
      getCachedSchedule(),
      AsyncStorage.getItem(STORAGE_KEY_SYNC_HASH).catch(() => null),
    ]);
    cachedPayload = loadedPayload;
    prevHash = loadedHash;
    memoryHashCache = loadedHash;
  }

  const queryParts = ['v=2', 'days=40'];
  if (force) {
    queryParts.push('force=1');
  }
  if (cachedPayload && prevHash) {
    queryParts.push(`hash=${encodeURIComponent(prevHash)}`);
  }
  const sep = CONFIG.sheet.scriptUrl.includes('?') ? '&' : '?';
  const url = `${CONFIG.sheet.scriptUrl}${sep}${queryParts.join('&')}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Google Apps Script HTTP ${response.status}`);
  }

  const json = await response.json();

  if (json.status === 'not_modified' && cachedPayload) {
    const syncedAt = new Date().toISOString();
    const updated: SyncPayload = {
      ...cachedPayload,
      syncedAt,
      fromCache: false,
    };
    memoryScheduleCache = updated;
    void AsyncStorage.setItem(STORAGE_KEY_SYNC_TIME, syncedAt).catch(() => {});
    return updated;
  }

  if (json.status !== 'success') {
    throw new Error(json.message || 'Malformed spreadsheet response.');
  }

  let values: string[][];
  let notes: string[][];
  let backgrounds: string[][];
  let fontLines: string[][];
  let compactToPersist: StoredCompactScheduleV9 | null = null;

  const comments: SheetCommentItem[] = Array.isArray(json.comments)
    ? (json.comments as SheetCommentItem[])
    : [];
  const managerNotes: string[][] = Array.isArray(json.managerNotes)
    ? (json.managerNotes as string[][])
    : [];

  if (json.format === 'v2' && Array.isArray(json.rows)) {
    const totalColumns = typeof json.totalColumns === 'number' ? json.totalColumns : 110;
    const compactRows = json.rows as CompactV2Row[];
    const inflated = inflateCompactV2(compactRows, totalColumns);
    values = inflated.values;
    notes = inflated.notes;
    backgrounds = inflated.backgrounds;
    fontLines = inflated.fontLines;
    compactToPersist = {
      totalColumns,
      rows: compactRows,
      comments,
      managerNotes,
    };
  } else if (Array.isArray(json.values)) {
    values = json.values as string[][];
    notes = Array.isArray(json.notes) ? (json.notes as string[][]) : [];
    backgrounds = Array.isArray(json.backgrounds) ? (json.backgrounds as string[][]) : [];
    fontLines = Array.isArray(json.fontLines) ? (json.fontLines as string[][]) : [];
  } else {
    throw new Error('Malformed spreadsheet response.');
  }

  const syncedAt = new Date().toISOString();
  const nextHash = typeof json.hash === 'string' && json.hash.length > 0 ? json.hash : null;

  const freshPayload: SyncPayload = {
    values,
    notes,
    comments,
    backgrounds,
    fontLines,
    managerNotes,
    syncedAt,
    fromCache: false,
  };

  memoryScheduleCache = freshPayload;
  memoryHashCache = nextHash;

  // Persist compact sparse payload to disk in the background so UI updates immediately
  if (compactToPersist) {
    const pairs: [string, string][] = [
      [STORAGE_KEY_COMPACT_V9, JSON.stringify(compactToPersist)],
      [STORAGE_KEY_SYNC_TIME, syncedAt],
    ];
    if (nextHash) {
      pairs.push([STORAGE_KEY_SYNC_HASH, nextHash]);
    }
    void AsyncStorage.multiSet(pairs)
      .then(() => {
        if (!nextHash) {
          return AsyncStorage.removeItem(STORAGE_KEY_SYNC_HASH);
        }
      })
      .catch(() => {});
  } else {
    const pairs: [string, string][] = [
      [STORAGE_KEY_RAW_MATRIX, JSON.stringify(values)],
      [STORAGE_KEY_NOTES_MATRIX, JSON.stringify(notes)],
      [STORAGE_KEY_COMMENTS_LIST, JSON.stringify(comments)],
      [STORAGE_KEY_MANAGER_NOTES, JSON.stringify(managerNotes)],
      [STORAGE_KEY_BG_COLORS, JSON.stringify(backgrounds)],
      [STORAGE_KEY_FONT_LINES, JSON.stringify(fontLines)],
      [STORAGE_KEY_SYNC_TIME, syncedAt],
    ];
    if (nextHash) {
      pairs.push([STORAGE_KEY_SYNC_HASH, nextHash]);
    }
    void AsyncStorage.multiSet(pairs).catch(() => {});
  }

  return freshPayload;
}

export interface FullSeasonPayload {
  tabUsed: string;
  availableTabs: string[];
  values: string[][];
  backgrounds: string[][];
  fontLines: string[][];
  syncedAt: string;
}

const fullSeasonMemoryCache = new Map<string, FullSeasonPayload>();

/**
 * Fetches the entire season sheet (all rows, without the -14..+40 day window slice)
 * for desktop reporting / guide trip statistics.
 *
 * Works seamlessly both with the optimized `action=fullSeason` endpoint in Code.gs
 * (compact v2 sparse format, no comments/notes overhead, plus `availableTabs`) and
 * with older deployed Code.gs versions (which fall through to the full-sheet v1 response).
 */
export async function downloadFullSeasonSchedule(options?: {
  tab?: string;
  force?: boolean;
}): Promise<FullSeasonPayload> {
  const tab = options?.tab?.trim() || '';
  const force = options?.force === true;
  const cacheKey = tab || '__default__';

  if (!force) {
    const cached = fullSeasonMemoryCache.get(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const queryParts = ['action=fullSeason'];
  if (tab) {
    queryParts.push(`tab=${encodeURIComponent(tab)}`);
  }
  if (force) {
    queryParts.push('force=1');
  }
  const sep = CONFIG.sheet.scriptUrl.includes('?') ? '&' : '?';
  const url = `${CONFIG.sheet.scriptUrl}${sep}${queryParts.join('&')}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Google Apps Script HTTP ${response.status}`);
  }

  const json = await response.json();
  if (json.status !== 'success') {
    throw new Error(json.message || 'Malformed spreadsheet response.');
  }

  let values: string[][];
  let backgrounds: string[][];
  let fontLines: string[][];

  if (json.format === 'v2' && Array.isArray(json.rows)) {
    const totalColumns = typeof json.totalColumns === 'number' ? json.totalColumns : 110;
    const inflated = inflateCompactV2(json.rows as CompactV2Row[], totalColumns);
    values = inflated.values;
    backgrounds = inflated.backgrounds;
    fontLines = inflated.fontLines;
  } else if (Array.isArray(json.values)) {
    values = json.values as string[][];
    backgrounds = Array.isArray(json.backgrounds) ? (json.backgrounds as string[][]) : [];
    fontLines = Array.isArray(json.fontLines) ? (json.fontLines as string[][]) : [];
  } else {
    throw new Error('Malformed full-season spreadsheet response.');
  }

  const tabUsed =
    typeof json.tabUsed === 'string' && json.tabUsed.trim().length > 0
      ? json.tabUsed.trim()
      : tab || CONFIG.sheet.tabName;

  const availableTabs = Array.isArray(json.availableTabs)
    ? (json.availableTabs as unknown[])
        .map((t) => String(t ?? '').trim())
        .filter((t) => t.length > 0)
    : [tabUsed];

  const payload: FullSeasonPayload = {
    tabUsed,
    availableTabs: availableTabs.includes(tabUsed) ? availableTabs : [tabUsed, ...availableTabs],
    values,
    backgrounds,
    fontLines,
    syncedAt: new Date().toISOString(),
  };

  fullSeasonMemoryCache.set(cacheKey, payload);
  if (!tab) {
    fullSeasonMemoryCache.set(tabUsed, payload);
  }

  return payload;
}

export async function getCachedSchedule(): Promise<SyncPayload | null> {
  if (memoryScheduleCache) {
    return { ...memoryScheduleCache, fromCache: true };
  }

  try {
    // Fast path: single compact sparse key (10x smaller & faster than 6 dense v8 matrices)
    const fastEntries = await AsyncStorage.multiGet([
      STORAGE_KEY_COMPACT_V9,
      STORAGE_KEY_SYNC_TIME,
      STORAGE_KEY_SYNC_HASH,
    ]);
    const fastMap = new Map(fastEntries);
    const compactRaw = fastMap.get(STORAGE_KEY_COMPACT_V9);
    const syncedAt = fastMap.get(STORAGE_KEY_SYNC_TIME) || new Date().toISOString();
    const savedHash = fastMap.get(STORAGE_KEY_SYNC_HASH) ?? null;

    if (compactRaw) {
      const parsed = JSON.parse(compactRaw) as StoredCompactScheduleV9;
      if (parsed && Array.isArray(parsed.rows)) {
        const inflated = inflateCompactV2(parsed.rows, parsed.totalColumns || 110);
        const payload: SyncPayload = {
          values: inflated.values,
          notes: inflated.notes,
          comments: Array.isArray(parsed.comments) ? parsed.comments : [],
          backgrounds: inflated.backgrounds,
          fontLines: inflated.fontLines,
          managerNotes: Array.isArray(parsed.managerNotes) ? parsed.managerNotes : [],
          syncedAt,
          fromCache: true,
        };
        memoryScheduleCache = payload;
        memoryHashCache = savedHash;
        return payload;
      }
    }

    // Legacy v8 fallback (batched single multiGet instead of 7 sequential reads)
    const legacyEntries = await AsyncStorage.multiGet([
      STORAGE_KEY_RAW_MATRIX,
      STORAGE_KEY_NOTES_MATRIX,
      STORAGE_KEY_COMMENTS_LIST,
      STORAGE_KEY_MANAGER_NOTES,
      STORAGE_KEY_BG_COLORS,
      STORAGE_KEY_FONT_LINES,
    ]);
    const legacyMap = new Map(legacyEntries);
    const rawVal = legacyMap.get(STORAGE_KEY_RAW_MATRIX);
    if (!rawVal) return null;

    const rawNotes = legacyMap.get(STORAGE_KEY_NOTES_MATRIX);
    const rawComments = legacyMap.get(STORAGE_KEY_COMMENTS_LIST);
    const rawManagerNotes = legacyMap.get(STORAGE_KEY_MANAGER_NOTES);
    const rawBg = legacyMap.get(STORAGE_KEY_BG_COLORS);
    const rawLines = legacyMap.get(STORAGE_KEY_FONT_LINES);

    const payload: SyncPayload = {
      values: JSON.parse(rawVal) as string[][],
      notes: rawNotes ? (JSON.parse(rawNotes) as string[][]) : [],
      comments: rawComments ? (JSON.parse(rawComments) as SheetCommentItem[]) : [],
      backgrounds: rawBg ? (JSON.parse(rawBg) as string[][]) : [],
      fontLines: rawLines ? (JSON.parse(rawLines) as string[][]) : [],
      managerNotes: rawManagerNotes ? (JSON.parse(rawManagerNotes) as string[][]) : [],
      syncedAt,
      fromCache: true,
    };
    memoryScheduleCache = payload;
    memoryHashCache = savedHash;
    return payload;
  } catch {
    return null;
  }
}

export async function isGuideProfileConfigured(): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY_GUIDE_PROFILE);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<GuideProfile>;
    return Boolean(parsed.initials && parsed.fullName);
  } catch {
    return false;
  }
}

export async function getGuideProfile(): Promise<GuideProfile> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY_GUIDE_PROFILE);
    if (raw) return JSON.parse(raw) as GuideProfile;
  } catch {}
  return {
    initials: CONFIG.defaults.guideInitials,
    fullName: CONFIG.defaults.guideFullName,
    contractType: CONFIG.defaults.contractType,
    defaultMountain: CONFIG.defaults.defaultMountain,
  };
}

export async function saveGuideProfile(profile: GuideProfile): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY_GUIDE_PROFILE, JSON.stringify(profile));
}

function normalizeHeader(cell: unknown): string {
  return (cell ?? '').toString().replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseIntOrZero(value: unknown): number {
  const num = parseInt((value ?? '').toString().trim(), 10);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function parseOptionalInt(value: unknown): number | null {
  const raw = (value ?? '').toString().trim();
  if (!raw) return null;
  const m = /\d+/.exec(raw);
  if (!m) return null;
  const num = parseInt(m[0], 10);
  return Number.isFinite(num) ? num : null;
}

function isTourColumn(colIndex: number, headerText: string): boolean {
  const clean = headerText.trim();
  if (!clean) return false;

  const lower = clean.toLowerCase();

  if (
    lower.includes('meeting') ||
    lower.includes('on duty') ||
    lower.includes('available guides') ||
    lower.includes('needed guides') ||
    lower.includes('workshop') ||
    lower.includes('tasks') ||
    lower.includes('deliver') ||
    lower.includes('pick up') ||
    lower.includes('extra opening') ||
    lower === 't-ø' ||
    lower === 't-o' ||
    lower === 'l-s' ||
    lower === 'forecast' ||
    lower === 'on board' ||
    lower === 'shop' ||
    lower === 'ship' ||
    lower === 'pax' ||
    lower === 'minibus' ||
    lower.includes('minibus driver') ||
    lower.includes('drivers on duty') ||
    lower.includes('driver on duty') ||
    lower.startsWith('caravelle')
  ) {
    return false;
  }

  const isRegularTour = colIndex >= 22 && colIndex <= 39;
  const isShipTour = colIndex >= 44 && colIndex <= 53;
  const isCharterTour = colIndex >= 54 && colIndex <= 63;

  return isRegularTour || isShipTour || isCharterTour;
}

function formatHHMM(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function parseTimeRangeFromText(
  text: string
): { startMinutes: number; endMinutes: number | null; startLabel: string; endLabel: string | null } | null {
  if (!text) return null;

  const rangeRegex = /\b(\d{1,2})([:.])\s*(\d{2})\s*[-–]\s*(\d{1,2})(?:([:.])\s*(\d{2}))?\b/g;
  let match: RegExpExecArray | null;

  while ((match = rangeRegex.exec(text)) !== null) {
    const sh = parseInt(match[1] ?? '', 10);
    const sSep = match[2] ?? ':';
    const sm = parseInt(match[3] ?? '', 10);
    const eh = parseInt(match[4] ?? '', 10);
    const eSep = match[5] ?? ':';
    const em = match[6] ? parseInt(match[6], 10) : 0;

    if (
      Number.isFinite(sh) &&
      Number.isFinite(sm) &&
      Number.isFinite(eh) &&
      Number.isFinite(em) &&
      sh >= 7 &&
      sh <= 23 &&
      sm >= 0 &&
      sm <= 59 &&
      eh >= 7 &&
      eh <= 23 &&
      em >= 0 &&
      em <= 59
    ) {
      if (sSep === '.' && match[6] && eSep === '.' && (sm % 5 !== 0 || em % 5 !== 0)) {
        continue;
      }
      const startMinutes = sh * 60 + sm;
      const endMinutes = eh * 60 + em;
      if (endMinutes > startMinutes) {
        return {
          startMinutes,
          endMinutes,
          startLabel: formatHHMM(startMinutes),
          endLabel: formatHHMM(endMinutes),
        };
      }
    }
  }

  const singleRegex = /(?:^|\s|at\s+)(\d{1,2})([:.])\s*(\d{2})(?!\.\d)\b/gi;
  let singleMatch: RegExpExecArray | null;
  while ((singleMatch = singleRegex.exec(text)) !== null) {
    const sh = parseInt(singleMatch[1] ?? '', 10);
    const sep = singleMatch[2] ?? ':';
    const sm = parseInt(singleMatch[3] ?? '', 10);
    if (sh >= 7 && sh <= 23 && sm >= 0 && sm <= 59) {
      if (sep === '.' && sm % 5 !== 0) {
        continue;
      }
      const startMinutes = sh * 60 + sm;
      return {
        startMinutes,
        endMinutes: null,
        startLabel: formatHHMM(startMinutes),
        endLabel: null,
      };
    }
  }

  return null;
}

function inferTourCategory(headerTitle: string, combinedText: string): {
  activity: 'snowshoe' | 'ski' | 'fatbike' | 'hiking';
  tourCategory: TourCategory;
} {
  const combined = `${headerTitle} ${combinedText}`.toLowerCase();

  if (
    combined.includes('lyngen') ||
    combined.includes('fjord tour') ||
    combined.includes('fjord adventure') ||
    combined.includes('fjordtour')
  ) {
    return { activity: 'hiking', tourCategory: 'fjord_tour' };
  }

  if (
    combined.includes('coffe') ||
    combined.includes('coffee') ||
    combined.includes('cafe') ||
    combined.includes('tove') ||
    combined.includes('malangen')
  ) {
    return { activity: 'snowshoe', tourCategory: 'coffee_snowshoe' };
  }

  if (combined.includes('fatbik') || combined.includes('bike')) {
    return { activity: 'fatbike', tourCategory: 'fatbike' };
  }

  if (
    combined.includes('hill hike') ||
    combined.includes('brosmetind') ||
    combined.includes('nattmål') ||
    combined.includes('tverrfjell') ||
    combined.includes('rundfjell') ||
    combined.includes('sightseeing hike') ||
    combined.includes('hike')
  ) {
    return { activity: 'hiking', tourCategory: 'hill_hike' };
  }

  if (combined.includes('snowshoe')) {
    return { activity: 'snowshoe', tourCategory: 'easy_snowshoe' };
  }

  if (combined.includes('ski')) {
    return { activity: 'ski', tourCategory: 'ski' };
  }

  // Trollfjord, Finnmarken, and Midnatsol cruise boats default to ski trips
  // unless another activity is explicitly mentioned above.
  if (
    combined.includes('trollfjord') ||
    combined.includes('finnmarken') ||
    combined.includes('midnatsol') ||
    combined.includes('midnattsol')
  ) {
    return { activity: 'ski', tourCategory: 'ski' };
  }

  return { activity: 'snowshoe', tourCategory: 'easy_snowshoe' };
}

function activityDisplayLabel(category: TourCategory): string {
  switch (category) {
    case 'fjord_tour':
      return 'Lyngen Fjord Tour';
    case 'hill_hike':
      return 'Hill Hike';
    case 'coffee_snowshoe':
      return 'Coffee Trip';
    case 'fatbike':
      return 'Fatbike';
    case 'ski':
      return 'Ski Trip';
    case 'easy_snowshoe':
      return 'Snowshoe Trip';
    default:
      return 'Tour';
  }
}

function detectShipInText(text: string): string | null {
  const lower = text.toLowerCase();
  for (const ship of SHIP_CONTACTS) {
    if (ship.keywords.some((kw) => lower.includes(kw))) {
      return ship.name;
    }
  }
  const mein = /mein\s*schiff(?:\s*\d+)?/i.exec(text);
  if (mein) return mein[0].replace(/\s+/g, ' ').trim();
  const fred = /fred\s*olsen/i.exec(text);
  if (fred) return 'Fred Olsen';
  if (/\b(?:ms\s*)?hamburg\b/i.test(text)) return 'MS Hamburg';
  return null;
}

function normalizeShipCellValue(rawVal: string): string {
  const trimmed = rawVal.trim();
  if (!trimmed) return '';
  return detectShipInText(trimmed) ?? trimmed;
}

export function detectVehiclesInText(text: string): string[] {
  if (!text) return [];
  const regex =
    /\b(?:carav?elle\s*#?\s*([234](?:\s*(?:\/|\bor\b)\s*#?(?:carav?elle\s*#?|c)?[234])+)|c([234](?:\s*(?:\/|\bor\b)\s*c?[234])+)|carav?elle\s*#?\s*([234])|c([234])|(carav?elle)|(minibus)|(maxi[\s-]?taxis?)|(taxis?)|(bus))(?:\s+\b(up|down)\b(?:\s*(?:&|\/|\+|and)\s*\b(up|down)\b)?)?\b/gi;
  const order: string[] = [];
  const dirByBase = new Map<string, Set<'up' | 'down'>>();
  let hasNumberedCaravelle = false;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    let base: string | null = null;
    if (match[1] || match[2]) {
      const rawNums = (match[1] || match[2] || '').match(/[234]/g) ?? [];
      const uniqueNums = Array.from(new Set(rawNums));
      base =
        uniqueNums.length > 1
          ? `Caravelle ${uniqueNums.join('/')}`
          : uniqueNums.length === 1
            ? `Caravelle #${uniqueNums[0]}`
            : 'Caravelle';
      hasNumberedCaravelle = true;
    } else if (match[3] || match[4]) {
      const num = match[3] || match[4];
      base = `Caravelle #${num}`;
      hasNumberedCaravelle = true;
    } else if (match[5]) {
      base = 'Caravelle';
    } else if (match[6]) {
      base = 'Minibus';
    } else if (match[7]) {
      base = 'Maxi Taxi';
    } else if (match[8]) {
      base = 'Taxi';
    } else if (match[9]) {
      base = 'Bus';
    }

    if (!base) continue;

    if (!dirByBase.has(base)) {
      dirByBase.set(base, new Set());
      order.push(base);
    }

    const dirs = dirByBase.get(base)!;
    const d1 = (match[10] || '').toLowerCase();
    const d2 = (match[11] || '').toLowerCase();
    if (d1 === 'up' || d1 === 'down') dirs.add(d1);
    if (d2 === 'up' || d2 === 'down') dirs.add(d2);
  }

  // If a specific Caravelle #2/#3/#4 is already listed, don't duplicate generic "Caravelle"
  const filteredBases =
    hasNumberedCaravelle && dirByBase.has('Caravelle')
      ? order.filter((v) => v !== 'Caravelle')
      : order;

  return filteredBases.map((base) => {
    const dirs = dirByBase.get(base)!;
    if (dirs.size === 1) {
      const onlyDir = Array.from(dirs)[0]!;
      return `${base} (${onlyDir})`;
    }
    return base;
  });
}

function detectVehicleInText(text: string): string | null {
  const vehicles = detectVehiclesInText(text);
  return vehicles.length > 0 ? vehicles.join(' + ') : null;
}

function detectMeetingPoint(
  text: string,
  headerTitle: string,
  shipName: string | null
): string | null {
  const combined = `${headerTitle} ${text}`;
  const lower = combined.toLowerCase();

  const kaiMatch = /\bkai\s*(8|21)\b/i.exec(combined);
  if (kaiMatch && kaiMatch[1]) return `Kai ${kaiMatch[1]}`;

  if (lower.includes('prostneset')) return 'Prostneset';
  if (lower.includes('breivika')) return 'Breivika';
  if (lower.includes('radisson')) return 'Radisson Blu';
  if (lower.includes('fredrik langes') || lower.includes('at shop')) {
    return 'Tromsø Outdoor Shop';
  }

  const isAfternoonShip =
    lower.includes('14:15') ||
    lower.includes('14.15') ||
    /\bhg\b/i.test(headerTitle) ||
    Boolean(shipName && (lower.includes('hurtigruten') || lower.includes('havila') || lower.includes('capella') || lower.includes('castor') || lower.includes('polaris') || lower.includes('pollux')));

  if (isAfternoonShip) {
    return 'Prostneset';
  }

  return null;
}

export function matchRegularTourTitle(headerTitle: string): string | null {
  const lower = headerTitle.toLowerCase();

  if (
    lower.includes('lyngen') ||
    lower.includes('fjord tour') ||
    lower.includes('fjord adventure')
  ) {
    return 'Lyngen Fjord Tour';
  }

  // Coastal cruise (Hurtigruten / Havila) regular tours
  if (/\bm5\b/.test(lower) || (lower.includes('ski') && /14[:.]15/.test(lower))) {
    return 'HG ski trip';
  }
  if (/\bn5\b/.test(lower) || (lower.includes('snowshoe') && /14[:.]15/.test(lower))) {
    return 'HG snowshoe trip';
  }

  if (lower.includes('coffe') || lower.includes('coffee')) {
    return 'Coffee trip';
  }
  if (lower.includes('fatbik')) {
    return 'Fatbike trip';
  }
  if (lower.includes('brosmetind') || lower.includes('sightseeing hike')) {
    return 'Sightseeing hike';
  }
  if (lower.includes('w 104') || lower.includes('hill hike')) {
    return 'Hill hike';
  }
  if (lower.includes('w 103') || (lower.includes('snowshoe') && /10[:.]00/.test(lower))) {
    return 'Easy snowshoe trip';
  }
  if (lower.includes('w 101') || lower.includes('ski trip')) {
    if (lower.includes('extra')) {
      return 'Ski trip extra';
    }
    if (/1[3-9][:.]\d\d|afternoon/.test(lower)) {
      return 'Ski trip afternoon';
    }
    return 'Ski trip morning';
  }

  return null;
}

const KNOWN_PARTNERS: readonly { pattern: RegExp; label: string }[] = [
  { pattern: /\bnext\s+travel\s+nordic\b/i, label: 'Next Travel Nordic' },
  { pattern: /\bdelta\s+of\s+scandinavia\b/i, label: 'Delta of Scandinavia' },
  { pattern: /\bbest\s+arctic\b/i, label: 'Best Arctic' },
  { pattern: /\bnordic\s+tours\b/i, label: 'Nordic Tours' },
  { pattern: /\bbaraka\b/i, label: 'Baraka' },
  { pattern: /\bintrepid\b/i, label: 'Intrepid' },
  { pattern: /\bs\.h\.tours\b/i, label: 'S.H.Tours' },
  { pattern: /\btui\b/i, label: 'TUI' },
  { pattern: /\becs\b/i, label: 'ECS' },
];

function buildDisplayTourName(params: {
  headerTitle: string;
  cellText: string;
  shipName: string | null;
  tourCategory: TourCategory;
}): string {
  const { headerTitle, cellText, shipName, tourCategory } = params;
  const lowerHeader = headerTitle.toLowerCase();
  const activityLabel = activityDisplayLabel(tourCategory);

  const regularTitle = matchRegularTourTitle(headerTitle);
  if (regularTitle) {
    if (shipName && !regularTitle.toLowerCase().includes(shipName.toLowerCase())) {
      return `${regularTitle} · ${shipName}`;
    }
    return regularTitle;
  }

  const isGenericHeader =
    lowerHeader.startsWith('group booking') ||
    lowerHeader.startsWith('multyday');

  if (isGenericHeader) {
    if (shipName) {
      return `${shipName} · ${activityLabel}`;
    }
    const partner = KNOWN_PARTNERS.find((p) => p.pattern.test(cellText));
    if (partner) {
      return `${partner.label} · ${activityLabel}`;
    }
    if (/\bprivate\b/i.test(cellText)) {
      return `Private · ${activityLabel}`;
    }
    return `${activityLabel} (${headerTitle})`;
  }

  if (shipName && !lowerHeader.includes(shipName.toLowerCase())) {
    return `${headerTitle} · ${shipName}`;
  }

  return headerTitle || 'Scheduled Tour';
}

function classifyCellColor(hexColor: string): TourColorStatus {
  if (!hexColor || hexColor === '#ffffff' || hexColor.toLowerCase() === '#ffffff') {
    return 'open';
  }
  const clean = hexColor.replace('#', '').trim();
  if (clean.length !== 6) return 'open';

  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);

  if (r > 190 && g < 80 && b < 80) return 'closed';
  if (g > 170 && r < 140 && b < 140) return 'confirmed';
  if (r > 200 && g > 200 && b < 100) return 'pending';

  return 'open';
}

function normalizeNameForMatch(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function extractStaffHeaderPrimaryName(rawHeader: string): string {
  const withoutParens = rawHeader.replace(/\([^)]*\)/g, ' ');
  const beforePercent = withoutParens.split(/\d+\s*%/)[0] ?? withoutParens;
  return normalizeNameForMatch(beforePercent);
}

function extractHeaderParenInitials(rawHeader: string): string[] {
  const out: string[] = [];
  for (const m of rawHeader.matchAll(/\(([^)]+)\)/g)) {
    const inside = (m[1] ?? '').trim().toLowerCase();
    if (/^[a-zæøå]{2,3}$/.test(inside)) {
      out.push(inside);
    }
  }
  return out;
}

function findStaffColumnIndex(
  headerRow: string[],
  profile: GuideProfile,
  matrix?: string[][]
): number {
  const targetNorm = normalizeNameForMatch(profile.fullName || '');
  const targetFirst = targetNorm.split(' ')[0] ?? '';
  const targetInit = profile.initials.trim().toLowerCase();
  const maxCol = Math.min(STAFF_COL_END, headerRow.length - 1);

  const columns: { c: number; raw: string; primary: string; parenInits: string[] }[] = [];
  for (let c = STAFF_COL_START; c <= maxCol; c++) {
    const raw = normalizeHeader(headerRow[c]);
    if (!raw) continue;
    columns.push({
      c,
      raw,
      primary: extractStaffHeaderPrimaryName(raw),
      parenInits: extractHeaderParenInitials(raw),
    });
  }

  // 1. Exact header primary name match (e.g. "Lukas" -> "lukas", never "Lukasz"; "Ana" -> "ana", never "Ivana";
  //    "Ida-Lina Berg" or "Ida Lina" -> "ida lina"; "Kateřina Novak" -> "katerina")
  if (targetNorm) {
    for (const col of columns) {
      if (!col.primary) continue;
      if (
        col.primary === targetNorm ||
        targetNorm.startsWith(`${col.primary} `) ||
        (targetFirst.length >= 2 && col.primary === targetFirst)
      ) {
        return col.c;
      }
    }
  }

  // 2. Explicit parenthesized initials in header, e.g. "Annika 20% (ak)", "Ida-Lina 20% (id)", "Ivana ... (iv)"
  if (targetInit) {
    for (const col of columns) {
      if (col.parenInits.includes(targetInit)) {
        return col.c;
      }
    }
  }

  // 3. Whole-word token match in header primary name (e.g. "Ida" -> "Ida-Lina", never substring like "lukas" in "lukasz")
  if (targetFirst.length >= 2) {
    for (const col of columns) {
      const tokens = col.primary.split(' ').filter(Boolean);
      if (tokens.includes(targetFirst)) {
        return col.c;
      }
    }
  }

  // 4. Fallback: scan staff column cells for standalone matching initials (e.g. "le", "ls", "lk", "kt", "he", "mh", "to")
  if (targetInit && matrix && matrix.length > 2) {
    let bestCol = -1;
    let bestCount = 0;
    for (const col of columns) {
      let hits = 0;
      for (let r = 2; r < matrix.length; r++) {
        const cell = (matrix[r]?.[col.c] || '').toString().trim().toLowerCase();
        if (!cell) continue;
        if (cell === targetInit) {
          hits += 3;
        } else {
          const toks = cell.split(/[^a-z0-9æøå]+/).filter(Boolean);
          if (toks.includes(targetInit) && !isOnDutyMarker(cell)) {
            hits += 1;
          }
        }
      }
      if (hits > bestCount) {
        bestCount = hits;
        bestCol = col.c;
      }
    }
    if (bestCol !== -1) {
      return bestCol;
    }
  }

  if (
    (targetFirst === 'michal' || targetInit === 'mh') &&
    headerRow.length > MICHAL_CR_COL_INDEX
  ) {
    return MICHAL_CR_COL_INDEX;
  }

  return -1;
}

function isOnDutyMarker(cellLower: string): boolean {
  return (
    cellLower.includes('work') ||
    cellLower.includes('rc') ||
    cellLower.includes('sato') ||
    cellLower.includes('first aid') ||
    cellLower.includes('training') ||
    cellLower.includes('inventory') ||
    cellLower.includes('email') ||
    cellLower.includes('guiding') ||
    cellLower.includes('course') ||
    cellLower.includes('military')
  );
}

const AMBIGUOUS_WORD_INITIALS = new Set([
  'to', 'he', 'in', 'no', 'at', 'on', 'or', 'as', 'is', 'by', 'an',
  'am', 'pm', 'so', 'do', 'go', 'up', 'my', 'we', 'me', 'be', 'if',
  'of', 'it', 'us', 'ok',
]);

function cellContainsGuideInitials(cellValue: unknown, guideInitials: string): boolean {
  const targetClean = guideInitials.trim();
  if (!targetClean) return false;
  const targetLower = targetClean.toLowerCase();

  const raw = (cellValue ?? '').toString().trim();
  if (!raw) return false;

  const tokens = raw.split(/[^A-Za-z0-9ÆØÅæøå]+/).filter((t) => t.length > 0);
  if (tokens.length === 0) return false;

  const isAmbiguous = AMBIGUOUS_WORD_INITIALS.has(targetLower);
  const allShortInitials = tokens.every((t) => t.length <= 3 && !/^\d+$/.test(t));

  for (const token of tokens) {
    if (token.toLowerCase() !== targetLower) continue;
    if (!isAmbiguous) return true;
    // For ambiguous English words like "to" or "he", require at least one uppercase letter
    // (e.g. "To", "TO", "He", "HE"), unless the entire cell is just short initials ("to", "to/mh")
    if (/[A-ZÆØÅ]/.test(token) || allShortInitials) {
      return true;
    }
  }

  return false;
}

function staffCellHasOwnInitialsToken(rawCell: string, guideInitials: string): boolean {
  const targetLower = guideInitials.trim().toLowerCase();
  if (!targetLower) return false;
  const tokens = rawCell
    .toLowerCase()
    .split(/[^a-z0-9æøå]+/)
    .filter((t) => t.length > 0);
  return tokens.includes(targetLower);
}

function isExplicitDayOffKeyword(cellLower: string): boolean {
  return (
    cellLower.includes('off') ||
    cellLower.includes('holiday') ||
    cellLower.includes('avspasering') ||
    cellLower.includes('unpaid') ||
    cellLower.includes('leave') ||
    cellLower.includes('request') ||
    cellLower.includes('permisjon') ||
    cellLower.includes('not available') ||
    cellLower.includes('unavailable')
  );
}

function isDayOffMarker(rawCell: string, guideInitials: string): boolean {
  const cellLower = rawCell.toLowerCase();
  if (!cellLower) return false;
  if (isExplicitDayOffKeyword(cellLower)) {
    return true;
  }
  const targetLower = guideInitials.trim().toLowerCase();
  // Non-ambiguous initials anywhere in the cell (even combined with other text, e.g. "ls skatteetaten", "9.11. lk")
  if (targetLower && !AMBIGUOUS_WORD_INITIALS.has(targetLower) && staffCellHasOwnInitialsToken(rawCell, targetLower)) {
    return true;
  }
  // Ambiguous initials (e.g. "he - from next period", "to") count as day off unless cell is an on-duty note
  if (targetLower && !isOnDutyMarker(cellLower) && staffCellHasOwnInitialsToken(rawCell, targetLower)) {
    return true;
  }
  return false;
}

function findRentalCenterColIndex(headerRow: string[]): number {
  const maxScan = Math.min(10, headerRow.length - 1);
  for (let c = 0; c <= maxScan; c++) {
    const h = normalizeHeader(headerRow[c]).toLowerCase();
    if (h.includes('rental center') || h.includes('rental centre')) {
      return c;
    }
  }
  return RENTAL_CENTER_COL_INDEX;
}

function findGuideNotesColIndex(headerRow: string[]): number {
  const maxScan = Math.min(21, headerRow.length - 1);
  for (let c = 3; c <= maxScan; c++) {
    const h = normalizeHeader(headerRow[c]).toLowerCase();
    if (h.includes('guide note') || h.includes('guides note')) {
      return c;
    }
  }
  return GUIDE_NOTES_COL_INDEX;
}

function findGuidesOnDutyColIndex(headerRow: string[]): number {
  for (let c = 20; c < Math.min(STAFF_COL_START, headerRow.length); c++) {
    const h = normalizeHeader(headerRow[c]).toLowerCase();
    if (h.includes('guides on duty')) {
      return c;
    }
  }
  return GUIDES_ON_DUTY_COL_INDEX;
}

function findMinibusDriversColIndex(headerRow: string[]): number {
  for (let c = 20; c < Math.min(STAFF_COL_START, headerRow.length); c++) {
    const h = normalizeHeader(headerRow[c]).toLowerCase();
    if (
      h.includes('minibus driver') ||
      h.includes('drivers on duty') ||
      h.includes('driver on duty')
    ) {
      return c;
    }
  }
  return -1;
}

export function parseGuideDayNotes(
  matrix: string[][],
  notes: string[][],
  comments: SheetCommentItem[],
  targetDate: Date = new Date()
): GuideDayNotes | null {
  const targetRowIdx = findRowIndexForDate(matrix, targetDate);
  if (targetRowIdx === -1) return null;

  const headerRow = matrix[1] || [];
  const colIdx = findGuideNotesColIndex(headerRow);
  const row = matrix[targetRowIdx] || [];
  const noteRow = notes[targetRowIdx] || [];

  const text = (row[colIdx] || '').toString().trim();
  const cellNote = (noteRow[colIdx] || '').toString().trim() || null;

  const sheetRowNumber = targetRowIdx + 1;
  const col1Based = colIdx + 1;
  const matchedComments = comments.filter(
    (com) => com.row === sheetRowNumber && com.column === col1Based
  );
  const commentsList: ThreadedComment[] = matchedComments.map((com) => ({
    author: com.author || 'Office',
    content: com.comment,
    cell: com.cell,
    replies: Array.isArray(com.replies) ? com.replies : [],
  }));

  if (!text && !cellNote && commentsList.length === 0) {
    return null;
  }

  return { text, cellNote, commentsList };
}

export function cellMarksGuideSupervisor(
  rawGuidesCell: string,
  initials: string
): boolean {
  const text = String(rawGuidesCell || '').trim();
  const init = String(initials || '').trim();
  if (!text || !init) return false;
  const escaped = init.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `(?:^|[^A-Za-zÆØÅæøå])${escaped}(?:\\s*\\([^)]*\\))*\\s*\\([^)]*\\bgs\\b[^)]*\\)`,
    'i'
  );
  return re.test(text);
}

export function calculateDutyStatus(
  matrix: string[][],
  targetRowIdx: number,
  profile: GuideProfile,
  assignmentsCount: number
): DutyStatus {
  const hasMatrix = targetRowIdx !== -1 && Array.isArray(matrix) && matrix.length >= 2;
  const headerRow = hasMatrix ? (matrix[1] || []) : [];
  const row = hasMatrix ? (matrix[targetRowIdx] || []) : [];

  const rentalColIdx = hasMatrix ? findRentalCenterColIndex(headerRow) : RENTAL_CENTER_COL_INDEX;
  const guidesOnDutyColIdx = hasMatrix
    ? findGuidesOnDutyColIndex(headerRow)
    : GUIDES_ON_DUTY_COL_INDEX;
  const minibusDriversColIdx = hasMatrix ? findMinibusDriversColIndex(headerRow) : -1;

  const rawRentalCell = hasMatrix ? (row[rentalColIdx] || '').toString().trim() : '';
  const rawGuidesCell = hasMatrix ? (row[guidesOnDutyColIdx] || '').toString().trim() : '';
  const rawDriversCell =
    hasMatrix && minibusDriversColIdx >= 0
      ? (row[minibusDriversColIdx] || '').toString().trim()
      : '';

  const inRentalCenter = hasMatrix && cellContainsGuideInitials(rawRentalCell, profile.initials);
  const inGuidesOnDuty = hasMatrix && cellContainsGuideInitials(rawGuidesCell, profile.initials);
  const isGuideSupervisor =
    hasMatrix && cellMarksGuideSupervisor(rawGuidesCell, profile.initials);
  const inMinibusDrivers =
    hasMatrix && rawDriversCell.length > 0 && cellContainsGuideInitials(rawDriversCell, profile.initials);

  if (assignmentsCount > 0) {
    if (inRentalCenter) {
      return {
        type: 'tour',
        title: `${assignmentsCount} Tour${assignmentsCount > 1 ? 's' : ''} + Rental Center`,
        detail: isGuideSupervisor
          ? `Guide Supervisor (GS) · Also listed in Rental Center (Col C): "${rawRentalCell}".`
          : `Also listed in Rental Center (Col C): "${rawRentalCell}".`,
        alsoRentalCenter: true,
        rentalCenterNote: rawRentalCell,
        isGuideSupervisor,
      };
    }
    return {
      type: 'tour',
      title: `${assignmentsCount} Tour${assignmentsCount > 1 ? 's' : ''} Assigned`,
      detail: isGuideSupervisor
        ? 'Stepping in as Guide Supervisor (GS) in Guides on Duty.'
        : 'Scheduled in field operations today.',
      isGuideSupervisor,
    };
  }

  if (!hasMatrix) {
    if (Array.isArray(matrix) && matrix.length >= 3 && targetRowIdx === -1) {
      return {
        type: 'base',
        title: 'Date Not Synced',
        detail: 'Outside the synced schedule window — check the Google Sheet for older or further dates.',
      };
    }
    return {
      type: 'base',
      title: 'No Tours Scheduled',
      detail: 'Check dispatch for base duties.',
    };
  }

  // 0-tour days: check Column C (Rental Center), Guides on Duty, and Minibus Drivers first
  if (inRentalCenter && inGuidesOnDuty) {
    return {
      type: 'base',
      title: isGuideSupervisor ? 'Guide Supervisor + RC' : 'Rental Center + Guiding (No Tour)',
      detail: isGuideSupervisor
        ? `Guide Supervisor (GS) · Listed in Rental Center ("${rawRentalCell}") and Guides on Duty.`
        : `Listed in Rental Center ("${rawRentalCell}") and Guides on Duty — no tour assigned yet.`,
      alsoRentalCenter: true,
      rentalCenterNote: rawRentalCell,
      isGuideSupervisor,
    };
  }

  if (inRentalCenter) {
    return {
      type: 'base',
      title: isGuideSupervisor ? 'Guide Supervisor + RC' : 'Rental Center',
      detail: isGuideSupervisor
        ? `Guide Supervisor (GS) · Listed in Rental Center (Col C): "${rawRentalCell}".`
        : `Listed in Rental Center (Col C): "${rawRentalCell}".`,
      alsoRentalCenter: true,
      rentalCenterNote: rawRentalCell,
      isGuideSupervisor,
    };
  }

  if (inGuidesOnDuty) {
    return {
      type: 'base',
      title: isGuideSupervisor ? 'Guide Supervisor (GS)' : 'Guiding — No Tour Assigned',
      detail: isGuideSupervisor
        ? 'Stepping in as Guide Supervisor (GS) — no tour assigned yet.'
        : 'Listed in Guides on Duty, with no tour assigned yet.',
      isGuideSupervisor,
    };
  }

  if (inMinibusDrivers) {
    return {
      type: 'base',
      title: 'Minibus Driver Duty',
      detail: `Listed in Minibus Drivers: "${rawDriversCell}".`,
    };
  }

  const nameColIdx = findStaffColumnIndex(headerRow, profile, matrix);

  if (nameColIdx === -1) {
    return profile.contractType === 'full-time'
      ? { type: 'base', title: 'Base / Workshop Duty', detail: 'No tour assigned. On duty at shop/base.' }
      : { type: 'day_off', title: 'Day Off', detail: 'No tours or shift assigned today.' };
  }

  const rawCell = (row[nameColIdx] || '').toString().trim();
  const cellLower = rawCell.toLowerCase();

  if (cellLower.length === 0) {
    if (profile.contractType === 'full-time') {
      return {
        type: 'base',
        title: 'Base / Workshop Duty',
        detail: 'On duty at Tromsø Outdoor (Rental Centre/Workshop). No tours.',
      };
    }
    return {
      type: 'day_off',
      title: 'Day Off',
      detail: 'No shift scheduled today.',
    };
  }

  if (isDayOffMarker(rawCell, profile.initials)) {
    return {
      type: 'day_off',
      title: 'Day Off / Leave',
      detail: `Marked "${rawCell}" in your schedule column.`,
    };
  }

  if (isOnDutyMarker(cellLower)) {
    return {
      type: 'base',
      title: 'On Duty (Base / Training)',
      detail: `Schedule note: "${rawCell}".`,
    };
  }

  if (profile.contractType === 'full-time') {
    return {
      type: 'day_off',
      title: 'Day Off / Leave',
      detail: `Marked "${rawCell}" in your schedule column.`,
    };
  }

  return {
    type: 'base',
    title: 'Scheduled on Duty',
    detail: `Roster note: "${rawCell}".`,
  };
}

export function findRowIndexForDate(matrix: string[][], targetDate: Date): number {
  if (!matrix || matrix.length < 3) return -1;

  const dayNumber = targetDate.getDate();
  const monthNames = [
    'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
    'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER',
  ];
  const targetMonth = monthNames[targetDate.getMonth()] ?? '';

  let currentMonth = '';
  let sawAnyMonthHeader = false;
  for (let r = 0; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row) continue;

    const col0 = (row[0] || '').toString().trim().toUpperCase();
    if (monthNames.includes(col0)) {
      currentMonth = col0;
      sawAnyMonthHeader = true;
      continue;
    }

    const col1Day = parseInt((row[1] || '').toString().trim(), 10);
    if (currentMonth === targetMonth && col1Day === dayNumber) {
      return r;
    }
  }

  // Only fall back to day-number-only matching if the sheet has no month headers at all.
  // Never silently match the same day in a different month (e.g. Jan 3 when Dec 3 is outside the synced window).
  if (!sawAnyMonthHeader) {
    for (let r = 0; r < matrix.length; r++) {
      const col1Day = parseInt((matrix[r]?.[1] || '').toString().trim(), 10);
      if (col1Day === dayNumber) {
        return r;
      }
    }
  }

  return -1;
}

export function findUpcomingDaysOff(
  matrix: string[][],
  notes: string[][],
  comments: SheetCommentItem[],
  backgrounds: string[][],
  fontLines: string[][],
  profile: GuideProfile,
  fromDate: Date = new Date(),
  daysAhead: number = 14
): UpcomingDayOff[] {
  if (!matrix || matrix.length < 3) return [];

  const upcoming: UpcomingDayOff[] = [];
  for (let offset = 1; offset <= daysAhead; offset++) {
    const d = new Date(fromDate);
    d.setDate(d.getDate() + offset);
    const { assignments, targetRowIdx } = parseGuideAssignments(
      matrix,
      notes,
      comments,
      backgrounds,
      fontLines,
      profile.initials,
      d
    );
    if (targetRowIdx === -1) continue;
    const status = calculateDutyStatus(matrix, targetRowIdx, profile, assignments.length);
    if (status.type === 'day_off') {
      upcoming.push({
        dateLabel: d.toLocaleDateString('en-GB', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
        }),
        isoKey: osloDateKey(d),
        reason: status.detail,
      });
    }
    if (upcoming.length >= 4) break;
  }

  return upcoming;
}

const NON_GUIDE_TOKENS = new Set([
  'c2', 'c3', 'c4', 'caravelle', 'caravelles', 'carvelle', 'carvelles', 'minibus', 'taxi', 'taxis', 'maxitaxi', 'maxi', 'bus', 'van', 'car', 'cars',
  'drive', 'drives', 'driver', 'drivers', 'driving', 'guide', 'guides',
  'up', 'down',
  'pax', 'kai', 'prostneset', 'breivika', 'radisson', 'shop',
  'hg', 'hurtigruten', 'havila', 'capella', 'castor', 'polaris', 'pollux',
  'finnmarken', 'midnatsol', 'trollfjord', 'kong', 'harald', 'nordkapp', 'nordlys', 'nordnorge',
  'richard', 'vesteralen', 'polarlys', 'mein', 'schiff', 'fred', 'olsen',
  'ski', 'skis', 'xc', 'snowshoe', 'snowshoes', 'fatbike', 'bike', 'bikes', 'hill', 'hike', 'coffee', 'trip', 'tour', 'charter',
  'gear', 'equipment', 'bag', 'bags', 'sled', 'guest', 'guests', 'everyone', 'everybody', 'people',
  'tverrfjellet', 'rundfjellet', 'malangen', 'charlottenlund', 'tove', 'kvaloya', 'kvaløya', 'lyngen',
  'open', 'closed', 'yes', 'tbd', 'new', 'extra', 'group', 'private', 'vip',
  'one', 'two', 'three', 'four', 'five', 'six',
  'hrs', 'hr', 'min', 'max', 'day', 'etc',
  'key', 'keys', 'box', 'map', 'kit', 'aid', 'tel', 'sms', 'pin', 'gps', 'ice', 'wet', 'dry', 'hot', 'tea', 'cup', 'tag', 'hat', 'fee', 'pay', 'due', 'ask',
  'and', 'for', 'the', 'but', 'not', 'per', 'via', 'from', 'with', 'or', 'of', 'if',
  'her', 'him', 'his', 'she', 'you', 'our', 'its', 'them', 'they', 'who', 'how', 'why',
  'all', 'any', 'out', 'off', 'now', 'too', 'yet', 'far', 'few', 'own', 'way', 'end',
  'are', 'was', 'has', 'had', 'did', 'can', 'get', 'got', 'let', 'put', 'set', 'run', 'see', 'use', 'try',
  'add', 'big', 'low', 'top', 'back', 'both', 'then', 'also', 'only', 'just', 'take',
]);

// Common short English/Norwegian words: only ignored when all-lowercase in prose
// (capitalized tokens like "To", "TO", "He", "HE", "No", "Am" are kept as guide initials!)
const LOWERCASE_ONLY_STOPWORDS = new Set([
  'to', 'he', 'in', 'no', 'at', 'on', 'as', 'is', 'by', 'an',
  'am', 'pm', 'so', 'do', 'go', 'up', 'my', 'we', 'me', 'be', 'if',
  'it', 'us', 'ok', 'h',
]);

// Lowercase words that commonly appear right before "up" / "down" or "drives"
// in non-driver notes (deliberately excludes real 2-letter guide initials like "to" and "he").
const DIRECTION_NON_DRIVER_WORDS = new Set([
  'go', 'be', 'is', 'in', 'on', 'or', 'by', 'of', 'it', 'us', 'we', 'my', 'me',
  'so', 'do', 'if', 'ok', 'no', 'at', 'as', 'an', 'am',
  'her', 'him', 'his', 'she', 'you', 'our', 'its', 'them', 'they',
  'set', 'get', 'got', 'put', 'run', 'cut', 'let', 'pay', 'buy', 'see', 'sit', 'lie',
  'lay', 'top', 'way', 'far', 'all', 'not', 'and', 'for', 'the', 'but', 'now',
  'out', 'off', 'too', 'any', 'big', 'end', 'add', 'eat', 'use', 'mix', 'fix',
  'own', 'act', 'dry', 'tie', 'low', 'mid', 'sub', 'car', 'try', 'can', 'has', 'had',
  'are', 'was', 'did', 'few', 'yet', 'who', 'how', 'why', 'day', 'key', 'max', 'min',
  'pick', 'drop', 'meet', 'walk', 'head', 'come', 'take', 'wait', 'stay',
  'turn', 'move', 'step', 'look', 'slow', 'cool', 'warm', 'shut', 'hold',
  'pull', 'push', 'fall', 'calm', 'hand', 'send', 'back', 'both', 'half',
  'full', 'next', 'last', 'just', 'only', 'also', 'then', 'when', 'from',
  'with', 'extra', 'private', 'skis', 'bikes', 'snowshoes', 'guests', 'guest',
  'everyone', 'everybody', 'people', 'group', 'gear', 'equipment', 'bags', 'bag', 'sled',
]);

function extractStaffFirstNamesLower(headerRow: string[]): Set<string> {
  const staffFirstNamesLower = new Set<string>();
  const maxStaffCol = Math.min(STAFF_COL_END, headerRow.length - 1);
  for (let sc = STAFF_COL_START; sc <= maxStaffCol; sc++) {
    const h = normalizeHeader(headerRow[sc]).toLowerCase();
    for (const part of h.split(/[^a-zæøå]+/)) {
      if (part.length >= 3) staffFirstNamesLower.add(part);
    }
  }
  return staffFirstNamesLower;
}

function extractAssignedGuidesFromCell(
  cellText: string,
  staffFirstNamesLower: Set<string>,
  knownStaffInitials: Set<string> = new Set()
): string[] {
  const cleaned = cellText
    .replace(/\b\d{1,2}[:.]\d{2}\s*[-–]\s*\d{1,2}(?:[:.]\d{2})?\b/g, ' ')
    .replace(/\b\d{1,2}:\d{2}\b/g, ' ')
    .replace(/\bcarav?elle\s*#?\s*[234]\b/gi, ' ')
    .replace(/\bkai\s*(?:8|21)\b/gi, ' ')
    .replace(/\b\d+\s*pax\b/gi, ' ');

  // Track which tokens appear outside parentheses so unknown prose inside "(take the key)"
  // is never misclassified as a guide while real staff inside "(Kt joins)" still match.
  const outsideParensText = cleaned.replace(/\([^)]*\)/g, ' ');
  const outsideTokensLower = new Set(
    outsideParensText
      .split(/[^A-Za-zÆØÅæøå]+/)
      .filter((t) => t.length > 0)
      .map((t) => t.toLowerCase())
  );

  const rawTokens = cleaned.split(/[^A-Za-zÆØÅæøå]+/).filter((t) => t.length > 0);
  const allShortTokens = rawTokens.length > 0 && rawTokens.every((t) => t.length <= 3);
  const hasKnownStaffList = knownStaffInitials.size > 0;
  const found: string[] = [];
  const seen = new Set<string>();

  for (const token of rawTokens) {
    const lower = token.toLowerCase();
    if (NON_GUIDE_TOKENS.has(lower)) continue;

    const isAllLower = token === lower;
    if (LOWERCASE_ONLY_STOPWORDS.has(lower) && isAllLower && !allShortTokens) {
      continue;
    }

    const isKnownInitials = knownStaffInitials.has(lower);
    const isStaffName = staffFirstNamesLower.has(lower);
    // 3-letter words like "key" / "max" are NEVER accepted unless they match a real staff
    // initial or staff first name (e.g. "Ana", "Ida"). Unknown 2-letter tokens are only
    // accepted when capitalized outside parentheses (e.g. brand-new guide not yet in cols 68..105).
    const isFallbackTwoLetter =
      token.length === 2 &&
      (!hasKnownStaffList || (!isAllLower && outsideTokensLower.has(lower)));

    if ((isKnownInitials || isStaffName || isFallbackTwoLetter) && !seen.has(lower)) {
      seen.add(lower);
      found.push(token);
    }
  }

  return found;
}

function extractDriverCandidatesFromGroup(
  groupRaw: string,
  staffFirstNamesLower: Set<string>,
  knownStaffInitials: Set<string> = new Set()
): string[] {
  const rawTokens = groupRaw.split(/[^A-Za-zÆØÅæøå]+/).filter((t) => t.length > 0);
  const hasKnownStaffList = knownStaffInitials.size > 0;
  const found: string[] = [];
  const seen = new Set<string>();

  for (const token of rawTokens) {
    const lower = token.toLowerCase();
    if (NON_GUIDE_TOKENS.has(lower)) continue;
    if (token === lower && DIRECTION_NON_DRIVER_WORDS.has(lower)) continue;

    const isKnownInitials = knownStaffInitials.has(lower);
    const isStaffName = staffFirstNamesLower.has(lower);
    const isFallbackTwoLetter =
      token.length === 2 && (!hasKnownStaffList || token !== lower);
    if ((isKnownInitials || isStaffName || isFallbackTwoLetter) && !seen.has(lower)) {
      seen.add(lower);
      found.push(token);
    }
  }

  return found;
}

export interface ParsedTourCellRoles {
  guideText: string;
  driverText: string;
  guides: string[];
  drivers: string[];
  driverLabel: string | null;
}

export interface TourRoleContext {
  guidesOnDutyTokens?: Set<string>;
  minibusDriverTokens?: Set<string>;
  knownStaffInitials?: Set<string>;
}

const MINIBUS_NON_PERSON_WORDS = new Set([
  'plus', 'small', 'large', 'tromsø', 'tromso', 'arctic', 'blue', 'white', 'black',
  'red', 'green', 'yellow', 'grey', 'gray', 'silver', 'full', 'half', 'empty',
  'double', 'single', 'second', 'first', 'morning', 'afternoon', 'evening', 'night',
  'today', 'tomorrow', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday',
  'saturday', 'sunday', 'max', 'seats', 'seat', 'departure', 'return', 'transfer',
  'shuttle', 'sprinter', 'trailer', 'trailers', 'roofbox', 'skibox', 'customers',
  'customer', 'clients', 'client', 'joins', 'more', 'than', 'only',
]);

function extractCleanDutyTokens(rawCell: string): string[] {
  if (!rawCell) return [];
  const withoutParens = rawCell.replace(/\([^)]*\)/g, ' ');
  return withoutParens
    .split(/[^A-Za-zÆØÅæøå]+/)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 2 && !NON_GUIDE_TOKENS.has(t) && !LOWERCASE_ONLY_STOPWORDS.has(t));
}

function buildDayTourRoleContext(
  matrix: string[][],
  targetRowIdx: number,
  fontLineRow: string[],
  staffFirstNamesLower: Set<string>
): TourRoleContext {
  const headerRow = matrix[1] || [];
  const row = matrix[targetRowIdx] || [];
  const rentalColIdx = findRentalCenterColIndex(headerRow);
  const guidesOnDutyColIdx = findGuidesOnDutyColIndex(headerRow);
  const minibusDriversColIdx = findMinibusDriversColIndex(headerRow);

  const rentalRaw = (row[rentalColIdx] || '').toString().trim();
  const guidesRaw = (row[guidesOnDutyColIdx] || '').toString().trim();
  const minibusStrike =
    minibusDriversColIdx !== -1 &&
    (fontLineRow[minibusDriversColIdx] || '').toString().toLowerCase().includes('line-through');
  const minibusRaw =
    minibusDriversColIdx !== -1 && !minibusStrike
      ? (row[minibusDriversColIdx] || '').toString().trim()
      : '';

  const staffInitialsMap = buildStaffInitialsMap(matrix);
  const knownStaffInitials = new Set<string>(Object.keys(staffInitialsMap));
  for (const tok of extractCleanDutyTokens(rentalRaw)) {
    if (tok.length <= 3) knownStaffInitials.add(tok);
  }

  const guidesOnDutyTokens = new Set<string>();

  for (const tok of extractCleanDutyTokens(guidesRaw)) {
    guidesOnDutyTokens.add(tok);
    if (tok.length <= 3) knownStaffInitials.add(tok);
    const mapped = staffInitialsMap[tok];
    if (mapped && !mapped.includes('/')) {
      for (const word of mapped.split(/[^A-Za-zÆØÅæøå]+/)) {
        const w = word.toLowerCase();
        if (w.length >= 3) guidesOnDutyTokens.add(w);
      }
    }
  }

  const minibusDriverTokens = new Set<string>();
  for (const tok of extractCleanDutyTokens(minibusRaw)) {
    if (tok.length <= 3) knownStaffInitials.add(tok);
    if (!guidesOnDutyTokens.has(tok)) {
      minibusDriverTokens.add(tok);
    }
    const mapped = staffInitialsMap[tok];
    if (mapped) {
      for (const word of mapped.split(/[^A-Za-zÆØÅæøå]+/)) {
        const w = word.toLowerCase();
        if (w.length >= 3 && !guidesOnDutyTokens.has(w)) {
          minibusDriverTokens.add(w);
          if (w === 'mohamed') minibusDriverTokens.add('mohammed');
          else if (w === 'mohammed') minibusDriverTokens.add('mohamed');
        }
      }
    } else if (tok.length === 2) {
      for (const firstName of staffFirstNamesLower) {
        if (firstName.startsWith(tok) && !guidesOnDutyTokens.has(firstName)) {
          minibusDriverTokens.add(firstName);
        }
      }
    }
  }

  return { guidesOnDutyTokens, minibusDriverTokens, knownStaffInitials };
}

const RIDES_WITH_DRIVER_REGEX =
  /([A-Za-zÆØÅæøå]{2,}(?:\s*\/\s*[A-Za-zÆØÅæøå]{2,})*)\s+\b(?:drives?|drivers?|driving)\b(?:\s+\b(up|down)\b)?\s+\bwith\b\s+([A-Za-zÆØÅæøå]{2,}(?:\s*\/\s*[A-Za-zÆØÅæøå]{2,})*)(?:\s+\b(up|down)\b)?(?:\s*(?:&|\/|\+|and)\s*\b(up|down)\b)?/gi;

const DRIVER_CLAUSE_REGEX =
  /([A-Za-zÆØÅæøå]{2,}(?:\s*\/\s*[A-Za-zÆØÅæøå]{2,})*)\s+(?:\b(?:drives?|drivers?|driving)\b(?:\s+\b(?:her|him|them|us|everyone|everybody|all|guests?|pax|group|people|gear|skis|snowshoes|bikes|equipment|bags?)\b)?(?:\s+\b(up|down)\b)?|\b(up|down)\b)(?:\s*(?:&|\/|\+|and)\s*\b(up|down)\b)?/gi;

const MINIBUS_DRIVER_REGEX =
  /([A-Za-zÆØÅæøå]{2,}(?:\s*\/\s*[A-Za-zÆØÅæøå]{2,})*)\s+\bminibus\b/gi;

/**
 * Splits cells like "Le, He drives", "Kt + Mh drives", "Kt Mh drives", "Ls He/Mh drive",
 * "Kt drives with Heli", "Ls Magne minibus", "kt To drives up, Mh down", "kt to up, mh down",
 * or "mh up, taxi down" into separate guide and driver groups while ignoring non-person phrases.
 */
export function parseTourCellRoles(
  cellText: string,
  staffFirstNamesLower: Set<string> = new Set(),
  roleContext?: TourRoleContext
): ParsedTourCellRoles {
  const driverTextChunks: string[] = [];
  const driverLabelChunks: string[] = [];
  const drivers: string[] = [];
  const seenDrivers = new Set<string>();

  const guidesOnDutyTokens = roleContext?.guidesOnDutyTokens ?? new Set<string>();
  const minibusDriverTokens = roleContext?.minibusDriverTokens ?? new Set<string>();
  const knownStaffInitials = roleContext?.knownStaffInitials ?? new Set<string>();
  const knownNamesLower = new Set<string>(staffFirstNamesLower);
  for (const t of minibusDriverTokens) knownNamesLower.add(t);

  const recordDrivers = (
    candidateDrivers: string[],
    firstDirRaw?: string,
    secondDirRaw?: string
  ) => {
    const joined = candidateDrivers.join('/');
    const firstDir = (firstDirRaw || '').toLowerCase();
    const secondDir = (secondDirRaw || '').toLowerCase();
    const label =
      firstDir && (!secondDir || secondDir === firstDir)
        ? `${joined} (${firstDir})`
        : joined;

    driverTextChunks.push(joined);
    driverLabelChunks.push(label);
    for (const d of candidateDrivers) {
      const lower = d.toLowerCase();
      if (!seenDrivers.has(lower)) {
        seenDrivers.add(lower);
        drivers.push(d);
      }
    }
  };

  // Step 1: Handle "Kt drives with Heli" -> Kt is the guide riding with driver Heli
  // (ignores vehicle/object phrases like "Lk drives with Caravelle 2" or "Mh drives with guests")
  const afterRidesWith = cellText.replace(
    RIDES_WITH_DRIVER_REGEX,
    (
      fullMatch,
      riderRaw: string,
      dirBeforeWith?: string,
      driverRaw?: string,
      dirAfterDriver?: string,
      dirSecond?: string
    ) => {
      const candidateDrivers = extractDriverCandidatesFromGroup(
        driverRaw || '',
        knownNamesLower,
        knownStaffInitials
      );
      if (candidateDrivers.length === 0) {
        return fullMatch;
      }
      recordDrivers(
        candidateDrivers,
        dirBeforeWith || dirAfterDriver,
        dirBeforeWith && dirAfterDriver ? dirAfterDriver : dirSecond
      );
      return ` ${riderRaw} `;
    }
  );

  // Step 2: Standard driver clauses ("Mh drives", "To drives up", "Mh down")
  const afterStandardDrivers = afterRidesWith.replace(
    DRIVER_CLAUSE_REGEX,
    (
      fullMatch,
      groupRaw: string,
      dirAfterVerb?: string,
      dirStandalone?: string,
      dirSecond?: string
    ) => {
      const candidateDrivers = extractDriverCandidatesFromGroup(
        groupRaw,
        knownNamesLower,
        knownStaffInitials
      );
      if (candidateDrivers.length === 0) {
        // Not a person (e.g. "minibus driver", "taxi down", "pick up") — keep original text
        return fullMatch;
      }

      recordDrivers(candidateDrivers, dirAfterVerb || dirStandalone, dirSecond);
      return ' ';
    }
  );

  // Step 3: Dedicated minibus driver pattern ("Ls Magne minibus", "Kt+To 16 open Magne minibus")
  // Only classifies <Name> before "minibus" as driver when <Name> is in today's Minibus drivers
  // column OR is not in Guides on duty while another guide is present in the cell.
  const guideText = afterStandardDrivers.replace(
    MINIBUS_DRIVER_REGEX,
    (fullMatch, groupRaw: string, matchOffset: number, fullStr: string) => {
      const rawTokens = groupRaw.split(/[^A-Za-zÆØÅæøå]+/).filter((t) => t.length > 0);
      const candidates: string[] = [];
      for (const token of rawTokens) {
        const lower = token.toLowerCase();
        if (NON_GUIDE_TOKENS.has(lower) || MINIBUS_NON_PERSON_WORDS.has(lower)) continue;
        if (token === lower && DIRECTION_NON_DRIVER_WORDS.has(lower)) continue;
        const isKnown =
          knownStaffInitials.has(lower) ||
          knownNamesLower.has(lower) ||
          (token.length === 2 && token !== lower) ||
          (token.length >= 3 && token[0] !== token[0]!.toLowerCase());
        if (isKnown) {
          candidates.push(token);
        }
      }
      if (candidates.length === 0) return fullMatch;

      const textWithoutMatch =
        fullStr.slice(0, matchOffset) + ' ' + fullStr.slice(matchOffset + fullMatch.length);
      const otherGuidesPresent =
        extractAssignedGuidesFromCell(textWithoutMatch, knownNamesLower, knownStaffInitials)
          .length > 0;

      const allEligibleDrivers = candidates.every((c) => {
        const lower = c.toLowerCase();
        if (minibusDriverTokens.has(lower) && !guidesOnDutyTokens.has(lower)) {
          return true;
        }
        return otherGuidesPresent && !guidesOnDutyTokens.has(lower);
      });

      if (!allEligibleDrivers) {
        return fullMatch;
      }

      recordDrivers(candidates);
      return ' ';
    }
  );

  let finalGuideText = guideText;
  let finalDrivers = drivers;
  let finalDriverLabelChunks = driverLabelChunks;
  let guides = extractAssignedGuidesFromCell(
    finalGuideText,
    knownNamesLower,
    knownStaffInitials
  );

  // Step 4: If someone in today's Minibus drivers column (and not in Guides on duty)
  // appears alongside at least one guide (e.g. "Ls, Magne" or "Ls + Ma"), treat them as Driver.
  if (guides.length >= 2 && minibusDriverTokens.size > 0) {
    const movedToDriver: string[] = [];
    const remainingGuides: string[] = [];
    for (const g of guides) {
      const lower = g.toLowerCase();
      if (minibusDriverTokens.has(lower) && !guidesOnDutyTokens.has(lower)) {
        movedToDriver.push(g);
      } else {
        remainingGuides.push(g);
      }
    }
    if (movedToDriver.length > 0 && remainingGuides.length >= 1) {
      guides = remainingGuides;
      for (const d of movedToDriver) {
        const lower = d.toLowerCase();
        if (!seenDrivers.has(lower)) {
          seenDrivers.add(lower);
          finalDrivers = [...finalDrivers, d];
          finalDriverLabelChunks = [...finalDriverLabelChunks, d];
        }
        const escaped = d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        finalGuideText = finalGuideText.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), ' ');
      }
    }
  }

  // Step 5: If no clear guide was left outside the driver clause (e.g. "Kt/Mh drives")
  // and 2+ people are listed, the first name is always the guide.
  if (guides.length === 0 && finalDrivers.length >= 2) {
    const promotedGuide = finalDrivers[0]!;
    guides = [promotedGuide];
    finalGuideText = `${promotedGuide} ${finalGuideText}`.trim();
    finalDrivers = finalDrivers.slice(1);
    const promotedLower = promotedGuide.toLowerCase();
    finalDriverLabelChunks = finalDriverLabelChunks
      .map((chunk) => {
        const dirMatch = /(\s*\((?:up|down)\))$/i.exec(chunk);
        const dirSuffix = dirMatch ? dirMatch[1] : '';
        const namesPart = dirSuffix ? chunk.slice(0, -dirSuffix.length) : chunk;
        const remaining = namesPart
          .split('/')
          .filter((n) => n.trim().toLowerCase() !== promotedLower);
        return remaining.length > 0 ? `${remaining.join('/')}${dirSuffix}` : '';
      })
      .filter(Boolean);
  }

  const driverText = finalDrivers.join(' ');
  const driverLabel = finalDriverLabelChunks.length > 0 ? finalDriverLabelChunks.join(', ') : null;

  return {
    guideText: finalGuideText,
    driverText,
    guides,
    drivers: finalDrivers,
    driverLabel,
  };
}

function resolveCommentColumnLabel(
  col1Based: number | null,
  tourCol0Based: number,
  isShipBookingBlock: boolean,
  headerRow: string[]
): string | null {
  if (col1Based === null || col1Based < 1) return null;
  if (isShipBookingBlock) {
    if (col1Based === tourCol0Based + 1) return 'Tour';
    if (col1Based === tourCol0Based + 2) return 'Forecast (Boat)';
    if (col1Based === tourCol0Based + 3) return 'On Board (Boat)';
    if (col1Based === tourCol0Based + 4) return 'Shop';
    const raw = normalizeHeader(headerRow[col1Based - 1]);
    if (raw) {
      if (raw.toLowerCase() === 'ship') return 'Ship';
      return raw;
    }
    return null;
  }
  if (col1Based === tourCol0Based + 1) return 'Tour';
  if (col1Based === tourCol0Based + 2) {
    const raw = normalizeHeader(headerRow[col1Based - 1]);
    return raw && raw.length <= 20 ? raw : 'Guests';
  }
  const raw = normalizeHeader(headerRow[col1Based - 1]);
  return raw && raw.length <= 24 ? raw : null;
}

/**
 * Formats guest count for compact tour cards / headers:
 * e.g. "6 pax · 2 boat + 4 shop", "6 pax · 2 boat est. + 4 shop", "7 pax · 7 boat", or "Open".
 */
export function formatGuestCountCompact(
  guestCount: number,
  guestBreakdown?: ShipGuestBreakdown | null
): string {
  if (guestCount <= 0) return 'Open';
  if (!guestBreakdown) return `${guestCount} pax`;

  const { boatCount, boatSource, shopCount } = guestBreakdown;
  const boatTag = boatSource === 'forecast' ? 'boat est.' : 'boat';
  if (boatCount > 0 && shopCount > 0) {
    return `${guestCount} pax · ${boatCount} ${boatTag} + ${shopCount} shop`;
  }
  if (boatCount > 0) {
    return `${guestCount} pax · ${boatCount} ${boatTag}`;
  }
  if (shopCount > 0) {
    return `${guestCount} pax · ${shopCount} shop`;
  }
  return `${guestCount} pax`;
}

/**
 * Formats guest count for detailed logistics cards / modals:
 * e.g. "6 pax (2 boat · On Board + 4 shop)" or "6 pax (2 boat · Forecast + 4 shop)".
 */
export function formatGuestCountDetailed(
  guestCount: number,
  guestBreakdown?: ShipGuestBreakdown | null
): string | null {
  if (guestCount <= 0 && !guestBreakdown) return null;
  if (!guestBreakdown) {
    return guestCount > 0 ? `${guestCount} pax` : null;
  }
  const { boatCount, boatSource, shopCount } = guestBreakdown;
  if (guestCount <= 0) return '0 pax (0 boat, 0 shop)';
  const sourceLabel = boatSource === 'on_board' ? 'On Board' : 'Forecast';
  return `${guestCount} pax (${boatCount} boat · ${sourceLabel} + ${shopCount} shop)`;
}

export function parseGuideAssignments(
  matrix: string[][],
  notes: string[][],
  comments: SheetCommentItem[],
  backgrounds: string[][],
  fontLines: string[][],
  guideCode: string,
  targetDate: Date = new Date()
): { assignments: GuideAssignment[]; targetRowIdx: number } {
  const targetRowIdx = findRowIndexForDate(matrix, targetDate);
  if (targetRowIdx === -1) return { assignments: [], targetRowIdx: -1 };

  const headerRow = matrix[1] || [];
  const row = matrix[targetRowIdx] || [];
  const noteRow = notes[targetRowIdx] || [];
  const bgRow = backgrounds[targetRowIdx] || [];
  const fontLineRow = fontLines[targetRowIdx] || [];

  const assignments: GuideAssignment[] = [];
  const sheetRowNumber = targetRowIdx + 1;
  const staffFirstNamesLower = extractStaffFirstNamesLower(headerRow);
  const roleContext = buildDayTourRoleContext(
    matrix,
    targetRowIdx,
    fontLineRow,
    staffFirstNamesLower
  );

  for (let c = 2; c < row.length; c++) {
    const headerTitle = normalizeHeader(headerRow[c]);
    if (!isTourColumn(c, headerTitle)) continue;

    const cellText = (row[c] || '').toString();
    const lowerCell = cellText.toLowerCase();
    if (!cellText || lowerCell.includes('closed') || lowerCell.includes('canceled') || lowerCell.includes('cancelled')) {
      continue;
    }

    const isStrikethrough = (fontLineRow[c] || '').toString().toLowerCase().includes('line-through');
    if (isStrikethrough) {
      continue;
    }

    const parsedRoles = parseTourCellRoles(cellText, staffFirstNamesLower, roleContext);
    const isGuideMatch = cellContainsGuideInitials(parsedRoles.guideText, guideCode);
    const isDriverMatch =
      parsedRoles.driverText.length > 0 &&
      cellContainsGuideInitials(parsedRoles.driverText, guideCode);

    if (!isGuideMatch && !isDriverMatch) continue;

    const role: GuideAssignmentRole = isGuideMatch ? 'guide' : 'driver';

    const hNext1 = normalizeHeader(headerRow[c + 1]).toLowerCase();
    const hNext2 = normalizeHeader(headerRow[c + 2]).toLowerCase();
    const hNext3 = normalizeHeader(headerRow[c + 3]).toLowerCase();
    const isShipBookingBlock =
      hNext1.replace(/\s+/g, '') === 'forecast' &&
      hNext2 === 'on board' &&
      hNext3 === 'shop';

    let guestCount = 0;
    let guestBreakdown: ShipGuestBreakdown | null = null;
    let shipName: string | null = null;
    const commentCols1Based: number[] = [c + 1, c + 2];
    const noteCols0Based: number[] = [c, c + 1];

    if (isShipBookingBlock) {
      const forecast = parseIntOrZero(row[c + 1]);
      const onBoardVal = parseOptionalInt(row[c + 2]);
      const shop = parseIntOrZero(row[c + 3]);
      const boatCount = onBoardVal !== null ? onBoardVal : forecast;
      guestCount = boatCount + shop;
      guestBreakdown = {
        boatCount,
        boatSource: onBoardVal !== null ? 'on_board' : 'forecast',
        shopCount: shop,
      };

      commentCols1Based.push(c + 3, c + 4);
      noteCols0Based.push(c + 2, c + 3);

      const maxShipCol = Math.max(c + 8, SHIP_COL_BB_INDEX);
      for (let s = c + 4; s <= Math.min(maxShipCol, headerRow.length - 1); s++) {
        if (normalizeHeader(headerRow[s]).toLowerCase() === 'ship' || s === SHIP_COL_BB_INDEX) {
          const val = normalizeShipCellValue((row[s] || '').toString());
          if (val) {
            shipName = val;
            commentCols1Based.push(s + 1);
            noteCols0Based.push(s);
            break;
          }
        }
      }
    } else {
      guestCount = parseIntOrZero(row[c + 1]);
      if (guestCount === 0) {
        const inlinePax = /(\d+)\s*pax\b/i.exec(cellText);
        if (inlinePax && inlinePax[1]) {
          guestCount = parseIntOrZero(inlinePax[1]);
        }
      }
    }

    const uniqueCommentCols = new Set(commentCols1Based);
    const matchedComments = comments.filter(
      (com) =>
        com.row === sheetRowNumber &&
        com.column !== null &&
        uniqueCommentCols.has(com.column)
    );

    const commentsList: ThreadedComment[] = matchedComments.map((com) => ({
      author: com.author || 'Office',
      content: com.comment,
      cell: com.cell,
      columnLabel: resolveCommentColumnLabel(com.column, c, isShipBookingBlock, headerRow),
      replies: Array.isArray(com.replies) ? com.replies : [],
    }));

    const uniqueNoteCols = Array.from(new Set(noteCols0Based));
    const classicNotes = uniqueNoteCols
      .map((idx) => {
        const txt = (noteRow[idx] || '').toString().trim();
        if (!txt) return '';
        if (isShipBookingBlock) {
          const lbl = resolveCommentColumnLabel(idx + 1, c, true, headerRow);
          if (lbl && lbl !== 'Tour') return `${lbl}: ${txt}`;
        }
        return txt;
      })
      .filter((n) => n.length > 0);

    const combinedClassicNote = Array.from(new Set(classicNotes)).join(' • ');

    const allNoteAndCommentText = [
      cellText,
      combinedClassicNote,
      ...commentsList.map((cm) => `${cm.content} ${cm.replies.map((r) => r.content).join(' ')}`),
    ].join(' ');

    if (!shipName) {
      shipName = detectShipInText(allNoteAndCommentText);
    }

    const vehicles = detectVehiclesInText(allNoteAndCommentText);
    const vehicle = vehicles.length > 0 ? vehicles.join(' + ') : null;
    const meetingPoint = detectMeetingPoint(allNoteAndCommentText, headerTitle, shipName);

    const { activity, tourCategory } = inferTourCategory(headerTitle, allNoteAndCommentText);
    const isCharter = c >= 44;

    const parsedTime =
      parseTimeRangeFromText(cellText) ??
      parseTimeRangeFromText(combinedClassicNote) ??
      parseTimeRangeFromText(headerTitle);

    const defaultDur =
      tourCategory === 'fjord_tour'
        ? 420
        : tourCategory === 'hill_hike'
          ? 300
          : tourCategory === 'coffee_snowshoe'
            ? 270
            : tourCategory === 'easy_snowshoe'
              ? 150
              : 180;

    const startMinutes = parsedTime?.startMinutes ?? null;
    const endMinutes =
      parsedTime?.endMinutes ??
      (startMinutes !== null ? startMinutes + defaultDur : null);

    const displayTourName = buildDisplayTourName({
      headerTitle,
      cellText: allNoteAndCommentText,
      shipName,
      tourCategory,
    });

    const cellBg = (bgRow[c] || '').toString();
    const statusColor = classifyCellColor(cellBg);

    assignments.push({
      dateString: targetDate.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
      guideCode,
      role,
      assignedGuides: parsedRoles.guides,
      drivers: parsedRoles.drivers,
      driverLabel: parsedRoles.driverLabel,
      tourName: displayTourName,
      activity,
      tourCategory,
      guestCount,
      guestBreakdown,
      vehicle,
      vehicles,
      meetingPoint,
      shipName,
      startTimeLabel: parsedTime?.startLabel ?? null,
      endTimeLabel:
        parsedTime?.endLabel ?? (endMinutes !== null ? formatHHMM(endMinutes) : null),
      startMinutes,
      endMinutes,
      cellNote: combinedClassicNote || null,
      commentsList,
      isCharter,
      rawText: cellText.trim(),
      sheetColumnHeader: headerTitle,
      statusColor,
      cellBgHex: cellBg,
      isStrikethrough,
    });
  }

  assignments.sort((a, b) => {
    const aMin = a.startMinutes ?? 9999;
    const bMin = b.startMinutes ?? 9999;
    return aMin - bMin;
  });

  return { assignments, targetRowIdx };
}

export function parseCompanyDayOperations(
  matrix: string[][],
  notes: string[][],
  comments: SheetCommentItem[],
  backgrounds: string[][],
  fontLines: string[][],
  myInitials: string,
  targetDate: Date = new Date()
): CompanyDayOperations {
  const targetRowIdx = findRowIndexForDate(matrix, targetDate);
  if (targetRowIdx === -1) {
    return {
      tours: [],
      vehicles: [],
      rentalCenterRaw: '',
      guidesOnDutyRaw: '',
      minibusDriversRaw: '',
    };
  }

  return parseCompanyRowOperations(
    matrix,
    notes,
    comments,
    backgrounds,
    fontLines,
    myInitials,
    targetRowIdx
  );
}

export function parseCompanyRowOperations(
  matrix: string[][],
  notes: string[][],
  comments: SheetCommentItem[],
  backgrounds: string[][],
  fontLines: string[][],
  myInitials: string,
  targetRowIdx: number
): CompanyDayOperations {
  if (targetRowIdx < 2 || targetRowIdx >= matrix.length) {
    return {
      tours: [],
      vehicles: [],
      rentalCenterRaw: '',
      guidesOnDutyRaw: '',
      minibusDriversRaw: '',
    };
  }

  const headerRow = matrix[1] || [];
  const row = matrix[targetRowIdx] || [];
  const noteRow = notes[targetRowIdx] || [];
  const bgRow = backgrounds[targetRowIdx] || [];
  const fontLineRow = fontLines[targetRowIdx] || [];

  const sheetRowNumber = targetRowIdx + 1;
  const staffFirstNamesLower = extractStaffFirstNamesLower(headerRow);
  const roleContext = buildDayTourRoleContext(
    matrix,
    targetRowIdx,
    fontLineRow,
    staffFirstNamesLower
  );

  const rentalColIdx = findRentalCenterColIndex(headerRow);
  const guidesOnDutyColIdx = findGuidesOnDutyColIndex(headerRow);
  const minibusDriversColIdx = findMinibusDriversColIndex(headerRow);
  const rentalCenterRaw = (row[rentalColIdx] || '').toString().trim();
  const guidesOnDutyRaw = (row[guidesOnDutyColIdx] || '').toString().trim();
  const minibusDriversStrike =
    minibusDriversColIdx !== -1 &&
    (fontLineRow[minibusDriversColIdx] || '').toString().toLowerCase().includes('line-through');
  const minibusDriversCell =
    minibusDriversColIdx !== -1 && !minibusDriversStrike
      ? (row[minibusDriversColIdx] || '').toString().trim()
      : '';
  const minibusDriversRaw = /[A-Za-zÆØÅæøå]/.test(minibusDriversCell) ? minibusDriversCell : '';

  const tours: CompanyDayTour[] = [];
  const vehicleMap = new Map<string, string[]>();

  const addVehicleEntry = (vehicleName: string, detail: string) => {
    const list = vehicleMap.get(vehicleName) ?? [];
    if (detail && !list.includes(detail)) {
      list.push(detail);
    }
    vehicleMap.set(vehicleName, list);
  };

  // Scan dedicated Caravelle / Minibus columns if present in the sheet
  for (let c = 2; c < row.length; c++) {
    const hTitle = normalizeHeader(headerRow[c]);
    const hLower = hTitle.toLowerCase();
    if (hLower.startsWith('caravelle') || hLower === 'minibus') {
      const val = (row[c] || '').toString().trim();
      const strike = (fontLineRow[c] || '').toString().toLowerCase().includes('line-through');
      if (val && !strike) {
        addVehicleEntry(hTitle, val);
      }
    }
  }

  // Scan all tour columns for any active scheduled company tour
  for (let c = 2; c < row.length; c++) {
    const headerTitle = normalizeHeader(headerRow[c]);
    if (!isTourColumn(c, headerTitle)) continue;

    const cellText = (row[c] || '').toString().trim();
    const lowerCell = cellText.toLowerCase();
    if (
      lowerCell.includes('closed') ||
      lowerCell.includes('canceled') ||
      lowerCell.includes('cancelled')
    ) {
      continue;
    }

    const isStrikethrough = (fontLineRow[c] || '')
      .toString()
      .toLowerCase()
      .includes('line-through');
    if (isStrikethrough) {
      continue;
    }

    const cellBg = (bgRow[c] || '').toString();
    const statusColor = classifyCellColor(cellBg);
    if (statusColor === 'closed') {
      continue;
    }

    const hNext1 = normalizeHeader(headerRow[c + 1]).toLowerCase();
    const hNext2 = normalizeHeader(headerRow[c + 2]).toLowerCase();
    const hNext3 = normalizeHeader(headerRow[c + 3]).toLowerCase();
    const isShipBookingBlock =
      hNext1.replace(/\s+/g, '') === 'forecast' &&
      hNext2 === 'on board' &&
      hNext3 === 'shop';

    let guestCount = 0;
    let guestBreakdown: ShipGuestBreakdown | null = null;
    let shipName: string | null = null;
    const commentCols1Based: number[] = [c + 1, c + 2];
    const noteCols0Based: number[] = [c, c + 1];

    if (isShipBookingBlock) {
      const forecast = parseIntOrZero(row[c + 1]);
      const onBoardVal = parseOptionalInt(row[c + 2]);
      const shop = parseIntOrZero(row[c + 3]);
      const boatCount = onBoardVal !== null ? onBoardVal : forecast;
      guestCount = boatCount + shop;
      guestBreakdown = {
        boatCount,
        boatSource: onBoardVal !== null ? 'on_board' : 'forecast',
        shopCount: shop,
      };

      commentCols1Based.push(c + 3, c + 4);
      noteCols0Based.push(c + 2, c + 3);

      const maxShipCol = Math.max(c + 8, SHIP_COL_BB_INDEX);
      for (let s = c + 4; s <= Math.min(maxShipCol, headerRow.length - 1); s++) {
        if (normalizeHeader(headerRow[s]).toLowerCase() === 'ship' || s === SHIP_COL_BB_INDEX) {
          const val = normalizeShipCellValue((row[s] || '').toString());
          if (val) {
            shipName = val;
            commentCols1Based.push(s + 1);
            noteCols0Based.push(s);
            break;
          }
        }
      }
    } else {
      guestCount = parseIntOrZero(row[c + 1]);
      if (guestCount === 0 && cellText) {
        const inlinePax = /(\d+)\s*pax\b/i.exec(cellText);
        if (inlinePax && inlinePax[1]) {
          guestCount = parseIntOrZero(inlinePax[1]);
        } else if (/^\d+$/.test(cellText)) {
          guestCount = parseIntOrZero(cellText);
        }
      }
    }

    const hasYellowOrConfirmed = statusColor === 'pending' || statusColor === 'confirmed';
    if (!cellText && !hasYellowOrConfirmed && guestCount === 0) {
      continue;
    }

    const uniqueCommentCols = new Set(commentCols1Based);
    const matchedComments = comments.filter(
      (com) =>
        com.row === sheetRowNumber &&
        com.column !== null &&
        uniqueCommentCols.has(com.column)
    );

    const commentsList: ThreadedComment[] = matchedComments.map((com) => ({
      author: com.author || 'Office',
      content: com.comment,
      cell: com.cell,
      columnLabel: resolveCommentColumnLabel(com.column, c, isShipBookingBlock, headerRow),
      replies: Array.isArray(com.replies) ? com.replies : [],
    }));

    const uniqueNoteCols = Array.from(new Set(noteCols0Based));
    const classicNotes = uniqueNoteCols
      .map((idx) => {
        const txt = (noteRow[idx] || '').toString().trim();
        if (!txt) return '';
        if (isShipBookingBlock) {
          const lbl = resolveCommentColumnLabel(idx + 1, c, true, headerRow);
          if (lbl && lbl !== 'Tour') return `${lbl}: ${txt}`;
        }
        return txt;
      })
      .filter((n) => n.length > 0);
    const combinedClassicNote = Array.from(new Set(classicNotes)).join(' • ');

    const allNoteAndCommentText = [
      cellText,
      combinedClassicNote,
      ...commentsList.map((cm) => `${cm.content} ${cm.replies.map((r) => r.content).join(' ')}`),
    ].join(' ');

    if (!shipName) {
      shipName = detectShipInText(allNoteAndCommentText);
    }

    const tourVehicles = detectVehiclesInText(allNoteAndCommentText);
    const vehicle = tourVehicles.length > 0 ? tourVehicles.join(' + ') : null;
    const meetingPoint = detectMeetingPoint(allNoteAndCommentText, headerTitle, shipName);
    const { tourCategory } = inferTourCategory(headerTitle, allNoteAndCommentText);
    const isCharter = c >= 44;

    const parsedTime =
      parseTimeRangeFromText(cellText) ??
      parseTimeRangeFromText(combinedClassicNote) ??
      parseTimeRangeFromText(headerTitle);

    const defaultDur =
      tourCategory === 'fjord_tour'
        ? 420
        : tourCategory === 'hill_hike'
          ? 300
          : tourCategory === 'coffee_snowshoe'
            ? 270
            : tourCategory === 'easy_snowshoe'
              ? 150
              : 180;

    const startMinutes = parsedTime?.startMinutes ?? null;
    const endMinutes =
      parsedTime?.endMinutes ??
      (startMinutes !== null ? startMinutes + defaultDur : null);

    const displayTourName = buildDisplayTourName({
      headerTitle,
      cellText: allNoteAndCommentText,
      shipName,
      tourCategory,
    });

    const parsedRoles = parseTourCellRoles(cellText, staffFirstNamesLower, roleContext);
    const assignedGuides = parsedRoles.guides;
    const isGuideMine = cellContainsGuideInitials(parsedRoles.guideText, myInitials);
    const isDriverMine =
      parsedRoles.driverText.length > 0 &&
      cellContainsGuideInitials(parsedRoles.driverText, myInitials);
    const isMine = isGuideMine || isDriverMine;
    const myRole: GuideAssignmentRole | null = isGuideMine
      ? 'guide'
      : isDriverMine
        ? 'driver'
        : null;

    const startLabel = parsedTime?.startLabel ?? null;
    if (tourVehicles.length > 0) {
      const guideTag =
        assignedGuides.length > 0
          ? assignedGuides.join('/')
          : parsedRoles.drivers.length > 0
            ? parsedRoles.drivers.join('/')
            : displayTourName.slice(0, 18);
      for (const vName of tourVehicles) {
        const dirMatch = /\s*\((up|down)\)$/i.exec(vName);
        const baseName = dirMatch ? vName.slice(0, dirMatch.index).trim() : vName;
        const dirTag = dirMatch ? dirMatch[1]!.toLowerCase() : null;
        const metaParts = [startLabel, dirTag].filter(Boolean);
        const metaTag = metaParts.length > 0 ? ` (${metaParts.join(', ')})` : '';
        addVehicleEntry(baseName, `${guideTag}${metaTag}`);
      }
    }

    tours.push({
      id: `${sheetRowNumber}-${c}`,
      tourName: displayTourName,
      sheetColumnHeader: headerTitle,
      tourCategory,
      guestCount,
      guestBreakdown,
      assignedGuides,
      drivers: parsedRoles.drivers,
      driverLabel: parsedRoles.driverLabel,
      isMine,
      myRole,
      vehicle,
      vehicles: tourVehicles,
      meetingPoint,
      shipName,
      startTimeLabel: startLabel,
      endTimeLabel:
        parsedTime?.endLabel ?? (endMinutes !== null ? formatHHMM(endMinutes) : null),
      startMinutes,
      endMinutes,
      statusColor,
      isCharter,
      rawText: cellText,
      cellNote: combinedClassicNote || null,
      commentsList,
    });
  }

  tours.sort((a, b) => {
    const aMin = a.startMinutes ?? 9999;
    const bMin = b.startMinutes ?? 9999;
    return aMin - bMin;
  });

  const vehicles: CompanyVehicleItem[] = Array.from(vehicleMap.entries()).map(
    ([vehicle, entries]) => ({
      vehicle,
      summary: entries.join(' · '),
    })
  );

  return {
    tours,
    vehicles,
    rentalCenterRaw,
    guidesOnDutyRaw,
    minibusDriversRaw,
  };
}

const STAFF_COL_IGNORED_TOKENS = new Set([
  'rc', 'off', 'of', 'ok', 'no', 'yes', 'wfa', 'e', 'd', 'cl', 'up', 'wr',
  'hr', 'am', 'pm', 'sato', 'tbd', 'day', 'min', 'hrs', 'new', 'old', 'all',
]);

// Explicit initials disambiguation for staff whose column headers don't carry (xx)
// or whose first two letters would otherwise collide (e.g. Magne vs. Marta).
const KNOWN_STAFF_INITIALS_BY_FIRST_NAME: Record<string, string> = {
  magne: 'ma',
  marta: 'mt',
  mohamed: 'mm',
  mohammed: 'mm',
};

const KNOWN_STAFF_FALLBACK_NAMES: Record<string, string> = {
  ma: 'Magne',
  mt: 'Marta',
  mm: 'Mohammed',
};

function cleanStaffDisplayName(rawHeader: string): string {
  return rawHeader
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b\d+\s*%/g, ' ')
    .replace(/\b(?:rc|guiding|driver|drivers|guide|guides)\b/gi, ' ')
    .replace(/[,/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Automatically maps 2–3 letter initials (lowercase key) -> staff display name
 * directly from the live Google Sheet staff columns (cols 68..105):
 *   1) Explicit parenthesized initials in the header: e.g. "Lili-Ann 60% (la)" -> la: "Lili-Ann"
 *   2) Explicit known-staff overrides (e.g. Magne -> ma, Marta -> mt, Mohamed/Mohammed -> mm)
 *   3) Most frequent 2-letter self-marked initials in that staff member's column: e.g. "mh" -> "Michal"
 *   4) First-2-letter fallback for remaining staff columns (combining collisions cleanly)
 */
export function buildStaffInitialsMap(matrix: string[][]): Record<string, string> {
  const headerRow = matrix[1] || [];
  const maxCol = Math.min(STAFF_COL_END, headerRow.length - 1);
  const map: Record<string, string> = {};
  const fallbackCandidates = new Map<string, string[]>();

  for (let c = STAFF_COL_START; c <= maxCol; c++) {
    const rawHeader = normalizeHeader(headerRow[c]);
    if (!rawHeader) continue;

    const displayName = cleanStaffDisplayName(rawHeader);
    if (!displayName) continue;

    let assignedCode: string | null = null;

    // 1) Explicit parenthesized 2-3 letter initials in header: (la), (iv), (sa), (mo), (ak), (id)
    const parenRegex = /\(([A-Za-zÆØÅæøå]{2,3})\)/g;
    let pm: RegExpExecArray | null;
    while ((pm = parenRegex.exec(rawHeader)) !== null) {
      const code = (pm[1] || '').toLowerCase();
      if (code && !STAFF_COL_IGNORED_TOKENS.has(code)) {
        assignedCode = code;
        break;
      }
    }

    // 2) Known staff disambiguation (Magne -> ma, Marta -> mt, Mohamed/Mohammed -> mm)
    if (!assignedCode) {
      const firstWordLower = (displayName.split(/[\s-]+/)[0] || '').toLowerCase();
      const known = KNOWN_STAFF_INITIALS_BY_FIRST_NAME[firstWordLower];
      if (known) {
        assignedCode = known;
      }
    }

    // 3) Most frequent 2-letter self-marked initials inside that staff member's column
    if (!assignedCode) {
      const counts = new Map<string, number>();
      for (let r = 2; r < matrix.length; r++) {
        const val = (matrix[r]?.[c] || '').toString().trim();
        if (!/^[A-Za-zÆØÅæøå]{2}$/.test(val)) continue;
        const lower = val.toLowerCase();
        if (STAFF_COL_IGNORED_TOKENS.has(lower)) continue;
        counts.set(lower, (counts.get(lower) ?? 0) + 1);
      }
      let bestCode: string | null = null;
      let bestCount = 0;
      for (const [code, count] of counts.entries()) {
        if (count > bestCount) {
          bestCode = code;
          bestCount = count;
        }
      }
      if (bestCode) {
        assignedCode = bestCode;
      }
    }

    if (assignedCode) {
      if (!map[assignedCode]) {
        map[assignedCode] = displayName;
      }
    } else {
      // 4) Queue first-2-letter fallback (e.g. Vi -> vi, Edvinas -> ed)
      const firstWord = displayName.split(/[\s-]+/)[0] || '';
      if (firstWord.length >= 2) {
        const key = firstWord.slice(0, 2).toLowerCase();
        const list = fallbackCandidates.get(key) ?? [];
        if (!list.includes(displayName)) {
          list.push(displayName);
          fallbackCandidates.set(key, list);
        }
      }
    }
  }

  for (const [key, names] of fallbackCandidates.entries()) {
    if (!map[key] && names.length > 0) {
      map[key] = names.join(' / ');
    }
  }

  for (const [code, fallbackName] of Object.entries(KNOWN_STAFF_FALLBACK_NAMES)) {
    if (!map[code]) {
      map[code] = fallbackName;
    }
  }

  return map;
}

export interface ResolvedStaffToken {
  initials: string;
  fullName: string | null;
  note: string | null;
}

/**
 * Splits a raw RC / Guides on Duty / Minibus Drivers cell like:
 *   "ci, jo, el (cl)" or "jo, si(09.40 rc- chasing lights)" or "he, mh, to, le, lk, kt"
 * into structured { initials, fullName, note } entries using the live staff map.
 */
export function resolveStaffInitialsList(
  rawText: string,
  staffMap: Record<string, string>
): ResolvedStaffToken[] {
  const clean = rawText.trim();
  if (!clean) return [];

  // Split by commas/newlines outside parentheses
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);

    if ((ch === ',' || ch === '\n') && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());

  const results: ResolvedStaffToken[] = [];
  for (const part of parts) {
    const noteMatch = /\(([^)]+)\)/.exec(part);
    const note = noteMatch?.[1]?.trim() || null;
    const withoutNote = part.replace(/\([^)]*\)/g, ' ').replace(/\?/g, '').trim();
    if (!/[A-Za-zÆØÅæøå]/.test(withoutNote)) continue;

    // If the chunk has multiple space/slash-separated initials (e.g. "he mh" or "he/mh"), expand each
    const tokens = withoutNote.split(/[\s/]+/).filter((t) => t.length > 0);
    if (tokens.length === 0) continue;

    let matchedAny = false;
    for (let idx = 0; idx < tokens.length; idx++) {
      const tok = tokens[idx]!;
      const lower = tok.toLowerCase();
      const fullName = staffMap[lower] ?? null;
      if (fullName) {
        matchedAny = true;
        results.push({
          initials: tok,
          fullName,
          note: idx === tokens.length - 1 ? note : null,
        });
      }
    }

    if (!matchedAny) {
      results.push({
        initials: withoutNote,
        fullName: null,
        note,
      });
    }
  }

  return results;
}