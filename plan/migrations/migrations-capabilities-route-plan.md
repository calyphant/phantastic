# Migrations Capabilities Route Plan

Source of truth: `src/docs/api/migrations.md`; frontend API surface audited at `src/lib/api/engine/migrations.ts` and migration types in `src/lib/api/types.ts`.

Implementation blueprint: `plan/migrations/migrations-implementation-blueprint.md` completes this route plan with error recovery, acceptance criteria, test coverage, cross-domain save-change payloads, and dependency-ordered tasks.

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

## Existing frontend route and file inventory

Audit commands used for this inventory:

```bash
find src/routes -maxdepth 5 -type f | sort
find 'src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]' -type f | sort
find src/lib -maxdepth 4 -type f \( -path '*state*' -o -path '*states*' -o -path '*store*' -o -path '*stores*' \) | sort
rg -n "migrations|Migration|migration" src/routes src/lib/components src/lib/states src/lib/stores
```

### Route parameter reality

| Scope             | Actual route param names              | Source of context                                                                                                                                  | Implementation rule                                                                                                                  |
| ----------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Workspace routes  | `[workspaceSlug]`                     | `src/routes/(app)/w/[workspaceSlug]/+layout.server.ts` loads `workspace` and `user`.                                                               | New migration routes must live under `/w/[workspaceSlug]` when workspace-scoped.                                                     |
| Connection routes | `[connectionId]`, not `[connId]`      | `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/+layout.server.ts` loads `connection`, `connectionId`, `workspaceSlug`, and `user`. | File paths must use `[connectionId]`; user-facing docs can say `connId` only as shorthand.                                           |
| Table routes      | `[tableName]` under connection routes | Table schema routes already inherit connection layout data.                                                                                        | Table migration history and save-as-migration entry points must reuse `[connectionId]` and `[tableName]`.                            |
| Admin routes      | no workspace slug                     | `src/routes/admin/+layout.server.ts` and admin layout own platform-admin auth.                                                                     | Migration domain admin pages that are workspace/connection-specific should not go here unless they are platform-wide operator tools. |

### Existing route files that migration work can build on

| Existing file/route                                                                                             | Current role                                                                                                  | Migration-domain use                                                                                          |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `src/routes/(app)/+layout.server.ts`                                                                            | Requires signed-in user and returns `user`.                                                                   | Base auth gate for all app migration pages.                                                                   |
| `src/routes/(app)/w/[workspaceSlug]/+layout.server.ts`                                                          | Resolves workspace by slug and returns `workspace` plus `user`.                                               | Workspace role and slug context for migration pages.                                                          |
| `src/routes/(app)/w/[workspaceSlug]/+layout.svelte`                                                             | Owns workspace shell and the single workspace WebSocket fan-out through `workspaceEvents`.                    | Migration realtime listeners must subscribe through `workspaceEvents`; do not open a second workspace socket. |
| `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/+layout.server.ts`                               | Loads connection details and exposes `connection`, `connectionId`, `workspaceSlug`, `user`.                   | Parent layout for all connection-scoped migration pages.                                                      |
| `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/+layout.svelte`                                  | Owns connection shell, read-only banner, privilege warnings, baseline polling, heartbeat, and connection nav. | Host-level migration gating must respect read-only and baseline-required states from this layout.             |
| `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/+page.svelte`                                    | Connection overview and connection actions.                                                                   | Can link to migration timeline/settings but should not host migration panels.                                 |
| `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/schema/+page.svelte`                             | Schema editor.                                                                                                | Primary caller for shared save-schema-change-as-migration flow.                                               |
| `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/schema/history-diff/+page.svelte`                | Existing migration-history-adjacent diff page; loads applied migrations through `api.engine.migrations.list`. | Reuse migration list state/types; replace local ad hoc migration loading when domain state exists.            |
| `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/settings/+page.svelte` | Table settings mutations with inline save-as-migration behavior.                                              | Replace inline label/save handling with shared `MigrationSaveChangeModal` or shared save component.           |
| `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/overview/+page.svelte` | Shows pending migrations touching a table.                                                                    | Link to table-scoped migration history and migration detail panel.                                            |
| `src/routes/(app)/notifications/+page.svelte`                                                                   | End-user notification inbox with migration category mapping.                                                  | Keep user-facing migration notifications here, not in migration notification outbox admin.                    |
| `src/routes/admin/monitoring/diagnostics/+page.svelte`                                                          | Platform diagnostics.                                                                                         | Do not use for connection-scoped migration diagnostics; create connection-scoped diagnostics route instead.   |

