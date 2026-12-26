# AI Documentation

## Overview

The AI domain provides AI-powered SQL assistance for database workspaces. It translates natural language to SQL, explains queries in plain English, suggests query optimizations, runs typed context-aware AI tasks, registers AI-generated schema changes, and registers AI-generated SQL as migration records. All AI calls are powered by Google Gemini. Every AI generation request burns quota from the caller's daily allowance, enforced atomically via Redis (`GET /status` and `GET /quota` are quota-free reads). All connection-scoped endpoints verify workspace ownership before execution to prevent IDOR.

### Base URL

```txt
/api/v1/ai
```

### Authentication

All routes require `Authorization: Bearer <token>` — a JWT access token or a valid Calyphant API key — except `GET /ai/status`, which is public (rate-limited).

### Authorization & Guest Policy

- **Read/assist routes** (`GET /ai/quota`, `POST /ai/{id}/sql`, `POST /ai/{id}/explain`, `POST /ai/{id}/optimize`, `POST /ai/{id}/task`, `POST /ai/{id}/task/stream`, and chat routes): any authenticated workspace member (including read-only viewers and share-link guests) who owns access to the active workspace's connection.
- **Mutation routes** (`POST /ai/{id}/schema-change`, including `dry_run: true`, and `POST /ai/{id}/sql/migration`): require `editor` role or above and, for API keys, `write` scope or above. Viewers and share-link guests are rejected with `403 INSUFFICIENT_ROLE` (and `read`-scoped API keys with `403 API_KEY_SCOPE_INSUFFICIENT`) before plan compilation or migration registration.

### Headers

| Header          | Required        | Description        |
| --------------- | --------------- | ------------------ |
| `Authorization` | Yes             | `Bearer <token>`   |
| `Content-Type`  | Yes (mutations) | `application/json` |

### Quota

Every AI request burns quota from the caller's daily allowance. Standard requests cost 1 unit. Thinking model requests (`use_thinking_model: true`) cost 3 units. Quota resets at midnight UTC. Quota is burned only after cheap validation passes — `400` (schema cache not ready), `413` (context too large), and `422` (invalid safety / missing `context.sql`) do **not** consume quota (fail-fast ordering `safety → governance → sql-required → quota`). Tier resolution is cached 60s (allowlist/denylist) and 5 min (workspace tier, with immediate invalidation on billing tier change via `write_entitlement_snapshot`).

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
| `429` | 429 | Daily AI quota exhausted (`AI_QUOTA_EXHAUSTED`) or rate limit exceeded (`RATE_LIMITED`, via `RateLimitErrorResponse`) |
| `502` | 502 | Upstream AI provider rejected the request or returned empty/unparseable response |
| `503` | 503 | AI features globally disabled, task router disabled, or quota service (Redis) unavailable |

---

## GET /status

Check whether AI features are globally enabled and which models are active.

### Frontend intent

Call on app load or settings page to determine whether to show AI-related UI. If `available` is `false`, hide all AI features. If `chat_enabled` is `false`, hide chat UI instead of probing chat routes for `503 CHAT_DISABLED`.

### Authentication

Public. No token required. Rate-limited.

### Request

No parameters.

### Response

Status: `200`

