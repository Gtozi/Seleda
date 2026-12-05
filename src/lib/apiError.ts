/**
 * Frontend API Error Parsing & Formatting Utilities
 *
 * Normalizes HTTP responses, JSON error payloads, Zod validation details,
 * and network failures into clear, user-friendly error messages.
 */

export interface ParsedApiError {
  message: string;
  code?: string;
  status?: number;
  requestId?: string;
  details?: unknown;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly requestId?: string;
  public readonly details?: unknown;

  constructor(parsed: ParsedApiError) {
    super(parsed.message);
    this.name = 'ApiClientError';
    this.status = parsed.status ?? 0;
    this.code = parsed.code;
    this.requestId = parsed.requestId;
    this.details = parsed.details;
    Object.setPrototypeOf(this, ApiClientError.prototype);
  }
}

const STATUS_FALLBACKS: Record<number, string> = {
  400: 'Please check your input and try again.',
  401: 'Your session has expired or you are not signed in.',
  403: 'You do not have permission to perform this action.',
  404: 'The requested item or endpoint could not be found.',
  409: 'This action conflicts with an existing record.',
  413: 'The uploaded data is too large.',
  422: 'The submitted data could not be processed.',
  429: 'Too many requests. Please wait a moment and try again.',
  500: 'An unexpected server error occurred. Please try again.',
  502: 'The server is temporarily unreachable (502). Please try again.',
  503: 'The service is temporarily unavailable (503). Please try again shortly.',
  504: 'The request timed out (504). Please try again.',
};

function formatValidationDetails(details: unknown): string | null {
  if (!details || typeof details !== 'object') return null;
  const d = details as {
    fieldErrors?: Record<string, string[] | undefined>;
    formErrors?: string[];
  };

  const parts: string[] = [];
  if (Array.isArray(d.formErrors)) {
    for (const msg of d.formErrors) {
      if (msg) parts.push(msg);
    }
  }
  if (d.fieldErrors && typeof d.fieldErrors === 'object') {
    for (const [field, msgs] of Object.entries(d.fieldErrors)) {
      if (Array.isArray(msgs) && msgs.length > 0) {
        parts.push(`${field}: ${msgs[0]}`);
      }
    }
  }
  return parts.length > 0 ? parts.slice(0, 3).join('; ') : null;
}

/**
 * Safely parse an error Response into a user-friendly ParsedApiError.
 * Handles JSON, non-JSON HTML error pages (502/503/404), and empty bodies.
 */
export async function parseApiError(
  response: Response,
  fallbackMessage?: string,
): Promise<ParsedApiError> {
  const status = response.status;
  const defaultMsg =
    fallbackMessage ||
    STATUS_FALLBACKS[status] ||
    `Request failed (${status}). Please try again.`;

  try {
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { message: defaultMsg, status };
    }

    const data = await response.json();
    if (!data || typeof data !== 'object') {
      return { message: defaultMsg, status };
    }

    const rawMsg =
      (typeof data.error === 'string' && data.error.trim()) ||
      (typeof data.message === 'string' && data.message.trim()) ||
      '';

    const detailSummary = formatValidationDetails(data.details);
    let message = rawMsg || defaultMsg;

    // If the server only returned generic "Validation failed", append field details
    if (rawMsg.toLowerCase() === 'validation failed' && detailSummary) {
      message = `Validation failed — ${detailSummary}`;
    }

    if (typeof data.requestId === 'string' && status >= 500 && !message.includes(data.requestId)) {
      message = `${message} (Ref: ${data.requestId})`;
    }

    return {
      message,
      code: typeof data.code === 'string' ? data.code : undefined,
      status,
      requestId: typeof data.requestId === 'string' ? data.requestId : undefined,
      details: data.details,
    };
  } catch {
    return { message: defaultMsg, status };
  }
}

/**
 * Extract a clean, human-readable error message from any thrown value.
 */
export function extractErrorMessage(
  err: unknown,
  fallback = 'Something went wrong. Please try again.',
): string {
  if (!err) return fallback;
  if (typeof err === 'string') return err.trim() || fallback;
  if (err instanceof ApiClientError) return err.message || fallback;

  if (err instanceof TypeError && /fetch|network/i.test(err.message)) {
    return 'Unable to reach the server. Please check your connection and try again.';
  }

  if (err instanceof Error) {
    return err.message.trim() || fallback;
  }

  if (typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    if (typeof obj.error === 'string' && obj.error.trim()) return obj.error.trim();
    if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
  }

  return fallback;
}

/**
 * Fetch wrapper that parses JSON and throws a typed ApiClientError on non-2xx responses.
 */
export async function fetchJson<T = unknown>(
  input: RequestInfo | URL,
  init?: RequestInit,
  fallbackError?: string,
): Promise<T> {
  const response = await fetch(input, init);
  if (!response.ok) {
    const parsed = await parseApiError(response, fallbackError);
    throw new ApiClientError(parsed);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}
