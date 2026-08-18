# Migrations Surface Map

Single source of truth for **where every migrations capability lives in the product**.

## SoT chain

```
src/docs/api/migrations.md      SoT for API layer + usability
        ↓
src/lib/api/engine/migrations.ts + src/lib/api/types.ts    SoT for pages
        ↓
plan/migrations/migrations-surface-map.md    SoT for placement (this file)
        ↓
route files, components, state modules
```

- If the API doc changes, the API layer changes, and this document is re-audited against it.
- If a capability is not placed here, it is not built. If it is placed here twice, the second placement must be marked as a secondary caller of the primary owner — never a duplicate implementation.
- The two prior files (`migrations-capabilities-route-plan.md`, `migrations-implementation-blueprint.md`) are stubs that point here.

## Non-goals

- Restating the API doc's route bodies, params, response shapes, or error codes. Those live in `migrations.md` and are typed in `types.ts`. This document only assigns each of them to a surface.
- Restating the frontend failure enum. It lives in `migrations.ts` (`MIGRATION_ERROR_CODES` / `MigrationFailureType`). This document maps failure types → recovery UI, keyed off that enum.

## Placement vocabulary

| Placement                       | When to use                                                                                       | Ownership rule                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **Page**                        | Durable workflow users bookmark, deep-link, administer, or return to.                             | Owns route load, URL state, permission gate, empty/loading/error states, hosts panels/modals.    |
| **Slide-in panel**              | Contextual inspection or guided sub-flow that must not lose the parent page.                      | Owned by exactly one page; may be hosted by others as a secondary caller.                        |
| **Modal**                       | Bounded transactional decision with one submit path.                                              | Owned by the surface that opened it; disposes on close; cannot open another modal on top.        |
| **Inline element**              | Row-local badge, banner, or action affordance.                                                    | Belongs to one page; must not host complex flows — delegates to panel/modal.                     |
| **Background**                  | Poller, subscription, silent refresh, event handler with no direct DOM.                           | Owned by exactly one state module or layout; teardown on route/connection change.                |
| **Cross-domain integration**    | Capability that surfaces inside another domain's page (schema, tables, AI, backups, auth).        | Migrations owns the shared component/contract; the host domain owns the trigger + refresh call.  |
| **Not surfaced**                | Documented route the browser client must not expose.                                              | Explicit exclusion with a written reason; enforced by the coverage script.                       |

---

## 1. Route inventory with placement

Every route in `src/docs/api/migrations.md` appears once. **Primary owner** is the surface that implements the call; **also reached from** lists secondaries that reuse it through the primary owner's state module (never by re-calling the API themselves).

### 1.1 Timeline, detail, mutation

| Route                                                | Method | Role     | Primary owner              | Also reached from                                                                          |
| ---------------------------------------------------- | ------ | -------- | -------------------------- | ------------------------------------------------------------------------------------------ |
| `/{connection_id}`                                   | GET    | viewer   | Timeline page              | Table overview inline summary; schema history-diff page; manual create modal (post-create) |
| `/{connection_id}/apply-status`                      | GET    | viewer   | Apply-status poller (bg)   | Timeline banner; apply blocker panel; apply confirmation modal                             |
| `/{connection_id}/validate`                          | POST   | viewer   | Validation panel component | Save-change modal; manual create modal                                                     |
| `/{connection_id}/conflicts`                         | GET    | viewer   | Timeline page              | Detail panel conflict tab                                                                  |
| `/{connection_id}`                                   | POST   | editor   | Save-change modal          | Manual create modal                                                                        |
| `/{connection_id}/{migration_id}`                    | GET    | viewer   | Detail panel               | Detail deep-link page; approval queue detail                                               |
| `/{connection_id}/{migration_id}`                    | DELETE | editor   | Delete migration modal     | —                                                                                          |
| `/{connection_id}/{migration_id}/apply`              | POST   | admin    | Apply confirmation modal   | Detail panel action; timeline row action; apply blocker panel                              |
| `/{connection_id}/{migration_id}/rollback`           | POST   | admin    | Rollback confirmation modal| Detail panel action; timeline row action                                                   |
| `/{connection_id}/{migration_id}/resolve`            | POST   | editor   | Conflict panel             | —                                                                                          |
| `/{connection_id}/apply-all`                         | POST   | admin    | Apply-all review modal     | Apply blocker panel (batch remediation)                                                    |
| `/{connection_id}/{migration_id}/export`             | GET    | viewer   | Detail panel action        | Timeline row action                                                                        |

### 1.2 Approvals

| Route                                                   | Method | Role   | Primary owner            | Also reached from                     |
| ------------------------------------------------------- | ------ | ------ | ------------------------ | ------------------------------------- |
| `/{connection_id}/{migration_id}/approval-requests`     | POST   | editor | Approval request modal   | Approval widget; apply blocker panel  |
| `/{connection_id}/{migration_id}/approval-status`       | GET    | viewer | Approval widget          | Approval-status poller (bg); apply blocker panel; approval queue detail |
| `/{connection_id}/{migration_id}/approval-reviews`      | POST   | admin  | Approval review modal    | Approval widget; approval queue row action |
| `/{connection_id}/{migration_id}/approval-cancel`       | POST   | admin  | Approval cancel modal    | Approval widget                       |
| `/{connection_id}/{migration_id}/approval-comments`     | POST   | editor | Approval widget comment field | Approval queue detail            |
| `/{connection_id}/{migration_id}/approval-comments`     | GET    | viewer | Approval widget          | Approval queue detail                 |
| `/{connection_id}/approval-requests`                    | GET    | viewer | Approval queue page      | —                                     |

### 1.3 Apply windows

| Route                                                | Method | Role  | Primary owner                       | Also reached from                        |
| ---------------------------------------------------- | ------ | ----- | ----------------------------------- | ---------------------------------------- |
| `/{connection_id}/apply-windows`                     | GET    | admin | Governance settings page            | Apply blocker panel (window-not-found)   |
| `/{connection_id}/apply-windows`                     | POST   | admin | Apply-window create modal           | —                                        |
| `/{connection_id}/apply-windows/{window_id}`         | PATCH  | admin | Apply-window edit modal             | —                                        |
| `/{connection_id}/apply-windows/{window_id}`         | DELETE | admin | Apply-window delete modal           | —                                        |

### 1.4 Force-apply audits & events

| Route                                                   | Method | Role  | Primary owner              | Also reached from                    |
| ------------------------------------------------------- | ------ | ----- | -------------------------- | ------------------------------------ |
| `/{connection_id}/force-audits`                         | GET    | admin | Audit page                 | —                                    |
| `/{connection_id}/force-audits/{audit_id}/retention`    | PATCH  | admin | Retention update modal     | —                                    |
| `/{connection_id}/events`                               | GET    | admin | Audit page (events tab)    | —                                    |
| `/{connection_id}/events/{event_id}/retention`          | PATCH  | admin | Retention update modal     | —                                    |

### 1.5 Governance policy

| Route                                       | Method | Role  | Primary owner            | Also reached from                          |
| ------------------------------------------- | ------ | ----- | ------------------------ | ------------------------------------------ |
| `/{connection_id}/governance-policy`        | GET    | admin | Governance settings page | Apply blocker panel (backup/approval hints); save-change modal (destructive gating) |
| `/{connection_id}/governance-policy`        | PUT    | owner | Governance settings page | —                                          |

### 1.6 Notifications outbox (admin)

