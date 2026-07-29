# Migrations Implementation Blueprint

This blueprint completes the implementation-level planning gaps left by `plan/migrations/migrations-capabilities-route-plan.md`. It is the coding handoff for the migrations domain: route/file inventory, state contracts, component contracts, error recovery, acceptance criteria, tests, cross-domain save-change payloads, and dependency-ordered implementation tasks.

Source inputs:

- API contract: `src/docs/api/migrations.md`
- Frontend API layer: `src/lib/api/engine/migrations.ts`
- Shared API types: `src/lib/api/types.ts`
- Product/surface plan: `plan/migrations/migrations-capabilities-route-plan.md`

## Completion confirmation

| Required implementation-planning artifact           | Status                     | Where covered                                                                                                                                              |
| --------------------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing frontend route/file inventory              | Complete                   | See route/file inventory in `migrations-capabilities-route-plan.md`; this blueprint treats `[workspaceSlug]` and `[connectionId]` as the canonical params. |
| State module contracts                              | Complete                   | See `migrations-capabilities-route-plan.md`; acceptance criteria and tests below are keyed to those modules.                                               |
| Shared component prop/event contracts               | Complete                   | See `migrations-capabilities-route-plan.md`; cross-domain payload contract below completes caller boundaries for save-as-migration.                        |
| Error-code-to-UI-state recovery matrix              | Complete in this blueprint | See “Error-code-to-UI-state recovery matrix”.                                                                                                              |
| Per-feature acceptance criteria                     | Complete in this blueprint | See “Per-feature acceptance criteria”.                                                                                                                     |
| Test/check matrix                                   | Complete in this blueprint | See “Test and regression matrix”.                                                                                                                          |
| Cross-domain schema-save payload contract           | Complete in this blueprint | See “Cross-domain schema-save payload contract”.                                                                                                           |
| Implementation task breakdown ordered by dependency | Complete in this blueprint | See “Dependency-ordered implementation task breakdown”.                                                                                                    |

## Error-code-to-UI-state recovery matrix

Rules:

- Frontend code must classify migration API failures through `api.engine.migrations.classifyFailure(...)` or an equivalent typed wrapper around `ApiFailure`.
- UI branches must use backend codes, not free-text messages.
- Generic fallback is allowed only after every documented code for the active route has a named branch.
- Uppercase backend codes in the docs correspond to lower-case `MigrationFailureType` values in the frontend API layer.

