# Tables Documentation

## Overview

The tables domain is the spreadsheet-style data editor for live PostgreSQL databases. It exposes paginated reads, single and bulk row mutations with optimistic concurrency, two-phase confirmation gates on destructive operations, server-sent event streaming, chunked data import with tier metering, streaming CSV/JSON export with tier-based row caps, row-level editing presence via Redis, visual schema mutations through the migration registry, and sensitive column masking.

Every response that carries row values masks columns marked sensitive on the connection with `••••••`. This includes reads, streams, exports, and the rows returned by insert, update, delete (preview and executed), and bulk update preview. All write operations are audited. All destructive operations require explicit confirmation. All endpoints are rate-limited. Committed row writes (insert, update, confirmed delete/bulk-delete/bulk-update affecting at least one row, and `import/chunk`) also emit a best-effort `table_rows_changed` WebSocket event on the workspace channel (see [sse-pubsub-websocket.md](./sse-pubsub-websocket.md)); dry-run previews, zero-row no-ops, and raw SQL in the query runner do not emit it.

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

Every row-mutating endpoint (insert, update, delete, bulk delete, bulk update, claim/renew row lock, import init, import chunk, and the `import/schema/*` shortcuts) enforces two checks before touching data, in this order:

1. **Actor authorization.** The calling principal must hold workspace role `owner`, `admin`, or `editor`. Share-link guests and `viewer`-role members are rejected with `403`. This applies uniformly regardless of any preview/dry-run flag the specific endpoint supports.
2. **Connection write privilege.** The connection's stored `capabilities.access.can_write` (see [Connections](./connections.md#capabilitiesaccess)) must be `yes`. `no` is refused with `403 READ_ONLY_CONNECTION`, and `unknown` (the access check has not completed) with `403 ACCESS_UNVERIFIED`, which is retryable. A missing or inactive connection is `404`. Row writes need only `can_write: yes`; schema changes registered from this editor are also checked for `CREATE` on the schema when they apply (see [Schema editor](./schema-editor.md)).

If the stored state allowed the write but the database still refuses it, the response is a coded `403` too: `MISSING_GRANT` (the role lacks a grant on that table), `RLS_VIOLATION` (a row-level security policy rejected the row) or `READ_ONLY_CONNECTION` (the session is read-only). The connection's access is then re-checked, at most once a minute.

**Sensitive columns** (set with `PUT /{connection_id}/sensitive-columns`) are masked on every read and cannot shape a result either: a `rows/query` filter or sort on one, or a sensitive column used to identify rows (`pk_column` on the path, bulk-delete and bulk-update routes, or a key in a body `pk`), returns 422 `SENSITIVE_COLUMN_QUERY` before the target database is read. This also applies when the sensitive column is the table's real primary key: such rows can be read (masked) but not edited or deleted through the row editor.

Read-only endpoints (row fetch, stream, list locks) are not gated by either check and remain open to any workspace member. The two export routes are the exception: they refuse share-link guests with `403` `INSUFFICIENT_ROLE`, since an export moves up to the tier cap of rows into a file. `DELETE .../rows/{pk_value}/lock` and `DELETE .../rows/lock` (release your own lock) and `POST /import/complete` (free the import concurrency slot) are also ungated, since they only ever affect state the calling user themself created.

#### Guest UI Restrictions (Export & Print Blocking)

When a session is authenticated with a share-link `guest_session_token`, the frontend must enforce matching read-only viewing boundaries on table pages:

- **Exports:** Hide/disable CSV and JSON export actions (`GET .../export/csv` and `GET .../export/json` always return `403` `INSUFFICIENT_ROLE` for guests).
- **Printing & print shortcuts:**
  - Hide/disable any Print buttons or table-export/print menu items.
  - Intercept print keyboard shortcuts on `keydown` (`Ctrl+P` / `Cmd+P` and `Ctrl+Shift+P` / `Cmd+Shift+P`) with `preventDefault()` and `stopPropagation()`.
  - Override/guard `window.print()` to a no-op (and react to `beforeprint` if triggered) during guest sessions.
  - Apply `@media print` CSS rules that hide all table/data-grid contents and render a restricted notice when printed.
  - *Platform limitation:* Web JS/CSS cannot block OS-level screenshots or browser-chrome native print menus that bypass page key listeners, though `@media print` ensures page printouts omit table data.

### Error Codes

