import type { ChecklistId } from './checklists';

export type TourCategory =
  | 'easy_snowshoe'
  | 'coffee_snowshoe'
  | 'hill_hike'
  | 'ski'
  | 'fatbike'
  | 'fjord_tour'
  | 'bridge';

export interface GeoPoint {
  latitude: number;
  longitude: number;
  elevationMeters: number;
}

export interface TrackPoint {
  lat: number;
  lon: number;
  ele: number;
  cumDistanceKm: number;
}

export interface CheckpointGate {
  id: string;
  label: string;
  targetElevationMeters: number;
  targetDistanceKm?: number;
  offsetMinutes: number;
  isTurnaround?: boolean;
  lat?: number;
  lon?: number;
}

export interface ActivityRoute {
  id: string;
  name: string;
  shortLabel: string;
  area: string;
  category: TourCategory;
  checklistId: ChecklistId;
  defaultDurationMinutes: number;
  driveMinutesEachWay: number;
  backAtParkingBeforeEndMinutes?: number;
  meetingPoint?: string;
  returnNote: string;
  usesBridgeWarning: boolean;
  hasActiveTracking: boolean;
  trackingMode: 'elevation' | 'distance' | 'none';
  trailhead: GeoPoint;
  weatherPoint: GeoPoint;
  summit: GeoPoint | null;
  ascentBearingDeg: number;
  totalDistanceKm: number;
  gates: readonly CheckpointGate[];
  track: readonly TrackPoint[];
}

export const SANDNESSUNDBRUA_POINT: GeoPoint = {
  latitude: 69.6910,
  longitude: 18.9025,
  elevationMeters: 41,
};

/**
 * Temporary low-snow weather location for Ski, Easy Snowshoe & HG/Havila Snowshoe.
 * Storelva skistadion, Kvaløysletta (OSM node 12062704756 · Kartverket DTM1 ~20m).
 */
export const STORELVA_WEATHER_POINT: GeoPoint = {
  latitude: 69.68567,
  longitude: 18.78838,
  elevationMeters: 20,
};

export const SANDNESSUNDBRUA_GUST_WARNING_MS = 20;

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function bearingDegrees(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return Math.round((toDeg(Math.atan2(y, x)) + 360) % 360);
}

export interface TrackMatchResult {
  distanceAlongTrackKm: number;
  distanceOffRouteMeters: number;
  nearestTrackEleM: number;
}

/**
 * Projects a GPS point onto the closest segment of a track polyline so progress
 * interpolates smoothly between waypoints instead of jumping between vertices.
 */
export function matchPointToTrack(
  lat: number,
  lon: number,
  track: readonly TrackPoint[],
  fallbackEle: number
): TrackMatchResult {
  if (track.length === 0) {
    return {
      distanceAlongTrackKm: 0,
      distanceOffRouteMeters: 0,
      nearestTrackEleM: fallbackEle,
    };
  }
  if (track.length === 1) {
    const pt = track[0]!;
    return {
      distanceAlongTrackKm: pt.cumDistanceKm,
      distanceOffRouteMeters: Math.round(haversineKm(lat, lon, pt.lat, pt.lon) * 1000),
      nearestTrackEleM: pt.ele,
    };
  }

  const cosLat = Math.cos((lat * Math.PI) / 180);
  const metersPerDegLat = 111320;
  const metersPerDegLon = 111320 * cosLat;
  const px = lon * metersPerDegLon;
  const py = lat * metersPerDegLat;

  let bestDistM = Infinity;
  let bestAlongKm = 0;
  let bestEle = fallbackEle;

  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i]!;
    const b = track[i + 1]!;
    const ax = a.lon * metersPerDegLon;
    const ay = a.lat * metersPerDegLat;
    const bx = b.lon * metersPerDegLon;
    const by = b.lat * metersPerDegLat;

    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t =
      len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;

    const projX = ax + t * dx;
    const projY = ay + t * dy;
    const distM = Math.hypot(px - projX, py - projY);

    if (distM < bestDistM) {
      bestDistM = distM;
      bestAlongKm = a.cumDistanceKm + t * (b.cumDistanceKm - a.cumDistanceKm);
      bestEle = a.ele + t * (b.ele - a.ele);
    }
  }

  return {
    distanceAlongTrackKm: Math.round(bestAlongKm * 100) / 100,
    distanceOffRouteMeters: Math.round(bestDistM),
    nearestTrackEleM: Math.round(bestEle),
  };
}

