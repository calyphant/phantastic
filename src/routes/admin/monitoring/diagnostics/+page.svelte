<!-- src/routes/admin/monitoring/diagnostics/+page.svelte -->
<script lang="ts">
  import { onMount } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import { validateDiagnosticsCheckId } from "#lib/domain/admin-diagnostics.ts";

  const api = createCalyphantApi({});

  // ── Types ──────────────────────────────────────────────────────────────────
  type DiagStatus = "success" | "info" | "warning" | "error";

  interface DiagCheck {
    check_id: string;
    status: DiagStatus;
    message: string;
    duration_ms: number;
    details: Record<string, unknown>;
  }

  interface DiagOverview {
    overall_status: DiagStatus;
    generated_at: string;
    checks: DiagCheck[];
  }

  // Known check IDs — from the backend contract
  const KNOWN_CHECK_IDS = ["database_connectivity", "redis_connectivity", "pg_dump_runtime"] as const;
  type KnownCheckId = typeof KNOWN_CHECK_IDS[number];

  // ── State ──────────────────────────────────────────────────────────────────
  let overview = $state<DiagOverview | null>(null);
  let overviewLoading = $state(true);
  let overviewError = $state<string | null>(null);
  let overviewRunning = $state(false);

  // Per-check single runs
  let singleResults = $state<Record<string, DiagCheck & { ranAt: Date }>>({});
  let singleRunning = $state<Record<string, boolean>>({});
  let singleError = $state<Record<string, string>>({});

  // Expanded details panel
  let expandedCheckId = $state<string | null>(null);

  // History log
  interface LogEntry {
    id: string;
    check_id: string;
    status: DiagStatus;
    message: string;
    duration_ms: number;
    ran_at: Date;
    is_overview: boolean;
  }
  let history = $state<LogEntry[]>([]);

  // ── Helpers ────────────────────────────────────────────────────────────────
  function statusColor(s: DiagStatus): string {
    return { success: "var(--success)", info: "var(--info)", warning: "var(--warning)", error: "var(--error)" }[s];
  }

  function statusBadgeClass(s: DiagStatus): string {
    return { success: "badge-success", info: "badge-info", warning: "badge-warning", error: "badge-error" }[s];
  }

  function statusLabel(s: DiagStatus): string {
    return { success: "Healthy", info: "Info", warning: "Degraded", error: "Critical" }[s];
  }

  function statusIcon(s: DiagStatus): string {
    return {
      success: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="6" stroke="currentColor" stroke-width="1.2"/><path d="M4.5 7l2 2 3-3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      info: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="6" stroke="currentColor" stroke-width="1.2"/><path d="M7 6v4M7 4.5v.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`,
      warning: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1.5L13 12.5H1L7 1.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M7 5.5v3M7 10v.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`,
      error: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="6" stroke="currentColor" stroke-width="1.2"/><path d="M5 5l4 4M9 5l-4 4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`,
    }[s];
  }

  function addToHistory(check: DiagCheck, isOverview: boolean) {
    history = [
      {
        id: crypto.randomUUID(),
        check_id: check.check_id,
        status: check.status,
        message: check.message,
        duration_ms: check.duration_ms,
        ran_at: new Date(),
        is_overview: isOverview,
      },
      ...history.slice(0, 49), // keep last 50
    ];
  }

  // ── Load overview ──────────────────────────────────────────────────────────
  async function runOverview() {
    overviewRunning = true;
    overviewError = null;
    const res = await api.platform.admin.runDiagnostics();
    if (res.ok) {
      overview = res.data as DiagOverview;
      // Log each check
      overview.checks.forEach((c) => addToHistory(c, true));
    } else {
      overviewError = res.error.error;
    }
    overviewLoading = false;
    overviewRunning = false;
  }

  // ── Run single check ───────────────────────────────────────────────────────
  async function runSingleCheck(checkId: KnownCheckId) {
    const validation = validateDiagnosticsCheckId(checkId);
    if (!validation.valid) {
      singleError = { ...singleError, [checkId]: validation.errors.join(", ") };
      return;
    }

    singleRunning = { ...singleRunning, [checkId]: true };
    singleError = { ...singleError, [checkId]: "" };

    const res = await api.platform.admin.runDiagnosticCheck(checkId);
    if (res.ok) {
      const check = res.data as DiagCheck;
      singleResults = {
        ...singleResults,
        [checkId]: { ...check, ranAt: new Date() },
      };
      addToHistory(check, false);
    } else {
      singleError = { ...singleError, [checkId]: res.error.error };
    }

    singleRunning = { ...singleRunning, [checkId]: false };
  }

  // ── Custom check ID ────────────────────────────────────────────────────────
  let customCheckId = $state("");
  let customRunning = $state(false);
  let customResult = $state<DiagCheck & { ranAt: Date } | null>(null);
  let customError = $state("");

  async function runCustomCheck() {
    if (!customCheckId.trim()) return;
    customRunning = true;
    customError = "";
    customResult = null;

    const validation = validateDiagnosticsCheckId(customCheckId.trim());
    if (!validation.valid) {
      customError = validation.errors.join(", ");
      customRunning = false;
      return;
    }

    const res = await api.platform.admin.runDiagnosticCheck(customCheckId.trim());
    if (res.ok) {
      customResult = { ...(res.data as DiagCheck), ranAt: new Date() };
      addToHistory(res.data as DiagCheck, false);
    } else {
      customError = res.error.error;
    }
    customRunning = false;
  }

  // ── Get the most relevant result for a check ───────────────────────────────
  function getCheckDisplay(checkId: KnownCheckId): DiagCheck | null {
    return singleResults[checkId] ?? overview?.checks.find((c) => c.check_id === checkId) ?? null;
  }

  onMount(() => {
    runOverview();
  });
