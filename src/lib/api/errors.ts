import type { HttpValidationError, InsufficientRoleDetail } from "./generated/types.gen";
import { zInsufficientRoleDetail } from "./generated/zod.gen";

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
  /**
   * The parsed error body as sent. A route whose declared error body is not the envelope (the
   * re-onboard `409` is the connection) is read from here, through its schema, by its wrapper.
   */
  readonly body: unknown;

  constructor(init: {
    status: number;
    code: string;
    message?: string;
    detail?: unknown;
    requestId?: string | null;
    retryAfter?: number | null;
    body?: unknown;
  }) {
    super(init.message ?? init.code);
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.detail = init.detail ?? null;
    this.requestId = init.requestId ?? null;
    this.retryAfter = init.retryAfter ?? null;
    this.body = init.body ?? null;
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

type Envelope = Partial<Pick<HttpValidationError, "code" | "error" | "detail" | "request_id">>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value : undefined;

/**
 * Turn a parsed error body and its response into an `ApiError`. The schema's envelope carries
 * `code` at the top, but the domain docs also show FastAPI's bare `{ detail }` body, where the
 * code sits in `detail.code` or there is none. Both are read here and nowhere else (A10).
 */
export function toApiError(body: unknown, response?: Response): ApiError {
  const status = response?.status ?? 0;
  const headerId = response?.headers.get("x-request-id") ?? null;
  const retry = Number(response?.headers.get("retry-after"));
  const retryAfter = Number.isFinite(retry) && retry > 0 ? retry : null;

  const envelope = (isRecord(body) ? body : {}) as Envelope;
  const detail = isRecord(envelope.detail) ? envelope.detail : null;
  const code =
    text(envelope.code) ?? text(detail?.code) ?? (status === 0 ? "network_error" : "unknown");
  return new ApiError({
    status,
    code,
    message: text(envelope.error) ?? text(detail?.message) ?? text(envelope.detail),
    detail: envelope.detail,
    requestId: text(envelope.request_id) ?? headerId,
    retryAfter,
    body,
  });
}

/** One problem with one request field, from a 422. `path` drops the leading `body`/`query` part. */
export interface FieldError {
  path: string[];
  message: string;
}

const REQUEST_PARTS = new Set(["body", "query", "path", "header", "cookie"]);

/** The per-field problems of a validation failure, to map onto form fields. Empty when there are none. */
export function fieldErrorsOf(error: ApiError): FieldError[] {
  if (!Array.isArray(error.detail)) return [];
  return error.detail.flatMap((item): FieldError[] => {
    if (!isRecord(item) || !Array.isArray(item.loc)) return [];
    const message = text(item.msg) ?? text(item.message);
    if (!message) return [];
    const loc = item.loc.map(String);
    return [{ path: REQUEST_PARTS.has(loc[0]) ? loc.slice(1) : loc, message }];
  });
}

/**
 * What the backend says can be done about a refusal (`detail.next_actions`). Some routes send bare
 * action names and some send objects, so both arrive here as `{ action, ...rest }`. The backend
 * names the actions; the UI renders them and never invents its own (C1).
 */
export interface NextAction {
  action: string;
  [key: string]: unknown;
}

export function nextActionsOf(error: ApiError): NextAction[] {
  const raw = isRecord(error.detail) ? error.detail.next_actions : null;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): NextAction[] => {
    if (typeof item === "string") return item ? [{ action: item }] : [];
    if (!isRecord(item)) return [];
    const action = text(item.action) ?? text(item.code) ?? text(item.kind);
    return action ? [{ ...item, action }] : [];
  });
}

/**
 * The roles a `403 INSUFFICIENT_ROLE` names (teams.md, "Coded 403s"), or `null` for any other
 * answer or a detail that does not hold them. `allowed_roles` is the set to trust: most gates are
 * a minimum role, but some allow a set with gaps.
 */
export function roleRefusalOf(error: ApiError): InsufficientRoleDetail | null {
  if (error.status !== 403 || error.code !== "INSUFFICIENT_ROLE") return null;
  const parsed = zInsufficientRoleDetail.safeParse(error.detail);
  return parsed.success ? parsed.data : null;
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
