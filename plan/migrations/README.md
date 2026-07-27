# Migrations Domain — Power Audit

> **Doctrine.** Unknown power is waste. Unused power is forbidden. Misused power is terrible.
> A method may serve **multiple use cases**, and its behavior may be **coupled to other domains**
> (schema, backups, AI, notifications, pubsub). This audit maps every method of the migrations
> API layer to its documented contract (the SoT) and its real consumption in the app, then judges
> each against the doctrine.

## Sources of truth

- **Contract (SoT):** [`src/docs/api/migrations.md`](../../src/docs/api/migrations.md) — 64 documented endpoints.
- **API layer:** [`src/lib/api/engine/migrations.ts`](../../src/lib/api/engine/migrations.ts) — `MigrationsApi`, 64 endpoint methods + `classifyFailure`.
- **Types:** [`src/lib/api/types.ts`](../../src/lib/api/types.ts) (migration block starts ~L790).
- **Consumers:** `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/**` and two cross-domain consumers (schema history-diff, table activity).

## Coverage in one line

| Layer boundary | Result |
| --- | --- |
| Doc endpoints → API-layer methods | **64 / 64 bound.** No missing endpoint, no path/verb drift. The *layer* is complete. |
| API-layer methods → UI consumption | **47 / 64 used, 17 unused.** ~27% of the surface is dark. |
| Correctness of the 47 used | Mostly faithful; **2 systemic defects** (schema-cache invalidation on apply/rollback; polling where the backend already broadcasts). |

The layer is not the problem. **Consumption** is. The gap between "wired" and "used correctly in its right use case" is where all the findings live.

## The documents

**Design layer (what the power is *for*, and how it should look):**

1. **[use-cases-and-design.md](use-cases-and-design.md)** — the core. Per feature: user use cases → what the doc provides → which *existing* components render it → the right design, including cross-domain propagation, drift visualization, baseline, and live updates.
2. **[cross-domain-map.md](cross-domain-map.md)** — every seam where migrations changes or depends on another domain (schema/tables/extensions, backups, AI, notifications, pubsub, schema-editor). The "schema change surfaces in /tables and /extensions" map.
3. **[error-handling-design.md](error-handling-design.md)** — the ~40 error codes turned into a **treatment system** (inline / handshake / modal / refetch), classed not code-by-code.
4. **[information-architecture.md](information-architecture.md)** — route/IA restructure: governance→settings, environments→overview+settings, the Story **canvas tree view** (zoom/pan/minimap, colored node states), and the route vs slide-in-panel vs modal vs inline surface map.

**Audit layer (what's wired vs used):**

1. **[method-matrix.md](method-matrix.md)** — every method, one row: endpoint · min role · consumer · param fidelity · verdict.
2. **[findings-unused.md](findings-unused.md)** — the 17 unused methods (forbidden power), each with *what should call it*.
3. **[findings-misused-crossdomain.md](findings-misused-crossdomain.md)** — used-but-wrong + cross-domain seams left open.
4. **[remediation-tasks.md](remediation-tasks.md)** — prioritized, atomic work items.

> Read order for design intent: **use-cases → cross-domain-map → error-handling-design**. For "what to fix first": **remediation-tasks** (grounded by the two findings files).

## Headline findings (ranked)

| # | Severity | Finding | Sin |
| --- | --- | --- | --- |
| 1 | 🔴 Critical | **Approval workflow is un-startable.** `createApprovalRequest` + `approvalStatus` are never called. Reviewers can review/cancel/comment on requests that nothing in the UI can create. The governance loop has a review half and no entry point. | Forbidden |
| 2 | 🟠 High | **Apply/rollback never invalidate the schema cache** (doc mandates it). A migration succeeding is the exact moment schema changed; schema/tables views then render stale. | Terrible |
| 3 | 🟠 High | **`simulateSeries` unused.** The "preview projected schema before real apply" safety net is fully built in the layer and absent from the UI. | Forbidden |
| 4 | 🟡 Medium | **Dedicated `split` unused.** Only the *conflict-resolution* split (`resolve(strategy:"split")`) is wired; the deliberate *labeled* "break this big migration up for review" use case is dark. Same function name, two use cases, one served. | Forbidden |
| 5 | 🟡 Medium | **`getPromotionRun` unused → no polling.** Promotion steps mutate an async run whose status the UI never re-reads; `PROMOTION_DRIFT_STALE` recovery has no refresh path. | Forbidden |
| 6 | 🟡 Medium | **Governance log & retention are read-only half-features.** `listEvents` is used only per-migration (no connection-wide compliance log); `updateEventRetention` / `updateForceAuditRetention` unused, so records are visible but unmanageable. | Forbidden |
| 7 | 🟡 Medium | **UI polls where the backend broadcasts.** apply-status is polled every 5s though the doc says apply/rollback emit WebSocket events. The pubsub seam is unused power. | Waste |
| 8 | 🟢 Low | **8 notification-outbox methods unused — wrong plane?** These are worker/system-plane operations. Either build an admin ops view or drop them from a browser client so they stop masquerading as UI-callable. | Waste (unknown) |
| 9 | 🟢 Low | **`getSeries` unused** — `getSeriesTree` covers the series page. Legitimate; recorded for completeness. | — |

## How to read the verdicts

- **USED ✓** — called, in its documented use case, with faithful params.
- **PARTIAL ◐** — called, but only for a subset of its documented use cases.
- **UNUSED ✗** — never called anywhere in the app.
- **MISUSED ⚠** — called, but the documented obligations around the call (invalidation, error handling, next-actions) are not honored.
