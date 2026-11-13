# Series tree canvas redesign — plan

Redesign the migration series canvas from a series-per-node tidy tree into
the four-edge, migration-per-node DAG the new frontend guide
(`src/docs/api/migrations-frontend-guide.md` §6.2) actually calls for, and
consume the new wire fields the tree endpoint now returns
(`src/docs/api/migrations.md` § `GET /{connection_id}/series/tree`).

Supersedes the canvas sections of `plan/migrations/series.md`. Fetching,
selection routing, and modal orchestration on the page stay.

Source-of-truth documents (read these before touching code):
- `src/docs/api/migrations.md` — the contract. `series/tree` route at
  `## GET /{connection_id}/series/tree` (top-level `conflict_edges`,
  per-item `merged_into_series_id` / `merged_into_migration_id`,
  `limit` cap raised to 500).
- `src/docs/api/migrations-frontend-guide.md` — the how. §1 three data
  planes, §6.1 switcher, §6.2 canvas draw rules, §10 WebSocket usage.
- `.agents/references/principles.md` — architectural priorities.
- `.agents/skills/frontend-api-alignment/SKILL.md` — the workflow this
  plan is organized around (audit → gap → wire → then UI).

Non-goals in this plan (kept out on purpose to keep the redesign
reviewable): governance panels (§7), promotion wizard (§8), event log tab
(§9). Those stay on their existing pages.

---

## 1. Why the current canvas renders wrong

Diagnosed on branch `claude/check-series-tree-route-usage` after the user
reported "the tree from baseline to each head (one active, one archive)
doesn't show".

**Symptom.** `layoutSeriesTree` produces disconnected sub-trees: each
branch series hangs off a synthetic `__external-base__::<id>` stub instead
of connecting to the baseline series it forked from.

**Root cause (two layers).**

1. Wrong node granularity. `src/lib/components/migrations/series-tree/layout.ts`
   models one node per **series**. The guide §6.2 wants one node per
   **migration** with series as swim-lanes and four distinct edge classes.
2. Fragile parent resolution. Even for the one edge class the current
   renderer does draw (fork edges), `buildForest` at `layout.ts:243-298`
   routes through a `migration_id → series_id` index built from
   `head_migration.id`, `tail_migration.id`, and inline `migrations[]`. If
   the parent series's payload happens to be missing the specific
   migration another branch's `base_migration_id` points at, the child
   silently reattaches to a synthetic external-base root. This will be
   captured in the solution archive under §7 below.

The current canvas also ignores three wire fields the tree endpoint now
returns: `merged_into_series_id`, `merged_into_migration_id`, and top-level
`conflict_edges`. None of these has a code path today.

---

## 2. Phase 1 — API layer audit (frontend-api-alignment §Phase 1)

Produce this gap report against `src/docs/api/migrations.md` (the copy
just imported) before writing any code. The report drives everything below.

### 2.1 Route-level audit — `series/tree`

`GET /{connection_id}/series/tree`

| Status | Item |
| --- | --- |
| COMPLIANT | Route wired via `MigrationsClient.getSeriesTree` at `src/lib/api/engine/migrations.ts:261`. |
| REQUEST MISMATCH | `limit` not sent. The guide (§6.2) says pass `limit=500` for the canvas — a UI that "needs every branch at once" cannot rely on the default of 100. Fix in `series-state.svelte.ts` `loadTree` callsite, not the transport (transport stays parameterless per principles §Transport Layer). |
| RESPONSE MISMATCH | `MigrationSeriesTreeResponse` at `src/lib/api/types.ts:1457-1464` does not carry `conflict_edges`. Add it as a typed array. |
| RESPONSE MISMATCH | `MigrationSeriesResponse` at `src/lib/api/types.ts:~1400-1446` does not carry `merged_into_series_id` or `merged_into_migration_id`. Add both as `string | null`. |
| ERROR HANDLING GAP | None new; error surface unchanged from the previous contract. |

### 2.2 Route-level audit — supporting routes the canvas will touch

Verify or wire, one row per route the redesigned canvas actually uses:

- `GET /{connection_id}/series` — list; already wired.
- `POST /{connection_id}/series` — create; wired.
- `POST /{connection_id}/series/{id}/activate` — wired.
- `POST /series/{id}/archive` — wired.
- `POST /series/{id}/restore` — wired.
- `GET /series/{source}/compare/{target}` — wired.
- `POST /series/{source}/rebase`, `.../merge` — wired.
- `GET /{connection_id}/conflicts` — used for banner; verify it agrees
  with the tree's `conflict_edges` and pick one source of truth for the
  per-row `has_conflict` flag (rule below in §5.4).

### 2.3 Legacy audit

Nothing to delete from the API layer as part of this redesign — the wire
call itself was correct, just under-consumed. Legacy deletion lives inside
the canvas layer (see §6.5).

---

## 3. Phase 2 — wire the API layer before touching UI

Do these in one atomic PR ahead of any canvas work, per the skill's
"wire before UI" rule. Nothing here changes the visible page.

### 3.1 Types

`src/lib/api/types.ts`:

```ts
export interface MigrationSeriesResponse {
  // ...existing fields
  merged_into_series_id: string | null;
  merged_into_migration_id: string | null;
}

export type MigrationConflictEdgeSeverity =
  | "hard_block"
  | "review_required"
  | "ordering"
  | "info";

export interface MigrationConflictEdge {
  migration_id: string;
  blocker_migration_id: string;
  severity: MigrationConflictEdgeSeverity;
  code: string;
  conflict_type: string;
}

export interface MigrationSeriesTreeResponse {
  items: MigrationSeriesResponse[];
  total: number;
  limit: number;
  offset: number;
  active_series_id: string | null;
  conflict_edges: MigrationConflictEdge[];
  contract: "migration_series_tree.v1";
}
```

Enum rule from principles §Derived State: every documented severity value
is listed as a union member; there is no `string` fallback. If the backend
adds a new severity, the switch in §5 fails at compile time — that is the
point.

### 3.2 Store call sites

`src/lib/stores/migrations/series-state.svelte.ts`:

- `loadTree` passes `{ limit: 500 }` (or a named `CANVAS_TREE_LIMIT`
  constant colocated in the store). Do not send `limit=500` from
  `loadList` — the compare-target dropdown does not need every branch.
- `replaceSeries` / `removeSeries` preserve `conflict_edges` on the
  tree snapshot when splicing a row (they touch `items` only today; keep
  that behavior, add a comment noting why edges do not need re-derivation
  from a single row swap).

### 3.3 Transport stays thin

Per principles §Transport Layer, `MigrationsClient.getSeriesTree` stays a
raw HTTP call. Do not push `limit=500` into the transport; the store owns
that policy.

### 3.4 Backfill contract tests

`scripts/test-migrations-get-series-tree-contract.mjs` — add assertions
for the new fields at the same level of rigor as the existing ones:
`conflict_edges` is an array, each entry has the five fields with the
documented types, `merged_into_series_id` and `merged_into_migration_id`
are string-or-null on every item.

---

## 4. Phase 3 — domain layer: the tree view model

This is where principles §View Models and §Derived State earn their keep.
The canvas component never touches raw `MigrationSeriesResponse` or
`MigrationConflictEdge` records; it consumes a **derived view model**.

### 4.1 New module

`src/lib/domain/migrations/series-tree-view-model.ts` (new; not under
`stores/` because it is pure).

```ts
export function toSeriesTreeViewModel(
  tree: MigrationSeriesTreeResponse
): SeriesTreeViewModel;

export interface SeriesTreeViewModel {
  lanes: readonly SeriesLaneViewModel[];   // one per series
  chainEdges: readonly ChainEdge[];        // migration → its parent
  forkEdges: readonly ForkEdge[];          // series-to-series fork
  mergeArcs: readonly MergeArc[];          // series-to-series merge
  conflictEdges: readonly ConflictEdge[];  // undirected, unordered-deduped
  legendedSeverities: ReadonlySet<MigrationConflictEdgeSeverity>;
  activeSeriesId: string | null;
  // Structured, code+label blockers per principles §Capability Blockers.
  // e.g. { code: "orphan_base_migration", label: "Fork point missing",
  //        message: "series X points at migration Y not in this response" }
  anomalies: readonly TreeAnomaly[];
}
```

