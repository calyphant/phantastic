# Migrations Documentation

## Overview

The Migrations domain manages the full lifecycle of database migration scripts — creation, validation, conflict detection, governance approval, ordered execution, rollback, and branch-based series management. The frontend uses this domain to let users author SQL migrations, track their state across a linked-list timeline, apply them against connected PostgreSQL databases, and coordinate multi-developer workflows through conflict resolution, approval workflows, and promotion between environments. All migrations belong to a series (branch) and follow backend-assigned ordering — the frontend never determines execution order.

### Base URL

```txt
/api/v1/migrations
```

### Authentication

All routes require `Authorization: Bearer <access_token>`. Unauthenticated requests return `401 Unauthorized`. Expired tokens return `401` with code `token_expired`. Every route enforces a minimum workspace role via governance role checks — the required role is noted per route.

### Headers

| Header | Required | Description |
| --- | --- | --- |
| `Authorization` | Yes | `Bearer <token>` — see Authentication |
| `Content-Type` | Yes (mutations) | `application/json` for POST, PUT, PATCH, DELETE with body |
| `Idempotency-Key` | Conditional | Sent inside request body (not as header) on apply, approval, and series operation routes. Prevents duplicate execution on retry. |

### Authorization Matrix

| Route Group | Minimum Role | Share-Link |
| --- | --- | --- |
| List migrations (the timeline), get migration, apply-status, conflicts, export, conflict-diff, suggest-rename, rewind-plan and the rollback/rewind simulations, apply-windows (GET), environments (GET), promotion-runs (GET)/bundle, series list/get/tree/compare/merge-conflicts, simulate, events (GET), governance-policy (GET), approval-status, approval-requests (GET list), approval-comments (GET list) | Viewer | Allowed for a guest whose share link is for this workspace |
| Create migration, validate, delete migration, apply, apply-all, resolve conflict, drift adopt, series create, series activate (when the policy allows editors, see that route), approval-requests (POST), approval-cancel (own request only), approval-comments (POST), explain-conflicts, split | Editor | Blocked |
| Rollback, rollback-to, rewind-apply, series archive/restore/rebase/merge/update/delete, apply-windows (POST/PATCH/DELETE), force-audits, events retention and verify, notifications (the delivery outbox), diagnostics, environments (POST/PATCH/DELETE), promotion-runs (POST mutations), approval-reviews, approval-cancel (any request) | Admin | Blocked |
| Governance policy (PUT) | Owner | Blocked |

Note: this matrix is a summary grouping — the Authentication line in each route's own section below is authoritative if it ever appears to differ from this table.

Share-link guests: every viewer-level read in this domain admits a guest whose share link is for the workspace in the path's context, with viewer rights. Any route above viewer refuses them with `403` `INSUFFICIENT_ROLE`.

### Migration Lifecycle States

The `execution_status` field on a migration response is one of the five values below. There is no `rolled_back` value: after a rollback, `applied` becomes `false` and `execution_status` returns to `pending` — use the separate `rolled_back_at` timestamp field to detect that a migration was rolled back rather than never applied.

| State (`execution_status`) | Meaning |
| --- | --- |
| `pending` | Created but not yet applied (including migrations that were previously applied and have since been rolled back). Ready for review, conflict resolution, or apply. |
| `applied` | SQL executed against the target database successfully. |
| `failed` | Apply was attempted but SQL execution failed. Error stored on the record. |
| `skipped` | Marked applied without executing SQL, via the `skip` conflict-resolution strategy. |
| `superseded` | Replaced by a split or squash operation. No longer directly applicable. |

### Conflict Resolution Strategies

| Strategy | Effect |
| --- | --- |
| `accept` | Clears the conflict flag. Apply can proceed after manual review. |
| `rebase` | Moves the migration to run after a target migration. |
| `skip` | Marks the migration as applied without executing SQL. |
| `squash` | Merges SQL into a target migration and supersedes this one. |
| `split` | Splits the migration into multiple smaller migrations. |
| `convert_to_rename` | Creates a reviewed rename migration from a deterministic suggestion. |

### Series (Branch) Statuses

| Status | Meaning |
| --- | --- |
| `active` | The currently active branch. New migrations are created here. |
| `archived` | Branch archived. Migrations are read-only. |
| `merged` | Branch merged into another. Migrations are read-only. |
| `abandoned` | Branch abandoned. Migrations are read-only. |

### Domain-Wide Error Envelope

Every refusal uses the standard error envelope. `code` and `error` repeat `detail.code` and `detail.message`, and `request_id` correlates the response with the logs. Some refusals add `next_actions` inside `detail`: a list of `{code, label}` objects, where `code` comes from a closed list (`ApplyBlockedNextActionCode` on apply, apply-all and rollback refusals) and `label` is display text.

```json
{
  "error": "Human-readable message.",
  "code": "ERROR_CODE",
  "detail": {
    "code": "ERROR_CODE",
    "message": "Human-readable message.",
    "next_actions": [
      {"code": "rollback_head_first", "label": "Roll back the later applied migration first, then retry"}
    ]
  },
  "request_id": "6c1f..."
}
```

### Severity and Status Vocabularies

Five closed vocabularies describe how risky a conflict or comparison is. They are different enums on purpose: each one belongs to a different question, and a value from one is never valid in another. Branch on the field you are reading, and do not map values across them by name.

| Vocabulary | Where it appears | Values, mildest first |
| --- | --- | --- |
| Record conflict severity | `severity` of conflicts on migrations, series trees and merge conflicts (`ConflictDetailView`, `MergeConflictItem`, `PendingConflict`), and `conflict_severity` on pending changes | `info`, `ordering`, `review_required`, `hard_block` |
| Overlap severity | `severity` of each overlap in a series comparison (`AffectedObjectOverlap`) | `review`, `hard_blocked` |
| Comparison summary severity | `severity` of the whole comparison (`ConflictSeveritySummary`) | `none`, `warning`, `review`, `hard_blocked` |
| Merge status | `merge_status` of a comparison, and `comparison_merge_status` on the merged event | `safe`, `requires_review`, `hard_blocked`, `resolved` |
| Drift status | `status` of a promotion drift report, and `severity` of a drift finding | `clean`, `warning`, `requires_review`, `hard_block` (a finding has no `clean`) |

`hard_block` and `hard_blocked` both mean "stops the operation"; `review_required`, `requires_review` and `review` all mean "a person must look first". Which spelling appears depends only on the vocabulary above.

### Request Validation Errors

FastAPI rejects malformed UUID path parameters, invalid query values, and invalid request bodies with `422 Unprocessable Entity`. These responses intentionally use FastAPI's validation envelope rather than the domain error envelope:

```json
{
  "detail": [
    {
      "loc": ["body", "field_name"],
      "msg": "Validation message.",
      "type": "validation_error_type"
    }
  ]
}
```

`loc` identifies the failing input location, `msg` is display-safe validation text, and `type` identifies the validation rule. The frontend must handle `422` separately and map `loc` to the relevant form field; it must not expect a migration-domain `code` field for this response.

### Domain-Wide Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | User's workspace role is below the minimum required for this route. `detail` is `InsufficientRoleDetail` (`code`, `message`, `required_role`, `current_role`), the same body as every other domain; see [Role refusals](./teams.md#role-refusals). |
| `INSUFFICIENT_PRIVILEGES` | 403 | Database connection role lacks DDL privileges. |
| `READ_ONLY_CONNECTION` | 403 | Applying, rolling back or batch-applying on a connection whose role cannot write (standby, read-only session default, or no write privileges), or can change rows but cannot create objects in the connection's schema. Creating and stacking migrations is not refused. |
| `ACCESS_UNVERIFIED` | 403 | The same operations while write access has not been verified yet. Retryable. |
| `APPLY_LOCK_CONTENTION` | 409 | Another migration operation is in progress for this connection. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found in this workspace. |
| `SERIES_OPERATION_LOCK_CONTENTION` | 409 | Another series operation (rebase, merge) is in progress. |
| `STALE_IDEMPOTENCY_KEY` | 409 | Idempotency key has expired or the transition was already completed. |
| `CONCURRENT_STATE_TRANSITION_CONFLICT` | 409 | Another concurrent operation is in progress on this resource, or the resource is in a terminal state. |

### Confirmation tokens

A destructive or security-sensitive migration needs explicit confirmation before it runs. Apply, apply-all, rollback, rollback-to, rewind-apply and promotion apply all take the same pair, `confirmed` and `confirm_token`, and the token is only ever issued by the server:

1. A call that needs confirmation and has no valid token is refused with `409` `CONFIRMATION_REQUIRED` (on promotion apply, `PROMOTION_ENVIRONMENT_POLICY_CONFIRMATION_REQUIRED`). `detail.warnings` holds a `CONFIRMATION_CHALLENGE` entry: `{"code": "CONFIRMATION_CHALLENGE", "confirm_token": "...", "expires_in_seconds": 600}`.
2. Show the confirm dialog. On confirm, repeat the call with `confirmed: true` and that `confirm_token`.
3. The token is single-use, expires after `expires_in_seconds`, and works only for the same user, connection and set of migrations it was issued for. Once spent, each migration it covered stays confirmed, so a later retry (after a lock contention, say) needs no new token.

The schema-change answer that registers a migration (`CONFIRMATION_CHALLENGE` in its `warnings`) issues the same kind of token; a token from either place works. When the token store is unreachable the refusal carries no `CONFIRMATION_CHALLENGE`; retry the call a moment later to get one.

Apply-all and promotion apply ask once for the whole set. The refusal names how many migrations need confirming (`message`, and the `RISK_LEVEL` warnings), and its single token confirms all of them: one confirm dialog, one retry. The token fits only that exact set, so if the pending migrations change in between, the retry is refused with a fresh token for the new set. Confirmation is checked last, after review, backup and apply windows, as on a single apply, and a refusal changes nothing. A promoted migration is confirmed on the target in its own right: the confirmation given when it ran on the source does not carry over.

Every migration is classified by risk when it is created, whichever route created it, so a hand-written, AI, diff, auto or rewind migration that drops objects needs confirmation like a visual one. Rewind-apply checks the token before it writes the compensating migration: a refused rewind leaves no record behind, and the token from the refusal fits the retry.

---

## GET /{connection_id}

List all migrations for a connection, returning timeline rows with frontend-filterable facets including series membership, governance status, conflict state, and apply-lease awareness.

### Frontend intent

Call this route to populate the migration timeline view. Use the response fields `status`, `derived_status`, `is_active_series`, `is_archived_series`, `actor_kind`, `is_external_capture`, and `provenance` for client-side filtering. Do not request backend query variants for team-member filtering or archived-series toggling — filter locally using the returned facets. Use the `table_name` query parameter (not client-side `up_sql` scanning) to scope the timeline to migrations affecting a specific table.

### Authentication

Bearer token required. Minimum workspace role: **viewer**. Share-link guests with workspace access are allowed.

### Request

Query parameters:

| Parameter | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `applied` | boolean | No | — | Filter by applied state. Omit to return all. |
| `limit` | integer | No | 1–500, default 100 | Page size. |
| `offset` | integer | No | >= 0, default 0 | Pagination offset. |
| `table_name` | string | No | — | Filter to migrations that affect this table. Matched against each migration's structured `affected_objects` metadata, with a best-effort SQL-scan fallback for legacy records that predate structured metadata. **`limit`/`offset` are applied after this filter**, not pushed into the underlying query — pagination is over the filtered result set. |

```
GET /migrations/{connection_id}?applied=false&limit=50&offset=0
GET /migrations/{connection_id}?table_name=orders&limit=20
```

### Response

Status: `200`

Returns a JSON array of `MigrationResponse` objects.

