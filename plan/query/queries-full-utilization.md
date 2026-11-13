# Query Domain — Full Utilization Plan

> Intended home on approval: `plan/query/queries-full-utilization.md`
> `src/docs/api/query.md` is the read-only SoT and is **not** edited. Its tier-naming
> inconsistency (Explorer/Builder/Scale vs the billing codes explorer/team/business) is
> reconciled in the frontend, not in the doc.

## Context

**Why this exists.** "Unknown power is waste. Unused power is forbidden. Misused power is
terrible." An audit of the query domain — doc (`src/docs/api/query.md`), API layer
(`src/lib/api/engine/query.ts`), and its only consumer
(`src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/queries/+page.svelte`) —
found the layer is well-built but under- and mis-consumed:

- **Unused (forbidden):** `describe()` (charting metadata) has zero callers; `classifyFailure()`
  is dead; saved-query `tags`/`is_public` are neither written nor rendered; history pagination
  is half-wired.
- **Misused (terrible):** the timeout badge maps to non-existent tier codes and misinforms
  paying users; a dead SSE branch copy-pasted from the table-stream parser sits in `runSQL`.
- **Cross-domain leaks:** flagged/penalty-box state is invisible and its `403` isn't mapped;
  the AI-quota pre-check exists for NL→SQL but not for Explain-with-AI; the read-only
  connection privilege is cosmetic.

**Outcome.** Every typed capability in `query.ts` reaches a user correctly, the failure
taxonomy the layer already exposes is the single error path, and the entitlements/privilege
signals from adjacent domains (billing, connections) are surfaced honestly.

**No API-layer signature changes are required** — `query.ts` and `types.ts` already cover
every endpoint. This is a UI-wiring + correctness plan, plus one new chart component.

**Decisions locked with the user:** interactive chart builder; full read+write for saved
`tags`/`is_public`; **block** Run for write statements on read-only connections.

**The one consumer file (all §s touch it unless noted):**
`src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/queries/+page.svelte`
(the "queries page"). Line anchors below are from the current file.

---

## §1. Fix the timeout badge (misused power) — correctness, do first

**Problem.** `tierTimeoutSeconds` (queries page `:272-282`) keys on `explorer, builder, team,
mega_team, enterprise`. The canonical billing tiers (`src/lib/api/types.ts` `AdminTier` `:3543`;
`billing.md` ordering `explorer < team < business < enterprise`) are `explorer, team, business,
enterprise`. So `builder`/`mega_team` never match, real tier `business` falls through to the
`?? 60` default, and values disagree with the doc's own entitlements table
(`query.md:30-38`). A business-tier user is told "60s" when their real limit is higher.

**Fix.** Rebuild the map against real billing codes, using the doc's entitlements values by
tier position (Explorer→60, first paid/Builder→team 300, growth/Scale→business 600,
Enterprise→1200):

```ts
const TIER_TIMEOUTS: Record<string, number> = {
  explorer: 60, team: 300, business: 600, enterprise: 1200,
};
```

- Source the tier from `$page.data?.workspace?.billing_tier` (unchanged), default `explorer`.
- Add a short code comment noting the doc's Builder/Scale labels == billing team/business,
  and that these values are a *display hint only* — the server is authoritative (`query.md:28`).
- Note (no code): the doc's tier vocabulary should be reconciled at the SoT later; out of
  scope here because the doc is read-only.

**Files:** queries page `:272-282`, plus the badge render at `:844-850`.

---

## §2. Route all query failures through `classifyFailure()` (kill dead code)

**Problem.** `QueryApi.classifyFailure()` (`query.ts:263-274`) returns a clean
`QueryFailureType` union (`query.ts` / `types.ts:3531`). The page never calls it; it hand-rolls
`res.meta.status === 429 / 503 / 400` inline (`:330-332`, `:454`, `runExplainWithAi`), so the
taxonomy is dead and error handling is scattered.

