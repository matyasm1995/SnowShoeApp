import {
  buildStaffInitialsMap,
  matchRegularTourTitle,
  parseCompanyRowOperations,
  type CompanyDayTour,
  type FullSeasonPayload,
  type TourColorStatus,
} from './googleSheetsService';
import { osloDateKey } from '../utils/format';

export type TripTypeId =
  | 'easy_snowshoe'
  | 'coffee_trip'
  | 'hill_hike'
  | 'sightseeing_hike'
  | 'ski_morning'
  | 'ski_afternoon'
  | 'ski_extra'
  | 'hg_snowshoe'
  | 'hg_ski'
  | 'fatbike'
  | 'lyngen_fjord'
  | 'charter_private'
  | 'other';

export interface TripTypeDefinition {
  id: TripTypeId;
  label: string;
  shortLabel: string;
  accentHex: string;
}

export const TRIP_TYPE_DEFINITIONS: readonly TripTypeDefinition[] = [
  { id: 'easy_snowshoe', label: 'Easy Snowshoe', shortLabel: 'Snowshoe', accentHex: '#38BDF8' },
  { id: 'coffee_trip', label: 'Coffee Trip', shortLabel: 'Coffee', accentHex: '#F59E0B' },
  { id: 'hill_hike', label: 'Hill Hike', shortLabel: 'Hill Hike', accentHex: '#F97316' },
  { id: 'sightseeing_hike', label: 'Sightseeing Hike', shortLabel: 'Sightseeing', accentHex: '#FB7185' },
  { id: 'ski_morning', label: 'Ski AM', shortLabel: 'Ski AM', accentHex: '#60A5FA' },
  { id: 'ski_afternoon', label: 'Ski PM', shortLabel: 'Ski PM', accentHex: '#818CF8' },
  { id: 'ski_extra', label: 'Ski Extra', shortLabel: 'Ski Extra', accentHex: '#A78BFA' },
  { id: 'hg_snowshoe', label: 'HG Snowshoe', shortLabel: 'HG Snow', accentHex: '#22D3EE' },
  { id: 'hg_ski', label: 'HG Ski', shortLabel: 'HG Ski', accentHex: '#34D399' },
  { id: 'fatbike', label: 'Fatbike', shortLabel: 'Fatbike', accentHex: '#4ADE80' },
  { id: 'lyngen_fjord', label: 'Lyngen Fjord', shortLabel: 'Lyngen', accentHex: '#2DD4BF' },
  { id: 'charter_private', label: 'Charter / Private', shortLabel: 'Charter', accentHex: '#E879F9' },
  { id: 'other', label: 'Other', shortLabel: 'Other', accentHex: '#94A3B8' },
] as const;

export const TRIP_TYPE_BY_ID: Record<TripTypeId, TripTypeDefinition> = TRIP_TYPE_DEFINITIONS.reduce(
  (acc, def) => {
    acc[def.id] = def;
    return acc;
  },
  {} as Record<TripTypeId, TripTypeDefinition>
);

export interface CanonicalGuide {
  id: string;
  initials: string;
  displayName: string;
  isKnownStaff: boolean;
}

export interface SeasonTourRecord {
  id: string;
  dateIso: string;
  sheetRowNumber: number;
  colIndex: number;
  tripType: TripTypeId;
  tourName: string;
  sheetColumnHeader: string;
  guestCount: number;
  startTimeLabel: string | null;
  statusColor: TourColorStatus;
  isCharter: boolean;
  rawText: string;
  guides: CanonicalGuide[];
  drivers: CanonicalGuide[];
}

export interface ExtractedSeasonData {
  tabUsed: string;
  availableTabs: string[];
  syncedAt: string;
  minDateIso: string | null;
  maxDateIso: string | null;
  availableMonths: string[];
  totalDatedRows: number;
  tours: SeasonTourRecord[];
  staffMap: Record<string, string>;
}

