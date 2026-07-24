# Page & Surface Structure

Derived from `src/docs/api/` (the contract shelf) and `src/lib/api/`.
AI chat sessions, AI credit metering, and the series cap. Re-check this doc against the shelf when
that report is superseded.

This document decides **what is a page, what is a modal/panel, and what is a method on an
operation** — and where the workspace boundary sits.

---

## 1. The rules this structure obeys

These are not style preferences. Each one is forced by something the backend already does.

### Rule 1 — The URL mirrors the token scope

`auth.md:7` — *"Login and refresh without an explicit workspace return account-scoped tokens; the
frontend must choose a workspace intentionally."*

`teams.md:46-48` — account routes **reject** workspace-scoped tokens. Workspace routes **reject**
account-scoped tokens. This is a hard 403, both directions.

So the route tree has exactly two authenticated roots, and they are not decorative:

| Root | Token | Holds |
| --- | --- | --- |
| `/account/*` | account-scoped (`workspace_id: null`) | who you are |
| `/w/[ws]/*` | workspace-scoped | everything you do |
| `/admin/*` | account-scoped + platform role | staff only |

A page is in the wrong root **iff** its calls 403. That is the test — not taste.

### Rule 2 — A thing is a page only if it is a destination

A **page** is something you navigate to, deep-link, and come back to.
A **surface** (modal / panel / sheet) is something that happens *to* a page.
A **method** is an option on an operation — it never gets its own anything.

### Rule 3 — Cross-domain surfaces are owned by no page

If a surface can be raised from more than one domain, it lives in `lib/surfaces/`, not under any
route. The schema-mutation envelope is the proof (see §5).

### Rule 4 — Reserved words win over database slugs

`/w/[ws]/[connSlug]` is the chosen shape. SvelteKit matches static segments before `[param]`, so
the reserved list below is enforced by the router itself. It is **frozen** — adding a word later
shadows an existing database.

```text
RESERVED: settings  members  billing  environments  databases
          notifications  new
```

On DB create, if the derived slug is reserved, suffix it (`settings` → `settings-db`) before
POST. The backend does not know this list; the frontend owns it.

### Rule 5 — Slugs resolve, they never identify

`connections.md:476` — *"Recomputes `slug` when `name` changes."*

A rename silently changes the URL. So: **slug → id resolution happens once in the layout load**,
and every child uses the id. On a resolve miss, re-resolve by id from the connection list and
`redirect(301, currentSlug)`. Bookmarks self-heal.

Same for workspace: `subdomain` is `null` on the explorer tier (`teams.md:179`), so
`[ws]` accepts **subdomain or UUID** and resolves both.

---

## 2. Route tree

**Everything under the two identity roots (`(marketing)`, `(auth)`, `account/*`, and the
`w/[ws]` shell + settings) is built and verified against the doc. Stripped from this tree so we
can focus on what's left.** One structural note: workspace "general" settings (name, subdomain,
danger zone) lives at `w/[ws]/settings/+page.svelte` (the section index), not a `settings/general/`
subfolder — functionally complete, just flattened one level from what §2 originally sketched.

```text
src/routes/
│
├── (guest)/                           ── share-link guests ─────────────
│   └── s/[shareToken]/                teams.redeemShareLink -> guest session
│       └── ...                        Read-only. All mutations 403 by design.
│                                      Renders the SAME components as /w, in
│                                      readOnly mode. Not a fork of the UI.
│
├── w/[ws]/                            ══ WORKSPACE TOKEN ═══════════════
│   └── [connSlug]/                    ══ DATABASE (slug, resolved to id) ══
│       ├── +layout.server.ts          slug->id, or 301 to current slug
│       ├── +layout.svelte             db chrome + THE BLOCKER CONTEXT:
│       │                                connection health / ping
│       │                                schema epoch
│       │                                governance mode (migration required?)
│       │                                read-only / share-guest
│       │                              ^ every child reads this. Loaded ONCE.
│       │
│       ├── +page.svelte               db overview: health, size, activity
│       │
│       ├── schema/                    ── DATABASE-WIDE ONLY (see §4.1) ──
│       │   │                          Nothing here is scoped to one table.
│       │   ├── +page.svelte           ERD / visual map — schema.snapshot,
│       │   │                          schemas, projected, pendingChanges.
│       │   │                          Clicking a table -> tables/[s]/[t]
│       │   ├── enums/                 schema.enums — belong to no table
│       │   ├── sequences/             schema.sequences — belong to no table
│       │   ├── epochs/                schema.schemaEpochs — DB-wide history
│       │   └── diff/                  schema-intelligence (all in schema.ts):
│       │                              3 sources — diff (live/live),
│       │                              diffAgainstSql, diffAgainstCalyph;
│       │                              historyDiff; autoMigrate (snapshot
│       │                              -> migration); createDiffMigration.
│       │                              async: queueEditorDiff +
│       │                              editorDiffStatus poll. Output feeds
│       │                              the schema-mutation envelope (§5).
│       │
│       ├── tables/                    ── ONE TABLE = ONE PAGE ──
│       │   ├── +page.svelte           tables.listTables
│       │   └── [schemaName]/[table]/  the table. Resolved ONCE:
│       │       │                        pk, lock, sensitive cols, epoch
│       │       ├── +page.svelte       DATA (default view)
│       │       │                      queryRows, stream, insert, update,
│       │       │                      delete, bulk, undo, import, export
│       │       └── structure/         STRUCTURE (second view)
│       │                              columns, indexes, constraints,
│       │                              policies, grants, comments
│       │
│       ├── query/                     ── SQL ──
│       │   ├── +page.svelte           editor + results (stream, cancel)
│       │   ├── saved/                 query.saved, save, deleteSaved
│       │   └── history/               query.history, clearHistory
│       │
│       ├── migrations/                ── lifecycle (§4.2-4.5) ──
│       │   ├── +page.svelte           timeline: list + applyStatus.
│       │   │                          facets filtered IN MEMORY (§4.2).
│       │   │                          "Apply all pending" = applyAll,
│       │   │                            admin, one confirm (§6).
│       │   │                          events -> drawer (§4.5)
│       │   ├── [id]/                  detail: SQL, apply, rollback,
│       │   │                          export, split, conflictDiff.
│       │   │                          + APPROVAL PANEL (§4.3) — review
│       │   │                            while reading the SQL, not
│       │   │                            on another screen
│       │   ├── approvals/             the QUEUE (§4.3). The only approval
│       │   │                          page. Filters SERVER-side.
│       │   ├── series/                THE BOARD (§4.2). Graph, not list.
│       │   │                          Fetch whole set, never paginate.
│       │   │                          Node detail = panel ON the board.
│       │   │                          verbs: activate/archive/restore/
│       │   │                          compare/rebase/merge/simulate
│       │   └── conflicts/             conflicts, diff, explain, resolve,
│       │                              suggestRenameResolution
│       │
│       ├── monitoring/                ── read-mostly ops ──
│       │   ├── +page.svelte           overview
│       │   ├── performance/           queries, seq scans, cache, checkpoints
│       │   ├── storage/               tables, indexes, bloat, temp files
│       │   ├── activity/              connections, locks, transactions, xid
│       │   ├── replication/           replication, vacuum
│       │   └── recommendations/       create + apply
│       │
│       ├── backups/                   list, create, restore, diff, schedule
│       │
│       └── extensions/                catalogue, install, enable/disable
│
└── admin/                             ══ PLATFORM STAFF ════════════════
    ├── +layout.server.ts              require platform role. Hard gate.
    ├── +layout.svelte                 VISUALLY DISTINCT chrome.
    │                                  Impersonation banner lives here.
    ├── +page.svelte                   stats
    ├── users/[id]/                    ban, verify, delete, keys, impersonate
    ├── workspaces/[id]/               delete, transfer, credits, subscription
    ├── connections/[id]/              unlock, delete
    ├── migrations/[id]/               force-apply, rollback
    ├── billing/                       invoices, payments, refunds
    ├── audit/                         audit logs
    └── system/                        flags, settings, diagnostics,
                                       rate limits, bulk ops
```

