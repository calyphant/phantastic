# AI Documentation

## Overview

The AI domain provides AI-powered SQL assistance for database workspaces. It translates natural language to SQL, explains queries in plain English, suggests query optimizations, runs typed context-aware AI tasks, registers AI-generated schema changes, and registers AI-generated SQL as migration records. All AI calls are powered by Google Gemini. Every AI request burns quota from the caller's daily allowance, enforced atomically via Redis. All connection-scoped endpoints verify workspace ownership before execution to prevent IDOR.

### Base URL

```txt
/api/v1/ai
```

### Authentication

All routes require `Authorization: Bearer <access_token>` except `GET /ai/status`, which is public (rate-limited).

### Headers

| Header          | Required        | Description        |
| --------------- | --------------- | ------------------ |
| `Authorization` | Yes             | `Bearer <token>`   |
| `Content-Type`  | Yes (mutations) | `application/json` |

### Quota

Every AI request burns quota from the caller's daily allowance. Standard requests cost 1 unit. Thinking model requests (`use_thinking_model: true`) cost 3 units. Quota resets at midnight UTC.

| Field | Description |
| --- | --- |
| `daily_limit` | Maximum units per day, determined by billing tier |
| `used_today` | Units consumed since midnight UTC |
| `remaining` | `daily_limit - used_today` |
| `resets_at` | Next midnight UTC in ISO 8601 |

### Schema Cache Prerequisite

The NL-to-SQL (`POST /{connection_id}/sql`) and optimize (`POST /{connection_id}/optimize`) endpoints require a Google Prompt Cache to be present in Redis for the target connection. This cache is generated asynchronously by a background worker after a database sync. If the cache is not ready, these endpoints return `400`.

### Rate Limiting

Most endpoints are rate-limited at `RATE_LIMIT_AI` (default: 10/minute per caller). Exceeding the limit returns `429`. The `/schema-change` and `/sql/migration` endpoints are **not** rate-limited.

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `400` | 400 | Schema cache not ready for this connection, or SQL validation failure (migration registration) |
| `401` | 401 | Missing, expired, or invalid authentication token |
| `403` | 403 | Workspace context missing, connection does not belong to workspace, or insufficient privileges |
| `404` | 404 | Connection not found (migration registration only) |
| `413` | 413 | AI context payload exceeds allowed size |
| `422` | 422 | Pydantic validation failure, missing required context field, unsupported task, or invalid safety mode |
| `429` | 429 | Daily AI quota exhausted or rate limit exceeded |
| `502` | 502 | Upstream AI provider rejected the request or returned empty/unparseable response |
| `503` | 503 | AI features globally disabled, task router disabled, or quota service (Redis) unavailable |

---

## GET /status

Check whether AI features are globally enabled and which models are active.

### Frontend intent

Call on app load or settings page to determine whether to show AI-related UI. If `available` is `false`, hide all AI features.

### Authentication

Public. No token required. Rate-limited.

### Request

No parameters.

### Response

Status: `200`

