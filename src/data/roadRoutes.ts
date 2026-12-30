import type { GuideAssignment } from '../services/googleSheetsService';
import type { TourCategory } from './routes';

export type RoadCorridorId = 'storelva' | 'kvaloya' | 'malangen' | 'lyngen';

export interface RoadCorridor {
  id: RoadCorridorId;
  title: string;
  shortLabel: string;
  fromToLabel: string;
  roadsLabel: string;
  distanceLabel: string;
  parking: { lat: number; lon: number };
  allowedRoads: readonly string[];
  tourCategories: readonly TourCategory[];
  defaultWeatherSpotId: string;
  vegvesenMapUrl: string;
  hasFerryCrossing?: boolean;
  /** Simplified [lon, lat] driving polyline from Fredrik Langes gate 14 */
  polyline: readonly (readonly [number, number])[];
}

export const SHOP_ORIGIN = {
  label: 'Fredrik Langes gate 14',
  lat: 69.649728,
  lon: 18.957733,
} as const;

export const TVERRFJELLET_PARKING_GPS = {
  lat: 69.6450861,
  lon: 18.4717941,
} as const;

export const RUNDFJELLET_PARKING_GPS = {
  lat: 69.6461273,
  lon: 18.7318075,
} as const;

export const COFFEE_TRIP_PARKING_GPS = {
  lat: 69.5261236,
  lon: 18.863105,
} as const;

export const STORELVA_PARKING_GPS = {
  lat: 69.68567,
  lon: 18.78838,
} as const;

export const ALL_ROAD_CORRIDOR_IDS: readonly RoadCorridorId[] = [
  'storelva',
  'kvaloya',
  'malangen',
  'lyngen',
];

