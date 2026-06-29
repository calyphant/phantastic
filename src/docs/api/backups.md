# Backups Documentation

## Overview

The backups domain handles full-database backup creation, multi-part storage, restore with conflict detection, schema diffing between backup snapshots, download with egress metering, scheduled automated backups, and retention lifecycle. Backups are stored in R2 object storage in either `.calyph` format (JSON-lines with embedded schema + data + manifest checksum) or raw SQL via `pg_dump`. Restores run as background jobs with a two-phase conflict resolution protocol: phase 1 scans for PK conflicts without writing, phase 2 executes with a user-chosen strategy.

All backup and restore operations run asynchronously in Celery workers. The API returns immediately with a pending record or job ID; the frontend polls for completion.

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
| `POST /{connection_id}` | editor | Create backup |
| `POST /{connection_id}/{backup_id}/restore` | admin | Restore backup |
| `GET /restore/{job_id}/status` | viewer | Poll restore job (workspace-scoped) |
| `GET /{connection_id}/{backup_id}/download` | viewer | Download backup part |
| `POST /{connection_id}/diff` | viewer | Diff two backups |
| `DELETE /{connection_id}/{backup_id}` | admin | Delete backup |
| `POST /{connection_id}/schedule` | admin | Create or update schedule |
| `GET /{connection_id}/schedule` | viewer | Read schedule |
| `DELETE /{connection_id}/schedule` | admin | Delete schedule |

### Tier Limits

| Limit | Explorer | Team | Business | Enterprise |
| --- | --- | --- | --- | --- |
| Max backup records | 10 | 300 | 1,500 | 2,000 |
| Retention (days) | 14 | 90 | 180 | 365 |
| Storage cap | 1 GB | 50 GB | 500 GB | 5 TB |
| Concurrent jobs | 1 | 2 | 5 | 10 |
| Monthly egress | 2 GB | 100 GB | 1 TB | 10 TB |
| Scheduled backups | No | Yes | Yes | Yes |
| Min schedule interval | -- | 6h | 1h | 15m |

### Backup Statuses

| Status | Meaning |
| --- | --- |
| `pending` | Record created, Celery task queued |
| `running` | Worker is executing the backup |
| `completed` | Backup finished, stored in R2 |
| `failed` | Backup failed, `error` field populated |
| `restored` | A restore has been applied from this backup |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `400` | 400 | Invalid format, invalid cron, malformed label, invalid restore strategy, no stored file, requested part exceeds part count, expired or invalid `restore_session_id` |
| `402` | 402 | Storage quota exceeded, egress quota exceeded, backup count exceeded |
| `403` | 403 | Insufficient workspace role, scheduling not available on plan |
| `404` | 404 | Connection, backup, schedule, or restore job not found in workspace |
| `409` | 409 | Backup or restore already in progress for this connection |
| `422` | 422 | Pydantic validation failure |
| `429` | 429 | Workspace concurrency cap hit |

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
      "error": null,
      "created_at": "2026-06-27T10:00:00+00:00",
      "completed_at": "2026-06-27T10:02:30+00:00"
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

## POST /{connection_id}

Create a new backup. Returns immediately with a `pending` record. The actual backup runs in a Celery worker.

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
  "schema_order_index": 5
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string (UUID) | Use to poll status in the list endpoint |
| `status` | string | Always `"pending"` on creation |
| `schema_version` | string or null | Resolved from latest applied migration |

### Backend behavior

1. Role check (editor minimum).
2. Validate format is `calyph` or `sql`.
3. Verify connection exists and is active in workspace.
4. Check backup count against tier limit. Reject with 402 if exceeded.
5. Check storage quota against tier limit. Reject with 402 if exceeded.
6. Check workspace concurrency cap. Reject with 429 if exceeded.
7. Check connection-level admission. Reject with 409 if a backup is already running.
8. Create `BackupRecord` with status `pending`, commit immediately.
9. Dispatch `execute_background_backup` Celery task to `backups` queue.
10. Worker checks privilege completeness (`check_backup_privileges`), stores warnings in `record.meta.privilege_warnings`.
11. Worker streams data from target DB, compresses to `.calyph.gz` parts (50 MB each), uploads to R2.
12. Worker updates record to `completed` or `failed`, increments Redis storage counter.
13. For scheduled backups only, email notification dispatched to workspace admins.

### Frontend behavior

- Poll the list endpoint every 3-5 seconds while a record is `pending` or `running`.
- When `completed`, refresh the backup list.
- When `failed`, show `error` field to the user.
- Check `record.meta.privilege_warnings` (if returned in detail view) and surface privilege warnings.

### Status Codes

| Code | When |
| --- | --- |
| `202` | Backup queued |
| `400` | Invalid format or label, or user has no workspace |
| `402` | Storage quota or backup count exceeded |
| `403` | Insufficient role (requires editor) |
| `409` | Backup already in progress for this connection |
| `422` | Pydantic validation failure on request body |
| `429` | Workspace concurrency cap exceeded |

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
| `conflict_report` | object | Per-table conflict counts. `conflicting_pks` capped at 100 per table |

