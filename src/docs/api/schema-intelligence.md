# Schema Intelligence Documentation

## Overview

The schema intelligence domain handles everything that observes, reasons about, or exports schema state without mutating it. It provides live-to-live schema diffing, live-to-SQL diffing, live-to-backup diffing, full and single-table schema export, snapshot-driven auto-migration generation, and migration history diffing. No DDL is executed through this domain -- it only reads and compares.

### Base URL

```txt
/api/v1/schema
```

### Authentication

All routes require `Authorization: Bearer <access_token>`. No public or share-link routes exist in this domain.

### Headers

| Header          | Required        | Description        |
| --------------- | --------------- | ------------------ |
| `Authorization` | Yes             | `Bearer <token>`   |
| `Content-Type`  | Yes (mutations) | `application/json` |

### Change Kinds

All diff responses share a common `changes` array. Each change has a `kind` value from this set:

`table_added`, `table_dropped`, `column_added`, `column_dropped`, `column_modified`, `column_type_changed`, `column_renamed`, `index_added`, `index_dropped`, `constraint_added`, `constraint_modified`, `constraint_dropped`, `extension_added`, `extension_dropped`, `enum_added`, `enum_modified`, `enum_dropped`, `sequence_added`, `sequence_dropped`, `foreign_key_added`, `foreign_key_dropped`, `foreign_key_modified`

`POST /{connection_id}/auto-migrate`'s `changes` array (see below) is produced by a separate structural-diff engine and can additionally emit: `vector_dimension_changed`, `column_not_null_added`, `column_not_null_dropped`, `column_default_changed`, `primary_key_changed`, `index_modified`, `enum_value_added`, `enum_value_removed`. `kind` is a closed enum in the OpenAPI schema; a new value is a schema change and ships with a new generated client.

### Error Codes

Errors in this domain use the standard error envelope with a machine-readable `code` from the published schema error set. `detail.code` and `detail.message` repeat the top-level `code` and `error`, and every body carries `request_id`. Branch on `code`; the `message` is for display.

```json
{
  "error": "Connection not found.",
  "code": "CONNECTION_NOT_FOUND",
  "detail": {
    "code": "CONNECTION_NOT_FOUND",
    "message": "Connection not found."
  },
  "request_id": "6c1f..."
}
```

| HTTP | When |
| --- | --- |
| `404` | Connection ID does not exist in the workspace. |
| `403` | Request has no active workspace context. |
| `400` | Snapshot ID is missing, expired (2-hour TTL), or invalid. |
| `400` | Uploaded file is not a valid gzip backup, is empty, or contains no schema DDL. |
| `502` | Database connectivity issue when loading export metadata (`Failed to load export metadata: ...`). |
| `503` | Redis unavailable at auto-migrate diff time. `POST /snapshot` never 503s — it degrades to `200` with `redis_available: false` and an empty `snapshot_id`. |

Each route's own Error Codes section lists the exact `code` values it can return.

---

## POST /{connection_id}/diff

Compare this connection's schema against another live connection using migra. Returns structured changes and the SQL needed to bring the source in line with the target.

**Direction.** This connection is the source. `sql` changes this connection so that it matches `target_connection_id`, so it is the script to register with "Save as migration" on this connection.

### Frontend intent

Call this route from the schema comparison view when the user selects two connections and clicks "Compare". Render the `changes` array as a grouped change list, show `sql` in a code editor for review, and flag rows where `is_destructive` is true with a warning badge. Use `summary` for the header text.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `target_connection_id` | UUID | Yes | Must be a valid connection in the same workspace | The connection to compare against. |
| `source_label` | string | No | -- | Display label for the source connection. Defaults to `"source"`. |
| `target_label` | string | No | -- | Display label for the target connection. Defaults to `"target"`. |
| `schema_name` | string | No | -- | PostgreSQL schema to compare. Defaults to `"public"`. |

```json
{
  "target_connection_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "source_label": "staging",
  "target_label": "production",
  "schema_name": "public"
}
```

### Response

Status: `200`

```json
{
  "source_label": "staging",
  "target_label": "production",
  "changes": [
    {
      "kind": "table_added",
      "object_type": "table",
      "object_name": "users",
      "table_name": null,
      "detail": null,
      "is_destructive": false,
      "sql": "CREATE TABLE public.users (...)"
    }
  ],
  "sql": "CREATE TABLE public.users (...);",
  "has_destructive_changes": false,
  "summary": "3 changes: 1 table added, 2 column added.",
  "diff_source": "live",
  "error": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `source_label` | string | Echo of the source label. |
| `target_label` | string | Echo of the target label. |
| `changes` | array | List of change objects, one closed shape on every diff route (live, history, auto-migrate, backup diff, diff jobs): `kind`, `object_type` (`table`, `column`, `index`, `constraint`, `foreign_key`, `primary_key`, `extension`, `enum`, `sequence`, `schema`, derived from `kind` when a route does not set it), `object_name`, `table_name`, `detail`, `is_destructive`, `sql` (live diff only), and `migration_version`, `migration_order_index`, `migration_label` (history diffs only). Absent values are `null`. |
| `sql` | string | Combined SQL to apply all changes. |
| `has_destructive_changes` | boolean | True if any change drops data (table drop, column drop, type narrowing). |
| `summary` | string | Human-readable one-line summary. |
| `diff_source` | string | Always `"live"` for this endpoint. |
| `error` | string or null | Non-null if migra encountered a partial failure. |

### Backend behavior

- Resolves both connection URLs from the workspace.
- Runs migra to diff the two live database schemas.
- Serialises the diff result into the shared change format.
- No DDL is executed; the response is read-only.

### Frontend behavior

- Render the `changes` array grouped by `object_type`.
- Highlight destructive changes with a warning indicator.
- Display `sql` in a read-only code editor. Offer a "Register as Migration" button that calls `POST /{connection_id}/diff-migration`.
- If `error` is non-null, show a warning banner but still render any partial changes.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Diff completed successfully. |
| `403` | No workspace context. |
| `404` | Source or target connection not found. |
| `429` | More than 5 diffs per minute. All four diff routes (`POST /schema/diff` and these three) share the limit. Freeze the Compare button instead of retrying. |

### Error Response Shape

```json
{
  "error": "Connection not found.",
  "code": "CONNECTION_NOT_FOUND",
  "detail": {
    "code": "CONNECTION_NOT_FOUND",
    "message": "Connection not found."
  },
  "request_id": "6c1f..."
}
```

### Error Codes

Branch on `code`. A failed diff is not an HTTP error: it is a `200` with a non-null `error` in the body.

| Code | HTTP | When |
| --- | --- | --- |
| `CONNECTION_NOT_FOUND` | 404 | The source or the target connection is not in the workspace. |
| `WORKSPACE_CONTEXT_REQUIRED` | 403 | The request has no active workspace. |
| `RATE_LIMITED` | 429 | More than 5 diffs per minute, shared by all four diff routes. |
| `VALIDATION_ERROR` | 422 | The request body, path or query failed validation. `detail` lists the fields. |

---

## POST /{connection_id}/diff-against-sql

Compare the live database schema against a raw SQL DDL string. Returns 202 with a job ID for background processing. The frontend must poll for completion.

**Direction.** The live database is the source (`source_label`, default `live`) and the provided SQL is the target (`target_label`, default `provided schema`). `result.sql` changes the live database so that it matches the provided schema, so it is the script to register with "Save as migration" on this connection.

### Frontend intent

Call this route when the user pastes SQL into the "Compare against SQL" panel and clicks "Diff". Show a loading spinner immediately, then poll `GET /schema/diff/{job_id}/status` every 2-3 seconds until `status` is `COMPLETED` or `FAILED`. On completion, render the diff result the same way as the live diff.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_sql` | string | Yes | Raw CREATE TABLE / DDL SQL | The SQL schema to compare against the live database. |
| `live_label` | string | No | -- | Display label for the live database side. Defaults to `"live"`. |
| `sql_label` | string | No | -- | Display label for the SQL side. Defaults to `"provided schema"`. |
| `schema_name` | string | No | -- | PostgreSQL schema to compare. Defaults to `"public"`. |

