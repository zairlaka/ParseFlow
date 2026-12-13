import { z } from 'zod';
import { FIELD_KEYS } from './fields.js';

// ---- Enumerations (mirror the Prisma enums; kept as string literals so the
// web bundle does not depend on the generated Prisma client).

export const DOCUMENT_STATUSES = [
  'uploaded',
  'queued',
  'processing',
  'completed',
  'completed_with_warnings',
  'failed',
  'needs_review',
] as const;
export const DocumentStatusSchema = z.enum(DOCUMENT_STATUSES);
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;

export const DOCUMENT_TYPES = [
  'construction_contract',
  'project_proposal',
  'subcontractor_agreement',
  'purchase_order',
  'work_order',
  'invoice',
  'material_schedule',
  'bill_of_quantities',
  'architectural_specification',
  'project_budget',
  'construction_schedule',
  'change_order',
  'site_report',
  'unknown',
] as const;
export const DocumentTypeSchema = z.enum(DOCUMENT_TYPES);
export type DocumentType = z.infer<typeof DocumentTypeSchema>;

export const FLAG_TYPES = [
  'missing',
  'conflict',
  'invalid',
  'low_confidence',
  'duplicate_document',
  'unit_mismatch',
  'date_inconsistency',
  'currency_mismatch',
] as const;
export const FlagTypeSchema = z.enum(FLAG_TYPES);
export type FlagType = z.infer<typeof FlagTypeSchema>;

export const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export const SeveritySchema = z.enum(SEVERITIES);
export type Severity = z.infer<typeof SeveritySchema>;

export const FLAG_STATUSES = ['open', 'deferred', 'resolved'] as const;
export const FlagStatusSchema = z.enum(FLAG_STATUSES);
export type FlagStatus = z.infer<typeof FlagStatusSchema>;

export const AI_MODES = ['disabled', 'fallback', 'enhanced'] as const;
export const AiModeSchema = z.enum(AI_MODES);
export type AiMode = z.infer<typeof AiModeSchema>;

// ---- Projects

export const ProjectCreateSchema = z.object({
  name: z.string().trim().min(1, 'Project name is required').max(160),
  projectNumber: z.string().trim().max(60).optional(),
  location: z.string().trim().max(200).optional(),
  description: z.string().trim().max(2000).optional(),
});
export type ProjectCreate = z.infer<typeof ProjectCreateSchema>;

export const ProjectSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  projectNumber: z.string().nullable(),
  location: z.string().nullable(),
  description: z.string().nullable(),
  aiMode: AiModeSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Project = z.infer<typeof ProjectSchema>;

// ---- Documents

export const DocumentPageSchema = z.object({
  pageNumber: z.number().int(),
  text: z.string(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  parserName: z.string(),
  ocrEngine: z.string().nullable(),
  ocrApplied: z.boolean(),
  ocrConfidence: z.number().nullable(),
});
export type DocumentPage = z.infer<typeof DocumentPageSchema>;

export const DocumentSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  originalFilename: z.string(),
  mimeType: z.string(),
  extension: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string().length(64),
  documentType: DocumentTypeSchema.nullable(),
  status: DocumentStatusSchema,
  pageCount: z.number().int().nonnegative().nullable(),
  parserName: z.string().nullable(),
  ocrEngine: z.string().nullable(),
  errorMessage: z.string().nullable(),
  /** Reviewer corrections on this file's values. While above zero, the file cannot be reprocessed. */
  reviewerCorrections: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Document = z.infer<typeof DocumentSchema>;

/** The most recent AI step for one document: what it did, and why when it did nothing. */
export const AiRunSchema = z.object({
  documentId: z.uuid(),
  status: z.enum(['succeeded', 'skipped', 'failed', 'timeout', 'rate_limited', 'invalid_output']),
  note: z.string().nullable(),
  requested: z.number().int().nullable(),
  accepted: z.number().int().nullable(),
  rejected: z.number().int().nullable(),
  /** Field keys the model was asked for, so the reviewer can see which values were sought. */
  requestedFields: z.array(z.string()).nullable(),
  createdAt: z.string(),
});
export type AiRun = z.infer<typeof AiRunSchema>;

export const DuplicateResponseSchema = z.object({
  error: z.literal('duplicate_document'),
  existingDocumentId: z.uuid(),
});

// ---- Extracted fields and evidence

export const EvidenceSourceSchema = z.object({
  documentId: z.uuid(),
  documentName: z.string(),
  page: z.number().int().positive().nullable(),
  evidence: z.string().nullable(),
});
export type EvidenceSource = z.infer<typeof EvidenceSourceSchema>;

export const ExtractedFieldSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  documentId: z.uuid(),
  fieldKey: z.enum(FIELD_KEYS as [string, ...string[]]),
  rawValue: z.string(),
  normalizedValue: z.unknown().nullable(),
  currency: z.string().nullable(),
  unit: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  method: z.enum(['deterministic', 'ai']),
  validationStatus: z.enum(['valid', 'invalid', 'unverified']),
  validationIssues: z.array(z.string()),
  source: EvidenceSourceSchema,
  correctedValue: z.string().nullable(),
  createdAt: z.string(),
});
export type ExtractedField = z.infer<typeof ExtractedFieldSchema>;

