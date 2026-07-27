# AI Feature Wiring — Exhaustive Surface Map & Plan

> `src/docs/api/ai.md` is the read-only SoT and is not edited.
> **No API-layer changes are required** — the client (`src/lib/api/ai/ai.ts`) and types
> (`src/lib/api/types.ts`) already cover every endpoint. This is entirely a UI-wiring plan.

## Context

**Why this exists.** "Unused power is wasted." The AI domain in `ai.md` exposes ~13
capabilities; the frontend ships only 4. Every other typed method has zero UI. This
document is the definitive map of *where each unused capability belongs* — file path +
the exact state that carries the SQL / rows / error / table identity the call needs — so
that after reading it there is **no remaining guess** about wiring locations.

**Method of record.** Findings below come from three exhaustive Explore passes over the
connection-scoped routes, schema components, and app shell. Every claim is anchored to a
file (and line where load-bearing).

**Headline change (confirmed).** The standalone AI page is retired and folded into the
query page as an inline assistant (§0). The AI no longer owns its own output — it writes
generated SQL straight into the query editor's `sql` box for the user to run. A new
schema-scoped mode lets the user pick a schema, attach it as context, and ask questions
about it (AI answers; it does **not** run anything). Everything after §0 is the broader
surface map for the remaining unused capabilities.

## Two wiring gotchas (read first — they will bite otherwise)

1. **Double namespace.** The AI-domain client is `api.ai.ai.*` (`src/lib/api/index.ts:22-24,58-60`).
   E.g. `api.ai.ai.optimize(...)`, `api.ai.ai.task(...)`, `api.ai.ai.registerSqlMigration(...)`.
2. **The queries page's existing "Explain with AI" is NOT the ai.md domain.** It calls the
   native `api.engine.query.explainAi` (`src/lib/api/engine/query.ts:132-149`), a separate
   `/query/{id}/explain-ai` endpoint. The ai.md `explainStream` / `task`-explain are unused.
   Do not assume that button already covers ai.md; it does not.

## §0. Merge the AI page into the Query page (the centerpiece)

**Goal.** Kill the separate `.../ai/+page.svelte` destination. The assistant cohabits the
query page: NL→SQL results land in the query editor `sql` box; a schema-scoped "ask about
this schema" mode answers questions without running anything.

### Target file
`.../connections/[connectionId]/queries/+page.svelte` — already holds `sql` (`:27`),
`editorEl` (`:28`), `runError` (`:50`), `result`/`resultRows` (`:41`,`:118`), a `ResultTab`
system (`:94`), and a `RunMode` toolbar. The AI panel becomes a sibling of the editor
inside `.qp__editor-area` (`:800`), or a collapsible left/right rail in `.qp__body` (`:797`).

### Behaviors to build

**1. Ask → SQL into the box (NL→SQL).** Reuse `generate()` logic from the old AI page
(`ai/+page.svelte:84-140`): call `api.ai.ai.generateSqlStream(connId, { natural_language,
use_thinking_model })`. **Change the sink:** instead of a private `generatedSql` string,
stream `chunk` text **into the query page's `sql` state** so it appears in the editor.
Options for the sink (pick at build): replace `sql`, or insert at cursor in `editorEl`.
After `done`, the user reviews and clicks the existing **Run** — AI never auto-runs.
Preserve the schema-cache-not-ready handling (`ai/+page.svelte:117-119`, `400`+"cache").

**2. Ask about a schema (schema-scoped Q&A, no run).**
   - **Schema picker:** `api.engine.schema.schemas(connId)` (`schema.ts:120`) → list; on
     select, fetch context via `api.engine.schema.snapshot(connId, { schema_name })`
     (`schema.ts:108`) or `.tables(connId, { schema_name })` (`schema.ts:114`).
   - **Attach as context + ask:** `api.ai.ai.task(connId, { task: "schema_assist", intent:
     <user question>, context: { schema_snapshot: <selected schema> }, safety: READ_ONLY })`
     — or `taskStream` for incremental reveal. The chosen schema rides in `context.schema_snapshot`
     (`AiTaskContext`, `types.ts:1697`). **No SQL is executed** — the answer is prose,
     rendered via `MarkdownRenderer.svelte`. This mode does **not** touch the `sql` box.
   - Copy the read-only envelope + stream loop verbatim from `AiExplainPanel.svelte:229-243`.