**Fix.** Introduce one page-local helper that maps a `QueryFailureType` → toast/inline copy,
and call `api.engine.query.classifyFailure(res)` at every `!res.ok` site (`execute`, `explain`,
`explainAi`, `stream`, `save`, `deleteSaved`, `history`, `clearHistory`, `cancel`). Mirror the
shape already used for AI in `AiApi.classifyFailure` (`ai.ts:230-247`) for consistency.

Copy map (single source in the page):
- `unauthorized` → session toast + let the global 401 handler redirect.
- `workspace_required` → "Select a workspace to run queries."
- `forbidden` → context-specific (see §3 for the flagged/AI case; delete-not-yours §5).
- `not_found` → "Connection not found."
- `bad_request` → show `res.error.error` (EXPLAIN validation messages, `query.md:401`).
- `validation` → "Please check the submitted fields."
- `service_unavailable` → "Service unavailable — try again."
- `unknown` → generic.

Keep `scopedToast`/`workspaceScopedStatusMessage` (`:228-232`) for the workspace-scoped
variants; `classifyFailure` selects *which* branch, `scopedToast` renders the workspace one.

**Files:** queries page — replace the inline status checks in `runSQL` (`:328-333`, stream
`:378-383`), `runExplainWithAi` (`:452-455`), `saveQuery` (`:498-500`), `deleteSaved`
(`:528-530`), `clearHistory` (`:559-561`). Reuse `query.ts:263`.

---

## §3. Flagged / penalty-box state (cross-domain: entitlements)

**Problem.** A flagged user runs at survival limits (5s/100 rows) and is **blocked from AI with
`403`** (`query.md:38,419,457-458`). In `runExplainWithAi` the page sets `aiUnavailable` only
on `503` (`:454`), so a flagged user's `403` leaves the "Explain with AI" button enabled and
shows a raw error instead of the doc's prescribed "AI features are disabled for your account."
Execute/stream silently drop to survival limits with no UI signal.

**Fix.**
1. **AI-block on 403:** in `runExplainWithAi`, use `classifyFailure` → when `forbidden` **and**
   the detail is not the workspace-context message, treat as AI-disabled: set
   `aiUnavailable = true` and toast "AI features are disabled for your account." Disable both
   AI buttons (Explain-with-AI `:931-941` and the Ask-AI panel) while `aiUnavailable`.
   Reuse the existing `workspace`-detail discrimination already in `classifyFailure`
   (`query.ts:265-267`).
2. **Survival-mode signal (execute/stream):** when a result comes back `truncated` at exactly
   the flagged row cap, or a timeout error matches the 5s survival limit, surface a distinct
   status-bar chip "Restricted mode — limits reduced" next to the read-only chip (`:1560`).
   This is best-effort/heuristic (no entitlements endpoint exists) — keep it advisory, gated
   behind the observed signal, not a guessed tier.

**Files:** queries page `runExplainWithAi` `:442-462`, AI-button `disabled` bindings
`:916,934`, status bar `:1550-1569`.

---

## §4. AI-quota pre-check parity for Explain-with-AI (cross-domain: billing/AI quota)

**Problem.** `aiAsk` (NL→SQL) pre-checks `aiQuota.remaining <= 0` before firing (`:120-123`).
`runExplainWithAi` does **not** (`:421-462`) — and the doc warns quota is consumed even on a
provider error (`query.md:461`). A 0-quota user burns a unit (3× in thinking mode,
`query.md:428`) clicking "Explain with AI".

**Fix.** Before the `explainAi` call, run the same guard `aiAsk` uses: if `aiQuota` present,
not `unlimited`, and `remaining <= 0` (or `< 3` when `explainAiThinking`), toast the quota
message ("Resets at …", reuse the exact block at `:120-123`) and return without calling.
Refresh `aiQuota` via `loadAiStatus()` (`:92-96`) after a successful explain, matching `aiAsk`
(`:160`).

