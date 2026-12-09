import { Platform } from 'react-native';

import { CONFIG } from '../config';
import {
  ALL_ROAD_CORRIDOR_IDS,
  ROAD_CORRIDORS,
  type RoadCorridor,
  type RoadCorridorId,
} from '../data/roadRoutes';
import type { GuideProfile } from './googleSheetsService';
import { loadJson, saveJson } from './persistence';

const VEGVESEN_WFS_DIRECT_URL =
  'https://ogckart-sn1.atlas.vegvesen.no/datex_3_1/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=datex_3_1:SituationSimple&outputFormat=application/json&bbox=18.2,69.1,20.6,69.9,EPSG:4326';
const VEGVESEN_ROADS_ENDPOINT =
  Platform.OS === 'web' ? '/api/roads' : VEGVESEN_WFS_DIRECT_URL;

const CACHE_KEY_ROAD_STATUS = 'cache:vegvesen_roads_v1';
const PREF_KEY_ROAD_ALERTS = 'pref:road_alert_prefs_v1';
const REQUEST_TIMEOUT_MS = 12000;
const ROUTE_MATCH_THRESHOLD_M = 180;
const FERRY_MATCH_THRESHOLD_M = 2500;

export type RoadAlertLevel = 'critical' | 'warning' | 'roadwork';
export type CorridorOverallLevel = 'open' | 'roadwork' | 'warning' | 'critical';

export interface RoadAlertItem {
  situationId: string;
  version: number;
  corridorId: RoadCorridorId;
  level: RoadAlertLevel;
  badge: string;
  roadLabel: string;
  location: string;
  description: string;
  isActiveNow: boolean;
  startTimeIso: string;
  endTimeIso: string;
  updatedAtIso: string;
}

export interface CorridorRoadStatus {
  corridorId: RoadCorridorId;
  overallLevel: CorridorOverallLevel;
  statusLabel: string;
  urgentAlerts: RoadAlertItem[];
  minorAlerts: RoadAlertItem[];
  allAlerts: RoadAlertItem[];
}

export interface RoadStatusSnapshot {
  fetchedAtIso: string;
  fromCache?: boolean;
  corridors: Record<RoadCorridorId, CorridorRoadStatus>;
}

export interface RoadAlertPreferences {
  /** Automatically send push notifications for the driving corridor of your scheduled tour */
  autoAssignedTour: boolean;
  /** Manually enabled driving corridors (receive push notifications every day) */
  manualCorridors: RoadCorridorId[];
}

export const DEFAULT_ROAD_ALERT_PREFERENCES: RoadAlertPreferences = {
  autoAssignedTour: true,
  manualCorridors: [],
};

type PrefListener = (prefs: RoadAlertPreferences) => void;
const prefListeners = new Set<PrefListener>();

export function subscribeRoadAlertPreferences(listener: PrefListener): () => void {
  prefListeners.add(listener);
  return () => {
    prefListeners.delete(listener);
  };
}

function normalizeRoadAlertPrefs(raw: Partial<RoadAlertPreferences> | null | undefined): RoadAlertPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ROAD_ALERT_PREFERENCES };
  }
  const autoAssignedTour =
    typeof raw.autoAssignedTour === 'boolean'
      ? raw.autoAssignedTour
      : DEFAULT_ROAD_ALERT_PREFERENCES.autoAssignedTour;
  const manualSet = new Set<RoadCorridorId>();
  if (Array.isArray(raw.manualCorridors)) {
    for (const item of raw.manualCorridors) {
      if (item === 'kvaloya' || item === 'malangen' || item === 'lyngen') {
        manualSet.add(item);
      }
    }
  }
  return {
    autoAssignedTour,
    manualCorridors: ALL_ROAD_CORRIDOR_IDS.filter((id) => manualSet.has(id)),
  };
}

export async function loadRoadAlertPreferences(): Promise<RoadAlertPreferences> {
  const saved = await loadJson<Partial<RoadAlertPreferences>>(PREF_KEY_ROAD_ALERTS);
  return normalizeRoadAlertPrefs(saved);
}

