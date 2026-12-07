import { Platform } from 'react-native';

import type { GeoPoint } from './routes';

export type LyngenStopTag = 'start' | 'ferry' | 'toilets' | 'photo' | 'snack' | 'town' | 'lunch' | 'finish';

export interface LyngenStop {
  id: string;
  order: number;
  title: string;
  subtitle: string;
  targetTime: string;
  /** Target minutes from midnight (Oslo time) for live pacing highlight */
  targetMinutes: number;
  lat: number;
  lon: number;
  tags: readonly LyngenStopTag[];
  logistics: string;
  talkingPoints: readonly string[];
}

export interface LyngenRouteLeg {
  id: string;
  label: string;
  shortLabel: string;
  subtitle: string;
  origin: { lat: number; lon: number };
  destination: { lat: number; lon: number };
  waypoints: readonly { lat: number; lon: number }[];
}

export interface LyngenFaqItem {
  question: string;
  answer: string;
}

export const BREIVIKEIDET_FERRY_POINT: GeoPoint = {
  latitude: 69.669898,
  longitude: 19.649348,
  elevationMeters: 3,
};

export const LYNGSEIDET_POINT: GeoPoint = {
  latitude: 69.576258,
  longitude: 20.219070,
  elevationMeters: 5,
};

export const LYNGEN_FERRY = {
  routeCode: 'Route 191',
  operator: 'Norled AS',
  from: 'Breivikeidet',
  to: 'Svensby',
  targetDeparture: '10:05',
  targetDepartureMinutes: 10 * 60 + 5,
  backupDeparture: '11:45',
  crossingMinutes: 20,
  gustWarningMs: 16,
  timetableUrl: 'https://havspor.no/en/stopp/breivikeidet-ferjekai',
  vegvesenTrafficUrl: 'https://www.vegvesen.no/trafikk',
} as const;

export const VOLLAN_LUNCH = {
  name: 'Vollan Gjestestue',
  address: 'Torgveien 2, 9040 Nordkjosbotn',
  phone: '77722300',
  phoneDisplay: '77 72 23 00',
  callHours: 'Open from 06:30 weekdays · 07:00 weekends',
  paymentNote: 'Invoice billing to Tromsø Outdoor approved — guide does NOT pay.',
  includedNote: 'Included with all meals: bread & butter (plant-based for vegan), coffee & iced water.',
  lat: 69.218206,
  lon: 19.559659,
  meals: [
    { id: 'fish', label: 'Fish Soup', note: 'Standard homemade fish soup' },
    { id: 'chicken', label: 'Chicken & Curry', note: 'Alternative for non-fish eaters' },
    { id: 'vegan', label: 'Vegan Goulash', note: 'Meat-free + plant-based butter' },
  ] as const,
} as const;

export type VollanMealId = (typeof VOLLAN_LUNCH.meals)[number]['id'];