**Files:** queries page `runExplainWithAi` `:432-446`; reuse `loadAiStatus` `:92`.

---

## §5. Saved-query ownership 404 on delete (cross-domain: 2026-06-27 breaking change)

**Problem.** Per the changelog (`query.md:858-861,878`), `DELETE …/saved/{id}` now enforces
`created_by` ownership and returns `404` for another user's query (indistinguishable from
"gone"). The page's `deleteSaved` (`:521-536`) shows a generic scoped toast.

**Fix.** In `deleteSaved`, when `classifyFailure` → `not_found`, show "Saved query not found —
it may belong to another member or was already removed," and drop it from the local list
regardless (`savedQueries.filter`, already at `:526`).

**Files:** queries page `:521-536`.

---

## §6. Cancel ownership 403 (cross-domain: 2026-06-27 breaking change)

**Problem.** `POST …/cancel` now verifies PID ownership via Redis and returns `403` for another
user's PID (`query.md:862,879`). `cancelQuery` (`:464-480`) swallows all errors silently.

**Fix.** Surface the cancel response: on `ok`, show `res.data.message` (doc says always safe to
display, `query.md:306`); on `403` (`classifyFailure` → `forbidden`), toast "You can only cancel
your own queries." Keep the local abort regardless (`streamAbort.abort()` at `:466`).

**Files:** queries page `:464-480`.

---

## §7. Remove the dead SSE branch in `runSQL` (misused power)

**Problem.** `streamEvents` always yields discriminated `QueryStreamEvent`s — every one has
`.type` (`query.ts:317-331`, `types.ts:3415`). The stream loop (`:388-408`) has an `else if
("chunk" in event) / ("done" in event)` tail that handles the **typeless** `TableStreamEvent`
shape from `src/lib/api/engine/stream.ts` — a different domain's parser. Unreachable dead code.

**Fix.** Delete the `else if` branches at `:402-407`; keep only the `if ("type" in event)` /
`switch(event.type)` handling. No behavior change; removes the wrong mental model.

**Files:** queries page `:385-408`.

---

## §8. History pagination (unused power — half-wired)

**Problem.** `history()` accepts `offset` (`query.ts:170-180`, `QueryHistoryParams` `types.ts:3478`);
doc prescribes "load more on scroll" (`query.md:620`). Page fetches a flat `{ limit: 50 }` once
(`:542`); records 51+ are unreachable.

**Fix.**
- Track `historyOffset` (`$state(0)`) and `historyHasMore` (`$state(true)`).
- `loadHistory({ append })`: call `history(connId, { limit: 50, offset: historyOffset })`;
  append vs replace; set `historyHasMore = res.data.history.length === 50`; advance offset.
- Add a "Load more" button at the bottom of the history panel (below the list ending near
  `:1306+`), disabled while `loadingHistory`, hidden when `!historyHasMore`.
- Keep the failed-entry visual (non-null `error`, `query.md:621`) — already implied; verify the
  history item renders the error state.

**Files:** queries page state `:252-256`, `loadHistory` `:539-549`, history panel markup
`:1306-1360` (region).

---

## §9. `requested_limit` up to the true tier max (under-reach)