| Backend code                               | Frontend failure type                      | Routes / operations                                             | UI state                           | Recovery action                                                                                              | Owning surface                         |
| ------------------------------------------ | ------------------------------------------ | --------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| `INSUFFICIENT_ROLE`                        | `insufficient_role`                        | All protected routes                                            | Permission blocked state           | Disable action, show required role, link to workspace/team settings where appropriate.                       | Page/panel/action guard                |
| `INSUFFICIENT_PRIVILEGES`                  | `insufficient_privileges`                  | Apply, apply-all, rollback, schema-changing flows               | Database privilege blocker         | Show missing DB privileges from detail/meta when present; direct user to reconnect or change database role.  | Apply blocker panel, connection layout |
| `CONNECTION_NOT_FOUND`                     | `connection_not_found`                     | All connection-scoped routes                                    | Not-found page/panel state         | Stop polling, clear selected state, link back to connections list.                                           | Route load/error boundary              |
| `MIGRATION_NOT_FOUND`                      | `migration_not_found`                      | Detail, delete, apply, rollback, resolve, approval, diff/export | Missing migration state            | Close stale panel or show detail not found; refresh timeline.                                                | Detail panel                           |
| `APPLY_LOCK_CONTENTION`                    | `apply_lock_contention`                    | Apply, apply-all, rollback                                      | Apply lock banner                  | Poll `apply-status`; disable apply/rollback until lock clears; refresh timeline after clear.                 | Timeline + apply blocker panel         |
| `CONCURRENT_STATE_TRANSITION_CONFLICT`     | `concurrent_state_transition_conflict`     | Mutations across migration/approval/series/promotion            | Stale/concurrent operation blocker | Refresh authoritative resource; ask user to retry after reload.                                              | All mutation states                    |
| `STALE_IDEMPOTENCY_KEY`                    | `stale_idempotency_key`                    | Idempotent apply, approval, series, retention, notification ops | Expired retry state                | Generate a new attempt key only after user confirms a new attempt; refresh resource first.                   | Idempotent submit guard                |
| `UNRESOLVED_CONFLICTS`                     | `unresolved_conflicts`                     | Apply, apply-all, promotion apply                               | Conflict blocker                   | Open conflict panel; load conflicts and conflict diff.                                                       | Apply blocker + conflict panel         |
| `PENDING_PREDECESSORS`                     | `pending_predecessors`                     | Apply, apply-all                                                | Ordering dependency blocker        | Show predecessor count/list; offer apply-all or link to predecessor migration.                               | Timeline row/detail panel              |
| `PARENT_NOT_APPLIED`                       | `parent_not_applied`                       | Apply                                                           | Parent dependency blocker          | Link to parent migration; refresh timeline order.                                                            | Detail/apply blocker                   |
| `SYNTAX_VALIDATION_FAILED`                 | `syntax_validation_failed`                 | Validate, create, apply, apply-all                              | SQL validation error               | Focus SQL validation panel; show field-level message; keep submit disabled until corrected.                  | Validation panel/create modal          |
| `OUTSIDE_APPLY_WINDOW`                     | `outside_apply_window`                     | Apply, apply-all, promotion apply                               | Apply-window blocker               | Show next eligible window if available; link admin to apply-window settings.                                 | Apply blocker panel                    |
| `CONFIRMATION_REQUIRED`                    | `confirmation_required`                    | Apply, apply-all, promotion apply, destructive schema-save flow | Confirmation modal                 | Show generated confirmation copy/token; resubmit same attempt with `confirmed` and `confirm_token`.          | Apply confirmation modal               |
| `BACKUP_REQUIRED`                          | `backup_required`                          | Apply, apply-all, promotion apply                               | Backup picker required             | Open backup selector/create-backup flow; resubmit same attempt with `backup_id`.                             | Apply blocker panel + backups domain   |
| `PROJECTED_CHAIN_VALIDATION_FAILED`        | `projected_chain_validation_failed`        | Apply, apply-all, series simulate/merge/rebase                  | Projection validation blocker      | Show projection report; open conflict/simulation panel; do not allow force unless backend separately allows. | Conflict/series panel                  |
| `BATCH_GOVERNANCE_INPUT_REQUIRED`          | `batch_governance_input_required`          | Apply-all                                                       | Batch input required state         | Expand batch review; collect missing confirmation/backup/approval inputs.                                    | Apply-all review page/modal            |
| `BASELINE_ROLLBACK_FORBIDDEN`              | `baseline_rollback_forbidden`              | Rollback                                                        | Rollback forbidden state           | Disable rollback permanently for baseline; explain no rollback SQL/action is available.                      | Detail action guard                    |
| `UNSUPPORTED_GENERATED_BY`                 | `unsupported_generated_by`                 | Create/apply/resolve where generated source is constrained      | Unsupported source blocker         | Hide unsupported source actions; prompt user to recreate through supported flow.                             | Create modal/schema-save modal         |
| `MIGRATION_SAFETY_CHECKS_REQUIRED`         | `migration_safety_checks_required`         | Apply, apply-all, destructive changes                           | Safety-check blocker               | Run/show required safety checklist; do not submit apply until backend-required inputs exist.                 | Apply blocker panel                    |
| `APPROVAL_NOT_REQUIRED`                    | `approval_not_required`                    | Approval request                                                | Approval not needed notice         | Close request modal and refresh approval status; allow apply flow to continue.                               | Approval widget/apply blocker          |
| `APPROVAL_ALREADY_RESOLVED`                | `approval_already_resolved`                | Review/cancel/comment                                           | Stale approval state               | Refresh approval status/comments; disable resolved controls.                                                 | Approval widget/queue                  |
| `APPROVAL_REQUEST_NOT_FOUND`               | `approval_request_not_found`               | Approval status/review/cancel/comment                           | Missing approval request           | Refresh status; show request missing/expired state.                                                          | Approval widget/queue                  |
| `SELF_APPROVAL_FORBIDDEN`                  | `self_approval_forbidden`                  | Approval review                                                 | Reviewer blocked state             | Disable self-review; show reviewer requirement.                                                              | Approval widget                        |
| `DUPLICATE_REVIEWER_DECISION`              | `duplicate_reviewer_decision`              | Approval review                                                 | Duplicate review state             | Refresh status; show existing reviewer decision.                                                             | Approval widget                        |
| `EXPIRED_APPROVAL_REQUEST`                 | `expired_approval_request`                 | Approval review/comment/apply blocker                           | Expired approval state             | Create a new approval request if still required.                                                             | Approval widget/apply blocker          |
| `REVIEWER_REQUIRED`                        | `reviewer_required`                        | Approval request/review                                         | Reviewer selection required        | Focus reviewer selector; require at least one eligible reviewer.                                             | Approval request modal                 |
| `REJECTION_COMMENT_REQUIRED`               | `rejection_comment_required`               | Approval review                                                 | Comment validation error           | Focus comment field and require rejection reason.                                                            | Approval review modal/widget           |
| `APPLY_WINDOW_NOT_FOUND`                   | `apply_window_not_found`                   | Apply-window update/delete                                      | Missing window state               | Refresh apply-window list; close stale edit modal.                                                           | Governance settings                    |
| `GOVERNANCE_POLICY_MALFORMED`              | `governance_policy_malformed`              | Governance policy update                                        | Policy form validation error       | Highlight invalid policy fields; keep edits in form.                                                         | Governance settings                    |
| `OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH`  | `optimistic_concurrency_version_mismatch`  | Governance policy update, retention updates where versioned     | Stale settings state               | Reload policy/event/audit row; ask user to reapply changes against latest version.                           | Governance/audit settings              |
| `FORCE_AUDIT_NOT_FOUND`                    | `force_audit_not_found`                    | Force-audit retention                                           | Missing audit record               | Refresh audit list; close retention modal.                                                                   | Audit page                             |
| `MIGRATION_EVENT_NOT_FOUND`                | `migration_event_not_found`                | Event retention                                                 | Missing event record               | Refresh event list; close retention modal.                                                                   | Audit page                             |
| `NOTIFICATION_NOT_FOUND`                   | `notification_not_found`                   | Notification retry/dead-letter/cancel                           | Missing notification row           | Refresh outbox list; close stale action modal.                                                               | Notification outbox admin              |
| `NOTIFICATION_DISPATCH_PERMANENTLY_FAILED` | `notification_dispatch_permanently_failed` | Notification dispatch/retry                                     | Dispatch failed state              | Show counts/failure detail; allow dead-letter or retry if backend permits.                                   | Notification outbox admin              |
| `PROMOTION_ENVIRONMENT_CONFLICT`           | `promotion_environment_conflict`           | Environment create/update                                       | Environment conflict validation    | Focus conflicting name/order field; refresh environment list.                                                | Promotion settings/page                |
| `PROMOTION_ENVIRONMENT_NOT_FOUND`          | `promotion_environment_not_found`          | Promotion run/env update                                        | Missing environment                | Refresh environment list; require new selection.                                                             | Promotion page                         |
| `PROMOTION_BUNDLE_INVALID`                 | `promotion_bundle_invalid`                 | Promotion import/apply/bundle                                   | Invalid bundle blocker             | Reload run; prevent import/apply; prompt recreate promotion run.                                             | Promotion run panel                    |
| `PROMOTION_BUNDLE_NOT_FOUND`               | `promotion_bundle_not_found`               | Promotion bundle/import/apply                                   | Missing/expired bundle             | Reload run; recreate bundle/run if expired.                                                                  | Promotion run panel                    |
| `PROMOTION_IMPORT_INVALID`                 | `promotion_import_invalid`                 | Promotion import                                                | Import validation blocker          | Show import issues; require drift/import step restart.                                                       | Promotion wizard                       |
| `PROMOTION_DRIFT_STALE`                    | `promotion_drift_stale`                    | Promotion import/apply                                          | Stale drift blocker                | Run drift check again; disable import/apply until fresh.                                                     | Promotion wizard                       |
| `INVALID_MIGRATION_SERIES_REQUEST`         | `invalid_migration_series_request`         | Series create/update/rebase/merge/simulate                      | Series form validation error       | Highlight invalid field; refresh series if state-dependent.                                                  | Series page/panel                      |
| `SERIES_LIMIT_REACHED`                     | `series_limit_reached`                     | Series create                                                   | Series limit blocker               | Disable create; show max-series explanation and archive/merge options.                                       | Series create modal                    |
| `SERIES_OPERATION_LOCK_CONTENTION`         | `series_operation_lock_contention`         | Series rebase/merge/activate/archive/restore                    | Series operation lock banner       | Disable branch operations; poll/refresh series tree until lock clears.                                       | Series page/panel                      |
| `token_expired`                            | `token_expired`                            | All routes                                                      | Session expired state              | Invoke auth refresh/re-auth flow; retry only after token refresh succeeds.                                   | API/client auth handler                |
| validation error `422`                     | `validation`                               | All mutation forms                                              | Field validation state             | Map field from API validation detail to form field; keep modal/panel open.                                   | All forms                              |
| transport/network error                    | `unknown` / transport code                 | All routes                                                      | Network error state                | Show retry; do not assume mutation failed if request may have reached server; refresh before retry.          | All states                             |

