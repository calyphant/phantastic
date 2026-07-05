<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/schema/export/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);

  type ExportState = "idle" | "exporting" | "done" | "error";

  let exportState = $state<ExportState>("idle");
  let schemaName = $state("public");
  let errorMsg = $state("");
  let stats = $state<{
    database?: string;
    tables?: number;
    views?: number;
    matViews?: number;
    enums?: number;
  } | null>(null);
  let exportedFilename = $state("");
  let exportSizeDisplay = $state("");
  let elapsedMs = $state(0);
  let startTime = $state(0);
  let elapsedTimer: ReturnType<typeof setInterval> | null = null;

  const schemas = ["public", "pg_catalog", "information_schema"];

  function startElapsed() {
    startTime = Date.now();
    elapsedMs = 0;
    elapsedTimer = setInterval(() => {
      elapsedMs = Date.now() - startTime;
    }, 100);
  }

  function stopElapsed() {
    if (elapsedTimer) {
      clearInterval(elapsedTimer);
      elapsedTimer = null;
    }
  }

  function fmtMs(ms: number): string {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  }

  function fmtBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function parseFilename(response: Response, fallback: string): string {
    const disposition = response.headers.get("content-disposition") ?? "";
    const match = /filename="?([^";]+)"?/.exec(disposition);
    return match?.[1] ?? fallback;
  }

  function parseStats(response: Response) {
    const tables = response.headers.get("x-export-stats-tables");
    const views = response.headers.get("x-export-stats-views");
    const matViews = response.headers.get("x-export-stats-matviews");
    const enums = response.headers.get("x-export-stats-enums");
    const database = response.headers.get("x-export-database");
    return {
      database: database ?? undefined,
      tables: tables !== null ? Number(tables) : undefined,
      views: views !== null ? Number(views) : undefined,
      matViews: matViews !== null ? Number(matViews) : undefined,
      enums: enums !== null ? Number(enums) : undefined,
    };
  }

  async function runExport() {
    exportState = "exporting";
    errorMsg = "";
    stats = null;
    exportedFilename = "";
    exportSizeDisplay = "";
    startElapsed();

    try {
      const response = await api.engine.schema.exportSchema(connId, { schema_name: schemaName });

      stopElapsed();

      if (!response.ok) {
        exportState = "error";
        errorMsg = `Export failed (${response.status}). Try again.`;
        return;
      }

      const fallbackName = `${conn?.name ?? "schema"}_${schemaName}_${new Date().toISOString().slice(0, 10)}.sql`;
      const filename = parseFilename(response, fallbackName);
      stats = parseStats(response);

      const blob = await response.blob();
      exportSizeDisplay = fmtBytes(blob.size);
      exportedFilename = filename;

      // Trigger download
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);

      exportState = "done";
      toast.success("Schema exported", `${filename} downloaded.`);
    } catch {
      stopElapsed();
      exportState = "error";
      errorMsg = "Something went wrong during export. Check your connection.";
    }
  }

  function reset() {
    exportState = "idle";
    errorMsg = "";
    stats = null;
    exportedFilename = "";
    exportSizeDisplay = "";
    elapsedMs = 0;
  }

  // What gets exported checklist — informational
  const exportIncludes = [
    { icon: "T", label: "Tables", desc: "All CREATE TABLE statements with columns and types", color: "var(--dv-table)" },
    { icon: "V", label: "Views", desc: "Regular and materialized view definitions", color: "var(--dv-column)" },
    { icon: "I", label: "Indexes", desc: "All index definitions including partial and unique", color: "var(--dv-index)" },
    { icon: "F", label: "Foreign Keys", desc: "Constraints linking tables together", color: "var(--dv-relation)" },
    { icon: "E", label: "Enums", desc: "Custom enum type definitions", color: "var(--pulse)" },
    { icon: "S", label: "Sequences", desc: "Auto-increment sequences", color: "var(--info)" },
  ];
</script>

