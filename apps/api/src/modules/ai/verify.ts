import type { AiPage, RawAiField } from './ai.types.js';

/**
 * Deterministic checks on model output. A value is accepted only when the model named a requested field,
 * cited a page that exists, quoted evidence that appears on that page, and the value itself appears in the
 * quoted evidence. Nothing here trusts the model's own claims about its answer.
 */
export interface VerifiedAiField extends RawAiField {
  /** The value, as found verbatim in the evidence. Normalisation happens later, with the field's own rules. */
  value: string;
}

export type RejectionReason = 'not_requested' | 'unknown_page' | 'evidence_not_on_page' | 'value_not_in_evidence' | 'duplicate';

export interface VerificationResult {
  accepted: VerifiedAiField[];
  rejected: { fieldKey: string; reason: RejectionReason }[];
}

/** Lower-case, single spaces, so that line breaks and OCR spacing do not block a true quotation. */
export function normaliseForMatch(s: string): string {
  return s.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function verifyAiFields(raw: RawAiField[], pages: AiPage[], targets: ReadonlySet<string>): VerificationResult {
  const pageText = new Map(pages.map((p) => [p.pageNumber, normaliseForMatch(p.text)]));
  const accepted = new Map<string, VerifiedAiField>();
  const rejected: VerificationResult['rejected'] = [];

  for (const f of raw) {
    const reject = (reason: RejectionReason) => rejected.push({ fieldKey: f.fieldKey, reason });
    if (!targets.has(f.fieldKey)) {
      reject('not_requested');
      continue;
    }
    const page = pageText.get(f.page);
    if (page === undefined) {
      reject('unknown_page');
      continue;
    }
    const evidence = normaliseForMatch(f.evidence);
    if (!page.includes(evidence)) {
      reject('evidence_not_on_page');
      continue;
    }
    const value = f.value.trim();
    if (!evidence.includes(normaliseForMatch(value))) {
      reject('value_not_in_evidence');
      continue;
    }
    // One value per field: keep the first verified one. Conflicting values are for the conflict engine to show, not for the model to resolve.
    if (accepted.has(f.fieldKey)) {
      reject('duplicate');
      continue;
    }
    accepted.set(f.fieldKey, { ...f, value });
  }
  return { accepted: [...accepted.values()], rejected };
}