```json
{
  "available": true,
  "default_model": "gemini-2.5-flash",
  "thinking_model": "gemini-2.5-flash-thinking",
  "chat_enabled": false,
  "free_tasks": ["query_explain", "table_explain"]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `available` | boolean | `false` means all AI endpoints will return `503` |
| `default_model` | string | Model used for standard requests |
| `thinking_model` | string | Model used when `use_thinking_model: true` |
| `chat_enabled` | boolean | Whether the multi-turn chat endpoints are live. This is the exact gate the chat routes enforce — do not mount chat UI when `false` (the routes return `503`). May change between this call and a later turn; the routes stay authoritative. |
| `free_tasks` | string[] | Task names that run free (rate-capped only, no credit debit). Every other task debits AI credits and returns `402` at zero balance. Use to show a credit badge / gate paid actions. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Always |
| `429` | Rate limit exceeded |

---

## GET /quota

Return the calling user's current AI request quota status.

### Frontend intent

Call to display remaining AI credits in the UI. Use `remaining` to show a counter or disable the AI button when zero.

### Authentication

Bearer token required.

### Request

No parameters.

### Response

Status: `200`

```json
{
  "tier": "team",
  "daily_limit": 100,
  "used_today": 37,
  "remaining": 63,
  "unlimited": false,
  "resets_at": "2026-06-28T00:00:00+00:00"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `tier` | string | Caller's billing tier |
| `daily_limit` | integer | Maximum units per day for this tier |
| `used_today` | integer | Units burned today (UTC) |
| `remaining` | integer | `max(0, daily_limit - used_today)` |
| `unlimited` | boolean | Always `false` (reserved for future enterprise plans) |
| `resets_at` | string | Next midnight UTC, ISO 8601 |

### Backend behavior

- Reads the Redis counter for `ai_quota:{user_id}:{today}`.
- If Redis is unavailable, `used_today` defaults to `0` (graceful degradation, not a billing enforcement path).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Always (even if Redis is down) |
| `429` | Rate limit exceeded |

---

## POST /{connection_id}/sql

Translate natural language to SQL and stream the result via SSE.

### Frontend intent

Call when the user types a natural-language question in the query editor. Open an `EventSource` to the response URL. Append `chunk` events to the SQL editor. On `done`, the SQL is complete. On `error`, show the error message.

### Authentication

Bearer token required. Connection must belong to the caller's active workspace.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `natural_language` | string | Yes | 1-2000 chars | The user's question |
| `use_thinking_model` | boolean | No | default `false` | Burns 3x quota |

```json
{
  "natural_language": "Show me the top 10 customers by revenue",
  "use_thinking_model": false
}
```

### Response

Status: `200` — `text/event-stream`

The response is an SSE stream. Events:

| Event type | Fields | When |
| --- | --- | --- |
| `chunk` | `text` | Each token/fragment of generated SQL |
| `done` | — | Stream complete, SQL is finished |
| `error` | `error` | Upstream failure or provider rejection |

```txt
: <4096 spaces>

data: {"type": "chunk", "text": "SELECT c.name, SUM(o.total) "}

data: {"type": "chunk", "text": "AS revenue FROM customers c "}

data: {"type": "done"}
```

The initial `: <4096 spaces>` comment line forces proxy buffers to flush.

### Backend behavior

- Validates `AI_AVAILABLE`.
- Burns quota atomically (1 or 3 units).
- Fetches Google Prompt Cache URI from Redis. If missing, returns `400`.
- Opens a streaming connection to Gemini `streamGenerateContent`.
- Proxies token chunks as SSE events.
- On upstream failure, yields an `error` event (does not close with an HTTP error, since the stream is already open).

### Frontend behavior

- Open `EventSource` on this URL.
- Accumulate `chunk` text into the SQL editor.
- On `done`, mark the SQL as complete and enable the "Run" button.
- On `error`, show the error message and close the connection.
- Do not retry automatically — the user should re-submit.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Stream opened (errors delivered as SSE events) |
| `400` | Schema cache not ready |
| `403` | Connection not in workspace |
| `429` | Quota exhausted |
| `503` | AI disabled or quota service unavailable |

---

## POST /{connection_id}/explain

Explain a SQL query in plain English via SSE stream.

### Frontend intent

Call when the user clicks "Explain" on a SQL query. Open an `EventSource`. The `chunk` event contains the full explanation text. On `done`, display the explanation.

### Authentication

Bearer token required. Connection must belong to the caller's active workspace.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `sql` | string | Yes | 1-15000 chars | The SQL to explain |
| `use_thinking_model` | boolean | No | default `false` | Burns 3x quota |

```json
{
  "sql": "SELECT * FROM orders WHERE status = 'pending' ORDER BY created_at DESC LIMIT 100",
  "use_thinking_model": false
}
```

### Response

Status: `200` — `text/event-stream`

| Event type | Fields | When |
| --- | --- | --- |
| `chunk` | `text` | The full explanation text (single event) |
| `done` | — | Stream complete |
| `error` | `error`, optionally `status` | Failure — `status` carries the HTTP code when the failure is a known error (quota, validation, etc.) |

```txt
: <4096 spaces>

data: {"type": "chunk", "text": "This query looks at the orders table..."}

data: {"type": "done"}
```

### Backend behavior

- Delegates to `_execute_ai_v1_task` with task `query_explain`.
- Burns quota, enforces safety policy, governs context.
- Calls Gemini single-shot (not streaming) and returns the result as one SSE `chunk`.
- If `_execute_ai_v1_task` raises `HTTPException` (quota, auth, validation), the SSE error event includes the specific `status` code and `error` detail.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Stream opened (errors delivered as SSE events) |
| `403` | Connection not in workspace |

The following error conditions are delivered as SSE `error` events (with a `status` field) rather than HTTP status codes, since the stream is already open:

| SSE `status` | When |
| --- | --- |
| `400` | Schema cache not ready |
| `413` | Context payload too large |
| `422` | Missing `context.sql` or invalid safety mode |
| `429` | Quota exhausted |
| `502` | Upstream AI error |
| `503` | AI disabled, task router disabled, or quota service unavailable |

If an unexpected error occurs, the SSE error event contains only an `error` field with no `status`.

---

## POST /{connection_id}/optimize

Analyze SQL and return indexing and rewrite suggestions.

### Frontend intent

Call when the user clicks "Optimize" on a query. Returns structured JSON (not SSE). Display suggestions in a card layout with index SQL, rewrite diffs, and warnings.

### Authentication

Bearer token required. Connection must belong to the caller's active workspace.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `sql` | string | Yes | 1-15000 chars | The SQL to optimize |
| `use_thinking_model` | boolean | No | default `false` | Burns 3x quota |

```json
{
  "sql": "SELECT * FROM orders WHERE user_id = 'abc' ORDER BY created_at",
  "use_thinking_model": false
}
```

### Response

Status: `200`

```json
{
  "suggestions": {
    "indexes": [
      "CREATE INDEX idx_orders_user_created ON orders (user_id, created_at DESC)"
    ],
    "rewrites": [
      {
        "original": "SELECT *",
        "improved": "SELECT id, user_id, total, created_at",
        "reason": "Selecting only needed columns avoids full-row reads"
      }
    ],
    "warnings": [
      "Potentially destructive SQL detected in suggestions; review carefully before use."
    ]
  },
  "model_used": "gemini-2.5-flash"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `suggestions.indexes` | string[] | Complete `CREATE INDEX` statements, ready to execute |
| `suggestions.rewrites` | object[] | Each has `original`, `improved`, `reason` |
| `suggestions.warnings` | string[] | Safety warnings (e.g., destructive SQL detected) |
| `model_used` | string | Which model generated the suggestions |

### Backend behavior

- Delegates to `_execute_ai_v1_task` with task `query_optimize`.
- Requires `AI_TASK_ROUTER_V1_ENABLED` — returns `503` if the task router is disabled.
- Burns quota once (handled inside the task executor).
- Requires schema cache in Redis.
- Uses Gemini JSON mode (`responseMimeType: application/json`).
- Scans the AI output for destructive SQL patterns (`DROP`, `TRUNCATE`, `DELETE`, `UPDATE`, `ALTER`) and appends a warning if found.

### Frontend behavior

- Display each index suggestion with a "Copy SQL" button.
- Display rewrites as a diff view (original vs. improved).
- If `warnings` is non-empty, show a caution banner.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Suggestions generated |
| `400` | Schema cache not ready |
| `403` | Connection not in workspace |
| `413` | Context payload too large |
| `422` | Missing `sql` or invalid safety policy |
| `429` | Quota exhausted |
| `502` | Upstream AI error |
| `503` | AI disabled or quota service unavailable |

---

## POST /{connection_id}/task

Run a typed AI task via the ai.v1 contract. This is the canonical task execution endpoint.

### Frontend intent

Call for context-aware AI tasks — explaining tables, assisting with schema questions, analyzing query results, or suggesting error fixes. The task type and context are provided in the request body. The response is a structured envelope with analysis, evidence, suggestions, and confidence metadata.

### Authentication

Bearer token required. Connection must belong to the caller's active workspace.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `contract_version` | string | No | fixed `"ai.v1"` | Defaults to `"ai.v1"` |
| `task` | string | Yes | one of: `query_explain`, `query_optimize`, `table_explain`, `schema_assist`, `result_analyze`, `error_fix` | Task type |
| `intent` | string | Yes | 1-500 chars | What the user wants to know |
| `context` | object | No | see below | Context envelope |
| `safety` | object | Yes | see below | Safety policy (must be read-only) |
| `use_thinking_model` | boolean | No | default `false` | Burns 3x quota |

**`context` fields** (all optional):

| Field | Type | Notes |
| --- | --- | --- |
| `sql` | string | Required for `query_explain` and `query_optimize` |
| `schema_snapshot` | object | Table/column schema context |
| `table_profile` | object | Table statistics |
| `sample_rows` | object[] | Sample data rows (capped at 20, sensitive columns masked) |
| `execution_plan` | object | `EXPLAIN ANALYZE` output |
| `runtime_metrics` | object | Query timing/performance data |
| `error_payload` | object | Error details for `error_fix` task |
| `user_constraints` | object | User-specified constraints |

**`safety` fields** (all required, all must be the exact values shown):

| Field | Type | Value | Notes |
| --- | --- | --- | --- |
| `mode` | string | `"read_only_assistant"` | Only allowed mode |
| `allow_execution` | boolean | `false` | Must be false |
| `allow_destructive_sql` | boolean | `false` | Must be false |

```json
{
  "task": "table_explain",
  "intent": "What does this table store and how is it used?",
  "context": {
    "schema_snapshot": {
      "table": "orders",
      "columns": ["id", "user_id", "total", "status", "created_at"]
    }
  },
  "safety": {
    "mode": "read_only_assistant",
    "allow_execution": false,
    "allow_destructive_sql": false
  }
}
```

### Response

Status: `200`

```json
{
  "contract_version": "ai.v1",
  "task": "table_explain",
  "summary": "The orders table tracks customer purchases.",
  "analysis": "The orders table tracks customer purchases. Each row represents...",
  "evidence": [
    {"type": "context", "value": {"schema_snapshot": {"table": "orders"}}}
  ],
  "warnings": [],
  "assumptions": [
    "Response quality depends on context completeness provided in the request envelope."
  ],
  "suggested_actions": [],
  "confidence": {
    "level": "medium",
    "reason": "Generated from provided context without direct execution."
  },
  "safety": {
    "destructive_possible": false,
    "execution_performed": false
  },
  "meta": {
    "model_used": "gemini-2.5-flash",
    "request_id": "abc-123",
    "latency_ms": 1200,
    "workspace_id": "uuid",
    "connection_id": "uuid",
    "context_bytes": 4500,
    "task": "table_explain",
    "surface": "table",
    "parity_metric_key": "ai.surface.table.v1"
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `contract_version` | string | Always `"ai.v1"` |
| `task` | string | Echoes the requested task |
| `summary` | string | One-line summary (first line of analysis) |
| `analysis` | string | Full AI-generated analysis |
| `evidence` | object[] | Context evidence used for the analysis |
| `warnings` | string[] | Safety/quality warnings |
| `assumptions` | string[] | Assumptions the AI made |
| `suggested_actions` | object[] | Each has `type`, `payload`, `rationale`, `risk_level` |
| `confidence` | object | `level` (`low`/`medium`/`high`) and `reason` |
| `safety` | object | `destructive_possible` and `execution_performed` (always `false`) |
| `meta` | object | Telemetry: model, latency, context size, parity metric key |

### Backend behavior

- Validates safety policy (must be read-only).
- Burns quota atomically (1 or 3 units).
- Sanitizes context: masks sensitive keys, caps sample rows at 20, applies denylist.
- Enforces context size limit (default 50KB).
- Dispatches to the appropriate AI helper based on task type.
- Wraps the AI response in the ai.v1 envelope.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Task completed |
| `400` | Schema cache not ready (optimize tasks) |
| `403` | Connection not in workspace |
| `413` | Context payload exceeds size limit |
| `422` | Missing `context.sql` for query tasks, unsupported task, or invalid safety mode |
| `429` | Quota exhausted |
| `502` | Upstream AI error |
| `503` | AI disabled, task router disabled, or quota service unavailable |

---

## POST /{connection_id}/task/stream

Streaming variant of `POST /{connection_id}/task`. Same ai.v1 request contract, but delivers the response incrementally over SSE instead of as one blocking JSON body.

### Frontend intent

Call instead of `POST /{connection_id}/task` when the UI wants incremental token reveal (e.g. a live-typing AI panel) rather than a spinner-then-full-response experience. Open an `EventSource`, append each `chunk` event's `text` to the displayed answer, and stop on `done`.

### Authentication

Bearer token required. Connection must belong to the caller's active workspace.

### Request

Body: `application/json` — identical to `POST /{connection_id}/task` (see that section for the full `contract_version`, `task`, `intent`, `context`, `safety`, `use_thinking_model` field table).

```json
{
  "task": "table_explain",
  "intent": "What does this table store and how is it used?",
  "context": {
    "schema_snapshot": {
      "table": "orders",
      "columns": ["id", "user_id", "total", "status", "created_at"]
    }
  },
  "safety": {
    "mode": "read_only_assistant",
    "allow_execution": false,
    "allow_destructive_sql": false
  }
}
```

### Response

Status: `200` — `text/event-stream`

| Event type | Fields | When |
| --- | --- | --- |
| `chunk` | `text` | An incremental text delta. Multiple `chunk` events are sent per request for `query_explain`, `table_explain`, `schema_assist`, `result_analyze`, and `error_fix`. |
| `done` | — | Stream complete |
| `error` | `error`, optionally `status` | Failure — `status` carries the HTTP code when the failure is a known error (quota, validation, etc.) |

```txt
: <4096 spaces>

data: {"type": "chunk", "text": "The orders"}

data: {"type": "chunk", "text": " table tracks"}

data: {"type": "chunk", "text": " customer purchases."}

data: {"type": "done"}
```

**`task: "query_optimize"` does not stream token-by-token.** The model returns structured JSON for this task (`{"indexes": [...], "rewrites": [...], "warnings": [...]}`), which cannot be usefully split into incremental text. For this task only, the endpoint sends a single `chunk` event containing the full JSON string, then `done` — the same shape as `POST /{connection_id}/explain` today.

### Backend behavior

- Runs the same validation/quota/context-governance prologue as `POST /{connection_id}/task`.
- For `query_explain`, `table_explain`, `schema_assist`, `result_analyze`, `error_fix`: calls Gemini's `streamGenerateContent` SSE endpoint and forwards each text delta as a `chunk` event as it arrives.
- For `query_optimize`: calls Gemini single-shot (same as the non-streaming `/task` path) and emits the structured result as one `chunk` event.
- Does not wrap the response in the `AIContextTaskResponse` envelope (no `summary`, `evidence`, `confidence`, etc.) — only raw text/JSON deltas plus the SSE envelope. Callers needing the full structured envelope should use `POST /{connection_id}/task` instead.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Stream opened (errors delivered as SSE events) |
| `403` | Connection not in workspace |

The following error conditions are delivered as SSE `error` events (with a `status` field) rather than HTTP status codes, since the stream is already open:

| SSE `status` | When |
| --- | --- |
| `400` | Schema cache not ready (optimize task) |
| `413` | Context payload too large |
| `422` | Missing `context.sql`, unsupported task, or invalid safety mode |
| `429` | Quota exhausted |
| `502` | Upstream AI error |
| `503` | AI disabled, task router disabled, or quota service unavailable |

If an unexpected error occurs, the SSE error event contains only an `error` field with no `status`.

---

## POST /{connection_id}/schema-change

Register a server-compiled schema change from an AI structured suggestion.

### Frontend intent

Call when the user accepts a structured schema suggestion from the AI (add column, create index, add unique constraint, create RLS policy). Supports dry-run mode to preview the SQL without registering it.

### Authentication

Bearer token required. Connection must belong to the caller's active workspace.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `action` | string | Yes | one of: `add_column`, `create_index`, `add_unique_constraint`, `create_policy` | Schema change type |
| `schema_name` | string | No | default `"public"`, alphanumeric + underscore | Target schema |
| `table_name` | string | Yes | alphanumeric + underscore | Target table |
| `column` | object | Conditional | Required for `add_column` | Column definition |
| `index` | object | Conditional | Required for `create_index` | Index definition |
| `constraint` | object | Conditional | Required for `add_unique_constraint` | Constraint definition |
| `policy` | object | Conditional | Required for `create_policy` | RLS policy definition |
| `dry_run` | boolean | No | default `false` | If `true`, returns SQL without registering |
| `apply_mode` | string | No | `pending` (default) | Migration apply mode |
| `base_schema_epoch` | integer | No | >= 0 | Schema epoch for staleness detection |
| `confirmed` | boolean | No | default `false` | Whether the user confirmed the change |
| `confirm_token` | string | No | — | Confirmation token for gated changes |

```json
{
  "action": "create_index",
  "table_name": "orders",
  "index": {
    "name": "idx_orders_user_created",
    "columns": ["user_id", "created_at"],
    "unique": false
  },
  "dry_run": true
}
```

### Response (dry run)

Status: `200`

```json
{
  "sql": ["CREATE INDEX idx_orders_user_created ON public.orders (user_id, created_at)"],
  "dry_run": true,
  "status": null,
  "error": null
}
```

### Response (registered)

Status: `200`

Returns the schema change registration result from the migrations domain. Shape depends on `register_schema_change` — see [migrations.md](./migrations.md).

### Backend behavior

- Compiles the structured request into SQL using the schema builder.
- Generates `down_sql` (rollback) where possible (not for RLS policies).
- If `create_policy`, sets `risk_level` to `security_sensitive`.
- If `dry_run`, returns the SQL without touching the database.
- Otherwise, creates a `SchemaChangePlan` and delegates to `register_schema_change`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Schema change registered or dry-run returned |
| `403` | Connection not in workspace |
| `422` | Missing required field for the action (e.g., no `column` for `add_column`) |

---

## POST /{connection_id}/sql/migration

Register accepted AI-generated SQL as a migration record.

### Frontend intent

Call when the user accepts AI-generated SQL and wants to register it as a tracked migration. The response includes conflict detection results and parser-extracted objects.

### Authentication

Bearer token required. Connection must belong to the caller's active workspace.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `label` | string | Yes | 1-255 chars | Migration label |
| `sql` | string | Yes | 1-250000 chars | The up SQL |
| `down_sql` | string | No | max 250000 chars | Rollback SQL |
| `advisory_conflict_explanation` | string | No | max 5000 chars | AI-generated conflict explanation (display only, never bypasses checks) |

```json
{
  "label": "Add orders index from AI suggestion",
  "sql": "CREATE INDEX idx_orders_user ON orders (user_id);",
  "down_sql": "DROP INDEX idx_orders_user;"
}
```

### Response

Status: `200`

```json
{
  "migration_id": "uuid",
  "version": "20260627_143000_abc",
  "label": "Add orders index from AI suggestion",
  "generated_by": "ai",
  "syntax_valid": true,
  "has_conflict": false,
  "conflict_report": null,
  "advisory_conflict_explanation": null,
  "advisory_only": true,
  "parser_fallback_objects": [
    {"type": "index", "name": "idx_orders_user", "table": "orders"}
  ],
  "parent_id": "uuid-or-null",
  "series_id": "uuid"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `migration_id` | UUID | The created migration record ID |
| `version` | string | Auto-generated version string |
| `generated_by` | string | Always `"ai"` |
| `syntax_valid` | boolean or null | Whether the SQL parsed correctly |
| `has_conflict` | boolean | Whether conflicts were detected with other pending migrations |
| `conflict_report` | object or null | Detailed conflict report if `has_conflict` is true |
| `advisory_conflict_explanation` | string or null | Echoed from request — display only |
| `advisory_only` | boolean | Always `true` — the AI explanation is advisory, not authoritative |
| `parser_fallback_objects` | object[] | Structured objects extracted from the SQL by the AST parser |
| `parent_id` | UUID or null | Parent migration in the series linked list |
| `series_id` | UUID | Migration series this record belongs to |

### Backend behavior

- Fetches and decrypts the connection URL.
- Delegates to `migrations_service.create_migration` with `generated_by="ai"`.
- Runs SQL validation and conflict detection (not skipped).
- Returns the migration record with parser-extracted objects.

### Frontend behavior

- Show `has_conflict: true` with a warning badge.
- Display `parser_fallback_objects` as a structured preview of what the migration will create/alter.
- The `advisory_conflict_explanation` is for display only — never use it to bypass conflict resolution.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Migration registered |
| `400` | SQL validation failure or other value error |
| `403` | Insufficient privileges or connection not in workspace |
| `404` | Connection not found |

---

## Multi-Turn Chat (ai.chat.v1)

A floating assistant scoped to one database connection: pick schema/table context, ask, and reply
to answers in a conversation the server remembers. Shipped **dark** — every route below returns
`503` unless both `AI_AVAILABLE` and `AI_CHAT_ENABLED` are true. Check `chat_enabled` on
`GET /status` before mounting chat UI.

**Session model.** A session is pinned to one connection and holds the transcript **server-side**,
so each turn sends only the new message (never the whole history — that is what avoids a mid-chat
`413`). The context scope is governed **once** at create with the same allowed-keys and
sensitive-column denylist as `POST /{connection_id}/task`. Sessions live in Redis with a sliding
24h TTL (each turn resets it), are bounded (max 20 turns / 100 KB transcript — oldest turns drop,
scope is kept), and are capped at 5 active sessions per user.

**Safety.** Read-only is enforced on **every** turn, not just create; `safety` must be
`{ "mode": "read_only_assistant", "allow_execution": false, "allow_destructive_sql": false }`.
Chat has **no apply path** — actionable suggestions are advisory; to actually change schema, use
`POST /{connection_id}/schema-change`. `safety.execution_performed` in the terminal frame is always
the literal `false`.

**Cost.** A chat turn is credit-gated (not in `free_tasks`): it consumes one quota unit and one AI
credit, settled only after the stream completes. A zero-credit workspace gets `402` before the
model is called. A failed or aborted turn is charged nothing.

**Ownership.** A session is private to the user who created it — not shared workspace-wide.
Sharing a session with other workspace members is not supported yet. A session owned by another
workspace, owned by another user in the same workspace, or missing/expired, all return `404` —
existence is never confirmed either way.

### POST /{connection_id}/chat/sessions

Open a chat session pinned to `connection_id`. Governs the scope once and returns a session id.

**Request** — Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `scope` | object | No | Same keys as `context` on `/task` | Schema/table context the whole conversation is grounded in. Governed and denylist-masked once here. |
| `safety` | object | Yes | Must be the read-only literal (see above) | Rejected with `422` otherwise. |

**Response** — Status `201`

```json
{
  "contract_version": "ai.chat.v1",
  "session_id": "uuid",
  "connection_id": "uuid",
  "scope_summary": { "keys": ["schema_snapshot", "sql"] },
  "expires_at": "2026-07-18T10:30:00Z"
}
```

**Status Codes**

| Code | When |
| --- | --- |
| `201` | Session created |
| `402` | (on first turn, not create) — see the turn route |
| `409` | User already has 5 active sessions (`AI_CHAT_MAX_SESSIONS_PER_USER`) |
| `413` | Governed scope exceeds `AI_CONTEXT_MAX_BYTES` |
| `422` | `safety` is not the read-only literal |
| `503` | Chat disabled (`AI_CHAT_ENABLED` / `AI_AVAILABLE` false) |

### POST /{connection_id}/chat/sessions/{session_id}

Send one user message. Streams the model reply as SSE, then a terminal envelope frame. Response
media type `text/event-stream`.

**Request** — Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `message` | string | Yes | 1–8000 chars | The user's new turn. |
| `safety` | object | Yes | Read-only literal | Re-validated on every turn. |
| `use_thinking_model` | boolean | No | — | Defaults `false`. `true` burns 3× quota/credit. |

Optional `Idempotency-Key` header — a retry of the same turn does not double-charge credit.

**SSE frames** (each is a `data:` line with a JSON object):

| `type` | Fields | Meaning |
| --- | --- | --- |
| `chunk` | `text` | Incremental model output. Concatenate in order. |
| `envelope` | `suggested_actions`, `confidence`, `warnings`, `safety` | Terminal structured frame after the last chunk. `suggested_actions` is advisory (no apply path); `safety.execution_performed` is always `false`. |
| `done` | — | Stream complete. The turn is now persisted. |
| `error` | `error`, `status?` | Provider/stream failure. Nothing is persisted; the transcript is unchanged. |

The user + model turn pair is persisted **only** after `done`. On `error` or client disconnect,
nothing is appended.

**Status Codes** (pre-stream; once streaming starts, failures arrive as an `error` frame)

| Code | When |
| --- | --- |
| `200` | Stream opened |
| `402` | Workspace has no AI credit |
| `404` | Session missing, expired, cross-workspace, or not pinned to this connection |
| `422` | `safety` not read-only |
| `429` | Daily AI quota exhausted |
| `503` | Chat disabled |

### GET /{connection_id}/chat/sessions/{session_id}

Fetch a session transcript for reload / reconnect.

**Response** — Status `200`

```json
{
  "contract_version": "ai.chat.v1",
  "session_id": "uuid",
  "connection_id": "uuid",
  "turns": [
    { "role": "user", "text": "why is this query slow?", "ts": "2026-07-17T10:30:00Z" },
    { "role": "model", "text": "the WHERE clause is unindexed...", "ts": "2026-07-17T10:30:04Z" }
  ],
  "created_at": "2026-07-17T10:29:00Z",
  "updated_at": "2026-07-17T10:30:04Z",
  "expires_at": "2026-07-18T10:30:04Z"
}
```

| Code | When |
| --- | --- |
| `200` | Transcript returned |
| `404` | Session missing, expired, cross-workspace, or not on this connection |
| `503` | Chat disabled |

### DELETE /{connection_id}/chat/sessions/{session_id}

End a session. Returns `204` with no body.

| Code | When |
| --- | --- |
| `204` | Session deleted |
| `404` | Session missing, expired, cross-workspace, or not on this connection |
| `503` | Chat disabled |

### GET /{connection_id}/chat/sessions

List the caller's active sessions on this connection, newest first.

**Response** — Status `200`

```json
{
  "contract_version": "ai.chat.v1",
  "sessions": [
    {
      "session_id": "uuid",
      "connection_id": "uuid",
      "turn_count": 4,
      "created_at": "2026-07-17T10:29:00Z",
      "updated_at": "2026-07-17T10:35:00Z"
    }
  ]
}
```

| Code | When |
| --- | --- |
| `200` | List returned (may be empty) |
| `503` | Chat disabled |

---

## Changelog

### 2026-07-17 — NON-BREAKING

**Added**

- **Multi-turn chat (`ai.chat.v1`)** — five new routes under `/{connection_id}/chat/sessions` (create, turn, transcript, delete, list). Sessions are connection-pinned, server-held in Redis, read-only on every turn, and have no apply path. Shipped **dark** behind `AI_CHAT_ENABLED` (default off) — all five return `503` until enabled. See the Multi-Turn Chat section.
- `GET /status` response: `chat_enabled` (boolean) and `free_tasks` (string[]) fields.

**Changed**

- **Credit metering** — AI tasks now debit the workspace AI credit ledger. `query_explain` and `table_explain` remain free (rate-capped only, `free_tasks`). Every other task (`query_optimize`, `table_explain`'s siblings `schema_assist`, `result_analyze`, `error_fix`, plus chat) is credit-gated: it returns `402` when the workspace balance is zero and debits one credit on success. A failed generation is not charged. Previously no AI task touched the credit ledger.

**Impact**

- **New `402` on credit-gated tasks** — handle `402 Payment Required` on `POST /{connection_id}/task`, `/task/stream`, `/optimize`, `/sql`, and chat turns: surface an "add AI credits" prompt. `query_explain` / `table_explain` never return `402`.
- Read `free_tasks` from `GET /status` to know which features are free rather than hard-coding the list.
- Chat is a purely additive dark-launched feature — no existing route changed shape. Gate chat UI on `chat_enabled`.
- Send an `Idempotency-Key` on chat turns and credit-gated task requests to make network retries safe against double-charge.

---

### 2026-07-05

**Added**

- `POST /{connection_id}/task/stream` — streaming variant of `POST /{connection_id}/task`. Same ai.v1 request contract; delivers `query_explain`, `table_explain`, `schema_assist`, `result_analyze`, and `error_fix` as incremental SSE `chunk` events instead of one blocking response. `query_optimize` still returns as a single `chunk` (structured JSON output does not stream token-by-token).

**Impact**

- `POST /{connection_id}/task` and `POST /{connection_id}/explain` are unchanged — this is a new, opt-in endpoint, not a breaking change. Frontends wanting real incremental token reveal for AI Explain / AI panels should migrate to `/task/stream`; `/explain`'s SSE stream still delivers its explanation as a single `chunk` event.
