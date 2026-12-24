# Migrations — Frontend Integration Guide

This document is written for the person building the migrations UI. It tells
you how the domain is shaped, what you can trust the backend to do for you,
what you have to do yourself, and how to layer your UI so the simple case
stays simple and the advanced cases have somewhere to plug in.

If you already know which route you need, jump to [`migrations.md`](./migrations.md)
for the exact contract. This document tells you **how the pieces fit
together** and **which pieces you actually need for what you're building**.

---

## 0. Mental model (read this first)

A **connection** is a customer's Postgres database attached to a workspace.
Everything migrations-related is scoped to one connection at a time.

A connection has one or more **series** — think branches. Exactly one series
is **active** at any moment. New migrations always attach to the tail of the
active series. Series form a DAG: a series carries a `base_migration_id`
pointing at the migration in a parent series it forked from; a merged
series carries `merged_into_series_id` pointing at the target.

A **migration** is one SQL change (`up_sql` plus optional `down_sql`) at a
fixed position in a series. Its `execution_status` is one of `pending`,
`applied`, `failed`, `skipped`, `superseded`. Its `has_conflict` flag says
whether the projected schema collides with another pending migration.

Applying a migration runs its `up_sql` against the real target database.
That path is gated by an optional **governance stack** — approvals, apply
windows, backup requirements, force-apply audit — that a workspace can turn
on per connection. When governance is off, apply is a single call. When
governance is on, apply refuses until the gates clear, and the response
tells you which gate is closed.

The workspace WebSocket broadcasts the migration outcomes
(`migration_applied`, `migration_failed`, `migration_rolled_back`,
`migration_apply_started`) and a `governance_event` frame for each
governance transition, approvals included (§10). Frames carry ids, enums
and counts only; anything else, such as comment text, you fetch when you
need it.

Everything below is a consequence of this shape.

---

## 1. The three data planes

Your UI reads from three sources. Keep them straight in your head.

**Plane A — the list endpoint (`GET /migrations/{connection_id}`).** This is
the ground truth on page load and on reconnect. It returns every migration
on the connection, pre-ordered and pre-annotated with everything the row
needs (status, series membership, conflict summary, approval status, apply
window status, backup requirement, apply-lease state). Do not sort, filter,
or derive order client-side. Do not walk to another endpoint to fill in
"missing" per-row fields — they are already on the row.

**Plane B — the workspace WebSocket.** `WS /workspaces/{workspace_id}/ws`,
documented in [`sse-pubsub-websocket.md`](./sse-pubsub-websocket.md). Two
events matter here: `migration_applied` and `migration_failed`. Each
payload carries `connection_id`, `migration_version`, `migration_label`,
and on success `schema_epoch` + `object_schema_epochs`. Use these to patch
the one row that changed. Do not refetch the whole list on every event.

**Plane C — the action response.** When you call `POST /apply` (or any
mutating endpoint), the response body is the new state of that migration,
authoritative and immediate. You don't have to wait for the WebSocket to
mirror it — but you should still handle the WebSocket for the case where
another user or another tab did the action.

Priority rules of thumb:
- Load: A always.
- Update in place: C for the row you touched, B for rows another actor touched.
- Never poll for state changes. There is no case where polling is the
  right answer here.
- Schema domain caches (table lists, column metadata): invalidate against
  `schema_epoch` / `object_schema_epochs` from B, not by refetching migrations.

---

## 2. The state model

A migration's `execution_status` is the single source of truth for what
actions the row supports. Do not compute it from `applied` + `error` +
`has_conflict` — the backend already did.

| Status | What it means | Actions the UI should enable |
| --- | --- | --- |
| `pending` | Created, not yet applied. May have `has_conflict: true`. Also the state a rolled-back migration returns to. | Apply (if no conflict, no blocker), Split, Resolve (if conflict). Rollback: no. |
| `applied` | Ran successfully. | Rollback (only if `down_sql` exists). |
| `failed` | Apply attempted, SQL raised. Row carries an `error` string. Nothing of it stayed applied (see below). | Retry apply once the cause is fixed, view error. Rollback: no. |
| `skipped` | Marked skipped via `POST /resolve` with `strategy: "skip"`. | Nothing further; treat as terminal-for-this-migration. |
| `superseded` | Replaced by a split or squash. `superseded_by_migration_id` points at the replacement. | Nothing further; render as a strikethrough, link to the replacement. |