## Per-feature acceptance criteria

Each feature must satisfy every listed state before being marked complete. “Tests/checks” names the minimum regression coverage; exact script names are defined in the test matrix.

| Feature/build unit            | Loading state                                                              | Empty state                                        | Success state                                                                   | Validation state                                           | Blocked state                                                                      | Permission/read-only state                                                   | Stale data state                                                         | Cancellation/teardown                                                    | Tests/checks required                                              |
| ----------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Timeline foundation           | Initial skeleton; background refresh indicator separate from initial load. | No migrations; filtered empty; table-scoped empty. | Rows grouped/filterable by status/series; apply lock reflected.                 | Query params constrained before request.                   | Apply lock and conflict badges visible.                                            | Viewer can read; read-only connection disables write actions.                | Refetch after apply/rollback/resolve/delete and workspace events.        | Abort list/conflict/status loads; stop polling on destroy.               | API contract, state load, route smoke, polling teardown.           |
| Migration detail panel/page   | Detail skeleton per selected ID.                                           | Missing migration not-found state.                 | SQL/metadata/status render; export works.                                       | Export errors shown; tab params validated.                 | Conflict/approval/apply blockers route to panels.                                  | Viewer read; write buttons gated.                                            | Detail refresh after mutation or timeline replacement.                   | Abort stale detail/diff/explanation loads on ID change.                  | State detail, component interaction, route deep-link smoke.        |
| Manual create migration       | SQL editor/create modal pending state.                                     | N/A.                                               | Created migration result and timeline refresh.                                  | Label/up SQL/down SQL validation; syntax validation panel. | Active series archived/read-only, validation failure.                              | Editor required; read-only DB disables create.                               | Active series refreshed before submit if stale.                          | Abort validation on close; block duplicate submit.                       | Component interaction, validation debounce, duplicate-submit.      |
| Shared schema-save modal      | Opening validation/series load state.                                      | N/A.                                               | Created migration result returned to caller; schema/timeline refresh requested. | Validate generated SQL; stale validation discarded.        | Baseline required, archived active series, governance-required migration mode.     | Read-only connection disables submit.                                        | Schema epoch/checksum mismatch prompts caller refresh.                   | Abort validation/create signal on close where safe; no duplicate submit. | Cross-domain payload tests, component interaction, state contract. |
| Apply/rollback/apply-all flow | Pending action indicator per operation.                                    | No eligible pending migrations for apply-all.      | Returned migration(s) replace/refetch timeline; schema epoch refreshed.         | Confirmation token/force reason/backup ID validation.      | Lock/conflict/predecessor/window/approval/backup/confirmation blockers.            | Admin required; DB privilege blocker visible.                                | Refresh before retry after unknown/concurrent/stale idempotency failure. | Do not silently abort submitted mutation; stop status poll on destroy.   | Error matrix, idempotency, polling, route smoke.                   |
| Conflict resolution           | Diff/explanation/suggestion loading split by tab/action.                   | No conflicts state.                                | Resolve/split updates timeline and closes/refreshes panel.                      | Strategy-specific fields required.                         | Projection incomplete/unsupported SQL visible.                                     | Editor required for resolve/split/explain; viewer may inspect where allowed. | Reload conflict summary after any timeline/series mutation.              | Abort stale diff/explain/suggest requests on ID change.                  | Component interaction, strategy validation, state conflict tests.  |
| Approval workflow             | Queue/status/comments separate loading states.                             | Empty queue; no comments.                          | Request/review/cancel/comment updates status and comments.                      | Reviewer/comment/reason validation.                        | Self-review/duplicate/expired/not-required blockers.                               | Viewer can inspect; editor/reviewer permissions gate actions.                | Stop polling when request reaches final state; refresh stale approvals.  | Stop per-migration approval pollers on destroy/final state.              | Approval state tests, component interaction, polling teardown.     |
| Governance policy             | Policy/effective policy loading state.                                     | No explicit policy; show effective fallback.       | Saved policy reloads with new version.                                          | Field-level policy validation.                             | Version mismatch, malformed policy.                                                | Owner required for PUT; viewer/admin read states.                            | `expected_version` mismatch reload prompt.                               | Abort form load on route destroy; no duplicate save.                     | Settings route smoke, version mismatch, validation.                |
| Apply windows                 | List loading; modal saving state.                                          | No windows state with create CTA.                  | Create/update/delete refreshes list.                                            | Time/day/risk-level validation.                            | Window not found; outside-window blocker links here.                               | Admin required.                                                              | Refresh list when edit/delete target missing.                            | Abort list on destroy; block duplicate modal submit.                     | Settings interaction, delete confirm, permission.                  |
| Series/branches               | Tree/list loading; operation pending state.                                | No non-main branches state.                        | Active/archive/restore/rebase/merge refresh tree and timeline.                  | Name/mode/target validation.                               | Series lock, invalid request, series limit.                                        | Viewer inspect; admin/editor mutate as route allows.                         | Refresh compare before rebase/merge if source/target changed.            | Abort compare/simulate on selected series change.                        | Series state tests, operation lock, route smoke.                   |
| Promotion                     | Environments/runs/bundle step loading.                                     | No environments/runs state.                        | Create → drift-check → import → apply state progression.                        | Target env/schema/epoch/backup/force fields.               | Drift stale, bundle invalid/missing, import invalid, backup/confirmation blockers. | Admin required.                                                              | Reload run after each step and before retry.                             | Abort non-submitted loads; do not assume submitted apply failed.         | Promotion state tests, wizard route smoke, blocker matrix.         |
| Audit/events                  | Audit/event list loading.                                                  | No audit/events state.                             | Retention update refreshes row/list.                                            | Retention reason/date validation.                          | Missing audit/event, version mismatch.                                             | Admin required.                                                              | Refresh row/list when missing/stale.                                     | Abort list on destroy; block duplicate retention submit.                 | Audit route smoke, retention modal tests.                          |
| Notification outbox admin     | Outbox list/dispatch/action loading.                                       | No notifications state.                            | Dispatch/retry/dead-letter/cancel refreshes list.                               | Reason/next_attempt validation.                            | Missing notification, permanent dispatch failure.                                  | Admin required; separate from user notifications.                            | Refresh outbox on stale item.                                            | Abort list on destroy; block duplicate action.                           | Outbox route smoke, action modal tests.                            |
| Diagnostics                   | Report loading state.                                                      | N/A.                                               | Pass/warning checks render with details.                                        | N/A.                                                       | Connection not found/insufficient role.                                            | Admin required.                                                              | Refresh on user retry.                                                   | Abort load on destroy.                                                   | Diagnostics route smoke.                                           |

