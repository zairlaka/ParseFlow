import { z } from 'zod';
import { DocumentSchema, ReviewFlagSchema } from '@parseflow/shared';

/** Field row as the API returns it: the original extraction plus any reviewer correction. Originals are never replaced. */
export const FieldRowSchema = z.object({
  id: z.uuid(),
  documentId: z.uuid(),
  document: z.string(),
  fieldKey: z.string(),
  subject: z.string().nullable(),
  rawValue: z.string(),
  normalizedValue: z.unknown().nullable(),
  currency: z.string().nullable(),
  unit: z.string().nullable(),
  pageNumber: z.number().int().nullable(),
  confidence: z.number(),
  ocrConfidence: z.number().nullable(),
  method: z.enum(['deterministic', 'ai']),
  validationStatus: z.enum(['valid', 'invalid', 'unverified']),
  validationIssues: z.array(z.string()),
  correction: z.object({ correctedValue: z.string(), reason: z.string().nullable(), createdAt: z.string() }).nullable(),
  effectiveValue: z.string(),
});
export type FieldRow = z.infer<typeof FieldRowSchema>;

export const NoteSchema = z.object({
  id: z.uuid(),
  body: z.string(),
  author: z.string().nullable(),
  createdAt: z.string(),
});
export type Note = z.infer<typeof NoteSchema>;

export const FlagDetailSchema = ReviewFlagSchema.extend({ notes: z.array(NoteSchema) });
export type FlagDetail = z.infer<typeof FlagDetailSchema>;

export const FlagListSchema = z.array(ReviewFlagSchema);
export const DocumentListSchema = z.array(DocumentSchema);

export const ActivityEventSchema = z.object({
  id: z.uuid(),
  actor: z.string(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string().nullable(),
  metadata: z.unknown().nullable(),
  createdAt: z.string(),
});
export const ActivityListSchema = z.array(ActivityEventSchema);

export const UploadItemSchema = z.discriminatedUnion('status', [
  z.object({ filename: z.string(), status: z.literal('accepted'), document: DocumentSchema }),
  z.object({ filename: z.string(), status: z.literal('duplicate'), existingDocumentId: z.uuid(), message: z.string() }),
  z.object({ filename: z.string(), status: z.literal('rejected'), rejection: z.object({ code: z.string(), message: z.string() }) }),
]);
export type UploadItem = z.infer<typeof UploadItemSchema>;