| Route                                                       | Method | Role  | Primary owner                 | Also reached from |
| ----------------------------------------------------------- | ------ | ----- | ----------------------------- | ----------------- |
| `/{connection_id}/notifications`                            | GET    | admin | Notification outbox page      | —                 |
| `/{connection_id}/notifications/dispatch`                   | POST   | admin | Notification outbox page      | —                 |
| `/{connection_id}/notifications/{notification_id}/retry`    | POST   | admin | Notification retry modal      | —                 |
| `/{connection_id}/notifications/{notification_id}/dead-letter` | POST | admin | Notification dead-letter modal| —                 |
| `/{connection_id}/notifications/{notification_id}/cancel`   | POST   | admin | Notification cancel modal     | —                 |

### 1.7 Notifications worker plane — **Not surfaced**

| Route                                                       | Method | Reason                                                             |
| ----------------------------------------------------------- | ------ | ------------------------------------------------------------------ |
| `/{connection_id}/notifications/claim`                      | POST   | Doc: "Not typically called from the frontend UI directly." Worker-only claim/lease. |
| `/{connection_id}/notifications/{notification_id}/sent`     | POST   | Worker completion callback. |
| `/{connection_id}/notifications/{notification_id}/failed`   | POST   | Worker failure callback.    |

These three are **excluded** from the browser client and asserted absent by the coverage script.

### 1.8 Promotion environments & runs

| Route                                                                 | Method | Role     | Primary owner                       | Also reached from                        |
| --------------------------------------------------------------------- | ------ | -------- | ----------------------------------- | ---------------------------------------- |
| `/environments`                                                       | GET    | viewer   | Promotion hub page                  | Environment create/edit modal            |
| `/environments`                                                       | POST   | admin    | Environment create modal            | —                                        |
| `/environments/{environment_id}`                                      | PATCH  | admin    | Environment edit modal              | —                                        |
| `/{source_connection_id}/series/{series_id}/promotion-runs`           | POST   | admin    | Promotion run wizard (page)         | —                                        |
| `/promotion-runs/{promotion_run_id}/drift-check`                      | POST   | admin    | Promotion run wizard (drift step)   | —                                        |
| `/promotion-runs/{promotion_run_id}`                                  | GET    | viewer   | Promotion run status panel          | Promotion-run refresh loop (bg)          |
| `/promotion-runs/{promotion_run_id}/import`                           | POST   | admin    | Promotion run wizard (import step)  | —                                        |
| `/promotion-runs/{promotion_run_id}/apply`                            | POST   | admin    | Promotion apply confirmation modal  | Apply blocker panel                      |
| `/promotion-runs/{promotion_run_id}/cancel`                           | POST   | admin    | Promotion cancel modal              | —                                        |
| `/promotion-runs/{promotion_run_id}/bundle`                           | GET    | viewer   | Promotion bundle viewer panel       | —                                        |

### 1.9 Series (branches)

| Route                                                                          | Method | Role   | Primary owner                          | Also reached from                                    |
| ------------------------------------------------------------------------------ | ------ | ------ | -------------------------------------- | ---------------------------------------------------- |
| `/{connection_id}/series`                                                      | GET    | viewer | Series page                            | Series selector (inline); save-change modal; timeline filter |
| `/{connection_id}/series/tree`                                                 | GET    | viewer | Series page                            | Promotion run wizard (source picker)                 |
| `/{connection_id}/series`                                                      | POST   | editor | Series create modal                    | —                                                    |
| `/{connection_id}/series/{series_id}`                                          | GET    | viewer | Series page                            | Series edit modal                                    |
| `/{connection_id}/series/{series_id}`                                          | PATCH  | admin  | Series edit modal                      | —                                                    |
| `/{connection_id}/series/{series_id}/activate`                                 | POST   | admin  | Series activate modal                  | —                                                    |
| `/{connection_id}/series/{series_id}/archive`                                  | POST   | admin  | Series archive modal                   | —                                                    |
| `/{connection_id}/series/{series_id}/restore`                                  | POST   | admin  | Series restore modal                   | —                                                    |
| `/{connection_id}/series/{source_series_id}/compare/{target_series_id}`        | GET    | viewer | Series compare/rebase/merge panel      | —                                                    |
| `/{connection_id}/series/{source_series_id}/rebase`                            | POST   | admin  | Series rebase modal                    | Compare panel                                        |
| `/{connection_id}/series/{source_series_id}/merge`                             | POST   | admin  | Series merge modal                     | Compare panel                                        |
| `/{connection_id}/series/{series_id}/simulate`                                 | POST   | admin  | Series simulation preview panel        | Save-change modal (optional preview); promotion wizard preview |

### 1.10 Diagnostics & advanced conflict tooling

| Route                                                                    | Method | Role   | Primary owner            | Also reached from                              |
| ------------------------------------------------------------------------ | ------ | ------ | ------------------------ | ---------------------------------------------- |
| `/{connection_id}/admin/diagnostics`                                     | GET    | admin  | Diagnostics page         | —                                              |
| `/{connection_id}/{migration_id}/conflict-diff`                          | GET    | viewer | Conflict panel           | —                                              |
| `/{connection_id}/{migration_id}/explain-conflicts`                      | POST   | editor | Conflict panel (AI tab)  | —                                              |
| `/{connection_id}/{migration_id}/split`                                  | POST   | editor | Conflict panel (split UI)| Detail panel action                            |
| `/{connection_id}/{migration_id}/suggest-rename-resolution`              | POST   | viewer | Conflict panel (rename UI)| —                                             |

**Route count check:** 53 documented routes = 50 surfaced + 3 not-surfaced (worker plane). Coverage script asserts this equality.

---

## 2. Response fields that drive UI state

Some UI states come from **response fields**, not error codes. Every field below must have a rendering surface; anything unrendered is unused power.

| Field                              | Source route(s)                         | Reading surface                            | UI state                                                                 |
| ---------------------------------- | --------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------ |
| `applying` / `apply_lease_state`   | apply-status, list                      | Timeline banner, apply blocker, row action | Apply lock banner + disable apply/rollback controls.                     |
| `has_conflict`                     | list, get                               | Row badge, detail panel                    | Conflict badge; open conflict panel.                                     |
| `pending_predecessor_count`        | list, get                               | Row inline hint                            | Predecessor count and link to earliest predecessor.                      |
| `risk_level`                       | list, get                               | Row badge, detail panel header             | Risk badge (`elevated`/`high`/`critical` visually distinct).             |
| `requires_confirmation`            | list, get, apply blocker                | Apply confirmation modal                   | Force confirmation token flow.                                           |
| `approval_status`                  | list, get, approval-status              | Row badge, detail approval widget          | Approval state badge; drives approval widget action set.                 |
| `force_apply_allowed`              | list, get                               | Apply blocker panel                        | Show/hide force-apply option.                                            |
| `syntax_valid` / `validation_error`| validate, get                           | Validation panel, save-change modal        | Validation state; disable submit until pass.                             |
| `derived_status` vs `status`       | list, get                               | Row status pill                            | Use `status` (with schema-change overrides), fall back to `derived_status` when debugging only. |
| `is_active_series` / `is_archived_series` | list, get                        | Timeline filter, detail read-only banner   | Active vs archived series presentation; disable writes on archived.      |
| `execution_status` (`superseded`)  | list, get, split                        | Row status pill                            | Explicit superseded state after split/squash.                            |
| `resolution_options`               | conflict-diff                           | Conflict panel                             | Strategy selector — never show a strategy absent from this list.         |
| `suggestions[]` / `risks[]`        | suggest-rename-resolution               | Conflict panel rename tab                  | Rendered suggestions + risks warnings.                                   |
| `required_approval` / `required_confirmation` | suggest-rename-resolution     | Conflict panel rename tab                  | Pre-warn user before submitting `convert_to_rename`.                     |
| `superseded_by_migration_ids`      | split                                   | Split confirmation state                   | Confirmation count and replacement identity for the row that split.      |
| `idempotent_replay`                | split, apply, rollback (where returned) | Toast/note inside submitter                | "Replayed previous action" note.                                         |
| `promotion_order` / `kind`         | environments list                       | Promotion hub, environment selector        | Pre-sorted pipeline order; kind badge.                                   |
| `requires_approval` / `requires_backup` (environment) | environments list, promotion apply | Promotion apply modal, apply blocker | Force approval flow / force backup picker inside promotion apply.        |
| `expected_version`                 | governance policy PUT, retention PATCH  | Governance form, retention modal           | Optimistic concurrency conflict recovery: reload row, ask user to reapply. |
| `attempt_count` / `next_attempt_at`/ `dispatch_locked_until` / `last_error` | notifications outbox | Notification outbox page | Row detail cells; guide retry vs dead-letter decisions.                |
| `status` (notification: `pending`/`sent`/`failed`/`dead_lettered`/`cancelled`) | notifications outbox | Notification outbox page  | Status badge; enable/disable per-row actions.                          |
| `total_findings` / `status` (diagnostics: `pass`/`warning`) / `checks` / `backfill_safety` | diagnostics | Diagnostics page | Summary badge + per-check expandable card; warning highlights.        |
| `contract` (versioned response envelopes, e.g. `migration_split.v1`, `migration_rollout_diagnostics.v1`, `migration_rename_resolution_suggestion.v1`) | split, diagnostics, suggest-rename-resolution | Response parsers | Type-guard the response before rendering; log unknown contracts.       |
| `next_actions[]` (in error detail)  | any governance-blocked mutation         | Apply blocker panel                        | Ordered secondary suggestions after the primary recovery.                |

