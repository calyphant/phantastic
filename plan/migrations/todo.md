# Migrations Production Todo

Derived from [`migrations-surface-map.md`](./migrations-surface-map.md) § 8. Every task references the section that authorizes it. Do not add tasks here that are not backed by a surface-map section.

## Execution contract

Do these in order. A task is complete only when its code, states (loading / empty / success / validation / blocked / permission / read-only / stale / teardown per § 4), error branches (per § 3), tests, and drift-guard assertions all pass. Every mutation is guarded by the shared idempotency guard (§ 4.4.1) and every failure is classified through `MigrationsApi.classifyFailure`.

## Foundations

1. Create `src/lib/stores/migrations/idempotency.svelte.ts` implementing `MigrationIdempotentSubmitGuard` (§ 4.4.1) with tests: first submit, duplicate submit, retry reuse, success clear, cancel clear, new-attempt key rotation.
2. Create `src/lib/stores/migrations/failure-recovery.ts` exporting a pure map from `MigrationFailureType` to `{ surface, uiElement, hint }`. Cover every value in `MIGRATION_ERROR_CODES` (`src/lib/api/engine/migrations.ts:353-368`) plus `token_expired`, `validation`, `unknown`. Tests assert full coverage.
3. Create `src/lib/stores/migrations/apply-status-poller.svelte.ts` with connection-scope guard, hidden-tab throttling, teardown on dispose, and duplicate-listener protection. Tests: start/stop, connection change abort, dispose cleanup.
4. Add `scripts/test-migrations-surface-coverage.mjs` implementing the four assertions in surface-map § 7 (route coverage, error-code coverage, route-file coverage, placement uniqueness). Wire `"test:migrations-surface": "vite-node scripts/test-migrations-surface-coverage.mjs"` in `package.json`. Capture initial failures as the implementation checklist.

## Core

5. Build `MigrationApplyBlockerPanel` (surface-map § 4.2.4). Every failure type in § 3 has a named branch backed by `failure-recovery.ts`. Tests: lock, insufficient privileges, confirmation, backup, approval, apply-window, conflicts, predecessors, safety checks, projection failure, unknown fallback.
6. Build `MigrationValidationPanel` (§ 4.4.2) with debounce, stale-response abort, pending/valid/invalid/network states, tests.
7. Build `MigrationDetailPanel` + `src/lib/stores/migrations/detail-state.svelte.ts` (§ 4.2.1, § 6). Tabs: overview, SQL, conflicts, approvals, events. Tests: successful load, missing migration, export failure, conflict-diff partial projection, AI explanation non-blocking failure, stale-id abort, disposal.
8. Build `src/lib/stores/migrations/timeline-state.svelte.ts` (§ 6) and the timeline page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte` (§ 4.1.1). Tests: initial load, filtered empty vs no-migrations vs table-scoped empty, refresh after mutation, conflict load failure, apply-status polling, connection change abort, disposal.
9. Fix `PendingChangeBanners.svelte` links to point at real timeline / detail routes; add a route/link regression check.
10. Build the migration detail deep-link page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/[migrationId]/+page.svelte` (§ 4.1.2) wrapping `MigrationDetailPanel` with route-level not-found and back-to-timeline.

## Mutations

11. Build the apply confirmation modal (§ 4.3) wiring `MigrationApplyBlockerPanel` for every blocker; reuse idempotency guard; refresh timeline and schema-epoch on success.
12. Build the rollback confirmation modal (§ 4.3); permanently disable for baseline (`baseline_rollback_forbidden`).
13. Build the delete migration modal (§ 4.3); refresh timeline on success.
14. Build the export action wiring (§ 4.3) as a typed download from detail panel and timeline row.
15. Build the apply-all review modal (§ 4.3) with per-item confirmation/backup/approval inputs for `batch_governance_input_required`.

## Conflicts

16. Build `MigrationConflictPanel` (§ 4.2.2). Only render strategies present in `resolution_options`. Tabs: diff, explain (AI), rename suggestions, split, resolve. Tests: strategy validation, projection warnings, split statement-index submission, rename suggestion flow, AI explanation non-blocking failure, abort on migration change.

## Approvals