Every field is derived deterministically from the response. No async, no
DOM, no Svelte runes — pure `.ts` so it is testable in isolation.

### 4.2 What the view model resolves that the raw response leaves ambiguous

- Chain edges. For every migration `m` in `series.migrations` with
  `m.parent_id != null`, emit `{ from: m.parent_id, to: m.id, laneId: series.id }`.
- Fork edges. For every series `s` with `s.base_migration_id != null`,
  emit `{ fromMigrationId: s.base_migration_id, toSeriesId: s.id,
  toMigrationId: (s.tail_migration ?? s.migrations[0])?.id ?? null }`.
- Merge arcs. For every series `s` with `status === "merged"` and
  `merged_into_series_id != null`, emit `{ fromSeriesId: s.id,
  fromMigrationId: s.head_migration?.id ?? null, toSeriesId:
  s.merged_into_series_id, toMigrationId: s.merged_into_migration_id }`.
  A null `toMigrationId` is a legacy merge (doc allows it) and is drawn to
  the target lane's head; log the anomaly but do not fail.
- Conflict edges. Pass through `tree.conflict_edges` untouched except for
  clipping to migrations present in the response (record the drop as a
  `TreeAnomaly { code: "conflict_edge_references_unknown_migration" }`).
- Anomalies. A fork whose `base_migration_id` is not in any lane in the
  response becomes `TreeAnomaly { code: "orphan_base_migration",
  label: "Fork point missing", message: … }`. This is the today-bug turned
  into first-class data — the UI can render it in the tree health chip
  (§5.5) instead of silently drawing an external-base stub.

Naming per principles §Naming: `toSeriesTreeViewModel`, `deriveForkEdges`,
`hasLegacyMergeArc` (all `toX` / `deriveX` / `hasX` shapes).

### 4.3 Tests colocated at
`src/lib/domain/migrations/series-tree-view-model.test.ts`. Fixtures cover
each edge class in isolation plus the four failure modes (orphan base,
legacy merge without target migration, conflict edge references unknown
migration, cycle in base_migration_id chain).

---

## 5. Phase 4 — canvas: what changes and what stays

Keep: pan/zoom/fit-to-view, filters, hover popover, orientation cycling,
help overlay, sessionStorage persistence. Every one of those already
lives in `series-tree-canvas-state.svelte.ts` and has tests; do not
regress them.

Replace: the paint layer and its layout.

### 5.1 New layout module

`src/lib/components/migrations/series-tree/lane-layout.ts` (new).

Signature:

```ts
export function layoutSeriesTreeLanes(
  vm: SeriesTreeViewModel,
  options?: LaneLayoutOptions
): PositionedSeriesTree;
```

Algorithm (deterministic; a stable sort is part of the contract):

1. Order lanes topologically: root series (no `base_migration_id`) first,
   then descendants by base link, ties broken by `name.localeCompare`.
2. Assign each lane a fixed cross-axis position; nodes along the lane
   sit at (`migration.order_index`, `laneIndex`) in canonical
   coordinates. Orientation transform stays a pure post-step, exactly as
   `layout.ts` does today.
3. Fork edges route as an orthogonal elbow from the fork migration on
   the parent lane out to the child lane's first migration.
4. Merge arcs route as a distinct curve (not orthogonal) so the shape
   reads different from a fork at a glance.
5. Conflict edges get their own render pass with severity-weighted
   stroke, per guide §6.2.

O(n log n) at n ≤ 500 migrations × ~20 series is fine; do not memoize
across responses (principles §Golden Rule: workflow state explicit — the
view model's identity is the memo key, no hidden singleton like today's
`memoItems`).

### 5.2 Component split

`src/lib/components/migrations/series-tree/`:

- `SeriesTreeCanvas.svelte` — orchestrator (viewport transform, pointer
  handling, popover snippet). No layout math here.
- `SeriesLane.svelte` — one lane's spine + chain edges.
- `MigrationNode.svelte` — one migration node. Status styling per
  guide §6.2 last paragraph (applied solid, pending outlined, failed red,
  skipped strikethrough, superseded muted).
