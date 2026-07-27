# Remediation — prioritized, atomic tasks

Ordered by impact ÷ effort. Each task names the method(s), the file, and the acceptance check.
"Verify" tasks precede build tasks where a claim needs confirming against running code.

## P0 — restores a broken feature / prevents data-integrity confusion

1. **Wire schema-cache invalidation into apply/rollback/apply-all.**
   Files: `m/+page.svelte` (`runApply`, `rollbackOne`), `m/[migrationId]/+page.svelte` (apply, rollback).
   Add `await invalidate("app:connection")` after each success, alongside `load()`. Mirror the pattern at
   `m/governance:291`. ✅ Accept: applying a `CREATE TABLE` migration makes the new table appear in the
   schema/tables view without a manual reload. (Methods 8, 9, 11.)

2. **Build the approval-request entry point on the migration detail page.**
   Add: poll `approvalStatus`; render "Request Approval" when `status==="missing"` → `createApprovalRequest`
   (`{idempotency_key, reason, expires_at?, backup_id?, requested_reviewer_ids?}`, retain key for retry);
   gate Apply on `status==="approved"`; show reviewer progress `received/required`. File:
   `m/[migrationId]/+page.svelte`. ✅ Accept: a request created here appears in `m/approvals` and can be
   reviewed. (Methods 13, 14.)

## P1 — high-value safety nets & correctness

3. **Add "Simulate" to the series page** → `simulateSeries`. Show `projection_confidence` badge
   (green/amber/red), `simulation_errors`, `unsupported_sql_fragments`. Read-only. File: `m/series/+page.svelte`.
   ✅ Accept: clicking Simulate on a series with pending migrations renders a projected-schema summary.
   (Method 59. Optionally pair with a series-detail route reusing `getSeries` — method 51.)

4. **Poll/refresh promotion runs** → `getPromotionRun`. After each promotion step, and on an interval while
   `status ∈ {drift_checking, applying}`, refetch and re-render. Wire `PROMOTION_DRIFT_STALE` recovery to
   re-run drift-check. File: `m/promotion/+page.svelte`. ✅ Accept: an async promotion status advances in the
   UI without a manual reload. (Method 43; see [[promotion-run-state-machine]].)

5. **Distinguish AI failure codes in explain-conflicts** (429/503/413/502) with the doc's messages; expose
   the `use_thinking_model` toggle. File: `m/[migrationId]/+page.svelte` (`loadExplanation`). ✅ Accept:
   quota-exhausted shows a distinct "try later" message, not the generic toast. (Method 62.)

6. **Handle `SERIES_LIMIT_REACHED`** in series creation: branch on `classifyFailure(r) === "series_limit_reached"`
   → "branch limit reached, archive or merge first." File: `m/series/+page.svelte` (`createSeries`). ✅ Accept:
   creating the 201st live series shows the guided message. (Method 50.)

## P2 — half-features & cross-domain polish

7. **Replace the free-text `backup_id` box with a backups picker** in the apply handshake — list recent
   backups from the backups domain, honor `backup_freshness_minutes` from the effective policy. Files:
   `m/+page.svelte`, `m/[migrationId]/+page.svelte`, integrates `backups` API. (Cross-domain #2.)

8. **Add retention controls** to force-audits and the event log → `updateForceAuditRetention`,
   `updateEventRetention` (hold toggle + reason). Files: `m/governance/+page.svelte`, event view.
   (Methods 25, 27.)

9. **Build a connection-wide governance event log** view (hash-chained, `event_type`/`actor_id` filters,
   surface `redacted_fields`) — promotes `listEvents` from partial to full use. New view under `m/`.
   (Method 26.)

10. **Add a "Split for review" action** (labeled groups) → dedicated `split()`, distinct from conflict-path
    resolve-split. File: `m/[migrationId]/+page.svelte`. (Method 63.)

11. **Surface `activateSeries` warnings** and confirm `applyPromotionRun` sends confirm/backup/epoch fields
    for destructive promotions. Files: `m/series/+page.svelte`, `m/promotion/+page.svelte`. (Methods 53, 45.)

## P3 — decisions (not code yet)

12. **Notification-outbox plane decision.** Either (a) build an admin delivery dashboard
    (`listNotifications` + `retry`/`dead-letter`/`cancel`/`dispatch`), or (b) remove worker-plane methods
    (`claim`, `markNotificationSent`, `markNotificationFailed`) from the browser client. First confirm
    whether end-user migration notifications already arrive via **platform notifications**
    (`src/lib/api/platform/notifications.ts`) — if so, prefer (b). (Methods 30–37; cross-domain #4.)

13. **Pubsub liveness decision.** Evaluate subscribing to migration WS events (`migration_applied`,
    `migration_rolled_back`, `migration_promotion_drift_checked`) via `pubsub.ts` to replace/augment the 5s
    `applyStatus` poll and gain cross-actor liveness. (Cross-domain #5.)

## P4 — build only if a real use case appears

14. **Admin rollout diagnostics panel** → `diagnostics`. Pass/warning cards + `total_findings`.
    Nice-to-have; no user is currently asking for it. (Method 60.)

---

## Verification checklist (run against live code before closing the audit)

- [ ] Rollback button is **admin**-gated (doc authz matrix says admin; apply is editor).
- [ ] `updateGovernancePolicy` handles `OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH` (refetch + re-apply prompt).
- [ ] Confirm no other route module re-implements a migrations call outside `MigrationsApi`.
- [ ] Confirm platform-notifications vs migration-outbox delivery plane (task 12 dependency).
