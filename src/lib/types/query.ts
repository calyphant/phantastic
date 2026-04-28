// src/lib/types/query.ts
// ── Query ─────────────────────────────────────────────────────────────────────

export interface QueryExecuteRequest {
  sql: string;
  /** Clamped server-side to billing tier's streaming_rows limit */
  requested_limit?: number;
}

/**
 * NOTE: error can be set even on HTTP 200.
 * The query ran but failed — parse `error` for details. History is still recorded.
 */
export interface QueryExecuteResponse {
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  truncated: boolean;
  duration_ms: number;
  error: string | null;
}

export interface QueryStreamRequest {
  sql: string;
  chunk_size?: number; // default 500
}

/**
 * SSE event types for /query/{id}/stream
 * First event: meta (provides pid for cancellation)
 * Then: chunks until done
 * Keep-alive heartbeats sent every 10s as `: heartbeat`
 */
export type QueryStreamEvent =
  | { type: "meta"; pid: number }
  | {
      type: "chunk";
      columns: string[];
      rows: Record<string, unknown>[];
      count: number;
      chunk: number;
    }
  | { type: "done" }
  | { type: "error"; error: string };

export interface CancelQueryRequest {
  pid: number;
}

/**
 * cancelled=false means PID not found (query already finished) — NOT an error.
 */
export interface CancelQueryResponse {
  cancelled: boolean;
  pid: number;
  message: string;
}

export interface ExplainRequest {
  sql: string;
  analyze: boolean;
  buffers: boolean;
}

export interface ExplainResponse {
  plan: unknown[]; // PostgreSQL EXPLAIN JSON plan
  text_plan: string;
  analyzed: boolean;
}

export interface DescribeRequest {
  sql: string; // SELECT query only
}

export type ColumnKind = "numeric" | "temporal" | "categorical";

export interface ColumnMeta {
  name: string;
  pg_type: string;
  kind: ColumnKind;
  nullable: boolean;
}

export interface DescribeResponse {
  columns: ColumnMeta[];
}

export interface QueryHistoryEntry {
  id: string;
  sql: string;
  duration_ms: number;
  row_count: number;
  error: string | null;
  workspace_id: string;
  executed_at: string;
}

export interface QueryHistoryResponse {
  history: QueryHistoryEntry[];
}

export interface SavedQuery {
  id: string;
  name: string;
  sql: string;
  description: string | null;
  tags: string[];
  is_public: boolean;
  workspace_id: string;
  created_at: string;
}

export interface SavedQueriesListResponse {
  saved_queries: SavedQuery[];
}

export interface SaveQueryRequest {
  name: string;
  sql: string;
  description?: string;
  tags?: string[];
  is_public?: boolean;
}

export interface SaveQueryResponse {
  id: string;
  name: string;
  workspace_id: string;
}