---

## 3. Personal vs workspace — the hard line

*(This split is built and verified — `/account` and `/w/[ws]` both exist with the described
straddles: API keys in `/account/api-keys`, notifications feed shared via
`lib/surfaces/notifications/NotificationFeed.svelte` with the `workspaceId?` prop. Kept only as
context for §4 below, which covers the unbuilt `[connSlug]` engine.)*

---

## 4. Focus per workspace

The workspace layout is the **only** place these are loaded, and everything below reads them from
context:

```text
w/[ws]/+layout.server.ts
  └─ workspace identity, role, billing tier, member limits

w/[ws]/[connSlug]/+layout.server.ts
  └─ connection health · schema epoch · governance mode · read-only
```

This is why the database is a layout boundary and not a query param. Every engine page must
respect the *same* blockers — stale epoch, active lock, governance requiring migration,
share-guest read-only. Loading that once per database, not once per page, is what makes it
consistent instead of six near-copies that drift.

Switching workspace: **hard navigate**, never soft-swap. The token changes; every cached response
belongs to the old scope. Same for switching database — the epoch changes.

### 4.1 One table is one page — and what that leaves `schema/`

A table is **one object with one page**, not two URLs split "structure vs data". The API gives no
basis for that split: `tables.ts` exposes `addColumn`, `addIndex`, `addUniqueConstraint`,
`addPolicy` — structure operations in the *data* module. Each delegates to a private helper named
**`schemaShortcut`**, and `tables.md:5` says why: *"visual schema mutations through the migration
registry."* Same registry, same governance, same `apply_mode`. They exist so the grid can add a
column without throwing the user to another page.

Two pages for one table would also load its primary key, active lock, sensitive columns, and epoch
**twice**, in two places that then drift.

**A table gets one page, with two views:**

```text
tables/public/users             data      (default)
tables/public/users/structure   structure
```

The view is in the URL, so a structure link is still deep-linkable — it just isn't a second
*owner* of the table. `+layout` resolves the table once; both views read it.

**What that leaves `schema/` is not scraps — it is everything scoped to the database itself.**
The method signatures draw this line, not preference:

| Reads | Signature | Scope | Home |
| --- | --- | --- | --- |
| `enums` | `(connectionId)` | DB-wide | `schema/enums` |
| `sequences` | `(connectionId)` | DB-wide | `schema/sequences` |
| `schemas` | `(connectionId)` | DB-wide | `schema/` (ERD) |
| `schemaEpochs` | `(connectionId)` | DB-wide | `schema/epochs` |
| `snapshot` / `projected` | `(connectionId)` | DB-wide | `schema/` (ERD) |
| `constraints` / `policies` / `grants` | `(connectionId, **table**)` | one table | `tables/[s]/[t]/structure` |

Enums and sequences take **no table argument** — they belong to no table and have nowhere else to
live. Constraints, policies and grants take one, so they belong on the table page.

The rule: **`schema/` is the database as a whole; `tables/[s]/[t]` is one table.** The ERD is the
bridge — clicking a table there navigates to that table's page.

---

### 4.2 The series board — a graph, not a list

`migrations.md:3981` states the intent: *"Call this route to render the series tree
visualization."* The data supports it — this is a real DAG, and the backend computes the hard part.

**The graph model.** Two edge types, both already on the wire:

| Field | On | Meaning |
| --- | --- | --- |
| `parent_id` | migration | previous migration **within** a series → the chain |
| `series_id` | migration | which branch a migration belongs to |
| `base_migration_id` | series | where the branch **forked** |
| `common_ancestor` | `compareSeries` | fork point of two branches — **computed server-side** |
| `active_series_id` | tree response | which branch is live (`:3981` — *"highlight the active branch without scanning the list"*) |

Nodes arrive pre-summarized. A `MigrationSeriesResponse` already carries `head_migration`,
`tail_migration`, `pending_count`, `applied_count`, `failed_count`, `conflict_summary`,
`status` — every badge the board needs, with no extra call.

**Never paginate the board.** `getSeriesTree` returns `{items, total, limit, offset}` — a **flat
paginated list**, not a tree, despite the name. Page 2 can hold a node whose parent is on page 1,
so a paginated graph renders orphan edges or silently drops them. Fetch the whole set (`limit`
above the series count — default is 100) *before* laying out. A chunked stream doesn't help: a
graph can't be laid out until every edge lands, so streaming just re-implements a slow fetch.

✅ **The unbounded-graph risk is closed.** `MAX_SERIES_PER_CONNECTION` (default **200**) now caps
live series per connection, and `series/tree`'s `limit` max **and default** were raised from 100 to
match — so omitting `limit` fetches the whole graph. No subgraph route needed. The cap is what makes
"never paginate" safe rather than merely preferred.

