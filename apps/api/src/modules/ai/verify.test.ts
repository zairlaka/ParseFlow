import { describe, expect, it } from 'vitest';
import { verifyAiFields } from './verify.js';

const pages = [
  { pageNumber: 1, text: 'CONSTRUCTION CONTRACT\nContract sum: USD 250,000.00\nWorks are expected to finish by 30 November 2026.' },
  { pageNumber: 2, text: 'Retention: 5%   until practical completion' },
];
const targets = new Set(['completion_date', 'retention_percentage']);

describe('verifyAiFields', () => {
  it('accepts a value whose evidence is on the cited page and which appears in that evidence', () => {
    const r = verifyAiFields(
      [{ fieldKey: 'completion_date', value: '30 November 2026', page: 1, evidence: 'Works are expected to finish by 30 November 2026.', confidence: 0.9 }],
      pages,
      targets,
    );
    expect(r.accepted).toHaveLength(1);
    expect(r.rejected).toHaveLength(0);
  });

  it('matches evidence across line breaks and extra spacing', () => {
    const r = verifyAiFields(
      [{ fieldKey: 'retention_percentage', value: '5%', page: 2, evidence: 'Retention:   5%\n until practical completion', confidence: 0.8 }],
      pages,
      targets,
    );
    expect(r.accepted).toHaveLength(1);
  });

  it('rejects a field the model was not asked for', () => {
    const r = verifyAiFields([{ fieldKey: 'contract_value', value: 'USD 1', page: 1, evidence: 'Contract sum: USD 250,000.00', confidence: 0.9 }], pages, targets);
    expect(r.accepted).toHaveLength(0);
    expect(r.rejected[0]?.reason).toBe('not_requested');
  });

  it('rejects a page that does not exist', () => {
    const r = verifyAiFields([{ fieldKey: 'completion_date', value: '1 Jan 2031', page: 9, evidence: '1 Jan 2031', confidence: 0.9 }], pages, targets);
    expect(r.rejected[0]?.reason).toBe('unknown_page');
  });

  it('rejects evidence that is not on the cited page, which catches invented quotations', () => {
    const r = verifyAiFields(
      [{ fieldKey: 'completion_date', value: '1 January 2031', page: 1, evidence: 'Practical completion: 1 January 2031.', confidence: 0.9 }],
      pages,
      targets,
    );
    expect(r.rejected[0]?.reason).toBe('evidence_not_on_page');
  });

  it('rejects a value that does not appear in its own evidence', () => {
    const r = verifyAiFields(
      [{ fieldKey: 'completion_date', value: '2026-11-30', page: 1, evidence: 'Works are expected to finish by 30 November 2026.', confidence: 0.9 }],
      pages,
      targets,
    );
    expect(r.rejected[0]?.reason).toBe('value_not_in_evidence');
  });

  it('keeps only the first verified value for a field, so the model cannot pick a winner', () => {
    const f = { fieldKey: 'completion_date', page: 1, evidence: 'Works are expected to finish by 30 November 2026.', confidence: 0.9 };
    const r = verifyAiFields(
      [
        { ...f, value: '30 November 2026' },
        { ...f, value: '30 November 2026' },
      ],
      pages,
      targets,
    );
    expect(r.accepted).toHaveLength(1);
    expect(r.rejected[0]?.reason).toBe('duplicate');
  });
});
