# Migrations Capabilities Route Plan

Source of truth: `src/docs/api/migrations.md`; frontend API surface audited at `src/lib/api/engine/migrations.ts` and migration types in `src/lib/api/types.ts`.

## API layer gap report

### Implemented browser-facing routes

All user-facing migration capability groups documented in the API docs have frontend API methods: timeline, status polling, validation, conflicts, CRUD, apply/rollback/apply-all/export, approvals, apply windows, force audits/events, governance policy, notification admin operations, environments, promotion runs, series operations, diagnostics, conflict-diff, AI explanation, split, and rename suggestions.

### Intentionally not implemented in browser API layer

The docs include notification worker transition routes that are not end-user browser use cases and should not be exposed through the browser client:

- `POST /{connection_id}/notifications/claim`
- `POST /{connection_id}/notifications/{notification_id}/sent`
- `POST /{connection_id}/notifications/{notification_id}/failed`

The API layer documents this as worker-internal and keeps only admin-plane notification operations in the browser client.

### Contract caution items to check before UI expansion

- `Idempotency-Key` is documented as being sent inside mutation bodies for apply, approval, and series operation routes, so UI callers must generate stable body `idempotency_key` values and not depend on an HTTP header.
- Most list methods use the shared `MigrationPaginatedList<T>` response shape: `items`, `total`, `limit`, `offset`.
- Route methods return `ApiResult<T>`, so UI use cases must branch on `ok` and classify migration-specific failures with `MigrationsApi.classifyFailure` when a migration capability has backend-declared blockers.

## Route groups and use cases

### Timeline, discovery, and status

#### `GET /{connection_id}` — `api.engine.migrations.list(connectionId, params, token)`

Use cases:

- Populate the migration timeline for a connection.
- Filter by applied state with `applied`.
- Page large timelines with `limit` and `offset`.
- Scope to a table with `table_name` when a table-detail route needs migration history.

Available options:

- `applied?: boolean`
- `limit?: number` — 1 to 500, default 100.
- `offset?: number` — zero-based offset.
- `table_name?: string` — backend JSONB affected-object match, case-insensitive.

Constraints:

- Minimum role: viewer.
- Share links blocked.
- Use response `status` for display, not `derived_status`.
- Use `is_active_series`, `is_archived_series`, `actor_kind`, `is_external_capture`, and `provenance` as local timeline facets when present.
- Do not scan `up_sql` client-side for table matching.

Best application:

- Route pages should call this on initial load and after apply, rollback, resolve, or delete.
- Timeline UI should locally group/filter by series and status from returned facets.

#### `GET /{connection_id}/apply-status` — `applyStatus(connectionId, token)`

Use cases:

- Show “apply in progress”.
- Disable apply and rollback during active operations.
- Coordinate optimistic UI refresh after apply locks clear.

Available options:

- No body or query options.

Constraints:

- Minimum role: viewer.
- Poll only during active operations or on migration pages.

Best application:

- Poll every 2–5 seconds while `applying` is true or while a mutation is pending.
- Stop polling on route destroy or connection change.

#### `POST /{connection_id}/validate` — `validate(connectionId, body, token)`

Use cases:

- Validate SQL before create/apply flows.
- Show syntax errors inline in migration authoring UI.

Available options:

- `up_sql: string`.

Constraints:

- Minimum role: viewer.
- Validation is advisory; apply still performs backend validation.

Best application:

- Debounce editor validation and cancel stale validations on SQL changes.
- Block create only on latest failed validation, not on stale responses.

#### `GET /{connection_id}/conflicts` — `conflicts(connectionId, token)`

Use cases:

- Render conflict summary badges.
- Enable conflict resolution entry points.
- Show divergent heads and supported resolution options.

Available options:

- No body or query options.

Constraints:

- Minimum role: viewer.
- Resolution options must come from `resolution_options`; do not invent strategies.

Best application:

- Fetch after timeline load and after any series/apply/resolve mutation.

### Migration record lifecycle

#### `POST /{connection_id}` — `create(connectionId, body, token)`

Use cases:

- Create manual, diff, or AI-authored migration records.
- Register migration SQL into the active series.

Available options:

- `label: string`.
- `up_sql: string`.
- `down_sql?: string | null`.
- `generated_by?: "manual" | "diff" | "ai"`.

Constraints:

- Minimum role: editor.
- Active series/archive restrictions apply.
- Backend owns version, checksum, parent, series, order, risk, conflict, and confirmation state.

Best application:

