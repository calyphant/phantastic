import type { Client } from "./client";
import { isApiError, roleRefusalOf } from "./errors";
import {
  completeChunkedImportApiV1TablesConnectionIdImportCompletePost,
  importAddMissingColumnsApiV1TablesConnectionIdImportSchemaAddMissingColumnsPost,
  importAddPostImportIndexesApiV1TablesConnectionIdImportSchemaAddPostImportIndexesPost,
  importCreateNewTableApiV1TablesConnectionIdImportSchemaCreateTablePost,
  initChunkedImportApiV1TablesConnectionIdImportInitPost,
  processImportChunkApiV1TablesConnectionIdImportChunkPost,
} from "./generated/sdk.gen";
import type {
  ImportAddMissingColumnsRequest,
  ImportAddPostIndexesRequest,
  ImportChunkPayloadTooLargeResponse,
  ImportChunkRequest,
  ImportChunkResponse,
  ImportCompleteResponse,
  ImportCreateTableRequest,
  ImportEpochMetadata,
  ImportInitRequest,
  ImportInitResponse,
  ImportSchemaPlanOffer,
  SchemaChangeDryRun,
  SchemaChangeResult,
  TableErrorDetail,
  TableErrorResponse,
} from "./generated/types.gen";

export type {
  ImportAddMissingColumnsRequest,
  ImportAddPostIndexesRequest,
  ImportChunkPayloadTooLargeResponse,
  ImportChunkRequest,
  ImportChunkResponse,
  ImportCompleteResponse,
  ImportCreateTableRequest,
  ImportEpochMetadata,
  ImportInitRequest,
  ImportInitResponse,
  ImportSchemaPlanOffer,
  TableErrorDetail,
  TableErrorResponse,
};

export type ImportSchemaAnswer = SchemaChangeResult | SchemaChangeDryRun;
export type TableErrorCode = TableErrorResponse["code"];

export type ImportFailure =
  | {
      kind: "schema_not_ready";
      code: "IMPORT_SCHEMA_NOT_READY";
      message: string;
      missingColumns: string[];
      requiredSchemaChanges: unknown[];
    }
  | {
      kind: "foreign_key";
      code: "IMPORT_FOREIGN_KEY_VIOLATION";
      message: string;
      constraint: string | null;
      column: string | null;
      table: string | null;
    }
  | {
      kind: "value_invalid";
      code: "IMPORT_VALUE_INVALID";
      message: string;
      column: string | null;
    }
  | {
      kind: "too_large";
      code: string;
      message: string;
    }
  | {
      kind: "quota_exceeded";
      code: string;
      message: string;
    }
  | {
      kind: "session_expired";
      code: string;
      message: string;
    }
  | {
      kind: "concurrency_limit";
      code: "IMPORT_CONCURRENCY_LIMIT_REACHED";
      message: string;
      retryAfter: number | null;
    }
  | {
      kind: "rate_limited";
      code: string;
      message: string;
      retryAfter: number | null;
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
        | "IMPORT_SESSION_MISMATCH"
        | "API_KEY_SCOPE_INSUFFICIENT"
        | "SHARE_GUEST_FORBIDDEN";
      message: string;
      hint: string | null;
    }
  | {
      kind: "network_uncertain";
      code: "network_error";
      message: string;
    }
  | {
      kind: "server_error";
      code: string;
      message: string;
      status: number;
    }
  | {
      kind: "table_error";
      code: TableErrorCode;
      message: string;
      status: number;
    }
  | {
      kind: "other";
      code: string;
      message: string;
      status: number;
    };

const TABLE_ERROR_CODES = {
  WORKSPACE_REQUIRED: true,
  TABLE_REQUEST_INVALID: true,
  QUERY_FAILED: true,
  INSERT_FAILED: true,
  UPDATE_FAILED: true,
  DELETE_FAILED: true,
  BULK_UPDATE_FAILED: true,
  BULK_DELETE_FAILED: true,
  IMPORT_VALUE_INVALID: true,
  IMPORT_ROW_LIMIT_REACHED: true,
  IMPORT_CONCURRENCY_LIMIT_REACHED: true,
  ROW_LOCK_LIMIT_REACHED: true,
  CONNECTION_NOT_FOUND: true,
  ROW_NOT_FOUND: true,
  IMPORT_SESSION_EXPIRED: true,
  IMPORT_FOREIGN_KEY_VIOLATION: true,
  IMPORT_SCHEMA_NOT_READY: true,
  IMPORT_INSERT_FAILED: true,
  DATABASE_UNAVAILABLE: true,
  IMPORT_UNAVAILABLE: true,
  HTTP_ERROR: true,
} as const satisfies Record<TableErrorCode, true>;