export async function syncRoadAlertPreferencesToServer(
  prefs: RoadAlertPreferences,
  profile: Pick<GuideProfile, 'initials' | 'fullName'> | null | undefined
): Promise<boolean> {
  const cleanInitials = profile?.initials?.trim();
  if (!cleanInitials) return false;
  try {
    const res = await fetch(CONFIG.sheet.scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'update_road_alert_prefs',
        initials: cleanInitials,
        fullName: profile?.fullName?.trim() || '',
        roadAlertPrefs: prefs,
      }),
    });
    if (!res.ok) return false;
    const json = (await res.json().catch(() => null)) as { status?: string } | null;
    return json?.status === 'success';
  } catch {
    return false;
  }
}

export async function saveRoadAlertPreferences(
  prefs: RoadAlertPreferences,
  profile?: Pick<GuideProfile, 'initials' | 'fullName'> | null
): Promise<RoadAlertPreferences> {
  const normalized = normalizeRoadAlertPrefs(prefs);
  await saveJson(PREF_KEY_ROAD_ALERTS, normalized);
  for (const listener of prefListeners) {
    try {
      listener(normalized);
    } catch {}
  }
  if (profile?.initials?.trim()) {
    void syncRoadAlertPreferencesToServer(normalized, profile);
  }
  return normalized;
}

export function roadLevelPalette(level: RoadAlertLevel | CorridorOverallLevel): {
  color: string;
  bg: string;
  border: string;
} {
  switch (level) {
    case 'critical':
      return { color: '#EF4444', bg: '#2C0B0E', border: '#EF4444' };
    case 'warning':
      return { color: '#FB923C', bg: '#2B1608', border: '#FB923C' };
    case 'roadwork':
      return { color: '#38BDF8', bg: '#0C1E2E', border: '#1E3A5F' };
    case 'open':
    default:
      return { color: '#4ADE80', bg: '#062415', border: '#14532D' };
  }
}

interface RawVegvesenGeometry {
  type?: string;
  coordinates?: unknown;
}

interface RawVegvesenProperties {
  situationId?: string;
  version?: number | string;
  severity?: string;
  situationType?: string;
  secondaryTypes?: string;
  roadNumber?: string;
  locationDescription?: string;
  description?: string;
  activePeriodAtLastUpdate?: number | string;
  numPeriods?: number | string;
  activePeriods?: string;
  startTime?: string;
  endTime?: string;
  lastUpdateTime?: string;
}

interface RawVegvesenFeature {
  geometry?: RawVegvesenGeometry;
  properties?: RawVegvesenProperties;
}

interface MergedVegvesenSituation {
  situationId: string;
  version: number;
  severityRank: number;
  situationTypes: Set<string>;
  secondaryTypes: Set<string>;
  roadNumber: string;
  locationDescription: string;
  description: string;
  activeNowFlag: boolean;
  numPeriods: number;
  startTime: string;
  endTime: string;
  lastUpdateTime: string;
  geometries: RawVegvesenGeometry[];
}

function severityToRank(sevRaw: string | undefined): number {
  switch ((sevRaw || '').toLowerCase()) {
    case 'highest':
      return 4;
    case 'high':
      return 3;
    case 'medium':
      return 2;
    case 'low':
      return 1;
    default:
      return 0;
  }
}

function formatRoadLabel(roadNumberRaw: string): string {
  const clean = roadNumberRaw.trim().toUpperCase();
  if (!clean) return 'Road';
  if (clean.startsWith('E') || clean.startsWith('R')) {
    return clean.startsWith('R') ? `Rv${clean.slice(1)}` : clean;
  }
  if (clean.startsWith('F')) {
    return `Fv${clean.slice(1)}`;
  }
  return clean;
}

