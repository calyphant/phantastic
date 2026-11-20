# Real-Time API — SSE, PubSub, and WebSocket

## Overview

Calyphant uses three real-time delivery mechanisms. This document covers the cross-cutting mechanics that a web client must implement correctly regardless of which domain endpoint it connects to. Individual endpoint contracts (request/response shapes, event payloads, error codes) are documented in their respective domain files.

| Mechanism | Purpose | Domain docs |
| --- | --- | --- |
| **WebSocket** | Workspace-scoped event stream — schema changes, member events, row presence, toasts | [teams.md](./teams.md) |
| **SSE (query stream)** | Large SQL result streaming with cancel support | [query.md](./query.md) |
| **SSE (table stream)** | Full-table row streaming | [tables.md](./tables.md) |
| **SSE (AI stream)** | NL-to-SQL and SQL explain token streaming | [ai.md](./ai.md) |
| **SSE (export)** | CSV and JSON file export streaming | [tables.md](./tables.md) |

---

## WebSocket

### Connection

```txt
WS /api/v1/teams/workspaces/{workspace_id}/ws?token=<token>
```

Authentication is via the `token` query parameter — the `Authorization` header is not available during the WebSocket upgrade handshake. Both JWT access tokens and redeemed share-link guest session tokens are accepted.

### Handshake Sequence

1. Client opens the WebSocket with `?token=<token>`.
2. Server validates the token and checks workspace membership.
3. If valid, the server accepts the connection (HTTP 101 upgrade).
4. If invalid or missing, the server closes with a close code before accepting. See Close Codes below.

### Connection Limits

The server enforces two hard caps. When either is reached, the server accepts the connection then immediately closes it with code `4009`.

| Limit | Value | Scope |
| --- | --- | --- |
| Per-workspace | 200 connections | All connections to a single workspace on one server process |
| Per-worker | 5,000 connections | All connections across all workspaces on one server process |

The client must not attempt to reconnect immediately on `4009`. Use exponential backoff starting at 5 seconds.

### Frame Size Limit

The server rejects any client-to-server message larger than **64 KB** (65,536 bytes). Messages exceeding this limit cause an immediate close with code `1009` (Message Too Big).

In practice, the only valid client-to-server message is a small JSON ping. If the client is sending messages approaching this limit, something is wrong.

### Ingress Rate Limit

The server applies a per-connection token bucket rate limit on client-to-server messages:

| Parameter | Value |
| --- | --- |
| Burst capacity | 50 frames |
| Refill rate | 5 frames/second |

If the bucket is exhausted, the server closes with code `1008` (Policy Violation). This is a severe rate limit — the client must not reconnect immediately. Use exponential backoff starting at 5 seconds.

### Client-to-Server Messages

The only supported client-to-server message is the application-level ping:

```json
{"type": "ping"}
```

The server responds with:

```json
{"type": "pong"}
```

Any other message type is silently ignored. The client must not send broadcast events, commands, or data payloads over the WebSocket — it is a server-to-client event bus.

### Server-to-Client Heartbeat

If the server receives no message from the client for **30 seconds**, it sends a server-initiated ping:

```json
{"type": "ping"}
```

The client should respond with a ping of its own (which the server will pong) to keep the connection alive. If the client does not send any frame within the next 30-second window, the server sends another ping. This cycle continues indefinitely — the server does not close idle connections.

### Event Envelope

All server-to-client events (except ping/pong) use this JSON envelope:

```json
{
  "event": "string",
  "workspace_id": "uuid",
  "entity_id": "string | null",
  "role": "string | null"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `event` | string | Event type identifier. Max 64 characters. |
| `workspace_id` | UUID string | The workspace this event belongs to. Always matches the connected workspace. |
| `entity_id` | string or null | Context-dependent identifier — user ID, share link ID, row PK, etc. Max 64 characters. |
| `role` | string or null | Role context when relevant (e.g., on `member_joined`). Max 32 characters. |

Domain-specific events carry additional fields beyond this envelope. For example, row presence events include `connection_id`, `schema`, `table`, `pk_value`, and `holder`. These additional fields are documented in the domain docs for each event type.

### Domain Events

Beyond the kill events, the workspace socket carries these events. All use the envelope above plus the fields shown. Migration events are described in more detail in section 10 of [`migrations-frontend-guide.md`](./migrations-frontend-guide.md).

| Event | Extra fields | Sent when |
| --- | --- | --- |
| `migration_applied` | `connection_id`, `migration_version`, `migration_label`, `schema_epoch`, `object_schema_epochs` | An apply succeeded. |
| `migration_failed` | `connection_id`, `migration_version`, `migration_label`, `error` | An apply raised. |
| `migration_rolled_back` | `connection_id`, `migration_version`, `migration_label` | A rollback succeeded; the migration is pending again. |
| `migration_apply_started` | `connection_id`, `migration_id`, `migration_version`, `migration_label`, `migration_status` (`applying`), `emitted_at` | An apply began. Disable Apply for other viewers. |
| `schema_changed` | `connection_id`, `change_kind`, `object_name`, `table_name` | A schema editor change succeeded. The migration lifecycle also sends `schema_changed` with the fields below. |
| `table_schema_epoch_changed`, `policy_metadata_refresh_required`, `connection_capabilities_changed` | `connection_id`, `migration_id`, `migration_version`, `migration_label`, `migration_status`, `schema_epoch`, `object_schema_epochs`, `affected_objects`, `risk_level`, `source_domain`, `source_action`, `refresh_targets`, `emitted_at` | A migration changed something the console should refetch. |
| governance events | `type: "governance_event"`, `event` (the specific type, for example `approval_approved`), `connection_id`, `migration_id`, `actor_id`, `data`, `event_id` | Approvals, comments, apply windows, policy changes, series and promotion operations, and `external_drift_detected`. Match on `event`; `governance_event` is the value of `type`. |
| `ui_toast` | `entity_id` (the user), `meta`: `title`, `body`, `kind`, `priority` | An in-app notification for a user in this workspace. Account-level notifications have no workspace and are not sent. |
| `member_joined` | `entity_id`, `role` | A member joined. |
| `connection_lifecycle_changed` | `entity_id` and `connection_id` (the connection), `status` (`active`, `sleeping`, `unreachable` or `degraded`), `lifecycle_state` (`ready` or `baseline_required`), `emitted_at` | A connection's `status` or `lifecycle_state` changed and the change committed: keep-alive and ping results, baseline attempts and reonboarding. Sent only on a real change, never on creation or a rollback. Both fields always carry the current values. Refetch the connection; do not trust the frame as the full record. |
| `backup_progress` | `entity_id` and `backup_id`, `connection_id`, `status` (`pending`, `running`, `completed` or `failed`), `emitted_at` | A backup was created or moved to a new state. Error text is not included; read the backup for it. |
| `restore_session_progress` | `entity_id` and `restore_session_id`, `connection_id`, `state` (any `RestoreSession` state, from `proposed` to `committed`, `aborted` or `recovery_required`), `emitted_at` | A restore session was created or moved to a new state, after the change committed. A rolled-back change sends nothing. Refetch `GET /backups/restore-sessions/{id}` for detail and failure fields. |
| `drill_progress` | `entity_id` and `backup_id`, `connection_id`, `state` (`queued`, `running`, `passed` or `failed`), `emitted_at` | A full restore drill was queued, started, or finished. Details are in the backup's health history. |
| `workspace_updated` | `entity_id` (the workspace id), `emitted_at` | The workspace was renamed (`PATCH /teams/workspaces/{id}`), after the change committed. Refetch the workspace; the name and slug may both have changed. |

Notes for these four events:

- They are refresh signals sent at most once per 250 ms per `entity_id`, so two states of the same backup inside one window collapse to the latest. Treat the newest frame as current and refetch for detail.
- Payloads carry ids and short state labels only: no names, error messages, connection strings or row data.
- Delivery is best effort. A missed event is repaired by the next fetch, so keep a slow fallback refresh.

### Server-Side Kill Switch Events

Three event types trigger forced connection closure. When the client receives one of these, the server closes the connection with code `4003` (Access Revoked):

| Event | Who is disconnected | When |
| --- | --- | --- |
| `workspace_deleted` | All connections to the workspace | Workspace owner deletes the workspace |
| `member_left` | Only the removed user's connections | Admin removes a member, or user leaves |
| `share_link_revoked` | Only connections authenticated via the revoked link | Admin revokes a share link |

The client receives the event payload as a normal message, then the server closes the socket. The client must not reconnect after a `4003` close — the access that authorized the connection no longer exists.

### Close Codes

| Code | Meaning | Reconnect? |
| --- | --- | --- |
| `4001` | No token provided in query parameter | No — fix the client code |
| `4003` | Access revoked — token invalid, workspace deleted, member removed, or link revoked | No — re-authenticate or re-redeem |
| `4009` | Connection limit reached (workspace or worker cap) | Backoff, then retry. Exponential starting at 5s. |
| `1008` | Rate limit exceeded (ingress flood detected) | Backoff, then retry. Exponential starting at 5s. |
| `1009` | Message too big (frame exceeded 64 KB) | No — fix the client code |
| `1000` | Normal closure | Yes — reconnect normally |
| `1001` | Server going away (deployment/restart) | Yes — reconnect with backoff starting at 1s |
| `1006` | Abnormal closure (network drop) | Yes — reconnect with backoff starting at 1s |

### Reconnection Strategy

```txt
on close:
  if code in [4001, 4003, 1009]:
    stop — do not reconnect
  if code in [4009, 1008]:
    wait = 5s, then exponential backoff (5s → 10s → 20s → 30s max)
  else:
    wait = 1s, then exponential backoff (1s → 2s → 4s → 8s → 30s max)
  reconnect with fresh token
