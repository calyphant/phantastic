<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/export/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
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

  // ── State ──
  type Format = "csv" | "json";
  type ExportPhase = "idle" | "exporting" | "done" | "error";

  const EXPORT_MAX_ROWS = 500_000; // Backend hard cap per the tables API doc.

  let format = $state<Format>("csv");
  let limitEnabled = $state(false);
  let limitRows = $state(10000);
  const initialSchemaName = $page.url.searchParams.get("schema") ?? "public";
  let schemaName = $state(initialSchemaName);
  let phase = $state<ExportPhase>("idle");
  let errorMsg = $state("");
  let downloadedBytes = $state(0);
  let rowCount = $state<number | null>(null);
  // Backend can cap the export below the requested limit based on tier. The response
  // headers X-Export-Row-Limit / X-Export-Truncated-At tell us so — surface that or
  // the user will think a partial export is complete.
  let truncatedAt = $state<number | null>(null);
  let effectiveLimit = $state<number | null>(null);

  // ── Row count estimate (for display) ──
  let estimatedRows = $state<number | null>(null);
  let loadingEstimate = $state(false);
  let availableSchemas = $state<string[]>([initialSchemaName]);

  async function loadSchemas() {
    try {
      const r = await api.engine.schema.schemas(connId!);
      if (r.ok && r.data.schemas.length) {
        availableSchemas = r.data.schemas;
        if (!availableSchemas.includes(schemaName)) schemaName = availableSchemas[0];
      }
    } catch { /* fall back to current schemaName */ }
  }

  function scopedMessage(status: number | undefined, fallback: string): string {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    return scoped?.message ?? fallback;
  }

  async function fetchEstimate() {
    loadingEstimate = true;
    try {
      const r = await api.engine.tables.queryRows(connId!, tableName!, { limit: 1 }, schemaName);
      if (r.ok) estimatedRows = r.data.total;
    } catch { /* silent */ }
    finally { loadingEstimate = false; }
  }

  async function startExport() {
    phase = "exporting";
    errorMsg = "";
    downloadedBytes = 0;
    rowCount = null;
    truncatedAt = null;
    effectiveLimit = null;

    try {
      const query: { schema_name?: string; limit?: number } = { schema_name: schemaName };
      if (limitEnabled) query.limit = Math.min(limitRows, EXPORT_MAX_ROWS);

      let response: Response;
      if (format === "csv") {
        response = await api.engine.tables.exportCsv(connId!, tableName!, query);
      } else {
        response = await api.engine.tables.exportJson(connId!, tableName!, query);
      }

      if (!response.ok) {
        errorMsg = scopedMessage(response.status, (await response.text()) || "Export failed. Try again.");
        phase = "error";
        return;
      }

      // Doc: X-Export-Row-Limit is the effective row cap after tier capping;
      // X-Export-Truncated-At is set only when the requested limit exceeded that cap.
      const limitHeader = response.headers.get("X-Export-Row-Limit");
      const truncHeader = response.headers.get("X-Export-Truncated-At");
      if (limitHeader) effectiveLimit = parseInt(limitHeader, 10) || null;
      if (truncHeader) truncatedAt = parseInt(truncHeader, 10) || null;

      // Stream the response so we can count rows/bytes as they arrive instead of
      // buffering-then-re-reading with blob.text() + JSON.parse. Chunks stay as
      // Uint8Array and get handed to Blob at the end without a second pass.
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      let newlines = 0;
      const reader = response.body?.getReader();
      if (reader) {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          chunks.push(value);
          bytes += value.byteLength;
          if (format === "csv") {
            for (let i = 0; i < value.length; i++) if (value[i] === 0x0A) newlines++;
          }
          downloadedBytes = bytes;
        }
      } else {
        // Older browser fallback: no ReadableStream. Buffer via blob().
        const bufBlob = await response.blob();
        chunks.push(new Uint8Array(await bufBlob.arrayBuffer()));
        bytes = bufBlob.size;
      }

      const mime = format === "csv" ? "text/csv" : "application/json";
      const blob = new Blob(chunks as BlobPart[], { type: mime });
      downloadedBytes = blob.size;
      // CSV row count = newlines minus header. JSON row count is unknowable without
      // parsing the whole file, and for large exports that's exactly what streaming
      // was meant to avoid — leave it null.
      rowCount = format === "csv" ? Math.max(0, newlines - 1) : null;

      // Trigger download
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${tableName}_${new Date().toISOString().slice(0, 10)}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      const rowLabel = rowCount !== null ? ` (${rowCount.toLocaleString()} rows)` : "";
      toast.success(`Export downloaded${rowLabel} — ${fmtBytes(downloadedBytes)}`);
      if (truncatedAt !== null) {
        toast.warning(
          `Export was capped at ${truncatedAt.toLocaleString()} rows`,
          `Your plan caps CSV/JSON exports at this size. Filter or paginate for the full data set.`,
        );
      }
      phase = "done";
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : "Export failed.";
      toast.error(errorMsg);
      phase = "error";
    }
  }

  function reset() {
    phase = "idle";
    errorMsg = "";
    downloadedBytes = 0;
    rowCount = null;
    truncatedAt = null;
    effectiveLimit = null;
  }

  function fmtBytes(b: number): string {
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / 1024 / 1024).toFixed(2)} MB`;
  }

  function fmtRows(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(0)}k`;
    return n.toString();
  }

  onMount(() => {
    loadSchemas();
    fetchEstimate();
  });