function cleanVegvesenText(raw: string): string {
  return raw
    .replace(/\|+/g, ' · ')
    .replace(/\s*\n+\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function segDistMeters(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const cosLat = Math.cos((69.6 * Math.PI) / 180);
  const kx = 111320 * cosLat;
  const ky = 110574;
  const x = (px - ax) * kx;
  const y = (py - ay) * ky;
  const dx = (bx - ax) * kx;
  const dy = (by - ay) * ky;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(x, y);
  const t = Math.max(0, Math.min(1, (x * dx + y * dy) / l2));
  return Math.hypot(x - t * dx, y - t * dy);
}

function minPointDistToPolylineM(
  lon: number,
  lat: number,
  poly: readonly (readonly [number, number])[]
): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i]!;
    const b = poly[i + 1]!;
    const d = segDistMeters(lon, lat, a[0], a[1], b[0], b[1]);
    if (d < best) best = d;
  }
  return best;
}

function extractGeometryPoints(geom: RawVegvesenGeometry): [number, number][] {
  const gtype = geom.type;
  const coords = geom.coordinates;
  if (!gtype || !Array.isArray(coords)) return [];

  if (gtype === 'Point') {
    if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      return [[coords[0], coords[1]]];
    }
    return [];
  }

  if (gtype === 'LineString' || gtype === 'MultiPoint') {
    const pts: [number, number][] = [];
    for (const pt of coords) {
      if (Array.isArray(pt) && typeof pt[0] === 'number' && typeof pt[1] === 'number') {
        pts.push([pt[0], pt[1]]);
      }
    }
    return pts;
  }

  if (gtype === 'MultiLineString' || gtype === 'Polygon') {
    const pts: [number, number][] = [];
    for (const line of coords) {
      if (!Array.isArray(line)) continue;
      for (const pt of line) {
        if (Array.isArray(pt) && typeof pt[0] === 'number' && typeof pt[1] === 'number') {
          pts.push([pt[0], pt[1]]);
        }
      }
    }
    return pts;
  }

  return [];
}

function geometryMatchesCorridor(
  geometries: RawVegvesenGeometry[],
  corridor: RoadCorridor,
  isFerryAlert: boolean
): boolean {
  const threshold = isFerryAlert && corridor.hasFerryCrossing
    ? FERRY_MATCH_THRESHOLD_M
    : ROUTE_MATCH_THRESHOLD_M;

  for (const geom of geometries) {
    const pts = extractGeometryPoints(geom);
    if (pts.length === 0) continue;

    if (geom.type === 'Point' || pts.length <= 3) {
      for (const [lon, lat] of pts) {
        if (minPointDistToPolylineM(lon, lat, corridor.polyline) <= threshold) {
          return true;
        }
      }
      continue;
    }

    const step = Math.max(1, Math.floor(pts.length / 25));
    const sampled: [number, number][] = [];
    for (let i = 0; i < pts.length; i += step) {
      sampled.push(pts[i]!);
    }
    const lastPt = pts[pts.length - 1]!;
    const prevLast = sampled[sampled.length - 1];
    if (!prevLast || prevLast[0] !== lastPt[0] || prevLast[1] !== lastPt[1]) {
      sampled.push(lastPt);
    }

    let closeCount = 0;
    for (const [lon, lat] of sampled) {
      if (minPointDistToPolylineM(lon, lat, corridor.polyline) <= threshold) {
        closeCount++;
      }
    }
    if (closeCount / sampled.length >= 0.25 || closeCount >= 4) {
      return true;
    }
  }

  return false;
}

function computeIsActiveNow(sit: MergedVegvesenSituation, nowMs: number): boolean {
  const endMs = sit.endTime ? Date.parse(sit.endTime) : Number.NaN;
  if (Number.isFinite(endMs) && endMs < nowMs - 5 * 60 * 1000) {
    return false;
  }
  if (sit.activeNowFlag) return true;
  if (sit.numPeriods > 0) {
    return false;
  }
  const startMs = sit.startTime ? Date.parse(sit.startTime) : Number.NaN;
  if (Number.isFinite(startMs) && startMs > nowMs + 10 * 60 * 1000) {
    return false;
  }
  return true;
}