## Test and regression matrix

Add tests incrementally with each implementation task. Use the repository’s existing script style (`vite-node` contract scripts and component/state tests where available).

| Test category                  | Files/scripts to add or update                                                                          | Coverage required                                                                                                                           | Blocks completion for                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| API contract route coverage    | `scripts/test-migrations-domain-contract.mjs` plus route-specific scripts as needed.                    | Every browser-facing route has expected method/path/body/status contract; worker-only notification routes are excluded from browser client. | API layer/state work.                                     |
| Error classifier coverage      | `scripts/test-migrations-error-classifier-contract.mjs` or colocated unit test.                         | Every documented migration error code maps to a known UI recovery bucket/failure type.                                                      | Apply, approval, governance, promotion, series.           |
| State module tests             | `src/lib/stores/migrations/*.test.ts` or `scripts/test-migrations-state-*.mjs`.                         | Initial load, refresh, mutation pending, error storage, stale refresh, dispose abort, polling cleanup.                                      | Every state module.                                       |
| Component interaction tests    | Component tests for modal/panel/widget primitives.                                                      | Required props, emitted events, disabled states, validation display, blocker display, duplicate-submit guard.                               | Shared components.                                        |
| Route smoke tests              | `scripts/test-migrations-routes.mjs` or route check extension.                                          | All new SvelteKit route files exist and are reachable in route manifest; params use `[workspaceSlug]` and `[connectionId]`.                 | Page creation.                                            |
| Polling teardown tests         | State tests for `migrationTimelineState`, `migrationApprovalState`, series lock polling if implemented. | Timers start only when needed and stop on dispose/final state/connection change.                                                            | Timeline, approval, series.                               |
| Idempotency tests              | State tests for `MigrationIdempotentSubmitGuard` and mutation states.                                   | One key per attempt, retry reuses key, success/cancel clears key, duplicate submit blocked.                                                 | Apply, approval, series, retention, notification actions. |
| Permission/read-only tests     | Component/route tests with mocked layout data.                                                          | Viewer/editor/admin/owner gates; read-only connection disables writes; baseline-required gates migrations.                                  | Every page/action.                                        |
| Cross-domain schema-save tests | Tests for payload builder and `MigrationSaveChangeModal`.                                               | Schema/table/AI payload shapes, validation lifecycle, create callback, created result propagation, schema/timeline refresh event.           | Schema editor/table/AI integration.                       |
| Route coverage check           | CI script that parses `src/docs/api/migrations.md` and plan/API layer.                                  | No documented browser-facing migration route missing from API layer/plan; worker-only exclusions explicit.                                  | Overall migration domain drift prevention.                |
| Accessibility checks           | Component tests/manual checklist.                                                                       | Focus trap for modals, focus return, labelled fields, keyboard close, disabled reasons exposed, panel headings.                             | Modals and panels.                                        |
| Formatting/type checks         | `npm run check`, `npm run lint`, targeted `npm run test:migrations` once scripts exist.                 | Type safety and formatting.                                                                                                                 | Merge readiness.                                          |

