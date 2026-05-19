# Visual Migration API Contract — Domain-Grouped Backend/Frontend Handshake

## Shared Cross-Domain Contract

This document is the frontend/API contract for the visual-migration rollout across Steps 1 through 10. It is organized by backend domain so frontend clients can map each product surface to the owning API behavior and still share one state machine for schema-changing operations. It is a contract and review guide, not an implementation status report.

Core rule:

> Frontend sends structured intent plus compatibility/epoch fields; the owning backend domain validates the intent and compiles SQL; the migrations domain registers lineage, metadata, risk, conflicts, dependencies, confirmation/review state, apply locks, and apply results; frontend renders the returned state without treating client SQL or browser-side policy as authoritative.

Frontend must treat the backend as authoritative for:

- SQL generation and validation;
- affected-object generation;
- risk classification and risk reasons;
- conflict severity and options;
- confirmation challenge issuance/validation;
- extension prerequisites and dependency chaining;
- parent/order state;
- apply lease state;
- durable schema/table/object epoch state;
- generated SQL acceptance paths for manual, diff, and AI SQL;
- import schema-readiness gates before data chunks;
- final apply status.

Frontend must not:

- mutate SQL and submit it as if it represents the original visual intent;
- assume dry-run SQL can be executed later without revalidation;
- bypass confirmation/review by calling lower-level apply paths;
- assume `queued`, `pending`, `needs-review`, or `blocked` means applied;
- re-derive conflict, risk, extension, or row-presence policy in the browser;
- show destructive/security-sensitive actions without backend-provided warnings and confirmation/review affordances;
- send data-import chunks when the import session reports required schema changes;
- use AI/diff/manual SQL acceptance endpoints to bypass validation, conflict checks, parent ordering, or apply leases.

---

### Shared request contract

### Required HTTP headers

All authenticated Calyph API requests should continue to send existing auth/content headers:

```http
Authorization: Bearer <access_token>
Content-Type: application/json
Accept: application/json
```

Frontend should also send any existing workspace-routing context already required by current API clients. Current schema/table/AI routes derive `workspace_id` from authenticated user context.

### Feature flags and operator settings

The backend exposes:

```env
VISUAL_MIGRATIONS_ALWAYS_REGISTER=true
VISUAL_POLICY_CHANGES_REQUIRE_REVIEW=false
VISUAL_MIGRATION_CONFIRMATION_RISK_LEVELS=destructive,security_sensitive
VISUAL_MIGRATION_REVIEW_RISK_LEVELS=
```

Meaning:

- `VISUAL_MIGRATIONS_ALWAYS_REGISTER=true`: converted visual/domain schema-changing routes must register a migration before target DB mutation.
- `VISUAL_MIGRATIONS_ALWAYS_REGISTER=false`: reserved only for explicitly non-converted development-only legacy escape hatches.
- `VISUAL_POLICY_CHANGES_REQUIRE_REVIEW`: can default policy creates/alters to review-required behavior.
- `VISUAL_MIGRATION_CONFIRMATION_RISK_LEVELS`: operator-configurable list of risk levels requiring confirmation before immediate/background apply.
- `VISUAL_MIGRATION_REVIEW_RISK_LEVELS`: operator-configurable list of risk levels that should be registered but returned as `needs-review` for immediate/background apply.

Frontend implications:

- Do not hard-code which risk levels require confirmation or review.
- Use response fields (`requires_confirmation`, `status`, `code`, `warnings`) as the source of truth.
- Treat returned migration identity as the source of truth for whether an action entered the migration timeline.

### Canonical schema-change compatibility fields

Converted schema-changing requests normalize around:

```json
{
  "apply_mode": "pending",
  "base_schema_epoch": 12,
  "confirmed": false,
  "confirm_token": null,
  "dry_run": false,
}
```

| Field               |         Type | Meaning                                                                                                                                  |
| ------------------- | -----------: | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `apply_mode`        |    enum/null | Requested registry behavior. New canonical field.                                                                                        |
| `base_schema_epoch` | integer/null | Connection schema epoch observed by the frontend when preparing the request. Used for stale-schema protection before registration/apply. |
| `confirmed`         |      boolean | User confirmed a risky/destructive/security-sensitive apply.                                                                             |
| `confirm_token`     |  string/null | Server-issued opaque confirmation challenge token. Raw values are not stored in migration metadata.                                      |
| `dry_run`           |      boolean | Preview only. Must not register a migration or mutate the target DB.                                                                     |

Allowed `apply_mode` values:

```json
["now", "pending", "review_required", "background", "queued"]
```

| Apply mode        | Frontend expectation                                                                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `now`             | Register migration first, then attempt apply if validation, conflicts, confirmation/review, parent/order, prerequisites, and apply-lock checks pass. |
| `pending`         | Register migration and leave it unapplied.                                                                                                           |
| `review_required` | Register migration and return `needs-review`; do not apply.                                                                                          |
| `background`      | Register migration and enqueue background apply through the registry worker path.                                                                    |
| `queued`          | Register migration and leave queued for later guarded apply.                                                                                         |

Legacy compatibility rules:

| Incoming request                                               | Registry behavior                                                                                                                                                      |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dry_run=true`                                                 | Preview-only. No migration registration. No target DB mutation.                                                                                                        |
| explicit `apply_mode`                                          | Registers before apply on converted routes.                                                                                                                            |
| default non-preview request                                    | Maps to `apply_mode=now` and registers before apply on converted routes.                                                                                               |
| non-preview request on migration-backed schema-changing routes | Must register a migration before any target DB mutation. There is no supported direct-mutation escape hatch for routes that are in the visual-migration rollout scope. |

### Recommended client metadata

For optimal debugging and future idempotency UX, request bodies may include optional client metadata only when the endpoint schema explicitly supports it:

```json
{
  "client_request_id": "uuid-generated-by-frontend",
  "client_schema_view_id": "uuid-or-cache-key",
  "client_sent_at": "2026-05-15T12:00:00Z"
}
```

Current backend note:

- These fields are not part of the strict shared compatibility model yet.
- Do not send them to strict Pydantic route bodies unless the endpoint schema explicitly includes or allows them.

---

### Shared response contract

### Canonical schema-change response shape

Registry-backed endpoints converge on this shape:

```json
{
  "status": "pending",
  "code": null,
  "message": "Migration registered and left pending.",
  "migration_id": "00000000-0000-0000-0000-000000000000",
  "migration_version": "20260514_120000",
  "migration_label": "Add email to users",
  "parent_id": null,
  "series_id": "00000000-0000-0000-0000-000000000000",
  "sql": ["ALTER TABLE public.users ADD COLUMN email text"],
  "affected_objects": [
    {
      "type": "column",
      "schema_name": "public",
      "table_name": "users",
      "name": "email",
      "operation": "add"
    }
  ],
  "risk_level": "normal",
  "risk_reasons": [],
  "conflicts": [],
  "warnings": [],
  "next_actions": [],
  "requires_confirmation": false,
  "extensions_required": [],
  "applied": false,
  "schema_epoch": null,
  "object_schema_epochs": [],
  "pending_predecessor_count": 0,
  "apply_lease_state": null,
  "current_schema_epoch": null,
  "client_schema_epoch": null
}
```

Epoch fields are non-null after successful apply or when returning stale-schema diagnostics:

- `schema_epoch`: connection-wide epoch after successful apply;
- `object_schema_epochs`: durable object epoch rows updated by successful apply;
- `current_schema_epoch`: backend current epoch in stale-schema responses;
- `client_schema_epoch`: client-supplied epoch in stale-schema responses.

### Compatibility response shape

Some schema/table routes return a `SqlPreviewResponse` compatibility wrapper rather than raw `SchemaChangeResult`. Frontend should still read registry fields from that response:

```json
{
  "sql": ["ALTER TABLE public.users ADD COLUMN email text"],
  "status": "pending",
  "code": null,
  "dry_run": false,
  "error": null,
  "requires_confirmation": false,
  "confirm_token": null,
  "message": "Migration registered and left pending.",
  "extensions_required": [],
  "migration_id": "00000000-0000-0000-0000-000000000000",
  "migration_version": "20260514_120000",
  "migration_label": "Add email to users",
  "affected_objects": [],
  "risk_level": "normal",
  "risk_reasons": [],
  "conflicts": [],
  "warnings": [],
  "next_actions": []
}
```

Frontend rules:

- Prefer canonical `status`, `code`, and `message` when present.
- Render `next_actions` as backend-authored action suggestions; do not infer or rename action codes client-side.
- If `migration_id` exists, add/update the migration timeline item.
- If `error` is non-null, render blocked/failed details.
- Only refresh schema as changed when `status=applied` or a later migration status/event says applied.

### Status names

Frontend schema-change response statuses use hyphenated backend wire values. Temporary snake_case aliases are accepted only by the frontend API normalizer during backend rollout and must not appear in new examples or UI state tables.

```json
[
  "applied",
  "pending",
  "queued",
  "blocked",
  "dependency-missing",
  "needs-review",
  "failed",
  "applying",
  "refresh-needed"
]
```

| Status               | UI state             | User action                                                              |
| -------------------- | -------------------- | ------------------------------------------------------------------------ |
| `applied`            | Success              | Refresh schema/table state and update epoch cache.                       |
| `pending`            | Saved migration      | Show in pending migrations/timeline.                                     |
| `queued`             | Queued/background    | Show queued/applying affordance and poll/subscribe for status.           |
| `blocked`            | Cannot proceed       | Show `code`, `message`, warnings/conflicts, and next action.             |
| `dependency-missing` | Missing prerequisite | Show extension/dependency prerequisites and block apply until satisfied. |
| `needs-review`       | Review required      | Route user to review UI.                                                 |
| `failed`             | Apply failed         | Show error and keep migration visible.                                   |
| `applying`           | In progress          | Disable duplicate apply controls.                                        |
| `refresh-needed`     | Client stale         | Prompt schema refresh before retry.                                      |

Derived migration statuses for list/tree/detail views:

| Record condition           | Derived status       |
| -------------------------- | -------------------- |
| `applied=true`             | `applied`            |
| `error is not null`        | `failed`             |
| `syntax_valid=false`       | `blocked_validation` |
| `has_conflict=true`        | `blocked_conflict`   |
| active apply lease exists  | `applying`           |
| unapplied with no blockers | `pending`            |

### Warning and blocked/error codes

Warnings are objects in `warnings`:

```json
{
  "code": "EXTENSIONS_REQUIRED",
  "extensions": ["citext"]
}
```

Current warning codes produced by registry and schema-change layers:

| Warning code                     | Meaning                                                                               | UI guidance                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `EXTENSIONS_REQUIRED`            | Change relies on one or more extensions.                                              | Show dependency notice.                                                   |
| `CONFIRMATION_REQUIRED`          | Risk level requires confirmation before apply.                                        | Prepare confirmation UI.                                                  |
| `CONFIRMATION_CHALLENGE`         | Backend issued a single-use confirmation token.                                       | Store token only long enough for confirmed retry.                         |
| `SCHEMA_CHANGE_CONFLICTS`        | Conflict classifier found pending related changes.                                    | Render severity, conflicts, and backend options.                          |
| `MIGRATION_CONFLICTS`            | Migration apply/detail conflict metadata is attached to a blocked migration response. | Render summary/options from the payload and route to conflict resolution. |
| `RISK_LEVEL`                     | Risky, destructive, or security-sensitive affected objects involved.                  | Highlight risk, reasons, and affected objects.                            |
| `EXTENSION_DEPENDENCIES`         | Extension dependency list exists in intent.                                           | Show dependency chain.                                                    |
| `ACTIVE_ROW_EDITS`               | Active row edits exist on affected tables.                                            | Show table/user context and continue only if response status allows it.   |
| `PARENT_NOT_APPLIED`             | Parent migration must apply first.                                                    | Link to predecessor migration.                                            |
| `PENDING_PREDECESSORS`           | Earlier pending migrations block this apply.                                          | Offer apply pending predecessors / queue behind.                          |
| `EXTENSION_PREREQUISITE_MISSING` | Required extension is not installed.                                                  | Offer extension install flow.                                             |
| `EXTENSION_DEPENDENCY_MISSING`   | Extension dependency chain incomplete.                                                | Show missing dependencies.                                                |

Stable blocked/error codes the frontend should understand:

| Code                               | Status                        | Meaning                                                                                  | Recommended UI action                                                          |
| ---------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `EMPTY_SQL`                        | `blocked`                     | Plan contains no executable SQL.                                                         | Show validation error; keep editor open.                                       |
| `AFFECTED_OBJECTS_REQUIRED`        | `blocked`                     | Structured plan omitted affected objects.                                                | Show backend bug/validation failure; do not retry unchanged.                   |
| `INVALID_EXTENSION_NAME`           | `blocked`                     | Required extension list contains blank names.                                            | Highlight extension field.                                                     |
| `CONNECTION_NOT_FOUND`             | `blocked`                     | Connection missing or inaccessible in workspace.                                         | Refresh connections / show access error.                                       |
| `USER_PERMISSION_DENIED`           | `blocked`                     | User lacks editor/admin/owner access.                                                    | Show permissions error.                                                        |
| `INSUFFICIENT_PRIVILEGES`          | `blocked`                     | Target DB role is read-only or lacks DDL privileges.                                     | Show database privilege guidance.                                              |
| `STALE_SCHEMA`                     | `blocked` or `refresh-needed` | Client schema epoch does not match backend epoch.                                        | Prompt refresh and retry with current epochs.                                  |
| `VALIDATION_BLOCKED`               | `blocked`                     | SQL failed migration validation.                                                         | Show validation details.                                                       |
| `SYNTAX_VALIDATION_FAILED`         | `blocked`                     | Manual/migration-domain apply found invalid SQL syntax.                                  | Show SQL validation error and require a new/fixed migration.                   |
| `CONFLICT_BLOCKED`                 | `blocked`                     | Existing baseline conflict detected.                                                     | Show conflicts and resolution options.                                         |
| `POLICY_RLS_OVERLAP`               | conflict detail               | Pending policy/RLS changes overlap on the same table.                                    | Show security-sensitive overlap review and avoid client-side reclassification. |
| `UNRESOLVED_CONFLICTS`             | `blocked`                     | Migration-domain apply found unresolved migration conflicts.                             | Show conflict review/resolve actions before apply.                             |
| `SCHEMA_CONFLICT_REVIEW_REQUIRED`  | `needs-review`                | Conflict classifier requires review.                                                     | Route to review; show conflict report/options.                                 |
| `SCHEMA_CONFLICT_HARD_BLOCK`       | `blocked`                     | Conflict classifier detected a hard blocker.                                             | Cancel/rework/refresh; do not apply.                                           |
| `CONFIRMATION_REQUIRED`            | `blocked`                     | Risky/destructive/security-sensitive apply requires confirmation.                        | Show confirmation modal.                                                       |
| `CONFIRMATION_INVALID`             | `blocked`                     | Confirmation token is invalid, expired, replayed, or mismatched.                         | Request a new confirmation challenge.                                          |
| `REVIEW_REQUIRED`                  | `needs-review`                | Migration is registered but requires review.                                             | Route to review.                                                               |
| `ROW_PRESENCE_REVIEW_REQUIRED`     | `needs-review`                | Active row edits exist on a risky affected table.                                        | Route to review or ask users to finish edits.                                  |
| `ROW_PRESENCE_UNSAFE_APPLY`        | `blocked`                     | Active row edits exist on an unsafe affected table.                                      | Ask users to finish/clear edits before apply.                                  |
| `PARENT_NOT_APPLIED`               | `blocked`                     | Parent migration not applied.                                                            | Apply parent first.                                                            |
| `PENDING_PREDECESSORS`             | `blocked`                     | Earlier active-chain migration must apply first.                                         | Apply/queue predecessors.                                                      |
| `EXTENSION_PREREQUISITE_MISSING`   | `blocked`                     | Required extension missing.                                                              | Install extension first.                                                       |
| `EXTENSION_DEPENDENCY_MISSING`     | `blocked`                     | Extension dependency missing.                                                            | Install dependency first.                                                      |
| `APPLY_LOCK_CONTENTION`            | `blocked`                     | Another apply is running for this connection.                                            | Show in-progress state; retry/poll.                                            |
| `BACKGROUND_APPLY_DEFERRED`        | `queued`                      | Background apply could not start now because lease is held.                              | Show queued state.                                                             |
| `BACKGROUND_APPLY_ENQUEUE_FAILED`  | `failed`                      | Backend registered migration but failed to queue background apply.                       | Show retry apply option.                                                       |
| `UNSUPPORTED_GENERATED_BY`         | `blocked`                     | HTTP migration create attempted a generated-by source outside `manual`, `diff`, or `ai`. | Use the owning workflow for auto/restore records.                              |
| `MIGRATION_SAFETY_CHECKS_REQUIRED` | `blocked`                     | HTTP migration create attempted to skip validation or conflict checks.                   | Retry without skip flags; do not expose bypass controls.                       |
| `IMPORT_SCHEMA_NOT_READY`          | `blocked`                     | Import chunks were submitted before required schema migrations applied.                  | Keep import paused and route user to apply required migrations.                |
| `MIGRATION_CREATE_FAILED`          | `blocked`                     | Migration service rejected creation.                                                     | Show backend message.                                                          |
| `APPLY_FAILED`                     | `failed`                      | Apply execution failed.                                                                  | Show failure and keep migration visible.                                       |
| `MIGRATION_NOT_FOUND`              | `blocked`                     | Apply requested a missing registry-backed migration.                                     | Refresh migration list.                                                        |
| `IDEMPOTENT_REPLAY`                | current record status         | Matching visual migration already exists.                                                | Reconcile UI to the returned migration; do not create a duplicate item.        |

---

### Backend-authored next actions

Schema-change and migration apply responses may include `next_actions` to create a stronger backend/client handshake for blocked, queued, or review-needed states:

```json
[
  { "code": "refresh_schema", "label": "Refresh schema and retry" },
  { "code": "confirm_change", "label": "Confirm this schema change" },
  { "code": "review_conflicts", "label": "Review migration conflicts" },
  { "code": "resolve_conflicts", "label": "Resolve conflicts before applying" },
  { "code": "apply_predecessors", "label": "Apply earlier pending migrations first" },
  { "code": "apply_parent", "label": "Apply the parent migration first" },
  { "code": "wait_for_apply", "label": "Wait for the active migration to finish" },
  { "code": "install_extensions", "label": "Install required extensions first" },
  {
    "code": "apply_required_import_schema",
    "label": "Apply required import schema migrations first"
  },
  { "code": "request_editor_access", "label": "Request editor, admin, or owner access" },
  { "code": "check_connection", "label": "Check the connection and workspace" },
  { "code": "fix_request", "label": "Fix the schema change request and retry" },
  { "code": "fix_sql", "label": "Fix the SQL and create a new migration" },
  { "code": "request_review", "label": "Request migration review" },
  { "code": "monitor_apply_status", "label": "Monitor apply status" },
  { "code": "preview_sql", "label": "Review SQL preview" },
  { "code": "fix_and_retry", "label": "Fix the failed migration and retry" },
  { "code": "review_blocker", "label": "Review the blocker and retry" }
]
```

Frontend actions:

- Treat action `code` values as stable identifiers and `label` values as backend-provided default copy.
- Use `next_actions` to prioritize CTAs for blocked/applying states instead of re-deriving action policy from `code` alone.
- It is valid for `next_actions` to be empty on successful, pending, or plain preview responses.

---

## Migrations Domain

The migrations domain owns lineage, validation, metadata persistence, conflict handling, apply, rollback, and resolution. Other domains compile structured intent/SQL and call into this domain for registration/apply behavior.

### Migration endpoints

All `/migrations` endpoints belong to the migrations domain and should be documented/rendered with migration-domain semantics.

| Endpoint                                                   | Purpose                                                              | Frontend/API handshake                                                                                                                     |
| ---------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /migrations/{connection_id}`                          | List migration timeline for a connection.                            | Render `status`, `pending_predecessor_count`, risk fields, conflict metadata, confirmation state, and epoch fields when present.           |
| `GET /migrations/{connection_id}/conflicts`                | Fetch unresolved migration conflicts.                                | Show backend conflict report/options; do not reclassify in the client.                                                                     |
| `GET /migrations/{connection_id}/apply-status`             | Inspect the active connection-level apply lease.                     | Use for duplicate-submit prevention and polling while a migration is applying.                                                             |
| `POST /migrations/{connection_id}/validate`                | Validate migration SQL syntax without creating/applying a migration. | Use for manual SQL editor preflight; show `validation_error` when `syntax_valid=false`.                                                    |
| `POST /migrations/{connection_id}`                         | Create a manual/diff/AI SQL migration from HTTP.                     | Creates a `MigrationRecord`; HTTP callers may only use `generated_by=manual`, `diff`, or `ai`, and cannot skip validation/conflict checks. |
| `GET /migrations/{connection_id}/{migration_id}`           | Fetch migration detail.                                              | Use this as the source of truth after queued/background/apply-lock states.                                                                 |
| `DELETE /migrations/{connection_id}/{migration_id}`        | Delete an unapplied migration.                                       | Remove/update timeline only after successful response.                                                                                     |
| `POST /migrations/{connection_id}/{migration_id}/apply`    | Apply one migration.                                                 | Re-runs parent/order/validation/conflict/schema-change guards and may return `MigrationResponse` or `SchemaChangeResult`.                  |
| `POST /migrations/{connection_id}/{migration_id}/rollback` | Roll back an applied migration when rollback SQL exists.             | Render rollback result as migration-domain state, not schema-editor state.                                                                 |
| `POST /migrations/{connection_id}/{migration_id}/resolve`  | Resolve/rebase/skip/squash conflict state.                           | Update conflict UI from returned migration record.                                                                                         |
| `POST /migrations/{connection_id}/apply-all`               | Apply active-series pending migrations as a batch.                   | Uses one connection-level apply lease; schema-change items return guarded schema-change results.                                           |
| `GET /migrations/{connection_id}/{migration_id}/export`    | Export migration SQL/content.                                        | Download/export flow; no schema mutation by itself.                                                                                        |

