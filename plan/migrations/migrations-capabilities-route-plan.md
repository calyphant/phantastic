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

## Feature belonging and surface map

This section separates migration capabilities by where they should live in the product, which parts they need, and whether they are shared across domains, dependent on other migration capabilities, or independently buildable.

### Surface taxonomy

| Surface kind                  | Purpose                                                                                            | Ownership rule                                                                                     | Examples                                                                                           |
| ----------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Page                          | Owns route-level data loading, URL state, permissions, empty/loading/error states, and deep links. | Use for durable workflows users return to, bookmark, or administer.                                | Timeline, approvals queue, series, governance, promotion, audit, diagnostics.                      |
| Right slide-in panel          | Owns contextual inspection or guided work without leaving the current page.                        | Use for selected migration/series details, conflict analysis, apply blockers, and previews.        | Migration detail, conflict diff, approval status, promotion run status.                            |
| Modal                         | Owns bounded transactional decisions that block background interaction.                            | Use for confirmations, creation forms, destructive changes, and short forms with one submit path.  | Create migration, apply confirmation, rollback confirmation, delete window, cancel approval.       |
| Shared cross-domain component | Owns behavior reused by schema editor, tables, AI, backups, and migrations.                        | Keep domain-specific API calls outside; pass typed callbacks and backend-derived blocker state in. | Save schema change as migration, SQL validation summary, idempotent submit guard, blocker callout. |
| Inline component              | Owns row/card-local status and actions.                                                            | Use for low-risk display and action entry points; delegate complex flows to panels/modals.         | Timeline row actions, conflict badges, approval badges, apply lock indicator.                      |
| State/API module              | Owns typed API calls, request lifecycle, polling, cancellation, and shared state transitions.      | Every surface above depends on this; UI must not call `fetch` directly.                            | Migrations API, migration flow state, shared idempotency helper.                                   |

### Real product route map