export interface GuideTripDetail {
  tourId: string;
  dateIso: string;
  tripType: TripTypeId;
  tourName: string;
  sheetColumnHeader: string;
  role: 'guide' | 'driver';
  guestCount: number;
  startTimeLabel: string | null;
  statusColor: TourColorStatus;
  coGuides: string[];
  drivers: string[];
  rawText: string;
}

export interface GuideTripStatsRow {
  guideId: string;
  initials: string;
  displayName: string;
  isKnownStaff: boolean;
  countsByType: Record<TripTypeId, number>;
  totalGuided: number;
  driverCount: number;
  guidedDays: number;
  totalPaxGuided: number;
  guidedTrips: GuideTripDetail[];
  driverTrips: GuideTripDetail[];
}

export interface AggregatedTripStats {
  rows: GuideTripStatsRow[];
  totalsByType: Record<TripTypeId, number>;
  grandTotalGuided: number;
  grandTotalDriver: number;
  uniqueGuidedTours: number;
  uniqueDriverTours: number;
  activeTypeIds: TripTypeId[];
  startDateIso: string;
  endDateIso: string;
}

const MONTH_NAMES = [
  'JANUARY',
  'FEBRUARY',
  'MARCH',
  'APRIL',
  'MAY',
  'JUNE',
  'JULY',
  'AUGUST',
  'SEPTEMBER',
  'OCTOBER',
  'NOVEMBER',
  'DECEMBER',
] as const;

const MONTH_ABBREVS: Record<string, number> = {
  JAN: 0,
  FEB: 1,
  MAR: 2,
  APR: 3,
  MAY: 4,
  JUN: 5,
  JUL: 6,
  AUG: 7,
  SEP: 8,
  SEPT: 8,
  OCT: 9,
  NOV: 10,
  DEC: 11,
};

function parseMonthHeaderCell(raw: unknown): { monthIdx: number; explicitYear: number | null } | null {
  const clean = String(raw ?? '').trim().toUpperCase();
  if (!clean) return null;

  const yearMatch = /\b(20\d{2})\b/.exec(clean);
  const explicitYear = yearMatch && yearMatch[1] ? parseInt(yearMatch[1], 10) : null;
  const wordPart = clean.replace(/\b20\d{2}\b/g, '').replace(/[^A-Z]/g, '').trim();
  if (!wordPart) return null;

  const exactIdx = (MONTH_NAMES as readonly string[]).indexOf(wordPart);
  if (exactIdx !== -1) {
    return { monthIdx: exactIdx, explicitYear };
  }

  const abbrevIdx = MONTH_ABBREVS[wordPart];
  if (abbrevIdx !== undefined) {
    return { monthIdx: abbrevIdx, explicitYear };
  }

  return null;
}

function parseTabYearHints(tabName: string): {
  startYear: number | null;
  endYear: number | null;
} {
  const spanMatch = /\b(20\d{2})\s*[-/]\s*(\d{2,4})\b/.exec(tabName);
  if (spanMatch && spanMatch[1] && spanMatch[2]) {
    const startYear = parseInt(spanMatch[1], 10);
    const endRaw = spanMatch[2];
    const endYear =
      endRaw.length === 2
        ? Math.floor(startYear / 100) * 100 + parseInt(endRaw, 10)
        : parseInt(endRaw, 10);
    return { startYear, endYear };
  }

  const singleMatch = /\b(20\d{2})\b/.exec(tabName);
  if (singleMatch && singleMatch[1]) {
    const y = parseInt(singleMatch[1], 10);
    return { startYear: y, endYear: null };
  }

  return { startYear: null, endYear: null };
}