export const LYNGEN_STOPS: readonly LyngenStop[] = [
  {
    id: 'to-start',
    order: 1,
    title: 'Tromsø Outdoor · Depart',
    subtitle: 'Fredrik Langes gate 14 · Meet 08:15, sharp start 08:30',
    targetTime: '08:30',
    targetMinutes: 8 * 60 + 30,
    lat: 69.649728,
    lon: 18.957733,
    tags: ['start'],
    logistics:
      'Confirm child seats if kids are booked, load lefse & hot Solbær, call Vollan Gjestestue (77 72 23 00) with meal counts/allergens, and check Breivikeidet ferry status.',
    talkingPoints: [
      'Ramfjorden (south of Tromsdalen): sheltered fjord arm that regularly freezes in winter — popular local ice-fishing spot.',
      'Breivikeidet valley (Fv91): broad U-shaped glacial valley with ~100 residents (and more huskies and moose than people — stay alert for moose!).',
      'Tromsø Golf Park in the valley: the world’s northernmost 18-hole golf course, where locals tee off at 2:00 AM under the Midnight Sun.',
    ],
  },
  {
    id: 'breivikeidet-ferry',
    order: 2,
    title: 'Breivikeidet Ferry Terminal',
    subtitle: 'Arrive 09:30 for 10:05 ferry (Route 191 → Svensby)',
    targetTime: '09:30',
    targetMinutes: 9 * 60 + 30,
    lat: 69.669898,
    lon: 19.649348,
    tags: ['ferry', 'toilets', 'photo'],
    logistics:
      'Queue early so you do not miss the 10:05 boat (backup is 11:45). Clean open toilets at terminal. 20 min crossing with heated lounge, toilets & small café (waffles/svele, coffee).',
    talkingPoints: [
      'First unobstructed panorama of the Lyngen Alps (Lyngsalpan / Ittuvárit) rising 1,400–1,600 m straight out of Ullsfjorden from sea level.',
      'On board the ferry: encourage guests onto the upper deck (weather permitting) for 360° views north toward Lenangstindan and Blåvatnet.',
      'Sandbukta Nature Reserve near Breivikelva river mouth is an important coastal wetland and bird habitat.',
    ],
  },
  {
    id: 'svensby-dock',
    order: 3,
    title: 'Svensby Ferry Dock',
    subtitle: 'Arrive ~10:25 · Pull over to let ferry traffic pass',
    targetTime: '10:25',
    targetMinutes: 10 * 60 + 25,
    lat: 69.663478,
    lon: 19.810423,
    tags: ['ferry'],
    logistics:
      'Pull safely to the side immediately after rolling off the ferry so commuter traffic passes — then enjoy a relaxed, unhurried photo drive along Kjosen.',
    talkingPoints: [
      'Zapffe Café by the quay honors Peter Wessel Zapffe (1899–1990), Tromsø mountaineer & environmental philosopher with 20+ northern first ascents.',
      'Nearby Gamslett is a preserved 18th-century fisher-farmer (fiskerbonde) homestead settled since at least 1569.',
      'You are entering the Lyngsalpan Landscape Protection Area (961 km², est. 2004): remind guests that drones are strictly prohibited inside the protected area.',
    ],
  },
  {
    id: 'kjosen-stop-1',
    order: 4,
    title: 'Photo Stop 1 · Kjosen Entrance',
    subtitle: '69.629524° N, 19.830250° E · South of Svensby',
    targetTime: '10:35',
    targetMinutes: 10 * 60 + 35,
    lat: 69.629524,
    lon: 19.830250,
    tags: ['photo'],
    logistics: 'First scenic pull-off looking south & east into Kjosen and the central Lyngen massif.',
    talkingPoints: [
      'Ancient seafloor thrust into the sky: the sharp central spine is hard dark gabbro (one of Scandinavia’s largest ophiolites, >400M years old) that resisted glacial erosion while softer schists carved away.',
      'Rusty-reddish patches on the slopes are serpentinized gabbro, supporting rare specialized Arctic mountain flora.',
      'Kjosen slices so deeply into the peninsula that only a ~3 km flat isthmus (eid) remains at Lyngseidet.',
    ],
  },
  {
    id: 'kjosen-stop-2',
    order: 5,
    title: 'Photo Stop 2 · Mid-Kjosen & Store Kjostinden',
    subtitle: '69.603214° N, 19.948758° E · Ideal lefse & Solbær stop',
    targetTime: '10:50',
    targetMinutes: 10 * 60 + 50,
    lat: 69.603214,
    lon: 19.948758,
    tags: ['photo', 'snack'],
    logistics:
      'Visual highlight of the morning! Great spot to serve lefse & hot Solbær if wind/weather allows. Watch for Storurda rockfall/avalanche defenses approaching Lyngseidet.',
    talkingPoints: [
      'Directly across the water towers Store Kjostinden (1,488 m, first climbed 1888 by Oscar Vorweg) and Istinden with hanging glaciers.',
      'Its glacier reaches down to ~550 m, allowing dedicated locals to ski-tour here even in midsummer.',
      'Classic Norwegian turmat: lefse (soft flatbread with butter, sugar & cinnamon) paired with hot blackcurrant Solbær toddy.',
    ],
  },
  {
    id: 'lyngseidet-harbour',
    order: 6,
    title: 'Lyngseidet Harbour & Village',
    subtitle: 'Arrive ~11:05 · Depart sharp at 11:45 → Fv868 South',
    targetTime: '11:05–11:45',
    targetMinutes: 11 * 60 + 5,
    lat: 69.576258,
    lon: 20.219070,
    tags: ['town', 'toilets', 'photo'],
    logistics:
      'Public toilets at the ferry terminal (Best gas station for emergencies only). Supermarket nearby. Depart sharply at 11:45 south on Fv868 toward Furuflaten & Oteren.',
    talkingPoints: [
      'Harbour & Lyngen sign: great group photo with Lyngenfjorden and Kåfjord mountains behind.',
      'Gollis (9 m plastic Santa): built in 1992 by plastics students, famously voted "Norway’s ugliest tourist attraction" by VG in 1997 — locals embraced it as a quirky icon.',
      'Lyngen Church (Strandveien 13): white cruciform timber church rebuilt 1840–1846; used as a Wehrmacht horse stable in WWII; adjacent 1951 Baptism House warmed babies after winter fjord crossings.',
      'Lyngen Horse (coat of arms): Norway’s smallest native horse breed (125–145 cm), saved from near-extinction in the 1930s.',
    ],
  },
  {
    id: 'lyngspollen-stop-3',
    order: 7,
    title: 'Photo Stop 3 · Lyngspollen / Pollfjellet',
    subtitle: '69.479952° N, 20.176711° E · North of Pollfjelltunnelen',
    targetTime: '12:00',
    targetMinutes: 12 * 60 + 0,
    lat: 69.479952,
    lon: 20.176711,
    tags: ['photo'],
    logistics: 'Sweeping views east across Lyngenfjorden and into Lyngspollen just before the 3.2 km Pollfjelltunnelen.',
    talkingPoints: [
      'Arctic engineering: Pollfjellet (Geitlirenna chute) is a notorious avalanche zone — Pollfjelltunnelen (1983, ~3.2 km) + the 2023/24 150 m concrete avalanche shed protect the road.',
      'Automated avalanche radar on the peak detects slides starting up high and drops road barriers within seconds.',
      'Rottenvik hydropower plant (north of Lyngseidet, since 1952) supplies ~90% of Lyngen’s local 22.9 GWh hydro output.',
    ],
  },
  {
    id: 'furustua-stop-4',
    order: 8,
    title: 'Stop 4 · Furustua SA (Furuflaten)',
    subtitle: 'Hovedveien 20 · Toilets & Jan Baalsrud WWII Story',
    targetTime: '12:25',
    targetMinutes: 12 * 60 + 25,
    lat: 69.439715,
    lon: 20.155466,
    tags: ['toilets', 'photo'],
    logistics:
      'Clean toilets at Furustua SA (village of ~250 people, 16 km south of Lyngseidet). Small Jan Baalsrud exhibition (original skis & MK Bratholm rudder) open by request.',
    talkingPoints: [
      'Mouth of Lyngsdalen valley: leads straight up to Jiehkkevárri (1,834 m), the highest peak in Troms (first climbed July 4, 1899 by Geoffrey Hastings & Elias Hogrenning).',
      'Jan Baalsrud ("The 12th Man", March 1943): sole survivor of the MK Bratholm resistance sabotage team — survived an avalanche in Lyngsdalen, hid in a hay barn above Furuflaten, and was rowed across Lyngenfjorden by local fishermen on his escape to Sweden.',
      'Modern Arctic village: Furuflaten’s active industrial park exports plastics, rubber, and metal products — not just a historic fishing hamlet.',
    ],
  },
  {
    id: 'storfjorden-stop-5',
    order: 9,
    title: 'Photo Stop 5 · Rasteby / Storfjorden',
    subtitle: '69.381073° N, 20.086788° E · Views to Skibotn & Otertinden',
    targetTime: '12:55',
    targetMinutes: 12 * 60 + 55,
    lat: 69.381073,
    lon: 20.086788,
    tags: ['photo'],
    logistics: 'Last main photo stop before passing Oteren and heading west on E6/E8 to Nordkjosbotn for 13:30 lunch.',
    talkingPoints: [
      'Skibotn across Storfjorden: historic Skibotn Market ("Meeting of the Three Tribes" — Sámi, Kven & Norwegian traders), and one of Northern Norway’s driest rain-shadow microclimates (famous for Northern Lights).',
      'Signaldalen & Otertinden ("Matterhorn of Northern Norway") visible toward the southern head of the fjord.',
      'Passing Oteren (trilingual Storfjord municipality: Norwegian / Sámi Omasvuotna / Kven Omasvuono): massive German WWII Lyngen Line hub nicknamed "Little Berlin" in 1944–45.',
    ],
  },
  {
    id: 'vollan-lunch',
    order: 10,
    title: 'Lunch · Vollan Gjestestue (Nordkjosbotn)',
    subtitle: '13:30–14:30 · Torgveien 2 · Depart 14:30 sharp → TO (~15:30)',
    targetTime: '13:30–14:30',
    targetMinutes: 13 * 60 + 30,
    lat: 69.218206,
    lon: 19.559659,
    tags: ['lunch', 'toilets'],
    logistics:
      '1-hour hot lunch (invoice to Tromsø Outdoor — guide does not pay). Leave at 14:30 sharp for the ~1h return drive north along E8 / Balsfjorden back to Tromsø Outdoor (~15:30).',
    talkingPoints: [
      'Vollan Gjestestue opened July 4, 1948 by Gudrun "Guri" Lydersen — now 3rd generation serving traditional husmannskost (new spa opening Jan 2027).',
      'Nordkjosbotn sits at the head of Balsfjorden where Norway’s main E6 meets the E8 highway from Finland.',
      'Return drive along E8: point east past Laksvatn toward Piggtinden (1,505 m, Zapffe’s 1923 climb), and note Balsfjord’s dairy & goat farms (traditional brunost).',
    ],
  },
];

