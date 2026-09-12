<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/import/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount, onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import { schemaEpoch } from "$lib/stores/schema-epoch.svelte";
  import type {
    ApiFailure,
    TableColumnDefinition,
    TablePostImportIndex,
    TableRow,
    TableSchemaShortcutBaseRequest,
    SchemaSqlPreviewResponse,
  } from "$lib/api";
  import {
    dispatchTableImportSchemaChange,
    toTableImportInitViewModel,
    type TableImportBlocker,
    type TableImportInitViewModel,
    type TableImportSchemaChange,
  } from "$lib/utils/table-import-init";
  import Modal from "$lib/components/ui/Modal.svelte";
  import {
    createSchemaMutationFlow,
    handleSchemaMutationFailure,
    type SchemaMutationMode,
  } from "$lib/stores/schema-mutation.svelte";
  import {
    addSchemaLifecycleListeners,
    removeSchemaLifecycleListeners,
    shouldRefreshSchemaFromLifecycle,
    lifecycleMatchesConnection,
    wasSelfInitiatedSchemaChange,
  } from "$lib/utils/schema-lifecycle";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  // Reuses the three-way preview / apply-now / save-as-migration flow that
  // the schema editor uses for every DDL. Migration governance and confirm
  // tokens travel through the same mutationOptions / showSqlPreview helpers
  // as the /schema/* pages so users see one consistent flow, not two.
  const mutation = createSchemaMutationFlow();

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const tableName = $derived($page.params.tableName);
  const schemaName = $derived($page.url.searchParams.get("schema") ?? "public");

  // ── State ──
  type ImportPhase = "idle" | "parsing" | "mapping" | "importing" | "done" | "error";

  let phase = $state<ImportPhase>("idle");
  let dragOver = $state(false);
  let fileInput = $state<HTMLInputElement | undefined>(undefined);
  let selectedFile = $state<File | null>(null);

  // Parsed data
  let parsedHeaders = $state<string[]>([]);
  let parsedRows = $state<string[][]>([]);
  let totalRowCount = $state(0);
  let parseError = $state("");
  let hasHeader = $state(true);

  // Column mapping: parsedHeader → dbColumn (null = skip)
  let columnMap = $state<Record<string, string | null>>({});
  let dbColumns = $state<string[]>([]);
  let loadingColumns = $state(false);

  // Per-column overrides layered on top of the inferred defaults. Keyed by
  // the target DB column name (columnMap value). Anything set here wins over
  // the inferred data_type / nullable. Unset fields keep the inferrer's guess
  // or stay absent from the request, matching tables.md ColumnDefinition
  // where every field except name/data_type is optional.
  type TableColumnOverride = {
    data_type?: string;
    nullable?: boolean;
    default?: string | null;
    primary_key?: boolean;
    unique?: boolean;
    comment?: string | null;
    vector_dimensions?: number | null;
  };
  let columnOverrides = $state<Record<string, TableColumnOverride>>({});

  function overrideFor(dbCol: string): TableColumnOverride {
    return columnOverrides[dbCol] ?? {};
  }

  function setOverride<K extends keyof TableColumnOverride>(
    dbCol: string,
    key: K,
    value: TableColumnOverride[K] | undefined
  ): void {
    const next = { ...(columnOverrides[dbCol] ?? {}) } as TableColumnOverride;
    if (value === undefined || value === "" || value === null) {
      delete next[key];
    } else {
      next[key] = value;
    }
    columnOverrides = { ...columnOverrides, [dbCol]: next };
  }

  // Import progress
  let importSessionId = $state<string | null>(null);
  let chunkSize = $state(5000);
  let chunksTotal = $state(0);
  let chunksDone = $state(0);
  let rowsInserted = $state(0);
  let importError = $state("");
  let aborted = $state(false);
  let abortController = $state<AbortController | null>(null);

  // Schema-changes handshake (init returns status:"schema_changes_required"
  // when the target table is missing or missing columns). The whole state
  // lives on the derived view model -- required/optional lists, blockers,
  // and the "can we send chunks yet?" capability. Storing the raw response
  // in the page would duplicate what the domain layer already computes.
  let initViewModel = $state<TableImportInitViewModel | null>(null);
  let schemaChangesConfirming = $state(false);
  let schemaChangesBlockers = $state<TableImportBlocker[]>([]);
  let confirmToken = $state<string | null>(null);

  // Optional post-import indexes queued from the mapping section's picker.
  // The array is passed as `post_import_indexes` on init so the backend can
  // register them upfront, then re-sent through the shortcut route after the
  // rows finish streaming.
  let postImportIndexes = $state<TablePostImportIndex[]>([]);
  let postIndexError = $state("");

  // Picker inputs for adding one new index to the queue.
  const INDEX_METHODS = ["btree", "hash", "gin", "gist", "brin", "ivfflat", "hnsw"] as const;
  type IndexMethod = (typeof INDEX_METHODS)[number];
  let newIndexColumns = $state<string[]>([]);
  let newIndexUnique = $state(false);
  let newIndexName = $state("");
  let newIndexMethod = $state<IndexMethod>("btree");
  let newIndexPredicate = $state("");
  let newIndexConcurrently = $state(false);
  let newIndexVectorLists = $state<number | null>(null);
  let newIndexVectorM = $state<number | null>(null);
  let newIndexVectorEfConstruction = $state<number | null>(null);

  // Applied to a `create_table` shortcut when the queue reaches one. Emits
  // `CREATE TABLE IF NOT EXISTS` for idempotent re-imports.
  let createTableIfNotExists = $state(false);

  // Mid-import schema break can rewind to the review flow; when the user
  // resumes, chunking picks up from this index so nothing is double-sent.
  let resumeChunkIndex = $state(0);

  const CHUNK_SIZE = 5000;
  const CHUNK_MAX_RETRIES = 2;
  const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

  function isIndexNameValid(name: string): boolean {
    return IDENT_RE.test(name);
  }

  function canAddIndex(): boolean {
    return newIndexColumns.length > 0 && isIndexNameValid(newIndexName);
  }

  function addQueuedIndex(): void {
    if (!canAddIndex()) return;
    const trimmedPredicate = newIndexPredicate.trim();
    const next: TablePostImportIndex = {
      name: newIndexName,
      columns: [...newIndexColumns],
      unique: newIndexUnique,
      method: newIndexMethod,
    };
    if (trimmedPredicate) next.predicate = trimmedPredicate;
    if (newIndexConcurrently) next.concurrently = true;
    if (newIndexMethod === "ivfflat" && newIndexVectorLists != null) {
      next.vector_lists = newIndexVectorLists;
    }
    if (newIndexMethod === "hnsw") {
      if (newIndexVectorM != null) next.vector_m = newIndexVectorM;
      if (newIndexVectorEfConstruction != null) {
        next.vector_ef_construction = newIndexVectorEfConstruction;
      }
    }
    postImportIndexes = [...postImportIndexes, next];
    newIndexColumns = [];
    newIndexUnique = false;
    newIndexName = "";
    newIndexMethod = "btree";
    newIndexPredicate = "";
    newIndexConcurrently = false;
    newIndexVectorLists = null;
    newIndexVectorM = null;
    newIndexVectorEfConstruction = null;
  }

  function removeQueuedIndex(i: number): void {
    postImportIndexes = postImportIndexes.filter((_, idx) => idx !== i);
  }

  function toggleNewIndexColumn(col: string): void {
    newIndexColumns = newIndexColumns.includes(col)
      ? newIndexColumns.filter((c) => c !== col)
      : [...newIndexColumns, col];
  }

  // Names of columns eligible for a post-import index: the mapped set (either
  // the DB's existing columns or the ones the user is about to add).
  const indexableColumns = $derived(Object.values(columnMap).filter((v): v is string => !!v));

  function scopedErrorMessage(status: number | undefined, fallback: string): string {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    return scoped?.message ?? fallback;
  }

  // ── Load DB columns ──
  async function loadDbColumns() {
    if (!connId || !tableName) return;
    loadingColumns = true;
    try {
      // Use schema API to get column names
      const r = await api.engine.schema.table(connId, tableName, { schema_name: schemaName });
      if (r.ok) {
        dbColumns = r.data.columns.map((c) => c.name);
      } else {
        // Fall back to /pk, which returns the column list without a row scan.
        const r2 = await api.engine.tables.getPrimaryKey(connId, tableName, schemaName);
        if (r2.ok) dbColumns = r2.data.columns;
      }
    } catch {
      // silent — user can type column names
    } finally {
      loadingColumns = false;
    }
  }

  // ── File handling ──
  function handleDrop(e: DragEvent) {
    e.preventDefault();
    dragOver = false;
    const file = e.dataTransfer?.files[0];
    if (file) processFile(file);
  }

  function handleFileSelect(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) processFile(file);
  }

  async function processFile(file: File) {
    selectedFile = file;
    phase = "parsing";
    parseError = "";
    parsedHeaders = [];
    parsedRows = [];

    const ext = file.name.split(".").pop()?.toLowerCase();
    if (!ext || !["csv", "tsv", "xlsx", "xls"].includes(ext)) {
      parseError = "Only CSV, TSV, XLSX, and XLS files are supported.";
      phase = "idle";
      return;
    }

    try {
      if (ext === "csv" || ext === "tsv") {
        await parseCSV(file, ext === "tsv" ? "\t" : ",");
      } else {
        await parseExcel(file);
      }
    } catch (err) {
      parseError = err instanceof Error ? err.message : "Parsing failed.";
      phase = "idle";
    }
  }

  async function parseCSV(file: File, delimiter: string) {
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length === 0) throw new Error("File is empty.");

    const parse = (line: string) => {
      const result: string[] = [];
      let cur = "";
      let inQ = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === '"') {
          if (inQ && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else inQ = !inQ;
        } else if (c === delimiter && !inQ) {
          result.push(cur.trim());
          cur = "";
        } else {
          cur += c;
        }
      }
      result.push(cur.trim());
      return result;
    };

    const allRows = lines.map(parse);
    if (hasHeader) {
      parsedHeaders = allRows[0];
      parsedRows = allRows.slice(1).filter((r) => r.some((c) => c !== ""));
    } else {
      // Generate generic column names when there is no header row
      parsedHeaders = allRows[0].map((_, i) => `column_${i + 1}`);
      parsedRows = allRows.filter((r) => r.some((c) => c !== ""));
    }
    totalRowCount = parsedRows.length;

    initColumnMap();
    phase = "mapping";
  }

  async function parseExcel(file: File) {
    // Dynamically import SheetJS
    const XLSX = await import("xlsx").catch(() => null);
    if (!XLSX) throw new Error("Excel parsing library not available. Try CSV export instead.");

    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const data: string[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });

    if (data.length === 0) throw new Error("Sheet is empty.");
    if (hasHeader) {
      parsedHeaders = (data[0] as unknown[]).map(String);
      parsedRows = data
        .slice(1)
        .map((r) => (r as unknown[]).map(String))
        .filter((r) => r.some((c) => c !== ""));
    } else {
      // Generate generic column names when there is no header row
      parsedHeaders = (data[0] as unknown[]).map((_, i) => `column_${i + 1}`);
      parsedRows = data
        .map((r) => (r as unknown[]).map(String))
        .filter((r) => r.some((c) => c !== ""));
    }
    totalRowCount = parsedRows.length;

    initColumnMap();
    phase = "mapping";
  }

  function initColumnMap() {
    const map: Record<string, string | null> = {};
    parsedHeaders.forEach((h) => {
      // Try to auto-match by name (case-insensitive)
      const match = dbColumns.find((c) => c.toLowerCase() === h.toLowerCase());
      map[h] = match ?? null;
    });
    columnMap = map;
  }

  // ── Column type inference for the schema-changes handshake ──
  // The backend needs column_definitions when the target table (or a column) is
  // missing — the doc says: "requires column_definitions to register a create_table /
  // add_missing_columns migration." Sniff a sample of parsed values to pick a type.
  function inferType(sample: string[]): string {
    if (sample.length === 0) return "text";
    if (sample.every((v) => /^-?\d+$/.test(v))) return "bigint";
    if (sample.every((v) => /^-?\d+(\.\d+)?$/.test(v))) return "numeric";
    if (sample.every((v) => /^(true|false|t|f|yes|no|y|n)$/i.test(v))) return "boolean";
    if (sample.every((v) => !Number.isNaN(Date.parse(v)))) return "timestamptz";
    return "text";
  }

  function inferColumnDefinitions(): TableColumnDefinition[] {
    const defs: TableColumnDefinition[] = [];
    for (const [inputHeader, dbCol] of Object.entries(columnMap)) {
      if (!dbCol) continue;
      const idx = parsedHeaders.indexOf(inputHeader);
      if (idx < 0) continue;
      const sample = parsedRows
        .slice(0, 200)
        .map((r) => r[idx])
        .filter((v) => v !== "" && v != null);
      const inferred: TableColumnDefinition = {
        name: dbCol,
        data_type: inferType(sample),
        nullable: true,
      };
      const override = columnOverrides[dbCol];
      defs.push(override ? { ...inferred, ...override } : inferred);
    }
    return defs;
  }

  // Always release the concurrent-import slot, whether the run finished, aborted, or errored.
  async function settleImportSession() {
    if (!importSessionId) return;
    const id = importSessionId;
    importSessionId = null;
    try {
      await api.engine.tables.completeImport(connId, { import_session_id: id });
    } catch {
      /* best-effort — the 1h TTL will eventually clear it */
    }
  }

  // ── Start import ──
  async function startImport(opts: { confirmed?: boolean } = {}) {
    if (!connId || !tableName) {
      toast.error("Missing connection or table information.");
      return;
    }

    const mappedColumns = Object.entries(columnMap)
      .filter(([, v]) => v !== null)
      .map(([k]) => k);

    if (mappedColumns.length === 0) {
      toast.error("Map at least one column before importing.");
      return;
    }

    const dbCols = mappedColumns.map((h) => columnMap[h]!);

    phase = "importing";
    aborted = false;
    abortController = new AbortController();
    importError = "";
    rowsInserted = 0;
    chunksDone = 0;
    initViewModel = null;
    schemaChangesBlockers = [];
    postIndexError = "";

    const seedEpoch = schemaEpoch.epochFor(connId);
    const initResult = await api.engine.tables.initImport(connId, {
      table_name: tableName,
      schema_name: schemaName,
      columns: dbCols,
      total_expected_rows: totalRowCount,
      column_definitions: inferColumnDefinitions(),
      ...(postImportIndexes.length > 0 ? { post_import_indexes: postImportIndexes } : {}),
      ...(seedEpoch !== undefined ? { base_schema_epoch: seedEpoch } : {}),
      ...(opts.confirmed ? { confirmed: true } : {}),
      ...(confirmToken ? { confirm_token: confirmToken } : {}),
    });

    if (!initResult.ok) {
      importError = scopedErrorMessage(
        initResult.meta.status,
        initResult.error.error ?? "Failed to start import session."
      );
      phase = "error";
      return;
    }

    // Derive the semantic capability view. The page never reads init's raw
    // fields past this line -- `canSendImportChunks`, `hasSchemaChangesRequired`
    // and the typed `blockers[]` are the source of truth from here on.
    const vm = toTableImportInitViewModel(initResult.data);
    initViewModel = vm;

    if (vm.hasSchemaChangesRequired) {
      // The schema-changes modal is rendered off the view model; go back to
      // the mapping phase so it overlays the mapping UI rather than the
      // in-flight progress card.
      phase = "mapping";
      return;
    }

    if (!vm.canSendImportChunks) {
      // Any other reason we can't stream (unknown backend status, missing
      // session id) -- surface the first structured blocker instead of a
      // raw HTTP-shaped message.
      importError =
        vm.blockers[0]?.message ?? vm.message ?? "Import init blocked for an unknown reason.";
      phase = "error";
      return;
    }

    // canSendImportChunks guarantees a non-null session id, so no `!` needed
    // at the boundary -- the domain type carries the invariant.
    importSessionId = vm.sessionId;
    chunkSize = vm.chunkSizeLimit || CHUNK_SIZE;
    confirmToken = null;

    // Build chunks using the server-provided chunk size
    const effectiveChunkSize = chunkSize ?? CHUNK_SIZE;
    const chunks: TableRow[][] = [];
    for (let i = 0; i < parsedRows.length; i += effectiveChunkSize) {
      const slice = parsedRows.slice(i, i + effectiveChunkSize);
      chunks.push(
        slice.map((row) => {
          const obj: TableRow = {};
          parsedHeaders.forEach((h, hi) => {
            const dbCol = columnMap[h];
            if (dbCol) obj[dbCol] = row[hi] === "" ? null : row[hi];
          });
          return obj;
        })
      );
    }
    chunksTotal = chunks.length;

    // Stream chunks with abort wiring and one bounded retry on 429/500.
    // If a prior mid-import IMPORT_SCHEMA_NOT_READY rewind captured
    // resumeChunkIndex, start there instead of 0 so we don't double-insert
    // chunks the backend already accepted.
    const startAt = resumeChunkIndex;
    if (startAt > 0) {
      chunksDone = startAt;
      resumeChunkIndex = 0;
    }
    for (let i = startAt; i < chunks.length; i++) {
      if (aborted || abortController.signal.aborted) break;
      const failure = await sendChunk(chunks[i], i, abortController.signal);
      if (failure) {
        importError = failure;
        phase = "error";
        await settleImportSession();
        return;
      }
      chunksDone = i + 1;
    }

    if (aborted) {
      await settleImportSession();
      return;
    }

    // Finalize the server-side import session.
    const done = await api.engine.tables.completeImport(connId, {
      import_session_id: importSessionId!,
    });
    importSessionId = null;
    if (!done.ok) {
      importError = scopedErrorMessage(
        done.meta.status,
        done.error.error ?? "Failed to finalize import."
      );
      phase = "error";
      return;
    }

    // Doc: post-import indexes are the "add indexes after import completes"
    // shortcut. Fire the /import/schema/add-post-import-indexes route with
    // apply_mode:"now" + confirmed:true against the populated table. A failure
    // here doesn't undo the imported rows, so it lands on "done" with a
    // warning rather than flipping the whole run to "error".
    if (postImportIndexes.length > 0) {
      const idxEpoch = schemaEpoch.epochFor(connId);
      const idxResult = await api.engine.tables.addPostImportIndexes(connId, {
        table_name: tableName,
        indexes: postImportIndexes,
        schema_name: schemaName,
        apply_mode: "now",
        confirmed: true,
        ...(idxEpoch !== undefined ? { base_schema_epoch: idxEpoch } : {}),
      });
      if (!idxResult.ok) {
        postIndexError = scopedErrorMessage(
          idxResult.meta.status,
          idxResult.error.error ?? "Failed to create post-import indexes."
        );
      }
    }

    phase = "done";
    toast.success(
      "Import complete",
      `${rowsInserted.toLocaleString()} rows imported into ${tableName}.`
    );
  }

  // Sends one chunk. Returns null on success, or an error string on hard failure.
  // 429 (rate-limited) and 500 (transient DB failure) get one bounded retry with backoff.
  async function sendChunk(
    chunk: TableRow[],
    index: number,
    signal: AbortSignal
  ): Promise<string | null> {
    for (let attempt = 0; attempt <= CHUNK_MAX_RETRIES; attempt++) {
      const result = await api.engine.tables.importChunk(
        connId,
        { import_session_id: importSessionId!, chunk_index: index, rows: chunk },
        signal
      );
      if (result.ok) {
        rowsInserted += result.data.inserted;
        return null;
      }
      if (signal.aborted) return "Import cancelled.";

      const status = result.meta.status;
      if (status === 402) {
        return "Row limit reached on your current plan. Upgrade to import more rows.";
      }
      if (status === 403)
        return "This import session belongs to a different workspace or connection.";
      if (status === 404) return "This import session expired. Please start the import again.";
      if (status === 409) {
        // Doc: 409 = FK violation OR IMPORT_SCHEMA_NOT_READY (schema migrations still pending).
        const code = extractCode(result);
        if (code === "IMPORT_SCHEMA_NOT_READY") {
          // A pending migration surfaced mid-import (a governed connection
          // where a required change was saved as a migration and hasn't
          // been applied yet, or a concurrent DDL). Free the current
          // session, transition back to schema-review, and let the shared
          // flow resolve the queue before the user retries the import.
          resumeChunkIndex = index;
          void settleImportSession();
          void reenterSchemaReview();
          return "Schema migrations are still applying. Resolve them and start the import again.";
        }
        return classifyFkMessage(result, index);
      }
      if ((status === 429 || status === 500) && attempt < CHUNK_MAX_RETRIES) {
        // Chunk 429 is the plain per-endpoint rate limit — back off and retry, don't abort.
        await sleep(500 * Math.pow(2, attempt));
        continue;
      }
      if (status === 429) {
        return "This import is being throttled. Try again in a minute.";
      }
      return scopedErrorMessage(status, result.error.error ?? "Chunk upload failed.");
    }
    return "Chunk upload failed after retries.";
  }

  function extractCode(failure: ApiFailure): string | null {
    const detail = failure.error.detail;
    if (detail && typeof detail === "object" && "code" in detail && typeof detail.code === "string")
      return detail.code;
    return failure.error.code ?? null;
  }

  function classifyFkMessage(failure: ApiFailure, chunkIndex: number): string {
    const detail = failure.error.detail;
    if (detail && typeof detail === "object") {
      const constraint =
        "constraint" in detail && typeof detail.constraint === "string" ? detail.constraint : null;
      const column = "column" in detail && typeof detail.column === "string" ? detail.column : null;
      if (constraint || column) {
        return `Chunk ${chunkIndex + 1}: foreign key violation${column ? ` on column "${column}"` : ""}${constraint ? ` (${constraint})` : ""}.`;
      }
    }
    return `Chunk ${chunkIndex + 1}: foreign key violation.`;
  }

  function sleep(ms: number) {
    return new Promise<void>((r) => setTimeout(r, ms));
  }

  // Walk the blocking required-schema-changes list one at a time. For each
  // one, open the shared three-way choice modal (Preview / Apply now / Save
  // as migration) so users on governed connections aren't forced into
  // apply-now. The dispatch helper handles kind→endpoint routing; this loop
  // just sequences the choices, threads apply_mode + confirm token through
  // mutationOptions, and re-enters init once every blocking change lands.
  //
  // "Save as migration" pauses the import: a pending migration means the
  // table (or the missing columns) still isn't there, so we surface the
  // migrations link and let the user resume from the mapping phase once the
  // pending migration is applied elsewhere.
  async function confirmSchemaChanges() {
    if (!connId || !tableName) return;
    const vm = initViewModel;
    if (!vm) return;

    const blocking = vm.requiredSchemaChanges.filter((c) => c.blocking);
    if (blocking.length === 0) {
      initViewModel = null;
      schemaChangesBlockers = [];
      await startImport();
      return;
    }

    schemaChangesConfirming = true;
    schemaChangesBlockers = [];
    // Kick off with the first blocking change; each one advances the queue
    // through the choice modal.
    openSchemaChangeChoice(blocking, 0);
  }

  function openSchemaChangeChoice(
    queue: TableImportSchemaChange[],
    i: number,
    confirmTokenValue?: string | null
  ): void {
    const change = queue[i];
    if (!change) {
      // Every blocking change applied — re-init to pick up the new schema.
      initViewModel = null;
      schemaChangesConfirming = false;
      void startImport();
      return;
    }
    const label = change.label || describeChange(change);
    mutation.openSchemaOperationChoice({
      title: `${describeChangeTitle(change)} (${i + 1} of ${queue.length})`,
      message: `${label} Preview the generated SQL, apply it now, or save it as a migration to apply later.`,
      preview: () => runSchemaChange(queue, i, "preview", null, confirmTokenValue),
      apply: () => runSchemaChange(queue, i, "apply", null, confirmTokenValue),
      saveMigration: (migrationLabel) =>
        runSchemaChange(queue, i, "migration", migrationLabel, confirmTokenValue),
    });
  }

  function describeChange(change: TableImportSchemaChange): string {
    if (change.kind === "create_table") return "The target table doesn't exist.";
    if (change.kind === "add_missing_columns")
      return "Some columns are missing on the target table.";
    if (change.kind === "add_post_import_indexes") return "Post-import indexes must be created.";
    return `Backend requested a ${change.rawKind} migration.`;
  }

  function describeChangeTitle(change: TableImportSchemaChange): string {
    if (change.kind === "create_table") return "Create table";
    if (change.kind === "add_missing_columns") return "Add missing columns";
    if (change.kind === "add_post_import_indexes") return "Add indexes";
    return change.rawKind;
  }

  async function runSchemaChange(
    queue: TableImportSchemaChange[],
    i: number,
    mode: SchemaMutationMode,
    migrationLabel: string | null,
    confirmTokenValue?: string | null
  ): Promise<void> {
    if (!connId || !tableName) return;
    const change = queue[i];
    const target = { tableName, schemaName };
    const columnDefinitions = inferColumnDefinitions();
    const dispatchApi = {
      createImportTable: (body: Parameters<typeof api.engine.tables.createImportTable>[1]) =>
        api.engine.tables.createImportTable(connId, body),
      addImportMissingColumns: (
        body: Parameters<typeof api.engine.tables.addImportMissingColumns>[1]
      ) => api.engine.tables.addImportMissingColumns(connId, body),
      addPostImportIndexes: (body: Parameters<typeof api.engine.tables.addPostImportIndexes>[1]) =>
        api.engine.tables.addPostImportIndexes(connId, body),
    };
    // tables.md § "Import schema migrations" does not accept migration_label
    // on these three shortcuts, so drop the field the shared schema-editor
    // helper adds for the /schema/* routes.
    const { dry_run, apply_mode } = mutation.mutationOptions(mode, migrationLabel);
    const seedEpoch = schemaEpoch.epochFor(connId);
    const options: TableSchemaShortcutBaseRequest = {
      ...(dry_run !== undefined ? { dry_run } : {}),
      ...(apply_mode === "now" || apply_mode === "pending" ? { apply_mode } : {}),
      ...(seedEpoch !== undefined ? { base_schema_epoch: seedEpoch } : {}),
      ...(confirmTokenValue
        ? { confirm_token: confirmTokenValue, confirmed: mode === "apply" }
        : {}),
    };
    const result = await dispatchTableImportSchemaChange(
      {
        change,
        target,
        columnDefinitions,
        postImportIndexes,
        options,
        ifNotExists: createTableIfNotExists,
      },
      dispatchApi
    );
    if (!result.ok) {
      schemaChangesBlockers = [...schemaChangesBlockers, result.blocker];
      schemaChangesConfirming = false;
      return;
    }
    if (!result.response.ok) {
      // Migration-governance connections reject apply-now with
      // MIGRATION_REGISTRATION_REQUIRED — retry the same change in
      // migration mode instead of dead-ending the user on an error toast.
      handleSchemaMutationFailure(api.engine.schema, result.response, () =>
        runSchemaChange(queue, i, "migration", migrationLabel, confirmTokenValue)
      );
      // Ignore-then-continue: if it wasn't MIGRATION_REGISTRATION_REQUIRED,
      // handleSchemaMutationFailure has surfaced a toast; also record the
      // blocker so the modal footer shows it once the choice re-opens.
      if (
        api.engine.schema.classifyFailure(result.response) !== "MIGRATION_REGISTRATION_REQUIRED"
      ) {
        schemaChangesBlockers = [
          ...schemaChangesBlockers,
          {
            code: "schema_changes_required",
            label: `Failed to ${describeChangeTitle(change).toLowerCase()}`,
            message: scopedErrorMessage(
              result.response.meta.status,
              result.response.error.error ?? `HTTP ${result.response.meta.status}`
            ),
          },
        ];
        schemaChangesConfirming = false;
      }
      return;
    }
    const preview = result.response.data;
    // The mutation store operates on SchemaSqlPreviewResponse (schema-editor
    // envelope). tables.md's SchemaChangeResult carries every field the store
    // actually reads (sql, requires_confirmation, migration_*, warnings,
    // extensions_required, affected_objects) but omits the schema-editor
    // extras — pass through as the shared shape via a widening cast.
    const shared = preview as unknown as SchemaSqlPreviewResponse;
    if (mode === "preview" || preview.requires_confirmation) {
      // Show the SQL in the shared preview modal; on Apply here, resume the
      // same queue position carrying the backend's confirm_token forward.
      mutation.showSqlPreview(
        shared,
        `${describeChangeTitle(change)}`,
        () => runSchemaChange(queue, i, "apply", null, preview.confirm_token ?? undefined),
        (label) => runSchemaChange(queue, i, "migration", label, preview.confirm_token ?? undefined)
      );
      return;
    }
    mutation.completeMutation(
      describeChangeTitle(change),
      describeChangeTitle(change),
      mode,
      shared
    );
    if (mode === "migration") {
      // A required blocking change queued as a pending migration blocks the
      // import until the migration is applied elsewhere. Transition to the
      // paused state; the user resumes by starting the import again once the
      // migration lands.
      schemaChangesConfirming = false;
      schemaChangesBlockers = [
        ...schemaChangesBlockers,
        {
          code: "schema_changes_required",
          label: "Migration queued",
          message:
            "A required schema change was saved as a pending migration. Apply it, then start the import again.",
        },
      ];
      return;
    }
    // Apply-now succeeded: advance the queue.
    openSchemaChangeChoice(queue, i + 1);
  }

  // Called when the row-import phase hits IMPORT_SCHEMA_NOT_READY mid-flight.
  // We fetch a fresh init to see what the backend now considers required and
  // open the review modal again; the chunk loop is already aborted by the
  // sendChunk failure.
  async function reenterSchemaReview(): Promise<void> {
    if (!connId || !tableName) return;
    phase = "mapping";
    const seedEpoch = schemaEpoch.epochFor(connId);
    const initResult = await api.engine.tables.initImport(connId, {
      table_name: tableName,
      schema_name: schemaName,
      columns: Object.values(columnMap).filter((v): v is string => !!v),
      total_expected_rows: totalRowCount,
      column_definitions: inferColumnDefinitions(),
      ...(postImportIndexes.length > 0 ? { post_import_indexes: postImportIndexes } : {}),
      ...(seedEpoch !== undefined ? { base_schema_epoch: seedEpoch } : {}),
    });
    if (!initResult.ok) {
      importError = scopedErrorMessage(
        initResult.meta.status,
        initResult.error.error ?? "Failed to re-check schema state."
      );
      phase = "error";
      return;
    }
    const vm = toTableImportInitViewModel(initResult.data);
    initViewModel = vm;
    if (!vm.hasSchemaChangesRequired) {
      // Backend now reports ready — the user can restart the import.
      toast.info("Schema is ready", "Start the import again to resume.");
    }
  }

  function cancelSchemaChanges() {
    initViewModel = null;
    schemaChangesBlockers = [];
    confirmToken = null;
    schemaChangesConfirming = false;
    mutation.closeSchemaOperationChoice();
    mutation.closeSqlPreview();
    phase = "mapping";
  }

  async function abort() {
    aborted = true;
    abortController?.abort();
    // Free the concurrent-import slot right away instead of waiting for the 1-hour TTL.
    await settleImportSession();
    phase = "idle";
    toast.info("Import cancelled");
  }

  function reset() {
    phase = "idle";
    selectedFile = null;
    parsedHeaders = [];
    parsedRows = [];
    totalRowCount = 0;
    parseError = "";
    columnMap = {};
    importSessionId = null;
    chunksDone = 0;
    chunksTotal = 0;
    rowsInserted = 0;
    importError = "";
    aborted = false;
    postImportIndexes = [];
    postIndexError = "";
    newIndexColumns = [];
    newIndexUnique = false;
    newIndexName = "";
    resumeChunkIndex = 0;
    initViewModel = null;
    schemaChangesBlockers = [];
    schemaChangesConfirming = false;
    confirmToken = null;
  }

  const progress = $derived(chunksTotal > 0 ? Math.round((chunksDone / chunksTotal) * 100) : 0);

  const mappedCount = $derived(Object.values(columnMap).filter(Boolean).length);

  // Preview rows (first 5)
  const previewRows = $derived(parsedRows.slice(0, 5));

  function fmtNum(n: number) {
    return n.toLocaleString();
  }

  // A concurrent DDL against the target table changes the columns we should
  // map to; the schema-changed broadcast is the signal to refetch. Local
  // self-initiated changes (marked in mutation.completeMutation) are filtered
  // out here so the page doesn't double-refetch after its own apply-now.
  function handleSchemaLifecycleEvent(event: Event): void {
    if (!connId) return;
    if (!lifecycleMatchesConnection(event, connId)) return;
    if (!shouldRefreshSchemaFromLifecycle(event)) return;
    if (wasSelfInitiatedSchemaChange(tableName ?? "")) return;
    void loadDbColumns();
  }

  onMount(() => {
    void loadDbColumns();
    addSchemaLifecycleListeners(handleSchemaLifecycleEvent);
  });

  onDestroy(() => {
    removeSchemaLifecycleListeners(handleSchemaLifecycleEvent);
    abortController?.abort();
    // Fire-and-forget: if the user closes the tab mid-import, release the slot.
    if (importSessionId) {
      void api.engine.tables
        .completeImport(connId, { import_session_id: importSessionId })
        .catch(() => {});
    }
  });
