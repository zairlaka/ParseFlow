// Application errors carry a stable machine-readable code and a safe, user-facing
// message. Anything that is not an AppError is reported as a generic 500 so that
// stack traces and internal details never reach the client.

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const errors = {
  badRequest: (message: string, details?: unknown) => new AppError(400, 'bad_request', message, details),
  validation: (message: string, details?: unknown) => new AppError(422, 'validation_failed', message, details),
  unauthorized: (message = 'Authentication required') => new AppError(401, 'unauthorized', message),
  forbidden: (message = 'You do not have permission to perform this action') => new AppError(403, 'forbidden', message),
  notFound: (what: string) => new AppError(404, 'not_found', `${what} was not found`),
  conflict: (message: string, details?: unknown) => new AppError(409, 'conflict', message, details),
  payloadTooLarge: (message: string) => new AppError(413, 'payload_too_large', message),
  unsupportedMedia: (message: string) => new AppError(415, 'unsupported_media_type', message),
  tooManyRequests: (message = 'Too many requests, please try again shortly') => new AppError(429, 'rate_limited', message),
  serviceUnavailable: (message: string) => new AppError(503, 'service_unavailable', message),
};