**Problem.** The limit `<select>` caps at 10,000 (`:817-823`); the field accepts up to 50,000
(Explorer's own max, `query.md:71`). Higher tiers can request far more, clamped server-side.

**Fix.** Extend the options to include 25,000 and 50,000. Since there is no entitlements
endpoint, do **not** try to compute a per-tier ceiling on the client — the server clamps
(`min(requested_limit, tier_max_rows)`, `query.md:71`) and the page already shows a `truncated`
chip (`:1050-1058`). Keep default 1,000.

**Files:** queries page `:814-826`.

---

## §10. Read-only Run gating (cross-domain: connections privileges) — **block**

**Problem.** `isReadOnly` (`:271`, from `conn.capabilities.privileges.is_read_only`) is only a
status-bar badge (`:1560-1568`). A write on a read-only connection just errors server-side.
User chose to **block** it pre-flight.

**Fix.**
- Add a derived `isWriteStatement(sql)`: reuse the comment-stripping helper `stripSqlComments`
  (`query.ts:377` — export it, or replicate the 2-line regex locally) then test the leading
  keyword against `/^(insert|update|delete|merge|truncate|drop|alter|create|grant|revoke)\b/i`.
  (The existing `EXPLAINABLE_SQL_PATTERN` / `getExplainEligibility` at `query.ts:34,247` is a
  read-classifier and is reused as-is for the Explain mode; this is its write-side complement.)
- Derived `blockRun = isReadOnly && isWriteStatement(sql)`.
- Disable the Run button (`:943-955`) when `blockRun`; add a tooltip "This connection is
  read-only — write statements are blocked." Guard `runSQL` with an early return + inline
  `runError` too (defense in depth for Ctrl+Enter via `SqlEditor onrun`, `:971`).
- Do **not** block Stream/Explain of reads; only writes.

**Files:** queries page derived `:270-294`, Run button `:943-955`, `runSQL` guard `:297-311`;
optionally export `stripSqlComments` from `query.ts:377`.

---

## §11. Saved-query `tags` + `is_public` — full read + write (unused power)

**Problem.** `QuerySaveRequest` supports `tags` + `is_public` (`types.ts:3512-3518`); `SavedQuery`
returns them (`:3497-3506`). The save flow sends only name/sql/description (`:487-491`) and the
panel renders none of it (`:1269-1299`). Doc asks for a tags display + `is_public` visibility
badge (`query.md:679,717-718,729-731`).

**Fix (write — Save dialog `:689-736`):**
- Add a **tags input** (chip entry; comma/Enter to add, click to remove). Enforce the layer's
  bound: ≤ 20 tags — reuse `validateSaveRequest` which already checks `MAX_SAVE_TAGS`
  (`query.ts:341-350`); surface its errors instead of a silent 422.
- Add a **Private / Public-to-workspace** toggle bound to `is_public`.
- Pass `tags` and `is_public` in the `save()` body (`saveQuery` `:487-491`).
- Keep description ≤ 2,000 (already bounded by `validateSaveRequest`, `query.ts:345`).

**Fix (read — Saved panel `:1269-1299`):**
- Render `q.tags` as chips and a `[Public]` / `[Private]` badge next to the name (`:1276`).
- Add a lightweight **tag filter** above the list: clicking a tag filters `savedQueries`
  client-side (derived `filteredSaved`). No new endpoint (`saved()` already returns all,
  `query.md:724`).

**Files:** queries page save dialog `:689-736`, `saveQuery` `:483-506`, saved panel
`:1250-1301`, state `:235-268`; reuse `validateSaveRequest` (`query.ts:341`).

---

## §12. Chart result tab — wire `describe()` (the headline feature) — **interactive builder**

**Problem.** `describe()` (`query.ts:151-168`), `QueryDescribeResponse`, `QueryColumnKind`
(`numeric | temporal | categorical`, `types.ts:3464-3476`) and the doc's whole "column metadata
for charting" purpose (`query.md:481-553`) have **zero** consumers. Result view is Table/JSON
only. Chart components exist (`TrendChart`, `GaugeChart`, `HealthRadarChart`) but are
monitoring-only and none is a general categorical/series chart.

**Design (interactive builder).**

**a) New component** `src/lib/components/charts/QueryChart.svelte`:
- Props: `rows: QueryRow[]`, `columns: QueryColumnDescription[]`, `spec: ChartSpec`.
- `ChartSpec = { type: "bar" | "line" | "area" | "scatter"; x: string; y: string; group?: string }`.
- Built on `layerchart` + `d3-scale` (deps present: `package.json:475,479`), mirroring the
  `Chart/Svg/Axis/Grid` usage in `TrendChart.svelte:29-56`. Scale picked from the X column's
  `kind`: `temporal → scaleUtc`, `numeric → scaleLinear`, `categorical → scaleBand`
  (import `scaleBand` from `d3-scale`). Y is numeric → `scaleLinear`.
