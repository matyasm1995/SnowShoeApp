import { describe, expect, it } from 'vitest';

import {
  filterAutoFillCandidates,
  parseGuestsFromComment,
  parseGuestsFromCommentBlocks,
} from '../commentParser';

describe('commentParser', () => {
  it('extracts international phone numbers without confusing country code for shoe size', () => {
    const res = parseGuestsFromComment('Hans Mueller +49 15256123370');
    expect(res).toHaveLength(1);
    const guest = res[0]!;
    expect(guest.name).toBe('Hans Mueller');
    expect(guest.phone).toBe('+4915256123370');
    expect(guest.bootSize).toBe('');
  });

  it('extracts Norwegian spaced phone numbers while preserving trailing bare metrics', () => {
    const res = parseGuestsFromComment('Anna Hansen +47 912 34 567 38 165 60');
    expect(res).toHaveLength(1);
    const guest = res[0]!;
    expect(guest.name).toBe('Anna Hansen');
    expect(guest.phone).toBe('+4791234567');
    expect(guest.bootSize).toBe('38');
    expect(guest.height).toBe('165 cm');
    expect(guest.weight).toBe('60 kg');
  });

  it('parses imperial units, European decimal commas, shoe ranges, and dietary flags', () => {
    const res = parseGuestsFromComment(
      "John Doe 5'11 165 lbs EU 42,5/43 lactose intolerant\nMaria Sol 161,5 cm 58,9kg nut allergy"
    );
    expect(res).toHaveLength(2);

    const john = res[0]!;
    expect(john.name).toBe('John Doe');
    expect(john.height).toBe('180 cm');
    expect(john.weight).toBe('75 kg');
    expect(john.bootSize).toBe('42.5-43');
    expect(john.medicalNotes).toBe('lactose intolerant');

    const maria = res[1]!;
    expect(maria.name).toBe('Maria Sol');
    expect(maria.height).toBe('161.5 cm');
    expect(maria.weight).toBe('58.9 kg');
    expect(maria.medicalNotes).toBe('nut allergy');
  });

  it('skips operational chatter lines and prefers blocks with structured measurements', () => {
    const single = parseGuestsFromComment(
      'Minibus leaves at 09:00\nTime change approved\nNeed 2 guides\nKari Berg 39 170 65'
    );
    expect(single).toHaveLength(1);
    expect(single[0]!.name).toBe('Kari Berg');

    const blocks = parseGuestsFromCommentBlocks([
      'Plain Note',
      'Need 2 guides',
      'Erik Holm 43 182 80',
    ]);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]!.name).toBe('Erik Holm');
    expect(blocks[0]!.bootSize).toBe('43');
  });

  it('filters office chatter out of auto-fill while preserving plain guest names', () => {
    const parsed = parseGuestsFromComment('Please bring extra poles\nOla Nordmann');
    const filtered = filterAutoFillCandidates(parsed);
    expect(filtered).toHaveLength(1);
    expect(filtered[0]!.name).toBe('Ola Nordmann');
  });
});