### Migration validation and apply-status endpoints

Manual SQL clients can preflight SQL through the migration domain without registering or applying a migration:

```http
POST /migrations/{connection_id}/validate
Content-Type: application/json

{
  "up_sql": "ALTER TABLE public.users ADD COLUMN email text"
}
```

Response shape:

```json
{
  "syntax_valid": true,
  "validation_error": null
}
```

When validation fails, `syntax_valid=false` and `validation_error` contains backend/database validation detail. This endpoint does not replace guarded apply validation; apply paths still validate again against current connection state.

Clients can inspect the connection-level apply lease with:

```http
GET /migrations/{connection_id}/apply-status
```

Idle response:

```json
{
  "applying": false,
  "migration_id": null,
  "migration_version": null,
  "started_at": null,
  "user_id": null
}
```

Active response:

```json
{
  "applying": true,
  "migration_id": "00000000-0000-0000-0000-000000000000",
  "migration_version": "20260514_120000",
  "started_at": "2026-05-15T12:00:00Z",
  "user_id": "00000000-0000-0000-0000-000000000000"
}
```

Migration list/detail/apply-blocked payloads may also include `apply_lease_state`; when attached to a specific migration item, it can include `is_current_migration` so the frontend can distinguish “this migration is applying” from “another migration on this connection is applying.”

### HTTP-created migration safety contract

HTTP-created migration records are intentionally stricter than internal service calls:

```json
{
  "label": "Reviewed migration",
  "up_sql": "ALTER TABLE public.users ADD COLUMN email text",
  "down_sql": "ALTER TABLE public.users DROP COLUMN email",
  "generated_by": "manual",
  "skip_validation": false,
  "skip_conflict_check": false
}
```

Allowed HTTP `generated_by` values are:

```json
["manual", "diff", "ai"]
```

Frontend rules:

- Do not expose controls for `skip_validation` or `skip_conflict_check`; if present, they must be `false`.
- `generated_by="auto"` is reserved for owning auto-migration workflows.
- `generated_by="restore"` is reserved for restore workflows.
- Server rejects unsupported values with `UNSUPPORTED_GENERATED_BY`.
- Server rejects safety bypass attempts with `MIGRATION_SAFETY_CHECKS_REQUIRED`.
- Even when SQL was already previewed or AI-reviewed, creation still validates SQL, checks conflicts, assigns parent/series lineage, and later apply still observes parent/order/apply-lease guards.

### Registry entry point and responsibilities

The shared registry entry point is:

```python
async def register_schema_change(
    *,
    db: AsyncSession,
    connection_id: UUID,
    workspace_id: UUID,
    plan: SchemaChangePlan,
    db_url: str | None = None,
    user_id: UUID | None = None,
    confirmed: bool = False,
    confirmation_token: str | None = None,
) -> SchemaChangeResult:
    ...
```

Registry responsibilities:

- validate plan shape, non-empty SQL, and non-empty affected objects;
- validate workspace/connection access;
- validate user permissions when a user is supplied;
- validate writable connection capability;
- validate `base_schema_epoch` before registration/apply when available;
- collect active pending schema-change records;
- classify affected-object conflicts and dependency ordering;
- create or replay the migration through the migration service;
- merge the schema-change metadata envelope without clobbering existing migration metadata;
- emit lifecycle events after durable registration/apply-blocked/apply transitions;
- enforce validation/conflict/confirmation/review/extension/parent/order guards before apply;
- acquire/clear/renew apply leases for immediate and background applies;
- return a stable `SchemaChangeResult` with migration identity, warnings, conflicts, epoch metadata, and apply state.

### Metadata envelope

The registry persists visual schema-change metadata under `MigrationRecord.meta.schema_change`:

```json
{
  "schema_change": {
    "source_domain": "schema",
    "source_action": "add_column",
    "intent": {},
    "affected_objects": [
      {
        "type": "column",
        "schema_name": "public",
        "table_name": "users",
        "name": "email",
        "operation": "add"
      }
    ],
    "risk_level": "normal",
    "risk_reasons": [],
    "extensions_required": [],
    "base_schema_epoch": 12,
    "apply_mode_requested": "now",
    "created_by": "user-id",
    "confirmed": false,
    "confirmation_token_id": null,
    "confirmation_challenge_validated": false,
    "requires_confirmation": false,
    "review_required": false,
    "rollback_available": true,
    "visual_intent": true,
    "sql_preview": []
  }
}
```

Additional metadata may include:

- `schema_change.conflict_report` or top-level `conflict_report` for conflict classifier output;
- `schema_change.policy_ast`, `schema_change.security_intent`, `schema_change.policy`, and `schema_change.policy_metadata` for policy/RLS operations and later policy metadata synchronization; policy alter/drop can use client-provided `current_policy_ast` when stored metadata is missing;
- `schema_change.extension_dependencies` and `schema_change.dependency_edges` for dependency tracking;
- `schema_change.extension` and/or intent fields such as `privileged`, `security_sensitive`, and `refresh_capabilities_after_apply` for required extensions, dependencies, privileged markers, security-sensitive markers, and post-apply capability refresh;
- import intent metadata such as `required_schema_changes`, `optional_schema_changes`, `missing_columns`, and `post_import_indexes` on import-originated plans;
- `schema_change.background_apply` for background apply queue metadata;
- `schema_change.queued_apply` for queued-later metadata;
- top-level `post_apply_hook_errors` if a best-effort cache/policy/capability refresh hook failed after a durable apply.

Successful apply also writes top-level epoch metadata on the migration record:

```json
{
  "schema_epoch_after": 42,
  "object_schema_epochs_after": [
    {
      "schema_name": "public",
      "table_name": "users",
      "object_type": "table",
      "object_name": "users",
      "epoch": 7,
      "connection_schema_epoch": 42
    }
  ],
  "schema_epoch_incremented_at": "2026-05-15T12:00:00Z"
}
```

Existing migration metadata such as validation errors and conflict-resolution metadata is preserved.

### Migration list/tree/detail additions

Migration list/tree/detail style responses may include:

```json
{
  "pending_predecessor_count": 2,
  "apply_lease_state": {
    "applying": true,
    "migration_id": "...",
    "migration_version": "20260514_120000",
    "started_at": "2026-05-15T12:00:00Z",
    "user_id": "...",
    "is_current_migration": false
  },
  "schema_epoch": 42,
  "object_schema_epochs": [
    {
      "schema_name": "public",
      "table_name": "users",
      "object_type": "table",
      "object_name": "users",
      "epoch": 7,
      "connection_schema_epoch": 42
    }
  ]
}
```

Frontend rules:

- If `pending_predecessor_count > 0`, show predecessor ordering UI before apply.
- If `apply_lease_state.applying=true`, disable duplicate apply controls for that connection; use `is_current_migration` when present for row-level spinners.
- Use `schema_epoch` and `object_schema_epochs` from applied migration responses/events to update local epoch caches.
- Still support fresh reads via the read-side epoch contract.

### Confirmation handshake

By default, confirmation is required for visual schema changes with risk levels:

```json
["destructive", "security_sensitive"]
```

Operators can change this through `VISUAL_MIGRATION_CONFIRMATION_RISK_LEVELS`, so frontend must use response fields as source of truth.

First request without confirmation:

```json
{
  "apply_mode": "now",
  "confirmed": false,
  "confirm_token": null
}
```

Canonical registry response:

```json
{
  "status": "blocked",
  "code": "CONFIRMATION_REQUIRED",
  "requires_confirmation": true,
  "message": "Confirmation is required before this schema change can be applied.",
  "sql": ["..."],
  "risk_level": "destructive",
  "warnings": [
    {
      "code": "CONFIRMATION_CHALLENGE",
      "confirm_token": "opaque-server-token",
      "expires_in_seconds": 600
    }
  ]
}
```

Confirmed retry:

```json
{
  "apply_mode": "now",
  "confirmed": true,
  "confirm_token": "opaque-server-token"
}
```

Backend behavior:

- Confirmation tokens are server-issued, single-use, bound to workspace/connection/user and schema-change fingerprint, and expire after the challenge TTL.
- Raw token is not stored on migration metadata.
- Metadata stores a hashed/derived `confirmation_token_id` and validation marker after a successful challenge.
- Replayed, expired, or mismatched tokens return `CONFIRMATION_INVALID`.

Frontend actions:

- Show confirmation modal with affected objects, SQL preview, risk reasons, and warnings.
- Store `confirm_token` only in transient UI state.
- Retry with exact original request semantics plus `confirmed=true` and the token.
- If `CONFIRMATION_INVALID`, discard token and request a new challenge.

### Background, queue, and apply-lease handshake

A background request may return:

```json
{
  "status": "queued",
  "code": "BACKGROUND_APPLY_DEFERRED",
  "message": "Migration registered and queued for background apply.",
  "migration_id": "...",
  "applied": false
}
```

or:

```json
{
  "status": "applying",
  "message": "Migration registered and background apply is starting.",
  "migration_id": "...",
  "applied": false
}
```

Backend metadata includes:

```json
{
  "background_apply": {
    "state": "queued",
    "task_id": "uuid",
    "queued_at": "2026-05-15T12:00:00Z",
    "worker": "worker.celery.execute_background_schema_change_apply"
  }
}
```

The worker task is:

```text
worker.celery.execute_background_schema_change_apply
```

It is routed to the `migrations` queue and applies a registered visual schema-change migration by `connection_id`, `workspace_id`, and `migration_id`.

