import type { z } from 'zod';
import { ApiErrorSchema } from '@parseflow/shared';

/**
 * Typed API client. Responses are validated with Zod at the boundary, so a
 * malformed or unexpected payload fails loudly instead of rendering wrong data.
 */
export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

interface RequestOptions<TBody> {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: TBody;
  adminToken?: string;
  userEmail?: string;
}

export async function apiRequest<T extends z.ZodType>(
  path: string,
  schema: T,
  options: RequestOptions<unknown> = {},
): Promise<z.infer<T>> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.adminToken) headers.Authorization = `Bearer ${options.adminToken}`;
  if (options.userEmail) headers['X-User-Email'] = options.userEmail;

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = ApiErrorSchema.safeParse(json);
    if (parsed.success) {
      throw new ApiRequestError(res.status, parsed.data.error.code, parsed.data.error.message, parsed.data.error.details);
    }
    throw new ApiRequestError(res.status, 'http_error', `Request failed with status ${String(res.status)}`);
  }
  const payload = (json as { data?: unknown } | null)?.data;
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new ApiRequestError(res.status, 'invalid_response', 'The server returned an unexpected response');
  }
  return parsed.data;
}
