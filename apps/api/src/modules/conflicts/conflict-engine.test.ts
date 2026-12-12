import { describe, expect, it } from 'vitest';
import { detectFindings, type EngineDocument, type EngineField } from './conflict-engine.js';

let seq = 0;
const doc = (id: string, name: string, type: EngineDocument['type'], hasText = true): EngineDocument => ({ id, name, type, hasText });
const field = (documentId: string, fieldKey: string, normalizedValue: number | string | null, extra: Partial<EngineField> = {}): EngineField => ({
  id: `f${String(++seq)}`,
  documentId,
  fieldKey,
  subject: null,
  valueType: typeof normalizedValue === 'number' ? 'money' : 'text',
  rawValue: String(normalizedValue),
  normalizedValue,
  currency: null,
  unit: null,
  pageNumber: 1,
  confidence: 0.92,
  ocrConfidence: null,
  validationStatus: 'valid',
  validationIssues: [],
  ...extra,
});

const types = (drafts: ReturnType<typeof detectFindings>) => drafts.map((d) => `${d.type}:${d.fieldKey}`);

describe('detectFindings: never selects a winner', () => {
  it('reports a contract value disagreement with every candidate and no chosen value', () => {
    const docs = [doc('c', 'construction_contract.pdf', 'construction_contract'), doc('o', 'change_order.pdf', 'change_order')];
    const fields = [
      field('c', 'contract_value', 250000, { currency: 'USD' }),
      field('o', 'contract_value', 262500, { currency: 'USD' }),
    ];
    const finding = detectFindings({ documents: docs, fields }).find((d) => d.fieldKey === 'contract_value');
    expect(finding?.type).toBe('conflict');
    expect(finding?.severity).toBe('critical');
    expect(finding?.candidates).toHaveLength(2);
    expect(finding?.reason).toMatch(/No value has been selected/);
  });

  it('is deterministic: the same input gives the same dedupe keys', () => {
    const docs = [doc('c', 'a.pdf', 'construction_contract'), doc('o', 'b.pdf', 'change_order')];
    const fields = [field('c', 'contract_value', 1, { currency: 'USD' }), field('o', 'contract_value', 2, { currency: 'USD' })];
    const a = detectFindings({ documents: docs, fields }).map((d) => d.dedupeKey);
    const b = detectFindings({ documents: docs, fields: [...fields].reverse() }).map((d) => d.dedupeKey);
    expect(a.sort()).toEqual(b.sort());
  });
});

describe('detectFindings: currency', () => {
  it('flags different currencies and does not compare the amounts', () => {
    const docs = [doc('p', 'project_proposal.pdf', 'project_proposal'), doc('b', 'project_budget.pdf', 'project_budget')];
    const fields = [
      field('p', 'original_budget', 275000, { currency: 'USD' }),
      field('b', 'original_budget', 241500, { currency: 'GBP' }),
    ];
    const drafts = detectFindings({ documents: docs, fields });
    const f = drafts.find((d) => d.fieldKey === 'original_budget');
    expect(f?.type).toBe('currency_mismatch');
    expect(f?.reason).toMatch(/No conversion policy/);
    expect(drafts.some((d) => d.type === 'conflict' && d.fieldKey === 'original_budget')).toBe(false);
  });
});

describe('detectFindings: subjects keep unrelated values apart', () => {
  it('does not compare the subcontract value with the main contract value', () => {
    const docs = [doc('c', 'contract.pdf', 'construction_contract'), doc('s', 'sub.pdf', 'subcontractor_agreement')];
    const fields = [
      field('c', 'contract_value', 250000, { currency: 'USD' }),
      field('s', 'contract_value', 84000, { currency: 'USD', subject: 'subcontract' }),
    ];
    expect(detectFindings({ documents: docs, fields }).filter((d) => d.type === 'conflict')).toHaveLength(0);
  });

  it('compares the same material across documents', () => {
    const docs = [doc('po', 'po.pdf', 'purchase_order'), doc('ms', 'ms.pdf', 'material_schedule')];
    const fields = [
      field('po', 'material_quantity', 1150, { subject: 'insulation-board-75mm', valueType: 'number', unit: 'm2' }),
      field('ms', 'material_quantity', 1250, { subject: 'insulation-board-75mm', valueType: 'number', unit: 'm2' }),
    ];
    const f = detectFindings({ documents: docs, fields }).find((d) => d.fieldKey === 'material_quantity');
    expect(f?.type).toBe('conflict');
    expect(f?.severity).toBe('high');
  });
});

