import { isApiError } from "./errors";
import type { QueryErrorResponse, QueryRefusalResponse } from "./generated/types.gen";

// Exhaustive classifier for query route failures (`execute`, `explain`, `stream`) (Phase 7 D7, D8,
// Q94). Every generated enum member is placed so a new server code fails `pnpm check` until mapped,
// while unknown runtime codes fall through to `other` preserving the server message.

export type QueryRefusalCode = QueryRefusalResponse["code"];
export type QueryErrorCode = QueryErrorResponse["code"];

export type QueryFailure =
  | {
      kind: "refused";
      code: QueryRefusalCode;
      message: string;
      statementCount: number | null;
      statementIndex: number | null;
    }
  | {
      kind: "confirmation";
      code: "CONFIRMATION_REQUIRED" | "CONFIRMATION_INVALID";
      message: string;
      detail: Record<string, unknown>;
    }
  | {
      kind: "apply_lock";
      code: "APPLY_LOCK_CONTENTION";
      message: string;
      migrationId: string | null;
    }
  | {
      kind: "confirmation_unavailable";
      code: "CONFIRMATION_UNAVAILABLE";
      message: string;
    }
  | {
      kind: "role";
      code: "INSUFFICIENT_ROLE";
      message: string;
      allowedRoles: string[];
    }
  | {
      kind: "access";
      code:
        | "READ_ONLY_CONNECTION"
        | "ACCESS_UNVERIFIED"
        | "API_KEY_SCOPE_INSUFFICIENT"
        | "QUERY_NOT_OWNED";
      message: string;
      hint: string | null;
      missingPrivileges: string[];
    }
  | {
      kind: "rate_limited";
      code: string;
      message: string;
      retryAfter: number | null;
    }
  | {
      kind: "query_error";
      code: QueryErrorCode;
      message: string;
      status: number;
    }
  | {
      kind: "other";
      code: string;
      message: string;
      status: number;
    };

const REFUSAL_CODES = {
  UNPARSEABLE_SQL: true,
  MULTI_STATEMENT_NOT_SUPPORTED: true,
  BATCH_STATEMENT_NOT_ALLOWED: true,
  BATCH_TOO_LARGE: true,
  SESSION_STATEMENT_NOT_SUPPORTED: true,
  TRANSACTION_CONTROL_NOT_SUPPORTED: true,
  SCHEMA_CHANGE_NOT_EXPLAINABLE: true,
  STREAM_READ_ONLY: true,
  INVALID_ROLLBACK_SQL: true,
} as const satisfies Record<QueryRefusalCode, true>;

const ERROR_CODES = {
  INVALID_ROLLBACK_SQL: true,
  CONNECTION_NOT_FOUND: true,
  SAVED_QUERY_NOT_FOUND: true,
  AI_QUOTA_EXHAUSTED: true,
  AI_QUOTA_UNAVAILABLE: true,
  AI_DISABLED: true,
  AI_PROVIDER_FAILED: true,
  AI_EXPLANATION_FAILED: true,
  COLUMN_DESCRIPTION_FAILED: true,
  CONFIRMATION_UNAVAILABLE: true,
  QUERY_EXECUTION_FAILED: true,
  EXPLAIN_FAILED: true,
  EXPLAIN_REJECTED: true,
  HTTP_ERROR: true,
} as const satisfies Record<QueryErrorCode, true>;

const ACCESS_CODES = new Set([
  "READ_ONLY_CONNECTION",
  "ACCESS_UNVERIFIED",
  "API_KEY_SCOPE_INSUFFICIENT",
  "QUERY_NOT_OWNED",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;
const intOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) ? value : null;

function messageOf(body: unknown, detail: Record<string, unknown>, fallback: string): string {
  const b = isRecord(body) ? body : null;
  return text(detail.message) ?? text(b?.error) ?? fallback;
}

/** Narrow a thrown or returned query `ApiError` into a discriminated `QueryFailure`. */
export function classifyQueryFailure(error: unknown): QueryFailure {
  if (!isApiError(error)) {
    const message = error instanceof Error ? error.message : "Unknown query error";
    return { kind: "other", code: "unknown", message, status: 0 };
  }

  const detail = isRecord(error.detail) ? error.detail : {};
  const message = messageOf(error.body, detail, error.message);

  if (error.status === 429) {
    return {
      kind: "rate_limited",
      code: error.code,
      message,
      retryAfter: error.retryAfter,
    };
  }

  if (
    error.status === 409 &&
    (error.code === "CONFIRMATION_REQUIRED" || error.code === "CONFIRMATION_INVALID")
  ) {
    return {
      kind: "confirmation",
      code: error.code,
      message,
      detail,
    };
  }

  if (error.status === 409 && error.code === "APPLY_LOCK_CONTENTION") {
    return {
      kind: "apply_lock",
      code: "APPLY_LOCK_CONTENTION",
      message,
      // ApplyLockDetail carries only { code, message }; DDL migration_id arrives on 200 responses.
      migrationId: null,
    };
  }

  if (error.status === 503 && error.code === "CONFIRMATION_UNAVAILABLE") {
    return {
      kind: "confirmation_unavailable",
      code: "CONFIRMATION_UNAVAILABLE",
      message,
    };
  }

  if (error.status === 403 && error.code === "INSUFFICIENT_ROLE") {
    const allowed = Array.isArray(detail.allowed_roles)
      ? detail.allowed_roles.filter((r): r is string => typeof r === "string")
      : [];
    return {
      kind: "role",
      code: "INSUFFICIENT_ROLE",
      message,
      allowedRoles: allowed,
    };
  }

  if (error.status === 403 && ACCESS_CODES.has(error.code)) {
    const missing = Array.isArray(detail.missing_privileges)
      ? detail.missing_privileges.filter((p): p is string => typeof p === "string")
      : [];
    return {
      kind: "access",
      code: error.code as
        | "READ_ONLY_CONNECTION"
        | "ACCESS_UNVERIFIED"
        | "API_KEY_SCOPE_INSUFFICIENT"
        | "QUERY_NOT_OWNED",
      message,
      hint: text(detail.hint),
      missingPrivileges: missing,
    };
  }

  if (error.status === 400 && Object.hasOwn(REFUSAL_CODES, error.code)) {
    return {
      kind: "refused",
      code: error.code as QueryRefusalCode,
      message,
      statementCount: intOrNull(detail.statement_count),
      statementIndex: intOrNull(detail.statement_index),
    };
  }

  if (Object.hasOwn(ERROR_CODES, error.code)) {
    if (error.code === "CONFIRMATION_UNAVAILABLE") {
      return { kind: "confirmation_unavailable", code: "CONFIRMATION_UNAVAILABLE", message };
    }
    return {
      kind: "query_error",
      code: error.code as QueryErrorCode,
      message,
      status: error.status,
    };
  }

  return {
    kind: "other",
    code: error.code,
    message,
    status: error.status,
  };
}
