import { isApiError } from "./errors";
import type { SchemaRefusalResponse } from "./generated/types.gen";

// The HTTP family of schema refusals (Phase 5 task 6, D13): `SchemaRefusalResponse` on `400` and
// `409`, the coded `403`s, `422`, `429` and `503`. The registry family (a `200` answer with a
// `code`) is read by the schema-change machine, not here. Each kind names where the UI puts it:
// a field, the extension reason, the asleep state, or "Something went wrong" for a console bug.

export type SchemaRefusalCode = SchemaRefusalResponse["code"];

export type SchemaRefusal =
  | { kind: "registration_required"; message: string }
  | { kind: "grantee_not_found"; message: string }
  | { kind: "privilege_not_supported"; message: string }
  | { kind: "extension_owned"; message: string }
  | { kind: "client_bug"; code: "BODY_PATH_MISMATCH" | "OPTIONS_MOVED_TO_BODY" }
  | { kind: "bad_request"; message: string }
  | {
      kind: "read_only";
      hint: string | null;
      currentRole: string | null;
      missingPrivileges: string[];
    }
  | { kind: "access_unverified" }
  | { kind: "insufficient_role" }
  | { kind: "invalid_fields" }
  | { kind: "rate_limited"; retryAfter: number | null }
  | { kind: "unavailable" }
  | { kind: "not_found" }
  | { kind: "unknown" };

const KINDS = {
  MIGRATION_REGISTRATION_REQUIRED: "registration_required",
  DIRECT_APPLY_NOT_ALLOWED: "registration_required",
  GRANTEE_ROLE_NOT_FOUND: "grantee_not_found",
  PRIVILEGE_NOT_SUPPORTED: "privilege_not_supported",
  EXTENSION_OWNED_OBJECT: "extension_owned",
  BODY_PATH_MISMATCH: "client_bug",
  OPTIONS_MOVED_TO_BODY: "client_bug",
  // A request the server rejected for a reason it states in `message`.
  SCHEMA_REQUEST_INVALID: "bad_request",
  NO_COLUMN_CHANGES: "bad_request",
  EXPRESSION_INVALID: "bad_request",
  EXPRESSION_TIMEOUT: "bad_request",
  SNAPSHOT_ID_REQUIRED: "bad_request",
  SCRATCH_URL_REQUIRED: "bad_request",
  // A stored migration holds a statement the semantic-diff scratch guard refuses (2026-12-13):
  // the reason is in `message`.
  SCRATCH_SQL_REFUSED: "bad_request",
  BACKUP_FILE_INVALID: "bad_request",
  BACKUP_FILE_EMPTY: "bad_request",
  BACKUP_FILE_TOO_LARGE: "bad_request",
  SCHEMA_NAME_INVALID: "bad_request",
  HTTP_ERROR: "bad_request",
  // These arrive as `404` and `503`, which the status checks below read first; the entries keep
  // the table total, so a code the server adds fails the type check here.
  CONNECTION_NOT_FOUND: "not_found",
  TABLE_NOT_FOUND: "not_found",
  CONSTRAINT_NOT_FOUND: "not_found",
  SEQUENCE_NOT_FOUND: "not_found",
  DIFF_JOB_NOT_FOUND: "not_found",
  CONSTRAINT_INTROSPECTION_FAILED: "unavailable",
  SEQUENCE_INTROSPECTION_FAILED: "unavailable",
  EXPORT_METADATA_UNAVAILABLE: "unavailable",
  SNAPSHOT_STORE_UNAVAILABLE: "unavailable",
  // A workspace route called without a workspace token: a console bug, shown as "Something went
  // wrong".
  NO_WORKSPACE: "unknown",
} as const satisfies Record<SchemaRefusalCode, SchemaRefusal["kind"]>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

/** The server's words: `detail.message`, else the envelope's `error`, else the error's message. */
function messageOf(body: unknown, fallback: string): string {
  if (isRecord(body)) {
    const detail = isRecord(body.detail) ? body.detail : null;
    return text(detail?.message) ?? text(body.error) ?? fallback;
  }
  return fallback;
}

export function schemaRefusal(error: unknown): SchemaRefusal {
  if (!isApiError(error)) return { kind: "unknown" };
  if (error.status === 429) return { kind: "rate_limited", retryAfter: error.retryAfter };
  if (error.status === 503) return { kind: "unavailable" };
  if (error.status === 404) return { kind: "not_found" };
  if (error.status === 422) return { kind: "invalid_fields" };
  if (error.status === 403) {
    if (error.code === "READ_ONLY_CONNECTION") {
      const detail = isRecord(error.detail) ? error.detail : {};
      const privileges = Array.isArray(detail.missing_privileges) ? detail.missing_privileges : [];
      return {
        kind: "read_only",
        hint: text(detail.hint),
        currentRole: text(detail.current_role),
        missingPrivileges: privileges.filter((p): p is string => typeof p === "string"),
      };
    }
    if (error.code === "ACCESS_UNVERIFIED") return { kind: "access_unverified" };
    if (error.code === "INSUFFICIENT_ROLE") return { kind: "insufficient_role" };
    return { kind: "unknown" };
  }
  if ((error.status === 400 || error.status === 409) && Object.hasOwn(KINDS, error.code)) {
    const code = error.code as SchemaRefusalCode;
    const kind = KINDS[code];
    switch (kind) {
      case "client_bug":
        return { kind, code: code as "BODY_PATH_MISMATCH" | "OPTIONS_MOVED_TO_BODY" };
      case "not_found":
      case "unavailable":
      case "unknown":
        return { kind };
      default:
        return { kind, message: messageOf(error.body, error.message) };
    }
  }
  return { kind: "unknown" };
}
