# Misused Power & Cross-Domain Seams (Terrible)

Methods that *are* called, but where the documented obligation around the call — or the coupling to
another domain — is not honored. "A method's behavior may be impacted by another domain": these are
exactly those seams.

---

## Part 1 — Misused within the domain

### ⚠ A. Apply / rollback never invalidate the schema cache — 🟠 HIGH

**Contract.** `apply` doc (migrations.md:650): *"On 200, mark as applied, refetch timeline, **invalidate
schema caches**."* Same obligation on `rollback` and `applyAll`.

**Reality.** All three call `await load()` — which refetches **only the migration list** — and never
`invalidate("app:connection")`:
- [`m/+page.svelte:242`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte#L242) (`runApply` → single + all)
- [`m/+page.svelte:313`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte#L313) (`rollbackOne`)
- [`m/[migrationId]/+page.svelte:163`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/[migrationId]/+page.svelte#L163) (apply) and `:207` (rollback)

The governance page **does** invalidate correctly ([`m/governance:291`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/governance/+page.svelte#L291)), proving the pattern exists and is simply not applied here.

**Why it's terrible.** A migration succeeding is *the* moment the live schema changed. The schema
browser, table lists, column types, and the schema-editor all read cached connection schema. After an
apply they silently show pre-migration structure until an unrelated refetch. The one place invalidation
matters most is the one place it's missing.

**Fix.** After any successful `apply`/`applyAll`/`rollback`, call `invalidate("app:connection")` (and any
schema-scoped cache key) in addition to `load()`. Cross-domain target: **schema / tables / column-types**.

---

### ⚠ B. The `split` use case is half-served — 🟡 MEDIUM

Two endpoints split a migration; they are **different features**:

| | `resolve(strategy:"split")` — endpoint `/resolve` | `split()` — endpoint `/split` |
| --- | --- | --- |
| Trigger | Reactive — resolving a **conflict** | Deliberate — "this migration is too big" |
| Groups | `split_groups: number[][]` (bare index arrays) | `groups: [{label, statement_indexes}]` (**labeled**) |
| Wired? | ✓ [`m/[id]:326`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/[migrationId]/+page.svelte#L326) | ✗ never called |

Only the conflict path exists. The authoring path — break a large *non-conflicted* migration into
independently reviewable, **named** pieces (doc L5141) — is dark. Same verb, two use cases, one served.
This is precisely the "a function may have multiple use cases" concern.

**Fix.** Add a "Split for review" action on the detail page for any pending migration, feeding
labeled `groups` to `split()`. Response is `migration_split.v1` (same contract the resolve-split already
handles), so the UI plumbing largely exists.

---

### ⚠ C. `explainConflicts` swallows AI-domain error codes — 🟡 MEDIUM

`explainConflicts` is **AI-backed** and, per doc L5111, returns a rich failure spectrum: `429` quota
exhausted, `503` AI disabled/unavailable, `413` context too large, `502` provider error.

[`m/[id]:271`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/[migrationId]/+page.svelte#L271) collapses **all** of these into one generic `scopedToast("Couldn't get explanation", …)`.
The user can't tell "you're out of AI quota, try later" (429) from "AI is off for your workspace" (503)
from "this conflict is too large to explain" (413). The doc prescribes distinct messages for each.

**Fix.** Branch on `r.meta.status` for 429/503/413/502 with the doc's messages. Cross-domain target:
**AI** (see `src/docs/api/ai.md` for the shared quota envelope). Also note `use_thinking_model` is always
sent `false` — the deeper-analysis toggle is unused power on this same call.

---

### ⚠ D. `createSeries` ignores `SERIES_LIMIT_REACHED` — 🟡 MEDIUM

The 2026-07-17 changelog added a hard cap (`MAX_SERIES_PER_CONNECTION`, default 200) returning `409
SERIES_LIMIT_REACHED`, and explicitly says: *"surface a 'branch limit reached, archive or merge first'
message."*

[`m/series:119`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/series/+page.svelte#L119) shows a generic `scopedToast("Create failed", failureMessage(r))`. `series_limit_reached` **is** in
the `MIGRATION_ERROR_CODES` set (types.ts), so `classifyFailure` can already name it — the page just
doesn't branch on it to offer the archive/merge next-action.

**Fix.** On `classifyFailure(r) === "series_limit_reached"`, show the guided message + link to archive/merge.

---

### ◐ E. Responses whose extra signal is discarded — 🟢 LOW

- **`activateSeries`** returns `{previous_series, new_series, pending_count, warnings}`. [`m/series:132`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/series/+page.svelte#L132) uses only success + `load()`; **`warnings`** (e.g. pending conflicts on the newly active branch) are dropped.
- **`applyPromotionRun`** accepts `current_target_schema_epoch`/`current_target_schema_checksum` (optimistic-concurrency), `confirm_token`, `backup_id`. [`m/promotion:201`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/promotion/+page.svelte#L201) sends a subset — verify destructive promotions can supply confirm/backup, else they'll 409 with no recovery path.

---

## Part 2 — Cross-domain seams (behavior coupled to other domains)

The migrations domain does not live alone. Each seam below is a place where migrations power depends
on — or feeds — another domain, and where the wiring is thin or absent.

### #1 — Schema / Tables / Column-types (WRITE coupling) — 🟠
Apply/rollback mutate the live schema. **Obligation:** invalidate schema caches (Part 1 §A — currently
missing). Also inbound: [`tables/[t]/schema/activity:25`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/activity/+page.svelte#L25) correctly consumes `migrations.list({table_name})`, and [`schema/history-diff:104`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/schema/history-diff/+page.svelte#L104) consumes `migrations.list({applied:true})` — good examples of the migration list serving *other* domains' use cases.

### #2 — Backups (READ coupling) — 🟡
`backup_id` is a governance input on `apply`, `applyAll`, `createApprovalRequest`, `applyPromotionRun`,
and appears on force-audit records. The UI wires it only as a **free-text field** in the apply handshake
([`m/+page:303`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte#L303)) — the user must paste a backup UUID. There's a **backups domain** (`src/lib/api/engine/backups.ts`,
`plan/backups/`); the seam should be a **backup picker** (list recent fresh backups, respect
`backup_freshness_minutes` from the effective policy), not a raw UUID box.

### #3 — AI (READ coupling) — 🟡
`explainConflicts` is the only AI-backed migrations call. Its quota/availability failure modes belong to
the AI domain's shared envelope and are currently flattened (Part 1 §C). `ai_advisory_retention_days` in
the governance policy also ties AI advisory lifecycle to migration governance.

### #4 — Notifications (WRITE coupling, two planes) — 🟢
Every governance mutation (approval request/review/cancel, policy change, force-apply, window edit)
**enqueues a notification outbox entry** as part of its atomic transaction. Two consumption planes exist:
- The **migration notification outbox** (methods 30–37) — worker/admin plane, entirely unused (findings-unused §F).
- The **platform notifications** API (`src/lib/api/platform/notifications.ts`) — likely where a workspace
  user actually *sees* "your migration was approved."
Confirm which plane the end-user notification travels; don't build the outbox dashboard if platform
notifications already deliver these.

### #5 — Pubsub / WebSocket (READ coupling) — 🟡 (unused power / waste)
The doc states apply/rollback **broadcast** WS events (`migration_applied`, `migration_rolled_back`) and
drift-check emits `migration_promotion_drift_checked`. **No migrations page subscribes** — the list page
instead **polls** `applyStatus` every 5s ([`m/+page:175`](../../src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+page.svelte#L175)). There is a `pubsub` engine (`src/lib/api/engine/pubsub.ts`).
The live-update seam is unused power: subscribing would give real-time apply progress **and** let *other*
viewers' applies update this client (polling only catches this connection's lease). Consider replacing the
poll with a WS subscription, or at least layering WS on top for cross-actor liveness.

---

## Cross-domain seam scorecard

| Seam | Direction | State | Priority |
| --- | --- | --- | --- |
| Schema/tables cache | migrations → schema | ⚠ obligation unmet | 🟠 High |
| Backups picker | backups → migrations | ◐ free-text only | 🟡 Medium |
| AI error/toggle | ai → migrations | ⚠ flattened | 🟡 Medium |
| Notifications plane | migrations → notifications | ❓ undecided | 🟢 Low |
| Pubsub liveness | pubsub → migrations | ✗ polling instead | 🟡 Medium |