export const ROAD_CORRIDORS: readonly RoadCorridor[] = [
  {
    id: 'storelva',
    title: 'Storelva · Sandnessundbrua',
    shortLabel: 'Storelva (Fv862)',
    fromToLabel: 'Fredrik Langes gate 14 → Sandnessundbrua → Storelva Ski Stadium',
    roadsLabel: 'Fv862',
    distanceLabel: '11.8 km · ~20 min',
    parking: STORELVA_PARKING_GPS,
    allowedRoads: ['F862', 'E8'],
    tourCategories: ['ski', 'easy_snowshoe'],
    defaultWeatherSpotId: 'storelva',
    vegvesenMapUrl: 'https://www.vegvesen.no/trafikk/kart#lat=69.683&lng=18.87&zoom=11',
    polyline: [
      [18.95623, 69.64993], [18.95388, 69.6478], [18.95113, 69.64828], [18.95102, 69.65132],
      [18.93895, 69.65009], [18.93834, 69.65413], [18.93119, 69.65658], [18.92775, 69.66186],
      [18.91451, 69.66761], [18.92134, 69.66991], [18.91778, 69.67211], [18.90837, 69.67266],
      [18.90081, 69.67939], [18.90834, 69.6857], [18.9079, 69.68855], [18.9025, 69.6910],
      [18.89474, 69.69389], [18.88371, 69.69585], [18.84572, 69.68541], [18.79506, 69.68329],
      [18.78838, 69.68567],
    ],
  },
  {
    id: 'kvaloya',
    title: 'Tverrfjellet · Kvaløya',
    shortLabel: 'Tverrfjellet (Fv862)',
    fromToLabel: 'Fredrik Langes gate 14 → Prestvannet → Kattfjordeidet',
    roadsLabel: 'Fv862',
    distanceLabel: '27.3 km · ~36 min',
    parking: TVERRFJELLET_PARKING_GPS,
    allowedRoads: ['F862', 'E8'],
    tourCategories: ['hill_hike'],
    defaultWeatherSpotId: 'tverrfjellet',
    vegvesenMapUrl: 'https://www.vegvesen.no/trafikk/kart#lat=69.669&lng=18.71&zoom=10',
    polyline: [
      [18.95623, 69.64993], [18.95388, 69.6478], [18.95113, 69.64828], [18.95102, 69.65132],
      [18.93895, 69.65009], [18.93834, 69.65413], [18.93119, 69.65658], [18.92775, 69.66186],
      [18.91451, 69.66761], [18.92134, 69.66991], [18.91778, 69.67211], [18.90837, 69.67266],
      [18.90081, 69.67939], [18.90834, 69.6857], [18.9079, 69.68855], [18.89474, 69.69389],
      [18.88371, 69.69585], [18.84572, 69.68541], [18.79506, 69.68329], [18.78332, 69.68125],
      [18.76703, 69.67518], [18.76009, 69.6742], [18.74794, 69.67715], [18.7461, 69.68055],
      [18.7391, 69.68215], [18.71666, 69.68215], [18.70508, 69.68445], [18.67651, 69.68588],
      [18.66211, 69.68456], [18.65342, 69.68548], [18.62821, 69.6723], [18.57143, 69.66295],
      [18.54136, 69.6523], [18.48571, 69.64945], [18.47144, 69.64504],
    ],
  },
  {
    id: 'malangen',
    title: 'Coffee Trip · Malangen',
    shortLabel: 'Coffee Trip (Fv858)',
    fromToLabel: 'Fredrik Langes gate 14 → Prestvannet → Malangen (Ryatunnelen)',
    roadsLabel: 'Fv862 · Fv858',
    distanceLabel: '37.7 km · ~50 min',
    parking: COFFEE_TRIP_PARKING_GPS,
    allowedRoads: ['F862', 'E8', 'F858'],
    tourCategories: ['coffee_snowshoe'],
    defaultWeatherSpotId: 'coffee-hike',
    vegvesenMapUrl: 'https://www.vegvesen.no/trafikk/kart#lat=69.595&lng=18.84&zoom=10',
    polyline: [
      [18.95623, 69.64993], [18.95388, 69.6478], [18.95102, 69.65132], [18.93895, 69.65009],
      [18.93834, 69.65413], [18.93119, 69.65658], [18.92775, 69.66186], [18.91451, 69.66761],
      [18.92134, 69.66991], [18.91778, 69.67211], [18.90837, 69.67266], [18.90081, 69.67939],
      [18.90834, 69.6857], [18.9079, 69.68855], [18.88703, 69.69549], [18.8801, 69.69522],
      [18.84502, 69.68531], [18.79506, 69.68329], [18.76051, 69.67423], [18.74858, 69.6771],
      [18.74605, 69.67656], [18.74484, 69.67194], [18.75506, 69.66378], [18.74632, 69.65951],
      [18.7427, 69.65241], [18.72871, 69.64359], [18.72007, 69.63344], [18.72481, 69.62966],
      [18.73142, 69.6285], [18.74321, 69.62972], [18.76964, 69.62688], [18.79349, 69.62817],
      [18.80504, 69.62522], [18.80686, 69.60929], [18.81189, 69.60403], [18.80412, 69.60002],
      [18.80067, 69.5918], [18.77931, 69.57275], [18.81671, 69.56074], [18.8176, 69.55861],
      [18.81309, 69.55733], [18.81624, 69.56096], [18.82771, 69.56248], [18.85063, 69.55503],
      [18.85864, 69.53686], [18.85744, 69.53127], [18.86284, 69.52609],
    ],
  },
  {
    id: 'lyngen',
    title: 'Lyngen Fjord Tour',
    shortLabel: 'Lyngen Loop',
    fromToLabel: 'Tromsø → Breivikeidet → Lyngseidet → Nordkjosbotn → Tromsø',
    roadsLabel: 'E8 · Fv91 · Fv868 · E6',
    distanceLabel: '176 km + ferry · Loop',
    parking: { lat: 69.576258, lon: 20.21907 },
    allowedRoads: ['F862', 'E8', 'F91', 'F868', 'E6'],
    tourCategories: ['fjord_tour'],
    defaultWeatherSpotId: 'lyngseidet',
    vegvesenMapUrl: 'https://www.vegvesen.no/trafikk/kart#lat=69.50&lng=19.65&zoom=8',
    hasFerryCrossing: true,
    polyline: [
      [18.95623, 69.64993], [18.95259, 69.648], [18.96386, 69.65442], [18.98614, 69.64764],
      [18.94515, 69.62394], [18.9348, 69.59935], [18.93942, 69.5871], [18.95791, 69.57326],
      [18.96216, 69.55801], [18.97393, 69.54613], [18.98324, 69.54391], [19.00894, 69.54633],
      [19.06973, 69.55781], [19.12752, 69.56361], [19.14329, 69.56304], [19.17156, 69.57231],
      [19.1844, 69.57031], [19.18156, 69.56208], [19.18688, 69.56142], [19.1987, 69.56755],
      [19.24803, 69.57907], [19.34258, 69.60707], [19.38647, 69.61333], [19.40765, 69.6198],
      [19.41097, 69.62168], [19.40444, 69.62787], [19.41565, 69.63216], [19.47327, 69.64331],
      [19.52206, 69.64467], [19.53325, 69.65012], [19.55573, 69.65255], [19.58019, 69.65908],
      [19.63467, 69.66526], [19.65009, 69.66996], [19.81093, 69.66349], [19.81963, 69.65842],
      [19.81779, 69.64285], [19.83713, 69.62372], [19.85591, 69.61897], [19.86874, 69.61889],
      [19.86942, 69.61585], [19.88571, 69.61176], [19.94512, 69.60486], [19.97803, 69.59338],
      [20.04865, 69.58656], [20.11367, 69.58889], [20.14198, 69.5856], [20.19844, 69.57414],
      [20.21891, 69.57629], [20.22416, 69.56878], [20.21821, 69.55855], [20.2208, 69.51877],
      [20.19507, 69.49435], [20.19807, 69.4921], [20.17012, 69.47788], [20.15803, 69.45629],
      [20.16038, 69.45131], [20.15176, 69.4452], [20.15477, 69.41269], [20.1442, 69.40185],
      [20.10502, 69.38565], [20.04513, 69.37376], [19.98018, 69.35048], [19.96002, 69.33746],
      [19.97531, 69.33724], [19.97626, 69.33513], [19.91978, 69.29601], [19.87985, 69.25876],
      [19.88384, 69.25542], [19.85507, 69.24807], [19.84183, 69.23845], [19.76936, 69.20112],
      [19.75945, 69.1977], [19.72467, 69.19417], [19.72709, 69.19194], [19.72101, 69.18917],
      [19.687, 69.1856], [19.66602, 69.18835], [19.65187, 69.19147], [19.62286, 69.20763],
      [19.58081, 69.21314], [19.5616, 69.21681], [19.55772, 69.21951], [19.51023, 69.22309],
      [19.44235, 69.24839], [19.42743, 69.26088], [19.42936, 69.26841], [19.41436, 69.29278],
      [19.43181, 69.31888], [19.41392, 69.32729], [19.39655, 69.34289], [19.35823, 69.36512],
      [19.36345, 69.37434], [19.3547, 69.37523], [19.32142, 69.37139], [19.29819, 69.37397],
      [19.28642, 69.37745], [19.27743, 69.40019], [19.28161, 69.4159], [19.27788, 69.42362],
      [19.23776, 69.44272], [19.2361, 69.45794], [19.25257, 69.47999], [19.24829, 69.5207],
      [19.19462, 69.54992], [19.18263, 69.55903], [19.18512, 69.56965], [19.17688, 69.57231],
      [19.16407, 69.57104], [19.14293, 69.56299], [19.12752, 69.56361], [19.06973, 69.55781],
      [18.98994, 69.54408], [18.97514, 69.54547], [18.96171, 69.55856], [18.95753, 69.57377],
      [18.93967, 69.58689], [18.9348, 69.59935], [18.94515, 69.62394], [18.98614, 69.64764],
      [18.96367, 69.65444], [18.95623, 69.64993],
    ],
  },
];