describe('detectFindings: units and dates', () => {
  it('flags different units for the same material without converting', () => {
    const docs = [doc('a', 'a.pdf', 'material_schedule'), doc('b', 'b.pdf', 'material_schedule')];
    const fields = [
      field('a', 'material_quantity', 14.5, { subject: 'steel', valueType: 'number', unit: 't' }),
      field('b', 'material_quantity', 14500, { subject: 'steel', valueType: 'number', unit: 'kg' }),
    ];
    expect(types(detectFindings({ documents: docs, fields }))).toContain('unit_mismatch:material_quantity');
  });

  it('flags different completion dates as a high-severity date inconsistency', () => {
    const docs = [doc('c', 'c.pdf', 'construction_contract'), doc('s', 's.pdf', 'site_report')];
    const fields = [
      field('c', 'completion_date', '2026-10-28', { valueType: 'date' }),
      field('s', 'completion_date', '2026-11-12', { valueType: 'date' }),
    ];
    const f = detectFindings({ documents: docs, fields }).find((d) => d.fieldKey === 'completion_date');
    expect(f?.type).toBe('date_inconsistency');
    expect(f?.severity).toBe('high');
  });
});

describe('detectFindings: duplicates, names, validation, confidence', () => {
  it('flags the same invoice number in two documents as a possible duplicate', () => {
    const docs = [doc('i1', 'construction_invoice.pdf', 'invoice'), doc('i2', 'scanned_invoice.png', 'invoice')];
    const fields = [
      field('i1', 'invoice_number', 'INV-2026-0442', { valueType: 'text' }),
      field('i2', 'invoice_number', 'INV-2026-0442', { valueType: 'text' }),
    ];
    const f = detectFindings({ documents: docs, fields }).find((d) => d.type === 'duplicate_document');
    expect(f?.severity).toBe('high');
    expect(f?.documentIds).toHaveLength(2);
  });

  it('treats near-identical company names as a low-severity variant, not a conflict', () => {
    const docs = [doc('c', 'c.pdf', 'construction_contract'), doc('s', 's.pdf', 'subcontractor_agreement')];
    const fields = [
      field('c', 'contractor_name', 'Northgate Builders Limited'),
      field('s', 'contractor_name', 'Northgate Builders Ltd'),
    ];
    const f = detectFindings({ documents: docs, fields }).find((d) => d.fieldKey === 'contractor_name');
    expect(f?.type).toBe('conflict');
    expect(f?.severity).toBe('low');
    expect(f?.reason).toMatch(/probably the same company/);
  });

  it('excludes invalid values from comparisons and reports them as invalid', () => {
    const docs = [doc('a', 'a.pdf', 'construction_contract'), doc('b', 'b.pdf', 'change_order')];
    const fields = [
      field('a', 'contract_value', 250000, { currency: 'USD' }),
      field('b', 'contract_value', -1, { currency: 'USD', validationStatus: 'invalid', validationIssues: ['negative'] }),
    ];
    const drafts = detectFindings({ documents: docs, fields });
    expect(drafts.some((d) => d.type === 'invalid' && d.fieldKey === 'contract_value')).toBe(true);
    expect(drafts.some((d) => d.type === 'conflict' && d.fieldKey === 'contract_value')).toBe(false);
  });

  it('flags low OCR confidence for review', () => {
    const docs = [doc('s', 's.pdf', 'material_schedule')];
    const fields = [field('s', 'material_quantity', 15, { valueType: 'number', unit: 't', ocrConfidence: 0.6, subject: 'steel' })];
    expect(types(detectFindings({ documents: docs, fields }))).toContain('low_confidence:material_quantity');
  });
});

describe('detectFindings: missing values', () => {
  it('raises a per-document missing flag for a required profile field', () => {
    const docs = [doc('c', 'contract.pdf', 'construction_contract')];
    const fields = [field('c', 'project_name', 'Harbourview Commercial Tower'), field('c', 'contract_value', 250000, { currency: 'USD' })];
    const missing = detectFindings({ documents: docs, fields }).filter((d) => d.type === 'missing').map((d) => d.dedupeKey);
    expect(missing).toContain('missing:completion_date:doc:c');
  });

  it('does not invent missing flags for documents with no extracted text', () => {
    const docs = [doc('x', 'scan.pdf', 'construction_contract', false)];
    const drafts = detectFindings({ documents: docs, fields: [] });
    expect(drafts.some((d) => d.type === 'missing')).toBe(false);
  });

  it('reports a project-wide missing field when no document yields it', () => {
    const docs = [doc('p', 'p.pdf', 'project_proposal')];
    const fields = [field('p', 'project_name', 'Harbourview Commercial Tower')];
    expect(detectFindings({ documents: docs, fields }).some((d) => d.dedupeKey === 'missing:project_location')).toBe(true);
  });
});
