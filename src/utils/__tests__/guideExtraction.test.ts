import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => undefined),
    removeItem: vi.fn(async () => undefined),
  },
}));

import { parseTourCellRoles } from '../../services/googleSheetsService';

describe('parseTourCellRoles strict 2-letter initials validation', () => {
  const staffNames = new Set(['luisa', 'ivana', 'michal', 'heli', 'magne']);
  const knownStaffInitials = new Set(['ls', 'iv', 'mh', 'he', 'to', 'ma']);

  it('ignores RC and other unknown uppercase 2-letter abbreviations in MS Finnmarken cell', () => {
    const cell =
      'Finnmarken, meeting time at kai 8, at 10:15-13:15. Ski trip\nLs+Iv Caravelle+ taxi Skis from RC\nBook taxi for 8 pax, One guide goes in taxi with guests.';

    const parsed = parseTourCellRoles(cell, staffNames, {
      knownStaffInitials,
      guidesOnDutyTokens: new Set(['ls', 'iv']),
      minibusDriverTokens: new Set(['ma']),
    });

    expect(parsed.guides).toEqual(['Ls', 'Iv']);
    expect(parsed.drivers).toEqual([]);
  });

  it('rejects unknown uppercase 2-letter abbreviations like EU, ID, OK, CL, WFA, BC', () => {
    const parsed = parseTourCellRoles('Ls+Iv check ID, OK from EU, CL, WFA, BC gear', staffNames, {
      knownStaffInitials,
    });

    expect(parsed.guides).toEqual(['Ls', 'Iv']);
  });

  it('still accepts word-like real guide initials (To, He) when present in staff/duty list', () => {
    const parsed = parseTourCellRoles('To+He ski trip, Mh drives up', staffNames, {
      knownStaffInitials,
    });

    expect(parsed.guides).toEqual(['To', 'He']);
    expect(parsed.drivers).toEqual(['Mh']);
  });

  it('rejects unknown uppercase 2-letter words in driver clauses and minibus pattern', () => {
    const parsedDriver = parseTourCellRoles('Ls+Iv, XY drives up', staffNames, {
      knownStaffInitials,
      minibusDriverTokens: new Set(['ma']),
    });
    expect(parsedDriver.guides).toEqual(['Ls', 'Iv']);
    expect(parsedDriver.drivers).toEqual([]);

    const parsedMinibus = parseTourCellRoles('Ls XY minibus', staffNames, {
      knownStaffInitials,
      guidesOnDutyTokens: new Set(['ls']),
      minibusDriverTokens: new Set(['ma']),
    });
    expect(parsedMinibus.guides).toEqual(['Ls']);
    expect(parsedMinibus.drivers).toEqual([]);

    const parsedRealMinibus = parseTourCellRoles('Ls Magne minibus', staffNames, {
      knownStaffInitials,
      guidesOnDutyTokens: new Set(['ls']),
      minibusDriverTokens: new Set(['ma', 'magne']),
    });
    expect(parsedRealMinibus.guides).toEqual(['Ls']);
    expect(parsedRealMinibus.drivers).toEqual(['Magne']);
  });

  it('blocks RC even when knownStaffInitials is empty', () => {
    const parsed = parseTourCellRoles('Ls+Iv Skis from RC', new Set());
    expect(parsed.guides).toEqual(['Ls', 'Iv']);
  });
});
