import type { FieldKey } from '@parseflow/shared';

export type AiMode = 'disabled' | 'fallback' | 'enhanced';

/** Why a model call did not produce usable output. Maps to AiCallStatus in the processing log. */
export type AiErrorCode = 'timeout' | 'rate_limited' | 'malformed_json' | 'schema_invalid' | 'output_too_large' | 'provider_error';

export interface AiPage {
  pageNumber: number;
  text: string;
}

export interface AiExtractionRequest {
  documentType: string;
  pages: AiPage[];
  /** The only fields the model may report. Anything else in its output is rejected. */
  targetFields: FieldKey[];
}

/** A field as the model reported it, before verification. Never trusted until verified against the page. */
export interface RawAiField {
  fieldKey: string;
  value: string;
  page: number;
  evidence: string;
  confidence: number;
}

export type AiCallResult =
  | { ok: true; fields: RawAiField[]; inputTokens: number | null; outputTokens: number | null }
  | { ok: false; errorCode: AiErrorCode };

export interface AiProvider {
  readonly name: string;
  readonly model: string;
  extractFields(request: AiExtractionRequest): Promise<AiCallResult>;
}
