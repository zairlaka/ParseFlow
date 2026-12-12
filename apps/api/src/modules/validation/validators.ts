import { z } from 'zod';
import type { FieldValueType } from '@parseflow/shared';

/**
 * Zod schemas describe what a *valid normalised* value looks like for each value type.
 * A failing value keeps its raw text for the reviewer, but is marked invalid and is never
 * used in conflict comparisons.
 */
const isoDate = z.iso.date();

const schemas = {
  money: z.object({
    normalized: z.number().nonnegative().max(1_000_000_000),
    currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
  }),
  date: z.object({ normalized: isoDate }),
  percent: z.object({ normalized: z.number().min(0).max(100) }),
  number: z.object({ normalized: z.number().positive() }),
  duration: z.object({ normalized: z.number().int().positive().max(520) }),
  text: z.object({ normalized: z.string().trim().min(1).max(300) }),
} as const;

export interface ValidationResult {
  status: 'valid' | 'invalid' | 'unverified';
  issues: string[];
}

export function validateValue(
  valueType: FieldValueType,
  normalized: number | string | null,
  currency: string | null,
): ValidationResult {
  if (normalized === null) {
    return { status: 'invalid', issues: [messageFor(valueType, 'unparseable')] };
  }
  const candidate = valueType === 'money' ? { normalized, currency } : { normalized };
  const result = schemas[valueType === 'number' ? 'number' : valueType].safeParse(candidate);
  if (!result.success) {
    return { status: 'invalid', issues: result.error.issues.map((i) => messageFor(valueType, i.code)) };
  }
  if (valueType === 'money' && currency === null) {
    return { status: 'unverified', issues: ['Currency is not stated next to this amount.'] };
  }
  return { status: 'valid', issues: [] };
}

function messageFor(valueType: FieldValueType, code: string): string {
  if (code === 'unparseable') {
    return valueType === 'date' ? 'Not a valid calendar date.' : `Could not read this ${valueType} value.`;
  }
  if (valueType === 'money') return 'Monetary value is out of range or negative.';
  if (valueType === 'date') return 'Date is not valid.';
  if (valueType === 'percent') return 'Percentage must be between 0 and 100.';
  return `Value failed validation (${code}).`;
}
