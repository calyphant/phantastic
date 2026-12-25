# Query Documentation

## Overview

The query domain handles all user-authored SQL execution within a workspace connection. It manages direct query execution with entitlement-enforced row limits and timeouts, large result streaming via SSE, query plan analysis (EXPLAIN), AI-powered query explanation, result column type metadata for charting, per-user query history, and named saved queries. All compute-heavy operations are governed by a tiered entitlements engine that enforces timeout and row-count limits based on the user's billing plan.

### Base URL

```txt
/api/v1/query
```

### Authentication

All routes require `Authorization: Bearer <access_token>`. There are no unauthenticated public or share-link URL routes in this domain. Authenticated share-link guests calling with a session token are restricted to read statements (`403 INSUFFICIENT_ROLE` on writes, maintenance, and schema changes). Unauthenticated requests return `401 Unauthorized`.

All routes also require an active workspace context. Requests without a workspace context return `403 Forbidden` with detail `"Workspace context is required."`.

### Headers

| Header          | Required        | Description        |
| --------------- | --------------- | ------------------ |
| `Authorization` | Yes             | `Bearer <token>`   |
| `Content-Type`  | Yes (mutations) | `application/json` |

### Entitlements Engine

All compute-heavy routes (execute, stream, explain, describe) enforce server-side limits derived from the user's billing tier. The frontend cannot override these limits — it can only request smaller values.

| Tier | Timeout | Max Rows | Notes |
| --- | --- | --- | --- |
| Explorer | 60s | 50,000 | Free tier |
| Team | 300s | 5,000,000 | Paid tier |
| Business | 600s | 20,000,000 | Paid tier |
| Enterprise | 1,200s | 100,000,000 | Custom overrides possible |
| Flagged (Penalty Box) | 5s | 100 | Abuse-triggered, permanent |

Enterprise users may have custom overrides set by an admin. Flagged users are restricted to survival-level limits and are blocked from AI features entirely.

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `401 Unauthorized` | 401 | Missing, expired, or invalid token. |
| `403 Forbidden` | 403 | No workspace context, flagged user on restricted route, or PID ownership violation on cancel. |
| `404 Not Found` | 404 | Connection not found in this workspace. |
| `422 Unprocessable Entity` | 422 | Pydantic validation failure — see `detail` for field-level errors. |
| `503 Service Unavailable` | 503 | Database or AI provider unreachable. |

---

## POST /{connection_id}/execute

Execute a SQL query and return results synchronously. The server enforces a row limit and statement timeout based on the user's billing tier.

### Frontend intent

Call this route when the user runs a query in the SQL editor. On success, render the `columns` and `rows` arrays as a result table. Check the `truncated` flag to show a "results capped" indicator. If `error` is non-null, display it as a query error (not a system error — the HTTP status is still 200). Show `duration_ms` as execution time.

### Authentication

