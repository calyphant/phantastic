# Migration Timeline — Frontend Integration Contract

## Header
**Audience:** Frontend engineers integrating Migration UI/UX against `domains/migrations` APIs.  
**Version:** current (series + lineage; active-series-only execution).  
**Status:** Required for production parity.

---

## 0) Executive summary
The migration system is now **timeline-aware**:
- Each migration record has lineage (`parent_id`) and branch membership (`series_id`).
- Each connection has an execution pointer (`active_series_id`).
- Backend executes and conflict-checks **only active-series pending migrations**.
- Unapplied migrations outside active series are archived/orphaned (read-only from execution perspective).

Frontend must render this as a graph/tree and drive actions with clear state semantics.

---

## 1) What we removed 

**REMOVED FROM OLD MIGRATION SYSTEM (BEHAVIORAL + SCHEMA)**

## 1.1) Removed strict linear-history enforcement
- Old model enforced one pending sequence per connection via unique (connection_id, order_index).
- That uniqueness constraint is removed in upgrade.

## 1.2) Removed “order_index = execution truth” model
- order_index is no longer the execution selector.
- It remains a chronological/audit ordering aid; execution is series-driven.

## 1.3) Removed global pending apply behavior
- Old apply-all logic conceptually treated pending queue as one global list.
- Now apply path is restricted to active-series pending only.

## 1.4) Removed global pending conflict scope
- Old conflict checks conceptually scanned pending queue as one set.
- Now conflict checks are scoped to active series; archived pending are ignored for blocking and only surfaced as diagnostics.

## 1.5) Removed unscoped object access assumptions for mutators
- Old approach allowed migration-id-first operations to be used more loosely.
- Now scoped retrieval/mutation requires workspace_id + connection_id + migration_id alignment for guarded operations.

## 1.6) Removed “single-path after rollback” assumption
- Old mental model assumed continuation on one linear queue.
- New behavior explicitly allows branch fork at junction when pending tail exists, updating active_series pointer accordingly.

---

## 2) Core data contract (what UI must consume)
For each migration row (`GET /migrations/{connection_id}`), UI receives:
- `id`
- `parent_id`
- `series_id`
- `active_series_id`
- `applied`
- `status_label`

### `status_label` meanings (authoritative)
- `Active/Applied` => applied migration (historical trunk)
- `Unapplied/Active` => pending and in active series
- `Archived/Orphaned` => pending but **not** in active series

> Frontend should trust backend mapping and avoid recomputing from scratch except for diagnostics.

---

## 3) In/Out expectations per major flow

## 3.1 List migrations
### IN
`GET /migrations/{connection_id}`

### OUT
Array of migration records with graph fields + status label.

### UX expectations
- Build lineage tree from `parent_id`.
- Use `status_label` color mapping:
  - Blue: `Active/Applied`
  - Green: `Unapplied/Active`
  - Grey: `Archived/Orphaned`
- Archived/orphaned rows must **not** appear in “ready to apply” queue.

---

## 3.2 Create migration
### IN
`POST /migrations/{connection_id}` with `label`, `up_sql`, optional `down_sql`.

### OUT
Created migration record.
- Backend may auto-fork to a new `series_id` if a pending tail exists.
- Backend may attach conflict report metadata (`has_conflict` + `conflict_report`).

### UX expectations
- On success: append to graph and refresh active series context.
- If conflict exists: show non-blocking creation success + blocking apply warning.

---

## 3.3 Apply one migration
### IN
`POST /migrations/{connection_id}/{migration_id}/apply`
- optional `force_apply=true`

### OUT
Applied migration record, or error.

### UX expectations
- Disable apply button while pending request.
- If conflict-blocked: show explicit action path: resolve first or force apply.
- On success: optimistic update to `applied=true` + timestamp.

---

## 3.4 Apply all pending
### IN
`POST /migrations/{connection_id}/apply-all`

### OUT
List of applied records from active series only.

### UX expectations
- Copy must indicate: “Applies active path only.”
- Archived/orphaned pending rows remain untouched and should stay grey.

---

## 3.5 Rollback
### IN
`POST /migrations/{connection_id}/{migration_id}/rollback`

### OUT
Rolled-back record (`applied=false`).

### UX expectations
- Rollback does **not** auto-switch active series.
- Next create may continue current active series or fork depending on pending tail.

---

## 3.6 Conflicts overview
### IN
`GET /migrations/{connection_id}/conflicts`

### OUT
Conflict summary for active-series pending records.

### UX expectations
- Show unresolved conflicts as apply blockers.
- If no conflicts, show ready state count.

---

## 4) Warning / Error / Success / Info matrix

## Success
- Migration created
- Migration applied
- Rollback successful
- Apply-all completed (active series)

## Warning (non-fatal)
- Created with conflicts (`has_conflict=true`) — apply blocked until resolution
- Archived pending migrations exist (informational divergence)
- Restore informational migration skipped during apply-all

## Error (blocking)
- 400: validation failures, unresolved conflict apply attempt, illegal transition
- 403: insufficient privileges / scoped access violations
- 404: connection/migration not found in current scope
- 500: runtime DB/application failure

## Info
- Active series path and archived path counts
- Branch fork event after create at junction
- Timeline health notices (null-pointer safeguards should be rare)

---

## 5) Required frontend behaviors (must-have)
1. **State correctness over convenience:** Always source actionability from backend fields.
2. **Idempotent refreshes:** After create/apply/rollback/resolve/apply-all, re-fetch migration list.
3. **Scoped navigation:** Keep `connection_id` pinned in URL and request context.
4. **Conflict-aware CTA logic:**
- Show “Resolve conflict” for conflicted pending records.
- Gate primary apply CTA when conflicts exist unless user opts force.
5. **Timeline-first rendering:** Graph/tree is canonical; table can be derived view.

---

## 6) Suggested request/response UI guards
- Verify returned `connection_id` matches route context before render.
- If mismatch detected, hard refresh and show safety modal.
- If 403 scoped access violation appears, redirect to safe workspace landing.

---

## 7) UX copy recommendations
- Apply-all button subtitle: **“Applies unapplied migrations in active path only.”**
- Archived badge tooltip: **“This migration is on a non-active branch and will not auto-apply.”**
- Conflict warning: **“Created successfully, but apply is blocked until conflict resolution.”**

---

## Footer
**Operational intent:** The backend now provides authoritative timeline semantics and scoped safety guarantees. Frontend should maximize clarity, minimize ambiguity, and reflect execution truth exactly as returned by API.

**Definition of flawless UX in this context:**
- User can always tell *what will run*, *what won’t run*, and *why*.
- No action button implies behavior inconsistent with backend execution rules.
- Branching and conflicts are visible, explicit, and recoverable.