Minimum package scripts to add when implementation starts:

```json
{
  "test:migrations": "npm run test:migrations-domain && npm run test:migrations-errors && npm run test:migrations-routes && npm run test:migrations-state",
  "test:migrations-domain": "vite-node scripts/test-migrations-domain-contract.mjs",
  "test:migrations-errors": "vite-node scripts/test-migrations-error-classifier-contract.mjs",
  "test:migrations-routes": "vite-node scripts/test-migrations-routes.mjs",
  "test:migrations-state": "vitest run src/lib/stores/migrations"
}
```

## Cross-domain schema-save payload contract

The save-change flow is shared by schema editor, table designer/settings, AI SQL generation, and manual migration creation. The modal never invents SQL or schema metadata; caller domains provide backend-authored payloads.

### Invoking actions

| Caller/domain                    | Actions that invoke save-as-migration                                                                    | Payload source                                                                                | Calls validate?                | Calls simulateSeries?                                                                    | Create behavior                                                                                                                 | Post-create refresh                                                            |
| -------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Schema editor                    | Create/alter/drop schema objects when user chooses save as migration or backend requires migration mode. | Schema API mutation preview/apply response with SQL and schema-change metadata.               | Yes, always for generated SQL. | Optional when affected object metadata or projected state is present/needed for preview. | Create migration immediately through migration API or schema API migration mode, depending on backend route for that operation. | Refresh schema state, pending changes, timeline, and schema epoch if returned. |
| Table schema settings            | Rename table, change comment, drop table, and future table-level DDL operations.                         | Table/schema mutation response and existing table context.                                    | Yes.                           | Optional for destructive/drop flows.                                                     | Prefer shared modal; remove inline migration-label duplicate controls.                                                          | Refresh table schema, table overview pending changes, timeline.                |
| Table designer/Add column drawer | Add column and future column/index/constraint mutations.                                                 | Drawer form converted to backend schema-change preview response.                              | Yes.                           | Optional for complex dependency changes.                                                 | Shared modal calls typed create/save callback.                                                                                  | Refresh table schema and timeline.                                             |
| AI SQL generation                | User accepts generated SQL as migration.                                                                 | AI task result SQL plus AI metadata and affected objects if backend supplies them.            | Yes.                           | Optional; recommended before showing confidence-sensitive apply path.                    | Create migration as `generated_by: "ai"`.                                                                                       | Refresh timeline and AI task state.                                            |
| Manual migration page/modal      | User writes SQL directly.                                                                                | User input, not backend-generated; affected objects may be absent until backend derives them. | Yes, before create.            | Optional explicit “simulate” action, not automatic on every keystroke.                   | Create migration as `generated_by: "manual"`.                                                                                   | Refresh timeline and detail page.                                              |
| Schema history diff              | User creates migration from diff SQL.                                                                    | History diff result SQL.                                                                      | Yes.                           | Optional before create.                                                                  | Create migration as `generated_by: "diff"` when supported by frontend type.                                                     | Refresh timeline.                                                              |

