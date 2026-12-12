import { z } from 'zod';
import { FIELD_KEYS, type FieldKey } from '@parseflow/shared';

/** Maximum number of fields the model may return in one response. */
export const MAX_AI_FIELDS = 30;
/** Maximum characters of model output accepted before parsing. Protects against runaway responses. */
export const MAX_AI_OUTPUT_CHARS = 20_000;

/** Zod schema for the parsed model output. Validation happens before any value is considered. */
export const AiOutputSchema = z.object({
  fields: z
    .array(
      z.object({
        fieldKey: z.string().refine((k): k is FieldKey => (FIELD_KEYS as readonly string[]).includes(k), 'unknown field key'),
        value: z.string().trim().min(1).max(200),
        page: z.number().int().min(1).max(10_000),
        evidence: z.string().trim().min(1).max(400),
        confidence: z.number().min(0).max(1),
      }),
    )
    .max(MAX_AI_FIELDS),
});

/** JSON Schema sent to Gemini as the response schema, so the model is asked for the same shape. */
export const AI_OUTPUT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    fields: {
      type: 'array',
      maxItems: MAX_AI_FIELDS,
      items: {
        type: 'object',
        properties: {
          fieldKey: { type: 'string' },
          value: { type: 'string' },
          page: { type: 'integer' },
          evidence: { type: 'string' },
          confidence: { type: 'number' },
        },
        required: ['fieldKey', 'value', 'page', 'evidence', 'confidence'],
      },
    },
  },
  required: ['fields'],
} as const;
