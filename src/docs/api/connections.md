# Connections Documentation

## Overview

The connections domain manages the full lifecycle of persisted PostgreSQL database connections within a workspace. It handles URL validation, SSRF protection, live connectivity testing, cloud provider detection, privilege introspection, encrypted credential storage, keep-alive pings, baseline initialization, and connection metadata refresh.

### Base URL

```txt
/api/v1/connections
```

### Authentication

All routes require `Authorization: Bearer <access_token>`. Share-link guest tokens are rejected on all non-GET routes with HTTP 403.

### Headers

| Header          | Required        | Description        |
| --------------- | --------------- | ------------------ |
| `Authorization` | Yes             | `Bearer <token>`   |
| `Content-Type`  | Yes (mutations) | `application/json` |

### Authorization Matrix

| Route | Minimum Role | Share-Link |
| --- | --- | --- |
| `POST /test` | Any authenticated user | Blocked |
| `POST /` | Any workspace member | Blocked |
| `GET /` | Any workspace member | Allowed |
| `GET /{id}` | Any workspace member | Allowed |
| `PATCH /{id}` | Editor | Blocked |
| `DELETE /{id}` | Owner / Admin | Blocked |
| `POST /{id}/ping` | Any workspace member | Blocked |
| `POST /{id}/heartbeat` | Any workspace member | Allowed |
| `POST /{id}/refresh` | Any workspace member | Blocked |
| `POST /{id}/baseline/retry` | Owner / Admin | Blocked |
| `POST /{id}/baseline/reonboard` | Owner / Admin | Blocked |

### Connection Lifecycle

Connections follow a two-state lifecycle controlled by the `lifecycle_state` field:

| State | Meaning |
| --- | --- |
| `baseline_required` | Connection exists but baseline schema introspection has not succeeded yet. Migration operations are blocked. |
| `ready` | Baseline initialization completed. Connection is available for migrations, schema editing, and all operations. |

The transition from `ready` back to `baseline_required` is forbidden without an explicit operator re-onboard override.

### Connection Status

| Status | Meaning |
| --- | --- |
| `active` | Last connectivity check succeeded. |
| `sleeping` | Cloud provider database is in a suspended state. |
| `unreachable` | Last connectivity check failed. |
| `degraded` | Connection is reachable but baseline initialization failed or privileges are insufficient. |

### Cloud Providers

Detected automatically from the connection hostname:

`neon`, `supabase`, `railway`, `render`, `aws_rds`, `google_cloud_sql`, `azure`, `aiven`, `local`, `unknown`

---

## POST /test

Test a PostgreSQL connection URL without persisting anything. Returns connectivity result, version info, detected cloud provider, installed extensions, and privilege report.

### Frontend intent

Call this route when the user enters a connection URL in the "Add Connection" form and clicks "Test". On success, show the detected provider badge, database version, and privilege warnings. On failure, show the error message. Do not persist anything — the user must explicitly click "Save" to create the connection.

### Authentication

Bearer token required. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `url` | string | Yes | Valid PostgreSQL DSN (RFC-3986 via Pydantic `PostgresDsn`) | Validated for scheme, host, and port. SSRF-protected: private/internal IPs are blocked in production. |

```json
{
  "url": "postgresql://user:password@ep-cool-name.us-east-2.aws.neon.tech/mydb?sslmode=require"
}
```

### Response

Status: `200`

