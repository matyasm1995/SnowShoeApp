import { deflateSync, strToU8 } from 'fflate';
import { Alert, Linking, Platform, Share } from 'react-native';

import { CONFIG } from '../config';
import type { ActivityRoute, TourCategory } from '../data/routes';
import { buildNorgeskartUrl } from './coordinates';
import type { RecordedTrack, RecordedTrackPoint } from './trackingMath';

const BASE64_URL_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function uint8ToBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1]! : 0;
    const b2 = has2 ? bytes[i + 2]! : 0;

    out += BASE64_URL_ALPHABET[b0 >> 2];
    out += BASE64_URL_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
    if (has1) out += BASE64_URL_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)];
    if (has2) out += BASE64_URL_ALPHABET[b2 & 0x3f];
  }
  return out;
}

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function getGpxActivityType(category: TourCategory): string {
  switch (category) {
    case 'fatbike':
      return 'cycling';
    case 'ski':
      return 'NordicSki';
    default:
      return 'hiking';
  }
}

export function buildRecordedTrackFilename(track: RecordedTrack): string {
  const datePart = (track.startedAtIso || new Date().toISOString()).slice(0, 10);
  const slug = String(track.routeId || 'activity')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `to-guides-${slug || 'activity'}-${datePart}.gpx`;
}

export function buildRouteGpxXml(route: ActivityRoute): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="TO Guides" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>${escapeXml(route.name)}</name>`,
    `    <desc>${escapeXml(`${route.area} · ${route.totalDistanceKm.toFixed(1)} km`)}</desc>`,
    '  </metadata>',
    `  <wpt lat="${route.trailhead.latitude.toFixed(6)}" lon="${route.trailhead.longitude.toFixed(6)}">`,
    `    <ele>${Math.round(route.trailhead.elevationMeters)}</ele>`,
    `    <name>${escapeXml(`${route.shortLabel} Start`)}</name>`,
    '  </wpt>',
  ];

  for (const gate of route.gates) {
    if (gate.lat !== undefined && gate.lon !== undefined) {
      lines.push(
        `  <wpt lat="${gate.lat.toFixed(6)}" lon="${gate.lon.toFixed(6)}">`,
        `    <ele>${Math.round(gate.targetElevationMeters)}</ele>`,
        `    <name>${escapeXml(gate.label)}</name>`,
        '  </wpt>'
      );
    }
  }

  if (route.track.length > 0) {
    lines.push('  <trk>', `    <name>${escapeXml(route.name)}</name>`, '    <trkseg>');
    for (const pt of route.track) {
      lines.push(
        `      <trkpt lat="${pt.lat.toFixed(6)}" lon="${pt.lon.toFixed(6)}"><ele>${pt.ele}</ele></trkpt>`
      );
    }
    lines.push('    </trkseg>', '  </trk>');
  }

  lines.push('</gpx>', '');
  return lines.join('\n');
}

/**
 * Generates standard GPX 1.1 with ISO-8601 UTC timestamps and calibrated MSL elevations
 * on every trackpoint (compatible with Strava, Norgeskart, Garmin, and Komoot).
 */
export function buildRecordedActivityGpxXml(track: RecordedTrack): string {
  const datePart = (track.startedAtIso || new Date().toISOString()).slice(0, 10);
  const title = `${track.routeName} (${datePart})`;
  const startIso =
    track.points[0]?.ts !== undefined
      ? new Date(track.points[0].ts).toISOString()
      : track.startedAtIso;

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="TO Guides" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>${escapeXml(title)}</name>`,
    `    <time>${startIso}</time>`,
    '  </metadata>',
    '  <trk>',
    `    <name>${escapeXml(title)}</name>`,
    `    <type>${escapeXml(getGpxActivityType(track.category))}</type>`,
    '    <trkseg>',
  ];

  let prevTs = 0;
  for (const pt of track.points) {
    const safeTs = pt.ts > prevTs ? pt.ts : prevTs + 1000;
    prevTs = safeTs;
    const eleTag = pt.ele !== null ? `<ele>${Math.round(pt.ele)}</ele>` : '';
    lines.push(
      `      <trkpt lat="${pt.lat.toFixed(6)}" lon="${pt.lon.toFixed(6)}">${eleTag}<time>${new Date(safeTs).toISOString()}</time></trkpt>`
    );
  }

  lines.push('    </trkseg>', '  </trk>', '</gpx>', '');
  return lines.join('\n');
}

function downsamplePointsPreservingPeak(
  points: readonly RecordedTrackPoint[],
  targetCount: number
): RecordedTrackPoint[] {
  if (points.length <= targetCount || targetCount < 3) {
    return points as RecordedTrackPoint[];
  }

  let peakIdx = -1;
  let peakEle = -Infinity;
  for (let i = 1; i < points.length - 1; i++) {
    const ele = points[i]!.ele;
    if (ele !== null && ele > peakEle) {
      peakEle = ele;
      peakIdx = i;
    }
  }

  const keepIndices = new Set<number>([0, points.length - 1]);
  if (peakIdx > 0) keepIndices.add(peakIdx);

  const step = (points.length - 1) / (targetCount - 1);
  for (let k = 1; k < targetCount - 1; k++) {
    keepIndices.add(Math.round(k * step));
  }

  return Array.from(keepIndices)
    .sort((a, b) => a - b)
    .map((idx) => points[idx]!);
}