- `ForkEdge.svelte`, `MergeArc.svelte`, `ConflictEdge.svelte` — the four
  edge classes as distinct components, each responsible only for its own
  visual language.
- `SeriesTreeLegend.svelte` — extended to cover the four edge classes and
  the severity scale.
- `SeriesTreeAnomalyBanner.svelte` — renders `vm.anomalies` (see §5.5).

The existing `SeriesEdge.svelte` becomes `ForkEdge.svelte` (rename in
place; the existing component is fork-shaped anyway).

### 5.3 Node styling table

Bind to `execution_status` directly, not to a derived boolean, per guide
§2 ("execution_status is the single source of truth"). Exhaustive
`switch` per principles §Derived State — no `default: null`, the fallback
is a typed `TreeAnomaly` and a visibly muted node so we can see when the
backend adds a status the frontend has not learned.

| execution_status | Node stroke | Fill | Extra |
| --- | --- | --- | --- |
| pending | dashed | surface | conflict badge if `has_conflict` |
| applied | solid | surface-strong | check glyph |
| failed | solid, error color | error-tinted | error glyph, tooltip = row's `error` |
| skipped | solid, muted | surface, muted | strikethrough on label |
| superseded | solid, muted | surface, muted | dashed lineage edge to `superseded_by_migration_id` |

Lane color = `is_active_series ? accent : muted`. Archived / merged lanes
render at 0.6 opacity.

### 5.4 Selection is still routed through `seriesState.selectSeries`

Do not add a second source of truth. Migration-node clicks emit
`onSelectMigration(migrationId)` upward; the page decides whether to
navigate to the timeline (`?migration=<id>`) or open a migration
inspector aside. Series-lane header clicks continue calling
`seriesState.selectSeries(id)` so the compare panel, ?series= deep link,
and detail load path all keep working unchanged.

### 5.5 Tree health chip (structured anomalies)

Instead of silently rendering external-base stubs, show a single chip in
the toolbar when `vm.anomalies.length > 0`:

```
⚠ 2 tree issues
```

Click opens a small panel that lists each anomaly by its structured
`{ code, label, message }` — principles §Capability Blockers: a
`string[]` will not do. Anomalies are recoverable state, not exceptions;
the canvas still renders whatever it can.

---

## 6. Phase 5 — page glue (the smallest possible diff to
`series/+page.svelte`)

`src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/series/+page.svelte`
already loads the data. What changes:

### 6.1 Derive the view model once, at the page

```ts
const treeVm = $derived(
  seriesState.snapshot.tree.status === "loaded"
    ? toSeriesTreeViewModel(seriesState.snapshot.tree.data)
    : null
);
```

Pass `treeVm` to `<SeriesTreeCanvas>`. Do not pass raw `items` any more.
The list-only fallback (`canvasItems = treeData?.items ?? listData`) goes
away — the guide's canvas requires the tree endpoint's derived data, and
a stale list is not a substitute. If the tree is loading, show the
existing skeleton; if it errored with nothing to draw, show the existing
error overlay. Both paths already exist.

### 6.2 Deep-link stays

`?series=<id>` still selects a lane; add `?migration=<id>` support so a
node link from the timeline (`open_timeline` and its inverse) round-trips.

### 6.3 Real-time integration per guide §10

The store already subscribes to `series`, `series_active_filter`, and
`timeline` events via the dispatcher. Verify the WebSocket kinds named
in the guide (`migration_applied`, `migration_failed`,
`migration_rolled_back`) also invalidate the tree so the migration nodes
update in place. If the dispatcher's `timeline` fall-through does not
already carry these, extend it — but as a **separate PR** ahead of the
canvas one, with its own test, so this redesign doesn't grow.

### 6.4 What the page must never do (principles §Coupling)

- Never derive `execution_status` from other fields. Read from the row.
- Never sort or reorder migrations. `order_index` is already correct.
- Never derive `active_series_id` from a scan when `tree.active_series_id`
  is present. The current fallback at `+page.svelte:124-126` is fine only
  during initial load; keep it exactly there and nowhere else.

