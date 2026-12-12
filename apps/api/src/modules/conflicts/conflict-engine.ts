import type { DocumentType, FieldValueType, FlagType, Severity, ConflictCandidate } from '@parseflow/shared';
import { fieldLabel } from '@parseflow/shared';
import { bigramSimilarity, canonicalCompanyName } from '../extraction/normalizers.js';
import { DOCUMENT_PROFILES, PROJECT_EXPECTED_FIELDS } from '../extraction/profiles.js';

/**
 * Cross-document comparison. Pure and deterministic: no database access, so every rule can
 * be unit-tested. The engine never chooses a winning value. Disagreement is reported with
 * every candidate so that a person decides.
 */

export const OCR_REVIEW_THRESHOLD = 0.85;
export const LOW_EXTRACTION_CONFIDENCE = 0.7;
const NAME_VARIANT_SIMILARITY = 0.8;
const NAME_FIELDS = new Set(['contractor_name', 'subcontractor_name', 'owner_name', 'client_name', 'vendor_name']);
const DATE_SEVERITY: Record<string, Severity> = { completion_date: 'high', start_date: 'medium' };
const SEVERITY_OVERRIDES: Record<string, Severity> = {
  contract_value: 'critical',
  original_budget: 'high',
  invoice_total: 'high',
  contract_number: 'high',
  invoice_number: 'high',
  material_quantity: 'high',
  effective_date: 'high',
  subcontractor_company_number: 'high',
};

export interface EngineDocument {
  id: string;
  name: string;
  type: DocumentType;
  /** False for documents without any extracted text. Missing checks are skipped for them. */
  hasText: boolean;
}

export interface EngineField {
  id: string;
  documentId: string;
  fieldKey: string;
  subject: string | null;
  valueType: FieldValueType;
  rawValue: string;
  normalizedValue: number | string | null;
  currency: string | null;
  unit: string | null;
  pageNumber: number | null;
  confidence: number;
  ocrConfidence: number | null;
  validationStatus: 'valid' | 'invalid' | 'unverified';
  validationIssues: string[];
}

export interface FlagDraft {
  dedupeKey: string;
  fieldKey: string;
  type: FlagType;
  severity: Severity;
  reason: string;
  candidates: ConflictCandidate[];
  documentIds: string[];
  fieldIds: string[];
}

export interface EngineInput {
  documents: EngineDocument[];
  fields: EngineField[];
}

const SEVERITY_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

/**
 * Grouping key. Company names group on their text, not their canonical form, so "Ltd" and "Limited"
 * stay distinct and reach the name-variant check, which decides whether they are a conflict.
 */
/** Stable grouping key: the field, plus its subject when it has one (e.g. "material_quantity|steel"). */
function groupKey(f: Pick<EngineField, 'fieldKey' | 'subject'>): string {
  return f.subject ? `${f.fieldKey}|${f.subject}` : f.fieldKey;
}

function valueKey(f: EngineField): string {
  if (f.normalizedValue === null) return `null:${f.rawValue}`;
  if (typeof f.normalizedValue === 'number') return `n:${String(f.normalizedValue)}`;
  return `s:${f.normalizedValue.toLowerCase()}`;
}

function candidateOf(f: EngineField, docName: Map<string, string>): ConflictCandidate {
  return {
    value: f.rawValue,
    normalizedValue: f.normalizedValue,
    documentId: f.documentId,
    document: docName.get(f.documentId) ?? 'Unknown document',
    page: f.pageNumber,
    extractedFieldId: f.id,
  };
}

function severityFor(fieldKey: string, fallback: Severity): Severity {
  return SEVERITY_OVERRIDES[fieldKey] ?? DATE_SEVERITY[fieldKey] ?? fallback;
}

/** Human-readable value for messages. Money is formatted from its normalised amount; dates are shown as ISO. */
function describe(f: EngineField): string {
  if (f.valueType === 'money' && typeof f.normalizedValue === 'number') {
    const amount = f.normalizedValue.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return f.currency ? `${f.currency} ${amount}` : amount;
  }
  if (f.valueType === 'date' && typeof f.normalizedValue === 'string') return f.normalizedValue;
  return f.rawValue;
}