17. Build `src/lib/stores/migrations/approval-poll-registry.svelte.ts` (§ 6). Per-migration pollers; stop on final state; duplicate protection. Tests.
18. Build `MigrationApprovalWidget` (§ 4.2.3) with request / review / cancel / comment controls. Tests: every status rendering, self-approval / duplicate-review / reviewer-required / rejection-comment blockers.
19. Build the approval queue page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/approvals/+page.svelte` (§ 4.1.3) hosting `MigrationDetailPanel` behind each request.
20. Build the approval request / review / cancel modals (§ 4.3).

## Save-change (cross-domain)

21. Build `MigrationSaveChangeModal` implementing the payload contract in § 5. Validate always required; simulate optional preview; series selector via § 4.4.5; refresh execution per `callerRefresh`.
22. Build `MigrationSeriesSelector` (§ 4.4.5) with read-only active-series mode when the create route does not accept `series_id`.
23. Build the manual create migration modal (§ 4.3) using the same payload contract with `source: "manual"`, `generated_by: "manual"`.
24. Wire the schema editor save-as-migration entry point through `MigrationSaveChangeModal` with backend-authored SQL, affected objects, and schema epoch/checksum. Remove any legacy `save_as_migration` payload branch and delete `stripLegacySaveAsMigration` once no in-repo caller remains.
25. Wire table settings rename / comment / drop / DDL through `MigrationSaveChangeModal`. Remove inline duplicate migration-label controls.
26. Wire `AddColumnDrawer.onSaveMigration` through `MigrationSaveChangeModal`. Remove local save-as-migration affordance.
27. Wire schema history-diff "create migration from SQL" through `MigrationSaveChangeModal` with `generated_by: "diff"`.
28. Wire AI SQL "accept as migration" through `MigrationSaveChangeModal` with `generated_by: "ai"`, AI task metadata, and `ai_task` refresh target.

## Series

29. Build `src/lib/stores/migrations/series-state.svelte.ts` (§ 6) and the series page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/series/+page.svelte` (§ 4.1.4).
30. Build series create / edit / activate / archive / restore modals (§ 4.3).
31. Build the compare / rebase / merge panel (§ 4.2.5) and rebase / merge modals with stale-compare re-check before submit.
32. Build the simulation preview panel (§ 4.2.6) callable from series page and save-change modal.
33. Wire active-series changes to timeline filter and save-change series selector without duplicate listeners.

## Governance

34. Build the governance settings page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/settings/migrations/+page.svelte` (§ 4.1.5) with effective policy preview, version-mismatch recovery, apply-window table.
35. Build the apply-window create / edit / delete modals (§ 4.3).
36. Deep-link `outside_apply_window` blockers (from apply blocker panel) to the governance settings page for admins; show a non-admin explanation otherwise.

## Promotion

37. Build `src/lib/stores/migrations/promotion-state.svelte.ts` (§ 6) and the promotion hub page `src/routes/(app)/w/[workspaceSlug]/migrations/promotion/+page.svelte` (§ 4.1.9).
38. Build the environment create / edit modals (§ 4.3) and the promotion run wizard (create / drift-check / import / apply / cancel steps) with per-step blockers routed through `MigrationApplyBlockerPanel`.
39. Build the promotion run status side panel and bundle viewer panel (§ 4.2.7).

## Admin

40. Build the audit page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/audit/+page.svelte` (§ 4.1.6) with force-apply audits tab, events tab, and the shared retention update modal.
41. Build the notification outbox page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/notifications/+page.svelte` (§ 4.1.7) with dispatch action and retry / dead-letter / cancel modals. Confirm the coverage script rejects any accidental exposure of `claim` / `sent` / `failed` (worker-only).
42. Build the diagnostics page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/diagnostics/+page.svelte` (§ 4.1.8) reading `status`, `total_findings`, `checks`, `backfill_safety`.

## Layout & navigation

43. Add migrations navigation entries in the connection layout so all child routes inherit baseline-required, read-only, role, and apply-lock banners (§ 4.5 "Connection layout" integration).

## Verification

44. Run `npm run test:migrations-surface`; resolve every failing assertion (route coverage, error coverage, route-file coverage, placement uniqueness).
45. Run co-located vitest suites for every state module, panel, and modal; resolve every failure.
46. Run `npm run check`; resolve every Svelte/TypeScript error without loosening types or adding `any`.
47. Run `npm run lint`; resolve without suppressing meaningful rules.
48. Run full `npm test` when changes touch shared API, schema, tables, AI, notifications, backups, auth, or layout behavior; resolve every regression.
49. Manual pass: create manual migration; save schema editor / table settings / AddColumnDrawer / history-diff / AI SQL change as migration; view detail; apply with blocker; request / review approval; resolve conflict; switch series; rebase / merge series; run promotion drift / import / apply; edit governance policy and apply window; view audit trail; operate notification outbox; view diagnostics.
50. Update the surface map only if the API doc changes (§ 10 change control). Do not modify this todo out-of-band with the surface map; regenerate from § 8 instead.