| Product route or host                                                     | Belongs here                                   | Surface type                                                          | Primary parts                                                                                                                | Migration API dependencies                                                                                                                                           | Cross-domain dependencies                                                                 | Build independence                                                                      |
| ------------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `/connections/[connId]/migrations`                                        | Connection migration timeline and row actions. | Page with inline components and right panel host.                     | Timeline list, status filters, branch filters, apply lock banner, conflict summary, row action menu.                         | `list`, `applyStatus`, `conflicts`, `get`, `export`.                                                                                                                 | Connection identity and role, table/schema links.                                         | Foundation; many other migration surfaces depend on it.                                 |
| `/connections/[connId]/migrations/[migrationId]` or timeline side panel   | Migration inspection.                          | Right slide-in panel, optionally deep-linkable page.                  | SQL preview, metadata, status, risk, approvals, conflict tabs, export action.                                                | `get`, `export`, `approvalStatus`, `conflictDiff`, `explainConflicts`, `suggestRenameResolution`.                                                                    | SQL viewer, AI explanation renderer.                                                      | Depends on timeline/detail API only; can be built after foundation.                     |
| Timeline action menu                                                      | Apply, rollback, export, delete entry points.  | Inline action component opening modals/panels.                        | Permission-gated buttons, disabled lock state, duplicate-submit guard.                                                       | `applyStatus`, `apply`, `rollback`, `delete`, `export`.                                                                                                              | Backup picker, governance policy, shared confirm modal.                                   | Depends on apply flow and role state.                                                   |
| Global schema editor save flow                                            | Save schema/table/column change as migration.  | Shared cross-domain modal.                                            | Change summary, generated SQL, validation result, active series selector/readout, create/replace decision if backend allows. | `validate`, `create`, `listSeries`, `getSeriesTree`, optional `simulateSeries`.                                                                                      | Schema editor diff/apply_mode, tables domain, AI SQL generation, connection schema epoch. | Shared dependency; should be built as reusable component before schema-specific wiring. |
| Table detail route                                                        | Table-scoped migration history.                | Embedded tab or right panel.                                          | Table migration list, status badges, open migration detail.                                                                  | `list` with `table_name`, `get`.                                                                                                                                     | Tables/schema route and selected table identity.                                          | Independent after timeline list contract exists.                                        |
| `/connections/[connId]/migrations/new` or create modal                    | Manual migration authoring.                    | Modal for quick create; page for long-form authoring.                 | SQL editor, label/down SQL fields, validation, generated_by source, submit guard.                                            | `validate`, `create`, `listSeries`.                                                                                                                                  | AI SQL generation, schema diff import.                                                    | Independent, but uses shared validation and idempotent submit patterns.                 |
| Migration detail conflict tab                                             | Conflict resolution.                           | Right slide-in panel section with nested modals for mutation choices. | Conflict diff, AI explanation, strategy selector, split grouping, rename suggestions.                                        | `conflicts`, `conflictDiff`, `explainConflicts`, `suggestRenameResolution`, `resolve`, `split`.                                                                      | AI availability/credits for explanation.                                                  | Depends on detail panel and conflict summary.                                           |
| Apply blocker flow                                                        | Apply remediation.                             | Right slide-in panel plus modals for confirmation/backup/approval.    | Blocker callout, confirmation token form, backup selector, approval request launcher, apply-window hint.                     | `apply`, `applyAll`, `applyStatus`, `approvalStatus`, `createApprovalRequest`, `getGovernancePolicy`, `listApplyWindows`.                                            | Backups domain, governance settings, notifications.                                       | Depends on apply mutation and governance policy.                                        |
| `/connections/[connId]/migrations/approvals`                              | Approval queue.                                | Page with right detail panel.                                         | Queue list, filters, reviewer actions, comments, status timeline.                                                            | `listConnectionApprovalRequests`, `approvalStatus`, `reviewApproval`, `cancelApproval`, `addApprovalComment`, `listApprovalComments`.                                | Team member identity, notification preferences.                                           | Independent after approval API state module exists.                                     |
| Migration detail approval widget                                          | Single migration approval status.              | Inline card or right-panel tab.                                       | Required/received approvals, reviewer decisions, request/cancel/review buttons, comments.                                    | Approval status/request/review/cancel/comment routes.                                                                                                                | Teams/members for reviewers.                                                              | Depends on approval queue primitives; reusable in detail and apply blocker.             |
| `/connections/[connId]/settings/migrations`                               | Migration governance settings.                 | Settings page.                                                        | Governance policy form, effective policy preview, version mismatch recovery.                                                 | `getGovernancePolicy`, `updateGovernancePolicy`.                                                                                                                     | Workspace roles, environment selector.                                                    | Independent admin/settings workstream.                                                  |
| `/connections/[connId]/settings/migrations/apply-windows` or settings tab | Apply windows management.                      | Settings page section with create/edit/delete modals.                 | Window table, timezone preview, risk-level selectors, delete confirm.                                                        | `listApplyWindows`, `createApplyWindow`, `updateApplyWindow`, `deleteApplyWindow`.                                                                                   | Timezone utilities, governance policy.                                                    | Independent but referenced by apply blocker flow.                                       |
| `/connections/[connId]/migrations/series`                                 | Branch/series management.                      | Page with tree/list and side panel.                                   | Branch tree, active marker, archive/restore controls, create/edit modal.                                                     | `listSeries`, `getSeriesTree`, `createSeries`, `getSeries`, `updateSeries`, `activateSeries`, `archiveSeries`, `restoreSeries`.                                      | Timeline filter state, schema editor active series.                                       | Foundation for branch-aware features.                                                   |
| Series compare/rebase/merge flow                                          | Branch integration.                            | Right slide-in panel plus confirm modal.                              | Compare report, warnings, conflict status, rebase/merge form, squash label.                                                  | `compareSeries`, `rebaseSeries`, `mergeSeries`, `simulateSeries`.                                                                                                    | Conflict diff, SQL projection viewer.                                                     | Depends on series page.                                                                 |
| `/connections/[connId]/migrations/audit`                                  | Governance audit trail.                        | Admin page.                                                           | Force-apply audit table, event table, retention edit modal, redacted payload viewer.                                         | `listForceAudits`, `updateForceAuditRetention`, `listEvents`, `updateEventRetention`.                                                                                | Admin role and compliance UI patterns.                                                    | Independent admin workstream.                                                           |
| `/connections/[connId]/migrations/notifications`                          | Migration notification outbox admin.           | Admin page.                                                           | Outbox list, dispatch action, retry/dead-letter/cancel modals.                                                               | `listNotifications`, `dispatchNotifications`, `retryNotification`, `deadLetterNotification`, `cancelNotification`.                                                   | Platform notifications for end-user notifications.                                        | Independent; should not block end-user migration flows.                                 |
| `/migrations/promotion` or `/connections/[connId]/migrations/promotion`   | Promotion between environments.                | Multi-step page with status side panel.                               | Environment selector, promotion run wizard, drift check, import/apply steps, bundle viewer.                                  | Environment routes, `createPromotionRun`, `runDriftCheck`, `getPromotionRun`, `importPromotionRun`, `applyPromotionRun`, `cancelPromotionRun`, `getPromotionBundle`. | Connections, backups, governance, schema epoch/checksum.                                  | Larger dependent workflow; build after series and apply primitives.                     |
| `/connections/[connId]/migrations/diagnostics`                            | Migration diagnostics.                         | Admin page.                                                           | Diagnostic summary, warnings, check detail accordion.                                                                        | `diagnostics`.                                                                                                                                                       | Admin/system health patterns.                                                             | Independent.                                                                            |

