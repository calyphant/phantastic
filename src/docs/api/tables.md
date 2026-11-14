# Tables Documentation

## Overview

The tables domain is the spreadsheet-style data editor for live PostgreSQL databases. It exposes paginated reads, single and bulk row mutations with optimistic concurrency, two-phase confirmation gates on destructive operations, server-sent event streaming, chunked data import with tier metering, streaming CSV/JSON export with tier-based row caps, row-level editing presence via Redis, visual schema mutations through the migration registry, single-level undo via audit log snapshots, and sensitive column masking.

All read responses mask columns marked sensitive on the connection. All write operations are audited. All destructive operations require explicit confirmation. All endpoints are rate-limited.

### Base URL

```txt
/api/v1/tables
```

### Authentication

All routes require `Authorization: Bearer <access_token>`.

### Headers

| Header          | Required        | Description        |
| --------------- | --------------- | ------------------ |
| `Authorization` | Yes             | `Bearer <token>`   |
| `Content-Type`  | Yes (mutations) | `application/json` |

### Identifier Rules

Table names, schema names, column names, and PK column names must match `^[a-zA-Z0-9_]+$`. Any value containing spaces, dashes, quotes, or special characters is rejected with `422 Unprocessable Entity`. This is a strict security boundary against SQL injection.

### Permission Guard

Every row-mutating endpoint (insert, update, delete, bulk delete, bulk update, undo, claim/renew row lock, import init, import chunk, and the `import/schema/*` shortcuts) enforces two checks before touching data, in this order:

1. **Actor authorization.** The calling principal must hold workspace role `owner`, `admin`, or `editor`. Share-link guests and `viewer`-role members are rejected with `403`. This applies uniformly regardless of any preview/dry-run flag the specific endpoint supports.
2. **Connection write privilege.** If the connection's stored capabilities mark it `is_read_only`, the request is rejected with `403` and `code: "READ_ONLY_CONNECTION"` — a connection you can't write to through the schema editor can't be written to through the row editor either.

Read-only endpoints (row fetch, stream, export, list locks) are not gated by either check and remain open to any workspace member. `DELETE .../rows/{pk_value}/lock` (release your own lock) and `POST /import/complete` (free the import concurrency slot) are also ungated, since they only ever affect state the calling user themself created.

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `STALE_SCHEMA` | 409 | Client's schema epoch is behind the current epoch. Row write blocked until client refreshes. |
| `IMPORT_SCHEMA_NOT_READY` | 409 | Import chunks submitted before required schema migrations are applied. |

### Concurrency Error Shapes

| Exception | HTTP | Response shape |
| --- | --- | --- |
| `RowLockConflict` | 409 | `{"detail": {"message": str, "holder": dict or null}}` |
| `StaleRowError` | 409 | `{"detail": {"message": str, "conflicts": [{"column", "expected", "actual"}]}}` |
| `DuplicateRowError` | 409 | `{"detail": {"message": str, "constraint": str, "db_detail": str}}` |
| `FKViolationError` | 409 | `{"detail": {"message": str, "constraint": str, "db_detail": str}}` |
| `InsertFKViolationError` | 409 | `{"detail": {"message": str, "column": str, "constraint": str, "db_detail": str}}` |
| `UpdateFKViolationError` | 409 | `{"detail": {"message": str, "constraint": str, "db_detail": str}}` |
| `StructuredFKBlockedError` | 409 | `{"detail": {"message": str, "constraint": str, "db_detail": str}}` |

---

## GET /{connection_id}

List all tables in a schema with column counts and row estimates.

### Frontend intent

Call when opening the table browser for a connection. Populates the table list sidebar.

### Authentication

Bearer token required.

### Request

No body.

**Path Parameters**

| Parameter | Type | Notes |
| --- | --- | --- |
| `connection_id` | UUID | The database connection to query. |

**Query Parameters**

| Parameter | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `public` | Must match `^[a-zA-Z0-9_]+$`. |

### Response

Status: `200`

```json
{
  "tables": [
    {
      "table_name": "users",
      "table_type": "BASE TABLE",
      "size": "8192 bytes",
      "row_estimate": 42,
      "column_count": 5
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `tables` | array | One entry per table in the schema. |
| `table_name` | string | PostgreSQL table name. |
| `table_type` | string | `BASE TABLE` or `VIEW`. |
| `size` | string | Human-readable total relation size. |
| `row_estimate` | integer | `pg_class.reltuples` estimate, not exact count. |
| `column_count` | integer | Number of columns in the table. |

### Backend behavior

- Opens a direct asyncpg connection to the target database.
- Queries `information_schema.tables` joined with `pg_class` for size and row estimates.
- Connection is closed in a `finally` block regardless of outcome.

### Frontend behavior

- Render the table list. `row_estimate` may be stale after bulk operations — treat as approximate.
- Use `table_name` as the path parameter for subsequent row/export/lock calls.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Tables listed. |
| `400` | Workspace ID missing. |
| `404` | Connection not found or not owned by workspace. |
| `429` | Rate limit exceeded (300/minute). |
| `503` | Target database unreachable. |

---

## POST /{connection_id}/{table_name}/rows/query

Fetch paginated rows from a table with filters and sorting.

### Frontend intent

Call when the user opens a table or changes page/filters/sort in the data grid. This is the primary data-loading endpoint.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `filters` | array of objects | No | Each must have `column` (alphanumeric), `operator`, `value`. | See operators below. |
| `sort` | array of objects | No | Each must have `column` (alphanumeric), `direction` (`asc`/`desc`). | Applied in order. |
| `limit` | integer | No | 1-1000 | Default 100. |
| `offset` | integer | No | >= 0 | Default 0. |
| `columns` | array of strings | No | Each must match `^[a-zA-Z0-9_]+$`. | `null` = `SELECT *`. |

**Filter operators:** `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `like`, `ilike`, `is_null`, `is_not_null`, `in`.

