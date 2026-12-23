import type { ErrorCode } from '@conote/shared';

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  TOKEN_EXPIRED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

/** An error that maps directly to an API error response. */
export class HttpError extends Error {
  readonly statusCode: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.statusCode = STATUS[code];
  }
}

export const notFound = (what = 'Resource') => new HttpError('NOT_FOUND', `${what} not found`);
export const forbidden = (message = 'You do not have access to this') =>
  new HttpError('FORBIDDEN', message);
export const badRequest = (message: string) => new HttpError('VALIDATION_ERROR', message);
export const conflict = (message: string) => new HttpError('CONFLICT', message);
export const unauthorized = (message = 'Please log in') => new HttpError('UNAUTHORIZED', message);