Every error response is the standard envelope `{"error": message, "code": code, "detail": ..., "request_id": ...}`. The `{"detail": ...}` bodies shown below and elsewhere in this document are that envelope's `detail` field; `code` repeats `detail.code` when `detail` has one.

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | The caller's workspace role is below the route's minimum. `detail` carries `required_role` and `current_role`; see [Role refusals](./teams.md#role-refusals). |
| `READ_ONLY_CONNECTION` | 403 | The connection's role cannot write, or the database refused the write because the session is read-only. `detail` adds `hint`, `current_role` and `missing_privileges`. |
| `ACCESS_UNVERIFIED` | 403 | Write access to the connection has not been verified yet. Retryable: the check repeats automatically, or refresh the connection. |
| `MISSING_GRANT` | 403 | The database refused the statement for a missing privilege on the table. |
| `RLS_VIOLATION` | 403 | A row-level security policy rejected the row. |
| `STALE_SCHEMA` | 409 | Client's schema epoch is behind the current epoch. Row write blocked until client refreshes. |
| `IMPORT_SCHEMA_NOT_READY` | 409 | Import chunks submitted before required schema migrations are applied. |
| `INVALID_VALUE` | 400 | A written value does not fit its column type. See [Value encoding](#value-encoding). |
| `UNKNOWN_COLUMN` | 400 | A written key is not a column of the table. |
| `CONFIRMATION_REQUIRED` | 409 | A delete or bulk write was sent with `confirmed=true` without the `confirm_token` its preview returned, or with one bound to a different request. Run the preview again and resend with the new token. Tokens are single use. |
| `ROW_LOCKED` | 409 | Another member holds the row: a lock claim, or a write the lock blocks. `detail`: `{code, message, holder, ttl?}`. `holder` is `{user_id, user_email, claimed_at}` or `null`; `ttl` (seconds left on their lock) is present only on a claim. |
| `STALE_ROW` | 409 | The row changed since the `row_version` sent. `detail`: `{code, message, conflicts: [{column, expected, actual}]}`. |
| `FK_VIOLATION` | 409 | A delete is blocked by a foreign key and `cascade` was not set. `detail`: `{code, message, constraint, db_detail}`. |
| `FK_DELETE_BLOCKED` | 409 | `cascade=true` was sent but the foreign key has no `ON DELETE CASCADE`. Same `detail` as `FK_VIOLATION`. |
| `INSERT_FK_VIOLATION` | 409 | An insert names a parent row that does not exist. Same `detail`, plus `column`. |
| `UPDATE_FK_VIOLATION` | 409 | An update sets a foreign key to a parent row that does not exist. Same `detail` as `FK_VIOLATION`. |
| `CHECK_VIOLATION` | 422 | A write breaks a check constraint, or the check of a domain type. See [Constraint violations](#constraint-violations). |
| `NOT_NULL_VIOLATION` | 422 | A write sets a `NOT NULL` column to `null`. |
| `VALUE_TOO_LONG` | 422 | A value exceeds a `varchar(n)` / `char(n)` limit. |
| `UNIQUE_VIOLATION` | 409 | An insert, update or bulk update gives a row a value another row already holds (unique or primary key). |
| `EXCLUSION_VIOLATION` | 409 | A write conflicts with another row under an exclusion constraint. |
| `VALUE_OUT_OF_RANGE` | 422 | A numeric value is outside what its column can hold (e.g. `numeric(5,2)` given `1000`). `columns` is `null`. |
| `INVALID_INPUT_SYNTAX` | 422 | The database rejected a value's text form for its type (invalid enum label, malformed range text). `columns` is `null`. |
| `PK_MISMATCH` | 422 | A body `pk` does not name exactly the table's primary key columns. `expected_columns` lists them. |
| `NO_PRIMARY_KEY` | 422 | The table has no primary key, so a row cannot be addressed by key. |
| `INVALID_DEFAULT` | 422 | A value contains `"$default"` but is not exactly `{"$default": true}`. |
| `COLUMN_NOT_WRITABLE` | 422 | A write included an identity `GENERATED ALWAYS` or a generated column (stored, or `VIRTUAL` on PostgreSQL 18); PostgreSQL computes these. Body: `{"detail": {"code", "column", "message"}}`. Leave the column out; `is_updatable: false` on the column metadata marks them in advance. |
| `SENSITIVE_COLUMN_QUERY` | 422 | A `rows/query` filter or sort, or the column that identifies rows on a write, delete or lock, names a sensitive column. Body: `{"detail": {"code", "column", "message"}}`. Nothing is read or written. |
| `MASKED_VALUE_WRITE` | 422 | A write sent the mask placeholder `••••••` as the value of a sensitive column. Body: `{"detail": {"code", "column", "message"}}`. Nothing is written. |

### Concurrency Error Shapes

Each is a `409` whose envelope `code` repeats `detail.code`. `code` is a closed set, declared per route in `openapi.json` (`RowLockedResponse`, `StaleRowResponse`, `ForeignKeyViolationResponse`).

| `code` | Response shape |
| --- | --- |
| `ROW_LOCKED` | `{"detail": {"code", "message": str, "holder": dict or null}}`, plus `ttl` on a lock claim. |
| `STALE_ROW` | `{"detail": {"code", "message": str, "conflicts": [{"column", "expected", "actual"}]}}`. `actual` follows [Value encoding](#value-encoding); timestamps are ISO 8601 strings. |
| `FK_VIOLATION` | `{"detail": {"code", "message": str, "constraint": str, "db_detail": str}}` |
| `INSERT_FK_VIOLATION` | `{"detail": {"code", "message": str, "column": str, "constraint": str, "db_detail": str}}` |
| `UPDATE_FK_VIOLATION` | `{"detail": {"code", "message": str, "constraint": str, "db_detail": str}}` |
| `FK_DELETE_BLOCKED` | `{"detail": {"code", "message": str, "constraint": str, "db_detail": str}}` |

Before this, these bodies had no `code`, and the envelope's `code` read `HTTP_ERROR`. Read `detail.code` or the envelope `code`; the `holder`, `conflicts` and `constraint` fields are unchanged.

### Constraint violations

Insert, update (path and body key) and bulk update return a typed error when a write breaks a database rule, in place of a generic `400`:

```json
{
  "error": "A value violates check constraint 'qty_positive' on 'orders'.",
  "code": "CHECK_VIOLATION",
  "detail": {"code": "CHECK_VIOLATION", "message": "A value violates check constraint 'qty_positive' on 'orders'.", "table": "orders", "constraint": "qty_positive", "columns": ["qty"]},
  "request_id": "…"
}
```

| Field | Notes |
| --- | --- |
| `code` | `CHECK_VIOLATION`, `NOT_NULL_VIOLATION`, `VALUE_TOO_LONG`, `VALUE_OUT_OF_RANGE`, `INVALID_INPUT_SYNTAX` (all `422`) or `UNIQUE_VIOLATION`, `EXCLUSION_VIOLATION` (`409`). |
| `table` | The table written. |
| `constraint` | The constraint name, or `null` when the database names none (`NOT_NULL_VIOLATION`, `VALUE_TOO_LONG`, `VALUE_OUT_OF_RANGE`, `INVALID_INPUT_SYNTAX`). |
| `columns` | The columns involved, in constraint order. `null` means they could not be determined: a domain check, an expression index, a value too long for a column the server could not identify. `[]` means the constraint involves no column. A check on one column lists it. |
| `domain` | Only on a `CHECK_VIOLATION` from a domain type: the domain's name. `columns` is then `null`. |
| `pk` | Only on bulk update: the key of the row that failed, as you sent it. The whole batch is rolled back. |

Row values are never in the body, and the database's own detail text (which quotes them) is not forwarded. Highlight `columns` when present and show `message` otherwise.

### Request size and row limits

Every JSON body is capped at **1 MiB**, except `POST /{connection_id}/import/chunk`, which has a **5 MiB** cap (and the avatar upload route has its own cap). A larger body is refused before the route runs with `413` and this body, which is **not** the standard error envelope (no `code`, no `request_id`):

```json
{"detail": "Payload Too Large. Ingress connection severed."}
```

There is no separate per-value limit for `bytea`, `json`/`jsonb` or `text`; the body cap and PostgreSQL's own limits apply. Row caps per request: bulk update 500 rows (`rows`), bulk delete 1000 keys (`pk_values`), import chunk 5000 rows. A batch of large rows can reach the body cap (1 MiB for row writes, 5 MiB for `import/chunk`) before the row cap, so size chunks by bytes.

### Value encoding

> **Breaking change:** `bigint` and `numeric` values are JSON strings, not numbers, so values above 2^53 and high-precision decimals arrive exactly. The choice is made per column type, never per value: a `bigint` column is a string in every row, including a primary key such as `"id": "42"`. Domains and arrays follow their base or element type (`bigint[]` is an array of strings).

Row values use one JSON representation per PostgreSQL type, both in responses (`rows/query`, `stream`, `export/json`, and rows returned by writes) and in request bodies (`data`, `row_version`, bulk `rows`). Send values back in the same form you read them.

| PostgreSQL type | Read as | Write as |
| --- | --- | --- |
| `smallint`, `integer` | JSON number. | JSON integer, or a string of digits. Fractional values (`1.9`, `"1.9"`) and booleans are rejected, never truncated. A value outside the column's range (`smallint` -32768 to 32767, `integer` -2147483648 to 2147483647) returns 400 `INVALID_VALUE` naming the column and the range. |
| `bigint` (incl. `bigserial`) | **String**, e.g. `"9007199254740993"`. | String of digits or JSON integer. Fractional values and booleans are rejected. A value beyond -9223372036854775808 to 9223372036854775807 returns 400 `INVALID_VALUE`. |
| `numeric` | **String** with the stored scale, e.g. `"1234.50"`, never in exponent form. `"NaN"` / `"Infinity"` when stored. | Decimal string or JSON number. Send a string to keep full precision. |
| `real`, `double precision` | JSON number. `NaN` and `±Infinity` have no JSON form and are the strings `"NaN"`, `"Infinity"`, `"-Infinity"`. | JSON number or numeric string (`"NaN"`, `"Infinity"`, `"-Infinity"` accepted), so a value read as text is written back unchanged. |
| `timestamptz` | ISO 8601 in UTC, e.g. `"2026-03-04T03:06:07.123000+00:00"`. | ISO 8601 string. `Z` or an offset is honoured; a value without an offset is taken as UTC. |
| `timestamp` | ISO 8601 without offset, e.g. `"2026-03-04T05:06:07"`. | ISO 8601 string. An offset, if sent, is ignored (PostgreSQL's own rule for this type). |
| `date` | `"2026-03-04"`. | ISO 8601 date. A full timestamp string is accepted and truncated to its date. |
| `time`, `timetz` | `"05:06:07"` (`timetz` with offset). | ISO 8601 time string. A `timetz` without an offset is taken as UTC. |
| `interval` | ISO 8601 duration, e.g. `"P1M2DT3H4M5S"`. Months are kept, not flattened into days. (Previously a number of seconds.) | ISO 8601 duration (`"P1DT2H"`), PostgreSQL interval text (`"1 mon 2 days"`), or a number of seconds. |
| `uuid` | String. | UUID string. |
| `vector`, `halfvec` (pgvector) | Text form, e.g. `"[1,2,3]"`; a `vector[]` column is an array of those strings. | The text form or a JSON array of finite numbers (`[1, 2, 3]`); in a `vector[]` column each element may be either. The dimension must match the column (`vector(3)` takes exactly 3 numbers), otherwise 400 `INVALID_VALUE` naming the column. In `row_version`, either form compares by value. `sparsevec` is passed through as its text form (`"{1:1.5}/5"`). |
| `boolean` | `true` / `false`. | JSON boolean only. |
| arrays | JSON array (nested for multi-dimensional), `null` elements allowed. | JSON array; each element follows its element type's rule (an `int4range[]` is an array of range texts). |
| enums, domains, text and other types | As PostgreSQL's text form. | String. Domains follow their base type's rule. |
| `json`, `jsonb` | The JSON value itself (object, array, number, boolean, string). | Any JSON value. A **string** is taken as JSON **text** and parsed, so `"{\"a\": 1}"` stores the object `{"a": 1}`; to store the JSON string scalar `hello`, send `"\"hello\""`. |
| `bytea` | Base64 string, e.g. `"3q2+7w=="` for `\xdeadbeef`. | Base64 string. |
| ranges (`int4range`, `int8range`, `numrange`, `daterange`, `tsrange`, `tstzrange` and custom range types) | PostgreSQL range text, e.g. `"[1,5)"`, `"(,10)"`, `"empty"`. Bounds use the element type's text form, so an `int8range` bound is digits and a `tstzrange` bound is ISO 8601. Discrete ranges (`int4range`, `int8range`, `daterange`) read in PostgreSQL's canonical form, so a written `"(,10]"` reads back as `"(,11)"`. | The same text. A value that is not a string returns 400 `INVALID_VALUE`; text PostgreSQL cannot parse returns 422 `INVALID_INPUT_SYNTAX`. In `row_version`, send the text as read. Filters on a range column are rejected with 400. |
| multiranges (`int4multirange` and the like) | PostgreSQL multirange text, e.g. `"{[1,3),[5,9)}"`, `"{}"`. | The same text, or an array of range texts. |

`export/csv` writes `json`/`jsonb` cells as JSON text, whatever the document is (`{"a": 1}`, `[1, true]`, `"hello"`, `3`), so every cell parses as JSON; a `json[]`/`jsonb[]` cell is an array of such texts. `bytea` cells are base64.

A `{pk_value}` path segment is converted with the same rules as a written value of `pk_column`, in its string form (`"42"`, `"2026-03-04T05:06:07Z"`). A value that does not fit returns 400 `INVALID_VALUE`; a `pk_column` that is not a column returns 400 `UNKNOWN_COLUMN`.

#### Missing keys, `null` and DEFAULT

- **Insert:** a column left out of `data` gets its database default (literal defaults, sequences, identity, generated columns).
- **Update:** a column left out of `data` is not touched.
- **`null`** always writes SQL `NULL`.
- **Explicit DEFAULT:** send `{"$default": true}` as a column's value to write SQL `DEFAULT` on insert, update or bulk update, e.g. `{"data": {"status": {"$default": true}}}` resets `status` to its default. It is also accepted for identity and generated columns. Any other object containing `"$default"` (`{"$default": false}`, extra keys, non-boolean values) is rejected with `422 {"detail": {"code": "INVALID_DEFAULT", "column", "message"}}`. To store that literal object in a `json`/`jsonb` column, send it as JSON text: `"{\"$default\": true}"`.

A primary key in the URL path (`/rows/{pk_value}`) uses the same text forms as a written value: digits for integer keys, an exact decimal string for `numeric` keys, a UUID string, or ISO 8601 for `date`, `time` and `timestamp[tz]` keys (e.g. `2026-03-04T05:06:07Z`). URL-encode it with `encodeURIComponent`. An unparseable key returns `400` naming the expected form. A key containing `/` cannot be sent in the path (`%2F` is decoded before routing and the request returns 404), and the path takes one column only: use `PATCH .../rows` and `POST .../rows/delete` with the key in the body for those rows and for composite keys.

A value that does not fit its column is rejected before anything is written with `400 {"detail": {"code": "INVALID_VALUE", "column", "expected", "message"}}`, where `expected` describes the accepted form (e.g. `"an ISO 8601 date, e.g. 2026-03-04"`). A key that is not a column of the table returns `400 {"detail": {"code": "UNKNOWN_COLUMN", "column", "message"}}`. Bulk update applies the same checks to every row during the preview, so a confirmed run cannot fail on input its preview accepted.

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
| `table_type` | string | `BASE TABLE`, `VIEW`, `FOREIGN` or `LOCAL TEMPORARY`. |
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
| `filters` | array of objects | No | Each is `{column, operator, value}`: `column` alphanumeric, `operator` one of the list below (any other is a `422`), `value` any JSON value and omitted for `is_null` and `is_not_null`. No other key is accepted. | See operators below. |
| `sort` | array of objects | No | Each is `{column, direction}`: `column` alphanumeric, `direction` `asc` (default) or `desc`. No other key is accepted. | Applied in order. |
| `limit` | integer | No | 1-1000 | Default 100. |
| `offset` | integer | No | >= 0 | Default 0. |
| `columns` | array of strings | No | Each must match `^[a-zA-Z0-9_]+$`. | `null` = `SELECT *`. |
| `include_lock_keys` | boolean | No | Default `false`. | Return `lock_keys`, so the client never rebuilds a lock key itself. Costs one catalog lookup per request, so send it only when the grid shows row presence. |

**Filter operators:** `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `like`, `ilike`, `is_null`, `is_not_null`, `in`.

Comparison operators (`eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `in`) take values in the column's [Value encoding](#value-encoding), so filter with what you read, e.g. `{"column": "id", "operator": "in", "value": ["41", "42"]}` on a `bigint` column. A value that does not fit the column returns 400 `INVALID_VALUE`; a filter on a column that does not exist returns 400 `UNKNOWN_COLUMN`.

`like` and `ilike` work on any column type: the column is cast to text (`"col"::text ILIKE $1`), so a foreign key type-ahead can search `bigint`, `uuid` or `timestamp` columns against their text form (`2026-03%`). The other operators compare in the column's own type and can use its indexes. `rows/query` is limited to 300 requests per minute per user; debounce type-ahead input.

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
| `lock_keys` | array of string or null | Only when `include_lock_keys` was sent. One entry per row, in row order: that row's canonical lock key, the same string `GET .../locks`, the lock routes and the `row_lock_claimed` and `row_lock_released` frames use (see [Lock keys](#lock-keys)). An entry is `null` when the row has no lockable key: the table has no primary key, a key column is sensitive, a key column was left out of `columns`, or the key type cannot be coerced back from its wire form (`interval`). |

### Backend behavior

- Both SELECT and COUNT run inside a single `REPEATABLE READ` transaction for snapshot consistency.
- Sensitive columns (configured via `PUT /{connection_id}/sensitive-columns`) are masked after fetch. Listing one in `columns` is allowed (it comes back masked).
- A filter or sort entry naming a sensitive column returns 422 `SENSITIVE_COLUMN_QUERY` before the target database is queried: a filter (`gt`, `ilike`, `is_null`, `in`, ...) or a sort would reveal the masked value without reading it.
- Filter column names and sort column names are validated against injection before SQL formatting.

### Frontend behavior

- Use `total` to compute pagination controls.
- Sensitive columns appear as `••••••` — render them as redacted, do not allow editing.
- Do not offer filter or sort controls on sensitive columns.
- Retry on 503; do not retry on 400 (bad filter/sort).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Rows returned. |
| `400` | Invalid filter operator, column name, or query shape. |
| `422` | `SENSITIVE_COLUMN_QUERY`: a filter or sort names a sensitive column. |
| `429` | Rate limit exceeded (300/minute). |
| `503` | Target database unreachable. |
| `404` | Connection not found. |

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

Each SSE `data:` line is a `TableStreamEvent` (OpenAPI `components.schemas`), discriminated on `type`. A chunk:

```json
{"type": "chunk", "chunk": 0, "rows": [{"id": 1, "name": "Alice"}], "count": 500}
```

Final message:

```json
{"type": "done", "done": true, "truncated": false}
```

`truncated` is `true` when the table has more rows than the plan's export cap and the stream stopped at the cap.

On error:

```json
{"type": "error", "error": "Stream interrupted by a server error."}
```

### Backend behavior

- Uses a PostgreSQL server-side cursor under `REPEATABLE READ` isolation.
- Bounded by the plan's `export_max_rows`, in primary key order. A table larger than the cap streams its first `export_max_rows` rows and ends with `truncated: true`.
- Connection lifecycle managed by `_managed_pg_conn()` — guaranteed close on disconnect.
- Sensitive columns are masked per chunk.
- An audit entry (`table.export` format `sse_stream`) is written when the stream ends.

### Frontend behavior

- Process chunks as they arrive. Do not buffer the entire stream in memory.
- Close the EventSource when `done: true` is received. If `truncated` is `true`, say that only part of the table was loaded.
- On `error`, show a toast and offer retry.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Stream started. |
| `429` | Rate limit exceeded: 10 per minute per user, counted separately on each export route. |
| `503` | Target database unreachable. |
| `400` | Workspace ID is required. |
| `404` | Connection not found. |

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
- The returned row masks sensitive columns with `••••••`, even though the caller just wrote them.
- Rejects `••••••` as the value of a sensitive column with 422 `MASKED_VALUE_WRITE`.
- Maps a unique or primary key conflict to `UNIQUE_VIOLATION` (409), the same body an update returns.
- Catches `ForeignKeyViolationError` → `INSERT_FK_VIOLATION` (409) with the violating column.
- Writes an audit entry (`table_row.insert`).

### Frontend behavior

- On 201, append the returned row to the grid.
- On 409 `UNIQUE_VIOLATION`, highlight `columns` and show the constraint name.
- On 409 `INSERT_FK_VIOLATION`, highlight the FK column and explain the referenced row is missing.
- On 409 `STALE_SCHEMA`, prompt the user to refresh.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Row inserted. |
| `400` | Empty data, invalid column names, type mismatch, or another database error (generic message). Constraint, range and input-syntax failures are 422 or 409, see [Constraint violations](#constraint-violations). |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `409` | `UNIQUE_VIOLATION`, `EXCLUSION_VIOLATION`, FK violation, or stale schema. |
| `422` | `CHECK_VIOLATION`, `NOT_NULL_VIOLATION`, `VALUE_TOO_LONG`, `VALUE_OUT_OF_RANGE` or `INVALID_INPUT_SYNTAX`: see [Constraint violations](#constraint-violations). |
| `422` | `MASKED_VALUE_WRITE`: `••••••` sent for a sensitive column. |
| `422` | `COLUMN_NOT_WRITABLE`: the payload writes an identity `ALWAYS` or generated (stored or virtual) column. |
| `429` | Rate limit exceeded (60/minute). |
| `503` | Target database unreachable. |
| `404` | Connection not found. |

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
- Compares each `row_version` column against the live row using type-aware comparison (`_values_equal`). Returns 409 `STALE_ROW` with per-column conflict details on mismatch.
- Catches `ForeignKeyViolationError` → `UPDATE_FK_VIOLATION` (409).
- Writes an audit entry (`table_row.update`) with before/after snapshots.
- The returned row masks sensitive columns with `••••••`.
- Rejects `••••••` as the value of a sensitive column in `data` with 422 `MASKED_VALUE_WRITE`. To keep a masked column's stored value, leave it out of `data`; a column left out is never touched.
- Sensitive columns in `row_version` are ignored, so sending the `••••••` the client read never raises a false `STALE_ROW`. Leave them out.

### Frontend behavior

- On 200, replace the row in the grid with the returned row.
- On 409 `ROW_LOCKED`, show who is editing (`holder.user_email`) and when they started.
- On 409 `STALE_ROW`, show the conflicting columns and their current values. Offer reload.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Row updated. |
| `400` | Empty data, invalid column names, type mismatch, or another database error (generic message). Constraint, range and input-syntax failures are 422 or 409, see [Constraint violations](#constraint-violations). |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `404` | Row not found. |
| `409` | Row locked, stale row version, FK violation, `UNIQUE_VIOLATION`, or stale schema. |
| `422` | `CHECK_VIOLATION`, `NOT_NULL_VIOLATION`, `VALUE_TOO_LONG`, `VALUE_OUT_OF_RANGE` or `INVALID_INPUT_SYNTAX`: see [Constraint violations](#constraint-violations). |
| `422` | `MASKED_VALUE_WRITE`: `••••••` sent for a sensitive column. |
| `422` | `COLUMN_NOT_WRITABLE`: the payload writes an identity `ALWAYS` or generated (stored or virtual) column. |
| `422` | `SENSITIVE_COLUMN_QUERY`: `pk_column` is a sensitive column. |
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
| `confirm_token` | string | With `confirmed=true` | — | Returned by the preview (≤ 128 chars). Single use, bound to this `pk_column`, `pk_value` and `cascade`. Without it, `confirmed=true` returns 409 `CONFIRMATION_REQUIRED`. |
| `base_schema_epoch`, `base_table_epoch` | integer | No | — | Stale schema checks (>= 0). |

### Response

Status: `200`

**Preview (confirmed=false):**

```json
{
  "confirmed": false,
  "row": {"id": 1, "name": "Alice"},
  "confirm_token": "<opaque token, send it back with confirmed=true>",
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

- Preview: `SELECT *` without writing. When the row exists the response carries a `confirm_token`.
- Execute: needs that token (409 `CONFIRMATION_REQUIRED` otherwise), then `DELETE ... RETURNING *` with audit trail.
- `row` in both the preview and the executed response masks sensitive columns with `••••••`.
- `cascade=false` (default): catches `ForeignKeyViolationError` → structured 409.
- `cascade=true`: if FK constraint lacks `ON DELETE CASCADE`, returns 409 `FK_DELETE_BLOCKED`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Preview returned or row deleted. |
| `400` | `INVALID_VALUE`: `pk_value` does not fit the `pk_column` type, or `UNKNOWN_COLUMN`: `pk_column` is not a column. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `409` | Missing or mismatched `confirm_token` (`CONFIRMATION_REQUIRED`), or FK constraint blocks delete. |
| `422` | `SENSITIVE_COLUMN_QUERY`: `pk_column` is a sensitive column (checked before the preview, so no `confirm_token` is issued). |
| `429` | Rate limit exceeded (60/minute). |
| `404` | Connection not found. |

---

## PATCH /{connection_id}/{table_name}/rows

Update a single row identified by its **full primary key in the body**. Same contract as `PATCH .../rows/{pk_value}` (optimistic concurrency, masking, value encoding, error shapes), for keys the URL path cannot carry.

### Frontend intent

Use for tables with a composite primary key, or when a key value contains `/` (a `%2F` in the path is decoded before routing, so such rows return 404 on the path route). Read the key columns from `GET .../pk` `pk_columns`.

### Authentication

Bearer token required. Same permission guard as the path route.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `pk` | object | Yes | 1-32 keys, names match identifier regex, no `null` values. | Every primary key column mapped to its value (see [Value encoding](#value-encoding)). Keys must equal `pk_columns` exactly. |
| `data` | object | Yes | As for the path route. | Columns to update. |
| `row_version` | object or null | No | — | As for the path route. |
| `base_schema_epoch`, `base_table_epoch`, `base_object_epochs` | — | No | — | Stale schema checks, as for the path route. |

**Query Parameters:** `schema_name` (default `public`).

```json
{
  "pk": {"order_id": "42", "line_no": 3},
  "data": {"quantity": 5},
  "row_version": {"quantity": 4}
}
```

### Response

Status: `200`. The updated row, as for the path route.

### Backend behavior

- Runs every check of the path route: permission guard, stale schema, `MASKED_VALUE_WRITE`, sensitive columns stripped from `row_version`, `COLUMN_NOT_WRITABLE`, value coercion.
- Rejects a `pk` that names anything other than exactly the primary key columns with 422 `PK_MISMATCH` (`expected_columns` lists them); a partial key could match several rows. A table without a primary key returns 422 `NO_PRIMARY_KEY`.
- Locks and updates with `WHERE` on every key column. Audit entries for a composite key record `pk_column` as `"a,b"` and `pk_value` as a JSON array of the values.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Row updated. |
| `400` | `INVALID_VALUE` / `UNKNOWN_COLUMN`, or empty data. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `404` | No row has this key. |
| `409` | Row locked, stale row version, FK violation, `UNIQUE_VIOLATION`, or stale schema. |
| `422` | `CHECK_VIOLATION`, `NOT_NULL_VIOLATION`, `VALUE_TOO_LONG`, `VALUE_OUT_OF_RANGE` or `INVALID_INPUT_SYNTAX`: see [Constraint violations](#constraint-violations). |
| `422` | `SENSITIVE_COLUMN_QUERY` (a `pk` key is a sensitive column; checked first), `PK_MISMATCH`, `NO_PRIMARY_KEY`, `MASKED_VALUE_WRITE`, `COLUMN_NOT_WRITABLE`, or an invalid `pk` shape. |
| `429` | Rate limit exceeded (60/minute). |

Composite keys also have body-key routes for row locks (`POST`/`PUT`/`DELETE .../rows/lock`).

---

## POST /{connection_id}/{table_name}/rows/delete

Delete a single row identified by its **full primary key in the body**. Same two-phase contract as `DELETE .../rows/{pk_value}`.

### Frontend intent

Call with `confirmed=false` (default) to preview the row and receive a `confirm_token`. Call again with the **same** `pk` and `cascade`, `confirmed=true`, and that token to execute.

### Authentication

Bearer token required. Same permission guard as the path route.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `pk` | object | Yes | As for `PATCH .../rows`. | Full primary key. |
| `confirmed` | boolean | No | Default `false`. | `false` = preview, `true` = execute. |
| `confirm_token` | string | With `confirmed=true` | ≤ 128 chars. | Returned by the preview. Single use. |
| `cascade` | boolean | No | Default `false`. | `true` = allow FK-cascaded deletes. |
| `base_schema_epoch`, `base_table_epoch`, `base_object_epochs` | — | No | — | Stale schema checks. |

**Query Parameters:** `schema_name` (default `public`).

```json
{
  "pk": {"order_id": "42", "line_no": 3},
  "confirmed": true,
  "confirm_token": "<token from the preview>",
  "cascade": false
}
```

### Response

Same shapes as `DELETE .../rows/{pk_value}`: the preview adds `confirm_token` when the row exists; the executed response has `deleted`. `row` is masked and value-encoded.

### Backend behavior

- The `confirm_token` is bound to the user, connection, table, the exact `pk` object and `cascade`. A token previewed for one key, or for a non-cascading delete, is rejected for any other key or for `cascade=true` with 409 `CONFIRMATION_REQUIRED`. A token is burned on any confirm attempt, so a rejected attempt needs a new preview.
- Key validation (`PK_MISMATCH`, `NO_PRIMARY_KEY`) and FK handling match `PATCH .../rows` and the path delete.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Preview returned or row deleted. |
| `400` | `INVALID_VALUE` for a key part. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `409` | Missing or mismatched `confirm_token` (`CONFIRMATION_REQUIRED`), FK constraint blocks delete, or stale schema. |
| `422` | `SENSITIVE_COLUMN_QUERY` (a `pk` key is a sensitive column; checked first), `PK_MISMATCH`, `NO_PRIMARY_KEY`, or an invalid `pk` shape. |
| `429` | Rate limit exceeded (60/minute). |
| `404` | Connection not found. |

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
| `pk_column` | string | With `pk_values` | Must match identifier regex. | Primary key column name, for a single-column key. |
| `pk_values` | array | With `pk_column` | 1-1000 items. | PK values to delete. |
| `pks` | array of objects | Instead of `pk_column` and `pk_values` | 1-1000 items; every object names the same 1-32 columns. | Whole keys to delete, for a **composite primary key** (each object maps every key column to its value, in the [value encoding](#value-encoding)). Sending both forms is a `422`. |
| `confirmed` | boolean | No | Default `false`. | `false` = preview, `true` = execute. |
| `cascade` | boolean | No | Default `false`. | `true` = allow FK-cascaded deletes. |
| `confirm_token` | string | With `confirmed=true` | ≤ 128 chars. | Returned by the preview. Single use, bound to `pk_column`, the exact set of `pk_values` (or `pks`) and `cascade`. |
| `base_schema_epoch`, `base_table_epoch`, `base_object_epochs` | — | No | — | Stale schema checks. |

### Response

**Preview:**

```json
{
  "confirmed": false,
  "would_delete": 5,
  "sample_pks": [1, 2, 3],
  "confirm_token": "<opaque token, send it back with confirmed=true>",
  "message": "This will permanently delete 5 row(s) from 'users'. Re-submit with confirmed=true to proceed."
}
```

**Executed:**

```json
{"confirmed": true, "deleted": 5}
```

### Backend behavior

- Hard cap: 1000 rows per request.
- The preview returns a `confirm_token` when it found rows to delete; `confirmed=true` without it returns 409 `CONFIRMATION_REQUIRED`.
- `pk_values` are coerced to the key column's type (same forms as [Value encoding](#value-encoding); 400 `INVALID_VALUE` otherwise) and matched with a typed `WHERE pk_column = ANY($1)`, so `"2026-03-04T05:06:07Z"` or `"1.50"` find their rows. `sample_pks` are in the read form (a `bigint` key is a string).
- Batch audit logs written for all deleted rows in a single transaction.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Preview returned or rows deleted. |
| `400` | Exceeds 1000-row limit or invalid PK column. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `409` | Missing or mismatched `confirm_token` (`CONFIRMATION_REQUIRED`), or FK constraint blocks delete. |
| `422` | `SENSITIVE_COLUMN_QUERY`: `pk_column` is a sensitive column (no preview count or token is returned). |
| `422` | `PK_MISMATCH` (`pks` or `pk_columns` do not name exactly the primary key columns, listed in `expected_columns`) or `NO_PRIMARY_KEY`. Also when both key forms are sent, or the keys name different columns. |
| `429` | Rate limit exceeded (20/minute). |
| `404` | Connection not found. |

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
| `pk_column` | string | One of `pk_column` or `pk_columns` | Must match identifier regex. | PK column name, for a single-column key. |
| `pk_columns` | array of strings | One of `pk_column` or `pk_columns` | 2-32 distinct identifiers. | Key columns of a **composite primary key**. They must equal the table's primary key columns exactly (`GET .../pk`). Every row carries all of them, next to the values to write; each preview and result `pk` is then an object of the key as sent. |
| `rows` | array of objects | Yes | 1-500 items. Each must include `pk_column` (or every column of `pk_columns`). | `__version__` key for per-row optimistic locking. Key values may be sent in their read form (`"42"` for a `bigint` key); each result echoes `pk` exactly as sent. |
| `confirmed` | boolean | No | Default `false`. | Preview vs execute. |
| `confirm_token` | string | With `confirmed=true` | ≤ 128 chars. | Returned by the preview. Single use, bound to `pk_column` or `pk_columns` and the exact `rows` sent (sensitive columns in `__version__` excluded). Resend the same `rows`. |
| `base_schema_epoch` | integer | No | >= 0 | Stale schema check. |
| `base_table_epoch`, `base_object_epochs` | — | No | — | Stale table and object epoch checks. |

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
  "summary": {"would_update": 1, "not_found": 0, "locked": 0, "stale": 0},
  "confirm_token": "<opaque token, send it back with confirmed=true>"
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

- Execute needs the `confirm_token` the preview returned, for the same `rows`; otherwise 409 `CONFIRMATION_REQUIRED`.
- Preview: batched Redis MGET for presence locks + batched PostgreSQL fetch under `REPEATABLE READ`. No writes. Keys are coerced to the key column's type before both lookups, so a row and its lock are found whatever form the key was sent in (see [Lock keys](#lock-keys)); a key that does not fit the type returns 400 `INVALID_VALUE`.
- Execute: all updates in one transaction. Any `ROW_LOCKED` or `STALE_ROW` refusal rolls back the entire batch.
- Any row carrying `••••••` for a sensitive column is rejected with 422 `MASKED_VALUE_WRITE` before the preview or execution. Sensitive columns in a row's `__version__` are ignored.
- Preview entries mask sensitive columns in `current` and `proposed`; a sensitive column's `changes` entry is `{"from": "••••••", "to": "••••••"}`, and its `stale_conflicts` entry reports `expected` and `actual` as `••••••`.
- Batch audit logs written in a single transaction after commit.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Preview returned or rows updated. |
| `400` | Exceeds 500-row limit, missing PK column, or invalid column names. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `409` | Missing or mismatched `confirm_token` (`CONFIRMATION_REQUIRED`), row locked, stale row version (execute mode only), `UNIQUE_VIOLATION`, or stale schema. |
| `422` | `CHECK_VIOLATION`, `NOT_NULL_VIOLATION` or `VALUE_TOO_LONG`, with `pk` naming the failing row: see [Constraint violations](#constraint-violations). |
| `422` | `MASKED_VALUE_WRITE`: `••••••` sent for a sensitive column in any row. |
| `422` | `SENSITIVE_COLUMN_QUERY`: `pk_column` is a sensitive column. |
| `422` | `COLUMN_NOT_WRITABLE`: the payload writes an identity `ALWAYS` or generated (stored or virtual) column. |
| `429` | Rate limit exceeded (20/minute). |
| `422` | `PK_MISMATCH` or `NO_PRIMARY_KEY` for `pk_columns`, which must name exactly the primary key columns. Also when both `pk_column` and `pk_columns` are sent, or neither. |
| `404` | Connection not found. |

---

## Undoing an edit

There is no server-side undo. The console undoes an edit with the update routes, which already guard against overwriting someone else's change:

1. Keep, per row, the values your own update replaced (read before you sent it) and the values it wrote (the update response).
2. To undo, send the same update (`PATCH .../rows/{pk_value}` or `PATCH .../rows`) with `data` set to the replaced values and `row_version` set to the values your update wrote.
3. On `200`, show the returned row. On `409` `STALE_ROW`, someone changed the row after you; show `conflicts` and offer a reload instead of undoing. On `409` `ROW_LOCKED`, someone is editing it.

Leave out generated and identity `ALWAYS` columns (`is_updatable: false` on the column metadata), as with any update. Because an undo is an ordinary update, it takes the same role and scope checks, the same lock and constraint handling, and is audited as `table_row.update`.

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
  "pk_columns": ["id"],
  "columns": ["id", "name", "email", "created_at"],
  "display_column": "email",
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
| `200` | PK detected. `pk_column` is the first key column (`null` if the table has no primary key); `pk_columns` lists every key column in order, so more than one entry means a composite key (use the body-key routes). `display_column` is the configured dropdown label column or `null`. |
| `429` | Rate limit exceeded (300/minute). |
| `503` | Target database unreachable. |
| `400` | Workspace ID is required. |
| `404` | Connection not found. |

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
| `pk_column` | string | No | `id` | The key column `pk_value` belongs to. Send the same value as on the update, so the lock and the update agree on the row. |

### Response

Status: `200`. The caller now holds the lock.

```json
{
  "conflict": false,
  "pk_value": "42",
  "holder": {"user_id": "uuid", "user_email": "alice@example.com", "claimed_at": "2026-06-26T12:00:00Z"},
  "lock_key": "calyphant:row_lock:...",
  "ttl": 30,
  "redis_available": true
}
```

`conflict` is always `false` on a `200`. When another member holds the row the route answers `409` `ROW_LOCKED` instead:

```json 409
{
  "error": "Row is currently being edited by bob@example.com.",
  "code": "ROW_LOCKED",
  "detail": {
    "code": "ROW_LOCKED",
    "message": "Row is currently being edited by bob@example.com.",
    "holder": {"user_id": "uuid", "user_email": "bob@example.com", "claimed_at": "..."},
    "ttl": 25
  },
  "request_id": "…"
}
```

`detail.ttl` is the seconds left on the holder's lock.

### Backend behavior

- The lock is stored under one canonical string per row, built from the key coerced to its column type (see [Lock keys](#lock-keys)). The response's `pk_value` is that string.
- Uses atomic `SET NX EX 30` in Redis — no race window between check and claim.
- Same user re-claiming refreshes TTL silently.
- Per-user cap of 50 concurrent locks per table (429 if exceeded).
- Broadcasts `row_lock_claimed` to the workspace WebSocket channel.
- If Redis is unavailable, returns `redis_available: false` and the edit proceeds without presence tracking.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Lock claimed. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `400` | `INVALID_VALUE`: `pk_value` does not fit the `pk_column` type, or `UNKNOWN_COLUMN`: `pk_column` is not a column. |
| `409` | `ROW_LOCKED`: the row is being edited by another user. `detail.holder` contains their identity. |
| `422` | `SENSITIVE_COLUMN_QUERY`: `pk_column` is a sensitive column. |
| `429` | User has >= 50 concurrent locks, or rate limit exceeded (60/minute). |
| `404` | Connection not found. |

### Lock keys

A row's lock is stored under one string, so the lock routes, the 409 `ROW_LOCKED` on update, and `GET .../locks` all name the same row the same way, however the client wrote the key:

| Key | Lock `pk_value` |
| --- | --- |
| integer, text, uuid | The value as text: `"42"`, `"abc"`, `"1234...-5678"` (uuid lowercase). |
| numeric | Normalized, written without an exponent and without trailing zeros: `"1.50"` and `1.5` give `"1.5"`; `"100"`, `"1E+2"` and `"1.0"` give `"100"`, `"100"` and `"1"`; `"0.00"` gives `"0"`. |
| timestamptz | ISO 8601 in UTC: `"2026-03-04T05:06:07Z"` and `"2026-03-04T06:06:07+01:00"` both give `"2026-03-04T05:06:07+00:00"`. |
| timestamp, date, time | ISO 8601. |
| composite | A JSON array of the parts above as strings, in primary key column order, serialized as Python `json.dumps` does by default: `", "` between parts and non-ASCII escaped as `\uXXXX`. `("1", "x/y")` gives `"[\"1\", \"x/y\"]"` and `(2, "é")` gives `"[\"2\", \"\\u00e9\"]"`. |

Do not rebuild these strings in a client. Send `include_lock_keys` to `rows/query` and read `lock_keys`; a client that derives them itself must match the rules above exactly, and the server's `409` still decides.

Locks claimed before this format (numeric and temporal keys only) expire within 30 seconds and are not seen by the new lookups.

A key is never shortened or trimmed to make the lock key: two rows whose text differs late, or only in leading or trailing whitespace, hold separate locks. Internally a key longer than 200 characters, or with surrounding whitespace, is stored as a hash; `GET .../locks` still reports the row's real `pk_value`. (Earlier versions cut keys at 200 characters and trimmed them, so such rows shared one lock.)

**Renew and release.** Send the key as the claim's `pk_value` returned it, or any spelling that already is that form (always so for integer, text and uuid keys). The lock is then found in Redis directly, without a connection to the customer database, which keeps the 15-second heartbeat cheap. For a composite key, send the claim's `pk_value` in the body of `PUT` and `DELETE .../rows/lock`. Another spelling of a numeric or temporal key, and a composite key sent only as `pk`, is first resolved from the key columns' types in the customer database, as the claim did; if that database is unreachable, both return `503` (a release does not answer `released: false`, because nothing was checked: the lock is untouched and expires on its own within 30 seconds, and you can retry). A renew or release that finds the caller's own lock under the key it was sent does not validate that key against the table. A body with only `pk_value` is never validated: it can reach no lock but the caller's own and reveals nothing about any row, so it skips the sensitive-column and primary-key checks that `pk` gets (a `pk` sent beside it is still checked).

---

## POST /{connection_id}/{table_name}/rows/lock

Claim a row lock by the row's full primary key in the body. Use this, and the `PUT` and `DELETE` below, for composite keys and key values the URL path cannot carry.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `pk` | object | Yes | Names exactly the primary key columns | The row's full primary key, column name to value. |

```json
{"pk": {"a": 1, "b": "x/y"}}
```

`pk` follows the same rules as `PATCH .../rows`: it must name exactly the primary key columns.

### Response

Same as the path routes: `POST` returns the claim (with `pk_value` in the [Lock keys](#lock-keys) form), `PUT` returns `{"renewed": bool}`, `DELETE` returns `{"released": bool}`.

### Backend behavior

- Same permission gate, 50-lock cap, conflict handling and Redis behavior as the path routes.
- A lock claimed here and one claimed on the path route for the same single-column row are the same lock.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Lock claimed, renewed or released. |
| `400` | `INVALID_VALUE` for a key part. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only (`POST`, `PUT`). |
| `409` | Row is being edited by another user (`POST`). |
| `422` | `SENSITIVE_COLUMN_QUERY` (checked first), `PK_MISMATCH`, `NO_PRIMARY_KEY`, or an invalid `pk` shape. |
| `429` | User has >= 50 concurrent locks, or rate limit exceeded (60/minute; `PUT` 120/minute). |
| `404` | Connection not found. |

---

## PUT /{connection_id}/{table_name}/rows/lock

Heartbeat for a lock claimed by full primary key.

### Frontend intent

Use instead of `PUT .../rows/{pk_value}/lock` for rows whose lock was claimed with `POST .../rows/lock`.

### Request

Body: `application/json`. Send `pk`, `pk_value`, or both.

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `pk` | object | One of `pk` / `pk_value` | As on `POST .../rows/lock`: names exactly the primary key columns. | The row by its full key. |
| `pk_value` | string | One of `pk` / `pk_value` | 1-1024 chars. | The `pk_value` the claim returned (see [Lock keys](#lock-keys)). |

```json
{"pk_value": "[\"1\", \"x/y\"]"}
```

Heartbeats should send the claim's `pk_value`: the lock is then found in Redis without a connection to the customer database, which a composite key otherwise needs on every call. `pk` alone still works and is resolved from the key columns' types. With both, `pk_value` is tried first and `pk` is used only if no lock is found under it. Neither field returns `422`.

### Response

Status: `200`

```json
{"renewed": true}
```

`renewed: false` means the lock expired or belongs to someone else.

### Backend behavior

- Looks the lock up under `pk_value` when sent, else under what a single-column `pk` spells; only a miss resolves the canonical key from `pk` the way the claim did (see [Lock keys](#lock-keys)).
- Requires owner/admin/editor role on a writable connection, like the path route.

### Status Codes

| Code | When |
| --- | --- |
| `200` | `{"renewed": bool}`. |
| `400` | `INVALID_VALUE` for a key part. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `422` | `SENSITIVE_COLUMN_QUERY`, `PK_MISMATCH`, `NO_PRIMARY_KEY`, an invalid `pk` shape, or neither `pk` nor `pk_value`. |
| `429` | Rate limit exceeded (120/minute). |
| `503` | The key needed resolving from the customer database and it is unreachable. |
| `404` | Connection not found. |

---

## DELETE /{connection_id}/{table_name}/rows/lock

Release a lock claimed by full primary key.

### Frontend intent

Use instead of `DELETE .../rows/{pk_value}/lock` for rows whose lock was claimed with `POST .../rows/lock`.

### Request

Body: `application/json`. Send `pk`, `pk_value`, or both.

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `pk` | object | One of `pk` / `pk_value` | As on `POST .../rows/lock`: names exactly the primary key columns. | The row by its full key. |
| `pk_value` | string | One of `pk` / `pk_value` | 1-1024 chars. | The `pk_value` the claim returned (see [Lock keys](#lock-keys)). |

```json
{"pk_value": "[\"1\", \"x/y\"]"}
```

Heartbeats should send the claim's `pk_value`: the lock is then found in Redis without a connection to the customer database, which a composite key otherwise needs on every call. `pk` alone still works and is resolved from the key columns' types. With both, `pk_value` is tried first and `pk` is used only if no lock is found under it. Neither field returns `422`.

### Response

Status: `200`

```json
{"released": true}
```

`released: false` means there was no lock held by the caller.

### Backend behavior

- Looks the lock up under `pk_value` when sent, else under what a single-column `pk` spells; only a miss resolves the canonical key from `pk` the way the claim did (see [Lock keys](#lock-keys)).
- Not role-gated, like the path route: it only removes the caller's own lock.

### Status Codes

| Code | When |
| --- | --- |
| `200` | `{"released": bool}`. |
| `400` | `INVALID_VALUE` for a key part. |
| `422` | `SENSITIVE_COLUMN_QUERY`, `PK_MISMATCH`, `NO_PRIMARY_KEY`, an invalid `pk` shape, or neither `pk` nor `pk_value`. |
| `429` | Rate limit exceeded (60/minute). |
| `503` | The key needed resolving from the customer database and it is unreachable. The lock is untouched; retry. |
| `404` | Connection not found. |

---

## DELETE /{connection_id}/{table_name}/rows/{pk_value}/lock

Release editing intent for a row.

### Frontend intent

Call when the user submits or cancels an edit. Stops the heartbeat interval.

### Authentication

Bearer token required.

### Request

No body. Query parameters `schema_name` and `pk_column` as on the claim route.

### Response

Status: `200`

```json
{"released": true}
```

### Backend behavior

- Only deletes the Redis key if it belongs to the requesting user.
- Looks the lock up under `pk_value` as sent first; only a miss resolves the canonical key from the customer database (see [Lock keys](#lock-keys)). If that lookup fails because the database is unreachable, returns `503`; the lock is untouched.
- Broadcasts `row_lock_released` to the workspace WebSocket channel.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Lock released or was already absent. |
| `400` | `INVALID_VALUE`: `pk_value` does not fit the `pk_column` type, or `UNKNOWN_COLUMN`: `pk_column` is not a column. |
| `422` | `SENSITIVE_COLUMN_QUERY`: `pk_column` is a sensitive column. |
| `429` | Rate limit exceeded (60/minute). |
| `503` | The key needed resolving from the customer database and it is unreachable. The lock is untouched; retry. |
| `404` | Connection not found. |

---

## PUT /{connection_id}/{table_name}/rows/{pk_value}/lock

Heartbeat — renew an existing row lock claim.

### Frontend intent

Call every ~15 seconds while the edit dialog is open. If the heartbeat stops, the lock auto-expires after 30 seconds.

### Authentication

Bearer token required.

### Request

No body. Query parameters `schema_name` and `pk_column` as on the claim route.

### Response

Status: `200`

```json
{"renewed": true}
```

`renewed: false` means the lock expired or belongs to someone else.

### Backend behavior

- Verifies the caller owns the lock on the target row in Redis, looking under `pk_value` as sent first and resolving the canonical key from the customer database only on a miss (see [Lock keys](#lock-keys)).
- Renews the lock TTL to 30 seconds.
- Returns `{"renewed": true}` on success, or `{"renewed": false}` if the lock expired or belongs to another user.

### Frontend behavior

- Schedule a recurring heartbeat timer every 15 seconds while editing is active.
- If `renewed: false` is returned, alert the user that editing intent was lost and disable further edits.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Lock renewed or not found. |
| `400` | `INVALID_VALUE`: `pk_value` does not fit the `pk_column` type, or `UNKNOWN_COLUMN`: `pk_column` is not a column. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `422` | `SENSITIVE_COLUMN_QUERY`: `pk_column` is a sensitive column. |
| `429` | Rate limit exceeded (120/minute). |
| `503` | The key needed resolving from the customer database and it is unreachable (see [Lock keys](#lock-keys)). |
| `404` | Connection not found. |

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

- Render locked badges or editing avatars on corresponding rows in the table grid. Match rows by `pk_value` in the [Lock keys](#lock-keys) form.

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
| `400` | Workspace ID is required. |
| `404` | Connection not found. |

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
| `schema_change_apply_mode` | string enum | No | `pending` | Apply mode for registered migrations: `now`, `pending`, `review_required`, `background` or `queued`. See Apply modes in `schema-editor.md`. |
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
  "required_schema_changes": [{"kind": "create_table", "label": "...", "sql": ["..."], "affected_objects": [{"type": "table", "schema_name": "public", "table_name": "users", "name": "users", "operation": "create"}], "can_register": true, "blocking": true, "missing_column_definitions": [], "registration": {"status": "pending", "applied": false}}],
  "optional_schema_changes": []
}
```

### Backend behavior

- Introspects the target table's columns, types, enum values, and array element types.
- If the table is missing: requires `column_definitions` to register a `create_table` migration.
- If columns are missing: requires `column_definitions` to register an `add_missing_columns` migration.
- Initializes a Redis-backed import session and takes one of the plan's concurrent import slots. A slot held by a session that has expired is freed first, so an abandoned import does not block a new one. Over the limit returns `429`.
- The session expires 1 hour after init. Chunks do not extend it.
- There is no resume. After expiry, call init again for a new session; the rows already imported into the table still count against the row cap (see `POST /import/chunk`), and the client must send only the rows it has not yet sent. Add up the `inserted` values of the chunks that were accepted to know how many that is.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Session created or schema changes required. |
| `400` | Workspace ID missing or invalid request. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `409` | Schema migration conflict. |
| `429` | Rate limit exceeded (30/minute). Concurrent import limit exceeded. |
| `404` | Connection not found. |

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
- Enforces the plan's row cap (`max_import_rows_per_job`) with a meter kept per workspace, connection and target table. It counts every row imported into that table over one hour, whichever session sent it, so ending a session or letting it expire does not reset it. The window starts at the first counted chunk and is not extended. A chunk that would pass the cap is refused whole with `402` and counts for nothing; a chunk that fails in the database gives its rows back.
- `chunk_index` is only echoed back. The server does not check order or repeats, and re-sending a chunk inserts its rows again.
- Type-coerces each cell value to the target column's PostgreSQL type.
- Executes `executemany()` inside a single transaction.
- Catches FK violations and surfaces them as structured 409s.

### Status Codes

| Code | When |
| --- | --- |
| `202` | Chunk accepted and inserted. |
| `400` | Invalid session, type coercion failure, or invalid column names. |
| `402` | The plan's row cap for this table in the current hour is exceeded, counting all sessions. Stop sending chunks and prompt upgrade. |
| `403` | Caller lacks owner/admin/editor role, the connection is read-only, or the session belongs to a different connection/workspace. |
| `404` | Session expired or invalid. |
| `409` | FK violation in chunk data, or schema migrations still required (`IMPORT_SCHEMA_NOT_READY`). |
| `413` | Request body exceeds the 5 MiB ingress limit. Returned by middleware as `{"detail": "Payload Too Large. Ingress connection severed."}` (no `code` or `request_id`). Split into smaller chunks and retry. |
| `429` | Rate limit exceeded (60/minute). |
| `500` | Database insertion failure. |

---

## POST /{connection_id}/import/complete

Finalize or cancel an import session.

### Frontend intent

Call when all chunks have been sent, or when the user cancels the import. Frees the concurrent import slot immediately. It does not reset the row meter: rows already imported into the table keep counting for the rest of the hour.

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

The slot is released in this case too, so completing an expired session frees its concurrent import slot.

### Backend behavior

- Uses an atomic Redis Lua script to check ownership and delete the session key in a single round-trip.
- Removes the session from the active imports set, also when the session key has already expired.
- Leaves the row meter alone: it belongs to the table and expires on its own after an hour.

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

Call when the user clicks "Export CSV". The response streams directly to a file download. The export is one window of the table: rows `offset` to `offset + limit`, capped by the plan. Work out the windows before you download, see [Exporting a whole table](#exporting-a-whole-table).

### Authentication

Bearer token required. Share-link guests get `403`.

### Request

No body.

**Query Parameters**

| Parameter | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `public` | Must match identifier regex. |
| `limit` | integer | No | `100000` | `1` to `500000`. The most rows this export returns, capped by the tier limit. `0` and negative values are `422`. |
| `offset` | integer | No | `0` | `>= 0`. Rows to skip first, in primary key order. |

### Response

Status: `200`, `Content-Type: text/csv`

**Response Headers**

| Header | Notes |
| --- | --- |
| `Content-Disposition` | `attachment; filename="table_name.csv"` |
| `X-Export-Row-Limit` | The effective row limit after tier capping. |
| `X-Export-Offset` | Rows skipped before the export started. |
| `X-Export-Truncated-At` | Set when the requested limit exceeds the tier cap, to the cap applied. Empty otherwise. It does not say whether rows remain after the window. |

```csv
id,name,email,created_at
1,Alice,alice@example.com,2026-01-01T00:00:00Z
2,Bob,bob@example.com,2026-01-02T00:00:00Z
```

### Backend behavior

- Effective limit = `min(requested, tier.export_max_rows)`, and it is enforced: the response never holds more rows. The window is `[offset, offset + effective limit)`.
- Rows are in primary key order (physical order for a table with no key; a view or foreign table with no key has no stable order, so its windows are best effort). Skipping `offset` rows costs a scan of those rows, so a late window is slower than an early one.
- Uses a server-side cursor for zero-memory streaming.
- Sensitive columns are masked in the CSV output.
- Writes an audit entry (`table.export` format `csv`) with the row count, `offset`, and whether rows remained after the window (`truncated`).

### Tier limits

| Tier | `export_max_rows` |
| --- | --- |
| Explorer | 10,000 |
| Team | 200,000 |
| Business | 500,000 |
| Enterprise | 500,000 |

### Frontend behavior

- Triggers a browser download of `table_name.csv`. Hidden/disabled for share-link guests.
- To detect cap truncation (`X-Export-Truncated-At`) when downloading through a same-origin streaming route that does not expose upstream response headers to the page, read `limits.export_max_rows` from `GET /api/v1/billing/limits/{workspace_id}` before starting the download (`requested_limit > limits.export_max_rows`), or forward `X-Export-*` headers from the proxy. `HEAD` on export routes returns `405`, and `GET .../pk` does not include the export cap.

### Status Codes

| Code | When |
| --- | --- |
| `200` | CSV streaming. |
| `403` | Caller is a share-link guest (`INSUFFICIENT_ROLE`). Guests cannot export. |
| `422` | `limit` below 1 or above 500,000, or a negative `offset`. |
| `429` | Rate limit exceeded: 10 per minute per user, counted separately on each export route. |
| `503` | Target database unreachable. |
| `400` | Workspace ID is required. |
| `404` | Connection not found. |

---

## Exporting a whole table

A plan caps how many rows one export returns (`export_max_rows`, see the tier table under the CSV export). A larger table is exported in windows, and the frontend works the windows out itself; no extra call is needed:

1. Get `total` from `POST .../rows/query` (any request, `limit: 1` is enough), with the same filters you export under. Exports take no filters, so use none.
2. Read the workspace's export cap (`limits.export_max_rows`) from `GET /api/v1/billing/limits/{workspace_id}` (or use the tier table above). It equals `X-Export-Row-Limit` on every export; `HEAD` is not supported on export routes (`405`) and `GET .../pk` does not return the cap, so same-origin streaming proxies that hide download headers from browser JS should use `GET /api/v1/billing/limits/{workspace_id}` (or forward `X-Export-*` headers).
3. Window `k` is `offset = k * cap`, `limit = cap`, for `k = 0` to `ceil(total / cap) - 1`. The last window is shorter. A window is the final one when `offset + cap >= total`.
4. Send each window as its own request and name the files by their range, for example `orders_0-9999.csv`.

Notes for the UI:

- Windows read in primary key order, so they do not overlap while the table is unchanged. Rows inserted or deleted between two downloads can shift later windows; export from a quiet table, or re-read `total` before the last window.
- Each download counts against the export rate limit: 10 per minute per user, per route. A 50-window export takes at least five minutes, so queue the windows and show progress instead of firing them together.
- `X-Export-Truncated-At` only reports that the plan cap lowered your `limit`. Whether rows remain is known from `total`, not from a header.
- The same cap bounds `GET .../stream`. Its last frame is `{"done": true, "truncated": true}` (now also carrying `"type": "done"`) when rows remain beyond the cap, so a client that loads a whole table through it can tell it got part.

---

## GET /{connection_id}/{table_name}/export/json

Export table data as streaming JSON array.

### Frontend intent

Call when the user clicks "Export JSON". The response streams directly to a file download. The export is one window of the table: rows `offset` to `offset + limit`, capped by the plan. Work out the windows before you download, see [Exporting a whole table](#exporting-a-whole-table).

### Authentication

Bearer token required. Share-link guests get `403`.

### Request

No request body.

**Query Parameters**

| Parameter | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `public` | Must match identifier regex. |
| `limit` | integer | No | `100000` | `1` to `500000`. The most rows this export returns, capped by the tier limit. `0` and negative values are `422`. |
| `offset` | integer | No | `0` | `>= 0`. Rows to skip first, in primary key order. |

### Response

Status: `200`, `Content-Type: application/json`

**Response Headers**

| Header | Notes |
| --- | --- |
| `Content-Disposition` | `attachment; filename="table_name.json"` |
| `X-Export-Row-Limit` | The effective row limit after tier capping. |
| `X-Export-Offset` | Rows skipped before the export started. |
| `X-Export-Truncated-At` | Set when the requested limit exceeds the tier cap, to the cap applied. Empty otherwise. It does not say whether rows remain after the window. |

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

- Effective limit = `min(requested, tier.export_max_rows)`, and it is enforced: the response never holds more rows. The window is `[offset, offset + effective limit)`.
- Rows are in primary key order (physical order for a table with no key; a view or foreign table with no key has no stable order, so its windows are best effort). Skipping `offset` rows costs a scan of those rows, so a late window is slower than an early one.
- Uses a server-side cursor for streaming JSON array output.
- Values follow [Value encoding](#value-encoding): `json`/`jsonb` columns are nested JSON values (previously JSON text strings), `bytea` is base64.
- Sensitive columns are masked in the output.
- Writes an audit entry (`table.export` format `json`) with the row count, `offset`, and whether rows remained after the window (`truncated`).

### Frontend behavior

- Triggers a browser download of `table_name.json`. Hidden/disabled for share-link guests.
- Displays a toast alert if `X-Export-Truncated-At` header is present, or (when downloading via a same-origin streaming route that hides upstream headers) if `requested_limit > limits.export_max_rows` from `GET /api/v1/billing/limits/{workspace_id}`. (`HEAD` returns `405`, and `GET .../pk` does not return the export cap.)

### Status Codes

| Code | When |
| --- | --- |
| `200` | Table data exported as streaming JSON array. |
| `400` | Invalid connection or schema parameters. |
| `401` | Authentication required. |
| `403` | Caller is a share-link guest (`INSUFFICIENT_ROLE`). Guests cannot export. |
| `404` | Connection or table not found. |
| `422` | `limit` below 1 or above 500,000, or a negative `offset`. |
| `429` | Rate limit exceeded: 10 per minute per user, counted separately on each export route. |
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
| `apply_mode` | string enum | No | `now`, `pending`, `review_required`, `background` or `queued`. Default `now`. | Registry apply mode, the same values as the schema editor. `manual` is not a value and returns `422`; to register a change without running it, use `pending`, or `queued` to mark it as set aside for a person to apply. See Apply modes in `schema-editor.md`. |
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
| `200` | Plan registered (and applied when `apply_mode` allows). A request that collides with pending changes is also a `200`: `status` reports the conflict and `conflicts` is filled. |
| `400` | Workspace ID missing or invalid request. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `422` | Field validation failure. |
| `429` | Rate limit exceeded (20/minute). |
| `404` | Connection not found. |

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
| `apply_mode` | string enum | No | `now`, `pending`, `review_required`, `background` or `queued`. Default `now`. | Registry apply mode, the same values as the schema editor. `manual` is not a value and returns `422`; to register a change without running it, use `pending`, or `queued` to mark it as set aside for a person to apply. See Apply modes in `schema-editor.md`. |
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
| `200` | Plan registered (and applied when `apply_mode` allows). A request that collides with pending changes is also a `200`: `status` reports the conflict and `conflicts` is filled. |
| `400` | Workspace ID missing or invalid request. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `422` | Field validation failure. |
| `429` | Rate limit exceeded (20/minute). |
| `404` | Connection not found. |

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
| `apply_mode` | string enum | No | `now`, `pending`, `review_required`, `background` or `queued`. Default `now`. | Registry apply mode, the same values as the schema editor. `manual` is not a value and returns `422`; to register a change without running it, use `pending`, or `queued` to mark it as set aside for a person to apply. See Apply modes in `schema-editor.md`. |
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
| `200` | Plan registered (and applied when `apply_mode` allows). A request that collides with pending changes is also a `200`: `status` reports the conflict and `conflicts` is filled. |
| `400` | Workspace ID missing or invalid request. |
| `403` | Caller lacks owner/admin/editor role, or the connection is read-only. |
| `422` | Field validation failure. |
| `429` | Rate limit exceeded (20/minute). |
| `404` | Connection not found. |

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
  "sensitive_columns": ["ssn", "salary", "date_of_birth"],
  "display_column_cleared": null
}
```

`display_column_cleared` names the table's display column when this request marked it sensitive and so cleared it; otherwise `null`.

### Backend behavior

- Rejects share-link guests with 403, then checks caller role via `get_member_role()`. Rejects viewer/editor with 403.
- Stores the column list in the connection's `capabilities` JSONB under `sensitive_columns.{schema}.{table}`.
- Uses `flag_modified()` to ensure SQLAlchemy detects the JSONB mutation.
- Affects all subsequent reads: `fetch_rows`, `stream_table`, `export/csv`, `export/json`; sensitive columns can no longer be filtered, sorted on, or used to identify rows (422 `SENSITIVE_COLUMN_QUERY`).
- If the table's display column is in `columns`, it is cleared in the same write (a masked dropdown label is useless). Removing a column from the sensitive list later does not restore it; set it again with `PUT /display-columns`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Sensitive columns updated. |
| `400` | Workspace ID missing or invalid column names. |
| `403` | Caller is not an admin or owner, or is a share-link guest. |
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

## PUT /{connection_id}/display-columns

Set or clear the display column of a table: the column a foreign key dropdown shows for its rows instead of the raw key (e.g. `users` shows `email`).

### Frontend intent

Call from table settings. When rendering a foreign key cell or dropdown for a column that references this table, read `display_column` from `GET .../pk` or `GET /schema/{id}/tables/{table}` and search it with `rows/query` `ilike`.

### Authentication

Bearer token required. Requires workspace role `owner` or `admin`, the same gate as sensitive columns. Share-link guests receive `403`.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Identifier regex. Default `public`. | |
| `table_name` | string | Yes | Identifier regex. | |
| `column` | string or null | Yes | Identifier regex. | Column to display. `null` clears the setting. |

```json
{"table_name": "users", "column": "email"}
```

### Response

Status: `200`

```json
{"connection_id": "uuid", "table": "public.users", "display_column": "email"}
```

### Backend behavior

- Stored in the connection's capabilities under `display_columns` as `"schema.table" -> column`.
- Rejects a column that does not exist on the table (422 `UNKNOWN_COLUMN`) and a sensitive column (422 `DISPLAY_COLUMN_SENSITIVE`), since a masked label is useless.
- Marking the display column sensitive later with `PUT /sensitive-columns` clears it (that response's `display_column_cleared` names it).
- A sensitive column is never reported as a display column, whatever is stored: `display_column` on `GET .../pk` and `GET /schema/{id}/tables/{table}` is `null`, and `GET /display-columns` omits the table, if its display column is also sensitive. This holds even when two requests setting each one raced and stored both.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Display column set or cleared. |
| `400` | Workspace ID missing. |
| `403` | Caller is not owner/admin, or is a share-link guest. |
| `404` | Connection not found. |
| `422` | `UNKNOWN_COLUMN`, `DISPLAY_COLUMN_SENSITIVE`, or an invalid identifier. |
| `429` | Rate limit exceeded (20/minute). |
| `503` | Target database unreachable while checking the column. |

---

## GET /{connection_id}/display-columns

List the display column configuration for a connection.

### Frontend intent

Load once per connection to label every foreign key dropdown without a per-table call.

### Authentication

Bearer token required.

### Request

No query parameters or request body. Path parameter `connection_id` specifies the database connection.

### Response

Status: `200`

```json
{
  "connection_id": "uuid",
  "display_columns": {"public.users": "email", "public.orgs": "name"}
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
| Reads | list_tables, fetch_rows, get_pk, list_locks, get_sensitive_columns, get_display_columns | 300/minute |
| Heartbeat | renew lock | 120/minute |
| Writes | insert, update, delete, claim/release lock | 60/minute |
| Import chunks | import/chunk | 60/minute |
| Import control | import/init, import/complete | 30/minute |
| Schema changes | all schema/import schema endpoints | 20/minute |
| Sensitive columns mgmt | set_sensitive_columns | 20/minute |
| Display columns mgmt | set_display_column | 20/minute |
| Exports / Stream | export/csv, export/json, stream | 10/minute |

### Changelog

### 2026-12-31 NON-BREAKING

**Changed**
- Added `IMPORT_SCHEMA_NOT_READY` (with optional `required_schema_changes` and `missing_columns` on `TableErrorDetail`) to the closed `TableErrorCode` enum in OpenAPI.
- Raised `POST /{connection_id}/import/chunk` ingress body limit from 1 MiB to **5 MiB** and declared its raw middleware `413` response in OpenAPI.

### 2026-12-04 NON-BREAKING

**Changed**
- The plain errors of the table routes carry a code from one closed set (`TableErrorCode`), such as `WORKSPACE_REQUIRED`, `ROW_NOT_FOUND`, `QUERY_FAILED`, `IMPORT_SESSION_EXPIRED` or `ROW_LOCK_LIMIT_REACHED`. The `error` text is unchanged. `detail` is now `{code, message}` where it used to be null, and `code` is the specific value where it used to be `HTTP_ERROR`. The import foreign-key `409` keeps `constraint`, `table`, `column` and `db_detail` in `detail` and gains `code: IMPORT_FOREIGN_KEY_VIOLATION`. Connection lookups keep their `ConnectionErrorCode` values.

### 2026-12-01 NON-BREAKING

**Changed**
- `GET .../stream` events carry `type` (`chunk`, `done`, `error`), like every other stream; `done` and `error` keep their old keys. The event JSON is published as `TableStreamEvent` in OpenAPI.

| Date | Type | Breaking | Change |
|---|---|---|---|
| 2026-11-26 | Added | No | Committed table-editor row writes (`POST .../rows`, `PATCH .../rows/{pk}`, `PATCH .../rows`, confirmed deletes/bulk-deletes/bulk-updates affecting ≥ 1 row, and `POST .../import/chunk`) emit `table_rows_changed` on the workspace WebSocket. |
| 2026-11-26 | Documentation | No | Clarified guest export refusal (`403 INSUFFICIENT_ROLE`), same-origin download truncation detection via `GET /api/v1/billing/limits/{workspace_id}` (no `HEAD` / `/pk` cap), and frontend guest print/shortcut blocking (`Ctrl+P`/`Cmd+P`, `window.print()`, `@media print`). |
| 2026-11-20 | Documentation | No | The import schema routes' `apply_mode` lists the real values (`now`, `pending`, `review_required`, `background`, `queued`). `manual` was never accepted. |
| 2026-11-25 | Contract | No | Row writes are gated on `capabilities.access`: `403 ACCESS_UNVERIFIED` while write access is unverified, `403 MISSING_GRANT` / `RLS_VIOLATION` when the database refuses a write the stored state allowed, and `404` for a missing or inactive connection (the gate used to be skipped). |
| 2026-11-25 | Fixed | No | A column that is both sensitive and a table's display column is no longer reported as the display column: `display_column` is `null` and `GET /display-columns` omits the table. Two requests racing could store both settings. |
| 2026-11-22 | Contract | No | Import session mismatches return `403` `IMPORT_SESSION_MISMATCH` instead of a bare message. See [Coded 403s](./teams.md#coded-403s). |
| 2026-11-22 | Contract | No | Role refusals return `code: "INSUFFICIENT_ROLE"` with `required_role` and `current_role` in `detail` instead of a bare message. See [Role refusals](./teams.md#role-refusals). |
| 2026-11-20 | Fixed | No | The import row cap is metered per workspace, connection and table over one hour instead of per session, so a new or expired session no longer resets it. A `402` now means the cap for that table is used up across sessions. |
| 2026-11-20 | Fixed | No | `POST /import/complete` on an expired session, and `POST /import/init`, now free concurrency slots held by expired sessions; before, the slot stayed taken until its 1-hour expiry. |
| 2026-11-19 | Contract | No | Remaining list, row page, lock, delete, bulk update, undo, epoch, primary key, import and column-setting routes declare response schemas; stream and CSV export declare their content types. Wire shapes unchanged. |
| 2026-11-19 | Fixed | No | Empty arrays of multirange columns read as `[]` (they were the string `"{}"`). |
| 2026-11-19 | Added | No | `rows/bulk-delete` accepts `pks` (whole keys) and `rows/bulk-update` accepts `pk_columns`, so tables with a composite primary key can be edited and deleted in bulk. A key that does not name exactly the primary key columns is `422 PK_MISMATCH`. Single-column requests are unchanged. |