function encodePointsCompact(track: RecordedTrack, points: readonly RecordedTrackPoint[]): string {
  const datePart = (track.startedAtIso || new Date().toISOString()).slice(0, 10);
  const title = `${track.routeName} (${datePart})`;
  const filenameStem = buildRecordedTrackFilename(track).replace(/\.gpx$/i, '');
  const firstTsSec = Math.round((points[0]?.ts ?? Date.now()) / 1000);

  const compactRows: [number, number, number | null, number][] = [];
  let prevLatInt = 0;
  let prevLonInt = 0;
  let prevSec = firstTsSec;

  for (let i = 0; i < points.length; i++) {
    const pt = points[i]!;
    const latInt = Math.round(pt.lat * 1e5);
    const lonInt = Math.round(pt.lon * 1e5);
    const ptSec = Math.round(pt.ts / 1000);
    const ele = pt.ele !== null ? Math.round(pt.ele) : null;

    if (i === 0) {
      compactRows.push([latInt, lonInt, ele, 0]);
      prevLatInt = latInt;
      prevLonInt = lonInt;
      prevSec = firstTsSec;
    } else {
      const dtSec = Math.max(1, ptSec - prevSec);
      compactRows.push([latInt - prevLatInt, lonInt - prevLonInt, ele, dtSec]);
      prevLatInt = latInt;
      prevLonInt = lonInt;
      prevSec += dtSec;
    }
  }

  const payload = {
    v: 1,
    n: title,
    t: getGpxActivityType(track.category),
    f: filenameStem,
    s: firstTsSec,
    p: compactRows,
  };

  const compressed = deflateSync(strToU8(JSON.stringify(payload)), { level: 9 });
  return uint8ToBase64Url(compressed);
}

/**
 * Encodes a recorded track into a compact base64url deflated payload for stateless
 * .gpx download via /api/activity.gpx, keeping the URL comfortably under 6.5 KB.
 */
export function encodeRecordedTrackPayload(
  track: RecordedTrack,
  maxEncodedChars = 6000
): string {
  let points = track.points;
  let encoded = encodePointsCompact(track, points);

  while (encoded.length > maxEncodedChars && points.length > 40) {
    const ratio = maxEncodedChars / encoded.length;
    const nextTarget = Math.max(30, Math.floor(points.length * ratio * 0.85));
    points = downsamplePointsPreservingPeak(points, nextTarget);
    encoded = encodePointsCompact(track, points);
  }

  return encoded;
}

export function getRecordedActivityGpxDownloadUrl(track: RecordedTrack): string {
  const base = CONFIG.links.webAppUrl.replace(/\/+$/, '');
  const encoded = encodeRecordedTrackPayload(track);
  return `${base}/api/activity.gpx?d=${encoded}`;
}

export function getRouteGpxDownloadUrl(routeId: string): string {
  const base = CONFIG.links.webAppUrl.replace(/\/+$/, '');
  return `${base}/api/route.gpx?id=${encodeURIComponent(routeId)}`;
}

export async function exportRecordedActivityGpx(track: RecordedTrack): Promise<void> {
  if (!track || track.points.length < 2) {
    Alert.alert(
      'Not Enough GPS Points',
      'Walk a short distance while tracking so at least 2 GPS points are recorded before exporting GPX.'
    );
    return;
  }

  const filename = buildRecordedTrackFilename(track);

  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined') {
    try {
      const xml = buildRecordedActivityGpxXml(track);
      const blob = new Blob([xml], { type: 'application/gpx+xml;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
      return;
    } catch {
      window.location.href = getRecordedActivityGpxDownloadUrl(track);
      return;
    }
  }

  // On Android / iOS native: download a real .gpx file via stateless endpoint (uploads directly to Strava / Norgeskart)
  try {
    const downloadUrl = getRecordedActivityGpxDownloadUrl(track);
    await Linking.openURL(downloadUrl);
  } catch {
    try {
      await Share.share({
        title: filename,
        message: buildRecordedActivityGpxXml(track),
      });
    } catch {
      Alert.alert('Export Failed', 'Could not export recorded GPX track right now.');
    }
  }
}

export async function exportRouteGpx(route: ActivityRoute): Promise<void> {
  if (route.track.length === 0) {
    Alert.alert('No GPX Track', `No GPX track is stored for ${route.shortLabel}.`);
    return;
  }

  const filename = `${route.id}.gpx`;

  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined') {
    try {
      const xml = buildRouteGpxXml(route);
      const blob = new Blob([xml], { type: 'application/gpx+xml;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
      return;
    } catch {
      window.location.href = getRouteGpxDownloadUrl(route.id);
      return;
    }
  }

  // On Android / native: download real .gpx file via hosted endpoint (opens directly in Norgeskart / Mapy / Files)
  try {
    await Linking.openURL(getRouteGpxDownloadUrl(route.id));
  } catch {
    try {
      await Share.share({
        title: `${route.name} (.gpx)`,
        message: buildRouteGpxXml(route),
      });
    } catch {
      Alert.alert('Export Failed', 'Could not export GPX track right now.');
    }
  }
}

export async function openRouteInNorgeskart(route: ActivityRoute): Promise<void> {
  let targetLat = route.trailhead.latitude;
  let targetLon = route.trailhead.longitude;
  let zoom = 13;

  if (route.summit) {
    targetLat = (route.trailhead.latitude + route.summit.latitude) / 2;
    targetLon = (route.trailhead.longitude + route.summit.longitude) / 2;
    zoom = 13;
  } else if (route.track.length > 0) {
    const mid = route.track[Math.floor(route.track.length / 2)]!;
    targetLat = mid.lat;
    targetLon = mid.lon;
    zoom = route.id === 'fatbike-tromsoya' ? 12 : 13;
  }

  const url = buildNorgeskartUrl(targetLat, targetLon, zoom);
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    await Linking.openURL(url);
  } catch {
    Alert.alert('Could Not Open Norgeskart', 'Unable to open norgeskart.no on this device.');
  }
}
