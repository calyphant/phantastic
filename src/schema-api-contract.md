# Schema Introspection API — Contract & Frontend Handshake

## What Changed and Why

The schema introspection endpoints have been restructured to enforce a strict
lazy-load contract. The old `GET /schema/{connection_id}/tables` returned full
column, index, and constraint data for every table in one request. For a
500-table database this triggered a multi-minute OS thread block and starved
the connection pool for all other users.

The fix has two parts:

1. `GET /schema/{connection_id}/tables` now returns **names and kinds only** —
   a single `pg_class` query that completes in under 5ms regardless of database
   size. Column data is intentionally absent.

2. `GET /schema/{connection_id}/tables/{table_name}` is unchanged and remains
   the only correct way to fetch columns, indexes, and constraints. It should
   only be called when the user explicitly expands a table in the sidebar.

---

## Endpoints

### 1. List Tables (Blueprint)

```
GET /api/v1/schema/{connection_id}/tables
```

**Query parameters**

| Parameter   | Type   | Default    | Description                        |
|-------------|--------|------------|------------------------------------|
| schema_name | string | `"public"` | PostgreSQL schema to introspect    |

**Success response — 200 OK**

```json
{
  "tables": [
    {
      "name": "users",
      "schema": "public",
      "kind": "table",
      "row_count_estimate": 84231,
      "comment": null
    },
    {
      "name": "posts",
      "schema": "public",
      "kind": "table",
      "row_count_estimate": 12400,
      "comment": "Blog posts table"
    },
    {
      "name": "user_activity_view",
      "schema": "public",
      "kind": "view",
      "row_count_estimate": null,
      "comment": null
    }
  ],
  "total": 3
}
```

**Response field notes**

| Field               | Notes                                                                          |
|---------------------|--------------------------------------------------------------------------------|
| `kind`              | One of `"table"`, `"view"`, `"materialized_view"`                             |
| `row_count_estimate`| From `pg_class.reltuples`. May be `null` if ANALYZE has never run. Never exact.|
| `comment`           | Value of `COMMENT ON TABLE`. `null` if not set.                                |

**What is NOT returned** (intentional)

- `column_count` — removed to break the N+1 loop. Do not attempt to display
  column count in the sidebar on initial load.
- `columns` — never returned by this endpoint.
- `indexes`, `foreign_keys`, `check_constraints` — never returned by this endpoint.

**Frontend contract**

```
UI must render the table list in collapsed state.
UI must NOT fire any follow-up request per table on initial load.
UI must NOT display a column count badge until the user expands the table.
UI fires GET /schema/{id}/tables/{name} ONLY when the user clicks the expand arrow.
```

**Error responses**

| Status | Code              | When                                           |
|--------|-------------------|------------------------------------------------|
| 401    | `UNAUTHENTICATED` | Missing or expired bearer token                |
| 403    | `FORBIDDEN`       | User is not a member of the workspace          |
| 404    | `NOT_FOUND`       | `connection_id` not found or not in workspace  |
| 503    | `HTTP_ERROR`      | Target database unreachable (timeout)          |

---

### 2. Get Single Table (Deep Introspection)

```
GET /api/v1/schema/{connection_id}/tables/{table_name}
```

**Query parameters**

| Parameter   | Type   | Default    | Description                     |
|-------------|--------|------------|---------------------------------|
| schema_name | string | `"public"` | PostgreSQL schema name          |

**Trigger condition**

This endpoint must only be called when the user explicitly expands a table
node in the sidebar UI. It must never be called in a loop or on initial page
load. It is the correct and only place to retrieve column/index/constraint data.

**Success response — 200 OK**

```json
{
  "name": "users",
  "schema": "public",
  "kind": "table",
  "row_count_estimate": 84231,
  "comment": null,
  "columns": [
    {
      "name": "id",
      "data_type": "uuid",
      "nullable": false,
      "default": "gen_random_uuid()",
      "is_primary_key": true,
      "is_array": false,
      "element_type": null,
      "comment": null
    },
    {
      "name": "email",
      "data_type": "character varying",
      "nullable": false,
      "default": null,
      "is_primary_key": false,
      "is_array": false,
      "element_type": null,
      "comment": "User primary email"
    }
  ],
  "primary_key": ["id"],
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
  "foreign_keys": [],
  "check_constraints": [],
  "unique_constraints": [],
  "view_definition": null
}
```

**Error responses**