- Theme via existing `--chart-*` CSS vars (`TrendChart.svelte:43-45`). Empty/insufficient-data
  state like `TrendChart.svelte:26-27`.

**b) Page wiring (queries page):**
- Add `"chart"` to the `ResultTab` union (`:260`) and a Chart tab button in the result-tabs bar
  (`:994-1038`), shown only in `execute` mode with a non-empty result.
- On first switch to the Chart tab (or right after a successful `execute`), call
  `api.engine.query.describe(connId, { sql })` and store `describeColumns` +
  `describeError` (`$state`). Handle the doc's `error` field on the 200 body
  (`query.md:529,549`) — if present, show it and fall back to no chart.
- Derive axis-eligible option lists from `kind`: X ← temporal ∪ categorical (+ numeric allowed),
  Y ← numeric only, Group ← categorical only. Auto-pick a sensible default spec (first temporal
  or categorical X, first numeric Y) so the tab renders immediately; the pickers refine it.
- Render `<QueryChart rows={result.rows} columns={describeColumns} spec={chartSpec} />`.
- Pickers: chart-type segmented control + three `<select>`s (X / Y / Group) bound to `chartSpec`,
  options filtered by kind. Disable Y/Group when no eligible column exists (e.g. all-text result)
  and show "No numeric column to plot."
- Failure path: `describe` errors go through §2 `classifyFailure`.

**Notes.** `describe` never executes SQL (`query.md:499,532-534`) — safe to call for the chart
even on heavy queries. Only wire it for `execute` results (not stream) in v1; streamed results
can reuse `streamColumns` heuristically later (out of scope).

**Files:** new `src/lib/components/charts/QueryChart.svelte`; queries page `ResultTab` `:260`,
result-tabs `:994-1038`, result-content `:1090-1192`, new describe state near `:44-54`,
`runSQL` execute branch `:311-338` (kick off describe post-success). Reuse `describe()`
`query.ts:151`, `TrendChart.svelte` patterns, `d3-scale`.

---

## §13. View query result as a table in a modal (new UX ask)

**Goal.** Let the user pop the data-query result out of the cramped inline pane into a large,
focused modal for reading/scanning wide or tall result sets.

**Feasible in this batch — reuses existing infrastructure, no new data path:**
- Shared `src/lib/components/ui/Modal.svelte` (portal-based; used across the app, e.g.
  `routes/(app)/+layout.svelte`) — **or** the page's own `.overlay`/`.dialog` pattern already
  present at `:670` / `:691`. Prefer the shared `Modal` for portal + focus-trap consistency
  (per the account-UI convention of routing modals through the shared portal).
- The result table markup (`:1091-1122`) is a self-contained `<table class="result-table">`
  fed by the `resultRows` / `resultColumns` deriveds (`:284-289`) — the same source the inline
  table uses. No re-fetch, no re-execute.

**Design.**
- Add `resultModalOpen` (`$state(false)`).
- Add an **"Expand" / maximize** button in the result meta bar (`:1040-1086`, next to the
  col-count / Copy-JSON chips), shown whenever `resultTab === "table"` (execute) or
  `runMode === "stream"` and there are columns.
- Extract the current table block (`:1091-1122`) into a small snippet/`{#snippet resultTable()}`
  (Svelte 5) or a tiny local component so the **same** markup renders both inline and inside the
  modal — single source of truth, no duplication.
- Modal body: the table in a scroll container (`overflow: auto`, large `max-width`/`max-height`);
  header shows row/col counts + `duration`; footer keeps Copy-JSON. Live-streaming rows keep
  updating inside the modal (reactive `resultRows`) since it's the same state.
