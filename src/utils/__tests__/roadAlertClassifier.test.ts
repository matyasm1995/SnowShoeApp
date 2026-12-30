import { describe, expect, it } from 'vitest';

import {
  buildFallbackPointGeometry,
  classifyVegvesenSituation,
  isWithinVegvesenNotificationWindow,
} from '../roadAlertClassifier';

describe('classifyVegvesenSituation', () => {
  it('classifies Sandnessundbrua broken-down vehicle as open_incident warning', () => {
    const res = classifyVegvesenSituation({
      situationTypes: ['VehicleObstruction'],
      secondaryTypes: ['brokenDownVehicle'],
      roadNumber: 'F862',
      locationDescription: 'Fv. 862 Sandnessundbrua',
      description: 'Allow up to 15 minutes of extra travel time due to waiting or diversions.',
      severityRank: 1,
      isActiveNow: true,
      startTimeIso: '2026-12-30T14:40:00Z',
      endTimeIso: '',
    });

    expect(res).toEqual({
      level: 'warning',
      category: 'open_incident',
      badge: 'BROKEN-DOWN VEHICLE',
      isRoadOpen: true,
    });
  });

  it('classifies Norwegian stalled vehicle text without VehicleObstruction type', () => {
    const res = classifyVegvesenSituation({
      situationTypes: ['GeneralObstruction'],
      secondaryTypes: [],
      roadNumber: 'F862',
      locationDescription: 'Sandnessundbrua',
      description: 'Stanset kjøretøy i retning Kvaløya. Beregn ventetid.',
      severityRank: 2,
      isActiveNow: true,
      startTimeIso: '',
      endTimeIso: '',
    });

    expect(res.category).toBe('open_incident');
    expect(res.badge).toBe('BROKEN-DOWN VEHICLE');
    expect(res.isRoadOpen).toBe(true);
    expect(res.level).toBe('warning');
  });

  it('classifies open-road accident separately from closed accident', () => {
    const openAcc = classifyVegvesenSituation({
      situationTypes: ['Accident'],
      secondaryTypes: [],
      roadNumber: 'F862',
      locationDescription: 'Sandnessundbrua',
      description: 'Trafikkuhell, ett kjørefelt åpent.',
      severityRank: 2,
      isActiveNow: true,
      startTimeIso: '',
      endTimeIso: '',
    });
    expect(openAcc.category).toBe('open_incident');
    expect(openAcc.badge).toBe('ACCIDENT');
    expect(openAcc.isRoadOpen).toBe(true);
    expect(openAcc.level).toBe('warning');

    const closedAcc = classifyVegvesenSituation({
      situationTypes: ['Accident'],
      secondaryTypes: ['roadClosed'],
      roadNumber: 'F862',
      locationDescription: 'Sandnessundbrua',
      description: 'Vegen er stengt på grunn av ulykke.',
      severityRank: 4,
      isActiveNow: true,
      startTimeIso: '',
      endTimeIso: '',
    });
    expect(closedAcc.category).toBe('closure');
    expect(closedAcc.badge).toBe('CLOSED · ACCIDENT');
    expect(closedAcc.isRoadOpen).toBe(false);
    expect(closedAcc.level).toBe('critical');
  });

  it('classifies AbnormalTraffic queuing and lane closures as open_incident', () => {
    const queue = classifyVegvesenSituation({
      situationTypes: ['AbnormalTraffic'],
      secondaryTypes: ['queuingTraffic'],
      roadNumber: 'F862',
      locationDescription: 'Sandnessundbrua',
      description: 'Kø og 10 min forsinkelse.',
      severityRank: 1,
      isActiveNow: true,
      startTimeIso: '',
      endTimeIso: '',
    });
    expect(queue.category).toBe('open_incident');
    expect(queue.badge).toBe('TRAFFIC DELAY');
    expect(queue.isRoadOpen).toBe(true);

    const lane = classifyVegvesenSituation({
      situationTypes: ['RoadOrCarriagewayOrLaneManagement'],
      secondaryTypes: ['singleAlternateLineTraffic'],
      roadNumber: 'F858',
      locationDescription: 'Ryatunnelen',
      description: 'Manuell dirigering.',
      severityRank: 2,
      isActiveNow: true,
      startTimeIso: '',
      endTimeIso: '',
      impactNumberOfLanes: 1,
    });
    expect(lane.category).toBe('open_incident');
    expect(lane.badge).toBe('LANE CLOSED');
    expect(lane.isRoadOpen).toBe(true);
  });

  it('keeps closures, convoys, ferries, and scheduled roadworks in their own categories', () => {
    const roadClosed = classifyVegvesenSituation({
      situationTypes: ['WeatherRelatedRoadConditions'],
      secondaryTypes: ['roadClosed'],
      roadNumber: 'F862',
      locationDescription: 'Kattfjordeidet',
      description: 'Vegen er stengt grunnet uvær.',
      severityRank: 4,
      isActiveNow: true,
      startTimeIso: '',
      endTimeIso: '',
    });
    expect(roadClosed.category).toBe('closure');
    expect(roadClosed.isRoadOpen).toBe(false);
    expect(roadClosed.level).toBe('critical');

    const ferryCancelled = classifyVegvesenSituation({
      situationTypes: ['TransitInformation'],
      secondaryTypes: ['ferry'],
      roadNumber: 'F91',
      locationDescription: 'Breivikeidet - Svensby',
      description: 'Ferje innstilt på grunn av vind.',
      severityRank: 3,
      isActiveNow: true,
      startTimeIso: '',
      endTimeIso: '',
    });
    expect(ferryCancelled.category).toBe('closure');
    expect(ferryCancelled.badge).toBe('FERRY CANCELLED');

    const scheduled = classifyVegvesenSituation({
      situationTypes: ['MaintenanceWorks'],
      secondaryTypes: ['roadClosed'],
      roadNumber: 'F858',
      locationDescription: 'Ryatunnelen',
      description: 'Nattestengt for vedlikehold.',
      severityRank: 2,
      isActiveNow: false,
      startTimeIso: '',
      endTimeIso: '',
    });
    expect(scheduled.category).toBe('roadwork');
    expect(scheduled.level).toBe('roadwork');
    expect(scheduled.isRoadOpen).toBe(true);
  });

  it('does not treat lane count alone on pure maintenance works as an incident alert', () => {
    const res = classifyVegvesenSituation({
      situationTypes: ['MaintenanceWorks'],
      secondaryTypes: ['roadworks'],
      roadNumber: 'E8',
      locationDescription: 'Tromsdalen',
      description: 'Asfaltarbeid.',
      severityRank: 1,
      isActiveNow: true,
      startTimeIso: '',
      endTimeIso: '',
      impactNumberOfLanes: 1,
    });
    expect(res.category).toBe('roadwork');
    expect(res.level).toBe('roadwork');
  });
});

describe('buildFallbackPointGeometry', () => {
  it('builds a GeoJSON Point from valid display coordinates', () => {
    expect(buildFallbackPointGeometry(69.691, 18.9025)).toEqual({
      type: 'Point',
      coordinates: [18.9025, 69.691],
    });
  });

  it('returns null for missing or zero coordinates', () => {
    expect(buildFallbackPointGeometry(undefined, 18.9)).toBeNull();
    expect(buildFallbackPointGeometry(0, 0)).toBeNull();
    expect(buildFallbackPointGeometry(99, 18.9)).toBeNull();
  });
});

describe('isWithinVegvesenNotificationWindow', () => {
  it('allows notifications strictly from 08:00 through 18:30 inclusive', () => {
    expect(isWithinVegvesenNotificationWindow(7, 59)).toBe(false);
    expect(isWithinVegvesenNotificationWindow(8, 0)).toBe(true);
    expect(isWithinVegvesenNotificationWindow(12, 15)).toBe(true);
    expect(isWithinVegvesenNotificationWindow(18, 30)).toBe(true);
    expect(isWithinVegvesenNotificationWindow(18, 31)).toBe(false);
    expect(isWithinVegvesenNotificationWindow(21, 0)).toBe(false);
  });
});
