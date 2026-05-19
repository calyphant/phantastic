---
name: frontend-api-alignment
description: >
  Implement, update, and align a SvelteKit 5 frontend API layer against a FastAPI
  backend contract document. Use this skill whenever the frontend needs to consume
  a new backend domain, implement changes from an API doc update, remove legacy API
  code that no longer matches the contract, or wire a new feature against the backend
  before building UI. Triggers include: "implement this API doc", "wire the API layer",
  "update the frontend to match the backend", "the backend changed", "remove the old
  API code", "align the frontend with the contract", "implement the changes from the
  doc", or any request where a backend API document is the source of truth and the
  frontend must be brought into conformance with it. ALWAYS read the API doc before
  touching code. ALWAYS wire the API layer completely before any UI work. NEVER keep
  legacy code that contradicts the current contract.
---

# Frontend API Alignment Skill

> This skill reads from API documentation produced by the FastAPI backend.
> The document is the source of truth. The frontend conforms to the document —
> the document does not conform to the frontend.
>
> This skill operates independently of any backend codebase. It works entirely
> from the API contract document provided.

---

## Prime Directive: The API Doc Is the Source of Truth

The backend API documentation is not a suggestion. It is the contract.
Every field, every status code, every error code, every header requirement
in that document is a promise the backend makes. The frontend's job is to
hold the backend to that promise — precisely, completely, and without
improvisation.

```
If it is in the doc   → implement it exactly as documented
If it is not in the doc → do not assume it exists
If it changed in the doc → update the frontend to match — remove the old
If it was removed from the doc → delete the frontend code that depended on it
```

A frontend that implements fields not in the doc is fragile.
A frontend that ignores fields that are in the doc is incomplete.
A frontend that keeps legacy code alongside new code is broken in waiting.

---

## Prime Directive: Wire Before UI

The API layer is infrastructure. UI is built on top of it.
Building UI before the API layer is wired is building on sand.

**The sequence is always:**
```
1. Read the API doc
2. Audit existing frontend API layer against the doc
3. Implement all gaps and changes in the API layer
4. Verify the API layer is complete and correct
5. Build or update UI against the completed API layer
```

Step 5 never begins until steps 1–4 are complete. If a task asks for UI
changes that depend on a backend domain, the API layer for that domain
must be fully wired first — even if the UI request never mentioned it.

---

## Prime Directive: No Legacy Tolerance

Legacy API code is code that no longer matches the current contract. It is
not harmless. It is a trap — it compiles, it may even run, and it silently
produces wrong behavior.

```
Field renamed in the doc     → old field name deleted from frontend, new used everywhere
Route removed from the doc   → every call site deleted, not commented out
Response shape changed       → old shape assumptions deleted, not kept "just in case"
Error code renamed           → old error code handler deleted, new one implemented
```

"Keep the old code until we're sure" is not a strategy. The doc is the
certainty. When the doc changes, the frontend changes completely.

---

## Phase 1: API Doc Audit (Always First)

Before writing a single line of frontend code, audit the current frontend
API layer against the provided API document. The audit produces a gap report
that drives all subsequent work.

### 1.1 Audit Process

Read the API document fully. Then for each route documented:

```
1. Does a corresponding function exist in the frontend API layer?
   → No  → Mark as: MISSING — must be implemented
   → Yes → Continue to step 2

2. Does the function's request shape match the doc exactly?
   → No  → Mark as: REQUEST MISMATCH — must be updated
   → Yes → Continue to step 3

3. Does the function's response type match the doc exactly?
   → No  → Mark as: RESPONSE MISMATCH — must be updated
   → Yes → Continue to step 4

4. Are all documented error codes handled?
   → No  → Mark as: ERROR HANDLING GAP — must be completed
   → Yes → Mark as: COMPLIANT
```

Then for each function in the existing frontend API layer:

```
1. Does a corresponding route exist in the current API doc?
   → No  → Mark as: LEGACY — must be deleted
   → Yes → Already audited above
```

### 1.2 Gap Report Format

Produce this report before writing any code. It is the specification for
everything that follows.