</script>

<svelte:head>
  <title>Diagnostics — Admin Monitoring</title>
</svelte:head>

<div class="page">
  <!-- ── Header ── -->
  <div class="page-header">
    <div>
      <div class="breadcrumb">
        <a href="/admin/monitoring" class="breadcrumb__link">Monitoring</a>
        <span class="breadcrumb__sep">/</span>
        <span class="breadcrumb__current">Diagnostics</span>
      </div>
      <h1 class="page-title">System Diagnostics</h1>
      <p class="page-desc">Run health checks, probe individual systems, and inspect raw details.</p>
    </div>
    <button
      type="button"
      class="btn btn-secondary btn-sm"
      onclick={runOverview}
      disabled={overviewRunning}
    >
      {#if overviewRunning}
        <span class="spinner"></span>
        Running...
      {:else}
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <path d="M11.5 6.5A5 5 0 1 1 6.5 1.5c1.5 0 2.8.66 3.7 1.7" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          <path d="M10 1l.5 2.2L8.3 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        Run All Checks
      {/if}
    </button>
  </div>

  <!-- ── Overview Summary ── -->
  {#if overview && !overviewLoading}
    <div class="overview-banner" style="--ov-color:{statusColor(overview.overall_status)}">
      <div class="overview-banner__dot" style="background:{statusColor(overview.overall_status)}"></div>
      <div class="overview-banner__body">
        <p class="overview-banner__title">
          {statusLabel(overview.overall_status)} — {overview.checks.filter(c => c.status === "error").length} error(s),
          {overview.checks.filter(c => c.status === "warning").length} warning(s)
        </p>
        <p class="overview-banner__time">Suite ran at {new Date(overview.generated_at).toLocaleString()}</p>
      </div>
      <span class="badge {statusBadgeClass(overview.overall_status)}">{overview.overall_status}</span>
    </div>
  {/if}

  {#if overviewError && !overviewLoading}
    <div class="error-box">{overviewError}</div>
  {/if}

  <!-- ── Two-column layout: checks + history ── -->
  <div class="main-grid">
    <!-- Left: checks -->
    <div class="checks-col">
      <!-- Known checks -->
      <div class="checks-section">
        <h2 class="checks-section__title">Default Suite</h2>
        <p class="checks-section__desc">These three checks run automatically in the overview suite.</p>

        {#each KNOWN_CHECK_IDS as checkId (checkId)}
          {@const display = getCheckDisplay(checkId)}
          {@const isRunning = singleRunning[checkId]}
          {@const err = singleError[checkId]}
          {@const freshResult = singleResults[checkId]}

          <div class="check-row" class:check-row--expanded={expandedCheckId === checkId}>
            <div class="check-row__header">
              <div class="check-row__left">
                {#if display}
                  <span class="check-status-dot" style="background:{statusColor(display.status)}"></span>
                {:else}
                  <span class="check-status-dot check-status-dot--idle"></span>
                {/if}
                <div>
                  <p class="check-row__id">{checkId.replace(/_/g, " ")}</p>
                  {#if display}
                    <p class="check-row__msg">{display.message}</p>
                  {:else if isRunning}
                    <p class="check-row__msg check-row__msg--running">Running...</p>
                  {:else}
                    <p class="check-row__msg check-row__msg--idle">Not yet run</p>
                  {/if}
                </div>
              </div>
              <div class="check-row__actions">
                {#if display}
                  <span class="badge {statusBadgeClass(display.status)}">{display.status}</span>
                  <span class="check-row__dur">{display.duration_ms}ms</span>
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    onclick={() => expandedCheckId = expandedCheckId === checkId ? null : checkId}
                  >
                    {expandedCheckId === checkId ? "Close" : "Details"}
                  </button>
                {/if}
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  onclick={() => runSingleCheck(checkId)}
                  disabled={isRunning}
                >
                  {isRunning ? "Running..." : "Run"}
                </button>
              </div>
            </div>

            {#if err}
              <div class="check-row__error">{err}</div>
            {/if}

            {#if expandedCheckId === checkId && display}
              <div class="details-panel">
                <div class="details-panel__meta">
                  <span class="details-meta-item">
                    <span class="details-meta-item__label">Check ID</span>
                    <code class="details-meta-item__val">{display.check_id}</code>
                  </span>
                  <span class="details-meta-item">
                    <span class="details-meta-item__label">Duration</span>
                    <code class="details-meta-item__val">{display.duration_ms}ms</code>
                  </span>
                  <span class="details-meta-item">
                    <span class="details-meta-item__label">Status</span>
                    <code class="details-meta-item__val">{display.status}</code>
                  </span>
                  {#if freshResult?.ranAt}
                    <span class="details-meta-item">
                      <span class="details-meta-item__label">Ran at</span>
                      <code class="details-meta-item__val">{freshResult.ranAt.toLocaleTimeString()}</code>
                    </span>
                  {/if}
                </div>
                <div class="details-panel__json-wrap">
                  <p class="details-panel__json-label">Raw Details</p>
                  <pre class="details-panel__json">{JSON.stringify(display.details, null, 2)}</pre>
                </div>
              </div>
            {/if}
          </div>
        {/each}
      </div>

      <!-- Custom check ID ── -->
      <div class="checks-section">
        <h2 class="checks-section__title">Run by Check ID</h2>
        <p class="checks-section__desc">
          Got a check ID from a log or alert? Probe it directly here.
        </p>

        <div class="custom-form">
          <input
            type="text"
            class="input custom-form__input"
            placeholder="e.g. database_connectivity"
            bind:value={customCheckId}
            onkeydown={(e) => e.key === "Enter" && runCustomCheck()}
          />
          <button
            type="button"
            class="btn btn-secondary"
            onclick={runCustomCheck}
            disabled={customRunning || !customCheckId.trim()}
          >
            {customRunning ? "Running..." : "Run Check"}
          </button>
        </div>

        {#if customError}
          <div class="error-box">{customError}</div>
        {/if}

        {#if customResult}
          <div class="check-row" style="--check-border:{statusColor(customResult.status)}">
            <div class="check-row__header">
              <div class="check-row__left">
                <span class="check-status-dot" style="background:{statusColor(customResult.status)}"></span>
                <div>
                  <p class="check-row__id">{customResult.check_id}</p>
                  <p class="check-row__msg">{customResult.message}</p>
                </div>
              </div>
              <div class="check-row__actions">
                <span class="badge {statusBadgeClass(customResult.status)}">{customResult.status}</span>
                <span class="check-row__dur">{customResult.duration_ms}ms</span>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  onclick={() => expandedCheckId = expandedCheckId === customResult!.check_id ? null : customResult!.check_id}
                >
                  {expandedCheckId === customResult.check_id ? "Close" : "Details"}
                </button>
              </div>
            </div>
            {#if expandedCheckId === customResult.check_id}
              <div class="details-panel">
                <div class="details-panel__meta">
                  <span class="details-meta-item">
                    <span class="details-meta-item__label">Duration</span>
                    <code class="details-meta-item__val">{customResult.duration_ms}ms</code>
                  </span>
                  <span class="details-meta-item">
                    <span class="details-meta-item__label">Ran at</span>
                    <code class="details-meta-item__val">{customResult.ranAt.toLocaleTimeString()}</code>
                  </span>
                </div>
                <div class="details-panel__json-wrap">
                  <p class="details-panel__json-label">Raw Details</p>
                  <pre class="details-panel__json">{JSON.stringify(customResult.details, null, 2)}</pre>
                </div>
              </div>
            {/if}
          </div>
        {/if}
      </div>

      <!-- Status semantics guide ── -->
      <div class="guide-card">
        <p class="guide-card__title">Status meanings</p>
        <div class="guide-grid">
          {#each [
            { s: "success" as DiagStatus, desc: "System is healthy, no action needed." },
            { s: "info" as DiagStatus, desc: "Healthy but something notable — worth a look." },
            { s: "warning" as DiagStatus, desc: "Degraded or non-blocking issue. Investigate soon." },
            { s: "error" as DiagStatus, desc: "Check is failing. Immediate attention required." }
          ] as entry (entry.s)}
            <div class="guide-item">
              <!-- eslint-disable-next-line svelte/no-at-html-tags -->
              <span style="color:{statusColor(entry.s)}">{@html statusIcon(entry.s)}</span>
              <div>
                <span class="badge {statusBadgeClass(entry.s)}" style="font-size:0.625rem">{entry.s}</span>
                <p class="guide-item__desc">{entry.desc}</p>
              </div>
            </div>
          {/each}
        </div>
      </div>
    </div>

    <!-- Right: run history ── -->
    <div class="history-col">
      <div class="history-panel">
        <div class="history-panel__header">
          <h2 class="history-panel__title">Run Log</h2>
          {#if history.length > 0}
            <button type="button" class="btn btn-ghost btn-sm" onclick={() => history = []}>
              Clear
            </button>
          {/if}
        </div>

        {#if history.length === 0}
          <div class="history-empty">
            <p>No checks run yet.</p>
            <p class="history-empty__sub">Run any check and the result will appear here.</p>
          </div>
        {:else}
          <div class="history-list">
            {#each history as entry (entry.id)}
              <div class="history-item" style="--hi-color:{statusColor(entry.status)}">
                <div class="history-item__dot" style="background:{statusColor(entry.status)}"></div>
                <div class="history-item__body">
                  <div class="history-item__top">
                    <span class="history-item__id">{entry.check_id.replace(/_/g, " ")}</span>
                    {#if entry.is_overview}
                      <span class="history-item__overview-tag">suite</span>
                    {/if}
                    <span class="badge {statusBadgeClass(entry.status)}" style="font-size:0.6rem;padding:1px 5px">{entry.status}</span>
                  </div>
                  <p class="history-item__msg">{entry.message}</p>
                  <div class="history-item__meta">
                    <span>{entry.duration_ms}ms</span>
                    <span>·</span>
                    <span>{entry.ran_at.toLocaleTimeString()}</span>
                  </div>
                </div>
              </div>
            {/each}
          </div>
        {/if}
      </div>
    </div>
  </div>
</div>

<style>
  .page {
    padding: 2rem;
    max-width: 1200px;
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
    flex-wrap: wrap;
  }

  .breadcrumb {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
    margin-bottom: 6px;
  }

  .breadcrumb__link {
    color: var(--brand);
    text-decoration: none;
  }

  .breadcrumb__link:hover { text-decoration: underline; }

  .breadcrumb__sep { color: var(--text-muted); }

  .breadcrumb__current { color: var(--text-muted); }

  .page-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 4px;
    font-family: var(--font-mono);
  }

  .page-desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  /* ── Overview banner ── */
  .overview-banner {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0.875rem 1.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    border-left: 4px solid var(--ov-color, var(--border));
  }

  .overview-banner__dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    flex-shrink: 0;
    animation: pulse-dot 2s ease-in-out infinite;
  }

  @keyframes pulse-dot {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.5; transform: scale(0.75); }
  }

  .overview-banner__body { flex: 1; }

  .overview-banner__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 2px;
  }

  .overview-banner__time {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
    margin: 0;
  }

  /* ── Main grid ── */
  .main-grid {
    display: grid;
    grid-template-columns: 1fr 300px;
    gap: 1.5rem;
    align-items: start;
  }

  /* ── Checks col ── */
  .checks-col {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  .checks-section {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .checks-section__title {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
    margin: 0;
  }

  .checks-section__desc {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0 0 8px;
  }

  /* ── Check rows ── */
  .check-row {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
    margin-bottom: 0.5rem;
  }

  .check-row__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.75rem 1rem;
    gap: 12px;
    flex-wrap: wrap;
  }

  .check-row__left {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: 1;
    min-width: 0;
  }

  .check-status-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .check-status-dot--idle {
    background: var(--border-strong);
  }

  .check-row__id {
    font-size: 0.8125rem;
    font-weight: 600;
    font-family: var(--font-mono);
    color: var(--text-primary);
    margin: 0 0 2px;
    text-transform: capitalize;
  }

  .check-row__msg {
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .check-row__msg--running { color: var(--brand); font-style: italic; }
  .check-row__msg--idle { color: var(--text-muted); }

  .check-row__actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .check-row__dur {
    font-size: 0.6875rem;
    font-family: var(--font-mono);
    color: var(--text-muted);
  }

  .check-row__error {
    padding: 0.5rem 1rem;
    font-size: 0.75rem;
    color: var(--error);
    background: var(--error-subtle);
    border-top: 1px solid var(--error-border);
  }

  /* ── Details panel ── */
  .details-panel {
    border-top: 1px solid var(--border);
    padding: 1rem;
    background: var(--surface-subtle);
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    animation: slide-down 0.15s ease both;
  }

  @keyframes slide-down {
    from { opacity: 0; transform: translateY(-4px); }
    to { opacity: 1; transform: translateY(0); }
  }

  .details-panel__meta {
    display: flex;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .details-meta-item {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .details-meta-item__label {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
  }

  .details-meta-item__val {
    font-size: 0.75rem;
    font-family: var(--font-mono);
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 3px;
    padding: 1px 5px;
  }

  .details-panel__json-wrap { display: flex; flex-direction: column; gap: 4px; }

  .details-panel__json-label {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin: 0;
  }

  .details-panel__json {
    font-size: 0.75rem;
    font-family: var(--font-mono);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 0.75rem;
    overflow-x: auto;
    color: var(--text-secondary);
    line-height: 1.6;
    white-space: pre;
    max-height: 300px;
    overflow-y: auto;
    margin: 0;
  }

  /* ── Custom form ── */
  .custom-form {
    display: flex;
    gap: 8px;
  }

  .custom-form__input { flex: 1; font-family: var(--font-mono); font-size: 0.8125rem; }

  /* ── Guide card ── */
  .guide-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1rem;
  }

  .guide-card__title {
    font-size: 0.6875rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin: 0 0 0.75rem;
  }

  .guide-grid {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .guide-item {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }

  .guide-item__desc {
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin: 2px 0 0;
    line-height: 1.4;
  }

  /* ── History col ── */
  .history-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
    position: sticky;
    top: 1rem;
  }

  .history-panel__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.75rem 1rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .history-panel__title {
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin: 0;
  }

  .history-empty {
    padding: 2rem 1rem;
    text-align: center;
  }

  .history-empty p {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0 0 4px;
  }

  .history-empty__sub {
    font-size: 0.75rem;
    color: var(--text-muted) !important;
    margin: 0 !important;
  }

  .history-list {
    max-height: calc(100vh - 200px);
    overflow-y: auto;
  }

  .history-item {
    display: flex;
    gap: 10px;
    padding: 0.625rem 1rem;
    border-bottom: 1px solid var(--border);
  }

  .history-item:last-child { border-bottom: none; }

  .history-item__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    margin-top: 5px;
    flex-shrink: 0;
  }

  .history-item__body { flex: 1; min-width: 0; }

  .history-item__top {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    margin-bottom: 2px;
  }

  .history-item__id {
    font-size: 0.6875rem;
    font-weight: 600;
    font-family: var(--font-mono);
    color: var(--text-primary);
    text-transform: capitalize;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 120px;
  }

  .history-item__overview-tag {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 3px;
    padding: 1px 4px;
  }

  .history-item__msg {
    font-size: 0.6875rem;
    color: var(--text-secondary);
    margin: 0 0 2px;
    line-height: 1.3;
    overflow: hidden;
    line-clamp: 2;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  .history-item__meta {
    display: flex;
    gap: 4px;
    font-size: 0.5625rem;
    font-family: var(--font-mono);
    color: var(--text-muted);
  }

  /* ── Misc ── */
  .error-box {
    padding: 0.75rem 1rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--error);
  }

  .spinner {
    display: inline-block;
    width: 12px;
    height: 12px;
    border: 1.5px solid var(--border-strong);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: spin 0.6s linear infinite;
  }

  @keyframes spin { to { transform: rotate(360deg); } }

  /* ── Responsive ── */
  @media (max-width: 900px) {
    .main-grid {
      grid-template-columns: 1fr;
    }

    .history-panel {
      position: static;
    }

    .history-list {
      max-height: 400px;
    }
  }

  @media (max-width: 640px) {
    .page { padding: 1rem; }
    .check-row__actions { flex-wrap: wrap; justify-content: flex-end; }
    .custom-form { flex-direction: column; }
  }
</style>
