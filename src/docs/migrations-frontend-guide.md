# Migrations — Frontend Feature Guide

This is a companion to [`migrations.md`](./migrations.md), which is the
route-by-route API contract. That document tells you exactly what each
endpoint expects and returns. This document tells you **what features exist,
what screen or interaction each one powers, and when to reach for it.**

If you already know which route you need, go to `migrations.md`. If you're
deciding what to build or which endpoints a given screen needs, start here.

---

## Mental model in one paragraph

A **connection** (a customer's Postgres database) has one or more **series**
(branches). Exactly one series is **active** at a time — new migrations are
always created against the active series. A **migration** is a SQL change
(`up_sql` / optional `down_sql`) that lives at a position in a series and is
either pending, applied, failed, rolled back, or superseded. Applying a
migration is gated by a stack of optional governance controls (approvals,
apply windows, backups, force-apply audit) that a workspace can turn on per
connection/environment. Everything is workspace + connection scoped, and the
timeline updates in near-real-time via the workspace WebSocket.

---

## Feature map

| Feature | Screen / UI surface | Core routes |
| --- | --- | --- |
| [Migration timeline](#1-migration-timeline) | Main migrations page | `GET /{connection_id}` |
| [Author & validate SQL](#2-authoring-a-migration) | "New migration" editor | `POST /{connection_id}/validate`, `POST /{connection_id}` |
| [Apply / rollback](#3-applying-and-rolling-back) | Timeline row actions | `POST /{id}/apply`, `POST /{id}/rollback`, `POST /apply-all` |
| [Conflict resolution](#4-conflict-resolution) | Conflict banner + resolve modal | `GET /{connection_id}/conflicts`, `GET /{id}/conflict-diff`, `POST /{id}/resolve` |
| [AI conflict explanation](#5-ai-assisted-conflict-help) | "Explain this conflict" button | `POST /{id}/explain-conflicts`, `POST /{id}/suggest-rename-resolution` |
| [Split a migration](#6-splitting-a-migration) | "Split into steps" in resolve modal | `POST /{id}/split` |
| [Series / branching](#7-series-branching) | Branch switcher, branch tree view | `GET /series/tree`, `POST /series`, `.../activate`, `.../rebase`, `.../merge` |
| [Approvals](#8-approval-workflow) | "Request approval" flow, reviewer inbox | `POST /{id}/approval-requests`, `GET /{id}/approval-status`, `POST /{id}/approval-reviews` |
| [Apply windows](#9-apply-windows-maintenance-schedules) | Governance settings → schedule | `GET/POST/PATCH/DELETE /apply-windows` |
| [Governance policy](#10-governance-policy) | Governance settings page | `GET/PUT /governance-policy` |
| [Force-apply & audit](#11-force-apply-and-audit-trail) | Emergency-apply modal, audit log | `force_apply` on apply routes, `GET /force-audits` |
| [Environments & promotion](#12-environments-and-promotion) | Promote-to-staging/prod flow | `/environments`, `/{id}/series/{id}/promotion-runs`, `.../apply` |
| [Notifications outbox](#13-in-app-notifications) | Notification bell / activity feed | `GET /{connection_id}/notifications` |
| [Governance events log](#14-audit-events-log) | "Activity" tab on a migration/connection | `GET /{connection_id}/events` |
| [Rollout diagnostics](#15-rollout-diagnostics-admin) | Admin health page | `GET /admin/diagnostics` |
| [Export to Alembic](#16-export) | "Export" button on a migration | `GET /{id}/export` |
| [Real-time updates](#17-real-time-updates) | All of the above | Workspace WebSocket |

---

## 1. Migration timeline

**Where:** the primary "Migrations" tab for a connection.

**What it is:** `GET /{connection_id}` returns every migration for the
connection, pre-ordered, already annotated with everything the UI needs to
render state without extra requests — conflict summary, risk level, approval
status, apply-window status, backup requirement, apply-lease state, and which
series it belongs to.

**When to call it:** on page load, and again after any mutating action
completes (or rely on the [WebSocket](#17-real-time-updates) event to know
when to refetch — don't poll).

**Frontend guidance:**
- Never sort or re-derive order client-side — `order_index` and the returned
  array order are already correct.
- Use `status` (not `applied`) as the single source of truth for the timeline
  badge; it already folds in conflict, syntax-validity, and apply-lease state.
- Use `is_active_series` / `is_archived_series` to grey out or hide rows from
  inactive branches instead of requesting a separate "active only" endpoint —
  there isn't one, this is intentional so the frontend can toggle branch
  visibility without a round trip.
- `apply_lease_state.applying` tells you another user/tab is mid-apply on
  this connection right now — disable Apply buttons across the whole
  timeline (not just the row) when this is true.

---

## 2. Authoring a migration

**Where:** "New migration" panel — either a raw SQL editor, or the output of
the visual schema editor / diff tool in another domain that hands off SQL here.

**Flow:**
1. As the user types, call `POST /{connection_id}/validate` (debounced) to
   surface syntax errors inline before they submit.
2. On submit, call `POST /{connection_id}` with `up_sql` (required),
   `down_sql` (optional — omitting it permanently disables rollback for this
   migration, say so in the UI), and `label`.
3. The response may already carry a `conflict_report` — the record is created
   regardless, but `has_conflict: true` means Apply will be blocked until
   resolved. Route the user straight into the [conflict resolution](#4-conflict-resolution)
   UI if this happens, don't just show a generic error.

**Frontend guidance:**
- `generated_by` accepts `manual | diff | ai` from HTTP callers — tag AI-authored
  or diff-generated SQL accordingly so the timeline can badge it correctly.
- Don't build a "skip validation" toggle — `skip_validation` /
  `skip_conflict_check` are deprecated compatibility fields; HTTP-created
  migrations always validate and always run conflict detection.

---

## 3. Applying and rolling back

**Where:** row-level "Apply" / "Rollback" buttons, plus an "Apply all
pending" bulk action.

**Single apply — `POST /{id}/apply`:**
- Disable the button while `apply_lease_state.applying` is true anywhere on
  the connection (see §1) — the backend only allows one apply in flight per
  connection and will 409 with `APPLY_LOCK_CONTENTION` otherwise.
- A 409 response is not always a hard failure — read `detail.next_actions`
  and render it as the call-to-action (e.g. "Apply the parent migration
  first", "Review migration conflicts"). This array is designed to drive
  your button/link, not just be logged.
- If governance is configured on the connection, apply can be blocked by
  approval status, apply window, or backup requirement — same 409 pattern,
  same `next_actions` field. Check `backup_requirement`, `apply_window_status`,
  and `approval_status` on the migration object *before* the user clicks
  Apply, so you can pre-emptively show "needs approval" / "outside apply
  window" instead of letting them hit a wall.
- On success, apply a success notification and let the WebSocket
  `migration_applied` event (or the response itself) update the row —
  don't refetch the whole timeline unless you missed the event.

**Rollback — `POST /{id}/rollback`:** only offer this button if the migration
has `down_sql` and `applied: true`. There's no rollback available for a
migration created without `down_sql` — communicate this in the editor at
authoring time, not just by hiding the button later.

**Apply-all — `POST /{connection_id}/apply-all`:** use for a "bring this
branch up to date" bulk action. It shares `force_apply`/governance semantics
with single apply — same blocked-response handling applies per item.

---

## 4. Conflict resolution

**Where:** a conflict banner at the top of the timeline (when any pending
migration in the active series has `has_conflict: true`), and a dedicated
resolve modal per conflicted migration.

**Flow:**
1. `GET /{connection_id}/conflicts` gives you the consolidated view — total
   pending count, conflicted count, and every individual conflict with
   migration id/version/label attached. Use this to render the banner and
   badge count without walking the full timeline yourself.
2. When the user opens a specific migration's conflict, call
   `GET /{id}/conflict-diff` for the detailed before/after projected schema
   comparison — this is what powers a "here's what changes, here's what's
   colliding" diff view, including `sql_preview` and `unsupported_sql_fragments`
   when the backend can't fully project the SQL (show a "we can't fully
   simulate this SQL" notice rather than pretending confidence you don't have).
3. Resolve via `POST /{id}/resolve` with one of: `accept`, `rebase`, `skip`,
   `squash`, `split`, `convert_to_rename`. Surface these as the action buttons
   in the modal — don't invent your own resolution vocabulary, these are the
   only strategies the backend understands.

**Frontend guidance:**
- `rebase` and `squash` require `target_migration_id` — the picker for that
  target should only list other **pending** migrations.
- After any resolve, re-fetch or wait for the event before allowing Apply —
  resolution doesn't auto-apply.

---

## 5. AI-assisted conflict help

**Where:** "Explain this conflict" / "Suggest a fix" buttons inside the
resolve modal — optional, not required for the core flow.

- `POST /{id}/explain-conflicts` returns a natural-language `advisory` plus a
  `safety` block — render the advisory as assistive text, not as something
  the user can blindly accept; it doesn't resolve anything itself.
- `POST /{id}/suggest-rename-resolution` is specifically for the "this looks
  like a column/table rename, not a drop+add" case. If it returns
  suggestions, offer "Convert to rename" as a one-click action that calls
  `POST /{id}/resolve` with `strategy: "convert_to_rename"` and the chosen
  `rename_suggestion_index`.

---

## 6. Splitting a migration

**Where:** "Split into smaller steps" inside the resolve modal, or as a
standalone action on any pending migration with multiple SQL statements.

`POST /{id}/split` takes 2+ groups of statement indexes and a label per group.
Use this when a migration is too large to review/approve/apply as one unit —
e.g. a risky migration mixing a safe `ADD COLUMN` with a `DROP TABLE`. The
original migration is superseded; render the new migrations in its place in
the timeline, linked via `superseded_by_migration_id`.

---

## 7. Series (branching)

**Where:** a branch switcher near the top of the migrations page, plus an
optional tree/graph view for branch history.

**Core operations:**
- `GET /{connection_id}/series/tree` — the whole branch tree in one call,
  including `active_series_id`. Use this to render the switcher and the tree
  view from a single fetch.
- `POST /series` — create a branch, optionally seeded from an existing
  migration (`base_migration_id`) and optionally copying pending changes.
- `POST /series/{id}/activate` — switch the active branch. New migrations
  created after this call attach to the newly active series. Warn the user
  this affects everyone in the workspace (it's connection-wide, not per-user).
- `archive` / `restore` — soft-delete/undelete a branch. Archived branches
  are read-only in the timeline.
- `compare/{target_series_id}` — diff two branches before rebasing or
  merging; use this to power a "preview merge" screen.
- `rebase` / `merge` — move or combine migrations between branches. Both are
  long-running-feeling operations with idempotency keys — generate a fresh
  UUID client-side per user-initiated attempt and reuse it only on retry of
  the *same* attempt (e.g. after a network error), not on every click.

**Frontend guidance:** treat series switching as a heavier action than it
looks — it changes where every subsequent "New migration" goes. Make the
active branch persistently visible in the UI, not just in a dropdown.

---

## 8. Approval workflow

**Where:** appears only when governance policy requires approval for a given
risk level — a "Request approval" button replaces/augments "Apply", plus a
reviewer-facing approvals inbox.

**Flow:**
1. Check `migration.approval_status` / `requires_confirmation` on the
   migration object (from the timeline response) to know whether to show the
   approval UI at all — most migrations on most connections won't need this.
2. `POST /{id}/approval-requests` — submit for review, optionally naming
   `requested_reviewer_ids`. Requires an idempotency key.
3. `GET /{id}/approval-status` — poll or refetch this for the live approval
   state (`required_approvals` vs `received_approvals`, per-reviewer
   decisions) while showing the pending-approval state on a migration detail
   panel.
4. `POST /{id}/approval-reviews` — the reviewer's approve/reject action.
   Rejection requires a comment — make the comment field required in the UI
   before enabling the reject button, not just server-side.
5. `POST /{id}/approval-cancel` — requester withdraws the request.
6. Comments thread: `GET`/`POST /{id}/approval-comments` — a simple
   discussion thread scoped to the approval request, useful for reviewer
   back-and-forth before a decision.
7. `GET /{connection_id}/approval-requests` — the list view for a
   workspace-wide or connection-wide "pending approvals" inbox.

**Frontend guidance:** self-approval is rejected server-side
(`SELF_APPROVAL_FORBIDDEN`) — hide or disable the approve control for the
requester's own request rather than letting them hit the error.

---

## 9. Apply windows (maintenance schedules)

**Where:** governance settings, a "maintenance windows" schedule editor
(day-of-week + same-day time range, e.g. "Tuesdays 02:00–04:00 UTC").

`GET/POST/PATCH/DELETE /{connection_id}/apply-windows`. Each window scopes to
`applies_to_risk_levels` — e.g. only `destructive` migrations are restricted
to the window, while `safe` ones can apply anytime. Build the schedule editor
as a weekly grid, not a free-text cron field — the contract is deliberately
day+time based and explicitly does not support overnight (end-before-start)
windows in the current version; validate that client-side too so the user
gets instant feedback instead of a 422.

Deletion requires `confirm_delete: true` in the body — always show a
confirmation dialog before calling this, don't just wire a delete icon
straight to the API.

---

## 10. Governance policy

**Where:** a single governance settings page per connection (or per
environment/workspace scope) — this is the control panel that determines
whether approvals, apply windows, backups, and force-apply are required at
all, and for which risk levels.

`GET/PUT /{connection_id}/governance-policy`. This is the "turn features 8–11
on or off" screen. Because it's `PUT` (full replace) and gated at the
**owner** role, build it as an explicit save-with-review form, not
autosave-on-change — a partial or accidental save here changes what every
other user in the workspace is allowed to do.

---

## 11. Force-apply and audit trail

**Where:** an "emergency apply" escalation path when a migration is blocked
by governance, plus an audit log of every time it's been used.

All apply-family requests (`ApplyMigrationRequest`, `ApplyAllRequest`,
`ApplyPromotionRunRequest`) accept `force_apply: true` with a required
`force_reason`, and — for destructive/security-sensitive changes —
`confirmed: true` plus a `confirm_token`. Build this as a deliberate two-step
UI: first the normal apply attempt fails with a 409 explaining why, then
present a distinct "Force apply" dialog that requires the user to type a
reason before the button enables. Never pre-fill or default `force_apply` to
true.

`GET /{connection_id}/force-audits` — render this as a read-only audit log
(who force-applied what, when, why). `PATCH .../force-audits/{id}/retention`
exists to extend/adjust retention on a specific audit record for compliance
purposes — this is an admin-only affordance, not something to expose broadly.

---

## 12. Environments and promotion

**Where:** a "Promote to staging/production" workflow, typically a separate
page or wizard from the main migration timeline.

**Concepts:** an **environment** (`development`/`staging`/`production`/`custom`)
wraps a connection with promotion metadata (does it require approval, does it
require a backup). A **promotion run** takes a set of migrations from a
source series and replays them against a target connection.

**Flow:**
1. `GET/POST /environments` — set up environments once, typically in
   workspace/connection settings, not part of the everyday migration flow.
2. `POST /{source_connection_id}/series/{series_id}/promotion-runs` — start a
   run, choosing which migrations (or all) to promote.
3. `POST /promotion-runs/{id}/drift-check` — **always run this before
   showing an "Apply" button for a promotion**. It compares the expected
   base schema against the target's live schema and will surface drift the
   user needs to see before proceeding.
4. `POST /promotion-runs/{id}/import` — stages the bundle on the target.
5. `POST /promotion-runs/{id}/apply` — executes it; shares the same
   `ForceApplyMixin` semantics as §11 for blocked/destructive cases, plus
   `current_target_schema_epoch`/`current_target_schema_checksum` for
   optimistic-concurrency — pass through the values you last fetched, don't
   invent them.
6. `POST /promotion-runs/{id}/cancel` — abort before apply.
7. `GET /promotion-runs/{id}/bundle` — the signed, checksummed export if you
   need to show/download exactly what will be promoted.

**Frontend guidance:** treat promotion as its own multi-step wizard
(select → drift-check → review → apply), not a single button. Drift-check
results are the main thing a reviewer needs to see before approving a
production promotion.

---

## 13. In-app notifications

**Where:** the notification bell / activity feed, scoped to a connection's
migration events (apply success/failure).

`GET /{connection_id}/notifications` lists the outbox entries (migration
succeeded/failed emails and in-app notices). The dispatch/claim/retry/
dead-letter endpoints (`/notifications/dispatch`, `/claim`,
`/{id}/sent|failed|retry|dead-letter|cancel`) are **worker-facing**, not
end-user UI — they're how the outbox reconciliation job manages delivery
state. Don't build end-user controls against them; only the list/read
endpoint is a frontend concern.

---

## 14. Audit events log

**Where:** an "Activity" tab on a connection or a specific migration.

`GET /{connection_id}/events` — the governance event stream (registered,
apply started, applied, failed, rolled back, policy changes, etc). Use this
for a chronological audit trail distinct from the notifications feed in §13
(events = what happened, notifications = what the user was told about it).
`PATCH .../events/{event_id}/retention` is an admin/compliance affordance,
same pattern as §11's audit retention.

---

## 15. Rollout diagnostics (admin)

**Where:** an internal/admin health page, not customer-facing.

`GET /{connection_id}/admin/diagnostics` — a self-check report (`pass` or
`warning`) covering things like stale projection caches and retention policy
gaps. Surface this in an internal ops dashboard, gated behind whatever
internal-admin role your app already uses; it's not part of the normal
per-workspace UI.

---

## 16. Export

**Where:** an "Export as Alembic" action on any individual migration.

`GET /{id}/export` — returns the migration as a standalone Alembic-style
Python file. Simple download action; no state changes involved.

---

## 17. Real-time updates

**Where:** everywhere the timeline or apply state is shown.

Migration apply/failure events are broadcast over the existing workspace
WebSocket (`WS /workspaces/{workspace_id}/ws`, documented in
[`sse-pubsub-websocket.md`](./sse-pubsub-websocket.md)) — not a
migrations-specific socket. Relevant event names: `migration_applied`,
`migration_failed`. Payloads include `connection_id`, `migration_version`,
`migration_label`, and on success `schema_epoch` /
`object_schema_epochs` — use the epoch fields to know whether other cached
schema data (table lists, column info from the Schema domain) needs
invalidating, rather than blindly refetching everything.

**Frontend guidance:** subscribe once per workspace connection (already true
if you're using the shared WebSocket client), filter by `connection_id`
client-side, and use these events to patch the specific timeline row instead
of refetching the whole list. Treat the list endpoint as the source of truth
on initial load and reconnect; treat the socket as the incremental diff
between fetches.

---

## What this domain does not do (don't build against these assumptions)

- The frontend never sets or predicts execution order — always trust the
  order the backend returns.
- There is no polling-required design — every mutating action either returns
  the new state directly or is followed by a WebSocket event. Don't build a
  polling loop as the primary mechanism; use it only as a fallback if the
  socket is disconnected.
- Conflict resolution strategies are fixed to the six listed in §4 — don't
  invent client-side-only resolution options.
- Governance features (approvals, apply windows, force-apply, environments)
  are all optional per connection. Always branch UI on the presence of
  `requires_confirmation` / `approval_status` / `apply_window_status` /
  `backup_requirement` on the migration object rather than assuming every
  connection has governance enabled.

---

## See also

- [`migrations.md`](./migrations.md) — full route-by-route request/response
  contract, status codes, and error codes for every endpoint referenced above.
- [`sse-pubsub-websocket.md`](./sse-pubsub-websocket.md) — the shared
  workspace WebSocket this domain broadcasts over.
- [`connections.md`](./connections.md) — how a connection (the target
  database) is created and authorized; migrations always operate against an
  existing connection.