- Validate first, then create.
- On success, refetch timeline and conflict state rather than deriving order locally.

#### `GET /{connection_id}/{migration_id}` — `get(connectionId, migrationId, token)`

Use cases:

- Populate migration details pages or modals.
- Refresh one migration after a targeted mutation.

Available options:

- Path IDs only.

Constraints:

- Minimum role: viewer.
- Handle migration-not-found and connection-not-found distinctly.

Best application:

- Prefer single-record refresh for details; timeline views should refetch list.

#### `DELETE /{connection_id}/{migration_id}` — `delete(connectionId, migrationId, token)`

Use cases:

- Delete pending, removable migrations.

Available options:

- Path IDs only.

Constraints:

- Minimum role: editor.
- Applied, superseded, archived/merged/abandoned series, or locked records can be blocked.
- Expected success is `204` with no body.

Best application:

- Disable duplicate submits and refetch timeline after success.

#### `POST /{connection_id}/{migration_id}/apply` — `apply(connectionId, migrationId, body, token)`

Use cases:

- Apply one migration.
- Force-apply when governance allows it.
- Confirm destructive/high-risk operations.
- Attach a backup to satisfy governance.

Available options:

- `force_apply?: boolean`.
- `force_reason?: string | null`.
- `confirmed?: boolean`.
- `confirm_token?: string | null`.
- `backup_id?: string | null`.
- `idempotency_key?: string | null`.

Constraints:

- Minimum role: admin.
- Blocked by unresolved conflicts, pending predecessors, parent not applied, syntax failure, apply window, confirmation, backup, approval, lock contention, stale idempotency, insufficient database privileges, and concurrent state transitions.
- The idempotency key belongs in the body.

Best application:

- Generate one idempotency key per user apply attempt and reuse it on retry of the same attempt.
- If response indicates confirmation/backup/approval/window blocker, drive the specific remediation flow rather than generic retry.

#### `POST /{connection_id}/{migration_id}/rollback` — `rollback(connectionId, migrationId, token)`

Use cases:

- Roll back an applied migration with available rollback SQL.

Available options:

- Path IDs only in the current API layer.

Constraints:

- Minimum role: admin.
- Baselines or migrations without rollback SQL can be blocked.
- Apply lock and privilege constraints apply.

Best application:

- Confirm user intent in UI; refetch timeline and status after success.

#### `POST /{connection_id}/apply-all` — `applyAll(connectionId, body, token)`

Use cases:

- Apply all eligible pending migrations in order.
- Batch-confirm or batch-force only when backend permits.

Available options:

- Same body as single apply: force, reason, confirmation, backup, idempotency.

Constraints:

- Minimum role: admin.
- Backend order is authoritative.
- Batch governance input may be required.

Best application:

- Use only from connection-level timeline actions, not per-row controls.
- Show partial/blocker results from returned migration statuses and then refetch.

#### `GET /{connection_id}/{migration_id}/export` — `export(connectionId, migrationId, token)`

Use cases:

- Download migration SQL as a file.
- Copy reviewed SQL bundle content.

Available options:

- Path IDs only.

Constraints:

- Minimum role: viewer.

Best application:

- Use returned `filename`, `content`, and `content_type` to create a browser download.

### Conflict resolution and advanced analysis

#### `POST /{connection_id}/{migration_id}/resolve` — `resolve(connectionId, migrationId, body, token)`

Use cases:

- Accept reviewed conflict.
- Rebase after another migration.
- Skip execution while marking as applied.
- Squash into a target migration.
- Split into multiple migrations.
- Convert to a rename migration from a backend suggestion.

Available options:

- `strategy: "accept" | "rebase" | "skip" | "squash" | "split" | "convert_to_rename"`.
- `target_migration_id?: string | null`.
- `comment?: string | null`.
- `split_groups?: number[][] | null`.
- `rename_suggestion_index?: number`.

Constraints:

- Minimum role: editor.
- Strategy-specific fields are backend validated.
- Only use strategies from `GET /conflicts` response options.

Best application:

- Pair each strategy with tailored UI inputs; refetch timeline and conflicts after success.

#### `GET /{connection_id}/{migration_id}/conflict-diff` — `conflictDiff(connectionId, migrationId, params, token)`

Use cases:

- Show object-level before/incoming/pending/final conflict projections.
- Explain why a migration cannot apply in current order.

Available options:

- `schema_name?: string`.

Constraints:

- Minimum role: viewer.
- Projection can be partial; UI must display unsupported SQL and confidence warnings.

Best application:

- Open from conflict details; do not use as a continuous poll.

#### `POST /{connection_id}/{migration_id}/explain-conflicts` — `explainConflicts(connectionId, migrationId, body, token)`

Use cases:

- AI-generated conflict explanation and recommended resolution.

Available options:

- `use_thinking_model?: boolean`.

Constraints:

- Minimum role: editor.
- AI output is advisory, not backend authorization.

Best application:

- Present as assistance beside deterministic conflict diff; keep actual resolution driven by documented strategies.

#### `POST /{connection_id}/{migration_id}/split` — `split(connectionId, migrationId, body, token)`

Use cases:

- Split a large migration into backend-created smaller migrations.

Available options:

- `groups: Array<{ label: string; statement_indexes: number[] }>`.
- `idempotency_key?: string`.
- `comment?: string`.

Constraints:

- Minimum role: editor.
- Original migration becomes superseded when split succeeds.

Best application:

- Build groups from parsed statement indexes shown to the user; never hand-edit resulting order client-side.

#### `POST /{connection_id}/{migration_id}/suggest-rename-resolution` — `suggestRenameResolution(connectionId, migrationId, body, token)`

Use cases:

- Ask backend for deterministic rename-resolution suggestions.

Available options:

- Empty body.

Constraints:

- Minimum role: viewer.
- Suggestions can require approval and confirmation.

Best application:

- Use before `resolve(... strategy: "convert_to_rename")`; pass selected suggestion index to resolve.

### Approval workflow

#### `POST /{connection_id}/{migration_id}/approval-requests` — `createApprovalRequest(...)`

Use cases:

- Request governance approval for a migration.

Options:

- `idempotency_key`, `reason`, optional `expires_at`, `backup_id`, `requested_reviewer_ids`.

Constraints:

- Minimum role: editor.
- Blocked when approval is not required or an active request already exists.

Best application:

- Open from apply blocker; reuse idempotency on retry.

#### `GET /{connection_id}/{migration_id}/approval-status` — `approvalStatus(...)`

Use cases:

- Show approval progress before apply.

Options:

- Path IDs only.

Constraints:

- Minimum role: viewer.

Best application:

- Poll lightly while request is pending; stop on final status.

#### `POST /{connection_id}/{migration_id}/approval-reviews` — `reviewApproval(...)`

Use cases:

- Reviewer approves or rejects.

Options:

- `idempotency_key`, `decision`, optional `comment`.

Constraints:

- Minimum role: editor.
- Self-approval, duplicate review, missing reviewer, and rejection-comment rules may block.

Best application:

- Disable review controls after submission and refetch approval status.

#### `POST /{connection_id}/{migration_id}/approval-cancel` — `cancelApproval(...)`

Use cases:

- Requester/admin cancels an approval request.

Options:

- `idempotency_key`, `reason`.

Constraints:

- Minimum role: editor.

Best application:

- Require a visible reason and refetch status/comments.

#### `POST /{connection_id}/{migration_id}/approval-comments` — `addApprovalComment(...)`

Use cases:

- Add review discussion comments.

Options:

- `idempotency_key`, `comment`.

Constraints:

- Minimum role: editor.

Best application:

- Clear composer only after `201` success.

#### `GET /{connection_id}/{migration_id}/approval-comments` — `listApprovalComments(...)`

Use cases:

- Render approval discussion thread.

Options:

- Pagination/filter params accepted by docs/API layer.

Constraints:

- Minimum role: viewer.

Best application:

- Load with approval status and refresh after comment add.

#### `GET /{connection_id}/approval-requests` — `listConnectionApprovalRequests(...)`

Use cases:

- Connection-level approval queue.

Options:

- Pagination/filter params accepted by docs/API layer.

Constraints:

- Minimum role: viewer.

Best application:

- Use for governance dashboard routes grouped by connection.

### Apply windows and governance controls

#### `GET /{connection_id}/apply-windows` — `listApplyWindows(...)`

Use cases:

- Show windows that govern risky/destructive migration applies.

Options:

- Pagination/filter params accepted by docs/API layer.

Constraints:

- Minimum role: admin.

Best application:

- Fetch before rendering apply-window editor and when apply blocker says outside window.

#### `POST /{connection_id}/apply-windows` — `createApplyWindow(...)`

Use cases:

- Create a connection/workspace-scoped apply window.

Options:

- `idempotency_key`, `connection_scope`, `name`, `timezone`, `days_of_week`, `start_time`, `end_time`, `applies_to_risk_levels`, `is_active`.

Constraints:

- Minimum role: admin.
- Validate day and time ranges client-side, but backend remains authoritative.

Best application:

- Preview local timezone effect; refetch list after `201`.

#### `PATCH /{connection_id}/apply-windows/{window_id}` — `updateApplyWindow(...)`

Use cases:

- Edit an existing apply window.

Options:

- `idempotency_key` plus any mutable window fields.

Constraints:

- Minimum role: admin.
- Window must exist.

Best application:

- Use optimistic form state only; refetch saved object after success.

#### `DELETE /{connection_id}/apply-windows/{window_id}` — `deleteApplyWindow(...)`

Use cases:

- Delete an apply window.

Options:

- `idempotency_key`, `confirm_delete: true`.

Constraints:

- Minimum role: admin.

Best application:

- Require explicit confirmation and refetch list.

#### `GET /{connection_id}/governance-policy` — `getGovernancePolicy(...)`

Use cases:

- Inspect effective migration governance policy.
- Resolve why approvals/backups/windows/force apply are required.

Options:

- `environment_id?: string`.
- `include_effective?: boolean`.

Constraints:

- Minimum role: viewer.

Best application:

- Fetch effective policy before rendering advanced apply controls.

#### `PUT /{connection_id}/governance-policy` — `updateGovernancePolicy(...)`

Use cases:

- Update governance requirements.

Options:

- Query `environment_id?: string`.
- Body `idempotency_key`, `expected_version`, and policy fields for approvals, backups, apply windows, force roles, retention, AI advisory retention, and SQL redaction.

Constraints:

- Minimum role: owner.
- Optimistic concurrency via `expected_version`.

Best application:

- Always load current policy first and send its version; handle version mismatch with reload prompt.

### Audit, events, and notifications

#### `GET /{connection_id}/force-audits` — `listForceAudits(...)`

Use cases:

- Audit force-apply events.

Options:

- Pagination/filter params accepted by docs/API layer.

Constraints:

- Minimum role: admin.

Best application:

- Use in admin governance/audit route; not in normal timeline.

#### `PATCH /{connection_id}/force-audits/{audit_id}/retention` — `updateForceAuditRetention(...)`

Use cases:

- Apply retention hold or retained-until date to force-apply audit records.

Options:

- `idempotency_key`, `retention_hold`, `retained_until`, `reason`.

Constraints:

- Minimum role: admin.

Best application:

- Require reason and refetch audit row/list.

#### `GET /{connection_id}/events` — `listEvents(...)`

Use cases:

- Show immutable governance event trail.

Options:

- Pagination/filter params accepted by docs/API layer.

Constraints:

- Minimum role: admin.

Best application:

- Use in audit route with redacted payload display.

#### `PATCH /{connection_id}/events/{event_id}/retention` — `updateEventRetention(...)`

Use cases:

- Change retention on governance events.

Options:

- `idempotency_key`, `retention_hold`, `retained_until`, `reason`.

Constraints:

- Minimum role: admin.

Best application:

- Same UX as force-audit retention.

#### `GET /{connection_id}/notifications` — `listNotifications(...)`

Use cases:

- Admin outbox inspection.

Options:

- Pagination/filter params accepted by docs/API layer.

Constraints:

- Minimum role: admin.
- End-user notifications should use platform notifications, not this outbox.

Best application:

- Use only in a delivery/admin dashboard.

#### `POST /{connection_id}/notifications/dispatch` — `dispatchNotifications(...)`

Use cases:

- Admin-trigger outbox dispatch.

Options:

- `channel`, `limit`, `lock_seconds`, `max_attempts`.

Constraints:

- Minimum role: admin.

Best application:

- Make action explicit and show dispatch counts.

#### Notification item operations — `retryNotification`, `deadLetterNotification`, `cancelNotification`

Routes:

- `POST /{connection_id}/notifications/{notification_id}/retry`
- `POST /{connection_id}/notifications/{notification_id}/dead-letter`
- `POST /{connection_id}/notifications/{notification_id}/cancel`

Use cases:

- Retry failed item.
- Permanently dead-letter item.
- Cancel pending item.

Options:

- Retry: `idempotency_key`, `next_attempt_at`.
- Dead-letter/cancel: `idempotency_key`, `reason`.

Constraints:

- Minimum role: admin.

Best application:

- Require reason for destructive state changes; refetch outbox list.

### Promotion environments and promotion runs

#### Environment routes — `listEnvironments`, `createEnvironment`, `updateEnvironment`

Routes:

- `GET /environments`
- `POST /environments`
- `PATCH /environments/{environment_id}`

Use cases:

- Manage deployment/promotion environments.
- Order environments for promotion.

Options:

- Create: `connection_id`, `name`, `kind`, `promotion_order`, `requires_approval`, `requires_backup`.
- Patch: mutable create fields except `connection_id`.

Constraints:

- List minimum role: admin per route group.
- Environment conflicts and not-found errors must be handled.

Best application:

- Use before creating promotion runs; sort by `promotion_order`.

#### Promotion run routes

Routes and API methods:

- `POST /{source_connection_id}/series/{series_id}/promotion-runs` — `createPromotionRun(...)`.
- `POST /promotion-runs/{promotion_run_id}/drift-check` — `runDriftCheck(...)`.
- `GET /promotion-runs/{promotion_run_id}` — `getPromotionRun(...)`.
- `POST /promotion-runs/{promotion_run_id}/import` — `importPromotionRun(...)`.
- `POST /promotion-runs/{promotion_run_id}/apply` — `applyPromotionRun(...)`.
- `POST /promotion-runs/{promotion_run_id}/cancel` — `cancelPromotionRun(...)`.
- `GET /promotion-runs/{promotion_run_id}/bundle` — `getPromotionBundle(...)`.

Use cases:

- Create a promotion bundle from source series/migrations.
- Check target drift.
- Import bundled migrations into target environment.
- Apply imported promotion.
- Cancel stale run.
- Inspect/download bundle.

Available options:

- Run creation: `target_connection_id`, `migration_ids`, `base_migration_id`, `retention_days`, `source_schema`.
- Drift check: expected and live target schema inputs, `target_schema`.
- Import: `target_environment_id`, `target_schema`.
- Apply: target epoch/checksum, force/confirmation/backup/idempotency fields.

Constraints:

- Minimum role: admin.
- Drift must be fresh before import/apply.
- Target schema epoch/checksum are backend-authoritative blockers.

Best application:

- Route flow should be create → drift-check → import → apply, with `getPromotionRun` after each step.
- Do not let users apply if backend marks drift stale or bundle invalid.

### Series and branch management

#### Series list/tree/create/read/update

Routes and API methods:

- `GET /{connection_id}/series` — `listSeries(...)`.
- `GET /{connection_id}/series/tree` — `getSeriesTree(...)`.
- `POST /{connection_id}/series` — `createSeries(...)`.
- `GET /{connection_id}/series/{series_id}` — `getSeries(...)`.
- `PATCH /{connection_id}/series/{series_id}` — `updateSeries(...)`.

Use cases:

- Render branch list/tree.
- Create feature branch series.
- Rename/describe/hold retention on series.
- Inspect series head/tail, conflicts, approvals, and counts.

Available options:

- List: `status`, `is_active`, `sort_by`, `sort_direction`, `limit`, `offset`.
- Create: `name`, `description`, `base_migration_id`, `copy_pending_changes`, `activate`, `idempotency_key`.
- Patch: `name`, `description`, `retention_hold`, `idempotency_key`.

Constraints:

- List/get minimum role: viewer; create/update minimum role: editor/admin per specific route docs.
- Max series per connection can block create.
- Archived/merged/abandoned series are read-only for migrations.

Best application:

- Use `tree` for branch visualization and `list` for tables.
- Do not infer active series from sorting; use `is_active`/`active_series_id`.

#### Series state and integration operations

Routes and API methods:

- `POST /{connection_id}/series/{series_id}/activate` — `activateSeries(...)`.
- `POST /{connection_id}/series/{series_id}/archive` — `archiveSeries(...)`.
- `POST /{connection_id}/series/{series_id}/restore` — `restoreSeries(...)`.
- `GET /{connection_id}/series/{source_series_id}/compare/{target_series_id}` — `compareSeries(...)`.
- `POST /{connection_id}/series/{source_series_id}/rebase` — `rebaseSeries(...)`.
- `POST /{connection_id}/series/{source_series_id}/merge` — `mergeSeries(...)`.
- `POST /{connection_id}/series/{series_id}/simulate` — `simulateSeries(...)`.

Use cases:

- Switch active branch.
- Archive or restore a branch.
- Compare branches before integration.
- Rebase source onto target migration/series.
- Merge source into target by moving or squashing.
- Simulate pending series projection against schema objects.

Available options:

- Activate/archive/restore: idempotency key.
- Compare: source and target series IDs.
- Rebase: `target_series_id`, optional `target_migration_id`, `idempotency_key`.
- Merge: `target_series_id`, `mode`, `squash_label`, `idempotency_key`.
- Simulate: `schema_name`, `target_kind`, `table_name`, `object_name`.

Constraints:

- Mutating operations require admin.
- Series operation lock contention can block rebase/merge.
- Compare/simulate may report conflicts, uncertainty, and unsupported SQL.

Best application:

- Always run compare before rebase/merge and show warnings/conflict status.
- Use simulate for impact preview, not as final authorization.

### Diagnostics

#### `GET /{connection_id}/admin/diagnostics` — `diagnostics(connectionId, token)`

Use cases:

- Admin rollout and health diagnostics.
- Verify migration backfill/governance readiness.

Available options:

- Path connection ID only.

Constraints:

- Minimum role: admin.
- Response status can be `pass` or `warning`.

Best application:

- Use in an admin-only diagnostics route and expose check details with warning state.

## Route-to-feature implementation matrix

| Feature route/UI area         | Primary API methods                                                                     | Required states                                                                         | Best route grouping                                          |
| ----------------------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Connection migration timeline | `list`, `applyStatus`, `conflicts`                                                      | loading, empty, filtered empty, apply-lock, conflict, error                             | `/connections/[id]/migrations`                               |
| Migration detail              | `get`, `export`, `validate`, `conflictDiff`, `explainConflicts`                         | loading, missing, conflict projection partial, export error                             | `/connections/[id]/migrations/[migrationId]`                 |
| Migration authoring           | `validate`, `create`                                                                    | dirty, validating, stale validation, create pending, validation error                   | modal or `/connections/[id]/migrations/new`                  |
| Apply/rollback controls       | `apply`, `rollback`, `applyAll`, `applyStatus`, `approvalStatus`, `getGovernancePolicy` | lock, blockers, confirmation, backup required, approval required, outside window        | timeline and detail action panels                            |
| Conflict resolution           | `conflicts`, `conflictDiff`, `suggestRenameResolution`, `resolve`, `split`              | no conflicts, selected strategy, partial projection, mutation pending, resolution error | detail conflict panel                                        |
| Approval queue                | `listConnectionApprovalRequests`, `approvalStatus`, approval review/comment methods     | pending, approved, rejected, expired, comments loading                                  | `/connections/[id]/migrations/approvals`                     |
| Apply windows/policy          | apply-window methods, governance policy methods                                         | list empty, edit dirty, version mismatch, delete confirm                                | `/connections/[id]/migrations/governance`                    |
| Audit trail                   | `listForceAudits`, `listEvents`, retention methods                                      | audit empty, redacted payload, retention update pending                                 | `/connections/[id]/migrations/audit`                         |
| Notification outbox admin     | notification admin methods                                                              | pending/sent/failed/dead-lettered/cancelled, dispatch pending                           | `/connections/[id]/migrations/notifications`                 |
| Promotion                     | environment methods, promotion run methods                                              | no environments, drift stale, bundle invalid, import pending, apply blockers            | `/migrations/promotion` or connection-scoped promotion route |
| Series/branches               | series list/tree/create/update/state/compare/rebase/merge/simulate                      | active, archived, merged, abandoned, compare conflicts, operation lock                  | `/connections/[id]/migrations/series`                        |
| Diagnostics                   | `diagnostics`                                                                           | pass, warning, error                                                                    | `/connections/[id]/migrations/diagnostics`                   |

## Implementation order for full UI coverage

1. Timeline foundation: list/status/conflicts plus route-level loading/empty/error states.
2. Authoring and validation: validate/create with stale-validation cancellation.
3. Apply flow: single apply, apply-all, rollback, apply-status polling, blocker-specific UI.
4. Conflict workflow: diff, explain, suggest rename, resolve, split.
5. Approval workflow: request/status/review/cancel/comments/queue.
6. Governance: policy and apply windows.
7. Series branches: list/tree/create/update/activate/archive/restore/compare/rebase/merge/simulate.
8. Promotion: environments and promotion run lifecycle.
9. Audit/admin: force audits, events, notifications, diagnostics.

## Non-negotiable frontend rules for migrations

- Backend assigns migration order, branch identity, conflicts, risk, confirmation, approval, epoch, drift, and lock state.
- Every mutation must disable duplicate submit and surface backend blocker codes.
- Every route that starts polling must tear down polling on destroy and connection/ID change.
- Every route with idempotent mutation must generate and persist an idempotency key for that user attempt.
- Every schema-changing action must refetch authoritative migration/series state after success.
