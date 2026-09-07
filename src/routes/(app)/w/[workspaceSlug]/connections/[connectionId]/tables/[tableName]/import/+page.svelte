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
  } from "$lib/api";
  import {
    dispatchTableImportSchemaChange,
    toTableImportInitViewModel,
    type TableImportBlocker,
    type TableImportInitViewModel,
  } from "$lib/utils/table-import-init";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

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

  // Optional post-import indexes. No UI collects them yet — kept as reactive
  // state so the /import/schema/add-post-import-indexes shortcut can be
  // registered at init time and applied after chunks finish without another
  // API-layer round-trip. Any UI that lets the user configure indexes writes
  // to this array before startImport() is called.
  let postImportIndexes = $state<TablePostImportIndex[]>([]);
  let postIndexError = $state("");

  const CHUNK_SIZE = 5000;
  const CHUNK_MAX_RETRIES = 2;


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
          if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
          else inQ = !inQ;
        } else if (c === delimiter && !inQ) {
          result.push(cur.trim()); cur = "";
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
      parsedRows = data.slice(1).map((r) => (r as unknown[]).map(String)).filter((r) => r.some((c) => c !== ""));
    } else {
      // Generate generic column names when there is no header row
      parsedHeaders = (data[0] as unknown[]).map((_, i) => `column_${i + 1}`);
      parsedRows = data.map((r) => (r as unknown[]).map(String)).filter((r) => r.some((c) => c !== ""));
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
      const sample = parsedRows.slice(0, 200).map((r) => r[idx]).filter((v) => v !== "" && v != null);
      defs.push({ name: dbCol, type: inferType(sample), nullable: true });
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
    } catch { /* best-effort — the 1h TTL will eventually clear it */ }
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
      importError = scopedErrorMessage(initResult.meta.status, initResult.error.error ?? "Failed to start import session.");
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
        vm.blockers[0]?.message ??
        vm.message ??
        "Import init blocked for an unknown reason.";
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
      chunks.push(slice.map((row) => {
        const obj: TableRow = {};
        parsedHeaders.forEach((h, hi) => {
          const dbCol = columnMap[h];
          if (dbCol) obj[dbCol] = row[hi] === "" ? null : row[hi];
        });
        return obj;
      }));
    }
    chunksTotal = chunks.length;

    // Stream chunks with abort wiring and one bounded retry on 429/500.
    for (let i = 0; i < chunks.length; i++) {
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
      importError = scopedErrorMessage(done.meta.status, done.error.error ?? "Failed to finalize import.");
      phase = "error";
      return;
    }

    // Doc: post-import indexes are the "add indexes after import completes"
    // shortcut. Fire the /import/schema/add-post-import-indexes route with
    // apply_mode:"now" + confirmed:true against the populated table. A failure
    // here doesn't undo the imported rows, so it lands on "done" with a
    // warning rather than flipping the whole run to "error".
    if (postImportIndexes.length > 0) {
      const idxResult = await api.engine.tables.addPostImportIndexes(connId, {
        table_name: tableName,
        indexes: postImportIndexes,
        schema_name: schemaName,
        apply_mode: "now",
        confirmed: true,
      });
      if (!idxResult.ok) {
        postIndexError = scopedErrorMessage(
          idxResult.meta.status,
          idxResult.error.error ?? "Failed to create post-import indexes."
        );
      }
    }

    phase = "done";
    toast.success("Import complete", `${rowsInserted.toLocaleString()} rows imported into ${tableName}.`);
  }

  // Sends one chunk. Returns null on success, or an error string on hard failure.
  // 429 (rate-limited) and 500 (transient DB failure) get one bounded retry with backoff.
  async function sendChunk(chunk: TableRow[], index: number, signal: AbortSignal): Promise<string | null> {
    for (let attempt = 0; attempt <= CHUNK_MAX_RETRIES; attempt++) {
      const result = await api.engine.tables.importChunk(
        connId,
        { import_session_id: importSessionId!, chunk_index: index, rows: chunk },
        signal,
      );
      if (result.ok) { rowsInserted += result.data.inserted; return null; }
      if (signal.aborted) return "Import cancelled.";

      const status = result.meta.status;
      if (status === 402) {
        return "Row limit reached on your current plan. Upgrade to import more rows.";
      }
      if (status === 403) return "This import session belongs to a different workspace or connection.";
      if (status === 404) return "This import session expired. Please start the import again.";
      if (status === 409) {
        // Doc: 409 = FK violation OR IMPORT_SCHEMA_NOT_READY (schema migrations still pending).
        const code = extractCode(result);
        if (code === "IMPORT_SCHEMA_NOT_READY") {
          return "Schema migrations are still applying. Wait a moment and try again.";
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
    if (detail && typeof detail === "object" && "code" in detail && typeof detail.code === "string") return detail.code;
    return failure.error.code ?? null;
  }

  function classifyFkMessage(failure: ApiFailure, chunkIndex: number): string {
    const detail = failure.error.detail;
    if (detail && typeof detail === "object") {
      const constraint = "constraint" in detail && typeof detail.constraint === "string" ? detail.constraint : null;
      const column = "column" in detail && typeof detail.column === "string" ? detail.column : null;
      if (constraint || column) {
        return `Chunk ${chunkIndex + 1}: foreign key violation${column ? ` on column "${column}"` : ""}${constraint ? ` (${constraint})` : ""}.`;
      }
    }
    return `Chunk ${chunkIndex + 1}: foreign key violation.`;
  }

  function sleep(ms: number) { return new Promise<void>((r) => setTimeout(r, ms)); }

  // Applies the blocking schema migrations the backend flagged at init time,
  // then re-enters startImport(). The kind→endpoint routing (create_table
  // vs add_missing_columns vs add_post_import_indexes, plus the typed
  // blocker for unknown kinds) lives in dispatchTableImportSchemaChange so
  // this loop stays focused on the sequencing.
  //
  // apply_mode:"now" + confirmed:true means each migration is registered AND
  // executed in the same request, so the follow-up startImport() call sees a
  // ready target and returns status:"ready_for_chunks".
  async function confirmSchemaChanges() {
    if (!connId || !tableName) return;
    const vm = initViewModel;
    if (!vm) return;

    schemaChangesConfirming = true;
    schemaChangesBlockers = [];
    const columnDefinitions = inferColumnDefinitions();
    const target = { tableName, schemaName };
    const dispatchApi = {
      createImportTable: (
        body: Parameters<typeof api.engine.tables.createImportTable>[1]
      ) => api.engine.tables.createImportTable(connId, body),
      addImportMissingColumns: (
        body: Parameters<typeof api.engine.tables.addImportMissingColumns>[1]
      ) => api.engine.tables.addImportMissingColumns(connId, body),
      addPostImportIndexes: (
        body: Parameters<typeof api.engine.tables.addPostImportIndexes>[1]
      ) => api.engine.tables.addPostImportIndexes(connId, body),
    };

    try {
      for (const change of vm.requiredSchemaChanges) {
        if (!change.blocking) continue;
        const result = await dispatchTableImportSchemaChange(
          {
            change,
            target,
            columnDefinitions,
            postImportIndexes,
            options: { apply_mode: "now", confirmed: true },
          },
          dispatchApi
        );

        if (!result.ok) {
          schemaChangesBlockers = [...schemaChangesBlockers, result.blocker];
          schemaChangesConfirming = false;
          return;
        }
        if (!result.response.ok) {
          schemaChangesBlockers = [
            ...schemaChangesBlockers,
            {
              code: "schema_changes_required",
              label: `Failed to apply "${change.label}"`,
              message: scopedErrorMessage(
                result.response.meta.status,
                result.response.error.error ??
                  `HTTP ${result.response.meta.status}`
              ),
            },
          ];
          schemaChangesConfirming = false;
          return;
        }
      }

      initViewModel = null;
      schemaChangesConfirming = false;
      await startImport();
    } catch (err) {
      schemaChangesBlockers = [
        ...schemaChangesBlockers,
        {
          code: "schema_changes_required",
          label: "Failed to apply schema changes",
          message: err instanceof Error ? err.message : "Unknown error.",
        },
      ];
      schemaChangesConfirming = false;
    }
  }

  function cancelSchemaChanges() {
    initViewModel = null;
    schemaChangesBlockers = [];
    confirmToken = null;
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
  }

  const progress = $derived(chunksTotal > 0 ? Math.round((chunksDone / chunksTotal) * 100) : 0);

  const mappedCount = $derived(Object.values(columnMap).filter(Boolean).length);

  // Preview rows (first 5)
  const previewRows = $derived(parsedRows.slice(0, 5));

  function fmtNum(n: number) {
    return n.toLocaleString();
  }

  onMount(loadDbColumns);

  onDestroy(() => {
    abortController?.abort();
    // Fire-and-forget: if the user closes the tab mid-import, release the slot.
    if (importSessionId) {
      void api.engine.tables.completeImport(connId, { import_session_id: importSessionId }).catch(() => {});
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
        onclick={() => goto(`/w/${slug}/connections/${connId}/tables/${tableName}?schema=${encodeURIComponent(schemaName)}`)}
        aria-label="Back to table"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M9 2L4 7l5 5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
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
              <circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.2"/>
              <path d="M7 4.5v3M7 9.5v.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
            </svg>
            {parseError}
          </div>
        {/if}

        <!-- Drop zone -->
        <div
          class="dropzone {dragOver ? 'dropzone--active' : ''} {phase === 'parsing' ? 'dropzone--loading' : ''}"
          ondragover={(e) => { e.preventDefault(); dragOver = true; }}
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
                <circle cx="18" cy="18" r="14" stroke="var(--border)" stroke-width="2.5"/>
                <path d="M18 4a14 14 0 0 1 14 14" stroke="var(--brand)" stroke-width="2.5" stroke-linecap="round"/>
              </svg>
            </div>
            <p class="dropzone__label">Parsing file…</p>
          {:else}
            <div class="dropzone__icon">
              <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
                <rect x="4" y="2" width="20" height="26" rx="2" stroke="var(--border-strong)" stroke-width="1.5"/>
                <path d="M20 2v6h6" stroke="var(--border-strong)" stroke-width="1.5" stroke-linejoin="round"/>
                <path d="M16 14v8M12 18l4-4 4 4" stroke="var(--brand)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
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
          <input
            type="checkbox"
            bind:checked={hasHeader}
            id="has-header-checkbox"
          />
          <span class="header-toggle__label">First row contains column headers</span>
        </label>

        <!-- Info boxes -->
        <div class="info-grid">
          <div class="info-box">
            <div class="info-box__icon">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path d="M8 2v8M5 7l3 3 3-3" stroke="var(--brand)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M2 13h12" stroke="var(--brand)" stroke-width="1.3" stroke-linecap="round"/>
              </svg>
            </div>
            <div>
              <p class="info-box__label">5,000 rows per chunk</p>
              <p class="info-box__desc">We split your file automatically — no limit on total size</p>
            </div>
          </div>
          <div class="info-box">
            <div class="info-box__icon">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path d="M2 8h12M9 4l4 4-4 4" stroke="var(--success)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>
            <div>
              <p class="info-box__label">Column mapping</p>
              <p class="info-box__desc">Map your file columns to table columns — skip anything you don't need</p>
            </div>
          </div>
          <div class="info-box">
            <div class="info-box__icon">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="6" stroke="var(--warning)" stroke-width="1.3"/>
                <path d="M8 5v3.5M8 10.5v.5" stroke="var(--warning)" stroke-width="1.3" stroke-linecap="round"/>
              </svg>
            </div>
            <div>
              <p class="info-box__label">First row = headers</p>
              <p class="info-box__desc">Your file should have column names in row 1 — we use them for mapping</p>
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
                    <rect x="0.5" y="0.5" width="11" height="11" rx="1" stroke="var(--dv-column)" stroke-width="0.9"/>
                    <path d="M0.5 4h11" stroke="var(--dv-column)" stroke-width="0.9"/>
                  </svg>
                </div>
                <span class="mono col-name-text">{header}</span>
              </div>

              <div class="mapping-row__arrow">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M3 8h10M9 4l4 4-4 4" stroke="var(--text-muted)" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </div>

              <div class="mapping-row__db-col">
                {#if dbColumns.length > 0}
                  <select
                    class="col-select {columnMap[header] ? 'col-select--mapped' : 'col-select--skip'}"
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
                <path d="M3 4.5l3 3 3-3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              Preview first {previewRows.length} rows
            </summary>
            <div class="preview-table-wrap">
              <table class="preview-table">
                <thead>
                  <tr>
                    {#each parsedHeaders as h (h)}
                      <th class="{columnMap[h] ? '' : 'th--skipped'}">{h}</th>
                    {/each}
                  </tr>
                </thead>
                <tbody>
                  {#each previewRows as row, ri (ri)}
                    <tr>
                      {#each parsedHeaders as h, hi (hi)}
                        <td class="{columnMap[h] ? '' : 'td--skipped'}">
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

        <div class="mapping-actions">
          <div class="mapping-stats">
            <span class="stat-pill stat-pill--brand">{mappedCount} mapped</span>
            <span class="stat-pill">{parsedHeaders.length - mappedCount} skipped</span>
            <span class="stat-pill">{fmtNum(totalRowCount)} rows to import</span>
          </div>
          <button
            class="btn-import"
            onclick={() => startImport()}
            disabled={mappedCount === 0}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M7 2v8M4 7l3 3 3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M1 12h12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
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
            <p class="section__sub">Sending data to your database in chunks. Don't close this tab.</p>
          </div>
        </div>

        <div class="progress-card">
          <div class="progress-card__top">
            <div class="progress-card__status">
              <div class="import-spinner">
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none" class="spin">
                  <circle cx="10" cy="10" r="8" stroke="var(--border)" stroke-width="2"/>
                  <path d="M10 2a8 8 0 0 1 8 8" stroke="var(--brand)" stroke-width="2" stroke-linecap="round"/>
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
              <circle cx="18" cy="18" r="16" fill="color-mix(in oklab, var(--success) 10%, transparent)" stroke="color-mix(in oklab, var(--success) 30%, transparent)" stroke-width="1.5"/>
              <path d="M10 18l6 6 10-12" stroke="var(--success)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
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
            <a
              href="/w/{slug}/connections/{connId}/tables/{tableName}"
              class="btn-primary"
            >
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
              <circle cx="18" cy="18" r="16" fill="color-mix(in oklab, var(--error) 10%, transparent)" stroke="color-mix(in oklab, var(--error) 30%, transparent)" stroke-width="1.5"/>
              <path d="M12 12l12 12M24 12L12 24" stroke="var(--error)" stroke-width="2.5" stroke-linecap="round"/>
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
  <div class="modal-backdrop" role="presentation" tabindex="-1"
    onclick={() => { if (!schemaChangesConfirming) cancelSchemaChanges(); }}
    onkeydown={(e) => e.key === "Escape" && !schemaChangesConfirming && cancelSchemaChanges()}>
    <div class="schema-modal" role="dialog" aria-modal="true" tabindex="-1"
      onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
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
                {#if change.kind === "unknown"}<span class="schema-modal__badge schema-modal__badge--unknown">unknown kind</span>{/if}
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
          Column types were inferred from a sample of your file. Continuing applies
          each required migration through its dedicated import-schema shortcut
          (create-table or add-missing-columns) and then re-enters the import.
        </p>

        {#if schemaChangesBlockers.length > 0}
          <div class="schema-modal__errors">
            {#each schemaChangesBlockers as blocker (blocker.code + blocker.label)}
              <p class="schema-modal__error">
                <strong>{blocker.label}</strong>{#if blocker.message} — {blocker.message}{/if}
              </p>
            {/each}
          </div>
        {/if}
      </div>
      <div class="schema-modal__footer">
        <button class="btn-ghost-sm" type="button" onclick={cancelSchemaChanges} disabled={schemaChangesConfirming}>
          Cancel
        </button>
        <button
          class="btn-primary"
          type="button"
          onclick={confirmSchemaChanges}
          disabled={schemaChangesConfirming || initViewModel.hasUnknownRequiredSchemaChangeKinds}
        >
          {schemaChangesConfirming ? "Applying…" : "Apply and continue"}
        </button>
      </div>
    </div>
  </div>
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
  .back-btn:hover { color: var(--text-primary); border-color: var(--border-strong); }

  .page-header__titles { display: flex; flex-direction: column; gap: 2px; }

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
  .dropzone--active::before { opacity: 1; }

  .dropzone:hover,
  .dropzone--active {
    border-color: var(--brand);
    background: color-mix(in oklab, var(--brand) 3%, var(--surface));
  }

  .dropzone--loading {
    cursor: default;
    pointer-events: none;
  }

  .dropzone__spinner { animation: spin 1s linear infinite; }

  .dropzone__icon { opacity: 0.5; transition: opacity 0.2s; }
  .dropzone:hover .dropzone__icon { opacity: 1; }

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
  .mapping-row:last-child { border-bottom: none; }
  .mapping-row:hover { background: var(--surface-subtle); }

  .mapping-row__file-col {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .col-icon { flex-shrink: 0; }

  .col-name-text {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .mapping-row__arrow { flex-shrink: 0; opacity: 0.4; }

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
  .col-select:focus { border-color: var(--brand); }
  .col-select--mapped { border-color: color-mix(in oklab, var(--success) 40%, var(--border)); }
  .col-select--skip { color: var(--text-muted); }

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
  .col-input:focus { border-color: var(--brand); }
  .col-input--mapped { border-color: color-mix(in oklab, var(--success) 40%, var(--border)); }
  .col-input::placeholder { color: var(--text-muted); font-style: italic; }

  .mapping-row__preview { min-width: 0; }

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
  .preview-summary::-webkit-details-marker { display: none; }
  .preview-summary:hover { color: var(--brand-hover); }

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

  .preview-table tr:last-child td { border-bottom: none; }

  .th--skipped { opacity: 0.4; text-decoration: line-through; }
  .td--skipped { opacity: 0.3; }

  .null-val { color: var(--text-muted); font-style: italic; }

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
    transition: background 0.15s, box-shadow 0.15s;
    box-shadow: 0 2px 10px color-mix(in oklab, var(--brand) 30%, transparent);
  }
  .btn-import:hover:not(:disabled) {
    background: var(--brand-hover);
    box-shadow: 0 4px 16px color-mix(in oklab, var(--brand) 40%, transparent);
  }
  .btn-import:disabled { opacity: 0.5; cursor: not-allowed; box-shadow: none; }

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

  .import-spinner { flex-shrink: 0; }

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
  .btn-cancel-import:hover { background: color-mix(in oklab, var(--error) 15%, transparent); }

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
    background: linear-gradient(90deg, var(--brand), color-mix(in oklab, var(--brand) 70%, var(--success)));
    border-radius: 999px;
    transition: width 0.4s var(--ease-out);
    position: relative;
    overflow: hidden;
  }

  .progress-bar__fill::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, transparent, rgba(255,255,255,0.2), transparent);
    animation: shimmer-progress 1.5s ease-in-out infinite;
  }

  @keyframes shimmer-progress {
    0% { transform: translateX(-100%); }
    100% { transform: translateX(200%); }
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
  .prog-stat:last-child { border-right: none; }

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
  .btn-primary:hover { background: var(--brand-hover); }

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
  .btn-ghost-sm:hover { border-color: var(--border-strong); color: var(--text-primary); }

  /* ── Utils ── */
  .mono { font-family: var(--font-mono); }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); }

  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes scale-in { from { transform: scale(0.96); opacity: 0; } to { transform: scale(1); opacity: 1; } }

  /* ── Schema-changes modal ── */
  .modal-backdrop {
    position: fixed; inset: 0; background: rgba(0,0,0,0.4);
    z-index: var(--z-modal); display: flex; align-items: center; justify-content: center;
    padding: 1.5rem; backdrop-filter: blur(2px);
  }
  .schema-modal {
    background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-xl);
    width: 100%; max-width: 520px; max-height: calc(100dvh - 3rem);
    display: flex; flex-direction: column; box-shadow: var(--shadow-xl);
    animation: scale-in 0.18s var(--ease-out) both;
  }
  .schema-modal__header {
    padding: 1.125rem 1.25rem; border-bottom: 1px solid var(--border);
  }
  .schema-modal__title { font-size: 1rem; font-weight: 700; color: var(--text-primary); margin: 0; }
  .schema-modal__body { padding: 1.25rem; overflow-y: auto; flex: 1; }
  .schema-modal__lead { margin: 0 0 1rem; font-size: 0.875rem; color: var(--text-secondary); line-height: 1.55; }
  .schema-modal__group {
    margin: 0.75rem 0 0.5rem; font-size: 0.6875rem; font-weight: 700; text-transform: uppercase;
    letter-spacing: 0.08em; color: var(--text-muted);
  }
  .schema-modal__list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
  .schema-modal__item {
    display: flex; align-items: center; gap: 8px; padding: 8px 10px;
    background: var(--surface-subtle); border: 1px solid var(--border); border-radius: var(--radius-sm);
    font-size: 0.8125rem;
  }
  .schema-modal__item--required { border-color: var(--warning-border); background: color-mix(in oklab, var(--warning) 6%, var(--surface)); }
  .schema-modal__kind {
    font-family: var(--font-mono); font-size: 0.6875rem; color: var(--text-muted);
    padding: 1px 6px; background: var(--surface); border: 1px solid var(--border); border-radius: 3px;
  }
  .schema-modal__label { flex: 1; color: var(--text-primary); word-break: break-word; }
  .schema-modal__badge {
    font-size: 0.5625rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;
    color: var(--warning); background: var(--warning-subtle); border: 1px solid var(--warning-border);
    padding: 1px 5px; border-radius: 3px;
  }
  .schema-modal__badge--unknown {
    color: var(--error); background: var(--error-subtle); border-color: var(--error-border);
  }
  .schema-modal__hint { margin: 0.875rem 0 0; font-size: 0.75rem; color: var(--text-muted); line-height: 1.5; }
  .schema-modal__errors {
    display: flex; flex-direction: column; gap: 0.5rem; margin-top: 0.75rem;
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
    display: flex; justify-content: flex-end; gap: 0.5rem;
    padding: 0.875rem 1.25rem; border-top: 1px solid var(--border); background: var(--surface-subtle);
  }

  /* ── Responsive ── */
  @media (max-width: 640px) {
    .import-page { padding: 1rem 1rem 3rem; }
    .info-grid { grid-template-columns: 1fr; }
    .mapping-table__head { grid-template-columns: 1fr 1fr; }
    .mapping-row { grid-template-columns: 1fr 1fr; }
    .mapping-row__arrow, .mapping-row__preview { display: none; }
    .progress-stats { grid-template-columns: 1fr; }
    .prog-stat { border-right: none; border-bottom: 1px solid var(--border); }
    .prog-stat:last-child { border-bottom: none; }
  }
</style>