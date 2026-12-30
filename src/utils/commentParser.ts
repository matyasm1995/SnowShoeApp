export interface ParsedCandidate {
  name: string;
  bootSize: string;
  height: string;
  weight: string;
  medicalNotes: string;
  phone: string;
}

const NON_GUEST_KEYWORDS = [
  'minibus',
  'caravelle',
  'kai 8',
  'kai 21',
  'breivika',
  'radisson',
  'meeting time',
  'closed',
  'canceled',
  'cancelled',
  'training',
  'hotel',
  'airbnb',
  'tour leader',
  'call',
  'time change',
  'officially approved',
  'approved by',
  'changed to',
  'moved to',
];

const NON_GUEST_PATTERNS = [
  /\bneeds?\s+\d+\s+guides?\b/i,
  /\b\d+\s+guides?\s+needed\b/i,
];

function extractMedicalNotes(text: string): { notes: string[]; cleanText: string } {
  const flags = [
    'lactose intolerant',
    'lactose-free',
    'lactose free',
    'dairy-free',
    'dairy free',
    'vegan',
    'vegetarian',
    'gluten-free',
    'gluten free',
    'celiac',
    'coeliac',
    'nut allergy',
    'allergy',
    'asthma',
    'knee',
    'diabetes',
    'pregnant',
  ];

  const found: string[] = [];
  let cleanText = text;

  for (const flag of flags) {
    const reg = new RegExp(`\\b${flag}\\b`, 'gi');
    if (reg.test(cleanText)) {
      found.push(flag);
      cleanText = cleanText.replace(reg, ' ');
    }
  }

  return { notes: found, cleanText: cleanText.trim() };
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeDecimal(raw: string): string {
  return raw.replace(',', '.');
}

function extractExplicitMetrics(text: string): {
  heights: string[];
  weights: string[];
  shoes: string[];
  cleanText: string;
} {
  const heights: string[] = [];
  const weights: string[] = [];
  const shoes: string[] = [];
  let clean = text;

  // 1. Feet/inches (e.g. 5'11, 6ft 1)
  const ftRegex = /(?:\(|\b)([4-6])\s*(?:ft|'|’)\s*([0-9]|1[0-1])?(?:\s*(?:in|"|”))?(?:\b|\))/gi;
  for (const m of clean.matchAll(ftRegex)) {
    if (m[1]) {
      const feet = parseInt(m[1], 10);
      const inches = m[2] ? parseInt(m[2], 10) : 0;
      const cm = Math.round((feet * 12 + inches) * 2.54);
      heights.push(`${cm} cm`);
      clean = clean.replace(m[0], ' ');
    }
  }

  // 2a. Explicit meter heights / ranges (e.g. 1,65-1,75m, 1.80 m, h: 1,65-1,75 m)
  const meterRegex =
    /(?:\b(?:h|height)[:\s]*)?\b([12][.,]\d{1,2})(?:\s*[-–/]\s*([12][.,]\d{1,2}))?\s*m\b/gi;
  const toCmFromMeters = (raw: string): number | null => {
    const v = parseFloat(normalizeDecimal(raw));
    return Number.isFinite(v) && v >= 1.2 && v <= 2.3 ? Math.round(v * 100) : null;
  };
  for (const m of clean.matchAll(meterRegex)) {
    if (!m[1]) continue;
    const h1 = toCmFromMeters(m[1]);
    const h2 = m[2] ? toCmFromMeters(m[2]) : null;
    if (h1 !== null && (!m[2] || h2 !== null)) {
      heights.push(h2 !== null ? `${h1}-${h2} cm` : `${h1} cm`);
      clean = clean.replace(m[0], ' ');
    }
  }

  // 2b. Explicit cm / h: height (including ranges like 165-170 cm, h: 170/175)
  const cmRegex =
    /\b(?:h|height)[:\s]*((?:1[2-9]\d|2[0-2]\d)(?:[.,]\d+)?)(?:\s*[-–/]\s*((?:1[2-9]\d|2[0-2]\d)(?:[.,]\d+)?))?\s*(?:cm)?\b|\b((?:1[2-9]\d|2[0-2]\d)(?:[.,]\d+)?)(?:\s*[-–/]\s*((?:1[2-9]\d|2[0-2]\d)(?:[.,]\d+)?))?\s*cm\b/gi;
  for (const m of clean.matchAll(cmRegex)) {
    const first = m[1] ?? m[3];
    const second = m[2] ?? m[4];
    if (first) {
      const val = second
        ? `${normalizeDecimal(first)}-${normalizeDecimal(second)}`
        : normalizeDecimal(first);
      heights.push(`${val} cm`);
      clean = clean.replace(m[0], ' ');
    }
  }

  // 3. Explicit kg / lbs / w: weight (including ranges like 75-80 kg, 150-160 lbs, w: 72,5-75)
  const kgRegex =
    /\b(?:w|weight)[:\s]*(\d{2,3}(?:[.,]\d+)?)(?:\s*[-–/]\s*(\d{2,3}(?:[.,]\d+)?))?\s*(?:kg|kilos?|lbs?)?\b|\b(\d{2,3}(?:[.,]\d+)?)(?:\s*[-–/]\s*(\d{2,3}(?:[.,]\d+)?))?\s*(?:kg|kilos?|lbs?)\b/gi;
  for (const m of clean.matchAll(kgRegex)) {
    const first = m[1] ?? m[3];
    const second = m[2] ?? m[4];
    if (first) {
      const isLbs = /lbs?/i.test(m[0]);
      const fmt = (raw: string) => {
        const norm = normalizeDecimal(raw);
        return isLbs ? String(Math.round(parseFloat(norm) * 0.453592)) : norm;
      };
      const finalKg = second ? `${fmt(first)}-${fmt(second)}` : fmt(first);
      weights.push(`${finalKg} kg`);
      clean = clean.replace(m[0], ' ');
    }
  }

  // 4. Explicit shoe / size / EU (including decimals like "42.5" and ranges like "EU 37-38" or "EU 42,5/43")
  const shoeExplicitRegex =
    /(?:shoes?\s*sizes?|shoes?|sizes?|str\.?|boots?\s*sizes?|boots?|eur?)[:\s\-–—]*((?:2[5-9]|3[0-9]|4[0-9]|5[0-2])(?:[.,]5)?)(?:\s*[-–/]\s*((?:2[5-9]|3[0-9]|4[0-9]|5[0-2])(?:[.,]5)?))?\b/gi;
  for (const m of clean.matchAll(shoeExplicitRegex)) {
    if (m[1]) {
      const first = normalizeDecimal(m[1]);
      const val = m[2] ? `${first}-${normalizeDecimal(m[2])}` : first;
      shoes.push(val);
      clean = clean.replace(m[0], ' ');
    }
  }

  return { heights, weights, shoes, cleanText: clean };
}

function maskDatesAndTimes(text: string): string {
  return text
    .replace(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g, ' ')
    .replace(/\b(?:0?[1-9]|[12]\d|3[01])\.(?:0[1-9]|1[0-2])(?:\.\d{2,4})?\b/g, ' ');
}

function extractBareMetrics(
  text: string,
  existing: { heights: string[]; weights: string[]; shoes: string[] }
): {
  heights: string[];
  weights: string[];
  shoes: string[];
  cleanText: string;
} {
  const heights = [...existing.heights];
  const weights = [...existing.weights];
  const shoes = [...existing.shoes];
  let clean = text;
  let scan = maskDatesAndTimes(text);

  // 1a. Bare height ranges like "165-170", "170/175", "161,5-165"
  const rangeHeightRegex =
    /\b((?:1[2-9]\d|2[0-2]\d)(?:[.,]\d)?)\s*[-–/]\s*((?:1[2-9]\d|2[0-2]\d)(?:[.,]\d)?)\b/g;
  for (const m of scan.matchAll(rangeHeightRegex)) {
    if (m[1] && m[2]) {
      heights.push(`${normalizeDecimal(m[1])}-${normalizeDecimal(m[2])} cm`);
      clean = clean.replace(m[0], ' ');
      scan = scan.replace(m[0], ' ');
    }
  }

  // 1b. Bare shoe ranges including half sizes like "37-38", "43/44", "42,5/43", "41.5-42"
  let bareShoeRangeLow: number | null = null;
  let bareShoeRangeText: string | null = null;
  if (shoes.length === 0) {
    const rangeShoeRegex =
      /\b((?:2[5-9]|3[0-9]|4[0-9]|5[0-2])(?:[.,]5)?)\s*[-–/]\s*((?:2[5-9]|3[0-9]|4[0-9]|5[0-2])(?:[.,]5)?)\b/g;
    for (const m of scan.matchAll(rangeShoeRegex)) {
      if (m[1] && m[2]) {
        const d1 = normalizeDecimal(m[1]);
        const d2 = normalizeDecimal(m[2]);
        bareShoeRangeText = `${d1}-${d2}`;
        bareShoeRangeLow = parseFloat(d1);
        shoes.push(bareShoeRangeText);
        clean = clean.replace(m[0], ' ');
        scan = scan.replace(m[0], ' ');
        break;
      }
    }
  }

  // 1c. Bare weight ranges like "75-80", "75/80", "72,5-75", "50-55"
  // When no shoe size is already known, at least one bound must exceed 52 so EU shoe ranges (25–52) stay shoes.
  const rangeWeightRegex = /\b(\d{2,3}(?:[.,]\d)?)\s*[-–/]\s*(\d{2,3}(?:[.,]\d)?)\b/g;
  for (const m of scan.matchAll(rangeWeightRegex)) {
    if (m[1] && m[2]) {
      const d1 = normalizeDecimal(m[1]);
      const d2 = normalizeDecimal(m[2]);
      const v1 = parseFloat(d1);
      const v2 = parseFloat(d2);
      const passesShoeGuard = v1 > 52 || v2 > 52 || existing.shoes.length > 0;
      if (
        v1 >= 30 &&
        v1 <= 160 &&
        v2 >= 30 &&
        v2 <= 160 &&
        passesShoeGuard &&
        Math.abs(v1 - v2) <= 30 &&
        weights.length === 0
      ) {
        weights.push(`${d1}-${d2} kg`);
        clean = clean.replace(m[0], ' ');
        scan = scan.replace(m[0], ' ');
      }
    }
  }

  // 2. Bare height numbers (120 to 229, including decimals like 161,5 or 174.5)
  const bareHeightRegex = /\b((?:1[2-9]\d|2[0-2]\d)(?:[.,]\d)?)\b/g;
  for (const m of scan.matchAll(bareHeightRegex)) {
    if (m[1]) {
      heights.push(`${normalizeDecimal(m[1])} cm`);
      clean = clean.replace(m[0], ' ');
      scan = scan.replace(m[0], ' ');
    }
  }

  // 3. Remaining 2-3 digit bare numbers (including single-decimal weights/half-sizes like 45,8 / 58,9 / 42.5)
  const bareNums: { raw: string; display: string; val: number; isShoeCandidate: boolean }[] = [];
  const bareNumRegex = /\b(\d{2,3}(?:[.,]\d)?)\b/g;
  for (const m of scan.matchAll(bareNumRegex)) {
    if (m[1]) {
      const display = normalizeDecimal(m[1]);
      const val = parseFloat(display);
      if (val >= 20 && val <= 160) {
        const isHalfOrInt = Math.abs(val * 2 - Math.round(val * 2)) < 1e-6;
        bareNums.push({
          raw: m[0],
          display,
          val,
          isShoeCandidate: val >= 25 && val <= 52 && isHalfOrInt,
        });
      }
    }
  }

  if (bareNums.length > 0) {
    const remaining = [...bareNums];

    // Numbers > 52 (or non-half decimals like 45.8) cannot be EU shoe sizes -> weight
    for (let i = remaining.length - 1; i >= 0; i--) {
      const item = remaining[i]!;
      if (!item.isShoeCandidate && weights.length === 0 && item.val >= 30 && item.val <= 160) {
        weights.push(`${item.display} kg`);
        clean = clean.replace(new RegExp(`\\b${escapeRegex(item.raw)}\\b`), ' ');
        remaining.splice(i, 1);
      }
    }

    // Smallest valid EU 25..52 (int or .5) -> shoe size
    if (shoes.length === 0 && remaining.length > 0) {
      remaining.sort((a, b) => a.val - b.val);
      const shoeIdx = remaining.findIndex((c) => c.isShoeCandidate);
      if (shoeIdx >= 0) {
        const candidate = remaining[shoeIdx]!;
        shoes.push(candidate.display);
        clean = clean.replace(new RegExp(`\\b${escapeRegex(candidate.raw)}\\b`), ' ');
        remaining.splice(shoeIdx, 1);
      }
    }

    // Next remaining -> weight (or swap with bare shoe range if this single number is a smaller shoe size)
    if (weights.length === 0 && remaining.length > 0) {
      const wCand = remaining[0];
      if (
        wCand &&
        wCand.isShoeCandidate &&
        bareShoeRangeText !== null &&
        bareShoeRangeLow !== null &&
        shoes.length === 1 &&
        shoes[0] === bareShoeRangeText &&
        wCand.val < bareShoeRangeLow
      ) {
        shoes[0] = wCand.display;
        weights.push(`${bareShoeRangeText} kg`);
        clean = clean.replace(new RegExp(`\\b${escapeRegex(wCand.raw)}\\b`), ' ');
      } else if (wCand && wCand.val >= 30 && wCand.val <= 150) {
        weights.push(`${wCand.display} kg`);
        clean = clean.replace(new RegExp(`\\b${escapeRegex(wCand.raw)}\\b`), ' ');
      }
    }
  }

  return { heights, weights, shoes, cleanText: clean };
}

function sanitizeName(text: string): string {
  let clean = text
    .replace(/^[\s\d\-–—•.)/]+/, '')
    .replace(/[,;:/().\t]/g, ' ')
    .replace(
      /\b(?:is|are|was|and|with|has|have|shoes?\s*sizes?|shoes?|boots?\s*sizes?|boots?|sizes?|str|eur?|cm|kg|kilos?|lbs?|height|weight)\b/gi,
      ' '
    )
    .replace(/\s+[-–—]+\s+/g, ' ')
    .replace(/^[\s\-–—]+|[\s\-–—]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (/^escort\s+/i.test(clean)) {
    const rest = clean.replace(/^escort\s+/i, '').trim();
    if (rest.length > 0) {
      clean = `${rest} (Escort)`;
    }
  }

  return clean;
}

function hasGuestDetails(candidate: ParsedCandidate): boolean {
  return Boolean(
    candidate.bootSize ||
      candidate.height ||
      candidate.weight ||
      candidate.medicalNotes ||
      candidate.phone
  );
}

/**
 * Pulls a phone number out of a guest line before size/height parsing, so the
 * country code in "+49 15256123370" is never mistaken for an EU shoe size.
 * Matches international numbers (+xx / 00xx, spaces or dashes allowed) and
 * bare 8–15 digit runs (e.g. Norwegian "98765432").
 */
function extractPhone(text: string): { phone: string; cleanText: string } {
  const intlRegex = /(?:\+|\b00)\d{1,3}(?:[\s-]?\d){6,14}\b/;
  const bareRegex = /\b\d{8,15}\b/;
  const m = text.match(intlRegex) ?? text.match(bareRegex);
  if (!m) return { phone: '', cleanText: text };

  // Spaced numbers can swallow following shoe/height values ("+47 912 34 567 38 165").
  // Norwegian (+47) numbers have 8 national digits; others max ~13 digits incl. country code.
  const groups = m[0].split(/[\s-]+/).filter(Boolean);
  const digitCount = () => groups.join('').replace(/\D/g, '').replace(/^00/, '').length;
  const isNorwegian = /^(?:\+|00)47/.test(groups[0] ?? '');
  const maxDigits = isNorwegian ? 10 : 13;
  while (groups.length > 2 && digitCount() > maxDigits && (groups[groups.length - 1]?.length ?? 0) <= 3) {
    groups.pop();
  }

  const kept = groups.join(' ');
  let phone = groups.join('');
  if (phone.startsWith('00')) phone = `+${phone.slice(2)}`;
  const keptStart = m.index ?? text.indexOf(m[0]);
  // Remove only the kept portion of the original match so trailing metrics stay parseable
  let consumed = 0;
  let digitsNeeded = kept.replace(/\D/g, '').length;
  while (consumed < m[0].length && digitsNeeded > 0) {
    if (/\d/.test(m[0][consumed]!)) digitsNeeded--;
    consumed++;
  }
  const cleanText = `${text.slice(0, keptStart)} ${text.slice(keptStart + consumed)}`;
  return { phone, cleanText };
}

export function parseGuestsFromComment(rawComment: string): ParsedCandidate[] {
  if (!rawComment || typeof rawComment !== 'string') return [];

  const lines = rawComment
    .split(/\n|;|\d+\.\s+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 2);

  const candidates: ParsedCandidate[] = [];

  for (const line of lines) {
    const lower = line.toLowerCase();
    if (NON_GUEST_KEYWORDS.some((kw) => lower.includes(kw))) continue;
    if (NON_GUEST_PATTERNS.some((re) => re.test(line))) continue;

    const { phone, cleanText: afterPhone } = extractPhone(line);
    const { notes, cleanText: afterNotes } = extractMedicalNotes(afterPhone);
    const explicit = extractExplicitMetrics(afterNotes);
    const allMetrics = extractBareMetrics(explicit.cleanText, explicit);

    const cleanName = sanitizeName(allMetrics.cleanText);

    if (cleanName.length >= 2 && !/^\d+$/.test(cleanName)) {
      candidates.push({
        name: cleanName,
        bootSize: allMetrics.shoes[0] ?? '',
        height: allMetrics.heights.join(' / '),
        weight: allMetrics.weights[0] ?? '',
        medicalNotes: notes.join(', '),
        phone,
      });
    }
  }

  return candidates;
}

/**
 * Parses separate comment/reply/note blocks independently so operational chatter
 * in one comment thread ("need 2 guides", "time change approved") is ignored
 * whenever another comment block contains actual structured guest measurements.
 * If no block has structured measurements, falls back to returning all blocks
 * so plain-name lists are never lost.
 */
export function parseGuestsFromCommentBlocks(blocks: string[]): ParsedCandidate[] {
  const parsedBlocks = blocks
    .map((b) => parseGuestsFromComment(b))
    .filter((list) => list.length > 0);

  if (parsedBlocks.length === 0) return [];

  const blocksWithDetails = parsedBlocks.filter((list) =>
    list.some((candidate) => hasGuestDetails(candidate))
  );

  const chosen = blocksWithDetails.length > 0 ? blocksWithDetails : parsedBlocks;
  return chosen.flat();
}

const AUTO_FILL_CHATTER_WORDS = new Set([
  'please', 'check', 'bring', 'extra', 'poles', 'pole', 'skis', 'ski', 'snowshoes', 'snowshoe',
  'boots', 'boot', 'gear', 'equipment', 'guide', 'guides', 'guiding', 'driver', 'drivers',
  'drive', 'drives', 'driving', 'office', 'shop', 'boat', 'ship', 'ferry', 'dock', 'pier',
  'port', 'kai', 'weather', 'snow', 'wind', 'rain', 'cold', 'warm', 'ice', 'icy', 'trail',
  'track', 'tracks', 'cancel', 'canceled', 'cancelled', 'change', 'changed', 'move', 'moved',
  'confirm', 'confirmed', 'confirmation', 'waiting', 'pending', 'need', 'needs', 'needed',
  'want', 'wants', 'paid', 'price', 'invoice', 'booking', 'bookings', 'group', 'groups',
  'pax', 'guest', 'guests', 'people', 'person', 'persons', 'morning', 'afternoon', 'evening',
  'today', 'tomorrow', 'start', 'starts', 'finish', 'return', 'back', 'pick', 'pickup',
  'drop', 'dropoff', 'meet', 'meeting', 'leave', 'leaving', 'up', 'down', 'taxi', 'taxis',
  'maxitaxi', 'bus', 'van', 'car', 'minibus', 'caravelle', 'thanks', 'thank', 'hello', 'hi',
  'sorry', 'note', 'notes', 'info', 'update', 'updated', 'ok', 'yes', 'no', 'maybe', 'tbd',
  'open', 'full', 'max', 'min', 'new', 'old', 'use', 'take', 'get', 'put', 'set', 'send',
  'sent', 'call', 'called', 'email', 'mail', 'text', 'sms', 'report', 'list', 'sheet',
  'manifest', 'training', 'from', 'for', 'the', 'this', 'that', 'they', 'them', 'their',
  'will', 'should', 'would', 'could', 'only', 'just', 'also', 'already', 'still', 'not',
  'no', 'none', 'all', 'both', 'one', 'two', 'three', 'four', 'five', 'six',
]);

function isLikelyPlainPersonName(rawName: string): boolean {
  const clean = rawName.replace(/\s*\(Escort\)$/i, '').trim();
  if (clean.length < 4 || clean.length > 42) return false;
  if (/[\d?!@#%^&*=+<>{}[\]]/.test(clean)) return false;

  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 4) return false;

  for (const w of words) {
    if (!/^[A-Za-zÆØÅæøå'’.-]+$/.test(w)) return false;
    const stripped = w.replace(/[^A-Za-zÆØÅæøå]/g, '').toLowerCase();
    if (stripped.length < 2) return false;
    if (AUTO_FILL_CHATTER_WORDS.has(stripped)) return false;
  }
  return true;
}

/**
 * Filters parsed comment candidates down to those safe to auto-fill into an
 * empty tour roster without turning operational office comments into fake guests.
 */
export function filterAutoFillCandidates(candidates: ParsedCandidate[]): ParsedCandidate[] {
  if (candidates.length === 0) return [];
  const withDetails = candidates.filter((c) => hasGuestDetails(c));
  if (withDetails.length > 0) {
    return withDetails;
  }
  const plainNames = candidates.filter((c) => isLikelyPlainPersonName(c.name));
  return plainNames;
}