**3. Retire the old page.** Delete `.../ai/+page.svelte`; keep `.../ai/quota/+page.svelte`
   (or relocate the quota badge into the query page's AI panel — `api.ai.ai.quota()`).
   Update any nav/link that points at `.../ai` (search `connections/[connectionId]/ai`
   references) to the query page. The retired page's reusable bits to lift: `generate()`,
   `explainSQL()` (`:155-181`), quota badge (`quotaPct` `:192`), thinking-model toggle.

### Layout sketch (cohabitation)
```
.qp__body
├── AI panel (collapsible rail)         ← new; NL→SQL box + schema picker + Q&A output
│     • prompt input + "Ask" (⌘↵)       → streams into editor `sql`
│     • schema select + "Ask about schema" → prose answer (no run)
│     • quota badge, thinking toggle
├── .qp__editor-area
│     ├── editor (bind:value={sql})      ← AI writes here
│     └── results / error / tabs         ← unchanged
```

**Guardrail:** the schema-Q&A mode uses the read-only `safety` literal and never calls
`execute`/`stream`. NL→SQL only *fills* the editor; running stays a deliberate user action.

## Baseline — what IS wired (4 of ~13)

| Capability | Method | Wired at |
| --- | --- | --- |
| NL→SQL | `generateSqlStream` | `.../connections/[connectionId]/ai/+page.svelte` |
| Explain (ai.md) | `explainStream` | same page |
| `table_explain` | `taskStream` | `AiExplainPanel.svelte`, mounted only in schema `+layout.svelte` |
| `schema_assist` (explain-only) | `taskStream` | `AddColumnDrawer.svelte` (explains drafted SQL; **no apply**) |
| status / quota | `status`, `quota` | AI page + `ai/quota/+page.svelte` |

**Reference implementation to copy** for any read-only `taskStream`/`task` call:
`src/lib/components/ai/AiExplainPanel.svelte:229-243` — builds `context`, sets the
read-only `safety` literal, streams `chunk`→text via `MarkdownRenderer`, handles
`done`/`error`. Same shape at `AddColumnDrawer.svelte:131-173`.

---

## The exhaustive map: unused capability → every candidate home

### A. `optimize` / `query_optimize` — index + rewrite suggestions (UNUSED)

| Home | File | State to pass |
| --- | --- | --- |
| **Query editor** (primary) | `.../connections/[connectionId]/queries/+page.svelte` | `sql` (`:27`, trimmed at `:132`). Render `suggestions.indexes / rewrites / warnings` in a new `ResultTab` (tab enum `:94`). |
| **Slow-query drawer** (strong) | `.../monitoring/queries/+page.svelte` | `selectedQuery.query` (`:46`, rendered `:300`); timing stats `:302-307` → `runtime_metrics`. Add button in drawer footer `:311-321`. |
| **Recommendations page** (unify) | `.../monitoring/recommendations/+page.svelte` | Currently generates index/schema suggestions via the *platform-monitoring* endpoint `api.platform.monitoring.createRecommendations` (`:55`) — **not** ai.md. This is a valid ai.md `optimize` use case: migrate the "generate" step to `api.ai.ai.optimize` so all AI suggestions share one domain. Selected SQL = `selected.sql` (`:210`). |

**Decision (confirmed):** the recommendations page IS a use case — include it. Plan to
migrate its generate step to ai.md `optimize` and its apply step to `registerSqlMigration`
(see E), unifying on the AI domain. Keep the platform-monitoring endpoint only if a
non-AI, metrics-derived recommendation path is still wanted; otherwise it is superseded.

### B. `result_analyze` — explain a result set (UNUSED task type)

| Home | File | State to pass |
| --- | --- | --- |
| **Query results bar** (primary) | `queries/+page.svelte` | `sql` + `resultRows` (`:118`) + `resultColumns` (`:121`); cap rows at 20. Button near "Copy JSON" (`~:921`). |
| Table data grid (weaker) | `tables/[tableName]/+page.svelte` → `DataTab.svelte` | `rows` (`:28`), `columns` (`:29`). No `sql`/error → weaker fit. |
| Table stream (weaker) | `tables/[tableName]/stream/+page.svelte` | `rows` (`:25`), `columns` (`:24`). No SQL. |

### C. `error_fix` — suggest a fix for a failed query (UNUSED task type)

| Home | File | State to pass |
| --- | --- | --- |
| **Query error banner** (only strong fit) | `queries/+page.svelte` | `sql` + `runError` (`:50`, set `:158/163/192/213/234/245`, rendered banner `:823-836`) → `context.error_payload`. Add "Fix with AI" in the banner. |

This is the single richest SQL+error pair in the app.

### D. `schemaChange` — structured AI mutation w/ `dry_run` (ZERO UI callers)

Every schema sub-page already holds `ctx.tableName` + `ctx.schemaName` (schema `+layout.svelte`
`setContext` `:58-81`) and a purpose-built form whose fields map **1:1** to the `AiSchemaChange*`
types (`src/lib/api/types.ts:1763-1805`). Dry-run returns `{ sql: string[], dry_run: true }`
(`:1807-1812`) — render as a preview.

| Action | Home | Form → type mapping |
| --- | --- | --- |
| `add_column` | `AddColumnDrawer.svelte` (columns page `:942-959`) | `NewColumnForm` → `AiSchemaChangeColumn` (`name/data_type/nullable/default`). Panel already explains via `schema_assist`; add the **apply** path here. |
| `create_index` | `.../schema/indexes/+page.svelte` | `IdxForm` (`:68`) → `AiSchemaChangeIndex` (`name/columns/unique`). Page already computes `missingIndexWarnings` `:24-28` — natural AI-suggest hook. |
| `add_unique_constraint` | `.../schema/constraints/+page.svelte` | `constraintForm` (`:89`, unique branch) → `AiSchemaChangeConstraint` (`name/columns`). |
| `create_policy` | `.../schema/policies/+page.svelte` | `policyForm` (`:240`) → `AiSchemaChangePolicy` (`name/command/roles/using/with_check`). ⚠️ RLS = `security_sensitive` risk level per doc. |

### E. `registerSqlMigration` — register AI SQL as a tracked migration (UNUSED)

| Home | File | State to pass |
| --- | --- | --- |
| **Migrations create form** (primary) | `.../migrations/+page.svelte` | `createLabel` (`:60`), `createUpSql` (`:61`), `createDownSql` (`:62`) → `{ label, sql, down_sql }`. List already renders `generated_by: "ai"` badges (`GENERATED_BY_LABELS`, `:551`). |
| Query editor follow-up | `queries/+page.svelte` | After an AI SQL suggestion: "Register as migration" using the generated `sql`. |
| **Recommendations apply** (unify) | `.../monitoring/recommendations/+page.svelte` | `applyRecommendation()` (`:84-107`) currently posts to platform-monitoring. Per the confirmed decision, migrate this to `api.ai.ai.registerSqlMigration` using `selected.sql` as `{ sql }` + a `label`, producing `generated_by: "ai"` records. |

### F. Multi-turn chat (`ai.chat.v1`) — 5 methods, ZERO UI (shipped dark)

- **Mount point:** app shell `src/routes/(app)/+layout.svelte` — global overlays already live
  outside `{@render children()}` (`<Toaster/>` `:298`, `<PaymentStatusModal/>` `:299`).
- **Host component to reuse:** `src/lib/components/ui/Drawer.svelte` (slide-in, backdrop,
  Esc, `inert`); render turns with `src/lib/components/ui/MarkdownRenderer.svelte`.
- **Empty placeholder dir:** `src/lib/surfaces/ai/` (convention only — no example file exists).
- **`connectionId`:** chat is per-connection; available as `data.connectionId` in the connection
  `+layout.svelte:23` (no `setContext` for it — a global-shell panel needs a connection selected).
- **Gate:** must read `chat_enabled` from `status()` before mounting — **read nowhere today**.

### G. Credits / `402` — empty surface, defined-but-unused helpers

- **Empty placeholder:** `src/lib/surfaces/ai-credits-required/` — the intended "add AI credits" prompt.
- **Target page exists:** `.../settings/billing/ai-credits/+page.svelte` (refill bundles + checkout).
- **Dead helpers to actually use:** `AiApi.classifyFailure` → `"payment_required"`
  (`ai.ts:236`, **called nowhere**); `isAiCreditExhaustedFailure` (`errors.ts:130-132`, unused).
- **Current wrong behavior:** a 402 from `generateSqlStream` falls through to the generic
  `scopedToast` "Plan limit reached" (`ai/+page.svelte:112-124`) — no AI-credits CTA, no link.
- **Precedent for an explicit 402 branch:** `tables/[tableName]/import/+page.svelte:265`.
- **Wire on:** every credit-gated caller — `task`, `taskStream`, `optimize`, `sql`, chat turns.

### H. Status plumbing — `chat_enabled` & `free_tasks` read NOWHERE

- **No global AI store exists.** `status()` is fetched ad-hoc in 2 pages, each with local state;
  `ai/quota/+page.svelte:26-30` even declares a *narrower* local `AiStatus` interface that drops
  `chat_enabled`/`free_tasks`.
- **Fix:** add a singleton `aiStatusStore` following `src/lib/stores/notifications.svelte.ts`
  (init'd in `(app)/+layout.svelte:34`), exposing `available` / `chat_enabled` / `free_tasks`.
- **`free_tasks`** should drive a "free vs. credit" badge (doc `ai.md:95`) instead of hard-coding.
- **Idempotency-Key:** `chatTurnStream` accepts one (`ai.ts:159`) but no caller passes it; add on
  chat turns and credit-gated tasks to make retries double-charge-safe.

---

## Recommended sequencing (highest leverage first)

0. **Merge AI page → query page (§0)** — the centerpiece. NL→SQL streams into the `sql` box;
   schema-scoped Q&A answers without running; retire `.../ai/+page.svelte`. Establishes the
   in-page AI panel that later features (optimize/error_fix/result_analyze) also live in.
1. **`optimize` in the query editor** — self-contained, no apply risk, high visibility. Then
   extend `optimize` (+ `registerSqlMigration`) to the recommendations page, migrating it off
   the platform-monitoring endpoint onto ai.md (confirmed use case, A + E).
2. **`error_fix` + `result_analyze`** on the query editor — bolt onto `runError` and `resultRows`
   at moments users already hit. Copy the `AiExplainPanel` stream pattern.
3. **`aiStatusStore` + `402` credits surface** — small, makes the paid model coherent; unblocks
   `free_tasks` badges and correct credit CTAs everywhere.
4. **`schemaChange` apply path** — start with `add_column` in `AddColumnDrawer` (explain→dry-run→
   register), then index/constraint/policy. Respect the `create_policy` security-sensitive gate.
5. **`registerSqlMigration`** — wire the migrations create form + query-editor follow-up.
6. **Multi-turn chat** — largest build, gated dark; do last, when `chat_enabled` goes live.

## Guardrails (misused power is forbidden)

- `safety` must always be the read-only literal `{ read_only_assistant, allow_execution:false,
  allow_destructive_sql:false }` — already enforced in `validateTaskRequest`. New UI must never
  offer execution.
- `advisory_conflict_explanation` (migration register) and chat `suggested_actions` are
  **display-only** — never let them bypass conflict resolution or act as an apply path.
- `create_policy` schema changes carry `security_sensitive` risk — surface a confirmation.

## Verification

- **Typecheck:** `pnpm check` (svelte-check — the real typecheck, not raw tsc).
- **Per feature, end-to-end in the running app** (`/run` skill or `pnpm dev`):
  - **Merge (§0):** on the query page, type a NL prompt → "Ask" → generated SQL appears in
    the editor `sql` box (not a separate output); AI does not run it; user clicks Run.
    Pick a schema → "Ask about schema" → prose answer renders, editor `sql` untouched,
    nothing executes. Confirm `.../ai` no longer exists and nav links resolve to the query page.
  - `optimize`: run a `SELECT *` in the query editor → Optimize → indexes/rewrites/warnings render.
  - `error_fix`: run invalid SQL → error banner → "Fix with AI" streams a suggestion.
  - `result_analyze`: run a query with rows → "Analyze" → summary references the columns.
  - `schemaChange` dry-run: open Add Column → preview shows `sql[]` without mutating the DB.
  - `registerSqlMigration`: register AI SQL → migration list shows a `generated_by: "ai"` row.
  - `402`: force zero AI credits → credit-gated call shows the ai-credits CTA, not a generic toast.
  - chat (behind `AI_CHAT_ENABLED`): create session → turn streams → transcript reload works.
- **Contract tests:** existing `ai.chat.v1` contract tests referenced in git log
  (`0c0f7e7`) — extend rather than duplicate when adding chat UI.