function buildInterpolatedTrack(
  coords: readonly (readonly [number, number])[],
  startEle: number,
  endEle: number
): TrackPoint[] {
  if (coords.length === 0) return [];
  const cumDistances: number[] = [0];
  let total = 0;

  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    if (!prev || !curr) continue;
    total += haversineKm(prev[0], prev[1], curr[0], curr[1]);
    cumDistances.push(total);
  }

  return coords.map((pt, i) => {
    const d = cumDistances[i] ?? 0;
    const ratio = total > 0 ? d / total : 0;
    return {
      lat: pt[0],
      lon: pt[1],
      ele: Math.round(startEle + ratio * (endEle - startEle)),
      cumDistanceKm: Math.round(d * 100) / 100,
    };
  });
}

function buildMeasuredTrack(
  coords: readonly (readonly [number, number, number])[],
  targetTotalDistanceKm?: number
): TrackPoint[] {
  if (coords.length === 0) return [];
  const rawCum: number[] = [0];
  let total = 0;

  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    if (!prev || !curr) continue;
    total += haversineKm(prev[0], prev[1], curr[0], curr[1]);
    rawCum.push(total);
  }

  const scale =
    targetTotalDistanceKm && total > 0 ? targetTotalDistanceKm / total : 1;

  return coords.map((curr, i) => ({
    lat: curr[0],
    lon: curr[1],
    ele: Math.round(curr[2]),
    cumDistanceKm: Math.round((rawCum[i] ?? 0) * scale * 100) / 100,
  }));
}

const TVERRFJELLET_RAW: readonly (readonly [number, number])[] = [
  [69.644616, 18.470580],
  [69.646212, 18.467554],
  [69.647589, 18.465600],
  [69.648210, 18.463119],
  [69.648335, 18.460120],
  [69.648096, 18.456958],
  [69.647935, 18.452696],
  [69.647514, 18.448009],
  [69.646818, 18.443741],
  [69.646672, 18.442014],
  [69.647151, 18.440886],
  [69.647338, 18.439492],
  [69.647306, 18.438328],
  [69.647533, 18.437781],
  [69.647970, 18.436837],
  [69.648486, 18.435714],
  [69.649048, 18.434297],
  [69.649206, 18.433501],
  [69.649711, 18.431730],
  [69.649980, 18.430722],
  [69.650096, 18.429797],
  [69.650067, 18.429217],
  [69.649428, 18.428562],
  [69.648789, 18.428489],
  [69.647969, 18.429612],
];

const RUNDFJELLET_NORTH_RAW: readonly (readonly [number, number])[] = [
  [69.646070, 18.732154],
  [69.645893, 18.731555],
  [69.645921, 18.730262],
  [69.646061, 18.729433],
  [69.645796, 18.727971],
  [69.645920, 18.726386],
  [69.646028, 18.725120],
  [69.645979, 18.723577],
  [69.645494, 18.721916],
  [69.645520, 18.720496],
  [69.645966, 18.718602],
  [69.646158, 18.716888],
  [69.646427, 18.715578],
  [69.647119, 18.714515],
  [69.647597, 18.713649],
  [69.647704, 18.712505],
  [69.647188, 18.709709],
  [69.646478, 18.707200],
  [69.645873, 18.704224],
  [69.645689, 18.701980],
  [69.645385, 18.698916],
  [69.645452, 18.697458],
  [69.645848, 18.696069],
  [69.646009, 18.695036],
  [69.645779, 18.693750],
  [69.645269, 18.691568],
  [69.645779, 18.689715],
  [69.646311, 18.687777],
  [69.646818, 18.685263],
  [69.647198, 18.682874],
  [69.647616, 18.681515],
  [69.648102, 18.680189],
  [69.648633, 18.678863],
];

