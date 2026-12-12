import type { Db } from '../../db/client.js';
import type { Logger } from '../../common/logger.js';
import { FIELD_KEYS, type FieldKey } from '@parseflow/shared';
import { DOCUMENT_PROFILES, PROJECT_EXPECTED_FIELDS } from '../extraction/profiles.js';
import { FIELD_RULES } from '../extraction/field-rules.js';
import { validateValue } from '../validation/validators.js';
import { valueTypeOf, type ConflictsService } from '../conflicts/conflicts.service.js';
import type { SettingsService } from '../settings/settings.service.js';
import type { AiErrorCode, AiMode, AiProvider } from './ai.types.js';
import { verifyAiFields } from './verify.js';
import { PROMPT_VERSION } from './prompts/index.js';

/** Model-reported confidence is capped. An AI value is always lower than a rule-based one and always needs review. */
export const AI_CONFIDENCE_CAP = 0.6;

/** Fields whose meaning depends on the subject (main contract vs subcontract). The model is not asked about them. */
const SUBJECT_SCOPED = new Set(['contract_value', 'contract_number', 'retention_percentage', 'payment_terms']);

type AiCallStatus = 'succeeded' | 'skipped' | 'failed' | 'timeout' | 'rate_limited' | 'invalid_output';

const STATUS_FOR: Record<AiErrorCode, AiCallStatus> = {
  timeout: 'timeout',
  rate_limited: 'rate_limited',
  malformed_json: 'invalid_output',
  schema_invalid: 'invalid_output',
  output_too_large: 'invalid_output',
  provider_error: 'failed',
};

export interface AiEnrichmentResult {
  status: AiCallStatus;
  targets: FieldKey[];
  accepted: number;
  rejected: number;
}

export interface AiEnrichmentService {
  enrichDocument(documentId: string): Promise<AiEnrichmentResult>;
}

/**
 * Chooses which fields to ask for. Fallback asks only for fields the document's profile requires and rules
 * did not find. Enhanced also asks for project-level expected fields missing from this document.
 * Invalid values count as missing, so the model may supply the correct one; the invalid one stays for review.
 */
export function targetFieldsFor(input: { mode: Exclude<AiMode, 'disabled'>; documentType: string; presentKeys: ReadonlySet<string> }): FieldKey[] {
  const required = DOCUMENT_PROFILES[input.documentType as keyof typeof DOCUMENT_PROFILES]?.required ?? [];
  const wanted = input.mode === 'enhanced' ? [...required, ...PROJECT_EXPECTED_FIELDS] : [...required];
  const out: FieldKey[] = [];
  for (const key of wanted) {
    if (input.presentKeys.has(key) || SUBJECT_SCOPED.has(key) || out.includes(key)) continue;
    if (!(FIELD_KEYS as readonly string[]).includes(key)) continue;
    out.push(key);
  }
  return out;
}

