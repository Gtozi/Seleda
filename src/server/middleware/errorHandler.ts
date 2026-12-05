/**
 * Centralized Express Error Handling & Error Message Formatting
 *
 * Ensures every API error returns a consistent, human-readable JSON payload:
 *   { error: string, code: string, requestId?: string, details?: unknown }
 *
 * Translates raw PostgreSQL / PostgREST / Zod / body-parser errors into clear
 * messages without leaking internal SQL or stack traces in production.
 */

import type { NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import { ZodError } from 'zod';

export interface ApiErrorPayload {
  error: string;
  code: string;
  requestId?: string;
  details?: unknown;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(
    message: string,
    statusCode = 500,
    code = 'INTERNAL_ERROR',
    details?: unknown,
    isOperational = true,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

interface DbLikeError {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
  status?: number;
}

/**
 * Translate PostgreSQL / Supabase / PostgREST errors into clean HTTP status +
 * user-friendly messages. Returns null if the error is not a recognized DB error.
 */
export function formatDatabaseError(
  err: unknown,
): { statusCode: number; code: string; message: string } | null {
  if (!err || typeof err !== 'object') return null;
  const dbErr = err as DbLikeError;
  const pgCode = dbErr.code;

  switch (pgCode) {
    case '23505': // unique_violation
      return {
        statusCode: 409,
        code: 'DUPLICATE_RECORD',
        message: 'A record with these details already exists.',
      };
    case '23503': // foreign_key_violation
      return {
        statusCode: 409,
        code: 'REFERENCE_CONSTRAINT',
        message: 'This item cannot be saved or removed because it is linked to another record.',
      };
    case '23502': // not_null_violation
      return {
        statusCode: 400,
        code: 'MISSING_REQUIRED_FIELD',
        message: 'A required field is missing.',
      };
    case '22P02': // invalid_text_representation (e.g. bad UUID or integer)
      return {
        statusCode: 400,
        code: 'INVALID_FORMAT',
        message: 'One or more fields have an invalid format.',
      };
    case '23514': // check_violation
      return {
        statusCode: 400,
        code: 'VALIDATION_FAILED',
        message: 'One or more values are outside the allowed range.',
      };
    case '42501': // insufficient_privilege / RLS violation
      return {
        statusCode: 403,
        code: 'FORBIDDEN',
        message: 'You do not have permission to perform this action.',
      };
    case 'PGRST116': // PostgREST .single() 0 or >1 rows
      return {
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'The requested record was not found.',
      };
    case 'PGRST301': // JWT expired / invalid
      return {
        statusCode: 401,
        code: 'SESSION_EXPIRED',
        message: 'Your session has expired. Please sign in again.',
      };
    case '57014': // query_canceled / statement timeout
      return {
        statusCode: 504,
        code: 'REQUEST_TIMEOUT',
        message: 'The request took too long to complete. Please try again.',
      };
    default:
      return null;
  }
}

/**
 * Format a ZodError into a readable single-line summary plus structured field details.
 */
export function formatZodError(err: ZodError): {
  message: string;
  details: ReturnType<ZodError['flatten']>;
} {
  const flat = err.flatten();
  const issueParts = err.issues.slice(0, 4).map((issue) => {
    const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
    return `${path}${issue.message}`;
  });
  const suffix = err.issues.length > 4 ? ` (+${err.issues.length - 4} more)` : '';
  const message =
    issueParts.length > 0
      ? `Validation failed — ${issueParts.join('; ')}${suffix}`
      : 'Validation failed. Please check your input.';
  return { message, details: flat };
}

/**
 * Wrap async Express route handlers so thrown errors or rejected promises
 * automatically flow to `globalErrorHandler`.
 */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * Catch-all 404 handler for `/api/*` so unknown API endpoints return JSON
 * instead of falling through to the Vite SPA HTML fallback.
 */
export function apiNotFoundHandler(req: Request, res: Response) {
  res.status(404).json({
    error: `API endpoint not found: ${req.method} ${req.originalUrl.split('?')[0]}`,
    code: 'ENDPOINT_NOT_FOUND',
  });
}

/**
 * Global Express error-handling middleware.
 */
export function globalErrorHandler(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
) {
  if (res.headersSent) {
    return next(err);
  }

  const requestId =
    (req.headers['x-request-id'] as string | undefined) ||
    crypto.randomBytes(4).toString('hex');
  const isProd = process.env.NODE_ENV === 'production';

  // 1. Express body-parser JSON syntax error
  if (
    err instanceof SyntaxError &&
    typeof (err as { status?: number }).status === 'number' &&
    (err as { status?: number }).status === 400 &&
    'body' in err
  ) {
    return res.status(400).json({
      error: 'Invalid JSON in request body. Please check your input.',
      code: 'INVALID_JSON',
      requestId,
    });
  }

  // 2. Express payload too large
  if (err && typeof err === 'object' && (err as { type?: string }).type === 'entity.too.large') {
    return res.status(413).json({
      error: 'Request payload is too large (maximum 10 MB).',
      code: 'PAYLOAD_TOO_LARGE',
      requestId,
    });
  }

  // 3. Zod validation error
  if (err instanceof ZodError) {
    const { message, details } = formatZodError(err);
    return res.status(400).json({
      error: message,
      code: 'VALIDATION_FAILED',
      details,
      requestId,
    });
  }

  // 4. Explicit AppError
  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      console.error(`[API_ERROR ${requestId}] ${req.method} ${req.originalUrl}:`, err);
    }
    const payload: ApiErrorPayload = {
      error: err.message,
      code: err.code,
      requestId,
    };
    if (err.details !== undefined) payload.details = err.details;
    return res.status(err.statusCode).json(payload);
  }

  // 5. Database / Supabase error
  const dbFormatted = formatDatabaseError(err);
  if (dbFormatted) {
    console.warn(
      `[DB_ERROR ${requestId}] ${req.method} ${req.originalUrl} (${dbFormatted.code}):`,
      (err as DbLikeError).message || err,
    );
    return res.status(dbFormatted.statusCode).json({
      error: dbFormatted.message,
      code: dbFormatted.code,
      requestId,
    });
  }

  // 6. Unexpected error
  const rawMessage = err instanceof Error ? err.message : 'An unexpected server error occurred.';
  console.error(`[UNHANDLED_ERROR ${requestId}] ${req.method} ${req.originalUrl}:`, err);

  return res.status(500).json({
    error: isProd
      ? `An unexpected error occurred. Please try again or contact support (Ref: ${requestId}).`
      : rawMessage || 'An unexpected server error occurred.',
    code: 'INTERNAL_ERROR',
    requestId,
  });
}
