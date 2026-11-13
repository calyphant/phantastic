# Series Tree Canvas — Plan

Custom SVG-rendered, read-only, jsoncrack-style whiteboard of the migration
series tree for `/w/[workspaceSlug]/connections/[connectionId]/migrations/series`.
**Becomes the only view for the series page.** The existing `list` branch and
its `viewMode: "tree" | "list"` toggle are retired — the canvas covers every
job the list did (scanning, filtering, acting on a series) plus the topology
the list can never show.

Related:
- Surface map § 4.1.4 `Series page` — owns `getSeriesTree` + series modals.
- API doc `src/docs/api/migrations.md:3975` — `GET /series/tree` returns
  `MigrationSeriesTreeResponse { items, active_series_id, contract }`.
- Existing store `src/lib/stores/migrations/series-state.svelte.ts` — already
  loads list + tree, subscribes to `series` / `series_active_filter` /
  `timeline` events, holds `selectedSeriesId` and operation-lock state.
- Existing page `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/series/+page.svelte` — hosts the `tree | list` toggle and every
  series modal (create / edit / activate / archive / restore / rebase / merge)
  plus compare panel and simulation preview.

Backend cap: `MAX_SERIES_PER_CONNECTION = 200` (`migrations.md:5336`). This
plan targets that ceiling explicitly.

---

## 1. Decision: SVG, with a canvas escape hatch

**Chosen:** SVG rendered inside one `<g>` with a viewport `transform` matrix
for pan/zoom.

**Why (short version):**
- Node ceiling is ~200 series × a small number of SVG elements per node
  (rect / label / status glyph / counters / focus ring) plus one polyline
  edge per non-root series. Total ≈ 2–4k elements — comfortable SVG range,
  ~5× headroom before feeling it.
- Keyboard nav, hit-testing, focus rings, ARIA, CSS theming, orientation
  transform, and text-at-zoom are all free with SVG and are all code the
  user asked for. Canvas would rebuild every one of them.
- Long-form tradeoff table lives in this conversation; if the user dislikes
  the SVG version we swap the render layer without touching the store,
  layout, or interactions.

**Escape hatch:** if the tree ever pushes past ~5k elements, or the user
wants pixel-level effects, split rendering into (a) canvas for edges +
background, (b) HTML/SVG overlay for the ~50 nodes in the viewport with
virtualization. That is a v2 conversation; not day-one.

**Not up for debate:** no third-party graph library (svelte-flow / d3-graph
/ etc.). Hand-rolled, own every pixel.

---

## 2. What the tree actually is

`MigrationSeriesTreeResponse.items` is a flat array of `MigrationSeriesResponse`.
Each series carries:
- `id`, `name`, `description`, `status` (`active` | `archived` | `merged` |
  `abandoned`), `is_active`, `pending_count`, `applied_count`, `failed_count`,
  `last_activity_at`, `retention_hold`.
- `base_migration_id` — the migration on some **other** series this branch
  forked from. **This is the tree edge.** Null for root series.
- `migrations: []` — inline migration list per series (may be empty in the
  tree envelope; the timeline page owns the full per-series list).
- `head_migration`, `tail_migration`, `conflict_summary`, `approval_summary`.

Envelope also carries `active_series_id` for the "highlight the active
branch" concern (`migrations.md:4008`).

The tree is therefore a **series graph** where nodes are series and each
non-root edge points at a **migration** on another series (the fork point).
For v1 we treat every edge as "series → parent-series" and hover-show the
fork-point migration; drawing individual migration nodes on the canvas is
out of scope for v1 (see § 8).

**Parent resolution:** the API gives us `base_migration_id`, not
`parent_series_id`. Building parent edges requires either (a) an index of
`migration_id → series_id` from `series.migrations[]`, or (b) walking every
series's inline list. (a) is O(n) once; do that in the layout module.

**Orphan handling:** a `base_migration_id` whose owning series is not in
the returned items (paginated / archived out) is an orphan edge. Render as
a stub anchor labelled "external base" so the topology stays legible.

---

## 3. Files

```
src/lib/stores/migrations/
  series-tree-canvas-state.svelte.ts     # viewport / selection / filter / keyboard state
  series-tree-canvas-state.test.ts

src/lib/components/migrations/series-tree/
  SeriesTreeCanvas.svelte                # root SVG + viewport transform
  SeriesNode.svelte
  SeriesEdge.svelte
  SeriesNodePopover.svelte               # side-anchored, not overlay
  SeriesTreeToolbar.svelte               # orientation, zoom, fit, jump-to-active
  SeriesTreeFilters.svelte               # status chips, search, has-pending/failed
  SeriesTreeLegend.svelte
  SeriesTreeShortcutsHelp.svelte         # `?` overlay
  layout.ts                              # Reingold–Tilford + orientation transform
  layout.test.ts

src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/series/+page.svelte
  # rewritten: mount SeriesTreeCanvas as the sole content; delete
  # viewMode toggle, sortedForList(), and every list-mode branch
```

