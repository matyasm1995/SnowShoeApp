export interface MorningBriefingData {
  dateIso: string;
  initials: string;
  source: 'ai' | 'rules' | 'local';
  title: string;
  message: string;
  highlights: string[];
  generatedAt: string;
}

export interface LocalBriefingTourInput {
  tourName: string;
  startTimeLabel: string | null;
  guestCount: number;
  vehicle: string | null;
  assignedGuides: string[];
  coGuides?: string[];
  cellNote: string | null;
  comments: string[];
  isDriverOnly?: boolean;
  usesBridge?: boolean;
}

export interface LocalBriefingInput {
  dateIso: string;
  initials: string;
  tours: LocalBriefingTourInput[];
  isBaseDuty?: boolean;
  guideNotesColL?: string | null;
  minTempC?: number | null;
  maxTempC?: number | null;
  maxWindMs?: number | null;
  maxGustMs?: number | null;
  totalPrecipMm?: number | null;
  bridgePeakGustMs?: number | null;
  avalancheDangerLevel?: number | null;
}

function compactNoteSnippet(text: string, maxLen = 110): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trim()}…`;
}

export function composeLocalMorningBriefing(
  input: LocalBriefingInput
): MorningBriefingData {
  const highlights: string[] = [];
  const sentences: string[] = [];

  if (input.tours.length > 0) {
    const first = input.tours[0]!;
    const myInitLower = input.initials.trim().toLowerCase();
    const resolveCoGuides = (t: LocalBriefingTourInput): string[] => {
      if (t.coGuides && t.coGuides.length > 0) return t.coGuides;
      return t.assignedGuides.filter((g) => g.toLowerCase() !== myInitLower);
    };
    const firstCoGuides = !first.isDriverOnly ? resolveCoGuides(first) : [];
    const timePart = first.startTimeLabel ? ` at ${first.startTimeLabel}` : '';
    const coGuidePart = firstCoGuides.length > 0 ? ` with ${firstCoGuides.join(' & ')}` : '';
    const paxPart = first.guestCount > 0 ? ` (${first.guestCount} guests)` : '';
    const vehPart = first.vehicle ? ` [${first.vehicle}]` : '';
    const roleVerb = first.isDriverOnly ? 'driving for' : 'guiding';

    if (input.tours.length === 1) {
      sentences.push(`You're ${roleVerb} ${first.tourName}${timePart}${coGuidePart}${paxPart}${vehPart}.`);
    } else {
      const others = input.tours
        .slice(1)
        .map((t) => {
          const cg = !t.isDriverOnly ? resolveCoGuides(t) : [];
          return `${t.tourName}${t.startTimeLabel ? ` ${t.startTimeLabel}` : ''}${cg.length > 0 ? ` with ${cg.join(' & ')}` : ''}`;
        })
        .join(', ');
      sentences.push(
        `You have ${input.tours.length} trips today: ${first.tourName}${timePart}${coGuidePart}${paxPart}${vehPart}, plus ${others}.`
      );
    }

    if (firstCoGuides.length > 0) {
      highlights.push(`With ${firstCoGuides.join(' + ')}`);
    } else if (first.assignedGuides.length > 1) {
      highlights.push(`Double Guide (${first.assignedGuides.join(' + ')})`);
    }
  } else if (input.isBaseDuty) {
    sentences.push('You are on duty at base / Rental Center today (no tour assigned yet).');
  } else {
    sentences.push('No guided tour assigned on today’s schedule.');
  }

  // Weather & practical gear guidance
  const minT = input.minTempC ?? null;
  const maxT = input.maxTempC ?? null;
  const wind = input.maxWindMs ?? null;
  const gust = input.maxGustMs ?? null;
  const precip = input.totalPrecipMm ?? 0;

  if (minT !== null) {
    const tempStr =
      maxT !== null && Math.round(maxT) !== Math.round(minT)
        ? `${Math.round(minT)}° to ${Math.round(maxT)}°C`
        : `around ${Math.round(minT)}°C`;

    const effectiveWind = Math.max(wind ?? 0, (gust ?? 0) * 0.75);
    const windDesc =
      effectiveWind >= 11
        ? `strong wind (${Math.round(wind ?? effectiveWind)} m/s, gusts ${Math.round(gust ?? effectiveWind)} m/s)`
        : effectiveWind >= 7
          ? `windy (${Math.round(wind ?? effectiveWind)} m/s)`
          : 'light wind';

    const hasOutdoorGuidedTour = input.tours.some((t) => !t.isDriverOnly);
    const gearTips: string[] = [];
    if (hasOutdoorGuidedTour) {
      if (minT <= -8 || (minT <= -3 && effectiveWind >= 8)) {
        gearTips.push('goggles and extra warm gloves');
        highlights.push('Goggles & Extra Gloves');
      } else if (minT <= -2 && effectiveWind >= 6) {
        gearTips.push('windproof layer and spare gloves');
        highlights.push('Windproof + Spare Gloves');
      }

      if (precip >= 1.5 && (maxT ?? minT) >= 0) {
        gearTips.push('waterproof shell (wet snow/rain)');
        highlights.push('Waterproof Shell');
      } else if (precip >= 2 && (maxT ?? minT) < 0) {
        gearTips.push('goggles for snowfall');
        if (!highlights.includes('Goggles & Extra Gloves')) {
          highlights.push('Snowfall · Goggles');
        }
      }
    }

    const gearClause = gearTips.length > 0 ? ` — pack ${gearTips.join(' and ')}` : '';
    sentences.push(`Expect ${tempStr} with ${windDesc}${gearClause}.`);
  }

  // Kvaløya bridge gusts
  const crossesBridge = input.tours.some((t) => t.usesBridge);
  if (
    crossesBridge &&
    input.bridgePeakGustMs !== null &&
    input.bridgePeakGustMs !== undefined &&
    input.bridgePeakGustMs >= 18
  ) {
    const g = Math.round(input.bridgePeakGustMs);
    sentences.push(`Watch Kvaløya bridge gusts peaking near ${g} m/s.`);
    highlights.push(`Bridge Gusts ${g} m/s`);
  }

  // Avalanche warning
  if (
    input.avalancheDangerLevel !== null &&
    input.avalancheDangerLevel !== undefined &&
    input.avalancheDangerLevel >= 3
  ) {
    highlights.push(`Avalanche Lvl ${input.avalancheDangerLevel}`);
    if (input.tours.some((t) => /hill|hike|snowshoe|ski/i.test(t.tourName))) {
      sentences.push(
        `Varsom avalanche danger is Level ${input.avalancheDangerLevel} — keep to conservative terrain.`
      );
    }
  }

  // Personal trip cell notes / comments
  const noteSnippets: string[] = [];
  for (const t of input.tours) {
    if (t.cellNote) noteSnippets.push(t.cellNote);
    for (const c of t.comments) {
      if (c) noteSnippets.push(c);
    }
  }
  if (noteSnippets.length > 0) {
    highlights.push('Trip Cell Note');
    sentences.push(`Trip note: "${compactNoteSnippet(noteSnippets[0]!)}"`);
  } else if (input.guideNotesColL && input.guideNotesColL.trim().length > 0) {
    highlights.push('Guide Note');
    sentences.push(`Daily note: "${compactNoteSnippet(input.guideNotesColL)}"`);
  }

  const title =
    input.tours.length > 0
      ? `Morning Briefing · ${input.tours[0]!.tourName}`
      : 'Morning Briefing';

  return {
    dateIso: input.dateIso,
    initials: input.initials,
    source: 'local',
    title,
    message: sentences.join(' '),
    highlights: highlights.slice(0, 4),
    generatedAt: new Date().toISOString(),
  };
}
