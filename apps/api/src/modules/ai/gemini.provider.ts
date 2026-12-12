import { ApiError, type GoogleGenAI } from '@google/genai';
import type { AiCallResult, AiExtractionRequest, AiProvider } from './ai.types.js';
import { AI_OUTPUT_JSON_SCHEMA, AiOutputSchema, MAX_AI_OUTPUT_CHARS } from './ai.schema.js';
import { SYSTEM_PROMPT, buildExtractionUserMessage } from './prompts/index.js';

/** The part of the SDK client this provider uses. Tests pass a fake with the same shape. */
export type GeminiClient = Pick<GoogleGenAI, 'models'>;

export interface GeminiProviderOptions {
  client: GeminiClient;
  model: string;
  timeoutMs: number;
  maxOutputTokens?: number;
}

/**
 * Gemini adapter. The model receives the system prompt, the delimited untrusted document, no tools,
 * temperature 0, and a response schema. Its output is treated as untrusted until the schema and the
 * page verification both pass. Errors are mapped to codes; raw error text and document content are never returned.
 */
export function createGeminiProvider(opts: GeminiProviderOptions): AiProvider {
  return {
    name: 'gemini',
    model: opts.model,
    async extractFields(request: AiExtractionRequest): Promise<AiCallResult> {
      const { text } = buildExtractionUserMessage(request);
      const controller = new AbortController();
      const timer = setTimeout(() => {
        controller.abort();
      }, opts.timeoutMs);
      try {
        const response = await opts.client.models.generateContent({
          model: opts.model,
          contents: text,
          config: {
            systemInstruction: SYSTEM_PROMPT,
            responseMimeType: 'application/json',
            responseJsonSchema: AI_OUTPUT_JSON_SCHEMA,
            temperature: 0,
            maxOutputTokens: opts.maxOutputTokens ?? 2048,
            abortSignal: controller.signal,
          },
        });
        const raw = response.text ?? '';
        if (raw.length > MAX_AI_OUTPUT_CHARS) return { ok: false, errorCode: 'output_too_large' };
        let json: unknown;
        try {
          json = JSON.parse(raw);
        } catch {
          return { ok: false, errorCode: 'malformed_json' };
        }
        const parsed = AiOutputSchema.safeParse(json);
        if (!parsed.success) return { ok: false, errorCode: 'schema_invalid' };
        return {
          ok: true,
          fields: parsed.data.fields.map((f) => ({
            fieldKey: f.fieldKey,
            value: f.value,
            page: f.page,
            evidence: f.evidence,
            confidence: f.confidence,
          })),
          inputTokens: response.usageMetadata?.promptTokenCount ?? null,
          outputTokens: response.usageMetadata?.candidatesTokenCount ?? null,
        };
      } catch (error) {
        if (controller.signal.aborted) return { ok: false, errorCode: 'timeout' };
        if (error instanceof ApiError && error.status === 429) return { ok: false, errorCode: 'rate_limited' };
        return { ok: false, errorCode: 'provider_error' };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
