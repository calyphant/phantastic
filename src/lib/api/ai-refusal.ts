import { isApiError } from "./errors";
import type { AiErrorResponse } from "./generated/types.gen";
import { STREAM_ERROR } from "./sse";

// Exhaustive classifier for AI route errors (`AIErrorResponse`, `RateLimitErrorResponse`, and
// in-stream `AiStreamErrorEvent.status`) (Phase 7 D18, D21, Q101).

export type AiErrorCode = AiErrorResponse["code"];

export type AiFailureKind =
  | "invalid"
  | "context_sql_required"
  | "safety_violation"
  | "task_unsupported"
  | "schema_cache_not_ready"
  | "not_found"
  | "context_too_large"
  | "quota_exhausted"
  | "rate_limited"
  | "chat_session_limit"
  | "chat_create_failed"
  | "provider_failed"
  | "quota_unavailable"
  | "unavailable"
  | "disabled"
  | "chat_disabled"
  | "role"
  | "api_key_scope"
  | "conflict"
  | "unknown";

export interface AiFailure {
  kind: AiFailureKind;
  code: string;
  status: number;
  message: string;
  retryAfter: number | null;
}

const AI_ERROR_KINDS = {
  AI_REQUEST_INVALID: "invalid",
  AI_CONTEXT_SQL_REQUIRED: "context_sql_required",
  AI_SAFETY_VIOLATION: "safety_violation",
  AI_TASK_UNSUPPORTED: "task_unsupported",
  SCHEMA_CACHE_NOT_READY: "schema_cache_not_ready",
  CONNECTION_NOT_FOUND: "not_found",
  CHAT_SESSION_NOT_FOUND: "not_found",
  AI_CONTEXT_TOO_LARGE: "context_too_large",
  AI_QUOTA_EXHAUSTED: "quota_exhausted",
  CHAT_SESSION_LIMIT_REACHED: "chat_session_limit",
  CHAT_SESSION_CREATE_FAILED: "chat_create_failed",
  AI_PROVIDER_FAILED: "provider_failed",
  AI_QUOTA_UNAVAILABLE: "quota_unavailable",
  AI_DISABLED: "disabled",
  CHAT_DISABLED: "chat_disabled",
  HTTP_ERROR: "unknown",
} as const satisfies Record<AiErrorCode, AiFailureKind>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

function messageOf(body: unknown, detail: Record<string, unknown>, fallback: string): string {
  const b = isRecord(body) ? body : null;
  return text(detail.message) ?? text(b?.error) ?? fallback;
}

/** Map an in-stream `AiStreamErrorEvent.status` code to a typed `AiFailureKind`. */
export function aiStreamStatusKind(status: number | null | undefined): AiFailureKind {
  switch (status) {
    case 400:
      return "invalid";
    case 403:
      return "role";
    case 404:
      return "not_found";
    case 409:
      return "conflict";
    case 413:
      return "context_too_large";
    case 422:
      return "invalid";
    case 429:
      return "rate_limited";
    case 502:
      return "provider_failed";
    case 503:
      // Uncoded 503 may be a transient Redis/quota outage rather than AI globally disabled.
      return "unavailable";
    default:
      return "unknown";
  }
}

/** Narrow a thrown AI `ApiError` (HTTP or `STREAM_ERROR`) into a typed `AiFailure`. */
export function classifyAiFailure(error: unknown): AiFailure {
  if (!isApiError(error)) {
    const message = error instanceof Error ? error.message : "Unknown AI error";
    return { kind: "unknown", code: "unknown", status: 0, message, retryAfter: null };
  }

  const detail = isRecord(error.detail) ? error.detail : {};
  const message = messageOf(error.body, detail, error.message);

  // In-stream error events (`STREAM_ERROR`) carry `status` in the event payload (`detail.status`).
  if (error.code === STREAM_ERROR) {
    const streamStatus = typeof detail.status === "number" ? detail.status : null;
    return {
      kind: aiStreamStatusKind(streamStatus),
      code: STREAM_ERROR,
      status: streamStatus ?? 200,
      message: text(detail.error) ?? message,
      retryAfter: error.retryAfter,
    };
  }

  if (error.code !== "HTTP_ERROR" && Object.hasOwn(AI_ERROR_KINDS, error.code)) {
    const kind = AI_ERROR_KINDS[error.code as AiErrorCode];
    return {
      kind,
      code: error.code,
      status: error.status,
      message,
      retryAfter: error.retryAfter,
    };
  }

  if (error.status === 429 || error.code === "RATE_LIMITED") {
    return {
      kind: "rate_limited",
      code: error.code,
      status: error.status,
      message,
      retryAfter: error.retryAfter,
    };
  }

  if (error.status === 403 && error.code === "INSUFFICIENT_ROLE") {
    return { kind: "role", code: error.code, status: 403, message, retryAfter: null };
  }

  if (error.status === 403 && error.code === "API_KEY_SCOPE_INSUFFICIENT") {
    return { kind: "api_key_scope", code: error.code, status: 403, message, retryAfter: null };
  }

  return {
    kind: aiStreamStatusKind(error.status),
    code: error.code,
    status: error.status,
    message,
    retryAfter: error.retryAfter,
  };
}
