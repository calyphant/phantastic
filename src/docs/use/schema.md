# Table & schema API gap list

Purpose: map backend API capability (`SchemaApi`, `TablesApi`, `MigrationsApi`) 1:1 against
what the frontend currently calls, so the table-workspace redesign uses the API to its full
capacity instead of re-deriving or ignoring capability that already exists. Ground truth is
the actual source files, not the old plan doc.

Sources:

- `src/lib/api/engine/schema.ts`
- `src/lib/api/engine/tables.ts`
- `src/lib/api/engine/migrations.ts`
- Consumers: `tables/+page.svelte`, `tables/[tableName]/+page.svelte`, `DataTab.svelte`,
  `SchemaTab.svelte`, `schema/[tableName]/+page.svelte` (being scrapped)

Decision already made: **`schema/[tableName]/+page.svelte` is being scrapped.** Its
capability, where still useful, folds into the `tables/[tableName]` Schema tab
(`SchemaTab.svelte`) instead of existing as a second, parallel editor.

---

## 1. Broken call sites (frontend calls a method that doesn't exist)

These aren't gaps in the API — the API already has the right method. The frontend is calling
a wrong/stale name. This is the highest-priority fix: it is silently broken right now
(confirmed via `svelte-check` type errors), and no redesign should build on top of it without
fixing the call first.

| File | Broken call | Line(s) | Real method |
| --- | --- | --- | --- |
| `tables/+page.svelte` | `tables.list` | 35 | `listTables` |
| `DataTab.svelte` | `tables.primaryKey` | 146 | `getPrimaryKey` |
| `DataTab.svelte` | `tables.bulkDelete` | 338, 347 | `bulkDeleteRows` |
| `SchemaTab.svelte` | `schema.setColumnComment` | 655 | `commentColumn` |
| `SchemaTab.svelte` | `schema.addPrimaryKey` | 682, 946 | **no equivalent exists** — see gap 2.1 |
| `SchemaTab.svelte` | `schema.addUniqueConstraint` | 690, 953 | `createUniqueConstraint` |
| `SchemaTab.svelte` | `schema.addCheckConstraint` | 698, 960 | `createCheckConstraint` |
| `SchemaTab.svelte` | `schema.addForeignKey` | 707, 1096 | `createForeignKey` |
| `SchemaTab.svelte` | `schema.listPolicies` | 1366 | `policies` |
| `SchemaTab.svelte` | `schema.setTableComment` | 1651 | `commentTable` |
| `result/+page.svelte` (AI explain) | `api.ai.taskStream(...)` | 167 | **no equivalent exists** — see gap 2.4 |

Action: rename these call sites to the real methods as part of the redesign, not as a
separate cleanup pass — the redesign touches all of these surfaces anyway.

---

## 2. Real capability gaps (API has no matching method at all)

### 2.1 Primary key management

`SchemaTab.svelte` calls a nonexistent `addPrimaryKey`. There is no primary-key-specific
method anywhere in `SchemaApi` or `TablesApi` — no `createPrimaryKey`, no `dropPrimaryKey`,
and `TablesApi`'s remaining shortcut set is import-only (`addImportMissingColumns`,
`createImportTable`, `addPostImportIndexes`).

**Point to note:** confirm with backend whether primary key is meant to be expressed through
`createUniqueConstraint` + `alterColumn` (`not null`), through `alterColumnAtomic`, or
whether a dedicated PK endpoint is planned. Until this is resolved, the Columns/Constraints
section of the Schema tab cannot honestly offer "mark as primary key" as a real action —
it would need to be flagged as backend-pending, not silently wired to the wrong call.

### 2.2 Grants / permissions

No `grant`/`revoke`/`privileges`/table-level-role method exists in `SchemaApi` or `TablesApi`
at all. The only related thing is connection-level `capabilities.privileges.is_read_only`,
which is a connection property, not a table/role grant.

**Point to note:** the plan's "Permissions" schema-tab section cannot be more than a
read-only stub (or omitted) until backend adds a grants API. Don't build UI that implies
GRANT/REVOKE control that doesn't exist.

