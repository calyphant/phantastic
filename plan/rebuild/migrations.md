# Migrations

How a connection's migrations are viewed, written, applied, reverted, branched, governed and promoted. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/migrations-frontend-guide.md` (the mental model and the rules the console must not break), `src/docs/api/migrations.md` (every route), `src/docs/api/sse-pubsub-websocket.md`.

## The model in one paragraph

A connection has one or more **series** (branches); exactly one is active, and new migrations always join the tail of the active series. A **migration** is `up_sql` plus optional `down_sql` at a fixed position. Its `execution_status` is `pending`, `applied`, `failed`, `skipped` or `superseded`; `has_conflict` and `apply_lease_state` cut across it. Applying runs `up_sql` on the real database, behind an optional per-connection **governance** stack (approvals, apply windows, backup requirement, force-apply audit). The backend owns every one of these facts; the console displays them and asks for actions.

## Where migrations come from

Every path that changes a schema ends in this one timeline, so the timeline is the place to see what is about to happen to a database.

| Origin                                                           | Route that creates the migration                    |
| ---------------------------------------------------------------- | --------------------------------------------------- |
| Written by hand                                                  | `POST /migrations/{id}` from the new migration page |
| Schema section, with `apply_mode` `pending` or `review_required` | any schema-change route                             |
| A reviewed diff                                                  | `POST /schema/{id}/diff-migration`                  |
| Edits since the editing snapshot                                 | `POST /schema/{id}/auto-migrate`                    |
| AI-generated SQL                                                 | `POST /ai/{id}/sql/migration`                       |
| Import schema shortcuts                                          | `POST /tables/{id}/import/schema/*`                 |
| Monitoring recommendation                                        | `POST /monitoring/{id}/recommendations/apply`       |
| Out-of-band DDL adopted                                          | `POST /migrations/{id}/drift/adopt`                 |
| Restore needing dropped tables back                              | `POST /backups/{id}/{backup_id}/recreate-tables`    |
| Rewind                                                           | `POST /migrations/{id}/rewind-apply`                |
| Promotion from another connection                                | `POST /migrations/promotion-runs/{run}/import`      |

Rows carry `actor_kind`, `provenance` and `is_external_capture`, so the timeline shows each row's origin as a badge and can filter by it.

## Pages

All under `/w/[workspaceId]/c/[connectionId]/migrations`. A sub-navigation sits under the section header: Timeline, Branches, Approvals, Governance, Activity. The branch switcher sits in the section header on every migrations page and on the Schema section.

