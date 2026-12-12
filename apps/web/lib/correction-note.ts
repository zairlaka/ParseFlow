export interface CorrectionLike {
  correctedValue: string;
  reason: string | null;
}

/** Case and spacing do not make a different value, so "15 t" and "15t" count as the same reading. */
function comparable(value: string): string {
  return value.toLowerCase().replace(/\s+/g, '');
}

/**
 * What a reviewer's decision on a value means. Choosing the extracted reading is a confirmation, not a change,
 * so it is shown as one. Only a different value is shown as a correction, with the original struck through.
 */
export function correctionNote(
  rawValue: string,
  correction: CorrectionLike | null,
): { kind: 'none' } | { kind: 'confirmed'; text: string } | { kind: 'corrected'; text: string; original: string } {
  if (!correction) return { kind: 'none' };
  const reason = correction.reason ? `: ${correction.reason}` : '';
  if (comparable(correction.correctedValue) === comparable(rawValue)) {
    return { kind: 'confirmed', text: `Confirmed by a reviewer${reason}` };
  }
  return { kind: 'corrected', text: `corrected by a reviewer${reason}`, original: rawValue };
}