export function getRoadCorridorById(id: RoadCorridorId): RoadCorridor {
  return ROAD_CORRIDORS.find((c) => c.id === id) ?? ROAD_CORRIDORS[0]!;
}

export function corridorIdForRouteId(routeId: string): RoadCorridorId | null {
  switch (routeId) {
    case 'snowshoe-charlottenlund':
    case 'hg-snowshoe':
    case 'ski-charlottenlund':
    case 'hg-ski':
    case 'cruise-ski':
      return 'storelva';
    case 'tverrfjellet':
    case 'rundfjellet':
      return 'kvaloya';
    case 'coffee-malangen':
      return 'malangen';
    case 'lyngen-fjord':
      return 'lyngen';
    default:
      return null;
  }
}

export function corridorIdForWeatherSpotId(spotId: string): RoadCorridorId | null {
  switch (spotId) {
    case 'storelva':
    case 'kvaloya-bridge':
      return 'storelva';
    case 'tverrfjellet':
    case 'rundfjellet':
      return 'kvaloya';
    case 'coffee-hike':
    case 'coffee-malangen':
      return 'malangen';
    case 'lyngseidet':
    case 'lyngen-fjord':
    case 'breivikeidet-ferry':
      return 'lyngen';
    default:
      return null;
  }
}

export function corridorIdForTourCategory(category: TourCategory): RoadCorridorId | null {
  switch (category) {
    case 'ski':
    case 'easy_snowshoe':
      return 'storelva';
    case 'hill_hike':
      return 'kvaloya';
    case 'coffee_snowshoe':
      return 'malangen';
    case 'fjord_tour':
      return 'lyngen';
    default:
      return null;
  }
}

export function corridorIdsForAssignments(
  assignments: readonly GuideAssignment[]
): RoadCorridorId[] {
  const found = new Set<RoadCorridorId>();
  for (const a of assignments) {
    const byCat = corridorIdForTourCategory(a.tourCategory);
    if (byCat) {
      found.add(byCat);
      continue;
    }
    const lower = a.tourName.toLowerCase();
    if (lower.includes('lyngen') || lower.includes('fjord')) {
      found.add('lyngen');
    } else if (lower.includes('coffee') || lower.includes('malangen')) {
      found.add('malangen');
    } else if (lower.includes('hill') || lower.includes('tverrfjell') || lower.includes('rundfjell')) {
      found.add('kvaloya');
    } else if (lower.includes('storelva') || lower.includes('ski') || lower.includes('snowshoe')) {
      found.add('storelva');
    }
  }
  return ALL_ROAD_CORRIDOR_IDS.filter((id) => found.has(id));
}
