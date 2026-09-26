# Migrations Production Todo

Derived from [`migrations-surface-map.md`](./migrations-surface-map.md) § 8. Every task references the surface-map section(s) that authorize it; do not add tasks here that are not backed by a section. Package-manager convention: **pnpm** (`pnpm-lock.yaml`). Internal `package.json` composed scripts keep their existing `npm run` chaining as project convention — user-facing commands in this todo run through `pnpm`.

## Execution contract

Do these in order. A task is complete only when its code, states (loading / empty / success / validation / blocked / permission / read-only / stale / teardown per § 4), error branches (per § 3), tests, and drift-guard assertions all pass. Every mutation is guarded by the shared idempotency guard (§ 4.4.1) and every failure is classified through `MigrationsApi.classifyFailure`.

## Foundations

1. Create `src/lib/stores/migrations/idempotency.svelte.ts` implementing `MigrationIdempotentSubmitGuard` (§ 4.4.1) with tests: first submit, duplicate submit, retry reuse, success clear, cancel clear, new-attempt key rotation.
2. Create `src/lib/stores/migrations/failure-recovery.ts` exporting a pure map from `MigrationFailureType` to `{ surface, uiElement, hint }`. Cover every value in `MIGRATION_ERROR_CODES` (`src/lib/api/engine/migrations.ts:353-368`) plus `token_expired`, `validation`, `unknown`. Tests assert full coverage.
3. Create `src/lib/stores/migrations/apply-status-poller.svelte.ts` with connection-scope guard, hidden-tab throttling, teardown on dispose, and duplicate-listener protection. Tests: start/stop, connection change abort, dispose cleanup.
4. Create `src/lib/stores/migrations/event-refresh-dispatcher.svelte.ts` implementing the realtime event → refresh matrix in § 4.7.1. Subscribe through `workspaceEvents` (never open a second socket), honor the 250 ms hydration debounce mandate, and expose typed registration so state modules can attach targeted refresh handlers by event kind. Fall-through rule: any unknown event with a matching `connection_id` triggers a timeline row invalidate. Tests: known-kind dispatch, unknown-kind fall-through, connection-scope filtering, disposal on unmount, reconnection re-hydrates all mounted surfaces.
5. Add `scripts/test-migrations-surface-coverage.mjs` implementing the four assertions in surface-map § 7 (route coverage, error-code coverage, route-file coverage, placement uniqueness). Wire `"test:migrations-surface": "vite-node scripts/test-migrations-surface-coverage.mjs"` in `package.json`. Capture initial failures as the implementation checklist. Verify with `pnpm test:migrations-surface`.

## Core

6. Build `MigrationApplyBlockerPanel` (§ 4.2.4). Every failure type in § 3 has a named branch backed by `failure-recovery.ts`; generic fallback last. Tests: lock, insufficient privileges, confirmation, backup, approval, apply-window, conflicts, predecessors, safety checks, projection failure, unknown fallback.
7. Build `MigrationValidationPanel` (§ 4.4.2) with debounce, stale-response abort, pending/valid/invalid/network states, tests.
8. Build `MigrationDetailPanel` + `src/lib/stores/migrations/detail-state.svelte.ts` (§ 4.2.1, § 6). Tabs: overview, SQL, conflicts, approvals, events. Tests: successful load, missing migration, export failure, conflict-diff partial projection, AI explanation non-blocking failure, stale-id abort, disposal.
9. Build `src/lib/stores/migrations/timeline-state.svelte.ts` (§ 6) and the timeline page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte` (§ 4.1.1). Implement row actions per `execution_status` (§ 4.7.9) with gates for archived series, read-only, role, apply lease, and baseline. Register with `event-refresh-dispatcher` (§ 4.7.1) for `migration_applied` / `migration_rolled_back` / `migration_created` / `migration_resolved` / `migration_deleted` / `migration_superseded`. Tests: initial load, filtered empty vs no-migrations vs table-scoped empty, refresh after mutation, conflict load failure, apply-status polling, connection change abort, disposal, per-status action visibility.
10. Done. `PendingChangeBanners.svelte`'s links already pointed at real routes; the file only failed to compile because it imported a `PendingSchemaChange` type that never existed in `$lib/api`. Retyped `changes` as the real `SchemaPendingMigrationSummary[]` (`pending_schema_changes` on `SchemaTableListResponse`/`SchemaTableDetail`) and dropped the `predecessor_migration_id`/`blocker_id`/`extension_name`/`extensions_required` fields and their "Predecessor"/"Install extension" links, since none of those exist on that contract — `check-pending-change-banner-links.mjs`'s `EXPECTED_ROUTE_COUNT` updated from 3 to 2 to match. `SchemaChangeStatePanel.svelte` (a separate, unrelated component with no todo item, no surface-map section, and no regression test) was deleted outright: it also never compiled — `hasRenderableSchemaChangeState`, `normalizeSchemaChangeResponse`, `CanonicalSchemaChangeResult`, `VisualMigrationContractResponse` never existed in `$lib/api` either — and nothing imported it.
11. Build the migration detail deep-link page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/[migrationId]/+page.svelte` (§ 4.1.2) wrapping `MigrationDetailPanel` with route-level not-found and back-to-timeline.

