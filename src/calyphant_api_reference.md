# Calyphant API Reference
**Base URL:** `/api/v1`  
**Auth:** Bearer token in `Authorization` header unless otherwise noted  
**Content-Type:** `application/json` (all request bodies)  
**Correlation ID:** Every response includes `X-Request-ID` header — pass it back when reporting issues  
**Timing:** Every response includes `X-Process-Time: NNms`

---

## Universal Error Shape

All errors from the API follow this shape:

```json
{
  "error": "human-readable message",
  "code": "MACHINE_READABLE_CODE",
  "detail": { ... } | null,
  "request_id": "uuid"
}
```

**Common HTTP Codes**

| Status | Code | Meaning |
|--------|------|---------|
| 400 | `HTTP_ERROR` | Bad request — malformed payload |
| 401 | `UNAUTHENTICATED` | Missing or invalid token |
| 402 | `TIER_LIMIT_EXCEEDED` | Quota/storage/bandwidth exhausted |
| 403 | `FORBIDDEN` | Authenticated but not permitted |
| 404 | `NOT_FOUND` | Resource does not exist |
| 409 | `CONFLICT` | State conflict (already exists, locked, stale) |
| 422 | `VALIDATION_ERROR` | Pydantic validation failed |
| 429 | `RATE_LIMITED` | Rate limit exceeded |
| 500 | `INTERNAL_ERROR` | Unhandled server error (captured to Sentry) |
| 503 | `DATABASE_UNREACHABLE` | Target DB or internal dependency unavailable |

---

---

# AUTH

All auth endpoints live at `/api/v1/auth/*`. No Bearer token required unless stated.

---

## POST /auth/register

Register a new account. Does **not** create a DB record immediately — places user in a Redis waiting room until email is verified.

**Request**
```json
{
  "email": "victor@example.com",
  "password": "min8chars",
  "full_name": "Victor P"
}
```

**Success 202**
```json
{
  "message": "Account created. Please check your email to verify your account.",
  "requires_verification": true
}
```

**Notes**
- If email already exists in DB, response is identical to success (no enumeration leakage)
- Rate limited to 10 registrations/hour per IP (fail-closed if Redis unavailable → 503)
- Verification email dispatched async via Celery — never blocks response
- UI should show "Check your inbox" screen and **not** redirect to dashboard

**Errors**
| Status | When |
|--------|------|
| 429 | Rate limit hit |
| 503 | Redis unavailable |

---

## POST /auth/verify-email

Confirm email ownership. Solidifies user into PostgreSQL, creates workspace, returns JWT tokens.

**Request**
```json
{ "token": "url_safe_token_from_email_link" }
```

**Success 201**
```json
{
  "access_token": "eyJ...",
  "refresh_token": "eyJ...",
  "token_type": "bearer"
}
```

**Notes**
- Token has 24-hour TTL in Redis — expired token shows "Link expired" on the UI
- After success: store tokens and redirect directly into app dashboard
- Welcome email dispatched async after successful verification
- Workspace is automatically created with `owner` role

**Errors**
| Status | When |
|--------|------|
| 400 | Token invalid or expired → present "Resend verification" button |

---

## POST /auth/resend-verification

Resend the verification email to a pending (unverified) user.

**Request**
```json
{ "email": "victor@example.com" }
```

**Success 202**
```json
{ "message": "If the email is unverified, a new link has been sent." }
```

**Notes**
- Silent if email is already verified (no enumeration)
- Rate limited: 3 resends/hour per IP+email combination
- UI should start a ~60 second countdown before allowing another click

**Errors**
| Status | When |
|--------|------|
| 429 | Too many resend attempts |

---

## POST /auth/login

Authenticate with email + password.

**Request**
```json
{
  "email": "victor@example.com",
  "password": "plaintext_password"
}
```

**Success 200**
```json
{
  "access_token": "eyJ...",
  "refresh_token": "eyJ...",
  "token_type": "bearer"
}
```

**Errors**
| Status | Body | UI Action |
|--------|------|-----------|
| 401 | `"Invalid email or password."` | Generic error |
| 403 | `{ "message": "...", "requires_verification": true }` | Show "Verify your email" prompt with resend button |
| 403 | `"Account is inactive."` | Show locked account message |

**Notes**
- If user is in Redis waiting room (registered but never verified), returns 403 with `requires_verification: true`
- Password is rehashed transparently if Argon2 params changed

---

## POST /auth/refresh

Exchange a refresh token for a new access+refresh pair.

**Request**
```json
{
  "refresh_token": "eyJ...",
  "workspace_id": "uuid-optional"
}
```

**Success 200**
```json
{
  "access_token": "eyJ...",
  "refresh_token": "eyJ...",
  "token_type": "bearer"
}
```

**Notes**
- `workspace_id` is optional — omit to get default (earliest-joined) workspace baked into token
- Stateless refresh — old refresh tokens are not blocklisted
- Returns 401 if refresh token is expired or user is inactive

**Errors**
| Status | When |
|--------|------|
| 400 | Wrong token type passed |
| 401 | Expired or invalid refresh token |

---

## POST /auth/forgot-password

Initiate password reset flow.

**Request**
```json
{ "email": "victor@example.com" }
```

**Success 204** (no body)

**Notes**
- Always returns 204 regardless of whether email is registered (prevents enumeration)
- Redis token TTL: 1 hour
- Rate limited: 8 resets/hour per IP+email
- Email dispatched async via Celery

---

## POST /auth/reset-password

Complete password reset.

**Request**
```json
{
  "token": "url_safe_token_from_email",
  "new_password": "min8chars_new_password"
}
```

**Success 204** (no body)

**Notes**
- Token is single-use — consumed and deleted after successful reset
- Returns 400 if token expired or already used

**Errors**
| Status | When |
|--------|------|
| 400 | Token invalid/expired |
| 404 | User not found |

---

---

# CONNECTIONS

Base: `/api/v1/connections`  
All endpoints require Bearer token and an active workspace in the JWT.

---

## POST /connections/test

Test a PostgreSQL URL without persisting it.

**Request**
```json
{
  "url": "postgresql://user:pass@host:5432/dbname"
}
```

**Success 200**
```json
{
  "success": true,
  "host": "ep-xxx.neon.tech",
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
    "extensions": [...],
    "privileges": {
      "is_read_only": false,
      "can_create_schema": true,
      "can_manage_extensions": false,
      "can_read_stats": false,
      "current_role": "neondb_owner",
      "missing_roles": ["pg_monitor"],
      "privilege_warnings": ["Role 'neondb_owner' cannot read pg_stat_statements..."]
    }
  },
  "was_sleeping": true,
  "error": null
}
```

**Failed connection 200** (not an HTTP error — inspect `success: false`)
```json
{
  "success": false,
  "error": "Authentication failed. Check your username and password.",
  "cloud_provider": "neon",
  "was_sleeping": false
}
```

**Notes**
- `was_sleeping: true` means the provider (Neon/Supabase/Railway/Render) had to wake — expect ~2-5s delay
- `privileges` block controls feature gating across schema editor, migrations, monitoring
- URL validated for SSRF — private IPs blocked in production

---

## POST /connections

Create and persist a connection. Runs a live test first.

**Request**
```json
{
  "url": "postgresql://user:pass@host:5432/db",
  "name": "Production DB",
  "keep_alive_enabled": false,
  "keep_alive_interval_seconds": 300
}
```

**Success 201** → `ConnectionResponse` (see below)

**ConnectionResponse shape**
```json
{
  "id": "uuid",
  "workspace_id": "uuid",
  "name": "Production DB",
  "slug": "production-db",
  "host": "host",
  "port": 5432,
  "database": "db",
  "pg_version": "PostgreSQL 16.1",
  "cloud_provider": "neon",
  "status": "active",
  "last_connected_at": "2025-01-01T12:00:00Z",
  "keep_alive_enabled": false,
  "keep_alive_interval_seconds": 300,
  "capabilities": { ... },
  "created_at": "2025-01-01T12:00:00Z"
}
```

**Errors**
| Status | When |
|--------|------|
| 403 | `keep_alive_enabled: true` on explorer/free tier |
| 409 | Duplicate name or same host:port:database in workspace |
| 422 | Invalid PostgreSQL URL format |
| 422 | Connection test failed (DB unreachable, bad credentials) |

---

## GET /connections

List all connections in the active workspace.

**Query params:** `limit` (default 50), `offset` (default 0)

**Success 200**
```json
{
  "items": [ { ...ConnectionResponse }, ... ],
  "total": 12,
  "limit": 50,
  "offset": 0
}
```

---

## GET /connections/{connection_id}

Get a single connection.

**Success 200** → `ConnectionResponse`

**Errors**
| Status | When |
|--------|------|
| 404 | Not found or not in workspace |

---

## PATCH /connections/{connection_id}

Update name or keep-alive settings.

**Request** (all fields optional)
```json
{
  "name": "New Name",
  "keep_alive_enabled": true,
  "keep_alive_interval_seconds": 300
}
```

**Success 200** → `ConnectionResponse`

**Errors**
| Status | When |
|--------|------|
| 403 | Attempting to enable keep-alive on free tier |
| 409 | Name collision in workspace |

---

## DELETE /connections/{connection_id}

Soft-delete a connection and cryptographically scrub the stored URL.

**Success 204** (no body)

**Notes**
- `encrypted_url` is overwritten with `SCRUBBED_ON_DELETE` — credential never retrievable
- Redis cache for this connection is invalidated immediately

---

## POST /connections/{connection_id}/ping

Manual keep-alive ping. Fires `SELECT 1` and updates connection status.

**Success 200**
```json
{
  "success": true,
  "message": "Database is alive."
}
```

```json
{
  "success": false,
  "message": "Ping failed. Database may be sleeping."
}
```

---

## POST /connections/{connection_id}/heartbeat

Ephemeral UI heartbeat — keeps cloud databases awake while user is active. Returns instantly (202), fires ping in background.

**Success 202**
```json
{ "status": "acknowledged" }
```

**Notes**
- Uses Redis cache to avoid Fernet decryption overhead on every pulse
- Cache TTL: 5 minutes — covers the 4-minute frontend polling cycle
- Call this when the browser tab becomes visible (Page Visibility API)

---

## POST /connections/{connection_id}/refresh

Re-test the connection and update stored metadata.

**Success 200** → `ConnectionResponse` with updated `pg_version`, `capabilities`, `cloud_provider`

**Notes**
- Useful after enabling extensions or upgrading the DB
- Splits into discrete DB transactions to protect connection pool

---

---

# SCHEMA — EDITOR

Base: `/api/v1/schema`  
All DDL endpoints support `dry_run: true` to preview SQL without executing.  
Destructive operations (DROP TABLE/COLUMN/INDEX/CONSTRAINT/ENUM) use a two-phase confirmation pattern.

## Two-Phase Confirmation Pattern

**Phase 1 — Preview** (`confirmed: false`):
```json
{
  "sql": ["DROP TABLE \"public\".\"users\";"],
  "dry_run": true,
  "requires_confirmation": true,
  "confirm_token": "abc123...",
  "message": "This is a destructive operation. Review the SQL above, then re-submit with confirmed=true and the confirm_token to execute. Token expires in 15 minutes.",
  "extensions_required": []
}
```

**Phase 2 — Execute** (`confirmed: true`):
Supply `confirm_token` from Phase 1. Token is single-use with 15-minute TTL.