### Existing state and component files that migration work must align with

| Existing file                                      | Current responsibility                                                                                           | Migration implementation impact                                                                                         |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `src/lib/stores/schema-mutation.svelte.ts`         | Existing preview/apply/save-as-migration helper for schema mutations.                                            | Either evolve into shared schema-save migration state or wrap it; do not create conflicting save-as-migration behavior. |
| `src/lib/stores/schema-epoch.svelte.ts`            | Tracks schema epoch changes from websocket payloads.                                                             | Apply/rollback/promotion apply success must feed/refetch schema epoch through this existing pattern.                    |
| `src/lib/stores/workspace-events.svelte.ts`        | Domain event fan-out from the single workspace WebSocket.                                                        | Migration state modules must subscribe here for migration/schema events and tear down subscriptions.                    |
| `src/lib/components/SchemaChangeStatePanel.svelte` | Renders schema-change and migration metadata from schema mutation responses.                                     | Reuse or compose inside save-as-migration and apply blocker experiences.                                                |
| `src/lib/components/PendingChangeBanners.svelte`   | Links pending schema changes to `/w/{workspaceSlug}/connections/{connectionId}/migrations` and migration detail. | These links currently point to routes that do not exist and must become real migration routes.                          |
| `src/lib/components/schema/AddColumnDrawer.svelte` | Has an `onSaveMigration` callback and local migration label input.                                               | Replace local save-as-migration affordance with shared modal/contract.                                                  |

### Migration routes to create

All paths use actual SvelteKit params: `[workspaceSlug]` and `[connectionId]`.

| Needed route file                                                                                     | Product route                                                            | Hosts                                                                                      | Depends on                                                                   |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte`               | `/w/[workspaceSlug]/connections/[connectionId]/migrations`               | Timeline page, create/apply/rollback/delete modals, migration detail side panel.           | `migrationTimelineState`, `migrationDetailState`, `migrationApplyFlowState`. |
| `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/[migrationId]/+page.svelte` | `/w/[workspaceSlug]/connections/[connectionId]/migrations/[migrationId]` | Deep-link migration detail using same detail panel internals.                              | `migrationDetailState`, conflict/approval widgets.                           |
| `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/approvals/+page.svelte`     | `/w/[workspaceSlug]/connections/[connectionId]/migrations/approvals`     | Approval queue and approval detail panel.                                                  | `migrationApprovalState`.                                                    |
| `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/series/+page.svelte`        | `/w/[workspaceSlug]/connections/[connectionId]/migrations/series`        | Series tree/list, create/edit/activate/archive/restore modals, compare/rebase/merge panel. | `migrationSeriesState`, `migrationTimelineState`.                            |
| `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/audit/+page.svelte`         | `/w/[workspaceSlug]/connections/[connectionId]/migrations/audit`         | Force audits, event trail, retention modal.                                                | `migrationAuditState`.                                                       |
| `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/notifications/+page.svelte` | `/w/[workspaceSlug]/connections/[connectionId]/migrations/notifications` | Admin notification outbox only.                                                            | `migrationNotificationOutboxState`.                                          |
| `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/diagnostics/+page.svelte`   | `/w/[workspaceSlug]/connections/[connectionId]/migrations/diagnostics`   | Connection-scoped migration diagnostics.                                                   | `migrationDiagnosticsState`.                                                 |
| `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/settings/migrations/+page.svelte`      | `/w/[workspaceSlug]/connections/[connectionId]/settings/migrations`      | Governance policy and apply-window settings.                                               | `migrationGovernanceState`, `migrationApplyWindowState`.                     |
| `src/routes/(app)/w/[workspaceSlug]/migrations/promotion/+page.svelte`                                | `/w/[workspaceSlug]/migrations/promotion`                                | Workspace-level cross-connection promotion hub.                                            | `migrationPromotionState`, connections list, governance/backups.             |

### Existing routes that should host migration panels/modals

| Existing host file                                | Migration surface to mount                                                         | Required behavior                                                                                               |
| ------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `schema/+page.svelte`                             | `MigrationSaveChangeModal`, `MigrationValidationPanel`, `MigrationSeriesSelector`. | Schema editor passes backend-authored SQL/change metadata to the modal; modal returns created migration result. |
| `tables/[tableName]/schema/settings/+page.svelte` | `MigrationSaveChangeModal` for rename/comment/drop flows.                          | Remove duplicated inline migration label/save logic once shared modal exists.                                   |
| `tables/[tableName]/schema/overview/+page.svelte` | Table-scoped migration history link or embedded tab.                               | Use `list({ table_name })`; open migration detail route/panel.                                                  |
| `schema/history-diff/+page.svelte`                | Migration selector powered by `migrationTimelineState`.                            | Replace local list loading with shared timeline list filtered to applied migrations.                            |
| `connections/[connectionId]/+layout.svelte`       | Migration nav active/gated state.                                                  | Keep migrations baseline-gated and write-restricted; migration child pages inherit banners.                     |
| `notifications/+page.svelte`                      | End-user migration notification category.                                          | Do not mix with admin notification outbox routes.                                                               |

## Exact state module contracts

State modules should be created under `src/lib/stores/migrations/` as Svelte 5 rune modules. Each module exports a factory so route instances are scoped by workspace/connection and can be disposed on route destroy. All API calls return or normalize `ApiResult<T>`, expose visible failure state, and rethrow or return failure details where a caller must show route-specific remediation.

### Shared state conventions

```ts
export interface MigrationStateContext {
  workspaceSlug: string;
  connectionId: string;
  getToken: () => string | null;
}

