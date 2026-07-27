# Information Architecture — /migrations restructure

The capability audit judged *methods*. This judges *placement* — where each feature lives, what surface
it uses (route / slide-in panel / modal / inline), and how the migration story is visualized. The current
structure is **not** flawless; the flaws are placement flaws, not missing power.

> **Paths.** All routes live in the existing tree `src/routes/(app)/w/[workspaceSlug]/…`. Below,
> `/w/[ws]/…` abbreviates `(app)/w/[workspaceSlug]/…` and `[connId]` abbreviates
> `connections/[connectionId]`. This plan relocates migration pages **within** that tree.

---

## 1. Current structure (as built)

```
/w/[ws]/connections/[connId]                       ← Overview (connection root)
        ├── queries
        ├── tables
        ├── migrations            [writeOnly, baselineGated]
        │     ├── (Timeline)      +page
        │     ├── series          ← flat list, not a tree
        │     ├── approvals
        │     ├── governance      ← policy · apply-windows · force-audits · baseline (?tab=)
        │     ├── promotion       ← environments live INSIDE here
        │     └── [migrationId]   ← full-page detail drill-down
        ├── backups
        ├── extensions
        └── monitoring

/w/[ws]/settings                                    ← workspace-scoped
        ├── general · team · share-links
        └── billing/{ai-credits,limits,profile}
        (no governance, no environments)
```

Scope facts that constrain any move:
- **Governance is connection-scoped** (policy/windows/audits/events all take `{connectionId}`). See [[governance-is-connection-scoped]].
- **Environments are workspace-scoped** (`GET /environments` has no connection path param) but **each environment is bound to one connection** (`connection_id` on the row).
- **Migrations tab is `baselineGated` + `writeOnly`** — hidden/blocked until baseline introspection completes; baseline is currently managed at `migrations/governance?tab=baseline`.

---

## 2. Critique — why the current IA is flawed

| # | Flaw | Why it's wrong |
| --- | --- | --- |
| F1 | **Governance is a migrations sub-tab** | Policy, apply-windows, force-audits, event log, baseline are **configuration & compliance**, not day-to-day migration work. They're set rarely, read by admins/owners, and gate *everything*. Burying them one level deep inside an operational timeline mixes "do work" with "set the rules." Owner-only policy sits beside editor-level timeline. |
| F2 | **Environments are trapped inside Promotion** | Environments are a **workspace pipeline definition** (dev→staging→prod), reused across connections and promotion runs. Hiding them inside one connection's promotion page makes the pipeline invisible from the connection you're looking at, and un-discoverable until you start a promotion. |
| F3 | **Series is a flat list** | The migration story is a **DAG** — `parent_id` lineage, branches, baseline root, merges/squashes, divergent heads. A list cannot show lineage, divergence, or where the active head is. This is the single biggest representational miss. |
| F4 | **Baseline hidden behind `governance?tab=baseline`** | Baseline is the **zero-point of the entire story** and a hard gate (the whole tab is `baselineGated`). It deserves to be the root of the visual story, not a query-param tab inside a settings-ish page. |
| F5 | **Everything is a full-page route** | Timeline, series, approvals, governance, promotion are all top-level routes. Many are *contextual* to a migration or a node (detail, conflict workbench, approval, simulate) and should be **panels/modals over context**, not page navigations that lose your place. |
| F6 | **Detail is a full-page drill-down** | `[migrationId]` as a route means selecting a node = leaving the story. For a canvas/timeline, node inspection should be a **slide-in panel** that keeps the graph in view. |

---

## 3. Proposed structure

```
CONNECTION SCOPE — operational (do the work)
/w/[ws]/connections/[connId]
        └── migrations            [baselineGated]
              ├── (Story)         ← THE CANVAS tree view (default)  §5
              ├── approvals       ← review queue (editor/admin daily work)
              └── promotion       ← run wizard (env selection reads from settings)
                   detail/conflict/simulate/approval = PANELS over the canvas, not routes  §4

CONNECTION OVERVIEW  /w/[ws]/connections/[connId]  (root)
        └── "Promotion environments" card  ← shows envs BOUND to this connection,
             read-only summary + "Manage in settings →"                         (F2 fix)

WORKSPACE SCOPE — configuration & compliance (set the rules)
/w/[ws]/settings
        ├── migrations/governance        ← policy · apply-windows · baseline   (F1 fix)
        │     (connection-scoped → needs a CONNECTION PICKER at top)
        ├── migrations/environments       ← the promotion pipeline (workspace)  (F2 fix)
        └── migrations/audit              ← force-audits + governance event log · retention
              (connection-scoped → connection picker; the compliance surface)
```

### 3.1 Governance → Settings (F1)
Move `migrations/governance` out of the operational nav into
`(app)/w/[workspaceSlug]/settings/migrations/governance` (a page in the **existing settings tree**).
Settings is **workspace-owned**, but governance is **connection-scoped**, so — per the confirmed
mechanic — the migrations-settings page **makes you choose the connection to work on**: it loads the
current/effective settings, then the connection you pick is the one you edit (policy / apply-windows /
baseline). This is the [[governance-is-connection-scoped]] pattern. Split the compliance half
(force-audits + event log + retention) into a sibling `settings/migrations/audit` so "set the rules"
and "read the trail" aren't the same screen.