### Payload shape passed to `MigrationSaveChangeModal`

```ts
export type MigrationSaveChangeSource =
  | "schema_editor"
  | "table_designer"
  | "table_settings"
  | "ai_sql"
  | "manual"
  | "history_diff";

export interface MigrationSaveChangePayload {
  source: MigrationSaveChangeSource;
  workspaceSlug: string;
  connectionId: string;
  tableName?: string | null;
  title: string;
  changeSummary: string;
  generatedSql: string;
  generatedDownSql?: string | null;
  suggestedLabel?: string | null;
  generatedBy: MigrationCreateGeneratedBy;
  affectedObjects: MigrationAffectedObject[];
  schemaEpoch?: number | null;
  schemaChecksum?: string | null;
  activeSeriesId?: string | null;
  requestedSeriesId?: string | null;
  allowSeriesSelection: boolean;
  requiresSimulation?: boolean;
  simulationRequest?: MigrationSimulationRequest;
  callerRefresh: MigrationSaveRefreshTarget[];
  callerMetadata: Record<string, unknown>;
}

export type MigrationSaveRefreshTarget =
  | "schema"
  | "table_schema"
  | "table_overview"
  | "pending_changes"
  | "timeline"
  | "migration_detail"
  | "schema_epoch"
  | "ai_task";
```