// ---- Review

export const ConflictCandidateSchema = z.object({
  value: z.string(),
  normalizedValue: z.unknown().nullable(),
  documentId: z.uuid(),
  document: z.string(),
  page: z.number().int().positive().nullable(),
  extractedFieldId: z.uuid().nullable(),
});
export type ConflictCandidate = z.infer<typeof ConflictCandidateSchema>;

export const ReviewFlagSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  fieldKey: z.string(),
  type: FlagTypeSchema,
  severity: SeveritySchema,
  status: FlagStatusSchema,
  reason: z.string(),
  candidates: z.array(ConflictCandidateSchema),
  documentIds: z.array(z.uuid()),
  resolutionNote: z.string().nullable(),
  resolvedBy: z.string().nullable(),
  resolvedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ReviewFlag = z.infer<typeof ReviewFlagSchema>;

export const ResolveFlagSchema = z.object({
  note: z.string().trim().min(3, 'Add a short note explaining the decision').max(2000),
  /** Optional correction to apply to a field the reviewer chose as correct. */
  correction: z
    .object({
      extractedFieldId: z.uuid(),
      correctedValue: z.string().trim().min(1).max(500),
      reason: z.string().trim().max(500).optional(),
    })
    .optional(),
});
export type ResolveFlag = z.infer<typeof ResolveFlagSchema>;

/**
 * Moves a finding between the states that are not "resolved": back to open, or to deferred while information is
 * awaited. Resolving is a decision with its own rules, so it stays on ResolveFlagSchema.
 */
export const ChangeFlagStatusSchema = z.object({
  status: z.enum(['open', 'deferred']),
  note: z.string().trim().min(3, 'Say why the finding is changing state').max(2000),
});
export type ChangeFlagStatus = z.infer<typeof ChangeFlagStatusSchema>;

export const ReviewNoteSchema = z.object({
  body: z.string().trim().min(1, 'Note cannot be empty').max(2000),
});

// ---- Settings (non-secret). The API key is never part of these shapes.

export const AiSettingsSchema = z.object({
  enabled: z.boolean(),
  mode: AiModeSchema,
  model: z.string().min(1).max(120),
  fallbackOnTimeout: z.boolean(),
});
export type AiSettings = z.infer<typeof AiSettingsSchema>;

export const SettingsViewSchema = z.object({
  storageProvider: z.enum(['local', 's3']),
  ai: AiSettingsSchema,
  /** True when the server has a Gemini key. The key itself is never sent. */
  aiConfigured: z.boolean(),
  aiUnavailableReason: z.string().nullable(),
  ocr: z.object({
    provider: z.string(),
    model: z.string(),
    backend: z.enum(['ocria-nano', 'tesseract', 'none']),
    ocrEnabled: z.boolean(),
  }),
  processing: z.object({
    mode: z.enum(['sequential', 'bullmq']),
    maxFileSizeMb: z.number(),
    maxFilesPerUpload: z.number(),
  }),
});
export type SettingsView = z.infer<typeof SettingsViewSchema>;

export const AiSettingsPatchSchema = AiSettingsSchema.partial();
export type AiSettingsPatch = z.infer<typeof AiSettingsPatchSchema>;

// ---- Generic error envelope returned by the API.

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

/** Data administration: reset and sample loading. Available only when the server sets ALLOW_DATA_ADMIN=true. */
export const DataAdminStatusSchema = z.object({
  enabled: z.boolean(),
  projects: z.number().int().nonnegative(),
  documents: z.number().int().nonnegative(),
  sampleFiles: z.number().int().nonnegative(),
  sampleProjectExists: z.boolean(),
});
export type DataAdminStatus = z.infer<typeof DataAdminStatusSchema>;

/** The user must type the exact phrase, so a stray click cannot wipe the data. */
export const DataAdminConfirmSchema = z.object({ confirm: z.string() });
export const DATA_RESET_PHRASE = 'RESET';
export const DATA_SEED_PHRASE = 'LOAD SAMPLES';