Anything in this table without a "Reading surface" is unused power. Coverage script warns on additions to the doc that lack a placement here.

---

## 3. Error-code recovery map

Keyed off `MigrationFailureType` in `src/lib/api/engine/migrations.ts` (the classifier is the SoT for names — not this document, not the API doc). Each failure type has exactly one primary recovery UI element and lists every surface that must render it.

| Failure type                                | Rendering surface(s)                          | Recovery UI                                                                    |
| ------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------ |
| `insufficient_role`                         | Every mutation entry point                    | Disable action + inline required-role explanation.                             |
| `insufficient_privileges`                   | Apply/rollback/apply-all modals; apply blocker; connection layout | DB privilege blocker with reconnect / change-DB-role hint.       |
| `connection_not_found`                      | Every connection-scoped surface               | Route-level not-found; stop polling; link to connections list.                 |
| `migration_not_found`                       | Detail panel; approval queue detail; conflict panel | Not-found state; refresh timeline; close stale panel.                      |
| `apply_lock_contention`                     | Apply confirmation modal; apply blocker; apply-all modal; rollback modal | Apply lock banner + poll `apply-status` until clear.        |
| `series_operation_lock_contention`          | Series rebase/merge/activate/archive/restore modals | Series lock banner + refresh tree; retry disabled until clear.          |
| `stale_idempotency_key`                     | Every idempotent mutation modal               | Refresh authoritative resource first; require user confirm before minting a new key. |
| `concurrent_state_transition_conflict`      | Every idempotent mutation modal; notification retry/dead-letter/cancel | Refresh + prompt to retry; do not silently retry.                     |
| `unresolved_conflicts`                      | Apply confirmation modal; apply-all modal; promotion apply modal | Open conflict panel; block submit.                                   |
| `pending_predecessors`                      | Apply confirmation modal; apply-all modal     | Show predecessor count/list; offer apply-all as remediation.                   |
| `parent_not_applied`                        | Apply confirmation modal                      | Link to parent migration; refresh timeline order.                              |
| `syntax_validation_failed`                  | Validation panel; save-change modal; manual create modal; apply confirmation modal | Field-level SQL error; keep submit disabled.               |
| `outside_apply_window`                      | Apply confirmation modal; apply-all modal; promotion apply modal; apply blocker | Show next window + admin deep-link to governance settings; disable submit. |
| `confirmation_required`                     | Apply confirmation modal; apply-all modal; promotion apply modal; destructive save-change modal | Confirmation token field + resubmit with `confirmed:true`. |
| `backup_required`                           | Apply confirmation modal; apply-all modal; promotion apply modal | Backup picker (cross-domain into backups); resubmit with `backup_id`. |
| `projected_chain_validation_failed`         | Apply confirmation modal; apply-all modal; series simulate/rebase/merge modals | Projection report inside conflict/series panel; force disabled unless backend allows. |
| `batch_governance_input_required`           | Apply-all review modal                        | Expand batch review; collect per-item confirmation/backup/approval inputs.     |
| `baseline_rollback_forbidden`               | Rollback confirmation modal; detail action guard | Permanently disable rollback for baseline; explain no rollback SQL exists.  |
| `unsupported_generated_by`                  | Save-change modal; manual create modal        | Hide unsupported source affordance; prompt user through the supported flow.    |
| `migration_safety_checks_required`          | Apply confirmation modal; apply-all modal     | Safety checklist inline; require required inputs before submit.                |
| `approval_not_required`                     | Approval request modal                        | Close request modal, refresh status; unblock apply flow.                       |
| `approval_already_resolved`                 | Approval review/cancel/comment modals; approval widget | Refresh status/comments; disable resolved controls.                    |
| `approval_request_not_found`                | Approval widget; approval queue detail        | Refresh status; show missing/expired state.                                    |
| `self_approval_forbidden`                   | Approval review modal; approval widget        | Disable self-review with reviewer-requirement hint.                            |
| `duplicate_reviewer_decision`               | Approval review modal                         | Refresh status; show existing decision.                                        |
| `expired_approval_request`                  | Approval widget; approval review modal; apply blocker | Offer to create a new approval request if still required.               |
| `reviewer_required`                         | Approval request modal                        | Focus reviewer selector; require eligible reviewer.                            |
| `rejection_comment_required`                | Approval review modal                         | Focus comment field; require rejection reason.                                 |
| `apply_window_not_found`                    | Apply-window edit modal; apply-window delete modal | Refresh list; close stale edit; toast for missing.                        |
| `governance_policy_malformed`               | Governance settings page; apply-window create/edit modals | Field-level validation; keep edits in form.                        |
| `optimistic_concurrency_version_mismatch`   | Governance settings page; retention update modal | Reload row/policy; prompt reapply with fresh version.                      |
| `force_audit_not_found`                     | Audit page; retention update modal            | Refresh audit list; close stale modal.                                         |
| `migration_event_not_found`                 | Audit page (events tab); retention update modal | Refresh event list; close stale modal.                                     |
| `notification_not_found`                    | Notification retry/dead-letter/cancel modals  | Refresh outbox; close stale action modal.                                      |
| `notification_dispatch_permanently_failed`  | Notification retry modal                      | Show counts/failure detail; offer dead-letter path.                            |
| `promotion_environment_conflict`            | Environment create/edit modal                 | Focus conflicting name/order field; refresh environments.                      |
| `promotion_environment_not_found`           | Promotion run wizard; environment edit modal  | Refresh environments; require new selection.                                   |
| `promotion_bundle_invalid`                  | Promotion run wizard (create/import/apply); bundle viewer panel | Reload run; prompt recreate promotion run.                    |
| `promotion_bundle_not_found`                | Promotion bundle viewer panel; import/apply steps | Reload run; recreate bundle if expired.                                    |
| `promotion_import_invalid`                  | Promotion run wizard (import step)            | Show import issues; require drift-check restart.                               |
| `promotion_drift_stale`                     | Promotion run wizard (import/apply steps)     | Re-run drift check; disable import/apply until fresh.                          |
| `invalid_migration_series_request`          | Series create/edit/activate/archive/restore/compare/rebase/merge/simulate/split/rename-suggestion modals | Highlight invalid field; refresh series if state-dependent. |
| `series_limit_reached`                      | Series create modal                           | Disable create; explain limit and offer archive/merge.                         |
| `token_expired`                             | Every route                                   | Auth refresh handler; retry only after refresh succeeds.                       |
| `validation` (422)                          | Every mutation modal                          | Map field from `detail` to form field; keep modal open.                        |
| `unknown` / transport                       | Every route                                   | Network error UI; do not assume mutation failed; refresh before retry.         |