### 2.3 Migrations scoped to a table

`MigrationsApi` has no `table_name` param anywhere — not on `list`, not on `get`, not on any
conflict/diff method. The closest thing is `schema_name` on `conflictDiff`, which is
schema-level. The migrations list page itself has no per-table filter either (only status
buckets: pending/applied/issues/archived).

**Decision:** ship a frontend-side filter now. Fetch the connection's migrations via
`MigrationsApi.list` and filter client-side by scanning each migration's SQL/diff body for
the table name. This is explicitly an approximation, not a real backend contract mirror —
label it as such in the UI (e.g. "possible matches, based on SQL text scan" rather than an
authoritative table-scoped list), so it doesn't misrepresent capability the backend doesn't
have. Revisit if backend ever adds a real `table_name` filter to `MigrationsApi.list`.

`migration_label` (present in migration types, `types.ts:874,1975,4130,4166`) is the existing
correlation mechanism — every `SchemaApplyModeRequest` mutation can carry a `migration_label`,
and `MigrationResponse` stores it back. This is real and usable today for "user saved this
schema change with label X" round-tripping, and should be surfaced/displayed for any
migration produced from the table workspace, in addition to the string-scan filter above.

### 2.4 AI explain flow calls a nonexistent method

`result/+page.svelte:167` calls `api.ai.taskStream(connId, taskBody, {signal})`, which does
not exist on `AiApi`. Real `AiApi` methods: `status`, `quota`, `generateSqlStream` (SSE),
`explainStream` (SSE, but takes `AiOptimizeRequest`, not `AiTaskRequest`), `optimize`,
`task` (non-streaming, takes `AiTaskRequest`, returns `AiTaskResponse`), `schemaChange`,
`registerSqlMigration`. There is no streaming method that accepts an `AiTaskRequest`
(`task: "table_explain"` etc.) today.

**Point to note:** decide whether `explainStream`'s request shape (`AiOptimizeRequest`) can
be reused/extended to support `table_explain`/`schema_assist` task types, or whether the
redesign's AI-explain feature runs non-streaming through `task()` instead (simpler: one
`ApiResult<AiTaskResponse>`, no SSE plumbing, but loses incremental-token UX). Given "mirror
backend contracts only," the correct move is **non-streaming `task()`** until/unless backend
adds a real streaming variant for `AiTaskRequest`.

---

## 3. Real capability the frontend never calls (available now, zero UI)

Everything below already exists in `SchemaApi`/`TablesApi`/`MigrationsApi` and is callable
today. No backend work needed to surface these — only frontend work.

### 3.1 SchemaApi — never called by any current page

- `snapshot` — full schema snapshot for a connection
- `schemaEpochs` — schema version/epoch history (relevant to `base_schema_epoch` staleness
  checks already built into every mutation via `SchemaApplyModeRequest`)
- `pendingChanges` — list of changes staged but not yet applied (this is the actual backing
  data for "save as migration" / pending state — currently invisible in the UI)
- `projected` / `projectedTable` — projected schema state (post-pending-changes view)
- `constraints` / `constraint` — full constraint listing/detail (currently `SchemaTab`
  derives constraint info from `schema.table()` response only, not this dedicated endpoint)
