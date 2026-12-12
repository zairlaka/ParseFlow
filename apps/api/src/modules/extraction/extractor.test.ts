import { describe, expect, it } from 'vitest';
import { classifyDocument } from './classifier.js';
import { extractCandidates, normaliseLabelSpacing, type PageInput } from './extractor.js';
import { extractMaterialRows } from './table-extractor.js';

const page = (pageNumber: number, text: string, ocrApplied = false, ocrConfidence: number | null = null): PageInput => ({
  pageNumber,
  text,
  ocrApplied,
  ocrConfidence,
});

const find = (cs: ReturnType<typeof extractCandidates>, fieldKey: string, subject: string | null = null) =>
  cs.filter((c) => c.fieldKey === fieldKey && c.subject === subject);

describe('classifyDocument', () => {
  it('classifies by heading, not by a phrase in the body', () => {
    expect(classifyDocument('CONSTRUCTION CONTRACT\n\nSee the material schedule PDF.').type).toBe('construction_contract');
    expect(classifyDocument('Revision C, prepared for tender.\n\nMaterial references use the material schedule PDF.').type).toBe('unknown');
  });

  it('recognises a subcontract before a generic contract', () => {
    expect(classifyDocument('SUBCONTRACT AGREEMENT\nCONSTRUCTION CONTRACT mention').type).toBe('subcontractor_agreement');
  });
});

describe('normaliseLabelSpacing', () => {
  it('closes gaps inside labels but never joins lines', () => {
    expect(normaliseLabelSpacing('Contract   number: X\nContract sum: Y')).toBe('Contract number: X\nContract sum: Y');
  });
});

describe('extractCandidates: contract and label rules', () => {
  it('reads the current contract sum and ignores the previous one', () => {
    const cs = extractCandidates([page(1, 'Previous contract sum: USD 240,000.00\nContract sum: USD 250,000.00')]);
    const values = find(cs, 'contract_value').map((c) => c.normalizedValue);
    expect(values).toEqual([250000]);
  });

  it('keeps subcontract value separate from the main contract value', () => {
    const cs = extractCandidates([page(1, 'Contract sum: USD 250,000.00\nSubcontract value: USD 84,000.00')]);
    expect(find(cs, 'contract_value', null)[0]?.normalizedValue).toBe(250000);
    expect(find(cs, 'contract_value', 'subcontract')[0]?.normalizedValue).toBe(84000);
  });

  it('parses dates in UK format to ISO', () => {
    const cs = extractCandidates([page(1, 'Effective date: 01/03/2026')]);
    expect(find(cs, 'effective_date')[0]?.normalizedValue).toBe('2026-03-01');
  });

  it('keeps a currency symbol-less amount unverified when the page states no currency', () => {
    const cs = extractCandidates([page(1, 'Original budget: 1,000.00')]);
    expect(find(cs, 'original_budget')[0]?.validation.status).toBe('unverified');
  });

  it('carries OCR confidence only for OCR-applied pages', () => {
    const digital = extractCandidates([page(1, 'Total due: GBP 10.00')]);
    const scanned = extractCandidates([page(1, 'Total due: GBP 10.00', true, 0.61)]);
    expect(find(digital, 'invoice_total')[0]?.ocrConfidence).toBeNull();
    expect(find(scanned, 'invoice_total')[0]?.ocrConfidence).toBe(0.61);
  });

  it('reads a scanned label with widened spacing', () => {
    const cs = extractCandidates([page(1, 'Contract   number: NBL-C-2026-0187\nContract   sum: USD 250,000.00', true, 0.9)]);
    expect(find(cs, 'contract_number')[0]?.normalizedValue).toBe('NBL-C-2026-0187');
    expect(find(cs, 'contract_value')[0]?.normalizedValue).toBe(250000);
  });

  it('reads a completion date with a revised label', () => {
    const cs = extractCandidates([page(1, 'Revised completion date: 30/11/2026')]);
    expect(find(cs, 'completion_date')[0]?.normalizedValue).toBe('2026-11-30');
  });
});

describe('material table extraction', () => {
  it('maps columns by header name, regardless of order', () => {
    const rows = extractMaterialRows(
      'Description    Unit    Quantity    Unit price    Total\nInsulation board 75mm    m2    1150    18.40    21160.00',
      1,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.subject).toBe('insulation-board-75mm');
    expect(rows[0]?.cells.material_quantity?.value).toBe(1150);
    expect(rows[0]?.cells.material_unit?.value).toBe('m2');
  });

  it('reads an OCR table with single-spaced columns and blank lines between rows', () => {
    const rows = extractMaterialRows('Material Quantity\n\nConcrete C32/40 120 m3\n\nInsulation board 75mm 1,215 m2', 1);
    expect(rows.map((r) => r.cells.material_quantity?.value)).toEqual([120, 1215]);
  });

  it('does not treat a total line as a row', () => {
    const rows = extractMaterialRows('Material    Quantity\nSteel    14.5 t\nTotal    14.5', 1);
    expect(rows).toHaveLength(1);
  });
});

describe('extractCandidates: sample-level expectations', () => {
  it('gives the proposal an original budget in USD and the budget sheet one in GBP (currency mismatch is for the engine)', () => {
    const proposal = extractCandidates([page(2, 'Estimated budget: USD 275,000.00')]);
    const budget = extractCandidates([page(1, 'Currency: GBP\nOriginal budget: GBP 241,500.00')]);
    expect(find(proposal, 'original_budget')[0]?.currency).toBe('USD');
    expect(find(budget, 'original_budget')[0]?.currency).toBe('GBP');
  });
});