Bearer token required. Workspace context required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `sql` | string | Yes | 1–100,000 chars | The SQL statement to execute. |
| `requested_limit` | integer | No | 1–50,000, default 100 | The frontend's desired row limit. The server clamps this to the user's entitlement — the actual limit is `min(requested_limit, tier_max_rows)`, so `execute` never returns more than 50,000 rows whatever the plan allows. |
| `confirm_token` | string | No | Up to 128 chars | Single-use token from a `409 CONFIRMATION_REQUIRED` response, sent back with the same SQL. See Write rules and confirmation. |
| `apply_mode` | string | No | `now` (default), `background`, `queued`, `pending`, `review_required` | Only for schema changes (see Schema changes). `now` applies after confirmation; `background` applies in a worker; the others only register the migration. Ignored for reads and DML. |
| `base_schema_epoch` | integer | No | ≥ 0 | Only for schema changes. The schema epoch the editor last loaded; a schema change is answered `migration.status: "blocked"`, `code: "STALE_SCHEMA"` when the connection has moved on. Ignored for reads and DML. |
| `down_sql` | string | No | Up to 100,000 chars | Only for schema changes. Rollback SQL stored with the migration the change registers, so it can be rolled back from the migrations routes. Without it the migration has no rollback SQL and only a backup restore can undo it. Checked before any confirmation: SQL that could never run (unparseable, transaction control, or non-transactional DDL mixed with other statements) is refused with `400 INVALID_ROLLBACK_SQL` and nothing is registered. The same code is a `200` blocked result, not an HTTP error, on the schema-editor preview surface — see [Registry refusals](./schema-editor.md#registry-refusals-http-200). Part of the request the migration confirmation token is bound to. Ignored for reads and DML. |

```json
{
  "sql": "SELECT id, name, created_at FROM users WHERE active = true",
  "requested_limit": 500
}
```

### Response

Status: `200`

The response is always 200 even when the query itself fails. Check the `error` field to distinguish success from failure.

```json
{
  "columns": ["id", "name", "created_at"],
  "rows": [
    {"id": "550e8400-...", "name": "Alice", "created_at": "2025-01-15T10:30:00+00:00"},
    {"id": "6ba7b810-...", "name": "Bob", "created_at": "2025-01-16T09:00:00+00:00"}
  ],
  "row_count": 2,
  "truncated": false,
  "duration_ms": 42,
  "error": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `columns` | string[] | Column names in result order. Empty array on error. |
| `rows` | object[] | Array of row objects keyed by column name. Empty on error. |
| `row_count` | integer | Number of rows returned (after truncation if applied). |
| `truncated` | boolean | True if the result set exceeded the effective row limit. The server applied a server-side LIMIT — the full result was never loaded into memory. |
| `duration_ms` | integer | Wall-clock execution time in milliseconds. |
| `error` | string or null | Null on success. Human-readable error message on failure (syntax error, table not found, timeout, privilege error, etc). |
| `error_code` | string or null | Set only when the failure has its own fix, otherwise `null`: `MISSING_GRANT` (the connected role lacks a privilege), `RLS_VIOLATION` (a row-level security policy blocked the statement), or `READ_ONLY_SESSION` (a statement classified as a read tried to modify data). |
| `results` | array or null | Set only for a batch (see Batches): one entry per statement, in order, each `{index, status, columns, rows, row_count, truncated, duration_ms, error, error_code}` with `status` `ok`, `error` or `skipped`. |
| `transaction` | string or null | Set only for a batch: `committed` or `rolled_back`. |
| `migration` | object or null | Set only for a schema change: the migration registry's answer (`SchemaChangeResult`, the same shape the schema editor routes return). `columns` and `rows` are then empty. See Schema changes. |

### Write rules and confirmation

Every submission is parsed once and each statement gets an effect class. Some SQL is refused before anything else is checked, with a `400` whose `detail.code` says why:

| `detail.code` | When |
| --- | --- |
| `STREAM_READ_ONLY` | Only on `stream`: the statement is not a read (see the effect table). Run it with `execute`. |
| `MULTI_STATEMENT_NOT_SUPPORTED` | Only on `stream` and `explain`, which run one statement: the submission holds several (`detail.statement_count`). A single statement with a trailing `;`, or a `;` inside a string or a `$$` body, is one statement. |
| `BATCH_TOO_LARGE` | The batch holds more statements than the server allows (50 by default; `detail.statement_count` says how many it held). |
| `BATCH_STATEMENT_NOT_ALLOWED` | A batch holds a statement that cannot share a transaction: maintenance (`VACUUM`, `REINDEX`, ...) or anything Postgres refuses inside a transaction block (`CREATE INDEX CONCURRENTLY`, ...). `detail.statement_index` names it. Run it on its own. |
| `UNPARSEABLE_SQL` | The SQL cannot be parsed. Calyphant cannot tell what it would change, and the migration path refuses the same SQL, so the editor does too. Fix the syntax and run it again. |
| `SESSION_STATEMENT_NOT_SUPPORTED` | `SET`, `RESET`, `LISTEN`, `UNLISTEN`, `NOTIFY`, `PREPARE`, `EXECUTE`, `DEALLOCATE`, `DISCARD`, `LOAD`. They only change the session, which is reset after every run, so they would have no effect. `detail.statement_index` names the statement. |
| `TRANSACTION_CONTROL_NOT_SUPPORTED` | `BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`, `RELEASE`. The editor manages transactions itself. |

The remaining statements fall in these classes. `statement_class` in responses is the coarser legacy class shown in the last column.

| Effect | What it is | Who may run it | Path | `statement_class` |
| --- | --- | --- | --- | --- |
| read | `SELECT`, `SHOW`, and `EXPLAIN` without `ANALYZE` (a `SELECT` with `INTO`, a row lock or a writing CTE is not a read, and neither is one that calls a function whose effect escapes a read-only transaction: `pg_terminate_backend`, `pg_cancel_backend`, the `pg_advisory_*` locks, `pg_notify`, `dblink*`, `pg_stat_reset*`, replication-slot and server-file functions; those are writes). | Any workspace member with read scope. Runs in a read-only session, so the database itself refuses a write that slipped through (`READ_ONLY_SESSION`). | Runs on the editor's pool. | `read` |
| write | `INSERT`, `UPDATE`, `DELETE`, `MERGE`, `COPY`, `SELECT ... FOR UPDATE`, `LOCK`. | Owner, admin or editor, with write scope, on a writable connection. | Runs on the editor's pool. | `write` |
| schema | `CREATE`, `ALTER`, `DROP`, `GRANT`, `REVOKE`, `TRUNCATE`, `COMMENT`, `CREATE EXTENSION`, `SELECT ... INTO`, and any other statement that changes the catalog. | Same as write. | Registered as a migration (see Schema changes). | `ddl` |
| opaque | `DO` blocks and `CALL`. Their body can change schema without the parser seeing it, so they are treated as at least `risky`. | Same as write. | Registered as a migration. | `ddl` |
| maintenance | `VACUUM`, `ANALYZE`, `REINDEX`, `CLUSTER`, `REFRESH MATERIALIZED VIEW`, `CHECKPOINT`. | Same as write. | Runs on the editor's pool. | `ddl` |

Checks run in this order, before anything touches the database. Each failure is an error response, not a `200` with `error`:

1. The `400` refusals above.
2. Not owner, admin or editor (share-link guests included): `403 INSUFFICIENT_ROLE` with `required_role: "editor"`; see [Role refusals](./teams.md#role-refusals). Missing write scope: `403 API_KEY_SCOPE_INSUFFICIENT`.
3. Connection missing: `404`. Connection role is read-only: `403 READ_ONLY_CONNECTION`; write access not verified yet: `403 ACCESS_UNVERIFIED` (retryable).
4. A maintenance statement while a migration is applying on the connection: `409 APPLY_LOCK_CONTENTION`.
5. Confirmation (below).

**When a confirmation is needed.** For every statement that is not a read: write, maintenance, schema and opaque, a plain `INSERT` included. The risk level only changes what the warning says, never whether there is one. Writes classify as risky, destructive or security-sensitive when they are a `DELETE` or `UPDATE` without a `WHERE`, a `MERGE`, a `COPY` (`COPY ... PROGRAM` is security-sensitive) or a statement whose `WITH` clause holds an `INSERT`, `UPDATE`, `DELETE` or `MERGE`; a writing CTE is judged like the statement it contains, so an unfiltered `DELETE` inside one is destructive. Any statement kind the classifier does not recognise is treated as risky.

**How it works.**

1. Send the statement without `confirm_token`. The server answers `409` and does not run it. The body is the standard error envelope; the token is in `detail`:

```json
{
  "error": "This statement can change many rows. Resend it with the confirm_token to proceed.",
  "code": "CONFIRMATION_REQUIRED",
  "detail": {
    "code": "CONFIRMATION_REQUIRED",
    "message": "This statement can change many rows. Resend it with the confirm_token to proceed.",
    "confirm_token": "Kc3v...",
    "expires_in_seconds": 300,
    "statement_class": "write",
    "risk_level": "destructive",
    "risk_reasons": ["DeleteStmt classified destructive"],
    "governed_by": "query",
    "statement_indexes": [0]
  },
  "request_id": "..."
}
```

2. Show the user `risk_level` and `risk_reasons`. If they confirm, send the same `sql` again with `confirm_token` set to `detail.confirm_token`. The statement then runs and the response is the usual `200`.

`detail.governed_by` says who issued the token: `query` for writes and maintenance (single-use, 300 seconds, bound to the user, the connection and the exact SQL text, leading and trailing whitespace ignored), `migration` for schema changes (issued by the migration registry, single-use, 600 seconds, bound to the user, the connection and the whole request: SQL, `apply_mode`, `base_schema_epoch` and `down_sql`). Either way, if the token is expired, already used, or the request changed, the server burns it and returns `409` with `code: "CONFIRMATION_INVALID"` and a fresh `confirm_token` in `detail`, so the client can ask again. Tokens are held in Redis; when Redis is down, statements that need one fail closed with `503 CONFIRMATION_UNAVAILABLE`.

For a batch, the token covers the whole batch text, and `detail.statement_indexes` lists its non-read statements (for a single statement, `[0]`).

`execute` is not the only entry point: `explain` with `analyze: true` runs the statement for real, so it takes the same `confirm_token` and returns the same `409`. It refuses schema changes with `400 SCHEMA_CHANGE_NOT_EXPLAINABLE`, because `EXPLAIN ANALYZE CREATE TABLE ... AS` would create the table outside migration governance.

Every non-read statement that gets past these checks is written to the audit log as `query.execute` with the statement class, risk level, a SHA-256 of the SQL, the first 200 characters and an `attempt_id`, before it runs. When it has run, a `query.outcome` row with the same `attempt_id` records what happened: `ok`, `error` (with `error_code` when it has one), `rolled_back` (a batch that failed part way, or an `EXPLAIN ANALYZE`, which never keeps its changes), `registered` for a schema change (with `migration_id` and `migration_status`), or `refused` when the registry turned the schema change down before creating a migration (with `migration_status`). A `409` that asks for confirmation and a `400` refusal are not audited, because nothing ran. See [Audit](./audit.md).

### Batches

Several reads and DML statements separated by `;` run as one batch, in one transaction, in order:

- Every statement succeeds: the transaction commits, `transaction: "committed"`, and `results` holds each statement's rows. The top-level `columns`, `rows`, `row_count` and `truncated` repeat the last statement's result.
- A statement fails: execution stops there, the transaction rolls back (nothing from the batch persists, earlier statements included), `transaction: "rolled_back"`, that statement's entry has `status: "error"`, the ones after it `status: "skipped"`, and the top-level `error` and `error_code` repeat the failing statement's. Earlier entries keep `status: "ok"` but their effects were undone.
- A batch made only of reads runs in a read-only transaction, so a function called from a `SELECT` cannot write (`READ_ONLY_SESSION`).
- The plan's statement timeout bounds the whole batch, not each statement: when the time runs out the running statement is cancelled, the batch rolls back with a timeout `error`, and the rest are skipped. The row limit (`min(requested_limit, plan rows)`) likewise covers all result sets together: once it is used up, later statements still run but return no rows and `truncated: true`.
- Cancelling the backend mid-batch (from `pg_cancel_backend` or a timeout) rolls the batch back; no later statement runs.

A batch is confirmed and audited as one submission. It cannot hold maintenance or non-transactional statements (`400 BATCH_STATEMENT_NOT_ALLOWED`) or transaction control (`400 TRANSACTION_CONTROL_NOT_SUPPORTED`). A batch that changes schema anywhere is not run here: the whole batch, DML included, is registered as one migration (see Schema changes), so it applies completely or waits as one reviewable unit.

### Schema changes

A schema or opaque statement is never run on the editor's pool, and neither is a batch that contains one: the whole submission becomes one migration, so its DDL and DML commit together or not at all. Once confirmed, it is registered as a migration (`generated_by: "query_editor"`, `source_action: "query_editor_sql"`) and goes through the same governance as a visual or raw-SQL change: review policy, approvals, the backup requirement, the drift check, the apply lock on the target database, a fresh read of the live schema, the schema epoch bump and the `schema_changed` broadcast. Its affected objects (tables, columns, extensions, ...) are read from the SQL, so an extension install refreshes the connection's stored capabilities.

The answer is a `200` whose `migration` field is the registry's result; `results` and `transaction` are absent. Look at `migration.status` and `migration.code`:

| `migration.status` | Meaning |
| --- | --- |
| `applied` | It ran; `migration.schema_epoch` is the new epoch. |
| `needs-review` | Registered and waiting for review under the configured policy. Nothing ran. |
| `blocked` | Registered but held back; `migration.code` says why (`BACKUP_REQUIRED`, `INSUFFICIENT_APPROVAL_COUNT`, `STALE_SCHEMA`, a conflict, ...) and `migration.next_actions` what to do. Nothing ran. Finish it from the migrations screen. |
| `pending`, `queued`, `applying` | Registered for later or background apply (`apply_mode`). |
| `refresh-needed` | The registry wants the editor to reload the schema before retrying. |
| `failed` | It was applied and Postgres refused it; `error` repeats `migration.message`. Nothing was committed. |

`CONFIRMATION_UNAVAILABLE` keeps the editor's own `503`. When another apply holds the target database, the confirmed change has already been registered, so the answer is a `200` with `migration.code: "APPLY_LOCK_CONTENTION"` and the migration's id: apply that migration once the other apply finishes, rather than running the SQL again. A refused or unconfirmed schema change leaves no migration behind. Sending the same SQL again while its migration has not run (held by the apply lock, a gate, review or approval) picks up that migration rather than registering a second one. Once it has run, applied or failed, the same SQL registers a new migration, so a schema change can be run again on purpose.

### Backend behavior

- Resolves the connection URL from the workspace-scoped connection cache.
- Acquires a connection from the tenant-specific asyncpg pool.
- Sets `statement_timeout` on the session to the workspace plan's `query_timeout_seconds` limit.
- For a plain `SELECT` (including `WITH`, `TABLE` and `VALUES`, as parsed, not by prefix), wraps it in `SELECT * FROM (...) LIMIT max_rows+1` to prevent full-table memory load. A `SELECT` whose `WITH` holds a writing statement is not wrapped, because Postgres only allows that at the top level.
- DBA commands (VACUUM, REINDEX, etc.) are executed without the LIMIT wrapper.
- Detects truncation by checking if `max_rows+1` rows were returned.
- Records query history asynchronously in a background task (does not block the response).
- Every pooled connection is reset with `DISCARD ALL` when it is returned, so temp tables, prepared statements, `LISTEN`s and settings from one request never reach the next.
- On timeout (`QueryCanceledError`), increments a per-user abuse strike counter in Redis. After 20 timeouts in one hour, the user is permanently flagged.

### Frontend behavior

- Always check `error` first — a non-null error means the query failed regardless of HTTP status.
- If `truncated` is true, show an indicator like "Showing first N of many rows."
- Use `duration_ms` for the "Query took X ms" display.
- Do not derive row count from `rows.length` — use `row_count`.

### Status Codes

| Code | When |
| --- | --- |
| `200 OK` | Query executed (check `error` field for success vs failure). |
| `403 Forbidden` | `WORKSPACE_CONTEXT_REQUIRED`, `ACCOUNT_INACTIVE` (user validation failed), `INSUFFICIENT_ROLE`, `API_KEY_SCOPE_INSUFFICIENT`, `READ_ONLY_CONNECTION` or `ACCESS_UNVERIFIED`. |
| `404 Not Found` | Connection not found in this workspace. |
| `400 Bad Request` | `MULTI_STATEMENT_NOT_SUPPORTED`, `BATCH_TOO_LARGE`, `BATCH_STATEMENT_NOT_ALLOWED`, `UNPARSEABLE_SQL`, `SESSION_STATEMENT_NOT_SUPPORTED`, `TRANSACTION_CONTROL_NOT_SUPPORTED` or `INVALID_ROLLBACK_SQL` (a schema change's `down_sql` could never run). |
| `409 Conflict` | `CONFIRMATION_REQUIRED` or `CONFIRMATION_INVALID` (the token is in `detail.confirm_token`), or `APPLY_LOCK_CONTENTION`. |
| `422 Unprocessable Entity` | Request body validation failed. |
| `503 Service Unavailable` | `CONFIRMATION_UNAVAILABLE`, or a connection pool failure. |

---

## POST /{connection_id}/stream

Stream large query results as Server-Sent Events. The server enforces a statement timeout based on the user's billing tier. Results are streamed in chunks via a server-side cursor — memory usage is bounded.

### Frontend intent

Call this route when the user explicitly requests a "full export" or "stream all results" action, or when the result set is expected to be large. Open a streaming `fetch` POST request (not `EventSource`, which is GET-only and cannot send auth headers or a JSON body) and parse SSE chunks as they arrive. Use the PID from the first `meta` event to enable a "Cancel Query" button.

### Authentication

Bearer token required. Workspace context required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `sql` | string | Yes | 1–100,000 chars | The SQL statement to stream. |
| `chunk_size` | integer | No | 100–2,000, default 500 | Number of rows per SSE chunk event. |

```json
{
  "sql": "SELECT * FROM large_table WHERE created_at > '2025-01-01'",
  "chunk_size": 1000
}
```

### Response

Status: `200` with `Content-Type: text/event-stream`

Response headers:

| Header | Value |
| --- | --- |
| `Content-Type` | `text/event-stream` |
| `Cache-Control` | `no-cache` |
| `X-Accel-Buffering` | `no` |
| `Connection` | `keep-alive` |
| `Transfer-Encoding` | `chunked` |

### SSE Event Types

#### `meta` (first event)

Emitted immediately after connection. Contains the PostgreSQL backend PID for cancellation.

```json
{"type": "meta", "pid": 12345}
```

| Field | Type | Notes |
| --- | --- | --- |
| `pid` | integer | Backend process ID. Pass to `POST /{connection_id}/cancel` to cancel this query. |

#### `chunk` (repeated)

Emitted for each batch of rows.

```json
{
  "type": "chunk",
  "chunk": 0,
  "columns": ["id", "name"],
  "rows": [{"id": 1, "name": "Alice"}, {"id": 2, "name": "Bob"}],
  "count": 2
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `chunk` | integer | Zero-indexed chunk sequence number. |
| `columns` | string[] | Column names. Present in every chunk (not just the first). |
| `rows` | object[] | Array of row objects for this chunk. |
| `count` | integer | Number of rows in this chunk. |

#### `done` (final event)

Emitted when the stream completes successfully.

```json
{"type": "done"}
```

#### `error` (terminal)

Emitted when the stream encounters an error. The stream closes after this event.

```json
{"type": "error", "error": "Query exceeded the 60.0s timeout and was cancelled."}
```

### Backend behavior

- Acquires a connection from the tenant-specific asyncpg pool.
- Fetches the backend PID and registers it in Redis keyed to the requesting user (for cancel ownership verification).
- Opens a server-side cursor inside a `REPEATABLE READ` read-only transaction.
- Sets `statement_timeout` on the transaction to the workspace plan's `query_timeout_seconds` limit.
- Streams chunks via the cursor. Between chunks, checks for client disconnect.
- On client disconnect, sends `pg_cancel_backend(pid)` to kill the running query.
- On ASGI cancellation (server shutdown), also cancels the backend query.
- Releases the PID ownership registration in the `finally` block.
- Sends SSE heartbeat comments (`: heartbeat`) every 10 seconds of inactivity to keep the connection alive.

### Frontend behavior

- Open a `fetch` POST request with an `AbortController` and parse the SSE response body stream (e.g., via `ReadableStream` / `readSse`). Do not use native `EventSource` — it is GET-only and cannot attach `Authorization` headers or a JSON request body.
- Store the `pid` from the first `meta` event for the cancel button.
- Accumulate `chunk` events into the result display (progressive rendering).
- On `done`, finalize the display.
- On `error`, display the error message and stop processing.
- On disconnect or navigation, abort the `fetch` request via `AbortController` — the backend will cancel the query automatically.

### Status Codes

| Code | When |
| --- | --- |
| `200 OK` | Stream started. Errors are delivered as SSE events, not HTTP status codes. |
| `400 Bad Request` | A stream runs a single read: `MULTI_STATEMENT_NOT_SUPPORTED`, `STREAM_READ_ONLY` (a write, or a read that calls a side-effect function such as `pg_terminate_backend`), `UNPARSEABLE_SQL`, `SESSION_STATEMENT_NOT_SUPPORTED` or `TRANSACTION_CONTROL_NOT_SUPPORTED`. |
| `403 Forbidden` | No workspace context. |
| `404 Not Found` | Connection not found. |
| `422 Unprocessable Entity` | Request body validation failed. |

---

## POST /{connection_id}/cancel

Cancel a running query by its PostgreSQL backend PID. Only the user who started the query can cancel it — PID ownership is verified via Redis.

### Frontend intent

Call this route when the user clicks "Cancel" on a running stream query. Pass the `pid` received from the stream's `meta` event. Show the `message` from the response regardless of whether cancellation succeeded.

### Authentication

Bearer token required. Workspace context required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `pid` | integer | Yes | ≥ 1 | The backend PID from the stream's `meta` SSE event. |

```json
{
  "pid": 12345
}
```

### Response

Status: `200`

```json
{
  "cancelled": true,
  "pid": 12345,
  "message": "Cancellation signal sent to backend PID 12345."
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `cancelled` | boolean | True if `pg_cancel_backend` returned true. False if the PID was not found (query already finished) or cancellation failed. |
| `pid` | integer | Echo of the requested PID. |
| `message` | string | Human-readable result message. Always safe to display. |

### Backend behavior

- Verifies PID ownership via Redis: the requesting user must be the user who registered this PID during stream startup.
- If ownership check fails, returns `403` immediately without touching the database.
- Opens a separate connection to the target database (not from the pool) to call `pg_cancel_backend(pid)`.
- `pg_cancel_backend` sends `SIGINT` to the backend process — this cancels the current query but does not terminate the connection.
- Closes the separate connection in a `finally` block.

### Frontend behavior

- Display the `message` field to the user.
- If `cancelled` is true, the stream will emit an error event shortly — handle that as normal stream termination.
- If `cancelled` is false, the query likely already completed — check for results.

### Status Codes

| Code | When |
| --- | --- |
| `200 OK` | Cancellation attempted (check `cancelled` field). |
| `403 Forbidden` | PID does not belong to the requesting user. |
| `404 Not Found` | Connection not found. |
| `422 Unprocessable Entity` | Request body validation failed (e.g., `pid` < 1). |

---

## POST /{connection_id}/explain

Run `EXPLAIN` or `EXPLAIN ANALYZE` on a SQL statement. Returns the query plan in both JSON and text format.

### Frontend intent

Call this route when the user clicks "Explain" or "Explain Analyze" in the query editor. Render the JSON plan as a tree visualization and/or the text plan as preformatted text. If `analyzed` is true, the plan includes actual execution metrics.

### Authentication

Bearer token required. Workspace context required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `sql` | string | Yes | 1–100,000 chars | The SQL statement to explain. Send the raw query — do NOT prepend `EXPLAIN`. |
| `analyze` | boolean | No | default false | If true, actually executes the query (inside a rolled-back transaction) to collect real timing data. |
| `buffers` | boolean | No | default false | If true and `analyze` is true, includes buffer usage statistics. Ignored if `analyze` is false. |
| `confirm_token` | string | No | Up to 128 chars | Only used with `analyze: true`, which runs the statement and so goes through the write rules and confirmation described on `execute`. |

```json
{
  "sql": "SELECT * FROM orders WHERE status = 'pending'",
  "analyze": true,
  "buffers": true
}
```

### Response

Status: `200`

```json
{
  "plan": [{"Plan": {"Node Type": "Seq Scan", "Relation Name": "orders", "Total Cost": 35.5}}],
  "text_plan": "Seq Scan on orders  (cost=0.00..35.50 rows=10 width=540)\n  Filter: (status = 'pending')",
  "analyzed": true
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `plan` | array or null | JSON execution plan from `EXPLAIN (FORMAT JSON)`. Null on error. |
| `text_plan` | string or null | Human-readable text plan from `EXPLAIN`. May be null if the text plan fetch failed (the JSON plan is the primary output). |
| `analyzed` | boolean | Whether `ANALYZE` was used. |

### Backend behavior

- Rejects input that already starts with `EXPLAIN` (the endpoint adds it automatically).
- Strips SQL comments (`/* */` and `--`) before checking for multi-statement payloads. Rejects input containing multiple statements.
- Wraps the SQL in `EXPLAIN (FORMAT JSON, ANALYZE, BUFFERS) <sql>` as appropriate.
- For `EXPLAIN ANALYZE`: executes inside a transaction that is rolled back to prevent side effects.
- Enforces `statement_timeout` from the workspace plan on both the JSON and text plan fetches.
- On timeout during EXPLAIN ANALYZE, triggers the abuse tripwire (counts as a timeout strike).

### Frontend behavior

- Use `plan` (JSON) for tree visualization. Use `text_plan` for raw text display.
- `text_plan` may be null even when `plan` succeeds — handle this gracefully.
- If the response is a `400`, display the `detail` message (e.g., "Send the underlying SQL statement only").

### Status Codes

| Code | When |
| --- | --- |
| `200 OK` | Plan generated successfully. |
| `400 Bad Request` | Input validation failed (empty SQL, pre-wrapped EXPLAIN, multiple statements, or EXPLAIN execution error). With `analyze: true`, also the `execute` refusals (`UNPARSEABLE_SQL`, `SESSION_STATEMENT_NOT_SUPPORTED`, `TRANSACTION_CONTROL_NOT_SUPPORTED`) and `SCHEMA_CHANGE_NOT_EXPLAINABLE` for a schema change. |
| `403 Forbidden` | No workspace context, or (with `analyze: true`) the write rules refuse the statement. |
| `404 Not Found` | Connection not found. |
| `409 Conflict` | With `analyze: true`: `CONFIRMATION_REQUIRED`, `CONFIRMATION_INVALID` or `APPLY_LOCK_CONTENTION`, as on `execute`. |
| `422 Unprocessable Entity` | Request body validation failed. |
| `503 Service Unavailable` | Database unreachable, or `CONFIRMATION_UNAVAILABLE`. |

---

## POST /{connection_id}/explain-ai

Get an AI-generated natural language explanation of a SQL query. Consumes AI quota from the user's billing plan.

### Frontend intent

Call this route when the user clicks "Explain with AI" in the query editor. Display the `explanation` field as formatted markdown. Show the `model` used if the UI distinguishes between standard and thinking models.

### Authentication

Bearer token required. Workspace context required. Flagged users are blocked with `403`.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `sql` | string | Yes | 1–15,000 chars | The SQL to explain. Lower limit than other endpoints because the AI model has its own context window. |
| `use_thinking_model` | boolean | No | default false | If true, uses the deep reasoning model (consumes 3x AI quota). |

```json
{
  "sql": "SELECT u.name, COUNT(o.id) FROM users u LEFT JOIN orders o ON u.id = o.user_id GROUP BY u.name HAVING COUNT(o.id) > 5",
  "use_thinking_model": false
}
```

### Response

Status: `200` (Deprecated: use `POST /api/v1/ai/{connection_id}/explain` SSE instead.)

```json
{
  "model": "gemini-2.0-flash",
  "explanation": "This query finds all users who have placed more than 5 orders..."
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `model` | string | The AI model used for the explanation. |
| `explanation` | string | The AI-generated explanation. May contain markdown formatting. |

### Backend behavior

- Checks the user's compute profile — flagged users are rejected with 403.
- Validates connection ownership via workspace-scoped connection lookup.
- Deducts AI quota atomically before calling the provider (standard cost: 1 unit, thinking model: 3 units).
- Calls the AI provider synchronously and returns the full response.
- Quota is consumed even if the AI provider returns an error — this prevents retry-based quota drain.

### Frontend behavior

- Render `explanation` as markdown.
- On `403`, show "AI features are disabled for your account."
- On `429`, show "Insufficient AI quota — upgrade plan or wait for quota reset."
- On `503`, show "AI explanation failed — try again later."

### Status Codes

| Code | When |
| --- | --- |
| `200 OK` | Explanation generated. |
| `403 Forbidden` | User is flagged or no workspace context. |
| `404 Not Found` | Connection not found. |
| `422 Unprocessable Entity` | Request body validation failed. |
| `429 Too Many Requests` | `AI_QUOTA_EXHAUSTED`: Insufficient AI quota, or `RATE_LIMITED` when rate limit is exceeded (`Retry-After` header included). |
| `503 Service Unavailable` | AI provider unreachable or returned an error. |
| `502` | `AI_PROVIDER_FAILED`: The AI provider failed to answer. |

---

## POST /{connection_id}/describe

Return column-level type metadata for a SELECT query without executing it against real data. Used by the frontend charting feature to determine which columns are numeric, temporal, or categorical.

### Frontend intent

Call this route before rendering a chart from a query result. Use the `kind` field on each column to determine valid chart axis assignments (numeric columns can be Y-axis values, temporal columns can be X-axis time series, categorical columns can be grouping dimensions).

### Authentication

Bearer token required. Workspace context required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `sql` | string | Yes | 1–100,000 chars | A SELECT query whose result columns should be described. The query is never executed — only its result type metadata is resolved. |

```json
{
  "sql": "SELECT id, price, created_at, status FROM orders"
}
```

### Response

Status: `200`

```json
{
  "columns": [
    {"name": "id", "pg_type": "uuid", "kind": "categorical", "nullable": true},
    {"name": "price", "pg_type": "numeric", "kind": "numeric", "nullable": true},
    {"name": "created_at", "pg_type": "timestamptz", "kind": "temporal", "nullable": true},
    {"name": "status", "pg_type": "text", "kind": "categorical", "nullable": true}
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `columns` | array | Array of column metadata objects. Empty array on error. |
| `columns[].name` | string | Column name as it appears in the result set. |
| `columns[].pg_type` | string | Base PostgreSQL type name (e.g., `int4`, `text`, `timestamptz`). |
| `columns[].kind` | string | One of `"numeric"`, `"temporal"`, or `"categorical"`. Use this for chart axis type decisions. |
| `columns[].nullable` | boolean | Best-effort nullable hint. Always `true` for computed expressions. |
| `error` | string or null | Present only when column description fails. Contains a user-facing error message. |

### Backend behavior

- Sets `statement_timeout` from the workspace plan's entitlement before preparing the query.
- Uses `pg_conn.prepare(sql)` to resolve column metadata without fetching any rows.
- Runs inside a rolled-back transaction to prevent side effects.
- Looks up OIDs in `pg_catalog.pg_type` to resolve human-readable type names.
- Classifies types into `numeric`, `temporal`, or `categorical` using a predefined mapping.

### Frontend behavior

- Use `kind` to determine chart axis eligibility — do not classify types on the frontend.
- If `error` is present, the `columns` array will be empty — show the error to the user.
- `nullable` is always `true` for expressions — do not use it to infer NOT NULL constraints.

### Status Codes

| Code | When |
| --- | --- |
| `200 OK` | Description succeeded (check for `error` field). |
| `403 Forbidden` | No workspace context. |
| `404 Not Found` | Connection not found. |
| `422 Unprocessable Entity` | Request body validation failed. |
| `503 Service Unavailable` | Database unreachable. |

---

## GET /{connection_id}/history

Retrieve the current user's query execution history for a specific connection, ordered by most recent first.

### Frontend intent

Call this route to populate the "History" panel in the query editor. Display `sql`, `duration_ms`, `row_count`, and `executed_at` for each entry. If `error` is non-null, show the entry as a failed execution.

### Authentication

Bearer token required. Workspace context required.

### Request

Query parameters:

| Parameter | Type | Default | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `limit` | integer | 50 | 1–200 | Number of history records to return. |
| `offset` | integer | 0 | ≥ 0 | Offset for pagination. |

```
GET /api/v1/query/{connection_id}/history?limit=20&offset=0
```

### Response

Status: `200`

```json
{
  "history": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "sql": "SELECT * FROM users LIMIT 10",
      "duration_ms": 42,
      "row_count": 10,
      "error": null,
      "workspace_id": "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
      "executed_at": "2025-06-27T10:30:00+00:00"
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `history` | array | Array of history record objects, newest first. |
| `history[].id` | UUID string | Stable identifier for this history entry. |
| `history[].sql` | string | The SQL that was executed. |
| `history[].duration_ms` | integer or null | Execution time. Null if the query was cancelled before completion. |
| `history[].row_count` | integer or null | Number of rows returned. Null on error. |
| `history[].error` | string or null | Error message if the query failed. Null on success. |
| `history[].workspace_id` | UUID string | The workspace this history belongs to. |
| `history[].executed_at` | ISO 8601 UTC | When the query was executed. |

### Backend behavior

- Queries are scoped to the requesting user, workspace, and connection. Users cannot see other users' history.
- Ordered by `executed_at DESC`.

### Frontend behavior

- Use `offset` and `limit` for pagination (load more on scroll).
- History entries with non-null `error` should be visually distinguished (e.g., red icon).
- Clicking a history entry should populate the query editor with the `sql` value.

### Status Codes

| Code | When |
| --- | --- |
| `200 OK` | History retrieved. |
| `403 Forbidden` | No workspace context. |
| `422 Unprocessable Entity` | Invalid `limit` or `offset` value. |

---

## DELETE /{connection_id}/history

Clear all query history for the current user on a specific connection.

### Frontend intent

Call this route when the user clicks "Clear History" in the query editor. On success (204), empty the history panel.

### Authentication

Bearer token required. Workspace context required.

### Request

No request body. The connection is identified by path parameter.

### Response

Status: `204 No Content` — empty body.

```txt
(empty body)
```

### Backend behavior

- Deletes all `QueryHistoryRecord` rows matching the requesting user, workspace, and connection.
- Only the requesting user's history is deleted — other users' history is unaffected.

### Frontend behavior

- On 204, clear the history display.
- This action is not reversible — consider a confirmation dialog.

### Status Codes

| Code | When |
| --- | --- |
| `204 No Content` | History cleared. |
| `403 Forbidden` | No workspace context. |

---

## GET /{connection_id}/saved

List all saved queries for a connection within the current workspace.

### Frontend intent

Call this route to populate the "Saved Queries" panel. Display `name`, `description`, `tags`, and `created_at` for each entry. Clicking a saved query should load its `sql` into the editor.

### Authentication

Bearer token required. Workspace context required.

### Request

No request body. The connection is identified by path parameter.

### Response

Status: `200`

```json
{
  "saved": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "name": "Active users last 30 days",
      "description": "Users who logged in within the last 30 days",
      "sql": "SELECT * FROM users WHERE last_login > now() - interval '30 days'",
      "tags": ["users", "analytics"],
      "is_public": false,
      "is_owner": true,
      "workspace_id": "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
      "created_at": "2025-06-20T14:00:00+00:00"
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `saved` | array | Array of saved query objects, newest first. |
| `saved[].id` | UUID string | Stable identifier. Use for delete operations. |
| `saved[].name` | string | User-assigned name. |
| `saved[].description` | string or null | Optional description. |
| `saved[].sql` | string | The saved SQL statement. |
| `saved[].tags` | string[] | User-assigned tags. May be empty. |
| `saved[].is_public` | boolean | Whether this query is visible to all workspace members. |
| `saved[].is_owner` | boolean | `true` if the calling user created this saved query (and may delete it). |
| `saved[].workspace_id` | UUID string | The workspace this query belongs to. |
| `saved[].created_at` | ISO 8601 UTC | When the query was saved. |

### Backend behavior

- Returns saved queries for the workspace and connection where `is_public = true` or `created_by` equals the calling user.
- Ordered by `created_at DESC`.

### Frontend behavior

- Filter or group by `tags` if the UI supports it.
- Show `is_public` as a visibility badge and gate the Delete action on `is_owner`.
- The `id` is needed for delete — store it with each rendered item.

### Status Codes

| Code | When |
| --- | --- |
| `200 OK` | Saved queries retrieved. |
| `403 Forbidden` | No workspace context. |
| `404 Not Found` | Connection not found. |

---

## POST /{connection_id}/saved

Save a named query for future reuse.

### Frontend intent

Call this route when the user clicks "Save Query" in the editor. On success (201), add the returned query to the saved queries panel.

### Authentication

Bearer token required. Workspace context required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | Yes | 1–255 chars | A name for the saved query. |
| `sql` | string | Yes | 1–100,000 chars | The SQL statement to save. |
| `description` | string | No | max 2,000 chars | Optional description. |
| `tags` | string[] | No | max 20 items, default [] | Tags for categorization. |
| `is_public` | boolean | No | default false | If true, the query is visible to all workspace members. |

```json
{
  "name": "Active users last 30 days",
  "sql": "SELECT * FROM users WHERE last_login > now() - interval '30 days'",
  "description": "Users who logged in within the last 30 days",
  "tags": ["users", "analytics"],
  "is_public": false
}
```

### Response

Status: `201 Created`

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "name": "Active users last 30 days",
  "workspace_id": "6ba7b810-9dad-11d1-80b4-00c04fd430c8"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID string | Stable identifier. Use for subsequent delete operations. |
| `name` | string | Echo of the provided name. |
| `workspace_id` | UUID string | The workspace this query was saved in. |

### Backend behavior

- Records the query with `created_by` set to the requesting user.
- `created_by` has a foreign key to `users.id` with `CASCADE` delete.

### Frontend behavior

- Store the returned `id` for future delete operations.
- Refresh or append to the saved queries panel.

### Status Codes

| Code | When |
| --- | --- |
| `201 Created` | Query saved. |
| `403 Forbidden` | No workspace context. |
| `404 Not Found` | Connection not found. |
| `422 Unprocessable Entity` | Request body validation failed. |

---

## DELETE /{connection_id}/saved/{query_id}

Delete a saved query. Only the user who created the query can delete it.

### Frontend intent

Call this route when the user clicks "Delete" on a saved query. On success (204), remove the item from the saved queries panel.

### Authentication

Bearer token required. Workspace context required.

### Request

No request body. The query is identified by path parameters `connection_id` and `query_id`.

### Response

Status: `204 No Content` — empty body.

```txt
(empty body)
```

### Backend behavior

- Verifies that the saved query exists, belongs to the correct workspace and connection, AND was created by the requesting user.
- If any check fails, returns 404 (does not distinguish between "not found" and "not yours" to prevent enumeration).

### Frontend behavior

- On 204, remove the item from the UI.
- On 404, show "Saved query not found" — it may have been deleted already.

### Status Codes

| Code | When |
| --- | --- |
| `204 No Content` | Query deleted. |
| `403 Forbidden` | No workspace context. |
| `404 Not Found` | Query not found, wrong workspace, wrong connection, or not owned by the requesting user. |

---

## Changelog

### 2026-12-13 NON-BREAKING

**Fixed**
- Documented that `INVALID_ROLLBACK_SQL` on a schema change's `down_sql` is a `400` refusal here, and the same code is a `200` blocked result on the schema-editor preview surface. No wire change — this corrects only the documentation.

**Frontend Migration**
- No client change required. Switch on the `INVALID_ROLLBACK_SQL` code, not the HTTP status, when handling rollback SQL that could never run.

---

### 2026-12-04 NON-BREAKING

**Changed**
- The plain errors of these routes carry a code from one closed set (`QueryErrorCode`), such as `SAVED_QUERY_NOT_FOUND`, `QUERY_EXECUTION_FAILED`, `AI_QUOTA_EXHAUSTED` or `AI_DISABLED`. The `error` text is unchanged. `detail` is now `{code, message}` where it used to be null, and `code` is the specific value where it used to be `HTTP_ERROR`. Connection lookups keep their `ConnectionErrorCode` values.

### 2026-12-01 BREAKING

**Changed**
- `execute` and `explain` (`analyze: true`) ask for confirmation on every non-read statement, a plain `INSERT` or a filtered `UPDATE` included (they used to run straight away). Clients must handle `409 CONFIRMATION_REQUIRED` for any write.
- Schema changes from `execute` (DDL, privileges, extensions, `SELECT ... INTO`, `DO`, `CALL`) are registered as migrations and answered with `migration` instead of running on the pool. Several statements run as one transaction with `results` and `transaction`.
- SQL the parser cannot read, session statements and transaction control are refused with `400` codes; `EXPLAIN ANALYZE` of a schema change is refused with `400 SCHEMA_CHANGE_NOT_EXPLAINABLE`.
- Resending a schema change whose migration has not run yet reuses that migration instead of registering a second one.
- A `SELECT` that calls `pg_terminate_backend`, `pg_cancel_backend`, an advisory-lock function, `pg_notify`, `dblink*` or a similar function whose effect escapes a read-only transaction is a write: it needs an editor, write scope and confirmation. `stream` runs reads only and refuses anything else with `400 STREAM_READ_ONLY`, as well as unparseable SQL.

### 2026-11-30 NON-BREAKING

**Changed**
- `execute` and `explain` (`analyze: true`) ask for confirmation on more writes, because risk classification now fails closed: `MERGE`, `COPY`, and statements with a data-modifying `WITH` clause return `409 CONFIRMATION_REQUIRED` with `risk_level` `risky` (or higher), and `COPY ... PROGRAM` is `security_sensitive`. Statement kinds the classifier does not recognise are `risky` instead of `normal`.


### 2026-11-22 BREAKING

**Changed**
- Write statements refused on role now return `INSUFFICIENT_ROLE` with `required_role`, `current_role` and `allowed_roles` (was `QUERY_WRITE_FORBIDDEN`), like every other role refusal; share-link guests get the same instead of a bare message. Other `403`s carry codes: `WORKSPACE_CONTEXT_REQUIRED`, `ACCOUNT_INACTIVE`, `WORKSPACE_SCOPE_MISMATCH` (share link for another workspace), `INSUFFICIENT_ROLE` (not a member), `QUERY_NOT_OWNED` (cancel), `ACCOUNT_RESTRICTED` (AI explain). See [Coded 403s](./teams.md#coded-403s).
- The read-only connection refusal code is now `READ_ONLY_CONNECTION` (was `CONNECTION_READ_ONLY`), the spelling every other domain uses.

### 2026-11-19 NON-BREAKING

**Documentation**
- The tier table names Team and Business (it said Builder and Scale). Documented the write rules, the confirmation flow and `confirm_token`, `error_code`, and the `403`/`409`/`503` responses of `execute` and `explain`. The OpenAPI spec now declares them, and `error_code` is an enum.

**Changed**
- Execute, cancel, explain, describe, history and saved-query routes declare response schemas; the stream route declares `text/event-stream`. Wire shapes are unchanged.
### 2026-06-27 BREAKING

**Changed**
- `DELETE /{connection_id}/saved/{query_id}`: Now enforces `created_by` ownership. Users can only delete queries they created. Previously any workspace member could delete any saved query.
- `POST /{connection_id}/cancel`: Now verifies PID ownership via Redis. Users can only cancel their own queries. Previously any workspace member could cancel any PID.
- `POST /{connection_id}/explain`: Multi-statement detection now strips SQL comments before checking for semicolons. Previously `SELECT 1 /* ; */ ; DROP TABLE x` could bypass the check.
- All routes: Error responses no longer include raw exception details. All unhandled errors return generic messages.
- All SQL input fields: Now bounded to `max_length=100_000`.
- `POST /{connection_id}/execute`: Server now applies `LIMIT max_rows+1` server-side for SELECT-like queries instead of fetching all rows and truncating in memory.

**Added**
- `POST /{connection_id}/explain-ai`: Now enforces entitlements — flagged users are blocked with 403.
- `POST /{connection_id}/describe`: Now enforces `statement_timeout` from the user's billing tier.
- `SaveQueryRequest.description`: Now bounded to `max_length=2000`.
- `SaveQueryRequest.tags`: Now bounded to max 20 items.
- `CancelRequest.pid`: Now requires `≥ 1`.
- `GET /{connection_id}/history`: `offset` parameter now validated `≥ 0`, `limit` validated `≥ 1`.
- `SavedQuery.created_by`: Now has a foreign key to `users.id` with `CASCADE` delete.

**Frontend Migration**
- Saved query delete may now return `404` for queries created by other users. Handle this gracefully — the query is not deletable by the current user.
- Cancel may now return `403` if the PID belongs to another user. Show "You can only cancel your own queries."
- All SQL inputs must be under 100KB — enforce client-side to avoid 422 errors.
- Saved query description must be under 2,000 chars. Tags must be 20 or fewer items.
