import { describe, expect, it } from 'vitest';
import type { AiRun } from '@parseflow/shared';
import { describeAiRun } from './ai-run';

const run = (over: Partial<AiRun>): AiRun => ({
  documentId: '11111111-1111-4111-8111-111111111111',
  status: 'succeeded',
  note: null,
  requested: 3,
  accepted: 0,
  rejected: 0,
  requestedFields: null,
  createdAt: '2026-12-12T10:00:00.000Z',
  ...over,
});

describe('describeAiRun', () => {
  it('says AI has not run when there is no record', () => {
    expect(describeAiRun(undefined, 4).text).toBe('Rules: 4 values. AI: not run yet.');
  });

  it('gives the reason when a run was skipped', () => {
    const d = describeAiRun(run({ status: 'skipped', note: 'AI is off for this project or the server', requested: 0 }), 2);
    expect(d.text).toBe('Rules: 2 values. AI not run: AI is off for this project or the server.');
  });

  it('says nothing was added and why, when answers were rejected', () => {
    const d = describeAiRun(run({ accepted: 0, rejected: 2 }), 5);
    expect(d.text).toContain('asked for 3 missing fields and added none');
    expect(d.text).toContain('2 answers were rejected');
  });

  it('reports added values as needing review', () => {
    const d = describeAiRun(run({ accepted: 2, rejected: 0, requested: 3 }), 5);
    expect(d.text).toBe('Rules: 5 values. AI added 2 of 3 requested. Marked for review.');
    expect(d.tone).toBe('success');
  });

  it('does not invent a result for runs recorded before outcomes were stored', () => {
    const d = describeAiRun(run({ requested: null, accepted: null, rejected: null }), 3);
    expect(d.text).toBe('Rules: 3 values. AI ran before run details were kept. Reprocess the file to see what it added.');
  });

  it('states that rule values are unchanged after a failed call', () => {
    const d = describeAiRun(run({ status: 'timeout' }), 1);
    expect(d.text).toBe('Rules: 1 value. AI call failed (timeout). Rule values are unchanged.');
    expect(d.tone).toBe('warning');
  });
});