### Retirement checklist for the current list view

The `+page.svelte` file today contains a `type ViewMode = "tree" | "list"`
state and a large `sortedForList()` helper plus a list-mode `<table>` block.
As part of the rewrite:

- Delete `viewMode`, `sortedForList`, and every DOM branch guarded by
  `viewMode === "list"`.
- Delete list-only styles.
- Grep the repo for links that push `?view=list` (or similar) to the series
  page and clean them; there shouldn't be any but verify with
  `rg -n 'migrations/series' src/`.
- Keep the imports for every modal + compare panel + simulation panel —
  the canvas hosts them from a node's action menu.
- Do not extract `sortedForList` into a helper "for later" — the canvas
  orders by layout, not list rules; deleting it outright is correct.
```

Store lives *alongside* the existing `series-state.svelte.ts` — it does not
replace it. The canvas state reads the tree data from `seriesState.snapshot`
and owns only view concerns (pan/zoom/focus/filter/orientation). Selection
still flows through `seriesState.selectSeries()` so the compare panel and
the rest of the page stay in sync.

---

## 4. Rendering model

### 4.1 SVG structure

```
<svg viewBox="0 0 W H">
  <defs>...</defs>                  <!-- edge marker + glow filter -->
  <g class="viewport"
     transform="matrix(k 0 0 k tx ty)">   <!-- one matrix per frame -->
    <g class="edges">   ...polylines...   </g>
    <g class="nodes">   ...node groups... </g>
  </g>
  <g class="hud">                    <!-- outside viewport -->
    <SeriesTreeLegend />
    <SeriesTreeToolbar />
    <SeriesTreeMinimap  if overflow />
  </g>