const FATBIKE_MEASURED_RAW: readonly (readonly [number, number, number])[] = [
  [69.649728, 18.957733, 5.0],
  [69.649671, 18.955078, 26.2],
  [69.650016, 18.952543, 37.4],
  [69.651104, 18.951664, 30.3],
  [69.651516, 18.949412, 47.5],
  [69.652669, 18.949616, 56.8],
  [69.654454, 18.943911, 87.2],
  [69.654601, 18.942817, 95.6],
  [69.654114, 18.942229, 94.6],
  [69.654591, 18.942200, 104.6],
  [69.654139, 18.938961, 101.8],
  [69.654997, 18.939843, 98.8],
  [69.656437, 18.937118, 103.4],
  [69.657958, 18.939555, 105.7],
  [69.658920, 18.939365, 109.6],
  [69.658864, 18.938097, 102.4],
  [69.658992, 18.939497, 110.4],
  [69.662013, 18.945811, 108.7],
  [69.664303, 18.943942, 104.8],
  [69.666986, 18.947288, 114.8],
  [69.668943, 18.951437, 111.2],
  [69.671620, 18.955064, 105.2],
  [69.675898, 18.957519, 91.4],
  [69.677084, 18.956521, 89.7],
  [69.678892, 18.956732, 102.5],
  [69.681148, 18.959240, 82.4],
  [69.684007, 18.964338, 61.8],
  [69.683627, 18.965826, 74.0],
  [69.682906, 18.966685, 72.2],
  [69.682927, 18.967371, 74.1],
  [69.683598, 18.969228, 63.3],
  [69.684577, 18.970012, 68.1],
  [69.686576, 18.977376, 64.6],
  [69.688098, 18.979988, 69.5],
  [69.690081, 18.982049, 76.5],
  [69.691236, 18.982294, 89.5],
  [69.692050, 18.988934, 81.4],
  [69.693538, 18.987836, 87.1],
  [69.694404, 18.982216, 97.6],
  [69.695769, 18.981441, 92.6],
  [69.695893, 18.980551, 92.5],
  [69.695561, 18.978911, 74.4],
  [69.695742, 18.978328, 73.5],
  [69.702165, 18.979317, 47.1],
  [69.704307, 18.982583, 54.5],
  [69.704890, 18.984272, 63.4],
  [69.705482, 18.988419, 75.0],
  [69.707677, 18.994367, 67.7],
  [69.708152, 18.995445, 66.3],
  [69.709727, 18.995656, 58.8],
  [69.710807, 19.000066, 77.0],
  [69.709890, 19.003420, 77.0],
  [69.708929, 19.002317, 82.7],
  [69.707003, 19.003404, 105.7],
  [69.706484, 19.002182, 115.1],
  [69.705835, 19.003310, 127.8],
  [69.705322, 19.000826, 130.7],
  [69.705111, 19.002118, 146.8],
];

const COFFEE_HIKE_MEASURED_RAW: readonly (readonly [number, number, number])[] = [
  [69.526290, 18.863026, 15.5],
  [69.526270, 18.855130, 27.1],
  [69.526060, 18.842394, 50.3],
  [69.526430, 18.862620, 15.2],
];

const tverrfjelletTrack = buildInterpolatedTrack(TVERRFJELLET_RAW, 105, 524);
const rundfjelletTrack = buildInterpolatedTrack(RUNDFJELLET_NORTH_RAW, 10, 472);
const fatbikeTrack = buildMeasuredTrack(FATBIKE_MEASURED_RAW, 10.36);
const coffeeTrack = buildMeasuredTrack(COFFEE_HIKE_MEASURED_RAW);

const tverrDist = tverrfjelletTrack[tverrfjelletTrack.length - 1]?.cumDistanceKm ?? 1.9;
const rundDist = rundfjelletTrack[rundfjelletTrack.length - 1]?.cumDistanceKm ?? 2.3;
const fatbikeDist = fatbikeTrack[fatbikeTrack.length - 1]?.cumDistanceKm ?? 10.36;
const coffeeDist = coffeeTrack[coffeeTrack.length - 1]?.cumDistanceKm ?? 1.7;

