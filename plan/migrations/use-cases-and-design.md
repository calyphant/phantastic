# Use Cases & Design — Migrations, feature by feature

This is the layer the method-matrix was missing. For each feature the shape is fixed:

- **Use cases** — the real user journeys (not "the method is called").
- **Doc provides** — the fields/states/errors the SoT hands us to build with.
- **Frontend capability** — the *named, existing* components/transport that can render it (`src/lib/components/**`, `pubsub.ts`).
- **The design** — the right treatment: layout, states, live updates, cross-domain propagation.
- **Errors** — what can go wrong and the treatment (see also [error-handling-design.md](error-handling-design.md)).

Cross-domain propagation is called out inline and mapped whole in [cross-domain-map.md](cross-domain-map.md).

> Capability inventory (what "the frontend can do" concretely means here):
> `badge`, `StatusBadge`, `card`, `dialog`/`Modal`, `tabs`, `table`, `TreeView`/`TreeNode`, `accordion`,
> `Drawer`/`RowDrawer`, `progress`, `switch`, `select`, `SqlEditor`, `MarkdownRenderer`, `skeleton`,
> `avatar`/`avatar-group`, `GaugeChart`, `HealthRadarChart`, `TrendChart`, `AiExplainPanel`, `AiQuotaModal`,
> `SchemaChangeStatePanel`, `PendingChangeBanners`, `Toaster`, `NetworkGuard`, and a live workspace
> **WebSocket** bus (`pubsub.openWorkspaceWebSocket`, envelope `{event, entity_id, role}`).

---

## 1. Timeline & Authoring — `list`, `validate`, `create`

### Use cases
- **U1.1** "Show me the migration history for this connection" — the timeline.
- **U1.2** "Scope the history to the `orders` table" — table-centric activity (from the **table detail page**, not the migrations page).
- **U1.3** "What changed since I last deployed?" — filter to applied since a point (history-diff already consumes this).
- **U1.4** "Write a migration, check it's valid before I commit" — authoring with live validation.
- **U1.5** "Where did this migration come from?" — provenance: hand-written vs schema-editor diff vs AI vs restore vs captured-from-outside.

### Doc provides
- Rich per-row facets for **client-side** filtering: `status` (display), `derived_status`, `execution_status`, `is_active_series`, `is_archived_series`, `actor_kind`, `is_external_capture`, `provenance`, `pending_predecessor_count`, `risk_level`, `requires_confirmation`, `approval_status`, `has_conflict`, `syntax_valid`.
- `generated_by`: `manual | diff | ai | auto_migration | restore`.
- `affected_objects: [{kind: table|column|index|enum_type|extension, name, schema}]` on the create response — the **propagation key**.
- `table_name` query param (indexed) for U1.2. `validate → {syntax_valid, validation_error}`.

### Frontend capability
- `table` or `card` list; `StatusBadge`/`badge` for state; `SqlEditor` (already wired) with debounced `validate`; `skeleton` for load; `select`/`switch` for facet filters; `Drawer`/`RowDrawer` for row detail peek.

### The design
- **One timeline, faceted locally** (the doc forbids backend filter variants). A filter bar built from the returned facets: series (active/archived), state, risk, provenance, actor. `displayState()` in `shared.ts` already collapses the overlapping status fields — good; keep it as the single render-state source.
- **Provenance is a first-class column, not a footnote.** A `generated_by` chip with an icon and, critically, a **back-link** when the origin is another domain:
  - `diff` → link to the Schema-Editor session/diff that produced it. `restore` → link to the backup it came from. `ai` → show the AI badge. `auto_migration` → system chip. `manual` → author avatar.
  - `is_external_capture: true` → a distinct **"Captured from database"** chip (amber) — this row is drift that was *turned into* a migration (see §Drift). This is how external DDL surfaces in the product.
- **Ordering dependencies visible**: `pending_predecessor_count > 0` → "waiting on N" pill; disable Apply with a tooltip.
- **Authoring**: `SqlEditor` + debounced `validate` (already correct at `m/+page:196`); gate Create on `syntax_valid`; on create, if `has_conflict` route the user straight to the conflict workbench (§3).

