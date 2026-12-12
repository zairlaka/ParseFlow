import { describe, expect, it } from 'vitest';
import { splitByExtension } from './upload';

const file = (name: string) => new File(['x'], name, { type: 'application/octet-stream' });

describe('splitByExtension', () => {
  it('accepts the supported types regardless of letter case', () => {
    const { accepted, unsupported } = splitByExtension([file('Contract.PDF'), file('scan.Png'), file('plan.tiff')]);
    expect(accepted.map((f) => f.name)).toEqual(['Contract.PDF', 'scan.Png', 'plan.tiff']);
    expect(unsupported).toHaveLength(0);
  });

  it('separates unsupported files so they are never sent', () => {
    const { accepted, unsupported } = splitByExtension([file('budget.xlsx'), file('notes.txt'), file('no-extension')]);
    expect(accepted).toHaveLength(0);
    expect(unsupported.map((f) => f.name)).toEqual(['budget.xlsx', 'notes.txt', 'no-extension']);
  });
});