```json
{
  "success": true,
  "host": "ep-cool-name.us-east-2.aws.neon.tech",
  "port": 5432,
  "database": "mydb",
  "pg_version": "PostgreSQL 16.1",
  "pg_version_num": 160001,
  "cloud_provider": "neon",
  "capabilities": {
    "has_pgvector": false,
    "has_postgis": false,
    "has_pg_trgm": true,
    "has_uuid_ossp": true,
    "has_pg_stat_statements": true,
    "extensions": [
      {"name": "plpgsql", "default_version": "1.0", "installed_version": "1.0"}
    ],
    "privileges": {
      "is_read_only": false,
      "can_create_schema": true,
      "can_manage_extensions": true,
      "can_read_stats": true,
      "current_role": "neondb_owner",
      "missing_roles": [],
      "privilege_warnings": []
    }
  },
  "was_sleeping": false,
  "error": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `success` | boolean | Whether the connection test succeeded. |
| `host` | string or null | Resolved hostname. |
| `port` | integer or null | Port number, defaults to 5432. |
| `database` | string or null | Database name. |
| `pg_version` | string or null | Human-readable PostgreSQL version string. |
| `pg_version_num` | integer or null | Numeric version for comparison (e.g. 160001). |
| `cloud_provider` | string or null | Detected provider from hostname patterns. |
| `capabilities` | object or null | Installed extensions, feature flags, and privilege report. |
| `was_sleeping` | boolean | True if the provider is known to suspend idle databases and the connection exhibited sleep-like behavior. |
| `error` | string or null | Human-readable error message on failure. |

#### capabilities.privileges fields

| Field | Type | Notes |
| --- | --- | --- |
| `is_read_only` | boolean | `true` if the role cannot `CREATE` in the `public` schema. Gates the schema editor, migration apply, and data import UI. |
| `can_create_schema` | boolean | `true` if the role has `CREATE` on the current database. |
| `can_manage_extensions` | boolean | `true` if the role can install extensions. Determined by an actual `CREATE EXTENSION` attempt (rolled back), not role membership — see backend behavior above. Superuser roles always report `true` without running the probe. |
| `can_read_stats` | boolean | `true` if the role is a member of `pg_monitor`. Gates access to `pg_stat_statements`/`pg_locks`-backed monitoring views. |
| `current_role` | string | The role name used for this connection (`current_user`). |
| `missing_roles` | array of strings | Human-readable list of missing capabilities for UI display. **Not a stable enum** — do not switch on these strings; use the boolean fields above instead. |
| `privilege_warnings` | array of strings | Human-readable warning messages for UI display. **Not a stable enum** — do not switch on these strings. |

If privilege introspection itself fails (e.g. the connection drops mid-check), `capabilities.privileges` is a conservative default: `is_read_only: true`, all other booleans `false`, `current_role: "unknown"`, with one warning noting privileges could not be determined. `capabilities` may also omit the `privileges` key entirely if introspection raised before producing a report — treat an absent key the same as the conservative default.

### Backend behavior

- Parses the URL and resolves DNS asynchronously.
- Blocks private/loopback/link-local IPs in production (SSRF protection).
- Passes the resolved IP directly to asyncpg to defeat DNS rebinding (TOCTOU protection).
- Applies Neon DSN patching for asyncpg SNI compatibility.
- Strips libpq-only query parameters (`channel_binding`, `gssencmode`, `target_session_attrs`, `sslsni`).
- Translates `sslmode` to Python `ssl.SSLContext`.
- Retries transient failures (OSError, PostgresConnectionError) up to 3 times with exponential backoff.
- Extends timeout to 20s for providers known to suspend idle databases (Neon, Supabase, Railway, Render).
- Runs privilege introspection and includes the result in `capabilities.privileges`. Introspection failures are swallowed — the test still succeeds.
  - Most checks are read-only, O(1) queries (`current_user`, `usesuper`, `has_database_privilege`, `has_schema_privilege`, `pg_monitor` membership).
  - `can_manage_extensions` is determined by an actual transactional probe — `CREATE EXTENSION IF NOT EXISTS pg_trgm` inside `BEGIN`/`ROLLBACK` — rather than a role-membership check. Static signals (`pg_extension_owner` membership, the `superuser` column in `pg_available_extension_versions`) do not reliably predict this on managed providers: Aiven and Neon both permit non-superuser roles to install extensions their own catalogs mark as superuser-only. The probe always rolls back, so it never persists an extension the role didn't already have installed.

### Frontend behavior

- Show `cloud_provider` as a visual badge next to the connection name.
- Show `capabilities.privileges.privilege_warnings` as amber warnings if the role is restricted.
- Show `was_sleeping` as an informational note ("Database was waking up — first connection may be slow").
- On `success: false`, show `error` in the form and do not enable the "Save" button.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Test completed (check `success` field for result). |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest attempted to test. |
| `422` | URL failed Pydantic validation (not a valid PostgreSQL DSN). |

### Error Response Shape

```json
{
  "detail": "Share guests cannot test connections."
}
```

---

## POST /

Create a new persisted connection in the workspace. Tests the URL first, then persists it with encrypted credentials and triggers automatic baseline initialization.

### Frontend intent

Call this route when the user clicks "Save" after a successful test. On 201, navigate to the connection detail page and poll `baseline_state` to show baseline initialization progress. On 409, show the conflict message. On 422, show the test failure reason. On 403, show the tier upgrade prompt for keep-alive or the share-link rejection.

### Authentication

Bearer token required. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `url` | string | Yes | Valid PostgreSQL DSN | Same validation as `/test`. |
| `name` | string | Yes | 1-120 characters | Display name. Must be unique within the workspace. |
| `keep_alive_enabled` | boolean | No | Defaults to `false` | Enables background Celery keep-alive pings. Premium-only: free tier users are rejected with 403. |
| `keep_alive_interval_seconds` | integer | No | 60-3600, defaults to 300 | Interval between background pings. |

```json
{
  "url": "postgresql://user:password@host/db",
  "name": "Production DB",
  "keep_alive_enabled": false,
  "keep_alive_interval_seconds": 300
}
```

### Response

Status: `201`

Returns a full `ConnectionResponse` with `baseline_state` reflecting the automatic baseline attempt.

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "workspace_id": "9b2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "name": "Production DB",
  "slug": "production-db",
  "host": "host",
  "port": 5432,
  "database": "db",
  "pg_version": "PostgreSQL 16.1",
  "cloud_provider": "unknown",
  "status": "active",
  "lifecycle_state": "baseline_required",
  "last_connected_at": "2026-06-27T12:00:00+00:00",
  "keep_alive_enabled": false,
  "keep_alive_interval_seconds": 300,
  "capabilities": {},
  "baseline_state": {
    "lifecycle_state": "baseline_required",
    "is_ready": false,
    "retry_available": true,
    "last_attempt_status": "valid_snapshot",
    "last_error_code": null,
    "last_error": null,
    "migration_id": "abc123",
    "migration_version": "v1"
  },
  "created_at": "2026-06-27T12:00:00+00:00"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Durable connection id. |
| `workspace_id` | UUID | Owning workspace. |
| `name` | string | Display name. |
| `slug` | string | URL-safe slug derived from name. |
| `host` | string or null | Resolved hostname. |
| `port` | integer or null | Port number. |
| `database` | string or null | Database name. |
| `pg_version` | string or null | PostgreSQL version. |
| `cloud_provider` | string | Detected cloud provider. |
| `status` | string | `active`, `sleeping`, `unreachable`, or `degraded`. |
| `lifecycle_state` | string | `baseline_required` or `ready`. |
| `last_connected_at` | string or null | ISO timestamp of last successful connection. |
| `keep_alive_enabled` | boolean | Whether background pings are enabled. |
| `keep_alive_interval_seconds` | integer | Ping interval. |
| `capabilities` | object | Extensions, privileges, baseline introspection data. |
| `baseline_state` | object | Structured baseline lifecycle summary. |
| `created_at` | string | ISO timestamp. |

### Backend behavior

- Rejects share-link users before any mutation.
- Rejects `keep_alive_enabled` for free tier (`explorer`) users.
- Runs `test_connection()` first. If the test fails, returns 422 without persisting.
- Encrypts the URL with Fernet before persisting. The plaintext URL is never stored.
- Enforces workspace-level uniqueness on name, slug, and physical endpoint tuple (host, port, database).
- Triggers automatic baseline initialization after creation.
- Dispatches workspace notifications for baseline success or failure.

### Frontend behavior

- On 201, navigate to the connection detail page.
- Poll `baseline_state.is_ready` to show initialization progress.
- If `baseline_state.last_error` is present, show a retry button.
- On 403 with keep-alive tier message, show the upgrade prompt.
- On 409, show "A connection with the same name or endpoint already exists."

### Status Codes

| Code | When |
| --- | --- |
| `201` | Connection created and baseline attempted. |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest, or free tier user attempting keep-alive. |
| `409` | Duplicate name, slug, or endpoint in the workspace. |
| `422` | Connection test failed, or URL validation failed. Detail includes the test error reason (e.g. `"Connection test failed: Authentication failed."`). |

### Error Response Shape

```json
{
  "detail": "A connection with the same name or database endpoint already exists in this workspace."
}
```

Or for test failures:

```json
{
  "detail": "Connection test failed: Authentication failed. Check your username and password."
}
```

---

## GET /

List all active connections in the workspace with pagination.

### Frontend intent

Call this route to render the connections list page. Results are ordered newest first by `created_at`.

### Authentication

Bearer token required. Share-link guests are allowed (read-only).

### Request

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `limit` | integer | No | 1-100, defaults to 50 | Maximum connections per page. |
| `offset` | integer | No | ≥0, defaults to 0 | Number of connections to skip. |

### Response

Status: `200`

```json
{
  "items": [
    { "id": "...", "name": "Production DB", "status": "active", "...": "..." }
  ],
  "total": 3,
  "limit": 50,
  "offset": 0
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `items` | array | List of `ConnectionResponse` objects. |
| `total` | integer | Total active connections in the workspace. |
| `limit` | integer | Applied limit. |
| `offset` | integer | Applied offset. |

### Backend behavior

- Filters on `workspace_id` and `is_active == True`.
- Orders by `created_at` descending for deterministic pagination.
- Counts total before applying offset/limit.

### Frontend behavior

- Use `total`, `limit`, and `offset` for pagination controls.
- Refresh the list after creating, updating, or deleting a connection.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Connections returned. |
| `401` | Missing, expired, or invalid token. |
| `403` | No workspace context (user has no active workspace). |
| `422` | `limit` or `offset` out of range. |

---

## GET /{connection_id}

Get a single connection by ID.

### Frontend intent

Call this route to render the connection detail page.

### Authentication

Bearer token required. Share-link guests are allowed (read-only).

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection to retrieve. |

### Response

Status: `200`

Returns a full `ConnectionResponse` (same shape as the create response).

### Backend behavior

- Scoped by `workspace_id` and `is_active == True`. Returns 404 for connections outside the workspace or soft-deleted connections.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Connection returned. |
| `401` | Missing, expired, or invalid token. |
| `404` | Connection not found or not in the caller's workspace. |

---

## PATCH /{connection_id}

Update connection display name or keep-alive settings. Requires editor role or above.

### Frontend intent

Call this route from the connection settings panel when the user renames a connection or toggles keep-alive. On success, refresh the connection detail. On 409, show the name conflict message.

### Authentication

Bearer token required. Share-link guests are rejected with 403. Requires editor, admin, or owner role.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | No | 1-120 characters | New display name. Must be unique in workspace. Slug is recomputed automatically. |
| `keep_alive_enabled` | boolean | No | — | Toggle background pings. Free tier users are rejected with 403 when enabling. |
| `keep_alive_interval_seconds` | integer | No | 60-3600 | New ping interval. |

```json
{
  "name": "Staging DB"
}
```

### Response

Status: `200`

Returns the updated `ConnectionResponse`.

### Backend behavior

- Rejects share-link users and viewers.
- Rejects `keep_alive_enabled: true` for free tier users.
- Recomputes `slug` when `name` changes and checks both name and slug uniqueness.
- Only updates fields included in the request (partial update).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Connection updated. |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest, insufficient role, or free tier keep-alive attempt. |
| `404` | Connection not found. |
| `409` | Name or slug conflict with another connection in the workspace. |
| `422` | Request body validation failed (e.g. `name` empty, `keep_alive_interval_seconds` out of range). |

---

## DELETE /{connection_id}

Soft-delete a connection. Requires owner or admin role. Scrubs encrypted credentials on delete.

### Frontend intent

Call this route when the user confirms connection deletion. On 204, navigate back to the connections list. On 403, show a permission error. On 404, the connection was already deleted.

### Authentication

Bearer token required. Share-link guests are rejected with 403. Requires owner or admin role.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection to delete. |

### Response

Status: `204`

No response body.

### Backend behavior

- Rejects share-link users and non-owner/admin roles.
- Sets `is_active = False` and replaces `encrypted_url` with a scrubbed ciphertext to prevent credential hoarding.
- Only deletes connections with `is_active == True` — re-deleting an already-deleted connection returns 404.
- Invalidates the Redis URL cache for this connection immediately.

### Frontend behavior

- Confirm deletion with the user before sending.
- On 204, remove the connection from local state and navigate to the list.

### Status Codes

| Code | When |
| --- | --- |
| `204` | Connection deleted. |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest or insufficient role. |
| `404` | Connection not found or already deleted. |

---

## POST /{connection_id}/ping

Manual keep-alive ping. Decrypts the stored URL, fires `SELECT 1` against the target database, and updates the connection status.

### Frontend intent

Call this route when the user clicks a "Ping" or "Wake Up" button on a sleeping or unreachable connection. Show a loading spinner during the request and refresh the connection status on completion.

### Authentication

Bearer token required. Share-link guests are rejected with 403.

### Request

No request body.

### Response

Status: `200`

```json
{
  "success": true,
  "message": "Database is alive."
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `success` | boolean | Whether the ping succeeded. |
| `message` | string | Human-readable result. |

### Backend behavior

- Decrypts the stored URL and fires a raw asyncpg `SELECT 1`.
- Updates the connection status to `active` (on success) or `unreachable` (on failure).
- Updates `last_connected_at` on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Ping completed (check `success` field). |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest. |
| `404` | Connection not found. |

---

## POST /{connection_id}/heartbeat

Ephemeral UI heartbeat for keeping cloud databases awake while the Calyphant tab is open. Returns 202 instantly and fires the network pulse in the background.

### Frontend intent

Call this route on a 4-minute polling cycle from the frontend visibility API when the user has a connection detail page open. Do not show any UI feedback — this is a silent background pulse. Stop polling when the tab loses focus or the user navigates away.

### Authentication

Bearer token required. Share-link guests are allowed (heartbeats keep databases awake for read-only viewers too).

### Request

No request body.

### Response

Status: `202`

```json
{
  "status": "acknowledged"
}
```

### Backend behavior

- Checks Redis for a cached encrypted URL (5-minute TTL, matching the 4-minute frontend poll).
- On cache miss, fetches from DB, caches the encrypted ciphertext in Redis. Plaintext never touches Redis.
- Decrypts in-process and fires `SELECT 1` in a background task with a 3-second timeout.
- Exceptions in the background task are silently swallowed — heartbeats are best-effort.

### Frontend behavior

- Poll every 4 minutes while the tab is visible.
- Stop polling on tab blur or navigation away.
- Do not retry on failure — the next poll cycle handles it.
- Do not show loading states or error messages.

### Status Codes

| Code | When |
| --- | --- |
| `202` | Heartbeat acknowledged. |
| `401` | Missing, expired, or invalid token. |
| `404` | Connection not found (on cache miss fallback). |

---

## POST /{connection_id}/refresh

Re-test the connection and update stored metadata (version, capabilities, cloud provider). Useful after enabling extensions, upgrading the database, or changing provider settings.

### Frontend intent

Call this route when the user clicks "Refresh" on a connection detail page. On completion, refresh the connection detail to show updated version and capabilities.

### Authentication

Bearer token required. Share-link guests are rejected with 403.

### Request

No request body.

### Response

Status: `200`

Returns the updated `ConnectionResponse` with fresh metadata. If the refresh test fails, the connection status is set to `unreachable` but the response is still 200 — inspect `status` to determine the outcome.

### Backend behavior

- Split into two discrete DB transactions to avoid holding a connection pool slot during the network test.
- Transaction 1: fetch encrypted URL.
- Network: decrypt and run `test_connection()`.
- Transaction 2: apply metadata updates via the service layer.
- On success: updates `pg_version`, `pg_version_num`, `capabilities`, `cloud_provider`, and sets status to `active`.
- On failure: sets status to `unreachable` with the error message.

### Frontend behavior

- Show a loading spinner during the refresh.
- On completion, re-render capabilities, version badge, and provider badge.
- Check `status` field — if `unreachable`, show a warning that the database could not be reached.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Refresh completed (check `status` field for result). |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest. |
| `404` | Connection not found. |

---

## POST /{connection_id}/baseline/retry

Retry baseline schema introspection for a connection stuck in `baseline_required` state. Requires owner or admin role.

### Frontend intent

Call this route when the user clicks "Retry Baseline" on a connection that failed initial baseline setup. On success, the connection transitions to `ready` and migration operations become available. On failure, show the error from `baseline_state`.

### Authentication

Bearer token required. Share-link guests are rejected with 403. Requires owner or admin role.

### Request

No request body.

### Response

Status: `200`

Returns the updated `ConnectionResponse` with `baseline_state` reflecting the retry outcome.

### Backend behavior

- Validates role (owner/admin only).
- Decrypts the stored URL and runs baseline introspection with a 20-second timeout.
- On success: creates or returns existing baseline migration, sets status to `active`, clears `last_error`.
- On failure: sets status to `degraded`, records the error in `capabilities.baseline_introspection`.
- Dispatches workspace notifications for both success and failure outcomes.
- Idempotent: retrying an already-ready connection returns the existing baseline.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Retry completed (check `baseline_state` for outcome). |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest or insufficient role. |
| `404` | Connection not found. |

---

## POST /{connection_id}/baseline/reonboard

Destructive operator-level baseline re-onboard. Destroys the existing migration lineage and creates a fresh baseline from the current database state. Requires owner or admin role and a written reason.

### Frontend intent

Call this route from an admin-only "Re-onboard" modal that requires the user to type a reason (minimum 8 characters). Show a destructive action confirmation before calling. On success, the connection returns to `ready` with a new baseline. On 409, show the failure reason from `baseline_state`.

### Authentication

Bearer token required. Share-link guests are rejected with 403. Requires owner or admin role.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `reason` | string | Yes | 8-2000 characters, must contain non-whitespace | Audit trail for why the re-onboard was requested. |

```json
{
  "reason": "Database was migrated externally by the DBA team and needs fresh baseline."
}
```

### Response

Status: `200` (success) or `409` (failure)

Returns the updated `ConnectionResponse` in both cases. On failure, HTTP status is 409 but the body still contains the connection state for UI rendering.

### Backend behavior

- Validates role (owner/admin only).
- Acquires a `SELECT ... FOR UPDATE` lock on the connection to prevent concurrent re-onboards.
- Fingerprints the existing migration lineage (SHA-256 hash) before destruction for audit trail.
- Runs baseline introspection validation on the current database state.
- On validation failure: preserves existing lineage, records failure in capabilities, returns 409.
- On validation success: resets lifecycle to `baseline_required`, deletes all existing migration records and series for this connection, creates a new baseline migration, then transitions to `ready`.
- Records full audit metadata in `capabilities.baseline_reonboard_request` including actor, reason, old lineage fingerprint, and outcome.
- Dispatches workspace notifications at each stage (started, succeeded/failed).

### Frontend behavior

- Show a destructive action confirmation dialog before calling.
- The reason field should be a textarea with a minimum length indicator.
- On 200, refresh the connection detail and show a success banner.
- On 409, show `baseline_state.last_error` and offer a retry.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Re-onboard succeeded. Connection is ready. |
| `401` | Missing, expired, or invalid token. |
| `403` | Share-link guest or insufficient role. |
| `404` | Connection not found. |
| `409` | Baseline introspection or initialization failed. Response body still contains the connection state for UI rendering. |
| `422` | Request body validation failed (e.g. `reason` too short or blank). |

### Error Response Shape

```json
{
  "detail": "Baseline re-onboard requires owner/admin role."
}
```

---

## ConnectionResponse Shape Reference

All routes that return connection data use this shape:

```json
{
  "id": "UUID",
  "workspace_id": "UUID",
  "name": "string",
  "slug": "string",
  "host": "string | null",
  "port": "integer | null",
  "database": "string | null",
  "pg_version": "string | null",
  "cloud_provider": "string",
  "status": "active | sleeping | unreachable | degraded",
  "lifecycle_state": "baseline_required | ready",
  "last_connected_at": "ISO timestamp | null",
  "keep_alive_enabled": "boolean",
  "keep_alive_interval_seconds": "integer",
  "capabilities": "object",
  "baseline_state": {
    "lifecycle_state": "string",
    "is_ready": "boolean",
    "retry_available": "boolean",
    "last_attempt_status": "string | null",
    "last_error_code": "string | null",
    "last_error": "string | null",
    "migration_id": "string | null",
    "migration_version": "string | null"
  },
  "created_at": "ISO timestamp"
}
```

### baseline_state fields

| Field | Type | Notes |
| --- | --- | --- |
| `lifecycle_state` | string | Current lifecycle state value. |
| `is_ready` | boolean | `true` when `lifecycle_state == "ready"`. |
| `retry_available` | boolean | `true` when baseline can be retried (i.e. not yet ready). |
| `last_attempt_status` | string or null | `"valid_snapshot"` on success, `"failed"` on failure. |
| `last_error_code` | string or null | Machine-readable error code: `INTROSPECTION_TIMEOUT`, `INTROSPECTION_UNAVAILABLE`, `TARGET_SCHEMA_MISSING`, `INTROSPECTION_INCOMPLETE`, `INTROSPECTION_INCONSISTENT`, `MISSING_EXPLICIT_BASELINE_MARKER`, `LINEAGE_BASELINE_INVARIANT_VIOLATION`, `CONNECTION_NOT_FOUND`, `CONNECTION_BASELINE_REQUIRED`. |
| `last_error` | string or null | Human-readable error message. |
| `migration_id` | string or null | ID of the baseline migration if one was created. |
| `migration_version` | string or null | Version string of the baseline migration. |

---

## Background: Keep-Alive Worker

Connections with `keep_alive_enabled: true` are pinged at the configured `keep_alive_interval_seconds` (default 300s / 5 minutes, range 60–3600) by a Celery Beat task on the `keep_alive` queue. Each ping decrypts the URL, fires `SELECT 1`, and updates the connection status. Keep-alive is a premium feature — free tier (`explorer`) users are rejected at the API boundary.

---

## Changelog

### 2026-07-11 — NON-BREAKING

#### Fixed

- `POST /test` and `POST /{id}/refresh`: `capabilities.privileges.can_manage_extensions` was previously computed from `pg_has_role(current_user, 'pg_extension_owner', 'MEMBER')`, a role that does not exist on any stock PostgreSQL version (13–17 all lack it) — the check always failed and fell through to a Neon-only heuristic fallback. It now runs an actual capability probe (`CREATE EXTENSION IF NOT EXISTS pg_trgm` inside `BEGIN`/`ROLLBACK`, no persisted effect) that works identically across all providers. Field name and type are unchanged; the value is now accurate. Aiven connections (and any other provider previously misdetected or falling outside the Neon-only fallback) will now correctly report `can_manage_extensions: true` where the role actually has that capability.
- `missing_roles` / `privilege_warnings` text changed for the extensions-related entry (was: `"superuser or pg_extension_owner (for extension management)"` / referenced "pg_extension_owner"; now: `"permission to install extensions"` and generic install-permission wording). These fields are documented as non-stable display strings — no contract impact for consumers following that guidance.
- Cloud Providers list: added `aiven`, which was already a valid `cloud_provider` enum value but missing from this document.

#### Frontend Migration

- None required. No field added, removed, or retyped. If any frontend code was pattern-matching on the literal warning string mentioning `pg_extension_owner` (against the documented guidance not to), update it to check the `can_manage_extensions` boolean instead.

The frontend heartbeat (`POST /{id}/heartbeat`) is a separate mechanism for free-tier users: it keeps the database awake only while the Calyphant tab is open, without requiring a paid plan.