function classifyMergedSituation(
  sit: MergedVegvesenSituation,
  corridorId: RoadCorridorId,
  nowMs: number
): RoadAlertItem {
  const isActiveNow = computeIsActiveNow(sit, nowMs);
  const typesLower = Array.from(sit.situationTypes).join(' ').toLowerCase();
  const secsLower = Array.from(sit.secondaryTypes).join(' ').toLowerCase();
  const textLower = `${sit.locationDescription} ${sit.description}`.toLowerCase();
  const combined = `${typesLower} ${secsLower} ${textLower}`;

  const startMs = sit.startTime ? Date.parse(sit.startTime) : Number.NaN;
  const endMs = sit.endTime ? Date.parse(sit.endTime) : Number.NaN;
  const durationDays =
    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
      ? (endMs - startMs) / 86400000
      : 0;

  const isMaintenanceOnly =
    sit.situationTypes.has('MaintenanceWorks') &&
    !sit.situationTypes.has('WeatherRelatedRoadConditions') &&
    !sit.situationTypes.has('EnvironmentalObstruction') &&
    !sit.situationTypes.has('Accident') &&
    !sit.situationTypes.has('TransitInformation');

  const isFerry =
    sit.situationTypes.has('TransitInformation') ||
    secsLower.includes('ferry') ||
    /\b(ferje|ferge)\b/.test(textLower);

  const isConvoy = /\b(kolonne|kolonnekjøring|convoy)\b/.test(combined);
  const isAvalancheOrSlide =
    sit.situationTypes.has('EnvironmentalObstruction') ||
    /\b(skred|snøskred|jordskred|steinskred|steinsprang|ras|landslips|rockfalls|avalanches|utglidning)\b/.test(
      combined
    );
  const isAccident =
    sit.situationTypes.has('Accident') ||
    sit.situationTypes.has('VehicleObstruction') ||
    /\b(ulykke|trafikkuhell|kjøretøy stanset|berging)\b/.test(combined);
  const isWeatherHazard =
    sit.situationTypes.has('WeatherRelatedRoadConditions') ||
    /\b(uvær|snøfokk|sterk vind|glatt|isete|slippery|redusert sikt)\b/.test(combined);
  const isRoadClosed =
    secsLower.includes('roadclosed') ||
    secsLower.includes('closedpermanentlyforthewinter') ||
    /\b(vegen er stengt|veg stengt|stengt på grunn av|midlertidig stengt)\b/.test(textLower);
  const isHeavyVehicleOnlyClosure = /\b(totalvekt større enn|over 3,5 tonn)\b/.test(textLower);
  const isShortClosureOrManual =
    secsLower.includes('intermittentshorttermclosures') ||
    secsLower.includes('blastingwork') ||
    /\b(stengt sporadisk|stengt i periode|sprengning)\b/.test(textLower);

  let level: RoadAlertLevel = 'roadwork';
  let badge = 'ROADWORKS';

  if (isFerry) {
    const isCancelled = /\b(innstilt|kanseller|stengt)\b/.test(textLower);
    if (isCancelled) {
      level = isActiveNow ? 'critical' : 'warning';
      badge = isActiveNow ? 'FERRY CANCELLED' : 'FERRY SCHEDULED';
    } else {
      level = 'warning';
      badge = 'FERRY NOTICE';
    }
  } else if (isAvalancheOrSlide) {
    level = isRoadClosed || sit.severityRank >= 3 ? 'critical' : 'warning';
    badge = isRoadClosed ? 'CLOSED · SLIDE' : 'SLIDE / ROCKFALL';
  } else if (isConvoy) {
    level = isActiveNow ? 'critical' : 'warning';
    badge = 'CONVOY DRIVING';
  } else if (isAccident && isActiveNow) {
    level = isRoadClosed || sit.severityRank >= 3 ? 'critical' : 'warning';
    badge = isRoadClosed ? 'CLOSED · ACCIDENT' : 'ACCIDENT';
  } else if (isRoadClosed && !isHeavyVehicleOnlyClosure) {
    if (!isActiveNow) {
      // Overnight / future scheduled tunnel maintenance closure
      level = 'roadwork';
      badge = 'SCHEDULED CLOSURE';
    } else if (isMaintenanceOnly && durationDays > 30) {
      // Multi-month planned urban construction with established local detour (e.g. Sentrumstangenten)
      level = 'roadwork';
      badge = 'PLANNED DETOUR';
    } else {
      level = 'critical';
      badge = isWeatherHazard ? 'CLOSED · WEATHER' : 'ROAD CLOSED';
    }
  } else if (isWeatherHazard && isActiveNow) {
    level = 'warning';
    badge = 'WEATHER / ROAD';
  } else if (isShortClosureOrManual && isActiveNow) {
    level = 'warning';
    badge = 'SHORT CLOSURES';
  } else if (!isActiveNow) {
    level = 'roadwork';
    badge = 'SCHEDULED WORK';
  } else {
    level = 'roadwork';
    badge = 'ROADWORKS';
  }

  return {
    situationId: sit.situationId,
    version: sit.version,
    corridorId,
    level,
    badge,
    roadLabel: formatRoadLabel(sit.roadNumber),
    location: cleanVegvesenText(sit.locationDescription || formatRoadLabel(sit.roadNumber)),
    description: cleanVegvesenText(sit.description || 'Traffic notice from Statens vegvesen.'),
    isActiveNow,
    startTimeIso: sit.startTime,
    endTimeIso: sit.endTime,
    updatedAtIso: sit.lastUpdateTime,
  };
}