A `failed` migration is never partly applied. A migration with several
statements runs in one transaction, so a failure undoes all of them. A
statement that cannot run in a transaction (`CREATE INDEX CONCURRENTLY`,
`VACUUM`, ...) must be a migration's only statement, and when a concurrent
index build fails the server drops the INVALID index it leaves (if that
cleanup itself fails, an operator drops the index by hand; the server logs
it). Rollback answers `400` for a migration that is not applied, so do
not offer it here. `apply-all` stops at the first failure: the migrations
before it are `applied` whole, the failed one and those after it are not.

`rolled_back` is not an `execution_status` value. After a successful
rollback, the migration returns to `pending` — but the row now carries
its rollback history in the audit event log (§9) and the
`migration_rolled_back` WebSocket event (§10) is the signal to update
the UI.

Two flags cross-cut the status:

- `has_conflict: true` — pending migration collides with something else
  pending. Apply refuses. Show the conflict banner and route into
  Resolution (§5).
- `apply_lease_state` — a nullable object. `null` means no apply is in
  flight anywhere on the connection. When non-null, read
  `apply_lease_state.applying`: if `true`, some other actor is mid-apply
  on this connection right now, and you must disable the Apply button
  on every row of the timeline, not just the row being applied. Always
  null-guard before reading `.applying` — the field is null on every
  row when the connection is idle, which is most of the time.

Trust the returned status; don't hard-code transitions. Nothing terminal
is truly terminal — `applied` can transition back to `pending` via
rollback, `failed` can retry back to `pending`/`applied`.

---

## 3. What the frontend must never do

These are invariants. Violating them is always a bug on your side, never
the backend's.

1. **Never sort or reorder migrations.** `order_index` and the returned
   array order are already correct. Sorting client-side breaks the linked-list
   invariant.
2. **Never derive `execution_status`.** Read it directly from the row.
3. **Never insert a migration in the middle of a series.** The backend
   only supports appending. If a user needs a mid-series change, they
   create a new migration that undoes-then-redoes what they want.
4. **Never assume governance is enabled.** Branch UI on the presence of
   `requires_confirmation` / `approval_status` / `apply_window_status` /
   `backup_requirement` on the migration object. A connection with
   governance off will have these null/false.
5. **Never invent resolution strategies.** The six the backend accepts
   are the six you can offer: `accept`, `rebase`, `skip`, `squash`,
   `split`, `convert_to_rename`.
6. **Never enable Apply when `apply_lease_state.applying` is true.** Not
   even for a different migration on the same connection. There's one
   lease per connection.
7. **Never poll a mutating endpoint waiting for a state change.** Wait on
   the WebSocket event or use the action response.

---

## 4. The baseline flow (what you need to ship a working page)

If you build only what's in this section, you have a functional
migrations UI that covers the common case. Everything else layers on
top of this.

### 4.1 Load

`GET /migrations/{connection_id}` returns the timeline. Render rows in
the order the array gives you. Read each row's `status`, `series_status`,
`series_name`, `has_conflict`, `is_active_series`, `is_archived_series` to
decide row styling and available actions.

Use `is_active_series` / `is_archived_series` to grey out or hide rows
from inactive branches instead of asking the backend for an active-only
view — there is no active-only endpoint. This is deliberate: the frontend
toggles branch visibility without a round trip.

### 4.2 Author a migration

The "New migration" panel:
1. As the user types SQL, debounce and call `POST /migrations/{connection_id}/validate`
   for inline syntax errors.
2. On submit, call `POST /migrations/{connection_id}` with `up_sql`
   (required), `down_sql` (optional), `label`, and `generated_by` set to
   `manual`, `diff`, or `ai` depending on where the SQL came from. That
   tag drives the row badge in the timeline.
3. The response may already carry a `conflict_report` with
   `has_conflict: true`. The migration is created regardless. Route the
   user straight to Resolution (§5) if this happens; do not swallow it as
   a generic error.

Do not build a "skip validation" toggle. `skip_validation` and
`skip_conflict_check` are deprecated compatibility fields; HTTP-created
migrations always validate and always run conflict detection. Omitting
`down_sql` permanently disables rollback for that migration — say so in
the editor before submit, not by hiding the button later.