Consequence: `POST /series` returns **`409` `SERIES_LIMIT_REACHED`** at the cap (merged/abandoned
series don't count). The create dialog must surface *"branch limit reached — archive or merge a
branch first"*, which is actionable, not a generic error.

**Filter in memory — deliberately.** `migrations.md:106`: *"Do not request backend query variants
for team-member filtering or archived-series toggling — filter locally using the returned
facets."* Server-side params are only `status`, `is_active`, `sort_by`, `sort_direction` (series)
and `applied`, `table_name` (migrations). Everything else is a returned facet:

```text
risk_level · has_conflict · approval_status · execution_status · derived_status
generated_by · provenance · actor_kind · is_active_series · is_archived_series
apply_lease_state · pending_predecessor_count
```

This is better for a board, not a compromise: filters become instant visual state — dim, hide,
recolor — with **no refetch and no relayout**. Filtering must never move a node; a node that jumps
when you toggle a filter destroys the spatial memory the board exists to create.

Use `table_name` (a real param) rather than scanning `up_sql` client-side — it matches structured
`affected_objects` metadata. ✅ The accuracy caveat is closed: the filter is now an indexed JSONB
containment query with `limit`/`offset` pushed into the database, and identifiers are stored
canonically, so matching is exact and case-insensitive. One behavior change to know: the `up_sql`
scan fallback is **gone**, so records without structured metadata — chiefly **baselines**, which
describe no table change — no longer appear under a `table_name` filter. That is correct for a
table filter, but don't present it as "all migrations touching this table" if baselines matter to
the user's mental model.

**The board's verbs.** These are the series ops, and none is a page:

| Op | Surface | Note |
| --- | --- | --- |
| `createSeries` | dialog | `copy_pending_changes`, `activate` are checkboxes |
| `activateSeries` | inline on node | returns `previous_series` — board updates two nodes |
| `archiveSeries` / `restoreSeries` | node menu | archived nodes dim, never disappear |
| `updateSeries` | dialog | name, description, `retention_hold` |
| `compareSeries` | **split view** | `common_ancestor` + only-in-source/only-in-target |
| `rebaseSeries` | confirm + preview | moves the fork point — redraws the board |
| `mergeSeries` | confirm + preview | `mode: move \| squash` — **one control, two values** (§6) |
| `simulateSeries` | result panel | dry-run against `live_state.base_schema_epoch` |
| `getSeries` | node detail panel | not a route — the board is the context |

`rebase` and `merge` return `409` on governance block and `403` on insufficient role — so the
affordance must be **absent**, not failing, when the role or governance forbids it. Same rule as
everywhere: never offer what the backend will refuse.

Route: `[connSlug]/migrations/series` is the board. A node's detail is a panel *on* the board —
selecting a node must not navigate away, or you lose the graph you came for.

### 4.3 Approvals — a workflow, not a status field

A real review system: `required_approvals` vs `received_approvals` (quorum), `reviewers[]` with
per-reviewer decisions, threaded comments, `expires_at`, and `rejection_reason`.

Seven routes, one surface:

```text
POST   /{conn}/{migration}/approval-requests    open a review
GET    /{conn}/{migration}/approval-status      quorum + reviewers + expiry
POST   /{conn}/{migration}/approval-reviews     approve | reject   (admin+)
POST   /{conn}/{migration}/approval-cancel      withdraw (reason required)
POST   /{conn}/{migration}/approval-comments    discuss
GET    /{conn}/{migration}/approval-comments    thread
GET    /{conn}/approval-requests                the QUEUE  <- the one page
```

**Placement.** The first six are a panel on `migrations/[id]` — approving is something you do
*while reading the SQL*, never on a separate screen. Only the queue is a page:
`[connSlug]/migrations/approvals`, because "what needs my review" is a destination people navigate
to directly.

**The queue is the exception to §4.2's filter-in-memory rule.** Unlike the timeline, it filters
**server-side** — `status`, `risk_level`, `migration_id`, `created_by`, `expires_before`,
`expires_after`, `sort_by`, `sort_direction` (`:1492`). The split is coherent: a bounded timeline
filters locally; a queue that grows filters on the server.

**Contract details the UI must honor:**

- **admin+ only** to review; share-guests 403. Non-admins see status, never the buttons.
- **Rejection requires a comment** (`:1140`) — the reject button opens a required field, and
  cannot submit empty.
- Every mutation takes an `idempotency_key` — double-submit is a contract concern, not just UX.
- `expires_at` is real: an expired request is a state, not a stale row. Show the countdown.
- `approval_status` is already on every list row, so the timeline shows review state without
  touching these routes.

### 4.4 Promotion & environments — the only cross-database flow

*(`w/[ws]/environments` + `w/[ws]/environments/promotions/[runId]` are built. The one gap: the
entry point below — "Promote" on the series board — can't exist yet since the series board itself
is part of the unbuilt `[connSlug]/migrations` tree.)*

`GET/POST/PATCH /environments` and every `/promotion-runs/{id}/*` route have **no
`connection_id`** — they are workspace-scoped. `createPromotionRun` is the exception, starting at
`/{source_connection_id}/series/{series_id}/promotion-runs`: it begins at a source database and
lands on a target.

| Route | Surface |
| --- | --- |
| `createPromotionRun` | **"Promote" action on the series board** — deep-links to the run |
| `runDriftCheck` | panel on the run — must precede apply |
| `importPromotionRun` / `applyPromotionRun` | staged actions on the run |
| `cancelPromotionRun` | confirm |
| `getPromotionBundle` | download |

### 4.5 Governance, audits, events

All workspace/connection **settings**, not daily surfaces:

| Routes | Surface |
| --- | --- |
| `getGovernancePolicy` / `updateGovernancePolicy` | `w/[ws]/settings/governance` |
| `apply-windows` list/create/update/delete | same page — a schedule editor |
| `force-audits` + `retention` | same page — read-mostly log |
| `events` + `retention` | `[connSlug]/migrations` → **timeline drawer** |

`events` is the one place streaming/paging is right: it's an unbounded append-only feed, filterable
by `actor_id`. Not a graph — a feed.

**The `notifications/*` routes are worker-queue mechanics with no UI at all** — see §7.

## 5. Surfaces that belong to no page

> *"saving a schema changing instruction, in schema page, or anywhere else shows save as migration"*

This is already real in your code. `lib/stores/schema-mutation.svelte.ts` has
`createSchemaMutationFlow()` — a **factory**, with a comment explaining why:

> *"a SQL-preview modal open in Columns shouldn't leak into Constraints, so this is a factory, not
> a shared singleton."*

That instinct is the whole model. And the backend actively *forces* it:
`MIGRATION_REGISTRATION_REQUIRED` is, per your own comment, *"a routing instruction from the
backend, not a generic failure"* — apply-now is rejected and the same operation must re-run in
migration mode. Any surface that can change schema must be able to raise that flow **in place**.
If it were a page, that redirect would lose the user's work.

*(`notifications/` and `confirm-destructive/` below already exist — the rest of this tree does
not.)*

```text
src/lib/surfaces/
│
├── ai/                             ── PROPOSES. NEVER APPLIES. (§5.1) ──
│   │   ai.ts:27 READ_ONLY_SAFETY is hard-coded; validateTaskRequest
│   │   REJECTS anything else. Every AI surface ends in a handoff.
│   │
│   ├── ai-session.svelte.ts        THE runner. factory, one per surface.
│   │                               owns: idle|streaming|done|error,
│   │                               AbortController, quota, classifyFailure.
│   │                               Nothing below re-implements this.
│   ├── AiStreamView.svelte         prose + cursor + Stop   (taskStream)
│   ├── AiResultView.svelte         summary/evidence/warnings/
│   │                               confidence/assumptions  (task)
│   ├── AiSuggestedActions.svelte   AiSuggestedAction[] -> handoff (§5.1)
│   ├── AiQuotaMeter.svelte         remaining/limit + resets_at
│   ├── AiCreditCost.svelte         "1 credit" / "3 credits" on a paid control
│   │                               (§5.3). estimateTaskCreditCost — an
│   │                               ESTIMATE, never compared to a balance.
│   ├── AiUnavailable.svelte        503 / cache-not-ready / quota_exhausted
│   ├── AiDisclosure.svelte         model_used, latency, request_id
│   │
│   ├── AiAssistantButton.svelte    floating, hover-expand (§5.2). Mounts in
│   │                               the DATABASE layout — connectionId is
│   │                               already resolved, never picked.
│   ├── AiAssistantPanel.svelte     chat when chat_enabled, scoped ask when
│   │                               not (§5.2). Both paths, not a swap.
│   ├── ai-chat-session.svelte.ts   server-held session: create/turn/
│   │                               transcript/delete/list. Commits a turn
│   │                               only on `done` (§5.2).
│   └── AiScopePicker.svelte        schema(s)/table(s) of THIS database.
│                                   413-prevention as UI (§5.1).
│
├── schema-mutation/                ── THE cross-domain envelope ──
│   │   Raised from: ERD, table structure view, table DATA grid
│   │                (via schemaShortcut — §4.1), AI suggested action,
│   │                query results, diff view, migration split
│   │   EVERY schema change lands here. AI is an INPUT, not a bypass.
│   ├── SqlPreviewDialog.svelte     the SQL the backend generated (never ours)
│   ├── ApplyModeChoice.svelte      one control, 4 values (§6)
│   ├── MigrationLabelField.svelte
│   └── RiskNotice.svelte           backend-declared risk only
│                                   (create_policy -> security_sensitive)
│
├── sql-editor/                     ── Monaco lives here, not in a page ──
│   ├── SqlEditor.svelte            the editor. query page, diff, migration
│   │                               detail, AI review all mount THIS.
│   ├── SqlDiffEditor.svelte        before/after (AI optimize, migration)
│   └── editor-ai-bridge.svelte.ts  selection -> AI context; AI text ->
│                                   buffer. The ONLY seam between them.
│
├── notifications/                  cross-scope (see §3)
│   ├── NotificationFeed.svelte     workspaceId? -> filtered or global
│   └── NotificationBell.svelte
│
├── connection-picker/              raised from shell, wizards, promotions
├── confirm-destructive/            typed confirmation
├── governance-blocked/             explains WHY a mutation is refused
├── share-guest-banner/             read-only explanation
├── upgrade-required/               402 -> PLAN limit reached (tier)
└── ai-credits-required/            402 -> AI CREDIT balance is zero (§5.3)
                                    different cause, different CTA. Do not
                                    merge with upgrade-required.
```

**Placement rule:** raised from more than one domain → `lib/surfaces/`. Raised from exactly one
page and meaningless elsewhere (e.g. the import column-mapping step) → colocate under that route.

"Add column" is *not* colocated, and it is the clearest case for this rule: it is raised from the
table's structure view **and** from the data grid via `schemaShortcut` (§4.1), and both go through
the migration registry. One surface, two entry points.

---

### 5.1 AI — proposes, never applies

**The one fact everything else follows from.** `ai/ai.ts:27`:

```text
READ_ONLY_SAFETY = { mode: "read_only_assistant",
                     allow_execution: false,
                     allow_destructive_sql: false }
```

`validateTaskRequest` **rejects** any task that isn't read-only, and `AiTaskResponse.safety` types
`execution_performed` as the literal `false` — not `boolean`. The contract makes "AI applied it"
unrepresentable.

So **AI is never a destination and never an actor.** Every AI surface terminates in a handoff to
something a human drives:

```text
AI output              handoff target                  who applies
───────────────────────────────────────────────────────────────────
generated SQL      ->  sql-editor buffer            ->  user runs it
suggested_action   ->  schema-mutation envelope     ->  user picks mode
optimize result    ->  SqlDiffEditor                ->  user accepts
explain prose      ->  (terminal — it's just words)     nobody
```

**The bridge is already typed, end to end.** This is not a design proposal — it exists:

```text
task()  -> AiSuggestedAction { type, payload, rationale, risk_level }
             |
             |  user clicks "Apply this"
             v
schemaChange(connectionId, { action, table_name, column|index|constraint|policy,
                             apply_mode, base_schema_epoch, confirmed, confirm_token })
             |
             v
"delegates to register_schema_change"  (ai.md:700)  -> a migration record
```

Look at `/schema-change`'s fields: `apply_mode`, `base_schema_epoch`, `confirmed`, `confirm_token`,
`dry_run`. **Identical to a hand-made schema mutation.** AI is not a parallel path around
governance — it is a different *input* to the same envelope, and `ai.md:699` even sets
`risk_level: security_sensitive` for `create_policy` on the backend's authority, not ours.

That is why `ai/` and `schema-mutation/` are siblings and AI does not own a copy of the flow.
An AI-suggested column and a hand-added column produce the same migration, the same preview, the
same `MIGRATION_REGISTRATION_REQUIRED` retry. If AI had its own apply path, governance would have
a hole in it.

#### Two AI response shapes — do not conflate them

`AiExplainPanel.svelte:2-9` already documents this trap in its header comment:

| Call | Returns | Component |
| --- | --- | --- |
| `taskStream()` | raw text/markdown deltas | `AiStreamView` |
| `task()` | envelope: summary, evidence, warnings, assumptions, confidence, `suggested_actions` | `AiResultView` |

Streaming feels alive but **carries no `suggested_actions`** — so a streamed answer can never
offer "apply this". Anything that must end in an action uses `task()`. Explain-style prose uses
`taskStream()`.

#### The query page: Monaco is the AI surface

> *"AI being the main thing in query page with the monaco editor being where the AI params are run"*

The editor is not a page feature — it is `sql-editor/`, mounted by the query page, the diff view,
and migration detail alike. AI attaches to it through **one seam**, `editor-ai-bridge`:

```text
      selection / full buffer / cursor context
                    │
                    v
        ┌───────────────────────┐
        │   editor-ai-bridge    │   the ONLY coupling
        └───────────────────────┘
           │                 ^
           v                 │
    ai-session.svelte.ts     │  text / diff / suggested_actions
    generateSqlStream        │
    explainStream            │
    optimize                 │
```

Everything AI does in the query page is one of four things, and none is a new page:

| Trigger | Call | Surface | Ends in |
| --- | --- | --- | --- |
| "write me a query" | `generateSqlStream` | inline ghost text | buffer (user runs it) |
| explain selection | `explainStream` | side panel, prose | nothing — terminal |
| optimize | `optimize` | `SqlDiffEditor` | user accepts into buffer |
| result → schema idea | `task` → `schemaChange` | `AiSuggestedActions` | **schema-mutation** |

`query.explainAi` and `query.getExplainEligibility` already exist in `engine/query.ts` — eligibility
gates the affordance, so the button is *absent* rather than failing. The same rule as governance:
never offer what the backend will refuse.

#### One runner, not one per panel

`ai-session.svelte.ts` is a **factory**, for the same reason `createSchemaMutationFlow()` is: two
AI panels open at once must not share `streaming` state or abort each other. Each caller gets its
own.

It owns the whole lifecycle so no surface re-implements it:

- `idle | streaming | done | error`
- the `AbortController` — **cancel on unmount**
- `classifyFailure` → the AI failure types, each with a real UI:
  `quota_exhausted` (429) → `AiQuotaMeter` + upgrade, `schema_cache_not_ready` → "sync running,
  retry", `ai_unavailable` (503) → hide the entry point entirely, `context_too_large` (413) →
  narrow scope, **`credit_exhausted` (402) → `ai-credits-required` (§5.3)** — a tenth type, added
  when credit metering shipped
- quota checked **before** the call, so a 429 isn't the discovery mechanism

#### Rules the AI surfaces must follow

`AiExplainPanel.svelte` on disk is the right *shape* — slide-in, scope picker, streamed reveal,
abort on close. The surfaces take that shape and add three hard rules:

1. **Take the API client from context**, never mint one. A panel with its own client can't inherit
   the page's auth-failure recovery.
2. **Never generate SQL client-side.** `AGENTS.md`: *"no client-invented SQL."* Context comes from
   `schema.exportTable` (real DDL), not from assembling DDL out of `tableDetails`.
3. **Lifecycle lives in `ai-session`**, never inline in a panel — that is what stops AI-explain in
   the query page from re-implementing streaming and abort.

The scope picker is `context_too_large` (413) prevention expressed as UI — `AiScopePicker`, fed by
real DDL.

---

### 5.2 The database assistant — chat has landed, dark-launched

The intent: a floating button that expands on hover, opens on click; pick schema(s)/table(s)
optionally, ask a question, **reply to answers like a real chat, with a session**.

Scoped to a **database**, not the workspace — see *Placement* below; the API leaves no real
alternative.

**All of it is now buildable.** `ai.chat.v1` shipped 2026-07-17 — five routes under
`/{connection_id}/chat/sessions`. The blocker this section was written around is gone.

| Piece | Status |
| --- | --- |
| Floating button, hover-expand, click-open | ✅ pure UI |
| Schema/table scope picker | ✅ `AiScopePicker` (§5.1) |
| Ask a question about that scope | ✅ `task: "schema_assist"`, `context.schema_snapshot` |
| Streamed answer | ✅ `taskStream` |
| Suggested actions → migration | ✅ `task()` → `schemaChange` |
| Reply to the answer / follow-up | ✅ `POST .../chat/sessions/{id}` (SSE) |
| Session memory across turns | ✅ server-held, Redis, 24h sliding TTL |

**Why the earlier objection is answered, not waived.** The complaint was never "no chat route" —
it was that faking one client-side means replaying the transcript into `context`, which grows into
the 50KB cap and `413`s mid-conversation. The backend holds the transcript **server-side**, so each
turn ships only the new message. The conversation no longer gets more expensive as it gets better.
Governance applies to the turn, not to the accumulated history.

**The invariants this section derived all survived** — they were implemented, not traded away:

| Invariant (as written here) | How the contract enforces it |
| --- | --- |
| Session pinned to one connection | Enforced server-side; wrong connection → `404` |
| Read-only, always (§5.1) | `safety` read-only literal **re-validated every turn**, else `422` |
| AI proposes, never applies | No apply path. `suggested_actions` advisory; `execution_performed` always literal `false` |
| Scope governed once | Allowed-keys + sensitive-column denylist applied at create; oversized → `413` |
| Switching database = new session | Structural, not a UI rule to remember |

**Two hard bounds the panel must respect:** max 20 turns / 100KB transcript (oldest turns drop,
scope kept — so a long conversation degrades rather than fails), and max 5 active sessions per
user (`409` on the 6th).

**Turn persistence is atomic.** A turn is appended only after the `done` frame. On an `error` frame
or client disconnect, nothing is written — a half-answer never poisons later turns. So the panel
must not optimistically append the model's turn while streaming; render the in-flight text as
provisional and commit on `done`.

**SSE frames** — the shape differs from `taskStream`, do not reuse that reader blindly:

| `type` | Fields | Handling |
| --- | --- | --- |
| `chunk` | `text` | Concatenate in order |
| `envelope` | `suggested_actions`, `confidence`, `warnings`, `safety` | Terminal structured frame — this is what §5.1's handoff table consumes |
| `done` | — | Commit the turn |
| `error` | `error`, `status?` | Discard the in-flight turn; transcript unchanged |

Note the envelope: unlike `taskStream` (§5.1, *"streaming carries no `suggested_actions`"*), a chat
turn streams **and** ends in an actionable envelope. Chat is the one surface that gets both.

> ⚠️ **Dark-launched — `AI_CHAT_ENABLED` defaults to `false`.** All five routes return `503` until
> it and `AI_AVAILABLE` are both true. Gate the chat UI on **`chat_enabled` from `GET /status`** —
> never on a hard-coded flag, and never by calling a route to see if it fails. `chat_enabled` may
> flip between that call and a later turn; the routes stay authoritative, so a `503` mid-session is
> a real state to handle.
>
> **Therefore the scoped-ask path is not deleted — it is the fallback.** Build both: chat when
> `chat_enabled`, scoped ask when not. They share `AiScopePicker` and the §5.1 handoff targets.
>
> **Both gates must pass:** `canMountAiChat(chatEnabled)` = `PUBLIC_BETA_AI_CHAT` **AND**
> `chat_enabled` (§5.4). The frontend flag exists because the backend gate is global with no cohort
> rollout — it can hide chat the backend allows, never reveal chat the backend refuses.

#### Placement: the button is connection-scoped

The assistant lives in the **database layout**, not the workspace shell:

```text
w/[ws]/[connSlug]/+layout.svelte   <- AiAssistantButton mounts HERE
```

It follows the API rather than fighting it. Every AI endpoint is `/{connection_id}/...`; there is
**no workspace-wide AI call**. A workspace-level button would have had to open a connection picker
before it could ask anything — a picker in front of every question, to reach an assistant that can
only ever talk about one database at a time.

What connection-scoping buys, all of it free:

- **`connectionId` is already resolved** by the database layout (§4). The button never picks,
  never prompts, never guesses.
- **The scope picker starts correct.** Its schema/table list is *this* database's — no
  cross-database ambiguity in the tree, and the AI can't be asked about a table it wasn't given.
- **The blockers are already loaded.** Read-only, share-guest, governance, epoch all come from the
  same layout context. AI needs no separate permission logic.
- **Consistent with §3.3 of the backend note**: a chat session is *pinned* to one connection,
  because its scope was governed against one schema and the sensitive-column denylist is
  per-connection. Switching database = new session. A connection-scoped button makes that
  invariant structural instead of something the UI must remember to enforce.

Consequences to honor:

- **On `/w/[ws]` (workspace home, database list) there is no assistant.** Correct — there is
  nothing for it to talk about yet. Don't add a picker to fake a presence.
- **Switching database resets the panel.** Same reasoning as §4's hard-navigate rule: the epoch
  changes, the scope is stale, and (once sessions land) the session is invalid. Never carry a
  panel's state across databases.
- **`AiScopePicker` is bounded by the connection.** Schemas and tables come from this database's
  snapshot — which is also what keeps context under the 50KB cap (§5.1).

**Never a page:** an operation that returns to its origin. `save as migration` is not a
destination — it is a *mode* of an operation. Making it a page would strand the user away from
the editor they were mid-thought in.

---

### 5.3 AI credits — two different 402s, do not merge them

Credit metering shipped 2026-07-17. AI tasks now debit the workspace AI credit ledger. This is the
one backend change **this document did not anticipate**, so it introduces a distinction the surface
tree originally collapsed:

| Cause | Meaning | Surface | CTA |
| --- | --- | --- | --- |
| Plan limit | the workspace's **tier** forbids this | `upgrade-required/` | upgrade plan |
| AI credit | tier allows it, **balance** is zero | `ai-credits-required/` | buy credits |

Both are `402`. Sending a user to "upgrade your plan" when they are on the right plan and merely
out of credits is a dead end — they upgrade and the error persists. Route on which call failed, not
on the status code alone.

**Which calls can 402:** `task`, `task/stream`, `optimize`, `sql`, and chat turns.
**Which never can:** `query_explain` and `table_explain` — the free set.

**Do not hard-code that split.** `GET /status` returns `free_tasks: string[]`; read it and drive the
credit badge from it, exactly as `chat_enabled` drives the chat gate. The free set is a backend
policy that will move.

**Cost semantics worth honoring in the UI:**

- The check is **fail-closed and pre-flight** — a zero-credit workspace never triggers paid compute,
  so a `402` arrives *before* streaming starts, never mid-stream.
- The debit settles **after** a successful generation. A failed or aborted turn costs nothing —
  so "Stop" is genuinely free, and the UI can say so.
- **Send `Idempotency-Key`** on chat turns and credit-gated tasks. A network retry that
  double-charges is a contract-level bug, not a UX annoyance — same reasoning as the approval
  mutations in §4.3.
- `use_thinking_model: true` burns **3×** quota and credit. That multiplier must be visible at the
  toggle, not discovered on the invoice.

Same rule as governance and eligibility (§5.1): where the balance is known to be zero, the paid
affordance should be **gated with an explanation**, not offered and then refused.

#### The price table, and where it lives

| Call | Standard | Thinking model |
| --- | --- | --- |
| Task in `free_tasks` (`query_explain`, `table_explain`) | **0** | **0** — free stays free |
| Any other task (`query_optimize`, `schema_assist`, …) | **1** | **3** |
| Chat turn | **1** | **3** — chat is never in `free_tasks` |

Note the asymmetry: a *task* may be free, a *chat turn* never is. Do not collapse the two
estimators into one.

🚧 **These numbers are the one piece of pricing not on the wire.** `GET /status` publishes
`free_tasks` — the free-vs-paid split — but no per-task cost, so the 1× / 3× multiplier lives in
the client as `AI_CREDIT_COST_STANDARD` and `AI_CREDIT_COST_THINKING_MULTIPLIER`
(`lib/api/ai/ai.ts`), read through `estimateTaskCreditCost()` / `estimateChatTurnCreditCost()`.
That is drift-prone by construction and is **gap #2** below. Delete the constants if per-task costs
ever land on `/status`.

**Treat the estimate as an estimate.** It labels a control *before* the user commits — it is not
the amount charged, and it must never be compared against a balance to decide whether a call can
proceed. The backend's pre-flight check is the only authority on affordability, and it answers with
`402`. A UI that pre-refuses on its own arithmetic will eventually refuse a call the backend would
have allowed.

---

### 5.4 Beta flags — the frontend's own kill switch

`lib/config/beta-flags.ts`. One rule, and it is the whole design:

> **A beta flag is an *additional* constraint. It can hide a surface the backend allows. It can
> never reveal one the backend refuses.**

A flag that could reveal a refused surface produces a UI that only ever `503`s — worse than no UI,
because it looks like a bug rather than a rollout boundary. So every gate is an AND:

```text
canMountAiChat(chatEnabled)  ==  isAiChatBetaEnabled() && chatEnabled
                                 └─ frontend flag      └─ chat_enabled from GET /status
```

| Flag | Default | Gates |
| --- | --- | --- |
| `PUBLIC_BETA_AI_CHAT` | **off** | the multi-turn assistant (§5.2) |

**Why chat needs one.** `AI_CHAT_ENABLED` is a single global backend env var — there is no
per-workspace, per-tier, or percentage gate on the wire, so the moment it flips, chat is live for
every user simultaneously (**gap #1** below). The frontend flag buys back what that removes: chat
UI can be merged and deployed dark, enabled in a preview environment alone, and **pulled without a
backend deploy** if something goes wrong.

Read flags through the helpers, never `env` directly — that is what keeps the AND-rule in one place
instead of re-derived at each call site. Documented in `.env.example`; `.env` itself is gitignored,
so it is not where an operator will find them.

🚧 If a per-workspace gate ever lands on `/status`, **delete this flag** rather than layering it on
top — two rollout mechanisms disagreeing is worse than either alone.

---

## 6. Methods on operations — never pages, never modals

> *"some functions have methods to their ops.... like making an option true or false"*

These are **parameters**, not features. The failure mode is building a screen for each.

| Operation | Its methods | Surface |
| --- | --- | --- |
| schema mutation | `apply_mode`: `now` / `pending` / `review_required` / `background` | segmented control in one dialog |
| `extension.enable` | `cascade`, `version`, `schema` | fields in the enable dialog |
| `connection.update` | `keep_alive_enabled: bool` | toggle, inline, optimistic |
| `notification.setPin` | `pinned: bool` | icon button on the row |
| `notification.markRead` | read / unread | row action |
| `tables.setSensitiveColumns` | column list | multi-select in table settings |
| `backups.createOrUpdateSchedule` | cron, retention | one form |
| `migrations.apply` | `force`, `dry_run` | checkbox + confirm |
| `migrations.mergeSeries` | `mode`: `move` / `squash` (+ `squash_label`) | one control, 2 values; label field appears only for `squash` |
| `migrations.createSeries` | `copy_pending_changes`, `activate` | checkboxes in the create dialog |
| `query.execute` | `explain`, `analyze` | toggle beside Run |
| RLS | enable / disable / force / noForce | **one 4-state control, not 4 buttons** |

`apply_mode` deserves emphasis: `schema-editor.md:118` makes it one field with four values.
`save_as_migration` is **legacy** (`:122`, *"Legacy compatibility. true maps to pending mode"*) and
per `AGENTS.md:63-65` the `stripLegacySaveAsMigration` shim is debt to delete — not a pattern to
build on. One control, four values, one request field.

---

## 7. No UI at all

Documented, callable, but not user-facing. Listing them so nobody builds a screen out of
completeness:

- `migrations.listNotifications` / `dispatchNotifications` / `claimNotification` /
  `markNotificationSent` / `markNotificationFailed` / `retryNotification` /
  `deadLetterNotification` / `cancelNotification` — **worker queue mechanics** (8 routes). Users
  see results in the inbox (§3), never the queue. Admin needs them → `/admin`, not tenant UI.
- `pubsub.*`, `engine/stream.ts`, `ai/stream.ts` — transport. Consumed by the shell.
- `system.getHealth` / `getReadiness` — probes. At most a status dot.
- `schema.columnTypes` / `indexMethods` / `policyCapabilities` — form metadata.
- `connection.ping` / `heartbeat` — background keep-alive.
- `auth.refresh` — layout-level.
- Every `classify*Failure` / `validate*` — client logic behind the above.

---

## 8. Open questions

### 8.1 Backend gaps (as of the 2026-07-17 contract)

The API layer is fully wired against the current contract — these are the places where the contract
itself leaves the frontend guessing. Three, and only one blocks shipping.

**Gap #1 — chat has no cohort rollout. 🚧 Blocks launch.**
`AI_CHAT_ENABLED` is a single global env var, and `chat_enabled` on `/status` is a boolean, not a
scope. There is no per-workspace, per-tier, or percentage gate, so the only available launch is
all-users-at-once. Worked around frontend-side with `PUBLIC_BETA_AI_CHAT` (§5.4), which is a kill
switch, **not** a cohort mechanism — it cannot enable chat for *some* users.
*Partial precedent exists:* `POST /admin/flags` (`AdminFeatureFlagRequest`) already sets a
**per-user** flag with a TTL. It is staff-driven and the app cannot read its own flags, so it does
not close this — but a per-user gate is evidently expressible in the existing model.

**Gap #2 — per-task credit costs are not on the wire.**
`free_tasks` publishes the free-vs-paid *split* but no *amount*, so the 1× / 3× multiplier is
hard-coded client-side (§5.3). Same class of problem `free_tasks` was created to solve; the fix is
symmetric — costs alongside the free list. Until then, retuning the multiplier server-side silently
mis-prices every label the UI renders.

**Gap #3 — chat session bounds are not discoverable.**
Max turns (20), transcript bytes (100 KB), sessions per user (5), and message length (8000) are all
server-tunable via env, and none is returned by any route. The client keeps `8000` only as an
**overridable default** (`validateChatTurnRequest(body, maxLength?)`) with a server `422` treated as
authoritative — deliberately not pinned, so an operator retuning the backend does not silently
desync the frontend. Exposing the live bounds on `/status` closes it.

**Recorded as *not* gaps**, so they are not re-raised:

- **Turn-drop visibility** — inferable from what is already returned: compare the oldest turn's `ts`
  against the session's `created_at`, or `AiChatSessionSummary.turn_count` against `turns.length`.
  Weaker than an explicit `dropped_count`, but sufficient without a contract change.
- **Baselines excluded from `table_name` filters** — correct behavior, not an omission (§4.2).
  Baselines describe no table change. This is UI copy, not a backend ask.
- **Session sharing** — a stated roadmap position in `ai.md`, not a contract oversight.

### 8.2 Product questions

1. **`(guest)` share-link depth** — how much of a database can a guest see? `teams.md:230` says
   guest sessions are accepted when scoped to the workspace, and `connections.md` blocks all
   non-GET. Read-only tables + schema seems right; monitoring/backups probably not.

2. **`admin` impersonation** — while impersonating, is the user inside `/admin` or dropped into
   `/w/[ws]` with a banner? The banner component is placed in `/admin`, but the flow crosses roots.