export function createAiEnrichmentService(deps: {
  db: Db;
  provider: AiProvider | null;
  settings: SettingsService;
  conflicts: ConflictsService;
  logger: Logger;
}): AiEnrichmentService {
  const { db, provider, settings, conflicts, logger } = deps;

  /** Effective mode: disabled without a provider or with AI switched off; otherwise the project override, else the global mode. */
  async function modeFor(projectId: string): Promise<AiMode> {
    if (!provider) return 'disabled';
    const ai = await settings.effectiveAi();
    if (!ai.enabled) return 'disabled';
    const project = await db.project.findUnique({ where: { id: projectId }, select: { aiMode: true } });
    const override = project?.aiMode;
    if (override === 'disabled' || override === 'fallback' || override === 'enhanced') return override;
    return ai.mode;
  }

  async function logCall(input: {
    projectId: string;
    documentId: string;
    status: AiCallStatus;
    errorCode?: AiErrorCode;
    inputTokens?: number | null;
    outputTokens?: number | null;
    durationMs: number;
    requested?: number;
    accepted?: number;
    rejected?: number;
    rejectionReasons?: Record<string, number>;
    requestedFields?: string[];
    note?: string;
  }): Promise<void> {
    const model = provider?.model ?? (await settings.effectiveAi()).model;
    await db.aiProcessingLog.create({
      data: {
        projectId: input.projectId,
        documentId: input.documentId,
        purpose: 'extraction',
        provider: provider?.name ?? 'none',
        model,
        promptVersion: PROMPT_VERSION,
        status: input.status,
        inputTokens: input.inputTokens ?? null,
        outputTokens: input.outputTokens ?? null,
        durationMs: input.durationMs,
        errorCode: input.errorCode ?? null,
        requestedCount: input.requested ?? null,
        acceptedCount: input.accepted ?? null,
        rejectedCount: input.rejected ?? null,
        rejectionReasons: input.rejectionReasons ?? undefined,
        requestedFields: input.requestedFields ?? undefined,
        note: input.note ?? null,
      },
    });
  }

  return {
    async enrichDocument(documentId) {
      const doc = await db.document.findUniqueOrThrow({
        where: { id: documentId },
        include: { pages: { orderBy: { pageNumber: 'asc' } } },
      });
      // Every run leaves a row, so a reviewer can see why AI added nothing. The note never includes document text.
      const skip = async (note: string, targets: FieldKey[] = []): Promise<AiEnrichmentResult> => {
        await logCall({ projectId: doc.projectId, documentId, status: 'skipped', durationMs: 0, requested: targets.length, requestedFields: targets, accepted: 0, rejected: 0, note });
        return { status: 'skipped', targets, accepted: 0, rejected: 0 };
      };

      if (!provider) return skip('No Gemini API key is set on the server');
      const mode = await modeFor(doc.projectId);
      if (mode === 'disabled') return skip('AI is off for this project or the server');

      const usable = doc.pages.filter((p) => p.text.trim().length > 0);
      if (usable.length === 0) return skip('No page has readable text to send');

      const existing = await db.extractedField.findMany({
        where: { documentId, validationStatus: { in: ['valid', 'unverified'] } },
        select: { fieldKey: true },
      });
      const targets = targetFieldsFor({
        mode,
        documentType: doc.documentType ?? 'unknown',
        presentKeys: new Set(existing.map((f) => f.fieldKey)),
      });
      if (targets.length === 0) return skip('The rules already found every field this mode asks for', targets);

      const pages = usable.map((p) => ({ pageNumber: p.pageNumber, text: p.text }));
      const started = Date.now();
      const result = await provider.extractFields({ documentType: doc.documentType ?? 'unknown', pages, targetFields: targets });
      const durationMs = Date.now() - started;

      if (!result.ok) {
        const status = STATUS_FOR[result.errorCode];
        await logCall({ projectId: doc.projectId, documentId, status, errorCode: result.errorCode, durationMs, requested: targets.length, requestedFields: targets, accepted: 0, rejected: 0, note: 'The model call failed. Rule-based values are unchanged' });
        logger.warn('ai_extraction_unavailable', { documentId, errorCode: result.errorCode });
        // The deterministic result stands. An AI failure never removes or changes a rule-based value.
        return { status, targets, accepted: 0, rejected: 0 };
      }

      const verification = verifyAiFields(result.fields, pages, new Set<string>(targets));
      const ocrByPage = new Map(doc.pages.map((p) => [p.pageNumber, p.ocrApplied ? p.ocrConfidence : null]));

      await db.extractedField.createMany({
        data: verification.accepted.map((f) => {
          const rule = FIELD_RULES.find((r) => r.fieldKey === f.fieldKey && !r.subject);
          const norm = rule?.normalize(f.value) ?? null;
          const valueType = valueTypeOf(f.fieldKey);
          const validation = validateValue(valueType, norm?.normalized ?? null, norm?.currency ?? null);
          return {
            projectId: doc.projectId,
            documentId,
            fieldKey: f.fieldKey,
            subject: null,
            rawValue: norm?.raw ?? f.value,
            normalizedValue: norm?.normalized ?? undefined,
            currency: norm?.currency ?? null,
            unit: norm?.unit ?? null,
            pageNumber: f.page,
            evidence: f.evidence.slice(0, 500),
            confidence: Math.min(f.confidence, AI_CONFIDENCE_CAP),
            ocrConfidence: ocrByPage.get(f.page) ?? null,
            method: 'ai' as const,
            validationStatus: validation.status,
            validationIssues: validation.issues.length > 0 ? validation.issues : undefined,
            extractorVersion: `ai:${PROMPT_VERSION}`,
          };
        }),
      });

      // Counts of rejections by reason only. Never the rejected text.
      const reasons = verification.rejected.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.reason]: (acc[r.reason] ?? 0) + 1 }), {});
      await logCall({
        projectId: doc.projectId,
        documentId,
        status: 'succeeded',
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        durationMs,
        requested: targets.length, requestedFields: targets,
        accepted: verification.accepted.length,
        rejected: verification.rejected.length,
        rejectionReasons: reasons,
      });
      logger.info('ai_extraction_completed', { documentId, accepted: verification.accepted.length, rejected: verification.rejected.length, reasons });
      await conflicts.recomputeProject(doc.projectId);
      return { status: 'succeeded', targets, accepted: verification.accepted.length, rejected: verification.rejected.length };
    },
  };
}
