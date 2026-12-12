import type { FieldValueType } from '@parseflow/shared';
import { parseDate, parseMoney, parseNumber, parsePaymentTerms, parsePercent } from './normalizers.js';

/**
 * Deterministic field rules. Each rule is a line-oriented label pattern ("Label: value")
 * plus a normaliser. Rules are versioned with EXTRACTOR_VERSION so stored results can be
 * traced to the rules that produced them.
 */
export const EXTRACTOR_VERSION = 'rules-2026.12-1';

export interface NormalizedValue {
  /** Value as found in the text (trimmed). Stored as ExtractedField.rawValue. */
  raw: string;
  /** Comparison value. Null when the raw text could not be normalised (the field is then invalid). */
  normalized: number | string | null;
  currency: string | null;
  unit: string | null;
}

export interface FieldRule {
  fieldKey: string;
  valueType: FieldValueType;
  /** Each pattern captures the value in group 1, evaluated per line. */
  patterns: RegExp[];
  /** Subject to attach to matches from this rule (e.g. "subcontract"). */
  subject?: string;
  normalize: (raw: string) => NormalizedValue | null;
}

const text = (raw: string): NormalizedValue => ({ raw, normalized: raw, currency: null, unit: null });

function money(raw: string): NormalizedValue {
  const parsed = parseMoney(raw);
  if (!parsed) return { raw, normalized: null, currency: null, unit: null };
  return { raw, normalized: parsed.amount, currency: parsed.currency, unit: null };
}

function date(raw: string): NormalizedValue {
  const iso = parseDate(raw);
  return { raw, normalized: iso, currency: null, unit: null };
}

function percent(raw: string): NormalizedValue {
  return { raw, normalized: parsePercent(raw), currency: null, unit: null };
}

function duration(raw: string): NormalizedValue {
  const m = /(\d+)\s*(weeks?|months?|days?)/i.exec(raw);
  if (!m) return { raw, normalized: null, currency: null, unit: null };
  const unit = (m[2] ?? '').toLowerCase().replace(/s$/, '');
  return { raw: `${String(Number(m[1]))} ${unit}s`, normalized: Number(m[1]), currency: null, unit };
}

function payment(raw: string): NormalizedValue {
  const v = parsePaymentTerms(raw);
  return { raw, normalized: v, currency: null, unit: null };
}

function tidyName(raw: string): NormalizedValue {
  // Strip trailing parenthetical references, e.g. "Harbourview Commercial Tower (HCT-2026-014)".
  const cleaned = raw.replace(/\s*\([^)]*\)\s*$/, '').replace(/[.;]+$/, '').trim();
  return { raw: cleaned, normalized: cleaned, currency: null, unit: null };
}

function code(raw: string): NormalizedValue {
  const token = /[A-Za-z0-9][A-Za-z0-9/-]*/.exec(raw)?.[0] ?? '';
  return { raw: token, normalized: token.toUpperCase(), currency: null, unit: null };
}

function number8(raw: string): NormalizedValue {
  const m = /\b(\d{8})\b/.exec(raw);
  return { raw: m?.[1] ?? raw, normalized: m?.[1] ?? null, currency: null, unit: null };
}

function quantity(raw: string): NormalizedValue {
  const m = /^(-?[\d,]+(?:\.\d+)?)\s*([A-Za-z0-9²³/]+)?/.exec(raw.trim());
  const n = m ? parseNumber(m[1] ?? '') : null;
  return { raw: raw.trim(), normalized: n, currency: null, unit: m?.[2] ?? null };
}

const L = (label: string) => new RegExp(`^${label}\\s*:\\s*(.+?)\\s*$`, 'im');