**Drift guard:** the coverage script asserts every value in `MIGRATION_ERROR_CODES` (in `migrations.ts`) appears as a row above. Adding a code to the classifier without adding a row here fails the build.

---

## 4. Surface catalog

For each surface: route file (if a page), routes it calls, response fields it reads, error codes it must render, acceptance criteria.

### 4.1 Pages

#### 4.1.1 Timeline page

- **File:** `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte`
- **Calls:** `list`, `applyStatus` (via poller), `conflicts`
- **Hosts:** detail panel, apply confirmation modal, rollback modal, delete modal, apply-all review modal, apply blocker panel, save-change modal (via manual create entry), conflict panel (via detail panel)
- **Reads response fields:** `applying`, `apply_lease_state`, `has_conflict`, `pending_predecessor_count`, `risk_level`, `approval_status`, `is_active_series`, `is_archived_series`, `status`, `derived_status`
- **Renders errors:** `insufficient_role`, `connection_not_found`, `apply_lock_contention` (banner)
- **Acceptance:**
  - Loading: skeleton on initial load; separate `refreshing` indicator on background refresh.
  - Empty: `no_migrations` vs `filtered_empty` vs `table_empty` (when navigated to from table overview) are visually distinct.
  - Success: rows grouped/filterable by status/series; apply lock reflected in banner + row action state.
  - Validation: query params clamped before request (limit 1–500, offset ≥ 0).
  - Blocked: apply lock banner visible; conflict badges on affected rows.
  - Permission/read-only: viewer sees list; read-only connection disables all write actions.
  - Stale: refetch on any apply/rollback/resolve/delete completion and on workspace-event fan-out.
  - Teardown: abort list/conflicts/apply-status on destroy; stop poller.

#### 4.1.2 Migration detail deep-link page

- **File:** `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/[migrationId]/+page.svelte`
- **Wraps:** the detail panel (§ 4.2.1) rendered inline instead of as a slide-in.
- **Calls:** `get`, `export`, and the panel's chained calls.
- **Acceptance:** same as detail panel; adds route-level not-found handling and back-to-timeline link.

#### 4.1.3 Approval queue page

- **File:** `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/approvals/+page.svelte`
- **Calls:** `listConnectionApprovalRequests`, `approvalStatus` (per row on expand), `listApprovalComments`
- **Hosts:** detail panel (for the migration behind the request), approval review modal, approval cancel modal, comment thread inline
- **Renders errors:** `insufficient_role`, `approval_request_not_found`, `approval_already_resolved`
- **Acceptance:** queue filters (status, reviewer, requester); pagination; empty; per-migration status polling stops on final state; comment load per-row.

#### 4.1.4 Series page

- **File:** `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/series/+page.svelte`
- **Calls:** `listSeries`, `getSeriesTree`, `getSeries`
- **Hosts:** series create/edit/activate/archive/restore modals; series compare/rebase/merge panel; simulation preview panel
- **Reads response fields:** series `status` (active/archived/merged/abandoned), active marker
- **Renders errors:** `series_operation_lock_contention`, `invalid_migration_series_request`, `series_limit_reached`
- **Acceptance:** branch tree + list toggle; active-series switch refreshes timeline filter and save-change series selector; archived branches read-only; operation lock banner.

#### 4.1.5 Governance settings page

- **File:** `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/settings/migrations/+page.svelte`
- **Calls:** `getGovernancePolicy`, `updateGovernancePolicy`, `listApplyWindows`
- **Hosts:** apply-window create/edit/delete modals
- **Reads response fields:** `expected_version`
- **Renders errors:** `governance_policy_malformed`, `optimistic_concurrency_version_mismatch`, `apply_window_not_found`
- **Acceptance:** effective policy preview; version-mismatch reload; timezone/risk validation; empty windows CTA.

#### 4.1.6 Audit page

- **File:** `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/audit/+page.svelte`
- **Calls:** `listForceAudits`, `updateForceAuditRetention`, `listEvents`, `updateEventRetention`
- **Hosts:** retention update modal (both audit and events tabs)
- **Reads response fields:** `expected_version` (retention rows)
- **Renders errors:** `force_audit_not_found`, `migration_event_not_found`, `optimistic_concurrency_version_mismatch`
- **Acceptance:** admin gate; tabs for force-apply audits vs events; redacted payload viewer.

#### 4.1.7 Notification outbox page (admin)

- **File:** `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/notifications/+page.svelte`
- **Calls:** `listNotifications`, `dispatchNotifications`
- **Hosts:** retry modal, dead-letter modal, cancel modal
- **Reads response fields:** `status`, `attempt_count`, `next_attempt_at`, `dispatch_locked_until`, `last_error`
- **Renders errors:** `notification_not_found`, `notification_dispatch_permanently_failed`, `concurrent_state_transition_conflict`
- **Acceptance:** admin gate; filters (status, channel, migration, recipient); dispatch action shows batch summary; separate from user-facing notifications (§ 4.5).

#### 4.1.8 Diagnostics page

- **File:** `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/diagnostics/+page.svelte`
- **Calls:** `diagnostics`
- **Reads response fields:** `status` (pass/warning), `total_findings`, `checks`, `backfill_safety`
- **Renders errors:** `insufficient_role`, `connection_not_found`, `invalid_migration_series_request`
- **Acceptance:** admin gate; summary badge; per-check expandable cards; explicit contract check on `migration_rollout_diagnostics.v1`.

#### 4.1.9 Promotion hub page

- **File:** `src/routes/(app)/w/[workspaceSlug]/migrations/promotion/+page.svelte`
- **Calls:** `listEnvironments`, `createPromotionRun`, `getPromotionRun` (via refresh loop), `runDriftCheck`, `importPromotionRun`, `applyPromotionRun`, `cancelPromotionRun`, `getPromotionBundle`
- **Hosts:** environment create/edit modal; promotion run wizard (multi-step page state); run status side panel; bundle viewer panel; promotion apply confirmation modal; apply blocker panel; promotion cancel modal
- **Reads response fields:** `promotion_order`, `kind`, `requires_approval`, `requires_backup`; run phase/state fields
- **Renders errors:** all `promotion_*` failure types plus `insufficient_role`, `connection_not_found`
- **Acceptance:** environment absence CTA; drift stale disables import/apply; bundle missing prompts recreate; apply reuses apply blocker panel for backup/confirmation/force.

### 4.2 Slide-in panels

#### 4.2.1 Migration detail panel (primary owner: timeline page)

- **Also hosted by:** detail deep-link page, approval queue page (behind request), promotion run panel (behind bundle entry).
- **Calls:** `get`, `export`, `approvalStatus`, `conflictDiff` (on conflicts tab), `explainConflicts` (on demand), `suggestRenameResolution` (on demand)
- **Tabs:** overview, SQL, conflicts, approvals, events.
- **Acceptance:** loading per selected id; not-found; conflict diff partial projection visible (not collapsed to generic error); AI explanation errors do not block deterministic diff; abort stale loads on id change.

#### 4.2.2 Conflict panel (primary owner: detail panel)