```
## API Layer Gap Report — [Domain Name]
**Doc version:** [date from doc changelog]
**Audit date:** [today]

### MISSING (implement)
- [ ] GET /resources — fetchResources()
- [ ] POST /resources — createResource()

### REQUEST MISMATCH (update)
- [ ] POST /migrations — createMigration()
      Doc requires: sql_down (optional string)
      Current sends: rollback_sql (wrong field name)

### RESPONSE MISMATCH (update)
- [ ] GET /migrations/{id} — fetchMigration()
      Doc returns: execution_order (integer)
      Current expects: order_index (removed field)

### ERROR HANDLING GAP (complete)
- [ ] POST /migrations/execute — executeMigration()
      Doc defines: migration_conflict, series_locked
      Current handles: only generic error

### LEGACY (delete)
- [ ] fetchMigrationByIndex() — route no longer exists in doc
- [ ] updateMigrationOrder() — route removed, order is backend-assigned

### COMPLIANT
- [x] DELETE /migrations/{id} — deleteMigration()
```

---

## Phase 2: API Layer Architecture

The frontend API layer is a typed, domain-scoped module that sits between
the UI and the network. It owns all HTTP communication for its domain.
UI components never call `fetch` directly.

### 2.1 File Structure

```
src/lib/api/
  [domain].ts          ← one file per domain, all routes for that domain
  client.ts            ← shared fetch wrapper, auth headers, base URL
  errors.ts            ← error types, error parsing, error handling utilities
  types/
    [domain].ts        ← request and response types for the domain
```

One domain per file. Types in their own file. No cross-domain imports
between domain API files — if domain A needs a type from domain B,
that type is duplicated or the dependency is explicit.

### 2.2 Client Foundation

The client is the single point of control for all HTTP behavior —
base URL, auth headers, response parsing, and error normalization.

```typescript
// src/lib/api/client.ts

import type { ApiError } from './errors'

const BASE_URL = import.meta.env.VITE_API_BASE_URL

interface RequestOptions extends RequestInit {
  token?: string
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { token, ...init } = options

  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json')
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers,
  })

  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw parseApiError(response.status, body)
  }

  // 204 No Content — return null, not parsed body
  if (response.status === 204) {
    return null as T
  }

  return response.json() as Promise<T>
}
```

### 2.3 Error Foundation

All API errors normalize to one shape. The frontend never inspects raw
HTTP status codes directly — it switches on the typed error.

```typescript
// src/lib/api/errors.ts

export interface ApiErrorDetail {
  code: string          // machine-readable: "migration_not_found"
  message: string       // human-readable: safe to display
  field: string | null  // which field failed, for validation errors
  meta: Record<string, unknown> | null  // additional context
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly detail: ApiErrorDetail,
  ) {
    super(detail.message)
    this.name = 'ApiError'
  }

  // Convenience checks — switch on these, not on status codes
  get isNotFound()      { return this.status === 404 }
  get isUnauthorized()  { return this.status === 401 }
  get isForbidden()     { return this.status === 403 }
  get isConflict()      { return this.status === 409 }
  get isValidation()    { return this.status === 422 }
  get isRateLimit()     { return this.status === 429 }
  get isServerError()   { return this.status >= 500 }

  // Switch on specific backend error codes
  is(code: string): boolean {
    return this.detail.code === code
  }
}

export function parseApiError(status: number, body: unknown): ApiError {
  // Backend uses the canonical error envelope: { error: { code, message, field, meta } }
  if (
    body &&
    typeof body === 'object' &&
    'error' in body &&
    body.error &&
    typeof body.error === 'object'
  ) {
    const err = body.error as Partial<ApiErrorDetail>
    return new ApiError(status, {
      code: err.code ?? 'unknown_error',
      message: err.message ?? 'An error occurred',
      field: err.field ?? null,
      meta: err.meta ?? null,
    })
  }

  // Fallback for non-conforming error responses
  return new ApiError(status, {
    code: 'unknown_error',
    message: 'An unexpected error occurred',
    field: null,
    meta: null,
  })
}
```

---

## Phase 3: Implementing a Domain API File

Each domain API file implements every route documented for that domain.
No routes are skipped. No undocumented routes are added.

### 3.1 Type Definitions First

Before implementing any function, define all types from the doc.
Types are the contract made explicit in TypeScript.

```typescript
// src/lib/api/types/migrations.ts
// Types derived directly from the Migrations API doc.
// Field names, types, and optionality match the doc exactly.

// ── Enums ──────────────────────────────────────────────────────────────────

export type MigrationStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'rolled_back'

// ── Request types ──────────────────────────────────────────────────────────

export interface CreateMigrationRequest {
  name: string           // required, 1–255 chars
  series_id?: string     // optional UUID — omit to create a new series
  sql_up: string         // required
  sql_down?: string      // optional — omitting disables rollback
}

export interface ExecuteMigrationRequest {
  // No body fields — execution is triggered by route, not body
}

// ── Response types ─────────────────────────────────────────────────────────

export interface Migration {
  id: string
  name: string
  series_id: string
  parent_id: string | null   // null if first in series
  execution_order: number    // backend-assigned — never derive from list index
  status: MigrationStatus
  created_at: string         // ISO 8601 UTC
  updated_at: string         // ISO 8601 UTC
}

export interface PaginatedMigrations {
  items: Migration[]
  total: number
  page: number
  page_size: number
  pages: number
}
```