export const FIELD_RULES: FieldRule[] = [
  { fieldKey: 'project_name', valueType: 'text', patterns: [/^Project:\s*(?!number|no\b|location|type)(.+?)\s*$/im, /^PROPOSAL:\s*(.+?)\s*$/im], normalize: tidyName },
  { fieldKey: 'project_number', valueType: 'text', patterns: [/Project (?:number|no\.?)\s*:?\s*([A-Z0-9][A-Z0-9-]*)/i, /^Project:[^\n(]*\(([A-Z0-9][A-Z0-9-]*)\)/im], normalize: code },
  { fieldKey: 'project_type', valueType: 'text', patterns: [L('Project type')], normalize: tidyName },
  { fieldKey: 'project_location', valueType: 'text', patterns: [L('Project location'), L('Location')], normalize: tidyName },
  { fieldKey: 'client_name', valueType: 'text', patterns: [L('Prepared for'), L('Bill to')], normalize: tidyName },
  { fieldKey: 'owner_name', valueType: 'text', patterns: [L('Employer'), L('Owner')], normalize: tidyName },
  { fieldKey: 'contractor_name', valueType: 'text', patterns: [L('Contractor'), L('Proposed contractor'), L('Main contractor')], normalize: tidyName },
  { fieldKey: 'subcontractor_name', valueType: 'text', patterns: [L('Subcontractor'), L('Supplier')], normalize: tidyName },
  { fieldKey: 'subcontractor_company_number', valueType: 'text', patterns: [/(?:Company number|Company no\.?)\s*:\s*(\d{8})/i], normalize: number8 },
  { fieldKey: 'contract_number', valueType: 'text', patterns: [/Contract number\s*:\s*([A-Z0-9][A-Z0-9-]*)/i, /^Contract:\s*([A-Z0-9][A-Z0-9-]*)/im], normalize: code },
  { fieldKey: 'contract_number', valueType: 'text', subject: 'subcontract', patterns: [/^Subcontract reference:\s*([A-Z0-9][A-Z0-9-]*)/im], normalize: code },
  // "Previous contract sum" must not be read as the current value; the line-start lookahead excludes it.
  { fieldKey: 'contract_value', valueType: 'money', patterns: [/^(?!Previous|Subcontract)[^\n]*?contract sum\s*:\s*(.+?)\s*$/im], normalize: money },
  { fieldKey: 'contract_value', valueType: 'money', subject: 'subcontract', patterns: [/^Subcontract value\s*:\s*(.+?)\s*$/im], normalize: money },
  { fieldKey: 'contract_date', valueType: 'date', patterns: [L('Contract date')], normalize: date },
  { fieldKey: 'effective_date', valueType: 'date', patterns: [L('Effective date')], normalize: date },
  { fieldKey: 'start_date', valueType: 'date', patterns: [/^(?:Commencement date|Proposed start(?: date)?|Start date)\s*:\s*(.+?)\s*$/im], normalize: date },
  { fieldKey: 'completion_date', valueType: 'date', patterns: [/^(?:Revised |Current |)[Cc]ompletion date[^:\n]*:\s*(.+?)\s*$/m], normalize: date },
  { fieldKey: 'duration', valueType: 'duration', patterns: [/^Proposed programme\s*:\s*(.+?)\s*$/im], normalize: duration },
  { fieldKey: 'original_budget', valueType: 'money', patterns: [L('Original budget'), L('Estimated budget')], normalize: money },
  { fieldKey: 'payment_terms', valueType: 'text', patterns: [L('Payment terms')], normalize: payment },
  { fieldKey: 'retention_percentage', valueType: 'percent', patterns: [/Retention(?: held)?\s*:\s*(\d{1,3}(?:\.\d+)?\s*%)/i], normalize: percent },
  { fieldKey: 'tax_amount', valueType: 'money', patterns: [/^Tax amount[^:\n]*:\s*(.+?)\s*$/im], normalize: money },
  { fieldKey: 'currency', valueType: 'text', patterns: [/^Currency\s*:\s*([A-Z]{3})\b/im], normalize: code },
  { fieldKey: 'invoice_number', valueType: 'text', patterns: [/Invoice number\s*:\s*([A-Z0-9][A-Z0-9-]*)/i], normalize: code },
  { fieldKey: 'vendor_name', valueType: 'text', patterns: [L('Vendor')], normalize: tidyName },
  { fieldKey: 'invoice_date', valueType: 'date', patterns: [L('Invoice date')], normalize: date },
  { fieldKey: 'due_date', valueType: 'date', patterns: [L('Due date')], normalize: date },
  { fieldKey: 'invoice_total', valueType: 'money', patterns: [L('Total due')], normalize: money },
];

export { quantity as normalizeQuantity, text as normalizeText };