The connection-overview card and the migrations area both **deep-link into
`(app)/w/[workspaceSlug]/settings/…`** with the current connection pre-selected in the picker — so the
operator lands on the rules for the connection they were already on. (No new route root; it's the
settings folder that already exists.)

### 3.2 Environments → Connection overview + Settings (F2)
Two surfaces, one source:
- **Connection overview** (`connections/[connId]` root) gets a **"Promotion environments" card** — the
  environments whose `connection_id` is this connection, shown read-only (name, kind, promotion_order,
  requires_approval/backup), with **"Manage in settings →"**.
- **`settings/migrations/environments`** is the workspace-level manager (create/edit/reorder the whole
  dev→staging→prod pipeline across connections) — this is where `createEnvironment`/`updateEnvironment` live.
- The **Promotion wizard** stops owning environment CRUD; it only *reads* the pipeline to pick source/target.

### 3.3 Baseline → root of the Story (F4)
Baseline stops being `governance?tab=baseline`. Its **management** (introspect/re-introspect, operator
recovery) lives in `settings/migrations/governance` (config), but its **representation** is the **root
node of the canvas** (§5) — the visible zero-point every branch descends from.

### 3.4 What stays connection-operational
Timeline→**Story canvas** (default), **Approvals** (daily review), **Promotion** (run wizard). These are
the only three things an editor/admin does *repeatedly*; they stay one click from the connection.

---

## 4. Surface treatment — route vs panel vs modal vs inline

Placement is not just routes. The rule:

- **Route** = a distinct place you navigate to and can deep-link/refresh into. Few of these.
- **Slide-in panel (Drawer/RowDrawer)** = inspect/act on a node *without leaving context*. The workhorse.
- **Modal (Dialog/Modal)** = a focused, blocking decision or a governance handshake. Interrupts on purpose.
- **Inline** = ambient state that belongs in the page flow (validation, banners, badges).

| Feature | Surface | Why |
| --- | --- | --- |
| Story canvas | **Route** (`migrations`) | The home base; deep-linkable. |
| Approvals queue | **Route** (`migrations/approvals`) | A list you visit; deep-linkable. |
| Promotion wizard | **Route** (`migrations/promotion`) | Multi-step, resumable, deep-linkable. |
| Governance / environments / audit | **Route** (under `settings`) | Config; rarely visited; deep-linkable. |
| **Migration detail** (was `[migrationId]` page) | **Slide-in panel** | Inspect a node while the canvas stays visible. Keeps the story in view (F6). |
| **Conflict workbench** (diff · explain · rename · resolve) | **Slide-in panel** (wide) | Contextual to the selected node; before/after diff needs room but not a page swap. |
| **Series simulate** (projected schema) | **Slide-in panel** | Preview beside the branch you're simulating. |
| **Approval request / status** | **Slide-in panel** | Opens from a node; reviewer list + progress; returns you to the story. |
| **Apply handshake** (confirm token / backup picker / force-reason) | **Modal** | Blocking governance decision — the existing `classifyApplyFailure` flow. |
| **Rollback confirm**, **delete confirm**, **archive/merge confirm** | **Modal** | Destructive, needs explicit yes. |
| **Baseline operator-recovery** (`BASELINE_ROLLBACK_FORBIDDEN`) | **Modal** | Terminal, needs explanation. |
| **AI quota exceeded** (explain 429) | **Modal** (`AiQuotaModal`) | Cross-domain, its own UX. |
| **Create migration**, **create series** | **Modal** or panel | Short form → Modal; if it grows (copy-pending, base pick) → panel. |
| **SQL validation result** | **Inline** (under `SqlEditor`) | Ambient, non-blocking. |
| **Baseline-required / read-only / drift banners** | **Inline** (page-top strip) | Ambient status. |
| **Node state, provenance, risk** | **Inline** (badges on nodes) | Ambient. |

Net: **3–4 operational routes + settings routes**, and *everything contextual is a panel*, *every blocking
decision is a modal*, *every ambient status is inline*. The current "everything is a route" collapses into this.

---

## 5. The Story canvas — real tree view spec

Replaces the flat `series` list. This is the migration **story**: a pannable, zoomable DAG on a canvas.

### 5.1 Data → graph
- **Nodes** = migrations. Source: `getSeriesTree` (gives `active_series_id`, per-series `head/tail_migration`,
  child `migrations[]` with governance enrichment) + `list` for full node facets.
- **Edges** = lineage: `parent_id → id` (the linked list within a series) + branch points where a series'
  `base_migration_id` attaches to another series' node.
- **Root** = the **baseline** node (zero-point). Everything descends from it.
- **Lanes** = one horizontal swimlane per **series/branch**; the **active series** lane is emphasized.
- **Fork points** = a series' `base_migration_id` marks where it branched; `compareSeries.common_ancestor`
  gives the fork point of two branches, **computed server-side** — don't recompute lineage on the client.