export const ROUTE_CATALOG: readonly ActivityRoute[] = [
  {
    id: 'tverrfjellet',
    name: 'Tverrfjellet · Hill Hike (5h)',
    shortLabel: 'Tverrfjellet',
    area: 'Kattfjordeidet',
    category: 'hill_hike',
    checklistId: 'mountain',
    defaultDurationMinutes: 300,
    driveMinutesEachWay: 45,
    backAtParkingBeforeEndMinutes: 45,
    meetingPoint: 'Tromsø Outdoor Shop',
    returnNote:
      '45 min drive each way. Gate 2 at the top (524 m / +2h 00m) is your reminder to head down and reach the car ≥45 min before tour end.',
    usesBridgeWarning: true,
    hasActiveTracking: true,
    trackingMode: 'elevation',
    trailhead: { latitude: 69.644616, longitude: 18.470580, elevationMeters: 105 },
    weatherPoint: { latitude: 69.644616, longitude: 18.470580, elevationMeters: 105 },
    summit: { latitude: 69.650067, longitude: 18.429217, elevationMeters: 524 },
    ascentBearingDeg: bearingDegrees(69.644616, 18.470580, 69.650067, 18.429217),
    totalDistanceKm: tverrDist,
    gates: [
      {
        id: 'tverr-g1',
        label: 'Gate 1 · Pace Check',
        targetElevationMeters: 330,
        offsetMinutes: 60,
      },
      {
        id: 'tverr-g2',
        label: 'Gate 2 · Top Turnaround',
        targetElevationMeters: 524,
        offsetMinutes: 120,
        isTurnaround: true,
        lat: 69.650067,
        lon: 18.429217,
      },
    ],
    track: tverrfjelletTrack,
  },
  {
    id: 'rundfjellet',
    name: 'Rundfjellet · North Route (5h)',
    shortLabel: 'Rundfjellet',
    area: 'Kaldfjord North',
    category: 'hill_hike',
    checklistId: 'mountain',
    defaultDurationMinutes: 300,
    driveMinutesEachWay: 30,
    backAtParkingBeforeEndMinutes: 30,
    meetingPoint: 'Tromsø Outdoor Shop',
    returnNote:
      '30 min drive each way. Watch Gate 1 (250 m / +1h 15m) & Gate 2 (400 m / +1h 45m); start descending from 472 m by +2h 15m.',
    usesBridgeWarning: true,
    hasActiveTracking: true,
    trackingMode: 'elevation',
    trailhead: { latitude: 69.646070, longitude: 18.732154, elevationMeters: 10 },
    weatherPoint: { latitude: 69.646070, longitude: 18.732154, elevationMeters: 10 },
    summit: { latitude: 69.648633, longitude: 18.678863, elevationMeters: 472 },
    ascentBearingDeg: bearingDegrees(69.646070, 18.732154, 69.648633, 18.678863),
    totalDistanceKm: rundDist,
    gates: [
      {
        id: 'rund-g1',
        label: 'Gate 1 · Pace Check',
        targetElevationMeters: 250,
        offsetMinutes: 75,
      },
      {
        id: 'rund-g2',
        label: 'Gate 2 · Upper Ridge',
        targetElevationMeters: 400,
        offsetMinutes: 105,
      },
      {
        id: 'rund-top',
        label: 'Summit · Turnaround',
        targetElevationMeters: 472,
        offsetMinutes: 135,
        isTurnaround: true,
        lat: 69.648633,
        lon: 18.678863,
      },
    ],
    track: rundfjelletTrack,
  },
  {
    id: 'coffee-malangen',
    name: 'Coffee Trip 09:00 (4.5h)',
    shortLabel: 'Coffee Hike',
    area: "Tove's Tradisjonsmat (Malangen)",
    category: 'coffee_snowshoe',
    checklistId: 'standard',
    defaultDurationMinutes: 270,
    driveMinutesEachWay: 60,
    backAtParkingBeforeEndMinutes: 90,
    meetingPoint: 'Tromsø Outdoor Shop',
    returnNote:
      "1h drive each way. Be back from the hike at Tove's Tradisjonsmat 1h 30m before tour end so guests have time for coffee before the drive back.",
    usesBridgeWarning: true,
    hasActiveTracking: false,
    trackingMode: 'none',
    trailhead: { latitude: 69.526290, longitude: 18.863026, elevationMeters: 15 },
    weatherPoint: { latitude: 69.526100, longitude: 18.852700, elevationMeters: 35 },
    summit: null,
    ascentBearingDeg: 270,
    totalDistanceKm: coffeeDist,
    gates: [],
    track: coffeeTrack,
  },
  {
    id: 'snowshoe-charlottenlund',
    name: 'Snowshoe Storelva 10:00 (2.5h)',
    shortLabel: 'Easy Snowshoe',
    area: 'Storelva Ski Stadium · Kvaløya',
    category: 'easy_snowshoe',
    checklistId: 'standard',
    defaultDurationMinutes: 150,
    driveMinutesEachWay: 20,
    backAtParkingBeforeEndMinutes: 25,
    meetingPoint: 'Tromsø Outdoor Shop',
    returnNote:
      '20 min drive each way across Sandnessundbrua. Wrap up at Storelva Ski Stadium ~25 min before tour end for the drive back to Tromsø Outdoor.',
    usesBridgeWarning: true,
    hasActiveTracking: false,
    trackingMode: 'none',
    trailhead: STORELVA_WEATHER_POINT,
    weatherPoint: STORELVA_WEATHER_POINT,
    summit: null,
    ascentBearingDeg: 350,
    totalDistanceKm: 2.5,
    gates: [],
    track: [],
  },
  {
    id: 'hg-snowshoe',
    name: 'HG Snowshoe 14:15',
    shortLabel: 'HG Snowshoe',
    area: 'Storelva Ski Stadium · Hurtigruten / Havila',
    category: 'easy_snowshoe',
    checklistId: 'hg_snowshoe',
    defaultDurationMinutes: 165,
    driveMinutesEachWay: 20,
    backAtParkingBeforeEndMinutes: 25,
    meetingPoint: 'Prostneset',
    returnNote:
      'Meet & end at Prostneset. 20 min drive each way across Sandnessundbrua to Storelva Ski Stadium; wrap up ~25 min before tour end. Bring headlamps, matches, firewood, firepan & toboggans.',
    usesBridgeWarning: true,
    hasActiveTracking: false,
    trackingMode: 'none',
    trailhead: STORELVA_WEATHER_POINT,
    weatherPoint: STORELVA_WEATHER_POINT,
    summit: null,
    ascentBearingDeg: 350,
    totalDistanceKm: 2.5,
    gates: [],
    track: [],
  },
  {
    id: 'ski-charlottenlund',
    name: 'XC Ski 09:00 / 13:30 (3h)',
    shortLabel: 'XC Ski',
    area: 'Storelva Ski Stadium · Kvaløya',
    category: 'ski',
    checklistId: 'standard',
    defaultDurationMinutes: 180,
    driveMinutesEachWay: 20,
    backAtParkingBeforeEndMinutes: 25,
    meetingPoint: 'Tromsø Outdoor Shop',
    returnNote:
      '20 min drive each way across Sandnessundbrua. Storelva Ski Stadium ski loop — wrap up ~25 min before tour end to pack skis and drive back to Tromsø Outdoor.',
    usesBridgeWarning: true,
    hasActiveTracking: false,
    trackingMode: 'none',
    trailhead: STORELVA_WEATHER_POINT,
    weatherPoint: STORELVA_WEATHER_POINT,
    summit: null,
    ascentBearingDeg: 350,
    totalDistanceKm: 4.0,
    gates: [],
    track: [],
  },
  {
    id: 'hg-ski',
    name: 'HG Ski 14:15',
    shortLabel: 'HG Ski',
    area: 'Storelva Ski Stadium · Hurtigruten / Havila',
    category: 'ski',
    checklistId: 'hg_ski',
    defaultDurationMinutes: 165,
    driveMinutesEachWay: 20,
    backAtParkingBeforeEndMinutes: 25,
    meetingPoint: 'Prostneset',
    returnNote:
      'Meet & end at Prostneset. 20 min drive each way across Sandnessundbrua to Storelva Ski Stadium; wrap up ~25 min before tour end. Bring skis & ski shoes for guests.',
    usesBridgeWarning: true,
    hasActiveTracking: false,
    trackingMode: 'none',
    trailhead: STORELVA_WEATHER_POINT,
    weatherPoint: STORELVA_WEATHER_POINT,
    summit: null,
    ascentBearingDeg: 350,
    totalDistanceKm: 4.0,
    gates: [],
    track: [],
  },
  {
    id: 'fatbike-tromsoya',
    name: 'Fatbike (3h)',
    shortLabel: 'Fatbike',
    area: 'Tromsøya North',
    category: 'fatbike',
    checklistId: 'fatbike',
    defaultDurationMinutes: 180,
    driveMinutesEachWay: 0,
    meetingPoint: 'Tromsø Outdoor Shop',
    returnNote:
      'Starts at Tromsø Outdoor shop (0 min drive). Reach the northern turning point in +1h 30m so you are back on time.',
    usesBridgeWarning: false,
    hasActiveTracking: true,
    trackingMode: 'distance',
    trailhead: { latitude: 69.649728, longitude: 18.957733, elevationMeters: 5 },
    weatherPoint: { latitude: 69.680550, longitude: 18.963150, elevationMeters: 72 },
    summit: null,
    ascentBearingDeg: bearingDegrees(69.649728, 18.957733, 69.705111, 19.002118),
    totalDistanceKm: fatbikeDist,
    gates: [
      {
        id: 'fb-mid',
        label: 'Prestvannet / Charlottenlund Ridge',
        targetElevationMeters: 115,
        targetDistanceKm: fatbikeTrack[19]?.cumDistanceKm ?? 2.94,
        offsetMinutes: 35,
        lat: 69.666986,
        lon: 18.947288,
      },
      {
        id: 'fb-turn',
        label: 'Turning Point · North End',
        targetElevationMeters: 147,
        targetDistanceKm: fatbikeDist,
        offsetMinutes: 90,
        isTurnaround: true,
        lat: 69.705111,
        lon: 19.002118,
      },
    ],
    track: fatbikeTrack,
  },
  {
    id: 'cruise-ski',
    name: 'Cruise Ski Trip (Charter)',
    shortLabel: 'Cruise Ski',
    area: 'Storelva Ski Stadium · Finnmarken / Midnatsol / Trollfjord',
    category: 'ski',
    checklistId: 'hg_ski',
    defaultDurationMinutes: 180,
    driveMinutesEachWay: 20,
    backAtParkingBeforeEndMinutes: 25,
    meetingPoint: 'Check tour cell / note (Kai 8, Kai 21, Prostneset)',
    returnNote:
      'Charter ski trip at Storelva Ski Stadium (Kvaløya). 20 min drive each way across Sandnessundbrua; wrap up ~25 min before tour end. Check cell/note for Kai 8, Kai 21, or Prostneset meeting point. Bring skis & shoes.',
    usesBridgeWarning: true,
    hasActiveTracking: false,
    trackingMode: 'none',
    trailhead: STORELVA_WEATHER_POINT,
    weatherPoint: STORELVA_WEATHER_POINT,
    summit: null,
    ascentBearingDeg: 350,
    totalDistanceKm: 4.0,
    gates: [],
    track: [],
  },
  {
    id: 'lyngen-fjord',
    name: 'Arctic Fjord Adventure · Lyngen (7h)',
    shortLabel: 'Lyngen Fjord',
    area: 'Lyngen Alps · 176 km Loop',
    category: 'fjord_tour',
    checklistId: 'lyngen_fjord',
    defaultDurationMinutes: 420,
    driveMinutesEachWay: 0,
    meetingPoint: 'Tromsø Outdoor Shop (Meet 08:15 · Depart 08:30 sharp)',
    returnNote:
      '176 km fjord & mountain loop. Critical deadline: catch the 10:05 Breivikeidet → Svensby ferry (arrive 09:30). Call Vollan Gjestestue (77 72 23 00) in the morning for 13:30 lunch.',
    usesBridgeWarning: false,
    hasActiveTracking: false,
    trackingMode: 'none',
    trailhead: { latitude: 69.649728, longitude: 18.957733, elevationMeters: 5 },
    weatherPoint: { latitude: 69.576258, longitude: 20.219070, elevationMeters: 5 },
    summit: null,
    ascentBearingDeg: 105,
    totalDistanceKm: 176,
    gates: [
      {
        id: 'lyngen-ferry',
        label: 'Breivikeidet Ferry (10:05)',
        targetElevationMeters: 3,
        offsetMinutes: 60,
        lat: 69.669898,
        lon: 19.649348,
      },
      {
        id: 'lyngen-lyngseidet',
        label: 'Lyngseidet Harbour (leave 11:45)',
        targetElevationMeters: 5,
        offsetMinutes: 155,
        lat: 69.576258,
        lon: 20.219070,
      },
      {
        id: 'lyngen-furustua',
        label: 'Furustua SA · Furuflaten',
        targetElevationMeters: 10,
        offsetMinutes: 235,
        lat: 69.439715,
        lon: 20.155466,
      },
      {
        id: 'lyngen-vollan',
        label: 'Vollan Gjestestue Lunch (13:30)',
        targetElevationMeters: 8,
        offsetMinutes: 300,
        isTurnaround: true,
        lat: 69.218206,
        lon: 19.559659,
      },
    ],
    track: buildMeasuredTrack(
      [
        [69.649728, 18.957733, 5],
        [69.669898, 19.649348, 3],
        [69.663478, 19.810423, 3],
        [69.629524, 19.830250, 15],
        [69.603214, 19.948758, 12],
        [69.576258, 20.219070, 5],
        [69.479952, 20.176711, 20],
        [69.439715, 20.155466, 10],
        [69.381073, 20.086788, 15],
        [69.218206, 19.559659, 8],
        [69.649728, 18.957733, 5],
      ],
      176
    ),
  },
  {
    id: 'sandnessundbrua',
    name: 'Sandnessundbrua · Kvaløya Bridge',
    shortLabel: 'Kvaløya Bridge',
    area: 'Fv862 Bridge Deck (41m)',
    category: 'bridge',
    checklistId: 'standard',
    defaultDurationMinutes: 180,
    driveMinutesEachWay: 15,
    returnNote:
      'Watch gusts ≥20 m/s on Sandnessundbrua for Caravelle and Minibus crossings to Kvaløya.',
    usesBridgeWarning: true,
    hasActiveTracking: false,
    trackingMode: 'none',
    trailhead: SANDNESSUNDBRUA_POINT,
    weatherPoint: SANDNESSUNDBRUA_POINT,
    summit: null,
    ascentBearingDeg: 295,
    totalDistanceKm: 1.2,
    gates: [],
    track: [],
  },
];