function alertSortPriority(item: RoadAlertItem): number {
  if (item.level === 'critical') return item.isActiveNow ? 0 : 1;
  if (item.level === 'warning') return item.isActiveNow ? 2 : 3;
  return item.isActiveNow ? 4 : 5;
}

function buildCorridorStatus(
  corridor: RoadCorridor,
  situations: MergedVegvesenSituation[],
  nowMs: number
): CorridorRoadStatus {
  const matched: RoadAlertItem[] = [];

  for (const sit of situations) {
    const secsLower = Array.from(sit.secondaryTypes).join(' ').toLowerCase();
    const textLower = `${sit.locationDescription} ${sit.description}`.toLowerCase();
    const isFerryAlert =
      sit.situationTypes.has('TransitInformation') ||
      secsLower.includes('ferry') ||
      /\b(ferje|ferge)\b/.test(textLower);

    if (sit.roadNumber && !corridor.allowedRoads.includes(sit.roadNumber)) {
      continue;
    }

    let isMatch = false;
    if (
      isFerryAlert &&
      corridor.hasFerryCrossing &&
      (sit.roadNumber === 'F91' || /\b(breivikeidet|svensby|ullsfjord)\b/.test(textLower))
    ) {
      isMatch = true;
    } else if (geometryMatchesCorridor(sit.geometries, corridor, isFerryAlert)) {
      isMatch = true;
    }

    if (!isMatch) continue;
    matched.push(classifyMergedSituation(sit, corridor.id, nowMs));
  }

  matched.sort((a, b) => alertSortPriority(a) - alertSortPriority(b));

  const urgentAlerts = matched.filter((m) => m.level === 'critical' || m.level === 'warning');
  const minorAlerts = matched.filter((m) => m.level === 'roadwork');
  const topCritical = urgentAlerts.find((m) => m.level === 'critical');
  const topWarning = urgentAlerts.find((m) => m.level === 'warning');

  let overallLevel: CorridorOverallLevel = 'open';
  let statusLabel = 'Route Open';

  if (topCritical) {
    overallLevel = 'critical';
    statusLabel = topCritical.badge;
  } else if (topWarning) {
    overallLevel = 'warning';
    statusLabel = topWarning.badge;
  } else if (minorAlerts.length > 0) {
    overallLevel = 'open';
    const activeMinorCount = minorAlerts.filter((m) => m.isActiveNow).length;
    statusLabel =
      activeMinorCount > 0
        ? `Open · ${activeMinorCount} Roadwork${activeMinorCount > 1 ? 's' : ''}`
        : 'Route Open';
  }

  return {
    corridorId: corridor.id,
    overallLevel,
    statusLabel,
    urgentAlerts,
    minorAlerts,
    allAlerts: matched,
  };
}