### 4.3 Apply

`POST /migrations/{connection_id}/{migration_id}/apply`.

Before the click:
- Read `apply_lease_state`. It is null when no apply is in flight on the
  connection; null-guard before reading `.applying`. If it's non-null and
  `.applying` is true anywhere on the connection, the Apply button is
  disabled with a "someone is applying" tooltip.
- Read the governance flags on the migration row (`approval_status`,
  `apply_window_status`, `backup_requirement`, `requires_confirmation`).
  Pre-empt "needs approval" / "outside apply window" states so the user
  doesn't have to click Apply to discover them.

After the click, three outcomes:
- **200**: success. The response body is the new row state. Update the
  row in place. The `migration_applied` WebSocket event will follow (or
  arrive concurrently); ignore it if you already processed the response.
- **409 with `next_actions`**: the apply was blocked by governance or a
  precondition. `detail.next_actions` is an array of `{code, label}` hints
  designed to drive your CTA: switch on `code` (a closed list) and render
  `label`. Common cases: "Apply
  parent first", "Request approval", "Wait for apply window",
  "Take backup". Do not just log this; the user needs the guidance.
- **409 `CONFIRMATION_REQUIRED`**: the migration is destructive or
  security-sensitive and not confirmed yet. `detail.warnings` holds a
  `CONFIRMATION_CHALLENGE` entry with a one-time `confirm_token`. Show the
  confirm dialog, then repeat the call with `confirmed: true` and that
  token. Rollback, rollback-to, rewind-apply and promotion apply work the
  same way. Apply-all and promotion apply ask once for the whole set: one
  dialog, one token, one retry. See
  [Confirmation tokens](./migrations.md#confirmation-tokens).
- **409 `APPLY_LOCK_CONTENTION`**: another actor is applying right now.
  Show a transient "someone else is applying" message; the lease flag
  will refresh via WebSocket.

Bulk: `POST /migrations/{connection_id}/apply-all` applies every pending
migration in the active series. Same governance semantics, same 409
patterns, per item.

### 4.4 Rollback

`POST /migrations/{connection_id}/{migration_id}/rollback` with
`{reason, confirmed, confirm_token, backup_id, idempotency_key}`. Only offer
this button when `status == "applied"` AND `down_sql` is non-null. If
`down_sql` is missing, communicate that at authoring time, not by hiding
the button after the fact. Collect `reason` (min 10 chars, trimmed before length-check — shape failures are `422`) before calling;
surface `ROLLBACK_ORDER_VIOLATION` as head-first guidance (`detail.next_actions`: `rollback_head_first`, `provide_confirmation`, `provide_backup`, `retry_with_new_key`). Never offer
delete for rows with `rolled_back_at` set — that history is immutable.

### 4.5 Observe

Subscribe to the workspace WebSocket once. Filter incoming events by
`connection_id` client-side. On `migration_applied`, patch the row and
invalidate any Schema-domain cache scoped to the returned
`object_schema_epochs`. On `migration_failed`, patch the row status to
`failed` and surface the error to the user.

That's the whole baseline. Nothing else is required to make the
migrations page functional.

---

## 5. Conflict resolution

Conflicts happen when two pending migrations touch the same object in
incompatible ways (same column added, table renamed while columns are
being altered, etc). The backend detects them; the frontend routes the
user through fixing them.

### 5.1 Surface it

### Conflict report shape

`conflict_report` on a migration, `conflicts` on pending-change rows and
`GET /{connection_id}/conflicts` all use one shape. Generate types from
`ConflictReportView`.

- `schema_version` is 2 for reports the server built after this contract and 1
  for older stored documents. Version 1 reports have `null` for anything the
  document never recorded (`divergent_heads`, `projection_details`, parts of
  `incoming_object`). Treat `null` as unknown, not as none.
- Each conflict has `severity` (`info`, `ordering`, `review_required`,
  `hard_block`) and `code` (a closed list). `LEGACY_UNCLASSIFIED` appears only
  on version 1 documents.
- A conflict names the other migration in `pending_migration` (not
  `blocker_*`) and explains itself in `message` (not `description`).
- `options` and each conflict's `suggested_actions` use one list of values. The
  ones that are resolve strategies (`accept`, `rebase`, `skip`, `squash`,
  `split`, `convert_to_rename`) can be sent to `POST /{id}/resolve`.
- `conflict_edges[].conflict_type` is gone. Use `code`.

### Schema-change warnings

`warnings` on schema-change responses is a union you narrow on `code`. Each
code has its own fields: `SCHEMA_CHANGE_CONFLICTS` carries the whole conflict
report, `RISK_LEVEL` carries `risk_level`, `reasons` and `affected_objects`,
`CONFIRMATION_CHALLENGE` carries `confirm_token`, `ACTIVE_ROW_EDITS` carries
the tables and a sample of who is editing. `conflicts` is a list of conflicts,
never a report.

`GET /migrations/{connection_id}/conflicts` gives you the consolidated
view — total pending count, conflicted count, and every individual
conflict with migration id, version, label attached. Render:
- A banner at the top of the timeline when `conflicted_count > 0`.
- A per-row indicator on any migration with `has_conflict: true`.

You do not need to walk the whole timeline to build this. The consolidated
endpoint exists specifically to power the banner and badges.

### 5.2 Diff it

When the user clicks into a specific conflict:
`GET /migrations/{connection_id}/{migration_id}/conflict-diff` returns the
before/after projected schema plus `sql_preview` and
`unsupported_sql_fragments`. Show:
- The projected end state.
- The specific colliding objects.
- The pending migrations that will run alongside this one, from `sql_preview.pending[]`.
- An "we can't fully simulate this SQL" notice if `projection_complete` is false or `unsupported_sql_fragments` is non-empty. Do not pretend more confidence than the backend has.

### 5.3 Resolve it

`POST /migrations/{connection_id}/{migration_id}/resolve` with one of six
strategies:

- `accept` — clear the conflict flag so the migration becomes appliable again. Does not apply; the user still has to click Apply afterwards.
- `rebase` — re-order this migration to run after `target_migration_id`.
- `skip` — mark skipped; the migration is dropped from the apply chain.
- `squash` — combine this with `target_migration_id` into a single new migration.
- `split` — see §5.5.
- `convert_to_rename` — see §5.4.

For `rebase` and `squash`, the `target_migration_id` picker must only
list other pending migrations on the same connection. After any resolve,
wait for the WebSocket update or refetch the row before showing Apply
again — resolution does not auto-apply.

### 5.4 Ask the AI (optional)

Two endpoints assist users through resolution; both are optional.

- `POST /migrations/{connection_id}/{migration_id}/explain-conflicts`
  returns a natural-language `advisory` plus a `safety` block. Render
  the advisory as assistive text — it does not resolve anything, and
  the user should still act.
- `POST /migrations/{connection_id}/{migration_id}/suggest-rename-resolution`
  is specifically for "this looks like a rename, not a drop-then-add"
  cases. If it returns suggestions, offer "Convert to rename" as a
  one-click that calls `resolve` with `strategy: "convert_to_rename"`
  and the chosen `rename_suggestion_index`.

### 5.5 Split a large migration

`POST /migrations/{connection_id}/{migration_id}/split` takes two or more groups of statement
indexes plus a per-group label. Take the statements and their indexes
from `statements` on `GET /migrations/{connection_id}/{migration_id}`;
do not cut `up_sql` yourself, because the server's parser decides where a
statement ends (a `;` inside a string or a `$$` body does not). Use this when a migration is too coarse
to review or approve as one unit — e.g. it mixes a safe `ADD COLUMN`
with a destructive `DROP TABLE`. The original migration becomes
`superseded`; render the new migrations in its place, linked via
`superseded_by_migration_id`.

---

## 6. Branches — the series layer

Series is the branching model. Most connections use one series and never
touch this UI. When they do, expose two views: a switcher and a canvas.

### 6.1 The switcher

Every migration row carries `series_id`, `series_name`, `is_active_series`,
`is_archived_series`. The switcher is one dropdown at the top of the page:

- Fetches `GET /migrations/{connection_id}/series/tree` once.
- Lists series by name; marks the active one; greys out archived/merged.
- Switching branches calls `POST /migrations/{connection_id}/series/{series_id}/activate`.

Treat activation as a workspace-wide action, not a per-user preference —
after activation, every subsequent "New migration" on this connection
attaches to the newly active series for everyone. Warn the user
accordingly. Keep the active branch persistently visible in the UI, not
just in the dropdown menu.

Other branch operations, straight-through:
- `POST /migrations/{connection_id}/series` — create a branch, optionally
  seeded from a `base_migration_id` and optionally copying pending
  changes over via `copy_pending_changes: true`.
- `POST /series/{id}/archive` and `.../restore` — soft-delete and undo.
  Archived branches are read-only.
- `GET /series/{source}/compare/{target}` — diff two branches; power a
  "preview merge" screen.
- `POST /series/{source}/rebase` — move this branch's tail onto another
  branch's tail. Requires `target_series_id` and an idempotency key.
- `POST /series/{source}/merge` — combine two branches. Same idempotency
  requirement.

Idempotency keys are important here: `rebase` and `merge` feel long-running
to the user, and the natural instinct after a network hiccup is to click
again. Generate a fresh UUID per user-initiated attempt, reuse it only on
retry of the same attempt.

### 6.2 The canvas (spatial DAG view)

`GET /migrations/{connection_id}/series/tree` returns everything a
graph renderer needs in one call: nodes (series + their migrations),
fork edges (via `base_migration_id`), merge arcs (via `merged_into_series_id`
+ `merged_into_migration_id`), and conflict edges (via the top-level
`conflict_edges` array).

Draw four edge classes:

1. **Chain edges within a series.** For each migration in a series'
   `migrations[]`, draw an edge from its `parent_id` to itself. These
   are the lane spines.
2. **Fork edges between series.** For each series with a non-null
   `base_migration_id`, draw an edge from that base migration (in the
   parent lane) to the series' first migration (its
   `tail_migration`, or `migrations[0]`).