</script>

<svelte:head>
  <title>Export {tableName} — {conn?.name ?? ""}</title>
</svelte:head>

<div class="export-page">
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
      <div>
        <p class="breadcrumb">
          <span class="mono">{tableName}</span>
          <span class="bc-sep">/</span>
          Export
        </p>
        <h1 class="page-title">Export data</h1>
      </div>
    </div>
  </div>

  <div class="export-body">

    <!-- Table info card -->
    <div class="info-strip">
      <div class="info-strip__item">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <rect x="1" y="1" width="12" height="12" rx="1.5" stroke="var(--dv-table)" stroke-width="1.2"/>
          <path d="M1 5h12M5 5v8" stroke="var(--dv-table)" stroke-width="1.2"/>
        </svg>
        <span class="mono">{tableName}</span>
      </div>
      <div class="info-strip__sep">·</div>
      <div class="info-strip__item">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M2 7a5 5 0 1 1 10 0 5 5 0 0 1-10 0z" stroke="var(--text-muted)" stroke-width="1.1"/>
          <path d="M7 4.5V7l1.5 1" stroke="var(--text-muted)" stroke-width="1.1" stroke-linecap="round"/>
        </svg>
        {#if loadingEstimate}
          <span class="loading-shimmer" style="width: 60px; height: 12px;"></span>
        {:else if estimatedRows !== null}
          <span>~{fmtRows(estimatedRows)} rows</span>
        {:else}
          <span>Unknown row count</span>
        {/if}
      </div>
      <div class="info-strip__sep">·</div>
      <div class="info-strip__item">
        <span class="schema-chip">{schemaName}</span>
      </div>
    </div>

    {#if phase === "idle"}
      <!-- Config card -->
      <div class="config-card">
        <div class="config-card__section">
          <h2 class="config-section-title">
            <span class="step-num">1</span>
            Pick a format
          </h2>
          <div class="format-grid">
            <button
              class="format-option {format === 'csv' ? 'format-option--active' : ''}"
              onclick={() => (format = "csv")}
              type="button"
            >
              <div class="format-option__icon">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                  <rect x="3" y="2" width="14" height="18" rx="2" stroke="currentColor" stroke-width="1.4"/>
                  <path d="M17 2l4 4v14a2 2 0 0 1-2 2H7" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
                  <path d="M7 10h6M7 13h4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
                </svg>
              </div>
              <div class="format-option__text">
                <span class="format-option__name">CSV</span>
                <span class="format-option__desc">Spreadsheet-friendly, opens in Excel and Google Sheets</span>
              </div>
              <div class="format-option__check {format === 'csv' ? 'format-option__check--on' : ''}">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M2 6l3 3 5-5" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </div>
            </button>

            <button
              class="format-option {format === 'json' ? 'format-option--active' : ''}"
              onclick={() => (format = "json")}
              type="button"
            >
              <div class="format-option__icon">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                  <path d="M7 3H4a1 1 0 0 0-1 1v4c0 1.5-1 2-1 2s1 .5 1 2v4a1 1 0 0 0 1 1h3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
                  <path d="M17 3h3a1 1 0 0 1 1 1v4c0 1.5 1 2 1 2s-1 .5-1 2v4a1 1 0 0 1-1 1h-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
                  <circle cx="12" cy="12" r="1.5" fill="currentColor"/>
                  <circle cx="8.5" cy="12" r="1" fill="currentColor"/>
                  <circle cx="15.5" cy="12" r="1" fill="currentColor"/>
                </svg>
              </div>
              <div class="format-option__text">
                <span class="format-option__name">JSON</span>
                <span class="format-option__desc">Array of objects — great for APIs and code</span>
              </div>
              <div class="format-option__check {format === 'json' ? 'format-option__check--on' : ''}">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M2 6l3 3 5-5" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </div>
            </button>
          </div>
        </div>

        <div class="config-divider"></div>

        <div class="config-card__section">
          <h2 class="config-section-title">
            <span class="step-num">2</span>
            Limit rows (optional)
          </h2>
          <div class="limit-row">
            <label class="toggle-label">
              <input
                type="checkbox"
                bind:checked={limitEnabled}
                class="toggle-checkbox"
              />
              <span class="toggle-track" class:on={limitEnabled}>
                <span class="toggle-thumb" class:on={limitEnabled}></span>
              </span>
              <span>Limit to first</span>
            </label>
            <input
              type="number"
              bind:value={limitRows}
              min="1"
              max={EXPORT_MAX_ROWS}
              disabled={!limitEnabled}
              class="limit-input {!limitEnabled ? 'limit-input--disabled' : ''}"
            />
            <span class="limit-label">rows</span>
          </div>
          {#if !limitEnabled && estimatedRows !== null && estimatedRows > 50000}
            <div class="limit-warning">
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                <path d="M6.5 1.5L11.5 11H1.5L6.5 1.5z" stroke="var(--warning)" stroke-width="1.1" stroke-linejoin="round"/>
                <path d="M6.5 5v3M6.5 9.5v.5" stroke="var(--warning)" stroke-width="1.2" stroke-linecap="round"/>
              </svg>
              <span>This table has ~{fmtRows(estimatedRows)} rows. Exporting everything might take a while and produce a big file.</span>
            </div>
          {/if}
        </div>

        <div class="config-divider"></div>

        <div class="config-card__section">
          <h2 class="config-section-title">
            <span class="step-num">3</span>
            Schema
          </h2>
          <select
            class="schema-select"
            value={schemaName}
            onchange={(e) => { schemaName = (e.currentTarget as HTMLSelectElement).value; fetchEstimate(); }}
          >
            {#each availableSchemas as s (s)}
              <option value={s}>{s}</option>
            {/each}
          </select>
        </div>

        <div class="config-card__footer">
          <div class="export-summary">
            <span class="summary-chip summary-chip--format">.{format}</span>
            {#if limitEnabled}
              <span class="summary-chip">first {limitRows.toLocaleString()} rows</span>
            {:else if estimatedRows !== null}
              <span class="summary-chip">all ~{fmtRows(estimatedRows)} rows</span>
            {/if}
            <span class="summary-chip">schema: {schemaName}</span>
          </div>
          <button class="btn-export" onclick={startExport}>
            <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
              <path d="M7.5 2v8M5 8l2.5 2.5L10 8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M1.5 13h12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
            Download {format.toUpperCase()}
          </button>
        </div>
      </div>

    {:else if phase === "exporting"}
      <div class="status-card status-card--loading">
        <div class="status-card__visual">
          <div class="export-animation">
            <div class="export-rings">
              <div class="anim-ring anim-ring-1"></div>
              <div class="anim-ring anim-ring-2"></div>
              <div class="anim-ring anim-ring-3"></div>
            </div>
            <div class="export-icon">
              <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
                <path d="M11 3v11M8 11l3 3 3-3" stroke="var(--brand)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M3 18h16" stroke="var(--brand)" stroke-width="1.8" stroke-linecap="round"/>
              </svg>
            </div>
          </div>
        </div>
        <div class="status-card__text">
          <h2 class="status-card__title">Exporting your data…</h2>
          <p class="status-card__sub">
            We're fetching your rows and packaging them into a <strong>.{format}</strong> file.
            This usually takes just a second.
          </p>
        </div>
      </div>

    {:else if phase === "done"}
      <div class="status-card status-card--success">
        <div class="status-card__visual">
          <div class="success-circle">
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
              <path d="M6 14l5 5 11-11" stroke="var(--success)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </div>
        </div>
        <div class="status-card__text">
          <h2 class="status-card__title">Download started!</h2>
          <p class="status-card__sub">
            Your file should be in your downloads folder. Check your browser's download bar if it didn't pop up.
          </p>
        </div>
        {#if truncatedAt !== null}
          <div class="trunc-banner" role="status">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path d="M7 1.5L12.5 12h-11L7 1.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
              <path d="M7 5v3.5M7 10v.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
            <div>
              <p class="trunc-banner__title">Export truncated at {truncatedAt.toLocaleString()} rows</p>
              <p class="trunc-banner__body">
                Your plan caps CSV / JSON exports at this size. Filter the table or paginate through
                <span class="mono">/rows/query</span> for the full data set.
              </p>
            </div>
          </div>
        {:else if effectiveLimit !== null && limitEnabled && limitRows > effectiveLimit}
          <div class="trunc-banner" role="status">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path d="M7 1.5L12.5 12h-11L7 1.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
              <path d="M7 5v3.5M7 10v.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
            <div>
              <p class="trunc-banner__title">Requested more than your plan allows</p>
              <p class="trunc-banner__body">Effective row cap for this export was {effectiveLimit.toLocaleString()} rows.</p>
            </div>
          </div>
        {/if}
        <div class="done-stats">
          {#if rowCount !== null}
            <div class="done-stat">
              <span class="done-stat__val mono">{rowCount.toLocaleString()}</span>
              <span class="done-stat__label">rows</span>
            </div>
          {/if}
          <div class="done-stat">
            <span class="done-stat__val mono">{fmtBytes(downloadedBytes)}</span>
            <span class="done-stat__label">file size</span>
          </div>
          <div class="done-stat">
            <span class="done-stat__val">.{format}</span>
            <span class="done-stat__label">format</span>
          </div>
        </div>
        <div class="done-actions">
          <button class="btn-export" onclick={startExport}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M2 7a5 5 0 1 1 2 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
              <path d="M2 4v3H5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            Download again
          </button>
          <button
            class="btn-secondary"
            onclick={() => { format = format === "csv" ? "json" : "csv"; reset(); }}
          >
            Switch to {format === "csv" ? "JSON" : "CSV"}
          </button>
          <button
            class="btn-ghost"
            onclick={() => goto(`/w/${slug}/connections/${connId}/tables/${tableName}?schema=${encodeURIComponent(schemaName)}`)}
          >
            Back to table
          </button>
        </div>
      </div>

    {:else if phase === "error"}
      <div class="status-card status-card--error">
        <div class="status-card__visual">
          <div class="error-circle">
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
              <path d="M8 8l12 12M20 8L8 20" stroke="var(--error)" stroke-width="2.5" stroke-linecap="round"/>
            </svg>
          </div>
        </div>
        <div class="status-card__text">
          <h2 class="status-card__title">Export failed</h2>
          <p class="status-card__sub">{errorMsg}</p>
        </div>
        <div class="done-actions">
          <button class="btn-export" onclick={reset}>Try again</button>
          <button
            class="btn-ghost"
            onclick={() => goto(`/w/${slug}/connections/${connId}/tables/${tableName}?schema=${encodeURIComponent(schemaName)}`)}
          >
            Back to table
          </button>
        </div>
      </div>
    {/if}

    <!-- Tips section -->
    {#if phase === "idle"}
      <div class="tips-section">
        <h3 class="tips-title">Quick tips</h3>
        <div class="tips-grid">
          <div class="tip">
            <div class="tip__icon tip__icon--csv">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M2 7a5 5 0 1 1 10 0 5 5 0 0 1-10 0z" stroke="currentColor" stroke-width="1.2"/>
                <path d="M7 4v3.5l2 1.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
              </svg>
            </div>
            <div>
              <p class="tip__head">CSV = spreadsheet people love it</p>
              <p class="tip__body">Opens right in Excel, Numbers, or Google Sheets. Best for sharing with non-developers.</p>
            </div>
          </div>
          <div class="tip">
            <div class="tip__icon tip__icon--json">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M4 2H2a1 1 0 0 0-1 1v3c0 .8-.5 1-.5 1s.5.2.5 1v3a1 1 0 0 0 1 1h2M10 2h2a1 1 0 0 1 1 1v3c0 .8.5 1 .5 1s-.5.2-.5 1v3a1 1 0 0 1-1 1h-2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
              </svg>
            </div>
            <div>
              <p class="tip__head">JSON = developer-friendly</p>
              <p class="tip__body">Each row becomes an object with named keys. Easy to parse in any language.</p>
            </div>
          </div>
          <div class="tip">
            <div class="tip__icon tip__icon--limit">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M7 1v12M4 8l3 3 3-3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>
            <div>
              <p class="tip__head">Big table? Set a row limit</p>
              <p class="tip__body">For tables with millions of rows, export a sample first to check the structure.</p>
            </div>
          </div>
        </div>
      </div>
    {/if}
  </div>
</div>

<style>
  .export-page {
    max-width: 720px;
    margin: 0 auto;
    padding: 1.5rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  /* ── Header ── */
  .page-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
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

  .breadcrumb {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0 0 3px;
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .bc-sep { opacity: 0.4; }
  .mono { font-family: var(--font-mono); }

  .page-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.02em;
  }

  /* ── Info strip ── */
  .info-strip {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.625rem 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    flex-wrap: wrap;
  }

  .info-strip__item {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }

  .info-strip__sep { color: var(--border-strong); font-size: 0.875rem; }

  .schema-chip {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    background: var(--brand-subtle);
    color: var(--brand);
    border: 1px solid var(--brand-border);
    padding: 1px 7px;
    border-radius: 4px;
  }

  .loading-shimmer {
    display: inline-block;
    border-radius: 3px;
    background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%);
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }
  @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

  /* ── Config card ── */
  .config-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .config-card__section {
    padding: 1.5rem;
  }

  .config-divider {
    height: 1px;
    background: var(--border);
  }

  .config-section-title {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 1.125rem;
  }

  .step-num {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--brand);
    color: #fff;
    font-size: 0.6875rem;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  /* ── Format grid ── */
  .format-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.75rem;
  }

  .format-option {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    padding: 1rem 1.125rem;
    background: var(--surface-subtle);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-lg);
    cursor: pointer;
    text-align: left;
    transition: all 0.15s;
    position: relative;
  }

  .format-option:hover {
    border-color: var(--border-strong);
    background: var(--surface);
  }

  .format-option--active {
    border-color: var(--brand);
    background: color-mix(in oklab, var(--brand) 4%, var(--surface));
    box-shadow: 0 0 0 3px var(--brand-subtle);
  }

  .format-option__icon {
    color: var(--text-muted);
    flex-shrink: 0;
    transition: color 0.15s;
  }

  .format-option--active .format-option__icon { color: var(--brand); }

  .format-option__text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    min-width: 0;
  }

  .format-option__name {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    font-family: var(--font-mono);
  }

  .format-option__desc {
    font-size: 0.75rem;
    color: var(--text-muted);
    line-height: 1.4;
  }

  .format-option__check {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 1.5px solid var(--border);
    background: var(--surface);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: all 0.15s;
  }

  .format-option__check--on {
    background: var(--brand);
    border-color: var(--brand);
  }

  /* ── Limit row ── */
  .limit-row {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    flex-wrap: wrap;
  }

  .toggle-label {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    user-select: none;
  }

  .toggle-checkbox { display: none; }

  .toggle-track {
    width: 34px;
    height: 18px;
    border-radius: 999px;
    background: var(--border-strong);
    position: relative;
    transition: background 0.2s;
    flex-shrink: 0;
  }

  .toggle-track.on { background: var(--brand); }

  .toggle-thumb {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: white;
    position: absolute;
    top: 3px;
    left: 3px;
    transition: transform 0.2s;
    box-shadow: 0 1px 3px rgba(0,0,0,0.2);
  }

  .toggle-thumb.on { transform: translateX(16px); }

  .limit-input {
    width: 100px;
    padding: 0.375rem 0.625rem;
    font-family: var(--font-mono);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition: border-color 0.15s;
  }
  .limit-input:focus { border-color: var(--brand); }
  .limit-input--disabled { opacity: 0.4; pointer-events: none; }

  .limit-label {
    font-size: 0.8125rem;
    color: var(--text-muted);
  }

  .limit-warning {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    margin-top: 0.75rem;
    padding: 0.625rem 0.875rem;
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .trunc-banner {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 0.75rem 1rem;
    background: color-mix(in oklab, var(--warning) 10%, var(--surface));
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
    color: var(--warning);
    max-width: 420px;
  }
  .trunc-banner__title { margin: 0 0 3px; font-size: 0.8125rem; font-weight: 600; color: var(--warning); }
  .trunc-banner__body { margin: 0; font-size: 0.75rem; color: var(--text-secondary); line-height: 1.5; }

  /* ── Schema select ── */
  .schema-select {
    padding: 0.4375rem 0.75rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    cursor: pointer;
    transition: border-color 0.15s;
  }
  .schema-select:focus { border-color: var(--brand); }

  /* ── Config footer ── */
  .config-card__footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1.125rem 1.5rem;
    background: var(--surface-subtle);
    border-top: 1px solid var(--border);
    flex-wrap: wrap;
  }

  .export-summary {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .summary-chip {
    padding: 2px 9px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .summary-chip--format {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
    font-weight: 700;
    font-family: var(--font-mono);
  }

  /* ── Buttons ── */
  .btn-export {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 0.5625rem 1.25rem;
    background: var(--brand);
    color: #fff;
    font-size: 0.875rem;
    font-weight: 700;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: background 0.15s, box-shadow 0.15s;
    box-shadow: 0 2px 8px color-mix(in oklab, var(--brand) 25%, transparent);
    white-space: nowrap;
  }
  .btn-export:hover { background: var(--brand-hover); }

  .btn-secondary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: var(--surface);
    color: var(--text-secondary);
    font-size: 0.875rem;
    font-weight: 500;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.15s;
  }
  .btn-secondary:hover { border-color: var(--border-strong); color: var(--text-primary); }

  .btn-ghost {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: none;
    color: var(--text-muted);
    font-size: 0.875rem;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: color 0.15s;
  }
  .btn-ghost:hover { color: var(--text-primary); }

  /* ── Status cards ── */
  .status-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    padding: 2.5rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.25rem;
    text-align: center;
    animation: fade-up 0.25s ease both;
  }

  @keyframes fade-up {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }

  .status-card--loading { border-color: var(--brand-border); }
  .status-card--success { border-color: color-mix(in oklab, var(--success) 30%, var(--border)); }
  .status-card--error { border-color: color-mix(in oklab, var(--error) 30%, var(--border)); }

  .status-card__visual { margin-bottom: 0.25rem; }

  .status-card__title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.02em;
  }

  .status-card__sub {
    font-size: 0.9rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.6;
    max-width: 38ch;
  }

  /* Loading animation */
  .export-animation {
    position: relative;
    width: 72px;
    height: 72px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .export-rings {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .anim-ring {
    position: absolute;
    border-radius: 50%;
    border: 2px solid transparent;
    border-top-color: var(--brand);
    animation: spin 1.4s linear infinite;
  }

  .anim-ring-1 { width: 72px; height: 72px; opacity: 0.8; }
  .anim-ring-2 { width: 52px; height: 52px; opacity: 0.5; animation-direction: reverse; animation-duration: 1s; }
  .anim-ring-3 { width: 34px; height: 34px; opacity: 0.3; animation-duration: 0.8s; }

  @keyframes spin { to { transform: rotate(360deg); } }

  .export-icon {
    position: relative;
    z-index: 2;
  }

  /* Success/Error circles */
  .success-circle,
  .error-circle {
    width: 72px;
    height: 72px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    animation: pop-in 0.4s cubic-bezier(0.34, 1.56, 0.64, 1) both;
  }

  .success-circle {
    background: color-mix(in oklab, var(--success) 10%, transparent);
    border: 2px solid color-mix(in oklab, var(--success) 30%, transparent);
  }

  .error-circle {
    background: color-mix(in oklab, var(--error) 10%, transparent);
    border: 2px solid color-mix(in oklab, var(--error) 30%, transparent);
  }

  @keyframes pop-in {
    from { transform: scale(0); opacity: 0; }
    to { transform: scale(1); opacity: 1; }
  }

  /* Done stats */
  .done-stats {
    display: flex;
    gap: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    overflow: hidden;
    background: var(--surface-subtle);
  }

  .done-stat {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 0.875rem 1.5rem;
    gap: 3px;
    border-right: 1px solid var(--border);
  }
  .done-stat:last-child { border-right: none; }

  .done-stat__val {
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text-primary);
    line-height: 1;
  }

  .done-stat__label {
    font-size: 0.625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }

  .done-actions {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    justify-content: center;
  }

  /* ── Tips ── */
  .tips-section {
    padding-top: 0.5rem;
  }

  .tips-title {
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
    margin: 0 0 0.875rem;
  }

  .tips-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.75rem;
  }

  .tip {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 0.875rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .tip__icon {
    width: 28px;
    height: 28px;
    border-radius: 7px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .tip__icon--csv { background: color-mix(in oklab, var(--success) 12%, var(--surface-subtle)); color: var(--success); }
  .tip__icon--json { background: color-mix(in oklab, var(--brand) 12%, var(--surface-subtle)); color: var(--brand); }
  .tip__icon--limit { background: color-mix(in oklab, var(--warning) 12%, var(--surface-subtle)); color: var(--warning); }

  .tip__head {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 3px;
  }

  .tip__body {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  @media (max-width: 640px) {
    .export-page { padding: 1rem 1rem 3rem; }
    .format-grid { grid-template-columns: 1fr; }
    .tips-grid { grid-template-columns: 1fr; }
    .done-stats { flex-direction: column; }
    .done-stat { border-right: none; border-bottom: 1px solid var(--border); }
    .done-stat:last-child { border-bottom: none; }
  }
</style>