const ACCESS_CODES = new Set([
  "READ_ONLY_CONNECTION",
  "ACCESS_UNVERIFIED",
  "IMPORT_SESSION_MISMATCH",
  "API_KEY_SCOPE_INSUFFICIENT",
  "SHARE_GUEST_FORBIDDEN",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;
const isTableErrorCode = (code: string): code is TableErrorCode =>
  Object.hasOwn(TABLE_ERROR_CODES, code);

function messageOf(body: unknown, detail: Record<string, unknown>, fallback: string): string {
  const b = isRecord(body) ? body : null;
  if (typeof b?.detail === "string" && b.detail.trim().length > 0) return b.detail;
  return text(detail.message) ?? text(b?.error) ?? fallback;
}

/** Narrow a thrown import route `ApiError` into a discriminated `ImportFailure` (D14, D18, Q103). */
export function classifyImportFailure(error: unknown): ImportFailure {
  if (!isApiError(error)) {
    const message = error instanceof Error ? error.message : "Unknown import error";
    return { kind: "other", code: "unknown", message, status: 0 };
  }

  const detail = isRecord(error.detail) ? error.detail : {};
  const message = messageOf(error.body, detail, error.message);

  // Raw 413 body emitted by ingress middleware before FastAPI runs (`_ImportChunkPayloadTooLargeResponse`).
  if (error.status === 413) {
    return { kind: "too_large", code: error.code, message };
  }

  if (error.status === 0 || error.code === "network_error") {
    return { kind: "network_uncertain", code: "network_error", message };
  }

  if (error.code === "IMPORT_CONCURRENCY_LIMIT_REACHED") {
    return {
      kind: "concurrency_limit",
      code: "IMPORT_CONCURRENCY_LIMIT_REACHED",
      message,
      retryAfter: error.retryAfter,
    };
  }

  if (error.status === 429) {
    return {
      kind: "rate_limited",
      code: error.code,
      message,
      retryAfter: error.retryAfter,
    };
  }

  if (error.status === 402 || error.code === "IMPORT_ROW_LIMIT_REACHED") {
    return { kind: "quota_exceeded", code: error.code, message };
  }

  if (
    error.code === "IMPORT_SESSION_EXPIRED" ||
    (error.status === 404 && error.code === "unknown")
  ) {
    return { kind: "session_expired", code: error.code, message };
  }

  if (error.code === "IMPORT_SCHEMA_NOT_READY") {
    const missingColumns = Array.isArray(detail.missing_columns)
      ? detail.missing_columns.filter((c): c is string => typeof c === "string" && c.length > 0)
      : [];
    const requiredSchemaChanges = Array.isArray(detail.required_schema_changes)
      ? detail.required_schema_changes
      : [];
    return {
      kind: "schema_not_ready",
      code: "IMPORT_SCHEMA_NOT_READY",
      message,
      missingColumns,
      requiredSchemaChanges,
    };
  }

  if (error.code === "IMPORT_FOREIGN_KEY_VIOLATION") {
    return {
      kind: "foreign_key",
      code: "IMPORT_FOREIGN_KEY_VIOLATION",
      message,
      constraint: text(detail.constraint),
      column: text(detail.column),
      table: text(detail.table),
    };
  }

  if (error.code === "IMPORT_VALUE_INVALID") {
    return {
      kind: "value_invalid",
      code: "IMPORT_VALUE_INVALID",
      message,
      column: text(detail.column),
    };
  }

  if (error.status === 403 && error.code === "INSUFFICIENT_ROLE") {
    const refusal = roleRefusalOf(error);
    return {
      kind: "role",
      code: "INSUFFICIENT_ROLE",
      message,
      allowedRoles: refusal?.allowed_roles ?? [],
    };
  }

  if (error.status === 403 && ACCESS_CODES.has(error.code)) {
    return {
      kind: "access",
      code: error.code as Extract<ImportFailure, { kind: "access" }>["code"],
      message,
      hint: text(detail.hint),
    };
  }

  if (error.status >= 500 || error.code === "IMPORT_INSERT_FAILED") {
    return {
      kind: "server_error",
      code: error.code,
      message,
      status: error.status,
    };
  }

  if (isTableErrorCode(error.code)) {
    return {
      kind: "table_error",
      code: error.code,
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

// --- API wrappers -------------------------------------------------------------------------------

export async function initChunkedImport(
  client: Client,
  connectionId: string,
  body: ImportInitRequest,
  signal?: AbortSignal
): Promise<ImportInitResponse> {
  const { data } = await initChunkedImportApiV1TablesConnectionIdImportInitPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

export async function sendImportChunk(
  client: Client,
  connectionId: string,
  body: ImportChunkRequest,
  signal?: AbortSignal
): Promise<ImportChunkResponse> {
  const { data } = await processImportChunkApiV1TablesConnectionIdImportChunkPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

export async function completeChunkedImport(
  client: Client,
  connectionId: string,
  importSessionId: string,
  signal?: AbortSignal
): Promise<ImportCompleteResponse> {
  const { data } = await completeChunkedImportApiV1TablesConnectionIdImportCompletePost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query: { import_session_id: importSessionId },
    signal,
  });
  return data;
}

export async function importCreateTable(
  client: Client,
  connectionId: string,
  body: ImportCreateTableRequest,
  signal?: AbortSignal
): Promise<ImportSchemaAnswer> {
  const { data } = await importCreateNewTableApiV1TablesConnectionIdImportSchemaCreateTablePost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

export async function importAddMissingColumns(
  client: Client,
  connectionId: string,
  body: ImportAddMissingColumnsRequest,
  signal?: AbortSignal
): Promise<ImportSchemaAnswer> {
  const { data } =
    await importAddMissingColumnsApiV1TablesConnectionIdImportSchemaAddMissingColumnsPost({
      client,
      throwOnError: true,
      path: { connection_id: connectionId },
      body,
      signal,
    });
  return data;
}

export async function importAddPostImportIndexes(
  client: Client,
  connectionId: string,
  body: ImportAddPostIndexesRequest,
  signal?: AbortSignal
): Promise<ImportSchemaAnswer> {
  const { data } =
    await importAddPostImportIndexesApiV1TablesConnectionIdImportSchemaAddPostImportIndexesPost({
      client,
      throwOnError: true,
      path: { connection_id: connectionId },
      body,
      signal,
    });
  return data;
}