3. **Merge arcs.** For each series with `status == "merged"`, draw an
   edge from its `head_migration` to `merged_into_series_id` (and to
   `merged_into_migration_id` when non-null; that field can be null for
   legacy merges recorded before the audit payload was structured).
4. **Conflict edges.** For each entry in the top-level `conflict_edges`
   array, draw an undirected red edge between `migration_id` and
   `blocker_migration_id`. Pairs are already unordered-deduped
   server-side — one edge per collision regardless of which side
   reported it. `severity` (`hard_block` > `review_required` > `ordering`
   > `info`) drives edge weight or color. Order of the array is not part
   of the contract; sort client-side if display order matters.

For a canvas that needs every branch at once, pass `limit=500` (the max);
the default of 100 is fine for the switcher. Superseded migrations carry
`superseded_by_migration_id` — draw a dashed lineage edge from the
superseded node to its replacement so split/squash history stays visible.

Node styling is directly from `execution_status`: applied is a solid
node, pending is outlined, failed is red, skipped is greyed with a
strikethrough, superseded is muted. `is_active_series` colors the lane;
archived and merged series render muted.

---

## 7. Governance — the optional gates

Governance is off by default and turned on per connection via
`GET/PUT /migrations/{connection_id}/governance-policy`. Everything in
this section is meaningful only when policy is on. If governance is off,
skip this whole section and your baseline apply just works.