function formatIsoDate(year: number, monthIdx: number, day: number): string | null {
  if (!Number.isFinite(year) || monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) {
    return null;
  }
  const check = new Date(Date.UTC(year, monthIdx, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== monthIdx ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  const mm = String(monthIdx + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

interface DatedSheetRow {
  rowIdx: number;
  dateIso: string;
}

export function extractDatedRowsFromMatrix(
  matrix: string[][],
  tabName: string
): DatedSheetRow[] {
  if (!matrix || matrix.length < 3) return [];

  // Pass 1: locate all month header rows so we can accurately infer year wrap-around
  const monthBlocks: { rowIdx: number; monthIdx: number; explicitYear: number | null }[] = [];
  for (let r = 2; r < matrix.length; r++) {
    const parsed = parseMonthHeaderCell(matrix[r]?.[0]);
    if (parsed) {
      monthBlocks.push({ rowIdx: r, ...parsed });
    }
  }

  const { startYear: tabStartYear, endYear: tabEndYear } = parseTabYearHints(tabName);

  let wrapsAcrossYear = false;
  for (let i = 1; i < monthBlocks.length; i++) {
    if (monthBlocks[i]!.monthIdx < monthBlocks[i - 1]!.monthIdx) {
      wrapsAcrossYear = true;
      break;
    }
  }

  const todayIso = osloDateKey(new Date());
  const nowYear = parseInt(todayIso.slice(0, 4), 10) || new Date().getFullYear();
  const nowMonthIdx = (parseInt(todayIso.slice(5, 7), 10) || 1) - 1;

  let currentYear: number;
  const firstBlock = monthBlocks[0];
  if (firstBlock?.explicitYear) {
    currentYear = firstBlock.explicitYear;
  } else if (tabStartYear !== null) {
    if (!wrapsAcrossYear && tabEndYear !== null && firstBlock && firstBlock.monthIdx <= 5) {
      // Partial winter tab containing only Jan–May of a "2025-26" season belongs to the end year
      currentYear = tabEndYear;
    } else {
      currentYear = tabStartYear;
    }
  } else if (wrapsAcrossYear && firstBlock && firstBlock.monthIdx >= 6) {
    currentYear = nowMonthIdx < 6 ? nowYear - 1 : nowYear;
  } else {
    currentYear = nowYear;
  }

  const datedRows: DatedSheetRow[] = [];
  let currentMonthIdx: number | null = null;
  let prevMonthIdx: number | null = null;

  for (let r = 2; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row) continue;

    const monthHeader = parseMonthHeaderCell(row[0]);
    if (monthHeader) {
      if (monthHeader.explicitYear !== null) {
        currentYear = monthHeader.explicitYear;
      } else if (prevMonthIdx !== null && monthHeader.monthIdx < prevMonthIdx) {
        currentYear += 1;
      }
      currentMonthIdx = monthHeader.monthIdx;
      prevMonthIdx = monthHeader.monthIdx;
      continue;
    }

    const col1Raw = String(row[1] ?? '').trim();
    if (!col1Raw) continue;

    // Fallback if a sheet ever stores real ISO date values in Column B
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(col1Raw);
    if (isoMatch && isoMatch[1] && isoMatch[2] && isoMatch[3]) {
      const y = parseInt(isoMatch[1], 10);
      const m = parseInt(isoMatch[2], 10) - 1;
      const d = parseInt(isoMatch[3], 10);
      const iso = formatIsoDate(y, m, d);
      if (iso) {
        datedRows.push({ rowIdx: r, dateIso: iso });
        continue;
      }
    }

    if (currentMonthIdx === null) continue;
    const dayNum = parseInt(col1Raw, 10);
    if (!Number.isFinite(dayNum) || dayNum < 1 || dayNum > 31) continue;

    const iso = formatIsoDate(currentYear, currentMonthIdx, dayNum);
    if (iso) {
      datedRows.push({ rowIdx: r, dateIso: iso });
    }
  }

  return datedRows;
}

export function classifyTripType(tour: CompanyDayTour, colIndex: number): TripTypeId {
  const header = tour.sheetColumnHeader;
  const headerLower = header.toLowerCase();
  const combinedLower = `${header} ${tour.rawText}`.toLowerCase();

  // 1) Explicit Charter / Group booking / Private / Multiday columns (cols 54..63)
  const isGenericCharterHeader =
    colIndex >= 54 ||
    headerLower.startsWith('group booking') ||
    headerLower.startsWith('multyday') ||
    headerLower.includes('charter') ||
    headerLower.includes('private');

  // Preserve Lyngen Fjord Tour if its dedicated column happens to sit in col 54+
  const regularTitle = matchRegularTourTitle(header);
  if (regularTitle === 'Lyngen Fjord Tour') {
    return 'lyngen_fjord';
  }

  if (isGenericCharterHeader) {
    return 'charter_private';
  }

  // 2) Known scheduled regular & Hurtigruten/Havila tours
  switch (regularTitle) {
    case 'Easy snowshoe trip':
      return 'easy_snowshoe';
    case 'Coffee trip':
      return 'coffee_trip';
    case 'Hill hike':
      return 'hill_hike';
    case 'Sightseeing hike':
      return 'sightseeing_hike';
    case 'Ski trip morning':
      return 'ski_morning';
    case 'Ski trip afternoon':
      return 'ski_afternoon';
    case 'Ski trip extra':
      return 'ski_extra';
    case 'HG snowshoe trip':
      return 'hg_snowshoe';
    case 'HG ski trip':
      return 'hg_ski';
    case 'Fatbike trip':
      return 'fatbike';
  }

  // 3) Ship / Cruise block columns (cols 44..53)
  if (colIndex >= 44 && colIndex <= 53) {
    const isHg =
      /\bhg\b/.test(combinedLower) ||
      combinedLower.includes('14:15') ||
      combinedLower.includes('14.15') ||
      /\bm5\b/.test(headerLower) ||
      /\bn5\b/.test(headerLower);

    if (isHg) {
      if (combinedLower.includes('fatbik') || combinedLower.includes('bike')) return 'fatbike';
      if (combinedLower.includes('snowshoe')) return 'hg_snowshoe';
      if (combinedLower.includes('ski')) return 'hg_ski';
    }

    // Non-HG cruise ships (e.g. Trollfjord, Finnmarken, Midnatsol, Mein Schiff, Fred Olsen)
    return 'charter_private';
  }

  // 4) Fallback for other regular columns based on inferred tourCategory
  switch (tour.tourCategory) {
    case 'fjord_tour':
      return 'lyngen_fjord';
    case 'coffee_snowshoe':
      return 'coffee_trip';
    case 'hill_hike':
      return 'hill_hike';
    case 'fatbike':
      return 'fatbike';
    case 'ski':
      if ((tour.startMinutes ?? 0) >= 12 * 60 || headerLower.includes('afternoon')) {
        return 'ski_afternoon';
      }
      return 'ski_morning';
    case 'easy_snowshoe':
      return 'easy_snowshoe';
    default:
      return 'other';
  }
}

interface GuideResolver {
  resolve(rawToken: string): CanonicalGuide | null;
}

function createGuideResolver(staffMap: Record<string, string>): GuideResolver {
  const codeToDisplay = new Map<string, string>();
  const nameToCodes = new Map<string, string[]>();

  const registerNameAlias = (alias: string, code: string) => {
    const clean = alias.trim().toLowerCase();
    if (clean.length < 2) return;
    const list = nameToCodes.get(clean) ?? [];
    if (!list.includes(code)) {
      list.push(code);
      nameToCodes.set(clean, list);
    }
  };

  for (const [rawCode, rawDisplay] of Object.entries(staffMap)) {
    const code = rawCode.trim().toLowerCase();
    const display = rawDisplay.trim();
    if (!code || !display) continue;
    codeToDisplay.set(code, display);

    registerNameAlias(display, code);
    // Register individual first-name parts (handle "Name1 / Name2" collisions carefully)
    if (!display.includes('/')) {
      const firstWord = display.split(/\s+/)[0] ?? '';
      registerNameAlias(firstWord, code);
    }
  }

  const uniqueNameToCode = new Map<string, string>();
  for (const [alias, codes] of nameToCodes.entries()) {
    if (codes.length === 1 && codes[0]) {
      uniqueNameToCode.set(alias, codes[0]);
    }
  }

  return {
    resolve(rawToken: string): CanonicalGuide | null {
      const clean = rawToken.replace(/[?*,.;:()]+/g, '').trim();
      if (!clean || !/[A-Za-zÆØÅæøå]/.test(clean)) return null;

      const lower = clean.toLowerCase();
      const directDisplay = codeToDisplay.get(lower);
      if (directDisplay) {
        return {
          id: lower,
          initials: lower.toUpperCase(),
          displayName: directDisplay,
          isKnownStaff: true,
        };
      }

      const mappedCode = uniqueNameToCode.get(lower);
      if (mappedCode) {
        const mappedDisplay = codeToDisplay.get(mappedCode) ?? clean;
        return {
          id: mappedCode,
          initials: mappedCode.toUpperCase(),
          displayName: mappedDisplay,
          isKnownStaff: true,
        };
      }

      const fallbackDisplay =
        clean.length <= 2
          ? clean.toUpperCase()
          : clean.charAt(0).toUpperCase() + clean.slice(1);

      return {
        id: `unlisted:${lower}`,
        initials: clean.length <= 3 ? clean.toUpperCase() : '',
        displayName: fallbackDisplay,
        isKnownStaff: false,
      };
    },
  };
}

function emptyCountsByType(): Record<TripTypeId, number> {
  const counts = {} as Record<TripTypeId, number>;
  for (const def of TRIP_TYPE_DEFINITIONS) {
    counts[def.id] = 0;
  }
  return counts;
}

export function extractSeasonTours(payload: FullSeasonPayload): ExtractedSeasonData {
  const { values, backgrounds, fontLines, tabUsed, availableTabs, syncedAt } = payload;
  const staffMap = buildStaffInitialsMap(values);
  const resolver = createGuideResolver(staffMap);
  const datedRows = extractDatedRowsFromMatrix(values, tabUsed);

  const emptyNotes: string[][] = [];
  const tours: SeasonTourRecord[] = [];
  const monthsSet = new Set<string>();

  for (const { rowIdx, dateIso } of datedRows) {
    monthsSet.add(dateIso.slice(0, 7));

    const ops = parseCompanyRowOperations(
      values,
      emptyNotes,
      [],
      backgrounds,
      fontLines,
      '',
      rowIdx
    );

    for (const tour of ops.tours) {
      const idParts = tour.id.split('-');
      const colIndex = parseInt(idParts[1] ?? '-1', 10);
      const tripType = classifyTripType(tour, Number.isFinite(colIndex) ? colIndex : -1);

      const guides: CanonicalGuide[] = [];
      const seenGuideIds = new Set<string>();
      for (const rawGuide of tour.assignedGuides) {
        const resolved = resolver.resolve(rawGuide);
        if (resolved && !seenGuideIds.has(resolved.id)) {
          seenGuideIds.add(resolved.id);
          guides.push(resolved);
        }
      }

      const drivers: CanonicalGuide[] = [];
      const seenDriverIds = new Set<string>();
      for (const rawDriver of tour.drivers) {
        const resolved = resolver.resolve(rawDriver);
        if (
          resolved &&
          !seenGuideIds.has(resolved.id) &&
          !seenDriverIds.has(resolved.id)
        ) {
          seenDriverIds.add(resolved.id);
          drivers.push(resolved);
        }
      }

      // Skip tours that have neither guides nor drivers assigned
      if (guides.length === 0 && drivers.length === 0) {
        continue;
      }

      tours.push({
        id: `${dateIso}:${tour.id}`,
        dateIso,
        sheetRowNumber: rowIdx + 1,
        colIndex: Number.isFinite(colIndex) ? colIndex : -1,
        tripType,
        tourName: tour.tourName,
        sheetColumnHeader: tour.sheetColumnHeader,
        guestCount: tour.guestCount,
        startTimeLabel: tour.startTimeLabel,
        statusColor: tour.statusColor,
        isCharter: tour.isCharter,
        rawText: tour.rawText,
        guides,
        drivers,
      });
    }
  }

  const sortedDates = datedRows.map((d) => d.dateIso).sort();
  const minDateIso = sortedDates[0] ?? null;
  const maxDateIso = sortedDates[sortedDates.length - 1] ?? null;
  const availableMonths = Array.from(monthsSet).sort();

  return {
    tabUsed,
    availableTabs,
    syncedAt,
    minDateIso,
    maxDateIso,
    availableMonths,
    totalDatedRows: datedRows.length,
    tours,
    staffMap,
  };
}

export function aggregateGuideTripStats(
  seasonData: ExtractedSeasonData,
  options: {
    startDateIso: string;
    endDateIso: string;
    includeDriverOnlyGuides: boolean;
  }
): AggregatedTripStats {
  const { startDateIso, endDateIso, includeDriverOnlyGuides } = options;

  const totalsByType = emptyCountsByType();
  let grandTotalGuided = 0;
  let grandTotalDriver = 0;
  let uniqueGuidedTours = 0;
  let uniqueDriverTours = 0;

  interface MutableGuideAcc {
    guide: CanonicalGuide;
    countsByType: Record<TripTypeId, number>;
    totalGuided: number;
    driverCount: number;
    guidedDates: Set<string>;
    totalPaxGuided: number;
    guidedTrips: GuideTripDetail[];
    driverTrips: GuideTripDetail[];
  }

  const guideAccMap = new Map<string, MutableGuideAcc>();

  const getOrCreateAcc = (guide: CanonicalGuide): MutableGuideAcc => {
    let acc = guideAccMap.get(guide.id);
    if (!acc) {
      acc = {
        guide,
        countsByType: emptyCountsByType(),
        totalGuided: 0,
        driverCount: 0,
        guidedDates: new Set<string>(),
        totalPaxGuided: 0,
        guidedTrips: [],
        driverTrips: [],
      };
      guideAccMap.set(guide.id, acc);
    }
    return acc;
  };

  for (const tour of seasonData.tours) {
    if (startDateIso && tour.dateIso < startDateIso) continue;
    if (endDateIso && tour.dateIso > endDateIso) continue;

    if (tour.guides.length > 0) {
      uniqueGuidedTours += 1;
    }
    if (tour.drivers.length > 0) {
      uniqueDriverTours += 1;
    }

    const driverNames = tour.drivers.map((d) =>
      d.initials ? `${d.displayName} (${d.initials})` : d.displayName
    );

    for (const guide of tour.guides) {
      const acc = getOrCreateAcc(guide);
      acc.countsByType[tour.tripType] += 1;
      acc.totalGuided += 1;
      acc.guidedDates.add(tour.dateIso);
      acc.totalPaxGuided += tour.guestCount;

      totalsByType[tour.tripType] += 1;
      grandTotalGuided += 1;

      const coGuides = tour.guides
        .filter((g) => g.id !== guide.id)
        .map((g) => (g.initials ? `${g.displayName} (${g.initials})` : g.displayName));

      acc.guidedTrips.push({
        tourId: tour.id,
        dateIso: tour.dateIso,
        tripType: tour.tripType,
        tourName: tour.tourName,
        sheetColumnHeader: tour.sheetColumnHeader,
        role: 'guide',
        guestCount: tour.guestCount,
        startTimeLabel: tour.startTimeLabel,
        statusColor: tour.statusColor,
        coGuides,
        drivers: driverNames,
        rawText: tour.rawText,
      });
    }

    for (const driver of tour.drivers) {
      const acc = getOrCreateAcc(driver);
      acc.driverCount += 1;
      grandTotalDriver += 1;

      const guideNames = tour.guides.map((g) =>
        g.initials ? `${g.displayName} (${g.initials})` : g.displayName
      );

      acc.driverTrips.push({
        tourId: tour.id,
        dateIso: tour.dateIso,
        tripType: tour.tripType,
        tourName: tour.tourName,
        sheetColumnHeader: tour.sheetColumnHeader,
        role: 'driver',
        guestCount: tour.guestCount,
        startTimeLabel: tour.startTimeLabel,
        statusColor: tour.statusColor,
        coGuides: guideNames,
        drivers: driverNames,
        rawText: tour.rawText,
      });
    }
  }

  const rows: GuideTripStatsRow[] = [];
  for (const acc of guideAccMap.values()) {
    if (acc.totalGuided === 0 && (!includeDriverOnlyGuides || acc.driverCount === 0)) {
      continue;
    }

    acc.guidedTrips.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
    acc.driverTrips.sort((a, b) => a.dateIso.localeCompare(b.dateIso));

    rows.push({
      guideId: acc.guide.id,
      initials: acc.guide.initials,
      displayName: acc.guide.displayName,
      isKnownStaff: acc.guide.isKnownStaff,
      countsByType: acc.countsByType,
      totalGuided: acc.totalGuided,
      driverCount: acc.driverCount,
      guidedDays: acc.guidedDates.size,
      totalPaxGuided: acc.totalPaxGuided,
      guidedTrips: acc.guidedTrips,
      driverTrips: acc.driverTrips,
    });
  }

  const activeTypeIds = TRIP_TYPE_DEFINITIONS.map((d) => d.id).filter(
    (id) => totalsByType[id] > 0
  );

  return {
    rows,
    totalsByType,
    grandTotalGuided,
    grandTotalDriver,
    uniqueGuidedTours,
    uniqueDriverTours,
    activeTypeIds,
    startDateIso,
    endDateIso,
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildTripStatsExportGrid(
  rows: GuideTripStatsRow[],
  visibleTypes: readonly TripTypeDefinition[],
  options: {
    showDriverColumn: boolean;
    totalsByType: Record<TripTypeId, number>;
    grandTotalGuided: number;
    grandTotalDriver: number;
  }
): string[][] {
  const { showDriverColumn, totalsByType, grandTotalGuided, grandTotalDriver } = options;

  const header: string[] = [
    'Guide',
    'Initials',
    ...visibleTypes.map((t) => t.label),
    'Total Guided',
  ];
  if (showDriverColumn) {
    header.push('Driver');
  }

  const body: string[][] = rows.map((row) => {
    const line: string[] = [
      row.displayName,
      row.initials,
      ...visibleTypes.map((t) => String(row.countsByType[t.id] ?? 0)),
      String(row.totalGuided),
    ];
    if (showDriverColumn) {
      line.push(String(row.driverCount));
    }
    return line;
  });

  // Recalculate visible footer sums from the currently filtered rows
  const filteredTypeTotals = emptyCountsByType();
  let filteredGuidedSum = 0;
  let filteredDriverSum = 0;
  for (const row of rows) {
    filteredGuidedSum += row.totalGuided;
    filteredDriverSum += row.driverCount;
    for (const t of visibleTypes) {
      filteredTypeTotals[t.id] += row.countsByType[t.id] ?? 0;
    }
  }

  const footer: string[] = [
    'TOTAL',
    '',
    ...visibleTypes.map((t) => String(rows.length > 0 ? filteredTypeTotals[t.id] : totalsByType[t.id])),
    String(rows.length > 0 ? filteredGuidedSum : grandTotalGuided),
  ];
  if (showDriverColumn) {
    footer.push(String(rows.length > 0 ? filteredDriverSum : grandTotalDriver));
  }

  return [header, ...body, footer];
}

export function buildTripStatsCsv(
  rows: GuideTripStatsRow[],
  visibleTypes: readonly TripTypeDefinition[],
  options: {
    showDriverColumn: boolean;
    totalsByType: Record<TripTypeId, number>;
    grandTotalGuided: number;
    grandTotalDriver: number;
  }
): string {
  const grid = buildTripStatsExportGrid(rows, visibleTypes, options);
  // Prepend UTF-8 BOM so Norwegian characters (æøå) render cleanly in Excel
  return '\uFEFF' + grid.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
}

export function buildTripStatsTsv(
  rows: GuideTripStatsRow[],
  visibleTypes: readonly TripTypeDefinition[],
  options: {
    showDriverColumn: boolean;
    totalsByType: Record<TripTypeId, number>;
    grandTotalGuided: number;
    grandTotalDriver: number;
  }
): string {
  const grid = buildTripStatsExportGrid(rows, visibleTypes, options);
  return grid
    .map((r) => r.map((cell) => String(cell).replace(/[\t\r\n]+/g, ' ')).join('\t'))
    .join('\n');
}