### Series handling

- If the backend create route remains active-series-only, `activeSeriesId` is display-only and `requestedSeriesId` is ignored/not sent.
- If a future backend contract adds `series_id` to create, the modal may enable `allowSeriesSelection`, but archived/merged/abandoned series remain disabled.
- The series selector must show archived series only when the caller explicitly requests `includeArchived`, and archived series are read-only targets.
- When active series changes while the modal is open, show stale-series warning and require refresh before submit.

### Validate versus simulate

- `validate` is required before create for every source.
- `simulateSeries` is optional and used for preview/confidence, not authorization.
- `simulateSeries` should be called when `requiresSimulation` is true, when user clicks “Preview projected impact”, or when destructive/table-wide changes need dependency visualization.
- Failed simulation does not replace validation errors; it produces projection warnings/blockers in the modal.

### Draft versus immediate create

- Current implementation target is immediate create: submit creates a pending migration record.
- Do not create client-only migration drafts.
- If draft support is later added to the backend, it must be a documented migration route and a new explicit state, not local storage.

### Post-create refresh contract

After successful create, caller must perform refreshes declared by `callerRefresh`:

| Refresh target     | Required action                                                          |
| ------------------ | ------------------------------------------------------------------------ |
| `timeline`         | `migrationTimelineState.refresh()` or invalidate timeline route data.    |
| `migration_detail` | Open/load created migration detail when caller requests it.              |
| `schema`           | Refetch schema overview/list affected by the change.                     |
| `table_schema`     | Refetch selected table schema section.                                   |
| `table_overview`   | Refetch table pending migration summary.                                 |
| `pending_changes`  | Refetch pending schema-change banners.                                   |
| `schema_epoch`     | Feed returned epoch/checksum to schema epoch store or refetch if absent. |
| `ai_task`          | Mark AI task result as registered if AI flow provided task metadata.     |

## Dependency-ordered implementation task breakdown

Each task is atomic enough for an agent to execute and verify. Do not start a dependent task until its dependency is complete.

### Phase 0 — Drift guards and baseline audits

