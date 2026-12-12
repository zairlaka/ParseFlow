import { describe, expect, it } from 'vitest';
import { csvCell } from './export.service.js';

describe('csvCell', () => {
  it('leaves plain values alone', () => {
    expect(csvCell('Harbourview')).toBe('Harbourview');
    expect(csvCell(262500)).toBe('262500');
    expect(csvCell(null)).toBe('');
  });

  it('quotes values containing commas, quotes or line breaks', () => {
    expect(csvCell('Quayside Road, Leeds')).toBe('"Quayside Road, Leeds"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('a\nb')).toBe('"a\nb"');
  });

  it('neutralises spreadsheet formulas that came from a document', () => {
    expect(csvCell('=HYPERLINK("http://example.test")')).toMatch(/^"?'=/);
    expect(csvCell('+SUM(A1)')).toBe("'+SUM(A1)");
    expect(csvCell('@cmd')).toBe("'@cmd");
  });

  it('serialises structured values as JSON', () => {
    expect(csvCell({ a: 1 })).toBe('"{""a"":1}"');
  });
});