<svelte:head>
  <title>Export Schema — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="export-page">
  <!-- Page header -->
  <div class="page-header">
    <a href="/w/{slug}/connections/{connId}/schema" class="back-link">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <path d="M9 2L4 7l5 5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      Schema
    </a>

    <div class="page-header__body">
      <div class="page-icon">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <path d="M10 3v10M6 9l4 4 4-4" stroke="var(--brand)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M3 15h14" stroke="var(--brand)" stroke-width="1.6" stroke-linecap="round"/>
        </svg>
      </div>
      <div>
        <h1 class="page-title">Export Schema</h1>
        <p class="page-sub">
          Download your full schema as a <code>.sql</code> file — tables, indexes, views, enums, everything. Ready to import anywhere.
        </p>
      </div>
    </div>
  </div>

  <div class="export-layout">
    <!-- Left: main export card -->
    <div class="export-main">
      <!-- Config card -->
      <div class="card">
        <div class="card__head">
          <h2 class="card__title">Configure export</h2>
        </div>

        <div class="card__body">
          <div class="field">
            <label class="field__label" for="schema-select">Schema</label>
            <div class="select-wrap">
              <select id="schema-select" class="field__select" bind:value={schemaName} disabled={exportState === "exporting"}>
                {#each schemas as s (s)}
                  <option value={s}>{s}</option>
                {/each}
              </select>
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" class="select-chevron">
                <path d="M2 4l4 4 4-4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>
            <p class="field__hint">
              Most of your tables live in <strong>public</strong>. Other schemas are rarely needed unless you set them up yourself.
            </p>
          </div>

          <div class="export-summary">
            <div class="export-summary__row">
              <span class="export-summary__label">Connection</span>
              <span class="export-summary__val mono">{conn?.name ?? "—"}</span>
            </div>
            <div class="export-summary__row">
              <span class="export-summary__label">Database</span>
              <span class="export-summary__val mono">{conn?.database ?? "—"}</span>
            </div>
            <div class="export-summary__row">
              <span class="export-summary__label">Schema</span>
              <span class="export-summary__val mono">{schemaName}</span>
            </div>
            <div class="export-summary__row">
              <span class="export-summary__label">Format</span>
              <span class="export-summary__val">PostgreSQL SQL</span>
            </div>
            <div class="export-summary__row">
              <span class="export-summary__label">Output</span>
              <span class="export-summary__val mono">{conn?.name?.toLowerCase().replace(/\s+/g, "_") ?? "schema"}_{schemaName}_{new Date().toISOString().slice(0, 10)}.sql</span>
            </div>
          </div>
        </div>

        <!-- Export button area -->
        <div class="card__footer">
          {#if exportState === "idle"}
            <button class="btn-export" onclick={runExport}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path d="M8 3v8M5 8l3 3 3-3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M2 13h12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              </svg>
              Export & Download
            </button>
            <p class="card__footer-note">The file will download automatically when it's ready.</p>

          {:else if exportState === "exporting"}
            <div class="exporting-state">
              <div class="exporting-state__visual">
                <div class="pulse-ring"></div>
                <div class="pulse-dot"></div>
              </div>
              <div class="exporting-state__text">
                <p class="exporting-state__label">Generating SQL…</p>
                <p class="exporting-state__timer">{fmtMs(elapsedMs)} elapsed</p>
              </div>
            </div>
            <div class="progress-track">
              <div class="progress-fill progress-fill--indeterminate"></div>
            </div>

          {:else if exportState === "done"}
            <div class="done-state">
              <div class="done-state__icon">
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                  <circle cx="10" cy="10" r="8" stroke="var(--success)" stroke-width="1.5"/>
                  <path d="M6.5 10l2.5 2.5 4.5-4.5" stroke="var(--success)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </div>
              <div class="done-state__info">
                <p class="done-state__title">Downloaded in {fmtMs(elapsedMs)}{exportSizeDisplay ? ` · ${exportSizeDisplay}` : ""}</p>
                <p class="done-state__filename">{exportedFilename}</p>
              </div>
            </div>
            <div class="done-actions">
              <button class="btn-export-again" onclick={reset}>
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <path d="M11 6.5A4.5 4.5 0 1 1 6.5 2M11 2v3H8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                Export again
              </button>
              <button class="btn-redownload" onclick={runExport}>
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <path d="M6.5 2v7M4 6.5l2.5 2.5 2.5-2.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
                  <path d="M2 11h9" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
                </svg>
                Download again
              </button>
            </div>

          {:else if exportState === "error"}
            <div class="error-state">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="6" stroke="var(--error)" stroke-width="1.3"/>
                <path d="M8 5v3.5M8 10.5v.5" stroke="var(--error)" stroke-width="1.4" stroke-linecap="round"/>
              </svg>
              <p>{errorMsg}</p>
            </div>
            <button class="btn-retry" onclick={runExport}>
              Try again
            </button>
          {/if}
        </div>
      </div>

      <!-- Stats (shown after successful export) -->
      {#if exportState === "done" && stats}
        <div class="stats-card">
          <div class="stats-card__head">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="7" cy="7" r="5.5" stroke="var(--success)" stroke-width="1.2"/>
              <path d="M4.5 7l2 2 3-3" stroke="var(--success)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <h3 class="stats-card__title">What was exported</h3>
            {#if stats.database}
              <span class="stats-card__db">{stats.database}</span>
            {/if}
          </div>
          <div class="stats-grid">
            {#if stats.tables !== undefined}
              <div class="stat-item">
                <span class="stat-item__num" style="color: var(--dv-table)">{stats.tables}</span>
                <span class="stat-item__label">Tables</span>
              </div>
            {/if}
            {#if stats.views !== undefined}
              <div class="stat-item">
                <span class="stat-item__num" style="color: var(--dv-column)">{stats.views}</span>
                <span class="stat-item__label">Views</span>
              </div>
            {/if}
            {#if stats.matViews !== undefined}
              <div class="stat-item">
                <span class="stat-item__num" style="color: var(--dv-index)">{stats.matViews}</span>
                <span class="stat-item__label">Mat. Views</span>
              </div>
            {/if}
            {#if stats.enums !== undefined}
              <div class="stat-item">
                <span class="stat-item__num" style="color: var(--pulse)">{stats.enums}</span>
                <span class="stat-item__label">Enums</span>
              </div>
            {/if}
          </div>
        </div>
      {/if}
    </div>

    <!-- Right: sidebar info -->
    <aside class="export-sidebar">
      <!-- What's included -->
      <div class="info-card">
        <div class="info-card__head">
          <h3 class="info-card__title">What's in the export</h3>
        </div>
        <div class="includes-list">
          {#each exportIncludes as item (item.label)}
            <div class="include-item">
              <div class="include-item__badge" style="color: {item.color}; background: color-mix(in oklab, {item.color} 10%, transparent); border-color: color-mix(in oklab, {item.color} 25%, transparent)">
                {item.icon}
              </div>
              <div class="include-item__body">
                <span class="include-item__label">{item.label}</span>
                <span class="include-item__desc">{item.desc}</span>
              </div>
            </div>
          {/each}
        </div>
      </div>

      <!-- Use cases -->
      <div class="info-card">
        <div class="info-card__head">
          <h3 class="info-card__title">What to use it for</h3>
        </div>
        <ul class="use-cases">
          <li>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path d="M2 6l2.5 2.5L10 3" stroke="var(--brand)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <span>Backup your schema before a risky migration</span>
          </li>
          <li>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path d="M2 6l2.5 2.5L10 3" stroke="var(--brand)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <span>Bootstrap a new database from an existing one</span>
          </li>
          <li>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path d="M2 6l2.5 2.5L10 3" stroke="var(--brand)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <span>Share schema with teammates or AI tools</span>
          </li>
          <li>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path d="M2 6l2.5 2.5L10 3" stroke="var(--brand)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <span>Version-control your schema in Git</span>
          </li>
          <li>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path d="M2 6l2.5 2.5L10 3" stroke="var(--brand)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <span>Use as input for the Schema Diff tool</span>
          </li>
        </ul>
      </div>

      <!-- Note -->
      <div class="note-card">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M7 1.5L11.5 11H2.5L7 1.5z" stroke="var(--warning)" stroke-width="1.1" stroke-linejoin="round"/>
          <path d="M7 5.5v2.5M7 9.5v.5" stroke="var(--warning)" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
        <div>
          <p class="note-card__title">Data not included</p>
          <p class="note-card__text">
            This only exports your schema — the structure. No actual row data. For a full data + schema backup, use the Backups section.
          </p>
        </div>
      </div>
    </aside>
  </div>
</div>

<style>
  .export-page {
    max-width: 1100px;
    margin: 0 auto;
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  /* Back link */
  .back-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.75rem;
    color: var(--text-muted);
    text-decoration: none;
    transition: color 0.15s;
    margin-bottom: 0.25rem;
  }
  .back-link:hover { color: var(--brand); }

  /* Page header */
  .page-header {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .page-header__body {
    display: flex;
    align-items: center;
    gap: 1rem;
  }

  .page-icon {
    width: 44px;
    height: 44px;
    border-radius: 11px;
    background: color-mix(in oklab, var(--brand) 10%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--brand) 20%, var(--border));
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .page-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    letter-spacing: -0.02em;
  }

  .page-sub {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.55;
  }

  .page-sub code {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 0 4px;
    border-radius: 3px;
    color: var(--text-primary);
  }

  /* Layout */
  .export-layout {
    display: grid;
    grid-template-columns: 1fr 320px;
    gap: 1.25rem;
    align-items: start;
  }

  .export-main {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  /* Card */
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .card__head {
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .card__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .card__body {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .card__footer {
    padding: 1rem 1.25rem;
    border-top: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .card__footer-note {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  /* Field */
  .field { display: flex; flex-direction: column; gap: 5px; }

  .field__label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .select-wrap {
    position: relative;
    display: inline-block;
    max-width: 200px;
  }

  .field__select {
    appearance: none;
    -webkit-appearance: none;
    padding: 0.5rem 2rem 0.5rem 0.75rem;
    font-family: var(--font-mono);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    cursor: pointer;
    width: 100%;
    transition: border-color 0.15s;
  }
  .field__select:focus { border-color: var(--brand); }
  .field__select:disabled { opacity: 0.5; cursor: not-allowed; }

  .select-chevron {
    position: absolute;
    right: 10px;
    top: 50%;
    transform: translateY(-50%);
    pointer-events: none;
    color: var(--text-muted);
  }

  .field__hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }
  .field__hint strong { color: var(--text-secondary); font-weight: 500; }

  /* Export summary */
  .export-summary {
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    overflow: hidden;
  }

  .export-summary__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.5rem 0.875rem;
    border-bottom: 1px solid var(--border);
  }

  .export-summary__row:last-child { border-bottom: none; }

  .export-summary__label {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-weight: 500;
    flex-shrink: 0;
  }

  .export-summary__val {
    font-size: 0.8125rem;
    color: var(--text-primary);
    text-align: right;
    word-break: break-all;
  }

  .export-summary__val.mono { font-family: var(--font-mono); font-size: 0.75rem; }

  /* Export button */
  .btn-export {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
    padding: 0.75rem 1.5rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    font-weight: 700;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: background 0.15s, transform 0.1s;
    box-shadow: 0 2px 12px color-mix(in oklab, var(--brand) 35%, transparent);
  }
  .btn-export:hover { background: var(--brand-hover); transform: translateY(-1px); }
  .btn-export:active { transform: none; }

  /* Exporting state */
  .exporting-state {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 0.5rem 0;
  }

  .exporting-state__visual {
    position: relative;
    width: 32px;
    height: 32px;
    flex-shrink: 0;
  }

  .pulse-ring {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    border: 2px solid color-mix(in oklab, var(--brand) 30%, transparent);
    animation: pulse-ring 1.5s ease-out infinite;
  }

  .pulse-dot {
    position: absolute;
    inset: 6px;
    border-radius: 50%;
    background: var(--brand);
    animation: pulse-dot 1.5s ease-in-out infinite;
  }

  @keyframes pulse-ring {
    0% { transform: scale(0.8); opacity: 1; }
    100% { transform: scale(1.4); opacity: 0; }
  }

  @keyframes pulse-dot {
    0%, 100% { transform: scale(1); opacity: 1; }
    50% { transform: scale(0.85); opacity: 0.7; }
  }

  .exporting-state__label {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 2px;
  }

  .exporting-state__timer {
    font-size: 0.75rem;
    font-family: var(--font-mono);
    color: var(--text-muted);
    margin: 0;
  }

  .progress-track {
    height: 3px;
    background: var(--border);
    border-radius: 999px;
    overflow: hidden;
  }

  .progress-fill--indeterminate {
    height: 100%;
    background: var(--brand);
    border-radius: 999px;
    animation: indeterminate 1.5s ease-in-out infinite;
  }

  @keyframes indeterminate {
    0% { transform: translateX(-100%) scaleX(0.5); }
    50% { transform: translateX(25%) scaleX(0.8); }
    100% { transform: translateX(200%) scaleX(0.5); }
  }

  /* Done state */
  .done-state {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    padding: 0.625rem 0.875rem;
    background: var(--success-subtle);
    border: 1px solid var(--success-border);
    border-radius: var(--radius-md);
    animation: fade-in 0.2s var(--ease-out) both;
  }

  .done-state__info { flex: 1; min-width: 0; }

  .done-state__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--success);
    margin: 0 0 2px;
  }

  .done-state__filename {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .done-actions {
    display: flex;
    gap: 0.5rem;
  }

  .btn-export-again {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.4375rem 0.875rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.15s;
  }
  .btn-export-again:hover { border-color: var(--border-strong); color: var(--text-primary); }

  .btn-redownload {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.4375rem 0.875rem;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }
  .btn-redownload:hover { background: var(--brand-hover); }

  /* Error state */
  .error-state {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.75rem 0.875rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    animation: fade-in 0.2s var(--ease-out) both;
  }
  .error-state p { font-size: 0.8125rem; color: var(--error); margin: 0; line-height: 1.5; }

  .btn-retry {
    padding: 0.4375rem 1rem;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: opacity 0.15s;
  }
  .btn-retry:hover { opacity: 0.88; }

  /* Stats card */
  .stats-card {
    background: var(--surface);
    border: 1px solid var(--success-border);
    border-radius: var(--radius-lg);
    overflow: hidden;
    animation: fade-in-up 0.25s var(--ease-out) both;
  }

  .stats-card__head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0.75rem 1.125rem;
    border-bottom: 1px solid var(--border);
    background: var(--success-subtle);
  }

  .stats-card__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
    flex: 1;
  }

  .stats-card__db {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-muted);
    background: var(--surface);
    border: 1px solid var(--border);
    padding: 1px 6px;
    border-radius: 4px;
  }

  .stats-grid {
    display: flex;
    padding: 1rem 1.125rem;
    gap: 1.5rem;
    flex-wrap: wrap;
  }

  .stat-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    min-width: 48px;
  }

  .stat-item__num {
    font-family: var(--font-mono);
    font-size: 1.5rem;
    font-weight: 700;
    line-height: 1;
  }

  .stat-item__label {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-weight: 500;
  }

  /* Sidebar */
  .export-sidebar {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    position: sticky;
    top: 1.5rem;
  }

  /* Info card */
  .info-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .info-card__head {
    padding: 0.75rem 1rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .info-card__title {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  /* Includes list */
  .includes-list {
    display: flex;
    flex-direction: column;
  }

  .include-item {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 0.625rem 1rem;
    border-bottom: 1px solid var(--border);
  }
  .include-item:last-child { border-bottom: none; }

  .include-item__badge {
    width: 22px;
    height: 22px;
    border-radius: 5px;
    border: 1px solid;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    flex-shrink: 0;
    margin-top: 1px;
  }

  .include-item__body {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .include-item__label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .include-item__desc {
    font-size: 0.75rem;
    color: var(--text-muted);
    line-height: 1.4;
  }

  /* Use cases */
  .use-cases {
    list-style: none;
    margin: 0;
    padding: 0.75rem 1rem;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .use-cases li {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.45;
  }

  .use-cases li svg { flex-shrink: 0; margin-top: 1px; }

  /* Note card */
  .note-card {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.875rem 1rem;
    background: color-mix(in oklab, var(--warning) 6%, var(--surface));
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-lg);
  }

  .note-card svg { flex-shrink: 0; margin-top: 1px; }

  .note-card__title {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--warning);
    margin: 0 0 3px;
  }

  .note-card__text {
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  @keyframes fade-in {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @keyframes fade-in-up {
    from { opacity: 0; transform: translateY(6px); }
    to { opacity: 1; transform: translateY(0); }
  }

  .mono { font-family: var(--font-mono); }

  /* Responsive */
  @media (max-width: 860px) {
    .export-layout { grid-template-columns: 1fr; }
    .export-sidebar { position: static; }
  }

  @media (max-width: 640px) {
    .export-page { padding: 1rem; }
    .page-header__body { flex-direction: column; align-items: flex-start; gap: 0.75rem; }
    .done-actions { flex-direction: column; }
    .done-actions button { width: 100%; }
  }
</style>