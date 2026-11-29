import { Alert, Linking, Platform, Share } from 'react-native';

import { CONFIG } from '../config';
import type { ActivityRoute } from '../data/routes';
import { buildNorgeskartUrl } from './coordinates';

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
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

export function getRouteGpxDownloadUrl(routeId: string): string {
  const base = CONFIG.links.webAppUrl.replace(/\/+$/, '');
  return `${base}/api/route.gpx?id=${encodeURIComponent(routeId)}`;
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