| Page                                           | What it is                                                                                                                                                                                                                                                                                                                                      | Main routes                                                                                                                         |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `/migrations` (Timeline)                       | Every migration of the connection in the order returned. Header: pending count, "Apply all", "New migration", conflict banner, apply-lease banner. Facet filters (status, branch, origin) without reordering. Row actions by status (below). A row opens its detail page. Selecting two rows opens "Compare schema at these points" in a panel. | `GET /migrations/{id}`, `GET .../conflicts`, `POST .../apply-all`, `POST /schema/{id}/history-diff`                                 |
| `/migrations/new`                              | SQL editor for `up_sql` and `down_sql`, label, "Validate", "Create". An AI tab writes SQL from a sentence. Warns when `down_sql` is empty that rollback will not be possible.                                                                                                                                                                   | `POST .../validate`, `POST /migrations/{id}`, `POST /ai/{id}/sql`                                                                   |
| `/migrations/[migrationId]`                    | One migration. Header: status, risk, branch, origin, actions. Tabs: SQL (up and down), Conflicts (when `has_conflict`), Approval (when governance asks for it), History (events for this migration). Menu: Split, Export as Alembic, Delete.                                                                                                    | `GET .../{migration_id}`, `GET .../conflict-diff`, approval routes, `POST .../split`, `GET .../export`, `DELETE .../{migration_id}` |
| `/migrations/revert`                           | Go back to an earlier point: pick a target on the timeline, see what would be dropped and how much data is at risk, confirm. Offers rollback-to or rewind depending on the connection's policy (below).                                                                                                                                         | `rollback-to` and `rewind-plan` with their `simulate` routes, `rewind-apply`                                                        |
| `/migrations/branches`                         | Canvas of the series tree (four edge kinds) with a list view beside it. Selecting a branch opens its panel: details, pending count, Simulate, Activate, Archive or Restore, Rename, Delete, "Compare with...", "Promote...".                                                                                                                    | `GET .../series/tree?limit=500`, `GET .../series/{series_id}`, `POST .../simulate`, series mutations                                |
| `/migrations/branches/compare?source=&target=` | Merge preview: common ancestor, divergent migrations, object collisions, whether merge is safe. Actions: Rebase, Merge (move or squash).                                                                                                                                                                                                        | `GET .../compare/{target}`, `GET .../merge-conflicts/{target}`, `POST .../rebase`, `POST .../merge`                                 |
| `/migrations/approvals`                        | Approval requests for the connection, filtered to pending by default, by risk and age. A row opens the migration's Approval tab.                                                                                                                                                                                                                | `GET .../approval-requests`                                                                                                         |
| `/migrations/governance`                       | Tabs: Policy (owner edits, everyone reads the effective policy), Apply windows (weekly grid), Force-apply log, Diagnostics (admin).                                                                                                                                                                                                             | `GET`/`PUT .../governance-policy`, apply-window routes, `GET .../force-audits`, `GET .../admin/diagnostics`                         |
| `/migrations/activity`                         | Tabs: Events (hash-chained log with "Verify chain" and retention holds) and Deliveries (admin: notification outbox with retry, cancel, dead-letter and "Dispatch now").                                                                                                                                                                         | `GET .../events`, `GET .../events/verify`, retention routes, `GET .../notifications` and its admin actions                          |
| `/migrations/promote/[runId]`                  | Promotion wizard (below). Started from a branch's "Promote..." action.                                                                                                                                                                                                                                                                          | promotion-run routes                                                                                                                |

Workspace level: `/w/[workspaceId]/settings/environments` holds promotion environments (`GET`/`POST`/`PATCH`/`DELETE /migrations/environments`).

## Timeline and branches in detail

A sample of both views is in [samples/migrations.html](./samples/migrations.html).

**How they relate.** The timeline is the list of migrations; the branches view is the same migrations grouped into series and drawn as lanes. A row's `series_id`, `series_name`, `is_active_series` and `is_archived_series` tie the two together, and `GET .../series/tree` returns each series with its own `migrations[]`.

**Timeline**

- **Scope**: "Active branch" by default (`is_active_series`), with "All branches" beside it. Rows of archived, merged or abandoned series (`is_archived_series`) are dimmed and have no actions.
- **Order**: as returned: by `order_index` across the whole connection, so with "All branches" rows of different branches are interleaved. Paging uses `limit` (up to 500) and `offset`; "Load more" appends below without re-sorting, and the list reloads from the start on socket reconnect. With all branches shown, each rail node takes its branch's colour and the rail is drawn per branch, not as one line.
- **Rail**: a vertical line with one node per row, styled by `execution_status`: applied filled, pending outlined, failed red, skipped grey with strikethrough, superseded dashed and linked to its replacement.
- **"Database is here" marker**: drawn after the last row of the active branch whose `execution_status` is `applied`. It only places a line; it never changes or infers a status.
- **Row content**: the display `status` badge, one per value: `applied`, `failed`, `blocked_validation`, `blocked_conflict`, `applying`, `pending`, and `needs-review` (which only replaces `pending`); any other value gets the generic badge. Then label, `version`, branch, origin badge from `generated_by` (`manual`, `diff`, `ai`, `auto`, `restore`, `promotion`, `baseline`), `risk_level`, approval progress (`received_approvals` of `required_approvals`), and "N earlier migrations must apply first" from `pending_predecessor_count`. The display badge uses `status`; actions use `execution_status` only.
- **Filters**: status, origin, and "affects table" (`table_name`, server-side). Filters hide rows; they never reorder them.