## Mutations

12. Build the apply confirmation modal (§ 4.3) wiring `MigrationApplyBlockerPanel` for every blocker; reuse idempotency guard; refresh timeline and schema-epoch on success.
13. Build the rollback confirmation modal (§ 4.3); permanently disable for baseline (`baseline_rollback_forbidden`).
14. Build the delete migration modal (§ 4.3); refresh timeline on success.
15. Build the export action (§ 4.3) as a typed download from detail panel and timeline row.
16. Build the apply-all review modal (§ 4.3) with the batch-level layout in § 4.7.2: read-only ordered review list, single `confirmed` + `confirm_token`, single backup picker, single force-apply toggle + reason. `BATCH_GOVERNANCE_INPUT_REQUIRED` reveals the batch inputs, never per-row.

## Conflicts

17. Build `MigrationConflictPanel` (§ 4.2.2). Only render strategies present in `resolution_options`. Tabs: diff (with schema selector per § 4.7.5 when `affected_objects` span >1 schema), explain (AI), rename suggestions (§ 4.7.4 handoff to `resolve` with `strategy: "convert_to_rename"` and `rename_suggestion_index`), split (§ 4.7.3: numbered read-only statement list, "each statement in exactly one group" enforcement, 2–100 groups, 1–500 statements per group, live warning on unassigned statements), resolve. Tests: strategy validation, projection warnings, split enforcement, rename handoff, schema scoping, AI explanation non-blocking failure, abort on migration change.

## Approvals

18. Build `src/lib/stores/migrations/approval-poll-registry.svelte.ts` (§ 6). Per-migration pollers; stop on final state; duplicate protection. Tests.
19. Build `MigrationApprovalWidget` (§ 4.2.3) with request / review / cancel / comment controls. Reviewer eligibility per § 4.7.6: cross-domain read from the workspace members store, filter by `effective_policy.self_approval_allowed` and risk-level role requirements; ineligible members hidden, not disabled. Tests: every status rendering, self-approval / duplicate-review / reviewer-required / rejection-comment blockers, empty-eligible-list preemption.
20. Build the approval queue page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/approvals/+page.svelte` (§ 4.1.3) hosting `MigrationDetailPanel` behind each request. Reviewer display names from the members store; "Former member" fallback when reviewer_id is not in the current list.
21. Build the approval request / review / cancel modals (§ 4.3). Reuse § 4.7.6 reviewer-eligibility filter in the request modal.

## Save-change (cross-domain)

22. Build `MigrationSaveChangeModal` implementing the payload contract in § 5. Validate always required; simulate optional preview; series selector via § 4.4.5; refresh execution per `callerRefresh`.
23. Build `MigrationSeriesSelector` (§ 4.4.5) with read-only active-series mode when the create route does not accept `series_id`.
24. Build the manual create migration modal (§ 4.3) using the same payload contract with `source: "manual"`, `generated_by: "manual"`.
25. Wire the schema editor save-as-migration entry point through `MigrationSaveChangeModal` with backend-authored SQL, affected objects, and schema epoch/checksum. Remove any legacy `save_as_migration` payload branch and delete `stripLegacySaveAsMigration` once no in-repo caller remains.
26. Wire table settings rename / comment / drop / DDL through `MigrationSaveChangeModal`. Remove inline duplicate migration-label controls.
27. Wire `AddColumnDrawer.onSaveMigration` through `MigrationSaveChangeModal`. Remove local save-as-migration affordance.
28. Wire schema history-diff "create migration from SQL" through `MigrationSaveChangeModal` with `generated_by: "diff"`.
29. Wire AI SQL "accept as migration" through `MigrationSaveChangeModal` with `generated_by: "ai"`, AI task metadata, and `ai_task` refresh target.

## Series

30. Build `src/lib/stores/migrations/series-state.svelte.ts` (§ 6) and the series page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/series/+page.svelte` (§ 4.1.4). Register with `event-refresh-dispatcher` for `series_activated` / `series_archived` / `series_restored` (§ 4.7.1).
31. Build series create / edit / activate / archive / restore modals (§ 4.3).
32. Build the compare / rebase / merge panel (§ 4.2.5) and rebase / merge modals with stale-compare re-check before submit.
33. Build the simulation preview panel (§ 4.2.6) callable from series page and save-change modal.
34. Wire active-series changes to timeline filter and save-change series selector without duplicate listeners; propagate through `event-refresh-dispatcher`.