Immediate, batch, and background applies use a Redis per-workspace/connection lease:

```text
calyphant:migration_apply_lock:{workspace_id}:{connection_id}
```

Stored lease payload shape:

```json
{
  "migration_id": "...",
  "migration_version": "...",
  "user_id": "...",
  "started_at": "2026-05-15T12:00:00Z"
}
```

Frontend actions:

- Show queued/applying state.
- Do not show schema as changed until applied status/event arrives.
- Disable duplicate apply buttons for the same migration/connection while `applying` is reported.
- If apply receives `APPLY_LOCK_CONTENTION`, show the current apply as the thing to wait on.
- Poll migration detail/list or subscribe to backend events when available.

### Migration example: register as pending migration

Request:

```json
{
  "apply_mode": "pending",
  "base_schema_epoch": 12
}
```

Expected response:

```json
{
  "status": "pending",
  "message": "Migration registered and left pending.",
  "migration_id": "...",
  "migration_version": "...",
  "migration_label": "Add email to users",
  "applied": false
}
```

Frontend behavior:

- Show saved migration.
- Add migration to pending timeline.
- Do not refresh schema as changed.

### Migration example: apply now with validation failure

Canonical response:

```json
{
  "status": "blocked",
  "code": "VALIDATION_BLOCKED",
  "message": "SQL validation failed.",
  "migration_id": "...",
  "applied": false,
  "sql": ["..."],
  "warnings": []
}
```

Frontend behavior:

- Show blocked state.
- Keep migration visible if `migration_id` exists.
- Do not refresh schema as changed.

### Migration example: apply now with lock contention

Canonical response:

```json
{
  "status": "blocked",
  "code": "APPLY_LOCK_CONTENTION",
  "message": "Another schema migration is already applying for this connection.",
  "migration_id": "...",
  "applied": false
}
```

Frontend behavior:

- Disable duplicate apply button.
- Show current apply in progress.
- Retry after status changes.

### Migration example: enriched apply blocker details

Migration-domain apply endpoints return structured blocker details instead of plain strings where possible:

```json
{
  "status": "blocked",
  "code": "UNRESOLVED_CONFLICTS",
  "message": "Migration has unresolved conflicts.",
  "pending_predecessor_count": 0,
  "conflicts": [{ "summary": "Same table changed by another pending migration" }],
  "warnings": [{ "code": "MIGRATION_CONFLICTS", "severity": "warning" }],
  "next_actions": [
    { "code": "review_conflicts", "label": "Review migration conflicts" },
    { "code": "resolve_conflicts", "label": "Resolve conflicts or force apply after review" }
  ],
  "sql": ["ALTER TABLE public.users ADD COLUMN email text"],
  "apply_lease_state": null
}
```

Frontend behavior:

- Render `conflicts`, `warnings`, and `next_actions` directly.
- Treat `sql` as a safe preview only; restore-generated migrations may intentionally omit SQL previews and very large SQL is truncated.
- Use `apply_lease_state` when present to update the connection-level applying indicator.

### Migration example: background apply queued

Canonical response:

```json
{
  "status": "queued",
  "code": "BACKGROUND_APPLY_DEFERRED",
  "message": "Migration registered and queued for background apply.",
  "migration_id": "...",
  "applied": false
}
```

Frontend behavior:

- Show queued state.
- Poll or subscribe to apply status when endpoint/events are available.
- Do not refresh schema until applied.

### Migration/schema example: apply now succeeds and returns epochs

Canonical response:

```json
{
  "status": "applied",
  "message": "Migration registered and applied.",
  "migration_id": "...",
  "applied": true,
  "schema_epoch": 42,
  "object_schema_epochs": [
    {
      "schema_name": "public",
      "table_name": "users",
      "object_type": "table",
      "object_name": "users",
      "epoch": 7,
      "connection_schema_epoch": 42
    }
  ]
}
```

Frontend behavior:

- Show success.
- Refresh affected schema/table detail.
- Update cached epoch values for affected objects.

### Idempotency and duplicate submit behavior

The registry detects an equivalent existing auto visual migration using:

- connection;
- workspace;
- generated_by=`auto`;
- label;
- SQL checksum.

If found, response uses:

```json
{
  "code": "IDEMPOTENT_REPLAY"
}
```

Frontend actions:

- Treat `IDEMPOTENT_REPLAY` as success.
- Reconcile the UI to the returned migration identity.
- Avoid creating a second optimistic item in the timeline.

Current limitation:

- This is retry-safe for normal duplicate submissions, but not fully race-proof under simultaneous identical requests until a DB uniqueness/idempotency key or registry-level creation lock is added.

---

### Migration lifecycle events and refresh handshake

After durable lifecycle transitions, the migrations domain emits in-process `MigrationLifecycleEvent` payloads and the default frontend bridge broadcasts refresh-focused events to workspace WebSocket subscribers. Event types currently include:

```json
[
  "migration_registered",
  "migration_apply_started",
  "migration_applied",
  "migration_failed",
  "migration_rolled_back",
  "schema_changed",
  "table_schema_epoch_changed",
  "policy_metadata_refresh_required",
  "connection_capabilities_changed"
]
```

Event payloads use this identity/refresh envelope:

```json
{
  "event_id": "00000000-0000-0000-0000-000000000000",
  "event_type": "schema_changed",
  "emitted_at": "2026-05-15T12:00:00Z",
  "connection_id": "00000000-0000-0000-0000-000000000000",
  "workspace_id": "00000000-0000-0000-0000-000000000000",
  "migration_id": "00000000-0000-0000-0000-000000000000",
  "migration_version": "20260514_120000",
  "migration_label": "Add email to users",
  "migration_status": "applied",
  "parent_id": null,
  "series_id": null,
  "affected_objects": [],
  "risk_level": "normal",
  "source_domain": "schema",
  "source_action": "add_column",
  "schema_epoch": 42,
  "object_schema_epochs": [],
  "error": null,
  "error_code": null,
  "metadata": {
    "refresh_targets": {
      "schema": true,
      "tables": [{ "schema_name": "public", "table_name": "users" }]
    }
  }
}
```

Frontend actions:

- Use `migration_registered`, `migration_apply_started`, `migration_applied`, `migration_failed`, and `migration_rolled_back` to reconcile migration timeline state.
- Use `schema_changed` and `table_schema_epoch_changed` to refresh affected schema/table caches and update epoch state.
- Use `policy_metadata_refresh_required` to refresh policy/RLS read models after security-sensitive policy changes apply.
- Use `connection_capabilities_changed` to refresh extension/capability state after extension installs/uninstalls apply.
- Treat event delivery as best-effort; list/detail/apply-status endpoints remain the source of truth after reconnects or missed WebSocket messages.

### Post-apply refresh hooks

After a migration apply is committed, backend hooks run best-effort follow-up work:

- invalidate schema/table introspection caches and dispose the cached schema introspection engine for the connection;
- synchronize persisted policy metadata for policy/RLS changes;
- refresh extension/capability metadata for extension installs/uninstalls;
- emit the corresponding refresh events listed above.

Hook failures do not roll back an already durable migration apply. If a hook fails, backend stores `post_apply_hook_errors` on migration metadata and logs the error; frontend should prefer explicit refresh/retry UI over assuming the apply failed.

---

## Schema Domain

The schema domain owns visual/editor intent validation and SQL/down-SQL compilation for schema editor operations. Non-dry-run converted requests register through the migrations domain before apply.

### Schema endpoints

All `/schema` endpoints belong under the schema domain in this contract. Schema-changing `/schema` endpoints either dry-run without mutation/registration or register through the migrations domain before apply.