### Cross-domain propagation (the part the matrix omitted)
`affected_objects` is the seam. A migration touching `{kind:"table","orders"}` is the **same event** the `/tables/orders` activity tab reads (`list({table_name})` — already wired). Extend the same idea:
- `kind:"extension"` rows must surface in **/extensions** ("added by migration 20250115…").
- `kind:"column"`/`index`/`enum_type` rows must surface in the **table's schema tab** and **column-types**.
- The create response already returns `affected_objects` and `extensions required` (risk analysis) — surface "This migration will enable extension `pgcrypto`" at author time, linking to /extensions.

### Errors
`validate` 200-with-`syntax_valid:false` → inline under the editor (not a toast). `create` 400 `UNSUPPORTED_GENERATED_BY`/`MIGRATION_SAFETY_CHECKS_REQUIRED` → these are programmer errors, surface as a dev-facing inline notice; 403 `INSUFFICIENT_PRIVILEGES` → "This connection's DB role is read-only" (cross-domain: connection role).

---

## 2. Apply / Rollback Lifecycle — `apply`, `applyAll`, `rollback`, `applyStatus`

### Use cases
- **U2.1** Apply one migration; **U2.2** apply all pending in order; **U2.3** roll one back.
- **U2.4** "Someone else is applying right now" — see it live, don't collide.
- **U2.5** Apply a destructive migration safely (confirm token / backup / approval / apply-window gates).
- **U2.6** Force-apply in an emergency, with an audited reason.
- **U2.7** A baseline exists and cannot be rolled back — guide me to operator recovery.

### Doc provides
- Apply body: `force_apply`, `force_reason`, `confirmed`, `confirm_token`, `backup_id`, `idempotency_key`.
- Apply-status lease: `{applying, migration_id, migration_version, started_at, user_id}`.
- Governance 409 codes: `APPLY_LOCK_CONTENTION`, `UNRESOLVED_CONFLICTS`, `PENDING_PREDECESSORS`, `PARENT_NOT_APPLIED`, `OUTSIDE_APPLY_WINDOW`, `CONFIRMATION_REQUIRED`, `BACKUP_REQUIRED`, `STALE_IDEMPOTENCY_KEY`; batch adds `PROJECTED_CHAIN_VALIDATION_FAILED`, `BATCH_GOVERNANCE_INPUT_REQUIRED`. Rollback adds `BASELINE_ROLLBACK_FORBIDDEN`.
- Doc obligations on 200: *"refetch timeline, **invalidate schema caches**"*; backend **broadcasts a WebSocket event** and dispatches a notification; runs **inline external drift detection**.

### Frontend capability
- `Modal`/`dialog` for the handshake (already used); `Toaster`; `progress` for in-flight; the **workspace WebSocket** for U2.4 live; `invalidate("app:connection")` for cache; a **backups picker** (backups domain) for `backup_id`.

### The design
- **The apply handshake is already good** — `shared.ts:classifyApplyFailure` maps each 409 to a recovery (confirm / backup / force-offer / blocked). Keep it. Two upgrades:
  1. **`backup_id` must be a picker, not a paste box** (currently free-text `m/+page:303`). List recent backups from the backups domain, honor `backup_freshness_minutes` from the effective policy, disable stale ones. Cross-domain seam #2.
  2. **Approval gate is missing from the handshake.** Today the handshake handles confirm/backup/window/force but **not approval** — because approval status is never fetched (§4). When `approval_status !== "approved"` and policy requires it, the handshake's fourth arm should be "Request/await approval," not a generic block.
- **Live, not polled (U2.4).** Replace the 5s `applyStatus` poll with a **subscription** to the workspace WS: on `migration_applied` / `migration_rolled_back` for this connection's `entity_id`, refetch + invalidate. Keep a single `applyStatus` fetch on mount for initial lease state. This also gives **cross-actor** liveness (polling only sees *this* connection's lease flip, not *who* did what). Cross-domain seam #5.
- **Cache invalidation on success (the P0 defect).** Every successful apply/applyAll/rollback must `invalidate("app:connection")` in addition to `load()`. This is the propagation that makes /tables, /extensions, column-types, schema-editor reflect the new schema. Without it the product silently lies. Cross-domain seam #1.
- **Baseline (U2.7).** A baseline row is the zero-point schema snapshot. Render it visually distinct (a "▼ baseline" anchor at the foot of the timeline, not a normal card). Its rollback control is **absent**, not disabled-with-error; if the API is hit anyway, `BASELINE_ROLLBACK_FORBIDDEN` → a `Modal` explaining operator recovery, never a red toast. Baselines have no `affected_objects` — don't show a "tables touched" affordance.

