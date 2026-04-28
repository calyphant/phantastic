// src/lib/types/tables.ts
// ── Tables (Row CRUD) ─────────────────────────────────────────────────────────
// All table/column identifiers must match ^[a-zA-Z0-9_]+$ — enforced at API boundary.

export type FilterOperator =
  | "eq"
  | "neq"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "like"
  | "ilike"
  | "is_null"
  | "is_not_null"
  | "in";

export interface RowFilter {
  column: string;
  operator: FilterOperator;
  value: unknown;
}

export interface RowSort {
  column: string;
  direction: "asc" | "desc";
}

export interface TableListEntry {
  table_name: string;
  table_type: string; // e.g. "BASE TABLE"
  size: string; // e.g. "2 MB"
  row_estimate: number;
  column_count: number;
}

export interface TableListResponse {
  tables: TableListEntry[];
}

export interface QueryRowsRequest {
  filters: RowFilter[];
  sort: RowSort[];
  limit: number;
  offset: number;
  columns: string[] | null;
}

export interface TableRowsResponse {
  rows: Record<string, unknown>[];
  total: number;
  columns: string[];
  limit: number;
  offset: number;
}

/**
 * SSE event types for GET /tables/{id}/{table}/stream
 * Uses REPEATABLE READ snapshot — safe for large tables.
 */
export type TableStreamEvent =
  | { chunk: number; rows: Record<string, unknown>[]; count: number }
  | { done: true }
  | { error: string };

export interface InsertRowRequest {
  data: Record<string, unknown>;
}

/**
 * row_version enables optimistic concurrency.
 * If any supplied column value differs from current DB, update is rejected with 409 StaleRowError.
 */
export interface UpdateRowRequest {
  data: Record<string, unknown>;
  row_version?: Record<string, unknown>;
}

/**
 * Two-phase single row delete.
 * Phase 1: confirmed=false → returns preview + message
 * Phase 2: confirmed=true → executes deletion
 */
export interface DeleteRowPhase1Response {
  confirmed: false;
  row: Record<string, unknown>;
  message: string;
}

export interface DeleteRowPhase2Response {
  confirmed: true;
  deleted: true;
  row: Record<string, unknown>;
}

export type DeleteRowResponse = DeleteRowPhase1Response | DeleteRowPhase2Response;

/**
 * 409 row locked error detail — present in error.detail when update is blocked
 */
export interface RowLockConflictDetail {
  message: string;
  holder: {
    user_id: string;
    user_email: string;
    claimed_at: string;
    ttl: number;
  };
}

/**
 * 409 stale row error detail — present in error.detail when row_version check fails
 */
export interface StaleRowConflictDetail {
  message: string;
  conflicts: Array<{
    column: string;
    expected: unknown;
    actual: unknown;
  }>;
}

/**
 * 409 constraint violation detail — present in error.detail on insert/delete FK errors
 */
export interface ConstraintViolationDetail {
  message: string;
  constraint: string;
  db_detail: string;
}

export interface BulkDeleteRequest {
  pk_column: string;
  pk_values: unknown[];
  confirmed: boolean;
  cascade: boolean;
}

export interface BulkDeletePreviewResponse {
  confirmed: false;
  would_delete: number;
  sample_pks: unknown[];
  message: string;
}

export interface BulkDeleteConfirmedResponse {
  confirmed: true;
  deleted: number;
}

export type BulkDeleteResponse =
  | BulkDeletePreviewResponse
  | BulkDeleteConfirmedResponse;

/**
 * Rows include `__version__` map for optimistic concurrency.
 * Phase 1 (confirmed=false) returns a preview — NEVER raises 409 (conflicts appear in status field).
 * Phase 2 (confirmed=true) executes.
 */
export interface BulkUpdateRow {
  [pkColumn: string]: unknown;
  __version__?: Record<string, unknown>;
}

export interface BulkUpdateRequest {
  pk_column: string;
  rows: BulkUpdateRow[];
  confirmed: boolean;
}

export type BulkUpdateRowStatus =
  | "would_update"
  | "not_found"
  | "locked"
  | "stale";

export interface BulkUpdateRowPreview {
  pk: unknown;
  status: BulkUpdateRowStatus;
  current: Record<string, unknown>;
  proposed: Record<string, unknown>;
  changes: Record<string, { from: unknown; to: unknown }>;
  lock_holder: RowLockConflictDetail["holder"] | null;
  stale_conflicts: StaleRowConflictDetail["conflicts"];
}

export interface BulkUpdatePreviewResponse {
  confirmed: false;
  preview: BulkUpdateRowPreview[];
  summary: {
    would_update: number;
    not_found: number;
    locked: number;
    stale: number;
  };
}

export interface UndoRowResponse {
  undone: boolean;
  pk_column: string;
  pk_value: unknown;
  table: string;
  schema: string;
  restored_row: Record<string, unknown>;
}

export interface TablePkResponse {
  pk_column: string;
  columns: string[];
}

// ── Row Locks (Collaboration) ─────────────────────────────────────────────────

export interface RowLockHolder {
  user_id: string;
  user_email: string;
  claimed_at: string;
}

/**
 * 409 when row is locked by another user — returned in error.detail.
 * Conflict=false means you successfully claimed the lock.
 */
export interface ClaimRowLockResponse {
  conflict: boolean;
  holder: RowLockHolder;
  lock_key: string;
  ttl: number;
  redis_available: boolean;
}

export interface ActiveRowLock extends RowLockHolder {
  pk_value: string;
  ttl: number;
}

export interface TableLocksResponse {
  locks: ActiveRowLock[];
}

// ── Import ────────────────────────────────────────────────────────────────────

export interface ImportInitRequest {
  table_name: string;
  schema_name: string;
  columns: string[];
  total_expected_rows: number;
}

export interface ImportInitResponse {
  import_session_id: string;
  chunk_size_limit: number; // max 5000 rows per chunk
  status: "ready_for_chunks";
}

export interface ImportChunkRequest {
  import_session_id: string;
  chunk_index: number;
  rows: Record<string, unknown>[];
}

export interface ImportChunkResponse {
  chunk_index: number;
  inserted: number;
  status: "accepted";
}
