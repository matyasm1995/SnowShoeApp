export interface UtmCoordinate {
  zone: number;
  band: string;
  easting: number;
  northing: number;
  formatted: string;
}

const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = WGS84_F * (2 - WGS84_F);
const WGS84_EP2 = WGS84_E2 / (1 - WGS84_E2);
const UTM_K0 = 0.9996;
const UTM_BANDS = 'CDEFGHJKLMNPQRSTUVWX';

function getUtmBand(lat: number): string {
  if (lat < -80 || lat > 84) return lat >= 0 ? 'Z' : 'A';
  const idx = Math.min(UTM_BANDS.length - 1, Math.max(0, Math.floor((lat + 80) / 8)));
  return UTM_BANDS[idx] ?? 'W';
}

function getUtmZone(lat: number, lon: number): number {
  // Norway & Svalbard UTM zone exceptions
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) return 32;
  if (lat >= 72 && lat < 84) {
    if (lon >= 0 && lon < 9) return 31;
    if (lon >= 9 && lon < 21) return 33;
    if (lon >= 21 && lon < 33) return 35;
    if (lon >= 33 && lon < 42) return 37;
  }
  return Math.floor((lon + 180) / 6) + 1;
}

/**
 * Converts WGS84 latitude/longitude to UTM coordinates (defaults to natural zone,
 * e.g. 34W for Tromsø; pass forceZone = 33 for Norwegian EPSG:25833 / Norgeskart).
 */
export function latLonToUtm(
  lat: number,
  lon: number,
  forceZone?: number
): UtmCoordinate {
  const zone = forceZone ?? getUtmZone(lat, lon);
  const band = getUtmBand(lat);

  const phi = (lat * Math.PI) / 180;
  const lam = (lon * Math.PI) / 180;
  const lam0 = (((zone - 1) * 6 - 180 + 3) * Math.PI) / 180;

  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const tanPhi = Math.tan(phi);

  const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinPhi * sinPhi);
  const t = tanPhi * tanPhi;
  const c = WGS84_EP2 * cosPhi * cosPhi;
  const a = cosPhi * (lam - lam0);

  const e2 = WGS84_E2;
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  const m =
    WGS84_A *
    ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi -
      ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) -
      ((35 * e6) / 3072) * Math.sin(6 * phi));

  const easting = Math.round(
    UTM_K0 *
      n *
      (a +
        ((1 - t + c) * Math.pow(a, 3)) / 6 +
        ((5 - 18 * t + t * t + 72 * c - 58 * WGS84_EP2) * Math.pow(a, 5)) / 120) +
      500000
  );

  let northing =
    UTM_K0 *
    (m +
      n *
        tanPhi *
        ((a * a) / 2 +
          ((5 - t + 9 * c + 4 * c * c) * Math.pow(a, 4)) / 24 +
          ((61 - 58 * t + t * t + 600 * c - 330 * WGS84_EP2) * Math.pow(a, 6)) / 720));

  if (lat < 0) {
    northing += 10000000;
  }
  const roundedNorthing = Math.round(northing);
  const eastStr = String(easting).padStart(7, '0');
  const northStr = String(roundedNorthing).padStart(7, '0');

  return {
    zone,
    band,
    easting,
    northing: roundedNorthing,
    formatted: `${zone}${band} ${eastStr}E ${northStr}N`,
  };
}

/**
 * Builds a Norgeskart.no topo map URL centered on (lat, lon) with a pin
 * using Norway's native EPSG:25833 (EUREF89 UTM Zone 33N) projection.
 */
export function buildNorgeskartUrl(lat: number, lon: number, zoom = 13): string {
  const utm33 = latLonToUtm(lat, lon, 33);
  return `https://norgeskart.no/#!?project=norgeskart&layers=1002&zoom=${zoom}&lat=${utm33.northing}&lon=${utm33.easting}&markerLat=${utm33.northing}&markerLon=${utm33.easting}`;
}

export function buildGoogleMapsPinUrl(lat: number, lon: number): string {
  return `https://maps.google.com/?q=${lat.toFixed(5)},${lon.toFixed(5)}`;
}
