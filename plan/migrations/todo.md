# Migrations Production Implementation Todo

Source plans: `plan/migrations/migrations-capabilities-route-plan.md` and `plan/migrations/migrations-implementation-blueprint.md`.

## Execution contract

Implement these tasks sequentially. Do not skip ahead, do not leave placeholders, and do not mark a task complete until its code, UI states, error recovery, permissions, cleanup, and tests/checks are complete. Every mutation must be typed, idempotent where the backend contract requires it, duplicate-submit guarded, blocker-aware, and followed by a backend-authoritative refresh.

## Phase 0 — Baseline contract guards

1. Add `scripts/test-migrations-domain-contract.mjs` to parse `src/docs/api/migrations.md`, enumerate browser-facing migration routes, assert each route has a matching method/path/body/status expectation in `src/lib/api/engine/migrations.ts`, and explicitly exclude only worker-internal notification claim/sent/failed routes.
2. Add `scripts/test-migrations-error-classifier-contract.mjs` to parse documented migration backend error codes and assert every code maps to a typed frontend recovery bucket used by migration state/UI.
3. Add `scripts/test-migrations-routes.mjs` to assert every planned migration route file exists under canonical SvelteKit params `[workspaceSlug]` and `[connectionId]` and no legacy `[connId]` migration route remains.
4. Add package scripts `test:migrations`, `test:migrations-domain`, `test:migrations-errors`, `test:migrations-routes`, and `test:migrations-state` with the commands defined in the blueprint.
5. Run the three new migration contract/route scripts, capture the initial failures as implementation targets, and keep the scripts committed before adding feature code.

## Phase 1 — API/type tightening and shared utilities

6. Audit `src/lib/api/engine/migrations.ts` against `src/docs/api/migrations.md` and add or correct typed methods for every browser-facing timeline, status, validation, conflict, CRUD, apply, rollback, apply-all, export, approval, apply-window, audit/event, governance, notification-admin, environment, promotion, series, diagnostics, conflict-diff, AI explanation, split, and rename-suggestion route.
7. Remove any migration API caller/type that still sends or exposes `save_as_migration`; use the backend `apply_mode` contract at the narrow API boundary and delete `stripLegacySaveAsMigration` once no in-repo caller remains.
8. Add complete migration request/response and list parameter types in `src/lib/api/types.ts` for every route touched by task 6, with no `any` and no optional UI-required fields.
9. Add a shared typed migration failure/recovery utility under `src/lib/stores/migrations/` that wraps `MigrationsApi.classifyFailure`, covers every documented backend code, and exposes route-ready recovery metadata.
10. Add `src/lib/stores/migrations/idempotency.svelte.ts` implementing `MigrationIdempotentSubmitGuard` with one key per user attempt, retry-key reuse, success/cancel clearing, and duplicate-submit blocking.
11. Add tests for the idempotency guard covering first submit, duplicate submit, retry reuse, success clear, cancel clear, and new-attempt key rotation.

## Phase 2 — State foundations

12. Create shared migration state context/types under `src/lib/stores/migrations/` for `workspaceSlug`, `connectionId`, token access, async state, disposable state, API failures, and backend blocker detail.
13. Create `migrationTimelineState` with list loading, filters, empty reasons, conflicts loading, apply-status loading, apply-status polling, selected migration state, local replace/remove helpers, abort handling, and disposal.
14. Add timeline state tests for initial load, filtered empty versus no migrations, table-scoped empty, refresh after mutation, conflict load failure, apply-status lock polling, connection change abort, and disposal cleanup.
15. Create `migrationDetailState` with detail load, refresh, export, conflict diff, conflict explanation, rename suggestions, selected tab, not-found state, per-load errors, abort-on-migration-change, clear, and disposal.
16. Add detail state tests for successful detail load, missing migration, export failure, conflict diff partial projection, AI explanation non-blocking failure, stale migration switch abort, and disposal cleanup.
17. Create `migrationApplyFlowState` with apply, apply-all, rollback, delete, confirmation token, backup selection, force apply reason, idempotency, pending action, backend blocker storage, unknown-outcome refresh signal, and reset/dispose behavior.
18. Add apply-flow tests for duplicate-submit blocking, retry key reuse, blocker classification, confirmation-required flow, backup-required flow, force-reason validation, delete refresh, unknown outcome after submitted navigation, and reset clearing.
19. Create `migrationSeriesState` with list, tree, active marker, selection, create, update, activate, archive, restore, compare, rebase, merge, simulate, idempotency, operation locks, stale compare protection, and disposal.
20. Add series state tests for active-series refresh, archived read-only selection, operation lock contention, compare stale target refresh, rebase/merge duplicate prevention, simulation blocker visibility, and disposal cleanup.
21. Create `migrationApprovalState` with queue pagination, per-migration status, comments, request, review, cancel, comment, polling finalization, idempotency, duplicate prevention, and disposal.
22. Add approval state tests for queue filters, status polling stop on final state, self-approval blocker, duplicate-review blocker, rejection comment requirement, cancel flow, comment load, and disposal cleanup.
23. Create governance policy and apply-window state modules with load, update, create, edit, delete, version-mismatch recovery, timezone/risk validation, duplicate prevention, and disposal.
24. Add governance/apply-window state tests for policy save, version mismatch, window outside-time preview, delete missing window recovery, permission blockers, and disposal cleanup.
25. Create promotion state with environments, run creation, drift check, run reload, import, apply, cancel, bundle load, blocker storage, stale epoch/checksum recovery, and disposal.
26. Add promotion state tests for environment empty state, create-run validation, drift stale blocker, import invalid bundle, apply backup/confirmation blockers, cancel flow, and disposal cleanup.
27. Create audit/event, notification outbox, and diagnostics state modules with paginated loads, retention/action mutations, backend failure classification, duplicate prevention, and disposal.
28. Add admin state tests for audit retention version mismatch, event retention validation, notification dispatch/retry/dead-letter/cancel failures, diagnostics warning rendering data, and disposal cleanup.