```json
[
  {
    "id": "uuid",
    "parent_id": "uuid | null",
    "series_id": "uuid | null",
    "series_name": "main",
    "series_status": "active",
    "active_series_id": "uuid",
    "is_active_series": true,
    "is_archived_series": false,
    "connection_id": "uuid",
    "version": "20250115_103000",
    "label": "add_users_table",
    "checksum": "sha256:abc123",
    "up_sql": "CREATE TABLE users (id UUID PRIMARY KEY);",
    "down_sql": "DROP TABLE users;",
    "applied": false,
    "applied_at": null,
    "rolled_back_at": null,
    "error": null,
    "order_index": 1,
    "generated_by": "manual",
    "syntax_valid": true,
    "has_conflict": false,
    "status": "pending",
    "derived_status": "pending",
    "execution_status": "pending",
    "pending_predecessor_count": 0,
    "apply_lease_state": null,
    "risk_level": null,
    "requires_confirmation": false,
    "approval_status": null,
    "force_apply_allowed": false,
    "created_at": "2025-01-15T10:30:00"
  }
]
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Stable migration identifier. |
| `parent_id` | UUID or null | Parent migration in the linked list. Null for first in series. |
| `series_id` | UUID or null | Series (branch) this migration belongs to. |
| `is_active_series` | boolean | True if this migration belongs to the currently active series. |
| `is_archived_series` | boolean | True if the migration's series is archived, merged, or abandoned. |
| `status` | string | Derived status with schema-change overrides (e.g. `needs-review`). Use for display. |
| `derived_status` | string | Raw derived status without overrides. |
| `execution_status` | enum | One of: `pending`, `applied`, `failed`, `skipped`, `superseded`. |
| `pending_predecessor_count` | integer | Number of earlier pending migrations in the same series. |
| `apply_lease_state` | object or null | Current apply lock state for this connection: `applying`, `migration_id`, `migration_version`, `started_at`, `user_id`, `is_current_migration`, and `task_id` (the background job running it, the `task_id` an `async_apply` `202` returned; null when the apply runs inside its request). |
| `version` | string | Unique version identifier (timestamp-based). |
| `label` | string | Human-readable label. |
| `up_sql` | string | Forward migration SQL. |
| `down_sql` | string or null | Rollback SQL. Null if no rollback defined. |
| `applied` | boolean | Whether the migration has been applied. |
| `order_index` | integer | Backend-assigned execution order. |
| `generated_by` | string | How created: `manual`, `diff`, `ai`, `auto`, `restore`, `promotion`, `baseline`, `rewind`, `query_editor`. |
| `syntax_valid` | boolean or null | SQL syntax validation result. Null if not yet validated. |
| `has_conflict` | boolean | Whether the migration has unresolved conflicts. |
| `risk_level` | string or null | Risk assessment: `safe`, `normal`, `risky`, `destructive`, `security_sensitive`, in ascending order of severity. |
| `requires_confirmation` | boolean | Whether explicit confirmation is required before apply. |
| `approval_status` | string or null | Governance approval status. |
| `force_apply_allowed` | boolean | Whether force-apply is permitted per governance policy. |
| `reversibility` | enum | `reversible`, `snapshot_required` or `irreversible`. `snapshot_required`: the change has no rollback SQL by design (it drops or rewrites data), so the way back is restoring a backup taken before it. Judged from the record alone, by the same checks rollback runs. |
| `rollback_blocker` | string or null | Why rollback refuses the record: `BASELINE_ROLLBACK_FORBIDDEN`, `ROLLBACK_BLOCKED_BY_BASELINE` (on a rollback-to preview, when a later baseline in the chain freezes this record's history), `DRIFT_CAPTURE_ROLLBACK_BARRIER`, `DOWN_SQL_MISSING`, `RESTORE_RECORD` or `INVALID_MIGRATION_SQL`. Null when it can be undone; ordering and governance can still block a rollback. |

### Backend behavior

- Validates connection ownership within the workspace.
- Loads migrations with optional `applied` filter.
- When `table_name` is supplied: filters against each record's structured `affected_objects` metadata (falling back to a SQL-scan of `up_sql` for legacy records without structured metadata), then applies `limit`/`offset` to the filtered set.
- When `table_name` is omitted: applies `limit`/`offset` directly in the query, as before.
- Enriches each record with derived status, apply-lease awareness, pending predecessor counts, series context, and governance summaries.

### Frontend behavior

- Use `status` (not `derived_status`) for display — it includes schema-change overrides.
- Gate rollback buttons on `reversibility == "reversible"`, and show `rollback_blocker` as the reason otherwise. For `snapshot_required`, point to backup restore.
- Use `is_active_series` and `is_archived_series` to filter the timeline by branch.
- Use `pending_predecessor_count` to show ordering dependencies.
- Refetch after any apply, rollback, resolve, or delete operation.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `403` | Insufficient workspace role. |
| `404` | Connection not found in this workspace. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

This route defines no route-specific machine-readable error code. On `403`, handle the domain-wide `INSUFFICIENT_ROLE` code when it is present; on `404`, branch on the HTTP status because this route returns a simple FastAPI `detail` string for an unknown connection.

---

## GET /{connection_id}/apply-status

Check whether a migration is currently being applied on this connection.

### Frontend intent

Call this route on page load, on window focus and after a socket reconnect to show an "apply in progress" indicator. When `applying` is true, disable apply/rollback buttons. Do not poll on a timer: the workspace socket sends `migration_apply_started`, `migration_applied`, `migration_failed` and `migration_rolled_back`.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

No request body. Path parameter only.

### Response

Status: `200`

```json
{
  "applying": true,
  "migration_id": "uuid",
  "migration_version": "20250115_103000",
  "started_at": "2025-01-15T10:30:00",
  "user_id": "uuid"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `applying` | boolean | True if a migration is currently being applied. |
| `migration_id` | string or null | ID of the migration being applied. Null when idle. |
| `migration_version` | string or null | Version string of the active migration. |
| `started_at` | string or null | ISO 8601 timestamp when apply started. |
| `user_id` | string or null | Who initiated the apply. |

### Backend behavior

- Validates connection ownership within the workspace.
- Reads the current apply lease from Redis.

### Frontend behavior

- When `applying` is true, disable all apply and rollback controls.
- When `applying` transitions to false, refetch the migration list.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `403` | Insufficient workspace role. |
| `404` | Connection not found in this workspace. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

This route defines no route-specific machine-readable error code. On `403`, handle the domain-wide `INSUFFICIENT_ROLE` code when it is present; on `404`, branch on the HTTP status because this route returns a simple FastAPI `detail` string for a missing scoped resource.

---

## POST /{connection_id}/validate

Validate migration SQL syntax against the target database without creating or applying anything.

### Frontend intent

Call when the user clicks "Validate" in the SQL editor. On `syntax_valid: true`, enable the "Create" button. On `syntax_valid: false`, show `validation_error` inline.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `up_sql` | string | Yes | Min 1 character | The SQL to validate. |

```json
{
  "up_sql": "CREATE TABLE users (id UUID PRIMARY KEY);"
}
```

### Response

Status: `200`

```json
{
  "syntax_valid": true,
  "validation_error": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `syntax_valid` | boolean | Whether the SQL passed syntax validation. |
| `validation_error` | string or null | Error message. Null when valid. |

### Backend behavior

- Validates connection ownership within the workspace.
- Parses the SQL via PostgreSQL AST (`pglast`) first, rejecting empty SQL, syntax errors, and explicit transaction control statements (`BEGIN`/`COMMIT`/`ROLLBACK`/`SAVEPOINT`) before acquiring a target DB connection.
- Runs transactional statements one by one inside a rolled-back dry-run transaction with `lock_timeout=2s` and `statement_timeout=5s`. Non-transactional DDL (`CONCURRENTLY`, `VACUUM`, `CLUSTER`, `ALTER SYSTEM`, tablespace/database DDL) must be the only statement in its migration; it is validated by AST and not dry-run. A script that mixes it with other statements is rejected (`syntax_valid: false`).

### Frontend behavior

- Display `validation_error` inline next to the SQL editor on failure.
- Gate the "Create Migration" button on `syntax_valid: true`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Validation completed (check `syntax_valid` for result). |
| `403` | Insufficient workspace role. |
| `404` | Connection not found in this workspace. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

This route defines no route-specific machine-readable error code. On `403`, handle the domain-wide `INSUFFICIENT_ROLE` code when it is present; on `404`, branch on the HTTP status because this route returns a simple FastAPI `detail` string for a missing scoped resource.

---

## GET /{connection_id}/conflicts

Get a consolidated conflict analysis for all pending migrations on this connection.

### Frontend intent

Call to populate a conflict overview panel. When `conflicted_count` is zero, show "No conflicts". When conflicts exist, render each with resolution options.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

No request body. Path parameter only.

### Response

Status: `200`

```json
{
  "pending_count": 5,
  "conflicted_count": 2,
  "has_divergent_heads": false,
  "divergent_head_versions": [],
  "conflicts": [
    {
      "migration_id": "uuid",
      "migration_version": "20250115_103000",
      "migration_label": "add_users_table",
      "code": "SAME_TABLE_PENDING_CHANGE",
      "severity": "review_required",
      "message": "Both migrations modify table 'users'"
    }
  ],
  "resolution_options": ["accept", "rebase", "skip", "squash"],
  "summary": "2 of 5 pending migration(s) have conflicts."
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `pending_count` | integer | Total pending migrations in the active series. |
| `conflicted_count` | integer | Migrations with unresolved conflicts. |
| `has_divergent_heads` | boolean | True if the chain has divergent heads. |
| `conflicts` | array | Each conflict includes migration identity and conflict details. |
| `resolution_options` | string array | Available strategies. Empty when no conflicts. |
| `summary` | string | Human-readable summary for display. |

### Backend behavior

- Loads all pending migrations in the active series.
- Filters to conflicted migrations and extracts conflict details.
- Checks for divergent heads in the migration chain.

### Frontend behavior

- Use `conflicted_count` for a badge on the conflicts tab.
- Use `resolution_options` to populate the strategy dropdown.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `403` | Insufficient workspace role. |
| `404` | Connection not found in this workspace. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

This route defines no route-specific machine-readable error code. On `403`, handle the domain-wide `INSUFFICIENT_ROLE` code when it is present; on `404`, branch on the HTTP status because this route returns a simple FastAPI `detail` string for a missing scoped resource.

---

## POST /{connection_id}

Create a new migration record. The backend assigns ordering, validates SQL, runs conflict detection, and computes risk analysis. Conflicted migrations are still created but apply is blocked.

### Frontend intent

Call when the user submits the "Create Migration" form. On 201, show the migration with its conflict and risk state. If `has_conflict` is true, prompt the user to resolve before applying.

### Authentication

Bearer token required. Minimum workspace role: **editor**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `label` | string | Yes | 1–255 chars | Human-readable migration label. |
| `up_sql` | string | Yes | Min 1 char | Forward migration SQL. |
| `down_sql` | string or null | No | — | Rollback SQL. Omitting disables rollback. Checked when the migration is created: SQL that could never run (unparseable, transaction control, or non-transactional DDL mixed with other statements) is refused with `400 INVALID_ROLLBACK_SQL`. |
| `generated_by` | string | No | One of: `manual`, `diff`, `ai`. Default: `manual` | Other values reserved for internal services. |
| `skip_validation` | boolean | No | Default: `false` | Deprecated compatibility field. Sending `true` is rejected with `MIGRATION_SAFETY_CHECKS_REQUIRED` — HTTP-created migrations must always validate SQL. |
| `skip_conflict_check` | boolean | No | Default: `false` | Deprecated compatibility field. Sending `true` is rejected with `MIGRATION_SAFETY_CHECKS_REQUIRED` — HTTP-created migrations must always run conflict detection. |

```json
{
  "label": "add_users_table",
  "up_sql": "CREATE TABLE users (id UUID PRIMARY KEY, email TEXT NOT NULL UNIQUE);",
  "down_sql": "DROP TABLE users;",
  "generated_by": "manual"
}
```

### Response

Status: `201`

Returns a `MigrationResponse` object.

```json
{
  "id": "uuid",
  "connection_id": "uuid",
  "version": "20250115_103000",
  "label": "add_users_table",
  "applied": false,
  "order_index": 3,
  "syntax_valid": true,
  "has_conflict": false,
  "conflict_report": null,
  "risk_level": "normal",
  "affected_objects": [{"type": "table", "schema_name": "public", "name": "users", "operation": "create"}],
  "requires_confirmation": false,
  "status": "pending",
  "created_at": "2025-01-15T10:30:00"
}
```

### Backend behavior

- Rejects `generated_by` values other than `manual`, `diff`, `ai` with code `UNSUPPORTED_GENERATED_BY`.
- Rejects `skip_validation: true` or `skip_conflict_check: true` with code `MIGRATION_SAFETY_CHECKS_REQUIRED`.
- Validates SQL syntax the same way as `POST /{connection_id}/validate`: AST parse first (empty SQL, syntax errors, `BEGIN`/`COMMIT`/`ROLLBACK`/`SAVEPOINT`, and non-transactional DDL mixed with other statements give `syntax_valid: false` with `validation_error`), then a bounded rolled-back dry-run on the live database.
- Runs conflict detection against pending migrations.
- Creates the record even if conflicts are detected — `has_conflict` blocks apply, not creation.
- Computes risk analysis (risk level, affected objects, extensions required). Raw SQL is classified per statement from its AST and the highest level wins. Statements the classifier does not recognise are `risky`, never `normal`, and unparseable SQL is `risky`. The per-statement rules are listed in the 2026-11-28 changelog entry below.
- `affected_objects` names the objects the SQL touches (tables, columns, indexes, extensions, functions, enums, ...). Only SQL in which no object can be named records the single `{"type": "sql", "operation": "raw_sql"}` placeholder. Because extensions are named, applying a raw-SQL `CREATE EXTENSION` or `DROP EXTENSION` refreshes the connection's stored extension capabilities and emits `connection_capabilities_changed`, as the extensions routes do.
- Schema-changing SQL run in the query editor lands here too, registered with `generated_by: "query_editor"` and `source_action: "query_editor_sql"` (see [Query: Schema changes](./query.md#schema-changes)). Such a migration always asks for confirmation before it is applied, whatever its risk level. Resending the same SQL from the editor while its migration has not run picks that migration up instead of registering another; once it has applied or failed, the same SQL registers a new one.
- Works on a read-only connection: creating a migration only records SQL and reads the schema. The write gate runs when the migration is applied.

### Frontend behavior

- On 201, check `has_conflict`. If true, show conflict resolution UI and disable "Apply".
- Check `risk_level` and `requires_confirmation` for risk warnings.
- Refetch the migration list after creation.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Migration created. |
| `400` | Invalid `generated_by`, safety bypass flags, or SQL validation failure. |
| `403` | Insufficient workspace role or database role is read-only. |
| `404` | Connection not found. |
| `422` | Request body validation failed. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `UNSUPPORTED_GENERATED_BY` | 400 | `generated_by` is not `manual`, `diff`, or `ai`. |
| `MIGRATION_SAFETY_CHECKS_REQUIRED` | 400 | `skip_validation` or `skip_conflict_check` was `true`. |
| `INVALID_ROLLBACK_SQL` | 400 | `down_sql` could never run. Nothing was created. The same code is a `200` blocked result, not an HTTP error, on the schema-editor preview surface — see [Registry refusals](./schema-editor.md#registry-refusals-http-200) — because the registry answers refusals in the response body there. Switch on the code, not the HTTP status, when handling rollback SQL that could never run. |

---

## GET /{connection_id}/{migration_id}

Retrieve a single migration enriched with apply-lease state, governance summary, series context, and predecessor count.

### Frontend intent

Call to populate the migration detail view. Use governance fields to determine which actions to enable, and `statements` to build the split dialog.

### Authentication

Bearer token required. Minimum workspace role: **viewer**. Share-link guests with workspace access are allowed.

### Request

No request body. Path parameters only.

### Response

Status: `200`

Returns a single `MigrationResponse` object (same shape as items in `GET /{connection_id}`), plus `statements`, which only this route fills (it is `null` in lists).

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "version": "20260620_01",
  "label": "Add audit events",
  "status": "applied",
  "up_sql": "CREATE TABLE audit_events (id UUID PRIMARY KEY, event TEXT);\nCREATE INDEX audit_events_event_idx ON audit_events (event);",
  "down_sql": "DROP TABLE audit_events;",
  "applied_at": "2026-06-20T12:00:00Z",
  "pending_predecessor_count": 0,
  "statements": [
    {"index": 0, "sql": "CREATE TABLE audit_events (id UUID PRIMARY KEY, event TEXT)"},
    {"index": 1, "sql": "CREATE INDEX audit_events_event_idx ON audit_events (event)"}
  ]
}
```

| Field | Type | Description |
| --- | --- | --- |
| `statements` | array or null | `up_sql` cut into statements by the server's SQL parser, in order. `index` is the number `split_groups[].statement_indexes` takes on `split` and on `resolve` with `strategy: "split"`; `sql` is the statement without its trailing semicolon. A semicolon inside a string or a `$$` body never ends a statement. Comments between statements are not kept. `null` when the parser cannot read the SQL: such a migration cannot be split (`split` answers `400` `INVALID_MIGRATION_SERIES_REQUEST`), so hide the split action. |

### Backend behavior

- Validates connection and migration ownership within the workspace.
- Enriches with apply lease, active series, predecessor count, and governance summaries.

### Frontend behavior

- Use `pending_predecessor_count` to show "waiting on N predecessors".
- Use governance fields to gate the apply button.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `403` | Insufficient workspace role. |
| `404` | Connection or migration not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

This route defines no route-specific machine-readable error code. On `403`, handle the domain-wide `INSUFFICIENT_ROLE` code when it is present; on `404`, branch on the HTTP status because this route returns a simple FastAPI `detail` string for a missing scoped resource.

---

## DELETE /{connection_id}/{migration_id}

Delete an unapplied migration. Applied migrations must be rolled back first. Rolled-back migrations are immutable history and cannot be deleted.

### Frontend intent

Call when the user confirms deletion. On 204, remove from the list and refetch. Never offer delete for rows with `rolled_back_at` set — show them as history.

### Authentication

Bearer token required. Minimum workspace role: **editor**.

### Request

No request body. Path parameters only.

### Response

Status: `204 No Content`

```txt
(empty body)
```

### Backend behavior

- Returns 400 if the migration is already applied.
- Returns 400 with `ROLLED_BACK_HISTORY_IMMUTABLE` if `rolled_back_at` is set — timeline history is append-only.
- Deletes the migration record. Approval requests/reviews/comments and force-audits cascade; governance events survive with `migration_id` nulled.

### Frontend behavior

- On 204, remove the migration from the local list and refetch.
- On 400, suggest rolling back before deleting. If `rolled_back_at` is set, explain history cannot be deleted.

### Status Codes

| Code | When |
| --- | --- |
| `204` | Deleted. |
| `400` | Migration is applied — must be rolled back before deletion. Rolled-back history is immutable. |
| `403` | Insufficient workspace role. |
| `404` | Connection or migration not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks editor role. |

---

## POST /{connection_id}/{migration_id}/apply

Apply a single migration against the target database. Acquires an apply lease to prevent concurrent applies.

### Frontend intent

Call when the user clicks "Apply". On success, update to applied status. On 409, inspect `detail.code` for the blocking reason.

### Authentication

Bearer token required. Minimum workspace role: **editor**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `force_apply` | boolean | No | Default: `false` | Override conflict and governance blocking. Requires `admin` API key scope when using an API key (`403` `API_KEY_SCOPE_INSUFFICIENT`) and a role in the policy's `force_apply_allowed_roles` (default `owner`, `admin`), checked before any work: otherwise `403` `INSUFFICIENT_ROLE` with `allowed_roles` set to that list; see [Role refusals](./teams.md#role-refusals). |
| `force_reason` | string or null | Conditional | 1–2000 chars, required when `force_apply=true` | Stored in audit history. |
| `confirmed` | boolean | No | Default: `false` | Required for destructive migrations. |
| `confirm_token` | string or null | No | 8–512 chars | Required with `confirmed` when the migration still needs confirming. Take it from the `CONFIRMATION_CHALLENGE` entry in `detail.warnings` of a `409` `CONFIRMATION_REQUIRED`, or of the schema-change answer that registered the migration. See [Confirmation tokens](#confirmation-tokens). |
| `backup_id` | UUID or null | No | — | Required when backup-before-apply policy applies. |
| `auto_backup` | boolean | No | Default: `false` | When true, automatically orchestrates snapshot-then-apply before running migration. |
| `async_apply` | boolean | No | Default: `false` | When true, queues execution in a background worker and returns `202`. Role, lease and governance gates run first, so a refusal is still a synchronous `409`. The deprecated `?async_apply=true` query flag is still honoured; either one queues. |
| `idempotency_key` | string or null | No | 8–160 chars | For safely retrying apply. |

```json
{
  "force_apply": false,
  "confirmed": true,
  "confirm_token": "abc12345",
  "idempotency_key": "apply-20250115-103000"
}
```

### Response

Status: `200`

Returns a `MigrationResponse` with `applied: true`.

### Backend behavior

- Checks governance rules (approval, apply windows, backup, confirmation) via `check_apply_governance_allowed`.
- Acquires an apply lease (TTL-based). Returns 409 with `APPLY_LOCK_CONTENTION` on contention.
- Runs inline external drift detection.
- Executes SQL against the target database inside one transaction with `lock_timeout=2s` and `statement_timeout=30s`. A migration whose only statement is non-transactional DDL (such as `CREATE INDEX CONCURRENTLY`) runs outside a transaction block with `lock_timeout=2s` and `statement_timeout` = `MIGRATION_NON_TRANSACTIONAL_STATEMENT_TIMEOUT_SECONDS` (default 30 minutes), and session timeouts are reset afterward. Prefer `async_apply=true` for these. If a concurrent index build fails, the INVALID index it leaves is dropped so a retry starts clean.
- On success: commits, clears lease, broadcasts WebSocket event, dispatches notification.
- On failure: broadcasts failure event, clears lease.

### Frontend behavior

- On 200, mark as applied, refetch timeline, invalidate schema caches.
- On 409 `CONFIRMATION_REQUIRED`, show the confirm dialog and retry with `confirmed: true` and the `confirm_token` from the `CONFIRMATION_CHALLENGE` warning.
- On 409, inspect `detail.code`: `APPLY_LOCK_CONTENTION`, `UNRESOLVED_CONFLICTS`, `PENDING_PREDECESSORS`, etc. A gate block's `detail` (`MigrationApplyBlockedDetail` in OpenAPI) has `status: "blocked"`, `code`, `message`, `pending_predecessor_count`, `conflicts`, `warnings`, `next_actions` (`{code, label}` objects) and `sql`, plus when they apply: `apply_lease_state` (who holds the lease, on `APPLY_LOCK_CONTENTION`), `next_window` (the next allowed window, on `OUTSIDE_APPLY_WINDOW`), `client_schema_epoch` and `current_schema_epoch`. `APPROVALS_UNSATISFIABLE` replaces `INSUFFICIENT_APPROVAL_COUNT` when the required approvals exceed the reviewers who could still give them (for example after members left); its `next_actions` is `update_governance_policy`. A drift gate failure instead carries the drift failure body (`terminal_state`, `message`, `conflict_report`, ...). Each entry in `conflict_report.conflicts` has `object` (`object_class`, `identity`), `external_operation`, `local_operation`, `resolution_required` and `resolution_hint`: plain text naming the object both sides changed and the next step (regenerate the pending migration against the live schema, or restore a backup taken before the outside change). Show `resolution_hint` when it is present.
- On 403, show insufficient-privileges message.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Applied synchronously and successfully. |
| `202` | Queued for background apply (when `async_apply=true`). Body: `{"status": "applying", "task_id": "...", "migration_id": "...", "message": "..."}`. `task_id` is the id the worker job runs under, and `apply_lease_state.task_id` shows it while the job holds the lease. |
| `400` | Validation failure. |
| `403` | Insufficient workspace role or database privileges. |
| `404` | Connection or migration not found. |
| `409` | Apply blocked. See `detail.code`. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `500` | Unexpected failure. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `APPLY_LOCK_CONTENTION` | 409 | Another apply in progress. |
| `UNRESOLVED_CONFLICTS` | 409 | Unresolved conflicts. |
| `PENDING_PREDECESSORS` | 409 | Earlier migrations must be applied first. |
| `PARENT_NOT_APPLIED` | 409 | Parent migration not applied. |
| `SYNTAX_VALIDATION_FAILED` | 409 | SQL syntax invalid. |
| `INVALID_MIGRATION_SQL` | 409 | `up_sql` cannot run as one unit: it holds transaction control (`BEGIN`/`COMMIT`/`ROLLBACK`/`SAVEPOINT`), cannot be parsed, or mixes non-transactional DDL (`CREATE INDEX CONCURRENTLY`, `VACUUM`, ...) with other statements. Refused before any SQL runs; split the non-transactional statement into its own migration. |
| `OUTSIDE_APPLY_WINDOW` | 409 | Migration apply is outside the required scheduled apply window. |
| `CONFIRMATION_REQUIRED` | 409 | A valid confirmation token is required for this migration (destructive or security-sensitive). `detail.warnings` carries a `CONFIRMATION_CHALLENGE` entry with a fresh `confirm_token` for the retry. |
| `BACKUP_REQUIRED` | 409 | A fresh backup is required before applying this migration per governance policy. |
| `STALE_IDEMPOTENCY_KEY` | 409 | Apply transition already completed for this idempotency key. |
| `INSUFFICIENT_PRIVILEGES` | 403 | Database role lacks DDL privileges. |
| `API_KEY_SCOPE_INSUFFICIENT` | 403 | API key lacks `admin` scope when `force_apply=true`. |
| `READ_ONLY_CONNECTION` | 403 | The connection's role cannot write. Refused before any SQL is sent or when the target database rejects the session as read-only. `detail` adds `hint`, `current_role` and `missing_privileges`. |
| `ACCESS_UNVERIFIED` | 403 | Write access has not been verified yet. Retry after the next scan or a refresh. |

---

## POST /{connection_id}/{migration_id}/rollback

Roll back an applied migration by executing its `down_sql`. Requires explicit intent plus governance parity with apply.

### Frontend intent

Call when the user confirms rollback in a dialog requiring a reason (min 10 chars). On success, update status back to pending. On 400/409, show the error.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `reason` | string | Yes | 10-2000 chars | Explicit intent for audit trail. |
| `confirmed` | boolean | No | Default: `false` | Required for destructive rollbacks. |
| `confirm_token` | string or null | No | 8-512 chars | Required with `confirmed`. |
| `backup_id` | UUID or null | No | — | A completed backup taken for this rollback. The backup stored on the migration from its apply does not count: it lacks every row written since. |
| `auto_backup` | boolean or null | No | Default: `null` | Take a full backup before the rollback runs. `null` means on when the `down_sql` is destructive (it drops or rewrites data); `false` opts out, which the backup policy may refuse with `BACKUP_REQUIRED`. Ignored when `backup_id` is given. |
| `idempotency_key` | string or null | No | 8-160 chars | For safely retrying rollback. |
| `force_rollback` | boolean | No | Default: `false` | Take the audited force path, as `force_apply` does on apply: approval and, when `force_apply_bypass_apply_windows` is set, the apply window are skipped; confirmation and backup still apply. Needs a role in `force_apply_allowed_roles` (else `403 INSUFFICIENT_ROLE`) and `emergency_force_apply_allowed` on the policy (else `409 FORCE_APPLY_DISABLED`). |
| `force_reason` | string or null | When `force_rollback` | 1-2000 chars, trimmed | Stored in force-apply audit history as `Rollback: <reason>`. Ignored without `force_rollback`. A missing or blank reason with `force_rollback=true` is refused with `409 FORCE_REASON_MISSING` by the service, before any lease, backup, or SQL runs (see Backend behavior). |

### Response

Status: `200`

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "version": "20260620_01",
  "label": "Add audit events",
  "status": "pending",
  "applied": false,
  "rolled_back_at": "2026-06-20T15:00:00Z"
}
```

Returns a `MigrationResponse` with `applied: false` and `rolled_back_at` populated.

### Backend behavior

- Requires `reason` (leading/trailing whitespace is trimmed first, then 10-2000 chars enforced — shape failures surface as `422`, not `400`); enforces approval, apply-window, backup, and confirmation governance.
- Approval, backup and apply-window governance use the risk of the `down_sql` about to run, not the migration's own risk: undoing a "create table" runs `DROP TABLE`, which is destructive. Confirmation stays bound to the migration's own challenge.
- Unless `backup_id` is given or `auto_backup` is `false`, takes a full backup first when the `down_sql` is destructive (or always, with `auto_backup: true`), and records it as `meta.rollback_backup_id`. If that backup fails, the rollback does not run (`503 AUTO_BACKUP_FAILED`). No backup is taken for a migration without `down_sql`, which is refused anyway.
- Rejects head-first ordering violations with `ROLLBACK_ORDER_VIOLATION` when a later migration is still applied. Ordering-check DB failures fail closed (`500`), never silent rollback.
- With `force_rollback`, the admin role check runs first and the force role check second, then it takes the force path through governance and records a force-apply audit (`GET /{connection_id}/force-audits`). Use it when an approval cannot come in time; it does not lift barriers such as `DRIFT_CAPTURE_ROLLBACK_BARRIER` or a missing `down_sql`.
- Empty force reason, one code: a missing or blank `force_reason` with `force_rollback=true` is refused with `409` `FORCE_REASON_MISSING` by the service, before any lease, backup, or SQL runs. The request model deliberately does not 422 it, so the HTTP and service layers report the one code for the one failure (plan task 32).
- Rejects with `DRIFT_CAPTURE_ROLLBACK_BARRIER` when the migration is itself a drift capture (`provenance: external`), or when a later applied migration is one. A capture records an outside change and has no `down_sql`, so the way back past it is a backup restore (`detail.next_actions: restore_backup`).
- Idempotent by `idempotency_key` (`migration_rollback` scope, keyed per requesting user).
- Acquires an apply lease. Returns 409 on contention.
- Executes `down_sql` the same way as apply: one transaction with `lock_timeout=2s` and `statement_timeout=30s`, or a standalone non-transactional statement with the longer non-transactional timeout.
- On success: updates record + schema epochs, invalidates caches, broadcasts `migration_rolled_back`.
- Returns 400 if the migration is not applied. A missing `down_sql`, a restore record, or a `down_sql` that cannot run as one unit (transaction control, unparseable, or non-transactional DDL mixed with other statements) answers `409` with `DOWN_SQL_MISSING`, `RESTORE_RECORD`, or `INVALID_MIGRATION_SQL`. Checked before any SQL runs.
- Returns 409 with `BASELINE_ROLLBACK_FORBIDDEN` if the migration is a baseline record. That code means the migration being rolled back *is* a baseline; `ROLLBACK_BLOCKED_BY_BASELINE` is the different case where a *later* applied migration in the same series is a baseline, so the history the caller asked to undo is frozen — roll back only to a target after the baseline, or restore a backup taken before it to go back further.

### Frontend behavior

- Gate the button on `status == applied AND reversibility == "reversible"`, and show `rollback_blocker` otherwise; collect `reason` first.
- On 200, mark as unapplied, refetch timeline, invalidate schema caches.
- On 400, show the error message.
- On 409 with `BASELINE_ROLLBACK_FORBIDDEN`, show "Baseline migrations cannot be rolled back" and suggest using the operator recovery flow.
- On 409 with `ROLLBACK_ORDER_VIOLATION`, prompt head-first rollback (`detail.next_actions: rollback_head_first`).
- On 409 with `DRIFT_CAPTURE_ROLLBACK_BARRIER`, explain that an outside change sits in the way and offer the backup restore flow (`restore_backup`).
- On 409 with `CONFIRMATION_REQUIRED`, prompt for a confirmation token (`provide_confirmation`); with `BACKUP_REQUIRED`, direct to fresh backup (`provide_backup`); with `STALE_IDEMPOTENCY_KEY`, `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST_HASH`, or `CONCURRENT_STATE_TRANSITION_CONFLICT`, retry with a new key (`retry_with_new_key`).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Rollback completed. |
| `400` | Not applied. (`reason` shape failures — missing, too short after trimming, oversized — are `422`.) |
| `403` | Insufficient workspace role or database privileges. |
| `404` | Connection or migration not found. |
| `409` | Rollback blocked. See `detail.code`. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `500` | Unexpected failure. |
| `503` | `AUTO_BACKUP_FAILED`: the pre-rollback backup failed or did not complete, so nothing ran. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `BASELINE_ROLLBACK_FORBIDDEN` | 409 | Cannot roll back a baseline migration. Use operator recovery flow instead. |
| `ROLLBACK_BLOCKED_BY_BASELINE` | 409 | A later applied migration in the same series is a baseline. History before a baseline is frozen and the baseline itself cannot be rolled back, so the rollback is refused. Roll back only to a target after the baseline, or restore a backup taken before it to go back further. |
| `ROLLBACK_BLOCKED_BY_DEPENDENTS` | 409 | The plain `DROP TABLE` undo met objects created after the migration ran (views, foreign keys from other tables). Nothing was dropped. Drop the dependent objects first and retry, or restore the pre-rollback backup instead. |
| `ROLLBACK_ORDER_VIOLATION` | 409 | A later migration in the same series is still applied — roll back head-first. |
| `DRIFT_CAPTURE_ROLLBACK_BARRIER` | 409 | The migration, or a later applied one, is a drift capture of an outside change. Restore a backup taken before that change. |
| `DOWN_SQL_MISSING` | 409 | The migration has no rollback SQL. Manual rollback required. |
| `RESTORE_RECORD` | 409 | The migration is an informational restore record with no executable SQL. It cannot be rolled back. |
| `INVALID_MIGRATION_SQL` | 409 | The migration's `down_sql` cannot run as one unit (transaction control, unparseable, or non-transactional DDL mixed with other statements). |
| `APPLY_LOCK_CONTENTION` | 409 | Another apply/rollback in progress. |
| `CONFIRMATION_REQUIRED` | 409 | Confirmation challenge required for this rollback. |
| `BACKUP_REQUIRED` | 409 | A fresh backup is required before rollback per governance policy. |
| `STALE_IDEMPOTENCY_KEY` | 409 | Rollback already completed for this idempotency key. |
| `AUTO_BACKUP_FAILED` | 503 | The backup taken before this rollback failed or did not complete, so the rollback did not run. Retry, or pass a `backup_id`. |
| `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST_HASH` | 409 | Idempotency key reused with different rollback parameters — retry with a new key. |
| `CONCURRENT_STATE_TRANSITION_CONFLICT` | 409 | Idempotency key is locked by an in-flight rollback — wait, then retry (with a new key if it persists). |
| `INSUFFICIENT_PRIVILEGES` | 403 | Database role lacks DDL privileges. |
| `READ_ONLY_CONNECTION` | 403 | The connection's role cannot write. Refused before any SQL is sent or when the target database rejects the session as read-only. |
| `ACCESS_UNVERIFIED` | 403 | Write access has not been verified yet. Retryable. |

---

## POST /{connection_id}/rollback-to/{target_migration_id}

Roll back all applied migrations after `target_migration_id` sequentially in reverse order (`order_index DESC`), one step at a time. Each `down_sql` runs alone — transactional steps in their own transaction, a lone non-transactional step (such as a `CREATE INDEX CONCURRENTLY` index rebuild) standalone — so the chain is not atomic: a step can fail after earlier steps already rolled back (see `ROLLBACK_TO_PARTIAL_FAILURE` below).

### Frontend intent

Call when an operator needs to revert back to a known-good migration milestone without manually executing multiple sequential rollback requests.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `reason` | string | Yes | 10-2000 chars | Explicit intent for audit trail. |
| `confirmed` | boolean | No | Default: `false` | Required when any rolled-back migration is destructive. |
| `confirm_token` | string or null | No | 8-512 chars | Required with `confirmed`. |
| `backup_id` | UUID or null | No | — | A completed backup taken for this rollback. Stored pre-apply backups do not count. |
| `auto_backup` | boolean or null | No | Default: `null` | As on single rollback, judged on the highest risk across the chain's `down_sql`. |
| `idempotency_key` | string or null | No | 8-160 chars | For safely retrying rollback-to. |
| `force_rollback` | boolean | No | Default: `false` | As on single rollback, for every step in the chain. |
| `force_reason` | string or null | When `force_rollback` | 1-2000 chars, trimmed | As on single rollback, including the empty-reason refusal (`409` `FORCE_REASON_MISSING` from the service). One force-apply audit row is written per step, after the lease is acquired and every step passes its gates and before any `down_sql` runs. |

### Response

Status: `200`

```json
[
  {
    "id": "4c4f3e6a-9f99-4b2b-be2a-3e4c6d8f0a12",
    "version": "20260620_02",
    "status": "pending",
    "applied": false,
    "rolled_back_at": "2026-06-20T15:10:00Z"
  },
  {
    "id": "3b3e2d5f-8e88-4a1a-ad19-2d3b5c7e9f01",
    "version": "20260620_01",
    "status": "pending",
    "applied": false,
    "rolled_back_at": "2026-06-20T15:10:01Z"
  }
]
```

Returns a list of `MigrationResponse` objects for all migrations that were rolled back in reverse order. Returns `[]` if `target_migration_id` is already the applied head.

### Backend behavior

- Validates that `target_migration_id` is currently applied.
- Selects all applied migrations on the connection with `order_index > target.order_index` in `order_index DESC` order.
- Validates that no migration in the chain is baseline or lacks `down_sql`. A baseline in the chain rejects with `409` (`ROLLBACK_BLOCKED_BY_BASELINE`) — history before a baseline is frozen; roll back only to a target after it, or restore a backup taken before it. If any migration lacks `down_sql`, rejects with `409` (`IRREVERSIBLE_CHAIN_MIGRATION`) before executing any SQL. A drift capture in the chain is named first, as `409 DRIFT_CAPTURE_ROLLBACK_BARRIER` (`next_actions: restore_backup`), before any governance gate.
- Governance uses the highest risk across the chain's `down_sql`. Unless `backup_id` is given or `auto_backup` is `false`, a full backup is taken first when that risk is destructive; a failed backup stops the rollback with `503 AUTO_BACKUP_FAILED`.
- Executes each `down_sql` alone, in chain order, the same way single rollback executes one `down_sql`: a transactional script in its own transaction with `lock_timeout=2s` and `statement_timeout=30s`, a lone non-transactional statement standalone with the longer non-transactional timeout. A dropped index therefore rebuilds with `CREATE INDEX CONCURRENTLY` and does not block writes to its table while the build runs. The lease is held for the whole loop, so no other apply/rollback can interleave between steps.
- Marks each record rolled back as soon as its step runs, and bumps schema epochs for the rolled-back records. On success every record in the chain is rolled back; on a mid-chain failure the steps already executed stay rolled back and the rest stay applied — see `ROLLBACK_TO_PARTIAL_FAILURE` below. Force audits are written one step at a time, just before that step runs, so a failure never leaves an audit for a step that did not run.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Rollback-to completed successfully. |
| `400` | Target migration not applied, or invalid parameters. |
| `403` | Insufficient workspace role or database privileges, or `READ_ONLY_CONNECTION` / `ACCESS_UNVERIFIED` when the connection cannot be written. |
| `404` | Connection or target migration not found. |
| `409` | `ROLLBACK_TO_NOT_ALLOWED` (policy keeps history forward-only), or rollback blocked by governance, baseline constraint, irreversible migration in chain, or a drift capture in chain (`DRIFT_CAPTURE_ROLLBACK_BARRIER`). `INVALID_MIGRATION_SQL` when a `down_sql` in the chain holds transaction control, cannot be parsed, or mixes non-transactional DDL with other statements. `ROLLBACK_TO_PARTIAL_FAILURE` when a step failed after earlier steps already rolled back — the response names the failed step, the steps already rolled back, and the steps still applied; retry with the same target to roll back the remainder. |
| `500` | Multi-step rollback execution failed. |
| `503` | `AUTO_BACKUP_FAILED`: the pre-rollback backup failed or did not complete, so nothing ran. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `TARGET_MIGRATION_NOT_FOUND` | 404 | Target migration not found on this connection. |
| `MIGRATION_REQUEST_INVALID` | 400 | Target migration is not applied, or the request failed validation; the reason is in `message`. |
| `ROLLBACK_TO_NOT_ALLOWED` | 409 | The policy keeps history forward-only (`rollback_to_allowed: false`). |
| `ROLLBACK_BLOCKED_BY_BASELINE` | 409 | A later applied migration in the same series is a baseline. History before a baseline is frozen and the baseline itself cannot be rolled back, so the rollback is refused. Roll back only to a target after the baseline, or restore a backup taken before it to go back further. (`BASELINE_ROLLBACK_FORBIDDEN` = rolling back a baseline itself, which only the single-rollback route can hit; it never occurs on rollback-to.) |
| `IRREVERSIBLE_CHAIN_MIGRATION` | 409 | A migration in the chain has no `down_sql`. Multi-step rollback cannot proceed. |
| `RESTORE_RECORD` | 409 | A migration in the chain is an informational restore record with no executable SQL. It cannot be rolled back. |
| `INVALID_MIGRATION_SQL` | 409 | A `down_sql` in the chain holds transaction control, cannot be parsed, or mixes non-transactional DDL with other statements. A lone non-transactional statement (such as a `CREATE INDEX CONCURRENTLY` index rebuild) is allowed — it runs standalone as its own step. |
| `ROLLBACK_TO_PARTIAL_FAILURE` | 409 | A step failed after earlier steps already rolled back. The steps already executed stay rolled back, the failed step stays applied with the error recorded on it, and the rest stay applied. Retry the rollback-to with the same target — only the steps still applied run. Next actions: `retry_rollback_to`, `restore_backup`. |
| `DRIFT_CAPTURE_ROLLBACK_BARRIER` | 409 | A drift capture sits in the chain. Restore a backup taken before that change. |
| `APPLY_LOCK_CONTENTION` | 409 | Another apply/rollback in progress. |
| `CONFIRMATION_REQUIRED` | 409 | Confirmation challenge required for this rollback-to. |
| `BACKUP_REQUIRED` | 409 | A fresh backup is required before rollback-to per governance policy. |
| `AUTO_BACKUP_FAILED` | 503 | The backup taken before this rollback-to failed or did not complete, so nothing ran. Retry, or pass a `backup_id`. |
| `STALE_IDEMPOTENCY_KEY` | 409 | Rollback-to already completed for this idempotency key. |
| `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST_HASH` | 409 | Idempotency key reused with different rollback-to parameters — retry with a new key. |
| `CONCURRENT_STATE_TRANSITION_CONFLICT` | 409 | Idempotency key is locked by an in-flight rollback-to — wait, then retry (with a new key if it persists). |
| `INSUFFICIENT_PRIVILEGES` | 403 | Database role lacks DDL privileges. |
| `READ_ONLY_CONNECTION` | 403 | The connection's role cannot write. |
| `ACCESS_UNVERIFIED` | 403 | Write access has not been verified yet. Retryable. |

---

## POST /{connection_id}/rewind-plan

Generate a forward-only compensating rewind plan from the current live head down to a target migration milestone without executing any mutations.

### Frontend intent

Call when a user wants to roll back a production database to a previous milestone, but the connection's governance policy requires append-only forward migrations (`generated_by="rewind"`). Use the returned SQL, reversibility status, and risk level to render the rewind preview modal.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

Body: `application/json`

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `target_migration_id` | UUID | Yes | Target migration milestone to rewind to. |

```json
{
  "target_migration_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90"
}
```

### Response

Status: `200`

```json
{
  "target_migration_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "live_head_migration_id": "4c4f3e6a-9f99-4b2b-be2a-3e4c6d8f0a12",
  "hops": 2,
  "requires_snapshot": true,
  "reversibility": "reversible",
  "migration_ids": [
    "4c4f3e6a-9f99-4b2b-be2a-3e4c6d8f0a12",
    "3b3e2d5f-8e88-4a1a-ad19-2d3b5c7e9f01"
  ],
  "versions": ["20260620_02", "20260620_01"],
  "sql": [
    "ALTER TABLE orders DROP COLUMN notes;",
    "DROP TABLE audit_events;"
  ],
  "combined_sql": "ALTER TABLE orders DROP COLUMN notes;\nDROP TABLE audit_events;",
  "risk_level": "destructive",
  "risk_reasons": ["Dropping table audit_events will cause permanent data loss."]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `target_migration_id` | UUID | Target milestone anchor. |
| `live_head_migration_id` | UUID | Current active head migration. |
| `hops` | integer | Number of migration steps being reversed. |
| `requires_snapshot` | boolean | True if a pre-apply backup is required. |
| `reversibility` | string | `"reversible"`, `"snapshot_required"`, or `"noop"`. |
| `migration_ids` | array of UUIDs | Migrations in reverse execution order. |
| `versions` | array of strings | Versions in reverse execution order. |
| `sql` | array of strings | Compensating SQL statements. |
| `combined_sql` | string | Full concatenated compensating DDL script. |
| `risk_level` | string | Risk severity level: `"safe"`, `"normal"`, `"risky"`, `"destructive"`, or `"security_sensitive"` (`"safe"` when `sql` is empty). |
| `risk_reasons` | array of strings | Identified risk factors. |

### Backend behavior

- Identifies current live head and walks migration parent pointers down to `target_migration_id`.
- Reconstructs inverted DDL operations without touching live tables.
- Evaluates destructive risk based on dropped tables/columns.
- A chain containing a lone non-transactional step (a `CREATE INDEX CONCURRENTLY` index rebuild) cannot be rewound: rewind runs the whole chain inside one transaction, so the plan is refused with `409` `REWIND_PLAN_BLOCKED` naming the step. Roll it back with rollback-to instead, which executes one step at a time.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Rewind plan generated successfully. |
| `400` | Target is not an ancestor of current live head. |
| `401` | Authentication required. |
| `403` | Insufficient role (viewer required). |
| `404` | Connection or target migration not found. |
| `409` | `REWIND_PLAN_BLOCKED`: The rewind plan is blocked; `message` names the blocker. |

---

## POST /{connection_id}/rewind-apply

Synthesize and apply a forward-only compensating migration (`generated_by="rewind"`) that executes the compensating DDL down to the target anchor, preserving append-only audit history.

### Frontend intent

Call when the user confirms the rewind plan in the preview modal. If `requires_snapshot` was true, the caller should pass `auto_backup: true` or supply a valid `backup_id`.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Body: `application/json`

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `target_migration_id` | UUID | Yes | Target migration milestone to rewind to. |
| `reason` | string | Yes | 10–2000 chars audit explanation. |
| `confirmed` | boolean | No | Default: `false`. Required for destructive compensating DDL. |
| `confirm_token` | string or null | No | Required with `confirmed`. |
| `auto_backup` | boolean | No | Default: `false`. Orchestrates snapshot before apply. |
| `backup_id` | UUID or null | No | Pre-existing backup ID if required. |
| `idempotency_key` | string or null | No | For safe retries. |

```json
{
  "target_migration_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "reason": "Reverting schema changes after incident INC-892",
  "confirmed": true,
  "confirm_token": "cf_01j7bc9k8e7a6b5c4d3e2f1a",
  "auto_backup": true
}
```

### Response

Status: `200`

```json
{
  "id": "5e5a4d3c-2b1a-0f9e-8d7c-6b5a4f3e2d1c",
  "version": "20260620_rewind_01",
  "label": "Rewind to 20260620_01",
  "status": "applied",
  "generated_by": "rewind",
  "applied_at": "2026-06-20T14:30:00Z"
}
```

Returns the applied `MigrationResponse` for the newly created forward compensating migration.

### Backend behavior

- Acquires connection operation lease.
- Classifies the compensating SQL by risk, like a hand-written migration, so the confirmation, review and backup gates apply to it. A rewind that drops objects is destructive: the first call is refused with `409` `CONFIRMATION_REQUIRED` and a `CONFIRMATION_CHALLENGE` token (see [Confirmation tokens](#confirmation-tokens)); retry with `confirmed: true` and that token.
- Optionally triggers pre-apply backup if `auto_backup` is true.
- Executes synthesized forward-compensating DDL in a transactional boundary.
- Appends new migration entry with `generated_by="rewind"` and records governance audit event. A refused call leaves no migration behind.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Compensating rewind migration applied successfully. |
| `400` | Invalid request parameters, or `MIGRATION_ALREADY_HEAD`. |
| `401` | Authentication required. |
| `403` | Caller lacks admin role, or `READ_ONLY_CONNECTION` / `ACCESS_UNVERIFIED` when the connection cannot be written. Refused before any record is created. |
| `404` | Connection or target migration not found. |
| `409` | `REWIND_PLAN_BLOCKED`, or an apply gate (`MigrationApplyBlockedDetail`): `CONFIRMATION_REQUIRED` with a `CONFIRMATION_CHALLENGE`, review, backup, apply window or lease contention. |

---

## POST /{connection_id}/rollback-to/{target_migration_id}/simulate

Simulate schema changes and estimate data loss for rolling back to a target migration milestone without modifying the database.

### Frontend intent

Call before initiating a multi-step rollback to show the user which relations will be dropped or modified and estimate data loss risks.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

Path parameters:
- `connection_id` (UUID)
- `target_migration_id` (UUID)

No request body or query parameters.

### Response

Status: `200`

```json
{
  "target_migration_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "live_head_migration_id": "4c4f3e6a-9f99-4b2b-be2a-3e4c6d8f0a12",
  "hops": 2,
  "requires_snapshot": true,
  "projection_complete": true,
  "data_loss_estimate": {
    "risk": "lossy",
    "snapshot_required_hops": 1,
    "estimated_rows_at_risk": null,
    "reason": "Row-level loss cannot be estimated from schema-only simulation."
  },
  "reason_codes": [],
  "projected_schema": {
    "calyph_schema_version": 2,
    "tables": {
      "orders": {
        "schema": "public",
        "kind": "table",
        "primary_key": [],
        "columns": [{"name": "id", "data_type": "uuid", "nullable": false, "default": null, "is_primary_key": true, "is_array": false, "element_type": null, "comment": null}],
        "indexes": [],
        "foreign_keys": [],
        "unique_constraints": [],
        "check_constraints": [],
        "rls": null,
        "policies": [],
        "grants": null,
        "row_count_estimate": null
      }
    }
  },
  "dropped_objects": ["audit_events", "orders.notes"],
  "restored_objects": []
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | Rollback simulation computed successfully. |
| `401` | Authentication required. |
| `403` | Insufficient role (viewer required). |
| `404` | `SERIES_NOT_FOUND`: no active series for the connection. |
| `409` | `REWIND_PLAN_BLOCKED`: the plan cannot be built, for example because the target migration is not an ancestor of the current head. `message` names the blocker. When migrations in the rollback-to chain cannot be undone, `detail.blockers` lists every one of them at once, newest first: `{migration_id, version, code, reversibility}`, where `code` is one of the `rollback_blocker` values on the migration object and `reversibility` is `snapshot_required` or `irreversible`. |

---

## POST /{connection_id}/rewind-plan/simulate

Simulate schema changes and estimate data loss for a compensating rewind plan without modifying the database.

### Frontend intent

Call to render projected table drops and data loss impact for a forward-compensating rewind plan.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

Body: `application/json`

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `target_migration_id` | UUID | Yes | Target migration milestone to rewind to. |

```json
{
  "target_migration_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90"
}
```

### Response

Status: `200`

```json
{
  "target_migration_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "live_head_migration_id": "4c4f3e6a-9f99-4b2b-be2a-3e4c6d8f0a12",
  "hops": 2,
  "requires_snapshot": true,
  "projection_complete": true,
  "data_loss_estimate": {
    "risk": "lossy",
    "snapshot_required_hops": 1,
    "estimated_rows_at_risk": null,
    "reason": "Row-level loss cannot be estimated from schema-only simulation."
  },
  "reason_codes": [],
  "projected_schema": {
    "calyph_schema_version": 2,
    "tables": {
      "orders": {
        "schema": "public",
        "kind": "table",
        "primary_key": [],
        "columns": [{"name": "id", "data_type": "uuid", "nullable": false, "default": null, "is_primary_key": true, "is_array": false, "element_type": null, "comment": null}],
        "indexes": [],
        "foreign_keys": [],
        "unique_constraints": [],
        "check_constraints": [],
        "rls": null,
        "policies": [],
        "grants": null,
        "row_count_estimate": null
      }
    }
  },
  "dropped_objects": ["audit_events", "orders.notes"],
  "restored_objects": []
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | Rewind simulation computed successfully. |
| `400` | Target migration is not an ancestor of head. |
| `401` | Authentication required. |
| `403` | Insufficient role (viewer required). |
| `404` | Connection or migration not found. |
| `409` | `REWIND_PLAN_BLOCKED`: The rewind plan is blocked; `message` names the blocker. |

---

## POST /{connection_id}/drift/adopt

Introspect uncaptured external schema changes on the live database and adopt them as a tracked migration record.

### Frontend intent

Call when a drift inspection warning detects untracked DDL executed out-of-band and the team decides to baseline/adopt the changes into the official migration DAG.

### Authentication

Bearer token required. Minimum workspace role: **editor**.

### Request

Body: `application/json`

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | string or null | No | Optional human-readable label for the adopted drift migration. |
| `custom_sql` | string or null | No | Optional custom DDL override representing the drift. |

```json
{
  "label": "Adopt external billing index created in emergency hotfix"
}
```

### Response

Status: `200`

```json
{
  "status": "adopted",
  "message": "Drift successfully adopted as migration record.",
  "drift_operations_count": 1,
  "migration": {
    "id": "6f6e5d4c-3b2a-1f0e-9d8c-7b6a5f4e3d2c",
    "version": "20260620_drift_01",
    "label": "Adopt external billing index",
    "status": "applied",
    "applied_at": "2026-06-20T14:45:00Z"
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `status` | string | `"adopted"` or `"no_drift"`. |
| `message` | string | Descriptive status message. |
| `drift_operations_count` | integer | Number of detected drift changes incorporated. |
| `migration` | object | Created migration record (null when no drift found). |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Drift evaluated and adopted if present. |
| `400` | Invalid request parameters or custom SQL syntax error. |
| `401` | Authentication required. |
| `403` | Insufficient role (editor required). |
| `404` | Connection not found. |
| `409` | Another schema migration or drift operation is already in progress for this connection. |

---

## POST /{connection_id}/{migration_id}/resolve

Resolve a conflict on a pending migration using a supported resolution strategy.

### Frontend intent

Call after the user selects a resolution strategy. On success, the migration has `has_conflict: false` and can be applied. For `split`, the response shape differs.

### Authentication

Bearer token required. Minimum workspace role: **editor**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `strategy` | string | Yes | One of: `accept`, `rebase`, `skip`, `squash`, `split`, `convert_to_rename` | Resolution strategy. |
| `target_migration_id` | UUID or null | Conditional | Required for `rebase` and `squash` | Target migration. |
| `comment` | string or null | No | 1–2000 chars | Optional comment. Required for high-risk resolutions. |
| `split_groups` | array or null | Conditional | Required for `split`. 2–100 groups. | Statement index groups. |
| `rename_suggestion_index` | integer | No | 0–100, default 0 | Suggestion index for `convert_to_rename`. |

```json
{
  "strategy": "accept",
  "comment": "Reviewed: safe to run sequentially."
}
```

### Response

Status: `200`

For `accept`, `rebase`, `skip`, `squash`, `convert_to_rename`: returns a `MigrationResponse` with `has_conflict: false`.

For `split`: returns a `SplitMigrationResponse` with `contract: "migration_split.v1"` and the new migration list.

### Backend behavior

- `accept`: clears `has_conflict` flag.
- `rebase`: moves migration after `target_migration_id`, shifts order indexes within the same series.
- `skip`: marks as applied without executing SQL.
- `squash`: merges SQL into target, supersedes source.
- `split`: splits into multiple migrations based on statement groups.
- `convert_to_rename`: generates a deterministic rename migration.

### Frontend behavior

- On 200 with standard response: clear conflict indicators, enable "Apply".
- On 200 with split response: replace original with new split migrations.
- Refetch migration list and conflict report after resolution.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Conflict resolved. |
| `400` | Invalid strategy, missing fields, or validation failure. |
| `403` | Insufficient workspace role. |
| `404` | Connection or migration not found. |
| `409` | Governance block prevents resolution. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

| Code | HTTP | `field` | `meta` | When |
| --- | --- | --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | — | — | The caller does not meet the editor workspace-role requirement. |
| `SERIES_OPERATION_LOCK_CONTENTION` | 409 | — | — | A concurrent rebase, squash, or rename-resolution operation holds the series-operation lease. |
| `IDEMPOTENCY_REPLAY_UNAVAILABLE` | 409 | — | — | A split request replay was found but its prior child migrations cannot be loaded. |

For malformed or invalid resolution inputs that return `400`, branch on the HTTP status because those failures use a simple FastAPI `detail` string. Handle `422` with the FastAPI validation envelope documented above.

---

## POST /{connection_id}/apply-all

Apply all pending migrations in the active series in order. Runs projected chain validation before applying.

### Frontend intent

Call when the user clicks "Apply All Pending". On success, update all to applied. On 409, inspect `detail.code`.

### Authentication

Bearer token required. Minimum workspace role: **editor**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `force_apply` | boolean | No | Default: `false` | Override blocking for the batch. Same role and API key scope check as single apply: requires `admin` API key scope (`403` `API_KEY_SCOPE_INSUFFICIENT`) and a role in `force_apply_allowed_roles` (`403` `INSUFFICIENT_ROLE`). |
| `force_reason` | string or null | Conditional | 1–2000 chars | Required when `force_apply=true`. |
| `confirmed` | boolean | No | Default: `false` | Required when any pending migration is destructive. |
| `confirm_token` | string or null | No | 8–512 chars | Required with `confirmed`. |
| `backup_id` | UUID or null | No | — | Required when backup policy applies. |
| `auto_backup` | boolean | No | Default: `false` | When true, automatically orchestrates snapshot-then-apply before running migration batch. |
| `async_apply` | boolean | No | Default: `false` | When true, queues batch apply in background worker and returns 202 Accepted. |
| `idempotency_key` | string or null | No | 8–160 chars | For safely retrying the batch. Scoped per migration during execution: each item uses `sha256("{idempotency_key}:{migration_id}")` (64 hex chars), so a 160-char key never overflows storage. |

```json
{
  "force_apply": false,
  "confirmed": true,
  "confirm_token": "abc12345"
}
```

### Response

Status: `200`

Returns a JSON array of `MigrationResponse` objects for all applied migrations.

### Backend behavior

- Runs projected chain validation. Returns 409 with `PROJECTED_CHAIN_VALIDATION_FAILED` on hard errors. Confirmation, approval, backup and apply-window requirements are left to the governance gate that follows, whose refusal says how to clear them.
- Runs each pending migration's governance gate, then holds the set that needs confirmation to one token (see [Confirmation tokens](#confirmation-tokens)).
- Acquires a batch apply lease. Returns 409 with `APPLY_LOCK_CONTENTION` on contention.
- Applies each migration in order with inline drift detection.
- On failure in any migration: stops the batch, broadcasts failure event.
- Always releases the lease in a `finally` block.

### Frontend behavior

- On 200, update all returned migrations and refetch.
- On 409, show the blocking reason and resolution actions from `detail.next_actions`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | All pending applied synchronously. |
| `202` | Queued for background batch apply (when `async_apply=true`). Body: `{"status": "applying", "task_id": "...", "count": 3, "message": "..."}`. `task_id` is the id the worker job runs under, and `apply_lease_state.task_id` shows it while the job holds the lease. |
| `400` | Validation failure. |
| `403` | Insufficient workspace role or database privileges. |
| `404` | Connection not found. |
| `409` | Apply blocked. See `detail.code`. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `500` | Unexpected failure. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `PROJECTED_CHAIN_VALIDATION_FAILED` | 409 | Projected chain validation detected hard errors. |
| `APPLY_LOCK_CONTENTION` | 409 | Another apply in progress. |
| `BATCH_GOVERNANCE_INPUT_REQUIRED` | 409 | One `backup_id` was sent for several migrations that each need their own backup: apply them one by one. |
| `OUTSIDE_APPLY_WINDOW` | 409 | Migration apply is outside the required scheduled apply window. |
| `CONFIRMATION_REQUIRED` | 409 | A valid confirmation token is required for a migration in the batch. |
| `BACKUP_REQUIRED` | 409 | A fresh backup is required before applying per governance policy. |
| `INVALID_MIGRATION_SQL` | 409 | `up_sql` cannot run as one unit: it holds transaction control (`BEGIN`/`COMMIT`/`ROLLBACK`/`SAVEPOINT`), cannot be parsed, or mixes non-transactional DDL (`CREATE INDEX CONCURRENTLY`, `VACUUM`, ...) with other statements. Refused before any SQL runs; split the non-transactional statement into its own migration. |
| `INSUFFICIENT_PRIVILEGES` | 403 | Database role lacks DDL privileges. |
| `API_KEY_SCOPE_INSUFFICIENT` | 403 | API key lacks `admin` scope when `force_apply=true`. |
| `READ_ONLY_CONNECTION` | 403 | The connection's role cannot write. Refused before any SQL is sent or when the target database rejects the session as read-only. |
| `ACCESS_UNVERIFIED` | 403 | Write access has not been verified yet. Retry after the next scan or a refresh. |

---

## GET /{connection_id}/{migration_id}/export

Export a migration as an Alembic-compatible Python file.

### Frontend intent

Call when the user clicks "Export as Alembic". Trigger a browser download using the returned `filename` and `content`.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

No request body. Path parameters only.

### Response

Status: `200`

```json
{
  "filename": "20250115_103000_add_users_table.py",
  "content": "\"\"\"add_users_table\n\nRevision ID: ...\n\"\"\"\n\nfrom alembic import op\nimport sqlalchemy as sa\n\ndef upgrade():\n    op.execute('CREATE TABLE users ...')\n\ndef downgrade():\n    op.execute('DROP TABLE users;')\n"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `filename` | string | Suggested filename: `{version}_{label}.py`. |
| `content` | string | Full Alembic-compatible Python file content. |

### Backend behavior

- Generates an Alembic file using the migration's version, label, `up_sql`, and `down_sql`.

### Frontend behavior

- Use `filename` as download name, `content` as file body.
- Trigger browser file download via Blob URL.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Export generated. |
| `403` | Insufficient workspace role. |
| `404` | Connection or migration not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

This route defines no route-specific machine-readable error code. On `403`, handle the domain-wide `INSUFFICIENT_ROLE` code when it is present; on `404`, branch on the HTTP status because this route returns a simple FastAPI `detail` string for a missing scoped resource.

---

## POST /{connection_id}/{migration_id}/approval-requests

Create an approval request for a migration. Idempotent by `idempotency_key`; commits the request, governance event, and notification outbox entry in a single transaction.

### Frontend intent

Call this route when the user clicks "Request Approval" on a pending migration that requires review. On 201, show the approval status panel with reviewer list and pending state. On 409, show the conflict reason (e.g. migration not found, approval already exists). Retain the `idempotency_key` in local state so retries are safe.

### Authentication

Bearer token required. Requires **editor** workspace role or above. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | Yes | 8-160 characters | Durable idempotency key for safe retries. |
| `reason` | string | Yes | 1-2000 characters | Explanation for why approval is requested. |
| `expires_at` | ISO 8601 datetime | No | Valid datetime or null | Expiration time for the approval request. Null means no expiry. |
| `backup_id` | UUID | No | Valid UUID or null | Reference to a backup taken before requesting approval. |
| `requested_reviewer_ids` | list of UUID | No | Max 50 entries, no duplicates | Explicit reviewer list. If empty, all eligible reviewers are notified. |

```json
{
  "idempotency_key": "req-approval-abc123",
  "reason": "Adding index to users table for query performance",
  "expires_at": "2026-07-01T00:00:00+00:00",
  "backup_id": null,
  "requested_reviewer_ids": []
}
```

### Response

Status: `201`

Returns an `ApprovalRequestResponse` with the newly created request, including reviewer decisions (initially empty).

```json
{
  "id": "UUID",
  "workspace_id": "UUID",
  "connection_id": "UUID",
  "migration_id": "UUID",
  "status": "pending",
  "risk_level": "normal",
  "reason": "Adding index to users table for query performance",
  "required_approvals": 1,
  "received_approvals": 0,
  "created_by": "UUID",
  "backup_id": null,
  "expires_at": "2026-07-01T00:00:00+00:00",
  "created_at": "2026-06-28T12:00:00+00:00",
  "updated_at": "2026-06-28T12:00:00+00:00",
  "reviewers": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Stable approval request identifier. |
| `status` | string | One of: `pending`, `approved`, `rejected`, `cancelled`, `expired`. |
| `risk_level` | string | One of: `safe`, `normal`, `risky`, `destructive`, `security_sensitive`. Derived from the migration's schema change analysis. |
| `required_approvals` | integer | Number of approvals needed, derived from the governance policy for this risk level. |
| `received_approvals` | integer | Number of approvals received so far. |
| `reviewers` | list | List of reviewer decision objects (empty initially). |

### Backend behavior

- Validates the connection belongs to the workspace.
- Validates the caller has at least editor role.
- Resolves the governance policy to determine `required_approvals` based on the migration's risk level.
- Creates the approval request, emits a governance event, and enqueues notification outbox entries in one atomic transaction.
- Idempotent: replaying the same `idempotency_key` returns the original response without side effects.

### Frontend behavior

- On 201, transition the migration card to "Pending Approval" state and show the reviewer panel.
- Store the `idempotency_key` locally for retry safety.
- Poll or listen for approval status changes via the approval-status endpoint.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Approval request created. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection or migration not found. |
| `409` | Migration state conflict (e.g. already has an active approval request). |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

```json
{
  "detail": {
    "error": "Human-readable message.",
    "code": "MIGRATION_NOT_FOUND",
    "detail": null,
    "request_id": "UUID"
  }
}
```

| Code | HTTP | When |
| --- | --- | --- |
| `MIGRATION_NOT_FOUND` | 404 | Migration does not exist for this connection. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found in workspace. |
| `APPROVAL_NOT_REQUIRED` | 409 | This migration does not require an approval request under the effective governance policy. |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks editor role. |

---

## GET /{connection_id}/{migration_id}/approval-status

Get the current approval status for a specific migration. Returns whether approval is required, the current status, reviewer decisions, and expiration state.

### Frontend intent

Call this route to render the approval status badge and reviewer list on a migration detail view. Use it to determine whether the "Apply" button should be enabled or gated behind approval. Poll this endpoint after submitting an approval request or when expecting reviewer activity.

### Authentication

Bearer token required. Requires **viewer** workspace role or above. Share-link guests with workspace access are allowed.

### Request

No request body. Path parameters only.

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | Path parameter. |
| `migration_id` | UUID | Yes | Valid UUID | Path parameter. |

### Response

Status: `200`

```json
{
  "migration_id": "UUID",
  "approval_required": true,
  "status": "pending",
  "approval_request_id": "UUID",
  "required_approvals": 2,
  "received_approvals": 1,
  "reviewers": [
    {
      "id": "UUID",
      "reviewer_id": "UUID",
      "decision": "approved",
      "comment": "Looks good.",
      "created_at": "2026-06-28T13:00:00+00:00"
    }
  ],
  "rejection_reason": null,
  "expires_at": "2026-07-01T00:00:00+00:00"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `approval_required` | boolean | Whether the governance policy requires approval for this migration's risk level. |
| `status` | string | One of: `pending`, `approved`, `rejected`, `cancelled`, `expired`, `not_required`, `missing`. `not_required` means the policy does not require approval. `missing` means approval is required but no request has been created. |
| `approval_request_id` | UUID or null | The active approval request ID, if one exists. |
| `required_approvals` | integer | Total approvals needed (0 if not required). |
| `received_approvals` | integer | Approvals received so far. |
| `reviewers` | list | Reviewer decision objects with `id`, `reviewer_id`, `decision`, `comment`, `created_at`. |
| `rejection_reason` | string or null | Reason for rejection, if the request was rejected. |
| `expires_at` | datetime or null | Expiration timestamp of the approval request, if set. |

### Backend behavior

- Validates connection ownership and caller role.
- Resolves the governance policy to determine if approval is required for this migration's risk level.
- Looks up the latest approval request for this migration.
- Aggregates reviewer decisions and computes received approval count.

### Frontend behavior

- Use `approval_required` and `status` to determine whether to show approval gates on the apply button.
- When `status` is `missing`, show a "Request Approval" button.
- When `status` is `pending`, show reviewer progress (`received_approvals` / `required_approvals`).
- When `status` is `approved`, enable the apply button.
- When `status` is `rejected`, show the `rejection_reason` and offer "Request Again" option.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Approval status returned. |
| `403` | Insufficient role or share-link guest (for non-viewer access). |
| `404` | Connection or migration not found. |
| `409` | Migration state conflict. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `MIGRATION_NOT_FOUND` | 404 | Migration does not exist. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found in workspace. |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks viewer role. |

---

## POST /{connection_id}/{migration_id}/approval-reviews

Submit a review (approve or reject) for the active approval request on a migration. Idempotent by `idempotency_key`; commits the review, governance event, and notification outbox entry atomically.

### Frontend intent

Call this route when a reviewer clicks "Approve" or "Reject" on a migration approval request. On success, refresh the approval status panel. A rejection requires a comment explaining why.

### Authentication

Bearer token required. Requires **admin** workspace role or above. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | Yes | 8-160 characters | Durable idempotency key. |
| `decision` | string | Yes | `approved` or `rejected` | The reviewer's decision. |
| `comment` | string | Conditional | 1-4000 characters | Required when `decision` is `rejected`. Optional for approvals. Enforced by request-body validation — an omitted comment on a rejection never reaches the handler; it fails with `422` (see Status Codes), not a `409` governance error. |

```json
{
  "idempotency_key": "review-xyz-789",
  "decision": "approved",
  "comment": "Schema change looks safe. Index creation is non-blocking."
}
```

### Response

Status: `200`

Returns the updated `ApprovalStatusResponse` reflecting the new review state.

```json
{
  "migration_id": "UUID",
  "approval_required": true,
  "status": "approved",
  "approval_request_id": "UUID",
  "required_approvals": 1,
  "received_approvals": 1,
  "reviewers": [
    {
      "id": "UUID",
      "reviewer_id": "UUID",
      "decision": "approved",
      "comment": "Schema change looks safe.",
      "created_at": "2026-06-28T14:00:00+00:00"
    }
  ],
  "rejection_reason": null,
  "expires_at": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `status` | string | Transitions to `approved` when `received_approvals >= required_approvals`. Transitions to `rejected` on any rejection. |

### Backend behavior

- Validates connection ownership and caller has admin role.
- Finds the latest active (pending) approval request for the migration.
- Records the reviewer decision atomically with a governance event and outbox notification.
- Self-approval is controlled by the `self_approval_allowed` governance policy flag; if disallowed and the reviewer is the request creator, returns 409.
- Idempotent: replaying the same `idempotency_key` returns the original outcome.

### Frontend behavior

- On success, refresh the approval status panel.
- If `status` transitions to `approved`, enable the apply button.
- If `status` transitions to `rejected`, show the rejection reason and disable apply.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Review recorded. |
| `403` | Insufficient role, share-link guest, or self-approval forbidden. |
| `404` | Connection, migration, or approval request not found. |
| `409` | Approval already resolved, duplicate reviewer decision, or expired request. |
| `422` | Request body failed validation — most commonly a `rejected` decision submitted without `comment`. Uses FastAPI's default validation-error envelope (`{"detail": [{"type": "value_error", "msg": "Value error, comment is required when decision is rejected", ...}]}`), not the domain-wide error envelope. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `APPROVAL_ALREADY_RESOLVED` | 409 | Approval request is no longer pending. |
| `APPROVAL_REQUEST_NOT_FOUND` | 404 | No active approval request exists. |
| `SELF_APPROVAL_FORBIDDEN` | 409 | Reviewer is the same user who created the request and policy disallows it. Not raised in a one-member workspace: the sole member may review their own change, and the decision event records `solo_self_approval: true`. |
| `DUPLICATE_REVIEWER_DECISION` | 409 | This reviewer has already submitted a decision. |
| `EXPIRED_APPROVAL_REQUEST` | 409 | The approval request has expired. |
| `REVIEWER_REQUIRED` | 409 | A reviewer identity is required to submit a review. |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |

`REJECTION_COMMENT_REQUIRED` does not appear on this route: a rejection without a comment is rejected by Pydantic request validation before the handler runs, so it always surfaces as `422` (see Status Codes), never as this `409` code. The code exists only for internal (non-HTTP) callers of the governance service.

---

## POST /{connection_id}/{migration_id}/approval-cancel

Cancel the active approval request for a migration. Editors may withdraw a request they opened; admins and owners may cancel any. Idempotent; emits a cancellation event and notification outbox side effects.

### Frontend intent

Call this route when the user clicks "Cancel Request" on an active approval request. On success, the migration returns to an unapproved state and a new approval request can be created. Useful when the migration SQL has changed or the request is no longer needed.

### Authentication

Bearer token required. Requires **editor** workspace role or above. An editor may cancel only a request they opened (the requester withdrawing it); anyone else's request needs **admin** or above, otherwise `403` `INSUFFICIENT_ROLE` with `required_role: "admin"`. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | Yes | 8-160 characters | Durable idempotency key. |
| `reason` | string | Yes | 1-1000 characters | Reason for cancelling the approval request. |

```json
{
  "idempotency_key": "cancel-approval-def456",
  "reason": "Migration SQL was updated; need fresh review."
}
```

### Response

Status: `200`

Returns the updated `ApprovalStatusResponse` with `status: "cancelled"`.

```json
{
  "migration_id": "UUID",
  "approval_required": true,
  "status": "cancelled",
  "approval_request_id": "UUID",
  "required_approvals": 1,
  "received_approvals": 0,
  "reviewers": [],
  "rejection_reason": null,
  "expires_at": null
}
```

### Backend behavior

- Validates connection ownership and the editor floor; below admin, checks under the request's row lock that the caller opened it.
- Finds the latest active approval request and sets its status to `cancelled`.
- Emits a governance event and enqueues cancellation notifications atomically.
- Idempotent: replaying the same `idempotency_key` returns the original response.

### Frontend behavior

- On success, clear the approval status panel and show "Request Approval" button again.
- Refresh the migration detail to reflect the unapproved state.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Approval request cancelled. |
| `403` | Insufficient role, an editor cancelling someone else's request, or share-link guest. |
| `404` | Connection, migration, or approval request not found. |
| `409` | Migration state conflict (e.g. already resolved). |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `APPROVAL_REQUEST_NOT_FOUND` | 404 | No active approval request exists. |
| `APPROVAL_ALREADY_RESOLVED` | 409 | Approval request is already approved, rejected, or cancelled. |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |

---

## POST /{connection_id}/{migration_id}/approval-comments

Add a comment to the approval thread for a migration. Comments are tied to the active approval request and visible to all workspace members with viewer access.

### Frontend intent

Call this route when a user submits a comment in the approval discussion thread on a migration detail view. On 201, append the new comment to the local comment list.

### Authentication

Bearer token required. Requires **editor** workspace role or above. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | Yes | 8-160 characters | Durable idempotency key. |
| `comment` | string | Yes | 1-4000 characters | The comment text. |

```json
{
  "idempotency_key": "comment-ghi789",
  "comment": "Have we considered adding a partial index instead?"
}
```

### Response

Status: `201`

```json
{
  "id": "UUID",
  "workspace_id": "UUID",
  "connection_id": "UUID",
  "approval_request_id": "UUID",
  "migration_id": "UUID",
  "author_id": "UUID",
  "comment": "Have we considered adding a partial index instead?",
  "created_at": "2026-06-28T15:00:00+00:00"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Stable comment identifier. |
| `approval_request_id` | UUID | The approval request this comment is attached to. |
| `author_id` | UUID or null | The user who wrote the comment. |
| `comment` | string | The comment text. |
| `created_at` | datetime | When the comment was created. |

### Backend behavior

- Validates connection ownership and caller has editor role.
- Creates the comment and associates it with the active approval request for this migration.
- Idempotent by `idempotency_key`.

### Frontend behavior

- On 201, append the comment to the discussion thread without a full refetch.
- Show the author name and timestamp.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Comment created. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection, migration, or approval request not found. |
| `409` | Migration state conflict. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `APPROVAL_REQUEST_NOT_FOUND` | 404 | No active approval request exists for this migration. |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks editor role. |

---

## GET /{connection_id}/{migration_id}/approval-comments

List comments on the approval thread for a migration. Supports filtering by approval request, author, and pagination.

### Frontend intent

Call this route to load the approval discussion thread on a migration detail view. Supports sorting and pagination for long threads.

### Authentication

Bearer token required. Requires **viewer** workspace role or above. Share-link guests with workspace access are allowed.

### Request

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `approval_request_id` | UUID | No | Valid UUID | Filter comments to a specific approval request. |
| `author_id` | UUID | No | Valid UUID | Filter comments by author. |
| `sort_by` | string | No | `created_at` (default) | Sort field. |
| `sort_direction` | string | No | `asc` or `desc` (default `desc`) | Sort order. |
| `limit` | integer | No | 1-100, default 50 | Page size. |
| `offset` | integer | No | >= 0, default 0 | Pagination offset. |

### Response

Status: `200`

```json
{
  "items": [
    {
      "id": "UUID",
      "workspace_id": "UUID",
      "connection_id": "UUID",
      "approval_request_id": "UUID",
      "migration_id": "UUID",
      "author_id": "UUID",
      "comment": "Looks good to me.",
      "created_at": "2026-06-28T15:00:00+00:00"
    }
  ],
  "total": 3,
  "limit": 50,
  "offset": 0
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `items` | list | List of `ApprovalCommentResponse` objects. |
| `total` | integer | Total matching comments. |
| `limit` | integer | Applied page size. |
| `offset` | integer | Applied offset. |

### Backend behavior

- Validates connection ownership and caller role.
- Queries comments scoped to the workspace, connection, and migration.
- Applies optional filters (approval_request_id, author_id) and pagination.

### Frontend behavior

- Render comments in the discussion thread with author name and relative timestamp.
- Use `total`, `limit`, and `offset` for pagination controls.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Comments returned. |
| `403` | Insufficient role. |
| `404` | Connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | `field` | `meta` | When |
| --- | --- | --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | — | — | The caller does not meet this route's workspace-role requirement. |
| `CONNECTION_NOT_FOUND` | 404 | — | — | The connection is not in the active workspace. |

No additional route-specific machine-readable error code is emitted. Handle `422` with the FastAPI validation envelope documented above.

---

## GET /{connection_id}/approval-requests

List all approval requests for a connection. Supports filtering by status, risk level, migration, creator, expiry range, and pagination with sorting.

### Frontend intent

Call this route to render the approval dashboard or governance overview for a connection. Filter by `status=pending` to show requests awaiting review. Filter by `risk_level` to focus on high-risk migrations.

### Authentication

Bearer token required. Requires **viewer** workspace role or above. Share-link guests with workspace access are allowed.

### Request

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `status` | string | No | `pending`, `approved`, `rejected`, `cancelled`, `expired` | Filter by approval request status. |
| `risk_level` | string | No | `safe`, `normal`, `risky`, `destructive`, `security_sensitive` | Filter by migration risk level. |
| `migration_id` | UUID | No | Valid UUID | Filter to a specific migration. |
| `created_by` | UUID | No | Valid UUID | Filter by request creator. |
| `expires_before` | ISO 8601 datetime | No | Valid datetime | Filter to requests expiring before this time. |
| `expires_after` | ISO 8601 datetime | No | Valid datetime | Filter to requests expiring after this time. |
| `sort_by` | string | No | `created_at` (default), `updated_at`, `expires_at`, `status`, `risk_level` | Sort field. |
| `sort_direction` | string | No | `asc` or `desc` (default `desc`) | Sort order. |
| `limit` | integer | No | 1-100, default 50 | Page size. |
| `offset` | integer | No | >= 0, default 0 | Pagination offset. |

### Response

Status: `200`

```json
{
  "items": [
    {
      "id": "UUID",
      "workspace_id": "UUID",
      "connection_id": "UUID",
      "migration_id": "UUID",
      "status": "pending",
      "risk_level": "risky",
      "reason": "Dropping column from production table",
      "required_approvals": 2,
      "received_approvals": 1,
      "created_by": "UUID",
      "backup_id": "UUID",
      "expires_at": "2026-07-01T00:00:00+00:00",
      "created_at": "2026-06-28T12:00:00+00:00",
      "updated_at": "2026-06-28T14:00:00+00:00",
      "reviewers": [
        {
          "id": "UUID",
          "reviewer_id": "UUID",
          "decision": "approved",
          "comment": "Verified no downstream consumers.",
          "created_at": "2026-06-28T14:00:00+00:00"
        }
      ]
    }
  ],
  "total": 5,
  "limit": 50,
  "offset": 0
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `items` | list | List of `ApprovalRequestResponse` objects with embedded `reviewers`. |
| `total` | integer | Total matching requests. |
| `limit` | integer | Applied page size. |
| `offset` | integer | Applied offset. |

### Backend behavior

- Validates connection ownership and caller role.
- Queries approval requests scoped to the workspace and connection.
- Applies all optional filters and pagination.

### Frontend behavior

- Render the approval queue with status badges and reviewer progress.
- Use filters to power the approval dashboard facets.
- Use `total` for pagination controls.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Approval requests returned. |
| `403` | Insufficient role. |
| `404` | Connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | `field` | `meta` | When |
| --- | --- | --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | — | — | The caller does not meet this route's workspace-role requirement. |
| `CONNECTION_NOT_FOUND` | 404 | — | — | The connection is not in the active workspace. |

No additional route-specific machine-readable error code is emitted. Handle `422` with the FastAPI validation envelope documented above.

---

## GET /{connection_id}/apply-windows

List apply windows for a connection. Apply windows define the time ranges during which migrations of certain risk levels are allowed to be applied.

### Frontend intent

Call this route to render the "Apply Windows" settings panel. Shows all configured maintenance windows with their schedules, active status, and applicable risk levels.

### Authentication

Bearer token required. Requires **viewer** workspace role or above. Share-link guests with workspace access are allowed.

### Request

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `is_active` | boolean | No | `true` or `false` | Filter by active/inactive windows. |
| `risk_level` | string | No | `safe`, `normal`, `risky`, `destructive`, `security_sensitive` | Filter by applicable risk level. |
| `connection_scope` | string | No | `workspace`, `connection`, `all` (default `all`) | Filter by scope. `workspace` = windows that apply to all connections. `connection` = windows specific to this connection. |
| `sort_by` | string | No | `created_at` (default), `updated_at`, `name`, `timezone`, `is_active` | Sort field. |
| `sort_direction` | string | No | `asc` or `desc` (default `desc`) | Sort order. |
| `limit` | integer | No | 1-100, default 50 | Page size. |
| `offset` | integer | No | >= 0, default 0 | Pagination offset. |

### Response

Status: `200`

```json
{
  "items": [
    {
      "id": "UUID",
      "workspace_id": "UUID",
      "connection_id": "UUID | null",
      "name": "Weekday maintenance window",
      "timezone": "America/New_York",
      "days_of_week": [1, 2, 3, 4, 5],
      "start_time": "02:00:00",
      "end_time": "06:00:00",
      "applies_to_risk_levels": ["risky", "destructive"],
      "is_active": true,
      "created_by": "UUID",
      "created_at": "2026-06-01T12:00:00+00:00",
      "updated_at": "2026-06-01T12:00:00+00:00"
    }
  ],
  "total": 2,
  "limit": 50,
  "offset": 0
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Stable window identifier. |
| `connection_id` | UUID or null | Null for workspace-scoped windows. |
| `name` | string | Display name for the window. |
| `timezone` | string | IANA timezone name for schedule evaluation. |
| `days_of_week` | list of int | 0 = Monday through 6 = Sunday. |
| `start_time` | time string | Start of the window (HH:MM:SS). |
| `end_time` | time string | End of the window (HH:MM:SS). Must be distinct from `start_time` (supports overnight windows spanning midnight). |
| `applies_to_risk_levels` | list of string | Risk levels this window governs. Empty means all risk levels. |
| `is_active` | boolean | Whether this window is currently enforced. |

### Backend behavior

- Validates connection ownership and caller role.
- Queries windows scoped by workspace, connection, and optional filters.

### Frontend behavior

- Render windows as schedule cards with day/time visualization.
- Show active/inactive toggle state.
- Show which risk levels each window covers.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Apply windows returned. |
| `403` | Insufficient role. |
| `404` | Connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | `field` | `meta` | When |
| --- | --- | --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | — | — | The caller does not meet this route's workspace-role requirement. |
| `CONNECTION_NOT_FOUND` | 404 | — | — | The connection is not in the active workspace. |

No additional route-specific machine-readable error code is emitted. Handle `422` with the FastAPI validation envelope documented above.

---

## POST /{connection_id}/apply-windows

Create an apply window. The idempotency key is part of the durable mutation contract; a governance event is emitted on creation.

### Frontend intent

Call this route when an admin creates a new maintenance window from the governance settings panel. On 201, append the new window to the local list. Overnight windows (where `end_time <= start_time`) are rejected.

### Authentication

Bearer token required. Requires **admin** workspace role or above. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | Yes | 8-160 characters | Durable idempotency key. |
| `connection_scope` | string | No | `connection` (default) or `workspace` | Whether this window applies to this connection only or the entire workspace. |
| `name` | string | Yes | 1-120 characters | Display name. |
| `timezone` | string | No | 1-80 characters, default `UTC` | IANA timezone name. |
| `days_of_week` | list of int | Yes | 1-7 entries, values 0-6, no duplicates | Days when the window is active. 0 = Monday, 6 = Sunday. |
| `start_time` | time | Yes | HH:MM:SS format | Window start time. |
| `end_time` | time | Yes | HH:MM:SS format, must be after `start_time` | Window end time. Overnight windows are rejected. |
| `applies_to_risk_levels` | list of string | No | Max 8 entries from risk level enum | Risk levels this window governs. Empty means all. |
| `is_active` | boolean | No | Default `true` | Whether the window is active on creation. |

```json
{
  "idempotency_key": "create-window-abc123",
  "name": "Weekday maintenance",
  "timezone": "America/New_York",
  "days_of_week": [1, 2, 3, 4, 5],
  "start_time": "02:00:00",
  "end_time": "06:00:00",
  "applies_to_risk_levels": ["risky", "destructive"],
  "is_active": true
}
```

### Response

Status: `201`

Returns the created `ApplyWindowResponse`.

```json
{
  "id": "UUID",
  "workspace_id": "UUID",
  "connection_id": "UUID",
  "name": "Weekday maintenance",
  "timezone": "America/New_York",
  "days_of_week": [1, 2, 3, 4, 5],
  "start_time": "02:00:00",
  "end_time": "06:00:00",
  "applies_to_risk_levels": ["risky", "destructive"],
  "is_active": true,
  "created_by": "UUID",
  "created_at": "2026-06-28T12:00:00+00:00",
  "updated_at": "2026-06-28T12:00:00+00:00"
}
```

### Backend behavior

- Validates connection ownership and caller has admin role.
- Creates the window and emits a governance event atomically.
- Idempotent by `idempotency_key`.

### Frontend behavior

- On 201, add the window to the local list and show a success toast.
- Validate that `end_time > start_time` client-side before submitting.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Apply window created. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection not found. |
| `409` | State conflict (e.g. idempotency key collision with different payload). |
| `422` | Validation failure (identical start/end time, invalid days, etc.). |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found in workspace. |
| `GOVERNANCE_POLICY_MALFORMED` | 409 | Invalid timezone or identical start_time and end_time. |

---

## PATCH /{connection_id}/apply-windows/{window_id}

Update an existing apply window. Partial update: only included fields are changed. The idempotency key protects retries; commits the update and governance event together.

### Frontend intent

Call this route when an admin edits a maintenance window (rename, reschedule, toggle active, change risk level coverage). On success, replace the window in local state with the response.

### Authentication

Bearer token required. Requires **admin** workspace role or above. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | Yes | 8-160 characters | Durable idempotency key. |
| `name` | string | No | 1-120 characters | New display name. |
| `timezone` | string | No | 1-80 characters | New IANA timezone. |
| `days_of_week` | list of int | No | 1-7 entries, values 0-6, no duplicates | New active days. |
| `start_time` | time | No | HH:MM:SS format | New start time. |
| `end_time` | time | No | HH:MM:SS format | New end time. If both `start_time` and `end_time` are provided, `end_time` must be after `start_time`. |
| `applies_to_risk_levels` | list of string | No | Max 8 entries | New risk level coverage. |
| `is_active` | boolean | No | — | Toggle active state. |

At least one field besides `idempotency_key` must be provided.

```json
{
  "idempotency_key": "update-window-xyz789",
  "is_active": false
}
```

### Response

Status: `200`

Returns the updated `ApplyWindowResponse`.

### Backend behavior

- Validates connection ownership and caller has admin role.
- Applies partial updates to the window.
- Commits the update and a governance event atomically.
- Idempotent by `idempotency_key`.

### Frontend behavior

- On success, replace the window object in local state with the full response.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Apply window updated. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection or window not found. |
| `409` | State conflict. |
| `422` | Validation failure (e.g. no fields provided, identical start/end time). |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `APPLY_WINDOW_NOT_FOUND` | 404 | Window does not exist for this connection/workspace. |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `GOVERNANCE_POLICY_MALFORMED` | 409 | Invalid timezone or identical start_time and end_time. |

---

## DELETE /{connection_id}/apply-windows/{window_id}

Delete an apply window after explicit confirmation. The idempotency key documents retry intent; a governance event is emitted.

### Frontend intent

Call this route when an admin confirms deletion of a maintenance window. Show a confirmation dialog requiring the user to acknowledge deletion before calling. On success, remove the window from local state.

### Authentication

Bearer token required. Requires **admin** workspace role or above. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | Yes | 8-160 characters | Durable idempotency key. |
| `confirm_delete` | boolean | Yes | Must be `true` | Explicit deletion confirmation. Request is rejected if `false`. |

```json
{
  "idempotency_key": "delete-window-abc123",
  "confirm_delete": true
}
```

### Response

Status: `200`

```json
{
  "id": "UUID",
  "deleted": true
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | The deleted window's identifier. |
| `deleted` | boolean | Always `true` on success. |

### Backend behavior

- Validates connection ownership and caller has admin role.
- Validates `confirm_delete` is `true`.
- Deletes the window and emits a governance event atomically.
- Idempotent by `idempotency_key`.

### Frontend behavior

- Show a confirmation dialog before calling.
- On success, remove the window from the list and show a success toast.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Apply window deleted. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection or window not found. |
| `409` | State conflict. |
| `422` | `confirm_delete` is `false` or missing. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `APPLY_WINDOW_NOT_FOUND` | 404 | Window does not exist. |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |

---

## GET /{connection_id}/force-audits

List force-apply audit records for a connection. Each record documents a migration that was force-applied, bypassing normal governance gates, along with the reason, risk level, and snapshot of the governance state at the time.

### Frontend intent

Call this route to render the force-apply audit trail in the governance compliance view. Use filters to investigate specific migrations, actors, or risk levels.

### Authentication

Bearer token required. Requires **admin** workspace role or above. Share-link guests are rejected with 403.

### Request

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `migration_id` | UUID | No | Valid UUID | Filter to audits for a specific migration. |
| `forced_by` | UUID | No | Valid UUID | Filter by the user who force-applied. |
| `risk_level` | string | No | Risk level enum value | Filter by migration risk level. |
| `created_before` | ISO 8601 datetime | No | Valid datetime | Filter to audits created before this time. |
| `created_after` | ISO 8601 datetime | No | Valid datetime | Filter to audits created after this time. |
| `sort_by` | string | No | `created_at` (default), `risk_level` | Sort field. |
| `sort_direction` | string | No | `asc` or `desc` (default `desc`) | Sort order. |
| `limit` | integer | No | 1-100, default 50 | Page size. |
| `offset` | integer | No | >= 0, default 0 | Pagination offset. |

### Response

Status: `200`

```json
{
  "items": [
    {
      "id": "UUID",
      "workspace_id": "UUID",
      "connection_id": "UUID",
      "migration_id": "UUID",
      "forced_by": "UUID",
      "reason": "Emergency hotfix for production outage",
      "risk_level": "destructive",
      "conflict_snapshot": null,
      "approval_snapshot": null,
      "backup_id": "UUID",
      "created_at": "2026-06-28T03:00:00+00:00"
    }
  ],
  "total": 1,
  "limit": 50,
  "offset": 0
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Stable audit record identifier. |
| `forced_by` | UUID or null | The user who performed the force-apply. |
| `reason` | string | The operator-provided reason for force-applying. |
| `risk_level` | string or null | The migration's risk level at the time of force-apply. |
| `conflict_snapshot` | conflict report or null | The migration's conflict report at the time of force-apply, in the versioned shape (`schema_version`). Null when it had none. |
| `approval_snapshot` | object or null | `migration_id`, `approval_required`, `status`, `approval_request_id`, `required_approvals`, `received_approvals`, `reviewers[]` (`reviewer_id`, `decision`, `comment`, `created_at`), `rejection_reason`, `expires_at`. Null when none was stored. |
| `backup_id` | UUID or null | Reference to a backup taken before force-apply. |

### Backend behavior

- Validates connection ownership and caller has admin role.
- Queries force-apply audit records scoped by workspace and connection.
- Applies optional filters and pagination.

### Frontend behavior

- Render audit records in a compliance table with risk level badges.
- Link each record to the corresponding migration detail.
- Show the reason and actor for compliance review.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Audit records returned. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | `field` | `meta` | When |
| --- | --- | --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | — | — | The caller does not meet this route's workspace-role requirement. |
| `CONNECTION_NOT_FOUND` | 404 | — | — | The connection is not in the active workspace. |

No additional route-specific machine-readable error code is emitted. Handle `422` with the FastAPI validation envelope documented above.

---

## PATCH /{connection_id}/force-audits/{audit_id}/retention

Update the retention policy for a specific force-apply audit record. Used to place or remove retention holds on audit records to prevent automatic cleanup.

### Frontend intent

Call this route when an admin toggles the retention hold or sets a custom retention date on a force-apply audit record in the compliance view.

### Authentication

Bearer token required. Requires **admin** workspace role or above. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | Yes | 8-160 characters | Durable idempotency key. |
| `retention_hold` | boolean | Conditional | — | Set to `true` to prevent automatic cleanup. At least one of `retention_hold` or `retained_until` is required. |
| `retained_until` | ISO 8601 datetime | Conditional | Valid datetime | Custom retention expiry. At least one of `retention_hold` or `retained_until` is required. |
| `reason` | string | Yes | 1-1000 characters | Reason for the retention change. |

```json
{
  "idempotency_key": "retention-hold-abc123",
  "retention_hold": true,
  "retained_until": null,
  "reason": "Audit record needed for compliance review"
}
```

### Response

Status: `200`

```json
{
  "id": "UUID",
  "retention_hold": true,
  "retained_until": null,
  "updated": true
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | The audit record identifier. |
| `retention_hold` | boolean | Current retention hold state. |
| `retained_until` | datetime or null | Custom retention expiry, if set. |
| `updated` | boolean | Whether the update was applied. |

### Backend behavior

- Validates connection ownership and caller has admin role.
- Updates the retention state on the audit record.
- Idempotent by `idempotency_key`.

### Frontend behavior

- On success, update the retention badge on the audit record.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Retention updated. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection or audit record not found. |
| `409` | State conflict. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `FORCE_AUDIT_NOT_FOUND` | 404 | Audit record does not exist. |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |

---

## GET /{connection_id}/events

List governance events for a connection. Events form a hash-chained audit log covering all governance actions (approval requests, reviews, cancellations, policy changes, force-applies, window modifications, etc.).

### Frontend intent

Call this route to render the governance event log. Use it for compliance auditing, debugging governance decisions, and tracking who did what and when.

### Authentication

Bearer token required. Requires **viewer** workspace role or above. Share-link guests with workspace access are allowed.

### Request

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `migration_id` | UUID | No | Valid UUID | Filter events to a specific migration. |
| `event_type` | enum | No | One of the event types below | Filter by event type. A value outside the list is a 422. Rows an older release wrote under another type are only seen unfiltered. |
| `actor_id` | UUID | No | Valid UUID | Filter by the actor who triggered the event. |
| `created_before` | ISO 8601 datetime | No | Valid datetime | Filter to events before this time. |
| `created_after` | ISO 8601 datetime | No | Valid datetime | Filter to events after this time. |
| `sort_by` | string | No | `created_at` (default), `event_type` | Sort field. |
| `sort_direction` | string | No | `asc` or `desc` (default `desc`) | Sort order. |
| `limit` | integer | No | 1-100, default 50 | Page size. |
| `offset` | integer | No | >= 0, default 0 | Pagination offset. |

### Response

Status: `200`

```json
{
  "items": [
    {
      "id": "UUID",
      "workspace_id": "UUID",
      "connection_id": "UUID",
      "migration_id": "UUID",
      "event_type": "migration_approval_expired",
      "actor_id": "UUID",
      "payload": { "approval_request_id": "UUID" },
      "payload_hash": "3f786850e387550fdab836ed7e6dc881de23001b3f5e6c5a7e9b1d2c4a6f8e0b",
      "previous_event_hash": null,
      "redacted_fields": [],
      "created_at": "2026-06-28T12:00:00+00:00"
    }
  ],
  "total": 42,
  "limit": 50,
  "offset": 0
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Stable event identifier. |
| `migration_id` | UUID or null | The migration this event relates to, if applicable. |
| `event_type` | enum | Discriminator. Narrowing on it narrows `payload`. |
| `actor_id` | UUID or null | The user who triggered the event. |
| `payload` | object | Closed, per event type. See the table below. Free text such as reasons and error messages is included. |
| `payload_hash` | string | SHA-256 hash of the payload for tamper detection. |
| `previous_event_hash` | string or null | Hash of the previous event in the chain. Null for the first event. |
| `redacted_fields` | list of string | Paths in `payload` whose value was replaced with `[REDACTED]` before storage, at any depth (for example `groups[0].up_sql`). Computed from the stored document. It used to be always empty. |

### Event types

`items` is a discriminated union on `event_type`. Every `payload` is a closed object. Fields marked `?` are absent from the stored document when the producer did not set them.

| Event type | Payload |
| --- | --- |
| `external_drift_captured` | `captured_before_migration_id`, `capture_version`, `schema_fingerprint_before`, `schema_fingerprint_after` |
| `external_drift_detected` | `schema_fingerprint_before`, `schema_fingerprint_after`, `access_changed`, `triggers_changed` (a trigger was added, removed or changed; the schema fingerprints can then be equal), `schema_epoch`, `detected_by` |
| `connection_access_changed` | `previous` (`yes` or `no`), `current` (`yes` or `no`), `reason` (`REPLICA`, `SESSION_DEFAULT`, `NO_WRITE_PRIVILEGES` or `null`), `detected_by` (`scheduled_scan`, `write_failure` or `refresh`) |
| `drift_scan_failing` | `error` (a `drift.last_error` code), `consecutive_failures` (always the threshold, `3`) |
| `migration_apply_blocked` | `code`, `message` |
| `migration_apply_failed` | `code`, `message`, `migration_id`, `migration_version` |
| `migration_apply_window_created` | `apply_window_id`, `scope` |
| `migration_apply_window_updated`, `migration_apply_window_deleted` | `apply_window_id` |
| `migration_approval_approved`, `migration_approval_rejected` | `approval_request_id`, `decision`, `solo_self_approval` (`true` when the only member of a one-member workspace reviewed their own change) |
| `migration_approval_cancelled` | `approval_request_id`, `reason` |
| `migration_approval_commented` | `approval_request_id`, `comment_id` |
| `migration_approval_expired` | `approval_request_id` |
| `migration_approval_requested` | `approval_request_id`, `required_approvals`, `reasons`, `backup_id` |
| `migration_conflict_ai_explained` | `advisory`, `safety` |
| `migration_conflict_converted_to_rename` | `source_migration_id`, `rename_migration_id`, `suggestion_index`, `comment` |
| `migration_conflict_detected`, `migration_conflict_resolved` | `snapshot_id`, `payload_hash`, `conflict_count`, `resolution`, `conflict_snapshot` |
| `migration_force_applied` | `force_audit_id`, `reason`, `backup_id`, `force_role` |
| `migration_force_audit_retention_updated` | `force_audit_id`, `retention_hold`, `retained_until`, `reason` |
| `migration_governance_policy_updated` | `policy_id`, `version`, `idempotency_key` |
| `migration_promotion_applied` | `promotion_run_id`, `bundle_checksum`, `item_count` |
| `migration_promotion_apply_started` | `promotion_run_id`, `bundle_checksum`, `item_count`, `resumed_from_status` |
| `migration_promotion_cancel_requested` | `promotion_run_id`, `bundle_checksum`, `previous_status?`, `remaining_item_ids?`, `remaining_item_count?` |
| `migration_promotion_cancelled` | `promotion_run_id`, `bundle_checksum`, `before_item_id`, `status` |
| `migration_promotion_drift_checked` | `promotion_run_id`, `bundle_export_id`, `status` |
| `migration_promotion_environment_created` | `environment_id`, `name`, `kind`, `promotion_order`, `requires_approval`, `requires_backup` |
| `migration_promotion_environment_deleted` | `environment_id` |
| `migration_promotion_environment_updated` | `environment_id`, `updates` |
| `migration_promotion_imported` | `promotion_run_id`, `bundle_checksum`, `target_migration_ids`, `source_to_target_migration_ids`, `status` |
| `migration_promotion_item_already_applied`, `migration_promotion_item_applying`, `migration_promotion_item_applied` | `promotion_run_id`, `bundle_checksum`, `item_id`, `target_migration_id` |
| `migration_promotion_item_failed` | `promotion_run_id`, `bundle_checksum`, `item_id`, `code?`, `target_migration_id?`, `error?`, `applied_item_count?`, `remaining_item_count?`, `partial_application?`, `resume_supported?`, `resume_point?`, `terminal_status?` |
| `migration_promotion_status_changed` | `status`, `promotion_run_id?`, `previous_status?`, `reason?`, `migration_id?`, `environment_id?`, `promotion_id?`, `message?` |
| `migration_series_archived`, `migration_series_restored` | `series_id`, `previous_status`, `new_status` |
| `migration_series_created` | `series_id`, `name`, `base_migration_id`, `copy_pending_changes`, `copied_migration_count`, `activated`, `idempotency_key` |
| `migration_series_deleted` | `series_id`, `series_name` |
| `migration_series_merged` | `source_series_id`, `target_series_id`, `mode`, `moved_migration_ids`, `squashed_migration_id`, `comparison_merge_status`, `active_series_switched_to_target`, `resolutions` |
| `migration_series_rebased` | `source_series_id`, `target_series_id`, `target_migration_id`, `previous_base_migration_id`, `new_base_migration_id`, `moved_migration_ids` |
| `migration_series_switched` | `previous_series_id`, `new_series_id`, `pending_count`, `warnings`, `idempotency_key`, `request_hash` |
| `migration_series_updated` | `series_id`, `changes` |
| `migration_split` | `request_hash`, `original_migration_id`, `new_migration_ids`, `groups`, `cancelled_approval_requests`, `comment` |

An audit row is never rewritten or dropped. A row whose type is not listed, or whose payload no longer fits, comes back as `event_type: "legacy_unclassified"` with `recorded_event_type` and the stored `payload` untouched. Show it as recorded and do not interpret it.

Notes:

- `migration_promotion_status_changed` is written by two producers. The sweep of abandoned runs sets `promotion_run_id`, `previous_status` and `reason`. The status notification sets `migration_id`, `environment_id`, `promotion_id` and `message`. Fields the producer did not set are absent.
- `migration_conflict_detected` and `migration_conflict_resolved` carry the conflict snapshot kept in the migration's metadata, with its report in the versioned conflict report shape and its resolution as a union on `strategy`.
- A promotion item failure for a missing target migration records only `item_id` and `code`. An apply failure records the counts, `error` and `resume_point`.

### Backend behavior

- Validates connection ownership and caller role.
- Queries events scoped by workspace and connection.
- Events are hash-chained: each event's `previous_event_hash` references the prior event, forming a tamper-evident log.

### Frontend behavior

- Render events in a timeline view with type badges and actor names.
- Use `event_type` for filtering and grouping.
- Show `redacted_fields` as a warning if the redaction policy has hidden information.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Events returned. |
| `403` | Insufficient role. |
| `404` | Connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | `field` | `meta` | When |
| --- | --- | --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | — | — | The caller does not meet this route's workspace-role requirement. |
| `CONNECTION_NOT_FOUND` | 404 | — | — | The connection is not in the active workspace. |

No additional route-specific machine-readable error code is emitted. Handle `422` with the FastAPI validation envelope documented above.

---

## GET /{connection_id}/events/verify

Verify the cryptographic hash chain of governance events for a connection. Validates that no events in the tamper-evident log have been modified or deleted.

### Frontend intent

Call this route on compliance audit screens to show whether the migration governance audit log has remained unbroken and tamper-free.

### Authentication

Bearer token required. Requires **admin** or **owner** role in the active workspace.

### Request

Path parameter: `connection_id` (UUID). No query parameters or request body.

### Response

Status: `200`

```json
{
  "verified": true,
  "events_checked": 42,
  "breaks": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `verified` | boolean | `true` if the entire event hash chain is unbroken, `false` otherwise. |
| `events_checked` | integer | Number of migration governance event rows verified. |
| `breaks` | array | List of detected breaks with `event_id` and error code (`HASH_MISMATCH` or `BROKEN_LINK`). |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Chain verification completed successfully. |
| `401` | Authentication required. |
| `403` | Insufficient role (admin required). |
| `404` | Connection not found in workspace. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

---

## PATCH /{connection_id}/events/{event_id}/retention

Update the retention policy for a specific governance event. Used to place or remove retention holds on events to prevent automatic cleanup.

### Frontend intent

Call this route when an admin toggles the retention hold on a governance event in the event log view. Useful for preserving events that are relevant to ongoing compliance investigations.

### Authentication

Bearer token required. Requires **admin** workspace role or above. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | Yes | 8-160 characters | Durable idempotency key. |
| `retention_hold` | boolean | Conditional | — | At least one of `retention_hold` or `retained_until` is required. |
| `retained_until` | ISO 8601 datetime | Conditional | Valid datetime | At least one of `retention_hold` or `retained_until` is required. |
| `reason` | string | Yes | 1-1000 characters | Reason for the retention change. |

```json
{
  "idempotency_key": "event-retain-xyz789",
  "retention_hold": true,
  "reason": "Preserving for compliance audit"
}
```

### Response

Status: `200`

```json
{
  "id": "UUID",
  "retention_hold": true,
  "retained_until": null,
  "updated": true
}
```

### Backend behavior

- Validates connection ownership and caller has admin role.
- Updates retention state on the event record.
- Idempotent by `idempotency_key`.

### Frontend behavior

- On success, update the retention indicator on the event row.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Retention updated. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection or event not found. |
| `409` | State conflict. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `MIGRATION_EVENT_NOT_FOUND` | 404 | Event does not exist. |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |

---

## GET /{connection_id}/governance-policy

Get the governance policy for a connection. Returns both the directly configured policy (if any) and the effective policy after scope resolution (workspace defaults merged with connection overrides).

### Frontend intent

Call this route to render the governance policy settings panel. Use the `effective_policy` to determine which rules are actually in effect. Use the `policy` to show what has been explicitly configured at this scope.

### Authentication

Bearer token required. Requires **viewer** workspace role or above. Share-link guests with workspace access are allowed.

### Request

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `environment_id` | UUID | No | Valid UUID | Narrow the scope to a specific environment. |
| `include_effective` | boolean | No | Default `true` | Whether to include the resolved effective policy. |

### Response

Status: `200`

```json
{
  "drift": {
    "last_scan_at": "2026-11-19T10:07:00+00:00",
    "detected_at": null,
    "last_attempt_at": "2026-11-19T10:37:00+00:00",
    "last_error": null,
    "consecutive_failures": 0
  },
  "requested_scope": {
    "workspace_id": "UUID",
    "connection_id": "UUID",
    "environment_id": null,
    "scope_kind": "connection"
  },
  "policy": {
    "id": "UUID",
    "workspace_id": "UUID",
    "connection_id": "UUID",
    "environment_id": null,
    "scope_kind": "connection",
    "min_approvals_by_risk": {
      "safe": 0,
      "normal": 1,
      "risky": 2,
      "destructive": 2,
      "security_sensitive": 2
    },
    "review_required_risk_levels": ["risky", "destructive", "security_sensitive"],
    "backup_required_risk_levels": ["destructive"],
    "backup_freshness_minutes": 60,
    "apply_window_required_risk_levels": ["risky", "destructive"],
    "force_apply_allowed_roles": ["owner", "admin"],
    "active_series_switch_allowed_roles": ["owner", "admin"],
    "self_approval_allowed": false,
    "version": 3,
    "emergency_force_apply_allowed": true,
    "force_apply_bypass_apply_windows": false,
    "event_retention_days": 365,
    "bundle_retention_days": 90,
    "ai_advisory_retention_days": 30,
    "sql_preview_redaction_policy": {},
    "rewind_allowed": false,
    "rewind_max_hops": null,
    "rewind_requires_reversible_only": true,
    "pre_restore_local_only": true,
    "pre_restore_snapshot_required": true,
    "pre_restore_retention_days": null,
    "pre_restore_retention_hold_days": null,
    "restore_reconcile_max_severity": "safe",
    "handpick_max_tables": null,
    "rewind_approval_role_min": "admin",
    "rewind_backup_freshness_minutes": null,
    "restore_notification_channels": [],
    "emergency_force_rewind_allowed": false,
    "rollback_to_allowed": true,
    "created_by": "UUID",
    "created_at": "2026-06-01T12:00:00+00:00",
    "updated_at": "2026-06-15T12:00:00+00:00"
  },
  "effective_policy": {
    "id": "UUID",
    "workspace_id": "UUID",
    "connection_id": "UUID",
    "environment_id": null,
    "scope_kind": "connection",
    "min_approvals_by_risk": {
      "safe": 0,
      "normal": 1,
      "risky": 2,
      "destructive": 2,
      "security_sensitive": 2
    },
    "review_required_risk_levels": ["risky", "destructive", "security_sensitive"],
    "backup_required_risk_levels": ["destructive"],
    "backup_freshness_minutes": 60,
    "apply_window_required_risk_levels": ["risky", "destructive"],
    "force_apply_allowed_roles": ["owner", "admin"],
    "active_series_switch_allowed_roles": ["owner", "admin"],
    "self_approval_allowed": false,
    "version": 3,
    "emergency_force_apply_allowed": true,
    "force_apply_bypass_apply_windows": false,
    "event_retention_days": 365,
    "bundle_retention_days": 90,
    "ai_advisory_retention_days": 30,
    "sql_preview_redaction_policy": {},
    "rewind_allowed": false,
    "rewind_max_hops": null,
    "rewind_requires_reversible_only": true,
    "pre_restore_local_only": true,
    "pre_restore_snapshot_required": true,
    "pre_restore_retention_days": null,
    "pre_restore_retention_hold_days": null,
    "restore_reconcile_max_severity": "safe",
    "handpick_max_tables": null,
    "rewind_approval_role_min": "admin",
    "rewind_backup_freshness_minutes": null,
    "restore_notification_channels": [],
    "emergency_force_rewind_allowed": false,
    "rollback_to_allowed": true,
    "created_by": "UUID",
    "created_at": "2026-06-01T12:00:00+00:00",
    "updated_at": "2026-06-15T12:00:00+00:00"
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `drift` | object | Out-of-band schema change state for the connection, from the scheduled drift scan. Not part of the policy. |
| `drift.last_scan_at` | datetime or null | When the connection was last scanned. `null` until the first scan: unknown, not clean. |
| `drift.detected_at` | datetime or null | When the scan found drift that nobody has adopted. Stays set across later scans until `POST .../drift/adopt` runs (or reports `no_drift`). Show an "Adopt changes" banner while it is non-null. |
| `drift.last_attempt_at` | datetime or null | When a scan last tried this connection, successful or not. `null` until the first attempt. |
| `drift.last_error` | string enum or null | Why the last attempt failed: `TIMEOUT`, `UNREACHABLE`, `TLS_FAILED`, `AUTH_FAILED`, `BLOCKED_HOST`, `NO_URL` or `SCAN_FAILED`. `null` when it succeeded. Never carries the driver's message or host names. |
| `drift.consecutive_failures` | integer | Attempts in a row that failed. A rising count with an old `last_scan_at` means the connection is not being watched: show "scan failing" instead of "clean". At 3 a `drift_scan_failing` event and notification are sent, once per streak. |
| `requested_scope` | object | The scope that was queried: workspace, connection, and optional environment. |
| `requested_scope.scope_kind` | string | One of: `workspace`, `connection`, `environment`, `connection_environment`. |
| `policy` | object or null | The policy explicitly configured at this scope. Null if no policy exists at this exact scope. |
| `effective_policy` | object or null | The resolved policy after merging scope hierarchy. Null only if `include_effective` is `false`. |
| `policy.min_approvals_by_risk` | object | Map of risk level to required approval count (0-10). |
| `policy.review_required_risk_levels` | list | Risk levels that require review before apply. |
| `policy.backup_required_risk_levels` | list | Risk levels that require a backup before apply. |
| `policy.backup_freshness_minutes` | integer or null | Maximum age (in minutes) of a valid backup. |
| `policy.apply_window_required_risk_levels` | list | Risk levels that must be applied within an apply window. |
| `policy.force_apply_allowed_roles` | list | Workspace roles allowed to force-apply. |
| `policy.active_series_switch_allowed_roles` | list | Workspace roles allowed to switch the active migration series. |
| `policy.self_approval_allowed` | boolean | Whether the approval request creator can approve their own request. |
| `policy.version` | integer | Optimistic concurrency version. Supply this as `expected_version` when updating. |
| `policy.emergency_force_apply_allowed` | boolean | Whether emergency force-apply is permitted. |
| `policy.force_apply_bypass_apply_windows` | boolean | Whether force-apply ignores apply window restrictions. |
| `policy.event_retention_days` | integer or null | How long governance events are retained. |
| `policy.bundle_retention_days` | integer or null | How long promotion bundles are retained. |
| `policy.ai_advisory_retention_days` | integer or null | How long AI advisory records are retained. |
| `policy.sql_preview_redaction_policy` | object | Always the same closed shape, each setting `null` for the server default: `redact_all_sql`, `replacement`, `redact_literals`, `literal_replacement`, `max_length` (16 to 2000), `additional_patterns` (up to 50 `{pattern, replacement}` rules, patterns are regular expressions, and all of a policy's patterns share a 0.1 second budget per snippet) and `sensitive_keywords` (up to 50). A snippet whose patterns exceed that budget is not shown: it is replaced by `replacement` (default `[SQL_REDACTED_BY_POLICY]`). |
| `policy.rewind_allowed` | boolean | Whether time-travel rewind is permitted for this connection. Defaults to `false`. |
| `policy.rewind_max_hops` | integer or null | Maximum number of migrations a single rewind can traverse. |
| `policy.rewind_requires_reversible_only` | boolean | Whether rewind is restricted to migrations that have rollback SQL. Defaults to `true`. |
| `policy.pre_restore_local_only` | boolean | Whether pre-restore snapshots may only be stored locally. Defaults to `true`. |
| `policy.pre_restore_snapshot_required` | boolean | Whether a pre-restore snapshot must be taken before a restore proceeds. Defaults to `true`. |
| `policy.pre_restore_retention_days` | integer or null | How long pre-restore snapshots are retained. |
| `policy.pre_restore_retention_hold_days` | integer or null | Additional legal-hold retention period for pre-restore snapshots. |
| `policy.restore_reconcile_max_severity` | string | One of `safe`, `lossy`, `destructive`. Defaults to `safe`. |
| `policy.handpick_max_tables` | integer or null | Maximum number of tables selectable in a hand-picked (partial) restore. |
| `policy.rewind_approval_role_min` | string | One of `editor`, `admin`, `owner`. Defaults to `admin`. |
| `policy.rewind_backup_freshness_minutes` | integer or null | Maximum backup age in minutes for a rewind to proceed. |
| `policy.restore_notification_channels` | list of string | Channels notified on restore lifecycle events. Defaults to `[]`. |
| `policy.emergency_force_rewind_allowed` | boolean | Whether emergency force-rewind is permitted. Defaults to `false`. |
| `policy.rollback_to_allowed` | boolean | `false` keeps the connection's history forward-only: `POST .../rollback-to/{target_migration_id}` is refused with `409` `ROLLBACK_TO_NOT_ALLOWED`. Defaults to `true`. Offer `rollback-to` in the console only when this is `true`. Single-migration rollback and rewind are unaffected. |

### Scope note — workspace policy has no direct HTTP route

All policy routes are connection-scoped: `GET /{connection_id}/governance-policy` and `PUT /{connection_id}/governance-policy` both require `connection_id`. The service supports a workspace default (null `connection_id` / `environment_id`, `scope_kind: workspace` in `requested_scope`/`effective_policy`), but that scope is only observable as the merged `effective_policy` fallback — it cannot be read or mutated directly via HTTP. To edit a workspace-wide default, a `GET/PUT /governance-policy` (no `connection_id`) route is needed.

**Frontend implication:** the workspace hub's Migrations section should expose Environments CRUD (workspace-level routes exist) plus links to per-connection governance at `/{connection_id}/governance-policy`. A true workspace policy editor is not available until the backend adds the workspace-scoped route.

### Backend behavior

- Validates connection ownership and caller role.
- Looks up the policy at the requested scope (connection, optionally narrowed by environment).
- If `include_effective` is true, resolves the full scope hierarchy (workspace -> connection -> environment) and merges to produce the effective policy. A null `connection_id` row represents the workspace default, but no current HTTP route exposes `connection_id=null`; workspace scope is only visible inside `effective_policy`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Policy returned. |
| `403` | Insufficient role. |
| `404` | Connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | `field` | `meta` | When |
| --- | --- | --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | — | — | The caller does not meet this route's workspace-role requirement. |
| `CONNECTION_NOT_FOUND` | 404 | — | — | The connection is not in the active workspace. |

No additional route-specific machine-readable error code is emitted. Handle `422` with the FastAPI validation envelope documented above.

---

## PUT /{connection_id}/governance-policy

Create or update the governance policy for a connection. Uses optimistic concurrency via `expected_version` to prevent lost updates. The idempotency key and expected version together define retry and concurrency boundaries. Emits a governance event on change. Like `GET`, this route is connection-scoped only — there is no workspace-scoped `PUT /governance-policy`; a workspace default (`scope_kind: workspace`) requires a new route.

### Frontend intent

Call this route when an admin saves changes on the governance policy settings form. Pass the `version` from the last GET response as `expected_version`. On 409 with `OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH`, refetch the policy and prompt the user to re-apply their changes.

### Authentication

Bearer token required. Requires **owner** workspace role. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | Yes | 8-160 characters | Durable idempotency key. |
| `expected_version` | integer | Yes | >= 1 | Must match the current policy version. |
| `min_approvals_by_risk` | object | No | Map of risk level to int (0-10) | Approval counts per risk level. |
| `review_required_risk_levels` | list of string | No | Max 8 entries, no duplicates | Risk levels requiring review. |
| `backup_required_risk_levels` | list of string | No | Max 8 entries, no duplicates | Risk levels requiring backup before apply. |
| `backup_freshness_minutes` | integer | No | 1-525600 | Maximum backup age in minutes. |
| `apply_window_required_risk_levels` | list of string | No | Max 8 entries, no duplicates | Risk levels requiring apply windows. |
| `force_apply_allowed_roles` | list of string | No | 1-20 entries, no blanks, no duplicates | Roles allowed to force-apply. |
| `active_series_switch_allowed_roles` | list of string | No | 1-20 entries, no blanks, no duplicates | Roles allowed to switch active series. |
| `self_approval_allowed` | boolean | No | — | Whether self-approval is permitted. |
| `emergency_force_apply_allowed` | boolean | No | — | Whether emergency force-apply is permitted. |
| `force_apply_bypass_apply_windows` | boolean | No | — | Whether force-apply bypasses window restrictions. |
| `event_retention_days` | integer | No | 1-3650 | Governance event retention period. |
| `bundle_retention_days` | integer | No | 1-3650 | Promotion bundle retention period. |
| `ai_advisory_retention_days` | integer | No | 1-3650 | AI advisory retention period. |
| `sql_preview_redaction_policy` | object | No | Closed: only the settings listed under the policy response; a pattern that is not a valid regular expression, or any other key, is a `422` | Redaction rules for SQL previews. A snippet whose patterns exceed their time budget is withheld and shown as `replacement` (default `[SQL_REDACTED_BY_POLICY]`). |
| `rewind_allowed` | boolean | No | — | Whether time-travel rewind is permitted for this connection. |
| `rewind_max_hops` | integer | No | 1-10000 | Maximum number of migrations a single rewind can traverse. |
| `rewind_requires_reversible_only` | boolean | No | — | Whether rewind is restricted to migrations that have rollback SQL. |
| `pre_restore_local_only` | boolean | No | — | Whether pre-restore snapshots may only be stored locally (not exported). |
| `pre_restore_snapshot_required` | boolean | No | — | Whether a pre-restore snapshot must be taken before a restore proceeds. |
| `pre_restore_retention_days` | integer | No | 1-3650 | How long pre-restore snapshots are retained. |
| `pre_restore_retention_hold_days` | integer | No | 1-3650 | Additional legal-hold retention period for pre-restore snapshots. |
| `restore_reconcile_max_severity` | string | No | One of: `safe`, `lossy`, `destructive` | Maximum reconciliation severity a restore may apply without additional review. |
| `handpick_max_tables` | integer | No | 1-100000 | Maximum number of tables selectable in a hand-picked (partial) restore. |
| `rewind_approval_role_min` | string | No | One of: `editor`, `admin`, `owner` | Minimum workspace role required to approve a rewind. |
| `rewind_backup_freshness_minutes` | integer | No | 1-525600 | Maximum backup age in minutes for a rewind to proceed. |
| `restore_notification_channels` | list of string | No | No blanks, no duplicates | Channels notified on restore lifecycle events. |
| `emergency_force_rewind_allowed` | boolean | No | — | Whether emergency force-rewind (bypassing normal rewind gates) is permitted. |
| `rollback_to_allowed` | boolean | No | — | Set `false` to forbid `rollback-to` on this scope. |

At least one policy field besides `idempotency_key` and `expected_version` must be provided.

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `environment_id` | UUID | No | Valid UUID | Narrow the scope to a specific environment. |

```json
{
  "idempotency_key": "policy-update-abc123",
  "expected_version": 3,
  "min_approvals_by_risk": {
    "safe": 0,
    "normal": 1,
    "risky": 2,
    "destructive": 2,
    "security_sensitive": 3
  },
  "self_approval_allowed": false
}
```

### Response

Status: `200`

Returns the updated `GovernancePolicyResponse` with incremented `version`.

```json
{
  "id": "UUID",
  "workspace_id": "UUID",
  "connection_id": "UUID",
  "environment_id": null,
  "scope_kind": "connection",
  "min_approvals_by_risk": { "safe": 0, "normal": 1, "risky": 2, "destructive": 2, "security_sensitive": 3 },
  "review_required_risk_levels": ["risky", "destructive", "security_sensitive"],
  "backup_required_risk_levels": ["destructive"],
  "backup_freshness_minutes": 60,
  "apply_window_required_risk_levels": ["risky", "destructive"],
  "force_apply_allowed_roles": ["owner", "admin"],
  "active_series_switch_allowed_roles": ["owner", "admin"],
  "self_approval_allowed": false,
  "version": 4,
  "emergency_force_apply_allowed": true,
  "force_apply_bypass_apply_windows": false,
  "event_retention_days": 365,
  "bundle_retention_days": 90,
  "ai_advisory_retention_days": 30,
  "sql_preview_redaction_policy": {},
  "rewind_allowed": false,
  "rewind_max_hops": null,
  "rewind_requires_reversible_only": true,
  "pre_restore_local_only": true,
  "pre_restore_snapshot_required": true,
  "pre_restore_retention_days": null,
  "pre_restore_retention_hold_days": null,
  "restore_reconcile_max_severity": "safe",
  "handpick_max_tables": null,
  "rewind_approval_role_min": "admin",
  "rewind_backup_freshness_minutes": null,
  "restore_notification_channels": [],
  "emergency_force_rewind_allowed": false,
  "created_by": "UUID",
  "created_at": "2026-06-01T12:00:00+00:00",
  "updated_at": "2026-06-28T14:00:00+00:00"
}
```

### Backend behavior

- Validates connection ownership and caller has owner role.
- Checks `expected_version` against the current policy version for optimistic concurrency.
- Creates the policy if none exists at this scope, or updates the existing one.
- Increments `version` on every successful update.
- Emits a governance event recording the policy change.
- Refuses a policy no current reviewers could satisfy with `409 APPROVALS_UNSATISFIABLE`. For each risk level the required count is the larger of `min_approvals_by_risk` and 1 when the level is in `review_required_risk_levels`. Reviewers are owners and admins. Without `self_approval_allowed`, one reviewer is held back for the change's own author, except in a one-member workspace, where the sole member counts. `detail` carries `required_approvals`, `eligible_reviewers` and `risk_level`.
- Idempotent by `idempotency_key`.

### Frontend behavior

- On success, update the policy form and stored `version`.
- On 409 with `OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH`, refetch the policy, show a diff, and prompt the user to re-apply.
- On 409 with `APPROVALS_UNSATISFIABLE`, show `detail.required_approvals` against `detail.eligible_reviewers` for `detail.risk_level`, and suggest lowering the count or adding an owner or admin.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Policy created or updated. |
| `403` | Insufficient role (requires owner) or share-link guest. |
| `404` | Connection not found. |
| `409` | Optimistic concurrency version mismatch, or other state conflict. |
| `422` | Validation failure (no fields to update, invalid risk levels, etc.). |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH` | 409 | `expected_version` does not match the current policy version. |
| `APPROVALS_UNSATISFIABLE` | 409 | A risk level needs more approvals than the workspace has eligible reviewers. |
| `GOVERNANCE_POLICY_MALFORMED` | 400 | Policy fields are invalid. |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks owner role. |

---

## GET /{connection_id}/notifications

List notification outbox entries for a connection. The outbox is the durable delivery queue for governance notifications (approval requests, review completions, force-apply alerts, etc.).

### Frontend intent

Call this route to render a notification delivery dashboard in the admin panel. Use it to monitor delivery status, investigate failed deliveries, and manage the notification pipeline.

### Authentication

Bearer token required. Requires **admin** workspace role or above. Share-link guests are rejected with 403.

### Request

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `status` | string | No | `pending`, `sent`, `failed`, `dead_lettered`, `cancelled` | Filter by delivery status. |
| `migration_id` | UUID | No | Valid UUID | Filter to notifications for a specific migration. |
| `recipient_user_id` | UUID | No | Valid UUID | Filter by recipient. |
| `channel` | string | No | 1-40 characters | Filter by delivery channel (e.g. `email`, `in_app`). |
| `next_attempt_before` | ISO 8601 datetime | No | Valid datetime | Filter to notifications with next attempt before this time. |
| `sort_by` | string | No | `next_attempt_at` (default), `created_at`, `status`, `attempt_count` | Sort field. |
| `sort_direction` | string | No | `asc` (default) or `desc` | Sort order. Default is `asc` (earliest next attempt first). |
| `limit` | integer | No | 1-100, default 50 | Page size. |
| `offset` | integer | No | >= 0, default 0 | Pagination offset. |

### Response

Status: `200`

```json
{
  "items": [
    {
      "id": "UUID",
      "workspace_id": "UUID",
      "connection_id": "UUID",
      "migration_id": "UUID",
      "event_id": "UUID",
      "notification_type": "approval_comment",
      "recipient_user_id": "UUID",
      "channel": "in_app",
      "payload": {"approval_request_id": "UUID", "comment_id": "UUID"},
      "status": "pending",
      "attempt_count": 0,
      "next_attempt_at": "2026-06-28T12:05:00+00:00",
      "last_error": null,
      "dispatch_token": null,
      "dispatch_locked_until": null,
      "claimed_at": null,
      "created_at": "2026-06-28T12:00:00+00:00",
      "sent_at": null
    }
  ],
  "total": 12,
  "limit": 50,
  "offset": 0
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Stable notification identifier. |
| `notification_type` | string | The discriminator. One of the types in the table below, or `legacy_unclassified` for a stored row this contract does not classify. |
| `recipient_user_id` | UUID or null | The target user. |
| `channel` | string | Delivery channel. |
| `payload` | object | The payload recorded for that `notification_type`, listed below. A legacy row carries the stored document as given, plus `recorded_notification_type`. |
| `status` | string | One of: `pending`, `sent`, `failed`, `dead_lettered`, `cancelled`. |
| `attempt_count` | integer | Number of delivery attempts. |
| `next_attempt_at` | datetime | When the next delivery attempt is scheduled. |
| `last_error` | string or null | Error from the last failed delivery attempt. |
| `dispatch_token` | UUID or null | Token assigned when the notification is claimed for dispatch. |
| `dispatch_locked_until` | datetime or null | Lock expiry for the current dispatch attempt. |
| `claimed_at` | datetime or null | When the notification was claimed for dispatch. |
| `sent_at` | datetime or null | When the notification was successfully delivered. |

Each notification type is its own response member, so narrowing on `notification_type` narrows `payload`. Every payload is a closed object. `title`, `message` and `action_url` in a payload are shown to the recipient by the in-app channel. Sensitive keys (`sql`, `email`, anything with `password`, `secret` or `token`) are redacted before storage.

| `notification_type` | `payload` | Fields |
| --- | --- | --- |
| `approval_comment` | `ApprovalCommentNotice` | `approval_request_id` (UUID), `comment_id` (UUID) |
| `approval_completed` | `ApprovalStatusNotice` | `approval_request_id` (UUID), `status` (`pending` or `approved` or `rejected` or `cancelled` or `expired`), `reason` (string or null) |
| `approval_rejected` | `ApprovalStatusNotice` | `approval_request_id` (UUID), `status` (`pending` or `approved` or `rejected` or `cancelled` or `expired`), `reason` (string or null) |
| `approval_reminder` | `ApprovalReminderNotice` | `approval_request_id` (UUID), `status` (`pending` or `approved` or `rejected` or `cancelled` or `expired`), `expires_at` (datetime or null), `title` (string), `message` (string) |
| `approval_requested` | `ApprovalRequestedNotice` | `migration_id` (UUID), `approval_request_id` (UUID), `backup_id` (UUID or null) |
| `blocked_apply` | `BlockedApplyNotice` | `code` (string), `migration_id` (UUID) |
| `connection_access_changed` | `ConnectionAccessChangedNotice` | `connection_id` (UUID) |
| `drift_scan_failing` | `DriftScanFailingNotice` | `connection_id` (UUID) |
| `external_drift_detected` | `ExternalDriftNotice` | `connection_id` (UUID) |
| `failed_apply` | `FailedApplyNotice` | `code` (string), `message` (string), `migration_id` (UUID), `migration_version` (string or null) |
| `force_apply` | `ForceApplyNotice` | `migration_id` (UUID), `force_audit_id` (UUID), `forced_by` (UUID or null), `backup_id` (UUID or null), `title` (string), `message` (string) |
| `migration_series_created` | `SeriesCreatedNotice` | `series_id` (UUID), `name` (string), `activated` (boolean), `copied_migration_count` (integer) |
| `promotion_status_changed` | `PromotionStatusChangedPayload` | `status` (string), `promotion_run_id` (UUID or null), `previous_status` (`draft` or `drift_checking` or `blocked` or `ready` or `applying` or `applied` or `failed` or `failed_partial` or `cancelled` or `cancelled_after_partial_failure` or `abandoned` or null), `reason` (`abandoned_after_timeout` or null), `migration_id` (UUID or null), `environment_id` (UUID or null), `promotion_id` (UUID or null), `message` (string or null) |

### Backend behavior

- Validates connection ownership and caller has admin role.
- Queries the outbox scoped by workspace and connection.
- Applies optional filters and pagination.

### Frontend behavior

- Render notifications in a delivery dashboard with status badges.
- Highlight `failed` and `dead_lettered` entries for admin attention.
- Use filters to investigate specific channels or recipients.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Notifications returned. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | `field` | `meta` | When |
| --- | --- | --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | — | — | The caller does not meet this route's workspace-role requirement. |
| `CONNECTION_NOT_FOUND` | 404 | — | — | The connection is not in the active workspace. |

No additional route-specific machine-readable error code is emitted. Handle `422` with the FastAPI validation envelope documented above.

---

## POST /{connection_id}/notifications/dispatch

Dispatch pending notifications from the outbox. Claims eligible notifications, attempts delivery, and updates their status. Returns a summary of the dispatch batch.

### Frontend intent

Call this route from the admin notification dashboard to trigger a manual dispatch cycle. Typically used for debugging or flushing stuck notifications. Automated dispatch runs on a background schedule.

### Authentication

Bearer token required. Requires **admin** workspace role or above. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `channel` | string | No | 1-40 characters | Dispatch only notifications for this channel. Null means all channels. |
| `limit` | integer | No | 1-100, default 25 | Maximum notifications to dispatch in this batch. |
| `lock_seconds` | integer | No | 30-3600, default 300 | How long to lock claimed notifications (prevents double-dispatch). |
| `max_attempts` | integer | No | 1-20, default 5 | Maximum delivery attempts before dead-lettering. |

```json
{
  "channel": "email",
  "limit": 10,
  "lock_seconds": 300,
  "max_attempts": 5
}
```

### Response

Status: `200`

```json
{
  "dispatch_token": "UUID",
  "claimed_count": 5,
  "sent_count": 4,
  "failed_count": 1,
  "dead_lettered_count": 0,
  "items": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `dispatch_token` | UUID | Token for this dispatch batch. |
| `claimed_count` | integer | Number of notifications claimed for this batch. |
| `sent_count` | integer | Number successfully delivered. |
| `failed_count` | integer | Number that failed delivery. |
| `dead_lettered_count` | integer | Number moved to dead-letter (exceeded max attempts). |
| `items` | list | The notification entries processed in this batch. |

### Backend behavior

- Validates connection ownership and caller has admin role.
- Claims eligible pending notifications with a dispatch lock.
- Attempts delivery for each claimed notification.
- Updates status to `sent`, `failed`, or `dead_lettered` based on outcome.
- Notifications that exceed `max_attempts` are automatically dead-lettered.

### Frontend behavior

- Show a loading spinner during dispatch.
- On completion, show the dispatch summary (sent/failed/dead-lettered counts).
- Refresh the notification list to reflect updated statuses.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Dispatch completed. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | `field` | `meta` | When |
| --- | --- | --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | — | — | The caller does not meet this route's workspace-role requirement. |
| `CONNECTION_NOT_FOUND` | 404 | — | — | The connection is not in the active workspace. |

No additional route-specific machine-readable error code is emitted. Handle `422` with the FastAPI validation envelope documented above.

---

## POST /{connection_id}/notifications/claim

Claim pending notifications for external dispatch. Returns a batch of notifications locked for delivery, along with a `dispatch_token` that must be used to mark each notification as sent or failed.

### Frontend intent

Call this route from an external notification worker that handles delivery outside the main application. The worker claims a batch, delivers each notification, then calls the sent/failed endpoints with the `dispatch_token`. Not typically called from the frontend UI directly.

### Authentication

Bearer token required. Requires **admin** workspace role or above. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `channel` | string | No | 1-40 characters | Claim only notifications for this channel. |
| `limit` | integer | No | 1-100, default 25 | Maximum notifications to claim. |
| `lock_seconds` | integer | No | 30-3600, default 300 | Lock duration. Uncompleted claims are released after this period. |

```json
{
  "channel": "email",
  "limit": 10,
  "lock_seconds": 300
}
```

### Response

Status: `200`

```json
{
  "dispatch_token": "UUID",
  "items": [],
  "claimed_count": 5,
  "locked_until": "2026-06-28T12:10:00+00:00"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `dispatch_token` | UUID | Use this token when calling sent/failed/retry endpoints. |
| `items` | list | List of claimed notifications (the `notification_type` union above). |
| `claimed_count` | integer | Number of notifications claimed. |
| `locked_until` | datetime | When the lock expires. Complete dispatch before this time. |

### Backend behavior

- Validates connection ownership and caller has admin role.
- Claims eligible pending notifications by setting `dispatch_locked_until` and generating a `dispatch_token`.
- Notifications remain locked until the lock expires or they are marked sent/failed.

### Frontend behavior

- Not typically used from frontend UI. Used by external notification workers.
- If exposed in admin UI, show the claim batch and locked_until deadline.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Notifications claimed. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | `field` | `meta` | When |
| --- | --- | --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | — | — | The caller does not meet this route's workspace-role requirement. |
| `CONNECTION_NOT_FOUND` | 404 | — | — | The connection is not in the active workspace. |

No additional route-specific machine-readable error code is emitted. Handle `422` with the FastAPI validation envelope documented above.

---

## POST /{connection_id}/notifications/{notification_id}/sent

Mark a claimed notification as successfully delivered. Requires the `dispatch_token` from the claim/dispatch response.

### Frontend intent

Called by the notification delivery worker after successful delivery. Not typically called from frontend UI.

### Authentication

Bearer token required. Requires **admin** workspace role or above. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `dispatch_token` | UUID | Yes | Must match the token from claim/dispatch | Proves ownership of the dispatch lock. |
| `sent_at` | ISO 8601 datetime | Yes | Valid datetime | When the notification was delivered. |

```json
{
  "dispatch_token": "UUID",
  "sent_at": "2026-06-28T12:06:00+00:00"
}
```

### Response

Status: `200`

Returns the updated notification (the `notification_type` union) with `status: "sent"`.

### Backend behavior

- Validates connection ownership, caller role, and dispatch token.
- Sets the notification status to `sent` and records `sent_at`.

### Frontend behavior

- On success, update the notification status in the delivery dashboard.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Notification marked sent. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection or notification not found. |
| `409` | Dispatch token mismatch or notification already completed. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `NOTIFICATION_NOT_FOUND` | 404 | Notification does not exist. |
| `CONCURRENT_STATE_TRANSITION_CONFLICT` | 409 | Notification dispatch token does not own this outbox row, or notification already completed. |

---

## POST /{connection_id}/notifications/{notification_id}/failed

Mark a claimed notification as failed. Optionally schedules a retry or marks as permanently failed.

### Frontend intent

Called by the notification delivery worker after a failed delivery attempt. Not typically called from frontend UI.

### Authentication

Bearer token required. Requires **admin** workspace role or above. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `dispatch_token` | UUID | Yes | Must match the token from claim/dispatch | Proves ownership of the dispatch lock. |
| `error` | string | Yes | 1-4000 characters | Error description. |
| `next_attempt_at` | ISO 8601 datetime | No | Valid datetime | When to retry. If null and not permanently failed, uses default backoff. |
| `permanently_failed` | boolean | No | Default `false` | Set to `true` to move directly to dead-letter. |

```json
{
  "dispatch_token": "UUID",
  "error": "SMTP connection refused",
  "next_attempt_at": "2026-06-28T12:15:00+00:00",
  "permanently_failed": false
}
```

### Response

Status: `200`

Returns the updated notification (the `notification_type` union) with `status: "failed"` and incremented `attempt_count`.

### Backend behavior

- Validates connection ownership, caller role, and dispatch token.
- Records the error and increments `attempt_count`.
- If `permanently_failed` is true, moves the notification to `dead_lettered` status.
- Otherwise, schedules the next attempt at `next_attempt_at`.

### Frontend behavior

- On success, update the notification status in the delivery dashboard.
- Highlight permanently failed notifications for admin attention.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Failure recorded. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection or notification not found. |
| `409` | Dispatch token mismatch or notification already completed. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `NOTIFICATION_NOT_FOUND` | 404 | Notification does not exist. |
| `NOTIFICATION_DISPATCH_PERMANENTLY_FAILED` | 409 | Notification is already permanently failed/dead-lettered. |
| `CONCURRENT_STATE_TRANSITION_CONFLICT` | 409 | Notification dispatch token does not own this outbox row. |

---

## POST /{connection_id}/notifications/{notification_id}/retry

Reset a failed notification for retry with a new next attempt time. Requires an idempotency key.

### Frontend intent

Call this route when an admin clicks "Retry" on a failed notification in the delivery dashboard. On success, the notification returns to `pending` status with the specified next attempt time.

### Authentication

Bearer token required. Requires **admin** workspace role or above. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | Yes | 8-160 characters | Durable idempotency key. |
| `next_attempt_at` | ISO 8601 datetime | Yes | Valid datetime | When to reattempt delivery. |

```json
{
  "idempotency_key": "retry-notif-abc123",
  "next_attempt_at": "2026-06-28T13:00:00+00:00"
}
```

### Response

Status: `200`

Returns the updated notification (the `notification_type` union) with `status: "pending"` and new `next_attempt_at`.

### Backend behavior

- Validates connection ownership and caller has admin role.
- Resets the notification status to `pending` and sets the new attempt time.
- Idempotent by `idempotency_key`.

### Frontend behavior

- On success, update the notification in the dashboard to show pending status.
- Show the scheduled retry time.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Retry scheduled. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection or notification not found. |
| `409` | State conflict (e.g. notification already sent or dead-lettered). |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `NOTIFICATION_NOT_FOUND` | 404 | Notification does not exist. |
| `CONCURRENT_STATE_TRANSITION_CONFLICT` | 409 | Sent or cancelled notifications cannot be retried. |

---

## POST /{connection_id}/notifications/{notification_id}/dead-letter

Move a notification to the dead-letter queue. Dead-lettered notifications are permanently removed from the active delivery pipeline and retained for audit purposes.

### Frontend intent

Call this route when an admin decides a notification will never be deliverable and clicks "Dead Letter" in the delivery dashboard. On success, the notification is removed from the active queue.

### Authentication

Bearer token required. Requires **admin** workspace role or above. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | Yes | 8-160 characters | Durable idempotency key. |
| `reason` | string | Yes | 1-4000 characters | Reason for dead-lettering. |

```json
{
  "idempotency_key": "deadletter-notif-xyz789",
  "reason": "Recipient email address is permanently invalid"
}
```

### Response

Status: `200`

Returns the updated notification (the `notification_type` union) with `status: "dead_lettered"`.

### Backend behavior

- Validates connection ownership and caller has admin role.
- Sets the notification status to `dead_lettered` and records the reason.
- Idempotent by `idempotency_key`.

### Frontend behavior

- On success, move the notification to the dead-letter section of the dashboard.
- Show the reason for dead-lettering.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Notification dead-lettered. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection or notification not found. |
| `409` | State conflict. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `NOTIFICATION_NOT_FOUND` | 404 | Notification does not exist. |

---

## POST /{connection_id}/notifications/{notification_id}/cancel

Cancel a pending notification. Cancelled notifications are removed from the delivery pipeline and retained for audit purposes.

### Frontend intent

Call this route when an admin clicks "Cancel" on a pending notification that is no longer needed (e.g. the approval request was cancelled, making the notification irrelevant).

### Authentication

Bearer token required. Requires **admin** workspace role or above. Share-link guests are rejected with 403.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | Yes | 8-160 characters | Durable idempotency key. |
| `reason` | string | Yes | 1-4000 characters | Reason for cancelling. |

```json
{
  "idempotency_key": "cancel-notif-def456",
  "reason": "Approval request was cancelled; notification no longer needed"
}
```

### Response

Status: `200`

Returns the updated notification (the `notification_type` union) with `status: "cancelled"`.

### Backend behavior

- Validates connection ownership and caller has admin role.
- Sets the notification status to `cancelled` and records the reason.
- Idempotent by `idempotency_key`.

### Frontend behavior

- On success, update the notification status in the dashboard.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Notification cancelled. |
| `403` | Insufficient role or share-link guest. |
| `404` | Connection or notification not found. |
| `409` | State conflict (e.g. notification already sent). |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `NOTIFICATION_NOT_FOUND` | 404 | Notification does not exist. |
| `CONCURRENT_STATE_TRANSITION_CONFLICT` | 409 | Sent notifications cannot be cancelled. |

---

## GET /environments

List all promotion environments for the workspace, ordered by `promotion_order` ascending then `name` ascending.

### Frontend intent

Call this route to populate the environment selector in the promotion flow or to render the environments management page. The results are pre-sorted by promotion order so the frontend can render them directly without re-sorting.

### Authentication

Bearer token required. Minimum workspace role: **viewer**. Share-link guests with viewer-level access are allowed.

### Request

No request body. No query parameters.

### Response

Status: `200`

```json
{
  "items": [
    {
      "id": "uuid",
      "workspace_id": "uuid",
      "connection_id": "uuid",
      "name": "staging",
      "kind": "staging",
      "promotion_order": 1,
      "requires_approval": true,
      "requires_backup": false,
      "created_by": "uuid",
      "created_at": "2026-06-28T12:00:00+00:00",
      "updated_at": "2026-06-28T12:00:00+00:00"
    }
  ],
  "total": 1
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `items` | array | List of `MigrationEnvironmentResponse` objects. |
| `total` | integer | Total environments in the workspace. |
| `items[].id` | UUID | Durable environment identifier. |
| `items[].workspace_id` | UUID | Owning workspace. |
| `items[].connection_id` | UUID | Connection this environment is bound to. |
| `items[].name` | string | Display name. |
| `items[].kind` | string | One of: `development`, `staging`, `production`, `custom`. |
| `items[].promotion_order` | integer | Sort rank for the promotion pipeline. Lower is earlier. |
| `items[].requires_approval` | boolean | Whether promotions to this environment require governance approval. |
| `items[].requires_backup` | boolean | Whether a backup is required before promotion to this environment. |
| `items[].created_by` | UUID or null | User who created the environment. |
| `items[].created_at` | string or null | ISO timestamp. |
| `items[].updated_at` | string or null | ISO timestamp. |

### Backend behavior

- Validates workspace context and viewer role.
- Queries all `MigrationEnvironment` rows for the workspace.
- Orders by `promotion_order` ascending, then `name` ascending.
- Returns the full list with a total count.

### Frontend behavior

- Render environments in the order returned -- they are pre-sorted by promotion pipeline order.
- Refresh after creating, updating, or deleting an environment.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Environments returned. |
| `403` | Insufficient role or no workspace context. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `404` | The resource was not found. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

Errors use the governance error envelope:

```json
{
  "error": "Requires viewer role.",
  "code": "INSUFFICIENT_ROLE",
  "detail": {
    "code": "INSUFFICIENT_ROLE",
    "message": "Requires viewer role.",
    "required_role": "viewer",
    "current_role": null
  },
  "request_id": "6c1f..."
}
```

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks viewer role or is a blocked share-link guest. |

---

## POST /environments

Create a new promotion environment bound to a specific connection.

### Frontend intent

Call this route from the "Add Environment" form in the promotion settings page. On 201, add the environment to the list. On 409, show the name conflict message.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Must be a valid connection in the workspace | The connection this environment is bound to. |
| `name` | string | Yes | 1-80 characters, trimmed, must be non-empty after trim | Display name. Must be unique within the workspace. |
| `kind` | string | No | One of: `development`, `staging`, `production`, `custom`. Defaults to `custom`. | Classification for governance rules. |
| `promotion_order` | integer | No | 0-10000. Defaults to 0. | Sort rank in the promotion pipeline. |
| `requires_approval` | boolean | No | Defaults to `true` | Whether promotions require governance approval. |
| `requires_backup` | boolean | No | Defaults to `false` | Whether a backup is required before promotion. |

```json
{
  "connection_id": "550e8400-e29b-41d4-a716-446655440000",
  "name": "Staging",
  "kind": "staging",
  "promotion_order": 1,
  "requires_approval": true,
  "requires_backup": false
}
```

### Response

Status: `201`

Returns a single `MigrationEnvironmentResponse` object (same shape as items in the list response).

```json
{
  "id": "uuid",
  "workspace_id": "uuid",
  "connection_id": "uuid",
  "name": "Staging",
  "kind": "staging",
  "promotion_order": 1,
  "requires_approval": true,
  "requires_backup": false,
  "created_by": "uuid",
  "created_at": "2026-06-28T12:00:00+00:00",
  "updated_at": "2026-06-28T12:00:00+00:00"
}
```

### Backend behavior

- Validates admin role.
- Validates that `connection_id` exists in the workspace.
- Creates the environment row.
- On `IntegrityError` (duplicate name), rolls back and returns 409.
- Refreshes the row and emits a governance event `migration_promotion_environment_created` (workspace audit, same transaction, `get_db` commits).
- Returns the created row.

### Frontend behavior

- On 201, add the environment to the local list and show a success banner.
- On 409, show "Promotion environment name already exists."
- On 404, show that the selected connection was not found.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Environment created. |
| `403` | Insufficient role. |
| `404` | Connection not found in the workspace. |
| `409` | Environment name already exists. |
| `422` | Request body validation failed. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `CONNECTION_NOT_FOUND` | 404 | `connection_id` does not exist in the workspace. |
| `PROMOTION_ENVIRONMENT_CONFLICT` | 409 | Name already exists. |

---

## PATCH /environments/{environment_id}

Update an existing promotion environment. Partial update -- only fields included in the request body are changed.

### Frontend intent

Call this route from the environment settings panel when the user changes the name, kind, promotion order, or governance flags. On success, refresh the environment detail. On 409, show the conflict message.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `environment_id` | UUID | Yes | Valid UUID | The environment to update. |

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | No | 1-80 characters, trimmed | New display name. |
| `kind` | string | No | One of: `development`, `staging`, `production`, `custom` | New classification. |
| `promotion_order` | integer | No | 0-10000 | New sort rank. |
| `requires_approval` | boolean | No | -- | Toggle approval requirement. |
| `requires_backup` | boolean | No | -- | Toggle backup requirement. |

At least one field must be provided; sending an empty body returns 422.

```json
{
  "name": "Production",
  "requires_backup": true
}
```

### Response

Status: `200`

Returns the updated `MigrationEnvironmentResponse`.

### Backend behavior

- Validates admin role.
- Looks up the environment by ID scoped to the workspace. Returns 404 if not found.
- Applies only the fields included in the request (`exclude_unset=True`).
- On `IntegrityError`, rolls back and returns 409.
- Refreshes the row and emits a governance event `migration_promotion_environment_updated` with the `updates` payload (same transaction).
- Returns the updated row.

### Frontend behavior

- On 200, update the environment in the local list.
- On 404, the environment was deleted by another user -- remove it from the UI.
- On 409, show "Promotion environment update conflicts with an existing environment."

### Status Codes

| Code | When |
| --- | --- |
| `200` | Environment updated. |
| `403` | Insufficient role. |
| `404` | Environment not found. |
| `409` | Name conflict with another environment. |
| `422` | No fields provided or validation failure. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `PROMOTION_ENVIRONMENT_NOT_FOUND` | 404 | Environment does not exist in the workspace. |
| `PROMOTION_ENVIRONMENT_CONFLICT` | 409 | Update conflicts with an existing environment. |

---

## DELETE /environments/{environment_id}

Hard-delete a promotion environment. Environments are mutable pipeline config (not durable lineage like series), so deletion is immediate with no soft-delete or blocking on active promotion runs. Historical `MigrationRecord.meta.environment_id` retains the UUID for audit, but future `_assert_promotion_environment_policy` lookups fall back to the next environment for the connection (or no environment) — same outcome as toggling `requires_approval`/`requires_backup` to false.

### Frontend intent

Call this route from the environments management page when the user confirms deletion. On 204, remove the environment from the local list. On 404, it was already deleted by another user.

### Authentication

Bearer token required. Minimum workspace role: **admin**. Share-link guests are blocked.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `environment_id` | UUID | Yes | Valid UUID | The environment to delete. |

No request body.

### Response

Status: `204` — no body.

```txt
(empty body)
```

### Backend behavior

- Validates admin role and workspace scoping (`workspace_id` + `id`).
- Hard-deletes the `MigrationEnvironment` row via `service.delete_promotion_environment`; flush only (`get_db` commits).
- Emits a governance event `migration_promotion_environment_deleted` (same transaction, auditable in `GET /{connection_id}/events`).
- Returns 404 if the environment does not exist in the workspace.
- No blocking on non-terminal promotion runs (prevents immortal config). If retention of policy history is needed later, add a soft-delete column — not a `409` here.

### Frontend behavior

- On 204, remove the environment from the UI and show a success toast.
- On 404, remove it from the UI (already gone).
- On 403, show insufficient-role message.

### Status Codes

| Code | When |
| --- | --- |
| `204` | Environment deleted. |
| `403` | Insufficient role. |
| `404` | Environment not found in the workspace. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `PROMOTION_ENVIRONMENT_NOT_FOUND` | 404 | Environment does not exist in the workspace. |

---

## POST /{source_connection_id}/series/{series_id}/promotion-runs

Create a new promotion run that packages migrations from a source series for promotion to a target connection. Introspects the source schema and creates a signed, checksummed bundle export.

### Frontend intent

Call this route from the promotion workflow when the user selects a source series and target connection, then clicks "Start Promotion". On 201, navigate to the promotion run detail page. On 400, show the bundle error message.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `source_connection_id` | UUID | Yes | Must be a valid connection in the workspace | Source connection. |
| `series_id` | UUID | Yes | Must be a valid series on the source connection | Source series to promote from. |

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `target_connection_id` | UUID | Yes | Must be a valid connection in the workspace | Target connection to promote to. |
| `migration_ids` | array of UUIDs | No | Max 500 items | Specific migrations to include. If omitted, all eligible migrations in the series are included. |
| `base_migration_id` | UUID | No | -- | Starting point for the promotion. Migrations after this point are included. |
| `retention_days` | integer | No | 1-3650. Defaults to the system default. | How long the promotion bundle is retained. |
| `source_schema` | string | No | 1-63 characters. Defaults to `public`. | PostgreSQL schema name on the source connection. |
| `target_environment_id` | UUID | No | Must be one of the target connection's environments | The environment whose policy (approval, backup) governs the apply. Kept on the run as `target_environment_id`, so import need not repeat it. Unknown: `404` `PROMOTION_ENVIRONMENT_NOT_FOUND`; another connection's: `409` `PROMOTION_ENVIRONMENT_CONFLICT`. |

```json
{
  "target_connection_id": "550e8400-e29b-41d4-a716-446655440000",
  "migration_ids": null,
  "base_migration_id": null,
  "retention_days": 90,
  "source_schema": "public",
  "target_environment_id": "8a3f0c2e-51b4-4c1e-9a77-0d2e6b1f4c90"
}
```

### Response

Status: `201`

```json
{
  "id": "uuid",
  "workspace_id": "uuid",
  "source_connection_id": "uuid",
  "target_connection_id": "uuid",
  "source_series_id": "uuid",
  "target_environment_id": "uuid",
  "status": "draft",
  "bundle_checksum": "sha256:...",
  "drift_report": {},
  "created_by": "uuid",
  "created_at": "2026-06-28T12:00:00+00:00",
  "updated_at": "2026-06-28T12:00:00+00:00",
  "items": [
    {
      "id": "uuid",
      "source_migration_id": "uuid",
      "target_migration_id": null,
      "order_index": 0,
      "status": "pending",
      "created_at": "2026-06-28T12:00:00+00:00"
    }
  ],
  "bundle_export_id": "uuid"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Promotion run identifier. |
| `workspace_id` | UUID | Owning workspace. |
| `source_connection_id` | UUID | Connection migrations are promoted from. |
| `target_connection_id` | UUID | Connection migrations are promoted to. |
| `source_series_id` | UUID | Series on the source connection. |
| `target_environment_id` | UUID or null | The target connection's environment whose policy governs the apply, chosen at start or import. `null` when none was chosen (or it was deleted): the target connection's highest-ordered environment then governs. |
| `status` | string | Promotion lifecycle status. |
| `bundle_checksum` | string | SHA-256 checksum of the migration bundle. |
| `drift_report` | object or null | `null` until a drift check has run. Then `{status (clean, warning, requires_review, hard_block), findings, introspection_timestamp, target_schema_epoch, target_schema_checksum, expected_schema_checksum, expected_base_source}`. Each finding has `code` (a closed set: `MISSING_EXTENSION`, `MISSING_PREREQUISITE_OBJECT`, `TARGET_ONLY_CHANGE`, `COLUMN_DEFAULT_DRIFT`, `AFFECTED_OBJECT_DRIFT`, `INDEX_DRIFT`, `PRIMARY_KEY_DRIFT`, `FOREIGN_KEY_DRIFT`, `UNIQUE_CONSTRAINT_DRIFT`, `CHECK_CONSTRAINT_DRIFT`, `RLS_DRIFT`, `POLICY_DRIFT`, `ENUM_DRIFT`, `APPLIED_SOURCE_CHECKSUM_MISMATCH`, `SOURCE_ALREADY_APPLIED_DIFFERENT_ID`, `MISSING_MIGRATION_EXTENSION_PREREQUISITE`), `severity` (`hard_block`, `requires_review`, `warning`), `message`, and the keys that kind of finding has (`extension`, `object_key`, `scope`, `object_kind`, `schema_name`, `table_name`, `object_name`, `drift_category`, `review_reason`, `hard_block_reason`, `source_migration_id`, `target_migration_id`); the rest are `null`. |
| `created_by` | UUID or null | Actor who initiated the promotion. |
| `created_at` | string or null | ISO timestamp. |
| `updated_at` | string or null | ISO timestamp. |
| `items` | array | Ordered list of promotion items (one per migration). |
| `bundle_export_id` | UUID or null | ID of the associated bundle export. |

### Backend behavior

- Validates admin role and that both source and target connections exist in the workspace.
- Introspects the source database schema for the given `source_schema`.
- Calls `create_promotion_run_from_series` which packages the migrations into a signed, checksummed bundle export.
- The bundle is persisted and can be retrieved later via the bundle endpoint.
- On bundle creation failure, returns 400 with the error.

### Frontend behavior

- On 201, navigate to the promotion run detail and show the drift-check step.
- On 400, show the bundle error message to the user.
- On 404, show that the source or target connection was not found.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Promotion run created. |
| `400` | Bundle creation failed (invalid migrations, empty series, etc.). |
| `403` | Insufficient role. |
| `404` | Source or target connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `CONNECTION_NOT_FOUND` | 404 | Source or target connection not found in the workspace. |
| `PROMOTION_ENVIRONMENT_NOT_FOUND` | 404 | `target_environment_id` is not an environment in this workspace. |
| `PROMOTION_ENVIRONMENT_CONFLICT` | 409 | `target_environment_id` belongs to a different connection than the target. |
| `PROMOTION_BUNDLE_INVALID` | 400 | Bundle creation failed. |

---

## POST /promotion-runs/{promotion_run_id}/drift-check

Run a drift analysis between the source bundle's expected schema and the target connection's live schema. Updates the promotion run status to `ready` or `blocked` based on drift severity.

### Frontend intent

Call this route after creating a promotion run, as step 2 of the promotion workflow. On success, inspect `drift_report` and `status` to decide whether to proceed with import. If `status` is `blocked`, show the drift report and prevent the user from proceeding.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `promotion_run_id` | UUID | Yes | Valid UUID | The promotion run to check. |

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `expected_base_schema` | object | No | A full schema snapshot, the shape `GET /schema/{connection_id}` returns | Override the expected base schema. If omitted, the backend resolves it from the bundle or by introspecting the source. |
| `target_live_schema` | object | No | A full schema snapshot, as above | Override the target live schema. If omitted, the backend introspects the target connection. |
| `target_schema` | string | No | 1-63 characters. Defaults to `public`. | PostgreSQL schema name on the target connection. |

```json
{
  "target_schema": "public"
}
```

### Response

Status: `200`

Returns the updated `PromotionRunResponse` with `drift_report` populated and `status` set to `ready` or `blocked`.

| Field | Type | Notes |
| --- | --- | --- |
| `status` | string | `ready` if drift is acceptable, `blocked` if hard drift detected. |
| `drift_report` | object | The drift report described under `PromotionRunResponse`. |

### Backend behavior

- Validates admin role.
- Loads the promotion run and its bundle export.
- If `status` is not `applying`, `applied`, or `cancelled`, transitions to `drift_checking`.
- Resolves expected base schema: from request override, from bundle, or by introspecting the source connection.
- Resolves target live schema: from request override or by introspecting the target connection.
- Compares source migrations against target applied migrations and schema state.
- Computes drift report with severity analysis.
- Sets `status` to `blocked` if drift report status is `hard_block`, otherwise sets to `ready`.
- Emits a `migration_promotion_drift_checked` governance event.

### Frontend behavior

- On `status: "ready"`, enable the "Import" step.
- On `status: "blocked"`, show the drift report and disable import.
- Display `drift_report` findings for manual review regardless of status.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Drift check completed. |
| `403` | Insufficient role. |
| `404` | Promotion run or connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `CONNECTION_NOT_FOUND` | 404 | Source or target connection not found. |
| `PROMOTION_BUNDLE_NOT_FOUND` | 404 | Bundle export was not found for this promotion run. |

---

## GET /promotion-runs/{promotion_run_id}

Retrieve a single promotion run by ID with its items and bundle reference.

### Frontend intent

Call this route to render the promotion run detail page or to poll the promotion status during an active promotion workflow.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `promotion_run_id` | UUID | Yes | Valid UUID | The promotion run to retrieve. |

### Response

Status: `200`

```json
{
  "id": "7b7a6c5d-4e3f-2a1b-0c9d-8e7f6a5b4c3d",
  "workspace_id": "9b2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "source_connection_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "source_series_id": "3b3e2d5f-8e88-4a1a-ad19-2d3b5c7e9f01",
  "target_connection_id": "4c4f3e6a-9f99-4b2b-be2a-3e4c6d8f0a12",
  "status": "ready",
  "bundle_checksum": "sha256:...",
  "bundle_export_id": null,
  "drift_report": null,
  "items": [],
  "created_by": "5d5a4b3c-1a09-4e8d-9c7b-6a5f4e3d2c1b",
  "created_at": "2026-06-20T16:00:00Z",
  "updated_at": "2026-06-20T16:00:00Z"
}
```

Returns a `PromotionRunResponse` (same shape as the create response).

### Backend behavior

- Validates viewer role.
- Loads the promotion run scoped to the workspace.
- Loads associated promotion items and bundle export reference.

### Frontend behavior

- Use `status` to determine the current step in the promotion workflow.
- Use `items` to show per-migration promotion progress.
- Use `bundle_export_id` to link to the bundle detail.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Promotion run returned. |
| `403` | Insufficient role. |
| `404` | Promotion run not found in this workspace. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks viewer role. |

---

## POST /promotion-runs/{promotion_run_id}/import

Import the promotion bundle into the target connection, creating migration records on the target side.

### Frontend intent

Call this route as step 3 of the promotion workflow, after drift-check passes. On success, the promotion run's items will have `target_migration_id` populated. The user can then proceed to apply.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `promotion_run_id` | UUID | Yes | Valid UUID | The promotion run to import. |

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `target_environment_id` | UUID | No | Must be one of the target connection's environments | Defaults to the run's `target_environment_id`. When the run already has one, a different value is refused with `409` `PROMOTION_ENVIRONMENT_CONFLICT`; when it has none, this value is kept on the run. |
| `target_schema` | string | No | 1-63 characters. Defaults to `public`. | PostgreSQL schema name on the target connection. |

```json
{
  "target_environment_id": "550e8400-e29b-41d4-a716-446655440000",
  "target_schema": "public"
}
```

### Response

Status: `200`

Returns the updated `PromotionRunResponse` with items now containing `target_migration_id` values.

### Backend behavior

- Validates admin role.
- Loads the promotion run and its bundle.
- Resolves the target connection URL.
- Settles the environment: the body's `target_environment_id`, else the run's; it must belong to the target connection and is then kept on the run.
- Determines the current target schema epoch and checksum.
- Calls `import_migration_bundle_to_target` which creates migration records on the target connection from the bundle payload.
- Returns the updated promotion run with imported items.

### Frontend behavior

- On success, show the imported migrations and enable the "Apply" step.
- On 400, show the import error.
- On 404, show that the target connection or bundle was not found.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Import completed. |
| `400` | Import failed (bundle invalid, schema mismatch, etc.). |
| `403` | Insufficient role. |
| `404` | Promotion run, connection, or bundle not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `CONNECTION_NOT_FOUND` | 404 | Target connection not found. |
| `PROMOTION_BUNDLE_NOT_FOUND` | 404 | Bundle export not found. |
| `PROMOTION_ENVIRONMENT_NOT_FOUND` | 404 | `target_environment_id` is not an environment in this workspace. |
| `PROMOTION_ENVIRONMENT_CONFLICT` | 409 | `target_environment_id` belongs to another connection, or differs from the one the run already has. |
| `PROMOTION_IMPORT_INVALID` | 400 | Import failed due to bundle or schema issues. |

---

## POST /promotion-runs/{promotion_run_id}/apply

Apply the imported promotion migrations to the target database. Executes the SQL against the target connection.

### Frontend intent

Call this route as the final step of the promotion workflow. On success, the promotion run transitions to `applied`. On 409, show the drift or governance block message.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `promotion_run_id` | UUID | Yes | Valid UUID | The promotion run to apply. |

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `current_target_schema_epoch` | integer | No | -- | Optimistic concurrency: the schema epoch the frontend last saw on the target. |
| `current_target_schema_checksum` | string | No | 1-128 characters | Optimistic concurrency: the schema checksum the frontend last saw. |
| `target_schema` | string | No | 1-63 characters. Defaults to `public`. | PostgreSQL schema name. |
| `force_apply` | boolean | No | Defaults to `false` | Use the audited force-apply path for emergency applies. Requires `admin` API key scope (`403` `API_KEY_SCOPE_INSUFFICIENT`) and a role in the target connection's `force_apply_allowed_roles`, or the request gets `403` `INSUFFICIENT_ROLE`. |
| `force_reason` | string | No | 1-2000 characters. Required when `force_apply=true`. | Stored in audit history. |
| `confirmed` | boolean | No | Defaults to `false` | Required for destructive or security-sensitive promotions. |
| `confirm_token` | string | No | 8-512 characters | Required for destructive or security-sensitive promotions. |
| `backup_id` | UUID | No | -- | Required when the effective backup-before-apply policy applies. |
| `idempotency_key` | string | No | 8-160 characters | Prevents duplicate apply on retry. |
| `async_apply` | boolean | No | Defaults to `false` | Run the migration in a background worker instead of inside the request. |
| `auto_backup` | boolean | No | Defaults to `false` | Take a snapshot backup before the migration runs. |

```json
{
  "target_schema": "public",
  "force_apply": false,
  "confirmed": true
}
```

### Response

Status: `200`

Returns the updated `PromotionRunResponse` with `status` reflecting the apply outcome.

### Backend behavior

- Validates admin role.
- Resolves the current target schema epoch and checksum (from request or by introspection).
- Opens a PostgreSQL connection to the target database.
- Calls `apply_promotion_run` which executes each migration SQL in order against the target.
- On drift staleness, returns 409 with `PROMOTION_DRIFT_STALE`. If applying a promotion run is rejected because its drift report is stale, missing, expired (older than 15 minutes), or hard-blocking, the run's status is set to `blocked` and a `migration_promotion_status_changed` event is emitted before the API returns 409 `PROMOTION_DRIFT_STALE`. A later drift-check returns the run to `ready` when the new report is not hard-blocking. Rejections for warning drift without force approval, or `requires_review` drift without review approval evidence, leave the run `ready`.
- On governance block, returns the governance block response.
- Closes the PostgreSQL connection in the `finally` block.

### Frontend behavior

- On success, show a "Promotion applied" banner and refresh the promotion run detail.
- On 409 with `PROMOTION_DRIFT_STALE`, the run is now `blocked` (see Backend behavior) — re-run drift-check to return it to `ready`, then retry the apply. A refusal for warning drift without force approval, or `requires_review` drift without review approval evidence, leaves the run `ready`: supply the force approval or the review approval evidence instead of re-checking drift.
- On 409 `PROMOTION_ENVIRONMENT_POLICY_CONFIRMATION_REQUIRED`, show the confirm dialog and retry with `confirmed: true` and the `confirm_token` from the `CONFIRMATION_CHALLENGE` in `detail.warnings`. The one token confirms every migration in the run that needs it. See [Confirmation tokens](#confirmation-tokens).
- On governance block, show the block reason and next actions.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Promotion applied. |
| `403` | Insufficient role. |
| `404` | Promotion run or connection not found. |
| `409` | Drift detected since last check, or governance block. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `API_KEY_SCOPE_INSUFFICIENT` | 403 | API key lacks `admin` scope when `force_apply=true`. |
| `READ_ONLY_CONNECTION` | 403 | Target connection cannot write or session is read-only. |
| `PROMOTION_DRIFT_STALE` | 409 | The drift report is stale, missing, expired (older than 15 minutes), or hard-blocking. The run is set to `blocked` and a `migration_promotion_status_changed` event is emitted before the 409 is returned; a later drift-check returns it to `ready` when the new report is not hard-blocking. Warning drift without force approval, or `requires_review` drift without review approval evidence, is also `PROMOTION_DRIFT_STALE` but leaves the run `ready`. |
| `CONNECTION_NOT_FOUND` | 404 | Target connection not found. |

---

## POST /promotion-runs/{promotion_run_id}/cancel

Cancel an active promotion run. Prevents any further apply operations on this run.

### Frontend intent

Call this route when the user clicks "Cancel Promotion" on an in-progress promotion run. On success, refresh the promotion run detail to show the cancelled state.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `promotion_run_id` | UUID | Yes | Valid UUID | The promotion run to cancel. |

No request body.

### Response

Status: `200`

Returns the updated `PromotionRunResponse` with `status: "cancelled"`.

```json
{
  "id": "7b7a6c5d-4e3f-2a1b-0c9d-8e7f6a5b4c3d",
  "status": "cancelled",
  "updated_at": "2026-06-20T16:05:00Z"
}
```

### Backend behavior

- Validates admin role.
- Calls `cancel_promotion_run` which transitions the run to `cancelled` status.
- Cancellation is blocked if the run is in certain terminal states (returns governance block).

### Frontend behavior

- On success, update the promotion run status to `cancelled` and disable further actions.
- On governance block, show the block reason.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Promotion run cancelled. |
| `403` | Insufficient role. |
| `404` | Promotion run not found. |
| `409` | Cancellation blocked (run already applied or in a non-cancellable state). |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |

---

## GET /promotion-runs/{promotion_run_id}/bundle

Retrieve the signed migration bundle associated with a promotion run. Includes the full bundle payload, checksum, signature, and redaction summary.

### Frontend intent

Call this route to inspect the promotion bundle contents, verify the checksum, or display the bundle for manual review before applying.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `promotion_run_id` | UUID | Yes | Valid UUID | The promotion run whose bundle to retrieve. |

### Response

Status: `200`

```json
{
  "export_id": "uuid",
  "bundle_checksum": "sha256:...",
  "signature": "string | null",
  "expires_at": "2026-09-28T12:00:00+00:00",
  "encryption_key_id": "string | null",
  "redaction_summary": {},
  "bundle": {
    "format_version": 1,
    "canonicalization_version": 1,
    "workspace_id": "uuid",
    "source_connection_id": "uuid",
    "source_series_id": "uuid",
    "base_migration_id": null,
    "created_at": "2026-09-21T12:00:00+00:00",
    "bundle_checksum": "sha256:...",
    "signature": "string",
    "migrations": []
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `export_id` | UUID | Bundle export identifier. |
| `bundle_checksum` | string | SHA-256 checksum of the bundle contents. |
| `signature` | string or null | Cryptographic signature if signing is enabled. |
| `expires_at` | string or null | ISO timestamp when the bundle expires. |
| `encryption_key_id` | string or null | Key identifier if bundle encryption is enabled. |
| `redaction_summary` | object or null | `{redacted, policy}`. |
| `bundle` | object | The signed bundle, closed shape: `format_version`, `canonicalization_version`, `workspace_id`, `source_connection_id`, `source_series_id`, `base_migration_id`, `created_at`, `bundle_checksum`, `signature`, `expected_base` (`{source, captured_at, schema_checksum, schema}` with a full schema snapshot, absent when none was captured) and `migrations`, each `{source_migration_id, version, label, label_redacted, checksum, executable_sql_checksum, up_sql, down_sql, executable_sql, preview_sql_redacted, parent_source_migration_id, order_index, generated_by, meta}`. |

### Backend behavior

- Validates viewer role.
- Loads the promotion run scoped to the workspace.
- Loads the bundle export and its payload.
- Returns 404 if no bundle export exists for this run.

### Frontend behavior

- Display the bundle contents for review.
- Use `bundle_checksum` to verify integrity.
- If `expires_at` is in the past, warn the user that the bundle has expired.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Bundle returned. |
| `403` | Insufficient role. |
| `404` | Promotion run or bundle not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks viewer role. |
| `PROMOTION_BUNDLE_NOT_FOUND` | 404 | No bundle export exists for this promotion run. |

---

## GET /{connection_id}/series

List all migration series for a connection with filtering, sorting, and pagination. Series are enriched with governance summaries for each child migration.

### Frontend intent

Call this route to render the migration series list page. Use query parameters to filter by status or active flag, and to sort and paginate.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `status` | string | No | One of: `active`, `archived`, `merged`, `abandoned` | Filter by series status. |
| `is_active` | boolean | No | -- | Filter by whether the series is the currently active series. |
| `sort_by` | string | No | One of: `created_at`, `updated_at`, `name`, `status`, `last_activity_at`, `pending_count`. Defaults to `created_at`. | Sort field. |
| `sort_direction` | string | No | `asc` or `desc`. Defaults to `asc`. | Sort direction. |
| `limit` | integer | No | 1-100. Defaults to 50. | Maximum items per page. |
| `offset` | integer | No | >= 0. Defaults to 0. | Number of items to skip. |

### Response

Status: `200`

```json
{
  "items": [
    {
      "id": "uuid",
      "workspace_id": "uuid",
      "connection_id": "uuid",
      "name": "feature-auth",
      "description": "Auth table migrations",
      "status": "active",
      "base_migration_id": "uuid | null",
      "created_by": "uuid | null",
      "created_at": "2026-06-28T12:00:00+00:00",
      "updated_at": "2026-06-28T12:00:00+00:00",
      "archived_at": null,
      "merged_at": null,
      "retention_hold": false,
      "is_active": true,
      "retention_policy_state": {},
      "deletion_policy_state": {},
      "pending_count": 3,
      "applied_count": 5,
      "failed_count": 0,
      "head_migration": null,
      "tail_migration": null,
      "conflict_summary": {},
      "approval_summary": {},
      "last_activity_at": "2026-06-28T12:00:00+00:00",
      "migrations": []
    }
  ],
  "total": 1,
  "limit": 50,
  "offset": 0
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `items` | array | List of `MigrationSeriesResponse` objects. |
| `total` | integer | Total matching series after filtering. |
| `limit` | integer | Applied limit. |
| `offset` | integer | Applied offset. |
| `items[].id` | UUID | Series identifier. |
| `items[].status` | string | One of: `active`, `archived`, `merged`, `abandoned`. |
| `items[].is_active` | boolean | Whether this is the currently active series for the connection. |
| `items[].pending_count` | integer | Number of pending (unapplied) migrations in this series. |
| `items[].applied_count` | integer | Number of applied migrations. |
| `items[].failed_count` | integer | Number of failed migrations. |
| `items[].head_migration` | object or null | The most recent migration in the series. |
| `items[].tail_migration` | object or null | The earliest migration in the series. |
| `items[].conflict_summary` | object | Aggregated conflict data across the series. |
| `items[].approval_summary` | object | Aggregated governance approval data. |
| `items[].retention_hold` | boolean | Whether retention hold prevents automatic cleanup. |
| `items[].migrations` | array | Child migration rows with governance enrichment. |

### Backend behavior

- Validates viewer role and connection ownership.
- Loads all series for the connection from the service layer.
- Enriches each series' child migrations with governance summaries (approval status, apply window status, backup requirements, force-apply state).
- Applies status and `is_active` filters in-memory.
- Sorts by the requested field and direction.
- Applies offset/limit pagination.

### Frontend behavior

- Use `total`, `limit`, and `offset` for pagination controls.
- Use `is_active` to highlight the currently active series.
- Use `pending_count` to show migration backlog per series.
- Refresh after creating, archiving, activating, or merging a series.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Series list returned. |
| `403` | Insufficient role. |
| `404` | Connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks viewer role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection does not exist in the workspace. |

---

## GET /{connection_id}/series/tree

Get the full series tree for a connection. Returns the same data as the list endpoint but adds the `active_series_id` and a `contract` field for explicit typing.

### Frontend intent

Call this route to render the series tree visualization. The `active_series_id` field lets the frontend highlight the active branch without scanning the list.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

Query parameters: same as `GET /{connection_id}/series`. Default `limit` is 100. Max is `500` to support canvas-style visualizations that need every branch in one page.

### Response

Status: `200`

```json
{
  "items": [],
  "total": 0,
  "limit": 100,
  "offset": 0,
  "active_series_id": "uuid | null",
  "conflict_edges": [],
  "contract": "migration_series_tree.v1"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `active_series_id` | UUID or null | The ID of the currently active series, or null if none is active. |
| `conflict_edges` | array of ConflictEdge | Cross-connection, unordered-pair de-duplicated conflict edges. Each entry is `{migration_id, blocker_migration_id, severity, code, conflict_type}`. Derived from each migration's `meta.conflict_report`; the same underlying half-edges surfaced flat in `GET /{connection_id}/conflicts`. Bounded to 5000 entries. Order is not part of the contract. |
| `contract` | string | Always `"migration_series_tree.v1"`. Additive fields may be added under this version; existing keys and types stay stable. Use for response type discrimination. |

Each series item now also carries:

| Field | Type | Notes |
| --- | --- | --- |
| `merged_into_series_id` | UUID or null | Populated only when `status == "merged"`. The target series this branch merged into. Sourced from the latest completed `MigrationSeriesOperationAudit` for this source series. |
| `merged_into_migration_id` | UUID or null | The target migration id when recoverable (squashed migration id, else the last moved migration id). May be null for legacy merges predating the audit payload. |

All other fields are identical to the list response.

### Backend behavior

- Same as the list endpoint.
- Additionally scans the returned items to find the active series ID.
- Batches one extra query per call to load merge-audit targets keyed by source series id — no per-series N+1.
- Computes `conflict_edges` in-process from the migration records already loaded for the series response. No new tables or columns.

### Frontend behavior

- Use `active_series_id` to highlight the active branch in the tree.
- Use `contract` for type-safe response handling.
- For a spatial (canvas) view: draw fork edges from each series' `base_migration_id`, merge arcs from `merged_into_series_id` (and `merged_into_migration_id` when non-null), and conflict edges from the top-level `conflict_edges` array.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Series tree returned. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `403` | Insufficient role. |
| `404` | Connection not found. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |
| `422` | Invalid typed path or query parameters. The response uses the validation envelope documented above. |

### Error Codes

Same as `GET /{connection_id}/series`.

---

## POST /{connection_id}/series

Create a new migration series (branch). Does not switch the active series unless `activate=true`.

### Frontend intent

Call this route from the "New Branch" form. On 201, add the series to the list. If `activate=true` was set, also update the active series indicator. On 409, show the governance block message.

### Authentication

Bearer token required. Minimum workspace role: **editor**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | Yes | 1-120 characters, trimmed, must be non-empty after trim | Display name for the series. |
| `description` | string | No | Max 4000 characters, trimmed | Optional description. |
| `base_migration_id` | UUID | No | -- | The migration to branch from. If omitted, branches from the series head. |
| `copy_pending_changes` | boolean | No | Defaults to `false` | If true, copies pending migrations from the current active series into the new series. |
| `activate` | boolean | No | Defaults to `false` | If true, immediately makes this the active series. |
| `idempotency_key` | string | No | 8-128 characters, trimmed | Prevents duplicate creation on retry. |

```json
{
  "name": "feature-auth",
  "description": "Auth system migrations",
  "base_migration_id": null,
  "copy_pending_changes": false,
  "activate": true
}
```

### Response

Status: `201`

Returns a `MigrationSeriesResponse` object.

### Backend behavior

- Validates editor role and connection ownership.
- Creates the series via the service layer, which handles idempotency, base migration resolution, pending change copying, and optional activation.
- On `PermissionError`, returns 403.
- On `MigrationApplyBlocked`, returns the governance block response.
- On `ValueError`, returns 400 with the validation error.

### Frontend behavior

- On 201, add the series to the list.
- If `activate` was true, update the active series indicator in the UI.
- On 409, show the governance block message.
- On 400, show the validation error message.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Series created. |
| `400` | Validation failure (invalid name, duplicate, etc.). |
| `403` | Insufficient role. |
| `404` | Connection or base migration not found. |
| `409` | Governance block (e.g., series name conflict). |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks editor role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection does not exist in the workspace. |
| `INVALID_MIGRATION_SERIES_REQUEST` | 400 | Validation failure in the request. |

---

## GET /{connection_id}/series/{series_id}

Get a single migration series by ID, enriched with governance summaries for its child migrations.

### Frontend intent

Call this route to render the series detail page.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `series_id` | UUID | Yes | Valid UUID | The series to retrieve. |

### Response

Status: `200`

```json
{
  "id": "3b3e2d5f-8e88-4a1a-ad19-2d3b5c7e9f01",
  "connection_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "name": "feature-billing-v2",
  "status": "active",
  "created_at": "2026-06-20T10:00:00Z"
}
```

Returns a `MigrationSeriesResponse` object (same shape as items in the list response), enriched with governance summaries.

### Backend behavior

- Validates viewer role and connection ownership.
- Loads the series from the service layer.
- Enriches with governance summaries for child migrations.

### Frontend behavior

- Render the full series detail including migration list, governance status, and conflict summary.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Series returned. |
| `403` | Insufficient role. |
| `404` | Connection or series not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks viewer role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found. |

---

## PATCH /{connection_id}/series/{series_id}

Update a migration series' name, description, or retention hold. Partial update.

### Frontend intent

Call this route from the series settings panel when the user renames a series, edits the description, or toggles retention hold. On success, refresh the series detail.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | No | 1-120 characters, trimmed | New display name. |
| `description` | string | No | Max 4000 characters, trimmed | New description. |
| `retention_hold` | boolean | No | -- | Toggle retention hold to prevent automatic cleanup. |
| `idempotency_key` | string | No | 8-128 characters, trimmed | Prevents duplicate update on retry. |

At least one of `name`, `description`, or `retention_hold` must be provided; sending none returns 422.

```json
{
  "name": "feature-auth-v2",
  "retention_hold": true
}
```

### Response

Status: `200`

Returns the updated `MigrationSeriesResponse`.

### Backend behavior

- Validates admin role and connection ownership.
- Calls the service layer which handles name uniqueness, idempotency, and update application.
- On `PermissionError`, returns 403.
- On `MigrationApplyBlocked`, returns the governance block response.
- On `ValueError`, returns 400.

### Frontend behavior

- On 200, update the series in the local list.
- On 400, show the validation error.
- On 409, show the governance block message.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Series updated. |
| `400` | Validation failure. |
| `403` | Insufficient role. |
| `404` | Connection or series not found. |
| `409` | Governance block. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found. |
| `INVALID_MIGRATION_SERIES_REQUEST` | 400 | No fields provided or name validation failed. |
| `SERIES_NAME_NOT_UNIQUE` | 409 | A series with this name already exists for the connection. |

---

## DELETE /{connection_id}/series/{series_id}

Delete an unreferenced leaf migration series and its unapplied draft migrations.

### Frontend intent

Call this route from the series settings or canvas context menu when the user deletes a scratch or abandoned branch. On success, remove the branch from the series canvas.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `series_id` | UUID | Yes | Valid UUID | The series to delete. |

### Response

Status: `200`

```json
{
  "status": "deleted",
  "series_id": "3b3e2d5f-8e88-4a1a-ad19-2d3b5c7e9f01",
  "series_name": "feature-billing-v2"
}
```

Returns a `DeleteMigrationSeriesResponse`:
- `status`: `"deleted"`
- `series_id`: UUID
- `series_name`: string

### Backend behavior

- Validates admin role and connection ownership.
- Rejects deletion with 409 `ACTIVE_SERIES_CANNOT_BE_DELETED` if the series is currently the active branch.
- Rejects deletion with 409 `SERIES_HAS_APPLIED_MIGRATIONS` if any applied migrations belong to this series.
- Rejects deletion with 409 `SERIES_HAS_CHILD_BRANCHES` if any child branches or descendant migrations reference this series.
- Deletes all unapplied draft migrations belonging to this series.
- Deletes the `MigrationSeries` database row and emits a `migration_series_deleted` governance audit event.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Series successfully deleted. |
| `403` | Insufficient role (requires admin). |
| `404` | Connection or series not found. |
| `409` | Conflict (active series, applied migrations, or child branches exist). |
| `400` | The request was refused. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `MIGRATION_SERIES_NOT_FOUND` | 404 | Series not found. |
| `ACTIVE_SERIES_CANNOT_BE_DELETED` | 409 | Series is the active branch. |
| `SERIES_HAS_APPLIED_MIGRATIONS` | 409 | Series contains applied migrations. |
| `SERIES_HAS_CHILD_BRANCHES` | 409 | Child branches reference this series. |

---

## POST /{connection_id}/series/{series_id}/activate

Activate a migration series, making it the current working branch. Deactivates the previously active series.

### Frontend intent

Call this route when the user clicks "Activate" on a series. On success, update the active series indicator and refresh the series list.

### Authentication

Bearer token required. Minimum workspace role: **editor**. Owners and admins may always activate. An editor may when the effective governance policy lists `editor` in `active_series_switch_allowed_roles` (the default list does); otherwise `403` `INSUFFICIENT_ROLE` with `required_role: "admin"`. The same list decides whether an editor may create a branch, including with `activate: true`, so the two paths always agree. The list cannot widen access below editor or narrow it for owners and admins. Share-link guests are rejected with 403.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `series_id` | UUID | Yes | Valid UUID | The series to activate. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | No | 8-128 characters | Prevents duplicate activation on retry. |

No request body.

### Response

Status: `200`

```json
{
  "previous_series": null,
  "new_series": {},
  "pending_count": 3,
  "warnings": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `previous_series` | object or null | The previously active series, or null if none was active. `MigrationSeriesResponse` shape. |
| `new_series` | object | The newly activated series. `MigrationSeriesResponse` shape. |
| `pending_count` | integer | Number of pending migrations in the newly activated series. |
| `warnings` | array of strings | Any warnings about the activation (e.g., pending conflicts). |

### Backend behavior

- Validates the editor floor and connection ownership, then the policy's `active_series_switch_allowed_roles` for editors.
- Calls `activate_migration_series` which deactivates the current active series and activates the requested one.
- Returns both the previous and new series for the frontend to update state atomically.
- On `PermissionError`, returns 403.
- On `MigrationApplyBlocked`, returns the governance block response.
- On `ValueError`, returns 400.

### Frontend behavior

- On success, update the active series indicator.
- If `previous_series` is not null, update its state to show it is no longer active.
- Show any warnings to the user.
- Refresh the migration timeline to show the new active series' migrations.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Series activated. |
| `400` | Series cannot be activated (already active, invalid state). |
| `403` | Insufficient role. |
| `404` | Connection or series not found. |
| `409` | Governance block. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found. |
| `INVALID_MIGRATION_SERIES_REQUEST` | 400 | Series is in an invalid state for activation. |

---

## POST /{connection_id}/series/{series_id}/archive

Archive a migration series. Archived series are hidden from the default list view and are subject to retention policy cleanup.

### Frontend intent

Call this route when the user clicks "Archive" on a series. On success, remove the series from the active list or update its status indicator.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `series_id` | UUID | Yes | Valid UUID | The series to archive. |

Body (optional): `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | No | 8-128 characters, trimmed | Prevents duplicate archive on retry. |

### Response

Status: `200`

```json
{
  "id": "3b3e2d5f-8e88-4a1a-ad19-2d3b5c7e9f01",
  "status": "archived",
  "archived_at": "2026-06-20T16:10:00Z"
}
```

Returns the updated `MigrationSeriesResponse` with `status: "archived"` and `archived_at` populated.

### Backend behavior

- Validates admin role and connection ownership.
- Calls `archive_migration_series` which transitions the series to `archived` status and sets `archived_at`.
- Cannot archive the currently active series (returns governance block).
- On `PermissionError`, returns 403.
- On `MigrationApplyBlocked`, returns governance block response.
- On `ValueError`, returns 400.

### Frontend behavior

- On success, update the series status to `archived`.
- Remove from the default (unfiltered) series list or show with an "Archived" badge.
- On 409, show the block reason (e.g., "Cannot archive the active series").

### Status Codes

| Code | When |
| --- | --- |
| `200` | Series archived. |
| `400` | Series cannot be archived (invalid state transition). |
| `403` | Insufficient role. |
| `404` | Connection or series not found. |
| `409` | Governance block (e.g., series is active). |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found. |
| `INVALID_MIGRATION_SERIES_REQUEST` | 400 | Invalid state transition. |

---

## POST /{connection_id}/series/{series_id}/restore

Restore an archived migration series back to active status.

### Frontend intent

Call this route when the user clicks "Restore" on an archived series. On success, the series reappears in the default list.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `series_id` | UUID | Yes | Valid UUID | The series to restore. |

Body (optional): `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | No | 8-128 characters, trimmed | Prevents duplicate restore on retry. |

### Response

Status: `200`

```json
{
  "id": "3b3e2d5f-8e88-4a1a-ad19-2d3b5c7e9f01",
  "status": "active",
  "updated_at": "2026-06-20T16:15:00Z"
}
```

Returns the updated `MigrationSeriesResponse` with `status` restored to its pre-archive value.

### Backend behavior

- Validates admin role and connection ownership.
- Calls `restore_migration_series` which transitions the series out of `archived` status.
- On `PermissionError`, returns 403.
- On `MigrationApplyBlocked`, returns governance block response.
- On `ValueError`, returns 400.

### Frontend behavior

- On success, update the series status and add it back to the default list.
- On 400, show the validation error (e.g., series is not archived).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Series restored. |
| `400` | Series is not in an archivable state. |
| `403` | Insufficient role. |
| `404` | Connection or series not found. |
| `409` | Governance block. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found. |
| `INVALID_MIGRATION_SERIES_REQUEST` | 400 | Series is not archived. |

---

## GET /{connection_id}/series/{source_series_id}/compare/{target_series_id}

Compare two migration series to find common ancestors, divergent migrations, affected object overlaps, and merge readiness.

### Frontend intent

Call this route before rebasing or merging to show the user a diff between two series. Display the comparison results in a merge preview panel.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection both series belong to. |
| `source_series_id` | UUID | Yes | Valid UUID | The source series (the one being rebased or merged). |
| `target_series_id` | UUID | Yes | Valid UUID | The target series (the destination). |

### Response

Status: `200`

```json
{
  "source_series_id": "uuid",
  "target_series_id": "uuid",
  "common_ancestor": null,
  "common_ancestor_status": "COMMON_ANCESTOR_NOT_FOUND",
  "migrations_only_in_source": [],
  "migrations_only_in_target": [],
  "affected_object_overlap": [],
  "sql_checksum_overlap": [],
  "conflict_severity_summary": {"severity": "none", "affected_object_overlap_count": 0, "sql_checksum_overlap_count": 0, "destructive_overlap": false, "warning_count": 0},
  "projected_validation": {"valid": true, "checks": [], "codes": [], "error_codes": [], "projection_complete": true},
  "projection_uncertainty": {"uncertain": false, "codes": [], "fallback": null, "unsupported_sql_fragments": null},
  "merge_status": "safe",
  "warnings": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `source_series_id` | UUID | The source series. |
| `target_series_id` | UUID | The target series. |
| `common_ancestor` | object or null | The most recent common migration, or null if none exists. |
| `common_ancestor_status` | string | `found`, or `COMMON_ANCESTOR_NOT_FOUND` when the two series share no migration. |
| `migrations_only_in_source` | array | Migrations in the source but not the target. |
| `migrations_only_in_target` | array | Migrations in the target but not the source. |
| `affected_object_overlap` | array | Objects both series change: `conflict_id`, `type`, `schema_name`, `table_name`, `name`, `severity` (`hard_blocked` or `review`), `is_destructive`, `source_migrations` and `target_migrations` (each `{migration_id, version, operation, source}`, where `source` is `metadata` or `sql_parser`) and `suggested_strategies` (`rebase`, `squash`, `rename`, `accept`). |
| `sql_checksum_overlap` | array | `{checksum, source_migrations, target_migrations}`: migrations with identical SQL on both sides. |
| `conflict_severity_summary` | object | `severity` (`none`, `warning`, `review`, `hard_blocked`), the two overlap counts, `destructive_overlap` and `warning_count`. |
| `projected_validation` | object | `valid`, `checks` (each `{code, passed, severity, message}` plus the fields that check has: `migration_id`, `statement_index`, `object_ref`, `risk_level`, `required_approvals`, `policy`, `next_window`), `codes`, `error_codes`, and when a full projection ran `projection_complete`, `projection_confidence` (`complete`, `partial`, `unsupported`), `projection_errors`, `governance_policy_checks`, `full_projection_ran`, `base_schema_epoch`, `projected_schema_epoch_marker`. Keys a pass did not produce are `null`. |
| `projection_uncertainty` | object | `uncertain`, `codes`, `fallback` and, when a full projection ran, `unsupported_sql_fragments` (`migration_id`, `statement_index`, `reason`, `redacted_sql_snippet`). |
| `merge_status` | string | Overall merge readiness: `safe`, `requires_review`, `hard_blocked` or `resolved`. |
| `warnings` | array of strings | Human-readable warnings about the comparison. |

### Backend behavior

- Validates viewer role and connection ownership.
- Calls `compare_migration_series` which performs lineage analysis, object overlap detection, and schema projection validation.
- On `MigrationApplyBlocked`, returns governance block response.
- On `ValueError`, returns 400.

### Frontend behavior

- Show `merge_status` as a badge: green for `clean`, amber for `conflicts`, red for `blocked`.
- Show `affected_object_overlap` as a list of potentially conflicting database objects.
- Show `migrations_only_in_source` and `migrations_only_in_target` as the divergent migration lists.
- If `merge_status` is `clean`, enable the merge/rebase buttons.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Comparison returned. |
| `400` | Validation failure (same series, invalid IDs). |
| `403` | Insufficient role. |
| `404` | Connection or series not found. |
| `409` | Governance block. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks viewer role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found. |
| `INVALID_MIGRATION_SERIES_REQUEST` | 400 | Invalid comparison request. |

---

## POST /{connection_id}/series/{source_series_id}/rebase

Rebase a source series onto a target series. Moves the source series' pending migrations to follow the target series' head (or a specific target migration).

### Frontend intent

Call this route from the merge preview panel when the user chooses "Rebase". On success, refresh both series to show the updated lineage.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `source_series_id` | UUID | Yes | Valid UUID | The series to rebase. |

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `target_series_id` | UUID | Yes | -- | The series to rebase onto. |
| `target_migration_id` | UUID | No | -- | Specific migration in the target series to rebase after. If omitted, rebases onto the target series head. |
| `idempotency_key` | string | No | 8-128 characters, trimmed | Prevents duplicate rebase on retry. |

```json
{
  "target_series_id": "550e8400-e29b-41d4-a716-446655440000",
  "target_migration_id": null
}
```

### Response

Status: `200`

```json
{
  "source_series": {},
  "target_series": {},
  "comparison": {},
  "moved_migration_ids": ["uuid"],
  "squashed_migration_id": null,
  "warnings": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `source_series` | object | Updated source series. `MigrationSeriesResponse` shape. |
| `target_series` | object | Updated target series. `MigrationSeriesResponse` shape. |
| `comparison` | object | Post-operation comparison. `MigrationSeriesCompareResponse` shape. |
| `moved_migration_ids` | array of UUIDs | IDs of migrations that were moved during the rebase. |
| `squashed_migration_id` | UUID or null | Always null for rebase operations. |
| `warnings` | array of strings | Warnings about the rebase operation. |

### Backend behavior

- Validates admin role and connection ownership.
- Calls `rebase_migration_series` which re-parents pending migrations from the source series onto the target.
- On `PermissionError`, returns 403.
- On `MigrationApplyBlocked`, returns governance block response.
- On `ValueError`, returns 400.

### Frontend behavior

- On success, refresh both the source and target series.
- Show `moved_migration_ids` count as a confirmation message.
- Show any warnings to the user.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Rebase completed. |
| `400` | Validation failure (same series, no pending migrations, etc.). |
| `403` | Insufficient role. |
| `404` | Connection or series not found. |
| `409` | Governance block. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found. |
| `INVALID_MIGRATION_SERIES_REQUEST` | 400 | Invalid rebase request. |

---

## GET /{connection_id}/series/{source_series_id}/merge-conflicts/{target_series_id}

Inspect fine-grained object collisions and merge conflicts between two migration series before merging.

### Frontend intent

Call when opening the Series Merge preview dialog to render detected schema object collisions between branches, show resolution suggestions, and indicate whether merge is safe (`can_merge: true`) or blocked.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

Path parameters:

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Target connection UUID |
| `source_series_id` | UUID | Yes | Source series to merge from |
| `target_series_id` | UUID | Yes | Target series to merge into |

No query parameters or request body.

### Response

Status: `200`

```json
{
  "source_series_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "target_series_id": "3b3e2d5f-8e88-4a1a-ad19-2d3b5c7e9f01",
  "merge_status": "requires_review",
  "can_merge": true,
  "conflicts": [
    {
      "conflict_id": "c1f8a2b3c4d5e6f7a8b9c0d1e2f3a4b5",
      "type": "table",
      "schema_name": "public",
      "table_name": "users",
      "name": "users",
      "severity": "review_required",
      "is_destructive": false,
      "source_migrations": [
        {"migration_id": "5e5a4d3c-2b1a-0f9e-8d7c-6b5a4f3e2d1c", "version": "20260620_add_email", "operation": "alter", "source": "metadata"}
      ],
      "target_migrations": [
        {"migration_id": "6f6e5d4c-3b2a-1f0e-9d8c-7b6a5f4e3d2c", "version": "20260621_drop_email", "operation": "drop", "source": "metadata"}
      ],
      "suggested_strategies": ["rebase", "rename", "accept"]
    }
  ],
  "total_conflicts": 1
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `source_series_id` | UUID | Source series ID. |
| `target_series_id` | UUID | Target series ID. |
| `merge_status` | string | `"safe"`, `"requires_review"`, `"hard_blocked"`, or `"resolved"`. |
| `can_merge` | boolean | True if not hard-blocked. |
| `conflicts` | array | List of `MergeConflictItem` collision objects. |
| `total_conflicts` | integer | Total collisions detected. |

### Backend behavior

- Introspects DDL operations across both series branches up to their common merge base.
- Detects table, column, index, and constraint collisions.
- Evaluates collision severity and generates deterministic conflict IDs.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Collision analysis computed successfully. |
| `401` | Authentication required. |
| `403` | Insufficient role (viewer required). |
| `404` | Connection or series not found. |
| `400` | The request was refused. Branch on `code` in the error body. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

---

## POST /{connection_id}/series/{source_series_id}/merge

Merge a source series into a target series. Supports `move` mode (re-parent migrations) and `squash` mode (combine into a single migration).

### Frontend intent

Call this route from the merge preview panel when the user chooses "Merge". On success, refresh both series and the migration timeline.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `source_series_id` | UUID | Yes | Valid UUID | The series to merge from. |

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `target_series_id` | UUID | Yes | -- | The series to merge into. |
| `mode` | string | No | `move` or `squash`. Defaults to `move`. | `move` re-parents migrations individually. `squash` combines all source migrations into a single migration. |
| `squash_label` | string | No | 1-255 characters, trimmed | Label for the squashed migration. Only used in `squash` mode. |
| `idempotency_key` | string | No | 8-128 characters, trimmed | Prevents duplicate merge on retry. |
| `resolutions` | array of objects | No | -- | List of conflict resolution strategies. Each item: `{ "conflict_id": str, "strategy": "rebase"|"squash"|"rename"|"accept"|"custom_sql", "target_object_rename"?: str, "custom_sql"?: str }`. |

```json
{
  "target_series_id": "550e8400-e29b-41d4-a716-446655440000",
  "mode": "move"
}
```

### Response

Status: `200`

Returns a `MigrationSeriesOperationResponse` (same shape as the rebase response). In squash mode, `squashed_migration_id` is populated instead of `moved_migration_ids`.

| Field | Type | Notes |
| --- | --- | --- |
| `squashed_migration_id` | UUID or null | ID of the squashed migration, if `squash` mode was used. |

### Backend behavior

- Validates admin role and connection ownership.
- Rejects unknown `mode` values (request body uses `extra="forbid"`).
- Calls `merge_migration_series` which either moves or squashes migrations from source to target.
- In `squash` mode, creates a new migration combining all source SQL and supersedes the originals.
- On `PermissionError`, returns 403.
- On `MigrationApplyBlocked`, returns governance block response.
- On `ValueError`, returns 400.

### Frontend behavior

- On success, refresh both series and the migration timeline.
- In `squash` mode, show the new squashed migration.
- In `move` mode, show the count of moved migrations.
- Show any warnings to the user.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Merge completed. |
| `400` | Validation failure (same series, invalid mode, etc.). |
| `403` | Insufficient role. |
| `404` | Connection or series not found. |
| `409` | Governance block. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found. |
| `INVALID_MIGRATION_SERIES_REQUEST` | 400 | Invalid merge request. |

---

## POST /{connection_id}/series/{series_id}/simulate

Simulate applying all pending migrations in a series against the current live schema without mutating the target database. Returns projected schema state, validation results, and confidence metrics.

### Frontend intent

Call this route from the series detail page when the user clicks "Simulate" or "Preview". Use the result to show what the database schema would look like after all pending migrations are applied, and to surface any projected issues before real apply.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `series_id` | UUID | Yes | Valid UUID | The series to simulate. |

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | 1-63 characters. Defaults to `public`. | Target PostgreSQL schema. |
| `target_kind` | string | No | One of: `schema`, `table`, `column`, `index`, `enum_type`, `extension`. | Filter projection to a specific object kind. |
| `table_name` | string | No | 1-255 characters | Filter projection to a specific table. |
| `object_name` | string | No | 1-255 characters | Filter projection to a specific named object. |

```json
{
  "schema_name": "public",
  "target_kind": "table",
  "table_name": "users"
}
```

### Response

Status: `200`

```json
{
  "contract": "migration_series_simulation.v1",
  "live_state": {
    "base_schema_epoch": 5
  },
  "pending_projected_state": {},
  "source_mappings": [],
  "unsupported_sql_fragments": [],
  "warnings": [],
  "simulation_errors": [],
  "validation_summary": {},
  "dependency_graph": {},
  "projection_complete": true,
  "projection_confidence": "complete",
  "projection_completeness": {},
  "unsupported_or_uncertain_state": false,
  "base_schema_epoch_used": 5,
  "pending_head_migration_used": null,
  "projected_schema_epoch_marker": "base:5:tail:none",
  "ordered_migrations_included": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `contract` | string | Always `"migration_series_simulation.v1"`. |
| `live_state.base_schema_epoch` | integer | The schema epoch the simulation started from. |
| `pending_projected_state` | object | The projected schema after all migrations are applied. |
| `source_mappings` | array | Mapping of projected objects to their source migrations. |
| `unsupported_sql_fragments` | array | SQL statements that could not be projected. |
| `warnings` | array | Simulation warnings. |
| `simulation_errors` | array | Errors encountered during simulation. |
| `validation_summary` | object | Summary of validation checks. |
| `dependency_graph` | object | Object dependency graph across migrations. |
| `projection_complete` | boolean | Whether all SQL was fully projected. |
| `projection_confidence` | string | `full`, `partial`, or `low`. |
| `projection_completeness` | object | Detailed completeness breakdown. |
| `unsupported_or_uncertain_state` | boolean | True if any SQL could not be projected. |
| `base_schema_epoch_used` | integer | The schema epoch used as the simulation base. |
| `projected_schema_epoch_marker` | string | Opaque epoch marker after simulation (e.g. `base:5:tail:none`). Render verbatim, never parse. |
| `ordered_migrations_included` | array | The migrations included in the simulation, in order. |

### Backend behavior

- Validates viewer role and connection ownership.
- Introspects the live database schema.
- Loads the current schema epoch metadata.
- Runs the `ProjectedSchemaService.simulate()` engine which parses each pending migration's SQL, builds a projected schema, and validates constraints.
- Records an observability event (`simulation_complete` or `simulation_partial`).
- On simulation failure, records a `simulation_failed` observability event and re-raises.

### Frontend behavior

- Show `projection_confidence` as a badge: green for `full`, amber for `partial`, red for `low`.
- Show `unsupported_sql_fragments` as warnings if present.
- Show `simulation_errors` as errors.
- Use `pending_projected_state` to render a "projected schema" view.
- Use `projection_complete` to decide whether to show a "simulation incomplete" warning.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Simulation completed. |
| `403` | Insufficient role. |
| `404` | Connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `500` | Simulation engine failure. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks viewer role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found. |

---

## GET /{connection_id}/admin/diagnostics

Run read-only rollout diagnostics for a connection. Returns a comprehensive health check of the migration system covering series integrity, governance configuration, pending migration state, and backfill safety.

### Frontend intent

Call this route from the admin diagnostics panel. Show the diagnostic report with pass/warning status for each check. This is an admin-only read-only view.

### Authentication

Bearer token required. Minimum workspace role: **admin**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection to diagnose. |

### Response

Status: `200`

```json
{
  "contract": "migration_rollout_diagnostics.v1",
  "workspace_id": "uuid",
  "connection_id": "uuid",
  "generated_at": "2026-06-28T12:00:00+00:00",
  "status": "pass",
  "total_findings": 0,
  "checks": {
    "expired_approvals_not_marked_expired": {"count": 0, "items": []},
    "governance_policies_invalid": {"count": 0, "items": []},
    "invalid_parent_chains": {"count": 0, "items": []},
    "malformed_schema_change_metadata": {"count": 0, "items": []},
    "migration_event_backfill_boundaries": {"count": 0, "items": []},
    "missing_approval_records_for_review_required_migrations": {"count": 0, "items": []},
    "notification_outbox_failures_phase7_events": {"count": 0, "items": []},
    "orphaned_series_ids": {"count": 0, "items": []},
    "projection_cache_stale": {"count": 0, "items": []},
    "promotion_runs_stuck_non_terminal": {"count": 0, "items": []},
    "retention_exceeded": {"count": 0, "items": []},
    "stale_apply_leases": {"count": 0, "items": []}
  },
  "backfill_safety": {
    "migration_series_backfill_required": false,
    "approval_backfill_required": false,
    "event_backfill_required": false,
    "deployment_lifecycle_boundary": "Lifecycle events that cannot be reconstructed start at this diagnostic/deployment boundary."
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `contract` | string | Always `"migration_rollout_diagnostics.v1"`. |
| `workspace_id` | UUID | Workspace scoping. |
| `connection_id` | UUID or null | Connection scoping. |
| `generated_at` | string | ISO timestamp of when the diagnostics were generated. |
| `status` | string | `pass` or `warning`. Overall diagnostic status. |
| `total_findings` | integer | Total number of findings across all checks. |
| `checks` | object | Per-check diagnostic results. |
| `backfill_safety` | object | `migration_series_backfill_required`, `approval_backfill_required`, `event_backfill_required` (booleans) and `deployment_lifecycle_boundary` (text). `checks` is a closed object of twelve checks, each `{count, items}` with its own item shape (every item carries `id`, `workspace_id`, `connection_id` where it is about a row). |

### Backend behavior

- Validates admin role and connection ownership.
- Calls `collect_migration_rollout_diagnostics` which runs a suite of diagnostic checks.
- On `ValueError`, returns 400.

### Frontend behavior

- Show `status` as a green/amber badge.
- Expand `checks` into individual diagnostic cards.
- Show `total_findings` as a summary count.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Diagnostics returned. |
| `400` | Diagnostics collection failed. |
| `403` | Insufficient role. |
| `404` | Connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks admin role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found. |
| `INVALID_MIGRATION_SERIES_REQUEST` | 400 | Diagnostics request failed validation. |

---

## GET /{connection_id}/{migration_id}/conflict-diff

Get a detailed conflict diff for a specific migration, showing the before/after state of affected objects, incoming vs. pending projections, and recommended resolution actions.

### Frontend intent

Call this route from the conflict resolution panel to show a rich visual diff of what the migration changes and how it conflicts with other pending changes. Use the recommended actions to populate resolution option buttons.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `migration_id` | UUID | Yes | Valid UUID | The migration with conflicts. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | 1-63 characters. Defaults to `public`. | PostgreSQL schema. |

### Response

Status: `200`

```json
{
  "contract": "migration_conflict_diff.v1",
  "migration_id": "uuid",
  "connection_id": "uuid",
  "series_id": "uuid",
  "projection_complete": true,
  "unsupported_sql_fragments": [],
  "before_live_object_summary": {},
  "incoming_projected_object_summary": {},
  "pending_projected_object_summary": {},
  "final_projected_object_if_applied_in_current_order": {},
  "conflicts_by_object": [],
  "sql_preview": {},
  "recommended_actions": [
    {"code": "accept", "label": "Accept and apply in current order"}
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `contract` | string | Always `"migration_conflict_diff.v1"`. |
| `migration_id` | UUID | The migration being analyzed. |
| `connection_id` | UUID | The connection. |
| `series_id` | UUID | The series this migration belongs to. |
| `projection_complete` | boolean | Whether all SQL was fully projected. |
| `unsupported_sql_fragments` | array | SQL fragments that could not be analyzed. |
| `before_live_object_summary` | any | Current live state of affected objects. |
| `incoming_projected_object_summary` | object | What this migration would produce. |
| `pending_projected_object_summary` | object | What other pending migrations would produce. |
| `final_projected_object_if_applied_in_current_order` | object | Final state if all pending migrations are applied in current order. |
| `conflicts_by_object` | array | Per-object conflict details. |
| `sql_preview` | object | SQL preview with optional redaction per governance policy. |
| `recommended_actions` | array | Suggested resolution actions with `code` and `label`. |

### Backend behavior

- Validates viewer role and connection ownership.
- Introspects the live database schema.
- Loads current schema epoch metadata.
- Resolves the effective governance policy for SQL preview redaction.
- Calls `build_conflict_diff` which runs the projection engine and compares incoming vs. pending state.
- On `ValueError`, returns 400.

### Frontend behavior

- Use `conflicts_by_object` to render per-object conflict cards.
- Use `before_live_object_summary` and `incoming_projected_object_summary` for a before/after diff view.
- Use `recommended_actions` to populate resolution action buttons.
- If `projection_complete` is false, show a warning that the analysis is partial.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Conflict diff returned. |
| `400` | Migration not found or not conflicted. |
| `403` | Insufficient role. |
| `404` | Connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks viewer role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found. |
| `INVALID_MIGRATION_SERIES_REQUEST` | 400 | Migration not found or invalid request. |

---

## POST /{connection_id}/{migration_id}/explain-conflicts

Request an AI-generated explanation of the migration's conflicts. Uses the AI provider to analyze the conflict diff and produce an advisory with safety assessment.

### Frontend intent

Call this route from the conflict resolution panel when the user clicks "Explain with AI". Show the advisory text and safety assessment to help the user understand what the conflicts mean and how to resolve them.

### Authentication

Bearer token required. Minimum workspace role: **editor**. AI quota must be available for the workspace's plan (consumed per user).

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `migration_id` | UUID | Yes | Valid UUID | The migration to explain. |

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `use_thinking_model` | boolean | No | Defaults to `false` | Use the extended-thinking AI model for deeper analysis. |

```json
{
  "use_thinking_model": false
}
```

### Response

Status: `200`

```json
{
  "contract": "migration_conflict_ai_explanation.v1",
  "migration_id": "uuid",
  "connection_id": "uuid",
  "advisory": {
    "contract": "migration_conflict_ai_explanation.v1",
    "model": "string | null",
    "model_version": "string | null",
    "generated_at": "2026-06-28T12:00:00Z",
    "generated_by": "actor id",
    "retained_until": "datetime | null",
    "advisory_only": true,
    "explanation": "text, at most 8000 characters",
    "context_hash": "sha256-hex-string",
    "latency_ms": 1200,
    "safety": {
      "input_sanitized": true,
      "sql_bounded_and_redacted": true,
      "can_change_conflict_state": false,
      "can_approve": false,
      "can_force_apply": false,
      "can_modify_sql": false,
      "can_bypass_deterministic_recommendations": false
    }
  },
  "safety": {
    "input_sanitized": true,
    "sql_bounded_and_redacted": true,
    "can_change_conflict_state": false,
    "can_approve": false,
    "can_force_apply": false,
    "can_modify_sql": false,
    "can_bypass_deterministic_recommendations": false
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `contract` | string | Always `"migration_conflict_ai_explanation.v1"`. |
| `migration_id` | UUID | The migration analyzed. |
| `connection_id` | UUID | The connection. |
| `advisory` | object | The explanation as text (`explanation`) plus provenance: model, `generated_at`, `retained_until`, `context_hash`, `latency_ms`. `advisory_only` is always `true`. |
| `safety` | object | What the advisory is guaranteed not to have done. The `can_*` flags are always `false`: an advisory cannot change conflict state, approve, force-apply or modify SQL. |

The same `safety` object appears inside `advisory`. The durable event `migration_conflict_ai_explained` records the advisory without `explanation`.

### Backend behavior

- Validates editor role and connection ownership.
- Calls `explain_conflicts_with_ai` which builds the conflict context and sends it to the AI provider.
- Passes the workspace's plan tier for quota enforcement.
- On `MigrationApplyBlocked`, returns governance block response.
- On `ValueError`, returns 400.
- On AI quota exhaustion, returns 429.
- On AI quota service unavailability, returns 503.
- On AI feature disabled, returns 503.
- On AI context too large, returns 413.
- On AI provider error, returns 502.

### Frontend behavior

- Show a loading spinner while the AI processes.
- On success, display `advisory.explanation` and label it as advisory only. There is no summary or resolution recommendation: use `recommended_actions` from the conflict diff for those.
- On 429, show "AI quota exceeded" and suggest trying later.
- On 503, show "AI temporarily unavailable."

### Status Codes

| Code | When |
| --- | --- |
| `200` | Explanation generated. |
| `400` | Migration not found or not conflicted. |
| `403` | Insufficient role. |
| `404` | Connection not found. |
| `409` | Governance block. |
| `413` | AI context payload too large. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `429` | AI quota exhausted. |
| `502` | AI provider error. |
| `503` | AI quota service unavailable or AI features disabled. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks editor role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found. |
| `INVALID_MIGRATION_SERIES_REQUEST` | 400 | Migration not found or invalid. |

---

## POST /{connection_id}/{migration_id}/split

Split a single migration into multiple smaller migrations by partitioning its SQL statements into groups. The original migration is superseded by the new migrations.

### Frontend intent

Call this route from the migration detail page when the user wants to break a large migration into smaller, independently reviewable pieces. Show the resulting migrations after split.

### Authentication

Bearer token required. Minimum workspace role: **editor**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `migration_id` | UUID | Yes | Valid UUID | The migration to split. |

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `groups` | array | Yes | 2-100 groups, each with `label` and `statement_indexes` | Defines how to partition the SQL statements. |
| `groups[].label` | string | Yes | 1-255 characters | Label for the resulting migration. |
| `groups[].statement_indexes` | array of integers | Yes | 1-500 items, non-negative, unique within a group | Zero-based indexes of SQL statements to include in this group. |
| `idempotency_key` | string | No | 8-160 characters | Prevents duplicate split on retry. |
| `comment` | string | No | 1-2000 characters | Audit comment for the split operation. |

```json
{
  "groups": [
    {
      "label": "create-users-table",
      "statement_indexes": [0, 1]
    },
    {
      "label": "create-roles-table",
      "statement_indexes": [2, 3, 4]
    }
  ],
  "comment": "Splitting for independent review"
}
```

### Response

Status: `200`

```json
{
  "contract": "migration_split.v1",
  "original_migration_id": "uuid",
  "superseded_by_migration_ids": ["uuid", "uuid"],
  "migrations": [],
  "idempotent_replay": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `contract` | string | Always `"migration_split.v1"`. |
| `original_migration_id` | UUID | The migration that was split. |
| `superseded_by_migration_ids` | array of UUIDs | IDs of the new migrations that replaced the original. |
| `migrations` | array | Full `MigrationResponse` objects for the new migrations. |
| `idempotent_replay` | boolean | True if this was a replay of a previous split with the same idempotency key. |

### Backend behavior

- Validates editor role and connection ownership.
- Calls `split_migration` which parses the original SQL into statements, partitions them by group, creates new migration records for each group, and marks the original as superseded.
- Supports idempotent replay via `idempotency_key`.
- On `MigrationApplyBlocked`, returns governance block response.
- On `ValueError`, returns 400 (e.g., invalid statement indexes, migration already applied).

### Frontend behavior

- On success, remove the original migration from the list and add the new migrations.
- Show `superseded_by_migration_ids.length` as a confirmation count.
- If `idempotent_replay` is true, show a "Replayed previous split" note.
- On 400, show the validation error (e.g., "statement index out of range").

### Status Codes

| Code | When |
| --- | --- |
| `200` | Migration split. |
| `400` | Validation failure (invalid indexes, migration already applied, etc.). |
| `403` | Insufficient role. |
| `404` | Connection or migration not found. |
| `409` | Governance block. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks editor role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found. |
| `INVALID_MIGRATION_SERIES_REQUEST` | 400 | Invalid split request. |

---

## POST /{connection_id}/{migration_id}/suggest-rename-resolution

Generate deterministic rename resolution suggestions for a migration with rename-related conflicts. Returns suggestions that can be used with the `convert_to_rename` resolution strategy.

### Frontend intent

Call this route from the conflict resolution panel when the migration has rename-related conflicts. Show the suggestions to the user and let them select one to apply via the resolve endpoint with `strategy: "convert_to_rename"`.

### Authentication

Bearer token required. Minimum workspace role: **viewer**.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `migration_id` | UUID | Yes | Valid UUID | The migration with rename conflicts. |

No request body.

### Response

Status: `200`

```json
{
  "contract": "migration_rename_resolution_suggestion.v1",
  "migration_id": "uuid",
  "connection_id": "uuid",
  "suggestions": [
    {
      "confidence": "high",
      "old_object": {"type": "table", "schema_name": "public", "table_name": null, "name": "users", "data_type": null, "signature": [{"column": "id", "data_type": "uuid"}]},
      "new_object": {"type": "table", "schema_name": "public", "table_name": null, "name": "accounts", "data_type": null, "signature": [{"column": "id", "data_type": "uuid"}]},
      "generated_sql_suggestion": "ALTER TABLE users RENAME TO accounts;",
      "risks": ["Existing queries referencing 'users' will break."],
      "required_approval": true,
      "required_confirmation": true,
      "resolution_path": "requires_new_migration",
      "auto_apply": false,
      "statement_indexes": [0, 1]
    }
  ],
  "risks": ["Existing queries referencing 'users' will break."],
  "required_approval": true,
  "required_confirmation": false,
  "auto_applied": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `contract` | string | Always `"migration_rename_resolution_suggestion.v1"`. |
| `migration_id` | UUID | The migration analyzed. |
| `connection_id` | UUID | The connection. |
| `suggestions` | array | Each suggestion is `{confidence (high, medium, low), old_object, new_object, generated_sql_suggestion, risks, required_approval, required_confirmation, resolution_path, auto_apply (always false), statement_indexes}`. Objects are `{type (column or table), schema_name, table_name, name, data_type, signature}`; `data_type` is set for a column and `signature` (a list of `{column, data_type}`, no longer `[name, type]` pairs) for a table, the other is `null`. |
| `risks` | array of strings | Human-readable risks associated with the suggestions. |
| `required_approval` | boolean | Whether applying this suggestion requires governance approval. |
| `required_confirmation` | boolean | Whether applying this suggestion requires explicit confirmation. |
| `auto_applied` | boolean | Always `false` -- suggestions are never auto-applied. |

### Backend behavior

- Validates viewer role and connection ownership.
- Calls `suggest_rename_resolution` which analyzes the migration's conflict report and generates deterministic rename suggestions.
- On `ValueError`, returns 400.

### Frontend behavior

- Show each suggestion as a card with old name, new name, and the SQL.
- Show `risks` as warnings.
- If `required_approval` is true, show a notice that governance approval will be needed.
- Let the user select a suggestion by index and pass it to the resolve endpoint with `strategy: "convert_to_rename"` and `rename_suggestion_index`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Suggestions returned. |
| `400` | Migration not found, not conflicted, or no rename conflicts. |
| `403` | Insufficient role. |
| `404` | Connection not found. |
| `422` | Request path, query, or body failed FastAPI validation. The response uses the validation envelope documented above. |
| `409` | The request conflicts with the current state. Branch on `code` in the error body. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | Caller lacks viewer role. |
| `CONNECTION_NOT_FOUND` | 404 | Connection not found. |
| `INVALID_MIGRATION_SERIES_REQUEST` | 400 | No rename conflicts found. |

---

## Changelog

### 2026-12-13 NON-BREAKING

**Added**
- `ROLLBACK_BLOCKED_BY_BASELINE` (`409`) on both rollback operations (Q92): a later applied migration in the same series is a baseline, so history before it is frozen and the rollback is refused. Roll back only to a target after the baseline, or restore a backup taken before it to go back further. `BASELINE_ROLLBACK_FORBIDDEN` stays reserved for rolling back a baseline itself, which only the single-rollback route can hit.
- `ROLLBACK_BLOCKED_BY_DEPENDENTS` (`409`) on single rollback (issue #71): the `create_table` undo is now a plain `DROP TABLE`, so dependents added after the create make the rollback refuse with this code instead of silently cascading. Next actions are `drop_dependents` (drop the dependent objects first, then retry) and `restore_backup`.
- A dropped index now rebuilds with `CREATE INDEX CONCURRENTLY` (Task 5): the schema editor's `drop_index` undo emits the concurrent rebuild, which takes only a brief share lock instead of blocking writes to the table for the whole build. Rollback-to executes one step at a time, so a chain containing a dropped index stays rollback-able, and a `drop_index` migration with a `CONCURRENTLY` undo reads `reversible` in readiness and simulation instead of being refused. Rewind cannot run it — it executes the whole chain inside one transaction — so a rewind plan over a chain containing one is refused with `409` `REWIND_PLAN_BLOCKED` naming the step; use rollback-to for that chain.

**Changed**
- The `create_table` undo is a plain `DROP TABLE` with no `CASCADE` (issue #71, review N12). It used to cascade, silently dropping every dependent object created against the table since. The explicit user-chosen drop route still honours its own `cascade` flag — only the undo changed.
- `POST /promotion-runs/{promotion_run_id}/apply` (Q91): when apply is rejected because the drift report is stale, missing, expired (older than 15 minutes), or hard-blocking, the run's status is set to `blocked` and a `migration_promotion_status_changed` event is emitted before the API returns `409` `PROMOTION_DRIFT_STALE`. A later drift-check returns the run to `ready` when the new report is not hard-blocking. Rejections for warning drift without force approval, or `requires_review` drift without review approval evidence, leave the run `ready`.
- `POST /{connection_id}/rollback-to/{target_migration_id}` (Q92): the error-code table no longer lists `BASELINE_ROLLBACK_FORBIDDEN` for a baseline in the chain — that case is `ROLLBACK_BLOCKED_BY_BASELINE`, the code the route actually returns.

**Frontend Migration**
- On `409` `PROMOTION_DRIFT_STALE` from promotion apply, show the run as `blocked` and offer a drift re-check to return it to `ready`; do not offer a re-check for a warning/`requires_review` refusal, which leaves the run `ready` — offer the force approval or the review approval evidence instead.
- On `409` `ROLLBACK_BLOCKED_BY_BASELINE` from either rollback operation, offer rolling back only to a target after the baseline, or restoring a backup taken before it. Do not confuse it with `BASELINE_ROLLBACK_FORBIDDEN`, which means the migration being rolled back is itself a baseline.
- On `409` `ROLLBACK_BLOCKED_BY_DEPENDENTS` from single rollback, nothing was dropped: offer dropping the dependent objects first and retrying, or restoring the pre-rollback backup. Do not offer a cascade — the undo no longer cascades.
- A rewind plan refused because its chain contains a `CREATE INDEX CONCURRENTLY` rebuild cannot be rewound at all: offer rollback-to to the same target instead.

---

### 2026-12-13 BREAKING

**Added**
- `RESTORE_RECORD` to `MigrationGovernanceErrorCode` and `SchemaChangeCode` — a `409` on both rollback operations when the migration is an informational restore record with no executable SQL.
- Error-code table for `POST /{connection_id}/rollback-to/{target_migration_id}` (it had status codes only); `503` `AUTO_BACKUP_FAILED` is now named there as well as on single rollback.

**Changed**
- Breaking: `POST /{connection_id}/rollback-to/{target_migration_id}` is no longer atomic (Task 5). Each `down_sql` now runs alone, one step at a time, so a chain containing a dropped index can rebuild it with `CREATE INDEX CONCURRENTLY` without blocking writes. A step can therefore fail after earlier steps already rolled back: the response is `409` `ROLLBACK_TO_PARTIAL_FAILURE` (new code), naming the failed step, the steps already rolled back, and the steps still applied. The executed steps stay rolled back; a retry with the same target runs only the steps still applied, and the idempotency lock is released on partial failure so a retry with the same key re-enters at once instead of replaying the partial response. Force audits are written one step at a time, just before that step runs.
- Breaking: `POST /{connection_id}/{migration_id}/rollback` answers `409` with `DOWN_SQL_MISSING`, `RESTORE_RECORD`, or `INVALID_MIGRATION_SQL` for a missing `down_sql`, a restore record, or a `down_sql` that cannot run as one unit. They used to answer `400` `MIGRATION_REQUEST_INVALID`. Not-applied still answers `400`.
- Breaking: `POST /{connection_id}/rollback-to/{target_migration_id}` answers `409` `RESTORE_RECORD` for a restore record in the chain (was `400` `MIGRATION_REQUEST_INVALID`). `INVALID_MIGRATION_SQL` was already `409` there.
- Breaking: a forced rollback (`force_rollback=true`) with a missing or blank `force_reason` now answers `409` `FORCE_REASON_MISSING` from the service (plan task 32). It used to answer `422` from request validation; the request model no longer refuses it, so there is one code for the one failure.

**Fixed**
- Force-rollback role order corrected: the admin role check runs first, then the force role check (the docs said the force role was checked "before anything else").
- Empty `force_reason` unified on one code: `409` `FORCE_REASON_MISSING` from the service, raised before any lease, backup, or SQL runs. The request model deliberately does not 422 it any more.
- `INVALID_ROLLBACK_SQL` dual semantics documented: a `400` refusal when a migration is created, a `200` blocked result on the schema-editor preview surface.

**Frontend Migration**
- On `409` `ROLLBACK_TO_PARTIAL_FAILURE` from rollback-to, show which steps already rolled back and which are still applied, and offer retrying the rollback-to with the same target (next action `retry_rollback_to`) or restoring the pre-rollback backup. Do not show the chain as fully applied or fully rolled back — it is part-way.
- Handle `409` `DOWN_SQL_MISSING`, `RESTORE_RECORD`, and `INVALID_MIGRATION_SQL` on single rollback instead of `400` `MIGRATION_REQUEST_INVALID`; surface `detail.code` and `message`.
- Handle `409` `RESTORE_RECORD` on rollback-to.
- Handle `503` `AUTO_BACKUP_FAILED` on both rollback operations — retry, or pass a `backup_id`.
- On a forced rollback with a missing or blank reason, expect `409` `FORCE_REASON_MISSING` (it used to be `422` from request validation).
- Switch on the `INVALID_ROLLBACK_SQL` code, not the HTTP status, when handling rollback SQL that could never run.

---

### 2026-12-07 BREAKING

**Added**
- A `409` `CONFIRMATION_REQUIRED` from apply, apply-all, rollback, rollback-to, rewind-apply or promotion apply carries a `CONFIRMATION_CHALLENGE` warning with a one-time `confirm_token`; retrying with `confirmed: true` and that token goes through. Before, apply refused such a migration without ever issuing a token. See [Confirmation tokens](#confirmation-tokens).
- `statements` (`[{index, sql}]`) on `GET /{connection_id}/{migration_id}`: the statement indexes `split` and `resolve` with `split_groups` take.
- `target_environment_id` on the promotion-run start body and on `PromotionRunResponse`. The run keeps the environment, and import defaults to it.
- `task_id` on `apply_lease_state`: the background job holding the lease, the same `task_id` the `async_apply` `202` returned.

**Changed**
- `POST /{connection_id}/series/{series_id}/activate` takes editors when the policy's `active_series_switch_allowed_roles` lists `editor`, the rule branch creation with `activate: true` already followed. It was admin only, so the list had no effect there.
- `POST /{connection_id}/{migration_id}/approval-cancel` lets an editor withdraw a request they opened. Cancelling anyone else's request still needs admin.
- Breaking: deleting a rolled-back migration answers `400` `ROLLED_BACK_HISTORY_IMMUTABLE`, as documented, instead of `MIGRATION_REQUEST_INVALID`. `UNSUPPORTED_GENERATED_BY`, `MIGRATION_SAFETY_CHECKS_REQUIRED` and `REWIND_PLAN_BLOCKED` are in `MigrationErrorCode`, so their `detail` is `{code, message}`; `UNSUPPORTED_GENERATED_BY` no longer has `allowed`, and its message names the allowed values.
- `MigrationGovernanceErrorCode` lists every code the governance envelope can carry, including the promotion, series delete, merge and lineage codes.
- `next_actions` on `MigrationApplyBlockedDetail` is typed: `{code, label}` with `code` from `ApplyBlockedNextActionCode`. `reversibility` on the rewind plan is an enum. Both were already sent with these values.
- The `async_apply` query flag on apply and apply-all is deprecated in favour of the body field. Either still queues, and the gates answer before the `202`.

**Fixed**
- `split`, `resolve` with `split_groups`, and projection cut `up_sql` with the SQL parser. They cut on every semicolon, which broke a function body (`$$ ... ; ... $$`) or a string holding `;` into pieces.
- Promotion import refuses an environment that is not one of the target connection's (`409` `PROMOTION_ENVIRONMENT_CONFLICT`) or does not exist (`404` `PROMOTION_ENVIRONMENT_NOT_FOUND`). An unknown or foreign environment id used to let the apply skip the target environment's approval and backup checks. If the chosen environment is later deleted, or none was chosen, all the target's environments govern together: a backup or approval is required if any of them requires it.
- The `task_id` in the `202` of an `async_apply` apply or apply-all is now the id the worker job runs under. It was a random id that named nothing the client could look up.
- Breaking: every migration is classified by risk when it is created. Rewind-apply ran DROPs with no confirmation, review or backup gate; a destructive rewind now answers `409` `CONFIRMATION_REQUIRED` with a token first, before any record is written.
- Breaking: apply-all refused every chain of hand-written migrations with `PROJECTED_CHAIN_VALIDATION_FAILED` (the applied head counted as an out-of-order parent, classified raw SQL could not be projected, and any `DROP TABLE` counted as dropping a table with dependents). It now applies them. A destructive or security-sensitive set is confirmed with one token for all of them; `BATCH_GOVERNANCE_INPUT_REQUIRED` no longer applies to confirmation.
- Breaking: promotion apply asks for one confirmation for the whole run, where a run with several migrations needing confirmation was refused forever. A promoted migration keeps only what describes the change: the confirmation, approval, backup and schema epoch it had on the source stay behind, so the target's own review and confirmation are required.
- `statements` on the migration detail is `null` when the parser cannot read the SQL, and `split` refuses such a migration. Both used to cut it on every semicolon.
- `POST /promotion-runs/{promotion_run_id}/drift-check` answered `500` after recording the check.
- Share-link guests: the authorization matrix said Blocked for every group. Every viewer-level read admits a guest whose link is for the workspace, as the per-route sections say.

### 2026-12-04 NON-BREAKING

**Changed**
- The plain errors of the migration routes carry a code from one closed set (`MigrationErrorCode`), such as `MIGRATION_NOT_FOUND`, `SERIES_NOT_FOUND`, `MIGRATION_APPLY_FAILED` or `AI_QUOTA_EXHAUSTED`. The `error` text is unchanged. `detail` is now `{code, message}` where it used to be null, and `code` is the specific value where it used to be `HTTP_ERROR`. Governance refusals keep their own codes, and connection lookups keep their `ConnectionErrorCode` values.

### 2026-11-30 NON-BREAKING

**Added**
- `external_drift_detected` (governance event and workspace socket frame) carries `triggers_changed`. The scheduled drift scan now detects trigger drift (added, removed, enabled/disabled, level, `WHEN`, `UPDATE OF`) against baselines that recorded triggers; baselines stored before trigger introspection never raise a trigger alert.

**Fixed**
- `apply-all` and promotion-run apply derive each item's idempotency key as a 64-char digest, so a 160-char request key no longer fails with a server error.
- `409 OUTSIDE_APPLY_WINDOW` on apply, apply-all, rollback and promotion-run apply returned `500 INTERNAL_ERROR` because `next_window` could not be serialized. It now returns the `409` with `detail.next_window` as JSON.
- The informational post-restore migration record (`generated_by: "restore"`) is stored with `syntax_valid: true` again. The AST validator rejects SQL that is only comments, so its `up_sql` now ends with a no-op `SELECT 1;`, like external drift capture records.
- OpenAPI declares the `409` envelope (`MigrationApplyConflictResponse` with `MigrationApplyBlockedDetail`) on `apply`, `apply-all`, `rollback` and `rollback-to`. Wire shapes are unchanged.

### 2026-11-28 NON-BREAKING

**Fixed**
- `POST /{connection_id}/validate`: parses SQL via PostgreSQL AST (`pglast`) before touching the target database, rejects explicit transaction control statements (`BEGIN`/`COMMIT`/`ROLLBACK`/`SAVEPOINT`), bounds dry-run execution with `lock_timeout=2s` and `statement_timeout=5s`, executes statements individually, and accepts non-transactional DDL (`CONCURRENTLY`, `VACUUM`, `CLUSTER`, `ALTER SYSTEM`, tablespace/database DDL) by AST only when it is the migration's only statement.
- `POST /{connection_id}/{migration_id}/apply` and `POST /{connection_id}/{migration_id}/rollback`: a migration whose only statement is non-transactional DDL (`CONCURRENTLY`, `VACUUM`, ...) executes outside a transaction block with `MIGRATION_NON_TRANSACTIONAL_STATEMENT_TIMEOUT_SECONDS` (default 30 minutes) and session timeouts reset afterward; a failed concurrent index build drops the INVALID index it left. Scripts that mix non-transactional DDL with other statements, or hold transaction control, are refused before any SQL runs (`INVALID_MIGRATION_SQL` 409 on apply, 400 on rollback), because they could not run atomically. Multi-step rollback-to and rewind refuse any `down_sql` with transaction control or non-transactional DDL.
- `POST /{connection_id}/{migration_id}/apply`, `POST /{connection_id}/apply-all`, `POST /{connection_id}/{migration_id}/rollback`, `POST /{connection_id}/rollback-to/{target_migration_id}`, and `POST /promotion-runs/{promotion_run_id}/apply`: `403 READ_ONLY_CONNECTION` (`ConnectionNotWritable` and `asyncpg.ReadOnlySQLTransactionError`), `403 INSUFFICIENT_PRIVILEGES`, and `409` drift/governance blocks (`apply_lease_state` JSON-serialized in `detail`, `MigrationApplyBlocked` on mixed `apply-all` and `promotion-runs/{id}/apply`) propagate with their coded envelopes instead of collapsing into `400` or `500`.
- `POST /{connection_id}/apply-all`: scopes `idempotency_key` per migration (`{idempotency_key}:{migration_id}`) and forwards `force_reason`, `confirmed`, `confirm_token`, and `backup_id` into inline drift dependencies.
- `POST /{connection_id}/rewind-plan`: returns `risk_level: "safe"` (matching `RiskLevelName`) instead of `"low"` when there is no compensating SQL; AST risk classification fails closed (`risky`/`destructive`/`security_sensitive`) on writable CTEs (including set-operation branches), `EXPLAIN ANALYZE` (plain `EXPLAIN` stays `normal`), `CREATE TABLE AS`, `SECURITY DEFINER` functions, `COPY ... PROGRAM`, `ALTER SYSTEM`, sensitive `SET` GUCs, and trigger/rule/owner changes. `DROP DATABASE` and `DROP TABLESPACE` are `destructive`, `CREATE EXTENSION` is `security_sensitive`, and routine type/schema DDL (`CREATE TYPE`, `ALTER TYPE ... ADD VALUE`, `CREATE SCHEMA`, `ALTER SEQUENCE`, `CREATE DOMAIN`) stays `normal`; any other unrecognized statement is `risky`.
- `POST /{connection_id}/{migration_id}/apply`, `POST /{connection_id}/apply-all`, and `POST /promotion-runs/{promotion_run_id}/apply`: `force_apply=true` enforces `admin` API key scope (`403 API_KEY_SCOPE_INSUFFICIENT`).

### 2026-11-25 NON-BREAKING

**Added**
- Workspace socket event and governance event `connection_access_changed`, with a matching notification. The scheduled scan emits it when the connection's role gains or loses the ability to write; a refused write that the stored state allowed emits it too (`detected_by: write_failure`). A connection refresh that finds a flip emits it with `detected_by: refresh`. Observers that finish together compare in turn under a row lock, so one flip is announced once. See [Connections](./connections.md#capabilitiesaccess).
- `drift.last_attempt_at`, `drift.last_error` and `drift.consecutive_failures` on the governance policy read.
- Workspace socket event, governance event and notification `drift_scan_failing`, sent once when the scheduled scan has failed on a connection three attempts in a row, so a connection that is no longer watched is not mistaken for a clean one. A longer streak is not announced again; a success resets the streak and a later streak is announced anew. Read `drift.last_error` for the current reason.
- `403 READ_ONLY_CONNECTION` and `403 ACCESS_UNVERIFIED` on apply, rollback, rollback-to, rewind-apply and batch apply. A restore that rewinds first is refused the same way before any SQL runs.

**Changed**
- A read-only connection can create and stack migrations. Creating a migration, and registering a schema change that is queued, pending or review-required, no longer returns `INSUFFICIENT_PRIVILEGES`; applying is what is refused. A schema change registered with `apply_mode` `now` or `background` is blocked with `READ_ONLY_CONNECTION` or `ACCESS_UNVERIFIED` in `code` instead of `INSUFFICIENT_PRIVILEGES`. Apply, apply-all, promotion apply and the background worker all refuse before any SQL is sent, where the batch and promotion paths previously had no write check.
- The drift scan reaches every ready connection. It took the first 200 by id and never looked at the rest; it now takes the connections attempted longest ago first, a few at a time with a random delay, so a failing connection cannot starve the others. It also trusts the connection's CA bundles, so a pinned-CA connection no longer fails the scan.
- Drift state is stored per field, so adopting drift while a scan runs is not undone by the scan.

### 2026-11-23 NON-BREAKING

**Fixed**
- Projected policies from pending migrations report `source` `visual_editor` or `database`, as the schema documents. They reported `migration`, which is not in the enum.
- Rewind simulation no longer fails when the live database is reachable.
- Idempotent rewind and rollback requests record their response, so a retry replays it.

### 2026-11-22 BREAKING

**Changed**
- Every non-role `403` carries a code: `WORKSPACE_CONTEXT_REQUIRED`, `RESOURCE_SCOPE_VIOLATION`. See [Coded 403s](./teams.md#coded-403s).
- A force-apply by a role outside `force_apply_allowed_roles` is now refused with `403` `INSUFFICIENT_ROLE` before any work, on `POST /{connection_id}/{migration_id}/apply`, `POST /{connection_id}/apply-all` and `POST /promotion-runs/{id}/apply`. It was `409` with no role fields. `detail.allowed_roles` carries the policy's list.

### 2026-11-19 NON-BREAKING

**Fixed**
- The `202` responses of `POST /{connection_id}/{migration_id}/apply` and `POST /{connection_id}/apply-all` are now declared in the OpenAPI spec (`status`, `task_id`, `migration_id` or `count`, `message`). The old example showed `"status": "queued"`, which the API never returned.

**Added**
- Workspace socket event `migration_apply_started`.
- `GET /{connection_id}/governance-policy` returns a `drift` block (`last_scan_at`, `detected_at`).
- Governance policy field `rollback_to_allowed` (default `true`) and the `ROLLBACK_TO_NOT_ALLOWED` error on `rollback-to`.

**Fixed (docs)**
- Overnight apply windows are accepted; only identical start and end are rejected.
- `GET .../apply-status` is no longer documented as a poll target.
### 2026-11-19 NON-BREAKING

**Changed**
- Pending conflicts, series simulation, event-chain verification and export routes declare response schemas. Wire shapes are unchanged.
### 2026-10-04 — BREAKING

**Changed**

- `POST /{connection_id}/{migration_id}/rollback` now requires a JSON body: `reason` (10–2000 chars, required), plus optional `confirmed`, `confirm_token` (8–512 chars), `backup_id`, `idempotency_key` (8–160 chars). Calls without a body fail with `422`.
- Rollback now enforces governance parity with apply (approval, apply-window, backup, confirmation), head-first ordering (`ROLLBACK_ORDER_VIOLATION` 409 when a later same-series migration is still applied), `migration_rollback`-scoped idempotency, and `lock_timeout=2s` / `statement_timeout=30s` bounds on `down_sql`. Successful rollbacks record `rollback_reason/actor_id` and advance schema epochs with cache invalidation.
- `DELETE /{connection_id}/{migration_id}` now rejects rolled-back rows with `400 ROLLED_BACK_HISTORY_IMMUTABLE` — timeline history is append-only. Approval requests/reviews/comments and force-audits cascade on delete; governance events survive with `migration_id` nulled.
- `POST /admin/migrations/{migration_id}/rollback` is restricted to informational records without executable `down_sql` (and never baseline records); records with `down_sql` must use the workspace rollback endpoint. See `docs/api-doc/admin.md`.

**Frontend Migration**

- Gate rollback behind a confirm dialog that collects `reason` before calling; pass `confirmed`/`confirm_token`/`backup_id` through for destructive rollbacks.
- Surface `ROLLBACK_ORDER_VIOLATION` as "roll back newer migrations first".
- Never offer delete for rows with `rolled_back_at` set.

---

### 2026-09-13 — BREAKING

**Fixed**

- `POST /{connection_id}/apply-all`: the route was missing its workspace-role check entirely — any authenticated workspace member, including a viewer, could call it. Now enforces **editor** minimum role, matching `POST /{connection_id}/{migration_id}/apply`. This was a code fix (`domains/migrations/router.py`), not just a documentation correction.
- Authorization Matrix: corrected several route groupings that contradicted their own per-route Authentication sections — `apply` and `apply-all` are **editor**, not admin; `apply-windows` (GET), `environments` (GET), and `promotion-runs` (GET, including `/bundle`) are **viewer**, not admin; `approval-reviews` and `approval-cancel` are **admin**, not editor. The matrix also now lists series/simulate/events/governance-policy(GET)/approval-status routes it previously omitted.
- Migration Lifecycle States: removed `rolled_back` as a listed `execution_status` value — it is never returned by the API. After a rollback, `execution_status` returns to `pending`; use `rolled_back_at` to detect that case. Added the real `skipped` value, which the table previously omitted.
- `GET /{connection_id}` response field `risk_level`: corrected enum list from `normal`/`elevated`/`high`/`critical` (none of which are real values) to the actual `safe`/`normal`/`risky`/`destructive`/`security_sensitive`.
- `GET /{connection_id}` response field `generated_by`: corrected enum list — `auto_migration` does not exist (the real value is `auto`); added missing `promotion` and `baseline` values.
- `POST /{connection_id}` request table: added `skip_validation` and `skip_conflict_check` fields — both accepted by the request model and already described under "Backend behavior," but missing from the field table itself.
- `GET /{connection_id}/governance-policy` and `PUT /{connection_id}/governance-policy`: added 13 undocumented request/response fields covering rewind and pre-restore governance (`rewind_allowed`, `rewind_max_hops`, `rewind_requires_reversible_only`, `pre_restore_local_only`, `pre_restore_snapshot_required`, `pre_restore_retention_days`, `pre_restore_retention_hold_days`, `restore_reconcile_max_severity`, `handpick_max_tables`, `rewind_approval_role_min`, `rewind_backup_freshness_minutes`, `restore_notification_channels`, `emergency_force_rewind_allowed`). These fields were always accepted and returned by the API; only the documentation was incomplete.
- `POST /{connection_id}/{migration_id}/approval-reviews`: clarified that a `rejected` decision without `comment` fails Pydantic request validation and returns `422` with FastAPI's default validation-error envelope — it never reaches the handler, so the previously-documented `REJECTION_COMMENT_REQUIRED` (409) code is unreachable from this route.

**Impact**

- Any frontend or integration calling `POST /{connection_id}/apply-all` as a viewer-role user will now correctly receive `403 INSUFFICIENT_ROLE` instead of having the call proceed.
- Do not branch on the Authorization Matrix summary table alone for role checks — the per-route Authentication section is authoritative.
- Any UI that special-cased `risk_level` or `generated_by` string values per the old (incorrect) lists should switch to the real enum values above.
- Any status-derivation logic keyed on `execution_status === "rolled_back"` was never reachable — check `rolled_back_at` instead.
- Governance policy settings UIs can now read/write the rewind and pre-restore fields listed above; they were already live on the API.
- A rejection-reason form should treat a `422` on this route the same as "comment required," in addition to any `409` handling already in place.

---

### 2026-09-12 — NON-BREAKING

**Fixed**

- Audited all 64 currently registered Migrations routes against `domains/migrations/router.py`; route methods and paths remain aligned with this document, with no route additions, removals, or URL changes. Completed each route’s `Error Codes` section: routes with no route-specific machine-readable failure now say so explicitly, and governance read/dispatch routes enumerate their scoped authorization and connection codes.
- Added the previously omitted `422 Unprocessable Entity` contract to every route that accepts typed path/query input or a request body. These validation failures occur before route execution and use FastAPI's `detail` array—not the migration-domain error envelope.
- Added the complete validation-error shape and frontend handling rule so form and path-parameter failures are not incorrectly parsed as migration-domain error codes.
- Re-sorted the `Status Codes` table into ascending numeric order on every route where the new `422` row had been inserted out of sequence.

**Frontend Migration**

- For every documented route that can receive typed client input, handle `422` by reading `detail[]` and mapping each entry's `loc` to the affected path, query, or body field.
- Continue handling migration-domain business failures from `detail.code`; do not branch on `detail.code` for a `422` response.

---

### 2026-07-11 — NON-BREAKING

**Fixed**

- Baseline DDL rendering (`render_baseline_ddl` → `_foreign_key_ddl`) and promotion drift comparison (`_schema_drift_fingerprint` → `_drift_raw`) now accept foreign-key metadata under either naming convention: the introspection/snapshot convention (`referred_schema` / `referred_table` / `referred_columns`) or the Schema Editor's request convention (`ref_schema` / `ref_table` / `ref_columns`, see `AddForeignKeyRequest` in `docs/api-doc/schema-editor.md`). Previously, a foreign key described using the `ref_*` shape would render with an empty `REFERENCES ()` clause during baseline initialization (or raise `KeyError` if `ref_table` was the only form present), and would fail to match its canonically-shaped counterpart during promotion drift comparison — a false-positive drift block. Canonical (`referred_*`) keys take precedence when both are present; this is metadata normalization only, not a schema or response contract change.

**Impact**

- No frontend action needed — no request/response field was added, removed, or retyped. If a foreign key was authored through the Schema Editor and then hit a baseline initialization or promotion attempt that failed with a missing-reference error or an unexpected drift block, that failure mode is now resolved.

---

### 2026-07-05

**Added**

- `GET /{connection_id}` — added `table_name` query parameter to filter the migration list to migrations affecting a specific table. Matches against structured `affected_objects` metadata with a SQL-scan fallback for legacy records. Pagination (`limit`/`offset`) is applied after this filter, not pushed into the underlying query.

**Impact**

- Frontends scoping the migration timeline to a table (e.g. an "Activity" tab on the table detail page) should switch from client-side `up_sql` string-scanning to this query parameter — it is authoritative and covers legacy records via the same fallback logic used internally.

---

### 2026-06-29

**Fixed**

- `POST /{connection_id}/{migration_id}/apply` error codes: added `OUTSIDE_APPLY_WINDOW`, `CONFIRMATION_REQUIRED`, `BACKUP_REQUIRED`, `STALE_IDEMPOTENCY_KEY` — these governance-layer blocks were missing from the documented contract.
- `POST /{connection_id}/apply-all` error codes: added `BATCH_GOVERNANCE_INPUT_REQUIRED`, `OUTSIDE_APPLY_WINDOW`, `CONFIRMATION_REQUIRED`, `BACKUP_REQUIRED` — batch governance blocks were undocumented.
- `POST /{connection_id}/{migration_id}/rollback`: added `BASELINE_ROLLBACK_FORBIDDEN` (409) error code and updated status codes to include 409. Baseline migrations cannot be rolled back — this was enforced but not documented.
- `POST /{connection_id}/{migration_id}/rollback`: corrected 400 description — "baseline migration" case is now documented under the 409 code instead.
- `DELETE /{connection_id}/{migration_id}`: added error codes section with `INSUFFICIENT_ROLE`.
- `POST /{connection_id}/{migration_id}/approval-requests` error codes: added `APPROVAL_NOT_REQUIRED` (409) — raised when the governance policy does not require approval for this migration's risk level.
- `POST /{connection_id}/{migration_id}/approval-reviews` error codes: added `REVIEWER_REQUIRED` and `REJECTION_COMMENT_REQUIRED` — these validation blocks were enforced but undocumented.
- `POST /{connection_id}/apply-windows` error codes: added `GOVERNANCE_POLICY_MALFORMED` for an invalid timezone or identical `start_time` and `end_time`. Overnight windows (end before start) are accepted.
- `PATCH /{connection_id}/apply-windows/{window_id}` error codes: added `GOVERNANCE_POLICY_MALFORMED` for an invalid timezone or identical `start_time` and `end_time`. Overnight windows (end before start) are accepted.
- `POST /{connection_id}/notifications/{notification_id}/sent` error codes: added `CONCURRENT_STATE_TRANSITION_CONFLICT` for dispatch token mismatch.
- `POST /{connection_id}/notifications/{notification_id}/failed` error codes: added `CONCURRENT_STATE_TRANSITION_CONFLICT` for dispatch token mismatch.
- `POST /{connection_id}/notifications/{notification_id}/retry` error codes: added `CONCURRENT_STATE_TRANSITION_CONFLICT` — sent or cancelled notifications cannot be retried.
- `POST /{connection_id}/notifications/{notification_id}/cancel` error codes: added `CONCURRENT_STATE_TRANSITION_CONFLICT` — sent notifications cannot be cancelled.
- Domain-wide error codes: added `STALE_IDEMPOTENCY_KEY` and `CONCURRENT_STATE_TRANSITION_CONFLICT` — these appear across multiple governance and notification routes.

---

### 2026-06-28

**Added**
- Initial comprehensive API documentation for all 64 migration domain routes.
- Authorization matrix with minimum workspace roles per route group.
- Domain-wide error codes and error envelope documentation.
- Migration lifecycle states, conflict resolution strategies, and series statuses.
- Complete request/response schemas for CRUD, governance, approval, series, promotion, and advanced routes.