- **Calls:** `conflictDiff`, `explainConflicts`, `suggestRenameResolution`, `resolve`, `split`
- **Reads response fields:** `resolution_options`, `suggestions`, `risks`, `required_approval` (rename), `superseded_by_migration_ids` (split result)
- **Acceptance:** only strategies present in `resolution_options` shown; projection confidence/unsupported-SQL warnings from diff; split UI submits statement indexes from doc — never client-invented order.

#### 4.2.3 Approval widget (primary owner: detail panel)

- **Also hosted by:** approval queue detail; apply blocker panel.
- **Calls:** `approvalStatus`, `createApprovalRequest`, `reviewApproval`, `cancelApproval`, `listApprovalComments`, `addApprovalComment`
- **Poller:** approval-status per migration; stops on final state.
- **Acceptance:** every status (pending / approved / rejected / cancelled / expired / not-required / missing) has a visible rendering; self-approval / duplicate-review / reviewer-required / rejection-comment blockers surface inline.

#### 4.2.4 Apply blocker panel (primary owner: apply-confirmation modal)

- **Also hosted by:** timeline row action (when apply fails), detail panel action, apply-all review modal, promotion apply modal.
- **Reads response fields:** `apply_lease_state`, `requires_confirmation`, `force_apply_allowed`, `approval_status`, environment `requires_approval` / `requires_backup`
- **Calls:** `applyStatus` (drives lock UI), `getGovernancePolicy` (to explain backup/approval requirements), `listApplyWindows` (for admin deep-link)
- **Renders errors:** the full apply-blocker set — `apply_lock_contention`, `unresolved_conflicts`, `pending_predecessors`, `parent_not_applied`, `outside_apply_window`, `confirmation_required`, `backup_required`, `projected_chain_validation_failed`, `insufficient_privileges`, `migration_safety_checks_required`
- **Acceptance:** never hides an unknown blocker; every code has a named branch (generic fallback only after all named branches exhausted); each remediation returns control to the modal that opened it with the resubmit fields pre-filled.

#### 4.2.5 Series compare/rebase/merge panel (primary owner: series page)

- **Calls:** `compareSeries`, `rebaseSeries`, `mergeSeries`
- **Acceptance:** stale compare re-check before rebase/merge submit; operation lock banner when contention.

#### 4.2.6 Series simulation preview panel (primary owner: series page)

- **Also invoked by:** save-change modal (optional preview), promotion run wizard.
- **Calls:** `simulateSeries`
- **Acceptance:** simulation is preview-only, never a substitute for validate.

#### 4.2.7 Promotion run status panel (primary owner: promotion hub page)

- **Calls:** `getPromotionRun` (via refresh loop), `getPromotionBundle`
- **Acceptance:** step-by-step run state; bundle viewer as sub-panel.

### 4.3 Modals

Every modal is guarded by the shared idempotent submit guard (§ 4.4.1) and disposes on close.

| Modal                             | Primary caller               | Calls                                    | Notes                                                                 |
| --------------------------------- | ---------------------------- | ---------------------------------------- | --------------------------------------------------------------------- |
| Save-change modal (shared)        | Cross-domain (§ 4.5)         | `validate`, `create`, optional `simulateSeries` | Cross-domain payload contract in § 5.                          |
| Manual create migration modal     | Timeline page                | `validate`, `create`                     | SQL editor + label + down SQL; `generated_by: "manual"`.              |
| Apply confirmation modal          | Timeline / detail            | `apply`                                  | Hosts apply blocker panel for backend blockers.                       |
| Backup selection modal            | Apply blocker panel          | (cross-domain to backups)                | Not a migrations API call directly.                                   |
| Rollback confirmation modal       | Timeline / detail            | `rollback`                               | Baseline permanently disabled.                                        |
| Delete migration modal            | Timeline / detail            | `delete`                                 | Refresh timeline on success.                                          |
| Apply-all review modal            | Timeline                     | `applyAll`                               | Batch-level `batch_governance_input_required` UI.                     |
| Approval request modal            | Approval widget              | `createApprovalRequest`                  | Reviewer selector; comment optional at request.                       |
| Approval review modal             | Approval widget / queue      | `reviewApproval`                         | Rejection requires comment.                                           |
| Approval cancel modal             | Approval widget              | `cancelApproval`                         | Confirm cancel + optional reason.                                     |
| Series create modal               | Series page                  | `createSeries`                           | `series_limit_reached` guard.                                         |
| Series edit modal                 | Series page                  | `updateSeries`                           | Rename/parent update.                                                 |
| Series activate modal             | Series page                  | `activateSeries`                         | Idempotent; refreshes timeline filter.                                |
| Series archive modal              | Series page                  | `archiveSeries`                          | Archived branches read-only downstream.                               |
| Series restore modal              | Series page                  | `restoreSeries`                          | Only from archived state.                                             |
| Series rebase modal               | Compare panel                | `rebaseSeries`                           | Stale compare re-check first.                                         |
| Series merge modal                | Compare panel                | `mergeSeries`                            | Stale compare re-check first.                                         |
| Apply-window create modal         | Governance settings          | `createApplyWindow`                      | Timezone + risk level.                                                |
| Apply-window edit modal           | Governance settings          | `updateApplyWindow`                      | `apply_window_not_found` recovery.                                    |
| Apply-window delete modal         | Governance settings          | `deleteApplyWindow`                      | Confirm + reason.                                                     |
| Retention update modal (shared)   | Audit page (both tabs)       | `updateForceAuditRetention` or `updateEventRetention` | `expected_version` recovery.                              |
| Notification retry modal          | Notification outbox          | `retryNotification`                      | Optional next_attempt override; `notification_dispatch_permanently_failed` handling. |
| Notification dead-letter modal    | Notification outbox          | `deadLetterNotification`                 | Requires reason.                                                      |
| Notification cancel modal         | Notification outbox          | `cancelNotification`                     | Cannot cancel sent.                                                   |
| Environment create modal          | Promotion hub                | `createEnvironment`                      | `promotion_environment_conflict` recovery.                            |
| Environment edit modal            | Promotion hub                | `updateEnvironment`                      | Same.                                                                 |
| Promotion apply confirmation modal| Promotion hub                | `applyPromotionRun`                      | Hosts apply blocker panel for backup/confirmation/force.              |
| Promotion cancel modal            | Promotion hub                | `cancelPromotionRun`                     | Confirm cancel.                                                       |

### 4.4 Shared components & utilities

#### 4.4.1 `MigrationIdempotentSubmitGuard`

- File: `src/lib/stores/migrations/idempotency.svelte.ts`
- Contract: one key per user attempt; reuse for retry within the same attempt; clear on success or cancel; never persist across sessions.

#### 4.4.2 `MigrationValidationPanel`

- Debounced `validate`; aborts stale requests; renders pending/valid/invalid/network states.
- Never claims apply will succeed.

#### 4.4.3 `MigrationSaveChangeModal`

- Shared cross-domain modal. Payload contract in § 5.

#### 4.4.4 `MigrationApplyBlockerPanel`

- The single home for every apply-side error code (see § 4.2.4 and § 3).

#### 4.4.5 `MigrationSeriesSelector`

- Read-only active-series when create route does not accept `series_id`; selectable when it does.

#### 4.4.6 `MigrationDetailPanel`

- Detail panel body reused by page and slide-in.

#### 4.4.7 Status/risk/conflict/lock badge set

- Shared inline components fed by the response fields in § 2.

### 4.5 Cross-domain integrations

