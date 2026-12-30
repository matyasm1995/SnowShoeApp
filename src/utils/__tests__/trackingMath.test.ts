import { describe, expect, it } from 'vitest';

import {
  extractValidRawAltitudeM,
  getDefaultGeoidOffsetM,
  isPlausibleAltitudeTransition,
  sanitizePersistedAltitudeOffset,
} from '../trackingMath';

describe('trackingMath', () => {
  it('returns expected platform geoid offsets', () => {
    expect(getDefaultGeoidOffsetM('android')).toBe(-32);
    expect(getDefaultGeoidOffsetM('web')).toBe(-32);
    expect(getDefaultGeoidOffsetM('ios')).toBe(0);
  });

  it('sanitizes implausible persisted altitude offsets while keeping valid ones', () => {
    expect(sanitizePersistedAltitudeOffset(105, true, 'android')).toEqual({
      altitudeOffset: -32,
      isCalibrated: false,
    });
    expect(sanitizePersistedAltitudeOffset(-30, true, 'android')).toEqual({
      altitudeOffset: -30,
      isCalibrated: true,
    });
    expect(sanitizePersistedAltitudeOffset(-50, true, 'ios')).toEqual({
      altitudeOffset: 0,
      isCalibrated: false,
    });
  });

  it('filters Android 0.0 sentinel and coarse fixes while accepting valid Tromsø WGS84 samples', () => {
    const ts = 1_700_000_000_000;
    expect(
      extractValidRawAltitudeM(
        { lat: 69.65, lon: 18.95, alt: 0, accuracy: 5, altitudeAccuracy: 5, timestamp: ts },
        'android'
      )
    ).toBeNull();
    expect(
      extractValidRawAltitudeM(
        { lat: 69.65, lon: 18.95, alt: 5, accuracy: 5, altitudeAccuracy: 5, timestamp: ts },
        'android'
      )
    ).toBeNull();
    expect(
      extractValidRawAltitudeM(
        { lat: 69.65, lon: 18.95, alt: 137, accuracy: 60, altitudeAccuracy: 5, timestamp: ts },
        'android'
      )
    ).toBeNull();
    expect(
      extractValidRawAltitudeM(
        { lat: 69.65, lon: 18.95, alt: 137, accuracy: 8, altitudeAccuracy: 35, timestamp: ts },
        'android'
      )
    ).toBeNull();
    expect(
      extractValidRawAltitudeM(
        { lat: 69.65, lon: 18.95, alt: 137, accuracy: 8, altitudeAccuracy: 6, timestamp: ts },
        'android'
      )
    ).toBe(137);
  });

  it('rejects sudden vertical glitches while accepting plausible hiking transitions', () => {
    const t0 = 1_700_000_000_000;
    expect(
      isPlausibleAltitudeTransition(
        { lat: 69.65, lon: 18.95, altM: 300, timestamp: t0 },
        { lat: 69.65, lon: 18.95, altM: 100, timestamp: t0 + 5_000 }
      )
    ).toBe(false);
    expect(
      isPlausibleAltitudeTransition(
        { lat: 69.65, lon: 18.95, altM: 300, timestamp: t0 },
        { lat: 69.65036, lon: 18.95, altM: 310, timestamp: t0 + 60_000 }
      )
    ).toBe(true);
  });
});