| Status | Code              | When                                              |
|--------|-------------------|---------------------------------------------------|
| 401    | `UNAUTHENTICATED` | Missing or expired bearer token                   |
| 403    | `FORBIDDEN`       | User is not a member of the workspace             |
| 404    | `NOT_FOUND`       | Table not found or connection not in workspace    |
| 503    | `HTTP_ERROR`      | Target database unreachable                       |

---

### 3. Get Full Snapshot (Unchanged)

```
GET /api/v1/schema/{connection_id}
```

This endpoint still runs the full 5-phase introspection sweep and returns
the complete `SchemaSnapshot` including all tables with all columns. It has
not changed.

**When to call it**

This endpoint is expensive. It should only be called when the frontend
genuinely needs the entire schema in one payload:

- Schema export (pre-populating a migration diff)
- Auto-migrate snapshot capture (call the dedicated `/snapshot` endpoint instead)
- Advanced search across all column names

**It must never be called on page load or sidebar render.**

---

### 4. Get Enums (Unchanged endpoint, but note the cost)

```
GET /api/v1/schema/{connection_id}/enums
```

This endpoint previously called `introspect_database()` internally, paying
the full snapshot cost just to return enum types. It now calls a targeted
`pg_type` query directly. The response shape is unchanged.

**Success response — 200 OK**

```json
{
  "enums": [
    {
      "name": "user_tier",
      "schema": "public",
      "values": ["free", "pro", "enterprise"]
    }
  ],
  "total": 1
}
```

---

## Interaction Flow Diagram

```
Initial page load
│
├─ GET /schema/{id}/tables          ← O(1), <5ms, names only
│   └─ Render sidebar (all collapsed)
│
│   [user clicks > arrow on "users"]
│   └─ GET /schema/{id}/tables/users  ← one targeted request
│       └─ Render column tree for "users"
│
│   [user clicks > arrow on "posts"]
│   └─ GET /schema/{id}/tables/posts  ← one targeted request
│       └─ Render column tree for "posts"
│
│   [user clicks "Export Schema"]
│   └─ GET /schema/{id}/export        ← streaming SQL, expected to be slow
│
│   [user opens Schema Diff]
│   └─ POST /schema/diff (background job)
│       └─ Poll GET /schema/diff/{job_id}/status
```

---

## Migration Guide for Frontend

### Remove these patterns

```javascript
// WRONG — was called on sidebar load to show column counts
const snapshot = await fetch(`/api/v1/schema/${connId}`);
const tables = snapshot.tables.map(t => ({
  name: t.name,
  columnCount: t.columns.length,  // This no longer exists on list response
}));

// WRONG — looping requests per table on load
for (const table of tableList) {
  const detail = await fetch(`/api/v1/schema/${connId}/tables/${table.name}`);
  // ...
}
```

### Use these patterns instead

```javascript
// CORRECT — fast initial load, names only
const { tables } = await fetch(`/api/v1/schema/${connId}/tables`).then(r => r.json());
// tables[i] has: name, schema, kind, row_count_estimate, comment
// No column_count. No columns. Intentional.

// CORRECT — lazy load on user interaction only
async function onTableExpand(tableName) {
  const detail = await fetch(`/api/v1/schema/${connId}/tables/${tableName}`).then(r => r.json());
  // detail has: columns, indexes, foreign_keys, check_constraints, etc.
}
```

### Column count display

If the sidebar previously showed a badge like "users (12 cols)" — remove that
badge from the collapsed state. It can be shown after the user expands the
table and the detail response arrives. A skeleton/spinner is acceptable while
the detail loads.

### WebSocket-driven refresh

Do not poll `GET /schema/{id}/tables` on a timer. Subscribe to the
`schema_changed` WebSocket event on the workspace channel. When that event
fires, call `GET /schema/{id}/tables` once. Debounce any handler by at least
250ms to prevent pool exhaustion from rapid sequential DDL operations.

```javascript
ws.addEventListener('message', debounce((evt) => {
  const msg = JSON.parse(evt.data);
  if (msg.event === 'schema_changed' && msg.connection_id === connId) {
    refreshTableList();
  }
}, 250));
```

---

## Performance Expectations

| Endpoint                              | Expected latency  | Thread cost    |
|---------------------------------------|-------------------|----------------|
| `GET /tables` (new)                   | < 5ms             | None (async)   |
| `GET /tables/{name}` (single table)   | 20–80ms           | Minimal        |
| `GET /` (full snapshot)               | 500ms – 4min+     | Full OS thread |
| `GET /export`                         | Streaming, varies | Minimal (streamed) |

The 4-minute load time you experienced was the full snapshot being triggered
by the table list endpoint. With the new blueprint endpoint, the sidebar
renders in under 5ms.