| Host domain                        | Migration trigger                                          | Surface                            | Refresh targets                       |
| ---------------------------------- | ---------------------------------------------------------- | ---------------------------------- | ------------------------------------- |
| Schema editor (`schema/+page`)     | Save-as-migration on create/alter/drop                     | Save-change modal                  | schema, pending changes, timeline, schema_epoch |
| Table settings (`tables/[tableName]/schema/settings/+page`) | Rename / comment / drop / DDL       | Save-change modal                  | table_schema, table_overview, timeline |
| AddColumnDrawer                    | Column DDL                                                 | Save-change modal                  | table_schema, timeline                |
| Schema history-diff                | "Create migration from diff SQL"                           | Save-change modal (`generated_by: "diff"`) | timeline                       |
| AI SQL                             | Accept generated SQL as migration                          | Save-change modal (`generated_by: "ai"`) | timeline, ai_task                 |
| Table overview (`tables/[tableName]/schema/overview`) | Pending migrations for this table   | Inline summary + link to timeline filtered by `table_name` | — (read-only)          |
| Pending-change banners             | Broken links to migrations timeline / detail               | Fix links + regression test        | — (navigation only)                   |
| Connection layout                  | Read-only / baseline-required / apply-lock banner          | Inline banner (already exists)     | Migration surfaces inherit gates      |
| Backups domain                     | Backup picker inside apply blocker                         | Inline picker (cross-domain)       | — (read-only from migrations side)    |
| Platform notifications (`/notifications`) | User-facing migration notification categories        | Inline row rendering                | — (read-only; admin outbox is separate) |
| Workspace events (`workspaceEvents`) | Realtime fan-out for timeline/detail/apply-status refresh | Background subscription             | Triggers § 4.6 refresh flows          |

### 4.6 Background workers

| Worker                          | Owned by                             | Trigger                                       | Teardown                          |
| ------------------------------- | ------------------------------------ | --------------------------------------------- | --------------------------------- |
| Apply-status poller             | Timeline state module                | Timeline route mount + any apply in flight    | Route destroy + `applying` clears |
| Approval-status poller          | Approval widget (per migration)      | Widget mount for pending request              | Final state or unmount            |
| Series operation lock poll      | Series page state module             | Rebase/merge in flight                        | Lock clears or unmount            |
| Promotion-run refresh loop      | Promotion hub state module           | Active run in a non-final phase               | Final state or unmount            |
| Workspace-event fan-out         | Existing `workspaceEvents` store     | Layout mount                                  | Layout unmount                    |
| Schema-epoch subscription       | Existing `schema-epoch` store        | Apply/rollback/promotion apply success        | Store lifecycle                   |

Every worker respects connection scope, disposes on route/connection change, and never opens a second workspace socket.

### 4.7 Interaction specifics

These are the sub-placement decisions that would otherwise force the implementer to guess. Each subsection lives inside a surface already placed in § 4.1–4.6 — no new routes, no new placements. Where the API doc leaves a UI detail open, the choice made here is explicit.

#### 4.7.1 Realtime event → refresh matrix

The API doc names event kinds by example rather than enumeration (`migration_applied`, `migration_rolled_back`, `approval_request_created`, and — mentioned generally — apply-failure and cancellation events). The frontend must not depend on a closed set. Rule:

- Every event delivered via `workspaceEvents` that carries a `connection_id` matching an active migration surface triggers **at minimum** a timeline refresh in that surface's `timeline-state`, subject to the platform's 250 ms hydration-debounce mandate (`sse-pubsub-websocket.md` § "Hydration Debounce Mandate").
- Named event kinds get targeted refreshes when they arrive; unknown kinds fall through to the timeline-only refresh so future backend event additions don't cause silent staleness.

| Event kind (as documented / observed) | Additional targeted refresh                                              |
| ------------------------------------- | ------------------------------------------------------------------------ |
| `migration_applied` / apply-failure   | Timeline row replace + `apply-status-poller` re-poll + `schema-epoch` refetch + detail panel refresh if migration selected. |
| `migration_rolled_back`               | Timeline row replace + `schema-epoch` refetch + detail panel refresh if selected. |
| `migration_created`                   | Timeline refresh (row insert or invalidate). |
| `migration_resolved` / conflict change| Timeline row replace + `conflicts` refetch + detail panel conflict tab refresh. |
| `migration_deleted` / `migration_superseded` | Timeline row remove + close detail panel if selected. |
| `series_activated` / `series_archived` / `series_restored` | `series-state` refresh + timeline series filter refresh + save-change modal active-series stale warning if open. |
| `approval_request_created` / `approval_request_reviewed` / `approval_request_cancelled` | Approval poller for that migration + approval widget refresh + approval queue refresh if mounted. |
| `apply_window_created` / `apply_window_updated` / `apply_window_deleted` | Governance settings apply-window list refresh; apply-blocker window hint refresh if visible. |
| `governance_policy_changed`           | Governance settings refresh + apply-blocker recompute for any open blocker panel. |
| `notification_outbox_changed`         | Outbox list refresh if mounted (admin only). |
| Any event with `migration_id` and no matching rule above | Fall-through: timeline row invalidate for that id. |

Frontend never trusts events for state transitions — every refresh re-reads the authoritative resource. If the platform stream drops (per WS reconnection strategy), the reconnection handshake triggers a full state re-hydration on all mounted migration surfaces.

#### 4.7.2 Apply-all review modal (batch inputs)

The apply-all body (`force_apply`, `force_reason`, `confirmed`, `confirm_token`, `backup_id`, `idempotency_key`) is **batch-level**, not per-item. There are no per-row form fields.

The modal renders:

- A read-only review list of pending migrations in execution order, each row showing `label`, `version`, `risk_level` badge, `requires_confirmation` icon, `approval_status`, and `has_conflict` badge. Rows are visual — no per-row controls.
- One batch-level section with `confirmed` toggle + `confirm_token` field (when any listed row has `requires_confirmation` or the response to a first submit returned `CONFIRMATION_REQUIRED` / `BATCH_GOVERNANCE_INPUT_REQUIRED`).
- One batch-level backup picker (cross-domain to backups) when any listed row's `risk_level` is in the effective policy's `backup_required_risk_levels`.
- One batch-level force-apply section (toggle + `force_reason` textarea) gated on `force_apply_allowed` for the user's role per effective policy.
- Submit disabled until every backend-declared blocker has a filled input.

`BATCH_GOVERNANCE_INPUT_REQUIRED` is treated as "reveal the batch-level inputs and re-enable submit," not "collect per-row inputs."

#### 4.7.3 Split modal (statement partitioner)

The API doc's split body requires `groups[].statement_indexes` (zero-based, unique within a group, 1–500 items each, 2–100 groups). The frontend does not parse SQL to derive indexes — the source of truth for statement segmentation is a call to `explainConflicts` when available (its projected-changes response indexes statements) or, when only the raw migration is present, a client-side split on `;` with statement boundaries surfaced as a read-only preview.

The modal renders:

- The migration's `up_sql` as a numbered read-only statement list. Statement 0, 1, 2… — the numbering is the statement_indexes value.
- A group list. Each group has a label field and a checkbox column for every statement. Selecting a statement checkbox in group N unchecks it in every other group (indexes are unique across a group but the modal enforces the stricter "each statement in exactly one group" rule to avoid dropped/duplicated SQL).
- "Add group" / "Remove group" buttons (2–100 groups enforced).
- A live warning when any statement is unassigned or when a group has zero statements.
- Optional `comment` textarea.
- Submit sends `groups[]` with each group's `label` + `statement_indexes` in ascending order.

On success (`superseded_by_migration_ids` returned), the timeline row for the original is replaced by the returned `migrations[]` list; the modal shows the replacement count and closes.

#### 4.7.4 Rename suggestion → resolve handoff

`suggestRenameResolution` returns `suggestions[]` with `old_name`, `new_name`, `object_type`, `sql`, plus batch-level `risks[]`, `required_approval`, `required_confirmation`.

