import { describe, expect, it } from 'vitest';

import {
  ALL_ROAD_CORRIDOR_IDS,
  corridorIdForRouteId,
  corridorIdForTourCategory,
  corridorIdForWeatherSpotId,
  corridorIdsForAssignments,
  getRoadCorridorById,
} from '../../data/roadRoutes';
import { getRouteById, STORELVA_WEATHER_POINT } from '../../data/routes';
import type { GuideAssignment } from '../../services/googleSheetsService';

function makeAssignment(partial: Partial<GuideAssignment>): GuideAssignment {
  return {
    tourName: 'XC Ski',
    tourCategory: 'ski',
    startTimeLabel: '09:00',
    guestCount: 4,
    vehicle: 'Caravelle',
    assignedGuides: ['MM'],
    role: 'guide',
    cellNote: null,
    commentsList: [],
    ...partial,
  } as GuideAssignment;
}

describe('Storelva corridor and route alignment', () => {
  it('registers storelva as a dedicated Vegvesen driving corridor', () => {
    expect(ALL_ROAD_CORRIDOR_IDS).toContain('storelva');
    const corridor = getRoadCorridorById('storelva');
    expect(corridor.id).toBe('storelva');
    expect(corridor.allowedRoads).toContain('F862');
    expect(corridor.defaultWeatherSpotId).toBe('storelva');
    // Ends at Storelva Ski Stadium, not Kattfjordeidet
    const last = corridor.polyline[corridor.polyline.length - 1]!;
    expect(last[0]).toBeCloseTo(STORELVA_WEATHER_POINT.longitude, 3);
    expect(last[1]).toBeCloseTo(STORELVA_WEATHER_POINT.latitude, 3);
    // Includes Sandnessundbrua bridge point
    expect(corridor.polyline.some(([lon, lat]) => Math.abs(lon - 18.9025) < 0.002 && Math.abs(lat - 69.691) < 0.002)).toBe(true);
  });

  it('maps relocated ski and snowshoe routes to Storelva with 20m drive, 25m wrap-up, and bridge warnings', () => {
    const relocatedIds = [
      'snowshoe-charlottenlund',
      'hg-snowshoe',
      'ski-charlottenlund',
      'hg-ski',
      'cruise-ski',
    ];
    for (const id of relocatedIds) {
      const route = getRouteById(id);
      expect(route.driveMinutesEachWay).toBe(20);
      expect(route.backAtParkingBeforeEndMinutes).toBe(25);
      expect(route.usesBridgeWarning).toBe(true);
      expect(route.trailhead).toEqual(STORELVA_WEATHER_POINT);
      expect(route.weatherPoint).toEqual(STORELVA_WEATHER_POINT);
      expect(route.area.toLowerCase()).toContain('storelva');
      expect(corridorIdForRouteId(id)).toBe('storelva');
    }
  });

  it('keeps Fatbike on Tromsøya without bridge warning or Vegvesen corridor', () => {
    const fatbike = getRouteById('fatbike-tromsoya');
    expect(fatbike.usesBridgeWarning).toBe(false);
    expect(fatbike.area).toBe('Tromsøya North');
    expect(corridorIdForRouteId('fatbike-tromsoya')).toBeNull();
    expect(corridorIdForTourCategory('fatbike')).toBeNull();
    expect(corridorIdsForAssignments([makeAssignment({ tourName: 'Fatbike', tourCategory: 'fatbike' })])).toEqual([]);
  });

  it('maps weather spots and assignments accurately without misclassifying Hill Hike or Coffee Trip', () => {
    expect(corridorIdForWeatherSpotId('storelva')).toBe('storelva');
    expect(corridorIdForWeatherSpotId('kvaloya-bridge')).toBe('storelva');
    expect(corridorIdForWeatherSpotId('coffee-hike')).toBe('malangen');
    expect(corridorIdForWeatherSpotId('lyngseidet')).toBe('lyngen');

    expect(
      corridorIdsForAssignments([
        makeAssignment({ tourName: '5hr snowshoe hill hike', tourCategory: 'hill_hike' }),
      ])
    ).toEqual(['kvaloya']);

    expect(
      corridorIdsForAssignments([
        makeAssignment({ tourName: 'Coffee snowshoe', tourCategory: 'coffee_snowshoe' }),
      ])
    ).toEqual(['malangen']);

    expect(
      corridorIdsForAssignments([
        makeAssignment({ tourName: 'Easy Snowshoe', tourCategory: 'easy_snowshoe' }),
        makeAssignment({ tourName: 'XC Ski', tourCategory: 'ski' }),
      ])
    ).toEqual(['storelva']);
  });
});