**Type rules:**
- Field names are snake_case — match the doc exactly, no camelCase conversion
- Optional fields in the doc are `?` in the request type
- Fields that can be null in the response are `type | null` — never `type | undefined`
- Enums are union types — every documented value is listed, no `string` fallback
- Timestamps are `string` — ISO 8601 parsing happens at the UI layer if needed
- UUIDs are `string` — no UUID type wrappers

### 3.2 Domain API Function Implementation

```typescript
// src/lib/api/migrations.ts

import { apiRequest } from './client'
import type {
  CreateMigrationRequest,
  Migration,
  PaginatedMigrations,
} from './types/migrations'

// ── List ───────────────────────────────────────────────────────────────────

export interface ListMigrationsParams {
  series_id?: string
  status?: string
  page?: number
  page_size?: number
}

export async function listMigrations(
  params: ListMigrationsParams,
  token: string,
): Promise<PaginatedMigrations> {
  const query = new URLSearchParams()
  if (params.series_id)  query.set('series_id', params.series_id)
  if (params.status)     query.set('status', params.status)
  if (params.page)       query.set('page', String(params.page))
  if (params.page_size)  query.set('page_size', String(params.page_size))

  const qs = query.size > 0 ? `?${query}` : ''
  return apiRequest<PaginatedMigrations>(`/api/v1/migrations${qs}`, { token })
}

// ── Get ────────────────────────────────────────────────────────────────────

export async function getMigration(
  id: string,
  token: string,
): Promise<Migration> {
  return apiRequest<Migration>(`/api/v1/migrations/${id}`, { token })
}

// ── Create ─────────────────────────────────────────────────────────────────

export async function createMigration(
  data: CreateMigrationRequest,
  token: string,
): Promise<Migration> {
  return apiRequest<Migration>('/api/v1/migrations', {
    method: 'POST',
    body: JSON.stringify(data),
    token,
  })
}

// ── Execute ────────────────────────────────────────────────────────────────

export async function executeMigration(
  id: string,
  idempotencyKey: string,
  token: string,
): Promise<Migration> {
  return apiRequest<Migration>(`/api/v1/migrations/${id}/actions/execute`, {
    method: 'POST',
    // Idempotency-Key required — documented in API doc headers section
    headers: { 'Idempotency-Key': idempotencyKey },
    token,
  })
}

// ── Delete ─────────────────────────────────────────────────────────────────

export async function deleteMigration(
  id: string,
  token: string,
): Promise<null> {
  return apiRequest<null>(`/api/v1/migrations/${id}`, {
    method: 'DELETE',
    token,
  })
}
```

### 3.3 Error Code Handling

Every error code documented for a domain must have a named handler or
check in the frontend. Generic catch-all error handling is not sufficient
when the doc defines specific codes.

```typescript
// How the UI layer consumes domain API functions with full error coverage

import { ApiError } from '$lib/api/errors'
import { createMigration } from '$lib/api/migrations'

async function handleCreate() {
  try {
    const migration = await createMigration(formData, token)
    // success path
  } catch (err) {
    if (err instanceof ApiError) {
      // Switch on specific documented error codes — not HTTP status
      if (err.is('migration_conflict')) {
        // A migration with this name already exists in the series
        fieldError = 'This name is already used in this series'
        return
      }
      if (err.is('series_not_found')) {
        // series_id provided but does not exist
        fieldError = 'The selected series no longer exists'
        return
      }
      if (err.is('validation_error')) {
        // Field-level validation — use err.detail.field to target the field
        fieldErrors[err.detail.field ?? 'general'] = err.detail.message
        return
      }
      if (err.is('token_expired')) {
        // Redirect to refresh or re-auth
        await refreshToken()
        return
      }
      // Known fallback — server error or unhandled documented code
      generalError = err.detail.message
      return
    }
    // Unknown error — network failure, parse error
    generalError = 'Connection error — please try again'
  }
}
```

---

## Phase 4: Implementing Changes from a Changelog

When an API doc changelog is provided, the implementation follows these
steps in order. Steps are not skipped, not reordered.

### 4.1 Change Classification Pass

Read the changelog entry fully. Classify every change:

