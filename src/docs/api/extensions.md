# Extensions Documentation

## Overview

The extensions domain manages PostgreSQL extension discovery, installation, and removal for user database connections. The frontend uses this domain to browse available extensions, check which are installed, and enable/disable extensions through the schema-change governance system. All operations target a specific user database connection and require workspace context. Extension metadata is enriched from a platform catalog backed by seed data and external sources (PGXN, Trunk).

### Base URL

```txt
/api/v1/extensions
```

### Authentication

All routes require `Authorization: Bearer <access_token>`. The caller must have an active workspace. Mutating routes (POST, DELETE) require an authenticated user identity for audit attribution.

### Headers

| Header          | Required        | Description        |
| --------------- | --------------- | ------------------ |
| `Authorization` | Yes             | `Bearer <token>`   |
| `Content-Type`  | Yes (mutations) | `application/json` |

### Error Envelope

All errors from this domain use this shape:

```json
{
  "error": "human-readable message",
  "code": "MACHINE_READABLE_CODE",
  "detail": null,
  "request_id": "uuid"
}
```

Validation errors (422) include structured detail:

```json
{
  "error": "Request validation failed.",
  "code": "VALIDATION_ERROR",
  "detail": [
    {
      "loc": ["body", "name"],
      "msg": "String should match pattern '^[\\w\\-]+$'",
      "type": "string_pattern_mismatch",
      "field": "body → name",
      "message": "String should match pattern '^[\\w\\-]+$'"
    }
  ],
  "request_id": "uuid"
}
```

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `HTTP_ERROR` | 403 | Caller has no active workspace context. Message: `"Workspace context is required."` |
| `CONNECTION_NOT_FOUND` | 404 | Connection ID does not exist or caller does not have access. Message: `"Connection not found."` |
| `EXTENSION_NOT_FOUND` | 404 | `GET /{connection_id}/{extension_name}`: the extension is not in `pg_available_extensions` on this server. |
| `DATABASE_POOL_UNAVAILABLE` | 503 | Could not establish a connection pool to the target database. Message: `"Database pool unreachable: {reason}"` |
| `EXTENSION_CATALOG_UNAVAILABLE` | 503 | Reading `pg_available_extensions` failed on the target database. Message: `"Extension catalog unavailable: {reason}"` or `"Database pool unavailable for extensions."` |
| `UNAUTHENTICATED` | 401 | Missing, expired, or invalid bearer token. |
| `VALIDATION_ERROR` | 422 | Pydantic validation failure on request body or path parameter. `detail` contains per-field errors. DELETE with no body no longer 422 — body is optional. |
| `INTERNAL_ERROR` | 500 | Unexpected server error. |

---

### Access rules (install and remove)

`POST /{connection_id}/enable` and `DELETE /{connection_id}/{extension_name}` use the same actor check as the schema editor's [Permission Guard](./schema-editor.md#permission-guard), applied before anything else and **on dry runs too**:

- Share-link guests are refused with `403 INSUFFICIENT_ROLE`.
- An API key needs `write` scope, or the answer is `403 API_KEY_SCOPE_INSUFFICIENT`.
- The member needs workspace role `owner`, `admin` or `editor`, or the answer is `403 INSUFFICIENT_ROLE` (`InsufficientRoleErrorResponse`).

Connection access is checked differently from the schema editor, because the two modes send different things to the database:

- **Dry run.** Nothing is sent to the database: the server returns the statement it would run. Verified connection access is not needed.
- **Real apply.** The migration registry checks the connection when `apply_mode` is `now` or `background` (the default). A connection that cannot create objects answers `200` with `status: "blocked"` and `code` `READ_ONLY_CONNECTION`; one whose access is not verified yet answers `ACCESS_UNVERIFIED`. `pending`, `queued` and `review_required` only record the migration, so they are not checked here; the check runs when the migration is applied.

**`requires_superuser`** is advisory and is not checked before the call. It comes from the extension catalog, and managed providers (Aiven, Neon) let ordinary roles install extensions their catalogs mark as superuser-only, so refusing up front would block installs that work. To predict the outcome, read the connection's `capabilities.privileges.can_manage_extensions` ([Connections](./connections.md)): `false` means PostgreSQL refused a test install. When the database refuses the real install, the answer is `200` with `status: "blocked"` and `code: "INSUFFICIENT_PRIVILEGES"`; the migration stays recorded and can be applied later from a role that may install it.