export interface MigrationAsyncState {
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  lastUpdatedAt: number | null;
}

export interface DisposableMigrationState {
  dispose: () => void;
}
```

Rules:

- Every state module receives `connectionId`; none reads route params directly.
- Every load action accepts an optional `AbortSignal` or creates an internal `AbortController` that is aborted on `dispose()` and superseding loads.
- Every poller/timer/subscription is stopped in `dispose()`.
- Every mutation has a `pendingAction` or per-ID pending map to block duplicate submits.
- Every state module has a `resetForConnection(nextConnectionId)` or is recreated when the route param changes.
- Every state module exposes backend blocker/failure detail, not only a string toast message.

### `migrationTimelineState`

Purpose: connection timeline foundation used by `/migrations`, table-scoped history, selectors, and history-diff.

Fields:

```ts
items: MigrationResponse[];
filters: ListMigrationsParams;
loading: boolean;
refreshing: boolean;
error: ApiFailure | null;
emptyReason: "none" | "no_migrations" | "filtered_empty" | "table_empty";
applyStatus: MigrationApplyStatusResponse | null;
conflicts: MigrationConflictsResponse | null;
selectedMigrationId: string | null;
lastUpdatedAt: number | null;
```

Actions:

```ts
load(params?: ListMigrationsParams): Promise<void>;
refresh(): Promise<void>;
setFilters(params: ListMigrationsParams): Promise<void>;
selectMigration(id: string | null): void;
loadApplyStatus(): Promise<void>;
startApplyStatusPolling(intervalMs?: number): void;
stopApplyStatusPolling(): void;
loadConflicts(): Promise<void>;
removeLocalMigration(id: string): void;
replaceLocalMigration(migration: MigrationResponse): void;
dispose(): void;
```

Loading/error behavior:

- `loading` is true only for initial load.
- `refreshing` is true for background refetch after mutations.
- `emptyReason` distinguishes no migrations from filters that hide migrations.
- `applyStatus.applying === true` disables apply/rollback actions.

Cancellation/teardown:

- Abort any in-flight `list`, `conflicts`, or `applyStatus` request on `dispose()` or connection change.
- Stop apply-status polling when the route is destroyed, tab hidden for prolonged periods, or `applying` is false after a confirmation refresh.

### `migrationDetailState`

Purpose: selected migration details, export, conflict detail, AI explanation, and rename suggestions.

Fields:

```ts
migration: MigrationResponse | null;
loading: boolean;
error: ApiFailure | null;
exporting: boolean;
exportError: ApiFailure | null;
conflictDiff: MigrationConflictDiffResponse | null;
conflictDiffLoading: boolean;
conflictDiffError: ApiFailure | null;
explanation: MigrationExplainConflictsResponse | null;
explanationLoading: boolean;
renameSuggestions: MigrationSuggestRenameResolutionResponse | null;
renameLoading: boolean;
selectedTab: "overview" | "sql" | "conflicts" | "approvals" | "events";
```

Actions:

```ts
load(migrationId: string): Promise<void>;
refresh(): Promise<void>;
exportMigration(): Promise<ExportMigrationResponse>;
loadConflictDiff(params?: { schema_name?: string }): Promise<void>;
explainConflicts(body?: MigrationExplainConflictsRequest): Promise<void>;
loadRenameSuggestions(): Promise<void>;
setTab(tab: MigrationDetailTab): void;
clear(): void;
dispose(): void;
```

Loading/error behavior:

- Missing migration shows a not-found state with a link back to timeline.
- Conflict diff partial projection must be visible, not collapsed into a generic error.
- AI explanation errors do not block deterministic conflict diff.

Cancellation/teardown:

- Changing `migrationId` aborts prior detail/diff/explanation/suggestion loads.

### `migrationApplyFlowState`

Purpose: single apply, apply-all, rollback, delete, confirmation, backup, force-apply, and blocker remediation.

Fields:

```ts
pendingAction: null | "apply" | "apply_all" | "rollback" | "delete";
activeMigrationId: string | null;
idempotencyKey: string | null;
blocker: ApiFailure | null;
confirmationRequired: boolean;
confirmToken: string | null;
backupId: string | null;
forceApply: boolean;
forceReason: string;
lastResult: MigrationResponse | MigrationResponse[] | null;
```

Actions:

```ts
beginAttempt(action: MigrationApplyAction, migrationId?: string): void;
setConfirmation(token: string | null): void;
setBackup(id: string | null): void;
setForceApply(value: boolean, reason?: string): void;
apply(migrationId: string): Promise<MigrationResponse>;
applyAll(): Promise<MigrationResponse[]>;
rollback(migrationId: string): Promise<MigrationResponse>;
deleteMigration(migrationId: string): Promise<void>;
resetAttempt(): void;
dispose(): void;
```

Loading/error behavior:

- Duplicate submit is blocked while `pendingAction` is non-null.
- The same `idempotencyKey` is reused for retries of one user attempt and cleared on success/cancel.
- `blocker` stores backend failure details for `MigrationApplyBlockerPanel`.

Cancellation/teardown:

- Mutations are not silently aborted after submission unless the browser aborts navigation; UI must show unknown outcome and refresh timeline on return.

### `migrationApprovalState`

Purpose: approval queue, single migration approval widget, comments, review/cancel/request flows.

Fields:

```ts
queue: MigrationApprovalRequestResponse[];
queuePagination: Omit<MigrationPaginatedList<MigrationApprovalRequestResponse>, "items"> | null;
statusByMigrationId: Record<string, MigrationApprovalStatusResponse>;
commentsByMigrationId: Record<string, MigrationApprovalCommentResponse[]>;
loadingQueue: boolean;
loadingStatus: Record<string, boolean>;
loadingComments: Record<string, boolean>;
pendingAction: null | "request" | "review" | "cancel" | "comment";
error: ApiFailure | null;
idempotencyKey: string | null;
```

Actions:

```ts
loadQueue(params?: Record<string, unknown>): Promise<void>;
loadStatus(migrationId: string): Promise<void>;
startStatusPolling(migrationId: string, intervalMs?: number): void;
stopStatusPolling(migrationId?: string): void;
createRequest(migrationId: string, body: Omit<MigrationApprovalRequest, "idempotency_key">): Promise<MigrationApprovalRequestResponse>;
review(migrationId: string, body: Omit<MigrationApprovalReviewRequest, "idempotency_key">): Promise<MigrationApprovalStatusResponse>;
cancel(migrationId: string, body: Omit<MigrationApprovalCancelRequest, "idempotency_key">): Promise<MigrationApprovalStatusResponse>;
addComment(migrationId: string, comment: string): Promise<MigrationApprovalCommentResponse>;
loadComments(migrationId: string, params?: Record<string, unknown>): Promise<void>;
dispose(): void;
```

Loading/error behavior:

- Pending approval status can poll lightly; final statuses stop polling.
- Rejection requires comment when backend rejects missing comment.
- Self-approval and duplicate-review blockers surface inline in reviewer controls.

### `migrationSeriesState`

Purpose: branch list/tree and branch operations.

Fields:

```ts
items: MigrationSeriesResponse[];
tree: MigrationSeriesTreeResponse | null;
activeSeriesId: string | null;
selectedSeriesId: string | null;
comparison: MigrationSeriesCompareResponse | null;
simulation: MigrationSeriesSimulationResponse | null;
loading: boolean;
operationPending: null | "create" | "update" | "activate" | "archive" | "restore" | "compare" | "rebase" | "merge" | "simulate";
error: ApiFailure | null;
idempotencyKey: string | null;
```

Actions:

```ts
load(params?: ListMigrationSeriesParams): Promise<void>;
loadTree(params?: ListMigrationSeriesParams): Promise<void>;
select(seriesId: string | null): void;
create(body: Omit<MigrationSeriesRequest, "idempotency_key">): Promise<MigrationSeriesResponse>;
update(seriesId: string, body: Omit<MigrationSeriesPatchRequest, "idempotency_key">): Promise<MigrationSeriesResponse>;
activate(seriesId: string): Promise<MigrationSeriesActivateResponse>;
archive(seriesId: string): Promise<MigrationSeriesResponse>;
restore(seriesId: string): Promise<MigrationSeriesResponse>;
compare(sourceSeriesId: string, targetSeriesId: string): Promise<MigrationSeriesCompareResponse>;
rebase(sourceSeriesId: string, body: Omit<MigrationSeriesOperationRequest, "idempotency_key">): Promise<MigrationSeriesOperationResponse>;
merge(sourceSeriesId: string, body: Omit<MigrationSeriesMergeRequest, "idempotency_key">): Promise<MigrationSeriesOperationResponse>;
simulate(seriesId: string, body?: MigrationSimulationRequest): Promise<MigrationSeriesSimulationResponse>;
dispose(): void;
```

Loading/error behavior:

- Active series changes must refresh timeline filters and schema-save series selector.
- Series operation lock contention blocks rebase/merge controls and prompts retry after refresh.

### `migrationPromotionState`

Purpose: environment management and promotion run lifecycle.

Fields:

```ts
environments: MigrationEnvironmentResponse[];
selectedEnvironmentId: string | null;
runsById: Record<string, MigrationPromotionRunResponse>;
activeRunId: string | null;
bundle: MigrationPromotionBundleResponse | null;
loading: boolean;
pendingAction: null | "create_environment" | "update_environment" | "create_run" | "drift_check" | "import" | "apply" | "cancel" | "bundle";
error: ApiFailure | null;
idempotencyKey: string | null;
```

Actions:

```ts
loadEnvironments(): Promise<void>;
createEnvironment(body: MigrationEnvironmentRequest): Promise<MigrationEnvironmentResponse>;
updateEnvironment(environmentId: string, body: MigrationEnvironmentPatchRequest): Promise<MigrationEnvironmentResponse>;
createRun(sourceConnectionId: string, seriesId: string, body: MigrationPromotionRunRequest): Promise<MigrationPromotionRunResponse>;
loadRun(promotionRunId: string): Promise<void>;
runDriftCheck(promotionRunId: string, body?: MigrationPromotionDriftCheckRequest): Promise<MigrationPromotionRunResponse>;
importRun(promotionRunId: string, body?: MigrationPromotionImportRequest): Promise<MigrationPromotionRunResponse>;
applyRun(promotionRunId: string, body?: Omit<MigrationPromotionApplyRequest, "idempotency_key">): Promise<MigrationPromotionRunResponse>;
cancelRun(promotionRunId: string): Promise<MigrationPromotionRunResponse>;
loadBundle(promotionRunId: string): Promise<MigrationPromotionBundleResponse>;
dispose(): void;
```

Loading/error behavior:

- Import/apply are disabled when drift is stale, bundle invalid, or target epoch/checksum blockers are present.
- Promotion apply reuses `migrationApplyFlowState` blocker UI patterns for backup/confirmation/force fields.

## Component prop and event contracts

These are implementation contracts, not final styling specs. Components must remain backend-authoritative: they receive generated SQL/change metadata from caller/backend flows and call typed callbacks; they do not invent SQL, risk, conflict, confirmation, migration identity, series order, schema epoch, or approval requirements.

### `MigrationSaveChangeModal`

Purpose: shared cross-domain modal for schema editor, table designer, AI SQL, and manual migration-create flows that save a backend-authored change as a migration.

Required props:

```ts
interface MigrationSaveChangeModalProps {
  open: boolean;
  workspaceSlug: string;
  connectionId: string;
  source: "schema_editor" | "table_designer" | "table_settings" | "ai_sql" | "manual";
  title: string;
  changeSummary: string;
  generatedSql: string;
  generatedDownSql?: string | null;
  suggestedLabel?: string | null;
  affectedObjects: MigrationAffectedObject[];
  schemaEpoch?: number | null;
  schemaChecksum?: string | null;
  defaultSeriesId?: string | null;
  allowSeriesSelection: boolean;
  readOnly: boolean;
  blockers: MigrationSaveBlocker[];
  validateOnOpen?: boolean;
  validate: (sql: string, signal: AbortSignal) => Promise<ApiResult<ValidateMigrationResponse>>;
  createMigration: (
    request: CreateMigrationRequest,
    signal: AbortSignal
  ) => Promise<ApiResult<MigrationResponse>>;
}
```

Emitted events/callbacks:

```ts
interface MigrationSaveChangeModalEvents {
  onClose: () => void;
  onCreated: (result: MigrationSaveChangeResult) => void;
  onValidationChanged?: (result: ValidateMigrationResponse | null) => void;
  onError?: (failure: ApiFailure) => void;
}