## Phase 3 — Shared migration UI primitives

29. Create `MigrationValidationPanel` with debounced validation, abort-on-input-change, stale response discard, validating/success/warning/error states, backend blocker display, keyboard/focus-safe controls, and tests.
30. Create `MigrationSeriesSelector` backed by `migrationSeriesState` with active-series readout, optional series selection, archived read-only targets, active-series stale warning, refresh-before-submit requirement, and tests.
31. Create `MigrationSaveChangeModal` using the cross-domain payload contract, backend-authored SQL only, required validation-before-create, optional simulation, idempotent create, caller refresh targets, stale series/epoch blockers, all loading/empty/success/warning/error states, focus trap, focus return, and tests.
32. Create `MigrationApplyBlockerPanel` using the recovery matrix for lock contention, insufficient role/privileges, confirmation token, backup requirement, approval requirement, apply-window restriction, stale schema, conflict, unknown outcome, and generic fallback.
33. Create apply/rollback/delete/apply-all confirmation modals with disabled reasons, pending guards, blocker handoff, backup selection, force-apply reason validation, and tests.
34. Create `MigrationDetailPanel` with overview, SQL, conflicts, approvals, and events tabs; typed export action; not-found state; conflict diff loading; AI explanation non-blocking state; rename suggestions; and tests.
35. Create `MigrationConflictPanel` with conflict list, conflict diff, AI explanation, strategy selector, resolve flow, split flow, rename-suggestion flow, stale projection warning, permission gates, and tests.
36. Create `MigrationApprovalWidget` with required/received approvals, request/review/cancel/comment controls, pending status polling, reviewer disabled reasons, comments, and tests.
37. Create shared migration badges/callouts for status, risk, conflicts, approval state, apply lock, policy blocker, and read-only/permission states with accessibility labels and tests.

## Phase 4 — Core user routes

38. Create `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte` timeline route with load/refresh, filters, branch/table filters, empty states, apply-lock banner, conflict summary, row actions, permission/read-only gates, detail panel host, and route smoke coverage.
39. Create `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/[migrationId]/+page.svelte` deep-link detail route using `migrationDetailState`, not-found handling, back-to-timeline navigation, and route smoke coverage.
40. Wire timeline row actions to detail, export, apply, rollback, delete, and apply-all flows through state modules with no direct `fetch`, no duplicate submit, and refresh after each mutation.
41. Replace broken pending-change banner migration links with canonical timeline/detail routes and add a route/link regression check.
42. Create manual migration authoring entry point under the migrations route or modal host with SQL editor, label/down SQL fields, validation panel, series selector, create submit guard, generated_by `manual`, and tests.
43. Create table-scoped migration history surface in the table overview route using `migrationTimelineState` filtered by `table_name`, with empty/table-empty states and detail panel links.

## Phase 5 — Cross-domain save-as-migration wiring

44. Replace the schema editor save-as-migration entry point with `MigrationSaveChangeModal` using backend-authored schema preview/apply SQL, affected objects, schema epoch/checksum, caller refresh targets, and no client-invented SQL.
45. Replace table schema settings rename/comment/drop inline migration label/save flows with `MigrationSaveChangeModal`, remove duplicate local migration label controls, and refresh table schema, table overview, timeline, and schema epoch after create.
46. Replace AddColumnDrawer `onSaveMigration` local flow with the shared payload/modal flow, preserving drawer validation, pending guards, refreshes, and table schema/timeline updates.
47. Replace schema history diff “create migration from SQL” flow with the shared payload/modal flow using generated_by `diff`, validation-before-create, optional simulation, and timeline refresh.
48. Wire AI SQL accept-as-migration flow to the shared modal using generated_by `ai`, AI task metadata, validation, optional simulation, and AI task/timeline refresh.
49. Add cross-domain schema-save tests for schema editor, table settings, add-column drawer, history diff, AI SQL, and manual migration payload shapes and refresh targets.

## Phase 6 — Approval, conflict, and blocker workflows

