import type {
  CancelResponse,
  DescribeResponse,
  ExecuteResponse,
  ExplainResponse,
  QueryHistoryResponse,
  QueryRefusalResponse,
  QueryStreamEvent,
  SavedQueryCreated,
  SavedQueryItem,
  SavedQueryListResponse,
  SchemaChangeResult,
} from "#lib/api/generated/types.gen.ts";
import { MASK_PLACEHOLDER } from "#lib/domain/values/decode.ts";
import { CONNECTION_ID } from "./tables.ts";

export { CONNECTION_ID };
export const WORKSPACE_ID = "ws-00000000-0000-4000-8000-000000000001";

export const selectRowsResponse: ExecuteResponse = {
  columns: ["id", "email", "total_cents", "created_at", "note"],
  rows: [
    {
      id: "9007199254740993",
      email: "ada@example.test",
      total_cents: "12345.67",
      created_at: "2026-12-20T10:15:00+00:00",
      note: "ok",
    },
    {
      id: "9007199254740994",
      email: MASK_PLACEHOLDER,
      total_cents: "0.00",
      created_at: "2026-12-20T11:00:00+00:00",
      note: null,
    },
  ],
  row_count: 2,
  duration_ms: 14,
  truncated: false,
  error: null,
  error_code: null,
  results: null,
  transaction: null,
  migration: null,
};

export const truncatedRowsResponse: ExecuteResponse = {
  ...selectRowsResponse,
  row_count: 100,
  truncated: true,
};

export const rlsErrorResponse: ExecuteResponse = {
  columns: [],
  rows: [],
  row_count: 0,
  duration_ms: 4,
  truncated: false,
  error: 'new row violates row-level security policy for table "orders"',
  error_code: "RLS_VIOLATION",
  results: null,
  transaction: null,
  migration: null,
};

export const timeoutErrorResponse: ExecuteResponse = {
  columns: [],
  rows: [],
  row_count: 0,
  duration_ms: 30000,
  truncated: false,
  error: "canceling statement due to statement timeout",
  error_code: null,
  results: null,
  transaction: null,
  migration: null,
};

export const committedBatchResponse: ExecuteResponse = {
  columns: ["id"],
  rows: [{ id: "1" }],
  row_count: 1,
  duration_ms: 21,
  truncated: false,
  error: null,
  error_code: null,
  transaction: "committed",
  migration: null,
  results: [
    {
      index: 0,
      status: "ok",
      columns: [],
      rows: [],
      row_count: 1,
      duration_ms: 9,
      truncated: false,
      error: null,
      error_code: null,
    },
    {
      index: 1,
      status: "ok",
      columns: ["id"],
      rows: [{ id: "1" }],
      row_count: 1,
      duration_ms: 12,
      truncated: false,
      error: null,
      error_code: null,
    },
  ],
};

export const rolledBackBatchResponse: ExecuteResponse = {
  columns: [],
  rows: [],
  row_count: 0,
  duration_ms: 18,
  truncated: false,
  error: "division by zero",
  error_code: null,
  transaction: "rolled_back",
  migration: null,
  results: [
    {
      index: 0,
      status: "ok",
      columns: [],
      rows: [],
      row_count: 1,
      duration_ms: 7,
      truncated: false,
      error: null,
      error_code: null,
    },
    {
      index: 1,
      status: "error",
      columns: [],
      rows: [],
      row_count: 0,
      duration_ms: 11,
      truncated: false,
      error: "division by zero",
      error_code: null,
    },
    {
      index: 2,
      status: "skipped",
      columns: [],
      rows: [],
      row_count: 0,
      duration_ms: 0,
      truncated: false,
      error: null,
      error_code: null,
    },
  ],
};

export const appliedMigrationResult: SchemaChangeResult = {
  status: "applied",
  applied: true,
  code: null,
  message: "Applied and recorded as migration 0004.",
  migration_id: "mig-0004",
  migration_version: "0004",
  affected_objects: [],
  warnings: [],
  next_actions: [],
  risk_level: "safe",
  risk_reasons: [],
  schema_epoch: 8,
  client_schema_epoch: 7,
  conflicts: [],
  requires_confirmation: false,
  sql: ["ALTER TABLE public.users ADD COLUMN nickname text;"],
};

export const needsReviewMigrationResult: SchemaChangeResult = {
  ...appliedMigrationResult,
  status: "needs-review",
  applied: false,
  code: "REVIEW_REQUIRED",
  message: "Registered as pending review.",
};

export const blockedMigrationResult: SchemaChangeResult = {
  ...appliedMigrationResult,
  status: "blocked",
  applied: false,
  code: "BACKUP_REQUIRED",
  message: "A fresh backup is required before applying this migration.",
  next_actions: [{ code: "review_blocker", label: "Create a backup before applying" }],
};

export const ddlExecuteResponse: ExecuteResponse = {
  columns: [],
  rows: [],
  row_count: 0,
  duration_ms: 120,
  truncated: false,
  error: null,
  error_code: null,
  results: null,
  transaction: null,
  migration: appliedMigrationResult,
};