---

## GET /{connection_id}

List all PostgreSQL extensions available on the target database with installed status and catalog metadata.

### Frontend intent

Call this route to populate the extension browser/marketplace view. Render results immediately — metadata is statically resolved or omitted. Extensions where `is_curated` is `false` may gain richer metadata on subsequent requests as background enrichment completes.

### Authentication

Bearer token required. Caller must have workspace context.

### Request

No body. Path parameters only.

**Path Parameters**

| Parameter       | Type        | Notes                                                   |
| --------------- | ----------- | ------------------------------------------------------- |
| `connection_id` | UUID string | The database connection to query for available extensions. |

### Response

Status: `200`

```json
{
  "extensions": [
    {
      "name": "vector",
      "default_version": "0.7.0",
      "installed_version": "0.7.0",
      "installed": true,
      "display_name": "pgvector",
      "description": "Vector similarity search for AI/ML embeddings.",
      "category": "ai",
      "requires_superuser": false,
      "docs_url": "https://github.com/pgvector/pgvector",
      "is_curated": true
    },
    {
      "name": "bloom",
      "default_version": "1.0",
      "installed_version": null,
      "installed": false,
      "display_name": "bloom",
      "description": "Bloom filter index for equality queries on many columns.",
      "category": "performance",
      "requires_superuser": false,
      "docs_url": "https://www.postgresql.org/docs/current/bloom.html",
      "is_curated": true
    }
  ],
  "installed_count": 1,
  "total_available": 2
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `extensions` | array | All extensions reported by `pg_available_extensions`. |
| `extensions[].name` | string | Canonical PostgreSQL extension name (slug). |
| `extensions[].default_version` | string or null | Default version available on the server. |
| `extensions[].installed_version` | string or null | Currently installed version; `null` if not installed. |
| `extensions[].installed` | boolean | `true` if `installed_version` is not null. |
| `extensions[].display_name` | string | Human-friendly name for UI display. |
| `extensions[].description` | string | Short description; empty string if unknown. |
| `extensions[].category` | string | One of: `ai`, `data_types`, `geospatial`, `language`, `monitoring`, `performance`, `search`, `security`, `time_series`, `utility`, `other`. |
| `extensions[].requires_superuser` | boolean | Whether the extension requires superuser privileges to install. |
| `extensions[].docs_url` | string or null | Link to external documentation; `null` if unknown. |
| `extensions[].is_curated` | boolean | `true` if metadata comes from the platform catalog or seed data. `false` for unknown extensions. |
| `installed_count` | integer | Number of extensions currently installed. |
| `total_available` | integer | Total number of extensions available on the server. |

### Backend behavior

- Queries `pg_available_extensions` on the target database via the workspace connection pool.
- Merges each row with the platform catalog (DB lookup) and falls back to an in-memory static catalog derived from seed data.
- Dispatches background enrichment tasks for installed extensions not yet in the catalog (deduplicated with a 5-minute cooldown per slug).

### Frontend behavior

- Render the list immediately. Do not show loading spinners for metadata — what arrives is what there is.
- Extensions with `is_curated: false` may have `category: "other"`, empty `description`, and `null` `docs_url`. Handle gracefully.
- Use `installed_count` and `total_available` for summary display; do not recompute from the array.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Extensions listed successfully. |
| `401` | Missing, expired, or invalid bearer token. |
| `403` | No workspace context. |
| `404` | Connection not found. |
| `503` | Database pool unreachable **or** extension catalog unavailable (`pg_available_extensions` failure). |

---

## GET /{connection_id}/installed

List only the extensions currently installed on the target database.

### Frontend intent

Call this route for a filtered view showing only what is active on the connection. Useful for settings/overview panels where uninstalled extensions are noise.

### Authentication

Bearer token required. Caller must have workspace context.

### Request

No body. Path parameters only.

**Path Parameters**

| Parameter       | Type        | Notes                                      |
| --------------- | ----------- | ------------------------------------------ |
| `connection_id` | UUID string | The database connection to query.           |

### Response

Status: `200`

```json
{
  "extensions": [
    {
      "name": "vector",
      "default_version": "0.7.0",
      "installed_version": "0.7.0",
      "installed": true,
      "display_name": "pgvector",
      "description": "Vector similarity search for AI/ML embeddings.",
      "category": "ai",
      "requires_superuser": false,
      "docs_url": "https://github.com/pgvector/pgvector",
      "is_curated": true
    }
  ],
  "count": 1
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `extensions` | array | Same shape as `GET /{connection_id}` but filtered to installed only. |
| `count` | integer | Number of installed extensions. |

### Backend behavior

- Queries `pg_available_extensions` with a `WHERE installed_version IS NOT NULL` filter — filtering happens at the database, not in application code.
- Same catalog enrichment and metadata merge as the full list endpoint.

### Frontend behavior

- Use `count` for display. Every item in `extensions` has `installed: true`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Installed extensions listed successfully. |
| `401` | Missing, expired, or invalid bearer token. |
| `403` | No workspace context. |
| `404` | Connection not found. |
| `503` | Database pool unreachable **or** extension catalog unavailable. |

---

## GET /{connection_id}/{extension_name}

Get detailed metadata for a single PostgreSQL extension including installed status and catalog information.

### Frontend intent

Call this route when the user drills into a specific extension detail view. Returns richer data than the list endpoint when the catalog has an entry.

### Authentication

Bearer token required. Caller must have workspace context.

### Request

No body. Path parameters only.

**Path Parameters**

| Parameter        | Type        | Constraints                               | Notes                                    |
| ---------------- | ----------- | ----------------------------------------- | ---------------------------------------- |
| `connection_id`  | UUID string | Valid UUID v4                              | The database connection to query.         |
| `extension_name` | string      | Alphanumeric, underscores, dashes only (`^[\w\-]+$`) | Canonical PostgreSQL extension name.      |

### Response

Status: `200`

```json
{
  "name": "vector",
  "default_version": "0.7.0",
  "installed_version": "0.7.0",
  "installed": true,
  "display_name": "pgvector",
  "description": "Vector similarity search for AI/ML embeddings.",
  "category": "ai",
  "requires_superuser": false,
  "docs_url": "https://github.com/pgvector/pgvector",
  "is_curated": true
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `name` | string | Canonical PostgreSQL extension name (slug). |
| `default_version` | string or null | Default version available on the server. |
| `installed_version` | string or null | Currently installed version; `null` if not installed. |
| `installed` | boolean | `true` if `installed_version` is not null. |
| `display_name` | string | Human-friendly name for UI display. |
| `description` | string | Short description; empty string if unknown. |
| `category` | string | One of: `ai`, `data_types`, `geospatial`, `language`, `monitoring`, `performance`, `search`, `security`, `time_series`, `utility`, `other`. |
| `requires_superuser` | boolean | Whether the extension requires superuser privileges to install. |
| `docs_url` | string or null | Link to external documentation; `null` if unknown. |
| `is_curated` | boolean | `true` if metadata comes from the platform catalog or seed data. `false` for unknown extensions. |

### Backend behavior

- Queries `pg_available_extensions` by name using a parameterized query.
- Looks up the catalog entry for richer metadata.
- Dispatches a background enrichment task if the extension is not curated (deduplicated with cooldown).

### Frontend behavior

- Display the extension detail. Handle `docs_url: null` and `is_curated: false` gracefully.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Extension found. |
| `401` | Missing, expired, or invalid bearer token. |
| `403` | No workspace context. |
| `404` | Extension name not found in `pg_available_extensions` on this server, or connection not found. |
| `422` | `extension_name` path parameter fails pattern validation. |
| `503` | Database pool unreachable **or** extension catalog unavailable. |

### Error Response Shape

```json
{
  "error": "Extension 'nonexistent' not found on this database server.",
  "code": "HTTP_ERROR",
  "detail": null,
  "request_id": "uuid"
}
```

---

## POST /{connection_id}/enable

Install a PostgreSQL extension on the target database via the schema-change governance system.

### Frontend intent

Call this route when the user confirms they want to install an extension. Supports dry-run mode to preview the SQL and risk assessment before committing. When `dry_run: false`, the operation is registered as a governed schema change with full audit trail, rollback SQL, and confirmation flow.

### Authentication

Bearer token required. Caller must have workspace context, workspace role `owner`, `admin` or `editor`, and (for an API key) `write` scope, dry runs included. See [Access rules](#access-rules-install-and-remove). User identity is recorded for audit.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | Yes | `^[\w\-]+$` | Canonical extension name. |
| `schema_name` | string | No | `^[a-zA-Z_][a-zA-Z0-9_]*$`, default `public` | Target schema for the extension. |
| `extension_dependencies` | string[] | No | Default `[]` | Other extensions this one depends on. Informational for UI. |
| `dry_run` | boolean | No | Default `false` | Preview SQL and risk without executing. |
| `apply_mode` | string or null | No | One of: `now`, `pending`, `review_required`, `background`, `queued`. Default `null` (backend defaults to `now`). | Schema-change apply mode. |
| `base_schema_epoch` | integer or null | No | `>= 0` | Stale-state detection epoch. |
| `confirmed` | boolean | No | Default `false` | Set `true` only when resubmitting with `confirm_token`. `confirmed: true` without a valid token is refused. |
| `confirm_token` | string or null | No | — | The `confirm_token` of the `CONFIRMATION_CHALLENGE` entry in `warnings` from the previous non-dry-run response. A dry run never issues a token. |

```json
{
  "name": "vector",
  "schema_name": "public",
  "dry_run": true
}
```

### Response

Status: `201` (applied) or `200` (dry-run)

**Dry-run response:**

```json
{
  "sql": ["CREATE EXTENSION IF NOT EXISTS \"vector\" WITH SCHEMA \"public\""],
  "dry_run": true,
  "status": null,
  "error": null,
  "message": null,
  "affected_objects": [
    {
      "type": "extension",
      "schema_name": "public",
      "name": "vector",
      "operation": "install"
    }
  ],
  "risk_level": "security_sensitive",
  "risk_reasons": ["Installs a privileged database extension."],
  "conflicts": [],
  "warnings": [],
  "requires_confirmation": true,
  "extensions_required": [],
  "migration_id": null,
  "migration_version": null,
  "migration_label": null
}
```

**Applied response:**

When `dry_run: false`, the response is the schema-change result from the governance system. It includes all dry-run fields plus governance metadata:

| Field | Type | Notes |
| --- | --- | --- |
| `sql` | string[] | The SQL statement(s) executed or planned. |
| `dry_run` | boolean | `true` for preview, `false` for applied. |
| `status` | string | One of: `applied`, `pending`, `queued`, `blocked`, `needs-review`, `failed`, `applying`, `refresh-needed`. |
| `code` | string or null | Machine-readable code when blocked, e.g. `STALE_SCHEMA`, `CONFIRMATION_REQUIRED`, `CONFIRMATION_INVALID`, `CONFIRMATION_UNAVAILABLE`, `INSUFFICIENT_PRIVILEGES`. `null` on success. Refusals are HTTP `200`; see [Registry refusals](./schema-editor.md#registry-refusals-http-200). |
| `message` | string or null | Human-readable explanation when blocked or failed. |
| `affected_objects` | array | Objects affected by this change. |
| `risk_level` | string | Always `security_sensitive` for extension operations. |
| `risk_reasons` | string[] | Human-readable reasons for the risk level. |
| `conflicts` | array | Conflict details when schema conflicts exist. Empty array otherwise. |
| `warnings` | array | Warning details. Holds the `CONFIRMATION_CHALLENGE` entry with the one-time `confirm_token` when `code` is `CONFIRMATION_REQUIRED` or `CONFIRMATION_INVALID`. |
| `next_actions` | array | Suggested next steps when blocked. Each entry has `code` and `label`. |
| `requires_confirmation` | boolean | `true` if the operation needs explicit confirmation before applying. |
| `extensions_required` | string[] | Dependencies declared by the caller. |
| `migration_id` | UUID or null | Migration record ID when the change is registered. |
| `migration_version` | string or null | Migration version if assigned. |
| `migration_label` | string or null | Migration label, e.g. `Install extension vector`. |
| `parent_id` | UUID or null | Parent migration ID in the migration chain. |
| `series_id` | UUID or null | Migration series this change belongs to. |
| `applied` | boolean | `true` if the DDL was executed successfully. |
| `schema_epoch` | integer or null | Schema epoch after this change was applied. |
| `current_schema_epoch` | integer or null | Current schema epoch at the time of the request. |
| `client_schema_epoch` | integer or null | The epoch the client sent, echoed back for stale-state diagnostics. |
| `object_schema_epochs` | array | Per-object epoch details. Empty array when not applicable. |

### Backend behavior

- Validates `name` and `schema_name` via Pydantic pattern constraints at the boundary; quoting uses `_quote_ident` (doubled double-quotes) for defense-in-depth.
- In dry-run mode: returns the SQL preview and risk assessment without registering a schema change.
- In apply mode: creates a `SchemaChangePlan` with `source_domain: "extension"`, `source_action: "install_extension"`, risk level `security_sensitive`, and registers it through the governance system.
- The governance system handles confirmation flow, stale-epoch detection, and DDL execution.
- Rollback SQL (`DROP EXTENSION IF EXISTS ... RESTRICT`) is recorded for reversibility.
- After successful registration, increments the platform catalog install count via bounded `create_task` + 5s `wait_for` with logged failure (previously `ensure_future` with no timeout).

### Frontend behavior

- Default flow, always three calls because every extension change needs confirmation:
  1. `dry_run: true`: display the risk assessment and SQL preview. It returns `requires_confirmation: true` and **no token**.
  2. `dry_run: false` with no `confirmed`: the answer is `status: "blocked"`, `code: "CONFIRMATION_REQUIRED"`, and a `warnings` entry `{ "code": "CONFIRMATION_CHALLENGE", "confirm_token": "…", "expires_in_seconds": 600 }`. Nothing is applied yet.
  3. After the user approves, repeat step 2 with `confirmed: true` and `confirm_token` set to that token.
- A token is single use, lasts 10 minutes and is tied to this user and this exact change. A refused token answers `CONFIRMATION_INVALID` with a fresh `CONFIRMATION_CHALLENGE`; `CONFIRMATION_UNAVAILABLE` (no warning) means no token could be issued, so retry. See [Confirmation tokens](./schema-editor.md#migration-registration-and-confirmation).
- Store `migration_id` for tracking the schema change in the migrations view.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Extension install registered and applied (or pending), or the dry-run preview returned. |
| `401` | Missing, expired, or invalid bearer token. |
| `403` | No workspace context (`WORKSPACE_CONTEXT_REQUIRED`), role below editor or a share-link guest (`INSUFFICIENT_ROLE`), or an API key without write scope (`API_KEY_SCOPE_INSUFFICIENT`). |
| `422` | Request body validation failure (invalid extension name, schema name, etc.). |

---

## DELETE /{connection_id}/{extension_name}

Uninstall a PostgreSQL extension from the target database via the schema-change governance system.

### Frontend intent

Call this route when the user confirms they want to remove an extension. Supports dry-run mode. Default behavior is `RESTRICT` — the database will reject the drop if dependent objects exist. Only when the user explicitly opts in should `cascade: true` be sent.

### Authentication

Bearer token required. Caller must have workspace context, workspace role `owner`, `admin` or `editor`, and (for an API key) `write` scope, dry runs included. See [Access rules](#access-rules-install-and-remove). User identity is recorded for audit.

### Request

Body: `application/json` — **optional**. Callers may omit the body entirely; defaults apply. When a body is present it is authoritative. `cascade` may also be supplied as a query parameter as a fallback for clients that cannot send a DELETE body.

**Path Parameters**

| Parameter        | Type        | Constraints                               | Notes                              |
| ---------------- | ----------- | ----------------------------------------- | ---------------------------------- |
| `connection_id`  | UUID string | Valid UUID v4                              | The database connection.            |
| `extension_name` | string      | `^[\w\-]+$`                               | Extension to uninstall.             |

**Query Parameters**

| Parameter | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `cascade` | boolean | No | `false` | When `true`, appends `CASCADE` to `DROP EXTENSION`. Ignored when a JSON body with `cascade` is present (body wins). Allows `DELETE` with empty body. |

**Body Fields** (all optional; entire body may be omitted)

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `cascade` | boolean | No | Default `false` | `true` drops dependent objects. Frontend must default to `false`. Body value takes precedence over query param when both are sent. |
| `extension_dependencies` | string[] | No | Default `[]` | Other extensions that depend on this one. Informational for UI. |
| `dry_run` | boolean | No | Default `false` | Preview SQL and risk without executing. |
| `apply_mode` | string or null | No | One of: `now`, `pending`, `review_required`, `background`, `queued`. Default `null` (backend defaults to `now`). | Schema-change apply mode. |
| `base_schema_epoch` | integer or null | No | `>= 0` | Stale-state detection epoch. |
| `confirmed` | boolean | No | Default `false` | Set `true` only when resubmitting with `confirm_token`. `confirmed: true` without a valid token is refused. |
| `confirm_token` | string or null | No | — | The `confirm_token` of the `CONFIRMATION_CHALLENGE` entry in `warnings` from the previous non-dry-run response. A dry run never issues a token. |

```json
{
  "cascade": false,
  "dry_run": true
}
```

Empty-body example (uses query param):

```http
DELETE /api/v1/extensions/{connection_id}/vector?cascade=true
Content-Length: 0

// equivalent to body {"cascade": true}
```

### Response

Status: `200`

Same response shape as `POST /{connection_id}/enable`. Key differences:

- `affected_objects[].operation` is `"uninstall"`.
- `risk_reasons` is a single string that appends `" CASCADE may remove dependent database objects."` when `cascade: true`.
- Rollback SQL is `CREATE EXTENSION IF NOT EXISTS "{extension_name}"`.

```json
{
  "sql": ["DROP EXTENSION IF EXISTS \"vector\" RESTRICT"],
  "dry_run": true,
  "status": null,
  "error": null,
  "message": null,
  "affected_objects": [
    {
      "type": "extension",
      "name": "vector",
      "operation": "uninstall"
    }
  ],
  "risk_level": "security_sensitive",
  "risk_reasons": ["Uninstalls a privileged database extension."],
  "conflicts": [],
  "warnings": [],
  "requires_confirmation": true,
  "extensions_required": [],
  "migration_id": null,
  "migration_version": null,
  "migration_label": null
}
```

### Backend behavior

- Validates `extension_name` via path parameter pattern constraint (`^[\w\-]+$`).
- Quoting: extension identifiers are quoted with doubled embedded double-quotes (`_quote_ident`) — defense-in-depth beyond the regex.
- Effective request is merged as: if JSON body is present, it is authoritative; otherwise a `DisableRequest` is built from the `cascade` query param and defaults. This allows `DELETE` with no body without 422.
- In dry-run mode: returns the SQL preview and risk assessment.
- In apply mode: creates a `SchemaChangePlan` with `source_action: "uninstall_extension"` and registers it through the governance system.
- Default `RESTRICT` mode: the database rejects the drop if dependent objects exist. The governance system surfaces this as a failure.
- `CASCADE` mode: drops all dependent objects. Risk reasons include a cascade warning.
- Telemetry: no install-count bump on uninstall (install path uses bounded `create_task` + 5s timeout).

### Frontend behavior

- Default `cascade` to `false` in the UI. If the backend rejects the drop because of dependent objects, prompt the user: "This extension is in use. Force remove all dependent objects?"
- Only send `cascade: true` after explicit user confirmation of the destructive operation.
- Same three-call flow as the enable endpoint: dry run, then a non-dry-run call that returns the token, then the same call with `confirmed: true` and the token.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Extension uninstall registered (or dry-run preview returned). |
| `401` | Missing, expired, or invalid bearer token. |
| `403` | No workspace context (`WORKSPACE_CONTEXT_REQUIRED`), role below editor or a share-link guest (`INSUFFICIENT_ROLE`), or an API key without write scope (`API_KEY_SCOPE_INSUFFICIENT`). |
| `422` | `extension_name` path parameter fails pattern validation. |

---

### Changelog

| Date | Type | Breaking | Summary |
| --- | --- | --- | --- |
| 2026-12-04 | Contract | No | The plain errors of these routes carry a code from one closed set (`ExtensionErrorCode`), such as `EXTENSION_NOT_FOUND`, `DATABASE_POOL_UNAVAILABLE` or `EXTENSION_CATALOG_UNAVAILABLE`. The `error` text is unchanged. `detail` is now `{code, message}` where it used to be null, and `code` is the specific value where it used to be `HTTP_ERROR`. |
| 2026-11-30 | Hardened | No | Install and remove check the caller's role and API key scope before anything else, dry runs included: guests and viewers get `403 INSUFFICIENT_ROLE`, a read-only API key gets `403 API_KEY_SCOPE_INSUFFICIENT`. Documented connection-access and `requires_superuser` behavior. |
| 2026-11-22 | Contract | No | `403` without workspace context carries `WORKSPACE_CONTEXT_REQUIRED`. See [Coded 403s](./teams.md#coded-403s). |
| 2026-09-24 | Hardened | No | Platform catalog: `CheckConstraint ck_extension_catalog_category`, atomic `install_count+1`, naive-`last_verified_at` fix, `enrich_extension` `^[\w\-]+$` validation, no fabricated `pgxn.org/dist/{slug}/`, shared `httpx` client, `_run` loop reuse, `ON CONFLICT` seed race handling, distributed `enrich:cooldown` dedup. Migration `e8f9a0b1c2d3`. |
| 2026-09-22 | Fixed | No | C1: `install_count` telemetry now bounded (`create_task` + `wait_for 5s` + done-callback) instead of `ensure_future` with no timeout. |
| 2026-09-22 | Fixed | No | C2: SQL quoting now uses `_quote_ident` (doubled `""`) for `CREATE/DROP EXTENSION` on both `enable` and `disable` — defense-in-depth beyond regex. |
| 2026-09-22 | Changed | No | C3: `DELETE /{connection_id}/{extension_name}` now accepts empty body; `cascade` may be supplied as `?cascade=true` query param. Body (when present) remains authoritative. Fixes 422 on DELETE with no body. |
| 2026-09-22 | Fixed | No | C4: `GET /{connection_id}`, `GET /{connection_id}/installed`, `GET /{connection_id}/{extension_name}` now map `pg_available_extensions` / pool failures to `503 Extension catalog unavailable` instead of 500. |
| 2026-09-22 | Fixed | No | C5: `STATIC_EXTENSION_CATALOG` dedup is now first-wins (was last-wins via dict-comp, diverged from `get_unique_seed_extensions`); enrichment dedup now always evicts expired keys and hard-caps at 500. |
| 2026-06-29 | Fixed | Yes | Error envelope corrected from `{field, meta}` shape to actual `{error, code, detail, request_id}` shape. Error codes changed to uppercase (`VALIDATION_ERROR`, `HTTP_ERROR`, `UNAUTHENTICATED`, `INTERNAL_ERROR`). |
| 2026-06-29 | Fixed | No | `400` status code removed from POST enable and DELETE routes — governance blocks are returned as `201`/`200` with `status: "blocked"` in the body, not as HTTP 400. |
| 2026-06-29 | Added | No | Applied response now documents all `SchemaChangeResult` fields: `code`, `parent_id`, `series_id`, `applied`, `schema_epoch`, `current_schema_epoch`, `client_schema_epoch`, `object_schema_epochs`, `next_actions`, `conflicts`, `warnings`. |
| 2026-06-29 | Added | No | `401` status code added to all route status code tables. |
| 2026-06-29 | Fixed | No | `apply_mode` default corrected from `now` to `null` (backend defaults to `now` when null). Enum values documented. |
| 2026-06-29 | Fixed | No | `status` field enum values documented: `applied`, `pending`, `queued`, `blocked`, `needs-review`, `failed`, `applying`, `refresh-needed`. |
| 2026-06-29 | Fixed | No | DELETE `risk_reasons` cascade behavior clarified — single combined string, not a separate array entry. |
| 2026-06-29 | Fixed | No | GET detail error response shape corrected to match actual error envelope. |
| 2026-06-26 | Added | No | Initial complete documentation for all five extension endpoints. |
| 2026-06-26 | Changed | No | `extension_name` path parameter now validated against `^[\w\-]+$` on GET detail and DELETE routes. Previously accepted any string. |
| 2026-06-26 | Changed | No | `GET /{connection_id}/installed` now filters at database level instead of fetching all and filtering in application code. Response shape unchanged. |
| 2026-06-26 | Added | No | Response models (`ExtensionDetail`, `ExtensionListResponse`, `InstalledExtensionListResponse`) added to all GET endpoints for OpenAPI schema generation. |
| 2026-06-26 | Changed | No | `GET /{connection_id}/{extension_name}` now accepts a `db` session for catalog DB lookup, returning richer metadata when available. |