```json
{
  "sql": ["DROP TABLE \"public\".\"users\";"],
  "dry_run": false,
  "error": null,
  "requires_confirmation": false,
  "confirm_token": null
}
```

---

## GET /schema/column-types

Static catalogue of all supported PostgreSQL column types.

**Success 200**
```json
{
  "column_types": [
    {
      "type": "UUID",
      "name": "uuid",
      "requires_extension": null,
      "smart_defaults": [
        { "label": "Auto Generate (UUID4)", "value": "auto_uuid" },
        { "label": "Auto Generate (UUID7 — time-ordered)", "value": "auto_uuidv7" }
      ]
    },
    {
      "type": "VECTOR",
      "name": "vector",
      "requires_extension": "vector",
      "vector_dimension_presets": {
        "openai_small": 1536,
        "openai_large": 3072
      },
      "vector_dimensions_min": 1,
      "vector_dimensions_max": 16000,
      "note": "Requires pgvector extension..."
    }
    ...
  ]
}
```

---

## GET /schema/index-methods

Static catalogue of all supported index access methods.

**Success 200**
```json
{
  "index_methods": [
    {
      "method": "btree",
      "requires_extension": null,
      "description": "Default B-tree index. Best for equality and range queries.",
      "with_options": []
    },
    {
      "method": "hnsw",
      "requires_extension": "vector",
      "description": "Approximate nearest-neighbour via HNSW...",
      "with_options": ["vector_m", "vector_ef_construction"]
    }
  ]
}
```

---

## GET /schema/{connection_id}

Full structural snapshot of the database.

**Query:** `schema_name` (default `public`)

**Success 200** → `SchemaSnapshot`
```json
{
  "database": "mydb",
  "pg_version": "PostgreSQL 16.1",
  "schemas": ["public", "auth"],
  "tables": [
    {
      "name": "users",
      "schema": "public",
      "kind": "table",
      "columns": [...],
      "primary_key": ["id"],
      "foreign_keys": [...],
      "indexes": [...],
      "check_constraints": [...],
      "row_count_estimate": 12500,
      "comment": null
    }
  ],
  "enums": [...],
  "sequences": [...],
  "extensions": [...]
}
```

**Warning:** Do not poll this endpoint. Use `schema_changed` WebSocket events to know when to refetch, then debounce by 250ms.

---

## GET /schema/{connection_id}/tables

Blueprint-only table list. Single `pg_class` query — returns in <5ms regardless of DB size.

**Query:** `schema_name` (default `public`)

**Success 200**
```json
{
  "tables": [
    {
      "name": "users",
      "schema": "public",
      "kind": "table",
      "row_count_estimate": 12500,
      "comment": null
    }
  ],
  "total": 45
}
```

**Critical UI contract:**
- `column_count` is intentionally absent — render sidebar fully collapsed
- Do **not** fire per-table follow-up requests on initial load
- Call `/tables/{table_name}` only when user explicitly expands a table

---

## GET /schema/{connection_id}/tables/{table_name}

Full detail for a single table including all columns, indexes, foreign keys, constraints.

**Query:** `schema_name` (default `public`)

**Success 200** → `TableInfo` (same as single table in snapshot)

---

## POST /schema/{connection_id}/tables

Create a new table.

**Request**
```json
{
  "table_name": "orders",
  "schema_name": "public",
  "columns": [
    {
      "name": "id",
      "data_type": "UUID",
      "nullable": false,
      "default": "auto_uuid",
      "primary_key": true
    },
    {
      "name": "amount",
      "data_type": "NUMERIC",
      "nullable": false,
      "check": { "operator": ">=", "value": 0 }
    },
    {
      "name": "embedding",
      "data_type": "VECTOR",
      "vector_dimensions": 1536,
      "nullable": true
    }
  ],
  "composite_pk": [],
  "if_not_exists": false,
  "dry_run": false
}
```

**Success 200** → `SqlPreviewResponse`

**Errors**
| Status | When |
|--------|------|
| 400 | Invalid default expression, extension not installed, check constraint violation |
| 403 | Read-only connection, or table limit reached for tier |

---

## PATCH /schema/{connection_id}/tables/{table_name}/rename

**Request**
```json
{
  "new_name": "orders_v2",
  "schema_name": "public",
  "dry_run": false
}
```

**Success 200** → `SqlPreviewResponse`

---

## DELETE /schema/{connection_id}/tables/{table_name}

Two-phase destructive operation.

**Query params:** `schema_name`, `cascade` (bool), `dry_run`, `confirmed`, `confirm_token`

**Phase 1** (`confirmed=false`): Returns preview + `confirm_token`  
**Phase 2** (`confirmed=true`): Executes with `confirm_token`

---

## POST /schema/{connection_id}/columns

Add a column.

**Request**
```json
{
  "table_name": "orders",
  "schema_name": "public",
  "column": {
    "name": "status",
    "data_type": "TEXT",
    "nullable": false,
    "default": "'pending'"
  },
  "dry_run": false
}
```

---

## PATCH /schema/{connection_id}/columns

Alter a column (rename, retype, set/drop nullable, set/drop default).

**Request**
```json
{
  "table_name": "orders",
  "column_name": "status",
  "schema_name": "public",
  "new_name": "order_status",
  "new_type": "VARCHAR(50)",
  "set_nullable": true,
  "set_default": "'active'",
  "drop_default": false,
  "dry_run": false
}
```

All fields except `table_name`, `column_name`, `schema_name` are optional.

---

## DELETE /schema/{connection_id}/columns

Two-phase drop column.

**Request body**
```json
{
  "table_name": "orders",
  "column_name": "legacy_field",
  "schema_name": "public",
  "cascade": false,
  "dry_run": false,
  "confirmed": false,
  "confirm_token": null
}
```

---

## POST /schema/{connection_id}/indexes

Create an index.

**Request**
```json
{
  "table_name": "orders",
  "schema_name": "public",
  "index": {
    "name": "idx_orders_user_id",
    "columns": ["user_id"],
    "unique": false,
    "method": "btree",
    "predicate": null
  },
  "dry_run": false,
  "concurrently": false
}
```

