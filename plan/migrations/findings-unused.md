# Unused Power (Forbidden)

The 17 methods nothing in the app calls, grouped by why they're dark and what *should* call them.
Each entry: **what it does · where the doc says it belongs · what's missing · severity.**

---

## A. The approval workflow's missing entry point — 🔴 CRITICAL

### `createApprovalRequest` — `POST /{conn}/{id}/approval-requests` (editor)
### `approvalStatus` — `GET /{conn}/{id}/approval-status` (viewer)

**What they do.** `createApprovalRequest` opens a governance approval request on a migration
(idempotent; commits request + governance event + notification outbox atomically). `approvalStatus`
returns whether approval is required, current status (`pending`/`approved`/`rejected`/`missing`/`not_required`),
reviewer decisions, and expiry.

**Where they belong.** The doc is explicit (migrations.md ≈ L1116): *"When `status` is `missing`, show a
'Request Approval' button… When `approved`, enable Apply."* Home is the **migration detail page**.

**What's missing.** Neither is called anywhere.
- [`m/[id]/+page.svelte:463`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/[migrationId]/+page.svelte#L463) only renders the **static** `migration.approval_status` string from the migration object — no live poll, no CTA.
- [`m/approvals/+page.svelte`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/approvals/+page.svelte) lets admins **review / cancel / comment** — but only on requests that already exist.

**Why it's the worst finding.** The review half is fully built; the *creation* half is absent. The
governance approval feature is **non-functional end to end** — a loop with no way in. A reviewer's
queue can only ever be empty unless a request is minted out-of-band. This is unused power that
*breaks a shipped feature*, not merely an unbuilt extra.

**Fix.** On the detail page: poll `approvalStatus`; when `status === "missing"` and policy requires it,
show "Request Approval" → `createApprovalRequest`; gate the Apply button on `status === "approved"`.
Cross-links: `apply` already honors `CONFIRMATION_REQUIRED`/`BACKUP_REQUIRED`; approval gating is the
missing sibling.

---

## B. Safety previews left in the box — 🟠 HIGH

### `simulateSeries` — `POST /{conn}/series/{s}/simulate` (viewer)

**What it does.** Dry-runs all pending migrations in a series against the live schema **without mutating**,
returning `pending_projected_state`, `projection_confidence` (`full`/`partial`/`low`),
`unsupported_sql_fragments`, `simulation_errors`, dependency graph.

**Where it belongs.** Doc (L4732): *"Call from the series detail page when the user clicks 'Simulate'/'Preview'."*

**What's missing.** No "Simulate" control exists on [`m/series/+page.svelte`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/series/+page.svelte). Users apply blind when they could preview the projected schema and confidence first. High-value, low-risk (read-only) — pure forbidden power.

### `diagnostics` — `GET /{conn}/admin/diagnostics` (admin)

**What it does.** Read-only rollout health check: series integrity, governance config, pending state, backfill safety; `status: pass|warning`, per-check cards, `total_findings`.

**What's missing.** No admin diagnostics panel. This is the single "is my migration setup healthy?" view and it's dark.

---

## C. Promotion has no eyes — 🟡 MEDIUM

### `getPromotionRun` — `GET /promotion-runs/{r}` (viewer)

**What it does.** Fetches a promotion run with items + bundle ref; doc names it for **polling an active run**.

**What's missing.** [`m/promotion/+page.svelte`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/promotion/+page.svelte) drives create → drift-check → import → apply → cancel, each returning the updated run, but **never re-reads** the run. Consequences:
- No refresh if a step is async on the backend (status goes stale).
- `applyPromotionRun` can 409 `PROMOTION_DRIFT_STALE`; the doc's recovery is "re-run drift-check" — but without a poll/refetch the UI can't reflect intermediate state. See [[promotion-run-state-machine]].

**Fix.** After each mutating step (and optionally on an interval while `status ∈ {drift_checking, applying}`), refetch via `getPromotionRun` and re-render items/status.

---

## D. Governance surfaces that are read-only half-features — 🟡 MEDIUM

### `updateForceAuditRetention` — `PATCH /{conn}/force-audits/{a}/retention` (admin)
### `updateEventRetention` — `PATCH /{conn}/events/{e}/retention` (admin)

**What they do.** Place/remove a retention hold (or custom `retained_until`) on a force-apply audit or a
governance event, preventing automatic cleanup — with a reason, for compliance.

**What's missing.** `listForceAudits` is rendered on the governance page; `listEvents` on the detail page.
Both records are **visible but unmanageable** — an admin can see an audit worth preserving for a
compliance investigation and has no control to hold it. The read is wired; the write is dark.

### `listEvents` used only per-migration — ◐ PARTIAL (not fully unused)

`listEvents` runs on the detail page filtered to one `migration_id` (activity tab). Its documented primary
use — a **connection-wide, hash-chained governance event log** for compliance/audit (with `event_type`,
`actor_id`, `previous_event_hash`, `redacted_fields`) — has **no view**. The tamper-evident chain
(`payload_hash` / `previous_event_hash`) is never surfaced. Half its power is used.

---

## E. Series single-fetch — 🟢 LOW (legitimate)

### `getSeries` — `GET /{conn}/series/{s}` (viewer)

Unused because `getSeriesTree` returns every series enriched and the series page renders from the tree.
There is no standalone single-series detail route. **Acceptable** — recorded so a future series-detail
page reuses this instead of re-deriving from the tree. If `simulateSeries` (§B) lands on a per-series
detail view, pair it with `getSeries`.

---

## F. The notification outbox — 🟢 LOW, but decide the plane — (unknown power / waste)

### `listNotifications`, `dispatchNotifications`, `claimNotification`, `markNotificationSent`, `markNotificationFailed`, `retryNotification`, `deadLetterNotification`, `cancelNotification`

**What they are.** The durable delivery queue for governance notifications and its worker lifecycle:
`claim → dispatch → sent | failed → retry | dead-letter | cancel`.

**The problem is intent, not absence.** The doc itself flags `claim`/`sent`/`failed` as
*"not typically called from the frontend UI… used by external notification workers."* These are
**system-plane** operations sitting in a **browser** API client. That is *unknown power* — capability whose
use case for this client is undefined.

**Decision required (pick one):**
1. **Build an admin ops dashboard** — surface `listNotifications` with status badges and admin actions
   (`retry`, `dead-letter`, `cancel`, manual `dispatch`). This is the doc's "notification delivery dashboard."
   Then 30–31, 35–37 become used; 32–34 stay worker-only.
2. **Remove the worker-plane methods** (`claim`, `markNotificationSent`, `markNotificationFailed`) from the
   browser client so the surface stops advertising power the browser should never wield.

Do not leave all eight dark and undecided — that's the definition of waste here.

---

## Unused tally

| Group | Methods | Severity |
| --- | --- | --- |
| A. Approval entry point | `createApprovalRequest`, `approvalStatus` | 🔴 Critical |
| B. Safety previews | `simulateSeries`, `diagnostics` | 🟠 High |
| C. Promotion polling | `getPromotionRun` | 🟡 Medium |
| D. Retention controls | `updateForceAuditRetention`, `updateEventRetention` | 🟡 Medium |
| E. Series single-fetch | `getSeries` | 🟢 Low (OK) |
| F. Notification outbox | 8 methods | 🟢 Low (decide plane) |

**17 methods.** One breaks a shipped feature (A). Two are high-value safety nets (B). The rest are
half-features or plane decisions.