The conflict panel rename tab renders each suggestion as a card with the SQL and old→new pair; `risks[]` above the list as warnings; `required_approval` / `required_confirmation` as pre-submit notices.

On "Apply this suggestion", the panel calls `resolve(migrationId, { strategy: "convert_to_rename", rename_suggestion_index: N })` where `N` is the suggestion's zero-based index. The `resolve` response is the new migration, which replaces the original in the timeline. No client-side rename SQL is generated — the backend owns the rewrite.

#### 4.7.5 Conflict diff schema scoping

`conflictDiff` accepts an optional `schema_name` query param. The conflict panel renders a schema selector only when the summary's `affected_objects` span more than one schema; otherwise the panel calls `conflictDiff` without `schema_name` and hides the selector. Selecting a schema re-issues `conflictDiff` with `schema_name` set and aborts the prior in-flight request. "All schemas" clears `schema_name` and re-fetches unfiltered.

#### 4.7.6 Reviewer eligibility resolution

The approval request modal needs an eligible-reviewer list. Cross-domain read: fetch workspace members from the existing team/members store (workspace-scoped, already loaded by `/w/[workspaceSlug]/+layout.server.ts`) and filter by:

- Not the current user, unless `effective_policy.self_approval_allowed` is `true`.
- Role in the set implied by `effective_policy.review_required_risk_levels` and the migration's `risk_level` (admin+ for `destructive` and `security_sensitive`, editor+ for `risky`).

The reviewer selector renders eligible members grouped by role; ineligible members are hidden, not disabled, so the list is not noisy. If the list is empty, submit is disabled with an explanation of the required role — this is the `REVIEWER_REQUIRED` blocker pre-empted client-side.

The queue's per-request reviewer avatars pull display names from the same members store; when a reviewer_id is not in the current members list (former member), render "Former member" without exposing the id.

#### 4.7.7 Diagnostics `backfill_safety` panel

The response is `{ contract: "migration_rollout_diagnostics.v1", status, total_findings, checks, backfill_safety }`. The page renders:

- Header with the overall `status` badge (`pass` green, `warning` amber), `total_findings` count, and `generated_at` relative time.
- `checks` as a section of collapsible cards, one per key in the object; each card's title is the key, body is the check's structured detail (values rendered as a definition list; nested objects rendered recursively with a two-level depth cap before falling back to a JSON viewer).
- `backfill_safety` as a separate section (visually distinct) titled "Backfill safety" with the same recursive rendering. A warning banner if any child field's `status` is `warning`.
- A "Re-run diagnostics" button that re-calls `diagnostics` and replaces the report; the button shows loading state, not a full page skeleton.

The panel does not interpret specific check names — new checks added to the backend surface automatically via the recursive renderer. Contract version `migration_rollout_diagnostics.v1` is asserted on parse; unknown contract versions render a "Report format is newer than this UI supports — [Open raw JSON]" fallback rather than crashing.

#### 4.7.8 Effective-vs-explicit governance policy rendering

`getGovernancePolicy` returns `{ requested_scope, policy, effective_policy }`.

The settings page renders one form bound to `policy` (the explicit configuration at the current scope). Each field shows:

- The value from `policy` when non-null (editable).
- When `policy` is null (no explicit value at this scope), the field renders the value from `effective_policy` in a muted style with a small "Inherited from workspace" (or "workspace default") label, and a "Set here" affordance to lift it into `policy` for editing.

A read-only "Effective policy" side panel shows the full `effective_policy` for reference — always visible, always current post-save.

`version` is displayed as a small "Policy version N" chip in the form header. On save (`updateGovernancePolicy`), `expected_version` is set from this chip. `OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH` triggers a modal: "Someone else changed the policy. Reload to see the current version, then re-apply your changes." — the modal reloads on confirm, discarding local edits after a second confirmation, or copies local edits to the clipboard for manual re-entry.

`environment_id` query param is exposed as an "Environment scope" selector at the top of the page; changing it reloads `policy` + `effective_policy` for that scope.

#### 4.7.9 Timeline row actions per execution status