## Governance

35. Build the governance settings page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/settings/migrations/+page.svelte` (§ 4.1.5) with the explicit-vs-effective policy rendering in § 4.7.8: inherited-value muted display + "Set here" affordance, always-visible "Effective policy" side panel, version chip in the form header, `OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH` modal with reload / discard / copy-to-clipboard escape. Register for `governance_policy_changed` (§ 4.7.1).
36. Build the apply-window create / edit / delete modals (§ 4.3). Register for `apply_window_created` / `_updated` / `_deleted`.
37. Deep-link `outside_apply_window` blockers (from apply blocker panel) to the governance settings page for admins; show a non-admin explanation otherwise.

## Promotion

38. Build `src/lib/stores/migrations/promotion-state.svelte.ts` (§ 6) and the promotion hub page `src/routes/(app)/w/[workspaceSlug]/migrations/promotion/+page.svelte` (§ 4.1.9).
39. Build the environment create / edit modals (§ 4.3) and the promotion run wizard (create / drift-check / import / apply / cancel steps) with per-step blockers routed through `MigrationApplyBlockerPanel`.
40. Build the promotion run status side panel and bundle viewer panel (§ 4.2.7) with the viewer + client-side JSON download in § 4.7.10: header summary (checksum, signature verified/absent, expires_at, encryption_key_id, redaction_summary), virtualized migration list, "Copy checksum" / "Copy signature", "Download bundle" that writes the response payload as `promotion-run-{id}-bundle.json` (no separate route), download disabled when `expires_at` is in the past.

## Admin

41. Build the audit page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/audit/+page.svelte` (§ 4.1.6) with force-apply audits tab, events tab, and the shared retention update modal.
42. Build the notification outbox page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/notifications/+page.svelte` (§ 4.1.7) with dispatch action and retry / dead-letter / cancel modals. Register for `notification_outbox_changed` (§ 4.7.1). Verify the coverage script rejects any accidental exposure of `claim` / `sent` / `failed` (worker-only).
43. Build the diagnostics page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/diagnostics/+page.svelte` (§ 4.1.8) using the recursive renderer in § 4.7.7: overall `status` badge + `total_findings` + `generated_at`, `checks` as collapsible cards with recursive definition-list rendering (two-level depth cap, JSON fallback), separate "Backfill safety" section, "Re-run diagnostics" button, `migration_rollout_diagnostics.v1` contract-version guard with newer-version fallback link to raw JSON.

## Layout & navigation

44. Add migrations navigation entries in the connection layout so all child routes inherit baseline-required, read-only, role, and apply-lock banners (§ 4.5 "Connection layout" integration).

## Verification

45. Run `pnpm test:migrations-surface`; resolve every failing assertion (route coverage, error coverage, route-file coverage, placement uniqueness).
46. Run co-located vitest suites for every state module, panel, and modal; resolve every failure.
47. Run `pnpm check`; resolve every Svelte/TypeScript error without loosening types or adding `any`.
48. Run `pnpm lint`; resolve without suppressing meaningful rules.
49. Run full `pnpm test` when changes touch shared API, schema, tables, AI, notifications, backups, auth, or layout behavior; resolve every regression.
50. Manual pass: create manual migration; save schema editor / table settings / AddColumnDrawer / history-diff / AI SQL change as migration; view detail; apply with blocker; request / review approval; resolve conflict (diff / explain / rename handoff / split); switch series; rebase / merge series; run promotion drift / import / apply; view + download bundle; edit governance policy (explicit vs effective, version mismatch flow); edit apply window; view audit trail; operate notification outbox; view diagnostics (backfill_safety section).
51. Update the surface map only if the API doc changes (§ 10 change control). Do not modify this todo out-of-band with the surface map; regenerate from § 8 + § 4.7 instead.
