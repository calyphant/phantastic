# Calyphant API Reference

> **Base URL:** `https://your-domain.com/api/v1`  
> **Content-Type:** `application/json` (all requests/responses unless stated otherwise)  
> **Authentication:** `Authorization: Bearer <token>` on all protected endpoints

---

## Table of Contents

1. [Global Conventions](#1-global-conventions)
2. [System & Health](#2-system--health)
3. [Authentication](#3-authentication)
4. [Users](#4-users)
5. [Workspaces & Teams](#5-workspaces--teams)
6. [Connections](#6-connections)
7. [Schema Editor](#7-schema-editor)
8. [Schema Intelligence (Diff / Export / Snapshot)](#8-schema-intelligence)
9. [Migrations](#9-migrations)
10. [Query Engine](#10-query-engine)
11. [Tables (Row CRUD)](#11-tables-row-crud)
12. [Extensions](#12-extensions)
13. [Backups](#13-backups)
14. [Monitoring](#14-monitoring)
15. [AI Assistant](#15-ai-assistant)
16. [Billing](#16-billing)
17. [Notifications](#17-notifications)
18. [Admin (Superadmin only)](#18-admin)
19. [SSE Streams](#19-sse-streams)
20. [WebSocket](#20-websocket)
21. [Error Reference](#21-error-reference)

---

## 1. Global Conventions

### 1.1 Authentication

Three auth modes are supported, evaluated in priority order:

| Mode | Header | Notes |
|------|--------|-------|
| API Key | `Authorization: Bearer caly_<key>` | Prefix `caly_` identifies this path |
| JWT Access Token | `Authorization: Bearer <jwt>` | Standard auth after login |
| Share Link Token | `Authorization: Bearer <share_token>` | Read-only guest access, no account required |

**JWT Token Payload (access token):**
```json
{
  "sub": "<user_uuid>",
  "email": "user@example.com",
  "tier": "builder",
  "workspace_id": "<workspace_uuid>",
  "is_superadmin": false,
  "type": "access",
  "exp": 1234567890,
  "iat": 1234567890
}
```

**Token types:**
- Access token: `"type": "access"` — short-lived (default 60 min), used for all API calls
- Refresh token: `"type": "refresh"` — long-lived (default 30 days), used only at `/auth/refresh`

---

### 1.2 Standard Error Shape

All errors (4xx, 5xx) return this structure:

```json
{
  "error": "Human-readable message",
  "code": "MACHINE_READABLE_CODE",
  "detail": null,
  "request_id": "uuid-v4"
}
```

`detail` may be `null`, a string, an array, or a nested object depending on the error type.

**Common `code` values:**

| Code | HTTP Status | Meaning |
|------|-------------|---------|
| `VALIDATION_ERROR` | 422 | Request body failed Pydantic validation |
| `NOT_FOUND` | 404 | Resource does not exist |
| `FORBIDDEN` | 403 | Authenticated but insufficient role/privilege |
| `UNAUTHENTICATED` | 401 | Missing or invalid token |
| `CONFLICT` | 409 | Duplicate resource or lock conflict |
| `TIER_LIMIT_EXCEEDED` | 402 | Plan limit reached |
| `RATE_LIMITED` | 429 | Too many requests |
| `DATABASE_UNREACHABLE` | 503 | Target Postgres DB cannot be reached |
| `INTERNAL_ERROR` | 500 | Unexpected server error |
| `READ_ONLY_CONNECTION` | 403 | Connection role has no write privileges |
| `INSUFFICIENT_PRIVILEGES` | 403 | Postgres role lacks DDL privileges |

---

### 1.3 Response Headers

Every response carries:

| Header | Description |
|--------|-------------|
| `X-Request-ID` | Correlation UUID for support/debugging |
| `X-Process-Time` | Server processing time in ms (e.g. `"24.5ms"`) |

---

### 1.4 Pagination

Offset-paginated endpoints return:

```json
{
  "items": [...],
  "total": 250,
  "limit": 50,
  "offset": 0
}
```

Query params: `?limit=50&offset=0` (max limit varies per endpoint, noted inline).

---

### 1.5 Billing Tiers

| Tier | Value |
|------|-------|
| Explorer (free) | `"explorer"` |
| Builder | `"builder"` |
| Team | `"team"` |
| Mega Team | `"mega_team"` |
| Enterprise | `"enterprise"` |

Legacy aliases `"free"` → `"explorer"`, `"pro"` → `"builder"` are normalized automatically.

---

### 1.6 UUID Identifiers

All IDs are UUID v4 strings. Path parameters accept UUIDs in standard hyphenated format: `3f2f3b00-9c1e-4a7f-b72d-abc123456789`.

---

### 1.7 Request Size Limit

**Hard limit: 1 MB** per request body. Exceeding this returns:

```
HTTP 413 Payload Too Large
{"detail": "Payload Too Large. Ingress connection severed."}
```

---

## 2. System & Health

### `GET /health`

Public. No auth required.

**Response 200:**
```json
{
  "status": "ok",
  "env": "production"
}
```

---

### `GET /health/ready`

Deep readiness check. Verifies DB and Redis connectivity.

**Response 200 (all healthy):**
```json
{
  "status": "ok",
  "checks": {
    "database": "ok",
    "redis": "ok"
  },
  "version": "0.1.0",
  "environment": "production"
}
```

**Response 503 (degraded):**
```json
{
  "status": "degraded",
  "checks": {
    "database": "ok",
    "redis": "error: Connection refused"
  },
  "version": "0.1.0",
  "environment": "production"
}
```

---

### `GET /metrics`

Prometheus metrics endpoint. No auth. Returns `text/plain` in Prometheus exposition format.

---

## 3. Authentication

All endpoints under `/auth` are public (no Bearer token required) unless noted.

---

### `POST /auth/register`

Register a new account. Does **not** log the user in. Sends verification email. The user is held in a Redis waiting room until email is verified.

**Request body:**
```json
{
  "email": "user@example.com",
  "password": "min8chars",
  "full_name": "Jane Doe"
}
```

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `email` | string | ✓ | Valid email format |
| `password` | string | ✓ | 8–128 characters |
| `full_name` | string | — | Optional |

**Response 202:**
```json
{
  "message": "Account created. Please check your email to verify your account.",
  "requires_verification": true
}
```

> **UI note:** Show a "Check your inbox" screen. Do **not** redirect to dashboard. If the email already exists, the response is identical (enumeration prevention).

**Rate limit:** 10 registrations/hour per IP.

**Error 429/503:**
```json
{
  "error": "Registration temporarily unavailable. Please try again shortly.",
  "code": "RATE_LIMITED"
}
```

---

### `POST /auth/verify-email`

Confirms email ownership. Creates the user in the database, creates their workspace, and returns JWTs.

**Request body:**
```json
{
  "token": "url-safe-token-from-email"
}
```

**Response 201:**
```json
{
  "access_token": "<jwt>",
  "refresh_token": "<jwt>",
  "token_type": "bearer"
}
```

> **UI note:** Store tokens and redirect to dashboard.

**Error 400 (expired/invalid token):**
```json
{
  "error": "Verification token is invalid or has expired.",
  "code": "HTTP_ERROR"
}
```

> **UI note:** Show "Link expired" with a "Resend Verification Email" button pointing to `/auth/resend-verification`.

---

### `POST /auth/resend-verification`

Resends the verification email.

**Request body:**
```json
{
  "email": "user@example.com"
}
```

**Response 202:**
```json
{
  "message": "If the email is unverified, a new link has been sent."
}
```

> **UI note:** Start a ~60s countdown before allowing another click.

**Rate limit:** 3 resends/hour per IP+email combination.

---

### `POST /auth/login`

Authenticate with email + password.

**Request body:**
```json
{
  "email": "user@example.com",
  "password": "password123"
}
```

**Response 200:**
```json
{
  "access_token": "<jwt>",
  "refresh_token": "<jwt>",
  "token_type": "bearer"
}
```

**Error 401:**
```json
{
  "error": "Invalid email or password.",
  "code": "HTTP_ERROR"
}
```

**Error 403 (unverified account — pending in Redis):**
```json
{
  "error": "...",
  "code": "HTTP_ERROR",
  "detail": {
    "message": "Account is pending verification. Please check your email.",
    "requires_verification": true
  }
}
```

> **UI note:** Intercept `requires_verification: true` and show "Please verify your email" with a resend button.

**Error 403 (legacy unverified DB account):**
```json
{
  "detail": {
    "message": "Account is not verified. Please check your email.",
    "requires_verification": true
  }
}
```

**Error 403 (inactive account):**
```json
{
  "error": "Account is inactive.",
  "code": "HTTP_ERROR"
}
```

---

### `POST /auth/refresh`

Exchange a refresh token for a new access + refresh token pair.

**Request body:**
```json
{
  "refresh_token": "<refresh_jwt>",
  "workspace_id": "<uuid>"
}
```

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `refresh_token` | string | ✓ | Must be type `"refresh"` |
| `workspace_id` | UUID | — | If supplied, embeds that workspace's tier in the new access token. Falls back to user's first workspace if not a member. |

**Response 200:**
```json
{
  "access_token": "<jwt>",
  "refresh_token": "<jwt>",
  "token_type": "bearer"
}
```

**Error 400:**
```json
{
  "error": "Invalid token type.",
  "code": "HTTP_ERROR"
}
```

---

### `POST /auth/forgot-password`

Initiates a password reset. Always returns 204 regardless of whether the email exists.

**Request body:**
```json
{
  "email": "user@example.com"
}
```

**Response 204:** _(no body)_

**Rate limit:** 8 resets/hour per IP+email.

---

### `POST /auth/reset-password`

Confirm a password reset using the single-use token from the reset email.

**Request body:**
```json
{
  "token": "url-safe-token-from-email",
  "new_password": "newpassword123"
}
```

**Response 204:** _(no body)_

**Error 400 (expired/invalid token):**
```json
{
  "error": "Invalid or expired reset token.",
  "code": "HTTP_ERROR"
}
```

> The token is single-use and deleted on first successful use. Reset link expires in **1 hour**.

---

## 4. Users

All endpoints require authentication.

---

### `GET /users/me`

Returns the current user's profile.

**Response 200:**
```json
{
  "id": "<uuid>",
  "email": "user@example.com",
  "full_name": "Jane Doe",
  "avatar_url": null,
  "tier": "builder",
  "is_verified": true,
  "created_at": "2024-01-15T10:00:00+00:00"
}
```

---

### `PATCH /users/me`

Update profile fields.

**Request body:**
```json
{
  "full_name": "Jane Smith",
  "avatar_url": "https://example.com/avatar.png"
}
```

All fields optional. **Response 200:** same shape as `GET /users/me`.

---

### `DELETE /users/me`

Soft-delete the account (anonymizes PII, marks inactive).

**Response 204:** _(no body)_

---

### `GET /users/me/preferences`

Returns user preferences merged with defaults.

**Response 200:**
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

### `PATCH /users/me/preferences`

Deep-merge preference updates.

**Request body:**
```json
{
  "updates": {
    "theme": "dark",
    "notifications": {
      "email": false
    }
  }
}
```

Nested dicts are deep-merged (not replaced). **Response 200:** full preferences object.

---

### `GET /users/me/api-keys`

List active API keys (previews only — raw keys are never returned after creation).

**Response 200:**
```json
{
  "api_keys": [
    {
      "id": "<uuid>",
      "name": "My CI Key",
      "preview": "caly_abcd1234...",
      "last_used_at": "2024-06-01T12:00:00+00:00",
      "expires_at": null,
      "created_at": "2024-01-01T00:00:00+00:00"
    }
  ]
}
```

---

### `POST /users/me/api-keys`

Create a new API key. The raw key is returned **once** and never stored in plaintext.

**Request body:**
```json
{
  "name": "My CI Key",
  "expires_at": null
}
```

**Response 201:**
```json
{
  "id": "<uuid>",
  "name": "My CI Key",
  "key": "caly_<full_raw_key>",
  "preview": "caly_abcd1234...",
  "warning": "Save this key now. It will not be shown again."
}
```

> **UI note:** Display the raw `key` in a one-time reveal modal with copy functionality.

---

### `DELETE /users/me/api-keys/{key_id}`

Revoke an API key immediately.

**Response 204:** _(no body)_

**Error 404:** Key not found or doesn't belong to this user.

---

## 5. Workspaces & Teams

---

### `GET /teams/workspaces`

List all workspaces the current user belongs to.

**Response 200:**
```json
{
  "workspaces": [
    {
      "id": "<uuid>",
      "name": "My Workspace",
      "slug": "my-workspace-a1b2c3",
      "subdomain": null,
      "billing_tier": "builder",
      "role": "owner",
      "created_at": "2024-01-01T00:00:00+00:00"
    }
  ]
}
```

---

### `POST /teams/workspaces`

Create a new workspace.

**Request body:**
```json
{
  "name": "My New Workspace"
}
```

**Response 201:**
```json
{
  "id": "<uuid>",
  "name": "My New Workspace",
  "slug": "my-new-workspace-a1b2c3",
  "subdomain": null,
  "billing_tier": "explorer"
}
```

---

### `DELETE /teams/workspaces/{workspace_id}`

Soft-delete workspace (owner only). Broadcasts `workspace_deleted` WebSocket event to all connected clients.

**Response 204:** _(no body)_

**Error 403:** Only workspace owner can delete.

> **UI note:** Listen for `workspace_deleted` WS event (code `4003`). Do **not** attempt reconnection on 4003.

---

### `GET /teams/workspaces/{workspace_id}/resolve`

Resolve or allocate a subdomain for the workspace. Requires `Team` tier or above.

**Response 200:**
```json
{
  "workspace_id": "<uuid>",
  "subdomain": "myworkspace",
  "redirect_url": "https://myworkspace.calyphant.com"
}
```

---

### `PATCH /teams/workspaces/{workspace_id}/subdomain`

Manually set a custom subdomain. Requires `Team` tier+.

**Request body:**
```json
{
  "subdomain": "myteam"
}
```

**Response 200:**
```json
{
  "updated": true,
  "subdomain": "myteam"
}
```

**Error 403:** Tier too low.

**Error 409:** Subdomain already taken.

---

### `GET /teams/workspaces/{workspace_id}/members`

List workspace members. Requires `viewer` role minimum.

**Response 200:**
```json
{
  "members": [
    {
      "user_id": "<uuid>",
      "role": "owner",
      "joined_at": "2024-01-01T00:00:00+00:00"
    }
  ]
}
```

**Roles:** `owner` > `admin` > `editor` > `viewer`

---

### `POST /teams/workspaces/{workspace_id}/invite`

Invite a user by email. Requires `admin` role minimum. Can only invite roles lower than your own.

**Request body:**
```json
{
  "email": "colleague@example.com",
  "role": "editor"
}
```

**Response 201:**
```json
{
  "token": "<invite_token>",
  "email": "colleague@example.com",
  "expires_at": "2024-01-08T00:00:00+00:00"
}
```

Invite link expires in **7 days**. An email is sent automatically.

**Rate limit:** 50 invites/hour per workspace+user.

**Error 402/429:** Workspace member limit reached or invite rate limit hit.

---

### `POST /teams/invites/{token}/accept`

Accept a workspace invite. Must be authenticated. Email must match the invite recipient.

**Response 200:**
```json
{
  "workspace_id": "<uuid>",
  "role": "editor"
}
```

> **UI note:** After acceptance, call `POST /auth/refresh` with the new `workspace_id` to get a token that includes it. Redirect to workspace dashboard.

**Error 400:** Token invalid, expired, email mismatch, or already a member.

---

### `PATCH /teams/workspaces/{workspace_id}/members/{target_user_id}`

Change a member's role. Requires `admin`+. Cannot manage members with equal or higher role.

**Request body:**
```json
{
  "role": "viewer"
}
```

**Response 200:**
```json
{
  "updated": true
}
```

---

### `DELETE /teams/workspaces/{workspace_id}/members/{target_user_id}`

Remove a member. Requires `admin`+. Broadcasts `member_left` WebSocket event.

**Response 204:** _(no body)_

---

### `POST /teams/workspaces/{workspace_id}/transfer-ownership`

Transfer ownership to another member. Requires `owner` role.

**Request body:**
```json
{
  "target_user_id": "<uuid>"
}
```

**Response 200:**
```json
{
  "transferred": true,
  "workspace_id": "<uuid>",
  "new_owner": "<uuid>"
}
```

---

### `DELETE /teams/workspaces/{workspace_id}/leave`

Leave a workspace. If you are the only owner, you must transfer ownership first.

**Response 204:** _(no body)_

**Error 400:** Only owner — transfer first.

---

### `POST /teams/workspaces/{workspace_id}/share-links`

Create a read-only share link (no account required for recipients). Requires `admin`+.

**Request body:**
```json
{
  "label": "External Review Link",
  "expires_in_days": 7,
  "max_uses": 100
}
```

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `label` | string | — | Default: `"Share link"` |
| `expires_in_days` | int | — | 1–365. Null = never expires |
| `max_uses` | int | — | 1–100000. Null = unlimited |

**Response 201:**
```json
{
  "id": "<uuid>",
  "token": "<share_token>",
  "label": "External Review Link",
  "share_url": "https://app.calyphant.com/share/<token>",
  "role": "viewer",
  "expires_at": "2024-01-08T00:00:00+00:00",
  "max_uses": 100,
  "use_count": 0,
  "created_at": "2024-01-01T00:00:00+00:00"
}
```

---

### `GET /teams/workspaces/{workspace_id}/share-links`

List active share links. Requires `admin`+.

**Response 200:**
```json
{
  "share_links": [ /* same shape as POST response */ ]
}
```

---

### `DELETE /teams/workspaces/{workspace_id}/share-links/{token}`

Revoke a share link immediately. Broadcasts `share_link_revoked` WebSocket event, closing all active share-link sessions.

**Response 204:** _(no body)_

---

## 6. Connections

Connections represent persisted PostgreSQL database URLs (stored encrypted). All require authentication and a workspace context (workspace_id in the JWT).

---

### `POST /connections/test`

Test a PostgreSQL URL without persisting it.

**Request body:**
```json
{
  "url": "postgresql://user:pass@host:5432/dbname"
}
```

**Response 200:**
```json
{
  "success": true,
  "host": "ep-wild-fog-123456.us-east-2.aws.neon.tech",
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
    "has_pg_stat_statements": false,
    "extensions": [...],
    "privileges": {
      "is_read_only": false,
      "can_create_schema": true,
      "can_manage_extensions": false,
      "can_read_stats": false,
      "current_role": "myuser",
      "missing_roles": ["pg_monitor"],
      "privilege_warnings": [...]
    }
  },
  "was_sleeping": false,
  "error": null
}
```

**Detected cloud providers:** `neon`, `supabase`, `railway`, `render`, `aws_rds`, `google_cloud_sql`, `azure`, `local`, `unknown`

**Response 200 (on failure):**
```json
{
  "success": false,
  "error": "Authentication failed. Check your username and password.",
  "cloud_provider": "neon"
}
```

> Success is always HTTP 200. Check the `success` boolean.

---

### `POST /connections`

Test and persist a named connection in the workspace. Fails if the connection test fails.

**Request body:**
```json
{
  "url": "postgresql://user:pass@host:5432/dbname",
  "name": "Production DB",
  "keep_alive_enabled": false,
  "keep_alive_interval_seconds": 300
}
```

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `url` | string | ✓ | Valid PostgreSQL URL |
| `name` | string | ✓ | 1–120 chars |
| `keep_alive_enabled` | bool | — | Default `false`. Requires non-Explorer tier. |
| `keep_alive_interval_seconds` | int | — | 60–3600. Default 300. |

**Response 201:**
```json
{
  "id": "<uuid>",
  "workspace_id": "<uuid>",
  "name": "Production DB",
  "slug": "production-db",
  "host": "host.example.com",
  "port": 5432,
  "database": "mydb",
  "pg_version": "PostgreSQL 16.1",
  "cloud_provider": "neon",
  "status": "active",
  "last_connected_at": "2024-01-01T00:00:00+00:00",
  "keep_alive_enabled": false,
  "keep_alive_interval_seconds": 300,
  "capabilities": { ... },
  "created_at": "2024-01-01T00:00:00+00:00"
}
```

**Error 422:** Connection test failed — includes the test error.

**Error 409:** Name or database endpoint already exists in workspace.

**Error 403:** `keep_alive_enabled: true` on Explorer tier.

---

### `GET /connections`

List workspace connections.

**Query params:** `?limit=50&offset=0`

**Response 200:** `PaginatedResponse<Connection>` — items follow the connection shape above.

---

### `GET /connections/{connection_id}`

Get a single connection.

**Response 200:** Single connection object.

**Error 404:** Not found or not in this workspace.

---

### `PATCH /connections/{connection_id}`

Update metadata or keep-alive settings.

**Request body (all optional):**
```json
{
  "name": "New Name",
  "keep_alive_enabled": true,
  "keep_alive_interval_seconds": 600
}
```

**Response 200:** Updated connection object.

**Error 409:** Name conflict.

---

### `DELETE /connections/{connection_id}`

Soft-delete and **immediately scrub** the encrypted URL. The connection is irrecoverable after this call.

**Response 204:** _(no body)_

---

### `POST /connections/{connection_id}/ping`

Manual keep-alive ping. Tests connectivity and updates the connection status.

**Response 200:**
```json
{
  "success": true,
  "message": "Database is alive."
}
```

or

```json
{
  "success": false,
  "message": "Ping failed. Database may be sleeping."
}
```

---

### `POST /connections/{connection_id}/heartbeat`

Ephemeral UI heartbeat — call every ~4 minutes while the connection is open in the browser tab. Returns immediately (202), fires the network pulse in the background.

**Response 202:**
```json
{
  "status": "acknowledged"
}
```

---

### `POST /connections/{connection_id}/refresh`

Re-test the connection and update stored metadata (version, capabilities, provider detection).

**Response 200:** Updated connection object.

---

## 7. Schema Editor

DDL operations against a user's database. All endpoints require write privileges on the connection (returns 403 if the connection role is read-only).

**DDL Confirmation Pattern** — destructive operations use a two-phase flow:

1. **Phase 1** (`confirmed=false`): returns SQL preview + `confirm_token`. Nothing is executed.
2. **Phase 2** (`confirmed=true` + `confirm_token`): verifies token matches, executes SQL. Tokens expire in **15 minutes**.

**Standard SQL preview response:**
```json
{
  "sql": ["ALTER TABLE ...", "..."],
  "dry_run": false,
  "error": null,
  "requires_confirmation": false,
  "confirm_token": null,
  "message": "Execution successful.",
  "extensions_required": []
}
```

If `error` is non-null, the DDL failed; the value is the Postgres error message.

---

### `GET /schema/column-types`

Returns a catalogue of all supported column types with smart default suggestions and extension requirements.

**Response 200:**
```json
{
  "column_types": [
    {
      "type": "UUID",
      "name": "uuid",
      "requires_extension": null,
      "smart_defaults": [
        {"label": "Auto Generate (UUID4)", "value": "auto_uuid"},
        {"label": "Auto Generate (UUID7 — time-ordered)", "value": "auto_uuidv7"}
      ]
    },
    {
      "type": "VECTOR",
      "name": "vector",
      "requires_extension": "vector",
      "vector_dimension_presets": {
        "openai_small": 1536,
        "openai_large": 3072,
        "gemini": 768
      },
      "vector_dimensions_min": 1,
      "vector_dimensions_max": 16000
    }
  ]
}
```

---

### `GET /schema/index-methods`

Catalogue of all supported index methods.

**Response 200:**
```json
{
  "index_methods": [
    {
      "method": "btree",
      "requires_extension": null,
      "description": "Default B-tree index...",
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

### `GET /schema/{connection_id}`

Full schema snapshot (tables, views, enums, sequences, extensions).

**Query params:** `?schema_name=public`

**Response 200:** `SchemaSnapshot` object — see introspection section.

> ⚠️ Use this for initial load only. Do **not** poll. Subscribe to `schema_changed` WebSocket event and refetch on demand with a 250ms debounce.

---

### `GET /schema/{connection_id}/tables`

Lightweight table list from `pg_class`. Returns in **<5ms** regardless of table count.

**Query params:** `?schema_name=public`

**Response 200:**
```json
{
  "tables": [
    {
      "name": "users",
      "schema": "public",
      "kind": "table",
      "row_count_estimate": 150000,
      "comment": null
    }
  ],
  "total": 1
}
```

> **UI note:** `column_count` is intentionally absent. Render sidebar fully collapsed. Fetch column details only when a user expands a specific table.

**Kinds:** `"table"`, `"view"`, `"materialized_view"`

---

### `GET /schema/{connection_id}/tables/{table_name}`

Deep introspection for a single table — columns, indexes, foreign keys, constraints.

**Query params:** `?schema_name=public`

**Response 200:**
```json
{
  "name": "users",
  "schema": "public",
  "kind": "table",
  "columns": [
    {
      "name": "id",
      "data_type": "uuid",
      "nullable": false,
      "default": "gen_random_uuid()",
      "is_primary_key": true,
      "comment": null,
      "is_array": false,
      "element_type": null
    }
  ],
  "primary_key": ["id"],
  "foreign_keys": [
    {
      "name": "fk_users_workspace",
      "columns": ["workspace_id"],
      "referred_schema": "public",
      "referred_table": "workspaces",
      "referred_columns": ["id"],
      "on_delete": "CASCADE",
      "on_update": "NO ACTION"
    }
  ],
  "indexes": [
    {
      "name": "users_email_idx",
      "columns": ["email"],
      "unique": true,
      "partial": false,
      "predicate": null,
      "method": "btree"
    }
  ],
  "unique_constraints": [],
  "check_constraints": [],
  "row_count_estimate": 150000,
  "comment": null,
  "view_definition": null
}
```

---

### `POST /schema/{connection_id}/tables`

Create a new table.

**Request body:**
```json
{
  "table_name": "products",
  "schema_name": "public",
  "columns": [
    {
      "name": "id",
      "data_type": "UUID",
      "nullable": false,
      "default": "auto_uuid",
      "primary_key": true,
      "vector_dimensions": null
    },
    {
      "name": "embedding",
      "data_type": "VECTOR",
      "nullable": true,
      "vector_dimensions": 1536
    }
  ],
  "if_not_exists": false,
  "composite_pk": [],
  "dry_run": false
}
```

**Column fields:**

| Field | Type | Notes |
|-------|------|-------|
| `name` | string | Required |
| `data_type` | string | See column types catalogue |
| `nullable` | bool | Default `true` |
| `default` | string \| null | Smart defaults: `"auto_uuid"`, `"auto_uuidv7"`, `"now"`, `"current_timestamp"`, `"current_date"`, `"true"`, `"false"`, `"empty_object"`, `"empty_array"`, `"zero"`, `"one"` |
| `primary_key` | bool | Default `false` |
| `unique` | bool | Default `false` |
| `check` | object \| null | `{"operator": ">", "value": 0}` |
| `references` | string \| null | e.g. `"public.users(id)"` |
| `comment` | string \| null | Column comment |
| `vector_dimensions` | int | Required when `data_type: "VECTOR"`. Range 1–16000 |

**Check constraint operators:** `>`, `<`, `>=`, `<=`, `=`, `!=`, `IS NOT NULL`, `IS NULL`

**Response 200:** SQL preview response.

**Error 403:** Read-only connection or quota limit (max tables per connection reached).

---

### `PATCH /schema/{connection_id}/tables/{table_name}/rename`

Rename a table.

**Request body:**
```json
{
  "new_name": "products_v2",
  "schema_name": "public",
  "dry_run": false
}
```

**Response 200:** SQL preview response.

---

### `DELETE /schema/{connection_id}/tables/{table_name}`

Drop a table. **Two-phase confirmation required.**

**Query params:**
- `schema_name=public`
- `cascade=false`
- `dry_run=false`
- `confirmed=false`
- `confirm_token=<token>` (required when `confirmed=true`)

**Phase 1 response (confirmed=false):**
```json
{
  "sql": ["DROP TABLE IF EXISTS \"public\".\"products\";"],
  "dry_run": true,
  "requires_confirmation": true,
  "confirm_token": "<token>",
  "message": "This is a destructive operation. Review the SQL above, then re-submit with confirmed=true and the confirm_token to execute. Token expires in 15 minutes."
}
```

**Error 400 (expired/invalid token):**
```json
{
  "error": "confirm_token is invalid or expired...",
  "code": "HTTP_ERROR"
}
```

---

### `POST /schema/{connection_id}/columns`

Add a column to an existing table.

**Request body:**
```json
{
  "table_name": "products",
  "schema_name": "public",
  "column": {
    "name": "price",
    "data_type": "NUMERIC",
    "nullable": false,
    "default": "0"
  },
  "dry_run": false
}
```

**Response 200:** SQL preview response.

---

### `PATCH /schema/{connection_id}/columns`

Alter a column (rename, type change, nullability, default).

**Request body:**
```json
{
  "table_name": "products",
  "column_name": "price",
  "schema_name": "public",
  "new_name": "unit_price",
  "new_type": "DECIMAL(10,2)",
  "set_nullable": true,
  "set_default": "0.00",
  "drop_default": false,
  "dry_run": false
}
```

All alter fields are optional. **Response 200:** SQL preview response (may contain multiple statements).

---

### `DELETE /schema/{connection_id}/columns`

Drop a column. **Two-phase confirmation required.**

**Request body:**
```json
{
  "table_name": "products",
  "column_name": "old_field",
  "schema_name": "public",
  "cascade": false,
  "dry_run": false,
  "confirmed": false,
  "confirm_token": null
}
```

**Response 200:** SQL preview response (with `requires_confirmation: true` on Phase 1).

---

### `POST /schema/{connection_id}/indexes`

Create an index.

**Request body:**
```json
{
  "table_name": "products",
  "schema_name": "public",
  "index": {
    "name": "products_name_idx",
    "columns": ["name"],
    "unique": false,
    "method": "btree",
    "predicate": null,
    "vector_lists": null,
    "vector_m": null,
    "vector_ef_construction": null
  },
  "dry_run": false,
  "concurrently": false
}
```

For `concurrently: true` on live tables, the task is dispatched to a background Celery worker:

**Response 200 (background build):**
```json
{
  "sql": ["CREATE INDEX ..."],
  "dry_run": false,
  "message": "Background index build started. You will be notified when complete."
}
```

A `schema_changed` WebSocket event is broadcast when the build completes.

---

### `DELETE /schema/{connection_id}/indexes/{index_name}`

Drop an index. **Two-phase confirmation required.**

**Query params:** `schema_name=public`, `dry_run=false`, `confirmed=false`, `confirm_token=<token>`

**Response 200:** SQL preview response.

---

### `POST /schema/{connection_id}/constraints/fk`

Add a foreign key constraint.

**Request body:**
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
  "ref_schema": null,
  "dry_run": false
}
```

**Valid FK actions:** `NO ACTION`, `RESTRICT`, `CASCADE`, `SET NULL`, `SET DEFAULT`

**Response 200:** SQL preview response.

---

### `POST /schema/{connection_id}/constraints/check`

Add a check constraint (structured AST — no raw SQL injection possible).

**Request body:**
```json
{
  "table": "products",
  "name": "chk_price_positive",
  "column_name": "price",
  "constraint": {
    "operator": ">",
    "value": 0
  },
  "schema_name": "public",
  "dry_run": false
}
```

**Response 200:** SQL preview response.

---

### `POST /schema/{connection_id}/constraints/unique`

Add a unique constraint.

**Request body:**
```json
{
  "table": "users",
  "name": "uq_users_email",
  "columns": ["email"],
  "schema_name": "public",
  "dry_run": false
}
```

**Response 200:** SQL preview response.

---

### `DELETE /schema/{connection_id}/constraints/{constraint_name}`

Drop a constraint. **Two-phase confirmation required.**

**Request body:**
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

**Response 200:** SQL preview response.

---

### `GET /schema/{connection_id}/enums`

List all enums in the schema. Fast O(1) pg_type query.

**Query params:** `?schema_name=public`

**Response 200:**
```json
{
  "enums": [
    {
      "name": "user_status",
      "schema": "public",
      "values": ["active", "inactive", "banned"]
    }
  ],
  "total": 1
}
```

---

### `POST /schema/{connection_id}/enums`

Create an enum type.

**Request body:**
```json
{
  "name": "order_status",
  "values": ["pending", "processing", "shipped", "delivered"],
  "schema_name": "public",
  "dry_run": false
}
```

**Response 200:** SQL preview response.

---

### `POST /schema/{connection_id}/enums/{enum_name}/values`

Add a value to an existing enum.

**Request body:**
```json
{
  "value": "refunded",
  "after": "delivered",
  "before": null,
  "schema_name": "public",
  "dry_run": false
}
```

**Response 200:** SQL preview response.

---

### `PATCH /schema/{connection_id}/enums/{enum_name}/values`

Rename an enum value (requires Postgres 10+).

**Request body:**
```json
{
  "old_value": "banned",
  "new_value": "suspended",
  "schema_name": "public",
  "dry_run": false
}
```

**Response 200:** SQL preview response.

---

### `DELETE /schema/{connection_id}/enums/{enum_name}`

Drop an enum type. **Two-phase confirmation required.**

**Request body:**
```json
{
  "schema_name": "public",
  "cascade": false,
  "dry_run": false,
  "confirmed": false,
  "confirm_token": null
}
```

**Response 200:** SQL preview response.

---

### `PUT /schema/{connection_id}/tables/{table_name}/comment`

Set or clear a table comment.

**Request body:**
```json
{
  "comment": "Stores user accounts",
  "schema_name": "public",
  "dry_run": false
}
```

Pass `"comment": null` to clear. **Response 200:** SQL preview response.

---

### `PUT /schema/{connection_id}/tables/{table_name}/columns/{column_name}/comment`

Set or clear a column comment.

**Request body:**
```json
{
  "comment": "The user's primary email address",
  "schema_name": "public",
  "dry_run": false
}
```

**Response 200:** SQL preview response.

---

### `POST /schema/diff`

Request a background schema diff between two live connections. Returns a job ID immediately.

**Request body:**
```json
{
  "source_connection_id": "<uuid>",
  "target_connection_id": "<uuid>",
  "schema_name": "public"
}
```

**Response 202:**
```json
{
  "job_id": "<uuid-string>",
  "status": "PENDING",
  "result": null,
  "error": null
}
```

Poll `GET /schema/diff/{job_id}/status` until `status` is `COMPLETED` or `FAILED`.

**Rate limits by tier:**
- Explorer/unknown: 5/minute
- Builder/Team: 20/minute
- Mega Team/Enterprise: 60/minute

**Error 429:** Rate limit exceeded.

> **UI note:** Show an upgrade prompt if the user is rate-limited on the free tier.

---

### `GET /schema/diff/{job_id}/status`

Poll for diff job status.

**Response 200:**
```json
{
  "job_id": "<uuid-string>",
  "status": "COMPLETED",
  "result": {
    "source_label": "source",
    "target_label": "target",
    "changes": [
      {
        "kind": "table_added",
        "object_type": "table",
        "object_name": "new_table",
        "table_name": null,
        "detail": null,
        "is_destructive": false,
        "sql": "CREATE TABLE ..."
      }
    ],
    "sql": "CREATE TABLE new_table ...",
    "has_destructive_changes": false,
    "summary": "3 changes: 1 table added, 2 columns added.",
    "diff_source": "live"
  },
  "error": null
}
```

**Job statuses:** `PENDING`, `PROCESSING`, `COMPLETED`, `TIMEOUT`, `FAILED`

**Change kinds:** `table_added`, `table_dropped`, `column_added`, `column_dropped`, `column_modified`, `column_type_changed`, `index_added`, `index_dropped`, `constraint_added`, `constraint_dropped`, `extension_added`, `extension_dropped`, `enum_added`, `enum_modified`, `enum_dropped`, `sequence_added`, `sequence_dropped`

---

## 8. Schema Intelligence

---

### `POST /schema/{connection_id}/diff-against-sql`

Diff the live database against a raw SQL schema string. Returns a diff job.

**Request body:**
```json
{
  "schema_sql": "CREATE TABLE users (id UUID PRIMARY KEY, email TEXT NOT NULL);",
  "live_label": "live",
  "sql_label": "provided schema",
  "schema_name": "public"
}
```

**Response 202:** Same job response shape as `/schema/diff`. Poll `/schema/diff/{job_id}/status`.

---

### `POST /schema/{connection_id}/diff-against-calyph`

Diff the live database against the DDL in a `.calyph.gz` backup file.

**Request:** `multipart/form-data`

| Field | Type | Notes |
|-------|------|-------|
| `backup_file` | file | `.calyph.gz` file |
| `live_label` | string | Default `"live"` |
| `calyph_label` | string | Default `"backup schema"` |
| `schema_name` | string | Default `"public"` |

**Response 202:** Same job response shape. Poll `/schema/diff/{job_id}/status`.

**Error 400:** File not `.gz`, empty, missing schema DDL (v1 backups have no embedded DDL — only v2 does).

---

### `GET /schema/{connection_id}/export`

Stream the full schema as a `.sql` file. Returns `application/sql` — **not JSON**.

**Query params:** `?schema_name=public`

**Response 200:** Streaming SQL text.

**Response headers:**
```
Content-Disposition: attachment; filename="schema_mydb_public.sql"
X-Export-Database: mydb
X-Export-Stats-Tables: 12
X-Export-Stats-Views: 2
X-Export-Stats-MatViews: 0
X-Export-Stats-Enums: 3
```

> **UI note:** Use `response.blob()` to trigger a file download or `response.text()` to preview. Do **not** call `response.json()`.

---

### `GET /schema/{connection_id}/tables/{table_name}/export`

Export full DDL for a single table.

**Query params:**
- `schema_name=public`
- `include_indexes=true`
- `include_constraints=true`
- `include_drop=false`

**Response 200:**
```json
{
  "table": "users",
  "schema": "public",
  "kind": "table",
  "row_count_estimate": 150000,
  "sql": "-- Calyphant table export\nCREATE TABLE IF NOT EXISTS ...",
  "columns": [...],
  "primary_key": ["id"],
  "indexes": [...],
  "foreign_keys": [...],
  "check_constraints": [...],
  "unique_constraints": []
}
```

---

### `POST /schema/{connection_id}/snapshot`

Capture a schema snapshot before making visual edits. Call this **before** any create/alter operations.

**Query params:** `?schema_name=public`

**Response 200:**
```json
{
  "snapshot_id": "<uuid-string>",
  "captured_at": "2024-01-01T00:00:00+00:00",
  "table_count": 12,
  "redis_available": true
}
```

If `redis_available: false`, the snapshot could not be stored. In this case, use the manual migration workflow. Snapshots expire in **2 hours**.

---

### `POST /schema/{connection_id}/auto-migrate`

Diff the current schema against a pre-captured snapshot and automatically create a migration record.

**Request body:**
```json
{
  "snapshot_id": "<snapshot-uuid-string>",
  "label": "add_products_table",
  "schema_name": "public"
}
```

**Response 200 (changes detected):**
```json
{
  "created": true,
  "migration_id": "<uuid>",
  "version": "20240115_143022",
  "label": "add_products_table",
  "up_sql": "CREATE TABLE products (...);",
  "down_sql": "DROP TABLE IF EXISTS products;",
  "changes": [
    {
      "kind": "table_added",
      "object_type": "table",
      "object_name": "products",
      "table_name": null,
      "is_destructive": false
    }
  ],
  "message": "Migration 20240115_143022 created with 1 change(s)."
}
```

**Response 200 (no changes):**
```json
{
  "created": false,
  "message": "No schema changes detected since snapshot."
}
```

**Error 400:** Snapshot expired, invalid, or belongs to a different workspace/connection.

**Error 503:** Redis unavailable at diff time.

---

### `POST /schema/{connection_id}/history-diff`

Diff the schema at two points in migration history.

**Request body:**
```json
{
  "from_order_index": 5,
  "to_order_index": 10,
  "semantic": false,
  "scratch_url": null
}
```

> Prefer `from_order_index`/`to_order_index` over `from_version`/`to_version` — order indexes are stable.

For `semantic: true`, supply a `scratch_url` (writable Postgres URL). This runs `migra` for a deeper diff.

**Response 200:**
```json
{
  "from_version": "20240101_000000",
  "to_version": "20240115_143022",
  "migration_count": 5,
  "changes": [...],
  "up_sql": "-- Migration 6: ...\n...",
  "down_sql": "-- Rollback 10: ...\n...",
  "has_destructive_changes": false,
  "summary": "5 migrations: 2 table added, 3 columns added."
}
```

---

## 9. Migrations

---

### `GET /migrations/{connection_id}`

List migrations for a connection.

**Query params:**
- `applied=true|false` — filter by applied status
- `limit=100` (max 500)
- `offset=0`

**Response 200:** Array of migration objects:
```json
[
  {
    "id": "<uuid>",
    "connection_id": "<uuid>",
    "version": "20240115_143022",
    "label": "add_products_table",
    "checksum": "<sha256>",
    "up_sql": "CREATE TABLE products (...);",
    "down_sql": "DROP TABLE IF EXISTS products;",
    "applied": false,
    "applied_at": null,
    "rolled_back_at": null,
    "error": null,
    "order_index": 3,
    "generated_by": "manual",
    "syntax_valid": true,
    "has_conflict": false,
    "conflict_report": null,
    "created_at": "2024-01-15T14:30:22+00:00"
  }
]
```

**`generated_by` values:** `manual`, `diff`, `ai`, `auto`, `restore`

---

### `GET /migrations/{connection_id}/conflicts`

Get a consolidated conflict analysis for all pending migrations.

**Response 200:**
```json
{
  "pending_count": 3,
  "conflicted_count": 1,
  "has_divergent_heads": false,
  "divergent_head_versions": [],
  "conflicts": [
    {
      "migration_id": "<uuid>",
      "migration_version": "20240115_143022",
      "migration_label": "add_products_table",
      "blocker_id": "<uuid>",
      "blocker_version": "20240115_143000",
      "blocker_label": "another_migration",
      "conflict_type": "same_object",
      "affected_objects": ["products"],
      "description": "Both migrations modify: products. Applying both without review may fail..."
    }
  ],
  "resolution_options": ["accept", "rebase", "skip", "squash"],
  "summary": "1 of 3 pending migration(s) have conflicts."
}
```

---

### `POST /migrations/{connection_id}`

Create a migration record.

**Request body:**
```json
{
  "label": "add_products_table",
  "up_sql": "CREATE TABLE products (id UUID PRIMARY KEY, name TEXT NOT NULL);",
  "down_sql": "DROP TABLE IF EXISTS products;",
  "generated_by": "manual",
  "skip_validation": false,
  "skip_conflict_check": false
}
```

| Field | Notes |
|-------|-------|
| `skip_validation` | Skip dry-run SQL validation. Use when SQL references objects created by earlier pending migrations. |
| `skip_conflict_check` | Skip conflict detection. For programmatic/internal callers only. |

**Response 201:** Migration object.

If `has_conflict: true`, the migration is created but `apply` is blocked until the conflict is resolved.

**Error 403:** Read-only connection.

---

### `GET /migrations/{connection_id}/{migration_id}`

Get a single migration.

**Response 200:** Migration object.

---

### `DELETE /migrations/{connection_id}/{migration_id}`

Delete an unapplied migration.

**Response 204:** _(no body)_

**Error 400:** Migration is already applied (roll it back first).

---

### `POST /migrations/{connection_id}/{migration_id}/apply`

Apply a single migration.

**Request body:**
```json
{
  "force_apply": false
}
```

Set `force_apply: true` to override conflict blocking after manual review.

**Response 200:** Updated migration object.

**Error 400:** Already applied, syntax invalid, or has unresolved conflicts (without `force_apply`).

**Error 403:** Insufficient Postgres privileges.

> **UI note:** Expect up to **35s** response time for heavy DDL. Show a spinner. If the migration aborts, it will return `error` set with a message like `"Migration timed out (30s limit)."` or `"Lock acquisition timed out (2s limit)."`.

---

### `POST /migrations/{connection_id}/{migration_id}/rollback`

Roll back an applied migration (requires `down_sql`).

**Response 200:** Updated migration object.

**Error 400:** Not applied, no `down_sql`, or is a restore-info migration (informational only).

**Error 403:** Insufficient Postgres privileges.

---

### `POST /migrations/{connection_id}/{migration_id}/resolve`

Resolve a conflict on a pending migration.

**Request body:**
```json
{
  "strategy": "accept",
  "target_migration_id": null
}
```

**Strategies:**

| Strategy | `target_migration_id` | Effect |
|----------|----------------------|--------|
| `accept` | Not required | Clears conflict flag; apply proceeds normally |
| `rebase` | Required | Moves this migration to run after the target |
| `skip` | Not required | Marks applied without executing SQL |
| `squash` | Required | Merges this migration's SQL into target and deletes this record |

**Response 200:** Updated migration object (or the target for `squash`).

---

### `POST /migrations/{connection_id}/apply-all`

Apply all pending migrations in `order_index` order.

**Request body:**
```json
{
  "force_apply": false
}
```

Stops and returns 400 if any pending migration has unresolved conflicts (unless `force_apply: true`).

**Response 200:** Array of applied migration objects.

**Error 400:** Conflicted migrations exist.

**Error 403:** Insufficient Postgres privileges.

---

### `GET /migrations/{connection_id}/{migration_id}/export`

Export as Alembic-compatible `.py` file.

**Response 200:**
```json
{
  "filename": "20240115_143022_add_products_table.py",
  "content": "\"\"\"...\"\"\"\n\nfrom alembic import op\n\n..."
}
```

---

## 10. Query Engine

---

### `POST /query/{connection_id}/execute`

Execute a SQL query. Returns up to the user's tier row limit.

**Request body:**
```json
{
  "sql": "SELECT * FROM users LIMIT 100",
  "requested_limit": 100
}
```

`requested_limit` is clamped to the user's tier maximum (Explorer: 50k rows max per query result, varies by tier). Set lower for faster responses.

**Response 200:**
```json
{
  "columns": ["id", "email", "created_at"],
  "rows": [
    {"id": "...", "email": "user@example.com", "created_at": "2024-01-01T00:00:00+00:00"}
  ],
  "row_count": 1,
  "truncated": false,
  "duration_ms": 12,
  "error": null
}
```

If `error` is non-null, the query failed. HTTP status is still 200 — always check `error`.

**Error messages (in `error` field):**
- `"Query exceeded the Xs timeout and was cancelled by the server..."` — query too slow
- `"Syntax error: ..."` — SQL syntax error
- `"Table not found: ..."` — missing table
- `"Column not found: ..."` — missing column
- `"Insufficient privileges to execute this query."` — role too restricted

> DBA commands (`VACUUM`, `REINDEX`, `CREATE INDEX CONCURRENTLY`) are supported (no transaction wrapper enforced by this endpoint).

**Server-side timeout:** Tier-based. Explorer: 30s, Builder: 60s, Team: 120s, Mega Team: 300s, Enterprise: 600s.

---

### `POST /query/{connection_id}/stream`

Stream large query results as Server-Sent Events. See [SSE Streams](#19-sse-streams) section for event format.

**Request body:**
```json
{
  "sql": "SELECT * FROM large_table",
  "chunk_size": 500
}
```

`chunk_size`: 100–2000 rows per SSE chunk. Default 500.

Execution timeout is server-enforced by tier (same as execute). Returns SSE stream.

---

### `POST /query/{connection_id}/cancel`

Cancel a running query by its backend PID (obtained from the `meta` SSE event at stream start).

**Request body:**
```json
{
  "pid": 12345
}
```

**Response 200:**
```json
{
  "cancelled": true,
  "pid": 12345,
  "message": "Cancellation signal sent to backend PID 12345."
}
```

or

```json
{
  "cancelled": false,
  "pid": 12345,
  "message": "Backend PID 12345 not found or already finished."
}
```

---

### `POST /query/{connection_id}/explain`

Run `EXPLAIN` or `EXPLAIN ANALYZE` on a query.

**Request body:**
```json
{
  "sql": "SELECT * FROM users WHERE email = 'test@example.com'",
  "analyze": false,
  "buffers": false
}
```

`buffers` is only used when `analyze: true`.

**Response 200:**
```json
{
  "plan": [...],
  "text_plan": "Seq Scan on users  (cost=0.00..1.01 rows=1 width=...)",
  "analyzed": false
}
```

`plan` is the JSON plan array (Postgres `EXPLAIN (FORMAT JSON)` output). `text_plan` is the human-readable form.

---

### `POST /query/{connection_id}/describe`

Describe result columns for a SELECT query without executing it. Used by the chart feature.

**Request body:**
```json
{
  "sql": "SELECT id, created_at, amount FROM orders"
}
```

**Response 200:**
```json
{
  "columns": [
    {"name": "id", "pg_type": "uuid", "kind": "categorical", "nullable": true},
    {"name": "created_at", "pg_type": "timestamptz", "kind": "temporal", "nullable": true},
    {"name": "amount", "pg_type": "numeric", "kind": "numeric", "nullable": true}
  ]
}
```

**Column kinds:** `"numeric"`, `"temporal"`, `"categorical"`

---

### `GET /query/{connection_id}/history`

Get the current user's query history for a connection.

**Query params:** `?limit=50&offset=0` (max 200)

**Response 200:**
```json
{
  "history": [
    {
      "id": "<uuid>",
      "sql": "SELECT * FROM users",
      "duration_ms": 12,
      "row_count": 150,
      "error": null,
      "workspace_id": "<uuid>",
      "executed_at": "2024-01-15T14:30:22+00:00"
    }
  ]
}
```

---

### `DELETE /query/{connection_id}/history`

Clear all query history for this user on this connection.

**Response 204:** _(no body)_

---

### `GET /query/{connection_id}/saved`

List saved queries for the workspace + connection.

**Response 200:**
```json
{
  "saved": [
    {
      "id": "<uuid>",
      "name": "Active Users",
      "description": "Users active in last 30 days",
      "sql": "SELECT ...",
      "tags": ["reporting"],
      "is_public": true,
      "workspace_id": "<uuid>",
      "created_at": "2024-01-01T00:00:00+00:00"
    }
  ]
}
```

---

### `POST /query/{connection_id}/saved`

Save a query.

**Request body:**
```json
{
  "name": "Active Users",
  "sql": "SELECT * FROM users WHERE last_seen > NOW() - INTERVAL '30 days'",
  "description": "Users active in last 30 days",
  "tags": ["reporting"],
  "is_public": false
}
```

**Response 201:**
```json
{
  "id": "<uuid>",
  "name": "Active Users",
  "workspace_id": "<uuid>"
}
```

---

### `DELETE /query/{connection_id}/saved/{query_id}`

Delete a saved query.

**Response 204:** _(no body)_

---

## 11. Tables (Row CRUD)

Spreadsheet-style row editing. All operations require authentication and workspace context.

> **Identifier safety:** All table names, schema names, and column names must match `^[a-zA-Z0-9_]+$`. Non-alphanumeric/underscore identifiers are rejected with 422.

---

### `GET /tables/{connection_id}`

List all tables with size and row estimates.

**Query params:** `?schema_name=public`

**Response 200:**
```json
{
  "tables": [
    {
      "table_name": "users",
      "table_type": "BASE TABLE",
      "size": "2416 kB",
      "row_estimate": 150000,
      "column_count": 8
    }
  ]
}
```

---

### `POST /tables/{connection_id}/{table_name}/rows/query`

Fetch paginated rows with filtering and sorting.

**Request body:**
```json
{
  "filters": [
    {"column": "status", "operator": "eq", "value": "active"},
    {"column": "created_at", "operator": "gte", "value": "2024-01-01"}
  ],
  "sort": [
    {"column": "created_at", "direction": "desc"}
  ],
  "limit": 100,
  "offset": 0,
  "columns": null
}
```

**Filter operators:** `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `like`, `ilike`, `is_null`, `is_not_null`, `in`

For `in` operator, `value` must be an array: `{"column": "status", "operator": "in", "value": ["active", "pending"]}`.

**Query params:** `?schema_name=public`

**Response 200:**
```json
{
  "rows": [{"id": "...", "email": "..."}],
  "total": 1500,
  "columns": ["id", "email"],
  "limit": 100,
  "offset": 0
}
```

---

### `GET /tables/{connection_id}/{table_name}/stream`

Stream all table rows as SSE. See [SSE Streams](#19-sse-streams) section.

**Query params:** `?schema_name=public`

---

### `POST /tables/{connection_id}/{table_name}/rows`

Insert a single row.

**Request body:**
```json
{
  "data": {
    "email": "new@example.com",
    "name": "Alice",
    "status": "active"
  }
}
```

**Response 201:** The inserted row with all columns (via `RETURNING *`).

**Error 409 (unique constraint violation):**
```json
{
  "error": "...",
  "code": "HTTP_ERROR",
  "detail": {
    "message": "Insert into 'users' violates unique constraint 'users_email_key'",
    "constraint": "users_email_key",
    "db_detail": "Key (email)=(new@example.com) already exists."
  }
}
```

---

### `PATCH /tables/{connection_id}/{table_name}/rows/{pk_value}`

Update a single row by primary key.

**Query params:** `?schema_name=public&pk_column=id`

**Request body:**
```json
{
  "data": {
    "name": "Alice Smith",
    "status": "inactive"
  },
  "row_version": {
    "name": "Alice",
    "status": "active"
  }
}
```

`row_version` is a snapshot of column values at last read. Omitting it skips optimistic concurrency checking (not recommended for collaborative editing).

**Response 200:** Updated row with all columns.

**Error 409 (row locked by another user):**
```json
{
  "error": "...",
  "code": "HTTP_ERROR",
  "detail": {
    "message": "Row id=... in 'users' is currently being edited by colleague@example.com. Try again in a moment.",
    "holder": {
      "user_id": "<uuid>",
      "user_email": "colleague@example.com",
      "claimed_at": "2024-01-01T00:00:00+00:00",
      "ttl": 25
    }
  }
}
```

**Error 409 (stale row — another user modified it):**
```json
{
  "detail": {
    "message": "Row id=... in 'users' was modified by another user...",
    "conflicts": [
      {"column": "status", "expected": "active", "actual": "inactive"}
    ]
  }
}
```

**Error 404:** Row not found.

---

### `DELETE /tables/{connection_id}/{table_name}/rows/{pk_value}`

Delete a single row. **Two-phase confirmation.**

**Query params:** `?schema_name=public&pk_column=id&confirmed=false&cascade=false`

**Phase 1 (confirmed=false) response 200:**
```json
{
  "confirmed": false,
  "row": {"id": "...", "email": "..."},
  "message": "This will permanently delete 1 row from 'users' where id=.... Re-submit with confirmed=true to proceed."
}
```

**Phase 2 (confirmed=true) response 200:**
```json
{
  "confirmed": true,
  "deleted": true,
  "row": {"id": "...", "email": "..."}
}
```

**Error 409 (FK violation, cascade=false):**
```json
{
  "detail": {
    "message": "Cannot delete row id=... from 'users': foreign key constraint 'fk_orders_user' is violated...",
    "constraint": "fk_orders_user",
    "db_detail": "..."
  }
}
```

Pass `cascade=true` to allow cascading FK deletes (depends on the database FK `ON DELETE CASCADE` definition).

---

### `POST /tables/{connection_id}/{table_name}/rows/bulk-delete`

Bulk delete. **Two-phase confirmation.** Max 1000 rows per call.

**Request body:**
```json
{
  "pk_column": "id",
  "pk_values": ["uuid1", "uuid2", "uuid3"],
  "confirmed": false,
  "cascade": false
}
```

**Phase 1 (confirmed=false) response 200:**
```json
{
  "confirmed": false,
  "would_delete": 3,
  "sample_pks": ["uuid1", "uuid2", "uuid3"],
  "message": "This will permanently delete 3 row(s) from 'users'. Re-submit with confirmed=true to proceed."
}
```

**Phase 2 (confirmed=true) response 200:**
```json
{
  "confirmed": true,
  "deleted": 3
}
```

**Error 400:** More than 1000 rows requested.

---

### `POST /tables/{connection_id}/{table_name}/rows/bulk-update`

Bulk update. **Two-phase: preview then confirm.** Max 500 rows.

**Request body:**
```json
{
  "pk_column": "id",
  "rows": [
    {"id": "uuid1", "status": "inactive", "__version__": {"status": "active"}},
    {"id": "uuid2", "status": "inactive"}
  ],
  "confirmed": false
}
```

Each row dict must include `pk_column`. Optional `__version__` dict provides a snapshot for optimistic concurrency per row.

**Phase 1 (confirmed=false) response 200:**
```json
{
  "confirmed": false,
  "preview": [
    {
      "pk": "uuid1",
      "status": "would_update",
      "current": {"id": "uuid1", "status": "active"},
      "proposed": {"status": "inactive"},
      "changes": {"status": {"from": "active", "to": "inactive"}},
      "lock_holder": null,
      "stale_conflicts": []
    },
    {
      "pk": "uuid2",
      "status": "locked",
      "current": {"id": "uuid2", "status": "active"},
      "proposed": {"status": "inactive"},
      "changes": {},
      "lock_holder": {"user_email": "colleague@example.com", "ttl": 20},
      "stale_conflicts": []
    }
  ],
  "summary": {"would_update": 1, "not_found": 0, "locked": 1, "stale": 0}
}
```

**Preview row statuses:** `would_update`, `not_found`, `locked`, `stale`

**Phase 2 (confirmed=true) response 200:**
```json
{
  "updated": 1,
  "results": [
    {"pk": "uuid1", "status": "updated"},
    {"pk": "uuid2", "status": "not_found"}
  ]
}
```

**Error 409 (phase 2 only):** RowLockConflict or StaleRowError — rolls back the entire batch.

---

### `POST /tables/{connection_id}/{table_name}/rows/{pk_value}/undo`

Undo the most recent UPDATE for a row (reads audit log, single-level undo).

**Query params:** `?schema_name=public&pk_column=id`

**Response 200:**
```json
{
  "undone": true,
  "pk_column": "id",
  "pk_value": "uuid1",
  "table": "users",
  "schema": "public",
  "restored_row": {"id": "uuid1", "status": "active", ...}
}
```

**Error 404:** No undoable audit record found.

**Error 400:** Row no longer exists, or audit `before` snapshot is empty.

---

### `GET /tables/{connection_id}/{table_name}/pk`

Detect the primary key column.

**Query params:** `?schema_name=public`

**Response 200:**
```json
{
  "pk_column": "id",
  "columns": ["id", "email", "name", "created_at"]
}
```

---

### Row Editing Presence (Locking)

---

### `POST /tables/{connection_id}/{table_name}/rows/{pk_value}/lock`

Claim editing intent for a row. TTL is 30s — renew every ~15s.

**Query params:** `?schema_name=public`

**Response 200:**
```json
{
  "conflict": false,
  "holder": {
    "user_id": "<uuid>",
    "user_email": "me@example.com",
    "claimed_at": "2024-01-01T00:00:00+00:00"
  },
  "lock_key": "calyphant:row_lock:...",
  "ttl": 30,
  "redis_available": true
}
```

**Error 409:** Row already locked by another user.

**Error 429:** User has reached 50 concurrent row lock limit.

---

### `PUT /tables/{connection_id}/{table_name}/rows/{pk_value}/lock`

Heartbeat — renew an existing lock claim. Call every ~15s while editing.

**Query params:** `?schema_name=public`

**Response 200:**
```json
{
  "renewed": true
}
```

---

### `DELETE /tables/{connection_id}/{table_name}/rows/{pk_value}/lock`

Release editing intent.

**Query params:** `?schema_name=public`

**Response 200:**
```json
{
  "released": true
}
```

---

### `GET /tables/{connection_id}/{table_name}/locks`

List all active row editing locks for a table.

**Query params:** `?schema_name=public`

**Response 200:**
```json
{
  "locks": [
    {
      "user_id": "<uuid>",
      "user_email": "colleague@example.com",
      "claimed_at": "2024-01-01T00:00:00+00:00",
      "pk_value": "uuid1",
      "ttl": 18
    }
  ]
}
```

---

### Import

---

### `POST /tables/{connection_id}/import/init`

Initialize a chunked import session. Returns a session ID.

**Request body:**
```json
{
  "table_name": "products",
  "schema_name": "public",
  "columns": ["name", "price", "category"],
  "total_expected_rows": 50000
}
```

**Response 200:**
```json
{
  "import_session_id": "<uuid>",
  "chunk_size_limit": 5000,
  "status": "ready_for_chunks"
}
```

**Error 404:** Table not found.

**Error 400:** Column doesn't exist in target table.

---

### `POST /tables/{connection_id}/import/chunk`

Send up to 5000 rows per request.

**Request body:**
```json
{
  "import_session_id": "<uuid>",
  "chunk_index": 0,
  "rows": [
    {"name": "Widget", "price": "9.99", "category": "tools"},
    {"name": "Gadget", "price": "24.99", "category": "electronics"}
  ]
}
```

**Response 202:**
```json
{
  "chunk_index": 0,
  "inserted": 2,
  "status": "accepted"
}
```

**Error 402:** Tier row import limit reached.

**Error 404:** Session expired or invalid.

**Error 400:** Data type coercion error (includes row number).

> **UI note:** On 402, halt sending further chunks, show success for rows already imported, prompt upgrade to continue.

---

### Export

---

### `GET /tables/{connection_id}/{table_name}/export/csv`

Export table as streaming CSV.

**Query params:** `?schema_name=public&limit=100000` (max 500k)

**Response 200:** `text/csv` streaming response.

**Response header:**
```
Content-Disposition: attachment; filename="tablename.csv"
```

---

### `GET /tables/{connection_id}/{table_name}/export/json`

Export table as streaming JSON array.

**Query params:** `?schema_name=public&limit=100000` (max 500k)

**Response 200:** `application/json` streaming array.

---

## 12. Extensions

---

### `GET /extensions/{connection_id}`

List all available and installed extensions with metadata.

**Response 200:**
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
    }
  ],
  "installed_count": 3,
  "total_available": 42
}
```

**Extension categories:** `ai`, `data_types`, `geospatial`, `language`, `monitoring`, `performance`, `search`, `security`, `time_series`, `utility`, `other`

---

### `GET /extensions/{connection_id}/installed`

List only installed extensions.

**Response 200:**
```json
{
  "extensions": [...],
  "count": 3
}
```

---

### `GET /extensions/{connection_id}/{extension_name}`

Get detail and status for a specific extension.

**Response 200:** Single extension object.

**Error 404:** Extension not available on this Postgres server.

---

### `POST /extensions/{connection_id}/enable`

Install an extension (`CREATE EXTENSION IF NOT EXISTS`).

**Request body:**
```json
{
  "name": "vector",
  "schema_name": "public"
}
```

`name` must match `^[\w\-]+$`. `schema_name` must match `^[a-zA-Z_][a-zA-Z0-9_]*$`.

**Response 201:** Extension detail object (same as GET single extension).

**Error 400:**
- Insufficient privileges (requires superuser for some extensions)
- Extension not available on this server

---

### `DELETE /extensions/{connection_id}/{extension_name}`

Remove an extension.

**Request body:**
```json
{
  "cascade": false
}
```

**Response 200:**
```json
{
  "message": "Extension 'vector' removed."
}
```

**Error 400:**
- Dependent objects exist (use `cascade: true`)
- Insufficient privileges

---

## 13. Backups

---

### `GET /backups/{connection_id}`

List backups for a connection.

**Response 200:**
```json
{
  "backups": [
    {
      "id": "<uuid>",
      "label": "pre-migration-backup",
      "format": "calyph",
      "status": "completed",
      "size_bytes": 1048576,
      "part_count": 1,
      "total_rows": null,
      "schema_version": "20240115_143022",
      "schema_order_index": 5,
      "error": null,
      "created_at": "2024-01-15T00:00:00+00:00",
      "completed_at": "2024-01-15T00:02:33+00:00"
    }
  ]
}
```

**Formats:** `"calyph"` (proprietary, schema-aware) or `"sql"` (pg_dump output)

**Statuses:** `pending`, `running`, `completed`, `failed`, `restored`

---

### `POST /backups/{connection_id}`

Trigger a backup. Dispatches to background Celery worker; returns immediately.

**Request body:**
```json
{
  "label": "pre-migration-backup",
  "format": "calyph",
  "schema_only": false
}
```

**Response 202:**
```json
{
  "id": "<uuid>",
  "status": "pending",
  "size_bytes": null,
  "part_count": 1,
  "schema_version": "20240115_143022",
  "schema_order_index": 5
}
```

Poll `GET /backups/{connection_id}` to track status.

**Error 402:** Storage quota exceeded.

**Error 409:** Another backup already running for this connection.

**Error 429:** Workspace concurrent backup limit reached.

> **UI note:** Disable the "Trigger Backup" button while any backup has status `pending` or `running`.

---

### `POST /backups/{connection_id}/{backup_id}/restore`

Restore a backup. **Two-phase process.** Dispatches to background worker; returns a `job_id`.

**Phase 1 — conflict scan (strategy: null):**
```json
{
  "strategy": null
}
```

**Phase 1 response 202 (background job):**
```json
{
  "job_id": "<uuid-string>",
  "status": "PENDING",
  "result": null,
  "error": null
}
```

Poll `GET /backups/restore/{job_id}/status`. When `COMPLETED`, `result` contains the conflict report.

**Conflict report result:**
```json
{
  "phase": 1,
  "restore_session_id": "<session_uuid>",
  "has_conflicts": true,
  "conflict_report": {
    "users": {
      "new_rows": 500,
      "conflicting_count": 12,
      "conflicting_pks": ["uuid1", "uuid2", ...]
    }
  },
  "message": "Conflicts detected. Choose a strategy..."
}
```

**Phase 2 — execute:**
```json
{
  "strategy": "overwrite",
  "restore_session_id": "<session_uuid>",
  "per_row_overrides": null
}
```

**Strategies:** `skip` (skip conflicting rows), `overwrite` (UPDATE conflicting rows), `review` (per-row override via `per_row_overrides`)

**Phase 2 result:**
```json
{
  "phase": 2,
  "strategy": "overwrite",
  "restored_tables": ["users", "orders"],
  "skipped_rows": {"users": 0, "orders": 5},
  "schema_version": "20240115_143022",
  "schema_order_index": 5,
  "restore_migration_id": "<uuid>",
  "audit_warning": false
}
```

If `audit_warning: true`, the post-restore migration record failed to create after all retries (data was restored but audit trail incomplete).

---

### `GET /backups/restore/{job_id}/status`

Poll restore job status.

**Response 200:** Same `{job_id, status, result, error}` shape as diff jobs.

---

### `GET /backups/{connection_id}/{backup_id}/download`

Generate a presigned R2 download URL for a backup part.

**Query params:** `?part=1` (default 1)

**Response 200:**
```json
{
  "url": "https://r2-presigned-url...",
  "expires_in": 3600,
  "part": 1,
  "total_parts": 3
}
```

**Error 402:** Monthly egress bandwidth limit exceeded.

---

### `POST /backups/{connection_id}/diff`

Diff the embedded DDL schemas of two `.calyph` backups.

**Request body:**
```json
{
  "backup_a_id": "<uuid>",
  "backup_b_id": "<uuid>"
}
```

**Response 200:** Diff result object (same shape as schema diff result).

---

### `DELETE /backups/{connection_id}/{backup_id}`

Delete a backup and all its R2 parts.

**Response 204:** _(no body)_

---

### `POST /backups/{connection_id}/schedule`

Create or update a backup schedule for a connection. Requires non-Explorer tier.

**Request body:**
```json
{
  "cron": "0 2 * * *",
  "label_template": "scheduled-{date}",
  "format": "calyph",
  "schema_only": false
}
```

`{date}` in `label_template` is replaced with `YYYY-MM-DD` at run time.

**Response 201:**
```json
{
  "id": "<uuid>",
  "connection_id": "<uuid>",
  "cron": "0 2 * * *",
  "next_run": "2024-01-16T02:00:00+00:00",
  "enabled": true
}
```

**Error 403:** Explorer tier (no scheduling) or minimum interval violation (frequency too high for tier).

**Error 400:** Invalid cron expression.

---

### `GET /backups/{connection_id}/schedule`

Get the current schedule for a connection.

**Response 200:**
```json
{
  "id": "<uuid>",
  "cron": "0 2 * * *",
  "label_template": "scheduled-{date}",
  "format": "calyph",
  "schema_only": false,
  "enabled": true,
  "next_run": "2024-01-16T02:00:00+00:00",
  "last_run": "2024-01-15T02:00:00+00:00",
  "last_backup_id": "<uuid>"
}
```

---

### `DELETE /backups/{connection_id}/schedule`

Delete the backup schedule for a connection.

**Response 204:** _(no body)_

---

## 14. Monitoring

---

### `GET /monitoring/{connection_id}/overview`

Database overview metrics. Gracefully degrades if the role lacks `pg_monitor`.

**Query params:** `?schema_name=public`

**Response 200 (full access):**
```json
{
  "total_size": "245 MB",
  "total_bytes": 256901120,
  "active_connections": 12,
  "max_connections": 100,
  "tables": 24,
  "indexes": 48,
  "cache_hit_ratio": 98.72,
  "database_name": "mydb",
  "pg_version": "PostgreSQL 16.1",
  "monitoring_available": true,
  "restricted_features": []
}
```

**Response 200 (restricted role):**
```json
{
  "total_size": "245 MB",
  "monitoring_available": false,
  "restricted_features": ["active_connections", "cache_hit_ratio", "pg_stat_activity"],
  "restriction_message": "Some monitoring stats are unavailable: ... Grant the pg_monitor role for full monitoring access."
}
```

All monitoring endpoints follow this pattern: available data is returned, restricted fields include `restricted: true` and `restriction_message`.

---

### `GET /monitoring/{connection_id}/tables`

Table sizes and row estimates.

**Query params:** `?schema_name=public`

**Response 200:**
```json
{
  "tables": [
    {
      "table_name": "orders",
      "total_size": "128 MB",
      "table_size": "90 MB",
      "index_size": "38 MB",
      "total_bytes": 134217728,
      "row_estimate": 500000,
      "has_indexes": true,
      "xid_age": 1000
    }
  ],
  "restricted": false
}
```

---

### `GET /monitoring/{connection_id}/indexes`

Index statistics (scan counts, size, unused detection).

**Query params:** `?schema_name=public`

**Response 200:**
```json
{
  "indexes": [
    {
      "index_name": "orders_user_id_idx",
      "table_name": "orders",
      "size": "32 MB",
      "size_bytes": 33554432,
      "scans": 150000,
      "tuples_read": 75000,
      "tuples_fetched": 70000,
      "is_unique": false,
      "is_primary": false,
      "is_unused": false
    }
  ],
  "restricted": false
}
```

---

### `GET /monitoring/{connection_id}/queries`

Slow queries from `pg_stat_statements`.

**Query params:** `?min_ms=100&limit=20`

**Response 200:**
```json
{
  "queries": [
    {
      "query": "SELECT * FROM orders WHERE ...",
      "calls": 10000,
      "avg_ms": 250.5,
      "total_ms": 2505000.0,
      "min_ms": 10.0,
      "max_ms": 5000.0,
      "rows": 50000,
      "cache_hit_pct": 85.0
    }
  ],
  "restricted": false
}
```

Restricted if `pg_stat_statements` is not installed or role lacks access.

---

### `GET /monitoring/{connection_id}/locks`

Active row/table locks.

**Response 200:**
```json
{
  "locks": [
    {
      "pid": 12345,
      "mode": "RowExclusiveLock",
      "granted": true,
      "locktype": "relation",
      "table_name": "orders",
      "query": "UPDATE orders SET ...",
      "state": "active",
      "duration": "0:00:01.234567",
      "wait_event_type": null,
      "wait_event": null
    }
  ],
  "restricted": false
}
```

---

### `GET /monitoring/{connection_id}/connections`

Connection pool statistics.

**Response 200:**
```json
{
  "active": 5,
  "idle": 10,
  "idle_in_transaction": 1,
  "waiting_on_lock": 0,
  "total": 16,
  "max_connections": 100
}
```

---

### `GET /monitoring/{connection_id}/cache`

Buffer cache hit statistics.

**Response 200:**
```json
{
  "heap_read": 1000,
  "heap_hit": 50000,
  "table_cache_hit_ratio": 98.04,
  "idx_read": 500,
  "idx_hit": 25000,
  "index_cache_hit_ratio": 98.04
}
```

---

### `GET /monitoring/{connection_id}/bloat`

Table bloat estimates.

**Query params:** `?schema_name=public`

**Response 200:**
```json
{
  "bloat": [
    {
      "schemaname": "public",
      "tablename": "events",
      "real_size": "500 MB",
      "bloat_size": "200 MB",
      "bloat_ratio_pct": 40.0
    }
  ],
  "restricted": false
}
```

---

### `POST /monitoring/{connection_id}/recommendations`

AI-powered index recommendations. Rate limited: **3/minute**.

**Query params:** `?schema_name=public&min_ms=100`

**Response 200:**
```json
{
  "connection_id": "<uuid>",
  "schema": "public",
  "recommendation_count": 3,
  "recommendations": [
    {
      "title": "Add index on orders.user_id",
      "reason": "Frequently filtered in WHERE clauses, currently causing sequential scans",
      "impact": "high",
      "sql": "CREATE INDEX CONCURRENTLY idx_orders_user_id ON orders (user_id);",
      "table": "orders",
      "affected_queries": ["SELECT * FROM orders WHERE user_id = ..."]
    }
  ],
  "note": "Use POST /monitoring/{connection_id}/recommendations/apply to create a migration..."
}
```

---

### `POST /monitoring/{connection_id}/recommendations/apply`

Create (and optionally immediately apply) a migration from a recommendation.

**Request body:**
```json
{
  "sql": "CREATE INDEX CONCURRENTLY idx_orders_user_id ON orders (user_id);",
  "label": "add_orders_user_id_index",
  "apply_immediately": false
}
```

**Response 200:**
```json
{
  "migration_id": "<uuid>",
  "version": "20240115_143022",
  "label": "add_orders_user_id_index",
  "sql": "CREATE INDEX ...",
  "syntax_valid": true,
  "applied": false,
  "apply_error": null,
  "message": "Migration 20240115_143022 created and pending review."
}
```

---

## 15. AI Assistant

All AI endpoints require a workspace context and consume from a daily quota.

---

### `GET /ai/status`

Check AI availability.

**Response 200:**
```json
{
  "available": true,
  "default_model": "gemini-2.5-flash",
  "thinking_model": "gemini-2.5-flash-thinking"
}
```

---

### `GET /ai/quota`

Current user's AI quota status.

**Response 200:**
```json
{
  "tier": "builder",
  "daily_limit": 200,
  "used_today": 15,
  "remaining": 185,
  "unlimited": false,
  "resets_at": "2024-01-16T00:00:00+00:00"
}
```

---

### `POST /ai/{connection_id}/sql`

Translate natural language to SQL. **SSE stream.** Requires schema cache to be synced first.

**Rate limit:** Tier-based AI rate limit (default 10/minute).

**Request body:**
```json
{
  "natural_language": "Show me all users who signed up in the last 30 days",
  "use_thinking_model": false
}
```

`use_thinking_model: true` uses the advanced reasoning model and burns **3x quota**.

**Response:** SSE stream. See [SSE Streams — AI](#ai-sse-events) section.

**Error 400:** Schema cache not ready (must sync connection first).

**Error 429:** Daily AI quota exhausted.

**Error 503:** AI features disabled.

---

### `POST /ai/{connection_id}/explain`

Explain a SQL query in plain English. **SSE stream.**

**Request body:**
```json
{
  "sql": "SELECT u.*, COUNT(o.id) FROM users u LEFT JOIN orders o ON u.id = o.user_id GROUP BY u.id",
  "use_thinking_model": false
}
```

**Response:** SSE stream. See [SSE Streams — AI](#ai-sse-events) section.

---

### `POST /ai/{connection_id}/optimize`

Analyze SQL and return structured indexing and rewrite suggestions. **Not streaming — returns JSON directly.**

**Request body:**
```json
{
  "sql": "SELECT * FROM orders WHERE user_id = $1 AND status = 'pending'",
  "use_thinking_model": false
}
```

**Response 200:**
```json
{
  "suggestions": {
    "indexes": [
      "CREATE INDEX CONCURRENTLY idx_orders_user_status ON orders (user_id, status);"
    ],
    "rewrites": [
      {
        "original": "SELECT * FROM orders ...",
        "improved": "SELECT id, status, total FROM orders ...",
        "reason": "Avoid SELECT * to reduce I/O"
      }
    ],
    "warnings": ["Query returns potentially unbounded result set without LIMIT"]
  },
  "model_used": "gemini-2.5-flash"
}
```

**Error 400:** Schema cache not ready.

---

## 16. Billing

---

### `GET /billing/plans`

List all plans with prices in NGN and USD.

**Response 200:**
```json
{
  "supported_currencies": ["NGN", "USD"],
  "plans": [
    {
      "tier": "builder",
      "prices": {
        "NGN": {"amount_minor": 1700000, "display": "₦17,000", "currency": "NGN"},
        "USD": {"amount_minor": 1200, "display": "$12.00", "currency": "USD"}
      },
      "limits": {
        "connections": 10,
        "backups": 100,
        "backup_retention_days": 60,
        "workspace_members": 1,
        "saved_queries": 500,
        "ai_requests_per_day": 200,
        "streaming_rows": 1000000,
        "query_timeout_seconds": 180
      },
      "features": ["basic_editor", "schema_viewer", "query_editor", "ai_assist", "backups", "migrations", "extensions"]
    }
  ]
}
```

Amounts are in **minor units** (kobo for NGN, cents for USD).

---

### `GET /billing/me`

Current subscription and billing info.

**Response 200:**
```json
{
  "tier": "builder",
  "workspace_id": "<uuid>",
  "status": "active",
  "billing_currency": "USD",
  "current_period_end": "2024-02-01T00:00:00+00:00",
  "cancelled_at": null
}
```

---

### `POST /billing/checkout`

Initiate a Flutterwave payment for a plan upgrade.

**Request body:**
```json
{
  "tier": "builder",
  "currency": "USD",
  "redirect_url": "https://yourapp.com/billing/success",
  "workspace_id": "<uuid>"
}
```

| Field | Notes |
|-------|-------|
| `tier` | `builder`, `team`, or `mega_team` (not `explorer` or `enterprise`) |
| `currency` | `"USD"` or `"NGN"` |
| `workspace_id` | Required for `team`/`mega_team` plans |

**Response 200:**
```json
{
  "payment_link": "https://checkout.flutterwave.com/...",
  "tx_ref": "caly_<user_id>_<random>",
  "amount": 12.00,
  "amount_display": "$12.00",
  "currency": "USD"
}
```

**Error 400:** Invalid tier, missing workspace for team plan, etc.

**Error 403:** Only `owner`/`admin` can upgrade team workspaces.

---

### `POST /billing/webhook`

Flutterwave webhook receiver. **Not for frontend use.** Requires `verif-hash` header.

---

### `GET /billing/limits`

Current usage limits for the authenticated user/workspace.

**Response 200:**
```json
{
  "tier": "builder",
  "limits": {
    "connections": 10,
    "backups": 100,
    "backup_retention_days": 60,
    "workspace_members": 1,
    "saved_queries": 500,
    "ai_requests_per_day": 200,
    "streaming_rows": 1000000,
    "query_timeout_seconds": 180
  },
  "features": ["basic_editor", "schema_viewer", "query_editor", "ai_assist", "backups", "migrations", "extensions"]
}
```

---

### `GET /billing/invoices`

Payment history.

**Response 200:**
```json
{
  "invoices": [
    {
      "id": "<uuid>",
      "amount_minor": 1200,
      "amount_display": "$12.00",
      "currency": "USD",
      "status": "successful",
      "tier": "builder",
      "created_at": "2024-01-01T00:00:00+00:00"
    }
  ]
}
```

---

### `GET /billing/contact-sales`

Enterprise plan info.

**Response 200:**
```json
{
  "tier": "enterprise",
  "checkout_enabled": false,
  "message": "Enterprise is customized. Contact sales to negotiate limits and pricing.",
  "email": "sales@calyphant.com"
}
```

---

## 17. Notifications

---

### `GET /notifications`

List user's notifications.

**Query params:**
- `unread_only=false`
- `include_deleted=false`
- `limit=50` (default)
- `offset=0`

**Response 200:**
```json
[
  {
    "id": "<uuid>",
    "kind": "schema_migration_success",
    "title": "Migration applied: add_products_table",
    "body": "Version 20240115_143022 applied successfully.",
    "action_url": "/dashboard/connections/<uuid>/migrations",
    "read": false,
    "is_pinned": false,
    "created_at": "2024-01-15T14:30:22+00:00",
    "deleted_at": null
  }
]
```

**Notification kinds:** `user_verify_email`, `user_signup`, `password_reset`, `security_new_login`, `team_invite_received`, `team_invite_accepted`, `team_role_changed`, `db_connection_success`, `db_connection_failed`, `schema_migration_success`, `schema_migration_failed`, `backup_completed`, `backup_failed`, `billing_plan_upgraded`, `platform_update`

---

### `GET /notifications/unread-count`

**Response 200:**
```json
{
  "unread": 5
}
```

---

### `PATCH /notifications/{notification_id}/read`

Mark a notification as read.

**Response 200:**
```json
{
  "read": true
}
```

---

### `PATCH /notifications/{notification_id}/pin`

Pin or unpin a notification (pinned notifications float to the top of the list).

**Query params:** `?pin_state=true`

**Response 200:**
```json
{
  "is_pinned": true
}
```

---

### `DELETE /notifications/{notification_id}`

Soft-delete (archive) a notification.

**Response 200:**
```json
{
  "archived": true
}
```

> **UI note:** Show a toast with an "Undo" button that calls `/notifications/{id}/restore` within ~5 seconds.

---

### `PATCH /notifications/{notification_id}/restore`

Restore an archived notification.

**Response 200:**
```json
{
  "restored": true
}
```

---

### `DELETE /notifications/{notification_id}/hard`

Permanently delete a notification. Non-recoverable.

**Response 204:** _(no body)_

> **UI note:** Only use when emptying trash. Show a confirmation dialog.

---

## 18. Admin

All endpoints require `is_superadmin: true` in the JWT. Regular users receive 403.

---

### `GET /admin/users`

List all platform users.

**Query params:** `?search=&tier=&is_active=&limit=50&offset=0`

**Response 200:**
```json
{
  "users": [
    {
      "id": "<uuid>",
      "email": "user@example.com",
      "full_name": "Jane Doe",
      "tier": "builder",
      "is_active": true,
      "is_verified": true,
      "is_superadmin": false,
      "created_at": "2024-01-01T00:00:00+00:00"
    }
  ],
  "total": 1000,
  "limit": 50,
  "offset": 0
}
```

---

### `GET /admin/users/{id}`

Get user detail.

**Response 200:** User object + `preferences` field.

---

### `PATCH /admin/users/{id}/tier`

Override a user's billing tier.

**Request body:**
```json
{
  "tier": "team"
}
```

**Response 200:**
```json
{
  "tier": "team"
}
```

---

### `PATCH /admin/users/{id}/ban`

Ban or unban a user.

**Request body:**
```json
{
  "ban": true
}
```

**Response 200:**
```json
{
  "banned": true
}
```

**Error 400:** Cannot ban a superadmin.

---

### `PATCH /admin/users/{id}/verify`

Force-verify a user's email.

**Response 200:**
```json
{
  "verified": true
}
```

---

### `GET /admin/stats`

Platform-wide usage statistics.

**Response 200:**
```json
{
  "users": {
    "total": 5000,
    "new_last_30_days": 250,
    "by_tier": {"explorer": 4000, "builder": 800, "team": 200}
  },
  "connections": 1200,
  "backups": 15000,
  "migrations_applied": 8000
}
```

---

### `GET /admin/audit`

Audit log viewer.

**Query params:** `?filter_user_id=&action=&limit=100&offset=0` (max 500)

**Response 200:**
```json
{
  "logs": [
    {
      "id": "<uuid>",
      "user_id": "<uuid>",
      "action": "table_row.update",
      "resource_type": "table_row",
      "resource_id": "public.users:uuid1",
      "diff": {"before": {...}, "after": {...}},
      "ip_address": "1.2.3.4",
      "created_at": "2024-01-15T14:30:22+00:00"
    }
  ]
}
```

---

### `POST /admin/flags`

Set a user-level feature flag override.

**Request body:**
```json
{
  "flag_name": "ai_assist",
  "user_id": "<uuid>",
  "enabled": true,
  "ttl_days": 30
}
```

**Response 200:**
```json
{
  "set": true,
  "flag": "ai_assist",
  "user_id": "<uuid>",
  "enabled": true
}
```

---

### `DELETE /admin/flags/{flag_name}/{target_user_id}`

Remove a feature flag override.

**Response 200:**
```json
{
  "removed": true
}
```

---

## 19. SSE Streams

Server-Sent Events streams use `text/event-stream` media type. Each event is:

```
data: {"type": "...", ...}\n\n
```

---

### Connection Headers

All SSE endpoints return these headers:
```
Content-Type: text/event-stream
Cache-Control: no-cache
X-Accel-Buffering: no
Content-Encoding: none
Connection: keep-alive
Transfer-Encoding: chunked
```

---

### Initial Buffer Flush

Every SSE stream begins with a 4096-byte comment to flush proxy buffers:
```
: <4096 spaces>

```

This is not a data event — ignore it.

---

### Query Stream Events (`POST /query/{connection_id}/stream`)

**First event — backend PID (for cancellation):**
```json
{"type": "meta", "pid": 12345}
```

**Data chunk events:**
```json
{
  "type": "chunk",
  "chunk": 0,
  "columns": ["id", "email", "created_at"],
  "rows": [
    {"id": "...", "email": "..."},
    ...
  ],
  "count": 500
}
```

**Completion event:**
```json
{"type": "done"}
```

**Error event:**
```json
{
  "type": "error",
  "error": "Query exceeded the 120s timeout and was cancelled..."
}
```

**Heartbeat (keep-alive, when no data for 10s):**
```
: heartbeat

```

---

### Table Stream Events (`GET /tables/{connection_id}/{table_name}/stream`)

**Data chunk events:**
```json
{
  "chunk": 0,
  "rows": [...],
  "count": 500
}
```

**Completion event:**
```json
{"done": true}
```

**Error event:**
```json
{"error": "..."}
```

---

### AI SSE Events

Used by `/ai/{connection_id}/sql` and `/ai/{connection_id}/explain`.

**Text chunk event:**
```json
{"type": "chunk", "text": "SELECT u.id, u.email FROM users u WHERE..."}
```

**Completion event:**
```json
{"type": "done"}
```

**Error event:**
```json
{"type": "error", "error": "The AI provider rejected the request."}
```

---

### Client Disconnect Handling

When a client disconnects mid-stream:
1. The server detects disconnection and sends a `pg_cancel_backend()` signal to cancel the running query.
2. No further events are sent.
3. The frontend does **not** need to call the cancel endpoint in this case.

To manually cancel (e.g., user clicks "Stop"): use the PID from the `meta` event and call `POST /query/{connection_id}/cancel`.

---

## 20. WebSocket

### Connection

```
WSS /api/v1/teams/workspaces/{workspace_id}/ws?token=<access_token>
```

The `token` query parameter accepts:
- A valid JWT access token
- A share link token (read-only guest access)

**Connection flow:**
1. Send WS upgrade request with `?token=<token>`
2. Server validates token; if invalid, closes with code `4003` immediately
3. If valid, connection is established and the client receives real-time workspace events

---

### Close Codes

| Code | Meaning | Reconnect? |
|------|---------|-----------|
| `1000` | Normal closure | Yes |
| `1008` | Policy violation (rate limit exceeded) | **No — use exponential backoff, minimum 5s** |
| `4001` | Token missing | No — fix auth |
| `4003` | Access revoked (workspace deleted, kicked, share link revoked, invalid token) | **Never reconnect** |

---

### Ping/Pong

The server sends a `{"type": "ping"}` every 30s of inactivity. Reply with:

```json
{"type": "ping"}
```

The server responds with `{"type": "pong"}`.

---

### Ingress Rate Limit

The server enforces a token bucket: **50 burst frames, refilling at 5 frames/second** per connection. Exceeding this results in close code `1008`.

> **UI note:** Do not programmatically spam the WebSocket. One message per user interaction.

---

### Inbound Events (Server → Client)

All events follow the `SignalEvent` schema:

```typescript
{
  event: string;          // event type
  workspace_id: string;   // UUID
  entity_id?: string;     // UUID or token (context-dependent)
  role?: string;          // role if applicable
  // additional fields may be present
}
```

#### Schema Events

| `event` | Description | Additional Fields |
|---------|-------------|-------------------|
| `schema_changed` | DDL operation completed | `connection_id`, `change_kind`, `object_name`, `table_name` |

`change_kind` values: `table_created`, `table_renamed`, `table_dropped`, `column_added`, `column_altered`, `column_dropped`, `index_created`, `index_dropped`, `fk_added`, `constraint_dropped`, `unique_constraint_added`, `check_constraint_added`, `enum_created`, `enum_dropped`, `enum_value_added`, `enum_value_renamed`, `table_comment_set`, `column_comment_set`

> **UI note:** Debounce `schema_changed` refetches by at least **250ms** to prevent Postgres pool exhaustion.

#### Migration Events

| `event` | Description | Additional Fields |
|---------|-------------|-------------------|
| `migration_applied` | Migration successfully applied | `connection_id`, `migration_version`, `migration_label` |
| `migration_rolled_back` | Migration rolled back | `connection_id`, `migration_version`, `migration_label` |
| `migration_failed` | Migration failed | `connection_id`, `migration_version`, `migration_label`, `error` |

#### Workspace / Team Events

| `event` | Description | Additional Fields |
|---------|-------------|-------------------|
| `member_joined` | New member accepted an invite | `entity_id` (user UUID), `role` |
| `member_left` | Member removed or left | `entity_id` (user UUID) |
| `workspace_deleted` | Workspace was deleted | — |

> **UI note (workspace_deleted):** Close code is `4003`. Do not reconnect.

#### Row Presence Events

| `event` | Description | Additional Fields |
|---------|-------------|-------------------|
| `row_lock_claimed` | A user started editing a row | `connection_id`, `schema`, `table`, `pk_value`, `holder` |
| `row_lock_released` | A user stopped editing a row | `connection_id`, `schema`, `table`, `pk_value` |

`holder` shape:
```json
{
  "user_id": "<uuid>",
  "user_email": "user@example.com",
  "claimed_at": "2024-01-01T00:00:00+00:00"
}
```

#### Share Link Events

| `event` | Description | Additional Fields |
|---------|-------------|-------------------|
| `share_link_revoked` | A share link was revoked | `entity_id` (the token that was revoked) |

> **UI note (share_link_revoked):** If the current session authenticated via share link and `entity_id` matches the token used, the server will close the WS with code `4003`. Redirect to a "Link expired" page.

#### Toast / UI Events

| `event` | Description | Additional Fields |
|---------|-------------|-------------------|
| `ui_toast` | Transient notification (no inbox entry) | `meta.title`, `meta.body`, `meta.kind`, `meta.priority` |

---

## 21. Error Reference

### HTTP Status Codes

| Status | When |
|--------|------|
| 200 | Success (also used for queries that return data-level errors) |
| 201 | Resource created |
| 202 | Background job accepted |
| 204 | Success, no response body |
| 400 | Bad request / invalid input |
| 401 | Missing or invalid auth token |
| 402 | Payment required / tier limit exceeded |
| 403 | Authenticated but forbidden (role, privilege, or tier) |
| 404 | Resource not found |
| 409 | Conflict (duplicate, locked row, active backup in progress) |
| 413 | Request payload exceeds 1MB |
| 422 | Validation error (Pydantic) |
| 429 | Rate limit exceeded |
| 500 | Internal server error |
| 503 | Service unavailable (DB unreachable, Redis down, AI disabled) |

---

### Validation Error (422)

Validation errors return a detailed breakdown:

```json
{
  "error": "Request validation failed.",
  "code": "VALIDATION_ERROR",
  "detail": [
    {
      "field": "body → email",
      "message": "value is not a valid email address",
      "type": "value_error.email"
    }
  ],
  "request_id": "<uuid>"
}
```

---

### Row CRUD Conflict Errors (409)

**Unique constraint violation:**
```json
{
  "detail": {
    "message": "Insert into 'users' violates unique constraint 'users_email_key'",
    "constraint": "users_email_key",
    "db_detail": "Key (email)=(test@example.com) already exists."
  }
}
```

**Row locked:**
```json
{
  "detail": {
    "message": "Row id=... is currently being edited by colleague@example.com.",
    "holder": {
      "user_id": "<uuid>",
      "user_email": "colleague@example.com",
      "claimed_at": "...",
      "ttl": 20
    }
  }
}
```

**Stale row:**
```json
{
  "detail": {
    "message": "Row id=... was modified by another user since you last loaded it.",
    "conflicts": [
      {"column": "status", "expected": "active", "actual": "inactive"}
    ]
  }
}
```

**FK violation (on delete):**
```json
{
  "detail": {
    "message": "Cannot delete row id=... from 'users': foreign key constraint 'fk_orders_user' is violated...",
    "constraint": "fk_orders_user",
    "db_detail": "Key (user_id)=(uuid1) is still referenced from table \"orders\"."
  }
}
```

---

### Rate Limit Error (429)

```json
{
  "error": "Too Many Requests",
  "code": "HTTP_ERROR"
}
```

The `Retry-After` header is not set. Implement exponential backoff.

---

### Read-Only Connection Error (403)

```json
{
  "error": "...",
  "code": "HTTP_ERROR",
  "detail": {
    "message": "CREATE TABLE requires write access, but role 'readonly_user' has read-only privileges on this database.",
    "code": "READ_ONLY_CONNECTION",
    "hint": "Connect with a role that has CREATE/ALTER/DROP privileges on the public schema to perform schema changes.",
    "current_role": "readonly_user",
    "missing_privileges": ["write access on public schema"]
  }
}
```

---

### DDL Insufficient Privileges Error (403)

```json
{
  "detail": {
    "message": "Insufficient privileges to apply this migration: ...",
    "code": "INSUFFICIENT_PRIVILEGES",
    "hint": "The connected role needs DDL privileges (CREATE, ALTER, DROP) on the public schema."
  }
}
```

---

### Diff Job Statuses

| Status | Meaning |
|--------|---------|
| `PENDING` | Job queued, not started |
| `PROCESSING` | Worker actively running diff |
| `COMPLETED` | Diff finished, `result` contains data |
| `TIMEOUT` | Execution exceeded tier time limit |
| `FAILED` | Error during diffing, `error` contains message |

---

*End of Calyphant API Reference*