### Shared component inventory

| Component/module                 | Surface kind                   | Consumed by                                                               | Responsibilities                                                                                             | Must not own                                                                  |
| -------------------------------- | ------------------------------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `MigrationSaveChangeModal`       | Shared modal                   | Schema editor, table designer, AI generated SQL, manual migration create. | Show schema-change summary, SQL, validation, active series, create submit, duplicate-submit guard.           | It must not invent SQL, risk, confirmation, migration order, or schema epoch. |
| `MigrationValidationPanel`       | Shared inline/panel component  | Authoring modal/page, schema save modal, AI SQL flows.                    | Render validating/success/error states for `validate`; discard stale validation.                             | It must not decide that apply will succeed.                                   |
| `MigrationApplyBlockerPanel`     | Right slide-in panel           | Timeline, detail, promotion apply.                                        | Present blocker-specific remediation: approval, backup, confirmation, apply window, conflicts, predecessors. | It must not bypass backend blocker codes.                                     |
| `MigrationApprovalWidget`        | Shared card/panel              | Detail panel, approval queue, apply blocker.                              | Show approval status, create/cancel/review/comment actions.                                                  | It must not decide approval requirements without backend status/policy.       |
| `MigrationConflictPanel`         | Right slide-in panel           | Detail panel, timeline conflict action.                                   | Diff, explanation, rename suggestions, strategy-specific resolve forms.                                      | It must not expose strategies absent from backend `resolution_options`.       |
| `MigrationSeriesSelector`        | Shared inline/select component | Create modal, schema save modal, series page, promotion wizard.           | Show active/current series and optionally allow branch selection where the route supports it.                | It must not move migrations between series client-side.                       |
| `MigrationIdempotentSubmitGuard` | State utility                  | All mutation modals/panels.                                               | Generate and hold one idempotency key per user attempt; clear on success/cancel.                             | It must not reuse keys across separate user attempts.                         |
| `MigrationOperationPoller`       | State utility                  | Timeline, apply blocker, promotion apply.                                 | Poll apply status with teardown on route/connection change.                                                  | It must not poll globally forever.                                            |
| `MigrationSqlPreview`            | Shared viewer                  | Detail, export, conflict diff, promotion bundle.                          | Read-only SQL display, redaction markers, copy/download affordance.                                          | It must not execute SQL or mutate migration records.                          |
| `MigrationRetentionModal`        | Shared modal                   | Audit force records, governance events.                                   | Reasoned retention hold/update flow.                                                                         | It must not silently change retention without reason.                         |

### Dependency graph

```text
Connection/auth/role state
  └─ Migrations API + typed errors + classifyFailure
      ├─ Timeline foundation (list, applyStatus, conflicts)
      │   ├─ Migration detail panel
      │   │   ├─ Conflict panel (diff/explain/suggest/resolve/split)
      │   │   ├─ Approval widget
      │   │   └─ Export/download
      │   ├─ Apply blocker flow (apply/rollback/apply-all + governance + backups + approvals)
      │   └─ Table-scoped migration history
      ├─ Shared schema-save modal (validate/create + series selector)
      │   ├─ Schema editor save-change flow
      │   ├─ Table designer save-change flow
      │   └─ AI generated SQL registration flow
      ├─ Series page
      │   └─ Compare/rebase/merge/simulate flow
      ├─ Governance settings
      │   └─ Apply windows settings
      ├─ Promotion page
      │   ├─ Environments
      │   ├─ Drift check
      │   ├─ Import
      │   └─ Apply promotion
      └─ Admin-only pages
          ├─ Audit trail
          ├─ Notification outbox
          └─ Diagnostics
```