50. Wire `MigrationApplyBlockerPanel` into timeline actions, detail actions, apply-all, and promotion apply flows so backend-declared blockers are visible and actionable.
51. Wire approval request/review/cancel/comment flows into the apply blocker panel and detail approval widget, including idempotency, reviewer permissions, polling, and comments.
52. Create `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/approvals/+page.svelte` approval queue route with filters, pagination, detail panel, reviewer actions, comments, loading/empty/error states, and smoke coverage.
53. Wire conflict summary and `MigrationConflictPanel` into detail and timeline conflict entry points with resolve, split, rename suggestion, AI explanation, stale projection handling, and route/component tests.
54. Add approval/conflict/blocker integration tests covering apply blocked by approval, approval granted then apply refresh, conflict diff partial projection, split conflict flow, rename suggestion flow, and insufficient-role states.

## Phase 7 — Series and governance routes

55. Create `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/series/+page.svelte` with branch tree/list, active marker, create/edit/activate/archive/restore modals, compare/rebase/merge panel, simulation preview, loading/empty/error states, permission gates, and smoke coverage.
56. Wire active-series changes to timeline filters and schema-save series selector refresh without stale state or duplicate listeners.
57. Create `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/settings/migrations/+page.svelte` with governance policy form, effective policy preview, version-mismatch recovery, apply-window table, create/edit/delete modals, timezone preview, risk-level selectors, loading/empty/error states, and smoke coverage.
58. Link outside-apply-window blockers to the settings migrations route for admins and show a non-admin explanation for users without settings access.
59. Add series/governance integration tests covering branch activation refresh, archived branch read-only behavior, rebase/merge lock blockers, policy save version mismatch, apply-window create/edit/delete, and blocker deep links.

## Phase 8 — Promotion and admin routes

60. Create `src/routes/(app)/w/[workspaceSlug]/migrations/promotion/+page.svelte` with environment selector, promotion run wizard, drift check, import/apply steps, cancel flow, bundle viewer, run status side panel, blockers, loading/empty/error states, permission gates, and smoke coverage.
61. Create `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/audit/+page.svelte` with force-apply audit table, event trail, retention edit modal, redacted payload viewer, admin gates, loading/empty/error states, and smoke coverage.
62. Create `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/notifications/+page.svelte` for admin notification outbox only, with list, dispatch, retry, dead-letter, cancel modals, worker-route exclusion preserved, loading/empty/error states, and smoke coverage.
63. Create `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/diagnostics/+page.svelte` with diagnostic summary, warning/error check accordions, retry, admin gates, loading/error states, and smoke coverage.
64. Wire migrations navigation entries and active/gated states in the connection layout so all child routes inherit baseline-required, read-only, role, and apply-lock banners.
65. Add promotion/admin integration tests covering environment absence, drift stale blocker, bundle missing, import invalid, apply backup/confirmation blocker, audit retention update, notification outbox actions, diagnostics warnings, and admin permission gates.

## Phase 9 — Accessibility, responsiveness, and UX hardening

66. Add component accessibility checks for every migration modal and panel: labelled fields, described disabled reasons, keyboard close, focus trap, focus return, heading hierarchy, and actionable error messages.
67. Add responsive layout checks or tests for timeline, detail panel, approvals, series, governance, promotion, audit, notifications, and diagnostics routes at narrow and desktop widths.
68. Verify every loading, refreshing, empty, success, warning, blocked, permission, read-only, stale, unknown-outcome, and error state is rendered for each migration surface.
69. Verify every lifecycle subscription, poller, timer, stream, and abort controller has connection/scope filtering, duplicate-listener protection, and teardown on destroy.
70. Verify every mutation path is protected against duplicate submit, stale state, read-only connections, insufficient role, backend blockers, and missing refresh after success.

## Phase 10 — Production validation and release readiness

71. Run `npm run test:migrations-domain` and resolve every missing/incorrect API route, body, status, and worker-only exclusion failure.
72. Run `npm run test:migrations-errors` and resolve every unmapped backend code or UI recovery bucket failure.
73. Run `npm run test:migrations-routes` and resolve every missing or incorrectly parameterized route file.
74. Run `npm run test:migrations-state` and resolve every state, idempotency, polling, abort, disposal, and blocker failure.
75. Run all migration component and route tests and resolve every interaction, permission, accessibility, and smoke failure.
76. Run `npm run check` and resolve every Svelte/TypeScript error without loosening types or adding `any`.
77. Run `npm run lint` and resolve every lint/format issue without suppressing meaningful rules.
78. Run full `npm test` when migration changes touch shared API, schema, tables, AI, notifications, backups, auth, or layout behavior, and resolve every regression.
79. Manually verify the critical production paths: create manual migration, save schema change as migration, save table/add-column change as migration, view migration detail, apply with blocker, request/review approval, resolve conflict, switch series, rebase/merge series, run promotion drift/import/apply, change governance/apply window, inspect audit/events, operate notification outbox, and view diagnostics.
80. Update route coverage documentation and this todo only if implementation discovers a contract change; otherwise leave the plan as the production readiness checklist and require all tasks to be complete before considering the migrations app done.
