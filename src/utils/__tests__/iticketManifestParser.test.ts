import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  parseIticketManifestXlsx,
  parseIticketPastedText,
} from '../iticketManifestParser';

function buildTestXlsx(): Uint8Array {
  const sharedStrings = [
    'Tverrfjellet Snowshoe',
    '2026-12-30',
    'Tromsø Sentrum',
    '09:00',
    'Booking',
    'Customer',
    'Pax',
    'Allergies',
    'ABC123',
    'Kealeigh Mitchell\nemail@reply.getyourguide.com\n+47 900 11 222\nN/A',
    '2',
    'Gluten-free',
    'Totals',
    'Summary',
    'IGNORED_ROW',
  ];

  const sharedStringsXml = `<sst>${sharedStrings
    .map((s) => `<si><t>${s}</t></si>`)
    .join('')}</sst>`;

  const workbookXml =
    '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Tour1" sheetId="1" r:id="rId1"/></sheets></workbook>';

  const relsXml =
    '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>';

  const sheetXml = `<worksheet><sheetData>
    <row r="1"><c r="B1" t="s"><v>0</v></c><c r="E1" t="s"><v>1</v></c></row>
    <row r="2"><c r="B2" t="s"><v>2</v></c><c r="E2" t="s"><v>3</v></c></row>
    <row r="4"><c r="A4" t="s"><v>4</v></c><c r="B4" t="s"><v>5</v></c><c r="C4" t="s"><v>6</v></c><c r="F4" t="s"><v>7</v></c></row>
    <row r="5"><c r="A5" t="s"><v>8</v></c><c r="B5" t="s"><v>9</v></c><c r="C5" t="s"><v>10</v></c><c r="F5" t="s"><v>11</v></c></row>
    <row r="6"><c r="A6" t="s"><v>12</v></c><c r="B6" t="s"><v>13</v></c></row>
    <row r="7"><c r="A7" t="s"><v>14</v></c><c r="B7" t="s"><v>9</v></c><c r="C7" t="s"><v>10</v></c></row>
  </sheetData></worksheet>`;

  return zipSync({
    'xl/workbook.xml': strToU8(workbookXml),
    'xl/_rels/workbook.xml.rels': strToU8(relsXml),
    'xl/sharedStrings.xml': strToU8(sharedStringsXml),
    'xl/worksheets/sheet1.xml': strToU8(sheetXml),
  });
}

describe('iticketManifestParser', () => {
  it('parses pasted iTicket text cards, channel tags, mobile pax lines, and filters trivial notes', () => {
    const pasted = [
      '2 Kealeigh Mitchell',
      'Email: customer-123@reply.getyourguide.com',
      'Phone: +61419908254',
      'Ref: QCQ545LKL',
      'Ext Ref: GYG48YA53VNH',
      'Note: One lactose intolerant',
      '',
      '3',
      'Liam Connor',
      'Email: booking@viator.com',
      'Phone: +44 7700 900123',
      'Note: No allergies',
      'Note: None',
      'Note: N/A',
    ].join('\n');

    const guests = parseIticketPastedText(pasted);
    expect(guests).toHaveLength(2);

    const first = guests[0]!;
    expect(first.name).toBe('Kealeigh Mitchell');
    expect(first.partySize).toBe(2);
    expect(first.phone).toBe('+61419908254');
    expect(first.bookingRef).toBe('QCQ545LKL · GYG');
    expect(first.notes).toBe('One lactose intolerant');

    const second = guests[1]!;
    expect(second.name).toBe('Liam Connor');
    expect(second.partySize).toBe(3);
    expect(second.phone).toBe('+44 7700 900123');
    expect(second.bookingRef).toBe('Viator');
    expect(second.notes).toBe('');
  });

  it('parses an in-memory xlsx manifest and stops at the Totals summary table', () => {
    const sheets = parseIticketManifestXlsx(buildTestXlsx());
    expect(sheets).toHaveLength(1);
    const sheet = sheets[0]!;
    expect(sheet.tourName).toBe('Tverrfjellet Snowshoe');
    expect(sheet.dateIso).toBe('2026-12-30');
    expect(sheet.pickupLocation).toBe('Tromsø Sentrum');
    expect(sheet.startTime).toBe('09:00');
    expect(sheet.totalPax).toBe(2);
    expect(sheet.guests).toHaveLength(1);

    const guest = sheet.guests[0]!;
    expect(guest.name).toBe('Kealeigh Mitchell');
    expect(guest.partySize).toBe(2);
    expect(guest.phone).toBe('+47 900 11 222');
    expect(guest.bookingRef).toBe('ABC123 · GYG');
    expect(guest.notes).toBe('Gluten-free');
  });

  it('throws on a zip archive missing xl/workbook.xml', () => {
    const invalidZip = zipSync({ 'readme.txt': strToU8('not an xlsx') });
    expect(() => parseIticketManifestXlsx(invalidZip)).toThrow(
      'Invalid Excel file (missing workbook.xml).'
    );
  });
});