### Independent versus dependent build units

| Build unit                | Independent?                   | Depends on                                                                   | Blocks                                                         |
| ------------------------- | ------------------------------ | ---------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Timeline foundation       | No, it is the foundation.      | Connection/auth/role state and migrations API.                               | Detail, apply, conflict, table history, series filters.        |
| Manual create modal/page  | Mostly.                        | Validation API and active series readout.                                    | Schema-save modal can reuse its primitives.                    |
| Shared schema-save modal  | No.                            | Validation, create, series selector, schema/table/AI callers.                | Schema editor/table designer migration integration.            |
| Detail side panel         | No.                            | Timeline selection or deep-linked migration ID.                              | Conflict and approval detail experiences.                      |
| Conflict resolution panel | No.                            | Detail, conflicts, diff/explain/suggest APIs.                                | Apply unblocking for conflicted migrations.                    |
| Apply blocker flow        | No.                            | Apply mutation, apply-status polling, governance policy, approvals, backups. | Safe apply/rollback/apply-all.                                 |
| Approval queue page       | Yes, after approval API state. | Team identity for reviewer display.                                          | Nothing foundational; reused by blocker/detail.                |
| Governance settings       | Yes.                           | Owner role and policy API.                                                   | Better blocker explanations and admin control.                 |
| Apply windows settings    | Yes.                           | Admin role and window API.                                                   | Apply-window remediation.                                      |
| Series page               | Mostly.                        | Timeline foundation for branch context.                                      | Branch-aware create, rebase/merge, promotion source selection. |
| Promotion page            | No.                            | Series, environments, drift, apply primitives, governance/backup blockers.   | Deployment/promotion workflow.                                 |
| Audit page                | Yes.                           | Admin role and audit/event APIs.                                             | Compliance visibility only.                                    |
| Notification outbox page  | Yes.                           | Admin role and notification APIs.                                            | Delivery operations only.                                      |
| Diagnostics page          | Yes.                           | Admin role and diagnostics API.                                              | Rollout/support only.                                          |

### Recommended route hierarchy

```text
/connections/[connId]/migrations
  - timeline page
  - hosts right slide-in panel for selected migration
  - hosts create/apply/rollback/delete modals

/connections/[connId]/migrations/[migrationId]
  - optional deep-link detail page using the same detail panel internals

/connections/[connId]/migrations/approvals
  - approval queue page
  - hosts approval detail side panel

/connections/[connId]/migrations/series
  - branch/series tree and list
  - hosts create/edit/activate/archive/restore modals
  - hosts compare/rebase/merge side panel

/connections/[connId]/migrations/audit
  - force audits and event trail

/connections/[connId]/migrations/notifications
  - admin notification outbox only

/connections/[connId]/migrations/diagnostics
  - admin diagnostic report

/connections/[connId]/settings/migrations
  - governance policy settings
  - apply windows settings or child tab/page

/migrations/promotion
  - cross-connection promotion hub
  - can deep-link to source/target connection-specific runs
```

### Modal versus panel decision map

| User job                        | Use modal when                                                                 | Use right panel when                                                  | Use page when                                                       |
| ------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Save schema change as migration | The user is confirming one generated change from another domain.               | The user needs to inspect detailed diff/SQL beside the schema editor. | The user is authoring or editing a long migration script.           |
| Create manual migration         | Quick create from timeline.                                                    | N/A unless embedded in detail context.                                | Long-form SQL authoring needs deep link, autosave, or large editor. |
| Apply migration                 | Final confirmation, force reason, backup choice, rollback/delete confirmation. | Backend returns blockers requiring explanation/remediation.           | Bulk apply-all review across many pending migrations.               |
| Resolve conflict                | Strategy requires small confirmation.                                          | User must inspect diff, explanation, suggestions, or split groups.    | Connection-wide conflict triage queue is introduced later.          |
| Review approval                 | Confirm approve/reject action.                                                 | Inspect migration, comments, and policy context.                      | Work through approval queue.                                        |
| Manage governance               | Delete/reset confirmation.                                                     | Preview policy impact from blocker context.                           | Edit policy/apply windows.                                          |
| Manage series                   | Create/rename/archive/restore confirmation.                                    | Compare, rebase, merge, simulate.                                     | Browse branch tree/list.                                            |
| Promote migrations              | Confirm cancel/apply.                                                          | Inspect run status or bundle details.                                 | Multi-step promotion wizard.                                        |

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
