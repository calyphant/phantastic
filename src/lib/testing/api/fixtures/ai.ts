import type {
  AiChatSessionListResponse,
  AiChatSessionResponse,
  AiContextTaskResponse,
  AiOptimizeResponse,
  AiQuotaResponse,
  AiSqlMigrationResponse,
  AiStatusResponse,
  AiStreamEvent,
  SqlPreviewResponse,
} from "#lib/api/generated/types.gen.ts";
import { CONNECTION_ID, WORKSPACE_ID } from "./query.ts";

export { CONNECTION_ID, WORKSPACE_ID };

export const aiStatusAvailable: AiStatusResponse = {
  available: true,
  chat_enabled: true,
  default_model: "gemini-2.5-flash",
  thinking_model: "gemini-2.5-pro",
};

export const aiStatusNoChat: AiStatusResponse = {
  ...aiStatusAvailable,
  chat_enabled: false,
};

export const aiStatusUnavailable: AiStatusResponse = {
  ...aiStatusAvailable,
  available: false,
  chat_enabled: false,
};

function nextUtcMidnightIso(): string {
  const d = new Date();
  d.setUTCHours(24, 0, 0, 0);
  return d.toISOString();
}

export const aiQuotaHealthy: AiQuotaResponse = {
  tier: "team",
  daily_limit: 100,
  used_today: 12,
  remaining: 88,
  unlimited: false,
  resets_at: nextUtcMidnightIso(),
};

export const aiQuotaLow: AiQuotaResponse = {
  tier: "explorer",
  daily_limit: 10,
  used_today: 8,
  remaining: 2,
  unlimited: false,
  resets_at: nextUtcMidnightIso(),
};

export const aiQuotaExhausted: AiQuotaResponse = {
  tier: "explorer",
  daily_limit: 10,
  used_today: 10,
  remaining: 0,
  unlimited: false,
  resets_at: nextUtcMidnightIso(),
};

export const aiOptimizeResponse: AiOptimizeResponse = {
  model_used: "gemini-2.5-flash",
  suggestions: {
    indexes: ["CREATE INDEX idx_orders_user_id ON public.orders (user_id);"],
    rewrites: [
      {
        original: "SELECT * FROM public.orders WHERE user_id = 1;",
        improved: "SELECT id, total_cents FROM public.orders WHERE user_id = 1;",
        reason: "Avoid fetching unused columns.",
      },
    ],
    warnings: ["Index creation on large tables should run concurrently in production."],
  },
};

export const aiContextTaskResponse: AiContextTaskResponse = {
  contract_version: "ai.v1",
  task: "result_analyze",
  summary: "Revenue grew steadily across the period.",
  analysis: "## Findings\n\n- **Peak day** was Friday.\n- No anomalies detected.",
  evidence: [
    { type: "sql", value: "SELECT day, revenue FROM analytics.daily_revenue;" },
    {
      type: "context",
      value: {
        sql: "SELECT day, revenue FROM analytics.daily_revenue;",
        schema_snapshot: null,
        execution_plan: null,
        runtime_metrics: { duration_ms: 14, row_count: 2 },
        sample_rows: null,
        error_payload: null,
        table_profile: null,
        user_constraints: null,
      },
    },
  ],
  assumptions: ["Rows represent settled invoices."],
  warnings: [],
  confidence: { level: "high", reason: "Complete non-truncated sample." },
  safety: {
    execution_performed: false,
    destructive_possible: false,
  },
  meta: {
    connection_id: CONNECTION_ID,
    workspace_id: WORKSPACE_ID,
    request_id: "req-ai-task-1",
    surface: "results",
    task: "result_analyze",
    parity_metric_key: "ai.result_analyze",
    model_used: "gemini-2.5-flash",
    latency_ms: 420,
    context_bytes: 512,
  },
  suggested_actions: [
    {
      type: "validation_check",
      risk_level: "low",
      rationale: "Verify index usage on orders.",
      payload: { action: "run_explain_analyze" },
    },
    {
      type: "sql_rewrite",
      risk_level: "medium",
      rationale: "Reduce transferred payload.",
      payload: {
        indexes: ["CREATE INDEX idx_daily_revenue_day ON analytics.daily_revenue (day);"],
        rewrites: [
          {
            original: "SELECT day, revenue FROM analytics.daily_revenue;",
            improved: "SELECT day, revenue FROM analytics.daily_revenue LIMIT 100;",
            reason: "Bound rows returned.",
          },
        ],
      },
    },
  ],
};

export const aiChatSession: AiChatSessionResponse = {
  session_id: "chat-1",
  workspace_id: WORKSPACE_ID,
  connection_id: CONNECTION_ID,
  user_id: "user-1",
  created_at: "2026-12-25T10:00:00+00:00",
  updated_at: "2026-12-25T10:05:00+00:00",
  scope: {
    sql: "SELECT id FROM public.orders;",
    schema_snapshot: null,
    execution_plan: null,
    runtime_metrics: null,
    sample_rows: null,
    error_payload: null,
    table_profile: null,
    user_constraints: null,
  },
  turns: [
    {
      role: "user",
      text: "Why is this query slow?",
      ts: "2026-12-25T10:01:00+00:00",
    },
    {
      role: "model",
      text: "It performs a sequential scan on `orders`.",
      ts: "2026-12-25T10:01:02+00:00",
    },
  ],
};

export const aiChatSessionList: AiChatSessionListResponse = {
  sessions: [aiChatSession],
  total: 1,
};

export const aiSchemaChangePreview: SqlPreviewResponse = {
  dry_run: true,
  affected_objects: [],
  risk_level: "safe",
  risk_reasons: [],
  client_schema_epoch: 7,
  requires_confirmation: false,
  warnings: [],
  conflicts: [],
  next_actions: [],
  sql: ["ALTER TABLE public.users ADD COLUMN nickname text;"],
};

export const aiSqlMigrationResponse: AiSqlMigrationResponse = {
  migration_id: "mig-ai-1",
  version: "0005",
  label: "Add orders index",
  generated_by: "ai",
  syntax_valid: true,
  has_conflict: false,
  conflict_report: null,
  parser_fallback_objects: [],
  advisory_only: true,
  advisory_conflict_explanation: "AI notes low contention expected.",
  parent_id: "mig-0004",
  series_id: "ser-main",
};

export const aiStreamEvents: AiStreamEvent[] = [
  { type: "chunk", text: "SELECT id " },
  { type: "chunk", text: "FROM public.users;" },
  { type: "done" },
];