export const streamReadOnlyRefusal: QueryRefusalResponse = {
  code: "STREAM_READ_ONLY",
  error: "Streaming supports only read-only SELECT statements.",
  detail: {
    code: "STREAM_READ_ONLY",
    message: "Streaming supports only read-only SELECT statements.",
    statement_count: 1,
    statement_index: 0,
  },
  request_id: "req-stream-refusal",
};

export const invalidRollbackRefusal: QueryRefusalResponse = {
  code: "INVALID_ROLLBACK_SQL",
  error: "Rollback SQL failed syntax validation.",
  detail: {
    code: "INVALID_ROLLBACK_SQL",
    message: "Rollback SQL failed syntax validation.",
    statement_count: 1,
    statement_index: 0,
  },
  request_id: "req-rollback-refusal",
};

export const cancelResponseOk: CancelResponse = {
  pid: 4242,
  cancelled: true,
  message: "Cancellation signal sent to backend PID 4242.",
};

export const cancelResponseMissed: CancelResponse = {
  pid: 4242,
  cancelled: false,
  message: "Query already finished.",
};

export const explainPlainResponse: ExplainResponse = {
  analyzed: false,
  text_plan: "Seq Scan on users  (cost=0.00..15.00 rows=500 width=48)",
  plan: [
    {
      Plan: {
        "Node Type": "Seq Scan",
        "Relation Name": "users",
        Alias: "users",
        "Startup Cost": 0,
        "Total Cost": 15,
        "Plan Rows": 500,
        "Plan Width": 48,
      },
    },
  ],
};

export const explainAnalyzedResponse: ExplainResponse = {
  analyzed: true,
  text_plan: null,
  plan: [
    {
      Plan: {
        "Node Type": "Aggregate",
        "Startup Cost": 16.25,
        "Total Cost": 16.26,
        "Plan Rows": 1,
        "Plan Width": 8,
        "Actual Startup Time": 0.42,
        "Actual Total Time": 0.43,
        "Actual Rows": 1,
        "Actual Loops": 1,
        "Shared Hit Blocks": 5,
        "Shared Read Blocks": 2,
        Plans: [
          {
            "Node Type": "Index Scan",
            "Relation Name": "orders",
            "Index Name": "orders_pkey",
            "Startup Cost": 0.15,
            "Total Cost": 15,
            "Plan Rows": 100,
            "Plan Width": 8,
            "Actual Startup Time": 0.03,
            "Actual Total Time": 0.25,
            "Actual Rows": 100,
            "Actual Loops": 1,
            Filter: "(total_cents > 100)",
          },
        ],
      },
    },
  ],
};

export const describeResponse: DescribeResponse = {
  columns: [
    { name: "day", pg_type: "date", kind: "temporal", nullable: false },
    { name: "region", pg_type: "text", kind: "categorical", nullable: false },
    { name: "revenue", pg_type: "numeric", kind: "numeric", nullable: true },
  ],
  error: null,
};

export const queryHistoryResponse: QueryHistoryResponse = {
  history: [
    {
      id: "hist-1",
      workspace_id: WORKSPACE_ID,
      sql: "SELECT id, email FROM public.users LIMIT 50;",
      duration_ms: 14,
      row_count: 2,
      error: null,
      executed_at: "2026-12-25T10:00:00+00:00",
    },
    {
      id: "hist-2",
      workspace_id: WORKSPACE_ID,
      sql: "SELECT 1 / 0;",
      duration_ms: 2,
      row_count: null,
      error: "division by zero",
      executed_at: "2026-12-25T09:50:00+00:00",
    },
  ],
};

export const savedQueryOwned: SavedQueryItem = {
  id: "sq-1",
  workspace_id: WORKSPACE_ID,
  name: "Active users",
  description: "Recent signed-in users",
  sql: "SELECT id, email FROM public.users ORDER BY id DESC LIMIT 20;",
  tags: ["users", "ops"],
  is_public: false,
  is_owner: true,
  created_at: "2026-12-24T12:00:00+00:00",
};

export const savedQueryShared: SavedQueryItem = {
  id: "sq-2",
  workspace_id: WORKSPACE_ID,
  name: "Daily revenue",
  description: "Shared team query",
  sql: "SELECT day, revenue FROM analytics.daily_revenue;",
  tags: ["billing"],
  is_public: true,
  is_owner: false,
  created_at: "2026-12-23T08:30:00+00:00",
};

export const savedQueriesListResponse: SavedQueryListResponse = {
  saved: [savedQueryOwned, savedQueryShared],
};

export const savedQueryCreatedResponse: SavedQueryCreated = {
  id: "sq-3",
  workspace_id: WORKSPACE_ID,
  name: "New saved query",
};

export const queryStreamEvents: QueryStreamEvent[] = [
  { type: "meta", pid: 4242 },
  {
    type: "chunk",
    chunk: 0,
    columns: ["id", "email"],
    count: 1,
    rows: [{ id: "1", email: "a@example.test" }],
  },
  {
    type: "chunk",
    chunk: 1,
    columns: ["id", "email"],
    count: 1,
    rows: [{ id: "2", email: "b@example.test" }],
  },
  { type: "done" },
];
