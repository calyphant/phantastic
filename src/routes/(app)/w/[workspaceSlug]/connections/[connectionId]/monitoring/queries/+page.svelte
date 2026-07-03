<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/monitoring/queries/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount, onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });
  const conn   = $derived($page.data?.connection);
  const connId = $derived($page.data?.connectionId as string);
  const slug   = $derived($page.data?.workspaceSlug as string);

  // ── State ──
  interface SlowQuery {
    query: string;
    calls: number;
    avg_ms: number;
    total_ms: number;
    min_ms: number;
    max_ms: number;
    rows: number;
    cache_hit_pct: number;
  }

  interface Lock {
    pid: number;
    mode: string;
    granted: boolean;
    locktype: string;
    table_name: string | null;
    query: string | null;
    state: string | null;
    duration: string;
    wait_event_type: string | null;
    wait_event: string | null;
  }

  let slowQueries   = $state<SlowQuery[]>([]);
  let locks         = $state<Lock[]>([]);
  let loading       = $state(true);
  let locksLoading  = $state(true);
  let error         = $state("");
  let locksError    = $state("");
  let restricted    = $state(false);
  let restrictMsg   = $state("");
  let minMs         = $state(100);
  let queryLimit    = $state(25);
  let lastRefresh   = $state<Date | null>(null);
  let expandedQuery = $state<number | null>(null);
  let activeTab     = $state<"slow" | "locks">("slow");

  async function loadQueries() {
    loading   = true;
    error     = "";
    restricted = false;

    const v = api.platform.monitoring.validateQueriesInput({ min_ms: minMs, limit: queryLimit });
    if (!v.valid) {
      error = v.errors.join(", ");
      loading = false;
      return;
    }

    const r = await api.platform.monitoring.queries(connId, { min_ms: minMs, limit: queryLimit });
    if (r.ok) {
      slowQueries = r.data.queries;
      if (r.data.restricted) {
        restricted  = true;
        restrictMsg = r.data.restriction_message ?? "pg_stat_statements is not available.";
      }
    } else {
      const kind = api.platform.monitoring.classifyFailure(r);
      if (kind === "insufficient_privileges") {
        restricted  = true;
        restrictMsg = "Your role doesn't have access to pg_stat_statements. You need pg_monitor or superuser.";
      } else {
        error = r.error.error ?? "Failed to load query stats.";
      }
    }
    loading = false;
  }

  async function loadLocks() {
    locksLoading = true;
    locksError   = "";

    const r = await api.platform.monitoring.locks(connId);
    if (r.ok) {
      locks = r.data.locks;
    } else {
      locksError = r.error.error ?? "Failed to load lock info.";
    }
    locksLoading = false;
  }

  async function refresh() {
    await Promise.all([loadQueries(), loadLocks()]);
    lastRefresh = new Date();
  }

  function fmtMs(ms: number) {
    if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
    return `${ms.toFixed(1)}ms`;
  }

  function fmtNum(n: number) {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K`;
    return n.toLocaleString();
  }

  function truncateQuery(q: string, len = 80) {
    const flat = q.replace(/\s+/g, " ").trim();
    return flat.length > len ? flat.slice(0, len) + "…" : flat;
  }

  function severityColor(avg_ms: number) {
    if (avg_ms >= 1000) return "var(--error)";
    if (avg_ms >= 300)  return "var(--warning)";
    return "var(--success)";
  }

  function severityLabel(avg_ms: number) {
    if (avg_ms >= 1000) return "critical";
    if (avg_ms >= 300)  return "slow";
    return "ok";
  }

  function lockModeColor(mode: string) {
    if (mode.includes("Exclusive") || mode.includes("Access Exclusive")) return "var(--error)";
    if (mode.includes("Share"))     return "var(--warning)";
    return "var(--info)";
  }

  const blockedLocks  = $derived(locks.filter(l => !l.granted));
  const grantedLocks  = $derived(locks.filter(l => l.granted));

  let autoRefresh = $state(false);
  let refreshInterval: ReturnType<typeof setInterval> | null = null;

  function toggleAutoRefresh() {
    autoRefresh = !autoRefresh;
    if (autoRefresh) {
      refreshInterval = setInterval(() => void refresh(), 10_000);
      toast.info("Auto-refresh on", "Refreshes every 10 seconds.");
    } else {
      if (refreshInterval) clearInterval(refreshInterval);
      refreshInterval = null;
    }
  }

  onMount(async () => {
    await refresh();
  });

  onDestroy(() => {
    if (refreshInterval) clearInterval(refreshInterval);
  });

  function fmtTime(d: Date | null) {
    if (!d) return "—";
    return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }
</script>

<svelte:head>
  <title>Query Performance — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="qp-page">

  <!-- ── Header strip ── -->
  <div class="page-header">
    <div class="page-header__left">
      <div class="page-header__icon">
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
          <path d="M2 3.5h14M2 7.5h9M2 11.5h6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
          <circle cx="13.5" cy="12" r="3.5" stroke="currentColor" stroke-width="1.3"/>
          <path d="M16 14.5l2 2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
        </svg>
      </div>
      <div>
        <h1 class="page-title">Query Performance</h1>
        <p class="page-sub">Slow queries from pg_stat_statements, plus live lock activity.</p>
      </div>
    </div>
    <div class="page-header__actions">
      {#if lastRefresh}
        <span class="refresh-badge">
          <span class="refresh-dot" class:refresh-dot--live={autoRefresh}></span>
          {autoRefresh ? "Live" : fmtTime(lastRefresh)}
        </span>
      {/if}
      <button
        class="btn-auto-refresh {autoRefresh ? 'btn-auto-refresh--on' : ''}"
        onclick={toggleAutoRefresh}
        type="button"
        title={autoRefresh ? "Stop auto-refresh" : "Auto-refresh every 10s"}
      >
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <path d="M11 6.5A4.5 4.5 0 1 1 6.5 2M11 2v3H8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        {autoRefresh ? "Live" : "Auto"}
      </button>
      <button
        class="btn-icon-action"
        onclick={() => void refresh()}
        disabled={loading && locksLoading}
        type="button"
        title="Refresh data"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class={loading || locksLoading ? "spin" : ""}>
          <path d="M12 7A5 5 0 1 1 7 2M12 2v3h-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
    </div>
  </div>

  <!-- ── Sub-nav (from parent layout) ── -->
  <nav class="mon-subnav" aria-label="Monitoring sections">
    {#each [
      { href: `/w/${slug}/connections/${connId}/monitoring`, label: "Overview" },
      { href: `/w/${slug}/connections/${connId}/monitoring/queries`, label: "Queries" },
      { href: `/w/${slug}/connections/${connId}/monitoring/system`, label: "System" },
      { href: `/w/${slug}/connections/${connId}/monitoring/recommendations`, label: "Recommendations" },
    ] as item (item.href)}
      <a href={item.href} class="mon-subnav__item" class:mon-subnav__item--active={$page.url.pathname === item.href}>
        {item.label}
      </a>
    {/each}
  </nav>

  <!-- ── pg_stat_statements restriction notice ── -->
  {#if restricted && !loading}
    <div class="notice notice--warning">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path d="M8 1.5L14.5 13H1.5L8 1.5z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
        <path d="M8 6v3.5M8 11v.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
      </svg>
      <div>
        <p class="notice__title">Query stats unavailable</p>
        <p class="notice__sub">{restrictMsg}</p>
        <p class="notice__hint">
          To fix this: <code>GRANT pg_monitor TO your_role;</code> or install
          <code>pg_stat_statements</code> via the
          <a href="/w/{slug}/connections/{connId}/extensions">Extensions</a> tab.
        </p>
      </div>
    </div>
  {/if}

  <!-- ── Tab switcher + filters ── -->
  <div class="controls-bar">
    <div class="tab-pills">
      <button
        class="tab-pill {activeTab === 'slow' ? 'tab-pill--active' : ''}"
        onclick={() => (activeTab = "slow")}
        type="button"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M1 3h10M1 6h7M1 9h5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
        Slow queries
        {#if slowQueries.length > 0}
          <span class="tab-count">{slowQueries.length}</span>
        {/if}
      </button>
      <button
        class="tab-pill {activeTab === 'locks' ? 'tab-pill--active' : ''}"
        onclick={() => (activeTab = "locks")}
        type="button"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <rect x="0.5" y="5.5" width="11" height="6" rx="1" stroke="currentColor" stroke-width="1.1"/>
          <path d="M3 5.5V4a3 3 0 0 1 6 0v1.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
        </svg>
        Active locks
        {#if blockedLocks.length > 0}
          <span class="tab-count tab-count--warn">{blockedLocks.length} blocked</span>
        {:else if locks.length > 0}
          <span class="tab-count">{locks.length}</span>
        {/if}
      </button>
    </div>

    {#if activeTab === "slow"}
      <div class="filter-row">
        <div class="filter-group">
          <label class="filter-label" for="min-ms">Min avg time</label>
          <div class="filter-select-wrap">
            <select
              id="min-ms"
              bind:value={minMs}
              onchange={() => void loadQueries()}
              class="filter-select"
            >
              <option value={50}>50ms</option>
              <option value={100}>100ms</option>
              <option value={250}>250ms</option>
              <option value={500}>500ms</option>
              <option value={1000}>1s</option>
            </select>
            <svg class="select-arrow" width="10" height="10" viewBox="0 0 10 10" fill="none">
              <path d="M2 3.5l3 3 3-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </div>
        </div>
        <div class="filter-group">
          <label class="filter-label" for="q-limit">Show top</label>
          <div class="filter-select-wrap">
            <select
              id="q-limit"
              bind:value={queryLimit}
              onchange={() => void loadQueries()}
              class="filter-select"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
            <svg class="select-arrow" width="10" height="10" viewBox="0 0 10 10" fill="none">
              <path d="M2 3.5l3 3 3-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </div>
        </div>
      </div>
    {/if}
  </div>

  <!-- ── Slow queries panel ── -->
  {#if activeTab === "slow"}
    {#if loading}
      <div class="table-wrap">
        <div class="table-skeleton">
          {#each Array(6) as _, i (i)}
            <div class="table-skeleton-row" style="animation-delay: {i * 60}ms">
              <div class="skeleton" style="width: 8px; height: 8px; border-radius: 50%;"></div>
              <div class="skeleton" style="width: {40 + (i * 7) % 30}%; height: 12px; border-radius: 3px;"></div>
              <div class="skeleton" style="width: 60px; height: 12px; border-radius: 3px;"></div>
              <div class="skeleton" style="width: 50px; height: 12px; border-radius: 3px;"></div>
              <div class="skeleton" style="width: 55px; height: 12px; border-radius: 3px;"></div>
            </div>
          {/each}
        </div>
      </div>
    {:else if error && !restricted}
      <div class="empty-block">
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
          <circle cx="14" cy="14" r="11.5" stroke="var(--error)" stroke-width="1.4"/>
          <path d="M14 9v5M14 17v.5" stroke="var(--error)" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
        <p class="empty-block__title">{error}</p>
        <button class="btn-retry" onclick={() => void loadQueries()} type="button">Try again</button>
      </div>
    {:else if restricted}
      <div class="empty-block">
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
          <rect x="3" y="13" width="22" height="13" rx="2.5" stroke="var(--text-muted)" stroke-width="1.4"/>
          <path d="M8 13V9a6 6 0 0 1 12 0v4" stroke="var(--text-muted)" stroke-width="1.4" stroke-linecap="round"/>
        </svg>
        <p class="empty-block__title">Query history isn't visible right now</p>
        <p class="empty-block__sub">Check the notice above for how to unlock it.</p>
      </div>
    {:else if slowQueries.length === 0}
      <div class="empty-block">
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
          <circle cx="14" cy="14" r="11.5" stroke="var(--success)" stroke-width="1.4"/>
          <path d="M8 14l4 4 8-8" stroke="var(--success)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <p class="empty-block__title">Nothing's dragging its feet</p>
        <p class="empty-block__sub">No queries averaging over {fmtMs(minMs)}. Your database is moving fast.</p>
      </div>
    {:else}
      <div class="table-wrap">
        <div class="query-table">
          <div class="query-table__head">
            <div class="col-sev">Severity</div>
            <div class="col-query">Query</div>
            <div class="col-num">Avg time</div>
            <div class="col-num">Calls</div>
            <div class="col-num">Total time</div>
            <div class="col-num">Cache hit</div>
          </div>
          {#each slowQueries as q, i (i)}
            {@const sev = severityLabel(q.avg_ms)}
            <div
              class="query-row {expandedQuery === i ? 'query-row--expanded' : ''}"
              role="button"
              tabindex="0"
              onclick={() => (expandedQuery = expandedQuery === i ? null : i)}
              onkeydown={(e) => e.key === "Enter" && (expandedQuery = expandedQuery === i ? null : i)}
            >
              <div class="col-sev">
                <span class="sev-dot sev-dot--{sev}" title={sev}></span>
              </div>
              <div class="col-query">
                <code class="query-text">{truncateQuery(q.query)}</code>
              </div>
              <div class="col-num" style="color: {severityColor(q.avg_ms)}; font-weight: 600">
                {fmtMs(q.avg_ms)}
              </div>
              <div class="col-num">{fmtNum(q.calls)}</div>
              <div class="col-num">{fmtMs(q.total_ms)}</div>
              <div class="col-num">
                <span class="cache-pct" class:cache-pct--low={q.cache_hit_pct < 85}>
                  {q.cache_hit_pct.toFixed(0)}%
                </span>
              </div>

              {#if expandedQuery === i}
                <div class="query-expand">
                  <div class="query-expand__code-wrap">
                    <pre class="query-expand__code">{q.query}</pre>
                    <button
                      class="copy-tiny"
                      type="button"
                      onclick={(e) => {
                        e.stopPropagation();
                        navigator.clipboard.writeText(q.query).catch(() => {});
                      }}
                      title="Copy query"
                    >
                      <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                        <rect x="3.5" y="1" width="6.5" height="7.5" rx="1" stroke="currentColor" stroke-width="1"/>
                        <path d="M1.5 3.5H1a1 1 0 0 0-1 1v5.5A1 1 0 0 0 1 11h5.5a1 1 0 0 0 1-1v-.5" stroke="currentColor" stroke-width="1"/>
                      </svg>
                    </button>
                  </div>
                  <div class="query-expand__stats">
                    <div class="expand-stat">
                      <span class="expand-stat__l">Min time</span>
                      <span class="expand-stat__v">{fmtMs(q.min_ms)}</span>
                    </div>
                    <div class="expand-stat">
                      <span class="expand-stat__l">Max time</span>
                      <span class="expand-stat__v" style="color: {severityColor(q.max_ms)}">{fmtMs(q.max_ms)}</span>
                    </div>
                    <div class="expand-stat">
                      <span class="expand-stat__l">Rows returned</span>
                      <span class="expand-stat__v">{fmtNum(q.rows)}</span>
                    </div>
                    <div class="expand-stat">
                      <span class="expand-stat__l">Avg rows/call</span>
                      <span class="expand-stat__v">{q.calls > 0 ? (q.rows / q.calls).toFixed(1) : "—"}</span>
                    </div>
                    <div class="expand-stat">
                      <span class="expand-stat__l">Cache hit</span>
                      <span class="expand-stat__v" class:val-warn={q.cache_hit_pct < 85}>{q.cache_hit_pct.toFixed(1)}%</span>
                    </div>
                  </div>
                  <a
                    href="/w/{slug}/connections/{connId}/queries?sql={encodeURIComponent(q.query)}"
                    class="run-btn"
                    onclick={(e) => e.stopPropagation()}
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M2.5 2l7 4-7 4V2z" fill="currentColor"/>
                    </svg>
                    Open in SQL editor
                  </a>
                </div>
              {/if}
            </div>
          {/each}
        </div>

        <div class="table-footer">
          <p class="table-footer__text">
            Showing {slowQueries.length} queries averaging over {fmtMs(minMs)}.
            Stats reset when Postgres restarts or <code>pg_stat_statements_reset()</code> is called.
          </p>
        </div>
      </div>
    {/if}
  {/if}

  <!-- ── Active locks panel ── -->
  {#if activeTab === "locks"}
    {#if locksLoading}
      <div class="table-wrap">
        <div class="table-skeleton">
          {#each Array(4) as _, i (i)}
            <div class="table-skeleton-row" style="animation-delay: {i * 60}ms">
              <div class="skeleton" style="width: 8px; height: 8px; border-radius: 50%;"></div>
              <div class="skeleton" style="width: 40px; height: 12px; border-radius: 3px;"></div>
              <div class="skeleton" style="width: 30%; height: 12px; border-radius: 3px;"></div>
              <div class="skeleton" style="width: 80px; height: 12px; border-radius: 3px;"></div>
            </div>
          {/each}
        </div>
      </div>
    {:else if locksError}
      <div class="empty-block">
        <p class="empty-block__title">{locksError}</p>
        <button class="btn-retry" onclick={() => void loadLocks()} type="button">Retry</button>
      </div>
    {:else if locks.length === 0}
      <div class="empty-block">
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
          <circle cx="14" cy="14" r="11.5" stroke="var(--success)" stroke-width="1.4"/>
          <path d="M8 14l4 4 8-8" stroke="var(--success)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <p class="empty-block__title">No active locks</p>
        <p class="empty-block__sub">Everything's running smooth — no one's waiting on anyone else.</p>
      </div>
    {:else}
      <div class="table-wrap">
        {#if blockedLocks.length > 0}
          <div class="lock-alert">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M7 1.5L13 11.5H1L7 1.5z" stroke="var(--error)" stroke-width="1.2" stroke-linejoin="round"/>
              <path d="M7 5.5v3M7 10v.4" stroke="var(--error)" stroke-width="1.3" stroke-linecap="round"/>
            </svg>
            <p>
              <strong>{blockedLocks.length} {blockedLocks.length === 1 ? "query is" : "queries are"} blocked</strong>
              — they're waiting for another query to release a lock. This can cause cascading slowdowns.
            </p>
          </div>
        {/if}

        <div class="query-table">
          <div class="query-table__head lock-head">
            <div class="col-status">Status</div>
            <div class="col-pid">PID</div>
            <div class="col-mode">Lock mode</div>
            <div class="col-target">Table</div>
            <div class="col-dur">Duration</div>
            <div class="col-state">State</div>
          </div>

          {#each [...blockedLocks, ...grantedLocks] as lock, i (i)}
            {@const isBlocked = !lock.granted}
            <div
              class="query-row lock-row {isBlocked ? 'lock-row--blocked' : ''}"
              role="button"
              tabindex="0"
              onclick={() => (expandedQuery = expandedQuery === i + 1000 ? null : i + 1000)}
              onkeydown={(e) => e.key === "Enter" && (expandedQuery = expandedQuery === i + 1000 ? null : i + 1000)}
            >
              <div class="col-status">
                {#if isBlocked}
                  <span class="lock-chip lock-chip--blocked">Waiting</span>
                {:else}
                  <span class="lock-chip lock-chip--granted">Granted</span>
                {/if}
              </div>
              <div class="col-pid"><code class="pid-code">{lock.pid}</code></div>
              <div class="col-mode">
                <span class="mode-tag" style="--mc: {lockModeColor(lock.mode)}">{lock.mode}</span>
              </div>
              <div class="col-target">
                {#if lock.table_name}
                  <code class="table-ref">{lock.table_name}</code>
                {:else}
                  <span class="col-dim">{lock.locktype}</span>
                {/if}
              </div>
              <div class="col-dur"><code class="dur-code">{lock.duration}</code></div>
              <div class="col-state">
                <span class="state-tag {lock.state === 'active' ? 'state-tag--active' : 'state-tag--other'}">
                  {lock.state ?? "—"}
                </span>
              </div>

              {#if expandedQuery === i + 1000}
                <div class="query-expand">
                  {#if lock.query}
                    <div class="query-expand__code-wrap">
                      <pre class="query-expand__code">{lock.query}</pre>
                    </div>
                  {/if}
                  <div class="query-expand__stats">
                    <div class="expand-stat">
                      <span class="expand-stat__l">Lock type</span>
                      <span class="expand-stat__v">{lock.locktype}</span>
                    </div>
                    {#if lock.wait_event}
                      <div class="expand-stat">
                        <span class="expand-stat__l">Waiting on</span>
                        <span class="expand-stat__v">{lock.wait_event_type}/{lock.wait_event}</span>
                      </div>
                    {/if}
                  </div>
                </div>
              {/if}
            </div>
          {/each}
        </div>

        <div class="table-footer">
          <p class="table-footer__text">
            {grantedLocks.length} granted · {blockedLocks.length} waiting.
            Blocked queries hold up everything behind them — resolve the root lock first.
          </p>
        </div>
      </div>
    {/if}
  {/if}

</div>

<style>
  .qp-page {
    padding: 1.5rem;
    max-width: 1300px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  /* ── Header ── */
  .page-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .page-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .page-header__icon {
    width: 40px;
    height: 40px;
    border-radius: 10px;
    background: color-mix(in oklab, var(--info) 10%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--info) 22%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--info);
    flex-shrink: 0;
  }

  .page-title {
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 2px;
    font-family: var(--font-mono);
    letter-spacing: -0.02em;
  }

  .page-sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }

  .page-header__actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .refresh-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.75rem;
    font-family: var(--font-mono);
    color: var(--text-muted);
    padding: 3px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
  }

  .refresh-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--text-muted);
  }

  .refresh-dot--live {
    background: var(--success);
    animation: live-pulse 1.5s ease-in-out infinite;
  }

  @keyframes live-pulse {
    0%, 100% { opacity: 1; }
    50%       { opacity: 0.4; }
  }

  .btn-auto-refresh {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border);
    background: var(--surface);
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }

  .btn-auto-refresh:hover { border-color: var(--border-strong); color: var(--text-primary); }

  .btn-auto-refresh--on {
    background: var(--success-subtle);
    border-color: var(--success-border);
    color: var(--success);
  }

  .btn-icon-action {
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-md);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    cursor: pointer;
    transition: all 0.12s;
  }

  .btn-icon-action:hover:not(:disabled) { border-color: var(--border-strong); color: var(--text-primary); }
  .btn-icon-action:disabled { opacity: 0.5; cursor: not-allowed; }

  .spin { animation: spin 0.8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }

  /* ── Sub-nav ── */
  .mon-subnav {
    display: flex;
    gap: 0;
    border-bottom: 1px solid var(--border);
    overflow-x: auto;
    scrollbar-width: none;
  }
  .mon-subnav::-webkit-scrollbar { display: none; }

  .mon-subnav__item {
    padding: 0.5rem 1rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-muted);
    text-decoration: none;
    border-bottom: 2px solid transparent;
    white-space: nowrap;
    transition: color 0.12s, border-color 0.12s;
  }

  .mon-subnav__item:hover { color: var(--text-primary); }

  .mon-subnav__item--active {
    color: var(--brand);
    border-bottom-color: var(--brand);
    font-weight: 600;
  }

  /* ── Notice ── */
  .notice {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
    padding: 1rem 1.25rem;
    border-radius: var(--radius-lg);
    border: 1px solid;
  }

  .notice--warning {
    background: color-mix(in oklab, var(--warning) 7%, var(--surface));
    border-color: var(--warning-border);
    color: var(--warning);
  }

  .notice--warning svg { flex-shrink: 0; margin-top: 2px; }

  .notice__title {
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
  }

  .notice__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0 0 6px;
    line-height: 1.5;
  }

  .notice__hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.6;
  }

  .notice__hint code {
    font-family: var(--font-mono);
    background: rgba(0,0,0,0.1);
    padding: 1px 4px;
    border-radius: 3px;
    font-size: 0.6875rem;
  }

  .notice__hint a { color: var(--brand); text-decoration: none; }
  .notice__hint a:hover { text-decoration: underline; }

  /* ── Controls bar ── */
  .controls-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .tab-pills {
    display: flex;
    gap: 4px;
    padding: 3px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .tab-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 14px;
    border-radius: var(--radius-md);
    border: 1px solid transparent;
    background: transparent;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-muted);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
    white-space: nowrap;
  }

  .tab-pill:hover { color: var(--text-primary); }

  .tab-pill--active {
    background: var(--surface);
    border-color: var(--border);
    color: var(--text-primary);
    box-shadow: var(--shadow-xs);
  }

  .tab-count {
    font-size: 0.6875rem;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
    font-family: var(--font-mono);
  }

  .tab-count--warn {
    background: var(--error-subtle);
    border-color: var(--error-border);
    color: var(--error);
  }

  .filter-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .filter-group {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .filter-label {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-weight: 500;
    white-space: nowrap;
  }

  .filter-select-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }

  .filter-select {
    appearance: none;
    padding: 4px 24px 4px 10px;
    font-size: 0.8125rem;
    font-family: var(--font-sans);
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    cursor: pointer;
    transition: border-color 0.12s;
  }

  .filter-select:hover { border-color: var(--border-strong); }
  .filter-select:focus { border-color: var(--brand); }

  .select-arrow {
    position: absolute;
    right: 7px;
    color: var(--text-muted);
    pointer-events: none;
  }

  /* ── Table wrapper ── */
  .table-wrap {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  /* ── Slow query table ── */
  .query-table {
    width: 100%;
    overflow-x: auto;
  }

  .query-table__head {
    display: grid;
    grid-template-columns: 28px 1fr 90px 72px 90px 72px;
    gap: 0;
    padding: 0.5rem 1.25rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    min-width: 600px;
  }

  .lock-head {
    grid-template-columns: 90px 60px 160px 1fr 100px 100px;
  }

  .query-row {
    display: grid;
    grid-template-columns: 28px 1fr 90px 72px 90px 72px;
    gap: 0;
    padding: 0.625rem 1.25rem;
    border-bottom: 1px solid var(--border);
    cursor: pointer;
    transition: background 0.1s;
    min-width: 600px;
    align-items: center;
    position: relative;
  }

  .query-row:last-child { border-bottom: none; }

  .query-row:hover { background: var(--surface-subtle); }

  .query-row--expanded {
    background: color-mix(in oklab, var(--brand) 4%, var(--surface));
    display: flex;
    flex-direction: column;
    padding-bottom: 0;
    min-width: 0;
  }

  .query-row--expanded > *:not(.query-expand) {
    display: grid;
    grid-template-columns: 28px 1fr 90px 72px 90px 72px;
    gap: 0;
    width: 100%;
    padding: 0.625rem 0;
    align-items: center;
  }

  .lock-row {
    grid-template-columns: 90px 60px 160px 1fr 100px 100px;
  }

  .lock-row--blocked { background: color-mix(in oklab, var(--error) 4%, var(--surface)); }
  .lock-row--blocked:hover { background: color-mix(in oklab, var(--error) 7%, var(--surface)); }

  [class^="col-"] {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 0 4px;
  }

  .col-query { overflow: hidden; }
  .col-num   { text-align: right; font-family: var(--font-mono); }
  .col-sev   { display: flex; align-items: center; }
  .col-dim   { color: var(--text-muted); font-size: 0.75rem; }

  .sev-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .sev-dot--ok       { background: var(--success); }
  .sev-dot--slow     { background: var(--warning); }
  .sev-dot--critical { background: var(--error); animation: pulse-dot 1.5s ease-in-out infinite; }

  @keyframes pulse-dot {
    0%, 100% { box-shadow: 0 0 0 0 color-mix(in oklab, var(--error) 40%, transparent); }
    50%       { box-shadow: 0 0 0 4px color-mix(in oklab, var(--error) 0%, transparent); }
  }

  .query-text {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-primary);
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .cache-pct { font-family: var(--font-mono); font-size: 0.75rem; }
  .cache-pct--low { color: var(--warning); }

  /* ── Expanded query ── */
  .query-expand {
    grid-column: 1 / -1;
    padding: 1rem 0 1rem;
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    border-top: 1px dashed var(--border);
    margin-top: 0.25rem;
  }

  .query-expand__code-wrap {
    position: relative;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    overflow: hidden;
  }

  .query-expand__code {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    line-height: 1.6;
    padding: 0.875rem 1rem;
    margin: 0;
    white-space: pre-wrap;
    word-break: break-word;
    color: var(--text-primary);
    max-height: 180px;
    overflow-y: auto;
  }

  .copy-tiny {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 24px;
    height: 24px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 4px;
    color: var(--text-muted);
    cursor: pointer;
    transition: color 0.12s;
  }

  .copy-tiny:hover { color: var(--text-primary); }

  .query-expand__stats {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.5rem;
  }

  .expand-stat {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .expand-stat__l {
    font-size: 0.625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }

  .expand-stat__v {
    font-size: 0.875rem;
    font-family: var(--font-mono);
    font-weight: 600;
    color: var(--text-primary);
  }

  .val-warn { color: var(--warning); }

  .run-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    align-self: flex-start;
    padding: 4px 12px;
    background: var(--success-subtle);
    border: 1px solid var(--success-border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--success);
    text-decoration: none;
    transition: background 0.12s;
  }

  .run-btn:hover { background: color-mix(in oklab, var(--success) 14%, transparent); }

  /* ── Lock-specific ── */
  .lock-alert {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.75rem 1.25rem;
    background: color-mix(in oklab, var(--error) 7%, var(--surface));
    border-bottom: 1px solid color-mix(in oklab, var(--error) 25%, transparent);
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-secondary);
  }

  .lock-alert svg { flex-shrink: 0; margin-top: 2px; }
  .lock-alert p   { margin: 0; }
  .lock-alert strong { color: var(--error); }

  .lock-chip {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border: 1px solid;
  }

  .lock-chip--granted {
    background: var(--success-subtle);
    border-color: var(--success-border);
    color: var(--success);
  }

  .lock-chip--blocked {
    background: var(--error-subtle);
    border-color: var(--error-border);
    color: var(--error);
    animation: blink-border 1.5s ease-in-out infinite;
  }

  @keyframes blink-border {
    0%, 100% { border-color: var(--error-border); }
    50%       { border-color: var(--error); }
  }

  .pid-code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-primary);
  }

  .mode-tag {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 1px 7px;
    border-radius: 3px;
    background: color-mix(in oklab, var(--mc) 12%, transparent);
    border: 1px solid color-mix(in oklab, var(--mc) 28%, transparent);
    color: var(--mc);
    white-space: nowrap;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .table-ref {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--dv-table);
  }

  .dur-code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .state-tag {
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 1px 7px;
    border-radius: 3px;
  }

  .state-tag--active {
    background: var(--success-subtle);
    border: 1px solid var(--success-border);
    color: var(--success);
  }

  .state-tag--other {
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-muted);
  }

  /* ── Table footer ── */
  .table-footer {
    padding: 0.625rem 1.25rem;
    background: var(--surface-subtle);
    border-top: 1px solid var(--border);
  }

  .table-footer__text {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  .table-footer__text code {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    background: rgba(0,0,0,0.08);
    padding: 1px 4px;
    border-radius: 2px;
  }

  /* ── Skeleton ── */
  .table-skeleton {
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .table-skeleton-row {
    display: flex;
    align-items: center;
    gap: 1.5rem;
    padding: 0.875rem 1.25rem;
    border-bottom: 1px solid var(--border);
    animation: skeleton-fade 1.4s ease-in-out infinite;
  }

  @keyframes skeleton-fade {
    0%, 100% { opacity: 1; }
    50%       { opacity: 0.5; }
  }

  /* ── Empty state ── */
  .empty-block {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 4rem 2rem;
    text-align: center;
  }

  .empty-block__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .empty-block__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  .btn-retry {
    padding: 6px 18px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: border-color 0.12s;
  }

  .btn-retry:hover { border-color: var(--border-strong); color: var(--text-primary); }

  /* ── Responsive ── */
  @media (max-width: 768px) {
    .qp-page { padding: 1rem; }
    .controls-bar { flex-direction: column; align-items: flex-start; }
    .filter-row { flex-wrap: wrap; }
    .query-table__head,
    .query-row { min-width: 520px; }
  }
</style>