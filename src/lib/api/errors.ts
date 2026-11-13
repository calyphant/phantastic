import type {
  ApiError,
  ApiErrorDetail,
  ApiFailure,
  DomainErrorDetail,
  FastApiValidationError,
} from "./types";

interface FastApiErrorBody {
  error?: string;
  code?: string;
  detail?: ApiErrorDetail;
  request_id?: string;
}

export function isValidationDetail(detail: ApiErrorDetail): detail is FastApiValidationError[] {
  return Array.isArray(detail);
}

export function detailText(detail: ApiErrorDetail): string | null {
  if (typeof detail === "string") return detail;
  if (detail && !Array.isArray(detail)) return detail.message;
  if (Array.isArray(detail)) return detail.map((entry) => entry.msg).join(" ");
  return null;
}

export function isPaymentRequiredFailure(failure: ApiFailure): boolean {
  return failure.error.status === 402;
}

export function isWorkspaceConcurrencyFailure(failure: ApiFailure): boolean {
  return failure.error.status === 429;
}

export function isConflictFailure(failure: ApiFailure): boolean {
  return failure.error.status === 409;
}

export function isRequiresVerificationFailure(failure: ApiFailure): boolean {
  const detail = failure.error.detail;
  return isRequiresVerificationDetail(detail);
}

export function normalizeApiError(status: number, body: unknown): ApiError {
  const detail = readDetail(body);
  const envelope = isRecord(body) ? (body as FastApiErrorBody) : null;
  const envelopeError = typeof envelope?.error === "string" ? envelope.error : null;
  const message = envelopeError ?? detailText(detail) ?? defaultMessageForStatus(status);
  return {
    error: message,
    detail,
    status,
    code: typeof envelope?.code === "string" ? envelope.code : undefined,
    request_id: typeof envelope?.request_id === "string" ? envelope.request_id : undefined,
  };
}

function readDetail(body: unknown): ApiErrorDetail {
  if (!isRecord(body) || !("detail" in body)) return null;
  const detail = (body as FastApiErrorBody).detail;
  if (detail === undefined) return null;
  if (typeof detail === "string" || detail === null || isValidationDetail(detail)) return detail;
  if (isRequiresVerificationDetail(detail)) return detail;
  if (isDomainErrorDetail(detail)) return detail;
  if (isStructuredErrorDetail(detail)) return detail;
  return null;
}

function isStructuredErrorDetail(value: unknown): value is ApiErrorDetail {
  if (!isRecord(value) || typeof value.message !== "string") return false;
  if (value.code !== undefined && typeof value.code !== "string") return false;
  if (value.meta !== undefined && !isRecord(value.meta)) return false;
  if (value.holder !== undefined && value.holder !== null && !isRecord(value.holder)) return false;
  if (value.conflicts !== undefined && !Array.isArray(value.conflicts)) return false;
  if (value.constraint !== undefined && typeof value.constraint !== "string") return false;
  if (value.db_detail !== undefined && typeof value.db_detail !== "string") return false;
  if (value.column !== undefined && typeof value.column !== "string") return false;
  return true;
}

function isRequiresVerificationDetail(value: unknown): value is ApiErrorDetail {
  if (!isRecord(value)) return false;
  return value.requires_verification === true && typeof value.message === "string";
}