- `sequences` / `sequence` — sequence listing/detail
- `enums` — enum listing (there's a separate `schema/enums` page but no Schema-tab
  integration for a table's enum-typed columns)
- `renameIndex`, `renameForeignKey`
- `createSequence`, `alterSequence`, `dropSequence`
- `createEnum`, `addEnumValue`, `renameEnumValue`, `dropEnumValue`, `dropEnum`
- `queueEditorDiff` / `editorDiffStatus` — async diff job (used by standalone `schema/diff`
  page, not from a table context)
- `diff`, `diffAgainstSql`, `diffAgainstCalyph` — schema-vs-SQL/backup diffing
- `createDiffMigration` — turn a diff job into a migration
- `exportSchema`, `createSnapshot`
- `autoMigrate` — automatic migration generation
- `historyDiff` — diff between two points in schema history

### 3.2 TablesApi — never called by any current page

- `listLocks` — list all active row locks for a table (lock *acquire/release/renew* exist in
  `DataTab`, but there's no "who else has rows locked right now" view)
- `streamRows`, `bulkUpdateRows`, `initImport`, `importChunk`, `completeImport`, `exportCsv`,
  `exportJson` — these ARE used, but only from the separate `stream/`, `import/`, `export/`
  sub-pages, not from Data tab proper. Worth deciding if those stay separate pages or fold in.
- `addImportMissingColumns` / `createImportTable` / `addPostImportIndexes` — the
  `TablesApi` shortcuts that register the schema changes an import needs through the
  migration registry. Reserved for the CSV/JSON import flow; general visual schema edits
  from the table workspace continue to go through `SchemaApi`. (The former table-scoped
  shortcuts — `addColumn` / `addIndex` / `addUniqueConstraint` / `addPolicy` — were
  deleted once the backend contract confirmed only the import trio exists.)
- `setSensitiveColumns` / `getSensitiveColumns` — PII/sensitive-column marking.
  Surfaced on the Columns schema tab. GET is called once per (connection,
  table) to render a SENSITIVE chip in each row header for every viewer. The
  configuration entry point is a "Sensitive columns" button in the section
  header, rendered only for workspace owners/admins (viewers and editors don't
  see it); clicking opens a modal listing every column of the table with a
  checkbox each. Save PUTs the full new column list. The 403 the server
  returns for viewer/editor calls is still handled defensively as a fallback
  toast.

### 3.3 MigrationsApi — largely unused from a table context (expected, but worth listing)

Available and already used somewhere in the app: `list`, `get`, `create`, `apply`, `approve`
flows, etc. (full migrations feature). None of it is wired into a table page today. The
Schema tab's "Activity / Migrations" section reuses these existing list/get/status methods,
filtered client-side per the 2.3 decision above.

---

## 4. Locked decisions (redesign scope)

1. **Route structure:** each Schema section gets its own sub-route under
   `tables/[tableName]/schema/*` (Overview, Columns, Relationships, Constraints, Indexes,
   Policies, Permissions, Activity, Settings) — deep-linkable, own load function per section.
   Not a single page with client-side tab state.
2. **Primary key management (2.1) and Permissions/grants (2.2):** both ship as read-only
   placeholder sections. Navigation entries exist and are visible; content shows current
   state where readable (e.g. current PK from `schema.table()`) plus an explicit
   "not yet supported by backend" notice. No write UI implying capability that isn't real.
3. **Table-scoped migrations (2.3):** client-side string-match filter over
   `MigrationsApi.list`, explicitly labeled as an approximation in the UI.
4. **AI explain (2.4):** implemented now, not deferred. Given the mirror-only constraint,
   it runs through `AiApi.task()` (non-streaming) rather than the nonexistent `taskStream`,
   until backend adds a real streaming contract for `AiTaskRequest`. The broken
   `result/+page.svelte` call site gets fixed as part of this.

## 5. Summary: what this means for the redesign

1. **Fix broken call sites first** (section 1, including 2.4's AI call) — these are
   correctness bugs, not design decisions, and every Schema-tab section touches at least one.
2. **Primary key and grants ship as honest read-only placeholders** (2.1, 2.2) — no UI implies
   write capability the backend doesn't expose.
3. **Table-scoped migrations ship as a labeled approximation** (2.3) — client-side filtering,
   not a real backend contract, and the UI must say so.
4. **Real, callable-today capability is being left on the table** (section 3) — pending
   changes/projected state, constraint/sequence/enum detail endpoints, lock visibility,
   sensitive-column marking, and the diff/snapshot/auto-migrate family. The redesign should
   deliberately route through these instead of re-deriving equivalent data from
   `schema.table()` alone, which is what `SchemaTab.svelte` mostly does today.