Branch UI on the presence of the governance fields on each migration
row, not on any global "is governance enabled" flag. If
`approval_status`, `apply_window_status`, `backup_requirement`, and
`requires_confirmation` are null/false, treat the row as ungoverned.

### 7.1 Approvals

Applies to migrations whose risk level the policy requires review for.

All paths below are relative to `/migrations/{connection_id}` unless
noted otherwise; the migration id appears as `{migration_id}`.

- `POST /migrations/{connection_id}/{migration_id}/approval-requests` —
  the requester submits for review; optionally names
  `requested_reviewer_ids`. Requires an idempotency key.
- `GET /migrations/{connection_id}/{migration_id}/approval-status` —
  read the live approval state (`required_approvals` vs
  `received_approvals`, per-reviewer decisions, who's still pending).
  Every approval transition (requested, approved, rejected, comment,
  cancelled, expired) is broadcast as a `governance_event` frame (§10)
  whose `event` names it. Refetch this endpoint when one arrives for the
  migration on screen; the frame carries ids and counts, not the comment
  text. Also refetch after reconnecting, since frames sent while
  disconnected are not replayed.
- `POST /migrations/{connection_id}/{migration_id}/approval-reviews` —
  a reviewer's approve or reject decision. Rejection requires a
  comment; make the comment field a hard requirement in the UI before
  enabling reject, not just server-side.
- `POST /migrations/{connection_id}/{migration_id}/approval-cancel` —
  the requester withdraws their own request (editor and up), or an admin
  cancels anyone's. Show the control to the requester and to admins only.
- `GET`/`POST /migrations/{connection_id}/{migration_id}/approval-comments`
  — a comment thread scoped to the approval, for reviewer back-and-forth.
- `GET /migrations/{connection_id}/approval-requests` — the list view,
  for a "pending approvals" inbox.

Self-approval is rejected server-side (`SELF_APPROVAL_FORBIDDEN`). Hide
or disable the approve control for the requester's own request rather
than letting them hit the error.

### 7.2 Apply windows (maintenance schedules)

`GET/POST/PATCH/DELETE /migrations/{connection_id}/apply-windows`.

An apply window is a day-of-week + time range (e.g. "Tuesdays
02:00–04:00 UTC" or overnight "Wednesdays 23:00–03:00 UTC") plus
`applies_to_risk_levels` — a window can restrict only destructive migrations,
leaving safer ones apply-anytime. Overnight (end-before-start) windows
are fully supported; the backend treats them as spanning midnight to the
following morning. Start and end times must be distinct.

Build the editor as a weekly grid, not a cron field. Deletion requires
`confirm_delete: true` in the body — always confirm before calling.

### 7.3 Backup requirement

Backups aren't in this domain — they're in [`backups.md`](./backups.md).
What matters here: the migration row's `backup_requirement` field tells
you whether a fresh backup is required before Apply and, if so, which
one satisfies it. Route the user to take a backup (or select an existing
one) before Apply if this is set.

### 7.4 Force apply and its audit trail

An escalation path when a migration is blocked by governance and the
user is authorised to bypass. Every `apply` endpoint accepts
`force_apply: true` with a required `force_reason`, and for
destructive/security-sensitive changes `confirmed: true` plus a
`confirm_token`.

Build this as a deliberate two-step UI:
1. The normal Apply attempt fails with 409 explaining why.
2. A distinct "Force apply" dialog appears, requires the user to type a
   reason before the button enables, and never has `force_apply`
   pre-filled or defaulted to true.

`GET /migrations/{connection_id}/force-audits` — the read-only audit log
of every force-apply on the connection. Render as a compliance surface.
`PATCH .../force-audits/{id}/retention` extends or adjusts retention on
a specific audit record — admin-only.

---

## 8. Promotion — moving migrations between connections

Promotion is a separate flow, typically its own wizard, not part of the
main timeline page. It takes migrations from a source connection's
series and replays them against a target connection.

An **environment** wraps a connection with promotion metadata (kind:
`development` / `staging` / `production` / `custom`, plus flags for
whether promotions to it require approval or a backup).

Setup — one-time in workspace/connection settings, not part of the
everyday flow:
- `GET/POST/PATCH/DELETE /migrations/environments` — CRUD on
  environments. All three mutations emit governance events auditable via
  `GET /migrations/{connection_id}/events`.

The wizard:
1. **Select.** `POST /migrations/{source_connection_id}/series/{series_id}/promotion-runs`
   starts a run and stages which migrations to promote.
2. **Drift check.** `POST /migrations/promotion-runs/{id}/drift-check`.
   Always run this before showing an Apply button for a promotion — it
   compares the expected base schema against the target's live schema and
   surfaces drift the user must see before proceeding. A production
   promotion should never be applied without a fresh drift check
   visible to the reviewer.
3. **Review.** Show the drift report, the bundle contents, and any
   governance requirements.
4. **Import.** `POST /migrations/promotion-runs/{id}/import` — stages
   the bundle on the target.
5. **Apply.** `POST /migrations/promotion-runs/{id}/apply`. Same
   `ForceApplyMixin` semantics as §7.4 for blocked cases. Pass
   `current_target_schema_epoch` and `current_target_schema_checksum`
   from the values you last fetched — this is optimistic concurrency;
   do not invent these values.
6. **Abort.** `POST /migrations/promotion-runs/{id}/cancel` before apply.

`GET /migrations/promotion-runs/{id}/bundle` returns the signed, checksummed
export payload if you need to show or download exactly what will be
promoted.

Treat promotion runs as long-lived, resumable objects. Do not squash
select-through-apply into a single button.

---

## 9. Observability — events and notifications

Two separate feeds. Do not conflate them.

**Governance events** — `GET /migrations/{connection_id}/events`.
The append-only audit trail of every state transition (registered,
apply-started, applied, failed, rolled-back, policy changed, series
merged, force-applied, and so on). This is what actually happened,
regardless of whether anyone was told about it. Render as an "Activity"
tab on the connection or on an individual migration.
`PATCH /events/{event_id}/retention` — admin/compliance affordance for
retention adjustment.

**Notification delivery outbox** — `GET /migrations/{connection_id}/notifications`
(admin only). The outbox of messages sent about migrations (migration
succeeded email, apply failed alert, approval-request notification) and
how each delivery landed. It is an admin delivery dashboard, not an
end-user notification bell: members below admin get `403`. Render it in
connection settings or an admin area.

On that dashboard, `retry`, `dead-letter` and `cancel`
(`/notifications/{id}/retry|dead-letter|cancel`) are the admin's manual
controls for a stuck delivery. `dispatch`, `claim`, `sent` and `failed`
are what the delivery worker calls to work the queue; they are admin
routes too, but leave them to the worker and build no buttons for them.

For real-time updates, see §1 Plane B and §10.

---

## 10. Real-time updates (the WebSocket contract)

The workspace WebSocket at `WS /workspaces/{workspace_id}/ws` carries
migration events among many other kinds. Documented in
[`sse-pubsub-websocket.md`](./sse-pubsub-websocket.md).

Relevant event names for this domain:
- `migration_applied` — apply succeeded. Payload: `connection_id`,
  `migration_id`, `migration_version`, `migration_label`, `schema_epoch`,
  `object_schema_epochs`.
- `migration_failed` — apply raised. Payload: the same fields plus `error_code`
  (`INSUFFICIENT_PRIVILEGES` or `APPLY_EXECUTION_FAILED`).
- `migration_rolled_back` — rollback succeeded and the migration
  returned to `pending`. Payload: `connection_id`, `migration_id`,
  `migration_version`, `migration_label`, `schema_epoch`,
  `object_schema_epochs`. Handle this the same way as `migration_applied` —
  patch the row from the payload; invalidate schema-domain caches for
  the affected objects.
- `migration_apply_started` — an apply began. Payload: `connection_id`,
  `migration_id`, `migration_version`, `migration_label`, `migration_status`
  (`applying`). Disable Apply for other viewers on receipt.
- Governance events — emitted on approval requests, reviews, comments,
  cancellations and expiry, apply window mutations, policy changes, series
  and promotion operations, conflicts, and external drift. The specific type
  is in `event` (for example `migration_approval_approved`); `type` is the
  constant `governance_event`. Payload: `connection_id`, `migration_id`,
  `actor_id`, `event_id`, `data` (a closed per-event model of ids, enums and
  counts). Free text is never broadcast: read the governance event with
  `event_id` for its audited payload.

Usage:
- Subscribe once per workspace connection at app startup. Do not open a
  socket per migrations page.
- Filter by `connection_id` client-side.
- Use these events to patch the specific row or approval state that changed,
  not to refetch the list.
  refetch the list.
- Use `schema_epoch` / `object_schema_epochs` on `migration_applied` to
  invalidate Schema-domain caches (table lists, column info) precisely,
  instead of a blanket refresh.

Treat the list endpoint (Plane A) as the source of truth on initial
load and after any disconnect/reconnect. Treat the socket (Plane B) as
the incremental diff between fetches.

---

## 11. Utilities

**Rollout diagnostics** — `GET /migrations/{connection_id}/admin/diagnostics`.
An admin-facing self-check (`pass` / `warning`) covering stale
projection caches, retention policy gaps, and similar internal health
signals. Surface this in an internal ops dashboard behind an admin
role. Not a customer-facing feature.

**Export to Alembic** — `GET /migrations/{connection_id}/{migration_id}/export`. Returns
one migration as a standalone Alembic-style Python file for teams that
mirror changes into their own Alembic history. Simple download; no
state changes.

---

## 12. Screen-to-endpoint quick reference

When you know which screen you're building, this table jumps you to the
endpoints. Every route here is documented in detail in
[`migrations.md`](./migrations.md).

Paths starting with `/{id}` are shorthand for
`/migrations/{connection_id}/{migration_id}`. Paths starting with
`/{connection_id}` are shorthand for `/migrations/{connection_id}`.
Paths that start with `/environments`, `/promotion-runs`, or `/series`
are shorthand for `/migrations/...` with those segments; check
[`migrations.md`](./migrations.md) for the fully-qualified form before
building URLs.

| Screen | Primary endpoints |
| --- | --- |
| Migrations timeline (main page) | `GET /{connection_id}` |
| New migration editor | `POST /{connection_id}/validate`, `POST /{connection_id}` |
| Row actions (Apply / Rollback) | `POST /{id}/apply`, `POST /{id}/rollback` |
| Apply-all button | `POST /{connection_id}/apply-all` |
| Conflict banner | `GET /{connection_id}/conflicts` |
| Conflict resolve modal | `GET /{id}/conflict-diff`, `POST /{id}/resolve` |
| AI conflict help | `POST /{id}/explain-conflicts`, `POST /{id}/suggest-rename-resolution` |
| Split a migration | `POST /{id}/split` |
| Branch switcher | `GET /{connection_id}/series/tree`, `POST /series/{id}/activate` |
| Branch CRUD | `POST /series`, `POST /series/{id}/archive`, `.../restore` |
| Branch compare/rebase/merge | `GET /series/{s}/compare/{t}`, `POST /series/{s}/rebase`, `.../merge` |
| Canvas/DAG view | `GET /{connection_id}/series/tree?limit=500` |
| Request approval | `POST /{id}/approval-requests` |
| Approval status panel | `GET /{id}/approval-status` |
| Reviewer decision | `POST /{id}/approval-reviews` |
| Approvals inbox | `GET /{connection_id}/approval-requests` |
| Approval comments | `GET`/`POST /{id}/approval-comments` |
| Maintenance windows editor | `GET`/`POST`/`PATCH`/`DELETE /{connection_id}/apply-windows` |
| Governance policy page | `GET`/`PUT /{connection_id}/governance-policy` |
| Force-apply dialog | `force_apply: true` on any apply route |
| Force-apply audit log | `GET /{connection_id}/force-audits` |
| Environments settings | `GET`/`POST`/`PATCH`/`DELETE /environments` |
| Promotion wizard | `POST /{source}/series/{id}/promotion-runs`, `.../drift-check`, `.../import`, `.../apply`, `.../cancel`, `.../bundle` |
| Activity tab | `GET /{connection_id}/events` |
| Notification delivery (admin) | `GET /{connection_id}/notifications`, `.../{id}/retry`, `.../{id}/dead-letter`, `.../{id}/cancel` |
| Admin diagnostics | `GET /{connection_id}/admin/diagnostics` |
| Export button | `GET /{connection_id}/{migration_id}/export` |
| Real-time updates | Workspace WebSocket (`migration_applied`, `migration_failed`, `migration_apply_started`, governance events) |

---

## See also

- [`migrations.md`](./migrations.md) — the full request/response contract, status codes, and error codes for every route referenced above.
- [`sse-pubsub-websocket.md`](./sse-pubsub-websocket.md) — the workspace WebSocket this domain broadcasts over.
- [`connections.md`](./connections.md) — how a connection is created and authorized. Migrations always operate against an existing connection.
- [`backups.md`](./backups.md) — the backup domain, referenced by governance `backup_requirement` fields.


## Governance events, resolutions and snapshots

- `GET /migrations/{connection_id}/events` returns a union on `event_type`. Narrow on it to read `payload`. A row with `event_type: "legacy_unclassified"` carries `recorded_event_type` and the stored payload: show it as recorded.
- `redacted_fields` now lists the payload paths that were masked. It was always empty before.
- `conflict_snapshot` on a force-apply audit is a conflict report (same shape as `conflict_report`) or `null`, no longer `{}`. `approval_snapshot` is a typed object or `null`.
- `POST /explain-conflicts` returns the real advisory fields (`explanation`, `model`, `generated_at`, `safety.can_*`). The old `summary`, `recommended_resolution`, `risk_level` and `concerns` were never sent.