1. Add migration route coverage script that parses `src/docs/api/migrations.md` and asserts every browser-facing route is represented in `src/lib/api/engine/migrations.ts` or explicitly excluded as worker-only.
2. Add migration error-code coverage script that asserts every documented backend code maps to a frontend recovery bucket.
3. Add route manifest smoke script for planned migrations routes.
4. Add `test:migrations` package script wiring route, API, error, and state tests.

### Phase 1 — State foundations

5. Create `src/lib/stores/migrations/idempotency.svelte.ts` implementing `MigrationIdempotentSubmitGuard`.
6. Create shared migration error recovery map utility used by state modules and UI.
7. Create `migrationTimelineState` with list/conflicts/apply-status polling and disposal tests.
8. Create `migrationDetailState` with detail/export/conflict-diff/explain/suggest loading and abort tests.
9. Create `migrationApplyFlowState` with apply/apply-all/rollback/delete, idempotency, blocker storage, and duplicate-submit tests.

### Phase 2 — Core routes and reusable detail surfaces

10. Create `/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte` timeline route.
11. Create `MigrationDetailPanel` and deep-link `/migrations/[migrationId]/+page.svelte` using `migrationDetailState`.
12. Wire timeline row actions to detail/export/apply/rollback/delete modals through state modules.
13. Replace broken pending-change banner migration links with working timeline/detail routes.

### Phase 3 — Validation and save-as-migration primitives

14. Create `MigrationValidationPanel` with debounce, stale validation abort, and visible validation states.
15. Create `MigrationSeriesSelector` backed by `migrationSeriesState` read-only active-series mode.
16. Create `MigrationSaveChangeModal` using the cross-domain payload contract.
17. Replace schema editor save-as-migration entry point with `MigrationSaveChangeModal`.
18. Replace table settings inline migration label/save flows with `MigrationSaveChangeModal`.
19. Replace AddColumnDrawer `onSaveMigration` local flow with shared payload/modal flow.
20. Update schema history diff “create migration from SQL” flow to use shared payload/modal.

### Phase 4 — Apply blockers, conflicts, and approvals

21. Create `MigrationApplyBlockerPanel` using the error-code recovery matrix.
22. Create `MigrationConflictPanel` and wire conflict diff/explain/suggest/resolve/split flows.
23. Create `migrationApprovalState` and `MigrationApprovalWidget`.
24. Create `/migrations/approvals/+page.svelte` approval queue route.
25. Wire approval request/review/cancel/comment flows into apply blocker and detail panels.

### Phase 5 — Series and governance

26. Create `migrationSeriesState` list/tree/create/update/activate/archive/restore/compare/rebase/merge/simulate.
27. Create `/migrations/series/+page.svelte` with branch tree/list and operation panels.
28. Create governance policy/apply-window state modules.
29. Create `/settings/migrations/+page.svelte` for governance policy and apply windows.
30. Link outside-apply-window blockers to settings route for admins.

### Phase 6 — Promotion and admin surfaces

31. Create `migrationPromotionState` for environments and promotion run lifecycle.
32. Create `/w/[workspaceSlug]/migrations/promotion/+page.svelte` wizard.
33. Create audit/event state and `/migrations/audit/+page.svelte`.
34. Create notification outbox state and `/migrations/notifications/+page.svelte` for admin outbox only.
35. Create diagnostics state and `/migrations/diagnostics/+page.svelte`.

### Phase 7 — Final verification

36. Run `npm run check` and fix type errors.
37. Run `npm run lint` and fix formatting/lint issues.
38. Run `npm run test:migrations` and fix contract/state/route regressions.
39. Run full `npm test` if migration changes touch shared API, schema, tables, notifications, backups, or auth behavior.
40. Manually verify critical UI paths: create migration, save schema change as migration, apply blocker, approval request/review, conflict resolution, series switch, promotion drift/apply, audit retention.

## Final implementation readiness statement

After this blueprint and `migrations-capabilities-route-plan.md`, the migration domain has the planning artifacts needed to start full frontend implementation:

- Existing frontend route/file inventory is known.
- State module contracts are named and field/action-level.
- Shared component prop/event contracts are explicit.
- Error recovery is mapped from backend codes to UI states and recovery actions.
- Per-feature acceptance criteria cover loading, empty, success, validation, blocked, permission/read-only, stale, teardown, and tests.
- Test/check coverage is mapped by category and feature.
- Cross-domain schema-save payload ownership is explicit.
- Implementation tasks are ordered by dependency.