```json
{
  "schema_sql": "CREATE TABLE users (id uuid PRIMARY KEY, email text NOT NULL);",
  "live_label": "live",
  "sql_label": "proposed schema",
  "schema_name": "public"
}
```

### Response

Status: `202`

```json
{
  "job_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "status": "PENDING",
  "result": null,
  "error": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `job_id` | string (UUID) | Unique identifier for the background diff job. |
| `status` | string | One of: `PENDING`, `PROCESSING`, `COMPLETED`, `TIMEOUT`, `FAILED`. |
| `result` | object or null | Null on initial response. On `COMPLETED`, the full diff object: `source_label`, `target_label`, `changes` (same change shape as `POST /{connection_id}/diff`), `sql`, `has_destructive_changes`, `summary`, `diff_source`. |
| `error` | string or null | Null unless the job failed. |

### Backend behavior

- Validates connection ownership via SSRF-safe workspace URL resolution.
- Creates a Redis-backed job state entry with a 1-hour TTL.
- Dispatches the diff to a background worker to avoid blocking the web thread.
- The worker spins up an ephemeral database, loads the SQL, runs migra, and writes the result back to Redis.

### Frontend behavior

- On 202, start polling `GET /schema/diff/{job_id}/status` every 2-3 seconds.
- Show a progress indicator while `status` is `PENDING` or `PROCESSING`.
- On `COMPLETED`, read `result` and render using the same diff renderer as the live diff.
- On `FAILED` or `TIMEOUT`, show the `error` message and offer a retry button.
- Do not call `response.json()` expecting a full diff result -- the 202 response only contains job metadata.

### Status Codes

| Code | When |
| --- | --- |
| `202` | Job accepted and queued for background processing. |
| `403` | No workspace context. |
| `404` | Connection not found. |
| `429` | More than 5 diffs per minute (shared by all four diff routes). |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

### Error Response Shape

```json
{
  "error": "Connection not found.",
  "code": "CONNECTION_NOT_FOUND",
  "detail": {
    "code": "CONNECTION_NOT_FOUND",
    "message": "Connection not found."
  },
  "request_id": "6c1f..."
}
```

### Error Codes

Branch on `code` for the initial request. Once the job is accepted, a failed diff is not an HTTP error: read `status` and `error` when polling. `GET /schema/diff/{job_id}/status` answers `404` `DIFF_JOB_NOT_FOUND` for a job that is unknown, expired or not in the workspace.

| Code | HTTP | When |
| --- | --- | --- |
| `CONNECTION_NOT_FOUND` | 404 | The connection is not in the workspace. |
| `CONNECTION_URL_REJECTED` | 400 | The stored connection URL was refused: it does not resolve, or it points at a private or internal address. Fix the connection, not the SQL. |
| `WORKSPACE_CONTEXT_REQUIRED` | 403 | The request has no active workspace. |
| `RATE_LIMITED` | 429 | More than 5 diffs per minute, shared by all four diff routes. |
| `VALIDATION_ERROR` | 422 | The request body, path or query failed validation. `detail` lists the fields. |

---

## POST /{connection_id}/diff-against-calyph

Compare the live database schema against the DDL embedded in a .calyph.gz backup file. Returns 202 with a job ID for background processing.

**Direction.** The live database is the source (`source_label`, default `live`) and the backup's schema is the target (`target_label`, default `backup schema`). `result.sql` changes the live database so that it matches the backup's schema.

### Frontend intent

Call this route when the user uploads a `.calyph.gz` backup file in the "Compare against Backup" panel. Use `multipart/form-data` for the upload. Show a loading spinner and poll for completion the same way as the SQL diff.

### Authentication

Bearer token required.

### Request

Body: `multipart/form-data`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `backup_file` | file | Yes | Must be a gzip (`.gz`) file, non-empty, at most 64 MiB | The backup file to extract DDL from. Only its header and schema block are read; row data is checked against the manifest but never loaded. |
| `live_label` | string | No | -- | Display label for the live database side. Defaults to `"live"`. |
| `calyph_label` | string | No | -- | Display label for the backup side. Defaults to `"backup schema"`. |
| `schema_name` | string | No | -- | PostgreSQL schema to compare. Defaults to `"public"`. |

```
Content-Type: multipart/form-data