export function parseVegvesenRoadSnapshot(
  rawGeoJson: unknown,
  nowMs = Date.now()
): RoadStatusSnapshot {
  const features: RawVegvesenFeature[] =
    rawGeoJson &&
    typeof rawGeoJson === 'object' &&
    Array.isArray((rawGeoJson as { features?: unknown }).features)
      ? ((rawGeoJson as { features: RawVegvesenFeature[] }).features ?? [])
      : [];

  const bySituationId = new Map<string, MergedVegvesenSituation>();

  for (const feat of features) {
    const props = feat?.properties;
    if (!props) continue;
    const sid = String(props.situationId || '').trim();
    if (!sid) continue;

    let merged = bySituationId.get(sid);
    if (!merged) {
      merged = {
        situationId: sid,
        version: Number(props.version) || 1,
        severityRank: severityToRank(props.severity),
        situationTypes: new Set<string>(),
        secondaryTypes: new Set<string>(),
        roadNumber: String(props.roadNumber || '').trim().toUpperCase(),
        locationDescription: String(props.locationDescription || '').trim(),
        description: String(props.description || '').trim(),
        activeNowFlag: Number(props.activePeriodAtLastUpdate) === 1,
        numPeriods: Number(props.numPeriods) || 0,
        startTime: String(props.startTime || '').trim(),
        endTime: String(props.endTime || '').trim(),
        lastUpdateTime: String(props.lastUpdateTime || '').trim(),
        geometries: [],
      };
      bySituationId.set(sid, merged);
    } else {
      merged.version = Math.max(merged.version, Number(props.version) || 1);
      merged.severityRank = Math.max(merged.severityRank, severityToRank(props.severity));
      if (Number(props.activePeriodAtLastUpdate) === 1) merged.activeNowFlag = true;
      merged.numPeriods = Math.max(merged.numPeriods, Number(props.numPeriods) || 0);
      if (!merged.roadNumber && props.roadNumber) {
        merged.roadNumber = String(props.roadNumber).trim().toUpperCase();
      }
      if (
        props.description &&
        String(props.description).length > merged.description.length
      ) {
        merged.description = String(props.description).trim();
      }
    }

    if (props.situationType) {
      merged.situationTypes.add(String(props.situationType).trim());
    }
    if (props.secondaryTypes) {
      for (const tok of String(props.secondaryTypes).split(',')) {
        const cleanTok = tok.trim();
        if (cleanTok) merged.secondaryTypes.add(cleanTok);
      }
    }
    if (feat.geometry) {
      merged.geometries.push(feat.geometry);
    }
  }

  const allSituations = Array.from(bySituationId.values());
  const corridors = {} as Record<RoadCorridorId, CorridorRoadStatus>;
  for (const corridor of ROAD_CORRIDORS) {
    corridors[corridor.id] = buildCorridorStatus(corridor, allSituations, nowMs);
  }

  return {
    fetchedAtIso: new Date(nowMs).toISOString(),
    corridors,
  };
}

export async function loadCachedRoadStatus(): Promise<RoadStatusSnapshot | null> {
  const cached = await loadJson<RoadStatusSnapshot>(CACHE_KEY_ROAD_STATUS);
  if (!cached || !cached.corridors) return null;
  return { ...cached, fromCache: true };
}

export async function fetchVegvesenRoadStatus(): Promise<RoadStatusSnapshot | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(VEGVESEN_ROADS_ENDPOINT, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Vegvesen HTTP ${res.status}`);
    }
    const raw = (await res.json()) as unknown;
    const snapshot = parseVegvesenRoadSnapshot(raw);
    await saveJson(CACHE_KEY_ROAD_STATUS, snapshot);
    return snapshot;
  } catch {
    return loadCachedRoadStatus();
  } finally {
    clearTimeout(timeout);
  }
}