export const LYNGEN_ROUTE_LEGS: readonly LyngenRouteLeg[] = [
  {
    id: 'leg-1-ferry',
    label: 'Leg 1 · TO → Breivikeidet Ferry',
    shortLabel: 'Leg 1: To Ferry',
    subtitle: '50 km · ~55 min (arrive 09:30 for 10:05 boat)',
    origin: { lat: 69.649728, lon: 18.957733 },
    destination: { lat: 69.669898, lon: 19.649348 },
    waypoints: [],
  },
  {
    id: 'leg-2-kjosen',
    label: 'Leg 2 · Svensby → Kjosen Stops → Lyngseidet',
    shortLabel: 'Leg 2: Kjosen',
    subtitle: '22 km · Stop 1, Stop 2 & Lyngseidet Harbour',
    origin: { lat: 69.663478, lon: 19.810423 },
    destination: { lat: 69.576258, lon: 20.219070 },
    waypoints: [
      { lat: 69.629524, lon: 19.830250 },
      { lat: 69.603214, lon: 19.948758 },
    ],
  },
  {
    id: 'leg-3-south',
    label: 'Leg 3 · Lyngseidet → Furuflaten → Vollan Lunch',
    shortLabel: 'Leg 3: To Lunch',
    subtitle: '65 km · Stops 3, 4 (Furustua), 5 & Vollan Gjestestue',
    origin: { lat: 69.576258, lon: 20.219070 },
    destination: { lat: 69.218206, lon: 19.559659 },
    waypoints: [
      { lat: 69.479952, lon: 20.176711 },
      { lat: 69.439715, lon: 20.155466 },
      { lat: 69.381073, lon: 20.086788 },
    ],
  },
  {
    id: 'leg-4-return',
    label: 'Leg 4 · Vollan Lunch → Tromsø Outdoor',
    shortLabel: 'Leg 4: Return',
    subtitle: '68 km · ~1 hr via E8 Balsfjorden (14:30–15:30)',
    origin: { lat: 69.218206, lon: 19.559659 },
    destination: { lat: 69.649728, lon: 18.957733 },
    waypoints: [],
  },
];