**Branches**

- **Switcher**: a pill in the page header, always showing the active branch. It lists branches from the tree, active first is not assumed: the order is the tree's. Archived and merged branches are greyed. "Make active" is a confirm dialog saying new migrations from everyone will join that branch; the response's `pending_count` and `warnings` are shown after.
- **Canvas**: one lane per series, coloured; nodes styled like the rail. Edges, as the guide defines them: chain edges (`parent_id`), fork edges (`base_migration_id` to the series' first migration), merge arcs (`merged_into_series_id`, and `merged_into_migration_id` when set), conflict edges (`conflict_edges`, weighted by `severity`: `hard_block`, `review_required`, `ordering`, `info`), and dashed lineage from superseded nodes to `superseded_by_migration_id`. `limit=500` for the canvas, the default 100 for the switcher.
- **List view** beside the canvas for keyboard and screen-reader users: one row per series with status, pending, applied and failed counts, last activity, and the same actions.
- **Branch panel** on selection: fork point, counts, conflict and approval summaries, then Simulate, Compare with..., Promote..., Make active, Rename, Archive or Restore, Delete (leaf and unreferenced only).
- **New branch**: name, description, fork point (`base_migration_id`, default the active head), "Copy pending changes" (`copy_pending_changes`), and "Make active now" (`activate`).

## Data rules

These come straight from the guide's "never do" list and are tested, not just followed.

- **One load, then patches.** `GET /migrations/{id}` is the ground truth on page load and on socket reconnect. A mutation's response replaces the row it touched; socket events patch rows other people touched. The list is never refetched on every event.
- **Order is the backend's.** The returned order is rendered as is. Filters hide rows; nothing sorts them.
- **Status is the backend's.** `execution_status` is read, never computed from other fields. A status value the console does not know renders as "Unknown" with no actions (A6).
- **Governance is optional.** Approval, window and backup UI appears only when the row carries `approval_status`, `apply_window_status` or `backup_requirement`.
- **No polling** for state changes. Waiting happens on the action response or the socket. `migration_apply_started` disables Apply for everyone the moment an apply begins; `GET .../apply-status` is read on page load, focus and reconnect as a fallback, never on a timer.
- **Schema caches follow epochs.** `migration_applied` carries `schema_epoch` and `object_schema_epochs`; the Schema and Tables queries for those objects are invalidated from them.
- **Idempotency keys** are generated once per user intent (one dialog), kept across retries of that intent, and sent in the body.

## Row actions

| `execution_status` | Actions offered                                                              |
| ------------------ | ---------------------------------------------------------------------------- |
| `pending`          | Apply (unless a blocker below), Resolve (when `has_conflict`), Split, Delete |
| `applied`          | Rollback (only when `down_sql` exists; admin)                                |
| `failed`           | Retry apply, view `error`, Rollback when partly applied                      |
| `skipped`          | None                                                                         |
| `superseded`       | None; struck through, linked to `superseded_by_migration_id`                 |
| anything else      | None; shown as unknown                                                       |

Across every row:

- `apply_lease_state?.applying === true` on any row, or `applying` from `GET .../apply-status`, disables Apply and Rollback on every row, with "Someone is applying a migration on this connection".
- `has_conflict` blocks Apply and shows the conflict badge.
- Rows with `rolled_back_at` never offer Delete; they are history.
- Viewers and share-link guests see no actions.

## Apply

One flow serves a single row, "Apply all" and the last step of promotion.

1. **Before the click**, the button explains what will stop it, from the row: needs approval, outside a window (with the next opening), backup required, apply in progress, conflict, parent not applied.
2. **The request** carries an idempotency key, and `confirmed` plus `confirm_token` when the previous answer asked for confirmation.
3. **The answer:**

| Answer                                                                             | What the console does                                                                                                                    |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 200                                                                                | Replace the row; ignore the matching socket event if it arrives after                                                                    |
| 409 with `next_actions`                                                            | Show each action as a button: request approval, wait for the window, take or pick a backup, apply the parent first, resolve the conflict |
| `CONFIRMATION_REQUIRED`                                                            | Confirm dialog showing the SQL and risk; resend with the token                                                                           |
| `BACKUP_REQUIRED`                                                                  | Take a backup now, or pick a recent one; resend with `backup_id`                                                                         |
| `OUTSIDE_APPLY_WINDOW`                                                             | Show when the next window opens                                                                                                          |
| `PENDING_PREDECESSORS`, `PARENT_NOT_APPLIED`                                       | Link to the migration that must go first                                                                                                 |
| `UNRESOLVED_CONFLICTS`                                                             | Open the Conflicts tab                                                                                                                   |
| `APPLY_LOCK_CONTENTION`                                                            | "Someone else is applying"; the lease clears over the socket                                                                             |
| `PROJECTED_CHAIN_VALIDATION_FAILED`, `BATCH_GOVERNANCE_INPUT_REQUIRED` (apply all) | Show which migration in the chain fails, or ask for the batch input                                                                      |
| `STALE_IDEMPOTENCY_KEY`, `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST_HASH`      | New key, ask the user to confirm again                                                                                                   |
| any other code                                                                     | Show `message`; no automatic retry                                                                                                       |

4. **Force apply** is a second, separate step. It appears only after a 409 and only when `force_apply_allowed` is true. Its dialog needs a typed reason (1 to 2000 characters) before the button enables, and `force_apply` is never preset. Every use lands in the Force-apply log. A caller whose role is not in the policy's `force_apply_allowed_roles` (default owner and admin; the set may have gaps) gets `403 INSUFFICIENT_ROLE` before any work, on single apply, apply all and promotion apply (it was a `409` before 2026-11-22). The refusal is shown with the roles it names, through `roleRefusalMessage`.

## Going back

| Need                                                                                    | Route                                                                                                                                               | Who                                                                                                           |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Undo one applied migration                                                              | `POST .../{migration_id}/rollback` with `reason` (10 or more characters after trimming), `confirmed`, `confirm_token`, `backup_id`, idempotency key | admin                                                                                                         |
| Return to a known point                                                                 | `rollback-to/{target}/simulate`, then `rollback-to/{target}` (one transaction, newest first)                                                        | admin; offered only when the policy's `rollback_to_allowed` is true (`409 ROLLBACK_TO_NOT_ALLOWED` otherwise) |
| Return to a known point with a forward-only compensating migration (time-travel rewind) | `rewind-plan`, `rewind-plan/simulate`, then `rewind-apply` with `auto_backup` or `backup_id` when `requires_snapshot`                               | offered only when the policy's `rewind_allowed` is true; admin to apply, viewer to preview                    |

`ROLLBACK_ORDER_VIOLATION` returns `next_actions` such as `rollback_head_first`; the dialog shows them. `BASELINE_ROLLBACK_FORBIDDEN` and `IRREVERSIBLE_CHAIN_MIGRATION` explain why a target cannot be reached.

## Conflicts

- **Banner**: `GET .../conflicts` on the timeline when any pending row has a conflict.
- **Diff**: the Conflicts tab renders `conflict-diff`: affected objects before and after, and the recommended actions.
- **Resolve**: exactly the six strategies the backend accepts (`accept`, `rebase`, `skip`, `squash`, `split`, `convert_to_rename`), ordered by the recommendation. `convert_to_rename` uses `suggest-rename-resolution` to fill its choices.
- **Explain with AI** (`explain-conflicts`) is advisory only, needs editor role and AI quota, and never resolves anything itself.
- **Split** partitions the SQL into groups the user chooses; the original becomes `superseded`.

## Branches

- **Switcher**: in the section header; lists branches from the tree with the active one marked.
- **Activate** affects everyone on the workspace, so it is a confirm dialog that says so (admin).
- **Canvas**: the tree from `series/tree?limit=500`, drawn with the four edge kinds from the guide; pan, zoom, select.
- **Compare, rebase, merge**: always through the compare page, which loads `compare` and `merge-conflicts` first and only enables Merge when `can_merge` is true.
- **Delete** only for unreferenced leaf branches; `ACTIVE_SERIES_CANNOT_BE_DELETED`, `SERIES_HAS_CHILD_BRANCHES` and `SERIES_HAS_APPLIED_MIGRATIONS` explain refusals.
- **Simulate** shows the schema after the branch's pending migrations, before anything is applied.

## Governance

- **Policy**: shows `effective_policy` to everyone and the explicitly set `policy` beside it. The owner edits and saves with `expected_version`; `OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH` reloads it and asks the owner to reapply their change.
- **Approvals**: request (editor), review (admin; no self-approval, a rejection needs a comment), cancel (admin), and a comment thread. Approval changes arrive on the socket as governance events (below); an open Approval tab matching the event's `migration_id` refetches `approval-status`.
- **Apply windows**: a weekly grid, not a cron field; each window lists the risk levels it covers and its time zone. A window may cross midnight (end before start); only equal start and end times are refused (`GOVERNANCE_POLICY_MALFORMED`, 409), as is an unknown time zone. Delete sends `confirm_delete: true` after a confirm dialog.
- **Force-apply log**: read-only, admin; retention holds per record.
- **Diagnostics**: admin-only pass and warning checks.

## Promotion

A wizard at `/migrations/promote/[runId]`, resumable because the run lives on the backend (`GET /migrations/promotion-runs/{run}`):

1. **Select**: source branch and target environment (from the environments list); `POST /{source}/series/{series}/promotion-runs`.
2. **Drift check**: `POST .../drift-check`; a `blocked` result stops the wizard and shows the drift report.
3. **Review**: drift report, bundle contents and checksum (`GET .../bundle`).
4. **Import**: `POST .../import`; items gain `target_migration_id`.
5. **Apply**: `POST .../apply` through the same apply flow, with the current target schema epoch and checksum. `PROMOTION_DRIFT_STALE` sends the user back to step 2.

"Cancel promotion" is available on every step until apply succeeds.

## Realtime

From the workspace socket, filtered by `connection_id`. Payload fields as given by the backend; the socket doc does not list them yet (open item 2).

| Event                                                                                                                                                                                                                                                                               | Payload                                                                                                                | Effect                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migration_apply_started`                                                                                                                                                                                                                                                           | `connection_id`, `migration_id`, `migration_version`, `migration_label`, `migration_status` (`applying`), `emitted_at` | Disable Apply and Rollback on every row of that connection until the matching applied or failed event                                                                                   |
| `migration_applied`                                                                                                                                                                                                                                                                 | `connection_id`, `migration_version`, `migration_label`, `schema_epoch`, `object_schema_epochs`                        | Patch the row; invalidate Schema and Tables queries by the epochs                                                                                                                       |
| `migration_failed`                                                                                                                                                                                                                                                                  | as above, with `error` instead of the epochs                                                                           | Patch the row to `failed`; notify if the current user started it                                                                                                                        |
| `migration_rolled_back`                                                                                                                                                                                                                                                             | `connection_id`, `migration_version`, `migration_label`                                                                | Patch the row back to `pending`                                                                                                                                                         |
| `schema_changed`                                                                                                                                                                                                                                                                    | `connection_id`, `change_kind`, `object_name`, `table_name`                                                            | Debounced refetch of the affected schema data                                                                                                                                           |
| `table_schema_epoch_changed`, `policy_metadata_refresh_required`, `connection_capabilities_changed`                                                                                                                                                                                 | not yet documented                                                                                                     | Refetch the table's structure, its policies, or the connection's capabilities                                                                                                           |
| Governance events: `type: "governance_event"`, with `event` one of `approval_requested`, `approval_approved`, `approval_rejected`, `approval_commented`, `approval_cancelled`, `approval_expired`, apply window, policy, series and promotion events, and `external_drift_detected` | `event`, `connection_id`, `migration_id`, `actor_id`, `data`, `event_id`                                               | Match on `event` and `migration_id`; refetch `approval-status`, the policy, windows, the branch tree or the promotion run as fitting. `external_drift_detected` shows the drift banner. |
| `ui_toast`                                                                                                                                                                                                                                                                          | not yet documented                                                                                                     | Show as a toast                                                                                                                                                                         |
| Reconnect                                                                                                                                                                                                                                                                           |                                                                                                                        | Reload the timeline and read `apply-status`                                                                                                                                             |

**Drift banner.** The governance policy read carries `drift` (`last_scan_at`, `detected_at`, `last_attempt_at`, `last_error`, `consecutive_failures`), which is not part of the policy itself. A scan that keeps failing leaves `last_scan_at` where it was, so the console reads `consecutive_failures` and `last_error` and shows "Drift isn't being checked: {last_error}" rather than a clean state; `drift_scan_failing` (socket, governance event and notification) is sent once at the third failure in a row. While `detected_at` is set, the timeline shows "Changes were made outside Calyphant on {date}" with "Adopt changes" (`POST .../drift/adopt`); adopting clears it. `last_scan_at: null` means never scanned, shown as unknown, not as clean. An `external_drift_detected` socket event refetches the policy so the banner appears without a reload.

## Roles

| Action                                                                                                                                                                                                    | Minimum role |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Read anything, validate SQL, simulate, preview rewind, compare branches                                                                                                                                   | viewer       |
| Create, apply, apply all, resolve, split, delete a migration, create a branch, request approval, comment, adopt drift                                                                                     | editor       |
| Rollback, rollback-to, rewind apply, review or cancel approvals, activate, archive, restore, rename, delete, rebase or merge branches, apply windows, force-apply log, deliveries, diagnostics, promotion | admin        |
| Governance policy                                                                                                                                                                                         | owner        |

## Answered backend questions

| Question                 | Answer                                                                                                                                                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overnight apply windows  | Supported; the guide is right. Only equal start and end, or an unknown time zone, are refused. The changelog line saying otherwise is stale.                                                                              |
| Apply status and polling | `migration_apply_started` is on the socket. Read `apply-status` on load, focus and reconnect, not on a timer.                                                                                                             |
| Approval updates         | Broadcast as governance events (`type: "governance_event"`, name in `event`).                                                                                                                                             |
| Socket event catalogue   | Lifecycle events are in the guide's section 10; the console should also handle the three refresh events, governance events and `ui_toast`.                                                                                |
| Detecting drift          | `drift {last_scan_at, detected_at}` on the governance policy read, plus the `external_drift_detected` event.                                                                                                              |
| Scan health (2026-11-25) | `drift {last_attempt_at, last_error, consecutive_failures}`, plus `drift_scan_failing` after three failures in a row.                                                                                                     |
| Read-only connections    | Creating and stacking migrations works on a read-only connection; apply, apply all, rollback, rollback-to, rewind and promotion apply are refused with `READ_ONLY_CONNECTION` or `ACCESS_UNVERIFIED` before any SQL runs. |
| Rollback-to or rewind    | `rollback_to_allowed` (default true) gates rollback-to; `rewind_allowed` (default false) gates rewind.                                                                                                                    |
| Export path              | `GET /migrations/{connection_id}/{migration_id}/export`; the guide is wrong.                                                                                                                                              |

## Open items

None for the backend. Shipped in 1703d88: `rollback_to_allowed` on the governance policy (rollback-to is offered only when it is `true`; `409 ROLLBACK_TO_NOT_ALLOWED` otherwise) and the `drift` block used by the drift banner.

Answered by the backend: overnight windows are allowed; `migration_apply_started` is on the socket; approvals and other governance changes arrive as governance events; the socket doc lists every domain event; `drift/adopt` writes `external_drift_captured`; the timeline is ordered by `order_index` across branches; the display status values are listed above; the export path is `/{connection_id}/{migration_id}/export`.
