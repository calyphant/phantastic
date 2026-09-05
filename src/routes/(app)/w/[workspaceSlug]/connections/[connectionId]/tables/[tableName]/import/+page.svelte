<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/import/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount, onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";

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

  const CHUNK_SIZE = 5000;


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

  // ── Start import ──
  async function startImport() {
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

    // Init session first so we can use server-provided chunk_size_limit
    const initResult = await api.engine.tables.initImport(connId, {
      table_name: tableName,
      schema_name: schemaName,
      columns: dbCols,
      total_expected_rows: totalRowCount,
    });

    if (!initResult.ok) {
      importError = scopedErrorMessage(initResult.meta.status, initResult.error.error ?? "Failed to start import session.");
      phase = "error";
      return;
    }

    importSessionId = initResult.data.import_session_id;
    chunkSize = initResult.data.chunk_size_limit;

    // Build chunks using the server-provided chunk size
    const effectiveChunkSize = chunkSize ?? CHUNK_SIZE;
    const chunks: Record<string, unknown>[][] = [];
    for (let i = 0; i < parsedRows.length; i += effectiveChunkSize) {
      const slice = parsedRows.slice(i, i + effectiveChunkSize);
      chunks.push(slice.map((row) => {
        const obj: Record<string, unknown> = {};
        parsedHeaders.forEach((h, hi) => {
          const dbCol = columnMap[h];
          if (dbCol) obj[dbCol] = row[hi] === "" ? null : row[hi];
        });
        return obj;
      }));
    }
    chunksTotal = chunks.length;

    // Stream chunks
    for (let i = 0; i < chunks.length; i++) {
      if (aborted || abortController.signal.aborted) break;

      const chunk = chunks[i];
      const result = await api.engine.tables.importChunk(connId, {
        import_session_id: importSessionId!,
        chunk_index: i,
        rows: chunk,
      });

      if (!result.ok) {
        if (result.meta.status === 402) {
          importError = "Row limit reached on your current plan. Upgrade to import more rows.";
        } else if (result.meta.status === 429) {
          importError = "Another import is already running on this database. Try again shortly.";
        } else {
          importError = scopedErrorMessage(result.meta.status, result.error.error ?? "Chunk upload failed.");
        }
        phase = "error";
        return;
      }

      chunksDone = i + 1;
      rowsInserted += result.data.inserted;
    }

    // Finalize the server-side import session.
    const done = await api.engine.tables.completeImport(connId, {
      import_session_id: importSessionId!,
    });
    if (!done.ok) {
      importError = scopedErrorMessage(done.meta.status, done.error.error ?? "Failed to finalize import.");
      phase = "error";
      return;
    }

    if (!aborted) {
      phase = "done";
      toast.success("Import complete", `${rowsInserted.toLocaleString()} rows imported into ${tableName}.`);
    }
  }

  function abort() {
    aborted = true;
    abortController?.abort();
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
            onclick={startImport}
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