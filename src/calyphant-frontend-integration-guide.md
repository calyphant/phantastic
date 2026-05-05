# Calyphant Frontend Integration Guide
**Stack: SvelteKit 5 + FastAPI/Python 3.12 | Version: 0.1.0**

---

## Table of Contents

1. [Foundation & Architecture](#1-foundation--architecture)
2. [Authentication Flow](#2-authentication-flow)
3. [API Communication Standards](#3-api-communication-standards)
4. [Domain-by-Domain Contracts](#4-domain-by-domain-contracts)
   - 4.1 [Auth Domain](#41-auth-domain)
   - 4.2 [Connections Domain](#42-connections-domain)
   - 4.3 [Schema Editor Domain](#43-schema-editor-domain)
   - 4.4 [Schema Intelligence Domain](#44-schema-intelligence-domain)
   - 4.5 [Migrations Domain](#45-migrations-domain)
   - 4.6 [Tables Domain](#46-tables-domain)
   - 4.7 [Query Domain](#47-query-domain)
   - 4.8 [Extensions Domain](#48-extensions-domain)
   - 4.9 [Backups Domain](#49-backups-domain)
   - 4.10 [Monitoring Domain](#410-monitoring-domain)
   - 4.11 [AI Domain](#411-ai-domain)
   - 4.12 [Teams & Workspaces Domain](#412-teams--workspaces-domain)
   - 4.13 [Users Domain](#413-users-domain)
   - 4.14 [Billing Domain](#414-billing-domain)
   - 4.15 [Notifications Domain](#415-notifications-domain)
5. [Real-Time: WebSocket Architecture](#5-real-time-websocket-architecture)
6. [Streaming: SSE Architecture](#6-streaming-sse-architecture)
7. [Error Handling Contract](#7-error-handling-contract)
8. [Rate Limiting & Quotas](#8-rate-limiting--quotas)
9. [UI State Machine Rules](#9-ui-state-machine-rules)
10. [Security Boundaries](#10-security-boundaries)
11. [Performance Rules](#11-performance-rules)
12. [Tier-Gated Feature Matrix](#12-tier-gated-feature-matrix)

---

## 1. Foundation & Architecture

### Base URL
All API endpoints are prefixed with `/api/v1`. Your Svelte client should configure this as a base URL constant.

```javascript
const API_BASE = '/api/v1';
```

### Token Storage
- Store `access_token` and `refresh_token` from login/register responses in memory or a secure cookie. **Never** in `localStorage` in production.
- Access tokens expire in 60 minutes. Refresh tokens last 30 days.
- On any `401` response, attempt one silent refresh via `POST /auth/refresh` before logging the user out.

### Workspace Context
Every protected resource is scoped to a workspace. After login, the `access_token` JWT contains a `workspace_id`. When switching workspaces, call `POST /auth/refresh` with `{ workspace_id: "<target_id>" }` to get a new token scoped to that workspace.

---

## 2. Authentication Flow

### 2.1 Registration — Redis Waiting Room Pattern

Registration is **two-step**. The user is NOT logged in after registering — they must verify their email first.

```
POST /api/v1/auth/register
Body: { email, password, full_name }
Response 202: { message: string, requires_verification: true }
```

**UI Responsibility:**
- After 202, show a "Check your inbox" screen — do NOT redirect to dashboard.
- The `requires_verification: true` flag is the signal to show this screen.
- Provide a "Resend email" button that calls `POST /auth/resend-verification`.

### 2.2 Email Verification

The user clicks a link. Your route receives `?token=<token>`.

```
POST /api/v1/auth/verify-email
Body: { token: string }
Response 201: { access_token, refresh_token, token_type }
```

**UI Responsibility:**
- On 201, store tokens and redirect immediately to dashboard. No extra steps.
- On 400 ("Verification token is invalid or has expired"), show a "Link expired" screen with a "Resend verification email" button.

### 2.3 Login

```
POST /api/v1/auth/login
Body: { email, password }
Response 200: { access_token, refresh_token, token_type }
```

**UI Responsibility:**
- On `403` with `detail.requires_verification: true`, intercept the error and show: *"Please verify your email"* with a resend button. Do not show a generic "wrong password" message.
- On `401`, show "Invalid email or password."
- On `403` with `is_active: false`, show "Account suspended."

### 2.4 Token Refresh

```
POST /api/v1/auth/refresh
Body: { refresh_token, workspace_id? }
Response 200: { access_token, refresh_token, token_type }
```

**UI Responsibility:**
- Intercept all `401` responses globally. Run the refresh silently, retry the original request once, then logout on second `401`.
- Pass `workspace_id` when the user switches workspaces.

### 2.5 Share Link Users

Share link tokens are passed as Bearer tokens. The backend synthesizes a guest user with `is_share_link_user: true`. These users have **read-only** access to one workspace. The UI must hide all mutation controls for share-link sessions.

---

## 3. API Communication Standards

### Request Headers
```javascript
headers: {
  'Authorization': `Bearer ${access_token}`,
  'Content-Type': 'application/json',
}
```

### Standard Error Response Shape
All errors return this shape regardless of domain:
```json
{
  "error": "Human-readable message",
  "code": "MACHINE_READABLE_CODE",
  "detail": { ... } | null,
  "request_id": "uuid"
}
```

### Key Machine-Readable Codes
| Code | HTTP | Meaning | UI Action |
|---|---|---|---|
| `INSUFFICIENT_PRIVILEGES` | 403 | Read-only DB connection | Show privilege warning modal |
| `TIER_LIMIT_EXCEEDED` | 402 | Plan limit hit | Show upgrade prompt |
| `RATE_LIMITED` | 429 | Too many requests | Show cooldown message, disable button |
| `CONFLICT` | 409 | Row lock / duplicate / concurrent operation | Show specific conflict dialog |
| `DATABASE_UNREACHABLE` | 503 | Target DB is offline | Show reconnect prompt |
| `VALIDATION_ERROR` | 422 | Bad request body | Show per-field errors |

### Payload Size Limit
The server enforces a **1MB** body size limit for all HTTP requests. File uploads and large imports must use the chunked endpoint pattern.

---

## 4. Domain-by-Domain Contracts

---

### 4.1 Auth Domain

**Base path:** `/api/v1/auth`

| Endpoint | Method | Purpose |
|---|---|---|
| `/register` | POST | Begin registration (step 1 of 2) |
| `/verify-email` | POST | Complete registration, returns tokens |
| `/resend-verification` | POST | Resend email verification link |
| `/login` | POST | Authenticate, returns tokens |
| `/refresh` | POST | Exchange refresh token for new pair |
| `/forgot-password` | POST | Send password reset email |
| `/reset-password` | POST | Apply new password via reset token |

**Critical behaviors:**
- `POST /forgot-password` always returns `204` regardless of whether the email exists. Never tell the user if an email is registered or not.
- Password reset tokens expire in 1 hour. State this prominently in any "check your email" UI.
- `POST /reset-password` is single-use — the token is consumed immediately.

---

### 4.2 Connections Domain

**Base path:** `/api/v1/connections`

| Endpoint | Method | Purpose |
|---|---|---|
| `/` | GET | List workspace connections |
| `/` | POST | Create a connection (tests first) |
| `/{id}` | GET | Get single connection |
| `/{id}` | PATCH | Update name or keep-alive settings |
| `/{id}` | DELETE | Soft-delete connection |
| `/test` | POST | Test a URL without persisting |
| `/{id}/ping` | POST | Manual keep-alive ping |
| `/{id}/heartbeat` | POST | Ephemeral UI presence heartbeat |
| `/{id}/refresh` | POST | Re-test and update stored metadata |

**Key Response Fields:**
```json
{
  "id": "uuid",
  "name": "string",
  "host": "string",
  "port": 5432,
  "database": "string",
  "pg_version": "PostgreSQL 17.0",
  "cloud_provider": "neon | supabase | railway | render | aws_rds | local | unknown",
  "status": "active | sleeping | unreachable | degraded",
  "capabilities": {
    "has_pgvector": false,
    "has_postgis": false,
    "extensions": [...],
    "privileges": {
      "is_read_only": false,
      "can_manage_extensions": true,
      "current_role": "postgres",
      "privilege_warnings": []
    }
  },
  "keep_alive_enabled": false,
  "keep_alive_interval_seconds": 300,
  "created_at": "ISO-8601"
}
```

**UI Responsibilities:**
- Check `capabilities.privileges.is_read_only` after connecting. If `true`, disable all write controls (schema editor DDL, migrations, data editing) and show a banner: *"This connection is read-only. Connect with a role that has write privileges to make changes."*
- Display `privilege_warnings` as contextual hints in the relevant sections (e.g., monitoring warnings in the monitoring tab).
- The `status` field is for display only — it reflects the last known state, not live state.
- **Keep-alive toggle** is locked behind paid tier. If user is on `explorer` tier, show a locked icon and a tooltip: *"Available on Builder and above."*
- `POST /{id}/heartbeat` — call this every ~4 minutes while the user has the connection open in the UI (using the Page Visibility API). This keeps cloud databases awake. Return 202 immediately — do not wait for the result.

---

### 4.3 Schema Editor Domain

**Base path:** `/api/v1/schema`

**Critical: All identifiers (table names, column names, schema names) must match `^[a-zA-Z0-9_]+$`. Validate this on the frontend before submission. The API will return 422 if you send special characters.**

#### Table Operations

| Endpoint | Method | Notes |
|---|---|---|
| `/{connection_id}/tables` | GET | Blueprint list — fast, no column counts |
| `/{connection_id}/tables/{name}` | GET | Full detail — call only on user expand click |
| `/{connection_id}/tables` | POST | Create table |
| `/{connection_id}/tables/{name}/rename` | PATCH | |
| `/{connection_id}/tables/{name}` | DELETE | Two-phase confirmation |

**CRITICAL TABLE LISTING RULE:** `GET /tables` returns a blueprint — table names, kinds, and row estimates only. **Never show column counts in the sidebar.** Only call `GET /tables/{name}` when the user **explicitly clicks** to expand a table. Batch or pre-fetch calls will cause backend rate limiting.

#### DDL Response Shape (all write operations)
```json
{
  "sql": ["ALTER TABLE ...", "..."],
  "dry_run": true,
  "error": "string | null",
  "requires_confirmation": false,
  "confirm_token": "string | null",
  "message": "string | null",
  "extensions_required": []
}
```

#### Two-Phase Confirmation (Destructive Operations)
Drop table, drop column, drop index, drop constraint, and drop enum all require a two-phase flow:

**Phase 1:** Submit with `confirmed: false` (or via query param `?confirmed=false`)
- Server returns `requires_confirmation: true` and a `confirm_token`.
- Show the user the SQL in the `sql` array for review.
- The token expires in **15 minutes**.

**Phase 2:** User confirms — resubmit with `confirmed: true` and `confirm_token`.
- Server verifies the token matches the stored SQL (tamper-proof).
- Returns the result.

**UI must not allow the user to modify the operation between phase 1 and phase 2.** The token is bound to a specific SQL statement.

#### Column Type Catalogue
```
GET /api/v1/schema/column-types
GET /api/v1/schema/index-methods
```
Call these once on app load and cache. They do not change at runtime. Use them to populate dropdown pickers — never let users type raw type strings.

#### `dry_run` Mode
Every write endpoint accepts `dry_run: true`. Use this to validate SQL before execution. A dry-run runs inside a rolled-back transaction — nothing is written.

---

### 4.4 Schema Intelligence Domain

**Also at `/api/v1/schema`**

#### Schema Export
```
GET /api/v1/schema/{connection_id}/export
```
Returns `application/sql` as a **stream**, not JSON. Use `response.blob()` or `response.text()` in Svelte, not `response.json()`. Metadata is in HTTP response headers:
- `X-Export-Database`
- `X-Export-Stats-Tables`
- `X-Export-Stats-Views`

#### Schema Diff (Live vs Live)

Schema diffs are **asynchronous jobs**:

**Step 1:** POST to start the diff
```
POST /api/v1/schema/diff
Body: { source_connection_id, target_connection_id, schema_name }
Response 202: { job_id, status: "PENDING", result: null, error: null }
```

**Step 2:** Poll for status
```
GET /api/v1/schema/diff/{job_id}/status
Response: { job_id, status: "PENDING|PROCESSING|COMPLETED|FAILED|TIMEOUT", result, error }
```

**Polling rules:**
- Poll every 2 seconds while `status` is `PENDING` or `PROCESSING`.
- Stop polling on `COMPLETED`, `FAILED`, or `TIMEOUT`.
- `result` is an array of change objects when `COMPLETED`.
- Show a spinner, not a loading skeleton, since the duration is unpredictable.

#### Auto-Migration Snapshot Workflow

This is used by the visual schema editor to auto-generate migrations:

1. **Before editing:** `POST /schema/{id}/snapshot` → store `snapshot_id`
2. **User makes visual edits** via the editor endpoints
3. **After editing:** `POST /schema/{id}/auto-migrate` with `{ snapshot_id }` → returns a `MigrationRecord`

If `redis_available: false` in the snapshot response, fall back to the manual migration workflow.

---

### 4.5 Migrations Domain

**Base path:** `/api/v1/migrations`

| Endpoint | Method | Notes |
|---|---|---|
| `/{connection_id}` | GET | List migrations (filterable by `applied`) |
| `/{connection_id}` | POST | Create migration |
| `/{connection_id}/{id}` | GET | Get single migration |
| `/{connection_id}/{id}` | DELETE | Delete unapplied migration only |
| `/{connection_id}/{id}/apply` | POST | Apply one migration |
| `/{connection_id}/{id}/rollback` | POST | Roll back one migration |
| `/{connection_id}/{id}/resolve` | POST | Resolve a conflict |
| `/{connection_id}/apply-all` | POST | Apply all pending |
| `/{connection_id}/conflicts` | GET | Consolidated conflict report |
| `/{connection_id}/{id}/export` | GET | Export as Alembic .py file |

**Migration Response Shape:**
```json
{
  "id": "uuid",
  "version": "20240115_143022",
  "label": "add users email index",
  "up_sql": "CREATE INDEX ...",
  "down_sql": "DROP INDEX ...",
  "applied": false,
  "applied_at": null,
  "has_conflict": false,
  "conflict_report": null,
  "syntax_valid": true,
  "order_index": 7,
  "generated_by": "manual | diff | ai | auto | restore",
  "created_at": "ISO-8601"
}
```

**Conflict Handling:**
- A migration with `has_conflict: true` **cannot be applied** until resolved.
- Resolution strategies: `accept`, `rebase`, `skip`, `squash`.
- Show the `conflict_report.summary` to the user with the resolution options.
- `force_apply: true` in the apply body overrides conflict blocking — gate this behind an explicit "I understand the risk" confirmation dialog.

**Privilege Errors:**
- Apply/rollback on a read-only connection returns `403` with `code: "INSUFFICIENT_PRIVILEGES"`.
- Display: *"Cannot apply migration: the connected role lacks DDL privileges. [View connection settings]"*

**Timeout Behavior:**
- The backend enforces a 30-second statement timeout and a 2-second lock acquisition timeout per migration.
- On timeout, show: *"Migration aborted: Operation too heavy. Consider batching or using `CONCURRENTLY` for index creation."*

---

### 4.6 Tables Domain

**Base path:** `/api/v1/tables`

#### Row Fetching
```
POST /{connection_id}/{table}/rows/query
Body: {
  filters: [{ column: "name", operator: "eq", value: "Alice" }],
  sort: [{ column: "created_at", direction: "desc" }],
  limit: 100,
  offset: 0,
  columns: ["id", "name", "email"]  // optional, null = SELECT *
}
```

Valid filter operators: `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `like`, `ilike`, `is_null`, `is_not_null`, `in`

#### Row Editing — Optimistic Concurrency

When the user opens a row editor, call the lock endpoint first:
```
POST /{connection_id}/{table}/rows/{pk}/lock
```
- Returns `409` if another user is editing — show who is editing with their email.
- Heartbeat every 15 seconds via `PUT /{connection_id}/{table}/rows/{pk}/lock`.
- Release on dialog close via `DELETE /{connection_id}/{table}/rows/{pk}/lock`.

When saving:
```
PATCH /{connection_id}/{table}/rows/{pk}
Body: {
  data: { column: newValue, ... },
  row_version: { column: lastKnownValue, ... }  // snapshot of what you read
}
```

The `row_version` is your optimistic lock. If any column changed since you read the row, you get a `409 StaleRowError`:
```json
{
  "detail": {
    "message": "Row was modified by another user",
    "conflicts": [{ "column": "status", "expected": "pending", "actual": "active" }]
  }
}
```
Show the conflicts side-by-side and let the user choose which value to keep.

#### Bulk Operations — Two-Phase

Both bulk-delete and bulk-update require `confirmed: false` first (preview), then `confirmed: true` (execute).

**Bulk Update Preview Response:**
```json
{
  "confirmed": false,
  "preview": [
    {
      "pk": "uuid",
      "status": "would_update | not_found | locked | stale",
      "changes": { "column": { "from": "old", "to": "new" } },
      "lock_holder": null,
      "stale_conflicts": []
    }
  ],
  "summary": { "would_update": 50, "not_found": 2, "locked": 1, "stale": 0 }
}
```

Show this preview in a review dialog before the user confirms.

#### Delete Cascade
```
DELETE /{connection_id}/{table}/rows/{pk}?confirmed=true&cascade=false
```
- `cascade: false` (default): Returns `409 FKViolationError` if FK constraint would be violated. Show: *"This row is referenced by other records. [Force delete with cascade?]"*
- `cascade: true`: Proceeds and lets PostgreSQL's `ON DELETE CASCADE` handle dependent rows.

#### Streaming Large Tables
```
GET /{connection_id}/{table}/stream
```
Returns Server-Sent Events. Each event has `data: { chunk, rows, count }`. Final event has `data: { done: true }`.

#### Data Import — Chunked Architecture

The backend does **not** parse files. Your Svelte component must parse CSV/Excel via a Web Worker, then:

1. `POST /import/init` — declare schema, get `import_session_id`
2. `POST /import/chunk` — send up to 5,000 rows per request with `import_session_id`
3. Repeat step 2 until all rows are sent

If `402` is returned from `/import/chunk`, the user has hit their tier row limit. Stop importing and show an upgrade prompt.

---

### 4.7 Query Domain

**Base path:** `/api/v1/query`

#### Execute Query
```
POST /{connection_id}/execute
Body: { sql: string, requested_limit: number }
Response: {
  columns: string[],
  rows: object[],
  row_count: number,
  truncated: boolean,
  duration_ms: number,
  error: string | null
}
```

`requested_limit` is clamped server-side to the user's tier maximum. If `truncated: true`, show a notice: *"Results truncated to N rows. Use LIMIT in your query for full control."*

#### Stream Large Results
```
POST /{connection_id}/stream
Body: { sql, chunk_size }
```
Returns SSE events. The first event is always:
```json
{ "type": "meta", "pid": 12345 }
```
Store the `pid` — you need it to cancel the query:
```
POST /{connection_id}/cancel
Body: { pid: 12345 }
```

**Client disconnect handling:** When the user navigates away or closes the query tab while a stream is active, call the cancel endpoint. The backend also detects disconnects and cancels the backend process automatically.

#### EXPLAIN
```
POST /{connection_id}/explain
Body: { sql, analyze?: boolean, buffers?: boolean }
Response: { plan: JSONObject | JSONArray, text_plan: string | null, analyzed: boolean }
```

**Request contract**
- Send exactly one raw SQL statement in `sql`.
- Do **not** prepend `EXPLAIN` in frontend code. The backend wraps the statement.
- `analyze` defaults to `false`.
- `buffers` defaults to `false` and is only meaningful when `analyze=true`.
- If `analyze=false` and `buffers=true`, the backend ignores `BUFFERS` (no failure expected).

**Behavior matrix**
- `analyze=false, buffers=false`: estimate-only plan (fast and safe).
- `analyze=true, buffers=false`: executes statement to gather runtime metrics.
- `analyze=true, buffers=true`: includes buffer usage details.
- `analyze=false, buffers=true`: behaves like estimate-only explain.

**Frontend error handling**
- Parse `error.response.data.detail` first and display it verbatim for `400` responses.
- Fallback error text when detail is missing: `Explain request failed.`
- Status mapping for UX:
  - `200`: success — render plan normally.
  - `400`: user-correctable warning/error — keep SQL editor content and do not auto-retry.
  - `503`: backend/service failure — show retryable transient error state.

`analyze: true` actually runs the query (use with caution — real data, real time).

#### Saved Queries
```
GET /{connection_id}/saved        — list
POST /{connection_id}/saved       — save
DELETE /{connection_id}/saved/{id} — delete
```

---

### 4.8 Extensions Domain

**Base path:** `/api/v1/extensions`

```
GET /{connection_id}              — all available + installed
GET /{connection_id}/installed    — installed only
GET /{connection_id}/{name}       — single extension detail
POST /{connection_id}/enable      — install extension
DELETE /{connection_id}/{name}    — remove extension
```

**Response fields of note:**
- `is_curated: true` means we have rich metadata for this extension.
- `requires_superuser: true` means the connected role may not be able to install it.
- `category` values: `ai`, `data_types`, `geospatial`, `monitoring`, `performance`, `search`, `security`, `time_series`, `utility`, `other`

**Enable request:**
```json
{ "name": "vector", "schema_name": "public" }
```

---

### 4.9 Backups Domain

**Base path:** `/api/v1/backups`

#### Create Backup
```
POST /{connection_id}
Body: { label, format: "calyph|sql", schema_only: false }
Response 202: { id, status: "pending", ... }
```

**UI Rules:**
1. Disable the "Trigger Backup" button if the connection already has a `pending` or `running` backup.
2. On `409` — another backup is already in progress, tell the user to wait.
3. On `402` — storage limit reached, show upgrade prompt or "delete old backups" suggestion.
4. On `429` — workspace backup concurrency limit hit, show: *"Another backup is running in this workspace."*

After creating, poll `GET /{connection_id}` every 5 seconds and watch the `status` field change from `pending` → `running` → `completed|failed`.

#### Restore — Two-Phase with Conflict Detection

**Phase 1 (conflict scan):**
```
POST /{connection_id}/{backup_id}/restore
Body: {}  // no strategy
Response: {
  phase: 1,
  restore_session_id: "uuid",
  has_conflicts: true,
  conflict_report: { table_name: { new_rows, conflicting_count, conflicting_pks } }
}
```

Show the conflict report. The user picks a strategy:
- `skip` — keep existing rows, import only new ones
- `overwrite` — replace conflicting rows
- `review` — user manually picks per-row via `per_row_overrides`

**Phase 2 (execute):**
```
POST /{connection_id}/{backup_id}/restore
Body: { strategy: "skip", restore_session_id: "uuid" }
Response 202: { job_id, status: "PENDING" }
```

Poll `GET /restore/{job_id}/status` until completion.

**Critical:** The restore endpoint returns `202` immediately. All heavy work happens in the background. The UI must poll, not block.

#### Backup Download
```
GET /{connection_id}/{backup_id}/download?part=1
Response: { url: string, expires_in: 3600, part, total_parts }
```
The `url` is a pre-signed R2 URL. Use it for a direct download. Handle multi-part backups by showing a part selector if `total_parts > 1`.

On `402` — monthly bandwidth limit reached. Show upgrade prompt.

---

### 4.10 Monitoring Domain

**Base path:** `/api/v1/monitoring`

| Endpoint | Method | Returns |
|---|---|---|
| `/{connection_id}/overview` | GET | DB size, connections, tables, cache ratio |
| `/{connection_id}/tables` | GET | Per-table sizes |
| `/{connection_id}/indexes` | GET | Index usage stats |
| `/{connection_id}/queries` | GET | Slow queries (requires pg_stat_statements) |
| `/{connection_id}/locks` | GET | Active locks |
| `/{connection_id}/connections` | GET | Connection state breakdown |
| `/{connection_id}/cache` | GET | Buffer cache stats |
| `/{connection_id}/bloat` | GET | Table bloat estimates |
| `/{connection_id}/recommendations` | POST | AI-powered index recommendations |
| `/{connection_id}/recommendations/apply` | POST | Create migration from recommendation |

**Restricted Response Pattern:**
When the connected role lacks monitoring privileges, the API returns:
```json
{
  "data": null,
  "restricted": true,
  "restriction_message": "Cannot read pg_stat_statements: ...",
  "required_role": "pg_monitor or superuser"
}
```
Render a lock icon and the restriction message inline. Never hide the section — show it as "unavailable" with the reason.

**AI Recommendations:** Rate-limited to `3/minute`. On `429`, freeze the "Analyze" button and show a countdown.

---

### 4.11 AI Domain

**Base path:** `/api/v1/ai`

```
GET /status           — check if AI is globally enabled
GET /quota            — user's current daily quota
POST /{connection_id}/sql     — natural language → SQL (SSE stream)
POST /{connection_id}/explain — explain SQL (SSE stream)
POST /{connection_id}/optimize — optimization suggestions (JSON response)
```

**Quota Check Response:**
```json
{
  "tier": "explorer",
  "daily_limit": 20,
  "used_today": 15,
  "remaining": 5,
  "resets_at": "ISO-8601"
}
```
Show a progress bar for quota consumption. On `429` (quota exhausted), show an upgrade prompt with the reset time.

**Schema Cache Requirement:**
AI SQL generation (`/sql`) and optimization (`/optimize`) require schema cache to be synced. If the backend returns `400` with *"Schema cache is not ready"*, show a "Sync Schema" button that triggers the `sync_google_schema_cache` Celery task (via a dedicated endpoint if needed) or prompts a connection refresh.

**SSE Stream Events for AI:**
```
data: {"type": "chunk", "text": "SELECT * FROM users..."}
data: {"type": "done"}
data: {"type": "error", "error": "..."}
```

Handle `type: "error"` inline — show the error message in the AI output panel without crashing.

**Thinking Mode:**
The `use_thinking_model: true` flag burns **3× quota**. Gate this behind an explicit toggle with a tooltip: *"Deep reasoning uses 3× your daily quota."*

---

### 4.12 Teams & Workspaces Domain

**Base path:** `/api/v1/teams`

#### Workspaces
```
GET /workspaces           — list user's workspaces
POST /workspaces          — create workspace
DELETE /workspaces/{id}   — soft-delete workspace
```

#### Members
```
GET /workspaces/{id}/members         — list members (viewer+)
POST /workspaces/{id}/invite         — send invite (admin+)
PATCH /workspaces/{id}/members/{uid} — change role (admin+)
DELETE /workspaces/{id}/members/{uid} — remove member (admin+)
DELETE /workspaces/{id}/leave        — leave workspace
POST /workspaces/{id}/transfer-ownership — transfer owner role
```

**Role Hierarchy:** `owner > admin > editor > viewer`. Users can only manage members with roles below their own.

#### Invite Acceptance
```
POST /invites/{token}/accept
```
On success, the user is added to the workspace. Then call `POST /auth/refresh` with the new `workspace_id` to get a fresh token scoped to that workspace.

#### Share Links
```
POST /workspaces/{id}/share-links    — create (admin+)
GET /workspaces/{id}/share-links     — list (admin+)
DELETE /workspaces/{id}/share-links/{token} — revoke (admin+)
```

Share link response includes `share_url` — use this directly in a "Copy link" button.

#### WebSocket Events
The WebSocket broadcasts these events (see Section 5 for full details):

| Event | Meaning | UI Action |
|---|---|---|
| `member_joined` | New member | Refresh member list |
| `member_left` | Member removed or left | Refresh member list; if this user was removed, close WebSocket |
| `workspace_deleted` | Workspace soft-deleted | Force logout from workspace |
| `share_link_revoked` | Share link invalidated | Close WebSocket for share link sessions |
| `schema_changed` | DDL operation completed | Debounce 250ms then refresh schema panel |
| `migration_applied` | Migration executed | Refresh migration list |
| `migration_failed` | Migration failed | Show error toast |
| `row_lock_claimed` | User started editing a row | Update row lock indicator |
| `row_lock_released` | User finished editing a row | Clear lock indicator |

---

### 4.13 Users Domain

**Base path:** `/api/v1/users`

```
GET /me                    — current profile
PATCH /me                  — update full_name, avatar_url
DELETE /me                 — soft-delete account (irreversible from UI perspective)
GET /me/preferences        — get preferences (merged with defaults)
PATCH /me/preferences      — update (deep-merged, not replaced)
GET /me/api-keys           — list API keys
POST /me/api-keys          — create API key (returns raw key ONCE)
DELETE /me/api-keys/{id}   — revoke API key
```

**Preferences Structure:**
```json
{
  "theme": "system",
  "default_schema": "public",
  "auto_save_queries": true,
  "notifications": {
    "email": true,
    "in_app": true,
    "schema_migrations": true,
    "backup_alerts": true
  }
}
```
Use `PATCH /me/preferences` with only the keys you're changing. The server deep-merges nested objects.

**API Key Creation:**
The raw key is returned **once** in the creation response. Show it in a modal with a "Copy" button and a clear warning: *"This key will not be shown again."*

---

### 4.14 Billing Domain

**Base path:** `/api/v1/billing`

```
GET /plans            — all tiers with prices in NGN and USD
GET /me               — current subscription
POST /checkout        — initiate Flutterwave payment
POST /webhook         — Flutterwave webhook (server-to-server only)
GET /invoices         — payment history
GET /limits           — current tier limits and features
```

**Plans Response:**
```json
{
  "supported_currencies": ["NGN", "USD"],
  "plans": [
    {
      "tier": "builder",
      "prices": {
        "NGN": { "amount_minor": 1700000, "display": "₦17,000", "currency": "NGN" },
        "USD": { "amount_minor": 1200, "display": "$12.00", "currency": "USD" }
      },
      "limits": { "connections": 10, "backups": 100, ... },
      "features": ["basic_editor", "ai_assist", "backups", "migrations", ...]
    }
  ]
}
```

**Checkout Flow:**
```
POST /checkout
Body: { tier: "builder", currency: "USD", redirect_url: "https://...", workspace_id? }
Response: { payment_link: string, tx_ref: string, amount_display: string }
```

Redirect the user to `payment_link`. Flutterwave handles the payment page. On return to `redirect_url`, the backend webhook will have already updated the subscription — the frontend should call `GET /billing/me` to confirm the new tier.

**Feature Flags:**
Use `GET /billing/limits` to get the `features` array and guard UI sections:
```javascript
const features = await fetchLimits();
if (!features.includes('team_collab')) {
  // Show upgrade prompt instead of team features
}
```

---

### 4.15 Notifications Domain

**Base path:** `/api/v1/notifications`

```
GET /                       — list notifications (unread_only?, include_deleted?)
GET /unread-count           — badge count
PATCH /{id}/read            — mark read
PATCH /{id}/pin             — pin/unpin
DELETE /{id}                — soft-delete (archive)
PATCH /{id}/restore         — restore from archive
DELETE /{id}/hard           — permanent delete (confirm first)
```

**UI Pattern:**
- On app load, call `GET /unread-count` for the badge.
- When the notification bell is opened, call `GET /` to load the list.
- After opening the list, mark items as read via `PATCH /{id}/read`.
- Soft-delete shows the item in archive — provide an "Undo" toast for ~5 seconds that calls `PATCH /{id}/restore`.
- Hard delete requires a confirmation dialog.
- Pinned notifications appear at the top of the list (server sorts them).

---

## 5. Real-Time: WebSocket Architecture

### Connection

```javascript
const token = getAccessToken();
const ws = new WebSocket(`wss://api.calyphant.com/api/v1/teams/workspaces/${workspaceId}/ws?token=${token}`);
```

### Message Handling

All messages are `SignalEvent` JSON objects:
```json
{
  "event": "schema_changed",
  "workspace_id": "uuid",
  "entity_id": "optional-uuid",
  "role": "optional-string"
}
```

### Heartbeat

Send `{ "type": "ping" }` every 25 seconds if no message has been received. The server responds with `{ "type": "pong" }`.

### Close Codes

| Code | Meaning | UI Action |
|---|---|---|
| `4001` | No token provided | Redirect to login |
| `4003` | Access revoked (kicked, link revoked, workspace deleted) | **Do NOT reconnect.** Show "Access revoked" and redirect. |
| `1008` | Rate limit (message flood) | Implement exponential backoff starting at 5s minimum. Show a warning. |

### Schema Change Debounce Rule

When `schema_changed` is received, **wait 250ms** before refreshing. Do not call the API on every event — the backend broadcasts events rapidly during bulk operations. Debounce is mandatory.

### Reconnect Logic

```javascript
let reconnectDelay = 1000;

ws.onclose = (event) => {
  if (event.code === 4003) return; // Never reconnect on access revoked
  
  setTimeout(() => {
    reconnect();
    reconnectDelay = Math.min(reconnectDelay * 2, 30000); // Cap at 30s
  }, reconnectDelay);
};

ws.onopen = () => {
  reconnectDelay = 1000; // Reset on successful connection
};
```

---

## 6. Streaming: SSE Architecture

### General Pattern

```javascript
const response = await fetch(`/api/v1/query/${connectionId}/stream`, {
  method: 'POST',
  headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ sql, chunk_size: 500 })
});

const reader = response.body.getReader();
const decoder = new TextDecoder();

while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  
  const text = decoder.decode(value);
  for (const line of text.split('\n')) {
    if (line.startsWith('data: ')) {
      const event = JSON.parse(line.slice(6));
      handleEvent(event);
    }
  }
}
```

### Query Stream Event Types

```json
{ "type": "meta", "pid": 12345 }        // FIRST event — store the pid
{ "type": "chunk", "columns": [...], "rows": [...], "count": 500 }
{ "type": "done" }                        // Stream complete
{ "type": "error", "error": "..." }       // Error occurred
```

### AI Stream Event Types

```json
{ "type": "chunk", "text": "SELECT..." }  // Partial response
{ "type": "done" }
{ "type": "error", "error": "..." }
```

### Client Disconnect

When the user navigates away while a stream is active:
1. Call `POST /{connection_id}/cancel` with the stored `pid`.
2. The backend will also auto-cancel when it detects the client disconnected.
3. Abort the `fetch` request using `AbortController`.

---

## 7. Error Handling Contract

### Global Interceptor Pattern

```javascript
async function apiFetch(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      'Authorization': `Bearer ${getAccessToken()}`,
      'Content-Type': 'application/json',
      ...options.headers,
    }
  });

  if (response.status === 401) {
    const refreshed = await tryRefreshToken();
    if (refreshed) return apiFetch(url, options); // Retry once
    logout();
    throw new Error('Session expired');
  }

  if (!response.ok) {
    const error = await response.json();
    throw new APIError(error);
  }

  return response;
}
```

### HTTP Status Code Reference

| Status | Code Field | Typical Cause | UI Response |
|---|---|---|---|
| `400` | `VALIDATION_ERROR` | Bad request body | Show per-field errors |
| `401` | `UNAUTHENTICATED` | Token expired | Silent refresh + retry |
| `402` | `TIER_LIMIT_EXCEEDED` | Plan limit hit | Show upgrade modal |
| `403` | `FORBIDDEN` or `INSUFFICIENT_PRIVILEGES` | No permission | Context-specific message |
| `404` | `NOT_FOUND` | Resource not found | Show empty state |
| `409` | `CONFLICT` | Concurrent edit / duplicate | Show conflict dialog |
| `413` | — | Request body over 1MB | Show "file too large" error |
| `422` | `VALIDATION_ERROR` | Invalid field format | Show per-field errors |
| `429` | `RATE_LIMITED` | Too many requests | Show cooldown, disable button |
| `500` | `INTERNAL_ERROR` | Server error | Generic "something went wrong" |
| `503` | `DATABASE_UNREACHABLE` | Target DB offline | Show reconnect prompt |


### Workspace Scope Hardening Update (May 5, 2026)

Backend authorization checks now enforce workspace/connection ownership more strictly across query, schema, table-row lock, and backup restore flows. Frontend request payload shapes are unchanged, but the error semantics below should be treated as contract behavior.

**Client requirements**
- Always send a valid JWT and ensure the active workspace context is selected before any workspace-scoped request.
- Resolve `connection_id` from the current workspace-scoped connection list (do not reuse stale IDs across workspace switches).
- For saved query deletion, call `DELETE /query/{connection_id}/saved/{query_id}` with the same `connection_id` under which the query was created/listed.

**Status handling updates**
- `404` on scoped routes may mean either true absence **or** out-of-workspace scope; render: **"Item not found in your current workspace."**
- `403` means the resource is valid but the user lacks permission/role in that workspace.
- `409` should trigger conflict UX (row-lock owner details, backup/restore already running messaging).
- `429` should be treated as throttling/concurrency control (non-fatal retry UX).
- `402` remains quota/plan enforcement (show billing upgrade flow).

**Endpoint-specific expectations**
- `DELETE /query/{connection_id}/saved/{query_id}`: now requires both `workspace_id` and `connection_id` scope alignment.
- `POST /schema/{connection_id}/history-diff`: now validates workspace ownership of `connection_id`.
- Row lock endpoints (`lock/list/renew/release`): now workspace-keyed; expect stricter `404/403` on context drift.
- Restore job status endpoints: workspace-validated; if a job disappears after workspace switch, message as scope mismatch (not backend failure).

**Recommended UI guards**
- Clear page/component-level cached resource IDs on workspace switch.
- Centralize error mapping:
  - `402` → upgrade/paywall
  - `403` → permission denied
  - `404` → not-found-in-current-workspace
  - `409` → conflict dialog/state
  - `429` → throttled/retry-later
- Include `workspace_id` in telemetry context for API error events to accelerate cross-workspace debugging.

### Read-Only Connection (403 + INSUFFICIENT_PRIVILEGES)

When `code === "INSUFFICIENT_PRIVILEGES"`:
```json
{
  "detail": {
    "message": "...",
    "code": "INSUFFICIENT_PRIVILEGES",
    "hint": "Connect with a role that has CREATE/ALTER/DROP privileges...",
    "current_role": "readonly_user",
    "missing_privileges": ["write access on public schema"]
  }
}
```
Show the `hint` and `missing_privileges` to the user so they know exactly what to fix.

---

## 8. Rate Limiting & Quotas

### HTTP Rate Limits

| Endpoint Category | Limit |
|---|---|
| Default (all endpoints) | 100/minute |
| Auth endpoints | 10/minute |
| AI endpoints | 10/minute |
| Schema diff | 5–60/minute (tier-based) |
| AI recommendations | 3/minute |

On `429`, the `Retry-After` header indicates when to retry. Show a countdown timer on the disabled button.

### AI Quota

The AI domain uses a daily quota (not per-minute). Display the quota bar prominently in the AI panel. When `remaining === 0`, show an upgrade prompt and the time until the quota resets (`resets_at` field).

### Registration Rate Limiting

Registration is limited to 10/hour per IP. On `429` from `/register`, show: *"Registration temporarily unavailable. Please try again shortly."*

Password reset is limited to 8/hour per email. Resend verification is limited to 3/hour.

---

## 9. UI State Machine Rules

These are **hard rules** derived from explicit backend comments. Violating them creates broken UX.

### Backup Button
- **Disable** if a backup for this connection has `status: "pending"` or `status: "running"`.
- **Disable** restore button if any backup or restore is in `pending`, `running`, or `restoring` state.
- After creating a backup, poll `GET /backups/{connection_id}` every 5 seconds until `status` changes.

### Schema Sidebar
- **Never** auto-expand all tables on load. The list endpoint does not return column data.
- **Only** call `GET /schema/{connection_id}/tables/{name}` when user clicks expand.
- **Do not** poll this endpoint. Use the `schema_changed` WebSocket event.

### Migration Apply
- **Disable** the "Apply" button if `has_conflict: true` and no `force_apply` intent.
- If `syntax_valid: false`, disable "Apply" entirely and show: *"This migration failed validation before storage and cannot be applied. Delete it and fix the SQL."*

### Row Editing
- **Claim** the row lock before opening the edit UI.
- **Release** the row lock when the edit dialog closes (success or cancel).
- **Do not** allow multi-edit if you haven't implemented the lock heartbeat.
- **Max 50** concurrent row locks per user per table (server enforced via 429).

### Schema Diff Polling
- Poll every 2 seconds, not more frequently.
- Show a deterministic loading state — "Computing diff..." with elapsed time.
- Do not poll after `COMPLETED`, `FAILED`, or `TIMEOUT`.

### Import Flow
- Parse the file on the client (Web Worker).
- Send chunks of **maximum 5,000 rows** per request.
- Stop immediately on `402` (row limit) — show what was imported and offer upgrade.
- Stop on `429` (concurrent import limit) — show: *"Another import is running on this database."*

---

## 10. Security Boundaries

### Identifier Validation (SQL Injection Prevention)

All identifiers (table names, column names, schema names) are validated server-side against `^[a-zA-Z0-9_]+$`. Validate on the frontend **before** submission to give a better UX. Never let users type raw SQL identifiers into free-text fields — use dropdowns populated from the API.

### No Raw SQL in Column Definitions

The schema editor uses a structured column definition system. Do not allow users to type raw SQL into column definition fields. Use the column type catalogue (`GET /schema/column-types`) to build a structured picker.

### Share Link Sessions

Detect `is_share_link_user: true` from the JWT (decode client-side after receiving). For share link sessions:
- Show a read-only banner.
- Hide all write controls.
- Do not show billing, settings, or member management.

### Payload Limits

Never submit more than 1MB in a single request body. The server cuts the connection with `413` for oversized payloads. For large data operations, use chunked uploads.

---

## 11. Performance Rules

### Connection Pooling

The backend uses a `WorkspacePoolManager` that maintains shared PostgreSQL connection pools per workspace per connection. The frontend should not try to pre-warm connections — the first query naturally initializes the pool. Pool TTL is 10 minutes of inactivity.

### Schema Introspection Caching

The backend caches connection URLs in Redis for 15 minutes. You do not need to cache connection URLs on the frontend.

### Heartbeat Timing

- Page Visibility heartbeat: every 4 minutes (backend TTL is 5 minutes).
- Row lock heartbeat: every 15 seconds (backend TTL is 30 seconds).
- WebSocket ping: every 25 seconds (server sends ping to dead connections, times out at 30s).

### SSE Buffering

The server sends a 4096-byte comment at the start of every SSE stream to force proxy buffering to flush immediately. This is intentional — do not treat it as an error. It looks like:
```
: (4096 spaces)

```

### Query Timeout User Expectations

Queries are timed out server-side based on tier:
- Explorer: 60s
- Builder: 180s
- Team: 300s
- Mega Team: 600s
- Enterprise: 1200s

Show the timeout value in the query editor so users know their limit. After a timeout, show: *"Query was cancelled — it exceeded your N-second limit. Try adding a WHERE clause or LIMIT."*

---

## 12. Tier-Gated Feature Matrix

Show lock icons and upgrade prompts (not errors) for features the current tier doesn't include. Gate by `features` array from `GET /billing/limits`.

| Feature Flag | Unlocked At | UI Behavior if Locked |
|---|---|---|
| `ai_assist` | Explorer (lite), Builder+ (full) | Show AI panel but limit daily requests |
| `ai_assist_lite` | Explorer | Limited quota AI |
| `backups` | Builder+ | Disable backup tab entirely |
| `migrations` | Builder+ | Disable migrations tab |
| `team_collab` | Team+ | Hide member management |
| `monitoring` | Explorer | Show (restricted metrics for free) |
| `advanced_diff` | Team+ | Disable semantic diff option |
| `workspace_subdomain` | Team+ | Show "locked" on subdomain settings |
| `audit_logs` | Mega Team+ | Hide audit log viewer |
| Keep-alive (background) | Builder+ | Disable toggle, show lock icon |
| Scheduled backups | Builder+ | Disable scheduler section |

### Tier Enforcement on Specific Numbers

Check `GET /billing/limits` for the actual numbers. Key limits:
- `connections`: Max DB connections per workspace
- `workspace_members`: Max members
- `ai_requests_per_day`: AI daily quota
- `streaming_rows`: Max rows in stream queries
- `query_timeout_seconds`: Query timeout

When a user hits a numeric limit (e.g., tries to create connection #11 on Builder tier), the server returns `402`. The frontend should catch this proactively by checking the current count before allowing the "Add connection" button to be active.

---

## Appendix: Quick Reference

### Authentication Header
```
Authorization: Bearer <access_token>
```

### Token Lifecycle
- Access token: 60 minutes
- Refresh token: 30 days
- Password reset token: 1 hour
- Email verification token: 24 hours
- Row lock (Redis): 30 seconds (renewable)
- DDL confirm token: 15 minutes

### Key Polling Intervals
- Backup status: 5 seconds
- Diff job status: 2 seconds
- Restore job status: 2 seconds
- Connection heartbeat: 4 minutes
- Row lock heartbeat: 15 seconds
- WebSocket ping: 25 seconds

### Import Limits
- Max chunk size: 5,000 rows per request
- Session TTL: 1 hour

### Concurrent Operation Limits (enforced by backend)
- Concurrent backups per workspace: tier-dependent
- Concurrent row locks per user per table: 50
- Concurrent Docker diff containers: 3 (system-wide)