| Endpoint                                                                        | Purpose                                               | Frontend/API handshake                                                                                                       |
| ------------------------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET /schema/column-types`                                                      | Read supported column types.                          | Read-only capabilities/metadata; not a migration-backed mutation.                                                            |
| `GET /schema/index-methods`                                                     | Read supported index methods.                         | Read-only capabilities/metadata; use to build index forms.                                                                   |
| `GET /schema/policy-capabilities`                                               | Read policy/RLS expression capabilities.              | Read-only capabilities/metadata for policy UI.                                                                               |
| `GET /schema/{connection_id}`                                                   | Read schema overview.                                 | Use for schema browser refresh after applied migrations.                                                                     |
| `GET /schema/{connection_id}/tables`                                            | List schema tables.                                   | Read side; may be refreshed after `applied`.                                                                                 |
| `GET /schema/{connection_id}/schema-epochs`                                     | Read connection/table/object epochs.                  | Fetch before schema editor/row editor submits stale-sensitive requests.                                                      |
| `GET /schema/{connection_id}/pending-changes`                                   | Read pending changes for schema/table/object banners. | Render pending/risk/conflict summaries from backend output.                                                                  |
| `GET /schema/{connection_id}/tables/{table_name}`                               | Read table detail.                                    | Includes epoch additions; use as fresh table-editor state.                                                                   |
| `POST /schema/{connection_id}/tables`                                           | Create table.                                         | Registry-backed for non-dry-run; bundles child columns/indexes/constraints/RLS/policies when submitted as one visual action. |
| `PATCH /schema/{connection_id}/tables/{table_name}/rename`                      | Rename table.                                         | Registry-backed; include affected table object and risk metadata.                                                            |
| `DELETE /schema/{connection_id}/tables/{table_name}`                            | Drop table.                                           | Destructive registry-backed operation; expect confirmation/review according to response.                                     |
| `POST /schema/{connection_id}/columns`                                          | Add column.                                           | Registry-backed; nullable add is generally `safe`, NOT NULL without default is `risky`.                                      |
| `PATCH /schema/{connection_id}/columns`                                         | Alter column.                                         | Registry-backed; type/bounds/nullability changes can be `risky` or `destructive`.                                            |
| `DELETE /schema/{connection_id}/columns`                                        | Drop column.                                          | Destructive registry-backed operation.                                                                                       |
| `POST /schema/{connection_id}/indexes`                                          | Create index.                                         | Registry-backed; concurrent builds default toward background/queued behavior.                                                |
| `DELETE /schema/{connection_id}/indexes/{index_name}`                           | Drop index.                                           | Registry-backed; risk may increase when usage metadata exists.                                                               |
| `POST /schema/{connection_id}/constraints/fk`                                   | Add foreign key.                                      | Registry-backed; populated-table validation can be `risky`.                                                                  |
| `POST /schema/{connection_id}/constraints/check`                                | Add check constraint.                                 | Registry-backed; populated-table validation can be `risky`.                                                                  |
| `POST /schema/{connection_id}/constraints/unique`                               | Add unique constraint.                                | Registry-backed; populated-table validation can be `risky`.                                                                  |
| `DELETE /schema/{connection_id}/constraints/{constraint_name}`                  | Drop constraint.                                      | Registry-backed; risk depends on constraint type/cascade.                                                                    |
| `GET /schema/{connection_id}/tables/{table_name}/policies`                      | List policies for a table.                            | Read side for policy editor.                                                                                                 |
| `POST /schema/{connection_id}/tables/{table_name}/rls/enable`                   | Enable RLS.                                           | Security-sensitive registry-backed operation.                                                                                |
| `POST /schema/{connection_id}/tables/{table_name}/rls/disable`                  | Disable RLS.                                          | Security-sensitive registry-backed operation; confirmation usually required.                                                 |
| `POST /schema/{connection_id}/tables/{table_name}/rls/force`                    | Force RLS.                                            | Security-sensitive registry-backed operation.                                                                                |
| `POST /schema/{connection_id}/tables/{table_name}/rls/no-force`                 | Disable FORCE RLS.                                    | Security-sensitive registry-backed operation.                                                                                |
| `POST /schema/{connection_id}/tables/{table_name}/policies`                     | Create policy.                                        | Security-sensitive registry-backed operation; stores policy AST/security intent.                                             |
| `PATCH /schema/{connection_id}/tables/{table_name}/policies/{policy_name}`      | Alter/rename policy.                                  | Security-sensitive registry-backed operation; stores before/patch/after metadata when available.                             |
| `DELETE /schema/{connection_id}/tables/{table_name}/policies/{policy_name}`     | Drop policy.                                          | Security-sensitive/destructive policy operation; confirmation/review according to response.                                  |
| `GET /schema/{connection_id}/enums`                                             | List enums.                                           | Read side for enum editor.                                                                                                   |
| `POST /schema/{connection_id}/enums`                                            | Create enum.                                          | Registry-backed.                                                                                                             |
| `POST /schema/{connection_id}/enums/{enum_name}/values`                         | Add enum value.                                       | Registry-backed; generally `normal`.                                                                                         |
| `PATCH /schema/{connection_id}/enums/{enum_name}/values/{value}`                | Rename enum value.                                    | Registry-backed; `risky`/`destructive` depending on semantic compatibility.                                                  |
| `DELETE /schema/{connection_id}/enums/{enum_name}/values/{value}`               | Drop enum value.                                      | Preview-only/blocked; use reviewed replacement/backfill workflow.                                                            |
| `DELETE /schema/{connection_id}/enums/{enum_name}`                              | Drop enum.                                            | Destructive registry-backed operation.                                                                                       |
| `PUT /schema/{connection_id}/tables/{table_name}/comment`                       | Set table comment.                                    | Registry-backed metadata DDL.                                                                                                |
| `PUT /schema/{connection_id}/tables/{table_name}/columns/{column_name}/comment` | Set column comment.                                   | Registry-backed metadata DDL.                                                                                                |
| `POST /schema/{connection_id}/diff`                                             | Diff two live connections.                            | Read/diff workflow; accepted SQL must be registered through `diff-migration`.                                                |
| `POST /schema/{connection_id}/diff-against-sql`                                 | Diff live schema against provided SQL text.           | Async/read workflow; no target mutation.                                                                                     |
| `POST /schema/{connection_id}/diff-against-calyph`                              | Diff live schema against uploaded `.calyph` file.     | Async/read workflow; no target mutation.                                                                                     |
| `POST /schema/{connection_id}/history-diff`                                     | Diff two migration history points.                    | Read/diff workflow; accepted SQL must still register as a migration.                                                         |
| `POST /schema/{connection_id}/snapshot`                                         | Capture pre-edit schema snapshot.                     | Read/snapshot workflow used by auto migration.                                                                               |
| `POST /schema/{connection_id}/auto-migrate`                                     | Generate migration from snapshot diff.                | Owning auto workflow; resulting migration uses guarded migration-domain registration.                                        |
| `POST /schema/{connection_id}/diff-migration`                                   | Register reviewed schema-diff SQL as a migration.     | Uses `generated_by=diff`; validation/conflict checks are forced.                                                             |
| `POST /schema/diff`                                                             | Start legacy schema diff job.                         | Background diff/read workflow; not direct target schema mutation.                                                            |
| `GET /schema/diff/{job_id}/status`                                              | Read legacy schema diff job status.                   | Poll job status; execute accepted changes through migration-backed paths.                                                    |

### Schema editor route coverage

Current registry-backed schema editor route families:

- table operations: create, rename, drop;
- column operations: add, alter, drop;
- index operations: create, drop;
- constraints: foreign key, check, unique, drop constraint;
- RLS and policies: enable, disable, force, no-force, create, alter, drop;
- enum operations: create enum, add value, rename value, drop enum;
- comments: set table comment, set column comment;
- schema diff migrations;
- auto-generated migrations.

Enum-value drop is preview-only/blocked and must use a reviewed enum replacement/backfill migration because PostgreSQL has no simple safe `DROP VALUE` DDL.

### Schema editor conversion status

The previous `_save_visual_migration()` compatibility helper has been removed after route conversion. Schema editor routes now call the shared registry path through the current registration helpers and return `SqlPreviewResponse` compatibility output where those routes still expose that response model.

Current `SqlPreviewResponse` has registry fields where available:

```json
{
  "sql": ["ALTER TABLE public.users ADD COLUMN email text"],
  "status": "pending",
  "code": null,
  "dry_run": false,
  "error": null,
  "requires_confirmation": false,
  "confirm_token": null,
  "message": "Migration registered and left pending.",
  "extensions_required": [],
  "migration_id": "00000000-0000-0000-0000-000000000000",
  "migration_version": "20260514_120000",
  "migration_label": "Add email to users",
  "affected_objects": [
    {
      "type": "column",
      "schema_name": "public",
      "table_name": "users",
      "name": "email",
      "operation": "add"
    }
  ],
  "risk_level": "safe",
  "risk_reasons": [],
  "conflicts": [],
  "warnings": []
}
```

Frontend rules:

- If `migration_id` exists, treat the action as migration-backed.
- If `status`, `code`, or `message` exists, render it using the same state machine as canonical `SchemaChangeResult`.
- If `error` is non-null, render the operation as blocked/failed and do not refresh schema as changed unless final status says `applied`.

### Dry-run and expert SQL preview

For converted schema routes, `dry_run=true` means:

- return SQL preview;
- do not create a migration record;
- do not mutate the target database;
- do not increment connection/table/object schema epochs.

SQL preview is backend-generated. Frontend may display it, copy it, or use it for expert review, but must not treat client-side SQL as authoritative for later execution.

Do not send:

```json
{
  "dry_run": true,
}
```

Backend treats this as invalid.

### Schema example: dry-run preview

Request:

```json
{
  "dry_run": true,
  "apply_mode": null
}
```

Expected response:

```json
{
  "sql": ["ALTER TABLE public.users ADD COLUMN email text"],
  "dry_run": true,
  "error": null,
  "message": null,
  "extensions_required": []
}
```

Frontend behavior:

- Show SQL preview.
- Do not add migration to timeline.
- Do not refresh schema as changed.

### Operation risk and UX defaults

The backend is authoritative for final risk classification. Frontend can use this matrix for default copy and pre-submit affordances:

| Operation family                      | Typical backend risk                                                                  | Frontend pre-submit guidance                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Add nullable column                   | `safe`                                                                                | Allow normal submit; show migration mode selector.                                                   |
| Add `NOT NULL` column without default | `risky`                                                                               | Explain existing rows may block apply; expect warning/review/confirmation depending on settings.     |
| Alter column type/default/nullability | `risky` or `destructive`                                                              | Show data-loss/validation warning and require explicit user review of SQL preview.                   |
| Drop table / drop column / drop enum  | `destructive`                                                                         | Use destructive styling and expect confirmation for immediate/background apply by default.           |
| Create index                          | `normal`; concurrent builds default toward `background`                               | Show queued/background progress for concurrent builds.                                               |
| Drop index                            | `normal` or `risky` from usage metadata                                               | Show performance warning when backend reports index usage.                                           |
| Add FK/check/unique constraint        | `normal` or `risky` if populated table metadata indicates existing rows must validate | Warn that existing rows may reject apply.                                                            |
| Drop constraint                       | `risky` or `destructive` when cascade/dependency risk exists                          | Show data-integrity warning.                                                                         |
| Enable/disable/force/no-force RLS     | `security_sensitive`                                                                  | Use security-sensitive styling; expect confirmation/review according to settings.                    |
| Create/alter/drop policy              | `security_sensitive`                                                                  | Show policy AST/security intent when available; route to review when backend returns `needs-review`. |
| Create enum / add enum value          | `normal`                                                                              | Normal migration UX.                                                                                 |
| Rename enum value                     | `risky` or `destructive`                                                              | Warn about application compatibility and data semantics.                                             |
| Drop enum value                       | preview-only/blocked                                                                  | Do not offer direct apply; guide to reviewed replacement/backfill workflow.                          |

Frontend must still render backend `risk_level`, `risk_reasons`, `requires_confirmation`, `warnings`, and `code` from the actual response because settings, table statistics, active row edits, extension state, and conflict state can change the final handshake.

### Policy/RLS metadata

Policy and RLS operations are security-sensitive. The backend persists policy metadata for later synchronization, including a round-trippable AST where available and `security_intent` extracted from policy command, roles, `USING`, and `WITH CHECK` semantics. For alter/drop flows, clients should send `current_policy_ast` when they have it so the backend can preserve before/after metadata even if stored policy metadata is missing.

Frontend actions:

- Render policy/RLS operations with security-sensitive styling.
- Show generated policy SQL and policy AST/reason details when available.
- Do not assume policy metadata was synchronized until the migration applies; pending/review/blocked states only record intent.

### Read-side schema epoch contract

Fresh table-editor sessions can fetch durable epoch state before submitting row writes:

```http
GET /schema/{connection_id}/schema-epochs?schema_name=public&table_name=users
GET /schema/{connection_id}/tables/{table_name}?schema_name=public
```

Dedicated endpoint response shape:

```json
{
  "schema_name": "public",
  "table_name": "users",
  "schema_epoch": 42,
  "object_schema_epochs": [
    {
      "schema_name": "public",
      "table_name": "users",
      "object_type": "table",
      "object_name": "users",
      "epoch": 7
    }
  ]
}
```

Table detail response keeps its existing table metadata and adds:

```json
{
  "schema_epoch": 42,
  "object_schema_epochs": [],
  "schema_epochs": {
    "schema_name": "public",
    "table_name": "users",
    "schema_epoch": 42,
    "object_schema_epochs": []
  }
}
```

If the requested table has no durable `connection_schema_epochs` row yet, backend returns a synthesized table object epoch of `0` so clients can consistently send `base_table_epoch: 0`.

Frontend actions:

- On fresh page load, reload, reconnect, or workspace join, fetch current epoch state.
- Echo `schema_epoch` as `base_schema_epoch`.
- Echo the table object's `epoch` as `base_table_epoch`.
- Optionally echo the full `object_schema_epochs` array as `base_object_epochs`.

### Schema/tables example: fresh table editor loads current epochs

Request:

```http
GET /schema/{connection_id}/schema-epochs?schema_name=public&table_name=users
```

Expected response:

```json
{
  "schema_name": "public",
  "table_name": "users",
  "schema_epoch": 42,
  "object_schema_epochs": [
    {
      "schema_name": "public",
      "table_name": "users",
      "object_type": "table",
      "object_name": "users",
      "epoch": 7
    }
  ]
}
```

Frontend behavior:

- Store returned epoch values with the table editor state.
- Send them on row writes as `base_schema_epoch`, `base_table_epoch`, and optionally `base_object_epochs`.

---

### Pending-change banner contract

Use:

```http
GET /schema/{connection_id}/pending-changes?schema_name=public&table_name=users
GET /schema/{connection_id}/pending-changes?schema_name=public&object_type=column&object_name=email
```

Response shape:

```json
{
  "schema_name": "public",
  "table_name": "users",
  "object_type": "table",
  "object_name": "users",
  "pending": [
    {
      "migration_id": "...",
      "version": "...",
      "label": "Add email to users",
      "risk_level": "normal",
      "affected_objects": [],
      "status": "pending",
      "source_domain": "schema",
      "source_action": "add_column",
      "conflicts": {},
      "conflict_severity": "info",
      "conflict_options": ["queue_after_predecessor", "refresh", "cancel"],
      "conflict_codes": ["SAME_TABLE_PENDING_CHANGE"]
    }
  ],
  "total": 1
}
```

Frontend actions:

- Use this endpoint for schema/table/object pending-change banners.
- Render backend-provided `conflict_severity`, `conflict_options`, and `conflict_codes` directly.
- Do not re-derive conflict policy in the browser.

---

## Tables Domain

The tables domain owns row editing/import surfaces and several table-grid/import schema shortcut routes. Schema-changing shortcuts register through the shared migration registry.

### Tables endpoints

All `/tables` endpoints belong under the tables domain in this contract. Row data endpoints are not schema migrations, but they participate in stale-schema/epoch handshakes. Table schema shortcut and import schema suggestion endpoints are registry-backed.

| Endpoint                                                              | Purpose                                      | Frontend/API handshake                                                                                                                                            |
| --------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /tables/{connection_id}`                                         | List tables / table metadata for grid entry. | Read side; use for table browser state.                                                                                                                           |
| `POST /tables/{connection_id}/{table_name}/rows/query`                | Query rows.                                  | Data read; not migration-backed.                                                                                                                                  |
| `GET /tables/{connection_id}/{table_name}/stream`                     | Stream rows.                                 | Data read stream; not migration-backed.                                                                                                                           |
| `POST /tables/{connection_id}/{table_name}/rows`                      | Insert row.                                  | Send epoch fields for stale-schema protection when available.                                                                                                     |
| `PATCH /tables/{connection_id}/{table_name}/rows/{pk_value}`          | Update row.                                  | Send epoch fields; backend may return `STALE_SCHEMA`.                                                                                                             |
| `DELETE /tables/{connection_id}/{table_name}/rows/{pk_value}`         | Delete row.                                  | Data mutation; not schema migration.                                                                                                                              |
| `POST /tables/{connection_id}/{table_name}/rows/bulk-delete`          | Bulk delete rows.                            | Data mutation; not schema migration.                                                                                                                              |
| `POST /tables/{connection_id}/{table_name}/rows/bulk-update`          | Bulk update rows.                            | Send epoch fields; backend may narrow stale checks by affected columns/objects.                                                                                   |
| `POST /tables/{connection_id}/{table_name}/rows/{pk_value}/undo`      | Undo row edit.                               | Data mutation; not schema migration.                                                                                                                              |
| `GET /tables/{connection_id}/{table_name}/pk`                         | Read primary-key metadata.                   | Read side for grid editing.                                                                                                                                       |
| `POST /tables/{connection_id}/{table_name}/rows/{pk_value}/lock`      | Claim row-edit lock.                         | Presence signal used by schema apply warnings/blocks.                                                                                                             |
| `DELETE /tables/{connection_id}/{table_name}/rows/{pk_value}/lock`    | Release row-edit lock.                       | Clears presence signal.                                                                                                                                           |
| `PUT /tables/{connection_id}/{table_name}/rows/{pk_value}/lock`       | Renew row-edit lock.                         | Keeps presence signal active.                                                                                                                                     |
| `GET /tables/{connection_id}/{table_name}/locks`                      | List active row locks.                       | Read side for presence UI.                                                                                                                                        |
| `POST /tables/{connection_id}/{table_name}/schema/columns`            | Table-grid add column shortcut.              | Registry-backed schema change.                                                                                                                                    |
| `POST /tables/{connection_id}/{table_name}/schema/indexes`            | Table-grid add index shortcut.               | Registry-backed schema change.                                                                                                                                    |
| `POST /tables/{connection_id}/{table_name}/schema/constraints/unique` | Table-grid add unique constraint shortcut.   | Registry-backed schema change.                                                                                                                                    |
| `POST /tables/{connection_id}/{table_name}/schema/policies`           | Table-grid add policy shortcut.              | Registry-backed security-sensitive policy change.                                                                                                                 |
| `POST /tables/{connection_id}/import/schema/add-missing-columns`      | Import suggested add columns.                | Registry-backed schema suggestion before/import-adjacent to data import.                                                                                          |
| `POST /tables/{connection_id}/import/schema/create-table`             | Import suggested create table.               | Registry-backed schema suggestion.                                                                                                                                |
| `POST /tables/{connection_id}/import/schema/add-post-import-indexes`  | Import suggested post-import indexes.        | Registry-backed schema suggestion.                                                                                                                                |
| `POST /tables/{connection_id}/import/init`                            | Initialize chunked import.                   | Detects missing table/columns, offers/registers required schema migrations when possible, returns plan offers, and blocks chunks until required migrations apply. |
| `POST /tables/{connection_id}/import/chunk`                           | Import data chunk.                           | Data/import workflow; not schema migration.                                                                                                                       |
| `GET /tables/{connection_id}/{table_name}/export/csv`                 | Export rows as CSV.                          | Read/export workflow.                                                                                                                                             |
| `GET /tables/{connection_id}/{table_name}/export/json`                | Export rows as JSON.                         | Read/export workflow.                                                                                                                                             |

