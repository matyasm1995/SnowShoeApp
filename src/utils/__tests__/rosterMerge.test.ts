import { describe, expect, it } from 'vitest';

import {
  buildSharedRosterKey,
  mergeSharedGuests,
  sortGuestsByCommentOrder,
  type SyncableGuest,
} from '../rosterMerge';

function makeGuest(overrides: Partial<SyncableGuest> = {}): SyncableGuest {
  return {
    id: 'g1',
    name: 'Ola Nordmann',
    partySize: 1,
    bootSize: '',
    height: '',
    weight: '',
    medicalNotes: '',
    phone: '',
    bookingRef: '',
    checkedIn: false,
    updatedAt: 100,
    ...overrides,
  };
}

describe('rosterMerge', () => {
  it('builds deterministic shared roster keys normalizing Norwegian characters', () => {
    const key = buildSharedRosterKey('2026-12-30', {
      tourName: 'Tverrfjellet Snø & Ære Ås',
      startTimeLabel: '09:30',
      sheetColumnHeader: 'Fallback',
    });
    expect(key).toBe('2026-12-30__tverrfjellet_sno_aere_as__09_30');
  });

  it('lets newer updatedAt win status fields while preserving non-empty measurement fallbacks', () => {
    const older = makeGuest({
      id: 'g1',
      bootSize: '42',
      height: '180 cm',
      members: [{ bootSize: '42', height: '180 cm', weight: '75 kg' }],
      checkedIn: false,
      assignedGuide: 'MM',
      updatedAt: 100,
    });
    const newer = makeGuest({
      id: 'g1',
      checkedIn: true,
      assignedGuide: 'AK',
      updatedAt: 200,
    });

    const merged = mergeSharedGuests([older], [newer]);
    expect(merged).toHaveLength(1);
    const guest = merged[0]!;
    expect(guest.checkedIn).toBe(true);
    expect(guest.assignedGuide).toBe('AK');
    expect(guest.bootSize).toBe('42');
    expect(guest.height).toBe('180 cm');
    expect(guest.members).toHaveLength(1);
    expect(guest.updatedAt).toBe(200);
  });

  it('deduplicates guests by normalized name and converges on the remote canonical ID', () => {
    const remote = makeGuest({ id: 'remote-1', name: 'Ola Nordmann', bootSize: '41', updatedAt: 100 });
    const local = makeGuest({ id: 'local-9', name: '  ola   nordmann ', checkedIn: true, updatedAt: 150 });

    const merged = mergeSharedGuests([local], [remote]);
    expect(merged).toHaveLength(1);
    const guest = merged[0]!;
    expect(guest.id).toBe('remote-1');
    expect(guest.checkedIn).toBe(true);
    expect(guest.bootSize).toBe('41');
  });

  it('honors a newer deletion tombstone', () => {
    const remote = makeGuest({ id: 'g1', bootSize: '40', updatedAt: 100, deleted: false });
    const local = makeGuest({ id: 'g1', updatedAt: 300, deleted: true });

    const merged = mergeSharedGuests([local], [remote]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.deleted).toBe(true);
    expect(merged[0]!.updatedAt).toBe(300);
  });

  it('sorts guests to match comment order while keeping extra manual guests afterward', () => {
    const synced = [
      makeGuest({ id: '2', name: 'Rhina' }),
      makeGuest({ id: '3', name: 'Mike' }),
      makeGuest({ id: 'm1', name: 'Walk-in Guest' }),
      makeGuest({ id: '1', name: 'Agnes' }),
      makeGuest({ id: 'm2', name: 'Late Joiner' }),
    ];

    const ordered = sortGuestsByCommentOrder(synced, ['Agnes', 'Rhina', 'Mike']);
    expect(ordered.map((g) => g.name)).toEqual([
      'Agnes',
      'Rhina',
      'Mike',
      'Walk-in Guest',
      'Late Joiner',
    ]);

    const unmatched = sortGuestsByCommentOrder(synced, ['Someone Else']);
    expect(unmatched).toBe(synced);
  });
});