```json
{
  "available": true,
  "chat_enabled": false,
  "default_model": "gemini-2.5-flash",
  "thinking_model": "gemini-2.5-flash-thinking"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `available` | boolean | `false` means AI generation endpoints return `503` (`GET /quota` still returns `200`) |
| `chat_enabled` | boolean | Reflects `AI_CHAT_ENABLED`; when `false`, all `/chat/*` routes return `503 CHAT_DISABLED` |
| `default_model` | string | Model used for standard requests |
| `thinking_model` | string | Model used when `use_thinking_model: true` |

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
| `401` | Missing, expired, or invalid credential |
| `429` | Rate limit exceeded |

---

## POST /{connection_id}/sql

Translate natural language to SQL and stream the result via SSE.

### Frontend intent

Call when the user types a natural-language question in the query editor. Send a streaming `fetch` POST request with an `AbortController` and parse the SSE response body (do not use native `EventSource`, which is GET-only and cannot send auth headers or a JSON body). Append `chunk` events to the SQL editor. On `done`, the SQL is complete. On `error`, show the error message.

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

The server prompts the model to output pure PostgreSQL SQL with no markdown fences and strips surrounding markdown code fences (` ```sql ... ``` `) server-side across chunk boundaries before emitting `chunk` events. Clients should still treat streamed SQL as untrusted before execution.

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
- Fetches Google Prompt Cache URI from Redis. If missing, returns `400`; if Redis is unavailable, returns `503` (distinguishes genuine miss from infrastructure failure).
- Burns quota atomically (1 or 3 units) **only after** cache validation — `400` does not consume quota.
- Opens a streaming connection to Gemini `streamGenerateContent`.
- Proxies token chunks as SSE events.
- On upstream failure, yields an `error` event (does not close with an HTTP error, since the stream is already open).

### Frontend behavior

- Send a `fetch` POST request and read the response stream as SSE (e.g., `readSse`).
- Accumulate `chunk` text into the SQL editor.
- On `done`, mark the SQL as complete and enable the "Run" button.
- On `error`, show the error message and close the connection.
- Do not retry automatically — the user should re-submit.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Stream opened (errors delivered as SSE events) |
| `400` | Schema cache not ready |
| `401` | Missing, expired, or invalid credential |
| `403` | Connection not in workspace |
| `422` | Body validation fails (`natural_language` missing or outside 1–2000 chars) |
| `429` | Quota exhausted (also: pre-stream rate limiter) |
| `503` | AI disabled or quota service unavailable |

---

## POST /{connection_id}/explain

Explain a SQL query in plain English via SSE stream.

### Frontend intent

Call when the user clicks "Explain" on a SQL query. Send a streaming `fetch` POST request and parse the SSE response body (do not use native `EventSource`, which is GET-only and cannot send auth headers or a JSON body). The `chunk` event contains the full explanation text. On `done`, display the explanation.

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
| `401` | Missing, expired, or invalid credential |
| `403` | Connection not in workspace |
| `413` | AI context payload exceeds allowed size. |
| `502` | `AI_PROVIDER_FAILED`: The AI provider failed to answer. |

The following error conditions are delivered as SSE `error` events (with a `status` field) rather than HTTP status codes, since the stream is already open:

| SSE `status` | When |
| --- | --- |
| `413` | Context payload too large (unreachable via this route — `sql` is capped at 15000 chars; listed for prologue completeness) |
| `422` | Missing `context.sql` or invalid safety mode (unreachable via this route — safety is hardcoded and `sql` is always non-empty) |
| `429` | Quota exhausted |
| `502` | Upstream AI error |
| `503` | AI disabled, task router disabled, or quota service unavailable |

Note: `POST /{connection_id}/explain` never returns `400` — it does not require a schema cache (only `POST /{connection_id}/optimize` and `POST /{connection_id}/sql` do). The `400` row applies to `optimize`/`task` with `query_optimize` only.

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
| `401` | Missing, expired, or invalid credential |
| `403` | Connection not in workspace |
| `413` | Context payload too large |
| `422` | Missing `sql` or invalid safety policy |
| `429` | Quota exhausted (`AI_QUOTA_EXHAUSTED`) or rate limit exceeded (`RATE_LIMITED`, via `RateLimitErrorResponse`) |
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
| `evidence` | object[] | Discriminated on `type`: `{"type": "sql", "value": string}` (the SQL, cut to 2000 characters) or `{"type": "context", "value": <governed context>}`. The governed context has the eight context keys above; each is the client value, `"***"` when denylisted, or `null` when absent |
| `warnings` | string[] | Safety/quality warnings |
| `assumptions` | string[] | Assumptions the AI made |
| `suggested_actions` | object[] | Discriminated on `type`: `validation_check` (`payload.action` is `run_explain_analyze`, `risk_level` `low`) or `sql_rewrite` (`payload` is `{rewrites: {original, improved, reason}[], indexes: string[]}`, `risk_level` `medium`). Each also has `rationale` |
| `confidence` | object | `level` (`low`/`medium`/`high`) and `reason` |
| `safety` | object | `destructive_possible` is `true` when a suggestion contains destructive SQL (the response also carries a warning). `execution_performed` is always `false` |
| `meta` | object | Always carries all nine keys: `model_used`, `request_id` (empty when no request id header was sent), `latency_ms`, `workspace_id`, `connection_id`, `context_bytes`, `task`, `surface`, `parity_metric_key` |

The `context` request fields stay open JSON objects (the editor decides what it sends). The response is closed: every object above lists all its keys.

### Backend behavior

- Validates safety policy (must be read-only).
- Sanitizes context: masks sensitive keys, caps sample rows at 20, applies denylist; governance is deduplicated via `_filter_and_encode_context` and allowlist/denylist are TTL-cached (60s, Principle 44 Half-Life).
- Enforces context size limit (default 50KB, `413` on overflow) — validation occurs before quota.
- Burns quota atomically (1 or 3 units) **last**, so `413`/`422` do not consume quota.
- Dispatches to the appropriate AI helper based on task type.
- Wraps the AI response in the ai.v1 envelope (includes `meta.context_bytes` computed without re-serialization).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Task completed |
| `400` | Schema cache not ready (optimize tasks) |
| `401` | Missing, expired, or invalid credential |
| `403` | Connection not in workspace |
| `413` | Context payload exceeds size limit |
| `422` | Missing `context.sql` for query tasks, unsupported task, or invalid safety mode |
| `429` | Quota exhausted (`AI_QUOTA_EXHAUSTED`) or rate limit exceeded (`RATE_LIMITED`, via `RateLimitErrorResponse`) |
| `502` | Upstream AI error |
| `503` | AI disabled, task router disabled, or quota service unavailable |

---

## POST /{connection_id}/task/stream

Streaming variant of `POST /{connection_id}/task`. Same ai.v1 request contract, but delivers the response incrementally over SSE instead of as one blocking JSON body.

### Frontend intent

Call instead of `POST /{connection_id}/task` when the UI wants incremental token reveal (e.g. a live-typing AI panel) rather than a spinner-then-full-response experience. Send a streaming `fetch` POST request and parse the SSE response body (do not use native `EventSource`, which is GET-only and cannot send auth headers or a JSON body), append each `chunk` event's `text` to the displayed answer, and stop on `done`.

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
| `413` | AI context payload exceeds allowed size. |

The following error conditions are delivered as SSE `error` events (with a `status` field) rather than HTTP status codes, since the stream is already open:

| SSE `status` | When |
| --- | --- |
| `400` | Schema cache not ready (optimize task) |
| `413` | Context payload too large |
| `422` | Missing `context.sql` or invalid safety mode. Note: an unsupported `task` value never reaches the stream — `task` is a closed enum, so FastAPI rejects it with HTTP `422` before the stream opens. |
| `429` | Quota exhausted |
| `502` | Upstream AI error (provider rejection, timeout, or connection failure) |
| `503` | AI disabled, task router disabled, or quota service unavailable |

Every in-stream failure carries a `status` field — there is no status-less `error` shape on this route. Errors that occur before the stream opens (auth, unknown connection, invalid `task`/body) surface as plain HTTP status codes instead of SSE events.

---

## Chat Sessions — Ephemeral Redis (flag `AI_CHAT_ENABLED`)

Chat is multi-turn, scoped to one connection and one workspace, stored server-side in Redis with sliding TTL (`AI_CHAT_SESSION_TTL_SECONDS=86400`), capped `AI_CHAT_MAX_SESSIONS_PER_USER=5` per user per workspace, `AI_CHAT_MAX_TURNS=20`, `AI_CHAT_MAX_TRANSCRIPT_BYTES=100000`. Transcript is user/model alternating — scope stored once at creation, turns appended as atomic user+model pairs via WATCH/MULTI. Sessions are private to creator (`workspace_id`+`user_id` both re-checked, 404 on miss). Disabled when `AI_CHAT_ENABLED=false` → all chat routes return `503`.

## POST /{connection_id}/chat/sessions

Create a chat session anchored to a connection with governed scope stored once.

### Frontend intent

Call when user starts a new AI chat for a connection. Scope (sql/schema_snapshot etc.) is sent once here, not per turn, keeping turns small and avoiding `413`.

### Authentication

Bearer token required. Connection must belong to caller's active workspace.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `context` | object | No | `AIContextPayload` | Governed scope; allowed keys `sql,schema_snapshot,table_profile,sample_rows,execution_plan,runtime_metrics,error_payload,user_constraints`; sensitive columns masked, max 50KB |
| `use_thinking_model` | boolean | No | default `false` | Burns 3x quota per turn if true |

```json
{
  "context": {"schema_snapshot": {"table": "orders", "columns": ["id","total"]}},
  "use_thinking_model": false
}
```

### Response

Status: `201`

```json
{
  "session_id": "uuid",
  "workspace_id": "uuid",
  "connection_id": "uuid",
  "user_id": "uuid",
  "scope": {"schema_snapshot": {"table": "orders"}},
  "turns": [],
  "created_at": "2026-09-23T00:00:00+00:00",
  "updated_at": "2026-09-23T00:00:00+00:00"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `session_id` | string | UUID for subsequent turn/list/get/delete |
| `scope` | object | Governed scope as stored (filtered+masked) |
| `turns` | object[] | Empty at creation; each turn `{role:"user"|"model", text, ts}` |

### Backend behavior

- Validates `AI_CHAT_ENABLED`, sanitizes context, enforces `AI_CONTEXT_MAX_BYTES` (`413` without quota burn), checks `AI_CHAT_MAX_SESSIONS_PER_USER` (`429` if cap reached), pipeline `SETEX+SADD+EXPIRE` in 1 RTT.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Session created |
| `403` | Connection not in workspace |
| `413` | Context too large |
| `429` | Session cap reached |
| `503` | Chat disabled |

## GET /{connection_id}/chat/sessions

List caller's live chat sessions for a specific connection, ordered newest first.

### Frontend intent

Call when opening the AI assistant side-panel for a database connection to restore recent chat sessions or show history.

### Authentication

Bearer token required. Caller must belong to the active workspace, and the connection must belong to that workspace.

### Request

Path parameter: `connection_id` (UUID). No query parameters or request body.

### Response

Status: `200`

```json
{
  "sessions": [
    {
      "session_id": "sess_01j7bc9k8e7a6b5c4d3e2f1a0b",
      "workspace_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
      "connection_id": "3b3e2d5f-8e88-4a1a-ad19-2d3b5c7e9f01",
      "user_id": "4c4f3e6a-9f99-4b2b-be2a-3e4c6d8f0a12",
      "scope": {
        "schema_snapshot": {"tables": ["users", "orders"]}
      },
      "turns": [
        {
          "role": "user",
          "text": "Find active customers with more than 5 orders",
          "ts": "2026-11-14T17:00:00+00:00"
        },
        {
          "role": "model",
          "text": "SELECT u.id, u.email, COUNT(o.id) ...",
          "ts": "2026-11-14T17:00:02+00:00"
        }
      ],
      "created_at": "2026-11-14T17:00:00+00:00",
      "updated_at": "2026-11-14T17:00:02+00:00"
    }
  ],
  "total": 1
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `sessions` | array | List of `AIChatSessionResponse` objects. |
| `total` | integer | Total active sessions returned. |

### Backend behavior

- Validates connection belongs to the caller's active workspace.
- Reads session indices from Redis for `(workspace_id, user_id, connection_id)`.
- Fetches session details via pipeline `MGET` in 1 RTT and prunes expired session IDs.

### Frontend behavior

- Display the session list in chronological order.
- Select a session to load full message history into the conversation view.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Chat sessions retrieved successfully. |
| `401` | Authentication required. |
| `403` | Connection does not belong to the active workspace. |
| `503` | AI chat feature is disabled for this deployment. |

---

## GET /chat/sessions

List all caller's live chat sessions across all database connections in the active workspace, newest first.

### Frontend intent

Call on the global workspace AI dashboard or command palette to show all recent assistant interactions.

### Authentication

Bearer token required with active workspace membership.

### Request

No path parameters, query parameters, or request body.

### Response

Status: `200`

```json
{
  "sessions": [
    {
      "session_id": "sess_01j7bc9k8e7a6b5c4d3e2f1a0b",
      "workspace_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
      "connection_id": "3b3e2d5f-8e88-4a1a-ad19-2d3b5c7e9f01",
      "user_id": "4c4f3e6a-9f99-4b2b-be2a-3e4c6d8f0a12",
      "scope": {
        "schema_snapshot": {"tables": ["users", "orders"]}
      },
      "turns": [
        {
          "role": "user",
          "text": "Find active customers with more than 5 orders",
          "ts": "2026-11-14T17:00:00+00:00"
        }
      ],
      "created_at": "2026-11-14T17:00:00+00:00",
      "updated_at": "2026-11-14T17:00:02+00:00"
    }
  ],
  "total": 1
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `sessions` | array | List of `AIChatSessionResponse` objects across all workspace connections. |
| `total` | integer | Total active sessions returned. |

### Backend behavior

- Reads all user session IDs in the current workspace from Redis.
- Filters and loads active session JSON blocks via Redis pipeline.
- Automatically cleans up expired session pointers.

### Frontend behavior

- Render session items with their connection badge and last updated timestamp.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Chat sessions retrieved successfully. |
| `401` | Authentication required. |
| `503` | AI chat feature is disabled. |

---

## GET /chat/sessions/{session_id}

Fetch a single AI chat session owned by the caller, including its full message history.

### Frontend intent

Call when clicking on a specific chat session to open its conversation history.

### Authentication

Bearer token required. Private to creator — access by another user returns `404` (not `403`) to prevent session enumeration.

### Request

Path parameter: `session_id` (string). No query parameters or request body.

### Response

Status: `200`

```json
{
  "session_id": "sess_01j7bc9k8e7a6b5c4d3e2f1a0b",
  "workspace_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "connection_id": "3b3e2d5f-8e88-4a1a-ad19-2d3b5c7e9f01",
  "user_id": "4c4f3e6a-9f99-4b2b-be2a-3e4c6d8f0a12",
  "scope": {
    "schema_snapshot": {"tables": ["users", "orders"]}
  },
  "turns": [
    {
      "role": "user",
      "text": "Show monthly signup counts for 2026",
      "ts": "2026-11-14T17:05:00+00:00"
    },
    {
      "role": "model",
      "text": "SELECT DATE_TRUNC('month', created_at) AS m, COUNT(*) ...",
      "ts": "2026-11-14T17:05:03+00:00"
    }
  ],
  "created_at": "2026-11-14T17:05:00+00:00",
  "updated_at": "2026-11-14T17:05:03+00:00"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `session_id` | string | Unique chat session identifier. |
| `workspace_id` | string | UUID of workspace where session was initiated. |
| `connection_id` | string | UUID of the attached database connection. |
| `user_id` | string | UUID of the user who owns the session. |
| `scope` | object | Initial schema and context snapshot locked to this session. |
| `turns` | array | Chronological message turns (`role`, `text`, `ts`). |
| `created_at` | string | ISO 8601 timestamp. |
| `updated_at` | string | ISO 8601 timestamp. |

### Backend behavior

- Reads session from Redis key `chat:{workspace_id}:{user_id}:{session_id}`.
- If missing or belonging to another user, raises `404`.

### Frontend behavior

- Render full chat bubbles for each turn.
- Enable chat input field for subsequent `POST /turn` requests.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Chat session found and returned. |
| `401` | Authentication required. |
| `404` | Session not found, expired, or belongs to another user. |
| `503` | AI chat feature is disabled. |

---

## DELETE /chat/sessions/{session_id}

Delete an owned AI chat session and purge its message history.

### Frontend intent

Call when the user chooses "Clear conversation" or "Delete chat".

### Authentication

Bearer token required. Private to the creator of the session.

### Request

Path parameter: `session_id` (string). No query parameters or request body.

### Response

Status: `204 No Content`

No response body.

```txt
(empty body)
```

### Backend behavior

- Confirms ownership of `session_id`.
- Deletes session data key from Redis and removes `session_id` from the user's active session set.
- If session does not exist, returns `404` (deletion is not idempotent).

### Frontend behavior

- Remove session from the UI sidebar and reset the active chat view.

### Status Codes

| Code | When |
| --- | --- |
| `204` | Session deleted successfully. |
| `401` | Authentication required. |
| `404` | Session not found or belongs to another user. |
| `503` | AI chat feature is disabled. |

## POST /chat/sessions/{session_id}/turn

Append user turn and stream model reply via SSE. Burns quota per turn (1 or 3).

### Frontend intent

Send a streaming `fetch` POST request and parse the SSE response body (do not use native `EventSource`, which is GET-only and cannot send auth headers or a JSON body). Each `chunk` is incremental text; `done` ends; `error` with `status` on failure.

### Request

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `message` | string | Yes | 1-4000 chars, non-whitespace (whitespace-only → 422) | User message |
| `use_thinking_model` | boolean | No | default `false` | 3x quota |

### Response

Status: `200` `text/event-stream`

```
: <4096 spaces>

data: {"type":"chunk","text":"The orders"}
data: {"type":"done"}
data: {"type":"error","error":"…","status":429}
```

### Backend behavior

- Loads `session` via `load_session_owned` (404 if not yours), burns quota via `consume_quota_atomic` (tier cached 5min) **before** Gemini call — even `502`/`503` after burn still counts (fail-after-burn, same as `POST /task`); `413`/`422` do not burn (fail-before-burn). Builds Gemini `contents` from `scope` + transcript + new message (strict user/model alternation), streams `streamGenerateContent`, persists `user`+`model` pair atomically via WATCH (retries 10), enforces `AI_CHAT_MAX_TURNS` + `AI_CHAT_MAX_TRANSCRIPT_BYTES` (pop 2 at a time).

### Status Codes (SSE `status`)

| SSE `status` | When |
| --- | --- |
| `404` | Session not found / vanished mid-turn |
| `409` | Contention too high |
| `413` | Context too large |
| `422` | Empty message |
| `429` | Quota exhausted (session cap is enforced only at creation, never on turn) |
| `502` | Upstream Gemini error |
| `503` | Chat disabled or quota service unavailable |

HTTP statuses, answered before the stream opens:

| Code | When |
| --- | --- |
| `404` | The session does not exist or is not yours. |

Errors before the stream opens (missing session, disabled flag — checked up front) surface as plain HTTP `404`/`503`, not SSE `error` events: check `response.ok` on the `fetch` response before reading the stream. Message size is enforced by request validation (HTTP `422` pre-stream); the in-stream `413`/`422` handlers are effectively unreachable today.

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
| `apply_mode` | string \| null | No | `pending` (default) | Migration apply mode |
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

Status: `200` — returns `SqlPreviewResponse` (matching the schema-editor preview contract; see [schema-editor.md](./schema-editor.md)).

```json
{
  "sql": ["CREATE INDEX idx_orders_user_created ON public.orders (user_id, created_at)"],
  "dry_run": true,
  "status": null,
  "code": null,
  "error": null,
  "requires_confirmation": false,
  "affected_objects": [
    {
      "type": "index",
      "schema_name": "public",
      "table_name": "orders",
      "name": "idx_orders_user_created",
      "operation": "create"
    }
  ],
  "risk_level": "normal",
  "risk_reasons": [],
  "conflicts": [],
  "warnings": [],
  "next_actions": [],
  "client_schema_epoch": null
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
- `confirmed`/`confirm_token` pass straight into the registry's confirmation gating — when the registry requires confirmation, resubmit with the returned token and `confirmed: true`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Schema change registered or dry-run returned |
| `401` | Missing, expired, or invalid credential |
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
    {"type": "index", "schema_name": "public", "table_name": "orders", "name": "idx_orders_user", "operation": "create"}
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
| `parser_fallback_objects` | object[] | Objects the SQL touches, each `{type, schema_name, table_name, name, operation}`; `type` is `column`, `constraint`, `enum`, `enum_value`, `extension`, `function`, `index`, `table`, `trigger` or `view`, and `operation` is `add`, `alter`, `create`, `delete`, `drop`, `install`, `rename`, `uninstall` or `unknown` |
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
| `401` | Missing, expired, or invalid credential |
| `403` | Insufficient privileges (`{"code": "INSUFFICIENT_PRIVILEGES", "message": ...}` envelope) or connection not in workspace |
| `404` | Connection not found |

---

## Changelog

### 2026-12-04 NON-BREAKING

**Changed**
- The plain errors of the AI routes carry a code from one closed set (`AIErrorCode`), such as `AI_DISABLED`, `AI_QUOTA_EXHAUSTED`, `AI_QUOTA_UNAVAILABLE`, `SCHEMA_CACHE_NOT_READY`, `CHAT_SESSION_NOT_FOUND` or `CHAT_DISABLED`. The `error` text is unchanged. `detail` is now `{code, message}` where it used to be null, and `code` is the specific value where it used to be `HTTP_ERROR`. Connection lookups keep their `ConnectionErrorCode` values.

### 2026-12-01 NON-BREAKING

- The JSON in every AI stream's `data:` lines is published in OpenAPI as `AiStreamEvent` (`AiStreamChunkEvent`, `AiStreamDoneEvent`, `AiStreamErrorEvent`), referenced from each streaming route's `text/event-stream` `x-sse-item-schema`. Wire shapes are unchanged.


### 2026-11-22 NON-BREAKING

**Changed**
- `403`s carry codes: `WORKSPACE_CONTEXT_REQUIRED`, `CONNECTION_NOT_IN_WORKSPACE`. See [Coded 403s](./teams.md#coded-403s).

### 2026-11-19 NON-BREAKING

**Changed**
- Status, quota, optimize, schema-change and SQL-migration routes declare response schemas; the four streaming routes declare `text/event-stream`. Wire shapes are unchanged.
### 2026-10-13 — Contract audit (BREAKING)

**Fixed**
- `POST /{connection_id}/task/stream`: upstream provider rejections/timeouts streamed as status-less `error` events, contradicting the documented `status: 502`. Fixed in `domains/ai/router.py` — both branches now yield `status: 502`. Invalid `task` values never reach the stream (`task` is a closed enum → HTTP `422` pre-stream); removed from the SSE-`422` row, and the "unexpected errors carry no `status`" sentence deleted — every in-stream failure now carries `status`.
- Chat timestamps use `+00:00` suffix (server `isoformat()`), not `Z`. `DELETE /chat/sessions/{session_id}` is not idempotent (missing → `404`). Turn `429` is quota-only (session cap enforced at creation). Turn errors before stream open surface as HTTP `404`/`503`, not SSE events; in-stream `413`/`422` handlers effectively unreachable (size enforced pre-stream). `GET /chat/sessions/{session_id}` now documents its response shape.
- `POST /{connection_id}/sql/migration`: `403` detail envelope (`INSUFFICIENT_PRIVILEGES`) documented. `POST /{connection_id}/schema-change`: `confirmed`/`confirm_token` registry pass-through documented.
- `GET /ai/status`: `available: false` no longer claimed to 503 `GET /quota`. `GET /quota`, `POST /sql`, `POST /explain`: missing `401` (and `422`/`429` where applicable) rows added; unreachable `413`/`422` rows on `/explain` annotated. Overview quota/auth wording corrected (quota-free reads; API keys accepted).

**Frontend Migration**
- Switch `task/stream` failure handling to `status === 502` for all upstream failures; expect HTTP `422` (not SSE) for bad `task` values.
- Parse chat timestamps as ISO 8601 with offset, not `Z`-suffixed.
- Do not rely on turn `429` for session-cap UX; handle pre-stream HTTP errors on the turn `fetch` response before reading the SSE stream.

### 2026-07-05

**Added**

- `POST /{connection_id}/task/stream` — streaming variant of `POST /{connection_id}/task`. Same ai.v1 request contract; delivers `query_explain`, `table_explain`, `schema_assist`, `result_analyze`, and `error_fix` as incremental SSE `chunk` events instead of one blocking response. `query_optimize` still returns as a single `chunk` (structured JSON output does not stream token-by-token).

### 2026-07-06 — Fail-fast + caching hardening (Principles 52, 44, 1, 59)

**Changed**

- Quota burn moved last: `safety → governance/size → sql-required → quota` (`domains/ai/providers.py: _ai_v1_task_prologue`). `413`/`422` no longer burn quota (saves quota on cheap validation failures). `meta.context_bytes` now returned from governance without re-serialization.
- `POST /{connection_id}/sql` (and `optimize`/`task` paths) now distinguish Redis `503` from genuine `400` cache miss (`get_cached_schema_name` raises `AIQuotaUnavailableError` on Redis failure).
- Workspace tier resolved via 5-min Redis cache with immediate invalidation on `write_entitlement_snapshot` (`domains/billing/entitlements.py`); allowlist/denylist now TTL-cached 60s with `clear_ai_context_caches()` (`domains/ai/system.py`).
- `workers/tasks/sync.py: sync_google_schema_cache` reuses global `_ai_client` per worker (fork-safe re-init) and restores distinct `httpx.HTTPStatusError` vs generic logging.
- `_gemini_headers` now returns defensive copy (immutability fix).

**Impact**

- `POST /{connection_id}/task` and `POST /{connection_id}/explain` are unchanged in shape — this is a correctness/perf hardening, not a breaking change. Frontends may see fewer `429`s (validation failures no longer consume quota) and correct `503` vs `400` for NL-to-SQL when Redis is down.

### 2026-09-23 — Single router per domain + chat (NON-BREAKING)

**Added**

- `domains/ai/router.py` — single mount for AI domain; `domains/ai/providers.py` is now pure service (no `APIRouter`). `main.py:314` imports `ai.router`.
- Chat (flag `AI_CHAT_ENABLED`, default `false`): `POST /{id}/chat/sessions` (201), `GET /{id}/chat/sessions`, `GET /chat/sessions`, `GET /chat/sessions/{id}`, `DELETE /chat/sessions/{id}` (204), `POST /chat/sessions/{id}/turn` (SSE). All enforce `verify_connection_ownership` / `load_session_owned` (404 vs 403), `RATE_LIMIT_AI`, quota per turn, `AI_CHAT_MAX_TURNS/BYTES` via `_enforce_transcript_bounds`.

**Changed**

- `POST /{id}/task`, `POST /{id}/sql` etc. moved verbatim — response shapes, status codes unchanged.

**Frontend Migration**

- Update import if directly importing `ai.providers.router` in tests — now `ai.router`.
- Chat is opt-in: hide UI when `GET /ai/status` still `available` but `AI_CHAT_ENABLED=false` → chat routes `503`; show when flag enabled.