### Table-grid schema routes

Table-grid schema shortcuts are registry-backed endpoints:

```http
POST /tables/{connection_id}/{table_name}/schema/columns
POST /tables/{connection_id}/{table_name}/schema/indexes
POST /tables/{connection_id}/{table_name}/schema/constraints/unique
POST /tables/{connection_id}/{table_name}/schema/policies
```

These endpoints accept schema-change compatibility fields and row/editor epoch fields where their request models expose them.

### Import schema routes

Import schema suggestions are registry-backed endpoints:

```http
POST /tables/{connection_id}/import/schema/add-missing-columns
POST /tables/{connection_id}/import/schema/create-table
POST /tables/{connection_id}/import/schema/add-post-import-indexes
```

### Import init readiness handshake

`POST /tables/{connection_id}/import/init` accepts row-import intent plus optional schema definitions:

```json
{
  "table_name": "users",
  "schema_name": "public",
  "columns": ["id", "email"],
  "total_expected_rows": 1000,
  "column_definitions": [{ "name": "email", "data_type": "TEXT" }],
  "post_import_indexes": [{ "name": "ix_users_email", "columns": ["email"], "method": "btree" }],
  "apply_mode": "pending",
  "base_schema_epoch": 12,
  "confirmed": false,
  "confirm_token": null
}
```

Possible response when required schema changes are not ready:

```json
{
  "import_session_id": null,
  "chunk_size_limit": 5000,
  "status": "schema_changes_required",
  "message": "Missing columns must be added by the registered migration before chunks can be imported.",
  "required_schema_changes": [
    {
      "kind": "add_missing_columns",
      "label": "Import add missing columns to public.users",
      "blocking": true,
      "registration": {
        "status": "pending",
        "migration_id": "...",
        "applied": false
      }
    }
  ],
  "optional_schema_changes": []
}
```

Possible response when import is ready for data chunks:

```json
{
  "import_session_id": "uuid",
  "chunk_size_limit": 5000,
  "status": "ready_for_chunks",
  "required_schema_changes": [],
  "optional_schema_changes": [{ "kind": "post_import_index", "blocking": false }],
  "schema_epoch_metadata": {
    "schema_epoch": 42,
    "object_schema_epochs": [],
    "pending_schema_changes": []
  }
}
```

Frontend rules:

- If `status="schema_changes_required"`, do not upload chunks.
- Render every `required_schema_changes` item as a blocking migration/task.
- If a required offer has `missing_column_definitions`, collect definitions and call init again; do not invent SQL client-side.
- If `registration.migration_id` exists, route the user to apply/review that migration through the normal migration UI.
- Submit `POST /tables/{connection_id}/import/chunk` only after init returns `ready_for_chunks` and after any required schema migrations are applied.
- If chunk upload returns `IMPORT_SCHEMA_NOT_READY`, stop upload, show the returned required changes, and re-run init or refresh migration state.
- Treat `optional_schema_changes` such as post-import indexes as non-blocking follow-up migrations.

### Active row-edit presence policy

Registry-backed apply-now/background requests check active row-edit claims for affected tables. Responses may include:

```json
{
  "warnings": [
    {
      "code": "ACTIVE_ROW_EDITS",
      "risk_level": "risky",
      "tables": [
        {
          "schema_name": "public",
          "table_name": "users",
          "active_row_edit_count": 2,
          "sample_locks": []
        }
      ],
      "message": "Active row edits exist on table(s) affected by this schema change."
    }
  ]
}
```

Safe/normal changes may proceed with the warning. Risky changes can return `needs-review` with `ROW_PRESENCE_REVIEW_REQUIRED`; destructive/security-sensitive unsafe combinations can return `blocked` with `ROW_PRESENCE_UNSAFE_APPLY`.