> **Never paginate the graph.** `getSeriesTree` returns `{items, total, limit, offset}` — a *flat
> paginated list despite the name*. Page 2 can hold a node whose parent is on page 1 → orphan edges or
> silently dropped nodes. **Fetch the whole set** (`limit` ≥ the series count) *before* layout; the
> `MAX_SERIES_PER_CONNECTION = 200` cap is what makes "fetch it all" safe. Streaming doesn't help — a DAG
> can't be laid out until every edge has landed. *(Corroborated by the 2026-07-17 changelog, which raised
> the `series/tree` limit to the cap.)*

### 5.2 Canvas interactions (the explicit asks)
- **Zoom** (wheel + `+/−` controls + "fit to screen"); **pan** (drag); **minimap/"matrix"** overview in a
  corner for large graphs; **keyboard** pan/zoom for a11y.
- **Clickable nodes** → open the **detail slide-in panel** (§4); the canvas stays put (F6).
- **Filterable nodes** → a filter bar (reusing the timeline facets): by series (active/archived), state,
  risk, provenance, `is_external_capture`, `has_conflict`. Filtering **dims** non-matching nodes rather
  than removing them, so lineage stays intact. **Filtering must never *move* a node** — dim / recolor /
  fade only. A node that jumps when you toggle a filter destroys the spatial memory the canvas exists to
  build. All facets are client-side (returned on each row); filtering is instant, no refetch, no relayout.
- **Hover** → tooltip with version, label, risk, predecessor count.
- **Selection + multi-select** for batch actions (e.g. apply-all on a lane).

### 5.3 Colored differentiators (the migration story's cases)
Every case in the story gets a distinct visual token (color + icon + shape), driven by
`shared.ts:displayState()` plus provenance/series facets:

| Case | Signal | Token |
| --- | --- | --- |
| **Baseline** | baseline record (no `affected_objects`) | Root node, distinct shape (anchor/▼), neutral/slate |
| **Applied** | `applied` / `execution_status:applied` | Solid, green |
| **Pending (actionable)** | `pending` on active series | Outlined, brand |
| **Failed** | `execution_status:failed` | Solid, red, error icon |
| **Conflicted** | `has_conflict` | Amber ring + conflict glyph |
| **Invalid SQL** | `syntax_valid:false` | Dashed red outline |
| **Skipped** | `execution_status:skipped` | Muted, dashed |
| **Superseded** (split/squash) | `superseded` | Faded, strike token, link to successor |
| **Archived series** | `is_archived_series` / `series_status:archived` | Desaturated lane |
| **Drift capture** | `is_external_capture:true` | Distinct **"captured"** halo (amber-violet), separate from normal provenance |
| **Active-series head** | `active_series_id` + `head_migration` | Ring/badge marking the working head |
| **Provenance origin** | `generated_by` diff/ai/restore/manual/auto | Small corner icon per origin, back-linkable |
| **Divergent heads** | `has_divergent_heads` (conflicts response) | Warning marker at the fork |

Edges carry meaning too: solid = applied lineage, dashed = pending, and a distinct style for
**rebase/merge** re-parenting and **squash** collapse.

### 5.4 On-canvas affordances
- **Legend** (the color key above) — collapsible.
- **Node actions** from selection → panel/modal per §4 (apply, rollback, resolve, simulate, request-approval).
- **Lane header** per series → activate / archive / compare / merge (compare/merge open the merge-preview panel).
- **Baseline banner** and **read-only banner** remain inline strips above the canvas.
- **Live**: subscribe to the workspace WS bus so other actors' applies re-color nodes in real time
  (replaces polling; see cross-domain-map §pubsub).

### 5.5 Component reuse
`TreeView`/`TreeNode` is a starting point but a **true zoom/pan/minimap canvas** likely needs an SVG/canvas
layer beneath it (nodes as positioned cards, edges as paths). Reuse `badge`/`StatusBadge` for tokens,
`Drawer`/`RowDrawer` for the detail panel, `GaugeChart` for simulate confidence, `avatar-group` for
approval reviewers. Build the DAG layout (lane assignment + node positioning from `parent_id`) as the new
piece; everything rendered *inside* a node is existing.

---

## 6. Migration path (doc-only; no code here)

1. Move governance + audit + environments pages under `settings/migrations/*`; add connection pickers where connection-scoped. Leave deep links from the connection area.
2. Add the "Promotion environments" card to the connection overview.
3. Collapse `[migrationId]`, conflict workbench, simulate, approval into **panels** over the canvas; keep only Story/Approvals/Promotion as connection routes.
4. Replace `series` list with the **Story canvas** (§5); make it the migrations default; fold Timeline into it (list view = a filtered/flattened mode of the same data).
5. Re-home baseline as the canvas root; keep its management in `settings/migrations/governance`.

Sequencing note: step 5's canvas is the large build; steps 1–2 are pure relocation and unblock the IA
immediately. See [remediation-tasks.md](remediation-tasks.md) — these are IA tasks, orthogonal to the
capability fixes there (approval loop, cache invalidation) which apply regardless of where pages live.
