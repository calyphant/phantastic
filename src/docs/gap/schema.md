# connections/[connectionId]/schema/* — API alignment notes

Scope: `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/schema/*`
(the connection-level schema pages — table list, enums, diff, export, history-diff —
as distinct from the per-table `tables/[tableName]/schema/*` workspace covered by the
other gap doc in this file). Ground truth is `src/lib/api/engine/schema.ts`,
`src/lib/api/types.ts`, and `src/docs/api/schema-intelligence.md` /
`schema-editor.md`. All pages here were prototype-era and called methods that no
longer exist (or never existed) on `SchemaApi`.

## Fixed: broken call sites

| Page | Broken call | Real method / fix |
| --- | --- | --- |
| `schema/+page.svelte` | `api.engine.schema.listTables(connId, schemaName)` | `SchemaApi.tables(connId, { schema_name })` — note `SchemaApi` uses `.tables()`, not `.listTables()` (that name belongs to `TablesApi`) |
| `schema/enums/+page.svelte` | `api.engine.schema.listEnums(connId, "public")` | `SchemaApi.enums(connId, { schema_name: "public" })` |
| `schema/enums/+page.svelte` | `api.engine.schema.validateEnumValuePosition(...)` | No such method exists anywhere on `SchemaApi`. Replaced with an inline check (can't set both `before` and `after`) — the backend rejects invalid position combos anyway via the mutation call. |
| `schema/diff/+page.svelte` | `api.engine.schema.diffStatus(id)` | No such method. Real polling method for async diff jobs is `editorDiffStatus(jobId)`, which returns `SchemaEditorDiffJobResponse` (`status: "pending"\|"running"\|"completed"\|"failed"`, `result: { tables_added, tables_removed, tables_modified }`) — a different, coarser shape than `SchemaDiffResponse`. |
| `schema/diff/+page.svelte` | Treated `schema.diff(...)` as returning a job (`job_id`/polled via `diffStatus`) | `SchemaApi.diff(connectionId, body)` is **synchronous** — it returns `SchemaDiffResponse` directly, no job/poll involved. Only `diffAgainstSql` and `diffAgainstCalyph` are async jobs (return `SchemaDiffJobResponse`/`SchemaEditorDiffJobResponse` with a `job_id`, poll via `editorDiffStatus`). |
| `schema/diff/+page.svelte` | `diffAgainstCalyph(connId, someFormData)` | Real signature takes a typed params object `{ backup_file: Blob, live_label?, calyph_label?, schema_name? }` — the method builds the `FormData` internally. Page was constructing its own `FormData` and passing it as the whole argument. |
| `schema/diff/+page.svelte`, `schema/history-diff/+page.svelte` | Change classification assumed loose `kind` values (`"add"`, `"drop"`, `"alter"`, `"create"`, `"delete"`, `"modify"`, `"rename"`) | Real `SchemaChangeKind` is a fixed union always shaped `"<object>_<verb>"` (e.g. `table_added`, `column_dropped`, `column_type_changed`, `foreign_key_modified`). Rewrote classification to check the verb suffix (`_added` / `_dropped` / else "modified") instead of matching literal strings that don't exist in the type. |
| `schema/export/+page.svelte` | `analyzeSchemaExport(...)`, `downloadBlob(...)` | Neither exists anywhere in `src/lib/api`. Per `src/docs/api/schema-intelligence.md` (`GET /{connection_id}/export`), the export endpoint streams a raw `application/sql` file with stats in `X-Export-Stats-*` headers — it does **not** return JSON. Rewrote the page to read headers directly and build the download from `response.blob()`. |
| `schema/history-diff/+page.svelte` | `import type { Migration } from "#lib/api/index.ts"` | No `Migration` type is exported — only `MigrationResponse`. Field names the page already used (`applied`, `order_index`, `label`, `version`, `applied_at`, `created_at`) all exist on `MigrationResponse`, so this was a naming-only bug. |
| `schema/history-diff/+page.svelte` | Hand-rolled `DiffResult` type duplicating `SchemaHistoryDiffResponse` with wrong nullability (`from_version`/`to_version`/`down_sql` typed as non-null `string`) | Replaced with `SchemaHistoryDiffResponse` directly; `fmtVersion` now handles `null`. |

## API-layer bug fixed (not just a page bug)

**`SchemaApi.exportSchema`** (`src/lib/api/engine/schema.ts`) was calling
`this.client.request<string>(...)`, which always calls `response.json()` under the
hood (`ApiClient.request` → `readJson`). Per the documented contract, the export
endpoint returns `Content-Type: application/sql`, so `readJson` silently returns
`undefined` for every call — the method could never have returned usable SQL text.
Fixed to use a raw `fetch` (mirroring `TablesApi.exportCsv`/`exportJson`'s `.raw()`
pattern), returning a plain `Response` so callers can use `.blob()`/`.text()` and
read `X-Export-Stats-*` / `Content-Disposition` headers, per
`src/docs/api/schema-intelligence.md`. No other call site used this method.

## Real capability gaps (API genuinely has no matching method)

Carried over from the shared gap analysis (`SchemaTab.svelte` section above) —
still true for these pages:

- **Primary key management** — no `addPrimaryKey`/`createPrimaryKey`-equivalent
  surfaced in any of these connection-level pages either. N/A here since none of
  these pages edit PK; noted for completeness.
- **Grants/permissions** — `SchemaApi.grants(connId, tableName)` exists and is
  real, but nothing in `schema/+page.svelte` or elsewhere at this route level
  surfaces it. Not required for this pass (table list + enums + diff + export +
  history-diff), but worth flagging: a connection-wide grants/permissions view
  has zero UI today.
- **Table-scoped migration filtering** — `history-diff` reads the full migration
  list (`MigrationsApi.list`) and lets the user pick any two `order_index` values;
  there's no table-scoping concern here since it's a schema-wide (not per-table)
  diff, so this gap doesn't apply to this route.

## Implemented: previously-unsurfaced capability (now wired into `schema/+page.svelte`)

These three were flagged as "real capability, zero UI" and have now been added to
the connection-level schema page:

- **Pending changes + projection banner** — `tables()` already returns
  `pending_schema_changes: SchemaPendingMigrationSummary[]` and
  `projection_banner: SchemaProjectionBanner | null` inline on
  `SchemaTableListResponse`; the page previously discarded both. Now rendered as a
  banner above the filter bar (change labels as chips, capped at 5 + "N more").
  No extra API call needed — this was pure frontend wiring.
- **Schema epoch chip** — `SchemaApi.schemaEpochs(connId, { schema_name })` is
  called on mount and whenever the schema selector changes; `schema_epoch` is
  shown as a small mono chip next to the schema name. Informational only — no
  `base_schema_epoch` is passed, so `projected_stale_schema_decision` is never
  requested (nothing on this page performs a DDL mutation that would need
  staleness checking).
- **Capture snapshot** — `SchemaApi.createSnapshot(connId, { schema_name })` is
  wired to a "Snapshot" button in the header. Result (`table_count`,
  `redis_available`, `snapshot_id`) is shown in a banner. This is deliberately a
  one-shot informational action, **not** wired into an edit/auto-migrate flow —
  `SchemaApi.autoMigrate()` requires a `snapshot_id` captured immediately before a
  round of schema edits, and there is no schema-editing UI at this route (editing
  happens in the `tables/[tableName]/schema` workspace, out of scope here). If an
  auto-migrate flow is added later, this button's `snapshot_id` could feed it, but
  as of this pass no consumer exists.

### Resolved: docs vs. `types.ts` shape mismatch

While implementing the epoch chip and pending-changes banner, the declared types
in `src/lib/api/types.ts` were found to be a strict subset of what
`src/docs/api/schema-editor.md` documents for the same endpoints. This doc is the
source of truth between the two, so `types.ts` was corrected to match:

- `SchemaEpochsResponse` — added the required `table_epoch: number` field
  (present in both example responses in the doc, with or without
  `base_schema_epoch`). `projected_stale_schema_decision` is now optional
  (absent, not `null`, when `base_schema_epoch` isn't passed — matches the "without"
  example exactly).
- `SchemaProjectedStaleDecision` — added `contract`, `stale_relative_to_live`,
  `valid_against_pending_projection`, `projection_complete`,
  `projection_confidence` (`"full" | "partial"`, per the doc's own explicit
  statement for this field — not the unrelated `"full" | "partial" | "low"` used
  by `SchemaProjectedResponse` elsewhere), and `decision`.
- `SchemaPendingMigrationSummary` — renamed `id` → `migration_id` to match the
  doc, and added `risk_level` (typed `string | null`, not the stricter
  `MigrationRiskLevel` union — the same field name appears across
  `schema-editor.md`/`migrations.md` with inconsistent values like `"safe"`,
  `"normal"`, `"destructive"`, `"risky"`, `"security_sensitive"`, so no single
  closed enum is actually authoritative here), `affected_objects`
  (`MigrationAffectedObject[]`, reusing the existing migrations type),
  `source_domain`, `source_action`, `conflicts` (`unknown[] | null` — the doc
  gives no shape beyond `null`/`[]`), `conflict_severity`, `conflict_options`,
  `conflict_codes`.

Downstream fixes for the `id` → `migration_id` rename:

- `schema/+page.svelte` — pending-changes banner keyed/displayed by
  `change.migration_id`; also now shows `change.risk_level` as a small badge per
  the doc's stated frontend behavior ("Show pending change count and risk level
  badges").
- `tables/[tableName]/schema/overview/+page.svelte` — same rename applied to its
  pending-changes list.

`svelte-check` passes clean on both files and on `schema/enums`, `schema/diff`,
`schema/export`, `schema/history-diff` (the rest of this gap doc's scope).