Frontend actions:

- Render affected table/user context when active row edits are present.
- Continue only when response status allows it.
- Never treat row-presence warnings/blocks as apply success; use `status` and `applied`.

### Row-write epoch fields

Row-write request bodies may include these fields in addition to row data:

```json
{
  "base_schema_epoch": 42,
  "base_table_epoch": 7,
  "base_object_epochs": [
    {
      "schema_name": "public",
      "table_name": "users",
      "object_type": "table",
      "object_name": "users",
      "epoch": 7
    }
  ]
}
```

| Field                |         Type | Meaning                                                                                                                                    |
| -------------------- | -----------: | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `base_schema_epoch`  | integer/null | Connection schema epoch observed by the client.                                                                                            |
| `base_table_epoch`   | integer/null | Durable table/object epoch observed for the target table. Preferred fast path for table-specific stale checks.                             |
| `base_object_epochs` |        array | Optional full epoch array returned by read endpoints. Backend derives the target table epoch from this when `base_table_epoch` is omitted. |

### Row-write stale-epoch scope

Row-write stale-schema protection starts with the connection schema epoch and then narrows the decision with durable table/object epochs when the client supplies them. When the connection epoch differs, backend compares supplied table/object epoch with `connection_schema_epochs` for the target table before falling back to applied-migration metadata.

Backend rejects with `STALE_SCHEMA` only when:

- submitted columns overlap changed columns (`stale_scope: "columns"`);
- a table-scoped object changed, such as a table, constraint, policy, RLS setting, or index (`stale_scope: "table"`);
- durable table epoch proves table drift but detailed migration metadata is unavailable.

Row-write stale rejection shape:

```json
{
  "code": "STALE_SCHEMA",
  "status": "blocked",
  "message": "This schema changed since you opened it. Refresh before continuing.",
  "current_schema_epoch": 43,
  "client_schema_epoch": 42,
  "affected_columns": ["email"],
  "changed_columns": ["email"],
  "changed_objects": [
    {
      "type": "column",
      "schema_name": "public",
      "table_name": "users",
      "name": "email",
      "operation": "add"
    }
  ],
  "stale_scope": "columns",
  "current_table_epoch": 8,
  "client_table_epoch": 7
}
```

If connection epoch differs but durable table/object epochs and affected-object metadata show only unrelated tables/columns/objects changed, row write is allowed so users are not blocked by unrelated schema edits.

Frontend actions:

- On fresh page load/reload/reconnect, fetch current epoch state from the schema/table read contract before submitting row writes.
- Echo `schema_epoch` as `base_schema_epoch`.
- Echo the target table object's `epoch` as `base_table_epoch`.
- Optionally echo full `object_schema_epochs` as `base_object_epochs`.

---

## Extensions Domain

The extensions domain owns extension install/uninstall surfaces. Extension operations are privileged/security-sensitive and register through the migration registry.

### Extension endpoints

All `/extensions` endpoints belong under the extensions domain in this contract.

| Endpoint                                              | Purpose                                                 | Frontend/API handshake                                                             |
| ----------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `GET /extensions/{connection_id}`                     | List extension catalogue/availability for a connection. | Read side for extension UI.                                                        |
| `GET /extensions/{connection_id}/installed`           | List installed extensions.                              | Use to refresh capabilities after applied install/uninstall.                       |
| `GET /extensions/{connection_id}/{extension_name}`    | Read extension detail.                                  | Use for install/uninstall confirmation copy.                                       |
| `POST /extensions/{connection_id}/enable`             | Register/apply extension install.                       | Security-sensitive registry-backed schema change; may require confirmation/review. |
| `DELETE /extensions/{connection_id}/{extension_name}` | Register/apply extension uninstall.                     | Security-sensitive/privileged registry-backed schema change.                       |

### Extension install/uninstall coverage

Registry-backed route families:

- extension install;
- extension uninstall.

Extension install/uninstall operations are typically `security_sensitive` / privileged.

Frontend actions:

- Show privilege warning and extension dependency chain.
- Require confirmation/review as dictated by response fields.
- Treat extension install/uninstall conflicts as backend-authoritative conflict classifier output.

### Required extensions and metadata

Responses can include:

```json
{
  "extensions_required": ["citext"],
  "warnings": [
    {
      "code": "EXTENSIONS_REQUIRED",
      "extensions": ["citext"]
    }
  ]
}
```

Extension operations may store:

```json
{
  "schema_change": {
    "extension": {
      "required": ["citext"],
      "dependencies": ["btree_gin"],
      "privileged": true,
      "security_sensitive": true
    }
  }
}
```

Frontend actions:

- Show extension dependency notice.
- Mark privileged/security-sensitive extension operations clearly.
- Require confirmation/review as dictated by risk level and response fields.

### Missing extension dependency flow

If a schema change depends on a missing extension, backend does not auto-install it. Instead it returns `EXTENSION_PREREQUISITE_MISSING` / `EXTENSION_DEPENDENCY_MISSING`, records `extensions_required`, and, when a pending install exists, chains the dependent migration after the install migration.

Frontend actions:

- Offer an explicit extension-install flow first.
- After install registration, retry or queue the dependent change.
- Do not apply a dependent change before the install migration is applied.
- Show `parent_id` / `series_id` when a dependent migration is chained behind an install.

---

## AI Domain

The AI domain owns AI-assisted structured schema-change suggestions, SQL generation, and explicit acceptance of reviewed AI SQL as migration records. Structured AI changes register through the migrations registry; SQL-only generation remains preview-only until the user accepts it through the AI SQL migration endpoint.

### AI endpoints

All `/ai` endpoints belong under the AI domain in this contract.

| Endpoint                                 | Purpose                                           | Frontend/API handshake                                                                                        |
| ---------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `GET /ai/status`                         | Read AI provider/system status.                   | Read side; no schema mutation.                                                                                |
| `GET /ai/quota`                          | Read user/workspace AI quota.                     | Read side; no schema mutation.                                                                                |
| `POST /ai/{connection_id}/schema-change` | Submit structured AI schema-change intent.        | Registry-backed for supported structured actions; backend compiles SQL.                                       |
| `POST /ai/{connection_id}/sql`           | Generate SQL-only text.                           | Preview-only; does not register or execute.                                                                   |
| `POST /ai/{connection_id}/sql/migration` | Register reviewed/accepted AI SQL as a migration. | Uses `generated_by=ai`; validation/conflict checks are forced; AI conflict explanation remains advisory only. |
| `POST /ai/{connection_id}/explain`       | Explain SQL/schema/query.                         | Advisory/read AI flow; not schema migration.                                                                  |
| `POST /ai/{connection_id}/task`          | AI task assistant.                                | Advisory/assistant flow unless it routes to structured schema-change endpoint.                                |
| `POST /ai/{connection_id}/optimize`      | AI optimization advice.                           | Advisory/read AI flow; not schema migration by itself.                                                        |

### AI structured schema-change route

AI structured schema changes are available as:

```http
POST /ai/{connection_id}/schema-change
```

Supported actions are currently:

```json
["add_column", "create_index", "add_unique_constraint", "create_policy"]
```

This endpoint accepts structured fields and server-compiles SQL. It does not accept arbitrary client-authored SQL as authoritative schema-change intent.

### AI SQL-only generation and accepted AI SQL migrations

`POST /ai/{connection_id}/sql` remains preview-only: AI SQL generation streams SQL text and does not directly execute or register a migration. When a user reviews and accepts generated SQL, call:

```http
POST /ai/{connection_id}/sql/migration
```

Request shape:

```json
{
  "label": "AI reviewed add email column",
  "sql": "ALTER TABLE public.users ADD COLUMN email text",
  "down_sql": "ALTER TABLE public.users DROP COLUMN email",
  "advisory_conflict_explanation": "AI explanation for display only."
}
```

Response shape:

```json
{
  "migration_id": "...",
  "version": "20260516...",
  "label": "AI reviewed add email column",
  "generated_by": "ai",
  "syntax_valid": true,
  "has_conflict": false,
  "conflict_report": null,
  "advisory_conflict_explanation": "AI explanation for display only.",
  "advisory_only": true,
  "parser_fallback_objects": [],
  "parent_id": null,
  "series_id": "..."
}
```

Frontend actions:

- Do not show generated SQL as applied or migration-backed until `/sql/migration` returns a migration identity.
- Render `advisory_conflict_explanation` as helper text only; never let it override `has_conflict` or backend conflict reports.
- Use `parser_fallback_objects` only as display/debug metadata when structured affected objects were inferred from SQL.
- Continue applying/reviewing the returned migration through the normal migration timeline and apply endpoints.

---

## Backups/Restore Domain

Backups and restore endpoints belong under the backups/restore domain. Most backup endpoints are backup lifecycle operations rather than visual schema changes, but restore and diff workflows can create migration records or migration-adjacent outputs.

### Backup/restore endpoints

| Endpoint                                            | Purpose                   | Frontend/API handshake                                                                                         |
| --------------------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `GET /backups/{connection_id}`                      | List backups.             | Read side for backup history.                                                                                  |
| `POST /backups/{connection_id}`                     | Start backup.             | Background backup workflow; not schema migration.                                                              |
| `POST /backups/{connection_id}/{backup_id}/restore` | Start restore.            | Restore workflow can produce migration/restore records; render job state and migration identity when returned. |
| `GET /backups/restore/{job_id}/status`              | Poll restore job.         | Refresh restore/migration state after completion.                                                              |
| `GET /backups/{connection_id}/{backup_id}/download` | Download backup.          | File download; no schema mutation.                                                                             |
| `POST /backups/{connection_id}/diff`                | Start backup/schema diff. | Diff workflow; accepted changes should flow through migration-backed paths.                                    |
| `DELETE /backups/{connection_id}/{backup_id}`       | Delete backup.            | Backup lifecycle operation.                                                                                    |
| `POST /backups/{connection_id}/schedule`            | Create/update schedule.   | Backup schedule operation.                                                                                     |
| `GET /backups/{connection_id}/schedule`             | Read schedule.            | Backup schedule read.                                                                                          |
| `DELETE /backups/{connection_id}/schedule`          | Delete schedule.          | Backup schedule operation.                                                                                     |

### Migration-producing backup/restore workflows

These workflows are migration-backed or migration-record-producing today:

- manual SQL migrations;
- schema diff migrations;
- auto-generated migrations;
- restore migrations.

Frontend actions:

- Treat migration identity and migration status as authoritative.
- Restore phase-2 and restore job status responses must include canonical `schema_change` state (`pending`, `queued`, `needs-review`, `blocked`, `applying`, `failed`, `applied`) before a restore is rendered as migration-auditable in timeline UI.
- Reuse the same timeline/list/detail rendering for risk, conflicts, epochs, parent/series, and apply status when those fields are present.
- For restore migrations, keep restore-only metadata (`restore_session_id`, `restore_backup_id`, `restored_tables`, row conflict summaries) separate from canonical `schema_change` state.
- Restore records use `generated_by=restore`, run through validation/conflict checks with a validated workspace DB URL, and are force-marked applied when the restore bookkeeping record is written.
- Restore informational records have no executable rollback SQL; render rollback as unavailable/manual rather than offering a normal rollback button.

---

## Route Inventory By Domain

### Inventory statuses

Backend route inventory uses:

```json
["migration-backed", "direct-mutation", "preview-only", "missing-route", "future-only"]
```

| Inventory status   | Meaning                                                                                                                                                                 |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migration-backed` | Route/workflow creates migration records before apply.                                                                                                                  |
| `direct-mutation`  | Route has a path that can execute SQL directly. Transitional status only; schema-changing routes in the visual-migration rollout scope should not remain in this state. |
| `preview-only`     | Route only previews or does not mutate schema.                                                                                                                          |
| `missing-route`    | Product action is planned but route is absent.                                                                                                                          |
| `future-only`      | Not part of current non-future implementation.                                                                                                                          |

### Domain coverage targets

Use this inventory as the target route/workflow coverage to compare against the implementation. If a product surface is absent or not wired to these routes, track it as an implementation gap even if this table lists the target behavior.

| Domain          | Registry-backed / migration-backed coverage                                                      | Preview-only / special handling                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schema editor   | Tables, columns, indexes, constraints, RLS/policies, enums, comments                             | Enum-value drop is preview-only/blocked.                                                                                                            |
| Tables          | Table-grid schema shortcuts and import schema suggestions                                        | Row data import/chunk routes are data workflows, not schema-change registration.                                                                    |
| Extensions      | Extension install/uninstall                                                                      | Extension-dependent schema changes block until install is explicit and applied.                                                                     |
| AI              | Structured schema changes for supported actions and accepted AI SQL migrations                   | AI SQL-only generation is preview-only until accepted through `/ai/{connection_id}/sql/migration`.                                                  |
| Migrations      | Manual SQL, HTTP diff/AI migrations, auto-generated migrations, apply/apply-all/resolve/rollback | Apply endpoints are not visual schema editors but must respect ordering/lease/validation rules; HTTP create cannot skip validation/conflict checks. |
| Backups/restore | Restore migrations / records                                                                     | Restore-specific semantics may differ from visual schema-change metadata.                                                                           |

---

## Frontend Client Rendering Contract

### Always render these if present

- `status`
- `code`
- `message`
- `migration_id`
- `migration_version`
- `migration_label`
- `parent_id`
- `series_id`
- `pending_predecessor_count`
- `sql`
- `affected_objects`
- `risk_level`
- `risk_reasons`
- `conflicts`
- `warnings`
- `next_actions`
- `apply_lease_state`
- `requires_confirmation`
- `extensions_required`
- `applied`
- `schema_epoch`
- `object_schema_epochs`
- `current_schema_epoch`
- `client_schema_epoch`
- `current_table_epoch`
- `client_table_epoch`
- `changed_columns`
- `changed_objects`
- `stale_scope`
- `required_schema_changes`
- `optional_schema_changes`
- `schema_epoch_metadata`
- `parser_fallback_objects`
- `advisory_conflict_explanation`
- `advisory_only`

### Do not infer state from only one field

Examples:

- `migration_id` exists but `applied=false`: migration registered, schema may not have changed.
- `status=queued`: migration exists, schema may not have changed yet.
- `status=blocked` with `migration_id`: migration may have been registered but apply was blocked.
- `status=blocked` without `migration_id`: request was blocked before registration.
- `schema_epoch` exists only after apply or epoch read: do not assume pending migrations changed the DB.

### Timeline behavior

When `migration_id` is returned:

- add or update timeline item by `migration_id`;
- do not create duplicate timeline entries on `IDEMPOTENT_REPLAY`;
- show parent/series context when available;
- show pending predecessor count when available;
- show warnings/conflicts inline;
- update epoch cache when an applied migration includes epoch values.

### Schema refresh behavior

Refresh schema/table state only when:

- `status=applied`;
- migration timeline/event later reports applied;
- backend explicitly sends `schema_changed` or `table_schema_epoch_changed` event/status.

Do not refresh as if schema changed for:

- `pending`;
- `queued`;
- `needs-review`;
- `blocked`;
- `dependency-missing`;
- `failed`;
- `applying`;
- `refresh-needed`;
- dry-run preview.

### Frontend API change checklist reference

When adding or changing frontend API endpoints in `src/lib/api/engine/schema.ts` or `src/lib/api/engine/migrations.ts`, use the in-file checklist comments as required review gates:

1. Decode response payloads first using shared schema-change/migration decoders.
2. Classify request failures through shared failure classifier helpers.
3. Add preflight validation when endpoint query/body contracts make validation possible.

Migration-plan invariants to verify on every schema-changing endpoint:

- Status consistency: only `status="applied"` is applied; pending/queued/blocked/needs-review/applying are non-applied states.
- Epoch handling: treat `schema_epoch` + `object_schema_epochs` as durable apply outputs and `current_schema_epoch` + `client_schema_epoch` as stale diagnostics.
- Confirmation token handling: pass `confirm_token` opaquely; do not parse/rewrite tokens client-side.
- Apply ordering signals: preserve backend ordering/lease signals (`parent_id`, `series_id`, `pending_predecessor_count`, `apply_lease_state`) without client reinterpretation.

### Minimal frontend implementation checklist

Frontend can safely do the following now:

- Prefer `apply_mode` on converted routes.
- Use `dry_run=true` for preview.
- Display `migration_id`, `migration_version`, and `migration_label` when returned.
- Treat `IDEMPOTENT_REPLAY` as success.
- Treat `queued` as not-yet-applied.
- Treat `pending` as registered but not applied.
- Treat `applying` as in-progress and disable duplicate apply controls.
- Poll `GET /migrations/{connection_id}/apply-status` or consume lifecycle events while apply is in progress.
- Use `POST /migrations/{connection_id}/validate` for manual SQL preflight, while still relying on apply-time validation.
- Show confirmation UI when `requires_confirmation=true` or `code=CONFIRMATION_REQUIRED`.
- Read `CONFIRMATION_CHALLENGE` warning payload for server-issued confirmation tokens.
- Show extension prerequisites from `extensions_required` and warning codes.
- Render conflict severity/options from backend warnings/pending-change summaries.
- Prompt refresh on `STALE_SCHEMA` / `refresh-needed`.
- Fetch current durable epochs on table editor load/reload/reconnect.
- Send `base_schema_epoch`, `base_table_epoch`, and optionally `base_object_epochs` on row writes.
- Pause imports when `required_schema_changes` are present; never send chunks until init returns `ready_for_chunks`.
- Use `/ai/{connection_id}/sql/migration` for accepted AI SQL and `/schema/{connection_id}/diff-migration` for reviewed schema-diff SQL.
- Never send or expose validation/conflict-check skip controls for HTTP-created migrations.
- Treat route inventory as the backend source of truth for route/workflow coverage.

---

## Implementation Review Notes

Use this section to verify every Step 1 through Step 10 route and product surface against the implementation. In-scope coverage to check includes:

- migration-backed schema editor, table-grid, import schema, extension, policy/RLS, AI structured, AI accepted SQL, schema-diff SQL, manual SQL, auto-generated, and restore workflows;
- absence of supported direct-mutation paths for non-dry-run schema-changing routes in the visual-migration rollout scope;
- validation/conflict checks for HTTP-created manual/diff/AI migrations;
- import-required schema-change blocking before chunk ingestion;
- manual QA execution evidence and full/targeted test evidence.

Known product/API hardening items that remain useful while reviewing implementation maturity:

1. Make idempotency race-proof with a DB-level idempotency key or advisory lock around lookup/create.
2. Continue expanding classifier coverage as new schema operations are added.
3. Productize review/approval UX beyond the current `review_required` status contract.
4. Converge remaining `SqlPreviewResponse` compatibility wrappers toward canonical `SchemaChangeResult` where product/API compatibility allows.
5. Decide whether lifecycle events should be persisted externally or remain in-process plus WebSocket refresh broadcasts.
6. Add first-class request metadata fields such as `client_request_id` only after every strict Pydantic route model intentionally supports them.

---

## Contract Stability Notes

This document reflects the intended Step 1 through Step 10 visual-migration contract areas to verify, including route coverage, apply leases, read contracts, row-write stale protection, import schema readiness, risk/confirmation/review, row presence, policy metadata, extension dependency behavior, lifecycle events, post-apply refresh, manual validation, AI/diff SQL migration registration, restore migration registration, manual QA evidence, and apply-status follow-ups.

Contract vocabulary intended to remain stable:

- enum names;
- schema-change result field vocabulary;
- compatibility field vocabulary;
- route inventory statuses;
- metadata envelope shape;
- registry warning/blocked code vocabulary;
- conflict severity report vocabulary;
- confirmation challenge warning format;
- dry-run preview guarantee for converted routes;
- migration-backed table-grid/import/AI structured route coverage;
- accepted AI SQL migration registration through `/ai/{connection_id}/sql/migration`;
- reviewed schema-diff SQL migration registration through `/schema/{connection_id}/diff-migration`;
- HTTP-created migration safety enforcement for `manual`, `diff`, and `ai` sources;
- import init required/optional schema-change plan offers and chunk blocking;
- guarded registry apply path for immediate and background visual schema-change applies;
- Redis apply lease semantics for single, batch, and background apply flows;
- durable connection/table/object epoch storage and successful-apply metadata;
- read-side current epoch endpoint and table detail epoch fields;
- pending-change banner endpoint and summary fields;
- row-write stale-schema diagnostics and narrowing behavior;
- Step 5/6 risk classification, confirmation/review gates, row-presence policy, policy/RLS metadata capture, policy AST fallback, extension dependency chaining, and extension capability-refresh metadata;
- dedicated migration SQL validation and apply-status endpoints;
- migration lifecycle events, frontend refresh bridge, and post-apply cache/policy/capability hooks.

Still evolving:

- final response shape convergence for routes that still return `SqlPreviewResponse` compatibility wrappers;
- richer conflict classification as new schema operations appear;
- whether lifecycle events should be persisted externally beyond the current in-process dispatcher/WebSocket bridge;
- full review/approval product workflow.
