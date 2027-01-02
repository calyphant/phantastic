# Backups Documentation

## Overview

The backups domain handles full-database backup creation, multi-part storage, restore with conflict detection, schema diffing between backup snapshots, download with egress metering, scheduled automated backups, and retention lifecycle. Backups are stored in R2 object storage in either `.calyph` format (JSON-lines with embedded schema + data + manifest checksum) or raw SQL via `pg_dump`. Restores run as background jobs with a two-phase conflict resolution protocol: phase 1 scans for PK conflicts without writing, phase 2 executes with a user-chosen strategy.

All backup and restore operations run asynchronously in background workers (Taskiq). The API returns immediately with a pending record or job ID; the frontend polls for completion.

A newer, parallel restore path — the `RestoreSession` lifecycle (`restore-proposal` through `restore-sessions/{id}/*`) — layers schema reconciliation, durable idempotent state, pre-restore/pre-rewind snapshots, and a rewind-then-restore strategy on top of the same execution primitives. It does not replace `POST /{connection_id}/{backup_id}/restore`; both exist today. Use the `RestoreSession` routes for any restore where the live schema may have drifted from the backup, or where the user needs a rewind. See **Restore Session States** below and the route block starting at `POST /{connection_id}/{backup_id}/restore-proposal`.

Backup storage is either **Calyphant-managed** (default; backups land in the platform's own R2 bucket, counting against the workspace's tier storage cap) or **workspace-configured** (BYO-S3: the workspace connects its own bucket at any S3-compatible provider — AWS S3, Cloudflare R2, Backblaze B2, MinIO, Wasabi, or a self-hosted endpoint — and backups land there instead). Each backup's storage location is pinned at creation on `BackupRecord.storage_id` and never re-derived, so a workspace can safely relocate or disable BYO-S3 without breaking restore of older backups. Every quota, retention, and egress limit in this domain applies only to the Calyphant-managed pool; the external pool has no tier ceiling and only whatever self-imposed cap the workspace chooses via `PATCH /backups/storage/limit`. See the **Workspace Storage Configuration (BYO-S3)** section below.

Every completed backup can also be exercised by the **Backup Health & Restore Drill** section: a weekly lite check that HEADs every part and verifies the header HMAC (present, correctly sized, header-authentic — not a restore guarantee), and an on-demand full restore drill that actually restores the backup into an isolated ephemeral Postgres container and reports whether psql exited clean. Only the full drill proves a backup restores; the lite check must not be rendered as "healthy" without its caveat.

### Base URL

```txt
/api/v1/backups
```

### Authentication

All routes require `Authorization: Bearer <access_token>`. There are no public or share-link accessible routes in this domain.

### Headers

| Header          | Required        | Description        |
| --------------- | --------------- | ------------------ |
| `Authorization` | Yes             | `Bearer <token>`   |
| `Content-Type`  | Yes (mutations) | `application/json` |

### Authorization Matrix

| Route | Minimum Role | Notes |
| --- | --- | --- |
| `GET /{connection_id}` | viewer | List backups |
| `GET /{connection_id}/{backup_id}` | viewer | Get single backup (same shape as list item plus `privilege_warnings`/`unreachable_since`/`storage_id`) |
| `POST /{connection_id}` | editor | Create backup |
| `POST /{connection_id}/{backup_id}/restore-proposal` | viewer | Read-only schema diff, no role escalation |
| `POST /{connection_id}/{backup_id}/restore-sessions` | editor | Escalates to admin for `rewind_then_restore`, or `diff_and_reconcile` with a lossy/destructive delta |
| `POST /restore-sessions/{id}/preflight` | editor | Escalates to admin if the session's strategy is `rewind_then_restore` |
| `POST /restore-sessions/{id}/start` | editor | Escalates to admin if the session's strategy is `rewind_then_restore` |
| `POST /restore-sessions/{id}/snapshot` | editor | Stage pre-restore/pre-rewind snapshot |
| `POST /restore-sessions/{id}/snapshot-ack` | *(none)* | No role check beyond workspace membership — see route notes |
| `POST /restore-sessions/{id}/simulate-rewind` | admin | Dry-run only, no writes |
| `POST /restore-sessions/{id}/abort` | editor | Legal from any non-terminal state |
| `GET /restore-sessions/{id}` | editor | Read one session; other workspaces get `404` |
| `GET /{connection_id}/restore-sessions` | editor | List a connection's sessions, `open=true` by default |
| `POST /import` | editor | Import a locally held `.calyph` file back in |
| `POST /{connection_id}/{backup_id}/restore` | admin | Restore backup (legacy phase 1/phase 2 path) |
| `GET /restore/{job_id}/status` | viewer | Poll restore job (workspace-scoped) |
| `GET /{connection_id}/{backup_id}/download` | viewer | Download backup part |
| `POST /{connection_id}/diff` | viewer | Diff two backups |
| `DELETE /{connection_id}/{backup_id}` | admin | Delete backup |
| `POST /{connection_id}/schedule` | admin | Create or update schedule |
| `GET /{connection_id}/schedule` | viewer | Read schedule |
| `DELETE /{connection_id}/schedule` | admin | Delete schedule |
| `GET /storage` | admin | Read the workspace's current BYO-S3 storage config + policy |
| `PUT /storage` | admin | Set or relocate BYO-S3 storage; probes the endpoint before making it current |
| `PATCH /storage/credentials` | admin | Rotate credentials on the current storage row in place |
| `DELETE /storage` | admin | Disable BYO-S3; new backups revert to Calyphant-managed |
| `PATCH /storage/limit` | admin | Set or clear the workspace's self-imposed external storage cap |
| `GET /storage/summary` | admin | Storage usage split by pool (Calyphant vs. external) |
| `GET /{connection_id}/{backup_id}/health` | viewer | Read the append-only health-check history |
| `POST /{connection_id}/{backup_id}/health/drill` | editor | Trigger a full restore drill in an ephemeral Postgres container |

### Tier Limits

Every row below applies **only to the Calyphant-managed pool** (backups whose `storage_id` is null). BYO-S3 backups are never counted against these limits — the workspace pays its own provider for storage and egress, and only the self-imposed `storage_limit_bytes` (see `PATCH /backups/storage/limit`) can cap them. Retention cleanup and monthly egress accounting both filter to `storage_id IS NULL` and never touch external records or objects.

| Limit | Explorer | Team | Business | Enterprise |
| --- | --- | --- | --- | --- |
| Max backup records (managed) | 10 | 300 | 1,500 | 2,000 |
| Retention (days, managed) | 14 | 90 | 180 | 365 |
| Storage cap (managed) | 1 GB | 50 GB | 500 GB | 5 TB |
| Concurrent backup jobs | 1 | 2 | 5 | 10 |
| Monthly egress (managed + proxied external) | 2 GB | 100 GB | 1 TB | 10 TB |
| Scheduled backups | No | Yes | Yes | Yes |
| Min schedule interval | -- | 6h | 1h | 15m |
| Full-drill min interval (per backup) | 30d | 30d | 14d | 7d |
| Full-drill daily cap (per workspace, independent of tier) | 3 | 3 | 3 | 3 |

