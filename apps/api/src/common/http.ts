import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';
import { AppError, errors } from './errors.js';
import type { Logger } from './logger.js';

/** Parses a request part with Zod and converts failures into a 422 with field paths. */
export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw errors.validation(
      'The request is not valid',
      result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return result.data;
}

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(errors.notFound('Endpoint'));
}

/** Central error handler: safe JSON envelope, no stack traces or internals. */
export function errorHandler(logger: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    if (err instanceof AppError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
      return;
    }
    // Body-parser / multer errors come with a `type` or `code` we translate, never echo raw.
    const maybe = err as { type?: string; code?: string; status?: number; message?: string };
    if (maybe.type === 'entity.parse.failed') {
      res.status(400).json({ error: { code: 'bad_request', message: 'Request body is not valid JSON' } });
      return;
    }
    if (maybe.type === 'entity.too.large') {
      res.status(413).json({ error: { code: 'payload_too_large', message: 'Request body is too large' } });
      return;
    }
    logger.error('unhandled_error', { path: req.path, method: req.method, error: err });
    res.status(500).json({ error: { code: 'internal_error', message: 'An unexpected error occurred. The incident has been logged.' } });
  };
}