### Polling result — Phase 2

Poll `GET /restore/{job_id}/status`. When Phase 2 completes:

```json
{
  "job_id": "uuid",
  "status": "COMPLETED",
  "result": {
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

### Backend behavior

1. Role check (admin minimum).
2. Verify connection and backup ownership via workspace scoping.
3. Check for active backup/restore on this connection (DB status check for `pending`/`running` records). Reject with 409.
4. Check Redis restore lock for this connection (`active_restore_lock:{workspace}:{connection}`). Reject with 409 if locked.
5. Set Redis restore lock with 4-hour TTL.
6. Create job state in Redis with 1-hour TTL.
7. Dispatch `execute_background_restore` Celery task to `backups` queue. Return immediately with `PENDING` job state.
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
| `409` | Another backup or restore is in progress, or a restore is already initializing (Redis lock) |
| `422` | Pydantic validation failure on request body |

---

## GET /restore/{job_id}/status

Poll a restore job's progress.

### Frontend intent

Poll every 3-5 seconds after initiating a restore. Stop polling when `status` is `COMPLETED` or `FAILED`. Display `result` on success, `error` on failure.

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
| `status` | string | `PENDING`, `PROCESSING`, `COMPLETED`, `FAILED` |
| `result` | object or null | Phase 1 conflict report or Phase 2 execution summary |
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

Generate a presigned R2 download URL for a backup part.

### Frontend intent

Trigger a browser download via the returned URL. For multi-part backups, call once per part. If 402, show egress quota exceeded message with upgrade prompt.

### Request

| Param | Type | Default | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | path UUID | -- | | Connection ID |
| `backup_id` | path UUID | -- | | Backup ID |
| `part` | query int | `1` | >= 1 | Part number for multi-part backups |

### Response

Status: `200`

```json
{
  "url": "https://r2.example.com/signed-url...",
  "expires_in": 3600,
  "part": 1,
  "total_parts": 3
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `url` | string | Presigned URL valid for `expires_in` seconds |
| `expires_in` | int | Seconds until URL expires (3600) |
| `total_parts` | int | Total parts in backup. If 1, no multi-part UI needed |

### Backend behavior

- Checks egress quota before generating URL. Increments egress counter on success.
- Egress tracked monthly per workspace in Redis with 31-day TTL.

### Status Codes

| Code | When |
| --- | --- |
| `200` | URL generated |
| `400` | No stored file, or requested part exceeds part count |
| `402` | Monthly egress quota exceeded |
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
      "kind": "add_column",
      "table": "users",
      "column": "phone",
      "data_type": "varchar(20)",
      "is_destructive": false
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

Permanently delete a backup and all its R2 parts.

### Frontend intent

Call when user confirms backup deletion. On success (204), remove the row from the backup list. This is irreversible.

### Authentication

Bearer token required. Minimum role: **admin**.

### Response

Status: `204 No Content`

No response body.

### Backend behavior

1. Role check (admin minimum).
2. Delete all R2 part objects.
3. Decrement Redis storage counter (clamped to zero).
4. Delete the `BackupRecord` from the database.

### Status Codes

| Code | When |
| --- | --- |
| `204` | Deleted |
| `403` | Insufficient role (requires admin) |
| `404` | Backup not found |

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

---

## GET /{connection_id}/schedule

Read the backup schedule for a connection.

### Frontend intent

Call on schedule settings page load. If 404, show "No schedule configured" with a create button.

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

### Response

Status: `204 No Content`

### Status Codes

| Code | When |
| --- | --- |
| `204` | Deleted |
| `403` | Insufficient role (requires admin) |
| `404` | No schedule for this connection |

---

## Background behaviors

These are not API routes but affect the frontend's view of backup state.

### Scheduled backup dispatch

Runs every minute via Celery beat. For each enabled schedule whose `next_run` is in the past, dispatches a backup task and advances `next_run`. The frontend sees new backup records appear in the list without user action.

### Backup retention cleanup

Runs daily at 03:00 UTC. Deletes completed backups older than the workspace owner's tier retention limit. R2 objects are cleaned up and the storage counter is decremented. The frontend sees old backups disappear from the list.

### Zombie mutation reaper

Runs hourly. Any backup stuck in `pending` or `running` for more than 24 hours is force-failed with an error message. This unblocks the connection's mutation lock so new backups can be created.

### Storage quota reconciliation

Runs every 6 hours. Rebuilds the Redis storage byte counter from the database to correct drift after Redis eviction or out-of-band changes.

### Privilege warnings

When a backup runs, the worker checks whether the connected database role can SELECT all tables. If not, a warning is stored in `record.meta.privilege_warnings`. The frontend should surface these warnings so the user knows their backup may be incomplete.
