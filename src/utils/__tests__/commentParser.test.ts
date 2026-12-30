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

  it('parses bare and explicit weight ranges without leaking the lower bound into the name', () => {
    const res = parseGuestsFromComment(
      [
        'Agnes 163    75-80   36',
        'Andie  165   49  38/39',
        'Wanda 174   72,5     40  Aldri stått på ski før.',
        'Sven 170 50-55 39',
        'Lina 168 72,5/75 40',
        'Jonas 180 75–80 43',
        'Emma 165 70-75 kg 39',
        'Noah 182 150-160 lbs 44',
      ].join('\n')
    );
    expect(res).toHaveLength(8);

    expect(res[0]).toMatchObject({ name: 'Agnes', height: '163 cm', weight: '75-80 kg', bootSize: '36' });
    expect(res[1]).toMatchObject({ name: 'Andie', height: '165 cm', weight: '49 kg', bootSize: '38-39' });
    expect(res[2]).toMatchObject({ name: 'Wanda Aldri stått på ski før', height: '174 cm', weight: '72.5 kg', bootSize: '40' });
    expect(res[3]).toMatchObject({ name: 'Sven', height: '170 cm', weight: '50-55 kg', bootSize: '39' });
    expect(res[4]).toMatchObject({ name: 'Lina', height: '168 cm', weight: '72.5-75 kg', bootSize: '40' });
    expect(res[5]).toMatchObject({ name: 'Jonas', height: '180 cm', weight: '75-80 kg', bootSize: '43' });
    expect(res[6]).toMatchObject({ name: 'Emma', height: '165 cm', weight: '70-75 kg', bootSize: '39' });
    expect(res[7]).toMatchObject({ name: 'Noah', height: '182 cm', weight: '68-73 kg', bootSize: '44' });
  });

  it('parses bare and explicit height ranges including meters', () => {
    const res = parseGuestsFromComment(
      'Alex 165-170 70 42\nMaja h: 170/175 65 40\nLeo 160–165 cm 60 39\nNora 1,65-1,75m 62 38\nOle h: 1.80 m 78 44'
    );
    expect(res).toHaveLength(5);
    expect(res[0]).toMatchObject({ name: 'Alex', height: '165-170 cm', weight: '70 kg', bootSize: '42' });
    expect(res[1]).toMatchObject({ name: 'Maja', height: '170-175 cm', weight: '65 kg', bootSize: '40' });
    expect(res[2]).toMatchObject({ name: 'Leo', height: '160-165 cm', weight: '60 kg', bootSize: '39' });
    expect(res[3]).toMatchObject({ name: 'Nora', height: '165-175 cm', weight: '62 kg', bootSize: '38' });
    expect(res[4]).toMatchObject({ name: 'Ole', height: '180 cm', weight: '78 kg', bootSize: '44' });
  });

  it('disambiguates <=52 kg bare weight ranges when a smaller shoe size is present', () => {
    const res = parseGuestsFromComment('Anna 160 45-50 38\nKid 150 40-45 EU 36');
    expect(res).toHaveLength(2);
    expect(res[0]).toMatchObject({ name: 'Anna', height: '160 cm', weight: '45-50 kg', bootSize: '38' });
    expect(res[1]).toMatchObject({ name: 'Kid', height: '150 cm', weight: '40-45 kg', bootSize: '36' });
  });
});