```

On reconnect, request a fresh token from the auth domain. Do not reuse the token from the previous connection — it may have expired during the backoff window.

### Hydration Debounce Mandate

When the client receives an event that requires fetching updated data via HTTP (e.g., a `schema_changed` event triggers a `GET /schema` call), the client **must debounce** the HTTP request by at least **250 ms**.

The server publishes events in batches at 250 ms intervals. Without debouncing, a burst of 10 schema changes in 1 second would trigger 10 HTTP requests, exhausting the Postgres connection pool. The server returns `429 Too Many Requests` when this happens.

Recommended implementation:

```javascript
// Svelte example — trailing debounce per event type
const debouncedRefresh = debounce(() => fetchSchema(), 250);
ws.onmessage = (msg) => {
  const event = JSON.parse(msg.data);
  if (event.event === 'schema_changed') {
    debouncedRefresh();
  }
};
```

---

## SSE Shared Conventions

All four SSE endpoints share these mechanics. Endpoint-specific behavior is documented in the sections below.

### Authentication

All SSE endpoints require `Authorization: Bearer <access_token>`.

### Response Headers

All SSE responses include these headers to prevent proxy buffering:

| Header | Value | Purpose |
| --- | --- | --- |
| `Cache-Control` | `no-cache` | Prevent caching of the event stream |
| `X-Accel-Buffering` | `no` | Disable Nginx response buffering |
| `Content-Encoding` | `none` | Prevent proxy gzip buffering |
| `Connection` | `keep-alive` | Keep the TCP connection open |
| `Transfer-Encoding` | `chunked` | Explicit streaming declaration |

If the client is behind a corporate proxy that ignores these headers and buffers the response, the first event includes a 4 KB padding comment (`": " + 4096 spaces`) to flush the proxy buffer.

### Wire Format

Events follow the standard SSE wire format:

```txt
data: {"type": "meta", "pid": 12345}\n\n
data: {"type": "chunk", "rows": [...]}\n\n
data: {"type": "done"}\n\n
```

The server sends heartbeat comments during idle periods to keep the connection alive:

```txt
: heartbeat\n\n
```

### Universal Event Types

Every SSE endpoint uses these `type` values:

| Event `type` | Meaning | Action |
| --- | --- | --- |
| `chunk` | Data payload — rows, text tokens, etc. | Append to results |
| `done` | Stream completed successfully | Close the EventSource |
| `error` | Server-side error — stream is terminated | Display `error` field to user, close the EventSource |

Errors arrive as SSE events, not HTTP error responses. Once the SSE stream is open (HTTP 200), all failures are delivered as `error` events because the HTTP status code has already been sent.

### Billing-Tier Enforcement

The client cannot override server-side limits. If the client requests a higher limit than the tier allows, the server silently clamps to the tier maximum.

---

## SSE: Query Stream

```txt
POST /api/v1/query/{connection_id}/stream
```

Stream large SQL query results as Server-Sent Events. Full request/response contract: [query.md](./query.md).

**Rate limit:** 5 requests per minute per user.

### Query Stream Event Protocol

This is the only SSE endpoint that emits a `meta` event and supports explicit query cancellation.

**First event — `meta`:**

```json
{"type": "meta", "pid": 12345}
```

The `pid` is the PostgreSQL backend process ID running the query. Store it to power a "Cancel Query" button.

**Chunk events:**

```json
{"type": "chunk", "chunk": 0, "columns": ["id", "name"], "rows": [{"id": 1, "name": "Alice"}], "count": 1}
```

Chunks arrive every 500 rows by default (configurable via `chunk_size` in the request body, range 100–2,000).

### Query Cancellation

To cancel a running query before the stream completes, POST to the cancel endpoint with the PID from the `meta` event:

```txt
POST /api/v1/query/{connection_id}/cancel
Body: {"pid": 12345}
```

This sends `SIGINT` to the Postgres backend — the query is cancelled but the database connection stays alive. The cancel endpoint verifies PID ownership: a user can only cancel their own queries.

### Query Stream Disconnect Behavior

When the client closes the EventSource, the server automatically kills the running Postgres query via `pg_cancel_backend()`. The client does not need to call the cancel endpoint — closing the connection is sufficient.

### Query Stream Tier Enforcement

Statement timeout and max rows are clamped to the user's compute profile. The heartbeat interval is 10 seconds — if no chunk arrives within 10 seconds, a `: heartbeat` comment is sent.

---

## SSE: Table Stream

```txt
GET /api/v1/tables/{connection_id}/{table_name}/stream?schema_name=public
```

Stream all rows in a table as Server-Sent Events. Full request/response contract: [tables.md](./tables.md).

**Rate limit:** 10 requests per minute per user.

### Table Stream Event Protocol

This endpoint has no `meta` event and no explicit cancel support. It streams the entire table (or up to the tier row limit) in chunks.

**Chunk events:**

```json
{"chunk": 0, "rows": [{"id": 1, "name": "Alice"}], "count": 500}
```

**Done event:**

```json
{"done": true}
```

Note: the done and error events use `{"done": true}` and `{"error": "..."}` rather than the `{"type": "done"}` / `{"type": "error"}` convention used by the other SSE endpoints. The client must handle both shapes.

### Table Stream Disconnect Behavior

The database connection is released via context manager cleanup when the client disconnects. There is no Postgres PID cancellation — the server-side cursor closes when the connection is returned to the pool.

### Table Stream Tier Enforcement

The row limit is clamped to the user's export tier maximum (the same limit as CSV/JSON export). Sensitive columns are masked per chunk using the same masking rules as the export endpoints.

### Table Stream Audit

An audit entry with format `sse_stream` is written when the stream ends, recording the row count and whether the stream was truncated.

---

## SSE: AI NL-to-SQL Stream

```txt
POST /api/v1/ai/{connection_id}/sql
```

Translate natural language to SQL and stream the generated tokens via SSE. Full request/response contract: [ai.md](./ai.md).

**Rate limit:** Configurable per deployment via `RATE_LIMIT_AI`. Default is environment-specific.

### NL-to-SQL Event Protocol

This endpoint streams AI-generated SQL token by token. There is no `meta` event. Each `chunk` contains a text fragment, not row data.

**Chunk events:**

```json
{"type": "chunk", "text": "SELECT c.name, SUM(o.total) "}
```

The client should concatenate `text` values from successive chunks to build the complete SQL statement.

**Done event:**

```json
{"type": "done"}
```

### NL-to-SQL Disconnect Behavior

When the client closes the EventSource, the server stops reading from the upstream Gemini API. This saves API credits — the upstream connection is terminated immediately rather than consuming the remaining response.

### NL-to-SQL Quota

Each call burns 1 AI quota unit (or 3 if `use_thinking_model: true`). Quota is deducted atomically before the stream opens. If the stream fails after quota deduction, the quota is not refunded.

### NL-to-SQL Prerequisites

The connection's schema cache must be populated before calling this endpoint. If the cache is not ready, the server returns `400` (not an SSE error event — the stream never opens).

---

## SSE: AI SQL Explain Stream

```txt
POST /api/v1/ai/{connection_id}/explain
```

Explain a SQL query in plain English via SSE stream. Full request/response contract: [ai.md](./ai.md).

**Rate limit:** Same as NL-to-SQL — configurable per deployment via `RATE_LIMIT_AI`.

### Explain Event Protocol

Unlike the NL-to-SQL stream which emits many small `chunk` events, the explain stream typically emits a **single `chunk`** containing the full explanation text, followed by `done`.

**Chunk event:**

```json
{"type": "chunk", "text": "This query selects all pending orders..."}
```

**Error event (with status):**

```json
{"type": "error", "error": "Quota exhausted", "status": 429}
```

The `status` field on error events is unique to this endpoint. When present, it carries the HTTP status code that would have been returned if the error had occurred before the stream opened. The client can use this to distinguish quota errors (429) from upstream failures (502).

### Explain Disconnect and Quota

Same as NL-to-SQL: the server stops reading from the upstream AI provider when the client disconnects. Quota cost is 1 unit (or 3 with thinking model), deducted before the stream opens, not refunded on failure.

---

## PubSub Bus (Internal — Client Does Not Connect Directly)

The client never connects to the pub/sub bus directly. This section documents the mechanics the client must be aware of because they affect event delivery guarantees.

### Delivery Semantics

| Property | Guarantee |
| --- | --- |
| Ordering | Events for the same workspace arrive in publish order on each worker. Cross-worker ordering is not guaranteed. |
| Delivery | At-most-once. If the client's WebSocket is temporarily slow or the server's Redis connection is down, events are dropped — not queued. |
| Deduplication | The server deduplicates rapid identical events in a 250 ms batching window. If the same `(workspace_id, event, entity_id)` triple is published 500 times in 1 second, the client receives it approximately 4 times (once per 250 ms batch). |
| Latency | Events arrive within 250 ms of the triggering mutation (the batching window). Real-time but not instant. |

### What This Means for the Client

1. **Do not treat WebSocket events as the source of truth.** They are notifications to trigger a data refresh. The HTTP API response is the source of truth.
2. **Do not rely on receiving every event.** If the client misses an event (network blip, Redis outage, slow connection), the UI becomes stale. The client must have a fallback refresh mechanism — page reload, periodic polling, or user-triggered refresh.
3. **Do not assume event ordering across browser tabs.** Two tabs connected to the same workspace may receive events in different order if they are load-balanced to different server workers.
4. **Do debounce hydration requests.** Multiple events in a 250 ms window are a single "something changed" signal, not individual commands to act on.

### Row Presence Events

Row editing presence is delivered over the same WebSocket channel. These events have additional fields beyond the standard envelope:

```json
{
  "event": "row_lock_claimed",
  "workspace_id": "uuid",
  "connection_id": "uuid",
  "schema": "public",
  "table": "users",
  "pk_value": "42",
  "holder": {
    "user_id": "uuid",
    "user_email": "alice@example.com",
    "claimed_at": "2025-01-15T10:30:00Z"
  }
}
```

| Event | Meaning |
| --- | --- |
| `row_lock_claimed` | A user started editing a row. Display a lock indicator. |
| `row_lock_released` | A user finished editing (submitted or cancelled). Remove the lock indicator. |

Locks auto-expire after **30 seconds** if the client dies without releasing. The client should send heartbeat `PATCH` requests every ~15 seconds while the edit dialog is open to keep the lock alive. See [tables.md](./tables.md) for the lock REST endpoints.

Presence is fail-open: if Redis is down, the lock endpoints return success without tracking, and the UI proceeds without presence indicators. The database-level `SELECT FOR UPDATE` remains the authoritative conflict guard.

---

## Changelog

### 2026-11-19

#### Added

- Workspace events `connection_lifecycle_changed`, `backup_progress`, `drill_progress`, `restore_session_progress` and `workspace_updated` (see Domain Events). Ids and state labels only; best effort.

### 2026-06-28

#### Added

- Initial document covering WebSocket protocol, SSE conventions, pub/sub delivery semantics, and row presence events.
- WebSocket connection limits (200/workspace, 5,000/worker), frame size limit (64 KB), ingress rate limit (50 burst / 5 per sec), close codes, reconnection strategy, and hydration debounce mandate.
- SSE response headers, event type conventions, client disconnect behavior, query cancel via PID, and billing-tier enforcement.
- Pub/sub delivery guarantees (at-most-once, 250 ms batching, deduplication).

#### Frontend Migration

- No migration required — this is the initial version of this document.