### Cross-domain propagation
Apply is the **highest-fanout write in the whole product**: it mutates live schema (→ /tables, /extensions, column-types, schema-editor pending state), can consume a **backup** (backups), emits a **notification** (notifications), and **broadcasts** on the WS bus (pubsub). The UI currently honors *one* of these (timeline refetch) and drops the rest.

---

## 3. Conflict Resolution Workbench — `conflicts`, `conflictDiff`, `explainConflicts`, `suggestRenameResolution`, `resolve`, `split`

### Use cases
- **U3.1** "Which pending migrations conflict, and how badly?" — overview.
- **U3.2** "Show me *visually* what this migration changes vs what the others change" — the diff.
- **U3.3** "I don't understand this conflict — explain it" — AI advisory.
- **U3.4** "This is a rename, not a drop+create" — convert to rename.
- **U3.5** Resolve: accept / rebase / skip / squash / split / convert-to-rename.
- **U3.6** "This migration is huge — break it into reviewable pieces" — **deliberate** split (distinct from U3.5's conflict-split).

### Doc provides
- `conflicts` → `{pending_count, conflicted_count, has_divergent_heads, conflicts[], resolution_options[], summary}`.
- `conflictDiff` → `before_live_object_summary`, `incoming_projected_object_summary`, `pending_projected_object_summary`, `final_projected_object_if_applied_in_current_order`, `conflicts_by_object[]`, `recommended_actions[{code,label}]`, `projection_complete`, `sql_preview` (redacted per policy).
- `explainConflicts` → `advisory{summary,explanation,recommended_resolution}` + `safety{risk_level,concerns}`; AI errors 429/503/413/502; `use_thinking_model` toggle.
- `suggestRenameResolution` → `suggestions[{old_name,new_name,object_type,sql}]`, `risks[]`, `required_approval`.
- `resolve` (all six strategies) and dedicated `split` (**labeled** `groups`).

### Frontend capability
- **`AiExplainPanel`** — purpose-built for U3.3, currently *not used* by the detail page (which hand-rolls an advisory block at `m/[id]:541`). **`AiQuotaModal`** — purpose-built for the 429 case. `tabs`/`accordion` for the diff sections; `card` + `badge` for `conflicts_by_object`; `MarkdownRenderer` for `advisory.explanation`; `SqlEditor` (read-only) for `sql_preview`.

### The design
- **A real before/after diff (U3.2).** `conflictDiff` hands four projected states; render a two-column **before → final** with `conflicts_by_object` as expandable `accordion` rows, each carrying the object kind badge and severity. `recommended_actions` become the resolution buttons — the backend is *telling* us the options; wire them directly rather than a static strategy `select`. When `projection_complete:false`, a banner: "Partial analysis — some SQL couldn't be projected" (list `unsupported_sql_fragments`).
- **Use the AI components (U3.3).** Replace the bespoke advisory block with `AiExplainPanel`; on 429 open `AiQuotaModal` (don't flatten to a toast — see error doc). Expose `use_thinking_model` as a "Deeper analysis" `switch`. `safety.risk_level` → colored `badge`; `safety.concerns` → warning list.
- **Rename path (U3.4)** already wired; render suggestions as `card`s with old→new + `sql`, `risks[]` as warnings, and — because `required_approval` may be true — chain into the approval flow (§4) rather than silently applying.
- **Two split entry points, clearly separated (U3.5 vs U3.6).**
  - Conflict-split lives in the resolve strategy picker (wired).
  - **Deliberate split** (`split()`, labeled groups) is a standalone "Split for review" action on *any* pending migration — dark today. Same `migration_split.v1` response the resolve path already handles.

### Errors
`explainConflicts`: 429→`AiQuotaModal`, 503→"AI off/unavailable" inline, 413→"Conflict too large to explain", 502→"AI provider error, retry." `resolve`/`split` 409 governance block → the block Modal with `next_actions`.

### Cross-domain
`conflictDiff.sql_preview` is **redacted by the governance policy** (`sql_preview_redaction_policy`) — the diff view must show a "redacted per policy" affordance, tying the workbench to §4 governance. `explainConflicts` is AI-domain (quota/retention). Resolving `convert_to_rename` may require approval (§4).

---

## 4. Approval & Governance — `approvalStatus`, `createApprovalRequest`, `reviewApproval`, `cancelApproval`, `approval-comments`, `apply-windows`, `governance-policy`, `force-audits`, `events`

### Use cases
- **U4.1** "This migration needs sign-off — request approval." (**the broken one**)
- **U4.2** "Show me my review queue; approve/reject with a comment."
- **U4.3** "Discuss a migration before approving" — comment thread.
- **U4.4** "Only apply risky migrations during the maintenance window" — apply windows.
- **U4.5** "Set the rules: N approvals per risk level, backups for destructive, self-approval off" — policy.
- **U4.6** "Who force-applied what, and why?" — force-audit compliance trail.
- **U4.7** "Give me the tamper-evident log of every governance action" — event log.
- **U4.8** "Hold this audit/event so retention cleanup can't delete it."

### Doc provides
- `approvalStatus.status`: `pending|approved|rejected|cancelled|expired|not_required|missing` — the state machine the whole gate hinges on.
- Approval request/review with `required_approvals`/`received_approvals`, reviewer decisions, `self_approval_allowed`.
- Policy: `min_approvals_by_risk`, `review_required_risk_levels`, `backup_required_risk_levels`, `backup_freshness_minutes`, `apply_window_required_risk_levels`, `force_apply_allowed_roles`, `self_approval_allowed`, `version` (optimistic concurrency), retention days, `sql_preview_redaction_policy`.
- Force-audit: `reason`, `risk_level`, `conflict_snapshot`, `approval_snapshot`, `backup_id`.
- Events: hash-chained `payload_hash`/`previous_event_hash`, `redacted_fields`.

### Frontend capability
- `avatar-group` (reviewers), `progress` (received/required), `StatusBadge`, `MarkdownRenderer` (comments), `card`/`dialog`; `switch`/`select`/`input` + `form` for policy; `table` for audits/events; `TrendChart` for governance activity over time.

### The design
- **Fix the loop (U4.1).** On the detail page: fetch `approvalStatus`; a state-driven panel —
  `missing` → "Request Approval" (`createApprovalRequest`, reviewer `select`, reason, optional backup) ·
  `pending` → `progress` + reviewer `avatar-group` + `received/required` ·
  `approved` → green, Apply enabled · `rejected` → reason + "Request again" · `expired` → re-request.
  **This panel is the fourth arm of the apply handshake** (§2). Store `idempotency_key` locally for retry.
- **Review queue (U4.2)** exists; add the reviewer decision → `progress` recompute, and respect `self_approval_allowed` (disable Approve for the creator when off, don't just 409).
- **Policy form (U4.5)** — a `form` with a **risk × requirement matrix** (rows = safe/normal/risky/destructive/security_sensitive; columns = approvals / review / backup / window). `version` drives optimistic concurrency: on `OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH` (409), refetch, show a diff, re-apply — don't clobber.
- **Compliance surfaces (U4.6/4.7/4.8).** Force-audits `table` with risk badges, reason, actor, `backup_id` link (→ backups). A **connection-wide event log** (currently only per-migration): `table` with `event_type` filter, actor avatars, and a **chain-integrity indicator** (verify `previous_event_hash` links) — surface `redacted_fields` as a lock chip. Retention hold = a `switch` per row (`updateForceAuditRetention`/`updateEventRetention`, dark today).

### Cross-domain
Approval requests **enqueue notifications** (notifications domain / platform notifications) and consume **backups** (`backup_id`). The redaction policy governs the **conflict-diff SQL preview** (§3) and promotion bundle previews (§6). `force_apply_allowed_roles` / `active_series_switch_allowed_roles` gate actions in §2 and §5 — the policy is the rule engine the whole domain reads.

---

## 5. Series / Branches — `getSeriesTree`, `createSeries`, `activate`, `archive`, `restore`, `updateSeries`, `compareSeries`, `rebase`, `merge`, `simulateSeries`

### Use cases
- **U5.1** "Show my branches and which is active" — the tree.
- **U5.2** Create a branch (optionally copy pending, optionally activate).
- **U5.3** Switch the active branch. Archive/restore a branch.
- **U5.4** "Diff two branches before I merge" — comparison.
- **U5.5** Rebase / merge (move or squash).
- **U5.6** "Preview the schema after applying this whole branch, before I touch prod" — **simulate**.

### Doc provides
- `getSeriesTree` → items + `active_series_id` + `contract`; per-series `pending/applied/failed_count`, `head/tail_migration`, `conflict_summary`, `approval_summary`, `last_activity_at`.
- `compareSeries` → `common_ancestor`, `migrations_only_in_source/target`, `affected_object_overlap`, `sql_checksum_overlap`, `conflict_severity_summary`, `merge_status: clean|conflicts|blocked`.
- `activate` → `{previous_series, new_series, pending_count, warnings}`.
- `simulateSeries` → `pending_projected_state`, `projection_confidence: full|partial|low`, `unsupported_sql_fragments`, `simulation_errors`, `dependency_graph`, `projected_schema_epoch_marker`.
- `SERIES_LIMIT_REACHED` (409) hard cap.

### Frontend capability
- **`TreeView`/`TreeNode`** — exactly the branch-graph widget (should render the lineage with `active_series_id` highlighted). `badge` for status/counts; `card` for compare; **`GaugeChart`** for `projection_confidence`; `accordion` for simulate results.

### The design
- **Tree, not a flat list (U5.1).** Use `TreeView` keyed off `head/tail_migration` lineage; highlight `active_series_id`; per-node counts as `badge`s; `conflict_summary`/`approval_summary` as small indicators.
- **Merge preview is a diff, made visual (U5.4).** `merge_status` → green/amber/red `badge`; `affected_object_overlap` → the conflict list; `migrations_only_in_source/target` → two columns; only enable Rebase/Merge when `clean`. This is the gate before U5.5.
- **Simulate is the safety preview (U5.6)** — dark today. A "Simulate" action → `GaugeChart` for `projection_confidence` (full=green/partial=amber/low=red), `simulation_errors` list, `unsupported_sql_fragments` warning, and a projected-object tree from `pending_projected_state`. Read-only, viewer-role — no reason it's absent.
- **Honor the signals we discard (U5.3):** `activate.warnings` → surface (e.g. "activated with 2 pending conflicts"); `SERIES_LIMIT_REACHED` → "branch limit reached, archive or merge first" (guided, not generic).

### Cross-domain
Squash-merge **creates a new migration and supersedes originals** → timeline (§1) must reflect superseded state; `simulateSeries` reads the **schema epoch** (schema state). Activating a series changes what §2 apply-all will run.

---

## 6. Promotion & Drift — environments, `createPromotionRun`, `runDriftCheck`, `getPromotionRun`, `import`, `apply`, `cancel`, `bundle`

### Use cases
- **U6.1** Define the pipeline (dev → staging → prod environments).
- **U6.2** "Promote this branch from staging to prod" — the run.
- **U6.3** "Is the target safe, or has it drifted?" — **drift-check, visual**.
- **U6.4** Import → apply → (or cancel). Watch progress.
- **U6.5** "Inspect/verify the signed bundle before applying."
- **U6.6** "The target moved since I checked" — `PROMOTION_DRIFT_STALE` recovery.

### Doc provides
- Run lifecycle `status`: `created → drift_checking → ready|blocked → (importing) → applying → applied | cancelled`; per-item `status`, `target_migration_id`.
- `drift_report{status, findings, recommendations}`; `runDriftCheck` sets `ready` or `blocked` (`hard_block`).
- `apply` optimistic concurrency: `current_target_schema_epoch/checksum`; `PROMOTION_DRIFT_STALE` (409).
- `bundle`: `bundle_checksum`, `signature`, `expires_at`, `redaction_summary`, full payload.

### Frontend capability
- **`progress`** + a **stepper** built from `card`s + `StatusBadge` for the lifecycle; **`HealthRadarChart`** or a severity `table` for `drift_report.findings`; `TrendChart` optional; `SqlEditor`(read-only)/`table` for bundle contents; the workspace **WebSocket** for live run progress.

### The design — **drift must be visual (U6.3), the headline ask**
- **A promotion is a stepper, not a pile of buttons.** Render the lifecycle as a horizontal stepper (Created · Drift-checked · Imported · Applied) with each step a `StatusBadge`, driven by the run `status`. The current page fires each step and never re-reads — **wire `getPromotionRun` polling** (and/or WS) so the stepper advances on its own.
- **The drift report is the centerpiece.** `runDriftCheck` returns `drift_report{status, findings, recommendations}`:
  - `status: ready` → green "Safe to import"; `blocked/hard_block` → red, **import disabled**, findings front-and-center.
  - Findings → a severity-grouped list (kind, object, severity `badge`, recommendation). Consider **`HealthRadarChart`** across drift dimensions (schema/objects/order) for an at-a-glance read.
  - This is the *same drift concept* as **external drift** in §1/§2 (`is_external_capture`, inline external drift detection on apply) — unify the visual language: one "Drift" component used for both promotion drift and external-capture drift.
- **Bundle verification (U6.5).** Show `bundle_checksum`, `signature` (verified chip), `expires_at` (warn if past), `redaction_summary` (what was stripped — cross-domain to the redaction policy). Let the user expand the payload.
- **Stale recovery (U6.6).** On `PROMOTION_DRIFT_STALE`, don't dead-end: auto-offer "Re-run drift-check" and refetch via `getPromotionRun`.

### Cross-domain
Promotion **reads source schema** and **writes target schema** (two connections, both schema domains → invalidate the *target* connection's caches on apply). Bundle redaction obeys the governance **policy**; apply obeys target-environment governance (`requires_approval`/`requires_backup` on the environment). Backups feed `backup_id`.

---

## 7. Diagnostics & Notification Ops — `diagnostics`, notification outbox (8)

### Use cases
- **U7.1** "Is this connection's migration setup healthy?" — rollout diagnostics.
- **U7.2** (admin ops) "Why didn't the approval email send? Retry it." — notification delivery.

### Doc provides
- `diagnostics` → `status: pass|warning`, `checks{}`, `total_findings`, `backfill_safety{}`.
- Outbox: status `pending|sent|failed|dead_lettered|cancelled`, `attempt_count`, `next_attempt_at`, `last_error`, + admin actions retry/dead-letter/cancel/dispatch (and worker-plane claim/sent/failed).

### Frontend capability
- **`HealthRadarChart`** for the diagnostic checks; `card` per check; `StatusBadge`. For ops: `table` with status badges, `last_error` expandable, action buttons.

### The design
- **Diagnostics (U7.1):** a health panel — overall `pass/warning` `StatusBadge`, `total_findings`, `checks` as expandable `card`s, `backfill_safety` its own section. `HealthRadarChart` maps the check dimensions to one glance. Low urgency but cheap and high-signal.
- **Notification ops (U7.2):** *decision first* — confirm whether end-user migration notifications already arrive via **platform notifications** (`src/lib/api/platform/notifications.ts`). If yes, keep the outbox as a thin admin ops table (retry/dead-letter/cancel) and **remove worker-plane methods** (`claim`/`markNotificationSent`/`markNotificationFailed`) from the browser client. Don't build a full worker console in the browser.

---

## Design throughline

1. **Provenance and affected-objects are the cross-domain nervous system** — every migration is an event other domains must see (§1, cross-domain-map).
2. **Apply is the highest-fanout write** — its success must invalidate schema caches and travel the WS bus, not just refetch a list (§2).
3. **"Drift" is one concept with two faces** — promotion drift (§6) and external-capture drift (§1/§2) — give them one visual language.
4. **The frontend already owns the right components** — `AiExplainPanel`/`AiQuotaModal`, `TreeView`, `GaugeChart`/`HealthRadarChart`, `avatar-group`, `progress`, `SchemaChangeStatePanel`. The gap is composition, not capability.
5. **Governance policy is the rule engine** the whole domain reads — approval gates, windows, backup freshness, redaction, role gates all resolve from it (§4).