function isDomainErrorDetail(value: unknown): value is DomainErrorDetail {
  if (!isRecord(value)) return false;
  if (typeof value.code !== "string" || typeof value.message !== "string") return false;
  return value.next_actions === undefined || isStringArray(value.next_actions);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function defaultMessageForStatus(status: number): string {
  if (status === 400) return "The request could not be completed.";
  if (status === 401) return "Authentication failed.";
  if (status === 402) return "This workspace plan limit has been reached.";
  if (status === 403) return "This action is not allowed.";
  if (status === 404) return "The requested resource was not found.";
  if (status === 409) return "The request conflicts with the current state.";
  if (status === 422) return "Please check the submitted fields.";
  if (status === 429) return "Too many attempts. Please try again later.";
  if (status === 503) return "This service is temporarily unavailable.";
  return "Something went wrong.";
}

export function isAiQuotaFailure(failure: ApiFailure): boolean {
  const detail = detailText(failure.error.detail)?.toLowerCase() ?? "";
  return failure.meta.status === 429 && detail.includes("quota");
}

export function isAiSchemaCacheFailure(failure: ApiFailure): boolean {
  const detail = detailText(failure.error.detail)?.toLowerCase() ?? "";
  return failure.meta.status === 400 && detail.includes("cache");
}

export function isAiUnavailableFailure(failure: ApiFailure): boolean {
  return failure.meta.status === 503;
}

// 402 on a credit-gated AI task/chat turn — the workspace AI credit balance is
// zero. Surface an "add AI credits" prompt (added 2026-07-17). query_explain and
// table_explain are free and never return 402.
export function isAiCreditExhaustedFailure(failure: ApiFailure): boolean {
  return failure.meta.status === 402;
}

// 409 on POST /{connection_id}/chat/sessions — the caller already holds the
// maximum concurrent chat sessions (AI_CHAT_MAX_SESSIONS_PER_USER).
export function isAiChatSessionLimitFailure(failure: ApiFailure): boolean {
  return failure.meta.status === 409;
}

export function isQueryWorkspaceRequiredFailure(failure: ApiFailure): boolean {
  return (
    failure.error.status === 403 &&
    (detailText(failure.error.detail)?.toLowerCase().includes("workspace") ?? false)
  );
}

export function isQueryPidOwnershipFailure(failure: ApiFailure): boolean {
  return failure.error.status === 403 && !isQueryWorkspaceRequiredFailure(failure);
}

export function isQueryConnectionNotFoundFailure(failure: ApiFailure): boolean {
  return failure.error.status === 404;
}

export function isQueryValidationFailure(failure: ApiFailure): boolean {
  return failure.error.status === 422;
}

export function isQueryServiceUnavailableFailure(failure: ApiFailure): boolean {
  return failure.error.status === 503;
}

export function isSystemRateLimitFailure(failure: ApiFailure): boolean {
  return failure.error.status === 429;
}

export function isSystemUnavailableFailure(failure: ApiFailure): boolean {
  return failure.error.status === 503;
}

export function isPubSubTerminalClose(code: number): boolean {
  return code === 4001 || code === 4003 || code === 1009;
}

export function isPubSubBackoffClose(code: number): boolean {
  return code === 4009 || code === 1008 || code === 1001 || code === 1006;
}

export function isConnectionShareGuestFailure(failure: ApiFailure): boolean {
  const detail = detailText(failure.error.detail)?.toLowerCase() ?? "";
  return failure.meta.status === 403 && detail.includes("share");
}

export function isConnectionKeepAliveTierFailure(failure: ApiFailure): boolean {
  const detail = detailText(failure.error.detail)?.toLowerCase() ?? "";
  return failure.meta.status === 403 && detail.includes("keep-alive");
}

export function isConnectionTestFailedFailure(failure: ApiFailure): boolean {
  const detail = detailText(failure.error.detail) ?? "";
  return failure.meta.status === 422 && detail.startsWith("Connection test failed:");
}

export function isConnectionDuplicateFailure(failure: ApiFailure): boolean {
  return failure.meta.status === 409;
}

export function isConnectionNotFoundFailure(failure: ApiFailure): boolean {
  return failure.meta.status === 404;
}

/** Reads `detail.code` off a structured (Domain/StructuredApiErrorDetail-shaped) error detail. */
export function detailCode(detail: ApiErrorDetail): string | null {
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) return null;
  const code = (detail as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

// POST /connections — no sslmode on the URL and no acknowledged_sslmode sent.
export function isConnectionSslModeUnspecifiedFailure(failure: ApiFailure): boolean {
  return failure.meta.status === 422 && detailCode(failure.error.detail) === "SSL_MODE_UNSPECIFIED";
}

// POST /connections — acknowledged_sslmode isn't a valid SSLMode enum value.
export function isConnectionSslModeInvalidAcknowledgmentFailure(failure: ApiFailure): boolean {
  return (
    failure.meta.status === 422 &&
    detailCode(failure.error.detail) === "SSL_MODE_INVALID_ACKNOWLEDGMENT"
  );
}

// POST /connections, POST /{id}/ssl-mode — workspace requires sslmode=verify-full.
export function isConnectionWorkspacePolicyVerifyFullRequiredFailure(failure: ApiFailure): boolean {
  return (
    failure.meta.status === 422 &&
    detailCode(failure.error.detail) === "WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED"
  );
}

// POST /{id}/ssl-mode, DELETE /{id}/ca-bundle — workspace requires a pinned CA on verify-full.
export function isConnectionWorkspacePolicyCaBundlePinningRequiredFailure(
  failure: ApiFailure
): boolean {
  return (
    failure.meta.status === 422 &&
    detailCode(failure.error.detail) === "WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED"
  );
}

// POST /{id}/ca-bundle — the PEM did not parse as X.509.
export function isConnectionCaBundleInvalidPemFailure(failure: ApiFailure): boolean {
  return failure.meta.status === 422 && detailCode(failure.error.detail) === "CA_BUNDLE_INVALID_PEM";
}

// POST /{id}/ca-bundle — PEM exceeds the 32 KiB limit.
export function isConnectionCaBundleTooLargeFailure(failure: ApiFailure): boolean {
  return failure.meta.status === 413;
}