### 6.5 Legacy deletion (per skill §Phase 6)

Delete, do not comment out:

- `src/lib/components/migrations/series-tree/layout.ts` (series-only tidy
  tree — superseded).
- `src/lib/components/migrations/series-tree/layout.test.ts` and
  `layout.snapshot.test.ts` and `layout.snapshot.test.ts.snap`.
- `EXTERNAL_BASE_PREFIX` and every reference to `isExternalBase` (the
  new `TreeAnomaly.code: "orphan_base_migration"` replaces it).
- `series-tree-canvas-state.svelte.ts` `focusSubtreeId` may stay; if the
  new layout does not use it, delete it — no dead state.

TypeScript compilation surfaces every remaining reference. Do not stop
until `tsc` is clean.

---

## 7. Phase 6 — solution-archive entries

Two entries under `.agents/resources/solution/` before this work merges,
per repo AGENTS.md "Known Problem/Solution Patterns":

1. `series-tree-fork-silently-orphans-on-missing-migration-index.md`
   - Symptom: canvas shows a `[external base] → series` stub instead of
     the real parent, but the parent series exists in the same response.
   - Root cause: parent resolution via a `migration_id → series_id`
     index built from `head_migration.id`, `tail_migration.id`, and
     inline `migrations[]`. When the specific migration the child's
     `base_migration_id` points at is not in any of those three fields,
     the lookup misses and the child is reattached to a synthetic root.
   - Fix: derive parent series from the child's own `base_migration_id`
     against a `migration_id → series_id` index built from **every**
     `migrations[]` entry on every series (backend now guarantees the
     inline `migrations` array covers the series' full body), and surface
     the miss as a structured `TreeAnomaly` instead of a silent stub.
   - Where it recurs: any two-hop graph reconstruction where a lookup
     miss is quietly reattached to a fresh root.

2. `series-canvas-renders-under-scoped-graph.md`
   - Symptom: the canvas shows only fork edges. Chain, merge, and
     conflict edges are absent even though the response carries them.
   - Root cause: canvas modeled at series-per-node granularity; guide
     §6.2 requires migration-per-node with four edge classes.
   - Fix: derived `SeriesTreeViewModel` with the four edge classes as
     first-class arrays; components paint one class each.
   - Where it recurs: any renderer where the wire shape is richer than
     the model the paint layer keeps.

---

## 8. UI/UX brief (frontend-design guide)

Purpose: the canvas is a debugging surface for engineers. They stare at
it when something looks wrong across branches; they act on it to compare,
rebase, or activate. So it is not a poster. It is a **diagram**. Read
speed dominates delight.

**Aesthetic direction**: refined-minimal / editorial. Not brutalist, not
maximalist. The four edge classes carry all the semantic weight — the
chrome must not compete.

**Typography**: display font for the header and series names — pick one
distinctive but legible at small sizes (e.g. Fraunces for the header,
JetBrains Mono for migration versions and IDs). Body stays the app's
current stack. Migration version numbers are monospaced so the eye can
scan a column of them.

**Color & theme**: dominant surface tone from the app palette; two
sharp accents — one for the active series lane, one for hard-block
conflict edges. Every other class earns a distinct hue only if it is
carrying semantic information (severity scale for conflicts,
status-tinted node fills). Verify contrast in both light and dark
themes; the canvas is used at 3am when a deploy is broken.

**Motion**: layout is deterministic and static once drawn. The one moment
that earns animation is the auto-fit on tree load — a 250 ms ease that
tells the viewer "we just laid out N series". No hover shimmer, no
constant pulse on the active lane; a single dashed marching-ant border
on the currently-selected node is enough.

**Spatial composition**: swim-lanes with generous gutters (48 px at
default zoom); orthogonal chain and fork edges; merge arcs as a soft
Bezier so they read distinct from forks; conflict edges as short red
segments between the two nodes with a small severity glyph at the
midpoint.

**Empty state**: not a spinner in disguise. A single series with one
baseline migration is a valid tree; render it centered with a "this
connection has one series" hint below.

**Accessibility**: every node has an aria-label ("migration
{version} · {label} · {status} · in series {name}"). Keyboard nav
(arrows to walk chain, `[` / `]` to walk lanes) is required for a
migration-per-node model; today's series-per-node nav is not enough. The
existing `navigation.ts` module needs a full rewrite alongside the paint
layer.

**Never**: purple gradients, generic dashboard cards, Inter or Roboto,
"AI-glow" edges, an animated skeleton dot grid (the existing one is
fine, keep it).

---

## 9. Sequencing (PRs, in order)

Each PR is independently reviewable, ships on its own, and passes CI
green.

1. **Types + store limit + contract tests.** §3.1 – §3.4. No user-visible
   change; unlocks everything below.
2. **Dispatcher covers the three migration WebSocket kinds** so the tree
   updates in place. §6.3. No user-visible change if the events already
   route through `timeline`; test-only otherwise.
3. **View model.** §4. Pure module + tests. Not wired into the page yet.
4. **Canvas rewrite behind a `?canvas=v2` query flag.** §5, §6. Both
   canvases coexist for one PR so the diff is bounded; delete the flag
   AND the old layout in the same PR that flips the default.
5. **Delete v1.** §6.5. Legacy removed; contract test suite guards the
   new shape.
6. **Solution-archive entries.** §7. May land alongside PR 1 or PR 4 —
   it is documentation, not code.

Estimated diff size: PR 1 ~150 lines; PR 3 ~400 lines; PR 4 ~1500 lines
(the bulk); PR 5 ~-600 lines (net delete).

---

## 10. Acceptance checklist (Completion Contract per AGENTS.md)

Copy this into each PR description and check it off honestly.

```
Types
[ ] MigrationSeriesResponse.merged_into_series_id / _migration_id present, string | null
[ ] MigrationConflictEdge exhaustive enum, no string fallback
[ ] MigrationSeriesTreeResponse.conflict_edges typed

Store
[ ] loadTree passes limit=500 (or named constant); loadList does not
[ ] replaceSeries / removeSeries preserve conflict_edges

Domain
[ ] toSeriesTreeViewModel is pure, no runes, no DOM
[ ] Every edge class emitted deterministically
[ ] TreeAnomaly carries code + label + message
[ ] Tests cover: orphan base, legacy merge, unknown-migration conflict edge, cycle

Canvas
[ ] Migration-per-node lanes render for baseline + N branches connected
[ ] Fork, merge, chain, and conflict edges each visually distinct
[ ] Active lane, archived / merged lanes styled per §5.3
[ ] Empty / loading / error states each render (no half-implementation)
[ ] Keyboard nav walks chain and lanes; every node has aria-label
[ ] Tree health chip surfaces every anomaly with its structured message

Page
[ ] treeVm is the single source of truth for the canvas
[ ] ?series= and ?migration= deep-link round-trip
[ ] active_series_id derived from tree first, list fallback only during load
[ ] Dispatcher registers migration_applied / _failed / _rolled_back

Legacy
[ ] layout.ts + its tests + snapshot deleted
[ ] EXTERNAL_BASE_PREFIX and isExternalBase gone from the codebase
[ ] tsc clean, no dangling imports

Solution archive
[ ] Two entries added; grep for "orphan_base_migration" and "under-scoped-graph" hits them
```

---

## 11. Known unknowns to resolve before PR 3

- Does the backend guarantee that every `migrations[]` returned in the
  `series/tree` response covers the full series body, or only a window?
  The guide §6.2 assumes full coverage ("For each migration in a series'
  `migrations[]`"). If a series can be trimmed, the view model must
  detect it (via `total_count` vs `migrations.length`) and emit an
  anomaly rather than silently dropping chain edges. Confirm with the
  backend team; do not guess.
- Are conflict edges bounded to migrations in the same connection (as
  the doc line at `migrations.md:4301` implies by "cross-connection,
  unordered-pair de-duplicated")? If cross-connection edges appear, the
  UI has nowhere to draw them — clip them to same-connection in the view
  model and emit an anomaly.
- Whether `focusSubtreeId` from the current canvas state survives the
  redesign. Decide in PR 4; it is either kept and reworked for the
  migration-per-node model, or deleted.

Answer each before writing PR 3.
