export interface ClassicSkiSizing {
  heightCm: number;
  weightKg: number | null;
  skiCm: number;
  poleCm: number;
}

const MIN_SKI_CM = 160;
const MAX_SKI_CM = 205;
const MIN_POLE_CM = 90;
const MAX_POLE_CM = 170;

function roundToNearest5(val: number): number {
  return Math.round(val / 5) * 5;
}

function roundUpTo5(val: number): number {
  return Math.ceil(val / 5) * 5;
}

/**
 * Parses guest height into centimeters from common formats:
 * "180", "180 cm", "1.80m", "1,80", "5'11", "5 ft 10 in"
 */
export function parseHeightCm(raw: string): number | null {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;

  // Feet & inches: e.g. 5'11, 5'11", 5ft 10, 5 ft 10 in
  const ftIn = /(\d)\s*(?:'|ft|feet)\s*(\d{1,2})?/i.exec(s);
  if (ftIn) {
    const feet = parseInt(ftIn[1] ?? '0', 10);
    const inches = ftIn[2] ? parseInt(ftIn[2], 10) : 0;
    if (feet >= 3 && feet <= 7 && inches >= 0 && inches <= 11) {
      const cm = Math.round((feet * 12 + inches) * 2.54);
      return cm >= 100 && cm <= 230 ? cm : null;
    }
  }

  const rangeMatch = /(\d+(?:[.,]\d+)?)\s*[-–/]\s*(\d+(?:[.,]\d+)?)/.exec(s);
  if (rangeMatch?.[1] && rangeMatch?.[2]) {
    const toCm = (rawVal: string): number | null => {
      const v = parseFloat(rawVal.replace(',', '.'));
      if (!Number.isFinite(v)) return null;
      if (v >= 1.0 && v <= 2.35) return v * 100;
      if (v >= 100 && v <= 230) return v;
      return null;
    };
    const h1 = toCm(rangeMatch[1]);
    const h2 = toCm(rangeMatch[2]);
    if (h1 !== null && h2 !== null) {
      return Math.round((h1 + h2) / 2);
    }
  }

  const numMatch = /(\d+(?:[.,]\d+)?)/.exec(s);
  if (!numMatch || !numMatch[1]) return null;
  const val = parseFloat(numMatch[1].replace(',', '.'));
  if (!Number.isFinite(val)) return null;

  // Meters (e.g. 1.78 or 1,78m)
  if (val >= 1.0 && val <= 2.35) {
    return Math.round(val * 100);
  }

  // Centimeters
  if (val >= 100 && val <= 230) {
    return Math.round(val);
  }

  return null;
}

/**
 * Parses guest weight into kilograms from common formats:
 * "75", "75 kg", "75,5", "165 lbs"
 */
export function parseWeightKg(raw: string): number | null {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;

  const isLbs = /\b(?:lb|lbs|pound|pounds)\b/i.test(s);
  const rangeMatch = /(\d+(?:[.,]\d+)?)\s*[-–/]\s*(\d+(?:[.,]\d+)?)/.exec(s);
  if (rangeMatch?.[1] && rangeMatch?.[2]) {
    const v1 = parseFloat(rangeMatch[1].replace(',', '.'));
    const v2 = parseFloat(rangeMatch[2].replace(',', '.'));
    if (Number.isFinite(v1) && Number.isFinite(v2)) {
      const kg1 = isLbs ? v1 * 0.453592 : v1;
      const kg2 = isLbs ? v2 * 0.453592 : v2;
      if (kg1 >= 25 && kg1 <= 180 && kg2 >= 25 && kg2 <= 180) {
        return Math.round(((kg1 + kg2) / 2) * 10) / 10;
      }
    }
  }

  const numMatch = /(\d+(?:[.,]\d+)?)/.exec(s);
  if (!numMatch || !numMatch[1]) return null;
  const val = parseFloat(numMatch[1].replace(',', '.'));
  if (!Number.isFinite(val)) return null;

  const kg = isLbs ? val * 0.453592 : val;
  if (kg >= 25 && kg <= 180) {
    return Math.round(kg * 10) / 10;
  }
  return null;
}

/**
 * Calculates Tromsø Outdoor beginner classic XC ski & pole lengths:
 * - Skis: Madshus Voss 3/4 steel-edge waxless (160–205 cm), sized ~guest height
 *   with a small ±5 cm camber adjustment when weight is notably above/below reference BMI,
 *   always rounded UP to the next 5 cm step (e.g. 161 cm -> 165 cm).
 * - Poles: height × 0.775, rounded to nearest 5 cm
 *   (e.g. 165->130, 170->130, 172->135, 180->140, 185–187->145).
 */
export function calculateClassicSkiSizing(
  heightRaw: string,
  weightRaw: string
): ClassicSkiSizing | null {
  const heightCm = parseHeightCm(heightRaw);
  if (heightCm === null) return null;

  const weightKg = parseWeightKg(weightRaw);

  let targetSki = heightCm;
  if (weightKg !== null) {
    const heightM = heightCm / 100;
    const refKg = 23 * heightM * heightM;
    if (weightKg >= refKg + 15) {
      targetSki += 5;
    } else if (weightKg <= refKg - 15) {
      targetSki -= 5;
    }
  }

  const skiCm = Math.max(MIN_SKI_CM, Math.min(MAX_SKI_CM, roundUpTo5(targetSki)));
  const poleCm = Math.max(
    MIN_POLE_CM,
    Math.min(MAX_POLE_CM, roundToNearest5(heightCm * 0.775))
  );

  return {
    heightCm,
    weightKg,
    skiCm,
    poleCm,
  };
}

export interface WeightUnitWarning {
  heightCm: number;
  weightKg: number;
  possibleKgFromLbs: number;
  bmi: number;
}

/**
 * Flags weights that are unusually high for the guest's height (BMI >= 35)
 * when interpreting the same number as lbs yields a plausible weight (>= 35 kg),
 * e.g. 168 cm / "110 kg" (BMI 39.0) where 110 lbs ≈ 50 kg.
 * Returns null if explicit lbs were already converted to a normal kg value.
 */
export function getSuspiciousWeightWarning(
  heightRaw: string,
  weightRaw: string
): WeightUnitWarning | null {
  if (/\b(?:lb|lbs|pound|pounds)\b/i.test(String(weightRaw || ''))) {
    return null;
  }
  const heightCm = parseHeightCm(heightRaw);
  const weightKg = parseWeightKg(weightRaw);
  if (heightCm === null || weightKg === null) return null;

  const heightM = heightCm / 100;
  const bmi = weightKg / (heightM * heightM);
  const possibleKgFromLbs = Math.round(weightKg * 0.453592);

  if (bmi >= 35 && possibleKgFromLbs >= 35) {
    return {
      heightCm,
      weightKg,
      possibleKgFromLbs,
      bmi: Math.round(bmi * 10) / 10,
    };
  }
  return null;
}