```json
{
  "filters": [{"column": "status", "operator": "eq", "value": "active"}],
  "sort": [{"column": "created_at", "direction": "desc"}],
  "limit": 50,
  "offset": 0,
  "columns": ["id", "name", "email"]
}
```

**Query Parameters**

| Parameter | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `public` | Must match identifier regex. |

### Response

Status: `200`

```json
{
  "rows": [{"id": 1, "name": "Alice", "email": "alice@example.com"}],
  "total": 42,
  "columns": ["id", "name", "email"],
  "limit": 50,
  "offset": 0
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `rows` | array | Row dicts. Sensitive columns are masked with `••••••`. |
| `total` | integer | Total matching rows (not page count). |
| `columns` | array | Column names from the result set. |
| `limit` | integer | Echoed back. |
| `offset` | integer | Echoed back. |

### Backend behavior

- Both SELECT and COUNT run inside a single `REPEATABLE READ` transaction for snapshot consistency.
- Sensitive columns (configured via `PUT /{connection_id}/sensitive-columns`) are masked after fetch.
- Filter column names and sort column names are validated against injection before SQL formatting.

### Frontend behavior

- Use `total` to compute pagination controls.
- Sensitive columns appear as `••••••` — render them as redacted, do not allow editing.
- Retry on 503; do not retry on 400 (bad filter/sort).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Rows returned. |
| `400` | Invalid filter operator, column name, or query shape. |
| `429` | Rate limit exceeded (300/minute). |
| `503` | Target database unreachable. |

---

## GET /{connection_id}/{table_name}/stream

Stream all rows in a table as Server-Sent Events.

### Frontend intent

Call when the user wants to load a full table for local processing or when the table is too large for paginated fetch. Open an `EventSource` connection and process chunks as they arrive.

### Authentication

Bearer token required.

### Request

No body.

**Query Parameters**

| Parameter | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `public` | Must match identifier regex. |

### Response

Status: `200`, `Content-Type: text/event-stream`

Each SSE `data:` line is a JSON chunk:

```json
{"chunk": 0, "rows": [{"id": 1, "name": "Alice"}], "count": 500}
```

Final message:

```json
{"done": true}
```

On error:

```json
{"error": "Stream interrupted by a server error."}
```

### Backend behavior

- Uses a PostgreSQL server-side cursor under `REPEATABLE READ` isolation.
- Connection lifecycle managed by `_managed_pg_conn()` — guaranteed close on disconnect.
- Sensitive columns are masked per chunk.
- An audit entry (`table.export` format `sse_stream`) is written when the stream ends.

### Frontend behavior

- Process chunks as they arrive. Do not buffer the entire stream in memory.
- Close the EventSource when `done: true` is received.
- On `error`, show a toast and offer retry.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Stream started. |
| `429` | Rate limit exceeded (10/minute). |
| `503` | Target database unreachable. |

---

## POST /{connection_id}/{table_name}/rows

Insert a single row.

### Frontend intent

Call when the user submits a new row form. On success, append the returned row to the data grid.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `data` | object | Yes | All keys must match `^[a-zA-Z0-9_]+$`. | Column name → value mapping. |
| `base_schema_epoch` | integer | No | >= 0 | Client's last-seen schema epoch. Blocks writes on stale schema. |
| `base_table_epoch` | integer | No | >= 0 | Client's last-seen table-level epoch. |
| `base_object_epochs` | array | No | — | Client-observed durable object epochs. |

```json
{
  "data": {"name": "Alice", "email": "alice@example.com"},
  "base_schema_epoch": 5
}
```

### Response

Status: `201`

The full inserted row as returned by `RETURNING *`.

```json
{
  "id": 42,
  "name": "Alice",
  "email": "alice@example.com",
  "created_at": "2026-06-26T12:00:00+00:00"
}
```

### Backend behavior

- Checks stale schema epoch before writing.
- Executes `INSERT ... RETURNING *` via asyncpg.
- Catches `UniqueViolationError` → `DuplicateRowError` (409).
- Catches `ForeignKeyViolationError` → `InsertFKViolationError` (409) with the violating column.
- Writes an audit entry (`table_row.insert`).

### Frontend behavior

- On 201, append the returned row to the grid.
- On 409 `DuplicateRowError`, highlight the conflicting field and show the constraint name.
- On 409 `InsertFKViolationError`, highlight the FK column and explain the referenced row is missing.
- On 409 `STALE_SCHEMA`, prompt the user to refresh.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Row inserted. |
| `400` | Empty data, invalid column names, or type mismatch. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `409` | Unique constraint violation, FK violation, or stale schema. |
| `429` | Rate limit exceeded (60/minute). |
| `503` | Target database unreachable. |

---

## PATCH /{connection_id}/{table_name}/rows/{pk_value}

Update a single row by primary key with optimistic concurrency.

### Frontend intent

Call when the user edits a cell or submits a row edit form. Supply `row_version` with the column values the client last read to enable conflict detection.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `data` | object | Yes | All keys must match identifier regex. | Columns to update. |
| `row_version` | object or null | No | — | Snapshot of column values for optimistic locking. Omit only for programmatic callers. |
| `base_schema_epoch` | integer | No | >= 0 | Stale schema check. |
| `base_table_epoch` | integer | No | >= 0 | Stale table epoch check. |
| `base_object_epochs` | array | No | — | Durable object epochs. |

**Query Parameters**

| Parameter | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `public` | Must match identifier regex. |
| `pk_column` | string | No | `id` | Must match identifier regex. |

```json
{
  "data": {"name": "Bob"},
  "row_version": {"name": "Alice", "email": "alice@example.com"}
}
```

### Response

Status: `200`

The full updated row as returned by `RETURNING *`.

### Backend behavior

- Checks stale schema epoch before writing.
- Acquires `SELECT FOR UPDATE SKIP LOCKED` on the row within a transaction.
- If the row is locked by another transaction, enriches the error with the presence-layer holder identity (user email, claimed_at) via Redis lookup using `workspace_id`.
- Compares each `row_version` column against the live row using type-aware comparison (`_values_equal`). Raises `StaleRowError` with per-column conflict details on mismatch.
- Catches `ForeignKeyViolationError` → `UpdateFKViolationError` (409).
- Writes an audit entry (`table_row.update`) with before/after snapshots.

### Frontend behavior

- On 200, replace the row in the grid with the returned row.
- On 409 `RowLockConflict`, show who is editing (`holder.user_email`) and when they started.
- On 409 `StaleRowError`, show the conflicting columns and their current values. Offer reload.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Row updated. |
| `400` | Empty data, invalid column names, or type mismatch. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `404` | Row not found. |
| `409` | Row locked, stale row version, FK violation, or stale schema. |
| `429` | Rate limit exceeded (60/minute). |

---

## DELETE /{connection_id}/{table_name}/rows/{pk_value}

Delete a single row by primary key. Two-phase confirmation required.

### Frontend intent

Call with `confirmed=false` (default) to preview what would be deleted. Show the preview to the user. Call again with `confirmed=true` to execute.

### Authentication

Bearer token required.

### Request

No body.

**Query Parameters**

| Parameter | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `public` | Must match identifier regex. |
| `pk_column` | string | No | `id` | Must match identifier regex. |
| `confirmed` | boolean | No | `false` | `false` = preview, `true` = execute. |
| `cascade` | boolean | No | `false` | `true` = allow FK-cascaded deletes. |

### Response

Status: `200`

**Preview (confirmed=false):**

```json
{
  "confirmed": false,
  "row": {"id": 1, "name": "Alice"},
  "message": "This will permanently delete 1 row from 'users' where id=1. Re-submit with confirmed=true to proceed."
}
```

**Executed (confirmed=true):**

```json
{
  "confirmed": true,
  "deleted": true,
  "row": {"id": 1, "name": "Alice"}
}
```

### Backend behavior

- Preview: `SELECT *` without writing.
- Execute: `DELETE ... RETURNING *` with audit trail.
- `cascade=false` (default): catches `ForeignKeyViolationError` → structured 409.
- `cascade=true`: if FK constraint lacks `ON DELETE CASCADE`, raises `StructuredFKBlockedError` (409).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Preview returned or row deleted. |
| `400` | Invalid PK value or type mismatch. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `409` | FK constraint blocks delete. |
| `429` | Rate limit exceeded (60/minute). |

---

## POST /{connection_id}/{table_name}/rows/bulk-delete

Delete multiple rows by primary key values. Two-phase confirmation required.

### Frontend intent

Call with `confirmed=false` to get a preview count and sample PKs. Call again with `confirmed=true` to execute.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `pk_column` | string | Yes | Must match identifier regex. | Primary key column name. |
| `pk_values` | array | Yes | 1-1000 items. | PK values to delete. |
| `confirmed` | boolean | No | Default `false`. | `false` = preview, `true` = execute. |
| `cascade` | boolean | No | Default `false`. | `true` = allow FK-cascaded deletes. |

### Response

**Preview:**

```json
{
  "confirmed": false,
  "would_delete": 5,
  "sample_pks": [1, 2, 3],
  "message": "This will permanently delete 5 row(s) from 'users'. Re-submit with confirmed=true to proceed."
}
```

**Executed:**

```json
{"confirmed": true, "deleted": 5}
```

### Backend behavior

- Hard cap: 1000 rows per request.
- PK values are cast to text for cross-type matching (`WHERE pk_column::text = ANY($1::text[])`).
- Batch audit logs written for all deleted rows in a single transaction.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Preview returned or rows deleted. |
| `400` | Exceeds 1000-row limit or invalid PK column. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `409` | FK constraint blocks delete. |
| `429` | Rate limit exceeded (20/minute). |

---

## POST /{connection_id}/{table_name}/rows/bulk-update

Update multiple rows in a single transaction. Two-phase confirmation required.

### Frontend intent

Call with `confirmed=false` to get a per-row preview showing what would change, including lock conflicts and stale-row issues. Call again with `confirmed=true` to execute all updates atomically.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `pk_column` | string | Yes | Must match identifier regex. | PK column name. |
| `rows` | array of objects | Yes | 1-500 items. Each must include `pk_column`. | `__version__` key for per-row optimistic locking. |
| `confirmed` | boolean | No | Default `false`. | Preview vs execute. |
| `base_schema_epoch` | integer | No | >= 0 | Stale schema check. |

### Response

**Preview (confirmed=false):**

```json
{
  "confirmed": false,
  "preview": [
    {
      "pk": 1,
      "status": "would_update",
      "current": {"id": 1, "name": "Alice"},
      "proposed": {"name": "Bob"},
      "changes": {"name": {"from": "Alice", "to": "Bob"}},
      "lock_holder": null,
      "stale_conflicts": []
    }
  ],
  "summary": {"would_update": 1, "not_found": 0, "locked": 0, "stale": 0}
}
```

Preview statuses: `would_update`, `not_found`, `locked`, `stale`.

**Executed (confirmed=true):**

```json
{
  "updated": 1,
  "results": [{"pk": 1, "status": "updated"}]
}
```

### Backend behavior

- Preview: batched Redis MGET for presence locks + batched PostgreSQL fetch under `REPEATABLE READ`. No writes.
- Execute: all updates in one transaction. Any `RowLockConflict` or `StaleRowError` rolls back the entire batch.
- Batch audit logs written in a single transaction after commit.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Preview returned or rows updated. |
| `400` | Exceeds 500-row limit, missing PK column, or invalid column names. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `409` | Row locked, stale row version (execute mode only), or stale schema. |
| `429` | Rate limit exceeded (20/minute). |

---

## POST /{connection_id}/{table_name}/rows/{pk_value}/undo

Undo the most recent update for a row.

### Frontend intent

Call when the user clicks "undo" on a recently edited row. On success, replace the row in the grid with the restored values.

### Authentication

Bearer token required.

### Request

No body.

**Query Parameters**

| Parameter | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `public` | Must match identifier regex. |
| `pk_column` | string | No | `id` | Must match identifier regex. |

### Response

Status: `200`

```json
{
  "undone": true,
  "pk_column": "id",
  "pk_value": "1",
  "table": "users",
  "schema": "public",
  "restored_row": {"id": 1, "name": "Alice", "email": "alice@example.com"}
}
```

### Backend behavior

- Reads the most recent `table_row.update` audit log entry for this row.
- Re-applies the `before` snapshot as a blind UPDATE (no row_version check).
- Records an `undo` audit entry.
- Single-level only — cannot undo an undo.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Row restored. |
| `400` | Row was deleted after the update, or before snapshot is empty. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `404` | No undoable audit record exists for this row. |
| `429` | Rate limit exceeded (30/minute). |
| `500` | Internal error during undo. |

---

## GET /{connection_id}/{table_name}/pk

Detect the primary key column and column list for a table.

### Frontend intent

Call when first opening a table to determine the PK column for subsequent row operations. Also returns schema epoch metadata and pending schema changes for the table.

### Authentication

Bearer token required.

### Request

No query parameters or request body. Path parameters identify connection and table.

### Response

Status: `200`

```json
{
  "pk_column": "id",
  "columns": ["id", "name", "email", "created_at"],
  "schema_epoch": 5,
  "object_schema_epochs": [
    {"schema_name": "public", "table_name": "users", "object_type": "table", "object_name": "users", "epoch": 3}
  ],
  "schema_epochs": {},
  "pending_schema_changes": []
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | PK detected. `pk_column` is `null` if table has no primary key. |
| `429` | Rate limit exceeded (300/minute). |
| `503` | Target database unreachable. |

---

## POST /{connection_id}/{table_name}/rows/{pk_value}/lock

Claim editing intent for a row (presence lock).

### Frontend intent

Call when the user clicks into a cell to begin editing. The lock tells other users this row is being edited. Start a heartbeat interval (~15s) calling the PUT renew endpoint while the edit dialog is open.

### Authentication

Bearer token required.

### Request

No body.

**Query Parameters**

| Parameter | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `public` | Must match identifier regex. |

### Response

Status: `200`

```json
{
  "conflict": false,
  "holder": {"user_id": "uuid", "user_email": "alice@example.com", "claimed_at": "2026-06-26T12:00:00Z"},
  "lock_key": "calyphant:row_lock:...",
  "ttl": 30,
  "redis_available": true
}
```

On conflict (another user holds the lock):

```json
{
  "conflict": true,
  "holder": {"user_id": "uuid", "user_email": "bob@example.com", "claimed_at": "..."},
  "lock_key": "...",
  "ttl": 25,
  "redis_available": true
}
```

### Backend behavior

- Uses atomic `SET NX EX 30` in Redis — no race window between check and claim.
- Same user re-claiming refreshes TTL silently.
- Per-user cap of 50 concurrent locks per table (429 if exceeded).
- Broadcasts `row_lock_claimed` to the workspace WebSocket channel.
- If Redis is unavailable, returns `redis_available: false` and the edit proceeds without presence tracking.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Lock claimed or conflict returned. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `409` | Row is being edited by another user. `holder` contains their identity. |
| `429` | User has >= 50 concurrent locks, or rate limit exceeded (60/minute). |

---

## DELETE /{connection_id}/{table_name}/rows/{pk_value}/lock

Release editing intent for a row.

### Frontend intent

Call when the user submits or cancels an edit. Stops the heartbeat interval.

### Authentication

Bearer token required.

### Request

No query parameters or request body. Path parameters identify connection, table, and row primary key.

### Response

Status: `200`

```json
{"released": true}
```

### Backend behavior

- Only deletes the Redis key if it belongs to the requesting user.
- Broadcasts `row_lock_released` to the workspace WebSocket channel.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Lock released or was already absent. |
| `429` | Rate limit exceeded (60/minute). |

---

## PUT /{connection_id}/{table_name}/rows/{pk_value}/lock

Heartbeat — renew an existing row lock claim.

### Frontend intent

Call every ~15 seconds while the edit dialog is open. If the heartbeat stops, the lock auto-expires after 30 seconds.

### Authentication

Bearer token required.

### Request

No query parameters or request body. Path parameters identify connection, table, and row primary key.

### Response

Status: `200`

```json
{"renewed": true}
```

`renewed: false` means the lock expired or belongs to someone else.

### Backend behavior

- Verifies the caller owns the lock on the target row in Redis.
- Renews the lock TTL to 30 seconds.
- Returns `{"renewed": true}` on success, or `{"renewed": false}` if the lock expired or belongs to another user.

### Frontend behavior

- Schedule a recurring heartbeat timer every 15 seconds while editing is active.
- If `renewed: false` is returned, alert the user that editing intent was lost and disable further edits.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Lock renewed or not found. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `429` | Rate limit exceeded (120/minute). |

---

## GET /{connection_id}/{table_name}/locks

List all active row editing locks for a table.

### Frontend intent

Call when opening a table to render lock indicators on rows being edited by other users.

### Authentication

Bearer token required.

### Request

No query parameters or request body. Path parameters identify connection and table.

### Backend behavior

- Scans active row lock keys for the specified connection and table from Redis.
- Resolves user metadata (ID, email) for lock owners and remaining TTL seconds.

### Frontend behavior

- Render locked badges or editing avatars on corresponding rows in the table grid.

### Response

Status: `200`

```json
{
  "locks": [
    {
      "user_id": "uuid",
      "user_email": "alice@example.com",
      "claimed_at": "2026-06-26T12:00:00Z",
      "pk_value": "42",
      "ttl": 25
    }
  ]
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | Locks listed. Empty array if none active. |
| `429` | Rate limit exceeded (300/minute). |

---

## POST /{connection_id}/import/init

Initialize an import session and resolve schema requirements.

### Frontend intent

Call after the frontend parses a file (CSV/JSON/Excel) locally. Sends the target table name, column list, and optional column definitions. The backend checks whether the table exists, whether columns are missing, and returns a session ID for chunked ingestion — or returns required schema migrations that must be applied first.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `table_name` | string | Yes | Must match identifier regex. | Target table. |
| `schema_name` | string | No | Default `public`. | Target schema. |
| `columns` | array of strings | Yes | 1-500 items. Each must match identifier regex. | Columns to import. |
| `total_expected_rows` | integer | Yes | >= 1 | Used for progress tracking. |
| `column_definitions` | array | No | Max 500. | Frontend-inferred column types for table/column creation. |
| `post_import_indexes` | array | No | Max 50. | Optional indexes to create after import. |
| `schema_change_apply_mode` | string | No | `pending` | Apply mode for registered migrations. |
| `base_schema_epoch` | integer | No | >= 0 | Stale schema check. |
| `confirmed` | boolean | No | `false` | Confirmation for schema change registration. |
| `confirm_token` | string | No | — | Confirmation token for conflict resolution. |

### Response

**Ready for chunks:**

```json
{
  "import_session_id": "uuid",
  "chunk_size_limit": 5000,
  "status": "ready_for_chunks",
  "required_schema_changes": [],
  "optional_schema_changes": [],
  "schema_epoch_metadata": {}
}
```

**Schema changes required:**

```json
{
  "import_session_id": null,
  "chunk_size_limit": 5000,
  "status": "schema_changes_required",
  "message": "Target table is missing. Provide column_definitions...",
  "required_schema_changes": [{"kind": "create_table", "label": "...", "blocking": true}],
  "optional_schema_changes": []
}
```

### Backend behavior

- Introspects the target table's columns, types, enum values, and array element types.
- If the table is missing: requires `column_definitions` to register a `create_table` migration.
- If columns are missing: requires `column_definitions` to register an `add_missing_columns` migration.
- Initializes a Redis-backed import session with concurrent import limits and row metering.
- Session expires after 1 hour if not completed.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Session created or schema changes required. |
| `400` | Workspace ID missing or invalid request. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `409` | Schema migration conflict. |
| `429` | Rate limit exceeded (30/minute). Concurrent import limit exceeded. |

---

## POST /{connection_id}/import/chunk

Ingest up to 5,000 rows in a single chunk.

### Frontend intent

Call repeatedly after `import/init` returns `ready_for_chunks`. Send rows in chunks of up to 5,000. Track progress using `chunk_index`.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `import_session_id` | UUID | Yes | Must match an active session. | Session from init. |
| `chunk_index` | integer | Yes | >= 0 | Sequential chunk number. |
| `rows` | array of objects | Yes | 1-5000 items. Keys must match identifier regex. | Row data to insert. |

### Response

Status: `202`

```json
{"chunk_index": 0, "inserted": 5000, "status": "accepted"}
```

### Backend behavior

- Validates session ownership (connection_id + workspace_id).
- Enforces tier-based row limits per import job (402 if exceeded).
- Type-coerces each cell value to the target column's PostgreSQL type.
- Executes `executemany()` inside a single transaction.
- Catches FK violations and surfaces them as structured 409s.

### Status Codes

| Code | When |
| --- | --- |
| `202` | Chunk accepted and inserted. |
| `400` | Invalid session, type coercion failure, or invalid column names. |
| `402` | Tier row limit exceeded. Stop sending chunks and prompt upgrade. |
| `403` | Caller lacks owner/admin/editor role, the connection is read-only, or the session belongs to a different connection/workspace. |
| `404` | Session expired or invalid. |
| `409` | FK violation in chunk data, or schema migrations still required. |
| `429` | Rate limit exceeded (60/minute). |
| `500` | Database insertion failure. |

---

## POST /{connection_id}/import/complete

Finalize or cancel an import session.

### Frontend intent

Call when all chunks have been sent, or when the user cancels the import. Frees the concurrent import slot immediately instead of waiting for the 1-hour TTL expiry.

### Authentication

Bearer token required.

### Request

No body.

**Query Parameters**

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `import_session_id` | UUID | Yes | The session to finalize. |

### Response

Status: `200`

```json
{"status": "completed", "import_session_id": "uuid"}
```

If already expired/completed:

```json
{"status": "already_completed", "message": "Session already expired or completed."}
```

### Backend behavior

- Uses an atomic Redis Lua script to check ownership and delete the session key in a single round-trip.
- Removes the session from the active imports set.
- Deletes the row counter key.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Session completed or already gone. |
| `400` | Workspace ID missing. |
| `403` | Session belongs to a different connection/workspace. |
| `429` | Rate limit exceeded (30/minute). |

---

## GET /{connection_id}/{table_name}/export/csv

Export table data as streaming CSV.

### Frontend intent

Call when the user clicks "Export CSV". The response streams directly to a file download. Check `X-Export-Row-Limit` and `X-Export-Truncated-At` headers to detect truncation.

### Authentication

Bearer token required.

### Request

No body.

**Query Parameters**

| Parameter | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `public` | Must match identifier regex. |
| `limit` | integer | No | `100000` | Max 500,000. Capped by tier limit. |

### Response

Status: `200`, `Content-Type: text/csv`

**Response Headers**

| Header | Notes |
| --- | --- |
| `Content-Disposition` | `attachment; filename="table_name.csv"` |
| `X-Export-Row-Limit` | The effective row limit after tier capping. |
| `X-Export-Truncated-At` | Set when the requested limit exceeds the tier cap. |

```csv
id,name,email,created_at
1,Alice,alice@example.com,2026-01-01T00:00:00Z
2,Bob,bob@example.com,2026-01-02T00:00:00Z
```

### Backend behavior

- Effective limit = `min(requested, tier.export_max_rows)`.
- Uses a server-side cursor for zero-memory streaming.
- Sensitive columns are masked in the CSV output.
- Writes an audit entry (`table.export` format `csv`) with row count and truncation flag.

### Tier limits

| Tier | `export_max_rows` |
| --- | --- |
| Explorer | 10,000 |
| Team | 200,000 |
| Business | 500,000 |
| Enterprise | 500,000 |

### Status Codes

| Code | When |
| --- | --- |
| `200` | CSV streaming. |
| `429` | Rate limit exceeded (10/minute). |
| `503` | Target database unreachable. |

---

## GET /{connection_id}/{table_name}/export/json

Export table data as streaming JSON array.

### Frontend intent

Call when the user clicks "Export JSON". The response streams directly to a file download. Check `X-Export-Row-Limit` and `X-Export-Truncated-At` headers to detect truncation.

### Authentication

Bearer token required.

### Request

No request body.

**Query Parameters**

| Parameter | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `public` | Must match identifier regex. |
| `limit` | integer | No | `100000` | Max 500,000. Capped by tier limit. |

### Response

Status: `200`, `Content-Type: application/json`

**Response Headers**

| Header | Notes |
| --- | --- |
| `Content-Disposition` | `attachment; filename="table_name.json"` |
| `X-Export-Row-Limit` | The effective row limit after tier capping. |
| `X-Export-Truncated-At` | Set when the requested limit exceeds the tier cap. |

```json
[
  {
    "id": 1,
    "name": "Alice",
    "email": "alice@example.com",
    "created_at": "2026-01-01T00:00:00Z"
  },
  {
    "id": 2,
    "name": "Bob",
    "email": "bob@example.com",
    "created_at": "2026-01-02T00:00:00Z"
  }
]
```

### Backend behavior

- Effective limit = `min(requested, tier.export_max_rows)`.
- Uses a server-side cursor for streaming JSON array output.
- Sensitive columns are masked in the output.
- Writes an audit entry (`table.export` format `json`) with row count and truncation flag.

### Frontend behavior

- Triggers a browser download of `table_name.json`.
- Displays a toast alert if `X-Export-Truncated-At` header is present.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Table data exported as streaming JSON array. |
| `400` | Invalid connection or schema parameters. |
| `401` | Authentication required. |
| `403` | Insufficient workspace permissions. |
| `404` | Connection or table not found. |
| `429` | Rate limit exceeded (10/minute). |
| `503` | Target database unreachable. |

---

## POST /{connection_id}/import/schema/create-table

Register a `CREATE TABLE` migration for the target of an import.

### Frontend intent

Call when `POST /{connection_id}/import/init` returned `status: "schema_changes_required"` with a `create_table` offer in `required_schema_changes`. That status means the target table does not exist yet. After this endpoint reports `applied: true`, re-call `/import/init` with the same body to obtain an `import_session_id`. Do not call this endpoint outside the import flow: single-table DDL from the schema editor uses `POST /schema/{connection_id}/tables` in the [Schema Editor](./schema.md) domain.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `table_name` | string | Yes | Must match identifier regex. | Target table. |
| `schema_name` | string | No | Must match identifier regex. Default `public`. | Target schema. |
| `columns` | array of `ColumnDefinition` | Yes | Min 1. | Column specs for the new table. See Column Definition. |
| `if_not_exists` | boolean | No | Default `false`. | Emit `CREATE TABLE IF NOT EXISTS`. |
| `dry_run` | boolean | No | Default `false`. | Return the SQL without registering a migration. |
| `apply_mode` | string enum | No | `now`, `pending`, or `manual`. Default `now`. | Registry apply mode. |
| `base_schema_epoch` | integer | No | >= 0. | Stale schema check. |
| `confirmed` | boolean | No | Default `false`. | Confirmation for conflict resolution. |
| `confirm_token` | string | No | n/a | Conflict resolution token. |

**Column Definition**

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `name` | string | Yes | Min 1 char. Must match identifier regex. |
| `data_type` | string | Yes | Postgres type name. `VECTOR` requires `vector_dimensions`. |
| `nullable` | boolean | No | Default `true`. |
| `default` | string \| null | No | Raw default expression. |
| `primary_key` | boolean | No | Default `false`. |
| `unique` | boolean | No | Default `false`. |
| `check` | object \| null | No | Validated `ColumnCheckConstraint` AST. |
| `comment` | string \| null | No | n/a |
| `vector_dimensions` | integer \| null | No | Required when `data_type` is `VECTOR`. Bounded by pgvector limits. |

### Response

Status: `200`, `Content-Type: application/json`. Body is a `SchemaChangeResult` (same envelope as every migration-registry route):

```json
{
  "status": "applied",
  "code": null,
  "message": null,
  "migration_id": "uuid",
  "migration_version": "…",
  "migration_label": "Import create table public.users",
  "parent_id": "uuid | null",
  "series_id": "uuid | null",
  "sql": ["CREATE TABLE public.users (…)"],
  "affected_objects": [
    {"type": "table", "schema_name": "public", "name": "users", "operation": "create"},
    {"type": "column", "schema_name": "public", "table_name": "users", "name": "id", "operation": "create"}
  ],
  "risk_level": "normal",
  "risk_reasons": [],
  "conflicts": [],
  "warnings": [],
  "next_actions": [],
  "requires_confirmation": false,
  "extensions_required": [],
  "applied": true,
  "schema_epoch": 42,
  "object_schema_epochs": [],
  "current_schema_epoch": 42,
  "client_schema_epoch": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `status` | string | Registry lifecycle status. Frontend switches on this. |
| `code` | string \| null | Machine-readable error code when `status` reports a conflict. |
| `migration_id` | UUID \| null | Present once a plan is registered. |
| `sql` | array of string | The rendered SQL. |
| `affected_objects` | array | Structured description of what changes. |
| `applied` | boolean | `true` once the plan has been executed against the database. |
| `requires_confirmation` | boolean | `true` blocks apply until the client resends with `confirmed: true` and `confirm_token`. |
| `conflicts` | array | Non-empty when the request collides with pending changes. |
| `extensions_required` | array of string | Extensions the plan needs installed before apply. |

### Backend behavior

- Registers a `SchemaChangePlan` with `source_domain: "import"` and `source_action: "import_create_new_table"`.
- Records affected objects for the new table and every column defined.
- Rollback SQL is `DROP TABLE`.
- Risk level is `normal`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Plan registered (and applied when `apply_mode` allows). |
| `400` | Workspace ID missing or invalid request. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `409` | Migration conflict. See `conflicts` in the response. |
| `422` | Field validation failure. |
| `429` | Rate limit exceeded (20/minute). |

---

## POST /{connection_id}/import/schema/add-missing-columns

Register an `ALTER TABLE ADD COLUMN` migration for columns the import needs.

### Frontend intent

Call when `POST /{connection_id}/import/init` returned `status: "schema_changes_required"` with an `add_missing_columns` offer in `required_schema_changes`. That status means the target table exists but is missing one or more columns named in the import. After this endpoint reports `applied: true`, re-call `/import/init` to obtain an `import_session_id`. Single-column additions from the schema editor use `POST /schema/{connection_id}/columns` in the [Schema Editor](./schema.md) domain.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `table_name` | string | Yes | Must match identifier regex. | Target table. |
| `schema_name` | string | No | Must match identifier regex. Default `public`. | Target schema. |
| `columns` | array of `ColumnDefinition` | Yes | Min 1. | Columns to add. See Column Definition under `create-table`. |
| `dry_run` | boolean | No | Default `false`. | Return the SQL without registering a migration. |
| `apply_mode` | string enum | No | `now`, `pending`, or `manual`. Default `now`. | Registry apply mode. |
| `base_schema_epoch` | integer | No | >= 0. | Stale schema check. |
| `confirmed` | boolean | No | Default `false`. | Confirmation for conflict resolution. |
| `confirm_token` | string | No | n/a | Conflict resolution token. |

### Response

Status: `200`, `Content-Type: application/json`. Body is a `SchemaChangeResult` (see `create-table` for the full envelope).

`sql` contains one `ALTER TABLE … ADD COLUMN` statement per requested column. `affected_objects` contains one `{"type": "column", …, "operation": "add"}` entry per column. `risk_level` is `normal`.

```json
{
  "status": "applied",
  "code": null,
  "message": null,
  "migration_id": "3a1d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "migration_version": "20260627120000_import_add_missing_columns",
  "migration_label": "Import add missing columns public.users",
  "parent_id": null,
  "series_id": null,
  "sql": ["ALTER TABLE public.users ADD COLUMN phone text"],
  "affected_objects": [
    {"type": "column", "schema_name": "public", "table_name": "users", "name": "phone", "operation": "add"}
  ],
  "risk_level": "normal",
  "risk_reasons": [],
  "conflicts": [],
  "warnings": [],
  "next_actions": [],
  "requires_confirmation": false,
  "extensions_required": [],
  "applied": true,
  "schema_epoch": 43,
  "object_schema_epochs": [],
  "current_schema_epoch": 43,
  "client_schema_epoch": null
}
```

### Backend behavior

- Registers a `SchemaChangePlan` with `source_domain: "import"` and `source_action: "import_add_missing_columns"`.
- Rollback SQL drops each added column in reverse order.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Plan registered (and applied when `apply_mode` allows). |
| `400` | Workspace ID missing or invalid request. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `409` | Migration conflict. See `conflicts` in the response. |
| `422` | Field validation failure. |
| `429` | Rate limit exceeded (20/minute). |

---

## POST /{connection_id}/import/schema/add-post-import-indexes

Register `CREATE INDEX` migrations to run after chunked import completes.

### Frontend intent

Call after `POST /{connection_id}/import/complete` when the import specified `post_import_indexes` in `POST /import/init`, or when the user opts to add indexes after a large load. `/import/complete` does not create indexes; this endpoint is the intended path. Single-index creation from the schema editor uses `POST /schema/{connection_id}/indexes` in the [Schema Editor](./schema.md) domain.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `table_name` | string | Yes | Must match identifier regex. | Target table. |
| `schema_name` | string | No | Must match identifier regex. Default `public`. | Target schema. |
| `indexes` | array of `IndexDefinition` | Yes | Min 1. | Indexes to create. See Index Definition. |
| `dry_run` | boolean | No | Default `false`. | Return the SQL without registering a migration. |
| `apply_mode` | string enum | No | `now`, `pending`, or `manual`. Default `now`. | Registry apply mode. |
| `base_schema_epoch` | integer | No | >= 0. | Stale schema check. |
| `confirmed` | boolean | No | Default `false`. | Confirmation for conflict resolution. |
| `confirm_token` | string | No | n/a | Conflict resolution token. |

**Index Definition**

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `name` | string | Yes | Min 1 char. Must match identifier regex. |
| `columns` | array of string | Yes | Min 1. Each must match identifier regex. |
| `unique` | boolean | No | Default `false`. |
| `method` | string | No | Default `btree`. Must be a supported index method. |
| `predicate` | string \| null | No | Partial-index predicate. Semicolons, `--`, `/*`, and null bytes rejected. |
| `concurrently` | boolean | No | Default `false`. Ignored by the registry path. |
| `vector_lists` | integer \| null | No | pgvector IVFFlat parameter. |
| `vector_m` | integer \| null | No | pgvector HNSW parameter. |
| `vector_ef_construction` | integer \| null | No | pgvector HNSW parameter. |

### Response

Status: `200`, `Content-Type: application/json`. Body is a `SchemaChangeResult` (see `create-table` for the full envelope).

`sql` contains one `CREATE [UNIQUE] INDEX …` statement per requested index. `affected_objects` contains one `{"type": "index", …, "operation": "create"}` entry per index. `risk_level` is `normal`.

```json
{
  "status": "applied",
  "code": null,
  "message": null,
  "migration_id": "4b2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "migration_version": "20260627120000_import_add_post_import_indexes",
  "migration_label": "Import add indexes public.users",
  "parent_id": null,
  "series_id": null,
  "sql": ["CREATE INDEX idx_users_email ON public.users (email)"],
  "affected_objects": [
    {"type": "index", "schema_name": "public", "table_name": "users", "name": "idx_users_email", "operation": "create"}
  ],
  "risk_level": "normal",
  "risk_reasons": [],
  "conflicts": [],
  "warnings": [],
  "next_actions": [],
  "requires_confirmation": false,
  "extensions_required": [],
  "applied": true,
  "schema_epoch": 44,
  "object_schema_epochs": [],
  "current_schema_epoch": 44,
  "client_schema_epoch": null
}
```

### Backend behavior

- Registers a `SchemaChangePlan` with `source_domain: "import"` and `source_action: "import_add_post_import_indexes"`.
- Rollback SQL drops each created index in reverse order.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Plan registered (and applied when `apply_mode` allows). |
| `400` | Workspace ID missing or invalid request. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `409` | Migration conflict. See `conflicts` in the response. |
| `422` | Field validation failure. |
| `429` | Rate limit exceeded (20/minute). |

---

## PUT /{connection_id}/sensitive-columns

Set which columns are masked in read responses for a table.

### Frontend intent

Call from a connection settings or table settings UI. Only admins and owners can manage sensitive columns. Viewers and editors see masked values but cannot change the configuration.

### Authentication

Bearer token required. **Requires workspace admin or owner role.** Viewers and editors receive 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Default `public`. Must match identifier regex. | Target schema. |
| `table_name` | string | Yes | Must match identifier regex. | Target table. |
| `columns` | array of strings | Yes | Each must match identifier regex. | Columns to mark sensitive. Empty array clears. |

```json
{
  "table_name": "users",
  "columns": ["ssn", "salary", "date_of_birth"]
}
```

To clear sensitive columns:

```json
{
  "table_name": "users",
  "columns": []
}
```

### Response

Status: `200`

```json
{
  "connection_id": "uuid",
  "table": "public.users",
  "sensitive_columns": ["ssn", "salary", "date_of_birth"]
}
```

### Backend behavior

- Checks caller role via `get_member_role()`. Rejects viewer/editor with 403.
- Stores the column list in the connection's `capabilities` JSONB under `sensitive_columns.{schema}.{table}`.
- Uses `flag_modified()` to ensure SQLAlchemy detects the JSONB mutation.
- Affects all subsequent reads: `fetch_rows`, `stream_table`, `export/csv`, `export/json`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Sensitive columns updated. |
| `400` | Workspace ID missing or invalid column names. |
| `403` | Caller is not an admin or owner. |
| `404` | Connection not found or not owned by workspace. |
| `429` | Rate limit exceeded (20/minute). |

---

## GET /{connection_id}/sensitive-columns

List the sensitive column configuration for a connection.

### Frontend intent

Call when rendering table settings to show which columns are currently masked.

### Authentication

Bearer token required.

### Request

No query parameters or request body. Path parameter `connection_id` specifies the database connection.

### Response

Status: `200`

```json
{
  "connection_id": "uuid",
  "sensitive_columns": {
    "public.users": ["ssn", "salary"],
    "public.employees": ["compensation"]
  }
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | Configuration returned. Empty map if none set. |
| `400` | Workspace ID missing. |
| `429` | Rate limit exceeded (300/minute). |

---

## Rate Limits

All endpoints are rate-limited per user (authenticated) or per IP (unauthenticated). Exceeding the limit returns `429 Too Many Requests`.

| Category | Endpoints | Limit |
| --- | --- | --- |
| Reads | list_tables, fetch_rows, get_pk, list_locks, get_sensitive_columns | 300/minute |
| Heartbeat | renew lock | 120/minute |
| Writes | insert, update, delete, claim/release lock | 60/minute |
| Import chunks | import/chunk | 60/minute |
| Import control | import/init, import/complete | 30/minute |
| Undo | undo | 30/minute |
| Schema changes | all schema/import schema endpoints | 20/minute |
| Sensitive columns mgmt | set_sensitive_columns | 20/minute |
| Exports / Stream | export/csv, export/json, stream | 10/minute |