backup_file: <binary .calyph.gz file>
live_label: live
calyph_label: backup schema
schema_name: public
```

### Response

Status: `202`

```json
{
  "job_id": "c23e8a91-4b7d-4f12-9e5a-1a2b3c4d5e6f",
  "status": "PENDING",
  "result": null,
  "error": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `job_id` | string (UUID) | Unique identifier for the background diff job. |
| `status` | string | One of: `PENDING`, `PROCESSING`, `COMPLETED`, `TIMEOUT`, `FAILED`. |
| `result` | object or null | Null on initial response. On `COMPLETED`, the full diff object: `source_label`, `target_label`, `changes` (same change shape as `POST /{connection_id}/diff`), `sql`, `has_destructive_changes`, `summary`, `diff_source`. |
| `error` | string or null | Null unless the job failed. |

### Backend behavior

- Validates the uploaded file has a `.gz` extension and is non-empty.
- Reads the `.calyph` backup as a stream in a worker thread: only the header and schema block are kept, the rest is hashed as it passes to verify the manifest checksum, so a large backup never sits in memory.
- Rejects the file with 400 if it contains no schema DDL (only v2 backups include full DDL).
- Validates connection ownership via SSRF-safe workspace URL resolution.
- Creates a Redis-backed job state and dispatches the diff to a background worker.

### Frontend behavior

- Use `FormData` with the file input for the upload.
- On 202, poll `GET /schema/diff/{job_id}/status` every 2-3 seconds.
- Handle `COMPLETED`, `FAILED`, and `TIMEOUT` the same way as the SQL diff.
- On 400, show the detail message (file format or parsing error) and let the user retry with a different file.

### Status Codes

| Code | When |
| --- | --- |
| `202` | Job accepted and queued for background processing. |
| `400` | File is not `.calyph.gz`, is empty, is not a valid backup (bad gzip, failed checksum), or contains no schema DDL. |
| `403` | No workspace context. |
| `413` | The upload is over 64 MiB (the whole multipart body may be up to 64 MiB plus 256 KiB): `{"detail": "Payload Too Large. Ingress connection severed."}`, sent before the handler runs. Also `413` `BACKUP_FILE_TOO_LARGE` when the decompressed backup is over 2 GiB or its schema block over 64 MiB, with the reason in `message`. The first `413` has no `code` (its body is `{"detail": ...}`); the second does. Branch on the status, then on `code` when there is one. |
| `404` | Connection not found. |
| `429` | More than 5 diffs per minute (shared by all four diff routes). |

### Error Response Shape

```json
{
  "error": "File must be a .calyph.gz backup file.",
  "code": "BACKUP_FILE_INVALID",
  "detail": {
    "code": "BACKUP_FILE_INVALID",
    "message": "File must be a .calyph.gz backup file."
  },
  "request_id": "6c1f..."
}
```

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `BACKUP_FILE_EMPTY` | 400 | The uploaded file has no bytes. |
| `BACKUP_FILE_INVALID` | 400 | The file is not a `.gz`, is not a readable backup (bad gzip, failed checksum), or has no schema DDL. The `message` says which. |
| `BACKUP_FILE_TOO_LARGE` | 413 | The decompressed backup is over 2 GiB or its schema block over 64 MiB. |
| `SCHEMA_NAME_INVALID` | 422 | `schema_name` contains a double quote or a NUL byte. |
| `CONNECTION_NOT_FOUND` | 404 | The connection is not in the workspace. |
| `CONNECTION_URL_REJECTED` | 400 | The stored connection URL was refused: it does not resolve, or it points at a private or internal address. Checked after the file, so a bad file is reported first. |
| `WORKSPACE_CONTEXT_REQUIRED` | 403 | The request has no active workspace. |
| `RATE_LIMITED` | 429 | More than 5 diffs per minute, shared by all four diff routes. |
| `VALIDATION_ERROR` | 422 | The request body, path or query failed validation. `detail` lists the fields. |

The file is checked before the connection, so the three file codes win over `CONNECTION_NOT_FOUND`. Once the job is accepted, a failed diff is read from `status` and `error` when polling.

---

## POST /{connection_id}/diff-migration

Register reviewed schema-diff SQL as a migration record. Use this after the user reviews a diff and decides to save it as a formal migration.

### Frontend intent

Call this route when the user clicks "Save as Migration" after reviewing a diff result. On success, show a confirmation toast with the migration version and navigate to the migration detail view. If `has_conflict` is true, show a conflict warning.

### Authentication

Bearer token required. Requires workspace role **editor** or above (an API key needs `write` scope), the same as creating a migration in the migrations domain. Share-link guests and lower roles get `403` `INSUFFICIENT_ROLE`; see [Role refusals](./teams.md#role-refusals).

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `label` | string | Yes | 1-255 characters | Human-readable label for the migration. |
| `up_sql` | string | Yes | 1-250,000 characters | The forward migration SQL. |
| `down_sql` | string or null | No | Max 250,000 characters | The rollback SQL. Null if no rollback is available. |

```json
{
  "label": "Add users table",
  "up_sql": "CREATE TABLE public.users (id uuid PRIMARY KEY, email text NOT NULL);",
  "down_sql": "DROP TABLE IF EXISTS public.users;"
}
```

### Response

Status: `201`

```json
{
  "migration_id": "d4e5f6a7-b8c9-0d1e-2f3a-4b5c6d7e8f90",
  "version": "20240101_120000_abc",
  "label": "Add users table",
  "generated_by": "diff",
  "syntax_valid": true,
  "has_conflict": false,
  "conflict_report": null,
  "parent_id": null,
  "series_id": null,
  "parser_fallback_objects": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `migration_id` | UUID | Unique identifier for the created migration record. |
| `version` | string | Timestamp-based version string (e.g. `20240101_120000_abc`). |
| `label` | string | Echo of the provided label. |
| `generated_by` | string | Always `"diff"` for this endpoint. |
| `syntax_valid` | boolean or null | Whether the SQL passed syntax validation. Null if validation was skipped. |
| `has_conflict` | boolean | True if the migration conflicts with an existing migration. |
| `conflict_report` | object or null | Details about the conflict, if any. |
| `parent_id` | UUID or null | Parent migration ID if this is a dependent migration. |
| `series_id` | UUID or null | Series ID if this belongs to a migration series. |
| `parser_fallback_objects` | array | Objects the SQL touches, each `{type, schema_name, table_name, name, operation}`, with the same vocabulary as the AI migration route. |

### Backend behavior

- Resolves the connection URL from the workspace.
- Delegates to the migrations service to create the record.
- Runs syntax validation and conflict detection.
- Persists the migration in a single transaction.

### Frontend behavior

- On 201, show a success toast with the migration version.
- If `has_conflict` is true, show a warning and link to the conflict report.
- If `parser_fallback_objects` is non-empty, show an informational notice that some SQL objects were parsed with reduced fidelity.
- Navigate to the migration detail view or refresh the migration list.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Migration created successfully. |
| `400` | Validation failure (invalid SQL, label too long, etc.). |
| `403` | Insufficient privileges or no workspace context. |
| `404` | Connection not found. |

### Error Response Shape

```json
{
  "detail": {
    "code": "INSUFFICIENT_PRIVILEGES",
    "message": "Human-readable message."
  }
}
```

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | The caller is below editor, or is a share-link guest. |
| `API_KEY_SCOPE_INSUFFICIENT` | 403 | The API key does not have `write` scope. |
| `INSUFFICIENT_PRIVILEGES` | 403 | The database role cannot create migrations on this connection. |
| `WORKSPACE_CONTEXT_REQUIRED` | 403 | The request has no active workspace. |
| `CONNECTION_NOT_FOUND` | 404 | The connection is not in the workspace. |
| `SCHEMA_REQUEST_INVALID` | 400 | The SQL or the label failed validation. The reason is in `message`. |
| `VALIDATION_ERROR` | 422 | The request body, path or query failed validation. `detail` lists the fields. |

---

## GET /{connection_id}/export

Export the full schema as a SQL file. Returns a streamed `application/sql` response, not JSON.

### Frontend intent

Call this route when the user clicks "Export Schema". Use `response.blob()` to trigger a file download, or `response.text()` to preview the SQL in a code editor. Read metadata from the response headers. Do NOT call `response.json()` -- this endpoint does not return JSON.

### Authentication

Bearer token required.

### Request

Query params:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Must match `^[a-zA-Z0-9_]+$` | PostgreSQL schema to export. Defaults to `"public"`. A value that doesn't match the pattern is rejected before any handler code runs. |

```
GET /api/v1/schema/{connection_id}/export?schema_name=public
```

### Response

Status: `200`

Content-Type: `application/sql`

The response is a raw SQL file stream. Metadata is in the response headers:

| Header | Type | Notes |
| --- | --- | --- |
| `Content-Disposition` | string | `attachment; filename="schema_{db}_{schema}.sql"` |
| `X-Export-Database` | string | Database name. |
| `X-Export-Stats-Tables` | string (integer) | Number of tables in the schema. |
| `X-Export-Stats-Views` | string (integer) | Number of views. |
| `X-Export-Stats-MatViews` | string (integer) | Number of materialized views. |
| `X-Export-Stats-Enums` | string (integer) | Number of enum types. |

```sql
-- Calyphant schema export
-- export-id: a1b2c3d4e5f67890
-- Database: mydb
-- PostgreSQL: PostgreSQL 16.1
-- Schema: public
-- Note: run inside a transaction and ROLLBACK to preview safely.

CREATE TABLE public.users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL
);
```

### Backend behavior

- Connects to the database to fetch metadata (table count, view count, etc.).
- Runs `pg_dump --schema-only` as a subprocess and streams the output.
- Prepends a Calyphant export header with metadata comments.
- Streams chunks of 1MB to avoid memory pressure on large schemas.

### Frontend behavior

- Use `response.blob()` and create an object URL for download.
- Read `X-Export-Stats-*` headers to show export statistics in a toast or summary.
- For preview mode, use `response.text()` and render in a code editor.
- Do NOT parse the response as JSON.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Export streamed successfully. |
| `403` | No workspace context. |
| `404` | Connection not found. |
| `422` | `schema_name` doesn't match `^[a-zA-Z0-9_]+$`. |
| `502` | Failed to load export metadata (database connectivity issue). |

### Error Response Shape

```json
{
  "error": "Failed to load export metadata: connection refused",
  "code": "EXPORT_METADATA_UNAVAILABLE",
  "detail": {
    "code": "EXPORT_METADATA_UNAVAILABLE",
    "message": "Failed to load export metadata: connection refused"
  },
  "request_id": "6c1f..."
}
```

### Error Codes

Branch on `code`. A success is a file, so never call `response.json()` on a `200`; on any error status the body is the JSON envelope.

| Code | HTTP | When |
| --- | --- | --- |
| `CONNECTION_NOT_FOUND` | 404 | The connection is not in the workspace. |
| `EXPORT_METADATA_UNAVAILABLE` | 502 | The database could not be reached to read the export metadata. The `message` carries the cause. Retry. |
| `WORKSPACE_CONTEXT_REQUIRED` | 403 | The request has no active workspace. |
| `VALIDATION_ERROR` | 422 | `schema_name` does not match `^[a-zA-Z0-9_]+$`. |

---

## GET /{connection_id}/tables/{table_name}/export

Export the DDL and a structured manifest for a single table. Returns JSON with both the SQL text and a machine-readable breakdown of columns, indexes, foreign keys, and constraints.

### Frontend intent

Call this route when the user clicks "Export Table" on a specific table. Use the `sql` field for a downloadable SQL file and the structured fields (`columns`, `indexes`, `foreign_keys`, etc.) for programmatic rendering or import workflows.

### Authentication

Bearer token required.

### Request

Path params:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `table_name` | string | Yes | Must match `^[a-zA-Z0-9_]+$` | Table to export. A value that doesn't match the pattern is rejected before any handler code runs. |

Query params:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Must match `^[a-zA-Z0-9_]+$` | PostgreSQL schema. Defaults to `"public"`. |
| `include_indexes` | boolean | No | -- | Include CREATE INDEX statements. Defaults to `true`. |
| `include_constraints` | boolean | No | -- | Include FK, check, and unique constraints. Defaults to `true`. |
| `include_drop` | boolean | No | -- | Prepend DROP TABLE IF EXISTS. Defaults to `false`. |

```
GET /api/v1/schema/{connection_id}/tables/users/export?include_indexes=true&include_constraints=true&include_drop=false
```

### Response

Status: `200`

```json
{
  "table": "users",
  "schema": "public",
  "kind": "table",
  "row_count_estimate": 15000,
  "sql": "-- Calyphant table export\n-- Table: public.users\n...",
  "columns": [
    {
      "name": "id",
      "data_type": "uuid",
      "nullable": false,
      "default": "gen_random_uuid()",
      "generated": null,
      "generation_expression": null,
      "is_primary_key": true,
      "is_array": false,
      "element_type": null,
      "comment": null
    }
  ],
  "primary_key": ["id"],
  "indexes": [
    {
      "name": "ix_users_email",
      "columns": ["email"],
      "unique": true,
      "method": "btree",
      "partial": false,
      "predicate": null
    }
  ],
  "foreign_keys": [
    {
      "name": "fk_users_org",
      "columns": ["org_id"],
      "referred_schema": "public",
      "referred_table": "orgs",
      "referred_columns": ["id"],
      "on_delete": "CASCADE",
      "on_update": "NO ACTION"
    }
  ],
  "check_constraints": [
    {
      "name": "chk_age",
      "sqltext": "(age > 0)"
    }
  ],
  "unique_constraints": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `table` | string | Table name. |
| `schema` | string | PostgreSQL schema name. |
| `kind` | string | `"table"`, `"view"` or `"materialized_view"`. For a view, `sql` is `CREATE OR REPLACE VIEW ... AS <definition>`; for a materialized view it is `CREATE MATERIALIZED VIEW IF NOT EXISTS ... AS <definition> WITH NO DATA` plus its indexes (refresh it to populate). When the definition cannot be read, `sql` says so in a comment and creates nothing. A partitioned table is not a separate kind; read `is_partitioned` and `partition_of` from `GET /schema/{connection_id}/tables` (see [schema-editor.md](./schema-editor.md#get-connection_idtables)). |
| `row_count_estimate` | integer or null | Approximate row count from `pg_class.reltuples`. `null` when PostgreSQL has no estimate (a table never vacuumed or analysed, which PostgreSQL reports as `-1`). Never negative. |
| `sql` | string | Full DDL text including comments, CREATE TABLE, constraints, and indexes. |
| `columns` | array | Structured column manifest. Each entry has `name`, `data_type`, `nullable`, `default`, `generated`, `generation_expression`, `is_primary_key`, `is_array`, `element_type`, and `comment`. `default` is `null` for generated columns; their expression is in `generation_expression`, and the `sql` DDL renders them as `GENERATED ALWAYS AS (expr) STORED`, or `... VIRTUAL` for a virtual column (PostgreSQL 18). `generated` is `"stored"`, `"virtual"` or `null`. |
| `primary_key` | array | List of column names forming the primary key. |
| `indexes` | array | List of indexes. Each has `name`, `columns`, `unique`, `method`, `partial`, and `predicate`. |
| `foreign_keys` | array | List of foreign keys. Each has `name`, `columns`, `referred_schema`, `referred_table`, `referred_columns`, `on_delete`, and `on_update`. |
| `check_constraints` | array | List of check constraints. Each has `name` and `sqltext`. |
| `unique_constraints` | array | List of unique constraints. Each has `name` and `columns`. |

### Backend behavior

- Resolves the connection URL and introspects the single table.
- Builds the DDL string from the introspected structure: CREATE TABLE, constraints and indexes for a table; the view definition for a view or materialized view (never CREATE TABLE).
- Returns both the SQL text and structured manifests in a single JSON response.
- Raises 404 if the table does not exist in the specified schema.

### Frontend behavior

- Use `sql` for export/download as a `.sql` file.
- Use the structured fields (`columns`, `indexes`, etc.) for rendering table detail views or populating import workflows.
- If `row_count_estimate` is null, display "unknown" rather than 0.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Export completed successfully. |
| `403` | No workspace context. |
| `404` | Table or connection not found. |
| `422` | `table_name` or `schema_name` doesn't match `^[a-zA-Z0-9_]+$`. |

### Error Response Shape

```json
{
  "error": "Table 'public.users' not found.",
  "code": "TABLE_NOT_FOUND",
  "detail": {
    "code": "TABLE_NOT_FOUND",
    "message": "Table 'public.users' not found."
  },
  "request_id": "6c1f..."
}
```

### Error Codes

Branch on `code`.

| Code | HTTP | When |
| --- | --- | --- |
| `CONNECTION_NOT_FOUND` | 404 | The connection is not in the workspace. |
| `TABLE_NOT_FOUND` | 404 | The table is not in the requested schema. The `message` names `schema.table`. |
| `WORKSPACE_CONTEXT_REQUIRED` | 403 | The request has no active workspace. |
| `VALIDATION_ERROR` | 422 | `table_name` or `schema_name` does not match `^[a-zA-Z0-9_]+$`. |

---

## POST /{connection_id}/snapshot

Capture a schema snapshot before visual edits. Hold the returned `snapshot_id`, then call `/auto-migrate` after edits to generate a migration automatically.

### Frontend intent

Call this route immediately before the user enters the schema editor. Store `snapshot_id` in component state. If `redis_available` is false, the editor can still function -- but auto-migrate will not be available, so hide or disable the "Auto-generate Migration" button and guide the user to the manual migration workflow.

### Authentication

Bearer token required.

### Request

Query params:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | -- | PostgreSQL schema to snapshot. Defaults to `"public"`. |

```
POST /api/v1/schema/{connection_id}/snapshot?schema_name=public
```

### Response

Status: `200`

```json
{
  "snapshot_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "captured_at": "2024-01-15T10:30:00Z",
  "table_count": 12,
  "redis_available": true
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `snapshot_id` | string | Opaque identifier for the captured snapshot. Empty string when Redis is unavailable. |
| `captured_at` | string | ISO 8601 timestamp of capture. Empty string when Redis is unavailable. |
| `table_count` | integer | Number of tables in the schema at capture time. |
| `redis_available` | boolean | False when Redis is down. Snapshot was not persisted -- auto-migrate will not work. |

### Backend behavior

- Introspects the database schema to count tables.
- Stores the full schema snapshot in Redis with a 2-hour TTL.
- Never returns 503 -- always returns 200 so editors can continue even without Redis.
- When Redis is unavailable, returns `snapshot_id: ""` and `redis_available: false`.

### Frontend behavior

- Store `snapshot_id` in component state for later use with `/auto-migrate`.
- If `redis_available` is false, disable auto-migration UI and show a notice.
- `table_count` can be used to show a summary badge (e.g. "12 tables snapshotted").

### Status Codes

| Code | When |
| --- | --- |
| `200` | Snapshot captured (or gracefully degraded when Redis is down). |
| `403` | No workspace context. |
| `404` | Connection not found. |

### Error Response Shape

```json
{
  "error": "Connection not found.",
  "code": "CONNECTION_NOT_FOUND",
  "detail": {
    "code": "CONNECTION_NOT_FOUND",
    "message": "Connection not found."
  },
  "request_id": "6c1f..."
}
```

### Error Codes

Branch on `code`. Redis unavailability is not an error: it is a `200` with `redis_available: false`.

| Code | HTTP | When |
| --- | --- | --- |
| `CONNECTION_NOT_FOUND` | 404 | The connection is not in the workspace. |
| `WORKSPACE_CONTEXT_REQUIRED` | 403 | The request has no active workspace. |

---

## POST /{connection_id}/auto-migrate

Diff the current schema against a previously captured snapshot and automatically create a migration record for the changes.

### Frontend intent

Call this route after the user finishes visual edits in the schema editor and clicks "Generate Migration". Pass the `snapshot_id` from the earlier `/snapshot` call. If `created` is true, show a success toast with the migration version and offer to view the migration. If `created` is false, show "No changes detected".

### Authentication

Bearer token required. Requires workspace role **editor** or above (an API key needs `write` scope), the same as creating a migration in the migrations domain. Share-link guests and lower roles get `403` `INSUFFICIENT_ROLE`; see [Role refusals](./teams.md#role-refusals).

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `snapshot_id` | string | Yes | Must be a valid, non-expired snapshot ID | The snapshot captured before edits. |
| `label` | string or null | No | -- | Optional label for the migration. Auto-generated from changes if omitted. |
| `schema_name` | string | No | -- | PostgreSQL schema. Defaults to `"public"`. |

```json
{
  "snapshot_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "label": "Add bio column to users",
  "schema_name": "public"
}
```

### Response

Status: `200`

When changes are detected:

```json
{
  "created": true,
  "migration_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "version": "20240115_103500_def",
  "label": "column_added_users",
  "up_sql": "ALTER TABLE public.users ADD COLUMN bio text;",
  "down_sql": "ALTER TABLE public.users DROP COLUMN bio;",
  "changes": [
    {
      "kind": "column_added",
      "object_type": "column",
      "object_name": "bio",
      "table_name": "users",
      "is_destructive": false
    }
  ],
  "message": "Migration 20240115_103500_def created with 1 change(s)."
}
```

When no changes are detected:

```json
{
  "created": false,
  "migration_id": null,
  "version": null,
  "label": null,
  "up_sql": null,
  "down_sql": null,
  "changes": [],
  "message": "No schema changes detected since snapshot."
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `created` | boolean | Whether a migration was created. |
| `migration_id` | string (UUID) or null | Migration ID. Null when no changes. |
| `version` | string or null | Timestamp-based version string. |
| `label` | string or null | Migration label (provided or auto-generated). |
| `up_sql` | string or null | Forward migration SQL. |
| `down_sql` | string or null | Rollback SQL. |
| `changes` | array | List of detected changes. Each has `kind`, `object_type`, `object_name`, `table_name`, and `is_destructive`. |
| `message` | string | Human-readable result message. |

### Backend behavior

- Validates the snapshot ID exists in Redis and has not expired (2-hour TTL).
- Re-introspects the current schema and diffs it against the stored snapshot.
- If changes are found, creates a MigrationRecord with auto-generated up/down SQL.
- If no changes are found, returns `created: false` without creating a record.

### Frontend behavior

- If `created` is true, show a success toast with the `version` and navigate to the migration detail view.
- If `created` is false, show "No changes detected" as an info toast.
- If the endpoint returns 400 (expired snapshot), prompt the user to re-snapshot and re-edit, or use the manual migration workflow.
- If the endpoint returns 503 (Redis down), show a degraded-mode notice.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Diff completed and migration created (or no changes detected). |
| `400` | Invalid or expired snapshot ID. |
| `403` | No workspace context. |
| `422` | Missing required body field (e.g. `snapshot_id` omitted). |
| `503` | Redis unavailable at diff time. |

### Error Response Shape

```json
{
  "error": "snapshot_id is required. If Redis was unavailable when the snapshot was captured (redis_available=False), use the manual migration workflow.",
  "code": "SNAPSHOT_ID_REQUIRED",
  "detail": {
    "code": "SNAPSHOT_ID_REQUIRED",
    "message": "snapshot_id is required. If Redis was unavailable when the snapshot was captured (redis_available=False), use the manual migration workflow."
  },
  "request_id": "6c1f..."
}
```

### Error Codes

Branch on `code`. There is no `404` on this route: a connection that is not in the workspace is reported as `SCHEMA_REQUEST_INVALID`.

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | The caller is below editor, or is a share-link guest. |
| `API_KEY_SCOPE_INSUFFICIENT` | 403 | The API key does not have `write` scope. |
| `WORKSPACE_CONTEXT_REQUIRED` | 403 | The request has no active workspace. |
| `SNAPSHOT_ID_REQUIRED` | 400 | `snapshot_id` is empty. Usual cause: Redis was down when the snapshot was captured (`redis_available: false`). Use the manual migration workflow. |
| `SCHEMA_REQUEST_INVALID` | 400 | The snapshot is unknown or expired (2-hour TTL), belongs to another connection or workspace, or the connection is not in the workspace. The reason is in `message`. Capture a new snapshot. |
| `SNAPSHOT_STORE_UNAVAILABLE` | 503 | Redis is unavailable at diff time. Show the degraded-mode notice. |
| `VALIDATION_ERROR` | 422 | A body field is missing or malformed. |

---

## POST /{connection_id}/history-diff

Diff the schema at two points in this connection's migration history. Supports structural (fast) and semantic (migra-powered) modes.

### Frontend intent

Call this route from the migration history timeline when the user selects two versions and clicks "Compare". Use structural mode (default) for fast results. Use semantic mode when the user needs a thorough comparison that catches index, constraint, and default changes the structural diff may miss. Semantic mode needs no extra input: when `scratch_url` is omitted the server provisions the scratch itself on Calyphant's own internal database (two temp schemas, dropped after the diff).

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `from_version` | string or null | No | -- | Starting migration version string. Use either version or order_index, not both. |
| `to_version` | string or null | No | -- | Ending migration version string. |
| `from_order_index` | integer or null | No | -- | Starting migration order index. Prefer this over version strings -- order indexes are stable. |
| `to_order_index` | integer or null | No | -- | Ending migration order index. |
| `semantic` | boolean | No | -- | Enable migra-powered semantic diff. Defaults to `false`. |
| `scratch_url` | string or null | No | Optional, max 2048 chars | PostgreSQL DSN for a disposable scratch database. Optional: when omitted, the server provisions the scratch itself on Calyphant's own internal database (`settings.DATABASE_URL`) in two temp schemas that are dropped after the diff. The target connection's URL is never used as scratch. Supply a URL only to override the server-provisioned scratch with your own disposable database. |

```json
{
  "from_order_index": 1,
  "to_order_index": 5,
  "semantic": false
}
```

### Response

Status: `200`

```json
{
  "from_version": "20240101_000000_abc",
  "to_version": "20240115_103500_def",
  "migration_count": 3,
  "changes": [
    {
      "kind": "column_added",
      "object_type": "column",
      "object_name": "bio",
      "table_name": "users",
      "is_destructive": false,
      "sql": "ALTER TABLE public.users ADD COLUMN bio text;"
    }
  ],
  "up_sql": "-- Migration 1: ...\nALTER TABLE ...",
  "down_sql": "-- Rollback 3: ...\nALTER TABLE ...",
  "has_destructive_changes": true,
  "summary": "5 changes from 20240101 -> 20240115: 2 column added, 1 index added, 1 column type changed, 1 table added. Contains destructive changes."
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `from_version` | string or null | Resolved starting version in structural mode; echoes the request value (stays `null` with `order_index` input) in semantic mode. |
| `to_version` | string or null | Resolved ending version in structural mode; echoes the request value in semantic mode. |
| `migration_count` | integer | Number of migrations between the two points in structural mode; number of diff changes in semantic mode. |
| `changes` | array | List of structured changes. Same shape as other diff endpoints. |
| `up_sql` | string | Combined forward SQL for all migrations in the range. |
| `down_sql` | string or null | Combined rollback SQL. Null for semantic diffs. |
| `has_destructive_changes` | boolean | True if any change in the range is destructive. |
| `summary` | string | Human-readable summary with change counts and version range. |

### Backend behavior

- Validates the connection exists in the workspace.
- In structural mode: queries migration records in the version range, parses SQL to extract changes, and combines them.
- In semantic mode: replays migrations into a scratch database, then runs migra to produce a precise diff. The scratch is server-provisioned when `scratch_url` is omitted: two uniquely-named temp schemas (`_calyphant_diff_a_*`, `_calyphant_diff_b_*`) on Calyphant's own internal database, dropped when the diff finishes, succeeds or fails. A caller-supplied `scratch_url` overrides the provisioned scratch. The whole semantic diff is bounded by a 60-second timeout; a timeout or provisioning failure is reported in the 200 response as `summary: "Diff failed: ..."` with empty `changes`.
- The route shares the diff rate limit of `5/minute` with the other diff routes and answers `429` past it.

### Frontend behavior

- Render `changes` grouped by table or object type.
- Show `summary` as a header.
- If `has_destructive_changes` is true, show a warning banner.
- Display `up_sql` and `down_sql` in code editors for review.
- Offer a toggle between structural and semantic mode. Semantic mode needs no scratch database from the user: send `semantic: true` with no `scratch_url` and the server provisions the scratch itself. Only send `scratch_url` to override the server-provisioned scratch with your own disposable database.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Diff completed successfully. A semantic-diff failure (timeout, scratch provisioning) is also `200` with `summary: "Diff failed: ..."` and empty `changes`. |
| `400` | Invalid version range, or the scratch guard refused a stored migration statement (`SCRATCH_SQL_REFUSED` — see below). |
| `403` | No workspace context. |
| `404` | Connection not found. |
| `429` | Diff rate limit (`5/minute`) exceeded. |

### Error Response Shape

`SCRATCH_URL_REQUIRED` is no longer raised: `semantic=true` without `scratch_url` now provisions the scratch server-side instead of refusing. The code stays in the published schema error set for backward compatibility with generated clients, but this route never returns it. A representative coded refusal on this route is `CONNECTION_NOT_FOUND`:

```json
{
  "error": "Connection not found.",
  "code": "CONNECTION_NOT_FOUND",
  "detail": {
    "code": "CONNECTION_NOT_FOUND",
    "message": "Connection not found."
  },
  "request_id": "6c1f..."
}
```

### Error Codes

Branch on `code`.

| Code | HTTP | When |
| --- | --- | --- |
| `CONNECTION_NOT_FOUND` | 404 | The connection is not in the workspace. |
| `SCRATCH_URL_REQUIRED` | 400 | No longer raised: `semantic=true` without `scratch_url` now provisions the scratch server-side. Retained in the published schema error set for backward compatibility. |
| `SCRATCH_SQL_REFUSED` | 400 | Semantic mode only, server-provisioned scratch: a stored migration contains a statement the scratch guard refuses. See "Scratch replay guard" below. The reason is in `message`. |
| `SCHEMA_REQUEST_INVALID` | 400 | Structural mode only: a `from_*` or `to_*` version or order index does not exist. The reason is in `message`. |
| `WORKSPACE_CONTEXT_REQUIRED` | 403 | The request has no active workspace. |
| `VALIDATION_ERROR` | 422 | The request body, path or query failed validation. `detail` lists the fields. |

---

### Scratch replay guard

When the scratch is server-provisioned (no `scratch_url` supplied), every
stored migration statement is validated before it replays into the temp
schemas (`validate_scratch_replay_sql`, `domains/schema/diff.py`), and
every unqualified object it names is verified to exist in the temp schema
first. A statement the guard refuses answers `400 SCRATCH_SQL_REFUSED`
instead of running. Refused:

- Any statement that cannot be contained in a schema: `DROP`/`CREATE
  DATABASE`, roles, extensions, `CREATE`/`ALTER SCHEMA`, `SET` /
  `RESET`, transaction control, `COPY`, `VACUUM`, `CLUSTER`, `DO` blocks.
- Any schema-qualified reference outside the temp schema — including a
  fully-qualified destructive statement such as `DROP SCHEMA public
  CASCADE` (the `public` in a stored migration is rewritten to the temp
  schema first, so what is refused is any *other* schema).
- Any unqualified object that does not already exist in the temp schema:
  without this, an unqualified `DROP TABLE users` would fall through the
  `"temp, public"` search_path onto the server's own database.
- A `CREATE FUNCTION` body containing a literal destructive statement
  (`DROP TABLE`, `TRUNCATE`, `DROP SCHEMA`, …) or a session change.

What the guard is not: it is hardening, not a sandbox. Dynamically built
SQL (`EXECUTE 'DROP SCHEMA ' || name`), string-literal object references
inside expressions (`nextval('seq')`), and trigger/function bodies invoked
during replay cannot be proven safe statically. A dedicated scratch
database, or a replay role restricted to the temp schemas, is still the
proper long-term fix. The DB role is not restricted here (that needs a
provisioned role, i.e. the same long-term work); the search_path stays
`"temp, public"` so extension types and functions still resolve, and the
live existence check on unqualified targets is what closes the leak that
search_path opens. A caller-supplied `scratch_url` is the caller's own
disposable database, so the guard does not apply there.

## Changelog

### 2026-12-13

**Added**
- `POST /{connection_id}/history-diff`: scratch replay guard
  (`SCRATCH_SQL_REFUSED`, 400). When the scratch is server-provisioned,
  stored migration statements are validated before replay and unqualified
  targets are verified to exist in the temp schema; a refused statement
  never runs. See "Scratch replay guard" above.

**Changed**
- `POST /{connection_id}/history-diff`: `scratch_url` is now optional. When `semantic=true` and no `scratch_url` is supplied, the server provisions the scratch itself on Calyphant's own internal database (`settings.DATABASE_URL`) in two temp schemas (`_calyphant_diff_a_*`, `_calyphant_diff_b_*`), dropped when the diff finishes; the target connection's URL is never used as scratch. A caller-supplied `scratch_url` still works as an override. `SCRATCH_URL_REQUIRED` is no longer raised (retained in the published schema error set for backward compatibility). The route now also shares the diff rate limit of `5/minute` with the other diff routes. `openapi.json` carries the new contract (`HistoryDiffRequest.scratch_url` description, regenerated 2026-12-13).

**Frontend Migration**
- The console timeline can now send `{from_version, to_version, semantic: true}` with no `scratch_url` — semantic diff from the timeline no longer 400s. Drop any client-side requirement for a scratch URL; only send `scratch_url` to override the server-provisioned scratch with your own disposable database. Handle a semantic-diff failure as a `200` with `summary: "Diff failed: ..."` and empty `changes`.

### 2026-12-07

**Fixed**
- Seven routes still told the frontend to branch on the HTTP status and said there were no stable codes. Their Error Codes sections now list every code the route can return, taken from the published schema. `diff-against-calyph` and `diff-migration` had incomplete tables and are completed too.
- `diff-against-calyph`: OpenAPI now declares `SCHEMA_NAME_INVALID` on its `422`, next to request validation (`VALIDATION_ERROR`). It was in the code and the docs only.
- `diff-against-calyph`: the `413` row said it never has a `code`. Only the ingress limit has none; a backup that decompresses over the limits is `BACKUP_FILE_TOO_LARGE`.

### 2026-12-04

**Fixed**
- Error examples and the Error Codes intro described a plain-string `detail`. Every refusal in this domain carries a `code` from the published schema error set; the examples now show the real body.

### 2026-11-30

**Fixed**
- `POST /{connection_id}/diff-against-sql` and `/diff-against-calyph`: `result.sql` changed the provided schema to match the live database, the reverse of what the labels (`source_label: live`) and the docs said. It now changes the live database to match the provided schema, so it can be saved as a migration on the connection. The live database password no longer appears on migra's command line.
- `GET /{connection_id}/tables/{table_name}/export` of a view or materialized view returned `CREATE TABLE` DDL, which replayed as an empty table. It now returns the view's definition. `kind` is `table`, `view` or `materialized_view`, as the schema always declared.
- `POST /{connection_id}/diff-against-calyph` accepted only bodies up to 1 MiB, so most backups with rows got `413`. It now takes up to 64 MiB and reads only the schema block, as a stream.

### 2026-11-29

**Fixed**
- `POST /{connection_id}/diff-against-sql` and `/diff-against-calyph` jobs could not be read: the worker rewrote the job state without its workspace, so `GET /schema/diff/{job_id}/status` returned `404` from the moment the job started. They are readable again.
- A diff job ends as `TIMEOUT` when it passes the plan's `query_timeout_seconds`; migra is bounded on both databases and in total.

- Live diffs failed in any environment with setuptools 82 or later: migra's `schemainspect` imports `pkg_resources`, which setuptools 82 removed. setuptools is now pinned to 81.
- A failed diff returns a fixed `error` message instead of migra's or the database's own text, which named hosts, roles and databases. The cause is logged on the server with passwords removed.
- Database passwords no longer appear on migra's command line, where any process on the worker could read them.

**Changed**
- The diff routes (`POST /{connection_id}/diff`, `/diff-against-sql`, `/diff-against-calyph`) share the `5/minute` limit of `POST /schema/diff` and answer `429` past it. They had only the 100/minute default.
- `POST /schema/diff` jobs return the same diff result object as these jobs.
- The export's `kind` is `table`, `view` or `materialized_view`; there is no `partitioned_table`.

### 2026-11-22

**Fixed**
- `403` without workspace context carries `WORKSPACE_CONTEXT_REQUIRED`. See [Coded 403s](./teams.md#coded-403s).
- `POST /{connection_id}/diff-migration` and `POST /{connection_id}/auto-migrate` now require editor role or above. Before, any workspace member, viewers and share-link guests included, could create migration records through them. Refusals are `403` `INSUFFICIENT_ROLE`.

### 2026-11-19

**Changed**
- `POST /{connection_id}/diff` (`DiffResponse`, with `changes[].kind` as an enum), `GET /{connection_id}/tables/{table_name}/export` (`TableExportResponse`) and `GET /{connection_id}/export` (declared as an `application/sql` download) now have response schemas in OpenAPI. The wire shapes are unchanged.

### 2026-10-06 — BREAKING

**Fixed**
- `POST /{connection_id}/diff-against-sql`, `POST /{connection_id}/diff-against-calyph`: jobs were unpollable — Redis state omitted `workspace_id`, so `GET /schema/diff/{job_id}/status` returned 404 for every job from these routes. Fixed in `domains/schema/router/intelligence.py` (workspace-tagged state, stripped from the response like the editor-router path).
- `DiffJobResponse.result` was typed `Optional[List[Any]]` while the worker writes a diff object on completion — completed polls would 500 on validation. Widened to `Optional[Any]` in `shared/types.py`; both doc `result` rows now describe the object shape (`source_label`, `target_label`, `changes`, `sql`, `has_destructive_changes`, `summary`, `diff_source`).
- Top-level Error Codes table invented a `code`/`field`/`meta` envelope the backend never emits (plain-string `detail` only) and claimed snapshot 503s on Redis outage — it degrades to `200` with `redis_available: false`. Table rewritten status-first.
- `POST /{connection_id}/auto-migrate`: documented HTTP `404` the handler cannot produce (no connection lookup on that path). Replaced with the real `422` for a missing body field.
- `POST /{connection_id}/history-diff`: `migration_count` and `from_version`/`to_version` are resolved values only in structural mode; semantic mode returns the diff-change count and echoes request input. Field notes qualified per branch.
- `POST /{connection_id}/diff-migration`: the `diff_source` request field was never read and has been removed. `generated_by` in the response is always `"diff"`.
- `POST /{connection_id}/diff-against-calyph`: file check is any `.gz` upload, not strictly `.calyph.gz`. Note relaxed to match.

**Frontend Migration**
- Resume polling intelligence-router async diffs to `COMPLETED` — no more spurious 404s; read `result` as an object, not an array.
- Branch errors on HTTP status + `detail` string; drop any `error.code`/`error.field` handling in this domain.
- Do not expect `404` from auto-migrate; handle `422` for missing fields.
- In semantic history-diff mode, treat `migration_count` as a change count and `from_version`/`to_version` as echoes.