```
Added route          → implement new function
Removed route        → delete function and all call sites
Renamed field        → update type, update every usage, delete old field references
Added field          → add to type, use where relevant
Removed field        → delete from type, delete every usage
Changed field type   → update type, audit every usage for compatibility
Status code changed  → update error handling where that route is called
Error code renamed   → update every is('old_code') to is('new_code'), delete old
```

### 4.2 Breaking Change Protocol

For every breaking change in the changelog:

```
1. Find every location in the frontend that touches the changed contract
   → API function definition
   → Type definition
   → Every call site in stores, components, pages
   → Every error handler that checks the affected code or field

2. Update all locations atomically — not one by one over multiple sessions
   A half-migrated codebase is broken by definition

3. Delete the old — do not keep both old and new in parallel
   Exception: if the backend is versioning (v1 still live alongside v2),
   keep both API functions with explicit version suffixes:
   fetchMigration_v1() and fetchMigration_v2()
   Delete v1 when the backend sunsets it

4. Verify no remaining references to the old contract exist
   Search for: old field names, old error codes, old route paths, old type names
```

### 4.3 Non-Breaking Change Protocol

For every non-breaking change (new optional field, new route, new error code):

```
New optional field in response:
  → Add to response type as optional (field?: type)
  → Do not assume it is present in existing UI code
  → Use it where it adds value — do not ignore it

New route:
  → Implement immediately — it is available now
  → Wire it even if no UI uses it yet — the layer should be complete

New error code:
  → Add a handler for it in every call site that can receive it
  → Do not leave new codes falling through to the generic handler
```

---

## Phase 5: Svelte 5 State Layer (Runes)

The API layer functions are pure async functions. State — loading, error,
data — lives in Svelte 5 rune-based state modules, one per domain.

### 5.1 State Module Structure

```typescript
// src/lib/states/migrations.svelte.ts
// State module for the Migrations domain.
// Wraps API functions with loading, error, and data state.

import { listMigrations, createMigration, executeMigration, deleteMigration }
  from '$lib/api/migrations'
import { ApiError } from '$lib/api/errors'
import type { Migration, PaginatedMigrations, CreateMigrationRequest }
  from '$lib/api/types/migrations'

// ── State ──────────────────────────────────────────────────────────────────

let migrations = $state<Migration[]>([])
let pagination = $state<Omit<PaginatedMigrations, 'items'> | null>(null)
let loading = $state(false)
let error = $state<ApiError | null>(null)

// ── Actions ────────────────────────────────────────────────────────────────

async function load(params: Parameters<typeof listMigrations>[0], token: string) {
  loading = true
  error = null
  try {
    const result = await listMigrations(params, token)
    migrations = result.items
    pagination = {
      total: result.total,
      page: result.page,
      page_size: result.page_size,
      pages: result.pages,
    }
  } catch (err) {
    error = err instanceof ApiError ? err : new ApiError(0, {
      code: 'network_error',
      message: 'Connection error',
      field: null,
      meta: null,
    })
  } finally {
    loading = false
  }
}

async function create(data: CreateMigrationRequest, token: string) {
  loading = true
  error = null
  try {
    const created = await createMigration(data, token)
    // Optimistic: append to local state — no refetch needed
    migrations = [...migrations, created]
    return created
  } catch (err) {
    error = err instanceof ApiError ? err : null
    throw err  // re-throw so call site can handle specific codes
  } finally {
    loading = false
  }
}

async function execute(id: string, idempotencyKey: string, token: string) {
  loading = true
  error = null
  try {
    const updated = await executeMigration(id, idempotencyKey, token)
    // Replace the migration in local state with the updated record
    migrations = migrations.map(m => m.id === updated.id ? updated : m)
    return updated
  } catch (err) {
    error = err instanceof ApiError ? err : null
    throw err
  } finally {
    loading = false
  }
}

async function remove(id: string, token: string) {
  loading = true
  error = null
  try {
    await deleteMigration(id, token)
    migrations = migrations.filter(m => m.id !== id)
  } catch (err) {
    error = err instanceof ApiError ? err : null
    throw err
  } finally {
    loading = false
  }
}

// ── Exports ────────────────────────────────────────────────────────────────

export const migrationState = {
  get migrations() { return migrations },
  get pagination()  { return pagination },
  get loading()     { return loading },
  get error()       { return error },
  load,
  create,
  execute,
  remove,
}
```

**Runes rules:**
- `$state` for all mutable state — no legacy `writable` stores
- `$derived` for values computed from state — no manual sync
- `$effect` only for genuine side effects (sync to localStorage, external subscriptions)
- State modules export a single object with getters — not raw rune variables
- Actions re-throw errors after setting state — call sites handle specific codes