- Close via the Modal's built-in dismiss (Esc/backdrop) — no extra handlers.
- Scope v1 to the **table** view (execute + stream). The Chart (§12) and JSON views stay inline;
  a "maximize chart" can be a trivial follow-up reusing the same `resultModalOpen` pattern.

**Files:** queries page — new state near `:44-54`, expand button in result meta bar `:1040-1086`,
snippet extraction around the table `:1091-1122`, modal render near the other dialogs `:663-736`.
Reuse `Modal.svelte`, `resultRows`/`resultColumns` deriveds.

## Sequencing

1. **§1** timeout badge (isolated correctness). 
2. **§2** `classifyFailure` plumbing (foundation the rest reuse). 
3. **§3 §4 §5 §6** cross-domain error/quota/ownership handling (all ride on §2). 
4. **§7** delete dead branch; **§9** limit options (trivial). 
5. **§10** read-only block. 
6. **§8** history pagination. 
7. **§11** saved tags/is_public. 
8. **§12** Chart tab + `QueryChart` (largest; independent, can parallelize after §2).

## Reuse ledger (don't rebuild)

- `api.engine.query.classifyFailure` — `query.ts:263`
- `api.engine.query.getExplainEligibility` / `EXPLAINABLE_SQL_PATTERN` — `query.ts:34,247`
- `validateSaveRequest` / `MAX_SAVE_TAGS` / `MAX_SAVE_DESCRIPTION_LENGTH` — `query.ts:33,341`
- `stripSqlComments` — `query.ts:377` (export for §10)
- `AiApi.classifyFailure` copy-map shape — `ai.ts:230`
- `loadAiStatus`, quota-guard block — queries page `:92`, `:120-123`
- `scopedToast` / `workspaceScopedStatusMessage` — queries page `:228`
- `TrendChart.svelte` layerchart/d3 pattern; `--chart-*` vars — `TrendChart.svelte`
- `toast` store — `#lib/stores/toast.svelte.ts`; `MarkdownRenderer` already imported

## Verification

**Typecheck/lint (authoritative):**
- `pnpm check` (svelte-check — the real typecheck, per repo convention), then `pnpm lint`.

**Manual E2E (dev server → a workspace connection's `…/queries` page):**
1. **§1** On a `business`-tier workspace, badge reads **600s** (was "60s"); `team` → 300s,
   `enterprise` → 1200s, `explorer` → 60s.
2. **§2/§6** Run a bad SQL → single classified error path; start a stream, click Cancel →
   see the cancel `message`; (if testable) foreign PID → "only cancel your own".
3. **§3** As a flagged account (or simulated 403 on explain-ai) → both AI buttons disabled +
   "AI features are disabled for your account."
4. **§4** With `remaining = 0` quota, click Explain-with-AI → blocked with the resets-at toast,
   no network call fired (verify in Network tab).
5. **§5** Delete another member's saved query → "may belong to another member"; item leaves list.
6. **§7** Stream a large result → rows render progressively; no regression (dead branch gone).
7. **§8** Seed > 50 history rows → "Load more" fetches the next page via `offset`.
8. **§9** Select 50,000 rows on a paid tier → request sends `requested_limit: 50000`; truncated
   chip appears if clamped.
9. **§10** On a read-only connection, type `DELETE FROM …` → Run disabled + tooltip; a `SELECT`
   runs normally.
10. **§11** Save with tags + Public → panel shows chips + `[Public]`; tag filter narrows the
    list; save 21 tags → validation error surfaced (not a 422).
11. **§12** Run `SELECT status, count(*) c FROM orders GROUP BY status` → Chart tab: X=status
    (categorical/band), Y=c (numeric); switch to bar/line/area/scatter; switch X to a temporal
    column on a time query → axis rescales; all-text result → "No numeric column to plot."

**Out of scope / follow-ups (noted, not built):** reconciling the doc's Builder/Scale tier
vocabulary at the SoT; a real frontend entitlements endpoint (would replace §1's static map and
§3's heuristic); charting streamed results.
