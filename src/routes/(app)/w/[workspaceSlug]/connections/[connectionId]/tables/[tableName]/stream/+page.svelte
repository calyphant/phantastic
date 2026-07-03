<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/stream/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const tableName = $derived($page.params.tableName);

  // ── Stream state ──
  type StreamPhase = "idle" | "connecting" | "streaming" | "done" | "error" | "cancelled";

  let phase = $state<StreamPhase>("idle");
  let columns = $state<string[]>([]);
  let rows = $state<Record<string, unknown>[]>([]);
  let rowCount = $state(0);
  let errorMsg = $state("");
  let chunkSize = $state(500);
  let maxBuffer = $state(5000); // display cap — prevents memory blow up
  let bufferFull = $state(false);
  let paused = $state(false);
  let pendingRows = $state<Record<string, unknown>[]>([]);
  let streamDone = $state(false);

  let abortController = $state<AbortController | null>(null);

  // ── Search / filter ──
  let searchText = $state("");
  let pinnedRows = $state<Set<number>>(new Set());
  let showPinned = $state(false);

  // ── Auto-scroll ──
  let autoScroll = $state(true);
  let tableEl = $state<HTMLDivElement | undefined>(undefined);

  // ── Timings ──
  let startedAt = $state<number | null>(null);
  let elapsed = $state(0);
  let elapsedTimer: ReturnType<typeof setInterval> | null = null;

  async function startStream() {
    phase = "connecting";
    errorMsg = "";
    columns = [];
    rows = [];
    rowCount = 0;
    bufferFull = false;
    paused = false;
    pendingRows = [];
    streamDone = false;
    startedAt = Date.now();
    elapsed = 0;

    elapsedTimer = setInterval(() => {
      elapsed = startedAt ? Math.floor((Date.now() - startedAt) / 1000) : 0;
    }, 1000);

    const abort = new AbortController();
    abortController = abort;

    try {
      const result = await api.engine.tables.streamRowEvents(connId!, tableName!, "public", {
        signal: abort.signal,
      });

      if (!result.ok) {
        errorMsg = result.error.error ?? "Failed to connect to stream.";
        phase = "error";
        stopTimer();
        return;
      }

      phase = "streaming";

      for await (const event of result.stream) {
        if (abort.signal.aborted) break;

        if ("type" in event) {
          if (event.type === "chunk") {
            if (event.columns && columns.length === 0) {
              columns = event.columns;
            }
            if (event.rows && event.rows.length > 0) {
              rowCount += event.rows.length;
              if (paused) {
                pendingRows = [...pendingRows, ...event.rows];
              } else {
                appendRows(event.rows);
              }
            }
          } else if (event.type === "done") {
            streamDone = true;
            phase = "done";
            stopTimer();
          } else if (event.type === "error") {
            errorMsg = event.error ?? "Stream error.";
            phase = "error";
            stopTimer();
          }
        } else if ("chunk" in event && "rows" in event) {
          const evRows = event.rows as Record<string, unknown>[];
          rowCount += evRows.length;
          if (paused) {
            pendingRows = [...pendingRows, ...evRows];
          } else {
            appendRows(evRows);
          }
        } else if ("done" in event && (event as { done: boolean }).done) {
          streamDone = true;
          phase = "done";
          stopTimer();
        }
      }

      if (!streamDone && phase === "streaming") {
        phase = "done";
        stopTimer();
      }
    } catch (err) {
      const isAbort =
        abort.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError");
      if (!isAbort) {
        errorMsg = err instanceof Error ? err.message : "Stream failed.";
        phase = "error";
      } else {
        phase = "cancelled";
      }
      stopTimer();
    }
  }

  function appendRows(newRows: Record<string, unknown>[]) {
    if (rows.length + newRows.length > maxBuffer) {
      bufferFull = true;
      // Trim from head to keep it at maxBuffer
      const combined = [...rows, ...newRows];
      rows = combined.slice(combined.length - maxBuffer);
    } else {
      rows = [...rows, ...newRows];
    }
    if (autoScroll && tableEl) {
      requestAnimationFrame(() => {
        tableEl?.scrollTo({ top: tableEl.scrollHeight, behavior: "smooth" });
      });
    }
  }

  function resume() {
    if (!paused) return;
    paused = false;
    if (pendingRows.length > 0) {
      appendRows(pendingRows);
      pendingRows = [];
    }
  }

  function togglePause() {
    if (paused) {
      resume();
    } else {
      paused = true;
    }
  }

  function stopStream() {
    abortController?.abort();
    phase = "cancelled";
    stopTimer();
    toast.info("Stream stopped");
  }

  function stopTimer() {
    if (elapsedTimer) { clearInterval(elapsedTimer); elapsedTimer = null; }
  }

  function reset() {
    stopTimer();
    columns = [];
    rows = [];
    rowCount = 0;
    errorMsg = "";
    pendingRows = [];
    bufferFull = false;
    paused = false;
    streamDone = false;
    phase = "idle";
    elapsed = 0;
    startedAt = null;
    searchText = "";
    pinnedRows.clear();
    showPinned = false;
    autoScroll = true;
  }

  function cellDisplay(val: unknown): string {
    if (val === null || val === undefined) return "NULL";
    if (typeof val === "object") return JSON.stringify(val);
    return String(val);
  }

  function isNull(val: unknown): boolean {
    return val === null || val === undefined;
  }

  function fmtElapsed(s: number): string {
    if (s < 60) return `${s}s`;
    return `${Math.floor(s / 60)}m ${s % 60}s`;
  }

  function copyRow(row: Record<string, unknown>) {
    navigator.clipboard?.writeText(JSON.stringify(row, null, 2));
    toast.success("Row copied as JSON");
  }

  const filteredRows = $derived(() => {
    if (!searchText.trim()) return rows;
    const q = searchText.toLowerCase();
    return rows.filter((row) =>
      Object.values(row).some((v) => String(v ?? "").toLowerCase().includes(q))
    );
  });

  const isActive = $derived(phase === "streaming" || phase === "connecting");
  const displayRows = $derived(showPinned
    ? rows.filter((_, i) => pinnedRows.has(i))
    : filteredRows()
  );

  onDestroy(() => {
    abortController?.abort();
    stopTimer();
  });