A plain external download (presigned URL straight to the workspace's own bucket) never consumes the workspace's monthly egress. The one exception is the `verify_ssl=False` proxied-download path on `GET /{connection_id}/{backup_id}/download` — that path streams bytes back through the Calyphant backend and is counted against `Monthly egress` the same as a managed download.

### Restore & Rewind Entitlements

These gate the `RestoreSession` routes specifically (`restore-sessions/*`, `simulate-rewind`). They come from `TIER_LIMITS` (billing plan, a ceiling) intersected with the connection's resolved `MigrationGovernancePolicy` (workspace policy, which can only tighten further, never loosen past the ceiling) — see the Migrations domain's `GET/PUT /{connection_id}/governance-policy` for the policy side of this contract.

| Limit | Explorer | Team | Business | Enterprise |
| --- | --- | --- | --- | --- |
| Concurrent restore sessions | 1 | 2 | 5 | 10 |
| Rewind max hops | 3 | 20 | Unlimited | Unlimited |
| Reconcile max severity | `safe` | `lossy` | `destructive` | `destructive` |
| Handpick max tables | 3 | 25 | 100 | 500 |
| `simulate-rewind` availability | Unavailable (`none`) | Reversible-only plans (`reversible_only`) | Any plan (`any`) | Any plan (`any`) |
| Emergency force-rewind | No | No | Yes | Yes |

Regardless of tier, `rewind_allowed` on the workspace's governance policy defaults to `false` — an owner must explicitly enable it before any `rewind_then_restore` session can be created, even on Business/Enterprise.

### Backup Statuses

| Status | Meaning |
| --- | --- |
| `pending` | Record created, background task queued |
| `running` | Worker is executing the backup |
| `completed` | Backup finished, stored in R2 |
| `failed` | Backup failed, `error` field populated |
| `restored` | A restore has been applied from this backup |

### Restore Session States

`RestoreSession.state` (returned as `state` on `RestoreSessionResponse`) is a strict FSM. There is currently no `GET` endpoint to fetch a single session by ID — track state from the response of whichever mutating route you last called.

| State | Meaning |
| --- | --- |
| `proposed` | Session created; strategy and proposal fingerprint are locked in. Nothing has run yet. |
| `preflighted` | The proposal was revalidated against the live schema; the connection's `restore_lock` was acquired. |
| `snapshot_staged` | A pre-restore/pre-rewind snapshot was generated and uploaded to R2 with a 24h TTL. Waiting on client acknowledgement. |
| `snapshot_downloaded` | The client acknowledged the download with a matching sha256/size. `start` is now unblocked. |
| `applying` | The executor is running against the target database under `restore_lock`. |
| `applied` | The user-database write finished; awaiting the Calyphant-side commit (series fork/archive for rewind). |
| `needs_decision` | A `handpick` partial failure — some tables restored, one hit an unresolvable conflict. Caller must resolve or abort. |
| `committed` | Terminal success. For `rewind_then_restore`, the connection's `active_series_id` has moved. |
| `aborted` | Terminal. Cancelled before `committed`; the live schema/head is unchanged. |
| `aborted_snapshot_expired` | Terminal. The staged snapshot's 24h TTL passed before it was acknowledged. |
| `recovery_required` | Terminal-adjacent failure — the executor could not cleanly roll back. Needs operator attention. |

Legal transitions:

```txt
proposed            -> preflighted | aborted | recovery_required
preflighted         -> snapshot_staged | applying | aborted
snapshot_staged     -> snapshot_downloaded | aborted | aborted_snapshot_expired
snapshot_downloaded -> applying | aborted | aborted_snapshot_expired
applying            -> applied | needs_decision | aborted | recovery_required
applied             -> committed | needs_decision | recovery_required
needs_decision      -> applying | aborted
recovery_required   -> aborted
```

`POST /restore-sessions/{id}/abort` accepts any state on the left-hand side above (i.e. anything non-terminal). `rewind_then_restore` sessions must pass through `snapshot_staged` → `snapshot_downloaded` before `start` accepts them; `handpick` and `diff_and_reconcile` may go straight from `preflighted` to `applying` via `start` — staging a snapshot is optional (but available) for those two strategies.

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `400` | 400 | Invalid format, invalid cron, malformed label, invalid restore strategy, no stored file, requested part exceeds part count, expired or invalid `restore_session_id`, user has no workspace |
| `402` | 402 | Storage quota exceeded (managed pool), egress quota exceeded, managed backup count exceeded |
| `403` | 403 | Insufficient workspace role (`code: "INSUFFICIENT_ROLE"` with `required_role` and `current_role`; see [Role refusals](./teams.md#role-refusals)), scheduling not available on plan (`ENTITLEMENT_EXCEEDED`), or a `RestoreSession` entitlement ceiling was hit (see **Restore Session Error Codes**) |
| `404` | 404 | Connection, backup, schedule, restore job, or restore session not found in workspace |
| `409` | 409 | Backup or restore already in progress for this connection, `RestoreSession` state/lock/fingerprint conflict (see **Restore Session Error Codes**), or backup admission refused — physical ceiling or self-imposed external cap (see **Backup Admission Payload**) |
| `413` | 413 | `POST /import` file exceeds 5 MiB |
| `422` | 422 | Pydantic validation failure, or a `RestoreSession` reconciliation/validation failure (see **Restore Session Error Codes**), or `POST .../health/drill` on a non-`sql`-format backup |
| `429` | 429 | Workspace concurrency cap hit (backup jobs or restore sessions), or drill rate limit reached (concurrent drill lock held, per-tier min interval unmet, or daily cap of 3/day) |
| `502` | 502 | `DELETE /{backup_id}` could not delete one or more storage objects — the record is preserved for retry |
| `503` | 503 | Live schema introspection unavailable/timed out, or a pre-restore snapshot backup failed |

### Backup Admission Payload

`POST /{connection_id}` runs a two-gate preflight on every non-schema-only backup, regardless of storage backend. Either gate refuses with `409 Conflict` and a `detail` object shaped exactly like:

```json
{
  "code": "EXTERNAL_STORAGE_LIMIT_EXCEEDED",
  "message": "This backup would exceed your external storage limit.",
  "estimated_size_bytes": 5000000000,
  "max_object_size_bytes": 5497558138880,
  "current_usage_bytes": 2000000000,
  "limit_bytes": 6000000000,
  "suggested_deletions": [
    {"backup_id": "uuid", "label": "…", "size_bytes": 500000000, "created_at": "…"}
  ],
  "recovery_window_after": {"oldest": "2026-02-01T00:00:00+00:00", "newest": "2026-09-11T00:00:00+00:00"}
}
```

`code` names the gate and is closed: `BACKUP_EXCEEDS_OBJECT_SIZE` (single-object ceiling), `BACKUP_EXCEEDS_PART_CEILING` (part-count ceiling) or `EXTERNAL_STORAGE_LIMIT_EXCEEDED` (the self-imposed cap). Only the fields relevant to the refusal are populated:

- **Physical gate** (fires for every non-schema-only backup): `estimated_size_bytes` and `max_object_size_bytes` are set. `max_object_size_bytes` is the pinned storage target's measured ceiling (from `capabilities.max_object_size_bytes`, filled by the §8 probe), not a static per-provider constant. Show the user the ceiling and suggest switching to `format: "calyph"` — it splits data across many independent part objects so the single-object ceiling doesn't apply.
- **Part ceiling** (`format: "calyph"` only): `estimated_size_bytes`, `estimated_parts` and `max_parts` are set. Split the backup (schema-only plus per-table exports) or contact support.
- **Policy gate** (fires only when `storage_id` is external and the workspace set `storage_limit_bytes`): `current_usage_bytes`, `limit_bytes`, and `suggested_deletions` are set, plus a `recovery_window_after` naming the oldest–newest span that would remain if the user accepted the suggestions. `suggested_deletions` is oldest-first, cumulative, sized to cover the deficit. The user must either accept the suggestions via explicit `DELETE /{connection_id}/{backup_id}` calls, or raise their limit via `PATCH /backups/storage/limit`. **The backend never auto-deletes and never blocks the user from lowering their limit below current usage; being over the limit is a legal, non-destructive state.**

### Restore Session Error Codes

The `RestoreSession` routes (`restore-proposal` through `restore-sessions/{id}/*`, excluding `snapshot`, `snapshot-ack`, and `import`) return a structured `detail` object, `{"code": ..., "message": ...}`. Branch on `detail.code`, not on HTTP status alone: several codes share a status, and `ENTITLEMENT_EXCEEDED` alone covers five distinct ceilings.

| Code | HTTP | When |
| --- | --- | --- |
| `RESTORE_PROPOSAL_STALE` | 409 | The live schema changed since `proposal_fingerprint` was computed. Fetch a fresh `restore-proposal` and retry with the new fingerprint — do not retry with the same one. |
| `REWIND_ANCHOR_REQUIRED` | 422 | `strategy: "rewind_then_restore"` was requested for a backup with no `head_migration_id` (pre-anchoring backup, or an imported one). |
| `ENTITLEMENT_EXCEEDED` | 403 or 429 | One of: `rewind_allowed` is off; delta severity exceeds `restore_reconcile_max_severity`; `handpick` table count exceeds `handpick_max_tables`; `simulate-rewind` exceeds `can_run_simulation_dry_run` or `rewind_max_hops`; or (429) the workspace is at `max_concurrent_restore_jobs`. |
| `READ_ONLY_CONNECTION` | 403 | `POST .../start`, the legacy `/restore` and `recreate-tables`: the connection's role cannot write, or can change rows but cannot create objects in the connection's schema, which a restore needs. Refused before anything is queued. `detail` adds `hint`, `current_role` and `missing_privileges`. |
| `ACCESS_UNVERIFIED` | 403 | The same routes while write access has not been verified yet. Retryable: the check repeats automatically, or refresh the connection. |
| `IDEMPOTENCY_KEY_REUSED` | 409 | `idempotency_key` was already used for a session with a different backup, strategy, or proposal fingerprint. |
| `RESTORE_SESSION_TRANSITION_INVALID` | 409 | The session is not in the state this route requires, or (on `abort` specifically) the session id does not exist — see the `abort` route's note. |
| `RESTORE_LOCK_CONTENTION` | 409 | Another restore, or an active migration apply lease, already holds this connection's mutual-exclusion lock. Safe to retry after a short delay. |
| `RESTORE_LEASE_UNAVAILABLE` | 503 | `POST .../preflight` and `POST .../start`: the lock service (Redis) could not be reached, so no restore was queued and the session was not changed. Retry later; this does not mean another restore is running. |
| `CONFLICT_STRATEGY_REQUIRED` | 422 | `POST .../start` was called without `conflict_strategy`. |
| `TABLE_FILTER_NOT_ALLOWED` | 422 | `selected_tables` was sent for a non-`handpick` strategy. |
| `TABLE_SELECTION_REQUIRED` | 422 | `handpick` strategy with an empty or missing `selected_tables`. |
| `RECONCILIATION_INPUT_REQUIRED` | 422 | The schema delta has an operation with `requires_input` and the matching `reconciliation` bucket key was not supplied. |
| `INVALID_CAST_TYPE` | 422 | A supplied `cast_expression` is not a bare PostgreSQL type name (SQL expressions like `CAST(x AS y)` are rejected — supply just `y`). |
| `PRE_REWIND_SNAPSHOT_REQUIRED` | 409 | `simulate-rewind` was called before a pre-rewind snapshot was staged on the session. |
| `REWIND_SIMULATION_UNAVAILABLE` | 409 | The source backup's migration anchor, the staged snapshot, or the connection's active series could not be resolved. |

`simulate-rewind` has one more failure mode with **no** typed code: if the compensating plan itself is invalid (a migration in the reversal path is classified `unsafe`, or is missing `down_sql`), the backend raises an unhandled internal error and the route returns a generic `500` with `code: "INTERNAL_ERROR"`, not one of the codes above. Treat any `500` from this route as "the rewind plan cannot be computed" and fall back to `diff_and_reconcile` or `handpick` rather than retrying.

---

## GET /{connection_id}

List backups for a connection, newest first, with pagination.

### Frontend intent

Call on the backups dashboard for a connection. Powers the backup list table. Use `total` for pagination controls. Disable the "Create Backup" button if any record has status `pending` or `running`.

### Request

| Param | Type | Default | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | path UUID | -- | must exist in workspace | Target connection |
| `limit` | query int | `50` | 1-200 | Page size |
| `offset` | query int | `0` | >= 0 | Page offset |

### Response

Status: `200`

```json
{
  "backups": [
    {
      "id": "uuid",
      "label": "pre-deploy-2026-06-27",
      "format": "calyph",
      "status": "completed",
      "size_bytes": 52428800,
      "part_count": 1,
      "total_rows": 150000,
      "schema_version": "abc123",
      "schema_order_index": 5,
      "head_migration_id": "uuid",
      "series_id": "uuid",
      "schema_fingerprint": "ab12...64 hex",
      "sealed_at": "2026-06-27T10:02:30+00:00",
      "error": null,
      "created_at": "2026-06-27T10:00:00+00:00",
      "completed_at": "2026-06-27T10:02:30+00:00",
      "privilege_warnings": [],
      "unreachable_since": null
    }
  ],
  "total": 42,
  "limit": 50,
  "offset": 0
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `backups` | array | Ordered by `created_at` descending |
| `backups[].schema_order_index` | int | Non-null, defaults to `0` (`domains/backups/engine.py:BackupRecord.schema_order_index nullable=False`) |
| `backups[].head_migration_id` | string (UUID) or null | Anchor migration at backup time |
| `backups[].series_id` | string (UUID) or null | Migration series at backup time |
| `backups[].schema_fingerprint` | string or null | Canonical hash of the embedded schema block |
| `backups[].sealed_at` | string (ISO 8601) or null | Set on completion; immutable — sealed backups reject all other mutation |
| `backups[].privilege_warnings` | string[] | From `record.meta.privilege_warnings` — empty if role had full SELECT; surface as amber warning (display strings, not stable enum) |
| `backups[].unreachable_since` | string (ISO 8601) or null | Set when lite health check finds object missing; null means reachable |
| `size_bytes` | int or null | Null while backup is in progress |
| `part_count` | int | Number of .calyph part files. 1 for single-part or SQL format |
| `total_rows` | int or null | Null for schema-only backups |
| `schema_version` | string or null | Migration version at time of backup |
| `error` | string or null | Populated only when status is `failed` |
| `total` | int | Total record count for pagination |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success |
| `404` | Connection not found in workspace (via workspace scoping) |

---

## GET /{connection_id}/{backup_id}

Get a single backup. Typed projection of `BackupRecord` — no raw `meta` is exposed.

### Frontend intent

Use for the backup drawer/detail view. Shows the same fields as `GET /{connection_id}` list items plus `privilege_warnings`, `unreachable_since`, and `storage_id`. Render `privilege_warnings[]` as an amber banner when non-empty (strings are human-readable, not a stable enum). Render `unreachable_since` as "backup unreachable since …" when non-null.

### Request

| Param | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `connection_id` | path UUID | must exist in workspace | Scoping key |
| `backup_id` | path UUID | must belong to `connection_id` | Backup to fetch |

No query params, no body.

### Response

Status: `200`

```json
{
  "id": "uuid",
  "connection_id": "uuid",
  "label": "pre-deploy-2026-06-27",
  "format": "calyph",
  "status": "completed",
  "size_bytes": 52428800,
  "part_count": 1,
  "total_rows": 150000,
  "table_count": 12,
  "row_count_total": 150000,
  "pg_version": "PostgreSQL 16.3",
  "schema_version": "abc123",
  "schema_order_index": 5,
  "head_migration_id": "uuid",
  "series_id": "uuid",
  "schema_fingerprint": "ab12...64 hex",
  "sealed_at": "2026-06-27T10:02:30+00:00",
  "error": null,
  "privilege_warnings": ["Role 'readonly_app' cannot SELECT 2 table(s): payments, secrets ..."],
  "unreachable_since": null,
  "storage_id": null,
  "created_at": "2026-06-27T10:00:00+00:00",
  "completed_at": "2026-06-27T10:02:30+00:00"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `privilege_warnings` | string[] | Projected from `BackupRecord.meta.privilege_warnings` at `domains/backups/engine.py:1730`; never raw `meta` |
| `unreachable_since` | string or null | From `BackupRecord.unreachable_since`; set by lite health check when object missing |
| `storage_id` | string or null | Null = Calyphant-managed pool; non-null = BYO-S3 location |
| `table_count` / `row_count_total` / `pg_version` | int/string or null | Null while backup is pending/running or when not captured |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success |
| `403` | Insufficient role (requires viewer) or not a workspace member |
| `404` | Connection or backup not found in workspace (workspace-scoped) |

---

## POST /{connection_id}

Create a new backup. Returns immediately with a `pending` record. The actual backup runs in a background Taskiq worker.

### Frontend intent

Call when user clicks "Create Backup". The response gives the record ID for polling. Poll `GET /{connection_id}` to watch status transition from `pending` → `running` → `completed` or `failed`. Disable the trigger button while any backup is `pending` or `running`. If the response is 402, show an upgrade modal. If 429, show a "please wait" message. If 409, the button should already be disabled.

### Authentication

Bearer token required. Minimum role: **editor**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `label` | string | Yes | 1-255 chars, `[\w\s\-_.]+` | Human-readable label |
| `format` | string | No | `"calyph"` or `"sql"` | Default: `"calyph"` |
| `schema_only` | boolean | No | | Default: `false`. Schema-only omits row data |

```json
{
  "label": "pre-deploy-2026-06-27",
  "format": "calyph",
  "schema_only": false
}
```

### Response

Status: `202 Accepted`

```json
{
  "id": "uuid",
  "status": "pending",
  "size_bytes": null,
  "part_count": 1,
  "schema_version": "abc123",
  "schema_order_index": 5,
  "head_migration_id": "uuid",
  "series_id": "uuid"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string (UUID) | Use to poll status in the list endpoint |
| `status` | string | Always `"pending"` on creation |
| `size_bytes` | int or null | Always `null` on creation (filled on completion) |
| `part_count` | int | Always `1` on creation |
| `schema_version` | string or null | Resolved from latest applied migration |
| `schema_order_index` | int | Non-null, defaults to `0` |
| `head_migration_id` | string (UUID) or null | Anchor migration at backup time |
| `series_id` | string (UUID) or null | Migration series at backup time |

### Backend behavior

1. Role check (editor minimum).
2. Validate format is `calyph` or `sql`.
3. Verify connection exists and is active in workspace.
4. **Managed pool only** — check managed backup count against tier limit. Reject with `402` if exceeded. (External backups are not counted.)
5. **Managed pool only** — check managed storage quota against tier limit. Reject with `402` if exceeded. (External bytes are never in this counter.)
6. Check workspace concurrency cap. Reject with `429` if exceeded.
7. Check connection-level admission. Reject with `409` if a backup is already running.
8. Resolve the workspace's current storage policy and pin `storage_id` for this record — the location this backup writes to is fixed here and never re-derived later.
9. **Two-gate preflight (every non-schema-only backup)** — run `SELECT pg_database_size(current_database())` via the connection. First: **physical gate** — refuse with `409` and the **Backup Admission Payload** if the estimate exceeds the pinned storage target's `max_object_size_bytes` for `format: "sql"`. Second, only when `storage_id` is external and the workspace set `storage_limit_bytes`: **policy gate** — refuse with `409` and the payload's `suggested_deletions` / `recovery_window_after` if `current external usage + estimate > limit`.
10. Create `BackupRecord` with status `pending` and the pinned `storage_id`, commit immediately.
11. Dispatch `execute_background_backup` task to Taskiq `backups` queue.
12. Worker checks privilege completeness (`check_backup_privileges`), stores warnings in `record.meta.privilege_warnings`.
13. Worker resolves the pinned storage target and streams the dump: for `sql` format, one multipart upload with adaptive `part_size` sized from the preflight estimate so the 10,000-part ceiling is never approached, uniform parts throughout except the last; for `calyph`, chunked `.calyph.gz` parts (50 MB each). All uploads target the pinned `(client, bucket)`, never an ambient default.
14. Worker updates record to `completed` or `failed`, and — only for managed backups — increments the Redis storage counter. External backups never touch that counter.
15. For scheduled backups only, email notification dispatched to workspace admins.

### Frontend behavior

- Poll the list endpoint every 3-5 seconds while a record is `pending` or `running`.
- When `completed`, refresh the backup list.
- When `failed`, show `error` field to the user.
- Render `record.privilege_warnings` from `GET /{connection_id}` list items and `GET /{connection_id}/{backup_id}` detail (projected from `BackupRecord.meta.privilege_warnings` at `domains/backups/engine.py:1730`) as amber warnings — display strings, not a stable enum.
- On `409` with a `detail.max_object_size_bytes` field, prompt to switch to `format: "calyph"`; on `409` with `detail.suggested_deletions`, show the suggestion list plus `detail.recovery_window_after` so the user sees how much recovery horizon they'd trade away by accepting.

### Status Codes

| Code | When |
| --- | --- |
| `202` | Backup queued |
| `400` | Invalid format or label, or user has no workspace |
| `402` | Managed storage quota or managed backup count exceeded |
| `403` | Insufficient role (requires editor) |
| `409` | Backup already in progress for this connection, or the two-gate preflight refused the backup (see **Backup Admission Payload**) |
| `422` | Pydantic validation failure on request body |
| `429` | Workspace concurrency cap exceeded |
| `404` | Connection not found. |

---

## POST /{connection_id}/{backup_id}/restore-proposal

Read-only preflight that diffs a sealed backup's schema against the connection's live schema and returns the three possible restore actions with their current eligibility. This is the entry point for the entire `RestoreSession` flow.

### Frontend intent

Call this before showing any restore UI. Use `schema_delta.fingerprint_sha256` as the `proposal_fingerprint` sent to `POST .../restore-sessions` — the backend re-derives and compares this fingerprint on both session creation and session start, and rejects a stale one with `RESTORE_PROPOSAL_STALE`. Render `actions[].status` to gate which of the three restore buttons ("Handpick", "Reconcile", "Rewind") are enabled: `ready` enables it, `blocked`/`blocked_by_plan` disables it and `reason`/`code` explain why. Pass `?format=sql` to get a plain-text rendering of every operation's `preview_sql` instead of the JSON body — useful for a "View as SQL" toggle.

### Authentication

Bearer token required. Minimum role: **viewer**. No role escalation on this route — it never writes anything.

### Request

| Param | Type | Default | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | path UUID | -- | must exist in workspace | Target connection |
| `backup_id` | path UUID | -- | must belong to `connection_id` | Backup to preflight. Must have `status: "completed"` |
| `format` | query string | `"json"` | `"json"` or `"sql"` | `"sql"` returns `text/plain`, not the JSON body below |

No request body.

### Response

Status: `200`

```json
{
  "schema_delta": {
    "version": 1,
    "fingerprint_sha256": "9f2c1a5e0b7d4c3a8e6f1d2b5a4c7e9f0b3d6a8c1e4f7a2b5d8c0e3f6a9b1c4d",
    "summary": {
      "added_tables": ["audit_log"],
      "dropped_tables": [],
      "changed_tables": ["users"],
      "unchanged_tables": ["orders", "products"],
      "table_fingerprints": {
        "users": { "backup": "ab12...", "live": "cd34..." }
      }
    },
    "operations": [
      {
        "op": "add_column",
        "table": "users",
        "target": { "column": { "name": "phone", "data_type": "varchar(20)", "nullable": false, "default": null } },
        "severity": "safe",
        "reversible": true,
        "preview_sql": "ALTER TABLE \"users\" ADD COLUMN \"phone\" varchar(20);",
        "requires_input": ["default_value"]
      }
    ]
  },
  "actions": [
    { "action": "handpick", "status": "ready", "reason": null, "code": null, "max_severity": "safe" },
    { "action": "diff_and_reconcile", "status": "ready", "reason": null, "code": null, "max_severity": "safe" },
    { "action": "rewind_then_restore", "status": "ready", "reason": "Create a rewind session, complete preflight, and acknowledge the staged pre-rewind snapshot before execution.", "code": null, "max_severity": null }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `schema_delta.fingerprint_sha256` | string (64-char hex) | Copy verbatim into `proposal_fingerprint`. Recomputed server-side on every later step — never recompute it client-side. |
| `schema_delta.operations[].op` | enum | One of `add_column`, `drop_column`, `change_type`, `add_table`, `drop_table`, `add_constraint`, `drop_constraint`. There is no `rename_column` — a rename is represented as a `drop_column` + `add_column` pair. |
| `schema_delta.operations[].severity` | enum | `safe`, `lossy`, or `destructive`. Drives the `restore_reconcile_max_severity` entitlement gate on session creation. |
| `schema_delta.operations[].requires_input` | string[] | Non-empty entries require a matching key in the `reconciliation` body on `POST .../start` — see that route. |
| `schema_delta.operations[].preview_sql` | string | Human-readable only. Some operations (drops, constraint drift) render as a SQL comment describing the manual resolution needed, not runnable SQL. |
| `actions` | array (always length 3) | Always exactly `handpick`, `diff_and_reconcile`, `rewind_then_restore`, in that order. |
| `actions[].status` | enum | `ready`, `requires_reconciliation`, `blocked`, or `blocked_by_plan`. |
| `actions[].max_severity` | enum or null | Present on `handpick`/`diff_and_reconcile`; always `null` on `rewind_then_restore` (severity does not apply — rewind resolves the delta by moving the schema, not the data). |

### Backend behavior

1. Role check (viewer minimum); connection must belong to the caller's workspace.
2. Backup must exist and have `status == "completed"`, otherwise `409`.
3. Reads only the schema block from the backup's `.calyph` object in R2 — no row data is streamed.
4. Runs live schema introspection against the connection with a 30s timeout.
5. Computes the delta purely from the two schema snapshots. No database writes anywhere in this route.
6. `fingerprint_sha256` is a canonical SHA-256 over the sorted operation list; an identical live schema always produces an identical fingerprint.

### Frontend behavior

- Re-fetch this route (rather than reuse a cached response) whenever the user re-enters the restore flow — the live schema can drift between visits.
- Never construct or edit `fingerprint_sha256` client-side; always forward the value received here.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Proposal computed (JSON, or plain text with `?format=sql`) |
| `400` | User has no workspace |
| `404` | Connection or backup not found in workspace |
| `409` | Backup exists but is not `completed` |
| `422` | The backup's stored schema block could not be parsed (corrupt or pre-schema-capture backup) |
| `503` | Live schema introspection failed or timed out — retry |

### Error Response Shape

```json
{
  "error": "Live schema inspection is unavailable; retry the restore proposal.",
  "code": "LIVE_SCHEMA_UNAVAILABLE",
  "detail": {
    "code": "LIVE_SCHEMA_UNAVAILABLE",
    "message": "Live schema inspection is unavailable; retry the restore proposal."
  },
  "request_id": "6c1f..."
}
```

This route's failures use the same `{code, message}` object as the routes below.

### Error Codes

No machine-readable `code` field on this route's errors — branch on HTTP status only.

---

## POST /{connection_id}/{backup_id}/restore-sessions

Create a durable `RestoreSession` for a sealed backup, pinned to a specific strategy and the exact proposal fingerprint the caller reviewed.

### Frontend intent

Call after the user picks one of the three actions from `restore-proposal.actions` and it is not `blocked`/`blocked_by_plan`. Generate `idempotency_key` client-side once per restore attempt (e.g. a UUID) and reuse the same value on retry after a network failure — the backend returns the original session instead of creating a duplicate if the key, backup, strategy, and fingerprint all match.

### Authentication

Bearer token required. Minimum role: **editor**, escalating to **admin** for `rewind_then_restore`, or for `diff_and_reconcile` when the delta contains a `lossy`/`destructive` operation.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `strategy` | string | Yes | `"handpick"`, `"diff_and_reconcile"`, or `"rewind_then_restore"` | Must be one of the three actions from the proposal |
| `proposal_fingerprint` | string | Yes | 64-char lowercase hex | Must equal the live `schema_delta.fingerprint_sha256`; checked again server-side |
| `idempotency_key` | string | Yes | 8-160 chars, no control characters | Scoped per workspace. Reusing it against a different backup/strategy/fingerprint returns `409` |

```json
{
  "strategy": "diff_and_reconcile",
  "proposal_fingerprint": "9f2c1a5e0b7d4c3a8e6f1d2b5a4c7e9f0b3d6a8c1e4f7a2b5d8c0e3f6a9b1c4d",
  "idempotency_key": "restore-attempt-2026-09-12T10:00:00Z-e4b1"
}
```

### Response

Status: `201 Created`

```json
{
  "id": "uuid",
  "connection_id": "uuid",
  "source_backup_id": "uuid",
  "strategy": "diff_and_reconcile",
  "state": "proposed",
  "proposal_fingerprint": "9f2c1a5e...",
  "choices": {},
  "failure_code": null,
  "failure_detail": null,
  "created_at": "2026-09-12T10:00:00+00:00",
  "updated_at": "2026-09-12T10:00:00+00:00",
  "completed_at": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID string | The `restore_session_id` used by every other route below |
| `state` | string | Always `"proposed"` on creation — see **Restore Session States** |
| `choices` | object | Always `selected_tables` (string[] or null), `reconciliation` (`defaults`, `casts`, `renames`, each empty until supplied) and `per_row_overrides`. All empty until `POST .../start` |
| `completed_at` | string or null | Set only once the session reaches a terminal state |

### Backend behavior

1. Role check (editor minimum).
2. Connection scoping check, then backup existence check (`404` if missing).
3. Recomputes the restore proposal from scratch and compares `fingerprint_sha256` to `body.proposal_fingerprint`. Mismatch → `409 RESTORE_PROPOSAL_STALE`.
4. `rewind_then_restore` requires `record.head_migration_id` to be set (`422 REWIND_ANCHOR_REQUIRED` otherwise), escalates the role check to **admin**, and requires the resolved governance policy's `rewind_allowed` to be `true` (`403 ENTITLEMENT_EXCEEDED` otherwise).
5. `diff_and_reconcile` escalates to **admin** if any operation in the delta is `lossy` or `destructive`.
6. Every strategy — including `handpick` and `rewind_then_restore` — is then checked against `restore_reconcile_max_severity` from the resolved governance policy; a delta whose highest severity exceeds the plan's ceiling is rejected with `403 ENTITLEMENT_EXCEEDED`.
7. Idempotency lookup: an existing session with the same `idempotency_key` is returned as-is (still `201`) if `source_backup_id`, `strategy`, and `proposal_fingerprint` all match; otherwise `409 IDEMPOTENCY_KEY_REUSED`.
8. Checks the workspace's count of non-terminal restore sessions against `max_concurrent_restore_jobs`. At the cap → `429 ENTITLEMENT_EXCEEDED`.
9. Inserts the `RestoreSession` row and one `BackupRestoreEvent` (`phase: "proposed"`, `outcome: "created"`) in the same transaction, then commits.

### Frontend behavior

- Persist the returned `id` immediately — it is required for every subsequent call, and there is no endpoint to list or search restore sessions after the fact.
- On `409 RESTORE_PROPOSAL_STALE`, re-fetch `restore-proposal` and restart the flow from the top; do not retry with the same fingerprint.
- On `429`, surface the concurrent-restore-limit message and suggest waiting for an in-flight restore to finish (or upgrading).

### Status Codes

| Code | When |
| --- | --- |
| `201` | Session created (or idempotently returned) |
| `400` | User has no workspace |
| `403` | Insufficient role, `rewind_allowed` is off, or the delta severity exceeds the plan ceiling |
| `404` | Connection or backup not found |
| `409` | Stale proposal fingerprint, or idempotency key reused against different parameters |
| `422` | Pydantic validation failure, or `rewind_then_restore` without a `head_migration_id` anchor |
| `429` | Workspace is at `max_concurrent_restore_jobs` |

### Error Response Shape

```json
{
  "detail": {
    "code": "RESTORE_PROPOSAL_STALE",
    "message": "The live schema changed; request a new restore proposal."
  }
}
```

### Error Codes

See **Restore Session Error Codes** above. This route can return `RESTORE_PROPOSAL_STALE`, `REWIND_ANCHOR_REQUIRED`, `ENTITLEMENT_EXCEEDED` (403 or 429), and `IDEMPOTENCY_KEY_REUSED`.

---

## POST /restore-sessions/{restore_session_id}/preflight

Advance a session from `proposed` to `preflighted` by re-validating the proposal against the live schema and acquiring the connection's restore lock. Runs as a background job.

### Frontend intent

Call immediately after session creation, before offering any strategy-specific next step. Poll `GET /restore/{job_id}/status` (documented above) with the returned `job_id` and wait for `COMPLETED` before enabling the next button. A `409 RESTORE_LOCK_CONTENTION` here means another restore, or an active migration apply, is running on this connection — surface it as "try again shortly," not as a fatal error.

### Authentication

Bearer token required. Minimum role: **editor**; escalates to **admin** if the session's strategy is `rewind_then_restore`.

### Request

No request body.

| Param | Type | Notes |
| --- | --- | --- |
| `restore_session_id` | path UUID | Must be in state `proposed` |

### Response

Status: `202 Accepted`

```json
{
  "job_id": "uuid"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `job_id` | string (UUID) | Poll `GET /restore/{job_id}/status` for completion. Job state has a 1-hour Redis TTL. |

### Backend behavior

1. Session lookup, scoped to the caller's workspace (`404` if missing).
2. Role check (editor minimum; admin for `rewind_then_restore`).
3. Session must be in state `proposed`; any other state → `409 RESTORE_SESSION_TRANSITION_INVALID`.
4. Acquires `restore_lock:{connection_id}`, which is mutually exclusive with an active `apply_lock` on the same connection. Failure to acquire → `409 RESTORE_LOCK_CONTENTION`; lock service unreachable → `503 RESTORE_LEASE_UNAVAILABLE`.
5. Enqueues `execute_background_restore` on the `backups` Taskiq queue with no conflict strategy — this run only re-validates, it does not write.
6. This route does not itself transition `restore_session.state`; the worker does, on the job it enqueues.

### Frontend behavior

- Poll the job status every 3-5 seconds, same cadence as the legacy restore job polling above.
- There is no direct `GET` for a single restore session — track state from the response of the next mutating call you make against this `restore_session_id`.

### Status Codes

| Code | When |
| --- | --- |
| `202` | Preflight job enqueued |
| `400` | User has no workspace |
| `403` | Insufficient role |
| `404` | Session not found in workspace |
| `409` | Session not in `proposed` state, or restore lock contention |

### Error Response Shape

```json
{
  "detail": {
    "code": "RESTORE_LOCK_CONTENTION",
    "message": "A restore operation is already active for this connection."
  }
}
```

### Error Codes

`RESTORE_SESSION_TRANSITION_INVALID` (409) and `RESTORE_LOCK_CONTENTION` (409) — see **Restore Session Error Codes** above.

---

## POST /restore-sessions/{restore_session_id}/start

Kick off the executor. Transitions the session to `applying` and enqueues the worker that writes to the target database.

### Frontend intent

Call once the user has confirmed a conflict strategy — and, for `handpick`, selected tables; for any operation with `requires_input`, supplied the reconciliation values. For `rewind_then_restore`, this route only accepts sessions in `snapshot_downloaded`, so the snapshot stage-and-acknowledge steps below are mandatory for rewind (optional for the other two strategies). Poll `GET /restore/{job_id}/status` the same way as `preflight`.

### Authentication

Bearer token required. Minimum role: **editor**; escalates to **admin** if the session's strategy is `rewind_then_restore`.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `conflict_strategy` | string | No | `"skip"`, `"overwrite"`, or `"review"` | Same semantics as the legacy `/restore` endpoint's `strategy`. Needed for every strategy, including `rewind_then_restore`: leaving it out answers `422 CONFLICT_STRATEGY_REQUIRED`. |
| `per_row_overrides` | object | No | `{table: {pk_value: "skip"\|"overwrite"}}` | Only meaningful with `conflict_strategy: "review"` |
| `selected_tables` | string[] | `handpick` only | Max 100 entries | Required and non-empty for `handpick`; rejected on any other strategy |
| `reconciliation` | object | Conditional | See below | Required whenever the proposal has an operation with a non-empty `requires_input`. Ignored for `rewind_then_restore`. |

`reconciliation` is keyed by bucket, each mapping `"{table}.{column_or_target_name}"` to a value. `defaults` values are any JSON value, inserted as given, not as SQL. `casts` and `renames` values are strings. Any other bucket name is a `422`:

```json
{
  "conflict_strategy": "overwrite",
  "selected_tables": ["users", "orders"],
  "reconciliation": {
    "defaults": { "users.phone": "unknown" },
    "casts": { "orders.total": "numeric(12,2)" },
    "renames": {}
  }
}
```

`requires_input` value → bucket: `default_value` → `defaults`; `cast_expression` → `casts`. Every other value the delta can produce (`column_definition_resolution`, `constraint_resolution`) currently also resolves into the `renames` bucket — supply the value there until dedicated buckets are added.

### Response

Status: `202 Accepted`

```json
{
  "job_id": "uuid"
}
```

Same shape and polling contract as `preflight` above.

### Backend behavior

1. Session lookup, scoped to workspace (`404` if missing).
2. Role check (editor minimum; admin for `rewind_then_restore`).
3. Allowed starting state depends on strategy: `rewind_then_restore` requires `snapshot_downloaded`; `handpick`/`diff_and_reconcile` accept `preflighted` or `snapshot_downloaded`. Any other state → `409 RESTORE_SESSION_TRANSITION_INVALID`.
4. `conflict_strategy` is required for every strategy (`422 CONFLICT_STRATEGY_REQUIRED` if omitted).
5. `selected_tables` rules: rejected on non-`handpick` (`422 TABLE_FILTER_NOT_ALLOWED`); required and non-empty on `handpick` (`422 TABLE_SELECTION_REQUIRED`); on `handpick`, checked against the resolved `handpick_max_tables` (`403 ENTITLEMENT_EXCEEDED` if exceeded).
6. Re-fetches the restore proposal fresh and re-compares its fingerprint to the session's stored `proposal_fingerprint` — a live-schema drift since session creation is caught here too (`409 RESTORE_PROPOSAL_STALE`).
7. For every delta operation with non-empty `requires_input` (skipped for `rewind_then_restore`, which resolves the delta by moving the schema instead), checks the matching bucket key exists in `reconciliation` (`422 RECONCILIATION_INPUT_REQUIRED`) and, for `cast_expression`, that the value is a bare type name matching `[A-Za-z][A-Za-z0-9_ ]{0,62}(\[\])?` (`422 INVALID_CAST_TYPE` — SQL expressions like `CAST(x AS y)` are rejected, supply just `y`).
8. Persists `choices` on the session, transitions it to `applying`, enqueues `execute_background_restore` with the conflict strategy and overrides, and commits — all inside one transaction. A `ValueError` (restore lock contention) rolls the whole thing back.

### Frontend behavior

- Validate `reconciliation` completeness client-side, using the `requires_input` array from the last-fetched proposal, to avoid a round-trip `422`.
- Treat `cast_expression` as a bare type-name field, not a free-form SQL box — validate against the same pattern before sending.

### Status Codes

| Code | When |
| --- | --- |
| `202` | Restore executor enqueued |
| `400` | User has no workspace |
| `403` | Insufficient role, or `handpick` table count exceeds plan |
| `404` | Session or its source backup not found |
| `409` | Wrong session state, stale proposal fingerprint, or restore lock contention |
| `422` | Missing `conflict_strategy`, invalid table selection, missing reconciliation input, or invalid cast expression |

### Error Response Shape

```json
{
  "detail": {
    "code": "RECONCILIATION_INPUT_REQUIRED",
    "message": "default_value is required for users.phone."
  }
}
```

### Error Codes

`RESTORE_SESSION_TRANSITION_INVALID`, `CONFLICT_STRATEGY_REQUIRED`, `TABLE_FILTER_NOT_ALLOWED`, `TABLE_SELECTION_REQUIRED`, `ENTITLEMENT_EXCEEDED` (403), `RESTORE_PROPOSAL_STALE`, `RECONCILIATION_INPUT_REQUIRED`, `INVALID_CAST_TYPE`, `RESTORE_LOCK_CONTENTION` — see **Restore Session Error Codes** above.

---

## POST /restore-sessions/{restore_session_id}/snapshot

Stage a pre-restore (or pre-rewind) snapshot for the session: runs an on-demand backup of the live database and uploads it to R2 with a 24-hour TTL.

### Frontend intent

Call after `preflight` completes and before `start`, whenever the flow needs an undo point. Mandatory for `rewind_then_restore` (enforced by `start`'s state check); optional but recommended for the other two strategies. This is a synchronous, blocking call — it runs the actual backup inline. Show a loading state; duration scales with database size (server-side timeout is 14,000 seconds).

### Authentication

Bearer token required. Minimum role: **editor**.

### Request

No request body.

| Param | Type | Notes |
| --- | --- | --- |
| `restore_session_id` | path UUID | Must be in state `preflighted` |

### Response

Status: `200`

```json
{
  "id": "uuid",
  "connection_id": "uuid",
  "source_backup_id": "uuid",
  "strategy": "rewind_then_restore",
  "state": "snapshot_staged",
  "proposal_fingerprint": "9f2c1a5e...",
  "choices": {},
  "failure_code": null,
  "failure_detail": null,
  "created_at": "2026-09-12T10:00:00+00:00",
  "updated_at": "2026-09-12T10:05:00+00:00",
  "completed_at": null
}
```

Same `RestoreSessionResponse` shape as session creation, now `state: "snapshot_staged"`.

**The staged snapshot's own backup ID, checksum, and size are not in this response.** To find them: the snapshot is created with label `pre-restore-{restore_session_id.hex[:8]}` (first 8 hex characters of the session UUID, no dashes) — match that against `GET /{connection_id}`'s `backups[].label` to recover its `id` for the download flow. The checksum is intentionally not exposed anywhere in the API; the acknowledgement step below is a proof-of-download check (the client reports the hash of what it downloaded, the server compares against what it uploaded), not a fetch-then-compare of a server-supplied value.

### Backend behavior

1. Role check (editor minimum).
2. Session lookup, scoped to workspace (`404` if missing).
3. Session must be in state `preflighted` (`409` otherwise).
4. Opens a direct connection to the target database and runs a synchronous backup, tagged `meta.kind: "pre_rewind"` or `"pre_restore"` depending on the session's strategy, with `meta.created_by_session_id` set to this session's ID.
5. On any backup failure (non-`completed` status, missing checksum/size) → `503`, session state unchanged.
6. On success: records `pre_restore_snapshot_id`, `snapshot_sha256`, `snapshot_size_bytes`, sets `snapshot_expires_at` to now + 24h, and transitions the session to `snapshot_staged`.

### Frontend behavior

- Immediately present the snapshot for download using the label-matching technique above, then start a client-side 24-hour countdown from this call's response time (the exact `snapshot_expires_at` value is not returned here) and warn the user well before expiry that an un-acknowledged snapshot will hard-expire the session into `aborted_snapshot_expired`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Snapshot staged |
| `400` | User has no workspace |
| `403` | Insufficient role |
| `404` | Session not found |
| `409` | Session not in `preflighted` state |
| `503` | The snapshot backup itself failed |

### Error Response Shape

```json
{
  "error": "Only preflighted sessions can stage a snapshot.",
  "code": "RESTORE_SESSION_STATE_INVALID",
  "detail": {
    "code": "RESTORE_SESSION_STATE_INVALID",
    "message": "Only preflighted sessions can stage a snapshot."
  },
  "request_id": "6c1f..."
}
```

### Error Codes

No machine-readable `code` field on this route's errors yet — branch on HTTP status only.

---

## POST /restore-sessions/{restore_session_id}/snapshot-ack

Acknowledge that the staged pre-restore/pre-rewind snapshot has been downloaded and verified locally. Advances the session to `snapshot_downloaded` and unblocks `start`.

### Frontend intent

After staging, download the snapshot's `.calyph` bytes (see the label-matching note on `snapshot` above to find its backup id), compute the SHA-256 and byte length of the downloaded file client-side, then call this route with those values. This is the "loud UX" checkpoint the design deliberately does not let the user skip — a staged session cannot reach `applying` without it.

### Authentication

Bearer token required. **No minimum role is enforced beyond workspace membership on this route** — unlike every sibling route in this section, there is no editor/admin check here. Any authenticated member of the session's workspace who knows the `restore_session_id` can acknowledge it.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `sha256` | string | Yes | 64-char lowercase hex | SHA-256 computed over the downloaded snapshot bytes |
| `size_bytes` | integer | Yes | > 0 | Byte length of the downloaded file |
| `downloaded_at` | string (ISO 8601 datetime) | Yes | -- | Client-reported download timestamp, stored as-is |

```json
{
  "sha256": "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
  "size_bytes": 52428800,
  "downloaded_at": "2026-09-12T10:10:00Z"
}
```

### Response

Status: `200`

Same `RestoreSessionResponse` shape as `snapshot`, with `state: "snapshot_downloaded"`.

### Backend behavior

1. Session lookup, scoped to workspace (`404` if missing). No role check.
2. Session must be in state `snapshot_staged` AND `snapshot_expires_at` must still be in the future — an expired-but-not-yet-purged session is treated as already unacknowledgeable (`409`).
3. Compares `body.sha256` to the stored `snapshot_sha256` using a constant-time comparison, and `body.size_bytes` to the stored `snapshot_size_bytes` exactly. Any mismatch → `422`, session state unchanged.
4. On match: stores `snapshot_downloaded_at = body.downloaded_at` and transitions to `snapshot_downloaded`.

### Frontend behavior

- If this returns `422`, tell the user the download appears corrupted or incomplete and offer to re-download and re-acknowledge rather than retrying with the same values.
- A background worker force-expires the session (`aborted_snapshot_expired`) once `snapshot_expires_at` passes with no acknowledgement — treat a `409` here after a long idle period as "snapshot likely expired" and prompt the user to re-stage from `POST .../snapshot`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Acknowledged, session advanced |
| `400` | User has no workspace |
| `404` | Session not found |
| `409` | Session not `snapshot_staged`, or the snapshot TTL already passed |
| `422` | Pydantic validation failure, or sha256/size mismatch against the staged object |

### Error Response Shape

```json
{
  "error": "Snapshot acknowledgement does not match staged object.",
  "code": "SNAPSHOT_ACK_MISMATCH",
  "detail": {
    "code": "SNAPSHOT_ACK_MISMATCH",
    "message": "Snapshot acknowledgement does not match staged object."
  },
  "request_id": "6c1f..."
}
```

### Error Codes

No machine-readable `code` field on this route's errors — branch on HTTP status only.

---

## POST /restore-sessions/{restore_session_id}/simulate-rewind

Project what a `rewind_then_restore` compensating plan would do to the schema — without touching the customer database — using the sealed pre-rewind snapshot as the simulation's base.

### Frontend intent

Offer this as a "Preview rewind" step between snapshot acknowledgement and `start`, gated by `can_run_simulation_dry_run`. Render `schema_delta` exactly like the `restore-proposal` delta to show what the schema will look like post-rewind, `data_loss_estimate` as a risk banner, and `rewind_hops` as a step counter (e.g. "this will reverse 4 migrations"). If `projection_complete` is `false`, show a warning that the preview is partial and list `reason_codes` — do not present it as a guarantee.

### Authentication

Bearer token required. Minimum role: **admin**.

### Request

No request body.

| Param | Type | Notes |
| --- | --- | --- |
| `restore_session_id` | path UUID | Must have `strategy: "rewind_then_restore"` and an already-staged snapshot (state `snapshot_staged` or later) |

### Response

Status: `200`

```json
{
  "schema_delta": {
    "version": 1,
    "fingerprint_sha256": "9f2c1a5e0b7d4c3a8e6f1d2b5a4c7e9f0b3d6a8c1e4f7a2b5d8c0e3f6a9b1c4d",
    "summary": { "added_tables": [], "dropped_tables": [], "changed_tables": ["users"], "unchanged_tables": ["orders"], "table_fingerprints": {} },
    "operations": [
      {
        "op": "drop_column",
        "table": "users",
        "target": { "column": { "name": "phone" } },
        "severity": "lossy",
        "reversible": false,
        "preview_sql": "-- archive backup-only column \"users\".\"phone\" before restore",
        "requires_input": []
      }
    ]
  },
  "rewind_hops": 4,
  "data_loss_estimate": {
    "risk": "lossy",
    "snapshot_required_hops": 1,
    "estimated_rows_at_risk": null,
    "reason": "Row-level loss cannot be estimated from schema-only simulation."
  },
  "projection_complete": true,
  "reason_codes": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `schema_delta` | object | Same `RestoreSchemaDelta` shape as `restore-proposal`; here it diffs the *target* backup's schema against the *simulated post-rewind* schema, not the current live schema |
| `rewind_hops` | integer | Number of migrations the compensating plan reverses |
| `data_loss_estimate.reason` / `snapshot_required_hops` | string / integer | Why the estimate is schema-only, and how many reversed hops need a snapshot |
| `data_loss_estimate.risk` | enum | `"none"` or `"lossy"` — `"lossy"` whenever any reversed hop is `snapshot_required` |
| `data_loss_estimate.estimated_rows_at_risk` | null | Always `null` today. Row-level estimation is not implemented — do not render a numeric estimate from this field |
| `projection_complete` | boolean | `false` if the schema projection could not fully resolve every hop (e.g. an unrecognized SQL construct in a `down_sql`) |
| `reason_codes` | string[] | Machine-readable reasons for an incomplete projection. Render as supporting detail, not as a blocking error |

**Operation targets.** `target` is closed per operation and never a free object:

| `op` | `target` |
| --- | --- |
| `add_table` | `{live: table}` |
| `drop_table` | `{backup: table}` |
| `add_column`, `drop_column` | `{column: column}` |
| `change_type` | `{column, backup_type, live_type}` when the type differs, otherwise `{column, backup_nullable, live_nullable, backup_default, live_default}` |
| `add_constraint`, `drop_constraint` | `{attribute, backup, live}`; `attribute` is `primary_key` (string lists), `indexes`, `foreign_keys` or `check_constraints` (lists of that item) |

A `table` is the sealed schema block's table: `schema`, `kind`, `primary_key`, `columns` (`name`, `data_type`, `nullable`, `default`, `is_primary_key`, `is_array`, `element_type`, `comment`), `indexes`, `foreign_keys`, `unique_constraints`, `check_constraints`, `rls`, `policies`, `grants`, `row_count_estimate`. Every key is always present. A backup sealed before a key existed reads it as its default (`[]`, `false` or `null`).

### Backend behavior

1. Role check: **admin**.
2. Session lookup, scoped to workspace (`404` if missing).
3. Session must have `strategy == "rewind_then_restore"` and a non-null `pre_restore_snapshot_id` (`409 PRE_REWIND_SNAPSHOT_REQUIRED` otherwise).
4. Checks `can_run_simulation_dry_run` from the workspace's tier: `"none"` → `403`; `"reversible_only"` → the compensating plan must not require a snapshot on any hop, or `403`; `"any"` → no restriction.
5. Resolves the source backup, the staged snapshot backup, and the connection's current `active_series_id`; any missing piece → `409 REWIND_SIMULATION_UNAVAILABLE`.
6. Builds the compensating migration plan from the live head back to the source backup's anchor and rejects it against the resolved `rewind_max_hops` policy (`403 ENTITLEMENT_EXCEEDED` if exceeded).
7. Runs the projection: replays the compensating plan's `down_sql` as a synthetic forward migration set against the snapshot's schema, using the same schema-simulation engine used for migration conflict projection elsewhere in the Migrations domain. **No shadow database is created and no SQL runs against any Postgres instance** — this is a pure schema-projection simulation, not a live rehearsal.
8. Diffs the source backup's schema against the projected schema to produce `schema_delta`.
9. Purely read-only end to end: no session state transition, no database writes.

### Frontend behavior

- Safe to call repeatedly with no side effects — there is nothing session-specific to tweak between calls; it always simulates the same fixed compensating plan for the session.
- A `200` from this route is never authorization to skip `start` — it never changes session state.
- Treat any `500` from this route as "the rewind plan cannot be computed" (see Error Codes) and fall back to `diff_and_reconcile` or `handpick`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Simulation computed |
| `400` | User has no workspace |
| `403` | Insufficient role, plan does not include simulation, plan requires a snapshot hop under `reversible_only`, or hop count exceeds `rewind_max_hops` |
| `404` | Session not found |
| `409` | No pre-rewind snapshot staged, or the rewind anchor/snapshot/active series could not be resolved |
| `500` | The compensating plan itself is invalid (an `unsafe` hop, or a hop missing `down_sql`) — see note below |

### Error Response Shape

```json
{
  "detail": {
    "code": "ENTITLEMENT_EXCEEDED",
    "message": "This plan permits simulation only for reversible rewinds."
  }
}
```

### Error Codes

`PRE_REWIND_SNAPSHOT_REQUIRED`, `ENTITLEMENT_EXCEEDED` (403), `REWIND_SIMULATION_UNAVAILABLE` — see **Restore Session Error Codes** above. Note the one gap flagged there: an invalid compensating plan surfaces as a generic `500 INTERNAL_ERROR`, not a typed code.

---

## POST /import

Import a locally held `.calyph` backup file back into the workspace, verifying its HMAC signature before persisting it as a new `BackupRecord`.

### Frontend intent

This is the "undo" path once a session's snapshot has expired out of R2, or generally whenever the workspace runs with `pre_restore_local_only` policy: the user re-uploads the file they downloaded earlier to bring it back as a restorable backup. Limit the file picker to `.calyph`/`.calyph.gz` files under 5 MiB for this endpoint specifically — there is no multipart import path for larger files today.

### Authentication

Bearer token required. Minimum role: **editor**.

### Request

Body: `multipart/form-data`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | form field (UUID) | Yes | must exist in workspace | The connection this imported backup will be attributed to |
| `file` | file upload | Yes | ≤ 5 MiB | Raw `.calyph` bytes, exactly as downloaded from a snapshot's own download URL |

### Response

Status: `201 Created`

```json
{
  "backup_id": "uuid"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `backup_id` | string (UUID) | The new `BackupRecord.id`. Use it with `restore-proposal` / `restore-sessions` exactly like any other completed backup. |

### Backend behavior

1. Role check (editor minimum); connection scoping check.
2. Reads at most 5 MiB + 1 byte from the upload; anything larger is rejected with `413` before any parsing.
3. Parses the `.calyph` header and verifies `header.integrity_hmac` against an HMAC computed over the header with the workspace's own secret, using a constant-time comparison. Any parse failure or signature mismatch → `422`.
4. Creates a new `BackupRecord` — `status: "completed"`, `sealed_at` set immediately (immutable from creation), `meta.kind: "imported_pre_restore"` — carrying over `schema_version`, `schema_order_index`, `head_migration_id`, `series_id`, and `schema_fingerprint` from the imported header when present.
5. Uploads the raw bytes back to R2 under a freshly generated key, then commits the record.
6. The imported record's `head_migration_id`/`series_id` are trusted as-is from the signed header — the signature is what makes this safe. The anchor migration/series are not re-validated for existence against the current migration graph.

### Frontend behavior

- After a successful import, refresh the backup list for the connection — the new record appears with `status: "completed"` immediately, with no polling needed (unlike `POST /{connection_id}`).
- On `422`, the code is `BACKUP_IMPORT_INVALID` and the message is the raw parse/validation error, so display it directly.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Backup imported |
| `400` | User has no workspace |
| `403` | Insufficient role |
| `404` | `connection_id` not found in workspace |
| `413` | File exceeds 5 MiB |
| `422` | Malformed `.calyph` file, or HMAC signature invalid/missing |

### Error Response Shape

```json
{
  "error": "Backup integrity signature is invalid.",
  "code": "BACKUP_IMPORT_INVALID",
  "detail": {
    "code": "BACKUP_IMPORT_INVALID",
    "message": "Backup integrity signature is invalid."
  },
  "request_id": "6c1f..."
}
```

### Error Codes

No machine-readable `code` field on this route's errors — branch on HTTP status only.

---

## POST /restore-sessions/{restore_session_id}/abort

Abort a `RestoreSession` at any point before `committed`.

### Frontend intent

Wire this to a persistent "Cancel restore" action visible throughout the flow, from right after creation through `needs_decision`. If the session is `applying`, this rolls back the in-progress user-database transaction; if it is `needs_decision` (a partial `handpick` failure), this abandons the partial state rather than resolving it. There is no "resume" — aborting is terminal, and a new session must be created to try again.

### Authentication

Bearer token required. Minimum role: **editor**.

### Request

No request body.

| Param | Type | Notes |
| --- | --- | --- |
| `restore_session_id` | path UUID | Must not already be in a terminal state |

### Response

Status: `200`

Same `RestoreSessionResponse` shape as session creation, with `state: "aborted"` and `completed_at` populated.

### Backend behavior

1. Role check (editor minimum).
2. Attempts the FSM transition to `aborted` directly. The transition table allows `aborted` from every non-terminal state (`proposed`, `preflighted`, `snapshot_staged`, `snapshot_downloaded`, `applying`, `needs_decision`) but not from `committed`, `aborted`, `aborted_snapshot_expired`, or `recovery_required` — any of those raise, and the route returns `409 RESTORE_SESSION_TRANSITION_INVALID`.
3. **A missing/unknown `restore_session_id` also raises the same error and returns `409`, not `404`** — this route does not look the session up separately before attempting the transition, unlike every other route in this section.
4. Writes a `BackupRestoreEvent` (`outcome: "transitioned"`) and sets `completed_at`, in the same transaction as the state change.
5. This route does not itself perform the user-database rollback for an `applying` session — that is the executor worker's own responsibility when it observes the abort. This endpoint only flips the durable session record.

### Frontend behavior

- Treat a successful abort as final — remove the session from any active-restore UI state and do not offer retry on the same `restore_session_id`.
- Do not rely on `404` to detect a missing session on this route specifically — a bad or already-consumed `restore_session_id` comes back as `409 RESTORE_SESSION_TRANSITION_INVALID` here, unlike `preflight`/`start`/`snapshot`/`simulate-rewind`.
- If abort is called on an `applying` session, the worker's in-flight rollback may still be running for a few seconds after this call returns `200` — the session record is already `aborted`, but the target database is not necessarily immediately quiescent.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Session aborted |
| `400` | User has no workspace |
| `403` | Insufficient role |
| `409` | Session already in a terminal state, or `restore_session_id` does not exist |

### Error Response Shape

```json
{
  "detail": {
    "code": "RESTORE_SESSION_TRANSITION_INVALID",
    "message": "Restore session not found."
  }
}
```

### Error Codes

`RESTORE_SESSION_TRANSITION_INVALID` (409) — see **Restore Session Error Codes** above.

---


## GET /restore-sessions/{restore_session_id}

Read one `RestoreSession`. Use it to resume the restore flow after a page reload or a second tab.

### Authentication

Bearer token required. Minimum role: **editor**.

### Request

No request body.

| Param | Type | Notes |
| --- | --- | --- |
| `restore_session_id` | path UUID | Must belong to the caller's workspace |

### Backend behavior

1. Role check (editor minimum), then a lookup filtered by both the session id and the caller's workspace id.
2. A session from another workspace is indistinguishable from a missing one: both return `404`.
3. Read-only. It never advances the state machine and writes nothing.

### Frontend intent

Call it when the restore screen mounts with a stored `restore_session_id`, or after a reload, to learn the current `state` and decide which step to render. Poll it, or listen for the `backup_progress` socket event, while the state is `applying`.

### Response

Status: `200`. Same `RestoreSessionResponse` shape as session creation, including `connection_id`.

```json
{
  "id": "uuid",
  "connection_id": "uuid",
  "source_backup_id": "uuid",
  "strategy": "handpick",
  "state": "applying",
  "proposal_fingerprint": "9f2c1a5e...",
  "choices": {},
  "failure_code": null,
  "failure_detail": null,
  "created_at": "2026-11-19T10:00:00+00:00",
  "updated_at": "2026-11-19T10:02:00+00:00",
  "completed_at": null
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | Session returned |
| `400` | User has no workspace |
| `403` | Insufficient role |
| `404` | No session with this id in the caller's workspace (another workspace's id is indistinguishable from a missing one) |

---

## GET /{connection_id}/restore-sessions

List a connection's `RestoreSession` records, newest first.

### Frontend intent

Call when the backups screen opens to offer "Resume restore" for any session that has not finished. With the default `open=true`, `committed`, `aborted` and `aborted_snapshot_expired` sessions are hidden; `recovery_required` stays visible because it still needs a human.

### Authentication

Bearer token required. Minimum role: **editor**.

### Request

| Param | Type | Default | Notes |
| --- | --- | --- | --- |
| `connection_id` | path UUID | | Must belong to the caller's workspace |
| `open` | query boolean | `true` | `false` returns every session including finished ones |
| `limit` | query integer | `20` | 1 to 100 |

### Response

Status: `200`

```json
{
  "sessions": [
    {
      "id": "uuid",
      "connection_id": "uuid",
      "source_backup_id": "uuid",
      "strategy": "handpick",
      "state": "preflighted",
      "proposal_fingerprint": "9f2c1a5e...",
      "choices": {},
      "failure_code": null,
      "failure_detail": null,
      "created_at": "2026-11-19T10:00:00+00:00",
      "updated_at": "2026-11-19T10:01:00+00:00",
      "completed_at": null
    }
  ]
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | List returned (empty list when nothing matches) |
| `400` | User has no workspace |
| `403` | Insufficient role |
| `404` | Connection not found in this workspace |
| `422` | `limit` out of range |

---

## POST /{connection_id}/{backup_id}/restore

Start a restore operation. Runs as a background job. The restore protocol has two phases.

**Phase 1** (no strategy): Dry-run conflict scan. Returns a conflict report and a `restore_session_id`. Nothing is written to the target database.

**Phase 2** (with strategy + session ID): Executes the restore with the chosen conflict resolution strategy.

### Frontend intent

**Phase 1 flow**: Call with an empty body (or `strategy: null`). The response returns a `job_id` with status `PENDING`. Poll `GET /restore/{job_id}/status` until the job completes. The completed result contains the conflict report. If `has_conflicts` is true, present strategy options: "Skip conflicting rows", "Overwrite conflicting rows", or "Review per row". If no conflicts, proceed directly with strategy `"overwrite"`.

**Phase 2 flow**: Call with `strategy`, `restore_session_id`, and optionally `per_row_overrides`. The response is a job ID for polling. Poll `GET /restore/{job_id}/status` until status is `COMPLETED` or `FAILED`.

### Authentication

Bearer token required. Minimum role: **admin**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `strategy` | string or null | No | `"skip"`, `"overwrite"`, `"review"`, or null | Null triggers Phase 1 |
| `restore_session_id` | string or null | Phase 2 | Must match a valid session from Phase 1 | Expires after 30 minutes |
| `per_row_overrides` | object or null | Only with `"review"` | `{table: {pk_value: "skip"|"overwrite"}}` | Per-row conflict resolution |

Phase 1 request:

```json
{}
```

Phase 2 request:

```json
{
  "strategy": "overwrite",
  "restore_session_id": "uuid-from-phase-1"
}
```

Review strategy request:

```json
{
  "strategy": "review",
  "restore_session_id": "uuid-from-phase-1",
  "per_row_overrides": {
    "users": {
      "550e8400-e29b-41d4-a716-446655440000": "overwrite",
      "6ba7b810-9dad-11d1-80b4-00c04fd430c8": "skip"
    }
  }
}
```

### Response — Initial (both phases)

Status: `202 Accepted`

Both Phase 1 and Phase 2 return the same initial response. The restore runs as a background job; the actual result is obtained by polling `GET /restore/{job_id}/status`.

```json
{
  "job_id": "uuid",
  "status": "PENDING",
  "result": null,
  "error": null
}
```

### Polling result — Phase 1

Poll `GET /restore/{job_id}/status`. When Phase 1 completes:

```json
{
  "job_id": "uuid",
  "status": "COMPLETED",
  "result": {
    "kind": "preflight",
    "phase": 1,
    "restore_session_id": "uuid",
    "has_conflicts": true,
    "conflict_report": {
      "users": {
        "new_rows": 500,
        "conflicting_count": 12,
        "conflicting_pks": ["uuid-1", "uuid-2"]
      },
      "orders": {
        "new_rows": 3000,
        "conflicting_count": 0,
        "conflicting_pks": []
      }
    },
    "message": "Conflicts detected. Choose a strategy and re-submit."
  },
  "error": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `restore_session_id` | string | Required for Phase 2. Expires in 30 minutes |
| `has_conflicts` | boolean | If false, user can proceed immediately |
| `conflict_report` | object | Per table: `new_rows`, `conflicting_count`, `conflicting_pks` (capped at 100) and `note`, set only when the scan could not run for the table (no primary key) |

### Polling result — Phase 2

Poll `GET /restore/{job_id}/status`. When Phase 2 completes:

```json
{
  "job_id": "uuid",
  "status": "COMPLETED",
  "result": {
    "kind": "restored",
    "phase": 2,
    "strategy": "overwrite",
    "restored_tables": ["users", "orders", "products"],
    "skipped_rows": {"users": 3},
    "schema_version": "abc123",
    "schema_order_index": 5,
    "restore_migration_id": "uuid",
    "audit_warning": false
  },
  "error": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `restored_tables` | string[] | Tables that received data |
| `skipped_rows` | object | Per-table count of rows skipped by strategy |
| `restore_migration_id` | string or null | Informational migration record ID. Null if creation failed |
| `audit_warning` | boolean | True if restore succeeded but migration record creation failed. Dead letter written |
| `rewind_hops`, `rewind_series_id` | integer or null, string or null | Set only by a `rewind_then_restore` session |

A `format: "sql"` backup completes with a third result, and `result.kind` tells the three apart:

```json
{
  "kind": "sql_restored",
  "format": "sql",
  "success": true,
  "error_count": 0,
  "errors": [],
  "message": "SQL restore completed."
}
```

`errors` holds at most 50 lines psql reported.

### Backend behavior

1. Role check (admin minimum).
2. Verify connection and backup ownership via workspace scoping.
3. Check for active backup/restore on this connection (DB status check for `pending`/`running` records). Reject with 409.
4. Check Redis restore lock for this connection (`active_restore_lock:{workspace}:{connection}`). Reject with 409 if locked.
5. Set Redis restore lock with 4-hour TTL.
6. Create job state in Redis with 1-hour TTL.
7. Dispatch `execute_background_restore` Taskiq task to `backups` queue. Return immediately with `PENDING` job state.
8. Worker streams backup parts from R2 (decompresses on the fly, never loads full part into memory).
9. Phase 1: streams each block, runs PK conflict detection per table, stores conflict report in encrypted Redis session (30m TTL).
10. Phase 2: streams each block within a single Postgres transaction, applies rows per the chosen strategy.
11. On completion, creates an informational migration record (retried 3x with backoff; dead letter on exhaustion).
12. Worker clears Redis restore lock in `finally` block.

### Status Codes

| Code | When |
| --- | --- |
| `202` | Restore job queued |
| `403` | Insufficient role (requires admin) |
| `404` | Backup or connection not found |
| `409` | Another backup or restore is in progress, restore lock contention, or (for `format: "calyph"` only) live schema differs from sealed backup — `detail.code: "SCHEMA_RECONCILIATION_REQUIRED"` with `detail.proposal` (`domains/backups/engine.py:restore_backup_endpoint:3737-3745`) |
| `422` | Pydantic validation failure on request body, or sealed `.calyph` schema block unparsable |
| `503` | Live schema introspection unavailable/timed out |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /restore/{job_id}/status

Poll a restore job's progress.

### Frontend intent

Poll every 3-5 seconds after initiating a restore. Stop polling when `status` is `COMPLETED` or `FAILED`. Display `result` on success, `error` on failure.

### Authentication

Bearer token required.

### Request

No query parameters or request body. Path parameter `job_id` (UUID string).

### Response

Status: `200`

```json
{
  "job_id": "uuid",
  "status": "PROCESSING",
  "result": null,
  "error": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `status` | enum | `PENDING`, `PROCESSING`, `COMPLETED`, `FAILED` |
| `result` | object or null | Discriminated on `kind`: `preflight` (Phase 1 conflict report), `restored` (Phase 2 summary) or `sql_restored`. Null until `COMPLETED` |
| `error` | string or null | Error message on failure |

### Backend behavior

- Job state stored in Redis with 1-hour TTL, keyed as `restore_job:{job_id}`.
- Workspace-scoped: the `workspace_id` in the stored state must match the requesting user's workspace. Mismatches return 404 (not 403) to avoid leaking job existence.
- After TTL expiry, returns 404.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Job found |
| `404` | Job not found or expired |

---

## GET /{connection_id}/{backup_id}/download

Return a presigned download URL for a backup part, or (for BYO-S3 configurations with `verify_ssl=False`) stream the bytes back through the backend as a proxied response.

### Frontend intent

Trigger a browser download. **Two response shapes** — the frontend must inspect the response's `Content-Type`, not assume JSON. When `Content-Type: application/json`, the response body carries a presigned URL to redirect the browser to. When `Content-Type: application/gzip`, the response body **is** the compressed backup bytes (streamed) and should be piped to a file download. For multi-part backups, call once per part. If 402, show egress quota exceeded message with upgrade prompt.

### Request

| Param | Type | Default | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | path UUID | -- | | Connection ID |
| `backup_id` | path UUID | -- | | Backup ID |
| `part` | query int | `1` | >= 1 | Part number for multi-part backups |

### Response

Two shapes, decided by the pinned storage target's `verify_ssl` (via `capabilities.presigned_downloads_supported`).

**Presigned mode** — Calyphant-managed backups and every BYO-S3 target with `verify_ssl=True`. Status `200`, `Content-Type: application/json`:

```json
{
  "url": "https://acme-backups.s3.us-east-1.amazonaws.com/backups/...?X-Amz-Signature=...",
  "expires_in": 3600,
  "part": 1,
  "total_parts": 3
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `url` | string | Presigned URL valid for `expires_in` seconds. Points at whichever bucket this backup was pinned to at creation — Calyphant's managed R2 or the workspace's own BYO-S3 endpoint. |
| `expires_in` | int | Seconds until URL expires (3600) |
| `total_parts` | int | Total parts in backup. If 1, no multi-part UI needed |

**Proxied-stream mode** — BYO-S3 targets with `verify_ssl=False` (self-hosted MinIO or self_hosted with a self-signed cert). Status `200`, `Content-Type: application/gzip`, `Content-Disposition: attachment; filename="{backup_id}_{part}.gz"`. The body is the compressed backup bytes streamed straight from the workspace's bucket through the Calyphant backend. This exists because a browser cannot follow a presigned URL to an endpoint with an invalid TLS cert; routing through the backend is the only way to make that download work at all.

### Backend behavior

- Resolves the backup's pinned `storage_id` — never the workspace's current storage policy — so a relocation or disable of BYO-S3 can't reinterpret where an older backup's bytes come from.
- Chooses the response shape from the pinned row's `capabilities.presigned_downloads_supported` (set at probe time in §8 based on `verify_ssl`).
- **Egress accounting**: for a plain external download the presigned URL is issued directly against the workspace's own bucket, so no Calyphant bandwidth is consumed and the monthly egress counter is not touched. For a Calyphant-managed download OR a proxied-stream external download, the counter is incremented and enforced against the tier's `max_monthly_egress_bytes` (rejects with `402` before issuing the URL / opening the stream). Egress tracked monthly per workspace in Redis with 31-day TTL.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Presigned URL issued, or proxied stream opened |
| `400` | No stored file, or requested part exceeds part count |
| `402` | Monthly egress quota exceeded (managed or proxied-external only — plain external downloads never consume egress) |
| `404` | Backup not found |

---

## POST /{connection_id}/diff

Compare the embedded schemas of two `.calyph` backups and return a structural diff.

### Frontend intent

Call when user selects two backups to compare. Display the diff as a change list with destructive changes highlighted. If `has_destructive_changes` is true, show a warning banner.

### Request

Body: `application/json`

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `backup_a_id` | UUID | Yes | First backup (older) |
| `backup_b_id` | UUID | Yes | Second backup (newer) |

```json
{
  "backup_a_id": "uuid-a",
  "backup_b_id": "uuid-b"
}
```

### Response

Status: `200`

```json
{
  "diff_source": "schema_only",
  "from_version": "abc123",
  "to_version": "def456",
  "from_index": 3,
  "to_index": 7,
  "migration_count": 4,
  "changes": [
    {
      "kind": "column_added",
      "object_type": "column",
      "object_name": "phone",
      "table_name": "users",
      "detail": "varchar(20)",
      "is_destructive": false,
      "sql": null,
      "migration_version": "abc123",
      "migration_order_index": 4,
      "migration_label": "add phone to users"
    }
  ],
  "up_sql": "ALTER TABLE users ADD COLUMN phone varchar(20);",
  "down_sql": "ALTER TABLE users DROP COLUMN phone;",
  "has_destructive_changes": false,
  "summary": "4 changes: 2 add column, 1 drop column, 1 alter column. Contains destructive changes.",
  "backup_a": {
    "id": "uuid-a",
    "label": "pre-deploy",
    "schema_version": "abc123",
    "schema_order_index": 3,
    "part_count": 1,
    "created_at": "2026-06-20T10:00:00+00:00"
  },
  "backup_b": {
    "id": "uuid-b",
    "label": "post-deploy",
    "schema_version": "def456",
    "schema_order_index": 7,
    "part_count": 1,
    "created_at": "2026-06-27T10:00:00+00:00"
  }
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | Diff computed |
| `400` | Backup not found, not completed, or not `.calyph` format |
| `422` | Pydantic validation failure on request body |

---

## DELETE /{connection_id}/{backup_id}

Permanently delete a backup and every one of its storage part objects. Object and record are deleted **together** — a partial failure preserves the record so the operation can be retried cleanly.

### Frontend intent

Call when user confirms backup deletion. On success (204), remove the row from the backup list. This is irreversible. On `502`, the storage side failed to delete one or more part objects and the record is still there — surface the message ("Failed to delete N of M storage objects — retry once storage is reachable") and offer a retry that hits the same route.

### Authentication

Bearer token required. Minimum role: **admin**.

### Request

No query parameters or request body. Path parameters: `connection_id` (UUID) and `backup_id` (UUID).

### Response

Status: `204 No Content` on success. No response body. On `502`, the response carries a `detail` string naming how many parts failed.

```txt
(empty body)
```

### Backend behavior

1. Role check (admin minimum).
2. Resolve the backup's **pinned** `storage_id` — never the workspace's current storage policy. This is what makes deleting an external backup safe at all: S3 and R2 both return `204` for a delete of a key that does not exist, so a delete issued against the wrong bucket would look identical to one that worked.
3. Delete every part object at the pinned target. Collect failures rather than short-circuiting.
4. If any part failed to delete, **do not delete the record** — refuse with `502` and let the client retry.
5. Managed backups only: decrement the Redis storage counter (clamped to zero). External backups never touched that counter and are not decremented.
6. Delete the `BackupRecord` from the database.

### Status Codes

| Code | When |
| --- | --- |
| `204` | Deleted (object + record) |
| `403` | Insufficient role (requires admin) |
| `404` | Backup not found |
| `502` | One or more storage-object deletes failed; the record is preserved for retry |

---

## POST /{connection_id}/schedule

Create or update an automated backup schedule for a connection. One schedule per connection.

### Frontend intent

Show the schedule builder only for Team+ users. Use dropdown presets ("Daily at 2 AM", "Weekly on Sunday") instead of raw cron input. If the user is on Explorer, do not render the schedule UI. If they bypass the UI and get 403, show upgrade prompt.

### Authentication

Bearer token required. Minimum role: **admin**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `cron` | string | Yes | Valid cron expression | e.g. `"0 2 * * *"` for daily at 02:00 UTC |
| `label_template` | string | No | max 255 chars | Default: `"scheduled-{date}"`. `{date}` is replaced at run time |
| `format` | string | No | `"calyph"` or `"sql"` | Default: `"calyph"` |
| `schema_only` | boolean | No | | Default: `false` |

```json
{
  "cron": "0 2 * * *",
  "label_template": "nightly-{date}",
  "format": "calyph",
  "schema_only": false
}
```

### Response

Status: `201 Created`

```json
{
  "id": "uuid",
  "connection_id": "uuid",
  "cron": "0 2 * * *",
  "next_run": "2026-06-28T02:00:00+00:00",
  "enabled": true
}
```

### Backend behavior

1. Role check (admin minimum).
2. Verify tier allows scheduling (`can_schedule_backups`). Reject with 403 if not.
3. Validate cron expression. Compute interval between first two runs.
4. Reject if interval is below tier's `min_backup_interval_seconds`.
5. Upsert: if a schedule exists for this connection, update it. Otherwise create.
6. Set `next_run` to the first future run time.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Schedule created or updated |
| `400` | Invalid cron expression or interval below tier minimum |
| `403` | Plan does not support scheduling, or insufficient role |
| `404` | Connection not found. |

---

## GET /{connection_id}/schedule

Read the backup schedule for a connection.

### Frontend intent

Call on schedule settings page load. If 404, show "No schedule configured" with a create button.

### Authentication

Bearer token required.

### Request

No query parameters or request body. Path parameter `connection_id` (UUID).

### Response

Status: `200`

```json
{
  "id": "uuid",
  "cron": "0 2 * * *",
  "label_template": "nightly-{date}",
  "format": "calyph",
  "schema_only": false,
  "enabled": true,
  "next_run": "2026-06-28T02:00:00+00:00",
  "last_run": "2026-06-27T02:00:00+00:00",
  "last_backup_id": "uuid"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `next_run` | string or null | ISO 8601. Null if disabled |
| `last_run` | string or null | Last execution time, regardless of success |
| `last_backup_id` | string or null | ID of last successfully completed scheduled backup |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Schedule found |
| `404` | No schedule for this connection |

---

## DELETE /{connection_id}/schedule

Delete the backup schedule for a connection.

### Frontend intent

Call when user disables or removes the schedule. On 204, update the UI to show no active schedule.

### Authentication

Bearer token required. Minimum role: **admin**.

### Request

No query parameters or request body. Path parameter `connection_id` (UUID).

### Response

Status: `204 No Content`

```txt
(empty body)
```

### Status Codes

| Code | When |
| --- | --- |
| `204` | Deleted |
| `403` | Insufficient role (requires admin) |
| `404` | No schedule for this connection |

---

## Workspace Storage Configuration (BYO-S3)

These routes control whether new backups land in Calyphant's managed R2 bucket or in a workspace-owned S3-compatible bucket the workspace configures itself. All routes are admin-gated. All mutations reset only the **current** storage policy — a workspace can safely relocate, rotate credentials, or disable BYO-S3 without breaking the resolution of older backups, because each backup permanently remembers the exact storage location it was written to via its pinned `storage_id`.

### Storage config data model

The backend stores this as two rows with different lifetimes. The frontend never writes to them directly, but understanding the split explains why credential rotation is a distinct route from location change:

- **`workspace_backup_storage`** — one immutable location row per storage configuration a workspace has ever used. Its provider, region, endpoint, bucket, `force_path_style`, and `verify_ssl` fields are frozen at insert. The credential fields (`access_key_id`, encrypted secret) are the only ones that mutate in place, and only via `PATCH /storage/credentials`. Relocating storage always inserts a new row and stamps the old one `retired_at`.
- **`workspace_backup_policy`** — one mutable row per workspace, holding `current_storage_id` (nullable — null means Calyphant-managed) and the optional self-imposed `storage_limit_bytes`.

`BackupRecord.storage_id` is a `RESTRICT` foreign key onto `workspace_backup_storage.id`, pinned at backup creation. This is the load-bearing invariant of the whole design: an older backup permanently resolves through its own pinned row, no matter what the workspace's current policy is now.

### Storage config error codes

The storage routes return domain error strings on 422 (endpoint refused the probe, region required for provider, etc.). No `code` field on this sub-resource — branch on HTTP status, then read `detail` as a string.

---

## GET /storage

Read the workspace's current BYO-S3 storage configuration and policy.

### Frontend intent

Show the workspace's current storage settings on the backups admin screen. `enabled: false` means new backups are going to Calyphant's managed pool; the setup form should be shown. `enabled: true` means BYO-S3 is active; show a "connected to `{provider}:{bucket}`" panel with rotate-credentials and disable actions.

### Authentication

Bearer token required. Minimum role: **admin**.

### Request

No query parameters or request body.

### Response

Status: `200`

```json
{
  "enabled": true,
  "current_storage": {
    "id": "uuid",
    "provider": "aws",
    "region": "us-east-1",
    "endpoint": "https://s3.us-east-1.amazonaws.com",
    "bucket": "acme-calyphant-backups",
    "force_path_style": false,
    "verify_ssl": true,
    "access_key_configured": true,
    "capabilities": {
      "checksum_mode": "when_supported",
      "multipart_supported": true,
      "non_uniform_middle_parts_supported": true,
      "multipart_min_part_bytes": 5242880,
      "max_parts": 10000,
      "max_object_size_bytes": 5497558138880,
      "presigned_downloads_supported": true,
      "download_must_proxy_through_backend": false
    },
    "validated_at": "2026-09-13T00:00:00+00:00",
    "created_at": "2026-09-13T00:00:00+00:00",
    "retired_at": null
  },
  "storage_limit_bytes": 500000000000
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `enabled` | bool | `true` iff a current storage row is pointed at. Derived from `current_storage IS NOT NULL`. |
| `current_storage` | object \| null | Null when the workspace is on Calyphant-managed storage. |
| `current_storage.access_key_configured` | boolean | `true` iff a storage row exists. Neither `access_key_id` nor `secret_access_key` is ever returned on any route — including the initial `PUT /storage` — the backend returns only this flag (`domains/backups/storage_config.py:_storage_config_response`). |
| `current_storage.capabilities` | object | The result of the on-save probe. `presigned_downloads_supported=false` (or `download_must_proxy_through_backend=true`) tells the frontend that `GET /{cid}/{bid}/download` will stream through the backend for this target — see the download route's two response shapes. |
| `storage_limit_bytes` | int \| null | Workspace self-imposed cap on external usage. Null means unlimited. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Read successfully |
| `400` | User has no workspace |
| `403` | Insufficient role (requires admin) |

---

## PUT /storage

Set or relocate the workspace's BYO-S3 storage. **Every non-idempotent invocation writes a new immutable location row and retires the old one.** If the body matches every location-identity field of the current row (provider, region, endpoint, bucket, force_path_style, verify_ssl), the backend short-circuits into a credential rotation on the existing row instead of inserting a duplicate.

### Frontend intent

Show a form with the provider dropdown and the fields relevant to each provider (region for AWS/B2/Wasabi, account_id for R2, endpoint for MinIO/self_hosted). Warn the user before submit that this is a location change: new backups land at the new address, existing ones keep resolving through their pinned locations. On `422`, the `detail` field carries the probe's failure reason — surface it verbatim.

### Authentication

Bearer token required. Minimum role: **admin**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `provider` | enum string | Yes | one of `aws`, `r2`, `b2`, `minio`, `wasabi`, `self_hosted` | |
| `region` | string \| null | Conditional | max 60 chars | Required for `aws`, `b2`, `wasabi`. Ignored for `r2` (endpoint carries region routing via account_id). Optional for `minio`, `self_hosted` — defaults to `"auto"`. |
| `account_id` | string \| null | Conditional | max 64 chars | Required for `r2` only. |
| `endpoint` | string \| null | Conditional | max 500 chars, `http[s]://…` | Required for `minio`, `self_hosted`. Ignored otherwise — the backend derives the endpoint from provider + region/account_id. |
| `bucket` | string | Yes | 1–255 chars | |
| `access_key_id` | string | Yes | 1–255 chars | |
| `secret_access_key` | string | Yes | 1–2000 chars | Encrypted at rest via the platform's `MultiFernet` (same mechanism as `Connection.encrypted_url`). **Never returned in any response.** |
| `force_path_style` | bool \| null | No | | Defaults to `true` for `minio`/`self_hosted`, `false` otherwise. |
| `verify_ssl` | bool | No | | Defaults to `true`. Only settable to `false` for `minio`/`self_hosted`. Setting `verify_ssl=false` routes downloads through the backend as a proxied stream (see download route). |

```json
{
  "provider": "aws",
  "region": "us-east-1",
  "bucket": "acme-calyphant-backups",
  "access_key_id": "AKIAEXAMPLE",
  "secret_access_key": "…",
  "verify_ssl": true
}
```

### Response

Status: `200`. Bare `current_storage` object (not enveloped) — same shape as `current_storage` on `GET /storage` (`domains/backups/storage_config.py:set_storage_config:410/464` returns `_storage_config_response` directly; `PUT` does not return the `{enabled, current_storage, storage_limit_bytes}` envelope).

### Backend behavior

1. Role check (admin minimum). User must have a workspace.
2. Field-level validation: region required for `aws`/`b2`/`wasabi`, `account_id` required for `r2`, `endpoint` required for `minio`/`self_hosted`, `verify_ssl=false` refused for anything but `minio`/`self_hosted`.
3. Derive the effective endpoint (from the templates for aws/r2/b2/wasabi; passed through for minio/self_hosted).
4. For `minio`/`self_hosted`, apply the shared SSRF guard (see `shared/network_guard.py`): reject loopback, link-local, RFC1918 destinations. This is the fast-fail application layer; the actual TOCTOU-safe control is a network-layer egress deny-list on worker/API hosts.
5. **Run the §8 capability probe against the endpoint**: put/get/delete a small object round-trip, exercise multipart (three parts, testing non-uniform middle part uniformity), record checksum-header tolerance. Any probe failure refuses the save with `422` and a descriptive message. A config that has never validated is never made current.
6. Same-config short-circuit: if the location fields match the current row exactly, update credentials + `validated_at` + `capabilities` in place and return.
7. Otherwise, insert a new `WorkspaceBackupStorage` row with `validated_at = now`, update the policy's `current_storage_id`, and stamp `retired_at = now` on the previous row.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Config saved (new row or in-place credential rotation) |
| `400` | User has no workspace |
| `403` | Insufficient role (requires admin) |
| `422` | Field validation failure, SSRF-blocked host, or probe refused the endpoint — `detail` names the reason |

---

## PATCH /storage/credentials

Rotate the current storage row's access key + secret in place. Does not change location. Old backups keep working with the new key because the new key targets the same bucket.

### Frontend intent

Show as a "Rotate credentials" affordance on the current-config panel. Explain that this changes only the key, not where backups go. Fails with `404` if BYO-S3 is not configured.

### Authentication

Bearer token required. Minimum role: **admin**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `access_key_id` | string | Yes | 1–255 chars | |
| `secret_access_key` | string | Yes | 1–2000 chars | Encrypted at rest. Never returned. |

### Response

Status: `200`. Bare `current_storage` object (not enveloped) — same shape as `current_storage` on `GET /storage` (`domains/backups/storage_config.py:rotate_storage_credentials:484` returns `_storage_config_response` directly), with `validated_at` refreshed and `access_key_configured: true` (no `access_key_id`/`secret_access_key` ever returned).

```json
{
  "provider": "aws",
  "region": "us-east-1",
  "bucket": "my-backup-bucket",
  "endpoint": null,
  "force_path_style": false,
  "verify_ssl": true,
  "access_key_configured": true,
  "capabilities": {
    "checksum_mode": "when_supported",
    "multipart_supported": true,
    "non_uniform_middle_parts_supported": true,
    "multipart_min_part_bytes": 5242880,
    "max_parts": 10000,
    "max_object_size_bytes": 5497558138880,
    "presigned_downloads_supported": true,
    "download_must_proxy_through_backend": false
  },
  "validated_at": "2026-06-27T12:00:00Z"
}
```

### Backend behavior

Re-runs the capability probe with the new credentials against the current row's location. On success, updates `access_key_id`, `secret_access_key_encrypted`, `capabilities`, and `validated_at` in place. On probe failure, the row is unchanged — `422` with the failure reason.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Credentials rotated |
| `400` | User has no workspace |
| `403` | Insufficient role (requires admin) |
| `404` | No BYO-S3 storage is configured for this workspace |
| `422` | Probe rejected the new credentials |

---

## DELETE /storage

Disable BYO-S3. New backups revert to Calyphant-managed storage. Existing external backups keep resolving through their pinned locations — they are **not** touched, and no scheduled job will ever touch them (retention cleanup filters to `storage_id IS NULL`).

### Frontend intent

Show as a "Disable BYO-S3" confirmation on the current-config panel. State plainly that existing external backups keep working, and that only new backups will land in Calyphant's managed pool.

### Authentication

Bearer token required. Minimum role: **admin**.

### Request

No query parameters or request body.

### Response

Status: `200`

```json
{ "enabled": false }
```

Idempotent — calling this when BYO-S3 is already disabled returns `{"enabled": false}` without error.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Disabled (or was already disabled) |
| `400` | User has no workspace |
| `403` | Insufficient role (requires admin) |

---

## PATCH /storage/limit

Set or clear the workspace's self-imposed external storage cap. `null` means unlimited. This is workspace policy, not a property of any bucket, and can be changed at any time — including to a value below the current external usage, which is allowed and explained in the response rather than blocked.

### Frontend intent

Show as a "Storage limit" input on the storage summary panel. On save, surface `message` (populated when the new limit is below current usage) so the user learns immediately that new backups will be blocked until they either free space or raise the limit. Being over the limit is a legal, non-destructive state and must be surfaced by the summary — never left as silent backend state that a user first learns about when a backup 409s three days later.

### Authentication

Bearer token required. Minimum role: **admin**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `storage_limit_bytes` | int \| null | No | >= 0 | Null, or omitting the field, clears the cap. |

### Response

Status: `200`

```json
{
  "storage_limit_bytes": 10000000000,
  "over_limit": true,
  "message": "This limit is below your current usage of 500000000000 bytes. New backups are blocked until you free 490000000000 bytes."
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `storage_limit_bytes` | int or null | Echoes the stored policy; `null` clears the cap (`domains/backups/storage_config.py:set_storage_limit:522`) |
| `over_limit` | bool | True iff `external.total_bytes > storage_limit_bytes` at commit time. |
| `message` | string \| absent | Present only when `over_limit` is true. |
| `warning` | string \| absent | Present when `current_storage_id IS NULL` — `No BYO-S3 storage is configured...` (`domains/backups/storage_config.py:524`) |

### Backend behavior

- Writes/clears the limit on the workspace policy row, then re-reads current external usage from `compute_storage_usage` and computes `over_limit`. Never auto-deletes; never blocks lowering the limit below current usage.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Limit set |
| `400` | User has no workspace |
| `403` | Insufficient role (requires admin) |
| `422` | Pydantic validation failure (negative value, wrong type) |

---

## GET /storage/summary

Return the workspace's storage usage split by pool, with the `over_limit` state exposed as a named field so the UI can render it without deriving it from two numbers.

### Frontend intent

Two stat panels side by side: "Calyphant-managed (counts toward your plan)" and "Your own storage (your cost)". Show the `over_limit` state prominently when true — this is where the user's first visibility into "your new backups are being refused because you set a low cap" comes from.

### Authentication

Bearer token required. Minimum role: **admin**.

### Request

No query parameters or request body.

### Response

Status: `200`

```json
{
  "calyphant": {
    "backup_count": 12,
    "total_bytes": 3221225472,
    "oldest": "2026-08-15T00:00:00+00:00",
    "newest": "2026-09-13T00:00:00+00:00"
  },
  "external": {
    "backup_count": 340,
    "total_bytes": 500000000000,
    "oldest": "2026-01-10T00:00:00+00:00",
    "newest": "2026-09-13T00:00:00+00:00"
  },
  "storage_limit_bytes": 1000000000000,
  "over_limit": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `calyphant.total_bytes` | int | Managed pool only. Compared against the tier storage cap. |
| `external.total_bytes` | int | BYO-S3 pool only. Compared only against the workspace's self-imposed `storage_limit_bytes`, never against a tier limit. |
| `calyphant.oldest` / `calyphant.newest`, `external.oldest` / `external.newest` | ISO 8601 UTC \| null | Age span per pool. `oldest` is what would move if the user accepts a deletion suggestion, so this is what powers "recovery window" copy in the UI. |
| `storage_limit_bytes` | int \| null | Echoes the workspace policy. Null means unlimited. |
| `over_limit` | bool | Derived from `external.total_bytes > storage_limit_bytes`. |

### Backend behavior

Single `GROUP BY (storage_id IS NULL)` aggregate across `backup_records` for the workspace, filtered to `status = 'completed'`. This is the same function every quota check and counter rebuild in the domain reads from — there is no separate Redis counter for the external pool.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Summary read |
| `400` | User has no workspace |
| `403` | Insufficient role (requires admin) |

---

## Backup Health & Restore Drill

Every completed backup gets two health surfaces: a weekly automated **lite check** (present, correctly sized, header-authentic) and an on-demand **full restore drill** that actually runs the restore path against an isolated ephemeral Postgres container. Only the full drill proves a backup restores; the lite check must never be rendered as "healthy" without its caveat.

Health records are append-only in `backup_health_checks` — one row per check, never mutated. Each row is `{id, backup_id, workspace_id, kind, outcome, details, created_at}`. `kind` is one of `lite`, `full_drill`; `outcome` is one of `healthy`, `unreachable`, `size_mismatch`, `header_invalid` (lite) or `restore_succeeded`, `restore_failed` (full_drill).

### Lite check cadence

The weekly background maintenance task `run_weekly_backup_health_checks` picks every completed backup whose last `lite` check is older than 7 days (or that has never been checked) and runs the lite check once. Cadence is deliberately weekly, not daily: a backup's health does not decay meaningfully hour-to-hour, and cutting the cadence 7x reduces outbound HEADs against every customer's bucket by the same factor. Never reads the full object — payload integrity is a deliberate non-goal of the lite tier; only the full drill closes that gap.

### Drill rate limiting

`POST .../health/drill` is rate limited per workspace **independently of tier**. The tier only controls how often a drill is *offered* on a given backup (Explorer/Team: every 30 days; Business: 14 days; Enterprise: 7 days). Independent of tier: at most `PER_WORKSPACE_CONCURRENT_DRILLS=1` drill runs at a time per workspace (enforced by a Redis NX lock with 3600s TTL that a crashed worker naturally releases), and at most `PER_WORKSPACE_DAILY_DRILL_CAP=3` drills fire per workspace per day (enforced by a Redis INCR at admission with 86400s TTL). If the drill container is capacity-limited on a given worker, admission may also fail with `restore_failed` and `Worker at capacity for drill containers.` in `details.error`.

---

## GET /{connection_id}/{backup_id}/health

Read the append-only history of health checks against this backup, most recent first, capped at 20 rows.

### Frontend intent

Show a health-history strip on the backup detail view. The most recent `lite` row's `outcome` decides the status badge — but the badge text must reflect what the lite check actually proves (present + sized + header-authentic), never the plain word "healthy". The most recent `full_drill` row is the only one that can legitimately show a "restores cleanly" badge. Use `drill_supported` to decide whether to render the "Run restore drill" button at all — for `.calyph` backups it will always 422.

### Authentication

Bearer token required. Minimum role: **viewer**.

### Request

No query parameters or request body. Path parameters: `connection_id` (UUID) and `backup_id` (UUID).

### Response

Status: `200`

```json
{
  "checks": [
    {
      "kind": "lite",
      "outcome": "present_verified",
      "details": {},
      "caveat": "This confirms the backup is present, correctly sized, and header-authentic. It does not prove the backup will restore.",
      "created_at": "2026-09-13T00:00:00+00:00"
    },
    {
      "kind": "full_drill",
      "outcome": "restore_succeeded",
      "details": {},
      "caveat": null,
      "created_at": "2026-09-06T00:00:00+00:00"
    }
  ],
  "drill_supported": true,
  "drill_reason": null,
  "unreachable_since": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `checks[]` | array | Newest-first, capped at 20 rows. |
| `checks[].kind` | enum | `lite` or `full_drill`. |
| `checks[].outcome` | enum | See below for the enum's values per kind. |
| `checks[].details` | object | Closed per `outcome` (the list is a union on `outcome`). `present_verified` and `restore_succeeded`: `{}`. `unreachable`: `{error, missing_part, total_parts}` (the last two `null` when the failure was not about one part). `size_mismatch`: `{recorded_size_bytes, actual_size_bytes}`. `header_invalid`: `{reason: "hmac mismatch" \| "header missing or unsigned"}`. `restore_failed`: `{error, return_code, stderr}` (each `null` when not recorded). A stored row that fits none of these comes back with `outcome: "legacy_unclassified"`, `recorded_outcome` (what was stored) and the stored `details` untouched. |
| `checks[].caveat` | string \| null | Present and non-null only for `lite`. **The frontend must render this caveat whenever it shows a green badge derived from a `lite` outcome.** |
| `drill_supported` | bool | `true` iff `record.format == "sql"`. |
| `drill_reason` | string \| null | Human-readable reason `drill_supported` is `false` (only populated for `.calyph` backups today). |
| `unreachable_since` | string (ISO 8601) or null | Mirrors `BackupRecord.unreachable_since` (`domains/backups/health.py:_record_check`, `domains/backups/engine.py:get_backup_health:3969`). Set when the latest `lite` check was `unreachable`/`size_mismatch`/`header_invalid`, cleared on `present_verified`. Lets the UI badge a backup as unreachable without scanning `checks[]`. |

**Lite outcomes**: `present_verified` (`healthy` is a legacy alias mapped to the same meaning at read time — `domains/backups/engine.py:3950-3952`, `domains/backups/health.py:48-49`), `unreachable`, `size_mismatch`, `header_invalid`.
**Full-drill outcomes**: `restore_succeeded`, `restore_failed`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | History returned (possibly empty) |
| `404` | Backup not found in workspace |

---

## POST /{connection_id}/{backup_id}/health/drill

Trigger a full restore drill: fetch the backup's SQL dump from its pinned storage target, stream it into a fresh isolated ephemeral Postgres container, run `gunzip | psql --set ON_ERROR_STOP=on`, and record whether psql exited clean. The drill container runs `network_mode="none"` with no published host port; psql runs *inside* the container against its local Unix socket, so an adversarial dump has no outbound path and no host listener to attack.

### Frontend intent

Show as a "Run full restore drill" button on the backup detail view — but only when `GET .../health`'s `drill_supported` is `true`. On `202`, immediately poll `GET .../health` (every 5-10s) for a new `full_drill` row to appear; drills typically complete in 30s–5min depending on backup size. On `429`, surface the message directly — either the daily cap is hit, the concurrent lock is held, or the per-tier minimum interval isn't met.

### Authentication

Bearer token required. Minimum role: **editor**.

### Request

No body. Path params only.

| Param | Type | Notes |
| --- | --- | --- |
| `connection_id` | path UUID | Connection ID |
| `backup_id` | path UUID | Backup ID; must be a completed `sql`-format backup |

### Response

Status: `202 Accepted`

```json
{ "status": "queued", "backup_id": "uuid" }
```

The drill runs asynchronously in a Taskiq worker on the `ephemeral_compute` queue. Result lands as a new row in `GET .../health`'s `checks[]` with `kind: "full_drill"` and one of `restore_succeeded` / `restore_failed`.

### Backend behavior

1. Role check (editor minimum).
2. `check_drill_admission`: refuses `422 DrillUnsupportedError` for non-`sql` format; `429 DrillRateLimitedError` if the per-tier minimum interval on this backup hasn't elapsed, if the daily cap is at 3, or (after incrementing the Redis daily counter atomically) if a concurrent admission raced past the cap.
3. Acquire the per-workspace drill lock (Redis NX with 3600s TTL). If already held: `429 A restore drill is already running for this workspace.`
4. Queue `execute_full_restore_drill` for the `ephemeral_compute` queue with a 900s hard time limit (780s soft).
5. Worker resolves the backup's pinned `storage_id` (never the workspace's current policy), streams the compressed dump R2 → temp file on disk (bounded RAM at 1 MiB chunks), tar-wraps it, and `put_archive`s the tar into `/tmp` inside the container.
6. Worker runs `sh -c 'gunzip -c /tmp/dump.sql.gz | psql -h /var/run/postgresql -U postgres -d postgres --set ON_ERROR_STOP=on'` via `container.exec_run(demux=True)` with a 600s timeout, then records `restore_succeeded` on exit code 0 or `restore_failed` with `{return_code, stderr}` otherwise.
7. In `finally`: kill the container (auto-removed by Docker), delete both temp files, release the semaphore, release the per-workspace lock.

### Status Codes

| Code | When |
| --- | --- |
| `202` | Drill queued; poll `GET .../health` for the result row |
| `403` | Insufficient role (requires editor) |
| `404` | Backup not found |
| `409` | Backup is not in `completed` state |
| `422` | Backup is not `sql`-format — `.calyph` drills are not supported in v1 (`drill_supported: false` on the health endpoint) |
| `429` | Drill rate limited: concurrent lock held, per-tier min interval not met, or daily cap of 3/day reached |

---

## Background behaviors

These are not API routes but affect the frontend's view of backup state.

### Scheduled backup dispatch

Runs every minute via background scheduler / pull worker. For each enabled schedule whose `next_run` is in the past, dispatches a backup task and advances `next_run`. The frontend sees new backup records appear in the list without user action.

### Backup retention cleanup

Runs daily at 03:00 UTC. Deletes completed backups older than the workspace owner's tier retention limit. **Filters to `storage_id IS NULL` — external (BYO-S3) backups are never touched by retention, at any tier.** A workspace paying for its own bucket keeps whatever it wants for as long as it wants. Managed R2 objects are cleaned up and the managed storage counter is decremented. The frontend sees old managed backups disappear from the list.

### Zombie mutation reaper

Runs hourly. Any backup stuck in `pending` or `running` for more than 24 hours is force-failed with an error message. This unblocks the connection's mutation lock so new backups can be created.

### Storage quota reconciliation

Runs every 6 hours. Rebuilds the Redis storage byte counter from the database to correct drift after Redis eviction or out-of-band changes. **Filters to the managed pool via `compute_storage_usage(...)["calyphant"]["total_bytes"]`** — an unfiltered rebuild would clobber the tier counter with external bytes and cause a 402 refusal against storage the workspace pays for itself.

### Weekly backup health check (lite)

Runs weekly. One pass over completed backups whose last `lite` check is older than 7 days (or that have never been checked). For each: HEADs every part of the pinned storage target, verifies the total size matches `record.size_bytes`, and for `.calyph` format range-reads the header and verifies `_workspace_backup_hmac`. Writes one append-only `backup_health_checks` row per backup with the outcome. Never reads the full object — payload verification is a deliberate non-goal (§11.1); the full drill is the only check that proves a backup restores.

### Full restore drill (on-demand)

Runs on `POST .../health/drill` in the `ephemeral_compute` queue with a 900s hard time limit. Streams the pinned SQL dump into a fresh **version-matched** `pgvector/pgvector:pg{M}` container (`M` = backup's `pg_version` major, fallback to connection's `pg_version_num`, default 17; supported 15–18 as of Sep 2026) under `network_mode="none"` with a per-drill `secrets.token_urlsafe(32)` password, runs `gunzip -c … | psql --set ON_ERROR_STOP=on` inside the container, records the outcome, and always kills the container plus cleans up worker-side temp files plus releases the per-workspace drill lock in `finally`. The lock has a 3600s TTL so a crashed worker doesn't wedge the workspace out of drills.

### Privilege warnings

When a backup runs, the worker checks whether the connected database role can SELECT all tables. If not, a warning is stored internally as `record.meta.privilege_warnings` (`domains/backups/engine.py:1730` via `check_backup_privileges` in `domains/backups/privileges.py`) and projected as the typed field `privilege_warnings: string[]` on both `GET /{connection_id}` (`domains/backups/engine.py:3067`) and `GET /{connection_id}/{backup_id}` (`domains/backups/engine.py:get_backup`). Raw `meta` is never exposed — the strings are human-readable, not a stable enum. The frontend should surface these as an amber banner/badge (see both routes above) so the user knows their backup may have empty tables.

---



---

## POST /{connection_id}/{backup_id}/recreate-tables

Recreate tables that exist in a backup but were dropped from the live database, as a governed migration. Run this before starting a restore that reports `RESTORE_TABLE_MISSING_LIVE`.

### Frontend intent

Call when a restore proposal or validation returns `RESTORE_TABLE_MISSING_LIVE`, indicating that target tables must be recreated before data restoration can proceed.

### Authentication

Bearer token required. Minimum role: **admin**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The target database connection. |
| `backup_id` | UUID | Yes | Valid UUID | The source backup containing table schemas. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `tables` | array of strings | Yes | — | Table names to recreate. |
| `dry_run` | boolean | No | `false` | When true, returns the plan without executing DDL. |
| `apply_mode` | string enum | No | `"now"` | Mode: `"now"`, `"pending"`, or `"manual"`. |
| `base_schema_epoch` | integer or null | No | `null` | Base schema epoch for stale plan detection. |
| `confirmed` | boolean | No | `false` | Set to true when confirming a plan. |
| `confirm_token` | string or null | No | `null` | Token issued when plan requires confirmation. |

```json
{
  "tables": ["users", "orders"],
  "dry_run": false,
  "apply_mode": "now"
}
```

### Response

Status: `200`

Returns the plan: the tables it recreates, the ones it skips, and the generated DDL. After a confirmed run, `result` holds the `SchemaChangeResult` of the governed migration it registered; on a dry run it is `null`.

```json
{
  "dry_run": false,
  "recreated": ["users"],
  "skipped": [],
  "sql": [
    "CREATE TABLE public.users (id serial PRIMARY KEY, email text NOT NULL)"
  ],
  "risk_level": "normal",
  "risk_reasons": [],
  "result": {
    "status": "applied",
    "code": null,
    "message": null,
    "migration_id": "9b1d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
    "migration_version": "20261114170000_recreate_tables",
    "migration_label": "Recreate dropped tables from backup",
    "parent_id": null,
    "series_id": null,
    "sql": [
      "CREATE TABLE public.users (id serial PRIMARY KEY, email text NOT NULL)"
    ],
    "affected_objects": [
      {"type": "table", "schema_name": "public", "name": "users", "operation": "create"}
    ],
    "risk_level": "normal",
    "risk_reasons": [],
    "conflicts": [],
    "warnings": [],
    "next_actions": [],
    "requires_confirmation": false,
    "extensions_required": [],
    "applied": true,
    "schema_epoch": 45,
    "object_schema_epochs": [],
    "current_schema_epoch": 45,
    "client_schema_epoch": null
  }
}
```

### Backend behavior

- Reads the `.calyph` backup schema snapshot and verifies all requested tables exist in the backup.
- Verifies that target tables are currently absent from the live target database schema.
- Synthesizes `CREATE TABLE` statements with matching column definitions, primary keys, and constraints.
- Registers a governed migration plan and applies it if `apply_mode="now"` and `dry_run=false`.

### Frontend behavior

- Prompt the user with the SQL preview before confirming recreation if `requires_confirmation` is true.
- After successful application, proceed with the restore flow.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Table recreation plan registered and/or applied. |
| `400` | Backup is not in `.calyph` format or workspace missing. |
| `401` | Missing or invalid token. |
| `403` | Caller lacks admin role or connection is read-only. |
| `404` | Connection or backup not found. |
| `422` | One or more tables cannot be recreated or request body validation failed. |

## Changelog

### 2026-12-31 NON-BREAKING

**Changed**
- Added the remaining restore-session and admission refusal codes (`RESTORE_PROPOSAL_STALE`, `REWIND_ANCHOR_REQUIRED`, `IDEMPOTENCY_KEY_REUSED`, `RESTORE_SESSION_TRANSITION_INVALID`, `CONFLICT_STRATEGY_REQUIRED`, `TABLE_FILTER_NOT_ALLOWED`, `TABLE_SELECTION_REQUIRED`, `RECONCILIATION_INPUT_REQUIRED`, `INVALID_CAST_TYPE`, `RESTORE_LOCK_CONTENTION`, `RESTORE_LEASE_UNAVAILABLE`, `PRE_REWIND_SNAPSHOT_REQUIRED`, `REWIND_SIMULATION_UNAVAILABLE`, `SCHEMA_RECONCILIATION_REQUIRED`, `RESTORE_TABLE_MISSING_LIVE`, `RECREATE_NOT_POSSIBLE`, `ENTITLEMENT_EXCEEDED`) to the closed `BackupErrorCode` enum in OpenAPI and routed them through `backup_error`. Wire shapes are unchanged.

### 2026-12-04 NON-BREAKING

**Changed**
- Every error from the backup routes carries a code from one closed set (`BackupErrorCode`), such as `BACKUP_NOT_FOUND`, `RESTORE_SESSION_NOT_FOUND` or `STORAGE_LIMIT_REACHED`. The `error` text is unchanged. `detail` is now `{code, message}` where it used to be null, and `code` is the specific value where it used to be `HTTP_ERROR`. Connection lookups keep their `ConnectionErrorCode` values.

### 2026-11-30 NON-BREAKING

**Added**
- `POST /restore-sessions/{id}/preflight` and `POST /restore-sessions/{id}/start` return `503 RESTORE_LEASE_UNAVAILABLE` when the restore lock service cannot be reached. Previously the same outage was reported as `409 RESTORE_LOCK_CONTENTION`, which pointed operators at a restore that did not exist. OpenAPI declares the `409` and `503` on both routes.


### 2026-11-25 NON-BREAKING

**Changed**
- Restores are refused with `403 ACCESS_UNVERIFIED` while the connection's write access is unverified, and with `403 READ_ONLY_CONNECTION` when the role can change rows but cannot create objects in the connection's schema. See [Connections](./connections.md#capabilitiesaccess).

### 2026-11-22 NON-BREAKING

**Changed**
- Every other `403` carries a code: `ENTITLEMENT_EXCEEDED` (scheduling), `WORKSPACE_CONTEXT_REQUIRED` (no workspace), and the read-only restore refusal is now `READ_ONLY_CONNECTION` (was `CONNECTION_READ_ONLY`; **breaking** for clients matching the old code). See [Coded 403s](./teams.md#coded-403s).
- Role refusals return `code: "INSUFFICIENT_ROLE"` with `required_role` and `current_role` in `detail` instead of a bare message. See [Role refusals](./teams.md#role-refusals).

### 2026-11-19 NON-BREAKING

**Fixed**
- `POST /restore-sessions/{id}/preflight`, `POST /restore-sessions/{id}/start` (`{job_id}`) and `POST /import` (`{backup_id}`) declare typed response models. Wire shapes are unchanged.

**Added**
- Workspace socket event `restore_session_progress` on every restore session create and state change.
- Workspace socket events `backup_progress` (create, running, completed, failed) and `drill_progress` (queued, running, passed, failed). See `sse-pubsub-websocket.md`.
- `GET /restore-sessions/{id}` and `GET /{connection_id}/restore-sessions` (editor; `open=true` and `limit` 20 by default) so a restore survives a page reload. `RestoreSessionResponse` gains `connection_id` on every route that returns it.

**Changed**
- All backup, schedule, health, drill and storage-config routes now declare response schemas; the download link also declares its gzip alternative. Wire shapes are unchanged.
### 2026-09-24 — NON-BREAKING (additive, per principle.md Safety Before Speed + State Must Be Legible)

**Added — new route**

- `GET /backups/{connection_id}/{backup_id}` — get a single backup by id (`domains/backups/engine.py:get_backup`). Typed projection of `BackupRecord` without exposing raw `meta`; returns `privilege_warnings: string[]` (from `record.meta.privilege_warnings` at `engine.py:1730`), `unreachable_since`, `storage_id`, `table_count`/`row_count_total`/`pg_version` plus every field from the list. Workspace + connection scoped (`404` if not in workspace), `viewer` minimum (`403` otherwise), `404` on missing connection/backup. Registered after `GET /{connection_id}/schedule` in `domains/backups/engine.py` so literal `schedule` is not parsed as a `backup_id` UUID.

**Changed — `GET /backups/{connection_id}` (additive)**

- List items now include `privilege_warnings: string[]` and `unreachable_since: string | null` on every row (`engine.py:list_backups:3091`). Previously `record.meta.privilege_warnings` was stored but never serialized — the documented `record.meta.privilege_warnings` read was unreachable (no route returned `meta`, no detail route existed). The worker's completeness check (`check_backup_privileges` at `privileges.py` → `engine.py:1730`) is now legible on the list without `N+1` detail fetches; detail fetch remains available for drawers. Raw `meta` is still never exposed — only the typed `string[]` (display strings, not a stable enum, same contract as `connections` `privilege_warnings`).

**Doc — privilege warnings clarification**

- `POST /{connection_id}` Frontend behavior now reads `record.privilege_warnings` (list + detail) instead of the unreachable `record.meta.privilege_warnings`. **Privilege warnings** section now states internal storage vs projected field and references both routes and `engine.py:1730`.

**Frontend Migration**

- **List/badge**: render `backups[].privilege_warnings` as amber warning on the list row; no second fetch required. Previously documented `record.meta.privilege_warnings` never arrived — update the selector to `record.privilege_warnings`.
- **Detail drawer**: fetch `GET /{connection_id}/{backup_id}` for the full record (same `privilege_warnings` + `unreachable_since` + `storage_id` + counts). Do not fetch detail per row for the list — use the list projection.
- **No breaking change**: list only added two fields; detail is new. Existing callers continue to work.

### 2026-09-13 — MIXED (breaking + non-breaking, per subsection)

**Added — new routes**

- `GET /backups/storage`, `PUT /backups/storage`, `PATCH /backups/storage/credentials`, `DELETE /backups/storage`, `PATCH /backups/storage/limit`, `GET /backups/storage/summary` — the six admin-only routes for configuring workspace-owned S3-compatible backup storage (BYO-S3). Backend already merged in the `codex/review-migration-markdown-files` branch; documented here for the first time.
- `GET /backups/{connection_id}/{backup_id}/health` — read the append-only history of health checks against a backup, plus a per-backup `drill_supported` / `drill_reason` flag.
- `POST /backups/{connection_id}/{backup_id}/health/drill` — trigger a full restore drill in an isolated ephemeral Postgres container. Rate-limited per workspace (concurrent lock + 3/day cap) and per-tier (min interval per backup). `sql`-format only in v1.

**Added — new domain concepts**

- **Workspace Storage Configuration (BYO-S3)** section covering the six routes above and the two-row data model (append-only `workspace_backup_storage` locations + mutable `workspace_backup_policy`) that keeps credential rotation, location relocation, and disable/enable as three distinct operations.
- **Backup Admission Payload** — the 409 envelope returned when the two-gate preflight refuses a backup. Documents both the physical gate (`estimated_size_bytes` + `max_object_size_bytes`) and the policy gate (`current_usage_bytes` + `limit_bytes` + `suggested_deletions` + `recovery_window_after`).
- **Backup Health & Restore Drill** section covering the lite check (weekly HEAD + header HMAC, explicitly not a restore guarantee) and the full drill (actual isolated restore), plus the two async worker tasks that run them.

**Changed — `POST /{connection_id}` (BREAKING for callers relying on when 409 fires)**

- Now runs a two-gate preflight on every non-schema-only backup, regardless of storage backend. Managed backups can now receive 409 up front if `pg_database_size` exceeds the R2 max-object-size ceiling for `format: "sql"`. External backups run the same physical gate against the pinned storage row's measured `capabilities.max_object_size_bytes`, then the policy gate against the workspace's self-imposed `storage_limit_bytes` (if set).
- The 409 body now carries a structured admission payload (`estimated_size_bytes`, `max_object_size_bytes`, `current_usage_bytes`, `limit_bytes`, `suggested_deletions`, `recovery_window_after`) instead of a plain string. See the new **Backup Admission Payload** reference.
- Tier limits documented on the create-backup path (`Max backup records`, `Storage cap`) now explicitly apply to the managed pool only. External backups are never counted against those tier limits.

**Changed — `GET /{connection_id}/{backup_id}/download` (BREAKING for the frontend's response parser)**

- Response shape now has two variants determined by the pinned storage target's `capabilities.presigned_downloads_supported`. Presigned mode returns the previous JSON body (`{url, expires_in, part, total_parts}`). Proxied-stream mode (BYO-S3 targets with `verify_ssl=False`) returns the compressed backup bytes directly with `Content-Type: application/gzip` and `Content-Disposition: attachment; …`.
- Frontend must inspect `Content-Type` on the response, not assume `application/json`.
- A plain external download (presigned URL against the workspace's own bucket) is no longer counted against `max_monthly_egress_bytes`. Managed and proxied-external downloads still are.

**Changed — `DELETE /{connection_id}/{backup_id}` (BREAKING: new 502 status)**

- If any storage-object delete fails, the route now returns `502 Bad Gateway` with a `detail` naming the failed part count, and **the `BackupRecord` row is preserved** so the caller can retry cleanly. The previous version silently dropped the record on partial failure, which for BYO-S3 backups would have destroyed the only reference to an object still sitting in the customer's bucket.
- Delete now always resolves the record's pinned `storage_id` — never an ambient default. This is the invariant that makes deleting an external backup safe at all.

**Changed — retention & storage counter (safety, not a contract change)**

- The scheduled retention sweep (`cleanup_old_backups`) now filters to `storage_id IS NULL`. External (BYO-S3) backups are never touched by retention, at any tier. Previously, if a workspace had BYO-S3 configured, retention would issue `delete_object` against Calyphant's managed bucket for keys that don't exist there (both S3 and R2 return 204), then hard-delete the record — destroying the only map to an object still in the customer's bucket. This was the single most damaging site in the whole design; it now fails closed.
- Storage quota reconciliation (`reconcile_storage_quotas`) and the cache-miss rebuild path both now go through `compute_storage_usage(...)["calyphant"]["total_bytes"]`. An unfiltered rebuild had been turning a workspace's own paid-for external storage into a 402 refusal against Calyphant's tier limit on the next backup after a Redis eviction.

**Added — new tier / drill limits**

- `Full-drill min interval (per backup)`: 30d / 30d / 14d / 7d for Explorer / Team / Business / Enterprise.
- `Full-drill daily cap (per workspace)`: `3`, independent of tier. Enforced atomically at admission via Redis INCR with 86400s TTL.
- Note: BYO-S3 storage is itself never tier-gated. Only the compute-costing full drill is.

**Added — new error codes**

- Domain-level `502` (delete failure). Domain-level `429` now also covers drill rate limiting.
- `422` on `POST .../health/drill` for `.calyph`-format backups (drill is `sql`-only in v1).
- `409` now also covers the two-gate preflight refusal on `POST /{connection_id}`.

**Frontend Migration**

- **Download route**: inspect `Content-Type` before parsing. `application/json` → follow `url`. `application/gzip` → pipe body to file download. Do not assume the JSON shape.
- **Create-backup route**: handle 409 with a structured payload. When `detail.max_object_size_bytes` is set, prompt the user to switch to `format: "calyph"`. When `detail.suggested_deletions` is set, render the list plus `detail.recovery_window_after` so the user sees the recovery-horizon cost of accepting the suggestions. Never auto-accept for the user.
- **Delete route**: handle 502 as "storage temporarily unreachable, record preserved" and offer a retry. Do not treat 502 as "deletion failed permanently" — the record is still there.
- **Health/drill UI**: only render the "Run restore drill" button when `GET .../health`'s `drill_supported` is `true`. Show `drill_reason` when false. Never render a green badge derived from a `lite` outcome without also showing `checks[].caveat`.
- **Storage summary**: render the two pools side by side. Surface `over_limit=true` prominently — this is the user's first visibility into "your new backups will 409 until you free space or raise the cap". Being over the limit is a legal, non-destructive state and the UI must reflect that plainly, not as an error.

**Non-Breaking Additions (no migration required unless the frontend wants the new features)**

- The six storage-config routes and the two health routes are all new; existing frontend code that never calls them continues to work.
- New `Backup Admission Payload` fields on 409 responses are additive; existing 409 handling continues to work for the older shape (the message is still there, just under `detail.message`).

---

### 2026-09-12 — NON-BREAKING

**Added**

- Documented the nine `RestoreSession` routes that previously had no entry in this file: `POST /{connection_id}/{backup_id}/restore-proposal`, `POST /{connection_id}/{backup_id}/restore-sessions`, `POST /restore-sessions/{id}/preflight`, `POST /restore-sessions/{id}/start`, `POST /restore-sessions/{id}/snapshot`, `POST /restore-sessions/{id}/snapshot-ack`, `POST /restore-sessions/{id}/simulate-rewind`, `POST /import`, and `POST /restore-sessions/{id}/abort`. These routes existed in `domains/backups/engine.py` and shipped across several backend PRs (backup recovery anchors, restore-session FSM, pre-restore snapshots, rewind execution, and rewind dry-run simulation) without a matching contract entry here.
- Added **Restore Session States** (the `RestoreSession` FSM and its legal transitions) and **Restore Session Error Codes** (the shared `{code, message}` envelope and every named code across the nine routes) as new domain-level reference sections.
- Added **Restore & Rewind Entitlements** documenting the tier ceilings (`max_concurrent_restore_jobs`, `rewind_max_hops`, `restore_reconcile_max_severity`, `handpick_max_tables`, `can_run_simulation_dry_run`, `can_emergency_force_rewind`) that gate these routes, and how they compose with the connection's governance policy.
- Extended the **Authorization Matrix** and domain-level **Error Codes** table with the new routes and status codes (`413`, `503`) they introduce.
- Flagged two behavioral notes worth knowing before integrating: `POST /restore-sessions/{id}/snapshot-ack` enforces no minimum role beyond workspace membership (every sibling route requires editor or admin), and `POST /restore-sessions/{id}/abort` returns `409 RESTORE_SESSION_TRANSITION_INVALID` rather than `404` for an unknown `restore_session_id`.

**Frontend Migration**

- No existing contract changed — this is net-new documentation for routes that were already live. If a frontend integration already calls these routes based on reading backend source, verify it against the request/response shapes and error codes now documented here.
- There is no `GET` endpoint to fetch a single `RestoreSession` by ID — track state from the response of the last mutating call against a given `restore_session_id`.
- To locate a staged snapshot's own backup record (needed to build its download URL), match on `GET /{connection_id}`'s `backups[].label` against `pre-restore-{restore_session_id.hex[:8]}` — `POST .../snapshot` does not return the snapshot's backup id, checksum, or expiry directly.
