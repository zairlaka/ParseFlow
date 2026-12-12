import { describe, expect, it } from 'vitest';
import { summariseOpenFindings } from './page';

describe('summariseOpenFindings', () => {
  it('totals open findings and counts only projects that have some', () => {
    const s = summariseOpenFindings([
      { name: 'Harbourview', open: 7 },
      { name: 'Quayside', open: 0 },
      { name: 'Riverside', open: 2 },
    ]);
    expect(s.total).toBe(9);
    expect(s.projectsNeedingReview).toBe(2);
    expect(s.rows).toEqual([
      { name: 'Harbourview', open: 7 },
      { name: 'Riverside', open: 2 },
    ]);
  });

  it('handles no projects', () => {
    expect(summariseOpenFindings([])).toEqual({ total: 0, projectsNeedingReview: 0, rows: [] });
  });
});