**Notes**
- `concurrently: true` with `dry_run: false` dispatches to Celery background worker — returns 200 with message immediately, broadcasts `schema_changed` via WebSocket when done
- `concurrently: true` is stripped during dry_run (can't run CONCURRENTLY in a transaction)

For `hnsw` method, include vector params:
```json
{
  "method": "hnsw",
  "vector_m": 16,
  "vector_ef_construction": 64
}
```

---

## DELETE /schema/{connection_id}/indexes/{index_name}

Two-phase drop index.

**Query params:** `schema_name`, `dry_run`, `confirmed`, `confirm_token`

---

## POST /schema/{connection_id}/constraints/fk

Add a foreign key constraint.

**Request**
```json
{
  "table": "orders",
  "name": "fk_orders_user",
  "columns": ["user_id"],
  "ref_table": "users",
  "ref_columns": ["id"],
  "on_delete": "CASCADE",
  "on_update": "NO ACTION",
  "schema_name": "public",
  "ref_schema": "public",
  "dry_run": false
}
```

`on_delete` / `on_update`: `NO ACTION | RESTRICT | CASCADE | SET NULL | SET DEFAULT`

---

## POST /schema/{connection_id}/constraints/check

Add a check constraint (structured, not raw SQL).

**Request**
```json
{
  "table": "products",
  "name": "chk_price_positive",
  "column_name": "price",
  "constraint": {
    "operator": ">=",
    "value": 0
  },
  "schema_name": "public",
  "dry_run": false
}
```

Valid operators: `> | < | >= | <= | = | != | IS NOT NULL | IS NULL`  
`IS NOT NULL` / `IS NULL` operators must have `value: null`.

---

## POST /schema/{connection_id}/constraints/unique

Add a unique constraint.

**Request**
```json
{
  "table": "users",
  "name": "uq_users_email",
  "columns": ["email"],
  "schema_name": "public",
  "dry_run": false
}
```

---

## DELETE /schema/{connection_id}/constraints/{constraint_name}

Two-phase drop constraint.

**Request body**
```json
{
  "table": "users",
  "schema_name": "public",
  "cascade": false,
  "dry_run": false,
  "confirmed": false,
  "confirm_token": null
}
```

---

## GET /schema/{connection_id}/enums

Targeted enum listing via `pg_type`. Returns in <5ms.

**Query:** `schema_name`

**Success 200**
```json
{
  "enums": [
    { "name": "order_status", "schema": "public", "values": ["pending", "paid", "cancelled"] }
  ],
  "total": 1
}
```

---

## POST /schema/{connection_id}/enums

Create an enum type.

**Request**
```json
{
  "name": "order_status",
  "values": ["pending", "paid", "cancelled", "refunded"],
  "schema_name": "public",
  "dry_run": false
}
```

---

## POST /schema/{connection_id}/enums/{enum_name}/values

Add a value to an enum.

**Request**
```json
{
  "value": "disputed",
  "after": "paid",
  "before": null,
  "schema_name": "public",
  "dry_run": false
}
```

`after` and `before` are mutually exclusive.

---

## PATCH /schema/{connection_id}/enums/{enum_name}/values

Rename an enum value.

**Request**
```json
{
  "old_value": "cancelled",
  "new_value": "canceled",
  "schema_name": "public",
  "dry_run": false
}
```

---

## DELETE /schema/{connection_id}/enums/{enum_name}

Two-phase drop enum.

**Request body**
```json
{
  "schema_name": "public",
  "cascade": false,
  "dry_run": false,
  "confirmed": false,
  "confirm_token": null
}
```

---

## PUT /schema/{connection_id}/tables/{table_name}/comment

Set or clear a table comment.

**Request**
```json
{
  "comment": "Stores customer orders",
  "schema_name": "public",
  "dry_run": false
}
```

Pass `"comment": null` to clear.

---

## PUT /schema/{connection_id}/tables/{table_name}/columns/{column_name}/comment

Set or clear a column comment.

**Request** same shape as table comment above.

---

## POST /schema/diff

**Requires auth. 202 Accepted — async job.**

Compare two live connections. Returns a job ID for polling.

**Request**
```json
{
  "source_connection_id": "uuid",
  "target_connection_id": "uuid",
  "schema_name": "public"
}
```

**Success 202** → `DiffJobResponse`
```json
{
  "job_id": "uuid",
  "status": "PENDING",
  "result": null,
  "error": null
}
```

**Notes**
- Rate limited dynamically by tier: explorer = 5/min, builder/team = 20/min, mega_team/enterprise = 60/min
- If 429 received and user is on free tier, show upgrade CTA
- Do NOT poll this endpoint — use `GET /schema/diff/{job_id}/status`

---

## GET /schema/diff/{job_id}/status

Poll for diff job result.

**Success 200** → `DiffJobResponse`
```json
{
  "job_id": "uuid",
  "status": "COMPLETED",
  "result": [
    {
      "kind": "column_added",
      "object_type": "column",
      "object_name": "phone",
      "table_name": "users",
      "detail": null,
      "is_destructive": false,
      "sql": "ALTER TABLE \"public\".\"users\" ADD COLUMN \"phone\" TEXT;"
    }
  ],
  "error": null
}
```

**Status values:** `PENDING | PROCESSING | COMPLETED | TIMEOUT | FAILED`

---

---

# SCHEMA — INTELLIGENCE

---

## POST /schema/{connection_id}/diff

Direct live-to-live diff (synchronous, blocks on migra subprocess).

**Request**
```json
{
  "target_connection_id": "uuid",
  "source_label": "staging",
  "target_label": "production",
  "schema_name": "public"
}
```

**Success 200**
```json
{
  "source_label": "staging",
  "target_label": "production",
  "changes": [...],
  "sql": "ALTER TABLE ...",
  "has_destructive_changes": true,
  "summary": "3 changes: 1 column added, 1 column dropped, 1 index added. ⚠ Contains destructive changes.",
  "diff_source": "live",
  "error": null
}
```

---

## POST /schema/{connection_id}/diff-against-sql

**Async — returns job ID.**

Diff live DB against raw SQL schema text.

**Request**
```json
{
  "schema_sql": "CREATE TABLE users (id UUID PRIMARY KEY, email TEXT NOT NULL);",
  "live_label": "production",
  "sql_label": "baseline schema",
  "schema_name": "public"
}
```

**Success 202** → `DiffJobResponse`

---

## POST /schema/{connection_id}/diff-against-calyph

**Async — multipart form. Returns job ID.**

Diff live DB against a `.calyph.gz` backup file.

**Form fields:** `backup_file` (file), `live_label`, `calyph_label`, `schema_name`

**Success 202** → `DiffJobResponse`

---

## GET /schema/{connection_id}/export

Stream the full schema as SQL. Returns `application/sql` — not JSON.

**Query:** `schema_name`

**Success 200** → Streaming SQL text

**Response headers carry metadata:**
```
Content-Disposition: attachment; filename="schema_mydb_public.sql"
X-Export-Database: mydb
X-Export-Stats-Tables: 24
X-Export-Stats-Views: 3
X-Export-Stats-MatViews: 1
X-Export-Stats-Enums: 5
```

**UI note:** Use `response.blob()` or `response.text()`, not `response.json()`.

---

## GET /schema/{connection_id}/tables/{table_name}/export

Export DDL for a single table as structured JSON.

**Query params:** `schema_name`, `include_indexes` (bool), `include_constraints` (bool), `include_drop` (bool)

**Success 200**
```json
{
  "table": "users",
  "schema": "public",
  "kind": "table",
  "row_count_estimate": 12500,
  "sql": "CREATE TABLE IF NOT EXISTS ...",
  "columns": [...],
  "primary_key": ["id"],
  "indexes": [...],
  "foreign_keys": [...],
  "check_constraints": [...],
  "unique_constraints": [...]
}
```

---

## POST /schema/{connection_id}/snapshot

Capture a schema snapshot before making visual edits.

**Query:** `schema_name`

**Success 200**
```json
{
  "snapshot_id": "uuid",
  "captured_at": "2025-01-01T12:00:00Z",
  "table_count": 24,
  "redis_available": true
}
```

**Notes**
- Call this before any `create/alter` operations
- `snapshot_id` expires in 2 hours
- `redis_available: false` means snapshot could not be stored — use manual migration workflow

---

## POST /schema/{connection_id}/auto-migrate

Generate a migration from the diff between snapshot and current live schema.

**Request**
```json
{
  "snapshot_id": "uuid-from-snapshot",
  "label": "add_phone_column",
  "schema_name": "public"
}
```

**Success 200**
```json
{
  "created": true,
  "migration_id": "uuid",
  "version": "20250101_120000",
  "label": "add_phone_column",
  "up_sql": "ALTER TABLE ...",
  "down_sql": "ALTER TABLE ...",
  "changes": [...],
  "message": "Migration 20250101_120000 created with 1 change(s)."
}
```

Or if no changes detected:
```json
{
  "created": false,
  "message": "No schema changes detected since snapshot."
}
```

---

## POST /schema/{connection_id}/history-diff

Diff schema between two migration history points.

**Request**
```json
{
  "from_order_index": 5,
  "to_order_index": 12,
  "semantic": false,
  "scratch_url": null
}
```

Use `from_version`/`to_version` strings alternatively. `from_order_index`/`to_order_index` are preferred (stable).

**Success 200**
```json
{
  "from_version": "20250101_100000",
  "to_version": "20250101_150000",
  "migration_count": 7,
  "changes": [...],
  "up_sql": "...",
  "down_sql": "...",
  "has_destructive_changes": false,
  "summary": "7 changes from ... → ..."
}
```

For `semantic: true`, also pass `scratch_url` (PostgreSQL URL for ephemeral schema replay). Dispatches to Celery.

---

---

# MIGRATIONS

Base: `/api/v1/migrations/{connection_id}`

---

## GET /migrations/{connection_id}

List migrations for a connection.

**Query:** `applied` (bool, optional), `limit` (max 500), `offset`

**Success 200** → Array of `MigrationResponse`
```json
[
  {
    "id": "uuid",
    "connection_id": "uuid",
    "version": "20250101_120000",
    "label": "add_phone_column",
    "checksum": "sha256hex",
    "up_sql": "ALTER TABLE...",
    "down_sql": "ALTER TABLE...",
    "applied": false,
    "applied_at": null,
    "rolled_back_at": null,
    "error": null,
    "order_index": 14,
    "generated_by": "auto",
    "syntax_valid": true,
    "has_conflict": false,
    "conflict_report": null,
    "created_at": "2025-01-01T12:00:00Z"
  }
]
```

---

## GET /migrations/{connection_id}/conflicts

Get a consolidated conflict analysis for all pending migrations.

**Success 200**
```json
{
  "pending_count": 3,
  "conflicted_count": 1,
  "has_divergent_heads": false,
  "divergent_head_versions": [],
  "conflicts": [
    {
      "migration_id": "uuid",
      "migration_version": "20250101_120000",
      "migration_label": "add_column",
      "blocker_id": "uuid",
      "blocker_version": "20250101_110000",
      "conflict_type": "same_object",
      "affected_objects": ["users"],
      "description": "Both migrations modify: users. ..."
    }
  ],
  "resolution_options": ["accept", "rebase", "skip", "squash"],
  "summary": "1 of 3 pending migration(s) have conflicts."
}
```

---

## POST /migrations/{connection_id}

Create a migration record.

**Request**
```json
{
  "label": "add_phone_to_users",
  "up_sql": "ALTER TABLE users ADD COLUMN phone TEXT;",
  "down_sql": "ALTER TABLE users DROP COLUMN phone;",
  "generated_by": "manual",
  "skip_validation": false,
  "skip_conflict_check": false
}
```

`generated_by` values: `manual | diff | ai | auto | restore`

**Success 201** → `MigrationResponse`

**Notes**
- SQL is dry-run validated against the live DB before storage (pass `skip_validation: true` for migrations that reference objects created by earlier pending migrations)
- `has_conflict: true` if any pending migration touches the same objects — apply will be blocked until resolved
- `syntax_valid: false` blocks apply permanently — delete and recreate with fixed SQL

**Errors**
| Status | When |
|--------|------|
| 403 | Read-only connection (`code: "INSUFFICIENT_PRIVILEGES"`) |

---

## GET /migrations/{connection_id}/{migration_id}

Get a single migration.

**Success 200** → `MigrationResponse`

---

## DELETE /migrations/{connection_id}/{migration_id}

Delete an unapplied migration.

**Success 204**

**Errors**
| Status | When |
|--------|------|
| 400 | Migration is already applied — rollback first |
| 404 | Not found |

---

## POST /migrations/{connection_id}/{migration_id}/apply

Apply a single migration.

**Request**
```json
{
  "force_apply": false
}
```

**Success 200** → `MigrationResponse` with `applied: true`

**Notes**
- Fails if `syntax_valid: false` (not retryable — must delete and recreate)
- Fails if `has_conflict: true` and `force_apply: false` — resolve first or use `force_apply: true`
- `lock_timeout: 2000ms`, `statement_timeout: 30000ms` — UI should expect max ~35s response time
- On timeout (30s): `"Migration timed out. DDL must be optimized or batched."`
- On lock timeout: `"Lock acquisition timed out (2s limit). The table is locked by an active transaction."`
- Broadcasts `migration_applied` or `migration_failed` WebSocket event
- Sends in-app notification on both success and failure

**Errors**
| Status | When |
|--------|------|
| 400 | Conflict blocking, syntax invalid, already applied |
| 403 | Insufficient DDL privileges |
| 500 | Migration execution failed |

---

## POST /migrations/{connection_id}/{migration_id}/rollback

Roll back an applied migration.

**Success 200** → `MigrationResponse` with `applied: false`

**Errors**
| Status | When |
|--------|------|
| 400 | Not applied, no down SQL, or restore-type record |
| 403 | Insufficient privileges |

---

## POST /migrations/{connection_id}/{migration_id}/resolve

Resolve a conflict on a pending migration.

**Request**
```json
{
  "strategy": "rebase",
  "target_migration_id": "uuid"
}
```

**Strategies**

| Strategy | Effect | `target_migration_id` |
|----------|--------|----------------------|
| `accept` | Clear conflict flag, allow apply | Not required |
| `rebase` | Move after target migration | Required |
| `skip` | Mark applied without executing SQL | Not required |
| `squash` | Merge SQL into target, delete this record | Required |

**Success 200** → `MigrationResponse`

---

## POST /migrations/{connection_id}/apply-all

Apply all pending migrations in `order_index` order.

**Request**
```json
{ "force_apply": false }
```

**Success 200** → Array of `MigrationResponse`

**Notes**
- If any pending migration has `has_conflict: true`, stops and returns 400 listing conflicted versions unless `force_apply: true`
- Each applied migration broadcasts `migration_applied` WebSocket event

---

## GET /migrations/{connection_id}/{migration_id}/export

Export as Alembic-compatible Python file.

**Success 200**
```json
{
  "filename": "20250101_120000_add_phone_to_users.py",
  "content": "\"\"\"...\"\"\"\nfrom alembic import op\n..."
}
```

---

---

# TABLES

Base: `/api/v1/tables/{connection_id}`

## Identifier Rules

All table names, schema names, and column names in paths and query parameters must match `^[a-zA-Z0-9_]+$` — alphanumeric plus underscores only. Double quotes, spaces, dashes rejected at boundary.

---

## GET /tables/{connection_id}

List all tables in the schema with size and row estimates.

**Query:** `schema_name` (default `public`)

**Success 200**
```json
{
  "tables": [
    {
      "table_name": "users",
      "table_type": "BASE TABLE",
      "size": "4096 kB",
      "row_estimate": 12500,
      "column_count": 8
    }
  ]
}
```

---

## POST /tables/{connection_id}/{table_name}/rows/query

Fetch paginated rows with filtering and sorting.

**Request**
```json
{
  "filters": [
    { "column": "status", "operator": "eq", "value": "active" },
    { "column": "created_at", "operator": "gte", "value": "2025-01-01" }
  ],
  "sort": [
    { "column": "created_at", "direction": "desc" }
  ],
  "limit": 100,
  "offset": 0,
  "columns": ["id", "email", "status"]
}
```

**Filter operators:** `eq | neq | gt | gte | lt | lte | like | ilike | is_null | is_not_null | in`

For `in` operator, `value` must be an array: `{ "operator": "in", "value": ["a", "b"] }`

**Query:** `schema_name`

**Success 200**
```json
{
  "rows": [{ "id": "uuid", "email": "...", "status": "active" }],
  "total": 12500,
  "columns": ["id", "email", "status"],
  "limit": 100,
  "offset": 0
}
```

---

## GET /tables/{connection_id}/{table_name}/stream

Stream all rows as Server-Sent Events.

**Query:** `schema_name`

**Event stream format:**
```
data: {"chunk": 0, "rows": [{...}, ...], "count": 500}
data: {"chunk": 1, "rows": [{...}, ...], "count": 500}
...
data: {"done": true}
```

Error:
```
data: {"error": "message"}
```

---

## POST /tables/{connection_id}/{table_name}/rows

Insert a single row.

**Request**
```json
{
  "data": {
    "email": "new@example.com",
    "status": "active",
    "created_at": "2025-01-01T12:00:00Z"
  }
}
```

**Query:** `schema_name`

**Success 201** → Full inserted row as JSON object

**Errors**
| Status | Body | Meaning |
|--------|------|---------|
| 409 | `{ "message": "...", "constraint": "uq_users_email", "db_detail": "Key (email)=... already exists." }` | Unique/PK violation |

---

## PATCH /tables/{connection_id}/{table_name}/rows/{pk_value}

Update a single row. Supports optimistic concurrency.

**Query params:** `schema_name`, `pk_column` (default `id`)

**Request**
```json
{
  "data": { "status": "inactive" },
  "row_version": {
    "status": "active",
    "updated_at": "2025-01-01T10:00:00Z"
  }
}
```

`row_version` is the column values your client last read. Omit to skip concurrency check.

**Success 200** → Updated row as JSON object

**Errors**
| Status | Body | Meaning |
|--------|------|---------|
| 404 | — | Row not found |
| 409 | `{ "message": "...", "holder": { "user_id": "...", "user_email": "...", "claimed_at": "..." } }` | Row locked by another user |
| 409 | `{ "message": "...", "conflicts": [{ "column": "status", "expected": "active", "actual": "pending" }] }` | Stale row — data changed since read |

---

## DELETE /tables/{connection_id}/{table_name}/rows/{pk_value}

Two-phase single-row delete.

**Query params:** `schema_name`, `pk_column` (default `id`), `confirmed` (bool), `cascade` (bool)

**Phase 1** (`confirmed=false`):
```json
{
  "confirmed": false,
  "row": { "id": "...", "email": "..." },
  "message": "This will permanently delete 1 row... Re-submit with confirmed=true to proceed."
}
```

**Phase 2** (`confirmed=true`):
```json
{ "confirmed": true, "deleted": true, "row": { ... } }
```

**Errors**
| Status | When |
|--------|------|
| 409 | FK constraint blocks delete (`cascade: false`) — includes `constraint` and `db_detail` |

---

## POST /tables/{connection_id}/{table_name}/rows/bulk-delete

Two-phase bulk delete. Max 1000 rows.

**Request**
```json
{
  "pk_column": "id",
  "pk_values": ["uuid1", "uuid2", "uuid3"],
  "confirmed": false,
  "cascade": false
}
```

**Phase 1** (`confirmed: false`):
```json
{
  "confirmed": false,
  "would_delete": 3,
  "sample_pks": ["uuid1", "uuid2", "uuid3"],
  "message": "This will permanently delete 3 row(s)..."
}
```

**Phase 2** (`confirmed: true`):
```json
{ "confirmed": true, "deleted": 3 }
```

---

## POST /tables/{connection_id}/{table_name}/rows/bulk-update

Two-phase bulk update. Max 500 rows.

**Request**
```json
{
  "pk_column": "id",
  "rows": [
    { "id": "uuid1", "status": "inactive", "__version__": { "status": "active" } },
    { "id": "uuid2", "status": "inactive" }
  ],
  "confirmed": false
}
```

**Phase 1** (`confirmed: false`) — dry run preview:
```json
{
  "confirmed": false,
  "preview": [
    {
      "pk": "uuid1",
      "status": "would_update",
      "current": { "id": "uuid1", "status": "active" },
      "proposed": { "status": "inactive" },
      "changes": { "status": { "from": "active", "to": "inactive" } },
      "lock_holder": null,
      "stale_conflicts": []
    },
    {
      "pk": "uuid2",
      "status": "locked",
      "lock_holder": { "user_id": "...", "user_email": "...", "claimed_at": "..." },
      "stale_conflicts": []
    }
  ],
  "summary": { "would_update": 1, "not_found": 0, "locked": 1, "stale": 0 }
}
```

**Phase 2** (`confirmed: true`):
```json
{
  "updated": 1,
  "results": [
    { "pk": "uuid1", "status": "updated" },
    { "pk": "uuid2", "status": "not_found" }
  ]
}
```

---

## POST /tables/{connection_id}/{table_name}/rows/{pk_value}/undo

Undo the most recent UPDATE for a row (single-level undo via audit log).

**Query params:** `schema_name`, `pk_column`

**Success 200**
```json
{
  "undone": true,
  "pk_column": "id",
  "pk_value": "uuid",
  "table": "users",
  "schema": "public",
  "restored_row": { ... }
}
```

**Errors**
| Status | When |
|--------|------|
| 404 | No undoable audit record for this row |
| 400 | Row deleted, or before snapshot is empty |

---

## GET /tables/{connection_id}/{table_name}/pk

Detect primary key column and list all columns.

**Success 200**
```json
{
  "pk_column": "id",
  "columns": ["id", "email", "status", "created_at"]
}
```

---

## POST /tables/{connection_id}/{table_name}/rows/{pk_value}/lock

Claim row editing intent. Prevents collisions on concurrent edits.

**Query:** `schema_name`

**Success 200**
```json
{
  "conflict": false,
  "holder": { "user_id": "...", "user_email": "...", "claimed_at": "..." },
  "lock_key": "calyphant:row_lock:...",
  "ttl": 30,
  "redis_available": true
}
```

**Errors**
| Status | Body | When |
|--------|------|------|
| 409 | `{ "message": "Row is currently being edited by user@example.com.", "holder": {...}, "ttl": 24 }` | Another user has claimed this row |
| 429 | `{ "detail": "You have reached the maximum limit of 50 concurrent row locks..." }` | DoS protection triggered |

**Notes**
- TTL: 30 seconds — client must call renew endpoint every ~15s while editing dialog is open
- Redis unavailable → returns `conflict: false, redis_available: false` (fail-open, DB lock remains authoritative)

---

## DELETE /tables/{connection_id}/{table_name}/rows/{pk_value}/lock

Release editing intent.

**Query:** `schema_name`

**Success 200**
```json
{ "released": true }
```

---

## PUT /tables/{connection_id}/{table_name}/rows/{pk_value}/lock

Renew/heartbeat an existing lock claim.

**Query:** `schema_name`

**Success 200**
```json
{ "renewed": true }
```

---

## GET /tables/{connection_id}/{table_name}/locks

List all active row locks for a table.

**Query:** `schema_name`

**Success 200**
```json
{
  "locks": [
    {
      "user_id": "uuid",
      "user_email": "user@example.com",
      "claimed_at": "2025-01-01T12:00:00Z",
      "pk_value": "uuid-of-locked-row",
      "ttl": 22
    }
  ]
}
```

---

## POST /tables/{connection_id}/import/init

Initialize a chunked import session. Must be called before sending chunks.

**Request**
```json
{
  "table_name": "orders",
  "schema_name": "public",
  "columns": ["id", "user_id", "amount", "status"],
  "total_expected_rows": 50000
}
```

**Success 200**
```json
{
  "import_session_id": "uuid",
  "chunk_size_limit": 5000,
  "status": "ready_for_chunks"
}
```

**Notes**
- Validates table + columns exist in DB
- Returns column types for client-side coercion awareness
- Session TTL: 1 hour

**Errors**
| Status | When |
|--------|------|
| 404 | Table not found — create it first |
| 400 | Column in request doesn't exist in table |

---

## POST /tables/{connection_id}/import/chunk

Ingest up to 5,000 rows. Executes `executemany` in a single transaction.

**Request**
```json
{
  "import_session_id": "uuid",
  "chunk_index": 0,
  "rows": [
    { "id": "uuid1", "user_id": "uuid2", "amount": "99.99", "status": "pending" },
    ...
  ]
}
```

**Success 202**
```json
{
  "chunk_index": 0,
  "inserted": 5000,
  "status": "accepted"
}
```

**Errors**
| Status | When |
|--------|------|
| 400 | Data type coercion error — includes row index |
| 402 | Tier row limit reached — halt, show how many were imported, prompt upgrade |
| 404 | Session expired |
| 403 | Session belongs to different connection/workspace |

---

## GET /tables/{connection_id}/{table_name}/export/csv

Stream table as CSV. Returns `text/csv`.

**Query:** `schema_name`, `limit` (max 500,000)

**Response:** CSV stream with `Content-Disposition: attachment; filename="tablename.csv"`

---

## GET /tables/{connection_id}/{table_name}/export/json

Stream table as JSON array. Returns `application/json`.

**Query:** `schema_name`, `limit` (max 500,000)

---

---

# QUERY

Base: `/api/v1/query/{connection_id}`

---

## POST /query/{connection_id}/execute

Execute SQL and return results.

**Request**
```json
{
  "sql": "SELECT * FROM users WHERE status = 'active'",
  "requested_limit": 1000
}
```

**Success 200**
```json
{
  "columns": ["id", "email", "status", "created_at"],
  "rows": [{ "id": "...", "email": "...", "status": "active", "created_at": "..." }],
  "row_count": 1000,
  "truncated": true,
  "duration_ms": 45,
  "error": null
}
```

`truncated: true` means more rows exist but were cut off at your tier's `max_rows` limit.

**Errors returned in body, not HTTP status:**
```json
{
  "columns": [],
  "rows": [],
  "row_count": 0,
  "truncated": false,
  "duration_ms": 30012,
  "error": "Query exceeded the 30.0s timeout and was cancelled by the server. Reduce query complexity or increase the timeout limit."
}
```

**Notes**
- Timeout is server-enforced from your tier's `query_timeout_seconds`
- Abusive users (20+ timeouts/hour) are automatically flagged → 5s/100 row penalty box
- Query history recorded in background (non-blocking)
- DBA commands (VACUUM, REINDEX) work — no transaction wrapper

---

## POST /query/{connection_id}/stream

Stream large query results as Server-Sent Events.

**Request**
```json
{
  "sql": "SELECT * FROM large_table",
  "chunk_size": 500
}
```

**Event stream:**
```
: [4096 bytes of whitespace — proxy flush signal]

data: {"type": "meta", "pid": 12345}

data: {"type": "chunk", "chunk": 0, "columns": ["id", "name"], "rows": [{...}], "count": 500}

data: {"type": "chunk", "chunk": 1, "rows": [{...}], "count": 500}

data: {"type": "done"}
```

On error:
```
data: {"type": "error", "error": "Query timed out..."}
```

**Notes**
- PID from `meta` event can be used to cancel via `/cancel` endpoint
- Timeout is server-enforced from tier physics
- Server polls `request.is_disconnected()` — sends pg_cancel_backend on client disconnect
- Headers disable all proxy/CDN buffering: `X-Accel-Buffering: no`, `Cache-Control: no-cache`

---

## POST /query/{connection_id}/cancel

Cancel a running query by PostgreSQL backend PID.

**Request**
```json
{ "pid": 12345 }
```

**Success 200**
```json
{
  "cancelled": true,
  "pid": 12345,
  "message": "Cancellation signal sent to backend PID 12345."
}
```

Or if PID already finished:
```json
{
  "cancelled": false,
  "pid": 12345,
  "message": "Backend PID 12345 not found or already finished..."
}
```

---

## POST /query/{connection_id}/explain

Run EXPLAIN or EXPLAIN ANALYZE.

**Request**
```json
{
  "sql": "SELECT * FROM orders WHERE user_id = $1",
  "analyze": false,
  "buffers": false
}
```

**Success 200**
```json
{
  "plan": [ { "Plan": { "Node Type": "Seq Scan", ... } } ],
  "text_plan": "Seq Scan on orders  (cost=0.00..42.50 rows=500 width=64)",
  "analyzed": false
}
```

**Notes**
- `analyze: true` executes the query but rolls back (so data is not mutated)
- `buffers: true` only effective with `analyze: true`
- Timeout from tier physics applies

---

## POST /query/{connection_id}/describe

Return column type metadata for a SELECT without executing it.

**Request**
```json
{ "sql": "SELECT id, amount * 1.1 as adjusted, created_at FROM orders" }
```

**Success 200**
```json
{
  "columns": [
    { "name": "id", "pg_type": "uuid", "kind": "categorical", "nullable": true },
    { "name": "adjusted", "pg_type": "numeric", "kind": "numeric", "nullable": true },
    { "name": "created_at", "pg_type": "timestamptz", "kind": "temporal", "nullable": true }
  ]
}
```

`kind`: `numeric | temporal | categorical`  
Used by the frontend chart feature.

---

## GET /query/{connection_id}/history

List query execution history for the current user.

**Query:** `limit` (max 200), `offset`

**Success 200**
```json
{
  "history": [
    {
      "id": "uuid",
      "sql": "SELECT * FROM users...",
      "duration_ms": 45,
      "row_count": 100,
      "error": null,
      "workspace_id": "uuid",
      "executed_at": "2025-01-01T12:00:00Z"
    }
  ]
}
```

---

## DELETE /query/{connection_id}/history

Clear all history for this connection/user.

**Success 204**

---

## GET /query/{connection_id}/saved

List saved queries for this connection in the workspace.

**Success 200**
```json
{
  "saved": [
    {
      "id": "uuid",
      "name": "Monthly Revenue",
      "description": "...",
      "sql": "SELECT ...",
      "tags": ["reporting", "finance"],
      "is_public": false,
      "workspace_id": "uuid",
      "created_at": "..."
    }
  ]
}
```

---

## POST /query/{connection_id}/saved

Save a named query.

**Request**
```json
{
  "name": "Monthly Revenue",
  "sql": "SELECT ...",
  "description": "Monthly revenue rollup",
  "tags": ["reporting"],
  "is_public": false
}
```

**Success 201**
```json
{ "id": "uuid", "name": "Monthly Revenue", "workspace_id": "uuid" }
```

---

## DELETE /query/{connection_id}/saved/{query_id}

Delete a saved query.

**Success 204**

---

---

# EXTENSIONS

Base: `/api/v1/extensions/{connection_id}`

---

## GET /extensions/{connection_id}

List all available extensions with installed status and curated metadata.

**Success 200**
```json
{
  "extensions": [
    {
      "name": "vector",
      "default_version": "0.7.0",
      "installed_version": "0.7.0",
      "installed": true,
      "display_name": "pgvector",
      "description": "Open-source vector similarity search for PostgreSQL.",
      "category": "ai",
      "requires_superuser": false,
      "docs_url": "https://github.com/pgvector/pgvector",
      "is_curated": true
    },
    {
      "name": "some_obscure_ext",
      "installed": true,
      "category": "other",
      "is_curated": false
    }
  ],
  "installed_count": 5,
  "total_available": 47
}
```

**Notes**
- Returns instantly — metadata is statically known for top 99% of extensions
- Unknown installed extensions trigger silent background enrichment (Celery) — no spinners needed
- Uncurated extensions show `category: "other"` and `docs_url: null` — render gracefully

---

## GET /extensions/{connection_id}/installed

Only installed extensions.

**Success 200**
```json
{
  "extensions": [...],
  "count": 5
}
```

---

## GET /extensions/{connection_id}/{extension_name}

Single extension detail + status.

**Success 200** → Same shape as single item in list

**Errors**
| Status | When |
|--------|------|
| 404 | Extension not available on this DB server |

---

## POST /extensions/{connection_id}/enable

Install an extension.

**Request**
```json
{
  "name": "vector",
  "schema_name": "public"
}
```

`name` must match `^[\w\-]+$`, `schema_name` must match `^[a-zA-Z_][a-zA-Z0-9_]*$`

**Success 201** → Extension detail object

**Errors**
| Status | When |
|--------|------|
| 400 | Insufficient privileges — extension requires superuser |
| 400 | Extension not available on this PostgreSQL server |

---

## DELETE /extensions/{connection_id}/{extension_name}

Remove an extension.

**Request body**
```json
{ "cascade": false }
```

**Success 200**
```json
{ "message": "Extension 'vector' removed." }
```

**Errors**
| Status | When |
|--------|------|
| 400 | Dependent objects exist — set `cascade: true` to force |
| 400 | Insufficient privileges |

**Notes**
- `cascade: false` (default): fails with 400 if objects depend on the extension
- UI should show "Extension is in use. Force remove?" only after receiving this error

---

---

# BACKUPS

Base: `/api/v1/backups/{connection_id}`

## Backup formats
- `calyph` — Calyphant's native format. Gzip-compressed JSONL with embedded DDL, checksum-verified, multi-part for large DBs. Self-contained and independently inspectable per-part.
- `sql` — Standard `pg_dump --schema-only` or full SQL output.

---

## GET /backups/{connection_id}

List backups for a connection.

**Success 200**
```json
{
  "backups": [
    {
      "id": "uuid",
      "label": "pre-migration-2025-01-01",
      "format": "calyph",
      "status": "completed",
      "size_bytes": 2097152,
      "part_count": 1,
      "total_rows": null,
      "schema_version": "20250101_120000",
      "schema_order_index": 14,
      "error": null,
      "created_at": "2025-01-01T12:00:00Z",
      "completed_at": "2025-01-01T12:01:30Z"
    }
  ]
}
```

**Status values:** `pending | running | completed | failed | restored`

---

## POST /backups/{connection_id}

Trigger a backup. Returns immediately (202) — work dispatched to Celery.

**Request**
```json
{
  "label": "pre-migration-2025-01-01",
  "format": "calyph",
  "schema_only": false
}
```

**Success 202**
```json
{
  "id": "uuid",
  "status": "pending",
  "size_bytes": null,
  "part_count": 1,
  "schema_version": "20250101_120000",
  "schema_order_index": 14
}
```

**UI notes:**
- Disable "Trigger Backup" button if most recent backup has status `pending` or `running`
- If 429: another DB in workspace is backing up — inform user to wait
- If 402: storage limit reached — prompt upgrade or delete old backups

**Errors**
| Status | When |
|--------|------|
| 400 | Invalid format value |
| 402 | Workspace storage limit reached for tier |
| 409 | Another backup already running for this connection |
| 429 | Workspace concurrent backup job limit reached |

---

## POST /backups/{connection_id}/{backup_id}/restore

Two-phase restore. Returns job ID — poll for status.

**Request**
```json
{
  "strategy": null,
  "restore_session_id": null,
  "per_row_overrides": null
}
```

**Phase 1** (`strategy: null`):

**Success 202** → `RestoreJobResponse`
```json
{
  "job_id": "uuid",
  "status": "PENDING",
  "result": null,
  "error": null
}
```

Poll `/backups/restore/{job_id}/status` until `COMPLETED`:
```json
{
  "phase": 1,
  "restore_session_id": "uuid",
  "has_conflicts": true,
  "conflict_report": {
    "users": { "new_rows": 100, "conflicting_count": 5, "conflicting_pks": ["uuid1", ...] }
  },
  "message": "Conflicts detected. Choose a strategy and re-submit..."
}
```

**Phase 2** — with strategy:
```json
{
  "strategy": "skip",
  "restore_session_id": "uuid-from-phase-1",
  "per_row_overrides": null
}
```

**Strategy values:**
| Strategy | Effect |
|----------|--------|
| `skip` | Keep existing rows, skip conflicting imports |
| `overwrite` | UPDATE conflicting rows with backup values |
| `review` | Use `per_row_overrides` to decide per-PK |

`per_row_overrides` format: `{ "table_name": { "pk_value": "skip|overwrite" } }`

**Phase 2 result:**
```json
{
  "phase": 2,
  "strategy": "overwrite",
  "restored_tables": ["users", "orders"],
  "skipped_rows": { "users": 0 },
  "schema_version": "20250101_120000",
  "restore_migration_id": "uuid",
  "audit_warning": false
}
```

`audit_warning: true` means migration record creation failed — restore succeeded but audit trail is incomplete.

**UI notes:**
- Disable "Restore" button if connection has active backup or restore running
- Disable for SQL-format backups if concurrent mutation exists

---

## GET /backups/restore/{job_id}/status

**Success 200** → `RestoreJobResponse`

**Status values:** `PENDING | PROCESSING | COMPLETED | FAILED`

---

## GET /backups/{connection_id}/{backup_id}/download

Get a presigned R2 download URL for a backup part.

**Query:** `part` (default 1)

**Success 200**
```json
{
  "url": "https://r2.../presigned...",
  "expires_in": 3600,
  "part": 1,
  "total_parts": 3
}
```

**Errors**
| Status | When |
|--------|------|
| 402 | Monthly bandwidth limit reached for tier |
| 400 | Requested part number exceeds total_parts |

---

## POST /backups/{connection_id}/diff

Diff the embedded DDL of two `.calyph` backups.

**Request**
```json
{
  "backup_a_id": "uuid",
  "backup_b_id": "uuid"
}
```

**Success 200** → Same shape as schema diff response

---

## DELETE /backups/{connection_id}/{backup_id}

Delete a backup and all its R2 parts.

**Success 204**

---

## POST /backups/{connection_id}/schedule

Create or update a backup schedule.

**Request**
```json
{
  "cron": "0 2 * * *",
  "label_template": "scheduled-{date}",
  "format": "calyph",
  "schema_only": false
}
```

**Success 201**
```json
{
  "id": "uuid",
  "connection_id": "uuid",
  "cron": "0 2 * * *",
  "next_run": "2025-01-02T02:00:00Z",
  "enabled": true
}
```

**Errors**
| Status | When |
|--------|------|
| 400 | Invalid cron expression |
| 400 | Interval too frequent for tier (e.g. minimum 24h on some tiers) |
| 403 | Tier does not support scheduled backups |

**UI notes:**
- Never show schedule builder for free-tier users
- Use dropdowns (Daily / Weekly) rather than raw cron input

---

## GET /backups/{connection_id}/schedule

**Success 200**
```json
{
  "id": "uuid",
  "cron": "0 2 * * *",
  "label_template": "scheduled-{date}",
  "format": "calyph",
  "schema_only": false,
  "enabled": true,
  "next_run": "2025-01-02T02:00:00Z",
  "last_run": "2025-01-01T02:00:00Z",
  "last_backup_id": "uuid"
}
```

**Errors**
| Status | When |
|--------|------|
| 404 | No schedule exists for this connection |

---

## DELETE /backups/{connection_id}/schedule

Disable and delete the schedule.

**Success 204**

---

---

# PUBSUB — WEBSOCKET

## WS /api/v1/teams/workspaces/{workspace_id}/ws

Real-time workspace event stream. Accepts JWT tokens and share link tokens.

**Connection URL:**
```
wss://api.calyphant.com/api/v1/teams/workspaces/{workspace_id}/ws?token=eyJ...
```

---

### Authentication

**Close codes on auth failure:**
| Code | Meaning |
|------|---------|
| 4001 | No token provided |
| 4003 | Token invalid, expired, or access revoked (do NOT reconnect) |

---

### Ping/Pong

Client sends:
```json
{ "type": "ping" }
```

Server responds:
```json
{ "type": "pong" }
```

Server sends `ping` after 30s of silence — client should respond with `pong` to keep connection alive.

---

### Ingress Rate Limit

50 messages burst, refilling at 5/second.

Exceeding this closes the connection with **code 1008 (Policy Violation)**.  
Do NOT reconnect immediately — implement exponential backoff starting at ≥5 seconds.

---

### Server → Client Event Shapes

All events conform to `SignalEvent`:
```json
{
  "event": "event_name",
  "workspace_id": "uuid",
  "entity_id": "optional-string",
  "role": "optional-role-string"
}
```

**Domain events:**

| `event` | `entity_id` | When fired |
|---------|-------------|------------|
| `schema_changed` | — | Table/column/index/enum DDL executed |
| `migration_applied` | — | Migration applied successfully |
| `migration_failed` | — | Migration failed |
| `migration_rolled_back` | — | Migration rolled back |
| `member_joined` | `user_id` | Invite accepted |
| `member_left` | `user_id` | Member removed or left |
| `team_role_changed` | — | Member role updated |
| `workspace_deleted` | — | Workspace soft-deleted |
| `share_link_revoked` | `token` | Share link revoked |
| `row_lock_claimed` | — | User started editing a row |
| `row_lock_released` | — | User finished editing a row |
| `ui_toast` | `user_id` | Toast notification for user |
| `backup_completed` | — | Scheduled backup finished |
| `backup_failed` | — | Scheduled backup failed |

**Kill signals** — server closes specific WebSocket connections:
- `workspace_deleted`: All connections in that workspace receive close code 4003
- `member_left`: The specific user's connections closed with 4003
- `share_link_revoked`: The share link holder's connections closed with 4003

---

### Critical UI Debounce Rule

Upon receiving any `schema_changed` event, the Svelte client **must** debounce its refetch HTTP GET by at least **250ms** to prevent Postgres pool exhaustion. Do not fire immediately.

---

### Cross-Worker Architecture

Events are propagated across all worker processes via Redis pub/sub. Events are buffered (250ms window) and deduplicated in RAM before network flush. Schema churn of 500 updates/second becomes ≤4 batched signals/second.

---

---

# EXPORT — BINARY/CSV DOWNLOAD HANDLER

These endpoints return binary/text streams, not JSON. Use `response.blob()` or pipe directly to file.

## Schema SQL Export
`GET /api/v1/schema/{connection_id}/export`

Content-Type: `application/sql`  
Stats in response headers (`X-Export-Stats-*`).

## Table CSV Export
`GET /api/v1/tables/{connection_id}/{table_name}/export/csv`

Content-Type: `text/csv`  
Content-Disposition: `attachment; filename="tablename.csv"`

## Table JSON Export
`GET /api/v1/tables/{connection_id}/{table_name}/export/json`

Content-Type: `application/json`  
Streaming JSON array.

## Backup Download
`GET /api/v1/backups/{connection_id}/{backup_id}/download`

Returns presigned R2 URL (not the file directly). File is `.calyph.gz` or `.sql.gz`.  
Redirect the browser to the presigned URL for direct download.

---

---

# TEAMS

Base: `/api/v1/teams`

---

## GET /teams/workspaces

List all workspaces the current user belongs to.

**Success 200**
```json
{
  "workspaces": [
    {
      "id": "uuid",
      "name": "Acme Corp",
      "slug": "acme-corp-ab12cd34",
      "subdomain": "acme",
      "billing_tier": "team",
      "role": "owner",
      "created_at": "..."
    }
  ]
}
```

---

## POST /teams/workspaces

Create a new workspace.

**Request**
```json
{ "name": "Acme Corp" }
```

**Success 201**
```json
{
  "id": "uuid",
  "name": "Acme Corp",
  "slug": "acme-corp-ab12cd34",
  "subdomain": null,
  "billing_tier": "explorer"
}
```

---

## DELETE /teams/workspaces/{workspace_id}

Soft-delete workspace (owner only).

**Success 204**

Broadcasts `workspace_deleted` → all connected WebSocket clients receive close code 4003.

**Errors**
| Status | When |
|--------|------|
| 403 | Not the owner |
| 404 | Not found |

---

## GET /teams/workspaces/{workspace_id}/resolve

Get or auto-allocate subdomain for the workspace.

**Success 200**
```json
{
  "workspace_id": "uuid",
  "subdomain": "acme",
  "redirect_url": "https://acme.calyphant.com"
}
```

---

## PATCH /teams/workspaces/{workspace_id}/subdomain

Update workspace subdomain (owner only, team+ tier).

**Request**
```json
{ "subdomain": "acme-v2" }
```

**Errors**
| Status | When |
|--------|------|
| 403 | Not on team tier or higher |
| 409 | Subdomain taken |

---

## GET /teams/workspaces/{workspace_id}/members

List workspace members (viewer+ role).

**Success 200**
```json
{
  "members": [
    { "user_id": "uuid", "role": "owner", "joined_at": "..." }
  ]
}
```

---

## POST /teams/workspaces/{workspace_id}/invite

Invite a user by email (admin+ role).

**Request**
```json
{
  "email": "colleague@example.com",
  "role": "editor"
}
```

**Success 201**
```json
{
  "token": "url_safe_token",
  "email": "colleague@example.com",
  "expires_at": "2025-01-08T12:00:00Z"
}
```

**Notes**
- Cannot invite at role equal to or higher than your own
- Rate limited: 50 invites/hour per workspace/user
- Invitation email dispatched via Celery

**Errors**
| Status | When |
|--------|------|
| 403 | Insufficient role or inviting role ≥ your own |
| 403 | Workspace member limit reached for tier |
| 429 | Invite rate limit |

---

## POST /teams/invites/{token}/accept

Accept a workspace invitation.

**Success 200**
```json
{ "workspace_id": "uuid", "role": "editor" }
```

**Notes**
- If user was unverified, accepting a valid invite proves email ownership — account is auto-verified (no email verification step required)
- Broadcasts `member_joined` WebSocket event
- Triggers `team_invite_accepted` in-app notification to other workspace members
- Get a fresh JWT via `/auth/refresh` to bake in the new `workspace_id`

**Errors**
| Status | When |
|--------|------|
| 400 | Token not found, expired, already accepted, wrong email |
| 400 | Already a member |

---

## PATCH /teams/workspaces/{workspace_id}/members/{target_user_id}

Change a member's role (admin+ role).

**Request**
```json
{ "role": "viewer" }
```

**Success 200**
```json
{ "updated": true }
```

---

## DELETE /teams/workspaces/{workspace_id}/members/{target_user_id}

Remove a member (admin+ role). Cannot remove someone at equal or higher role.

**Success 204**

Broadcasts `member_left` WebSocket event → target user's WebSocket connections closed with 4003.

---

## POST /teams/workspaces/{workspace_id}/transfer-ownership

Transfer ownership to another existing member (current owner only).

**Request**
```json
{ "target_user_id": "uuid" }
```

**Success 200**
```json
{
  "transferred": true,
  "workspace_id": "uuid",
  "new_owner": "uuid"
}
```

---

## DELETE /teams/workspaces/{workspace_id}/leave

Leave a workspace.

**Success 204**

**Errors**
| Status | When |
|--------|------|
| 400 | Sole owner — transfer ownership first |

---

## POST /teams/workspaces/{workspace_id}/share-links

Create a read-only share link (admin+ role).

**Request**
```json
{
  "label": "External reviewer access",
  "expires_in_days": 7,
  "max_uses": 10
}
```

**Success 201**
```json
{
  "id": "uuid",
  "token": "token_string",
  "label": "External reviewer access",
  "share_url": "https://app.calyphant.com/share/token_string",
  "role": "viewer",
  "expires_at": "2025-01-08T12:00:00Z",
  "max_uses": 10,
  "use_count": 0,
  "created_at": "..."
}
```

---

## GET /teams/workspaces/{workspace_id}/share-links

List active share links (admin+ role).

**Success 200**
```json
{
  "share_links": [ ...same shape as create response... ]
}
```

---

## DELETE /teams/workspaces/{workspace_id}/share-links/{token}

Revoke a share link (admin+ role).

**Success 204**

Broadcasts `share_link_revoked` → affected WebSocket connections closed with 4003.

---

---

# USERS

Base: `/api/v1/users`

---

## GET /users/me

Current user profile.

**Success 200**
```json
{
  "id": "uuid",
  "email": "victor@example.com",
  "full_name": "Victor P",
  "avatar_url": null,
  "tier": "team",
  "is_verified": true,
  "created_at": "2025-01-01T12:00:00Z"
}
```

---

## PATCH /users/me

Update profile.

**Request**
```json
{
  "full_name": "Victor Pamilerin",
  "avatar_url": "https://..."
}
```

**Success 200** → Updated `UserResponse`

---

## DELETE /users/me

Soft-delete account. Email anonymized, data preserved for audit.

**Success 204**

---

## GET /users/me/preferences

**Success 200**
```json
{
  "theme": "system",
  "default_schema": "public",
  "query_limit": 1000,
  "auto_save_queries": true,
  "show_row_counts": true,
  "notifications": {
    "email": true,
    "in_app": true,
    "security_alerts": true,
    "team_activity": true,
    "schema_migrations": true,
    "backup_alerts": true,
    "billing_alerts": true,
    "platform_updates": true
  }
}
```

---

## PATCH /users/me/preferences

Deep-merge preferences.

**Request**
```json
{
  "updates": {
    "theme": "dark",
    "notifications": { "platform_updates": false }
  }
}
```

**Success 200** → Merged preferences object

---

## GET /users/me/api-keys

**Success 200**
```json
{
  "api_keys": [
    {
      "id": "uuid",
      "name": "CI/CD Pipeline",
      "preview": "caly_abcd1234...",
      "last_used_at": "2025-01-01T12:00:00Z",
      "expires_at": null,
      "created_at": "..."
    }
  ]
}
```

---

## POST /users/me/api-keys

Create an API key.

**Request**
```json
{
  "name": "CI/CD Pipeline",
  "expires_at": null
}
```

**Success 201**
```json
{
  "id": "uuid",
  "name": "CI/CD Pipeline",
  "key": "caly_actualrawkeyshownonce...",
  "preview": "caly_actualra...",
  "warning": "Save this key now. It will not be shown again."
}
```

**Raw key is shown exactly once and never stored.**

---

## DELETE /users/me/api-keys/{key_id}

Revoke an API key.

**Success 204**

---

---

# MONITORING

Base: `/api/v1/monitoring/{connection_id}`

All endpoints use `pg_monitor` role features — if the connection role lacks these privileges, responses include `restricted: true` with `restriction_message` instead of failing.

---

## GET /monitoring/{connection_id}/overview

Database health summary.

**Success 200** (full access)
```json
{
  "total_size": "142 MB",
  "total_bytes": 148897792,
  "active_connections": 12,
  "max_connections": 100,
  "tables": 24,
  "indexes": 68,
  "cache_hit_ratio": 98.54,
  "database_name": "production",
  "pg_version": "PostgreSQL 16.1",
  "monitoring_available": true,
  "restricted_features": []
}
```

**Restricted role (graceful degradation)**
```json
{
  "total_size": "142 MB",
  "tables": 24,
  "indexes": 68,
  "monitoring_available": false,
  "restricted_features": ["active_connections", "cache_hit_ratio", "pg_stat_activity"],
  "restriction_message": "Some monitoring stats are unavailable: ..."
}
```

---

## GET /monitoring/{connection_id}/tables

Table sizes and row estimates.

**Query:** `schema_name`

**Success 200** (or restricted)
```json
{
  "tables": [
    {
      "table_name": "orders",
      "total_size": "48 MB",
      "table_size": "32 MB",
      "index_size": "16 MB",
      "total_bytes": 50331648,
      "row_estimate": 500000,
      "has_indexes": true,
      "xid_age": 100000
    }
  ],
  "restricted": false
}
```

---

## GET /monitoring/{connection_id}/indexes

Index statistics including unused indexes.

**Query:** `schema_name`

**Success 200**
```json
{
  "indexes": [
    {
      "index_name": "idx_orders_user_id",
      "table_name": "orders",
      "size": "8 MB",
      "size_bytes": 8388608,
      "scans": 12500,
      "tuples_read": 150000,
      "tuples_fetched": 120000,
      "is_unique": false,
      "is_primary": false,
      "is_unused": false
    }
  ],
  "restricted": false
}
```

---

## GET /monitoring/{connection_id}/queries

Slow queries from `pg_stat_statements`.

**Query:** `min_ms` (default 100.0), `limit` (max 100)

**Success 200**
```json
{
  "queries": [
    {
      "query": "SELECT * FROM orders WHERE...",
      "calls": 5000,
      "avg_ms": 450.23,
      "total_ms": 2251150.0,
      "min_ms": 12.5,
      "max_ms": 8500.0,
      "rows": 500000,
      "cache_hit_pct": 45.23
    }
  ],
  "restricted": false
}
```

Restricted when `pg_stat_statements` is not installed or role lacks access.

---

## GET /monitoring/{connection_id}/locks

Active PostgreSQL locks.

**Success 200**
```json
{
  "locks": [
    {
      "pid": 1234,
      "mode": "RowExclusiveLock",
      "granted": true,
      "locktype": "relation",
      "table_name": "orders",
      "query": "UPDATE orders SET...",
      "state": "active",
      "duration": "00:00:02.5",
      "wait_event_type": null,
      "wait_event": null
    }
  ],
  "restricted": false
}
```

---

## GET /monitoring/{connection_id}/connections

Connection statistics.

**Success 200**
```json
{
  "active": 12,
  "idle": 35,
  "idle_in_transaction": 2,
  "waiting_on_lock": 0,
  "total": 49,
  "max_connections": 100
}
```

---

## GET /monitoring/{connection_id}/cache

Buffer cache hit ratios.

**Success 200**
```json
{
  "heap_read": 150000,
  "heap_hit": 14850000,
  "table_cache_hit_ratio": 98.99,
  "idx_read": 10000,
  "idx_hit": 990000,
  "index_cache_hit_ratio": 99.00
}
```

---

## GET /monitoring/{connection_id}/bloat

Table bloat estimates.

**Query:** `schema_name`

**Success 200**
```json
{
  "bloat": [
    {
      "schemaname": "public",
      "tablename": "orders",
      "real_size": "48 MB",
      "bloat_size": "12 MB",
      "bloat_ratio_pct": 25.0
    }
  ],
  "restricted": false
}
```

---

## POST /monitoring/{connection_id}/recommendations

AI-generated index recommendations. Rate limited: **3/minute**.

**Query:** `schema_name`, `min_ms` (slow query threshold)

**Success 200**
```json
{
  "connection_id": "uuid",
  "schema": "public",
  "recommendation_count": 3,
  "recommendations": [
    {
      "title": "Add composite index on orders(user_id, status)",
      "reason": "Query scans full table 5000x/day filtering on both columns",
      "impact": "high",
      "sql": "CREATE INDEX CONCURRENTLY idx_orders_user_status ON orders(user_id, status);",
      "table": "orders",
      "affected_queries": ["SELECT * FROM orders WHERE user_id = $1 AND status = $2"]
    }
  ],
  "note": "Use POST /monitoring/{connection_id}/recommendations/apply to create a migration..."
}
```

---

## POST /monitoring/{connection_id}/recommendations/apply

Apply a recommendation as a migration.

**Request**
```json
{
  "sql": "CREATE INDEX CONCURRENTLY idx_orders_user_status ON orders(user_id, status);",
  "label": "add-orders-composite-index",
  "apply_immediately": false
}
```

**Success 200**
```json
{
  "migration_id": "uuid",
  "version": "20250101_120000",
  "label": "add-orders-composite-index",
  "sql": "CREATE INDEX...",
  "syntax_valid": true,
  "applied": false,
  "apply_error": null,
  "message": "Migration 20250101_120000 created and pending review."
}
```

---

---

# BILLING

Base: `/api/v1/billing`

---

## GET /billing/plans

List all plans with NGN and USD prices.

**Success 200**
```json
{
  "supported_currencies": ["NGN", "USD"],
  "plans": [
    {
      "tier": "explorer",
      "prices": {
        "NGN": { "amount_minor": 0, "display": "₦0", "currency": "NGN" },
        "USD": { "amount_minor": 0, "display": "$0.00", "currency": "USD" }
      },
      "limits": {
        "connections": 2,
        "backups": 10,
        "ai_requests_per_day": 20,
        "query_timeout_seconds": 60
      },
      "features": ["basic_editor", "schema_viewer", "query_editor", "ai_assist_lite"]
    },
    {
      "tier": "builder",
      "prices": {
        "NGN": { "amount_minor": 1700000, "display": "₦17,000", "currency": "NGN" },
        "USD": { "amount_minor": 1200, "display": "$12.00", "currency": "USD" }
      }
    }
  ]
}
```

Tiers: `explorer | builder | team | mega_team | enterprise`

---

## GET /billing/me

Current subscription and billing currency.

**Success 200**
```json
{
  "tier": "team",
  "workspace_id": "uuid",
  "status": "active",
  "billing_currency": "USD",
  "current_period_end": "2025-02-01T00:00:00Z",
  "cancelled_at": null
}
```

---

## POST /billing/checkout

Initiate a Flutterwave payment.

**Request**
```json
{
  "tier": "builder",
  "currency": "USD",
  "redirect_url": "https://app.calyphant.com/billing/success",
  "workspace_id": "uuid-optional"
}
```

**Success 200**
```json
{
  "payment_link": "https://checkout.flutterwave.com/v3/hosted/pay/...",
  "tx_ref": "caly_uuid_abc12345",
  "amount": 12.00,
  "amount_display": "$12.00",
  "currency": "USD"
}
```

**Notes**
- Redirect user to `payment_link`
- After payment, Flutterwave calls `/billing/webhook` — tier upgrade is applied
- For team/mega_team plans, `workspace_id` is required and actor must be owner/admin

**Errors**
| Status | When |
|--------|------|
| 400 | Enterprise tier — contact sales |
| 403 | Not workspace owner/admin for team plans |

---

## POST /billing/webhook

Flutterwave webhook receiver. Called by Flutterwave, not the UI.

Validates HMAC-SHA256 signature in `verif-hash` header.

**Success 200**
```json
{ "status": "ok" }
```

On successful payment: updates `User.tier`, `Workspace.billing_tier`, creates `Subscription` + `PaymentRecord`, dispatches `billing_plan_upgraded` in-app notification + email.

---

## GET /billing/invoices

Payment history.

**Success 200**
```json
{
  "invoices": [
    {
      "id": "uuid",
      "amount_minor": 1200,
      "amount_display": "$12.00",
      "currency": "USD",
      "status": "successful",
      "tier": "builder",
      "created_at": "..."
    }
  ]
}
```

---

## GET /billing/limits

Current tier's limits and feature flags.

**Success 200**
```json
{
  "tier": "team",
  "limits": {
    "connections": 30,
    "backups": 300,
    "backup_retention_days": 90,
    "workspace_members": 15,
    "saved_queries": 1500,
    "ai_requests_per_day": 500,
    "streaming_rows": 5000000,
    "query_timeout_seconds": 300
  },
  "features": ["basic_editor", "schema_viewer", "query_editor", "ai_assist", "backups", "migrations", "team_collab", "monitoring"]
}
```

---

## GET /billing/contact-sales

Enterprise plan information.

**Success 200**
```json
{
  "tier": "enterprise",
  "checkout_enabled": false,
  "message": "Enterprise is customized. Contact sales to negotiate limits and pricing.",
  "email": "sales@calyphant.com"
}
```

---

---

# NOTIFICATIONS

Base: `/api/v1/notifications`

---

## GET /notifications

Inbox list.

**Query:** `unread_only` (bool), `include_deleted` (bool), `limit` (default 50), `offset`

**Success 200** → Array of `NotificationResponse`
```json
[
  {
    "id": "uuid",
    "kind": "schema_migration_failed",
    "title": "Migration failed: add_phone_to_users",
    "body": "Version 20250101_120000 failed. Error: ...",
    "action_url": "/dashboard/connections/uuid/migrations",
    "read": false,
    "is_pinned": false,
    "created_at": "...",
    "deleted_at": null
  }
]
```

**Notification kinds** (from EVENT_MATRIX):

| Kind | Channel | Priority |
|------|---------|----------|
| `user_verify_email` | email only | High |
| `user_signup` | email only | High |
| `password_reset` | email only | High |
| `security_new_login` | in-app + email | High |
| `team_invite_received` | in-app + email | High |
| `team_invite_accepted` | in-app | Medium |
| `team_role_changed` | in-app | Medium |
| `db_connection_failed` | in-app + toast | High |
| `schema_migration_success` | in-app | Medium |
| `schema_migration_failed` | in-app + email | High |
| `backup_completed` | in-app | Low |
| `backup_failed` | in-app + email | High |
| `billing_plan_upgraded` | email only | High |
| `platform_update` | in-app + email | Low |

**Notes:**
- `include_deleted: false` (default) → active notifications
- `include_deleted: true` → Archive/Trash view
- Pinned items always sort to the top

---

## GET /notifications/unread-count

**Success 200**
```json
{ "unread": 5 }
```

---

## PATCH /notifications/{notification_id}/read

Mark as read.

**Success 200**
```json
{ "read": true }
```

---

## PATCH /notifications/{notification_id}/pin

**Query:** `pin_state` (bool)

**Success 200**
```json
{ "is_pinned": true }
```

---

## DELETE /notifications/{notification_id}

Soft-delete (move to archive).

**Success 200**
```json
{ "archived": true }
```

**UI note:** Show a "Undo" toast for ~5 seconds that calls `/restore`.

---

## PATCH /notifications/{notification_id}/restore

Restore from archive.

**Success 200**
```json
{ "restored": true }
```

---

## DELETE /notifications/{notification_id}/hard

Permanent delete from trash. Non-recoverable.

**Success 204**

Show a confirmation dialog before calling this.

---

---

# ADMIN

Base: `/api/v1/admin`  
All endpoints require `is_superadmin: true` in JWT.

---

## GET /admin/users

**Query:** `search` (email/name), `tier`, `is_active` (bool), `limit` (max 200), `offset`

**Success 200**
```json
{
  "users": [
    {
      "id": "uuid",
      "email": "...",
      "full_name": "...",
      "tier": "explorer",
      "is_active": true,
      "is_verified": true,
      "is_superadmin": false,
      "created_at": "..."
    }
  ],
  "total": 1500,
  "limit": 50,
  "offset": 0
}
```

---

## GET /admin/users/{target_user_id}

Full user detail including preferences.

**Success 200** → user object with `preferences` field

---

## PATCH /admin/users/{target_user_id}/tier

Override user tier.

**Request**
```json
{ "tier": "team" }
```

**Success 200**
```json
{ "tier": "team" }
```

---

## PATCH /admin/users/{target_user_id}/ban

Ban or unban a user.

**Request**
```json
{ "ban": true }
```

**Success 200**
```json
{ "banned": true }
```

**Errors**
| Status | When |
|--------|------|
| 400 | Cannot ban a superadmin |

---

## PATCH /admin/users/{target_user_id}/verify

Force-verify a user's email.

**Success 200**
```json
{ "verified": true }
```

---

## GET /admin/stats

Platform usage statistics.

**Success 200**
```json
{
  "users": {
    "total": 1500,
    "new_last_30_days": 120,
    "by_tier": { "explorer": 1200, "builder": 200, "team": 80, "mega_team": 15, "enterprise": 5 }
  },
  "connections": 3400,
  "backups": 8900,
  "migrations_applied": 22000
}
```

---

## GET /admin/audit

Audit log viewer.

**Query:** `filter_user_id`, `action`, `limit` (max 500), `offset`

**Success 200**
```json
{
  "logs": [
    {
      "id": "uuid",
      "user_id": "uuid",
      "action": "admin.tier_override",
      "resource_type": "user",
      "resource_id": "uuid",
      "diff": { "tier": { "before": "explorer", "after": "team" } },
      "ip_address": "1.2.3.4",
      "created_at": "..."
    }
  ]
}
```

---

## POST /admin/flags

Set a feature flag override for a user.

**Request**
```json
{
  "flag_name": "ai_assist",
  "user_id": "uuid",
  "enabled": true,
  "ttl_days": 30
}
```

**Success 200**
```json
{
  "set": true,
  "flag": "ai_assist",
  "user_id": "uuid",
  "enabled": true
}
```

---

## DELETE /admin/flags/{flag_name}/{target_user_id}

Remove a feature flag override.

**Success 200**
```json
{ "removed": true }
```

---

---

# SYSTEM

Base: `/` (no version prefix)

---

## GET /health

Basic liveness check. Always returns 200 if process is alive.

**Success 200**
```json
{ "status": "ok", "env": "production" }
```

---

## GET /health/ready

Readiness probe — checks DB and Redis connectivity.

**Healthy 200**
```json
{
  "status": "ok",
  "checks": { "database": "ok", "redis": "ok" },
  "version": "0.1.0",
  "environment": "production"
}
```

**Degraded 503**
```json
{
  "status": "degraded",
  "checks": { "database": "ok", "redis": "error: Connection refused" },
  "version": "0.1.0",
  "environment": "production"
}
```

---

## GET /metrics

Prometheus metrics in text format. Not in OpenAPI schema.

Content-Type: `text/plain; version=0.0.4`

Available metrics: `calyphant_http_requests_total`, `calyphant_http_request_duration_seconds`, `calyphant_active_db_connections`, `calyphant_db_query_duration_seconds`, `calyphant_ai_requests_total`, `calyphant_backups_total`

---

---

# AI

Base: `/api/v1/ai`

---

## GET /ai/status

Check if AI features are enabled globally.

**Success 200**
```json
{
  "available": true,
  "default_model": "gemini-2.5-flash",
  "thinking_model": "gemini-2.5-flash-thinking"
}
```

---

## GET /ai/quota

Current AI quota for the calling user.

**Success 200**
```json
{
  "tier": "team",
  "daily_limit": 500,
  "used_today": 47,
  "remaining": 453,
  "unlimited": false,
  "resets_at": "2025-01-02T00:00:00Z"
}
```

---

## POST /ai/{connection_id}/sql

Translate natural language to SQL. **SSE stream.**

Rate limited: `10/minute`

**Request**
```json
{
  "natural_language": "Show me the top 10 customers by total order value in the last 30 days",
  "use_thinking_model": false
}
```

**SSE stream format:**
```
: [4096 bytes whitespace — proxy flush signal]

data: {"type": "chunk", "text": "SELECT "}
data: {"type": "chunk", "text": "u.id, u.email, SUM(o.amount) as total\n"}
data: {"type": "chunk", "text": "FROM users u JOIN orders o ON u.id = o.user_id\n"}
...
data: {"type": "done"}
```

On error:
```
data: {"type": "error", "error": "The AI provider rejected the request."}
```

**Notes**
- Requires schema cache to be warmed (trigger `sync_google_schema_cache` after connecting a DB)
- Returns 400 if schema cache not ready: `"Schema cache is not ready. Please sync the database connection first."`
- `use_thinking_model: true` costs 3× quota
- Quota burned atomically with Lua script before request — no race conditions under concurrent load

**Errors**
| Status | When |
|--------|------|
| 400 | Schema cache not ready |
| 429 | Quota exhausted (includes remaining count) |
| 503 | AI features globally disabled |

---

## POST /ai/{connection_id}/explain

Explain a SQL query in plain English. **SSE stream.**

**Request**
```json
{
  "sql": "SELECT u.id, COUNT(o.id) FROM users u LEFT JOIN orders o ON u.id = o.user_id GROUP BY u.id HAVING COUNT(o.id) = 0",
  "use_thinking_model": false
}
```

**SSE stream:** same format as `/sql` endpoint

---

## POST /ai/{connection_id}/optimize

Analyze SQL and return structured optimization suggestions. **JSON response (not streamed).**

**Request**
```json
{
  "sql": "SELECT * FROM orders WHERE status = 'pending' AND created_at > NOW() - INTERVAL '7 days'",
  "use_thinking_model": false
}
```

**Success 200**
```json
{
  "suggestions": {
    "indexes": [
      "CREATE INDEX idx_orders_status_created ON orders(status, created_at DESC);"
    ],
    "rewrites": [
      {
        "original": "SELECT * FROM orders WHERE...",
        "improved": "SELECT id, user_id, amount FROM orders WHERE...",
        "reason": "Avoid SELECT * — fetch only needed columns to reduce I/O"
      }
    ],
    "warnings": [
      "Table orders has 500,000 rows and no index on (status, created_at) — this will be a full scan"
    ]
  },
  "model_used": "gemini-2.5-flash"
}
```

**Errors**
| Status | When |
|--------|------|
| 400 | Schema cache not ready |
| 500 | AI returned invalid JSON |
| 502 | Upstream AI provider error |

---

---

# STREAM — SSE STREAM READER

## General SSE Contract

All SSE endpoints set these response headers to prevent proxy/CDN buffering:

```
Content-Type: text/event-stream
Cache-Control: no-cache
X-Accel-Buffering: no
Content-Encoding: none
Connection: keep-alive
Transfer-Encoding: chunked
```

## Initial Proxy Flush Signal

Every SSE stream opens with a 4096-byte comment:
```
: [4096 spaces]

```

This forces intermediate proxies (Nginx, Cloudflare) to flush their buffers and start streaming immediately.

## Heartbeat

Streams that pause (waiting for DB rows / AI chunks) emit keepalive comments:
```
: heartbeat

```

Prevents proxy timeout-on-idle disconnects.

## Event Types

| `type` | Streams | Meaning |
|--------|---------|---------|
| `meta` | query/stream | First event — contains backend PID for cancellation |
| `chunk` | query/stream, AI | Data batch or AI text fragment |
| `done` | all | Clean end-of-stream |
| `error` | all | Server-side error — stream ends after this |

## Client Disconnect Behavior

When the browser disconnects mid-stream, the server:
1. Detects `request.is_disconnected()` on the next heartbeat tick
2. Calls `pg_cancel_backend(pid)` to kill the running query
3. Logs a warning

Do not fire-and-forget SSE reads — always handle `done` and `error` events.

## SvelteKit SSE Client Pattern

```typescript
const response = await fetch('/api/v1/query/{connectionId}/stream', {
  method: 'POST',
  body: JSON.stringify({ sql, chunk_size: 500 }),
  headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
});

const reader = response.body!.getReader();
const decoder = new TextDecoder();
let buffer = '';

while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  
  buffer += decoder.decode(value, { stream: true });
  const lines = buffer.split('\n');
  buffer = lines.pop() ?? '';
  
  for (const line of lines) {
    if (!line.startsWith('data: ')) continue;
    const raw = line.slice(6).trim();
    if (!raw) continue;
    
    const event = JSON.parse(raw);
    if (event.type === 'meta') { pid = event.pid; }
    else if (event.type === 'chunk') { rows.push(...event.rows); }
    else if (event.type === 'done') { break; }
    else if (event.type === 'error') { throw new Error(event.error); }
  }
}
```

---

---

# JWT Token Reference

## Access Token Claims

```json
{
  "sub": "user-uuid",
  "email": "user@example.com",
  "tier": "team",
  "workspace_id": "workspace-uuid",
  "is_superadmin": false,
  "type": "access",
  "exp": 1735689600,
  "iat": 1735686000
}
```

Access token TTL: 60 minutes.

## Refresh Token Claims

```json
{
  "sub": "user-uuid",
  "type": "refresh",
  "exp": 1738281600,
  "iat": 1735689600
}
```

Refresh token TTL: 30 days.

## Share Link Token

Not a JWT. Opaque URL-safe string. Passed as Bearer token. Creates a synthetic read-only user with:
- `email: "share-link@calyphant.internal"`
- `tier: "free"`
- `workspace_id`: the workspace the link belongs to
- `is_share_link_user: true`

All write operations return 403 for share link users.

## API Key

Prefix: `caly_` followed by 43 URL-safe characters.  
Passed as Bearer token — resolved to user via SHA-256 hash lookup.  
API keys require `is_verified: true` — unverified accounts return 403.

---

---

# Rate Limits Reference

| Endpoint group | Limit | Key |
|----------------|-------|-----|
| Default | 100/minute | User ID or IP |
| Auth endpoints | 10/minute | User ID or IP |
| AI endpoints | 10/minute | User ID or IP |
| Monitoring recommendations | 3/minute | User ID |
| Schema diff (explorer) | 5/minute | User ID |
| Schema diff (builder/team) | 20/minute | User ID |
| Schema diff (mega_team/enterprise) | 60/minute | User ID |
| Register | 10/hour | IP |
| Password reset | 8/hour | IP+email |
| Resend verification | 3/hour | IP+email |
| Workspace invite | 50/hour | Workspace+user |

Rate limit exceeded: **429** with `X-RateLimit-*` headers.

---

---

# Tier Limits Reference

| Limit | explorer | builder | team | mega_team | enterprise |
|-------|----------|---------|------|-----------|------------|
| Connections | 2 | 10 | 30 | 100 | 200 |
| Backups | 10 | 100 | 300 | 1,500 | 2,000 |
| Backup retention (days) | 14 | 60 | 90 | 180 | 365 |
| Workspace members | 1 | 1 | 15 | 50 | 200 |
| Saved queries | 25 | 500 | 1,500 | 5,000 | 20,000 |
| AI requests/day | 20 | 200 | 500 | 1,500 | 10,000 |
| Streaming rows | 50K | 1M | 5M | 20M | 100M |
| Query timeout (sec) | 60 | 180 | 300 | 600 | 1,200 |

`thinking_model` costs 3× AI quota.

---

*End of Calyphant API Reference*
