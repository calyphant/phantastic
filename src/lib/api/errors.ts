import type { HttpValidationError } from "./generated/types.gen";

/**
 * Every failed API call surfaces as this. Branch on `status` and `code`, never on `message`: the
 * message is for people and may change. `network_error` (status 0) and `unknown` (a failure
 * without the backend's envelope, which a proxy or a 5xx can produce) are ours, not the backend's.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** The envelope's `detail`: a string, a list of field problems, or an object. */
  readonly detail: unknown;
  readonly requestId: string | null;
  /** Seconds from `Retry-After` on a 429. */
  readonly retryAfter: number | null;

  constructor(init: {
    status: number;
    code: string;
    message?: string;
    detail?: unknown;
    requestId?: string | null;
    retryAfter?: number | null;
  }) {
    super(init.message ?? init.code);
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.detail = init.detail ?? null;
    this.requestId = init.requestId ?? null;
    this.retryAfter = init.retryAfter ?? null;
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

type Envelope = Partial<Pick<HttpValidationError, "code" | "error" | "detail" | "request_id">>;

/** Turn a parsed error body and its response into an `ApiError`, tolerating bodies without the envelope. */
export function toApiError(body: unknown, response?: Response): ApiError {
  const status = response?.status ?? 0;
  const headerId = response?.headers.get("x-request-id") ?? null;
  const retry = Number(response?.headers.get("retry-after"));
  const retryAfter = Number.isFinite(retry) && retry > 0 ? retry : null;

  const envelope = (typeof body === "object" && body !== null ? body : {}) as Envelope;
  if (typeof envelope.code === "string") {
    return new ApiError({
      status,
      code: envelope.code,
      message: typeof envelope.error === "string" ? envelope.error : undefined,
      detail: envelope.detail,
      requestId: typeof envelope.request_id === "string" ? envelope.request_id : headerId,
      retryAfter,
    });
  }
  return new ApiError({
    status,
    code: status === 0 ? "network_error" : "unknown",
    detail: envelope.detail,
    requestId: headerId,
    retryAfter,
  });
}

/** The backend's envelope as JSON, for our own endpoints that pass an error on to the browser. */
export function errorEnvelope(error: ApiError): Record<string, unknown> {
  return {
    code: error.code,
    error: error.message,
    detail: error.detail,
    request_id: error.requestId,
  };
}