### 5.2 Real-Time Integration (SSE / WebSocket)

When the API doc includes a real-time domain, the state module integrates
the event stream alongside REST state.

```typescript
// SSE integration in a state module
let eventSource: EventSource | null = null

function connectStream(token: string) {
  // Close existing connection before opening new
  disconnectStream()

  eventSource = new EventSource(
    `${BASE_URL}/api/v1/events/stream`,
    { withCredentials: true }
  )

  // Handle typed events — event names match doc exactly
  eventSource.addEventListener('migration.completed', (e) => {
    const payload = JSON.parse(e.data)
    // Update local migration state from event — no refetch needed
    migrations = migrations.map(m =>
      m.id === payload.migration_id
        ? { ...m, status: payload.status }
        : m
    )
  })

  eventSource.addEventListener('migration.failed', (e) => {
    const payload = JSON.parse(e.data)
    migrations = migrations.map(m =>
      m.id === payload.migration_id
        ? { ...m, status: 'failed' }
        : m
    )
  })

  eventSource.onerror = () => {
    // Exponential backoff reconnect — do not reconnect immediately
    disconnectStream()
    setTimeout(() => connectStream(token), backoffDelay())
  }
}

function disconnectStream() {
  eventSource?.close()
  eventSource = null
}
```

---

## Phase 6: Legacy Deletion Protocol

When the gap report identifies legacy code — functions, types, call sites,
error handlers that reference a contract no longer in the doc — deletion
is systematic and complete.

### 6.1 Deletion Order

```
1. Delete the API function from the domain API file
2. Delete the corresponding type definitions
3. Find every import of the deleted function — delete the import
4. Find every call site — delete the call and the surrounding logic that
   depended on it
5. Find every error handler that references a deleted error code — delete
   or update it
6. Find every type reference to deleted types — delete or replace
7. Verify the codebase compiles — TypeScript will surface any remaining
   references
```

Never comment out legacy code. Delete it. Version control is the backup.

### 6.2 Partial Legacy (Field-Level)

When a field is removed from a response type:

```typescript
// Before — old field present
interface Migration {
  id: string
  order_index: number   // ← removed from doc
  execution_order: number
}

// After — old field deleted
interface Migration {
  id: string
  execution_order: number  // ← only the current contract
}

// Then: search entire codebase for .order_index
// Every reference is either:
//   → Replaced with .execution_order (if it was sorting/positioning logic)
//   → Deleted (if it was display logic for a field no longer returned)
// None are kept.
```

---

## Phase 7: Alignment Checklist

Run before marking any API alignment task complete.

```
Audit
[ ] API doc read fully before any code written
[ ] Gap report produced — missing, mismatch, gaps, legacy all identified
[ ] Every item in the gap report addressed

Types
[ ] Every request type matches doc fields exactly (names, types, optionality)
[ ] Every response type matches doc fields exactly
[ ] No fields in types that are not in the doc
[ ] Enums list every documented value — no string fallback
[ ] Nullable fields typed as T | null, not T | undefined

API functions
[ ] One function per documented route — no more, no fewer
[ ] Function signatures take typed request params, return typed responses
[ ] Auth token passed correctly (Bearer header)
[ ] Idempotency-Key sent where doc requires it
[ ] Query parameters built correctly — no manual string concatenation
[ ] 204 responses handled (return null, not parsed body)

Error handling
[ ] Every documented error code has a named handler at each call site
[ ] Error handlers switch on err.is('code') — not on HTTP status
[ ] token_expired handled — triggers refresh or re-auth
[ ] validation_error uses err.detail.field to target the correct UI field
[ ] No undocumented error codes assumed

State layer
[ ] One state module per domain
[ ] $state used — no legacy writable stores
[ ] loading and error state present on every async action
[ ] Errors re-thrown from actions so call sites can handle specific codes
[ ] Real-time events update local state — no unnecessary refetch

Legacy
[ ] Every item marked LEGACY in gap report is deleted
[ ] No commented-out old API code remains
[ ] No old field names referenced anywhere in the codebase
[ ] No old error codes checked anywhere in the codebase
[ ] TypeScript compilation passes with no errors after deletion
```

---

## Reference Files

`fastapi-api-documentation/SKILL.md` — Produces the API contract document
this skill reads from. The document format defined there is what this skill
parses for routes, types, error codes, and headers.

The spec document (`domain-spec-documentation/SKILL.md`) is not consumed
by this skill. It informs UI design decisions — not API wiring.
