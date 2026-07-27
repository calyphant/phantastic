# Method Matrix — every `MigrationsApi` method

One row per method. **Consumer** paths are relative to `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/`.
Verdict legend: ✓ USED · ◐ PARTIAL · ✗ UNUSED · ⚠ MISUSED.

`migrations/` is abbreviated `m/` below. Line refs are call sites at time of audit.

## Core lifecycle (12)

| # | Method | Endpoint | Min role | Consumer | Param fidelity | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `list` | `GET /{conn}` | viewer | `m/+page:125,150`, `schema/history-diff:104`, `tables/[t]/schema/activity:25` | `ListMigrationsParams` = `applied,limit,offset,table_name` — matches doc exactly. Three distinct use cases (timeline, applied-history diff, per-table activity). | ✓ (exemplary multi-use) |
| 2 | `applyStatus` | `GET /{conn}/apply-status` | viewer | `m/+page:127,165`, `m/[id]:122,135` | none | ✓ (polled @5s, doc says 2–5s) |
| 3 | `validate` | `POST /{conn}/validate` | viewer | `m/+page:196` | `{up_sql}` ✓ | ✓ (debounced on editor input, gates Create) |
| 4 | `conflicts` | `GET /{conn}/conflicts` | viewer | `m/+page:126` | none | ✓ |
| 5 | `create` | `POST /{conn}` | editor | `m/+page:209` | `{label,up_sql,down_sql?,generated_by:"manual"}` ✓ | ✓ |
| 6 | `get` | `GET /{conn}/{id}` | viewer | `m/[id]:121` | none | ✓ |
| 7 | `delete` | `DELETE /{conn}/{id}` | editor | `m/+page:328`, `m/[id]:246` | expects 204 ✓ | ✓ |
| 8 | `apply` | `POST /{conn}/{id}/apply` | editor | `m/+page:239`, `m/[id]:163` | full handshake: `idempotency_key,force_apply,force_reason,confirmed,confirm_token,backup_id` ✓ | ⚠ **no schema-cache invalidation** (see cross-domain #A) |
| 9 | `rollback` | `POST /{conn}/{id}/rollback` | admin* | `m/+page:313`, `m/[id]:207` | none | ⚠ **no schema-cache invalidation**; baseline-forbidden handled ✓ |
| 10 | `resolve` | `POST /{conn}/{id}/resolve` | editor | `m/[id]:326` | all strategies incl. `split_groups`, `rename_suggestion_index`, `target_migration_id` ✓ | ✓ |
| 11 | `applyAll` | `POST /{conn}/apply-all` | editor | `m/+page:258` | batch handshake ✓ | ⚠ **no schema-cache invalidation** |
| 12 | `export` | `GET /{conn}/{id}/export` | viewer | `m/[id]:225` | none | ✓ (blob download) |

> \* Doc authz matrix lists rollback under **admin**; apply under **editor**. UI gates both the same via role — verify the rollback button is admin-gated.

## Approval workflow (7)

| # | Method | Endpoint | Min role | Consumer | Verdict |
| --- | --- | --- | --- | --- | --- |
| 13 | `approvalStatus` | `GET /{conn}/{id}/approval-status` | viewer | **none** | ✗ **UNUSED — critical.** Detail page shows the static `migration.approval_status` string only; no per-migration status poll, no "Request Approval" CTA. |
| 14 | `createApprovalRequest` | `POST /{conn}/{id}/approval-requests` | editor | **none** | ✗ **UNUSED — critical.** No UI path creates an approval request. The review side (below) acts on requests that cannot be born. |
| 15 | `reviewApproval` | `POST /{conn}/{id}/approval-reviews` | admin | `m/approvals:113,132` | ✓ (approve/reject) |
| 16 | `cancelApproval` | `POST /{conn}/{id}/approval-cancel` | admin | `m/approvals:153` | ✓ |
| 17 | `addApprovalComment` | `POST /{conn}/{id}/approval-comments` | editor | `m/approvals:173` | ✓ |
| 18 | `listApprovalComments` | `GET /{conn}/{id}/approval-comments` | viewer | `m/approvals:97` | ✓ |
| 19 | `listConnectionApprovalRequests` | `GET /{conn}/approval-requests` | viewer | `m/approvals:68` | ✓ (approval dashboard) |

## Apply windows (4)

| # | Method | Endpoint | Min role | Consumer | Verdict |
| --- | --- | --- | --- | --- | --- |
| 20 | `listApplyWindows` | `GET /{conn}/apply-windows` | viewer | `m/governance:166` (`connection_scope:"all"`) | ✓ |
| 21 | `createApplyWindow` | `POST /{conn}/apply-windows` | admin | `m/governance:207` | ✓ |
| 22 | `updateApplyWindow` | `PATCH /{conn}/apply-windows/{w}` | admin | `m/governance:198` | ✓ |
| 23 | `deleteApplyWindow` | `DELETE /{conn}/apply-windows/{w}` | admin | `m/governance:236` (`confirm_delete`) | ✓ |

## Force-audits & governance events (4)

| # | Method | Endpoint | Min role | Consumer | Verdict |
| --- | --- | --- | --- | --- | --- |
| 24 | `listForceAudits` | `GET /{conn}/force-audits` | admin | `m/governance:261` | ✓ |
| 25 | `updateForceAuditRetention` | `PATCH /{conn}/force-audits/{a}/retention` | admin | **none** | ✗ UNUSED — audits visible, retention hold unmanageable. |
| 26 | `listEvents` | `GET /{conn}/events` | viewer | `m/[id]:347` (`migration_id` filter only) | ◐ PARTIAL — used only as per-migration activity; no connection-wide hash-chained compliance log view. |
| 27 | `updateEventRetention` | `PATCH /{conn}/events/{e}/retention` | admin | **none** | ✗ UNUSED. |

## Governance policy (2)

| # | Method | Endpoint | Min role | Consumer | Verdict |
| --- | --- | --- | --- | --- | --- |
| 28 | `getGovernancePolicy` | `GET /{conn}/governance-policy` | viewer | `m/governance:89` (`include_effective:true`) | ✓ |
| 29 | `updateGovernancePolicy` | `PUT /{conn}/governance-policy` | owner | `m/governance:129` | ✓ — verify `expected_version` optimistic-concurrency + `OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH` handling. |

## Notification outbox (8) — system/worker plane

| # | Method | Endpoint | Min role | Consumer | Verdict |
| --- | --- | --- | --- | --- | --- |
| 30 | `listNotifications` | `GET /{conn}/notifications` | admin | **none** | ✗ UNUSED |
| 31 | `dispatchNotifications` | `POST …/notifications/dispatch` | admin | **none** | ✗ UNUSED |
| 32 | `claimNotification` | `POST …/notifications/claim` | admin | **none** | ✗ UNUSED (doc: "not typically called from frontend") |
| 33 | `markNotificationSent` | `POST …/{n}/sent` | admin | **none** | ✗ UNUSED (worker) |
| 34 | `markNotificationFailed` | `POST …/{n}/failed` | admin | **none** | ✗ UNUSED (worker) |
| 35 | `retryNotification` | `POST …/{n}/retry` | admin | **none** | ✗ UNUSED |
| 36 | `deadLetterNotification` | `POST …/{n}/dead-letter` | admin | **none** | ✗ UNUSED |
| 37 | `cancelNotification` | `POST …/{n}/cancel` | admin | **none** | ✗ UNUSED |

> **Plane question.** 32–34 are explicitly worker-plane in the doc. 30–31, 35–37 are "admin dashboard" per the doc's frontend-intent. Decision needed: build an ops dashboard, or remove the worker-plane methods from the browser client (see findings-unused §D).

## Promotion environments & runs (10)

| # | Method | Endpoint | Min role | Consumer | Verdict |
| --- | --- | --- | --- | --- | --- |
| 38 | `listEnvironments` | `GET /environments` | viewer | `m/promotion:49` | ✓ |
| 39 | `createEnvironment` | `POST /environments` | admin | `m/promotion:87` | ✓ |
| 40 | `updateEnvironment` | `PATCH /environments/{e}` | admin | `m/promotion:80` | ✓ |
| 41 | `createPromotionRun` | `POST /{srcConn}/series/{s}/promotion-runs` | admin | `m/promotion:144` | ✓ |
| 42 | `runDriftCheck` | `POST /promotion-runs/{r}/drift-check` | admin | `m/promotion:168` | ✓ |
| 43 | `getPromotionRun` | `GET /promotion-runs/{r}` | viewer | **none** | ✗ UNUSED — no polling/detail refresh; blocks `PROMOTION_DRIFT_STALE` recovery. |
| 44 | `importPromotionRun` | `POST /promotion-runs/{r}/import` | admin | `m/promotion:187` | ✓ |
| 45 | `applyPromotionRun` | `POST /promotion-runs/{r}/apply` | admin | `m/promotion:201` | ◐ apply body only sends subset — verify `confirm_token`/`backup_id`/drift-epoch fields are wired for destructive promotions. |
| 46 | `cancelPromotionRun` | `POST /promotion-runs/{r}/cancel` | admin | `m/promotion:222` | ✓ |
| 47 | `getPromotionBundle` | `GET /promotion-runs/{r}/bundle` | viewer | `m/promotion:235` | ✓ |

## Series / branches (12)

| # | Method | Endpoint | Min role | Consumer | Verdict |
| --- | --- | --- | --- | --- | --- |
| 48 | `listSeries` | `GET /{conn}/series` | viewer | `m/promotion:114` (source picker) | ✓ (note: series page uses tree, not this) |
| 49 | `getSeriesTree` | `GET /{conn}/series/tree` | viewer | `m/series:86` (`limit:200`) | ✓ (limit pinned to cap per 2026-07-17 changelog) |
| 50 | `createSeries` | `POST /{conn}/series` | editor | `m/series:104` | ⚠ no `SERIES_LIMIT_REACHED` next-action (generic toast only). |
| 51 | `getSeries` | `GET /{conn}/series/{s}` | viewer | **none** | ✗ UNUSED (tree covers list; no single-series detail page). |
| 52 | `updateSeries` | `PATCH /{conn}/series/{s}` | admin | `m/series:180` | ✓ |
| 53 | `activateSeries` | `POST /{conn}/series/{s}/activate` | admin | `m/series:132` | ✓ (discards `previous_series`/`warnings` from response — could surface warnings) |
| 54 | `archiveSeries` | `POST /{conn}/series/{s}/archive` | admin | `m/series:151` | ✓ |
| 55 | `restoreSeries` | `POST /{conn}/series/{s}/restore` | admin | `m/series:161` | ✓ |
| 56 | `compareSeries` | `GET /{conn}/series/{s}/compare/{t}` | viewer | `m/series:204` | ✓ (merge preview) |
| 57 | `rebaseSeries` | `POST /{conn}/series/{s}/rebase` | admin | `m/series:229` | ✓ |
| 58 | `mergeSeries` | `POST /{conn}/series/{s}/merge` | admin | `m/series:234` | ✓ (move/squash) |
| 59 | `simulateSeries` | `POST /{conn}/series/{s}/simulate` | viewer | **none** | ✗ **UNUSED** — projected-schema preview absent from series page. |

## Diagnostics & advanced conflict tooling (5)

| # | Method | Endpoint | Min role | Consumer | Verdict |
| --- | --- | --- | --- | --- | --- |
| 60 | `diagnostics` | `GET /{conn}/admin/diagnostics` | admin | **none** | ✗ UNUSED — no rollout health panel. |
| 61 | `conflictDiff` | `GET /{conn}/{id}/conflict-diff` | viewer | `m/[id]:261` | ✓ |
| 62 | `explainConflicts` | `POST /{conn}/{id}/explain-conflicts` | editor | `m/[id]:269` | ⚠ AI-backed; failures collapsed to one generic toast — 429/503/413/502 not distinguished (see cross-domain #C). |
| 63 | `split` | `POST /{conn}/{id}/split` | editor | **none** | ✗ UNUSED — deliberate labeled split; conflict-path split used instead. |
| 64 | `suggestRenameResolution` | `POST /{conn}/{id}/suggest-rename-resolution` | viewer | `m/[id]:277` | ✓ (feeds `convert_to_rename`) |

## Helper (1)

| # | Method | Consumer | Verdict |
| --- | --- | --- | --- |
| — | `classifyFailure` | `m/+page:222,281,316`, `m/[id]:169,212` | ✓ (maps `ApiFailure` → `MigrationFailureType`; drives the apply handshake in `shared.ts`) |

## Tally

- **Used ✓:** 45 · **Partial ◐:** 2 (`listEvents`, `applyPromotionRun`) · **Misused ⚠:** 5 (`apply`, `rollback`, `applyAll`, `createSeries`, `explainConflicts`) · **Unused ✗:** 17.
- Some methods carry two marks (e.g. `apply` is used *and* misused); the headline "17 unused / 47 used" counts a method as used if it is called anywhere.