</script>

<svelte:head>
  <title>Stream {tableName} — {conn?.name ?? ""}</title>
</svelte:head>

<div class="stream-page">
  <!-- Header -->
  <div class="page-header">
    <div class="page-header__left">
      <button
        class="back-btn"
        onclick={() => goto(`/w/${slug}/connections/${connId}/tables/${tableName}`)}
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
          Live Stream
        </p>
        <h1 class="page-title">
          Live data stream
          {#if isActive}
            <span class="live-badge">
              <span class="live-dot"></span>
              LIVE
            </span>
          {/if}
        </h1>
      </div>
    </div>

    <!-- Top controls -->
    <div class="page-header__actions">
      {#if phase === "idle" || phase === "done" || phase === "cancelled" || phase === "error"}
        <button class="btn-stream" onclick={startStream}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path d="M3 2.5l7 4-7 4V2.5z" fill="currentColor"/>
          </svg>
          Start stream
        </button>
      {:else if isActive}
        <button class="btn-pause {paused ? 'btn-pause--paused' : ''}" onclick={togglePause}>
          {#if paused}
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <path d="M3 2.5l7 4-7 4V2.5z" fill="currentColor"/>
            </svg>
            Resume
          {:else}
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
              <rect x="2" y="2.5" width="3.5" height="8" rx="0.5" fill="currentColor"/>
              <rect x="7.5" y="2.5" width="3.5" height="8" rx="0.5" fill="currentColor"/>
            </svg>
            Pause
          {/if}
        </button>
        <button class="btn-stop" onclick={stopStream}>
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <rect x="2.5" y="2.5" width="8" height="8" rx="1" fill="currentColor"/>
          </svg>
          Stop
        </button>
      {/if}
    </div>
  </div>

  <!-- Status bar -->
  <div class="status-bar">
    <div class="status-bar__left">
      <!-- Phase indicator -->
      <div class="phase-indicator phase-indicator--{phase}">
        {#if phase === "idle"}
          <div class="phase-dot phase-dot--idle"></div>
          <span>Ready to stream</span>
        {:else if phase === "connecting"}
          <div class="phase-dot phase-dot--connecting"></div>
          <span>Connecting…</span>
        {:else if phase === "streaming"}
          <div class="phase-dot phase-dot--streaming"></div>
          <span>{paused ? "Paused" : "Streaming"}</span>
        {:else if phase === "done"}
          <div class="phase-dot phase-dot--done"></div>
          <span>Complete</span>
        {:else if phase === "cancelled"}
          <div class="phase-dot phase-dot--idle"></div>
          <span>Stopped</span>
        {:else if phase === "error"}
          <div class="phase-dot phase-dot--error"></div>
          <span>Error</span>
        {/if}
      </div>

      {#if rowCount > 0}
        <div class="status-bar__stat">
          <span class="stat-val mono">{rowCount.toLocaleString()}</span>
          <span class="stat-label">rows received</span>
        </div>
      {/if}

      {#if rows.length > 0 && rows.length !== rowCount}
        <div class="status-bar__stat">
          <span class="stat-val mono">{rows.length.toLocaleString()}</span>
          <span class="stat-label">in view</span>
        </div>
      {/if}

      {#if phase !== "idle"}
        <div class="status-bar__stat">
          <span class="stat-val mono">{fmtElapsed(elapsed)}</span>
          <span class="stat-label">elapsed</span>
        </div>
      {/if}

      {#if paused && pendingRows.length > 0}
        <div class="paused-badge">
          <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
            <rect x="1.5" y="1.5" width="3" height="8" rx="0.5" fill="var(--warning)"/>
            <rect x="6.5" y="1.5" width="3" height="8" rx="0.5" fill="var(--warning)"/>
          </svg>
          {pendingRows.length.toLocaleString()} rows buffered
          <button class="paused-resume" onclick={resume}>Resume now</button>
        </div>
      {/if}

      {#if bufferFull}
        <div class="buffer-badge">
          <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
            <path d="M5.5 1.5L9.5 9H1.5L5.5 1.5z" stroke="currentColor" stroke-width="0.9" stroke-linejoin="round"/>
            <path d="M5.5 4.5v2.5M5.5 8.5v.5" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/>
          </svg>
          Showing last {maxBuffer.toLocaleString()} rows (buffer limit)
        </div>
      {/if}
    </div>

    <div class="status-bar__right">
      {#if rows.length > 0}
        <!-- Auto-scroll toggle -->
        <label class="autoscroll-toggle">
          <input type="checkbox" bind:checked={autoScroll} class="sr-only"/>
          <span class="toggle-mini" class:on={autoScroll}></span>
          <span class="toggle-mini-label">Auto-scroll</span>
        </label>

        <!-- Search -->
        <div class="search-wrap">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" class="search-icon">
            <circle cx="5.5" cy="5.5" r="3.5" stroke="currentColor" stroke-width="1.1"/>
            <path d="M8.5 8.5l2 2" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
          </svg>
          <input
            type="text"
            bind:value={searchText}
            placeholder="Filter rows…"
            class="search-input"
          />
          {#if searchText}
            <button class="search-clear" onclick={() => (searchText = "")} aria-label="Clear search">
              <svg width="9" height="9" viewBox="0 0 9 9" fill="none">
                <path d="M1 1l7 7M8 1L1 8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
              </svg>
            </button>
          {/if}
        </div>
      {/if}
    </div>
  </div>

  <!-- Error banner -->
  {#if phase === "error"}
    <div class="error-banner">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <circle cx="7" cy="7" r="5.5" stroke="var(--error)" stroke-width="1.2"/>
        <path d="M7 4.5v3M7 9.5v.5" stroke="var(--error)" stroke-width="1.4" stroke-linecap="round"/>
      </svg>
      <span>{errorMsg}</span>
      <button class="error-retry" onclick={() => { reset(); startStream(); }}>Retry</button>
    </div>
  {/if}

  <!-- Main content area -->
  <div class="stream-body">

    <!-- IDLE state -->
    {#if phase === "idle"}
      <div class="idle-state">
        <div class="idle-state__visual">
          <!-- Animated wave graphic -->
          <div class="stream-visual">
            <div class="wave-bars">
              {#each { length: 12 } as _, i (i)}
                <div
                  class="wave-bar"
                  style="animation-delay: {i * 0.08}s; height: {20 + Math.sin(i * 0.8) * 14}px"
                ></div>
              {/each}
            </div>
          </div>
        </div>
        <div class="idle-state__text">
          <h2 class="idle-title">Ready to stream <span class="mono">{tableName}</span></h2>
          <p class="idle-sub">
            When you hit Start, we'll open a live connection to your database and
            stream every row directly into this view — no pagination, no waiting.
          </p>
        </div>
        <div class="idle-config">
          <div class="config-row">
            <label class="config-label" for="chunk-size">Chunk size</label>
            <select id="chunk-size" class="config-select" bind:value={chunkSize}>
              <option value={100}>100 rows/chunk</option>
              <option value={250}>250 rows/chunk</option>
              <option value={500}>500 rows/chunk</option>
              <option value={1000}>1,000 rows/chunk</option>
            </select>
          </div>
          <div class="config-row">
            <label class="config-label" for="max-buffer">Display buffer</label>
            <select id="max-buffer" class="config-select" bind:value={maxBuffer}>
              <option value={1000}>1,000 rows</option>
              <option value={2500}>2,500 rows</option>
              <option value={5000}>5,000 rows</option>
              <option value={10000}>10,000 rows</option>
            </select>
          </div>
        </div>
        <button class="btn-start-big" onclick={startStream}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M4 3l9 5-9 5V3z" fill="currentColor"/>
          </svg>
          Start streaming
        </button>
        <div class="idle-hints">
          <div class="hint-item">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <circle cx="6" cy="6" r="4.5" stroke="var(--success)" stroke-width="1"/>
              <path d="M3.5 6l1.5 1.5 3-3" stroke="var(--success)" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            Pause anytime without losing data
          </div>
          <div class="hint-item">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <circle cx="6" cy="6" r="4.5" stroke="var(--success)" stroke-width="1"/>
              <path d="M3.5 6l1.5 1.5 3-3" stroke="var(--success)" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            Filter rows in real-time as they arrive
          </div>
          <div class="hint-item">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <circle cx="6" cy="6" r="4.5" stroke="var(--success)" stroke-width="1"/>
              <path d="M3.5 6l1.5 1.5 3-3" stroke="var(--success)" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            Buffer limit protects your browser memory
          </div>
        </div>
      </div>

    <!-- CONNECTING state -->
    {:else if phase === "connecting"}
      <div class="connecting-state">
        <div class="connecting-pulse">
          <div class="pulse-ring pulse-ring-1"></div>
          <div class="pulse-ring pulse-ring-2"></div>
          <div class="connecting-icon">
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
              <path d="M11 3a8 8 0 1 1 0 16A8 8 0 0 1 11 3z" stroke="var(--brand)" stroke-width="1.5" stroke-dasharray="4 2"/>
              <circle cx="11" cy="11" r="3" fill="var(--brand)"/>
            </svg>
          </div>
        </div>
        <p class="connecting-text">Opening stream connection…</p>
        <p class="connecting-sub">Talking to your database. Usually just a second.</p>
      </div>

    <!-- DATA TABLE -->
    {:else if columns.length > 0 || rows.length > 0}
      <div class="data-area" bind:this={tableEl}>
        <!-- Column headers -->
        {#if columns.length > 0}
          <div class="grid-head">
            <div class="grid-cell grid-cell--head grid-cell--num">#</div>
            {#each columns as col (col)}
              <div class="grid-cell grid-cell--head">{col}</div>
            {/each}
            <div class="grid-cell grid-cell--head grid-cell--actions-head"></div>
          </div>
        {/if}

        <!-- Rows -->
        {#if searchText && displayRows.length === 0}
          <div class="search-empty">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
              <circle cx="11" cy="11" r="7" stroke="var(--border-strong)" stroke-width="1.5"/>
              <path d="M16 16l4 4" stroke="var(--border-strong)" stroke-width="1.5" stroke-linecap="round"/>
              <path d="M8 11h6M11 8v6" stroke="var(--border-strong)" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
            <p>No rows match "<span class="mono">{searchText}</span>"</p>
          </div>
        {:else}
          {#each displayRows as row, rowIdx (rowIdx)}
            <div class="grid-row" class:grid-row--even={rowIdx % 2 === 0}>
              <div class="grid-cell grid-cell--num">{rowIdx + 1}</div>
              {#each columns as col (col)}
                <div class="grid-cell {isNull(row[col]) ? 'grid-cell--null' : ''}">
                  {#if isNull(row[col])}
                    <span class="null-label">NULL</span>
                  {:else}
                    <span class="cell-val" title={String(row[col])}>{cellDisplay(row[col])}</span>
                  {/if}
                </div>
              {/each}
              <div class="grid-cell grid-cell--actions">
                <button
                  class="row-btn"
                  onclick={() => copyRow(row)}
                  title="Copy as JSON"
                >
                  <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                    <rect x="3.5" y="0.5" width="7" height="7" rx="1" stroke="currentColor" stroke-width="0.9"/>
                    <rect x="0.5" y="3.5" width="7" height="7" rx="1" stroke="currentColor" stroke-width="0.9" fill="var(--surface)"/>
                  </svg>
                </button>
              </div>
            </div>
          {/each}
        {/if}

        <!-- Streaming indicator row -->
        {#if phase === "streaming" && !paused}
          <div class="streaming-indicator-row">
            <div class="stream-dots">
              <span class="dot d1"></span>
              <span class="dot d2"></span>
              <span class="dot d3"></span>
            </div>
            <span class="stream-indicator-text">Receiving rows…</span>
          </div>
        {/if}

        <!-- Done banner at bottom -->
        {#if phase === "done"}
          <div class="done-row">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="7" cy="7" r="5.5" stroke="var(--success)" stroke-width="1.2"/>
              <path d="M4 7l2 2 4-4" stroke="var(--success)" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <span>Stream complete — {rowCount.toLocaleString()} rows received in {fmtElapsed(elapsed)}</span>
            <button class="done-restart" onclick={() => { reset(); startStream(); }}>
              Stream again
            </button>
          </div>
        {/if}

        {#if phase === "cancelled"}
          <div class="done-row done-row--cancelled">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <circle cx="7" cy="7" r="5.5" stroke="var(--text-muted)" stroke-width="1.2"/>
              <rect x="4.5" y="4.5" width="5" height="5" rx="0.5" fill="var(--text-muted)"/>
            </svg>
            <span>Stream stopped — {rowCount.toLocaleString()} rows received</span>
            <button class="done-restart" onclick={() => { reset(); startStream(); }}>
              Restart
            </button>
          </div>
        {/if}
      </div>

    <!-- Streaming but no data yet -->
    {:else if phase === "streaming"}
      <div class="waiting-state">
        <div class="waiting-anim">
          <div class="radar-ring r1"></div>
          <div class="radar-ring r2"></div>
          <div class="radar-ring r3"></div>
          <div class="radar-center">
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
              <circle cx="9" cy="9" r="3" fill="var(--brand)"/>
              <path d="M9 2a7 7 0 0 1 7 7" stroke="var(--brand)" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
          </div>
        </div>
        <p class="waiting-text">Waiting for rows…</p>
        <p class="waiting-sub">The database is working on it. Rows will appear here as they come in.</p>
      </div>
    {/if}
  </div>

  <!-- Bottom status ribbon (when data is coming in) -->
  {#if rows.length > 0 && isActive}
    <div class="bottom-ribbon">
      <div class="ribbon-left">
        <span class="ribbon-stat">
          <span class="ribbon-dot"></span>
          {rowCount.toLocaleString()} received
        </span>
        {#if searchText && displayRows.length !== rows.length}
          <span class="ribbon-filter">
            {displayRows.length.toLocaleString()} matching "{searchText}"
          </span>
        {/if}
      </div>
      <div class="ribbon-right">
        <span class="ribbon-hint">Showing {Math.min(displayRows.length, maxBuffer).toLocaleString()} rows</span>
      </div>
    </div>
  {/if}
</div>

<style>
  .stream-page {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    flex: 1;
  }

  /* ── Header ── */
  .page-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.875rem 1.25rem;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
    flex-wrap: wrap;
  }

  .page-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    min-width: 0;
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
    margin: 0 0 2px;
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .bc-sep { opacity: 0.4; }
  .mono { font-family: var(--font-mono); }

  .page-title {
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    letter-spacing: -0.01em;
  }

  .live-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 7px;
    background: color-mix(in oklab, var(--error) 12%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--error) 30%, transparent);
    border-radius: 999px;
    font-size: 0.5625rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    color: var(--error);
    font-family: var(--font-mono);
  }

  .live-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--error);
    animation: blink 1s ease-in-out infinite;
  }

  @keyframes blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }

  .page-header__actions {
    display: flex;
    gap: 0.5rem;
    flex-shrink: 0;
  }

  /* ── Buttons ── */
  .btn-stream,
  .btn-pause,
  .btn-stop {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.375rem 0.875rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 600;
    border-radius: var(--radius-md);
    cursor: pointer;
    border: none;
    transition: all 0.15s;
    white-space: nowrap;
  }

  .btn-stream {
    background: var(--brand);
    color: #fff;
    box-shadow: 0 2px 6px color-mix(in oklab, var(--brand) 25%, transparent);
  }
  .btn-stream:hover { background: var(--brand-hover); }

  .btn-pause {
    background: var(--surface);
    color: var(--text-secondary);
    border: 1px solid var(--border) !important;
    box-shadow: none;
    border: none;
  }
  .btn-pause:hover { color: var(--text-primary); border-color: var(--border-strong) !important; }
  .btn-pause--paused {
    background: var(--success-subtle);
    color: var(--success);
    border-color: var(--success-border) !important;
  }

  .btn-stop {
    background: var(--error-subtle);
    color: var(--error);
    border: 1px solid var(--error-border) !important;
    box-shadow: none;
  }
  .btn-stop:hover { background: color-mix(in oklab, var(--error) 15%, transparent); }

  /* ── Status bar ── */
  .status-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.4375rem 1.25rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
    min-height: 40px;
    flex-wrap: wrap;
  }

  .status-bar__left,
  .status-bar__right {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    flex-wrap: wrap;
  }

  .phase-indicator {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .phase-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .phase-dot--idle { background: var(--border-strong); }
  .phase-dot--connecting { background: var(--brand); animation: pulse-dot 1s ease-in-out infinite; }
  .phase-dot--streaming { background: var(--success); animation: pulse-dot 2s ease-in-out infinite; }
  .phase-dot--done { background: var(--success); }
  .phase-dot--error { background: var(--error); }

  @keyframes pulse-dot {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.5; transform: scale(0.8); }
  }

  .status-bar__stat {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    padding: 2px 8px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
  }

  .stat-val { font-weight: 700; color: var(--text-primary); }
  .stat-label { color: var(--text-muted); }

  .paused-badge,
  .buffer-badge {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 0.75rem;
  }

  .paused-badge {
    background: color-mix(in oklab, var(--warning) 10%, var(--surface));
    border: 1px solid var(--warning-border);
    color: var(--warning);
  }

  .buffer-badge {
    background: color-mix(in oklab, var(--info) 10%, var(--surface));
    border: 1px solid var(--info-border);
    color: var(--info);
  }

  .paused-resume {
    background: var(--warning);
    color: #fff;
    border: none;
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 700;
    padding: 1px 8px;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: opacity 0.15s;
  }
  .paused-resume:hover { opacity: 0.85; }

  /* Auto-scroll toggle */
  .autoscroll-toggle {
    display: flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
    user-select: none;
  }

  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); }

  .toggle-mini {
    width: 26px;
    height: 14px;
    border-radius: 999px;
    background: var(--border-strong);
    position: relative;
    transition: background 0.2s;
    flex-shrink: 0;
  }

  .toggle-mini.on { background: var(--brand); }

  .toggle-mini::after {
    content: "";
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: white;
    position: absolute;
    top: 2px;
    left: 2px;
    transition: transform 0.2s;
    box-shadow: 0 1px 2px rgba(0,0,0,0.2);
  }

  .toggle-mini.on::after { transform: translateX(12px); }

  .toggle-mini-label {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  /* Search */
  .search-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }

  .search-icon {
    position: absolute;
    left: 7px;
    color: var(--text-muted);
    pointer-events: none;
  }

  .search-input {
    width: 160px;
    padding: 0.3125rem 1.75rem 0.3125rem 1.75rem;
    font-size: 0.75rem;
    font-family: var(--font-sans);
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition: border-color 0.15s, width 0.2s;
  }
  .search-input:focus { border-color: var(--brand); width: 200px; }
  .search-input::placeholder { color: var(--text-muted); }

  .search-clear {
    position: absolute;
    right: 6px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    display: flex;
    padding: 2px;
    transition: color 0.12s;
  }
  .search-clear:hover { color: var(--text-primary); }

  /* ── Error banner ── */
  .error-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0.625rem 1.25rem;
    background: var(--error-subtle);
    border-bottom: 1px solid var(--error-border);
    font-size: 0.8125rem;
    color: var(--error);
    flex-shrink: 0;
  }

  .error-retry {
    margin-left: auto;
    padding: 2px 10px;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
  }

  /* ── Stream body ── */
  .stream-body {
    flex: 1;
    min-height: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  /* ── Idle state ── */
  .idle-state {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1.5rem;
    padding: 3rem 2rem;
    text-align: center;
  }

  .stream-visual {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    height: 60px;
    gap: 4px;
  }

  .wave-bars {
    display: flex;
    align-items: flex-end;
    gap: 4px;
  }

  .wave-bar {
    width: 6px;
    background: linear-gradient(to top, var(--brand), color-mix(in oklab, var(--brand) 40%, transparent));
    border-radius: 3px 3px 0 0;
    opacity: 0.6;
    animation: wave-bounce 1.5s ease-in-out infinite alternate;
  }

  @keyframes wave-bounce {
    0% { transform: scaleY(0.4); opacity: 0.4; }
    100% { transform: scaleY(1.2); opacity: 0.9; }
  }

  .idle-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.02em;
  }

  .idle-sub {
    font-size: 0.9rem;
    color: var(--text-secondary);
    margin: 0;
    max-width: 44ch;
    line-height: 1.6;
  }

  .idle-config {
    display: flex;
    gap: 1rem;
    flex-wrap: wrap;
    justify-content: center;
  }

  .config-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .config-label {
    font-size: 0.8125rem;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .config-select {
    padding: 0.375rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    cursor: pointer;
  }

  .btn-start-big {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0.75rem 2rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 1rem;
    font-weight: 700;
    border: none;
    border-radius: var(--radius-lg);
    cursor: pointer;
    transition: background 0.15s, box-shadow 0.15s, transform 0.1s;
    box-shadow: 0 4px 16px color-mix(in oklab, var(--brand) 30%, transparent);
  }
  .btn-start-big:hover {
    background: var(--brand-hover);
    transform: translateY(-1px);
    box-shadow: 0 6px 20px color-mix(in oklab, var(--brand) 40%, transparent);
  }

  .idle-hints {
    display: flex;
    gap: 1.5rem;
    flex-wrap: wrap;
    justify-content: center;
  }

  .hint-item {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }

  /* ── Connecting state ── */
  .connecting-state {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    text-align: center;
    padding: 3rem 2rem;
  }

  .connecting-pulse {
    position: relative;
    width: 72px;
    height: 72px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .pulse-ring {
    position: absolute;
    border-radius: 50%;
    border: 2px solid var(--brand);
    animation: expand 2s ease-out infinite;
  }

  .pulse-ring-1 { width: 72px; height: 72px; opacity: 0.5; }
  .pulse-ring-2 { width: 52px; height: 52px; opacity: 0.4; animation-delay: 0.5s; }

  @keyframes expand {
    0% { transform: scale(0.6); opacity: 0.6; }
    100% { transform: scale(1.4); opacity: 0; }
  }

  .connecting-icon { position: relative; z-index: 1; }

  .connecting-text {
    font-size: 1rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .connecting-sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
  }

  /* ── Waiting state ── */
  .waiting-state {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    text-align: center;
    padding: 3rem 2rem;
  }

  .waiting-anim {
    position: relative;
    width: 72px;
    height: 72px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .radar-ring {
    position: absolute;
    border-radius: 50%;
    border: 1.5px solid var(--brand);
    animation: radar-pulse 2.4s ease-out infinite;
  }
  .radar-ring.r1 { width: 72px; height: 72px; }
  .radar-ring.r2 { width: 50px; height: 50px; animation-delay: 0.6s; }
  .radar-ring.r3 { width: 30px; height: 30px; animation-delay: 1.2s; }

  @keyframes radar-pulse {
    0% { opacity: 0.7; transform: scale(0.5); }
    100% { opacity: 0; transform: scale(1.2); }
  }

  .radar-center { position: relative; z-index: 1; }

  .waiting-text {
    font-size: 1rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .waiting-sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
    max-width: 36ch;
    line-height: 1.5;
  }

  /* ── Data area / grid ── */
  .data-area {
    flex: 1;
    overflow: auto;
    font-size: 0.75rem;
    font-family: var(--font-mono);
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .grid-head {
    display: table;
    width: 100%;
    position: sticky;
    top: 0;
    z-index: 5;
    background: var(--surface-subtle);
    border-bottom: 2px solid var(--border-strong);
    display: flex;
    min-width: fit-content;
  }

  .grid-row {
    display: flex;
    min-width: fit-content;
    border-bottom: 1px solid var(--border);
    transition: background 0.1s;
    animation: row-in 0.15s ease both;
  }

  @keyframes row-in {
    from { opacity: 0; transform: translateY(-4px); }
    to { opacity: 1; transform: translateY(0); }
  }

  .grid-row:hover { background: var(--surface-subtle); }
  .grid-row--even { background: color-mix(in oklab, var(--surface-subtle) 50%, transparent); }
  .grid-row--even:hover { background: var(--surface-subtle); }

  .grid-cell {
    padding: 0.3125rem 0.75rem;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 220px;
    min-width: 80px;
    flex: 1;
    display: flex;
    align-items: center;
  }

  .grid-cell--head {
    font-family: var(--font-sans);
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    min-height: 36px;
  }

  .grid-cell--num {
    min-width: 44px;
    max-width: 44px;
    color: var(--text-muted);
    font-size: 0.625rem;
    justify-content: flex-end;
    padding-right: 0.5rem;
    flex: 0;
  }

  .grid-cell--actions {
    min-width: 36px;
    max-width: 36px;
    flex: 0;
    justify-content: center;
    padding: 0.25rem;
  }

  .grid-cell--actions-head {
    min-width: 36px;
    max-width: 36px;
    flex: 0;
  }

  .grid-cell--null { color: var(--text-muted); }
  .null-label { font-style: italic; opacity: 0.5; }
  .cell-val { overflow: hidden; text-overflow: ellipsis; }

  .row-btn {
    width: 20px;
    height: 20px;
    border-radius: 4px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transition: opacity 0.1s, color 0.1s, background 0.1s;
  }

  .grid-row:hover .row-btn { opacity: 1; }
  .row-btn:hover { color: var(--text-primary); background: var(--surface); }

  /* ── Streaming indicator row ── */
  .streaming-indicator-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0.5rem 1rem;
    background: color-mix(in oklab, var(--brand) 5%, var(--surface));
    border-bottom: 1px solid var(--brand-border);
  }

  .stream-dots {
    display: flex;
    gap: 3px;
    align-items: center;
  }

  .dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--brand);
    animation: dot-bounce 1.2s ease-in-out infinite;
  }

  .dot.d1 { animation-delay: 0s; }
  .dot.d2 { animation-delay: 0.2s; }
  .dot.d3 { animation-delay: 0.4s; }

  @keyframes dot-bounce {
    0%, 100% { transform: translateY(0); opacity: 0.5; }
    50% { transform: translateY(-4px); opacity: 1; }
  }

  .stream-indicator-text {
    font-family: var(--font-sans);
    font-size: 0.75rem;
    color: var(--brand);
  }

  /* Done / cancelled rows */
  .done-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0.75rem 1rem;
    background: color-mix(in oklab, var(--success) 5%, var(--surface));
    border-bottom: 1px solid color-mix(in oklab, var(--success) 20%, transparent);
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }

  .done-row--cancelled {
    background: var(--surface-subtle);
    border-color: var(--border);
  }

  .done-restart {
    margin-left: auto;
    padding: 2px 10px;
    background: var(--surface);
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }
  .done-restart:hover { border-color: var(--brand); color: var(--brand); }

  /* Search empty */
  .search-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    padding: 2.5rem;
    text-align: center;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-muted);
  }
  .search-empty p { margin: 0; }

  /* ── Bottom ribbon ── */
  .bottom-ribbon {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.3125rem 1.25rem;
    background: var(--surface-subtle);
    border-top: 1px solid var(--border);
    flex-shrink: 0;
    min-height: 28px;
  }

  .ribbon-left,
  .ribbon-right {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .ribbon-stat {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.6875rem;
    font-family: var(--font-mono);
    color: var(--text-secondary);
  }

  .ribbon-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--success);
    animation: pulse-dot 2s infinite;
  }

  .ribbon-filter {
    font-size: 0.6875rem;
    color: var(--brand);
    font-family: var(--font-mono);
  }

  .ribbon-hint {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }

  @media (max-width: 768px) {
    .page-header { padding: 0.75rem 1rem; }
    .status-bar { padding: 0.375rem 1rem; }
    .idle-state { padding: 2rem 1rem; }
    .idle-config { flex-direction: column; }
    .idle-hints { flex-direction: column; gap: 0.5rem; }
    .search-input { width: 120px; }
    .search-input:focus { width: 160px; }
  }
</style>