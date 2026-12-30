export type RoadAlertLevel = 'critical' | 'warning' | 'roadwork';

export type RoadAlertCategory = 'closure' | 'open_incident' | 'hazard' | 'roadwork';

export interface VegvesenGeometryLike {
  type?: string;
  coordinates?: unknown;
}

export interface VegvesenSituationInput {
  situationTypes: Iterable<string>;
  secondaryTypes: Iterable<string>;
  roadNumber: string;
  locationDescription: string;
  description: string;
  severityRank: number;
  isActiveNow: boolean;
  startTimeIso: string;
  endTimeIso: string;
  impactNumberOfLanes?: number | null;
}

export interface ClassifiedVegvesenAlert {
  level: RoadAlertLevel;
  category: RoadAlertCategory;
  badge: string;
  isRoadOpen: boolean;
}

/**
 * Extracts fallback Point geometry from DATEX 3.1 display coordinates
 * when a SituationSimple feature lacks a line/point geometry object.
 */
export function buildFallbackPointGeometry(
  displayLat: unknown,
  displayLon: unknown
): VegvesenGeometryLike | null {
  const lat = Number(displayLat);
  const lon = Number(displayLon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  if (lat === 0 && lon === 0) return null;
  return {
    type: 'Point',
    coordinates: [lon, lat],
  };
}

/**
 * Classifies a merged Statens vegvesen DATEX 3.1 SituationSimple record into
 * a severity level, alert category (closure vs open_incident vs hazard vs roadwork),
 * human-readable badge, and explicit open-road flag.
 */
export function classifyVegvesenSituation(
  input: VegvesenSituationInput
): ClassifiedVegvesenAlert {
  const typeSet = new Set(Array.from(input.situationTypes, (t) => t.trim()));
  const typesLower = Array.from(typeSet).join(' ').toLowerCase();
  const secsLower = Array.from(input.secondaryTypes, (t) => t.trim())
    .join(' ')
    .toLowerCase();
  const textLower = `${input.locationDescription} ${input.description}`.toLowerCase();
  const combined = `${typesLower} ${secsLower} ${textLower}`;
  const isActiveNow = input.isActiveNow;

  const startMs = input.startTimeIso ? Date.parse(input.startTimeIso) : Number.NaN;
  const endMs = input.endTimeIso ? Date.parse(input.endTimeIso) : Number.NaN;
  const durationDays =
    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
      ? (endMs - startMs) / 86400000
      : 0;

  const hasLaneImpact =
    typeof input.impactNumberOfLanes === 'number' &&
    Number.isFinite(input.impactNumberOfLanes) &&
    input.impactNumberOfLanes > 0;

  const isMaintenanceOnly =
    typeSet.has('MaintenanceWorks') &&
    !typeSet.has('WeatherRelatedRoadConditions') &&
    !typeSet.has('EnvironmentalObstruction') &&
    !typeSet.has('Accident') &&
    !typeSet.has('VehicleObstruction') &&
    !typeSet.has('AbnormalTraffic') &&
    !typeSet.has('TransitInformation');

  const isFerry =
    typeSet.has('TransitInformation') ||
    secsLower.includes('ferry') ||
    /\b(ferje|ferge)\b/.test(textLower);

  const isConvoy = /\b(kolonne|kolonnekjøring|convoy)\b/.test(combined);

  const isAvalancheOrSlide =
    typeSet.has('EnvironmentalObstruction') ||
    /\b(skred|snøskred|jordskred|steinskred|steinsprang|ras|landslips|rockfalls|avalanches|utglidning)\b/.test(
      combined
    );

  const isRoadClosed =
    secsLower.includes('roadclosed') ||
    secsLower.includes('closedpermanentlyforthewinter') ||
    /\b(vegen er stengt|veg stengt|stengt på grunn av|midlertidig stengt)\b/.test(textLower);

  const isHeavyVehicleOnlyClosure = /\b(totalvekt større enn|over 3,5 tonn)\b/.test(textLower);

  const isAccident =
    typeSet.has('Accident') ||
    secsLower.includes('accident') ||
    /\b(ulykke|trafikkuhell|kollisjon|påkjørsel|utforkjøring|accident|crash|collision)\b/.test(
      combined
    );

  const isBrokenDownVehicle =
    typeSet.has('VehicleObstruction') ||
    secsLower.includes('brokendownvehicle') ||
    secsLower.includes('vehiclestuck') ||
    secsLower.includes('vehicleobstruction') ||
    secsLower.includes('abandonedvehicle') ||
    /\b(kjøretøy stanset|stanset kjøretøy|bil stanset|trailer stanset|havari|motorstopp|berging|broken[- ]down|stalled vehicle|vehicle obstruction|abandoned vehicle)\b/.test(
      combined
    );

  const isLaneRestriction =
    secsLower.includes('singlealternatelinetraffic') ||
    secsLower.includes('laneclosed') ||
    secsLower.includes('carriagewaypartiallyobstructed') ||
    secsLower.includes('obstructionontheroad') ||
    (typeSet.has('GeneralObstruction') && !isMaintenanceOnly) ||
    /\b(ett kjørefelt|et kjørefelt|stengt kjørefelt|manuell dirigering|dirigering|delvis stengt|redusert fremkommelighet|innsnevret|lane closed|single[- ]lane|alternating traffic)\b/.test(
      combined
    ) ||
    (hasLaneImpact && !isMaintenanceOnly && !isRoadClosed);

  const isTrafficDelay =
    typeSet.has('AbnormalTraffic') ||
    secsLower.includes('queuingtraffic') ||
    secsLower.includes('slowtraffic') ||
    secsLower.includes('stationarytraffic') ||
    /\b(kø|forsinkelse|forsinkelser|ventetid|ekstra reisetid|saktegående|stillestående|queue|queuing|slow traffic|stationary traffic|extra travel time|expected delay|delay)\b/.test(
      combined
    );

  const isWeatherHazard =
    typeSet.has('WeatherRelatedRoadConditions') ||
    /\b(uvær|snøfokk|sterk vind|glatt|isete|slippery|redusert sikt)\b/.test(combined);

  const isShortClosureOrManual =
    secsLower.includes('intermittentshorttermclosures') ||
    secsLower.includes('blastingwork') ||
    /\b(stengt sporadisk|stengt i periode|sprengning)\b/.test(textLower);

  if (isFerry) {
    const isCancelled = /\b(innstilt|kanseller|stengt)\b/.test(textLower);
    if (isCancelled) {
      return {
        level: isActiveNow ? 'critical' : 'warning',
        category: 'closure',
        badge: isActiveNow ? 'FERRY CANCELLED' : 'FERRY SCHEDULED',
        isRoadOpen: !isActiveNow,
      };
    }
    return {
      level: 'warning',
      category: 'hazard',
      badge: 'FERRY NOTICE',
      isRoadOpen: true,
    };
  }

  if (isAvalancheOrSlide) {
    const closed = isRoadClosed && !isHeavyVehicleOnlyClosure;
    return {
      level: closed || input.severityRank >= 3 ? 'critical' : 'warning',
      category: closed ? 'closure' : 'hazard',
      badge: closed ? 'CLOSED · SLIDE' : 'SLIDE / ROCKFALL',
      isRoadOpen: !closed,
    };
  }

  if (isConvoy) {
    return {
      level: isActiveNow ? 'critical' : 'warning',
      category: 'closure',
      badge: 'CONVOY DRIVING',
      isRoadOpen: false,
    };
  }

  if (isAccident && isActiveNow) {
    const closed = isRoadClosed && !isHeavyVehicleOnlyClosure;
    return {
      level: closed || input.severityRank >= 3 ? 'critical' : 'warning',
      category: closed ? 'closure' : 'open_incident',
      badge: closed ? 'CLOSED · ACCIDENT' : 'ACCIDENT',
      isRoadOpen: !closed,
    };
  }

  if (isRoadClosed && !isHeavyVehicleOnlyClosure) {
    if (!isActiveNow) {
      return {
        level: 'roadwork',
        category: 'roadwork',
        badge: 'SCHEDULED CLOSURE',
        isRoadOpen: true,
      };
    }
    if (isMaintenanceOnly && durationDays > 30) {
      return {
        level: 'roadwork',
        category: 'roadwork',
        badge: 'PLANNED DETOUR',
        isRoadOpen: true,
      };
    }
    return {
      level: 'critical',
      category: 'closure',
      badge: isWeatherHazard ? 'CLOSED · WEATHER' : 'ROAD CLOSED',
      isRoadOpen: false,
    };
  }

  if (isBrokenDownVehicle && isActiveNow) {
    return {
      level: 'warning',
      category: 'open_incident',
      badge: 'BROKEN-DOWN VEHICLE',
      isRoadOpen: true,
    };
  }

  if (isLaneRestriction && isActiveNow) {
    return {
      level: 'warning',
      category: 'open_incident',
      badge: 'LANE CLOSED',
      isRoadOpen: true,
    };
  }

  if (isTrafficDelay && isActiveNow) {
    return {
      level: 'warning',
      category: 'open_incident',
      badge: 'TRAFFIC DELAY',
      isRoadOpen: true,
    };
  }

  if (isWeatherHazard && isActiveNow) {
    return {
      level: 'warning',
      category: 'hazard',
      badge: 'WEATHER / ROAD',
      isRoadOpen: true,
    };
  }

  if (isShortClosureOrManual && isActiveNow) {
    return {
      level: 'warning',
      category: 'hazard',
      badge: 'SHORT CLOSURES',
      isRoadOpen: true,
    };
  }

  if (!isActiveNow) {
    return {
      level: 'roadwork',
      category: 'roadwork',
      badge: 'SCHEDULED WORK',
      isRoadOpen: true,
    };
  }

  return {
    level: 'roadwork',
    category: 'roadwork',
    badge: 'ROADWORKS',
    isRoadOpen: true,
  };
}

/**
 * Checks whether an Oslo local hour + minute falls inside the active
 * Vegvesen notification window: 08:00 through 18:30 inclusive.
 */
export function isWithinVegvesenNotificationWindow(
  osloHour: number,
  osloMinute: number
): boolean {
  const totalMinutes = osloHour * 60 + osloMinute;
  return totalMinutes >= 8 * 60 && totalMinutes <= 18 * 60 + 30;
}