export function getRouteById(id: string): ActivityRoute {
  return ROUTE_CATALOG.find((r) => r.id === id) ?? ROUTE_CATALOG[0]!;
}

export function matchRouteForText(
  category: TourCategory,
  combinedText: string,
  defaultMountainId: string
): ActivityRoute {
  const lower = combinedText.toLowerCase();

  if (category === 'bridge') return getRouteById('sandnessundbrua');
  if (category === 'fjord_tour' || lower.includes('lyngen')) return getRouteById('lyngen-fjord');
  if (category === 'coffee_snowshoe') return getRouteById('coffee-malangen');
  if (category === 'fatbike') return getRouteById('fatbike-tromsoya');

  const isShip =
    lower.includes('14:15') ||
    lower.includes('14.15') ||
    lower.includes('hg') ||
    lower.includes('hurtigruten') ||
    lower.includes('havila');

  const isCruiseCharter =
    lower.includes('finnmarken') ||
    lower.includes('midnatsol') ||
    lower.includes('trollfjord') ||
    lower.includes('kai 8') ||
    lower.includes('kai 21');

  if (category === 'ski') {
    if (isCruiseCharter) return getRouteById('cruise-ski');
    if (isShip) return getRouteById('hg-ski');
    return getRouteById('ski-charlottenlund');
  }

  if (category === 'easy_snowshoe') {
    if (isShip) return getRouteById('hg-snowshoe');
    return getRouteById('snowshoe-charlottenlund');
  }

  if (lower.includes('rundfjell')) return getRouteById('rundfjellet');
  if (lower.includes('tverrfjell')) return getRouteById('tverrfjellet');

  return defaultMountainId === 'rundfjellet'
    ? getRouteById('rundfjellet')
    : getRouteById('tverrfjellet');
}