Actions visible per `execution_status` (in the row's action menu):

| Action                | `pending` | `applied` | `failed` | `rolled_back` | `superseded` |
| --------------------- | :-------: | :-------: | :------: | :-----------: | :----------: |
| Open detail           |     ✓     |     ✓     |    ✓     |       ✓       |      ✓       |
| Apply                 |     ✓     |           |    ✓     |       ✓       |              |
| Rollback              |           |     ✓     |          |               |              |
| Delete                |     ✓     |           |    ✓     |       ✓       |              |
| Export as Alembic     |     ✓     |     ✓     |    ✓     |       ✓       |      ✓       |
| Open conflict panel   |  ✓ if `has_conflict` |  |  ✓ if `has_conflict` | ✓ if `has_conflict` |  |
| Split                 |     ✓     |           |    ✓     |       ✓       |              |
| Request approval      | ✓ if `approval_status ∈ {null, "not_required"}` |  | ✓ | ✓ |  |
| Save-as-migration → replace | (n/a — save-change modal only creates)                                  |

Additional gates that apply regardless of status:

- `is_archived_series` disables Apply, Rollback, Delete, Split, Request approval.
- Read-only connection (from connection layout) disables Apply, Rollback, Delete, Split, Request approval.
- Insufficient role hides actions the role cannot invoke (admin-only actions hidden for editor; editor-only actions hidden for viewer).
- `apply_lease_state.applying === true` disables Apply, Rollback, Apply-all across all rows for the connection.
- `baseline_rollback_forbidden` (from a prior rollback failure or the backend flag on the row) permanently disables Rollback for baseline records.

#### 4.7.10 Promotion bundle: viewer vs download

`getPromotionBundle` returns a full payload — potentially large. The bundle viewer panel is the default rendering; download is opt-in.

- Panel opens with a summary header (`bundle_checksum`, `signature` verified/absent badge, `expires_at` with expired warning, `encryption_key_id` if present, `redaction_summary` count).
- Body shows `bundle.migrations[]` as a virtualized list — each row lazily expands to show the migration's SQL and metadata.
- "Copy checksum" and "Copy signature" buttons for out-of-band verification.
- "Download bundle" button generates a JSON file from the response payload and triggers a browser download — no separate backend route, no additional fetch. Filename: `promotion-run-{promotion_run_id}-bundle.json`.
- When `expires_at` is in the past, the panel renders the summary in a warning state and disables Download (the exported file would carry an expired bundle); the user is directed to re-create the run.

---

## 5. Cross-domain save-change payload contract

The save-as-migration flow is shared by schema editor, table settings, AddColumnDrawer, schema history-diff, AI SQL, and manual create. The modal never invents SQL, risk, confirmation, migration order, series order, schema epoch, conflict state, or approval requirements — callers pass backend-authored payloads and typed refresh callbacks.

```ts
export type MigrationSaveChangeSource =
  | "schema_editor"
  | "table_designer"
  | "table_settings"
  | "ai_sql"
  | "manual"
  | "history_diff";

export type MigrationSaveRefreshTarget =
  | "schema"
  | "table_schema"
  | "table_overview"
  | "pending_changes"
  | "timeline"
  | "migration_detail"
  | "schema_epoch"
  | "ai_task";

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
```

Rules:

- **Validate is always required before create.** Simulate is optional preview; failed simulation yields warnings, not authorization.
- **Series handling.** If `create` does not accept `series_id`, `activeSeriesId` is display-only and `requestedSeriesId` is ignored. Archived/merged/abandoned series never selectable.
- **Active-series drift.** If active series changes while modal is open, show stale-series warning and require refresh before submit.
- **No client drafts.** Submit creates a pending migration record. Draft support requires a documented backend route added first.
- **Post-create refresh.** Caller executes every target in `callerRefresh`:

| Target             | Action                                                                   |
| ------------------ | ------------------------------------------------------------------------ |
| `timeline`         | Refresh timeline state or invalidate the timeline route data.            |
| `migration_detail` | Load the created migration in detail panel (when caller wants it opened).|
| `schema`           | Refetch schema overview.                                                 |
| `table_schema`     | Refetch selected table schema.                                           |
| `table_overview`   | Refetch table pending migration summary.                                 |
| `pending_changes`  | Refetch pending schema-change banners.                                   |
| `schema_epoch`     | Feed returned epoch/checksum to `schema-epoch` store, or refetch.        |
| `ai_task`          | Mark AI task result registered.                                          |

---

## 6. State modules (minimum set)

These are the only migration state modules to build. Anything beyond this list needs justification against the SoT chain — pages should call `MigrationsApi` directly with these shared primitives.

| Module                                     | Purpose                                                                                | Owned surfaces                                          |
| ------------------------------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `idempotency.svelte.ts`                    | `MigrationIdempotentSubmitGuard`                                                       | Every mutation modal.                                   |
| `failure-recovery.ts`                      | Pure map `MigrationFailureType → recovery descriptor` (surface + UI element + hints).  | Apply blocker panel, every mutation error branch.       |
| `apply-status-poller.svelte.ts`            | Shared poller wrapper with teardown, connection-scope check, hidden-tab throttling.    | Timeline, apply blocker, promotion apply.               |
| `timeline-state.svelte.ts`                 | Timeline list + filters + selection + refresh + local replace/remove after mutation.   | Timeline page, table overview inline summary, history-diff. |
| `detail-state.svelte.ts`                   | Detail load + tab state + diff/explain/suggest sub-loads + abort on id change.         | Detail panel, detail deep-link page.                    |
| `approval-poll-registry.svelte.ts`         | Per-migration approval-status pollers with final-state stop and duplicate protection.  | Approval widget wherever hosted.                        |
| `series-state.svelte.ts`                   | Series list/tree + selected + compare cache + operation lock detection.                | Series page, series selector, timeline series filter.   |
| `promotion-state.svelte.ts`                | Environments + active run + wizard step state + drift/import/apply lifecycle.          | Promotion hub page.                                     |

Modules that were in the prior plan but are **not** built as separate stores (page-local `$state` + `MigrationsApi` is enough): `applyFlowState`, `governanceState`, `applyWindowState`, `auditState`, `notificationOutboxState`, `diagnosticsState`. Each is a single page with a small mutation surface — a store adds no reuse.

---

## 7. Coverage script (single drift guard)

`scripts/test-migrations-surface-coverage.mjs` — one script, four assertions.

1. **Route coverage.** Parse route headers in `src/docs/api/migrations.md`; parse method call sites in `src/lib/api/engine/migrations.ts`; parse the tables in § 1 of this file. Assert:
   - Every doc route appears in this file's route table OR is listed in § 1.7 (not-surfaced) with a reason.
   - Every route in this file's route table has a matching method in `migrations.ts`.
   - Every method in `migrations.ts` (excluding helpers) has a row in this file.
2. **Error-code coverage.** Assert every value in `MIGRATION_ERROR_CODES` (`migrations.ts:353-368`) appears as a row in § 3, plus the fixed set `token_expired`, `validation`, `unknown`.
3. **Route file coverage.** Assert every page listed in § 4.1 has a `+page.svelte` file at the exact path, and every path uses `[workspaceSlug]` and `[connectionId]` (no `[connId]`).
4. **Placement uniqueness.** Assert every route in § 1 has exactly one `Primary owner`. `Also reached from` values are informational only.

Package script: `"test:migrations-surface": "vite-node scripts/test-migrations-surface-coverage.mjs"`, invoked as `pnpm test:migrations-surface` (this repo uses pnpm; `pnpm-lock.yaml` is the lockfile). The existing `test:migrations` script composition in `package.json` uses `npm run` internally as project convention — do not rewrite it; only user-facing invocations run through `pnpm`.

This is additive to the existing per-route contract scripts (`test:migrations-list`, `test:migrations-apply`, etc.) in `package.json`, which check the API layer against the doc endpoint-by-endpoint. `test:migrations-surface` is one layer up — it checks that the surface map, the API layer, and the doc all agree on the route set and every capability has a placement.

---

## 8. Implementation order

Dependency-strict. Each step is complete before the next starts.

**Foundations (0)**
1. Add `idempotency.svelte.ts` + tests.
2. Add `failure-recovery.ts` + tests (keyed off `MigrationFailureType`).
3. Add `apply-status-poller.svelte.ts` + tests.
4. Add `test:migrations-surface` coverage script; capture initial failures as the implementation checklist.

**Core (1)**
5. `MigrationApplyBlockerPanel` (§ 4.2.4) — every code in § 3 branch present, generic fallback last.
6. `MigrationValidationPanel` (§ 4.4.2).
7. `MigrationDetailPanel` + `detail-state.svelte.ts` (§ 4.2.1, § 6).
8. `timeline-state.svelte.ts` + timeline page (§ 4.1.1).
9. Fix broken `PendingChangeBanners` links + regression test (§ 4.5).

**Mutations (2)**
10. Apply confirmation modal wiring apply blocker panel (§ 4.3).
11. Rollback / delete / export modals (§ 4.3).
12. Apply-all review modal (§ 4.3).

**Conflicts (3)**
13. `MigrationConflictPanel` (§ 4.2.2).

**Approvals (4)**
14. `approval-poll-registry.svelte.ts` (§ 6).
15. `MigrationApprovalWidget` (§ 4.2.3).
16. Approval queue page (§ 4.1.3).

**Save-change (5)**
17. `MigrationSaveChangeModal` (§ 5).
18. `MigrationSeriesSelector` (§ 4.4.5).
19. Manual create modal (§ 4.3).
20. Wire schema editor / table settings / AddColumnDrawer / history-diff / AI SQL through the modal (§ 4.5).

**Series (6)**
21. `series-state.svelte.ts` + series page (§ 4.1.4).
22. Compare / rebase / merge / simulation panels + modals.

**Governance (7)**
23. Governance settings page + apply-window modals (§ 4.1.5).
24. Deep-link `outside_apply_window` blocker to this page for admins.

**Promotion (8)**
25. `promotion-state.svelte.ts` + promotion hub page (§ 4.1.9).

**Admin (9)**
26. Audit page + retention modal (§ 4.1.6).
27. Notification outbox page + retry/dead-letter/cancel modals (§ 4.1.7).
28. Diagnostics page (§ 4.1.8).

**Verification (10)**
29. `pnpm test:migrations-surface` — resolve all four assertions.
30. Co-located vitest suites for every state module + panel/modal.
31. `pnpm check` + `pnpm lint` clean.
32. Manual pass: create migration, save schema change, apply with blocker, approval request/review, resolve conflict, series switch, rebase/merge, promotion drift/import/apply, governance/apply-window edit, audit retention, notification outbox actions, diagnostics.

---

## 9. What this replaces

- `plan/migrations/migrations-capabilities-route-plan.md` → stub, points here.
- `plan/migrations/migrations-implementation-blueprint.md` → stub, points here.
- `plan/migrations/todo.md` → regenerated from § 8 above.

## 10. Change control

Any change to `src/docs/api/migrations.md` requires:

1. Update `src/lib/api/engine/migrations.ts` and `src/lib/api/types.ts` to match.
2. Update this file's § 1 and § 3 tables.
3. Re-run `pnpm test:migrations-surface`.
4. Update whichever section of § 4 owns the affected capability.

If the API doc adds a route with no clear placement, the change is blocked until this file assigns one. Unknown power, unused power, and misused power are all coverage-script failures.
