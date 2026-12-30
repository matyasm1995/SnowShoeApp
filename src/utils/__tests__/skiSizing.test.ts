import { describe, expect, it } from 'vitest';

import {
  calculateClassicSkiSizing,
  getSuspiciousWeightWarning,
  parseHeightCm,
  parseWeightKg,
} from '../skiSizing';

describe('skiSizing', () => {
  it('parses height in cm, meters (dot/comma), and feet/inches and rejects invalid inputs', () => {
    expect(parseHeightCm('180')).toBe(180);
    expect(parseHeightCm('180 cm')).toBe(180);
    expect(parseHeightCm('1.78m')).toBe(178);
    expect(parseHeightCm('1,78')).toBe(178);
    expect(parseHeightCm("5'11")).toBe(180);
    expect(parseHeightCm('')).toBeNull();
    expect(parseHeightCm('50')).toBeNull();
  });

  it('parses weight in kg and lbs and rejects invalid inputs', () => {
    expect(parseWeightKg('75')).toBe(75);
    expect(parseWeightKg('75,5 kg')).toBe(75.5);
    expect(parseWeightKg('165 lbs')).toBe(74.8);
    expect(parseWeightKg('')).toBeNull();
    expect(parseWeightKg('10')).toBeNull();
  });

  it('applies BMI camber adjustments, rounds skis up to 5 cm, and clamps bounds', () => {
    expect(calculateClassicSkiSizing('170', '66')).toEqual({
      heightCm: 170,
      weightKg: 66,
      skiCm: 170,
      poleCm: 130,
    });

    expect(calculateClassicSkiSizing('170', '90')?.skiCm).toBe(175);
    expect(calculateClassicSkiSizing('180', '55')?.skiCm).toBe(175);
    expect(calculateClassicSkiSizing('161', '')).toEqual({
      heightCm: 161,
      weightKg: null,
      skiCm: 165,
      poleCm: 125,
    });

    expect(calculateClassicSkiSizing('220', '150')).toMatchObject({
      skiCm: 205,
      poleCm: 170,
    });
    expect(calculateClassicSkiSizing('110', '')).toMatchObject({
      skiCm: 160,
      poleCm: 90,
    });
    expect(calculateClassicSkiSizing('', '70')).toBeNull();
  });

  it('uses the midpoint for height and weight ranges', () => {
    expect(parseWeightKg('75-80 kg')).toBe(77.5);
    expect(parseWeightKg('72,5/75 kg')).toBe(73.8);
    expect(parseWeightKg('150-160 lbs')).toBe(70.3);
    expect(parseHeightCm('165-170 cm')).toBe(168);
    expect(parseHeightCm('1,65-1,75m')).toBe(170);

    expect(calculateClassicSkiSizing('165-170 cm', '75-80 kg')).toEqual({
      heightCm: 168,
      weightKg: 77.5,
      skiCm: 170,
      poleCm: 130,
    });
  });

  it('flags unusually high weights that may have been entered in lbs', () => {
    expect(getSuspiciousWeightWarning('168 cm', '110 kg')).toEqual({
      heightCm: 168,
      weightKg: 110,
      possibleKgFromLbs: 50,
      bmi: 39,
    });
    expect(getSuspiciousWeightWarning('163 cm', '75-80 kg')).toBeNull();
    expect(getSuspiciousWeightWarning('184 cm', '95 kg')).toBeNull();
    expect(getSuspiciousWeightWarning('168 cm', '110 lbs')).toBeNull();
    expect(getSuspiciousWeightWarning('168 cm', '')).toBeNull();
  });
});