export const LYNGEN_QUICK_FAQ: readonly LyngenFaqItem[] = [
  {
    question: 'Why are the Lyngen Alps so sharp and jagged?',
    answer:
      'Their core is hard, dark gabbro — ancient oceanic seafloor thrust upward >400M years ago (one of Scandinavia’s largest ophiolites). Glaciers carved away softer surrounding rock, leaving razor-sharp spires and 100–140 glaciers.',
  },
  {
    question: 'Why is glacial water (like Blåvatnet) bright turquoise?',
    answer:
      'Microscopic rock powder ("glacial flour") ground by moving glaciers stays suspended in meltwater, scattering vivid turquoise blue-green light.',
  },
  {
    question: 'Do Ullsfjorden & Lyngenfjorden freeze in winter?',
    answer:
      'No — the warm Norwegian Atlantic Current (Gulf Stream extension) keeps the main fjords ice-free year-round despite being at nearly 70°N. Only shallow sheltered arms (Ramfjorden, inner Kjosen/Balsfjorden) freeze.',
  },
  {
    question: 'Are drones allowed on this tour?',
    answer:
      'NO inside the Lyngsalpan Landscape Protection Area (961 km²). Drones and remote-controlled aircraft are prohibited to protect wildlife and visitors.',
  },
  {
    question: 'Why are skies often clearer on the east side (Lyngseidet / Skibotn)?',
    answer:
      'The 1,500–1,834 m Lyngen wall traps wet Atlantic clouds from the west, creating a dry rain-shadow microclimate along Lyngenfjorden and Storfjorden (famous for Northern Lights Sept–April).',
  },
];

export function buildStopNavigationUrl(lat: number, lon: number, label?: string): string {
  const dest = `${lat.toFixed(6)},${lon.toFixed(6)}`;
  if (Platform.OS === 'ios') {
    const q = label ? `&q=${encodeURIComponent(label)}` : '';
    return `https://maps.apple.com/?daddr=${dest}&dirflg=d${q}`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`;
}

export function buildGoogleMapsLegUrl(leg: LyngenRouteLeg): string {
  const origin = `${leg.origin.lat.toFixed(6)},${leg.origin.lon.toFixed(6)}`;
  const dest = `${leg.destination.lat.toFixed(6)},${leg.destination.lon.toFixed(6)}`;
  const params = [
    'api=1',
    `origin=${encodeURIComponent(origin)}`,
    `destination=${encodeURIComponent(dest)}`,
    'travelmode=driving',
  ];
  if (leg.waypoints.length > 0) {
    const wp = leg.waypoints.map((w) => `${w.lat.toFixed(6)},${w.lon.toFixed(6)}`).join('|');
    params.push(`waypoints=${encodeURIComponent(wp)}`);
  }
  return `https://www.google.com/maps/dir/?${params.join('&')}`;
}