interface MigrationSaveChangeResult {
  migration: MigrationResponse;
  source: MigrationSaveChangeModalProps["source"];
  schemaEpoch: number | null;
  schemaChecksum: string | null;
}
```

Ownership rules:

- Caller owns `generatedSql`, `generatedDownSql`, `affectedObjects`, `schemaEpoch`, and `schemaChecksum` because those come from backend/domain-specific schema-change flows.
- Modal owns editable `label`, optional `down_sql` override if enabled later, selected `series_id` only if the backend route supports it, validation state, submit state, and visible errors.
- Modal submits `CreateMigrationRequest` using the documented migration API shape; if the create route does not accept `series_id`, the modal displays active series as read-only and does not send `series_id`.
- Modal never computes risk, confirmation, approval, migration order, conflict state, schema epoch, or SQL from UI-only data.

Validation lifecycle:

1. On open, abort any previous validation from the last open instance.
2. If `validateOnOpen` is true, validate `generatedSql` immediately.
3. When SQL changes through an allowed edit path, debounce validation and abort stale validation.
4. Disable submit while latest validation is pending.
5. If validation fails, keep the modal open with field-level SQL error.
6. On successful create, emit `onCreated`, close or let caller close, and request timeline/schema refresh.

Visible states:

- Loading series/validation.
- Validation success.
- Validation error.
- Read-only/blocked by connection privileges.
- Backend create error.
- Duplicate submit disabled.
- Created success with migration version/id.

### `MigrationValidationPanel`

Props:

```ts
interface MigrationValidationPanelProps {
  sql: string;
  connectionId: string;
  autoValidate: boolean;
  debounceMs?: number;
  validate: (sql: string, signal: AbortSignal) => Promise<ApiResult<ValidateMigrationResponse>>;
}
```

Events:

```ts
onResult: (result: ValidateMigrationResponse) => void;
onError: (failure: ApiFailure) => void;
onPendingChange?: (pending: boolean) => void;
```

Contract:

- Aborts stale validation when SQL changes.
- Renders pending, valid, invalid, and network/API error states.
- Does not promise apply success; it only reports syntax validation response.

### `MigrationApplyBlockerPanel`

Props:

```ts
interface MigrationApplyBlockerPanelProps {
  open: boolean;
  connectionId: string;
  migrationId?: string | null;
  blocker: ApiFailure;
  applyStatus: MigrationApplyStatusResponse | null;
  governancePolicy: MigrationGovernancePolicyGetResponse | null;
  approvalStatus?: MigrationApprovalStatusResponse | null;
  backupRequired: boolean;
  forceApplyAllowed: boolean;
}
```

Events:

```ts
onClose: () => void;
onRequestApproval: () => void;
onSelectBackup: (backupId: string) => void;
onConfirm: (confirmToken: string) => void;
onForceApply: (reason: string) => void;
onOpenConflict: (migrationId: string) => void;
onRefresh: () => void;
```

Contract:

- Maps backend blocker codes to specific remediation UI.
- Never hides an unknown blocker behind a successful state.
- Does not retry apply automatically except through explicit user action.

### `MigrationApprovalWidget`

Props:

```ts
interface MigrationApprovalWidgetProps {
  connectionId: string;
  migrationId: string;
  status: MigrationApprovalStatusResponse | null;
  comments: MigrationApprovalCommentResponse[];
  currentUserId: string;
  canReview: boolean;
  canRequest: boolean;
  loading: boolean;
  pendingAction: boolean;
}
```

Events:

```ts
onRequest: (body: Omit<MigrationApprovalRequest, "idempotency_key">) => void;
onReview: (body: Omit<MigrationApprovalReviewRequest, "idempotency_key">) => void;
onCancel: (body: Omit<MigrationApprovalCancelRequest, "idempotency_key">) => void;
onComment: (comment: string) => void;
onRefresh: () => void;
```

Contract:

- Shows pending/approved/rejected/cancelled/expired/not-required/missing states.
- Disables duplicate review/request/cancel/comment submits.
- Displays self-approval, duplicate-review, reviewer-required, and rejection-comment blockers inline.

### `MigrationConflictPanel`

Props:

```ts
interface MigrationConflictPanelProps {
  connectionId: string;
  migrationId: string;
  conflictSummary: MigrationConflictsResponse | null;
  diff: MigrationConflictDiffResponse | null;
  explanation: MigrationExplainConflictsResponse | null;
  renameSuggestions: MigrationSuggestRenameResolutionResponse | null;
  allowedStrategies: MigrationConflictStrategy[];
  loading: boolean;
}
```

Events:

```ts
onLoadDiff: (params?: { schema_name?: string }) => void;
onExplain: (body?: MigrationExplainConflictsRequest) => void;
onSuggestRename: () => void;
onResolve: (body: ResolveMigrationRequest) => void;
onSplit: (body: MigrationSplitRequest) => void;
onClose: () => void;
```

Contract:

- Only renders strategies present in `allowedStrategies`.
- Shows projection confidence, unsupported SQL fragments, and warnings from diff/simulation responses.
- Split UI submits statement indexes from backend/client parser output; it does not reorder backend migration order.

### `MigrationSeriesSelector`

Props:

```ts
interface MigrationSeriesSelectorProps {
  connectionId: string;
  series: MigrationSeriesResponse[];
  activeSeriesId: string | null;
  selectedSeriesId: string | null;
  allowSelection: boolean;
  includeArchived: boolean;
  loading: boolean;
  disabledReason?: string | null;
}
```

Events:

```ts
onSelect: (seriesId: string | null) => void;
onCreateSeries?: () => void;
onRefresh: () => void;
```

Contract:

- If migration create API does not accept `series_id`, render active series as read-only context.
- Never moves migrations between series; rebase/merge flows own branch movement.

### `MigrationDetailPanel`

Props:

```ts
interface MigrationDetailPanelProps {
  open: boolean;
  workspaceSlug: string;
  connectionId: string;
  migrationId: string | null;
  migration: MigrationResponse | null;
  loading: boolean;
  error: ApiFailure | null;
  readOnly: boolean;
}
```

Events:

```ts
onClose: () => void;
onRefresh: () => void;
onApply: (migrationId: string) => void;
onRollback: (migrationId: string) => void;
onDelete: (migrationId: string) => void;
onExport: (migrationId: string) => void;
onOpenApproval: (migrationId: string) => void;
onOpenConflict: (migrationId: string) => void;
```

Contract:

- Hosts overview, SQL, conflicts, approvals, and event metadata tabs.
- All destructive actions route through modals or apply blocker flow.

### `MigrationIdempotentSubmitGuard`

API contract:

```ts
interface MigrationIdempotentSubmitGuard {
  currentKey: string | null;
  beginAttempt(): string;
  reuseCurrentAttempt(): string;
  completeAttempt(): void;
  cancelAttempt(): void;
}
```

Contract:

- One key per user attempt.
- Reuse for retry of the same failed/backend-uncertain attempt.
- Clear on success or user cancel.
- Do not persist across browser sessions unless a specific recovery flow is implemented.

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
