import { describe, expect, it } from 'vitest';
import { correctionNote } from './correction-note';

describe('correctionNote', () => {
  it('shows nothing when no reviewer decision exists', () => {
    expect(correctionNote('15 t', null)).toEqual({ kind: 'none' });
  });

  it('calls a decision that keeps the extracted reading a confirmation, not a correction', () => {
    expect(correctionNote('15 t', { correctedValue: '15 t', reason: 'Checked against the schedule' })).toEqual({
      kind: 'confirmed',
      text: 'Confirmed by a reviewer: Checked against the schedule',
    });
  });

  it('treats spacing and case as the same reading', () => {
    expect(correctionNote('15 t', { correctedValue: '15T', reason: null })).toEqual({ kind: 'confirmed', text: 'Confirmed by a reviewer' });
  });

  it('calls a different value a correction and keeps the original to show', () => {
    expect(correctionNote('15 t', { correctedValue: '14.5 t', reason: null })).toEqual({
      kind: 'corrected',
      text: 'corrected by a reviewer',
      original: '15 t',
    });
  });
});
