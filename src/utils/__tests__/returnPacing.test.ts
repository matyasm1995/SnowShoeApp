import { describe, expect, it } from 'vitest';

import { calculateReturnProgress, estimateReturnEta } from '../returnPacing';

describe('returnPacing', () => {
  it('calculates progress percentage and remaining drop in elevation mode', () => {
    const res = calculateReturnProgress({
      trackingMode: 'elevation',
      trailheadElevationM: 100,
      summitElevationM: 400,
      totalDistanceKm: 4,
      turnaroundDistanceKm: null,
      turnaroundElevationM: 400,
      currentDistanceKm: 2,
      currentElevationM: 250,
    });
    expect(res.progressPct).toBe(50);
    expect(res.remainingDropM).toBe(150);
    expect(res.remainingDistanceKm).toBeNull();
  });

  it('calculates progress percentage and remaining distance in distance mode', () => {
    const res = calculateReturnProgress({
      trackingMode: 'distance',
      trailheadElevationM: 0,
      summitElevationM: null,
      totalDistanceKm: 10,
      turnaroundDistanceKm: 10,
      turnaroundElevationM: null,
      currentDistanceKm: 2.5,
      currentElevationM: null,
    });
    expect(res.progressPct).toBe(75);
    expect(res.remainingDistanceKm).toBe(2.5);
    expect(res.remainingDropM).toBeNull();
  });

  it('marks arrived with 0 minutes remaining near the trailhead', () => {
    const now = new Date(2026, 11, 30, 12, 0, 0, 0);
    const elevArrived = estimateReturnEta({
      trackingMode: 'elevation',
      trailheadElevationM: 100,
      summitElevationM: 400,
      totalDistanceKm: 4,
      turnaroundDistanceKm: null,
      turnaroundElevationM: 400,
      currentDistanceKm: 0.5,
      currentElevationM: 108,
      trailStartedAt: null,
      returnStartedAt: new Date(2026, 11, 30, 11, 30, 0, 0),
      now,
      tourEndMinutes: 13 * 60,
    });
    expect(elevArrived.status).toBe('arrived');
    expect(elevArrived.estimatedMinutesRemaining).toBe(0);

    const distArrived = estimateReturnEta({
      trackingMode: 'distance',
      trailheadElevationM: 0,
      summitElevationM: null,
      totalDistanceKm: 10,
      turnaroundDistanceKm: 10,
      turnaroundElevationM: null,
      currentDistanceKm: 0.08,
      currentElevationM: null,
      trailStartedAt: null,
      returnStartedAt: new Date(2026, 11, 30, 11, 30, 0, 0),
      now,
      tourEndMinutes: 13 * 60,
    });
    expect(distArrived.status).toBe('arrived');
    expect(distArrived.estimatedMinutesRemaining).toBe(0);
  });

  it('blends live pace and transitions between on_time, tight, and late statuses', () => {
    const base = {
      trackingMode: 'elevation' as const,
      trailheadElevationM: 100,
      summitElevationM: 520,
      totalDistanceKm: 4,
      turnaroundDistanceKm: null,
      turnaroundElevationM: 520,
      currentDistanceKm: 2,
      currentElevationM: 310, // 50% progress; baseline 30m left, live 10m left, weight 2/3 -> 17m
      trailStartedAt: null,
      returnStartedAt: new Date(2026, 11, 30, 12, 0, 0, 0),
      now: new Date(2026, 11, 30, 12, 10, 0, 0),
    };

    const onTime = estimateReturnEta({
      ...base,
      tourEndMinutes: 12 * 60 + 45,
      backAtParkingBeforeEndMinutes: 5, // target 12:40, ETA 12:27 -> +13 min
    });
    expect(onTime.estimatedMinutesRemaining).toBe(17);
    expect(onTime.bufferMinutes).toBe(13);
    expect(onTime.status).toBe('on_time');

    const tight = estimateReturnEta({
      ...base,
      tourEndMinutes: 12 * 60 + 35, // target 12:35, ETA 12:27 -> +8 min
    });
    expect(tight.bufferMinutes).toBe(8);
    expect(tight.status).toBe('tight');

    const late = estimateReturnEta({
      ...base,
      tourEndMinutes: 12 * 60 + 20, // target 12:20, ETA 12:27 -> -7 min
    });
    expect(late.bufferMinutes).toBe(-7);
    expect(late.status).toBe('late');
  });
});