export function detectFindings(input: EngineInput): FlagDraft[] {
  const docName = new Map(input.documents.map((d) => [d.id, d.name]));
  const drafts: FlagDraft[] = [];

  // 1. Invalid and low-confidence values. These are never used in comparisons below.
  const usable = input.fields.filter((f) => f.validationStatus !== 'invalid');
  for (const f of input.fields) {
    if (f.validationStatus === 'invalid') {
      drafts.push({
        dedupeKey: `invalid:${f.id}`,
        fieldKey: f.fieldKey,
        type: 'invalid',
        severity: 'medium',
        reason: `${fieldLabel(f.fieldKey)} "${f.rawValue}" in ${docName.get(f.documentId) ?? 'a document'} failed validation: ${f.validationIssues.join(' ') || 'value is not valid'}`,
        candidates: [candidateOf(f, docName)],
        documentIds: [f.documentId],
        fieldIds: [f.id],
      });
    }
    const lowOcr = f.ocrConfidence !== null && f.ocrConfidence < OCR_REVIEW_THRESHOLD;
    if (f.validationStatus !== 'invalid' && (f.confidence < LOW_EXTRACTION_CONFIDENCE || lowOcr)) {
      const why = lowOcr
        ? `OCR confidence for this text is ${String(Math.round((f.ocrConfidence ?? 0) * 100))}%, so the value may be misread`
        : `extraction confidence is ${String(Math.round(f.confidence * 100))}%`;
      drafts.push({
        dedupeKey: `low_confidence:${f.id}`,
        fieldKey: f.fieldKey,
        type: 'low_confidence',
        severity: 'low',
        reason: `${fieldLabel(f.fieldKey)} "${f.rawValue}" needs checking against the original: ${why}.`,
        candidates: [candidateOf(f, docName)],
        documentIds: [f.documentId],
        fieldIds: [f.id],
      });
    }
  }

  // 2. Group usable values by field and subject, then compare across and within documents.
  const groups = new Map<string, EngineField[]>();
  for (const f of usable) {
    const key = groupKey(f);
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }

  for (const [key, fields] of groups) {
    const fieldKey = fields[0]?.fieldKey ?? '';
    const subject = fields[0]?.subject ?? null;
    const subjectSuffix = subject ? ` (${subject})` : '';
    const distinct = new Map<string, EngineField[]>();
    for (const f of fields) distinct.set(valueKey(f), [...(distinct.get(valueKey(f)) ?? []), f]);
    if (distinct.size < 2) continue;

    const label = `${fieldLabel(fieldKey)}${subjectSuffix}`;
    const docsInvolved = [...new Set(fields.map((f) => f.documentId))];
    const candidates = fields.map((f) => candidateOf(f, docName));
    const fieldIds = fields.map((f) => f.id);
    const valueType = fields[0]?.valueType ?? 'text';

    if (valueType === 'money') {
      const currencies = [...new Set(fields.map((f) => f.currency).filter((c): c is string => c !== null))];
      if (currencies.length > 1) {
        drafts.push({
          dedupeKey: `currency_mismatch:${key}`,
          fieldKey,
          type: 'currency_mismatch',
          severity: severityFor(fieldKey, 'high'),
          reason: `${label} is stated in different currencies (${currencies.join(', ')}). No conversion policy is configured, so the values were not compared. Confirm which currency applies.`,
          candidates,
          documentIds: docsInvolved,
          fieldIds,
        });
        continue;
      }
    }

    if (valueType === 'date') {
      drafts.push({
        dedupeKey: `conflict:${key}`,
        fieldKey,
        type: 'date_inconsistency',
        severity: severityFor(fieldKey, 'medium'),
        reason: `Different ${label.toLowerCase()} values were found: ${[...new Set(fields.map(describe))].join(' vs ')}. Dates written in different formats were normalised before comparison. No date has been selected.`,
        candidates,
        documentIds: docsInvolved,
        fieldIds,
      });
      continue;
    }

    // Only stated units are compared. A missing unit is not a mismatch, and the value comparison below still runs.
    const statedUnits = [...new Set(fields.map((f) => f.unit).filter((u): u is string => !!u))];
    if (valueType === 'number' && statedUnits.length > 1) {
      drafts.push({
        dedupeKey: `unit_mismatch:${key}`,
        fieldKey,
        type: 'unit_mismatch',
        severity: severityFor(fieldKey, 'medium'),
        reason: `${label} is given in different units (${statedUnits.join(', ')}). Units were not converted, so the values were not compared.`,
        candidates,
        documentIds: docsInvolved,
        fieldIds,
      });
      continue;
    }

    if (NAME_FIELDS.has(fieldKey) && distinct.size >= 2) {
      const names = [...distinct.values()].map((g) => g[0]?.rawValue ?? '');
      const canon = [...distinct.values()].map((g) => canonicalCompanyName(g[0]?.normalizedValue as string));
      const similarity = Math.min(...canon.slice(1).map((c) => bigramSimilarity(canon[0] ?? '', c)));
      if (similarity >= NAME_VARIANT_SIMILARITY) {
        drafts.push({
          dedupeKey: `conflict:${key}`,
          fieldKey,
          type: 'conflict',
          severity: 'low',
          reason: `${label} appears as ${names.map((n) => `"${n}"`).join(' and ')}. These are probably the same company written differently. Confirm the legal name before relying on it.`,
          candidates,
          documentIds: docsInvolved,
          fieldIds,
        });
        continue;
      }
    }

    drafts.push({
      dedupeKey: `conflict:${key}`,
      fieldKey,
      type: 'conflict',
      severity: severityFor(fieldKey, valueType === 'money' ? 'high' : 'medium'),
      reason: `Different values for ${label.toLowerCase()} were extracted from ${String(docsInvolved.length)} document${docsInvolved.length === 1 ? '' : 's'}: ${[...new Set(fields.map(describe))].join(' vs ')}. No value has been selected; a reviewer must decide.`,
      candidates,
      documentIds: docsInvolved,
      fieldIds,
    });
  }

  // 3. Duplicate documents: the same invoice number appearing in more than one document.
  const byInvoice = new Map<string, EngineField[]>();
  for (const f of usable) {
    if (f.fieldKey !== 'invoice_number' || f.normalizedValue === null) continue;
    const k = String(f.normalizedValue);
    byInvoice.set(k, [...(byInvoice.get(k) ?? []), f]);
  }
  for (const [invoiceNo, fields] of byInvoice) {
    const docs = new Set(fields.map((f) => f.documentId));
    if (docs.size < 2) continue;
    drafts.push({
      dedupeKey: `duplicate_document:invoice_number:${invoiceNo}`,
      fieldKey: 'invoice_number',
      type: 'duplicate_document',
      severity: 'high',
      reason: `Invoice ${invoiceNo} appears in ${String(docs.size)} documents (${[...docs].map((d) => docName.get(d) ?? 'document').join(', ')}). It may be a duplicate invoice. Check whether it has been paid twice.`,
      candidates: fields.map((f) => candidateOf(f, docName)),
      documentIds: [...docs],
      fieldIds: fields.map((f) => f.id),
    });
  }

  // 4. Missing values: project-wide expectations, then per-document profile requirements.
  const presentKeys = new Set(usable.map((f) => f.fieldKey));
  if (input.documents.some((d) => d.hasText)) {
    for (const key of PROJECT_EXPECTED_FIELDS) {
      if (presentKeys.has(key)) continue;
      drafts.push({
        dedupeKey: `missing:${key}`,
        fieldKey: key,
        type: 'missing',
        severity: severityFor(key, 'medium'),
        reason: `${fieldLabel(key)} was not found in any uploaded document.`,
        candidates: [],
        documentIds: [],
        fieldIds: [],
      });
    }
  }
  for (const doc of input.documents) {
    const profile = DOCUMENT_PROFILES[doc.type];
    if (!profile || !doc.hasText) continue;
    for (const key of profile.required) {
      const present = usable.some((f) => f.documentId === doc.id && f.fieldKey === key);
      if (present) continue;
      drafts.push({
        dedupeKey: `missing:${key}:doc:${doc.id}`,
        fieldKey: key,
        type: 'missing',
        severity: severityFor(key, 'medium'),
        reason: `${fieldLabel(key)} is not stated in ${doc.name}, although a ${doc.type.replace(/_/g, ' ')} normally includes it.`,
        candidates: [],
        documentIds: [doc.id],
        fieldIds: [],
      });
    }
  }

  return drafts.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.dedupeKey.localeCompare(b.dedupeKey));
}