</script>

<svelte:head>
  <title>Import — {tableName} — {conn?.name ?? ""}</title>
</svelte:head>

<div class="import-page">
  <!-- Header -->
  <div class="page-header">
    <div class="page-header__left">
      <button
        class="back-btn"
        onclick={() =>
          goto(
            `/w/${slug}/connections/${connId}/tables/${tableName}?schema=${encodeURIComponent(schemaName)}`
          )}
        aria-label="Back to table"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path
            d="M9 2L4 7l5 5"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <div class="page-header__titles">
        <p class="page-header__breadcrumb">
          <span class="mono">{tableName}</span> / Import
        </p>
        <h1 class="page-header__title">Import data</h1>
      </div>
    </div>

    {#if phase !== "idle" && phase !== "parsing"}
      <button class="btn-ghost-sm" onclick={reset}>Start over</button>
    {/if}
  </div>

  <!-- Content -->
  <div class="import-body">
    <!-- PHASE: idle / drop zone -->
    {#if phase === "idle" || phase === "parsing"}
      <div class="section">
        <div class="section__head">
          <div class="step-badge">1</div>
          <div>
            <h2 class="section__title">Upload your file</h2>
            <p class="section__sub">CSV, TSV, Excel (XLSX/XLS) — up to 1MB per chunk</p>
          </div>
        </div>

        {#if parseError}
          <div class="alert alert--error">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.2" />
              <path
                d="M7 4.5v3M7 9.5v.5"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linecap="round"
              />
            </svg>
            {parseError}
          </div>
        {/if}

        <!-- Drop zone -->
        <div
          class="dropzone {dragOver ? 'dropzone--active' : ''} {phase === 'parsing'
            ? 'dropzone--loading'
            : ''}"
          ondragover={(e) => {
            e.preventDefault();
            dragOver = true;
          }}
          ondragleave={() => (dragOver = false)}
          ondrop={handleDrop}
          onclick={() => fileInput?.click()}
          role="button"
          tabindex="0"
          onkeydown={(e) => e.key === "Enter" && fileInput?.click()}
          aria-label="Upload file"
        >
          {#if phase === "parsing"}
            <div class="dropzone__spinner">
              <svg width="36" height="36" viewBox="0 0 36 36" fill="none" class="spin">
                <circle cx="18" cy="18" r="14" stroke="var(--border)" stroke-width="2.5" />
                <path
                  d="M18 4a14 14 0 0 1 14 14"
                  stroke="var(--brand)"
                  stroke-width="2.5"
                  stroke-linecap="round"
                />
              </svg>
            </div>
            <p class="dropzone__label">Parsing file…</p>
          {:else}
            <div class="dropzone__icon">
              <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
                <rect
                  x="4"
                  y="2"
                  width="20"
                  height="26"
                  rx="2"
                  stroke="var(--border-strong)"
                  stroke-width="1.5"
                />
                <path
                  d="M20 2v6h6"
                  stroke="var(--border-strong)"
                  stroke-width="1.5"
                  stroke-linejoin="round"
                />
                <path
                  d="M16 14v8M12 18l4-4 4 4"
                  stroke="var(--brand)"
                  stroke-width="1.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </div>
            <p class="dropzone__label">
              {dragOver ? "Drop it here" : "Drag & drop your file here"}
            </p>
            <p class="dropzone__sub">or <span class="dropzone__link">click to browse</span></p>
            <div class="dropzone__formats">
              {#each ["CSV", "TSV", "XLSX", "XLS"] as fmt (fmt)}
                <span class="fmt-chip">{fmt}</span>
              {/each}
            </div>
          {/if}
        </div>

        <input
          bind:this={fileInput}
          type="file"
          accept=".csv,.tsv,.xlsx,.xls"
          class="sr-only"
          onchange={handleFileSelect}
        />

        <!-- Header toggle -->
        <label class="header-toggle">
          <input type="checkbox" bind:checked={hasHeader} id="has-header-checkbox" />
          <span class="header-toggle__label">First row contains column headers</span>
        </label>

        <!-- Info boxes -->
        <div class="info-grid">
          <div class="info-box">
            <div class="info-box__icon">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path
                  d="M8 2v8M5 7l3 3 3-3"
                  stroke="var(--brand)"
                  stroke-width="1.3"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <path
                  d="M2 13h12"
                  stroke="var(--brand)"
                  stroke-width="1.3"
                  stroke-linecap="round"
                />
              </svg>
            </div>
            <div>
              <p class="info-box__label">5,000 rows per chunk</p>
              <p class="info-box__desc">
                We split your file automatically — no limit on total size
              </p>
            </div>
          </div>
          <div class="info-box">
            <div class="info-box__icon">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path
                  d="M2 8h12M9 4l4 4-4 4"
                  stroke="var(--success)"
                  stroke-width="1.3"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </div>
            <div>
              <p class="info-box__label">Column mapping</p>
              <p class="info-box__desc">
                Map your file columns to table columns — skip anything you don't need
              </p>
            </div>
          </div>
          <div class="info-box">
            <div class="info-box__icon">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="6" stroke="var(--warning)" stroke-width="1.3" />
                <path
                  d="M8 5v3.5M8 10.5v.5"
                  stroke="var(--warning)"
                  stroke-width="1.3"
                  stroke-linecap="round"
                />
              </svg>
            </div>
            <div>
              <p class="info-box__label">First row = headers</p>
              <p class="info-box__desc">
                Your file should have column names in row 1 — we use them for mapping
              </p>
            </div>
          </div>
        </div>
      </div>

      <!-- PHASE: mapping -->
    {:else if phase === "mapping"}
      <div class="section">
        <div class="section__head">
          <div class="step-badge step-badge--done">✓</div>
          <div>
            <h2 class="section__title">File parsed</h2>
            <p class="section__sub">
              <strong class="mono">{selectedFile?.name}</strong>
              — {fmtNum(totalRowCount)} rows, {parsedHeaders.length} columns found
            </p>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section__head">
          <div class="step-badge">2</div>
          <div>
            <h2 class="section__title">Map your columns</h2>
            <p class="section__sub">
              Match each file column to a database column — or skip columns you don't want.
              {#if loadingColumns}<span class="loading-text">Loading table columns…</span>{/if}
            </p>
          </div>
        </div>

        <!-- Column mapping table -->
        <div class="mapping-table">
          <div class="mapping-table__head">
            <span>File column</span>
            <span>Maps to (database column)</span>
            <span>Preview</span>
          </div>
          {#each parsedHeaders as header (header)}
            <div class="mapping-row">
              <div class="mapping-row__file-col">
                <div class="col-icon">
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <rect
                      x="0.5"
                      y="0.5"
                      width="11"
                      height="11"
                      rx="1"
                      stroke="var(--dv-column)"
                      stroke-width="0.9"
                    />
                    <path d="M0.5 4h11" stroke="var(--dv-column)" stroke-width="0.9" />
                  </svg>
                </div>
                <span class="mono col-name-text">{header}</span>
              </div>

              <div class="mapping-row__arrow">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path
                    d="M3 8h10M9 4l4 4-4 4"
                    stroke="var(--text-muted)"
                    stroke-width="1.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </div>

              <div class="mapping-row__db-col">
                {#if dbColumns.length > 0}
                  <select
                    class="col-select {columnMap[header]
                      ? 'col-select--mapped'
                      : 'col-select--skip'}"
                    bind:value={columnMap[header]}
                  >
                    <option value={null}>— skip this column —</option>
                    {#each dbColumns as dbCol (dbCol)}
                      <option value={dbCol}>{dbCol}</option>
                    {/each}
                  </select>
                {:else}
                  <input
                    type="text"
                    class="col-input {columnMap[header] ? 'col-input--mapped' : ''}"
                    bind:value={columnMap[header]}
                    placeholder="db column name (blank = skip)"
                  />
                {/if}
              </div>

              <div class="mapping-row__preview">
                {#if previewRows[0]?.[parsedHeaders.indexOf(header)] !== undefined}
                  <span class="preview-val" title={previewRows[0][parsedHeaders.indexOf(header)]}>
                    {#if previewRows[0][parsedHeaders.indexOf(header)]}
                      {previewRows[0][parsedHeaders.indexOf(header)]}
                    {:else}
                      <em>empty</em>
                    {/if}
                  </span>
                {/if}
              </div>
            </div>
          {/each}
        </div>

        <!-- Preview table -->
        {#if previewRows.length > 0}
          <details class="preview-details">
            <summary class="preview-summary">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path
                  d="M3 4.5l3 3 3-3"
                  stroke="currentColor"
                  stroke-width="1.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              Preview first {previewRows.length} rows
            </summary>
            <div class="preview-table-wrap">
              <table class="preview-table">
                <thead>
                  <tr>
                    {#each parsedHeaders as h (h)}
                      <th class={columnMap[h] ? "" : "th--skipped"}>{h}</th>
                    {/each}
                  </tr>
                </thead>
                <tbody>
                  {#each previewRows as row, ri (ri)}
                    <tr>
                      {#each parsedHeaders as h, hi (hi)}
                        <td class={columnMap[h] ? "" : "td--skipped"}>
                          {#if row[hi]}
                            {row[hi]}
                          {:else}
                            <span class="null-val">empty</span>
                          {/if}
                        </td>
                      {/each}
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          </details>
        {/if}

        <!-- Column properties (advanced) — only relevant when the target
             table is missing columns; the fields ride on the shortcut
             ColumnDefinition (create-table / add-missing-columns). Unset
             fields fall back to the auto-inferred data_type + nullable. -->
        {#if indexableColumns.length > 0}
          <details class="col-props">
            <summary class="col-props__summary">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path
                  d="M3 4.5l3 3 3-3"
                  stroke="currentColor"
                  stroke-width="1.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              Column properties ({indexableColumns.length})
            </summary>
            <div class="col-props__body">
              <p class="col-props__hint">
                Applies when the target table is missing or is missing columns. Overrides ride on
                the /import/schema/create-table or /import/schema/add-missing-columns shortcut.
              </p>
              <label class="col-props__toggle">
                <input type="checkbox" bind:checked={createTableIfNotExists} />
                <span>Use <code>IF NOT EXISTS</code> when creating the table</span>
              </label>
              {#each indexableColumns as dbCol (dbCol)}
                {@const ov = overrideFor(dbCol)}
                <div class="col-prop-row">
                  <span class="mono col-prop-row__name">{dbCol}</span>
                  <label class="col-prop-row__field">
                    <span>Type</span>
                    <input
                      type="text"
                      class="mono"
                      value={ov.data_type ?? ""}
                      placeholder="inferred"
                      oninput={(e) =>
                        setOverride(dbCol, "data_type", (e.currentTarget as HTMLInputElement).value)}
                    />
                  </label>
                  <label class="col-prop-row__opt">
                    <input
                      type="checkbox"
                      checked={ov.nullable ?? true}
                      onchange={(e) =>
                        setOverride(
                          dbCol,
                          "nullable",
                          (e.currentTarget as HTMLInputElement).checked
                        )}
                    />
                    <span>Nullable</span>
                  </label>
                  <label class="col-prop-row__opt">
                    <input
                      type="checkbox"
                      checked={ov.primary_key ?? false}
                      onchange={(e) =>
                        setOverride(
                          dbCol,
                          "primary_key",
                          (e.currentTarget as HTMLInputElement).checked || undefined
                        )}
                    />
                    <span>PK</span>
                  </label>
                  <label class="col-prop-row__opt">
                    <input
                      type="checkbox"
                      checked={ov.unique ?? false}
                      onchange={(e) =>
                        setOverride(
                          dbCol,
                          "unique",
                          (e.currentTarget as HTMLInputElement).checked || undefined
                        )}
                    />
                    <span>Unique</span>
                  </label>
                  <label class="col-prop-row__field">
                    <span>Default</span>
                    <input
                      type="text"
                      class="mono"
                      value={ov.default ?? ""}
                      placeholder="raw expression"
                      oninput={(e) =>
                        setOverride(dbCol, "default", (e.currentTarget as HTMLInputElement).value)}
                    />
                  </label>
                  <label class="col-prop-row__field">
                    <span>Comment</span>
                    <input
                      type="text"
                      value={ov.comment ?? ""}
                      oninput={(e) =>
                        setOverride(dbCol, "comment", (e.currentTarget as HTMLInputElement).value)}
                    />
                  </label>
                  {#if (ov.data_type ?? "").toUpperCase() === "VECTOR"}
                    <label class="col-prop-row__field">
                      <span>Dimensions</span>
                      <input
                        type="number"
                        min="1"
                        value={ov.vector_dimensions ?? ""}
                        oninput={(e) => {
                          const raw = (e.currentTarget as HTMLInputElement).value;
                          setOverride(
                            dbCol,
                            "vector_dimensions",
                            raw === "" ? undefined : Number(raw)
                          );
                        }}
                      />
                    </label>
                  {/if}
                </div>
              {/each}
            </div>
          </details>
        {/if}

        <!-- Post-import indexes (optional) -->
        <details class="index-picker">
          <summary class="index-picker__summary">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path
                d="M3 4.5l3 3 3-3"
                stroke="currentColor"
                stroke-width="1.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            Post-import indexes ({postImportIndexes.length})
          </summary>
          <div class="index-picker__body">
            <p class="index-picker__hint">
              Queue indexes to build after the rows are loaded. They are registered up front and
              applied through the /import/schema/add-post-import-indexes shortcut when the import
              finishes.
            </p>
            {#if postImportIndexes.length > 0}
              <ul class="index-list">
                {#each postImportIndexes as idx, i (i)}
                  <li class="index-item">
                    <div class="index-item__info">
                      <span class="mono index-item__name">{idx.name}</span>
                      <span class="index-item__cols">on ({idx.columns.join(", ")})</span>
                      {#if idx.unique}<span class="index-badge">UNIQUE</span>{/if}
                      {#if idx.method && idx.method !== "btree"}
                        <span class="index-badge">{idx.method}</span>
                      {/if}
                      {#if idx.concurrently}<span class="index-badge">CONCURRENT</span>{/if}
                      {#if idx.predicate}
                        <span class="index-item__predicate mono">WHERE {idx.predicate}</span>
                      {/if}
                    </div>
                    <button
                      type="button"
                      class="index-item__remove"
                      onclick={() => removeQueuedIndex(i)}
                      aria-label="Remove index"
                    >
                      Remove
                    </button>
                  </li>
                {/each}
              </ul>
            {/if}
            {#if indexableColumns.length === 0}
              <p class="index-form__error">Map at least one column before queueing an index.</p>
            {:else}
              <div class="index-form">
                <div class="index-form__cols">
                  <span class="index-form__label">Columns:</span>
                  {#each indexableColumns as col (col)}
                    <label
                      class="index-col-chip {newIndexColumns.includes(col)
                        ? 'index-col-chip--on'
                        : ''}"
                    >
                      <input
                        type="checkbox"
                        checked={newIndexColumns.includes(col)}
                        onchange={() => toggleNewIndexColumn(col)}
                      />
                      <span class="mono">{col}</span>
                    </label>
                  {/each}
                </div>
                <div class="index-form__opts">
                  <label class="index-form__opt">
                    <input type="checkbox" bind:checked={newIndexUnique} />
                    <span>Unique</span>
                  </label>
                  <label class="index-form__opt">
                    <span>Method</span>
                    <select class="index-form__method" bind:value={newIndexMethod}>
                      {#each INDEX_METHODS as m (m)}
                        <option value={m}>{m}</option>
                      {/each}
                    </select>
                  </label>
                  <input
                    type="text"
                    class="index-form__name"
                    placeholder="index name"
                    bind:value={newIndexName}
                    required
                  />
                  <button
                    type="button"
                    class="index-form__add"
                    onclick={addQueuedIndex}
                    disabled={!canAddIndex()}
                  >
                    Add index
                  </button>
                </div>
                <details class="index-form__advanced">
                  <summary>Advanced (predicate, concurrent, pgvector params)</summary>
                  <div class="index-form__advanced-body">
                    <label class="index-form__field">
                      <span>Partial predicate</span>
                      <input
                        type="text"
                        class="index-form__predicate mono"
                        placeholder="e.g. status = 'active'"
                        bind:value={newIndexPredicate}
                      />
                    </label>
                    <label class="index-form__opt">
                      <input type="checkbox" bind:checked={newIndexConcurrently} />
                      <span>Concurrently</span>
                    </label>
                    {#if newIndexMethod === "ivfflat"}
                      <label class="index-form__field">
                        <span>Lists</span>
                        <input
                          type="number"
                          min="1"
                          bind:value={newIndexVectorLists}
                          placeholder="ivfflat lists"
                        />
                      </label>
                    {/if}
                    {#if newIndexMethod === "hnsw"}
                      <label class="index-form__field">
                        <span>M</span>
                        <input
                          type="number"
                          min="2"
                          bind:value={newIndexVectorM}
                          placeholder="hnsw m"
                        />
                      </label>
                      <label class="index-form__field">
                        <span>ef_construction</span>
                        <input
                          type="number"
                          min="1"
                          bind:value={newIndexVectorEfConstruction}
                          placeholder="hnsw ef_construction"
                        />
                      </label>
                    {/if}
                  </div>
                </details>
                {#if newIndexName && !isIndexNameValid(newIndexName)}
                  <p class="index-form__error">Name must match /^[a-zA-Z_][a-zA-Z0-9_]*$/</p>
                {/if}
              </div>
            {/if}
          </div>
        </details>

        <div class="mapping-actions">
          <div class="mapping-stats">
            <span class="stat-pill stat-pill--brand">{mappedCount} mapped</span>
            <span class="stat-pill">{parsedHeaders.length - mappedCount} skipped</span>
            <span class="stat-pill">{fmtNum(totalRowCount)} rows to import</span>
            {#if postImportIndexes.length > 0}
              <span class="stat-pill">
                {postImportIndexes.length}
                {postImportIndexes.length === 1 ? "index" : "indexes"} queued
              </span>
            {/if}
          </div>
          <button class="btn-import" onclick={() => startImport()} disabled={mappedCount === 0}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path
                d="M7 2v8M4 7l3 3 3-3"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path d="M1 12h12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
            </svg>
            Import {fmtNum(totalRowCount)} rows
          </button>
        </div>
      </div>

      <!-- PHASE: importing -->
    {:else if phase === "importing"}
      <div class="section">
        <div class="section__head">
          <div class="step-badge">3</div>
          <div>
            <h2 class="section__title">Importing…</h2>
            <p class="section__sub">
              Sending data to your database in chunks. Don't close this tab.
            </p>
          </div>
        </div>

        <div class="progress-card">
          <div class="progress-card__top">
            <div class="progress-card__status">
              <div class="import-spinner">
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none" class="spin">
                  <circle cx="10" cy="10" r="8" stroke="var(--border)" stroke-width="2" />
                  <path
                    d="M10 2a8 8 0 0 1 8 8"
                    stroke="var(--brand)"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </svg>
              </div>
              <span class="progress-label">
                Chunk {chunksDone} of {chunksTotal}
              </span>
            </div>
            <button class="btn-cancel-import" onclick={abort}>Cancel</button>
          </div>

          <div class="progress-bar-wrap">
            <div class="progress-bar">
              <div class="progress-bar__fill" style="width: {progress}%"></div>
            </div>
            <span class="progress-pct">{progress}%</span>
          </div>

          <div class="progress-stats">
            <div class="prog-stat">
              <span class="prog-stat__val mono">{fmtNum(rowsInserted)}</span>
              <span class="prog-stat__label">rows inserted</span>
            </div>
            <div class="prog-stat">
              <span class="prog-stat__val mono">{fmtNum(totalRowCount - rowsInserted)}</span>
              <span class="prog-stat__label">remaining</span>
            </div>
            <div class="prog-stat">
              <span class="prog-stat__val mono">{chunksTotal - chunksDone}</span>
              <span class="prog-stat__label">chunks left</span>
            </div>
          </div>
        </div>
      </div>

      <!-- PHASE: done -->
    {:else if phase === "done"}
      <div class="section">
        <div class="done-card">
          <div class="done-card__icon">
            <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
              <circle
                cx="18"
                cy="18"
                r="16"
                fill="color-mix(in oklab, var(--success) 10%, transparent)"
                stroke="color-mix(in oklab, var(--success) 30%, transparent)"
                stroke-width="1.5"
              />
              <path
                d="M10 18l6 6 10-12"
                stroke="var(--success)"
                stroke-width="2.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </div>
          <div class="done-card__text">
            <h2 class="done-card__title">Import complete!</h2>
            <p class="done-card__sub">
              {fmtNum(rowsInserted)} rows successfully imported into
              <span class="mono">{tableName}</span>.
            </p>
            {#if postIndexError}
              <div class="done-card__warning">
                <strong>Rows are in, but the post-import indexes didn't apply.</strong>
                <span>{postIndexError}</span>
                <span>Add them from the schema editor when you're ready.</span>
              </div>
            {/if}
          </div>
          <div class="done-card__actions">
            <a href="/w/{slug}/connections/{connId}/tables/{tableName}" class="btn-primary">
              View table
            </a>
            <button class="btn-ghost-sm" onclick={reset}>Import another file</button>
          </div>
        </div>
      </div>

      <!-- PHASE: error -->
    {:else if phase === "error"}
      <div class="section">
        <div class="error-card">
          <div class="error-card__icon">
            <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
              <circle
                cx="18"
                cy="18"
                r="16"
                fill="color-mix(in oklab, var(--error) 10%, transparent)"
                stroke="color-mix(in oklab, var(--error) 30%, transparent)"
                stroke-width="1.5"
              />
              <path
                d="M12 12l12 12M24 12L12 24"
                stroke="var(--error)"
                stroke-width="2.5"
                stroke-linecap="round"
              />
            </svg>
          </div>
          <div class="error-card__text">
            <h2 class="error-card__title">Import failed</h2>
            <pre class="error-card__msg">{importError}</pre>
            {#if rowsInserted > 0}
              <p class="error-card__partial">
                {fmtNum(rowsInserted)} rows were imported before the error occurred.
              </p>
            {/if}
          </div>
          <div class="error-card__actions">
            <button class="btn-ghost-sm" onclick={reset}>Try again</button>
            <a href="/w/{slug}/connections/{connId}/tables/{tableName}" class="btn-primary">
              Back to table
            </a>
          </div>
        </div>
      </div>
    {/if}
  </div>
</div>

{#if initViewModel && initViewModel.hasSchemaChangesRequired}
  <div
    class="modal-backdrop"
    role="presentation"
    tabindex="-1"
    onclick={() => {
      if (!schemaChangesConfirming) cancelSchemaChanges();
    }}
    onkeydown={(e) => e.key === "Escape" && !schemaChangesConfirming && cancelSchemaChanges()}
  >
    <div
      class="schema-modal"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
    >
      <div class="schema-modal__header">
        <h2 class="schema-modal__title">Schema changes required</h2>
      </div>
      <div class="schema-modal__body">
        {#if initViewModel.message}
          <p class="schema-modal__lead">{initViewModel.message}</p>
        {:else}
          <p class="schema-modal__lead">
            The target table needs schema changes before rows can be imported.
          </p>
        {/if}

        {#if initViewModel.requiredSchemaChanges.length > 0}
          <h3 class="schema-modal__group">Required</h3>
          <ul class="schema-modal__list">
            {#each initViewModel.requiredSchemaChanges as change (change.rawKind + change.label)}
              <li class="schema-modal__item schema-modal__item--required">
                <span class="schema-modal__kind">{change.rawKind}</span>
                <span class="schema-modal__label">{change.label}</span>
                {#if change.blocking}<span class="schema-modal__badge">blocking</span>{/if}
                {#if change.kind === "unknown"}<span
                    class="schema-modal__badge schema-modal__badge--unknown">unknown kind</span
                  >{/if}
              </li>
            {/each}
          </ul>
        {/if}

        {#if initViewModel.optionalSchemaChanges.length > 0}
          <h3 class="schema-modal__group">Optional</h3>
          <ul class="schema-modal__list">
            {#each initViewModel.optionalSchemaChanges as change (change.rawKind + change.label)}
              <li class="schema-modal__item">
                <span class="schema-modal__kind">{change.rawKind}</span>
                <span class="schema-modal__label">{change.label}</span>
              </li>
            {/each}
          </ul>
        {/if}

        <p class="schema-modal__hint">
          Column types were inferred from a sample of your file. Continuing applies each required
          migration through its dedicated import-schema shortcut (create-table or
          add-missing-columns) and then re-enters the import.
        </p>

        {#if schemaChangesBlockers.length > 0}
          <div class="schema-modal__errors">
            {#each schemaChangesBlockers as blocker (blocker.code + blocker.label)}
              <p class="schema-modal__error">
                <strong>{blocker.label}</strong>{#if blocker.message}
                  — {blocker.message}{/if}
              </p>
            {/each}
          </div>
        {/if}
      </div>
      <div class="schema-modal__footer">
        <button
          class="btn-ghost-sm"
          type="button"
          onclick={cancelSchemaChanges}
          disabled={schemaChangesConfirming}
        >
          Cancel
        </button>
        <button
          class="btn-primary"
          type="button"
          onclick={confirmSchemaChanges}
          disabled={schemaChangesConfirming || initViewModel.hasUnknownRequiredSchemaChangeKinds}
        >
          {schemaChangesConfirming ? "Resolving…" : "Resolve changes"}
        </button>
      </div>
    </div>
  </div>
{/if}

{#if mutation.schemaOperationChoice}
  {@const choice = mutation.schemaOperationChoice}
  <Modal title={choice.title} onclose={mutation.closeSchemaOperationChoice} danger={choice.danger}>
    {#snippet body()}
      <div class:schema-operation-warning={choice.danger} class="schema-operation-copy">
        {choice.message}
      </div>
      <div class="editor-field">
        <label class="editor-label" for="schema-operation-migration-label">Migration label</label>
        <input
          id="schema-operation-migration-label"
          class="editor-input"
          type="text"
          bind:value={choice.migrationLabel}
          placeholder="Optional migration label"
        />
      </div>
    {/snippet}
    {#snippet footer()}
      <button class="btn btn--ghost" onclick={mutation.closeSchemaOperationChoice}>Cancel</button>
      <button
        class="btn btn--ghost"
        onclick={() => mutation.runSchemaOperationChoice("preview")}
        disabled={mutation.schemaOperationChoiceBusy !== null}
      >
        {mutation.schemaOperationChoiceBusy === "preview" ? "Previewing…" : "Preview SQL"}
      </button>
      <button
        class="btn btn--ghost"
        onclick={() => mutation.runSchemaOperationChoice("migration")}
        disabled={mutation.schemaOperationChoiceBusy !== null}
      >
        {mutation.schemaOperationChoiceBusy === "migration" ? "Saving…" : "Save as migration"}
      </button>
      <button
        class={choice.danger ? "btn btn--danger" : "btn btn--primary"}
        onclick={() => mutation.runSchemaOperationChoice("apply")}
        disabled={mutation.schemaOperationChoiceBusy !== null}
      >
        {mutation.schemaOperationChoiceBusy === "apply" ? "Applying…" : "Apply now"}
      </button>
    {/snippet}
  </Modal>
{/if}

{#if mutation.sqlPreview}
  {@const preview = mutation.sqlPreview}
  <Modal
    title={`Operation result — ${mutation.sqlPreviewLabel}`}
    onclose={mutation.closeSqlPreview}
  >
    {#snippet body()}
      {#if preview.error}
        <div class="sql-preview-error">{preview.error}</div>
      {:else}
        {#each preview.sql as stmt (stmt)}
          <pre class="sql-preview-block">{stmt}</pre>
        {/each}
      {/if}
      {#if mutation.responseWarnings(preview).length}
        <div class="sql-preview-warn">
          <strong>Backend warnings:</strong>
          <ul class="operation-list">
            {#each mutation.responseWarnings(preview) as warning (warning)}
              <li>{warning}</li>
            {/each}
          </ul>
        </div>
      {/if}
      {#if preview.extensions_required?.length}
        <div class="sql-preview-warn">
          <strong>Extensions required:</strong>
          {preview.extensions_required.join(", ")}
        </div>
      {/if}
      {#if preview.requires_confirmation}
        <div class="sql-preview-warn">
          This operation requires confirmation before applying. The backend confirmation token will
          be sent with Apply now.
        </div>
      {/if}
      {#if preview.migration_id || preview.migration_version || preview.migration_label}
        <div class="sql-preview-info">
          <strong>Migration metadata:</strong>
          <ul class="operation-list">
            {#if preview.migration_id}<li>
                ID: <span class="mono">{preview.migration_id}</span>
              </li>{/if}
            {#if preview.migration_version}<li>
                Version: <span class="mono">{preview.migration_version}</span>
              </li>{/if}
            {#if preview.migration_label}<li>Label: {preview.migration_label}</li>{/if}
          </ul>
        </div>
      {/if}
      {#if mutation.canSaveMigration && !preview.error}
        <div class="editor-field">
          <label class="editor-label" for="sql-preview-migration-label">Migration label</label>
          <input
            id="sql-preview-migration-label"
            class="editor-input"
            type="text"
            bind:value={mutation.sqlPreviewMigrationLabel}
            placeholder="Optional migration label"
          />
        </div>
      {/if}
    {/snippet}
    {#snippet footer()}
      <button class="btn btn--ghost" onclick={mutation.closeSqlPreview}>Cancel</button>
      {#if mutation.canSaveMigration && !preview.error}
        <button
          class="btn btn--ghost"
          onclick={mutation.saveSqlPreviewAsMigration}
          disabled={mutation.savingSqlMigration || mutation.applyingSqlPreview}
        >
          {mutation.savingSqlMigration ? "Saving…" : "Save as migration"}
        </button>
      {/if}
      {#if mutation.canApplyPreview && !preview.error}
        <button
          class="btn btn--primary"
          onclick={mutation.applySqlPreview}
          disabled={mutation.applyingSqlPreview || mutation.savingSqlMigration}
        >
          {mutation.applyingSqlPreview ? "Applying…" : "Apply now"}
        </button>
      {/if}
    {/snippet}
  </Modal>
{/if}

<style>
  .import-page {
    max-width: 860px;
    margin: 0 auto;
    padding: 1.5rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  /* ── Header ── */
  .page-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    margin-bottom: 2rem;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .page-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .back-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
    cursor: pointer;
    flex-shrink: 0;
    transition: all 0.15s;
  }
  .back-btn:hover {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }

  .page-header__titles {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .page-header__breadcrumb {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .page-header__title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.02em;
  }

  /* ── Section ── */
  .section {
    margin-bottom: 2rem;
  }

  .section__head {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
    margin-bottom: 1.25rem;
  }

  .step-badge {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: var(--brand);
    color: #fff;
    font-size: 0.75rem;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin-top: 2px;
  }

  .step-badge--done {
    background: var(--success);
  }

  .section__title {
    font-size: 1.0625rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    letter-spacing: -0.01em;
  }

  .section__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .loading-text {
    color: var(--text-muted);
    font-style: italic;
  }

  /* ── Header toggle ── */
  .header-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    cursor: pointer;
    margin-top: 0.75rem;
  }

  .header-toggle input[type="checkbox"] {
    width: 15px;
    height: 15px;
    accent-color: var(--brand);
    cursor: pointer;
    flex-shrink: 0;
  }

  .header-toggle__label {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    user-select: none;
  }

  /* ── Alert ── */
  .alert {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.75rem 1rem;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    margin-bottom: 1rem;
    border: 1px solid;
  }

  .alert--error {
    background: var(--error-subtle);
    border-color: var(--error-border);
    color: var(--error);
  }

  /* ── Dropzone ── */
  .dropzone {
    border: 2px dashed var(--border-strong);
    border-radius: var(--radius-xl);
    padding: 3.5rem 2rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    cursor: pointer;
    transition: all 0.2s;
    background: var(--surface);
    text-align: center;
    position: relative;
    overflow: hidden;
  }

  .dropzone::before {
    content: "";
    position: absolute;
    inset: 0;
    background: radial-gradient(circle at 50% 50%, var(--brand-subtle), transparent 70%);
    opacity: 0;
    transition: opacity 0.3s;
    pointer-events: none;
  }

  .dropzone:hover::before,
  .dropzone--active::before {
    opacity: 1;
  }

  .dropzone:hover,
  .dropzone--active {
    border-color: var(--brand);
    background: color-mix(in oklab, var(--brand) 3%, var(--surface));
  }

  .dropzone--loading {
    cursor: default;
    pointer-events: none;
  }

  .dropzone__spinner {
    animation: spin 1s linear infinite;
  }

  .dropzone__icon {
    opacity: 0.5;
    transition: opacity 0.2s;
  }
  .dropzone:hover .dropzone__icon {
    opacity: 1;
  }

  .dropzone__label {
    font-size: 1rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .dropzone__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
  }

  .dropzone__link {
    color: var(--brand);
    font-weight: 600;
  }

  .dropzone__formats {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    justify-content: center;
    margin-top: 4px;
  }

  .fmt-chip {
    padding: 2px 8px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }

  /* ── Info grid ── */
  .info-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.75rem;
    margin-top: 1.25rem;
  }

  .info-box {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    padding: 0.875rem 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .info-box__icon {
    width: 32px;
    height: 32px;
    border-radius: 8px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .info-box__label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 3px;
  }

  .info-box__desc {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.4;
  }

  /* ── Mapping table ── */
  .mapping-table {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
    margin-bottom: 1rem;
  }

  .mapping-table__head {
    display: grid;
    grid-template-columns: 1fr auto 1fr 1fr;
    gap: 1rem;
    padding: 0.625rem 1rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }

  .mapping-row {
    display: grid;
    grid-template-columns: 1fr auto 1fr 1fr;
    align-items: center;
    gap: 1rem;
    padding: 0.625rem 1rem;
    border-bottom: 1px solid var(--border);
    transition: background 0.12s;
  }
  .mapping-row:last-child {
    border-bottom: none;
  }
  .mapping-row:hover {
    background: var(--surface-subtle);
  }

  .mapping-row__file-col {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .col-icon {
    flex-shrink: 0;
  }

  .col-name-text {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mapping-row__arrow {
    flex-shrink: 0;
    opacity: 0.4;
  }

  .col-select {
    width: 100%;
    padding: 0.3125rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    cursor: pointer;
    transition: border-color 0.15s;
  }
  .col-select:focus {
    border-color: var(--brand);
  }
  .col-select--mapped {
    border-color: color-mix(in oklab, var(--success) 40%, var(--border));
  }
  .col-select--skip {
    color: var(--text-muted);
  }

  .col-input {
    width: 100%;
    padding: 0.3125rem 0.625rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    transition: border-color 0.15s;
  }
  .col-input:focus {
    border-color: var(--brand);
  }
  .col-input--mapped {
    border-color: color-mix(in oklab, var(--success) 40%, var(--border));
  }
  .col-input::placeholder {
    color: var(--text-muted);
    font-style: italic;
  }

  .mapping-row__preview {
    min-width: 0;
  }

  .preview-val {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    display: block;
  }

  /* ── Preview table ── */
  .preview-details {
    margin-bottom: 1rem;
  }

  .preview-summary {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--brand);
    cursor: pointer;
    padding: 0.5rem 0;
    list-style: none;
    user-select: none;
  }
  .preview-summary::-webkit-details-marker {
    display: none;
  }
  .preview-summary:hover {
    color: var(--brand-hover);
  }

  .preview-table-wrap {
    overflow-x: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    margin-top: 0.5rem;
  }

  .preview-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.75rem;
    font-family: var(--font-mono);
  }

  .preview-table th {
    padding: 0.375rem 0.75rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
    text-align: left;
    font-weight: 600;
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .preview-table td {
    padding: 0.3125rem 0.75rem;
    border-bottom: 1px solid var(--border);
    color: var(--text-primary);
    white-space: nowrap;
  }

  .preview-table tr:last-child td {
    border-bottom: none;
  }

  .th--skipped {
    opacity: 0.4;
    text-decoration: line-through;
  }
  .td--skipped {
    opacity: 0.3;
  }

  .null-val {
    color: var(--text-muted);
    font-style: italic;
  }

  /* ── Mapping actions ── */
  .mapping-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
    padding-top: 0.5rem;
  }

  .mapping-stats {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .stat-pill {
    padding: 3px 10px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
  }

  .stat-pill--brand {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
  }

  .btn-import {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 0.5625rem 1.5rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 700;
    border: none;
    border-radius: var(--radius-lg);
    cursor: pointer;
    transition:
      background 0.15s,
      box-shadow 0.15s;
    box-shadow: 0 2px 10px color-mix(in oklab, var(--brand) 30%, transparent);
  }
  .btn-import:hover:not(:disabled) {
    background: var(--brand-hover);
    box-shadow: 0 4px 16px color-mix(in oklab, var(--brand) 40%, transparent);
  }
  .btn-import:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    box-shadow: none;
  }

  /* ── Progress card ── */
  .progress-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    padding: 1.75rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .progress-card__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .progress-card__status {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .import-spinner {
    flex-shrink: 0;
  }

  .progress-label {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .btn-cancel-import {
    padding: 0.375rem 0.875rem;
    background: var(--error-subtle);
    color: var(--error);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-cancel-import:hover {
    background: color-mix(in oklab, var(--error) 15%, transparent);
  }

  .progress-bar-wrap {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .progress-bar {
    flex: 1;
    height: 8px;
    background: var(--surface-subtle);
    border-radius: 999px;
    overflow: hidden;
    border: 1px solid var(--border);
  }

  .progress-bar__fill {
    height: 100%;
    background: linear-gradient(
      90deg,
      var(--brand),
      color-mix(in oklab, var(--brand) 70%, var(--success))
    );
    border-radius: 999px;
    transition: width 0.4s var(--ease-out);
    position: relative;
    overflow: hidden;
  }

  .progress-bar__fill::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.2), transparent);
    animation: shimmer-progress 1.5s ease-in-out infinite;
  }

  @keyframes shimmer-progress {
    0% {
      transform: translateX(-100%);
    }
    100% {
      transform: translateX(200%);
    }
  }

  .progress-pct {
    font-family: var(--font-mono);
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--brand);
    width: 36px;
    text-align: right;
  }

  .progress-stats {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    overflow: hidden;
    background: var(--surface-subtle);
  }

  .prog-stat {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 0.875rem;
    gap: 3px;
    border-right: 1px solid var(--border);
  }
  .prog-stat:last-child {
    border-right: none;
  }

  .prog-stat__val {
    font-family: var(--font-mono);
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text-primary);
  }

  .prog-stat__label {
    font-size: 0.6875rem;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    font-weight: 600;
  }

  /* ── Done card ── */
  .done-card {
    background: var(--surface);
    border: 1px solid color-mix(in oklab, var(--success) 30%, var(--border));
    border-radius: var(--radius-xl);
    padding: 2.5rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.25rem;
    text-align: center;
    animation: scale-in 0.3s var(--ease-out) both;
  }

  .done-card__title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.02em;
  }

  .done-card__sub {
    font-size: 0.9375rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .done-card__warning {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 0.75rem;
    padding: 0.6875rem 0.875rem;
    border: 1px solid color-mix(in oklab, var(--warning) 30%, var(--border));
    border-radius: var(--radius-md);
    background: color-mix(in oklab, var(--warning) 10%, transparent);
    color: var(--warning);
    font-size: 0.8125rem;
    text-align: left;
    line-height: 1.5;
  }

  .done-card__actions {
    display: flex;
    gap: 0.75rem;
    align-items: center;
  }

  /* ── Error card ── */
  .error-card {
    background: var(--surface);
    border: 1px solid color-mix(in oklab, var(--error) 30%, var(--border));
    border-radius: var(--radius-xl);
    padding: 2.5rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.25rem;
    text-align: center;
    animation: scale-in 0.3s var(--ease-out) both;
  }

  .error-card__title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .error-card__msg {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--error);
    margin: 0;
    white-space: pre-wrap;
    word-break: break-word;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    padding: 0.75rem 1rem;
    border-radius: var(--radius-md);
    text-align: left;
  }

  .error-card__partial {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .error-card__actions {
    display: flex;
    gap: 0.75rem;
    align-items: center;
  }

  /* ── Buttons ── */
  .btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1.25rem;
    background: var(--brand);
    color: #fff;
    font-size: 0.875rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    text-decoration: none;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-primary:hover {
    background: var(--brand-hover);
  }

  .btn-ghost-sm {
    padding: 0.4375rem 0.875rem;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: border-color 0.15s;
  }
  .btn-ghost-sm:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  /* ── Utils ── */
  .mono {
    font-family: var(--font-mono);
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @keyframes scale-in {
    from {
      transform: scale(0.96);
      opacity: 0;
    }
    to {
      transform: scale(1);
      opacity: 1;
    }
  }

  /* ── Schema-changes modal ── */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.4);
    z-index: var(--z-modal);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1.5rem;
    backdrop-filter: blur(2px);
  }
  .schema-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    width: 100%;
    max-width: 520px;
    max-height: calc(100dvh - 3rem);
    display: flex;
    flex-direction: column;
    box-shadow: var(--shadow-xl);
    animation: scale-in 0.18s var(--ease-out) both;
  }
  .schema-modal__header {
    padding: 1.125rem 1.25rem;
    border-bottom: 1px solid var(--border);
  }
  .schema-modal__title {
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }
  .schema-modal__body {
    padding: 1.25rem;
    overflow-y: auto;
    flex: 1;
  }
  .schema-modal__lead {
    margin: 0 0 1rem;
    font-size: 0.875rem;
    color: var(--text-secondary);
    line-height: 1.55;
  }
  .schema-modal__group {
    margin: 0.75rem 0 0.5rem;
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
  }
  .schema-modal__list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .schema-modal__item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.8125rem;
  }
  .schema-modal__item--required {
    border-color: var(--warning-border);
    background: color-mix(in oklab, var(--warning) 6%, var(--surface));
  }
  .schema-modal__kind {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-muted);
    padding: 1px 6px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 3px;
  }
  .schema-modal__label {
    flex: 1;
    color: var(--text-primary);
    word-break: break-word;
  }
  .schema-modal__badge {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--warning);
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    padding: 1px 5px;
    border-radius: 3px;
  }
  .schema-modal__badge--unknown {
    color: var(--error);
    background: var(--error-subtle);
    border-color: var(--error-border);
  }
  .schema-modal__hint {
    margin: 0.875rem 0 0;
    font-size: 0.75rem;
    color: var(--text-muted);
    line-height: 1.5;
  }
  .schema-modal__errors {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }
  .schema-modal__error {
    margin: 0;
    padding: 0.6875rem 0.875rem;
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    background: var(--error-subtle);
    color: var(--error);
    font-size: 0.8125rem;
    line-height: 1.5;
  }
  .schema-modal__footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.875rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  /* ── Post-import index picker ── */
  .index-picker {
    margin-bottom: 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
  }
  .index-picker__summary {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-secondary);
    cursor: pointer;
    padding: 0.625rem 1rem;
    list-style: none;
    user-select: none;
  }
  .index-picker__summary::-webkit-details-marker {
    display: none;
  }
  .index-picker__body {
    padding: 0 1rem 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .index-picker__hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.4;
  }
  .index-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .index-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 6px 10px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }
  .index-item__info {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 0.75rem;
  }
  .index-item__name {
    font-weight: 600;
    color: var(--text-primary);
  }
  .index-item__cols {
    color: var(--text-muted);
  }
  .index-badge {
    padding: 1px 6px;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--brand);
  }
  .index-item__remove {
    padding: 3px 8px;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.6875rem;
    color: var(--text-muted);
    cursor: pointer;
  }
  .index-item__remove:hover {
    color: var(--error);
    border-color: var(--error-border);
  }
  .index-form {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px;
    background: var(--surface-subtle);
    border: 1px dashed var(--border);
    border-radius: var(--radius-sm);
  }
  .index-form__cols {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .index-form__label {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin-right: 4px;
  }
  .index-col-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 8px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.75rem;
    cursor: pointer;
  }
  .index-col-chip input {
    display: none;
  }
  .index-col-chip--on {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
  }
  .index-form__opts {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .index-form__opt {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.75rem;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .index-form__name {
    padding: 4px 8px;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    flex: 1;
    min-width: 140px;
  }
  .index-form__add {
    padding: 4px 12px;
    background: var(--brand);
    color: #fff;
    font-size: 0.75rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  .index-form__add:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .index-form__error {
    font-size: 0.6875rem;
    color: var(--error);
    margin: 0;
  }
  .index-form__method {
    padding: 4px 8px;
    font-size: 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .index-form__advanced {
    margin-top: 0.5rem;
    border-top: 1px dashed var(--border);
    padding-top: 0.5rem;
  }
  .index-form__advanced summary {
    font-size: 0.6875rem;
    color: var(--text-muted);
    cursor: pointer;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .index-form__advanced-body {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    margin-top: 0.5rem;
  }
  .index-form__field {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  .index-form__field input {
    padding: 4px 8px;
    font-size: 0.8125rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .index-form__predicate {
    min-width: 220px;
  }
  .index-item__predicate {
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  /* ── Column properties (advanced) ── */
  .col-props {
    margin-top: 0.75rem;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .col-props__summary {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    cursor: pointer;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
  }
  .col-props__body {
    margin-top: 0.5rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .col-props__hint {
    font-size: 0.6875rem;
    color: var(--text-muted);
    margin: 0 0 0.25rem;
  }
  .col-props__toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin: 0.25rem 0 0.5rem;
  }
  .col-props__toggle code {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    padding: 0 2px;
  }
  .col-prop-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    align-items: end;
    padding: 0.375rem 0;
    border-top: 1px dashed var(--border);
  }
  .col-prop-row:first-child {
    border-top: none;
  }
  .col-prop-row__name {
    font-size: 0.8125rem;
    min-width: 8ch;
  }
  .col-prop-row__field {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 0.6875rem;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .col-prop-row__field input {
    padding: 4px 8px;
    font-size: 0.8125rem;
    text-transform: none;
    letter-spacing: normal;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text-primary);
  }
  .col-prop-row__opt {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  /* ── Shared schema-mutation modal helpers (mirror the schema editor idiom) ── */
  .schema-operation-copy {
    font-size: 0.875rem;
    color: var(--text-secondary);
    line-height: 1.5;
    margin-bottom: 1rem;
  }
  .schema-operation-warning {
    color: var(--error);
  }
  .editor-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 0.5rem;
  }
  .editor-label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .editor-input {
    padding: 6px 10px;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .sql-preview-block {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 8px 10px;
    margin: 4px 0;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .sql-preview-error {
    color: var(--error);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    padding: 8px 10px;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-sm);
  }
  .sql-preview-warn {
    font-size: 0.8125rem;
    color: var(--warning);
    background: color-mix(in oklab, var(--warning) 10%, transparent);
    border: 1px solid color-mix(in oklab, var(--warning) 30%, transparent);
    border-radius: var(--radius-sm);
    padding: 8px 10px;
    margin-top: 0.5rem;
  }
  .sql-preview-info {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 8px 10px;
    margin-top: 0.5rem;
  }
  .operation-list {
    margin: 4px 0 0;
    padding-left: 1.25rem;
    font-size: 0.75rem;
  }

  /* ── Responsive ── */
  @media (max-width: 640px) {
    .import-page {
      padding: 1rem 1rem 3rem;
    }
    .info-grid {
      grid-template-columns: 1fr;
    }
    .mapping-table__head {
      grid-template-columns: 1fr 1fr;
    }
    .mapping-row {
      grid-template-columns: 1fr 1fr;
    }
    .mapping-row__arrow,
    .mapping-row__preview {
      display: none;
    }
    .progress-stats {
      grid-template-columns: 1fr;
    }
    .prog-stat {
      border-right: none;
      border-bottom: 1px solid var(--border);
    }
    .prog-stat:last-child {
      border-bottom: none;
    }
  }
</style>
