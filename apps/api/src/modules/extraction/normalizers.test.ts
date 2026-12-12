import { describe, expect, it } from 'vitest';
import { bigramSimilarity, canonicalCompanyName, parseDate, parseMoney, parseNumber, parsePaymentTerms, parsePercent, parseQuantityWithUnit, slugify } from './normalizers.js';

describe('money normalisation', () => {
  it.each([
    ['USD 250,000.00 (two hundred…)', 250000, 'USD'],
    ['$250,000', 250000, 'USD'],
    ['GBP 52,300.00', 52300, 'GBP'],
    ['£52,300', 52300, 'GBP'],
    ['250000 USD', 250000, 'USD'],
    ['52,300.00', 52300, null],
  ])('parses %j', (raw, amount, currency) => {
    expect(parseMoney(raw)).toEqual({ amount, currency });
  });
  it('returns null when there is no amount', () => {
    expect(parseMoney('to be agreed')).toBeNull();
  });
});

describe('date normalisation', () => {
  it.each([
    ['24/02/2026', '2026-02-24'],
    ['01/03/2026', '2026-03-01'],
    ['1 March 2026', '2026-03-01'],
    ['14.07.2026', '2026-07-14'],
    ['2026-03-02', '2026-03-02'],
    ['12 November 2026.', '2026-11-12'],
    ['28 October 2026', '2026-10-28'],
  ])('reads %j as %s (same date, different format)', (raw, iso) => {
    expect(parseDate(raw)).toBe(iso);
  });
  it.each(['31/02/2026', '29/02/2025', 'to be agreed', '13/13/2026', '1990-02-30', '24/02/1850'])('rejects impossible or unclear date %j', (raw) => {
    expect(parseDate(raw)).toBeNull();
  });
});

describe('other value normalisers', () => {
  it('reads percentages and rejects out-of-range values', () => {
    expect(parsePercent('Retention: 5% of each valuation')).toBe(5);
    expect(parsePercent('Retention: 150%')).toBeNull();
  });
  it('reads numbers with thousands separators and rejects prose', () => {
    expect(parseNumber('1,250')).toBe(1250);
    expect(parseNumber('14.5')).toBe(14.5);
    expect(parseNumber('about 1,250')).toBeNull();
  });
  it('splits a quantity from its unit as printed in OCR output', () => {
    expect(parseQuantityWithUnit('1,215 m2')).toEqual({ quantity: 1215, unit: 'm2' });
    expect(parseQuantityWithUnit('120')).toEqual({ quantity: 120, unit: null });
  });
  it('reduces payment terms to a day count when one exists', () => {
    expect(parsePaymentTerms('30 days from invoice.')).toBe('30 days');
    expect(parsePaymentTerms('interim valuations monthly')).toBe('interim valuations monthly');
  });
});

describe('company names', () => {
  it('treats legal-suffix variants as the same company', () => {
    expect(canonicalCompanyName('Calder Mechanical Services Ltd')).toBe(canonicalCompanyName('Calder Mechanical Services Limited'));
    expect(canonicalCompanyName('NORTHGATE BUILDERS LTD')).toBe(canonicalCompanyName('Northgate Builders Limited'));
  });
  it('keeps genuinely different names apart', () => {
    expect(canonicalCompanyName('Northgate Builders Ltd')).not.toBe(canonicalCompanyName('Calder Mechanical Services Ltd'));
  });
  it('scores near-identical names high and unrelated names low', () => {
    expect(bigramSimilarity(canonicalCompanyName('Northgate Build Ltd.'), canonicalCompanyName('Northgate Builders Limited'))).toBeGreaterThan(0.75);
    expect(bigramSimilarity('northgate builders', 'calder mechanical')).toBeLessThan(0.4);
  });
  it('slugifies material names for use as a subject key', () => {
    expect(slugify('Insulation board 75mm')).toBe('insulation-board-75mm');
  });
});
