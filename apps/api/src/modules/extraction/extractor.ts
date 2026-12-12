import type { FieldValueType } from '@parseflow/shared';
import { EXTRACTOR_VERSION, FIELD_RULES, type FieldRule } from './field-rules.js';
import { extractMaterialRows } from './table-extractor.js';
import { validateValue, type ValidationResult } from '../validation/validators.js';
import type { DocumentType } from '@parseflow/shared';

/** In a subcontract, these fields describe the subcontract, not the main contract. */
const SUBCONTRACT_SCOPED = new Set(['contract_value', 'contract_number', 'retention_percentage', 'payment_terms']);

export interface PageInput {
  pageNumber: number;
  text: string;
  ocrApplied: boolean;
  ocrConfidence: number | null;
}

/** A value found in a document, before it is stored. Confidence is extraction confidence only. */
export interface Candidate {
  fieldKey: string;
  subject: string | null;
  valueType: FieldValueType;
  rawValue: string;
  normalizedValue: number | string | null;
  currency: string | null;
  unit: string | null;
  pageNumber: number | null;
  evidence: string;
  confidence: number;
  ocrConfidence: number | null;
  validation: ValidationResult;
  extractorVersion: string;
}

/** Confidence bands for deterministic rules. These are rule-quality estimates, not probabilities. */
export const CONFIDENCE = { labelled: 0.92, tableCell: 0.9 } as const;

function withGlobal(re: RegExp): RegExp {
  return re.flags.includes('g') ? re : new RegExp(re.source, `${re.flags}g`);
}

function toCandidate(rule: FieldRule, page: PageInput, raw: string, evidence: string, subject: string | null, confidence: number): Candidate | null {
  const norm = rule.normalize(raw);
  if (!norm) return null;
  const validation = validateValue(rule.valueType, norm.normalized, norm.currency);
  return {
    fieldKey: rule.fieldKey,
    subject: subject ?? rule.subject ?? null,
    valueType: rule.valueType,
    rawValue: norm.raw,
    normalizedValue: norm.normalized,
    currency: norm.currency,
    unit: norm.unit,
    pageNumber: page.pageNumber,
    evidence: evidence.trim().slice(0, 500),
    confidence,
    ocrConfidence: page.ocrApplied ? page.ocrConfidence : null,
    validation,
    extractorVersion: EXTRACTOR_VERSION,
  };
}

/**
 * Runs every deterministic rule over every page. Repeats of an identical value on the same
 * page are collapsed. Different values are all kept, so a document that contradicts itself
 * is surfaced as a conflict, not hidden by picking one.
 */
/**
 * OCR frequently widens spaces inside labels ("Contract   number:"). Label rules run on text with
 * those gaps closed. Table parsing uses the original spacing, because column gaps are meaningful there.
 */
export function normaliseLabelSpacing(text: string): string {
  // Horizontal whitespace only: a newline must never join two lines.
  return text.replace(/([A-Za-z])[ \t]{2,}(?=[A-Za-z])/g, '$1 ');
}

export function pageCurrency(text: string): string | null {
  return /^Currency\s*:\s*([A-Z]{3})\b/im.exec(text)?.[1] ?? null;
}

export function extractCandidates(pages: PageInput[], documentType: DocumentType = 'unknown'): Candidate[] {
  const scopeOf = (fieldKey: string): string | null =>
    documentType === 'subcontractor_agreement' && SUBCONTRACT_SCOPED.has(fieldKey) ? 'subcontract' : null;
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const push = (c: Candidate | null) => {
    if (!c) return;
    const key = `${c.fieldKey}|${c.subject ?? ''}|${String(c.normalizedValue)}|${String(c.pageNumber)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(c);
  };

  for (const page of pages) {
    const labelText = normaliseLabelSpacing(page.text);
    for (const rule of FIELD_RULES) {
      for (const pattern of rule.patterns) {
        for (const m of labelText.matchAll(withGlobal(pattern))) {
          const raw = m[1];
          if (raw === undefined) continue;
          push(toCandidate(rule, page, raw, m[0], scopeOf(rule.fieldKey), CONFIDENCE.labelled));
        }
      }
    }
    const currency = pageCurrency(page.text);
    for (const row of extractMaterialRows(page.text, page.pageNumber)) {
      for (const [field, cell] of Object.entries(row.cells)) {
        const valueType: FieldValueType = field === 'material_name' || field === 'material_unit' ? 'text' : field === 'material_quantity' ? 'number' : 'money';
        // A money cell with no symbol inherits the page's "Currency:" statement, which is explicit on the page.
        const cellCurrency = cell.currency ?? (valueType === 'money' ? currency : null);
        const validation = validateValue(valueType, cell.value, cellCurrency);
        const fieldKey = field;
        push({
          fieldKey,
          subject: row.subject,
          valueType,
          rawValue: cell.raw,
          normalizedValue: cell.value,
          currency: cellCurrency,
          unit: cell.unit ?? null,
          pageNumber: page.pageNumber,
          evidence: row.evidence,
          confidence: CONFIDENCE.tableCell,
          ocrConfidence: page.ocrApplied ? page.ocrConfidence : null,
          validation,
          extractorVersion: EXTRACTOR_VERSION,
        });
      }
    }
  }
  return out;
}