</svg>
```

- **One transform per frame.** Pan/zoom updates the single matrix on
  `.viewport`. Individual nodes never re-layout on pan/zoom.
- Edges are orthogonal (elbow) polylines. Cleaner for hierarchies and
  cheaper than cubic bezier curves.
- HUD (`legend`, `toolbar`, `minimap`) sits outside the viewport so it
  ignores pan/zoom.

### 4.2 Node visual (base spec)

- Rounded rect, ~140 × 56.
- Row 1: name (truncated with `<title>` fallback), status pill.
- Row 2: `⏳ pending / ✓ applied / ✗ failed` counters.
- Ring glow when `id === active_series_id`.
- Focus ring on `:focus-visible` (keyboard nav).
- Dashed outline when `status === "abandoned"`.
- Faded opacity when filtered out (topology preserved — see § 6.1).

### 4.3 Palette (theme-aware via CSS vars)

Add to the app palette:
- `--series-active` — accent hue, fully saturated.
- `--series-archived` — muted gray.
- `--series-merged` — cool desaturated with a merge glyph on the edge.
- `--series-abandoned` — very low contrast, dashed.
- `--series-warning` — pulled from existing `--warning` for `retention_hold`.
- `--series-error` — pulled from `--error` for `failed_count > 0`.

Legend chips read the same vars, so a theme swap Just Works.

### 4.4 Edge rules

For each series `s` with `base_migration_id` = M:
- Find the series `s.parent` that owns migration M.
- Draw an elbow polyline from `s.parent`'s node (anchor: fork-point edge)
  to `s`'s node (anchor: entry edge, direction depends on orientation).
- Color inherits from `s`'s status.
- If `s.status === "merged"`: overlay a small merge glyph at the target
  end and dash the mid-segment.

Orphan case: no matching parent series → anchor to a small "external base"
stub node placed at the origin edge of the canvas.

---

## 5. Layout (`layout.ts`)

Pure function: `(items, active_series_id, orientation) → PositionedTree`.

- **Roots** = every series with `base_migration_id == null` OR whose parent
  series is not in `items` (orphans).
- **Children** = index `migration_id → series_id` from every series's
  `migrations[]`, then resolve each `base_migration_id` to its owning
  series. Any series pointing at a migration inside itself is a data
  anomaly — drop the edge with a `console.warn` and treat as root.
- **Algorithm:** Reingold–Tilford tidy tree (deterministic, single pass,
  no forces to settle). ~80 lines. Vitest suite covers: single node, deep
  chain, wide fan-out, orphan handling, cycle rejection, orientation swap.
- **Orientation:** the algorithm produces (x, y) in "tree coordinates"
  (parent above, children below). A cheap post-transform maps to the four
  orientations:
  - `TB` (top→bottom): identity
  - `BT` (bottom→top): flip y
  - `LR` (left→right): swap x/y
  - `RL` (right→left): swap x/y, flip x
  Node dimensions and edge anchor sides are chosen from orientation, so
  paint code stays orientation-agnostic.
- **Output:** `{ nodes: {id, x, y, w, h, parentId, isRoot}[], edges:
  {sourceId, targetId, points}[], bounds: {minX, minY, maxX, maxY} }`.
  Nothing in the output depends on filter state — filtering is a paint-time
  concern.

**Cost note:** layout runs on tree load and on orientation change; not on
pan/zoom, hover, filter, or selection. Memoize on
`(itemsSignature, orientation)`.

---

## 6. Interaction

### 6.1 Filtering (topology-preserving)

- Filter chips: `active`, `archived`, `merged`, `abandoned` — toggles.
- `has_pending` / `has_failed` toggles.
- Text search on `name` (debounced 120ms).
- Filter result **dims** matching-false nodes rather than hiding them. A
  hidden node mid-tree leaves dangling edges. Dimmed = opacity ~0.25,
  pointer-events off, `aria-hidden`.
- Optional "focus subtree" (right-click a node) — dims everything **not**
  in that node's ancestor+descendant closure.

### 6.2 Selection

- Hover → tooltip (name + counts + status).
- Click → selects the node (updates `seriesState.selectSeries(id)`) and
  opens the side-anchored `SeriesNodePopover`.
- Double-click OR `Enter` on selected → navigate to
  `/w/[slug]/connections/[connId]/migrations?series=<id>` (the timeline
  page already supports client-side series filter).
- URL sync: `?series=<id>` opens the canvas with that node selected and
  popover open.
- Popover shows: name, description, status, is_active marker, `pending /
  applied / failed` counts, `last_activity_at`, `retention_hold`, and up
  to 5 actions (§ 6.4).

### 6.3 Pan / zoom

- Drag on empty space → pan.
- Wheel → zoom, anchored on the cursor.
- Pinch → zoom.
- Bounds: zoom clamped to [0.25, 4]; pan clamped to keep at least 40 px
  of tree bounds inside the viewport.
- Persisted per connection in `sessionStorage` under
  `series-tree-view/<connectionId>`. Blown away on schema-epoch change.

### 6.4 Node actions (reuse existing modals)

Every mutation goes through a modal that already exists — the canvas
never mutates directly.

| Action | Component | Gate |
|---|---|---|
| Activate | `MigrationSeriesActivateModal` | admin+, disabled if `is_active` |
| Archive | `MigrationSeriesArchiveModal` | admin+, disabled if archived/merged/abandoned |
| Restore | `MigrationSeriesRestoreModal` | admin+, only from `archived` |
| Rebase | `MigrationSeriesRebaseModal` | admin+, disabled during operation lock |
| Merge | `MigrationSeriesMergeModal` | admin+, disabled during operation lock |
| Edit | `MigrationSeriesEditModal` | admin+ |
| Copy id | native clipboard | any |
| Open timeline | route change | any |

Reuse the `visible / disabled + reason` descriptor pattern from
`timeline-state.svelte.ts:566` (`actionsForRow`) so the two surfaces stay
consistent.

### 6.5 Keyboard shortcuts

Discoverable via `?` overlay (`SeriesTreeShortcutsHelp`).

- Arrows — walk the tree in the current orientation. In `TB`/`BT`:
  `↑/↓` = parent/child, `←/→` = sibling. In `LR`/`RL`: swapped.
- `Enter` — open popover, or click through if already open.
- `Esc` — close popover, then clear selection.
- `/` — focus search box.
- `f` — fit-to-view.
- `0` — reset zoom to 100%.
- `+` / `-` — zoom step.
- `a` — jump to and focus the active series.
- `.` — open the actions menu for the selected node (GitHub-style).
- `o` — cycle orientation (`TB → LR → BT → RL → TB`).
- `?` — toggle shortcuts help.
- `[` / `]` — previous/next sibling.

Global (page-level) shortcuts registered while canvas is focused; scoped
to canvas so they don't collide with page nav.

### 6.6 Live refresh

Canvas state does **not** subscribe to the event dispatcher directly —
`seriesState` already does. Canvas is a pure projection of
`seriesState.snapshot.tree`. When a `series_*` event fires:
1. `seriesState` re-fetches tree → snapshot update → layout re-runs.
2. Selection preserved by id; if the selected series was removed, popover
   closes.
3. Pan/zoom preserved.
4. Filter state preserved.
5. If layout bounds changed by more than the viewport diagonal, animate a
   200 ms `viewport transform` reflow so the user sees the shift instead
   of nodes teleporting.

---

## 7. States

- **Loading:** skeleton rectangles at estimated positions; on hydrate,
  crossfade to real. Cheaper visually than a full spinner.
- **Empty (no series):** centered CTA "Create your first series" opening
  `MigrationSeriesCreateModal`.
- **Empty (all filtered out):** "No series match filters" with a "Clear
  filters" button. Distinct from the above.
- **Error:** matches the existing series page banner styles; retry
  button calls `seriesState.refresh()`.
- **Operation lock:** existing banner from series page stays; canvas
  disables Rebase/Merge on all node menus while `operationLock.locked`.

---

## 8. Explicit non-goals for v1

- Drawing individual migration nodes on the canvas. `series.migrations[]`
  is surfaced in the popover as counts only; per-migration navigation
  goes through the timeline page.
- Collapsible subtrees. ≤200 nodes doesn't need it.
- Drag-to-reorder, drag-to-create-branch, multi-select. API doesn't
  support them; adding them means owning invariants the backend already
  owns.
- Undo/redo. Nothing is edited on the canvas itself.
- Minimap. Added later if trees grow past viewport routinely; not day one.
- Snap/align/grid tools. Layout is deterministic; users don't place
  nodes.
- Canvas fallback / hybrid renderer. Called out as an escape hatch (§ 1);
  build only if SVG proves inadequate.

---

## 9. Testing

- **Unit (Vitest):** `layout.test.ts` — every layout invariant listed in
  § 5. `series-tree-canvas-state.test.ts` — viewport clamping, filter
  reprojection, keyboard nav resolution, sessionStorage round-trip,
  orientation swap, orphan handling.
- **Integration:** the existing `test-migrations-surface-coverage.mjs`
  script must continue to pass. Extend it to assert the canvas surface
  exposes the same `visible/disabled + reason` action set the timeline
  row does for a given (row-status × role × gates) triple.
- **Visual smoke:** small fixtures — 1 node, deep chain of 20, wide
  fan-out of 40, orphan + external base, all four statuses — rendered
  under `pnpm test` via jsdom snapshots on the layout output (not on
  pixel SVG, which is flaky).
- **Manual acceptance:** run `pnpm dev`, open a connection with a real
  series tree, walk it with the keyboard, flip orientation, filter,
  select, action, click through.

---

## 10. Phased delivery

Land as small, reviewable PRs. Each phase ends with the canvas
still working end-to-end.

The list view is retired at the end of Phase 1 — the canvas is the only
view from that point on. This is deliberate: shipping both in parallel
splits attention and lets the list rot behind flags.

**Phase 1 — Skeleton renders + list retired**
- `layout.ts` + tests (all invariants).
- `SeriesTreeCanvas.svelte` rendering nodes + edges under a static
  viewport in TB orientation.
- Palette additions + legend.
- Rewrite the series `+page.svelte`: canvas becomes the only view;
  delete `viewMode`, `sortedForList`, list DOM/styles, and any
  list-only route params. Modals + compare/simulation panels stay,
  hosted from placeholder action buttons on the header for one
  release cycle until Phase 3's node-action menu lands.
- No pan/zoom, no popover, no keyboard yet — click a node still
  selects it via `seriesState.selectSeries` so the panels work.

**Phase 2 — Viewport + selection**
- `series-tree-canvas-state.svelte.ts` with pan/zoom, fit-to-view,
  sessionStorage.
- Hover tooltip.
- URL `?series=` deep link.
- Filter chips + search (dim-not-hide).

**Phase 3 — Actions + orientation + keyboard**
- Popover with the eight actions from § 6.4 (reusing existing modals);
  remove the temporary header action placeholders from Phase 1.
- Orientation toggle (`o`) + full keyboard nav.
- Shortcuts help overlay.

**Phase 4 — Polish**
- Live-refresh transition (200 ms reflow when bounds move).
- Empty / error / loading states aligned with the page.
- Reduced-motion respect.
- Minimap iff overflow (may defer to v2).

Total: ~4 PRs, each self-contained.

---

## 11. Fallback plan

If SVG proves inadequate in practice (perf regression, weird interaction
bugs at scale, user pushback on aesthetics that CSS can't reach):

- Keep the store, layout module, keyboard state, popover, filters,
  actions — none of that is renderer-specific.
- Swap `SeriesTreeCanvas.svelte`'s SVG body for a `<canvas>` painted from
  the same `PositionedTree` output. Add manual hit-testing keyed off
  `layout.nodes` bounding boxes. Add manual focus painting.
- Estimate: 2–3 days once the SVG version is in production, because
  everything above the paint layer already works.
