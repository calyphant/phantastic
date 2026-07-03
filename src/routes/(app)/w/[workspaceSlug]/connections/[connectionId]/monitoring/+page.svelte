<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/monitoring/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });
  const conn   = $derived($page.data?.connection);
  const connId = $derived($page.data?.connectionId as string);
  const slug   = $derived($page.data?.workspaceSlug as string);

  interface OverviewData {
    total_size: string;
    total_bytes?: number;
    active_connections?: number;
    max_connections?: number;
    tables?: number;
    indexes?: number;
    cache_hit_ratio?: number;
    database_name?: string;
    pg_version?: string;
    monitoring_available: boolean;
    restricted_features?: string[];
    restriction_message?: string;
  }

  interface CacheData {
    heap_read: number;
    heap_hit: number;
    table_cache_hit_ratio: number;
    idx_read: number;
    idx_hit: number;
    index_cache_hit_ratio: number;
  }

  interface ConnectionData {
    active: number;
    idle: number;
    idle_in_transaction: number;
    waiting_on_lock: number;
    total: number;
    max_connections: number;
  }

  let overview    = $state<OverviewData | null>(null);
  let cache       = $state<CacheData | null>(null);
  let connStats   = $state<ConnectionData | null>(null);
  let loading     = $state(true);
  let error       = $state("");
  let restricted  = $state(false);
  let restrictMsg = $state("");
  let lastRefresh = $state<Date | null>(null);

  function scopedToast(status: number | undefined, fallbackTitle: string, fallbackMessage?: string) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  async function load(options: { notify?: boolean } = {}) {
    const { notify = true } = options;
    loading = true;
    error   = "";
    restricted = false;
    restrictMsg = "";

    try {
      const [ovR, caR, coR] = await Promise.all([
        api.platform.monitoring.overview(connId),
        api.platform.monitoring.cache(connId),
        api.platform.monitoring.connections(connId),
      ]);

      if (ovR.ok) {
        overview = ovR.data;
        if (ovR.data.restriction_message) {
          restricted  = true;
          restrictMsg = ovR.data.restriction_message;
        }
      } else {
        error = ovR.error.error ?? "Failed to load overview.";
        if (notify) scopedToast(ovR.meta.status, "Monitoring overview failed", error);
      }

      if (caR.ok) {
        cache = caR.data;
      } else if (notify) {
        toast.warning("Cache metrics unavailable", caR.error.error ?? "Couldn't load cache hit metrics.");
      }

      if (coR.ok) {
        connStats = coR.data;
      } else if (notify) {
        toast.warning("Connection metrics unavailable", coR.error.error ?? "Couldn't load connection activity.");
      }
    } catch (err) {
      error = "Failed to load monitoring data.";
      if (notify) {
        toast.error(
          "Monitoring request failed",
          err instanceof Error ? err.message : "Unexpected error while fetching monitoring data.",
        );
      }
    }

    loading     = false;
    lastRefresh = new Date();
  }

  function cacheColor(ratio: number | undefined) {
    if (ratio === undefined) return "var(--text-muted)";
    if (ratio >= 95) return "var(--success)";
    if (ratio >= 85) return "var(--warning)";
    return "var(--error)";
  }

  function connUsePct(stats: ConnectionData | null) {
    if (!stats || !stats.max_connections) return 0;
    return Math.round((stats.total / stats.max_connections) * 100);
  }

  function fmtBytes(n: number | undefined) {
    if (!n) return "—";
    if (n > 1e12) return `${(n / 1e12).toFixed(1)} TB`;
    if (n > 1e9)  return `${(n / 1e9).toFixed(1)} GB`;
    if (n > 1e6)  return `${(n / 1e6).toFixed(1)} MB`;
    return `${(n / 1e3).toFixed(0)} KB`;
  }

  function fmtTime(d: Date | null) {
    if (!d) return "—";
    return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  onMount(() => {
    void load({ notify: false });
  });
</script>

<svelte:head>
  <title>Monitoring — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="mon-page">

  <!-- ── Page header ── -->
  <div class="mon-header">
    <div class="mon-header__left">
      <div class="mon-header__icon">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <path d="M2 14l4-6 4 3 4-8 4 5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M2 17h16" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
        </svg>
      </div>
      <div>
        <h1 class="mon-header__title">Health Overview</h1>
        <p class="mon-header__sub">Real-time database metrics, cache efficiency, and connection state.</p>
      </div>
    </div>
    <div class="mon-header__right">
      {#if lastRefresh}
        <span class="refresh-time">Last updated {fmtTime(lastRefresh)}</span>
      {/if}
      <button class="btn-refresh" onclick={() => load({ notify: true })} disabled={loading} type="button">
        {#if loading}
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="spin">
            <circle cx="7" cy="7" r="5.5" stroke="var(--border)" stroke-width="1.4"/>
            <path d="M7 1.5a5.5 5.5 0 0 1 5.5 5.5" stroke="var(--brand)" stroke-width="1.4" stroke-linecap="round"/>
          </svg>
        {:else}
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M12 7A5 5 0 1 1 7 2M12 2v3h-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        {/if}
        Refresh
      </button>
    </div>
  </div>

  <!-- ── Sub-nav ── -->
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

  <!-- ── Restricted banner ── -->
  {#if restricted && !loading}
    <div class="restricted-banner">
      <div class="restricted-banner__icon">
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
          <rect x="1.5" y="8.5" width="15" height="8" rx="1.5" stroke="currentColor" stroke-width="1.3"/>
          <path d="M5 8.5v-2.5a4 4 0 0 1 8 0v2.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
        </svg>
      </div>
      <div>
        <p class="restricted-banner__title">Some metrics are unavailable</p>
        <p class="restricted-banner__sub">{restrictMsg}</p>
      </div>
    </div>
  {/if}

  {#if loading}
    <!-- Skeletons -->
    <div class="stats-grid">
      {#each Array(6) as _, i (i)}
        <div class="stat-card stat-card--skeleton">
          <div class="skeleton" style="width: 40%; height: 10px; border-radius: 3px; margin-bottom: 10px;"></div>
          <div class="skeleton" style="width: 60%; height: 28px; border-radius: 5px;"></div>
        </div>
      {/each}
    </div>
  {:else if error && !overview}
    <div class="error-state">
      <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
        <circle cx="16" cy="16" r="13" stroke="var(--error)" stroke-width="1.4"/>
        <path d="M16 10v6M16 20v1" stroke="var(--error)" stroke-width="1.5" stroke-linecap="round"/>
      </svg>
      <p class="error-state__title">{error}</p>
      <button class="btn-retry" onclick={() => load({ notify: true })} type="button">Retry</button>
    </div>
  {:else if overview}
    <!-- ── Key stats ── -->
    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-card__label">Database size</div>
        <div class="stat-card__value">{overview.total_size}</div>
        {#if overview.total_bytes}
          <div class="stat-card__sub">{fmtBytes(overview.total_bytes)} raw</div>
        {/if}
      </div>

      <div class="stat-card">
        <div class="stat-card__label">Tables</div>
        <div class="stat-card__value">{overview.tables ?? "—"}</div>
        {#if overview.indexes}
          <div class="stat-card__sub">{overview.indexes} indexes</div>
        {/if}
      </div>

      <div class="stat-card">
        <div class="stat-card__label">Connections</div>
        {#if connStats}
          <div class="stat-card__value">{connStats.total} <span class="stat-card__of">/ {connStats.max_connections}</span></div>
          <div class="stat-card__bar">
            <div class="stat-card__bar-fill {connUsePct(connStats) >= 80 ? 'bar-warn' : ''}" style="width: {connUsePct(connStats)}%"></div>
          </div>
          <div class="stat-card__sub">{connUsePct(connStats)}% in use</div>
        {:else}
          <div class="stat-card__value stat-card__value--lock">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <rect x="0.5" y="6" width="13" height="7.5" rx="1.5" stroke="currentColor" stroke-width="1.1"/>
              <path d="M3 6V4a4 4 0 0 1 8 0v2" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
            </svg>
            Restricted
          </div>
        {/if}
      </div>

      {#if connStats}
        <div class="stat-card">
          <div class="stat-card__label">Connection breakdown</div>
          <div class="conn-breakdown">
            <div class="conn-seg">
              <span class="conn-dot conn-dot--active"></span>
              <span class="conn-seg__n">{connStats.active}</span>
              <span class="conn-seg__l">active</span>
            </div>
            <div class="conn-seg">
              <span class="conn-dot conn-dot--idle"></span>
              <span class="conn-seg__n">{connStats.idle}</span>
              <span class="conn-seg__l">idle</span>
            </div>
            <div class="conn-seg">
              <span class="conn-dot conn-dot--txn"></span>
              <span class="conn-seg__n">{connStats.idle_in_transaction}</span>
              <span class="conn-seg__l">in txn</span>
            </div>
            <div class="conn-seg">
              <span class="conn-dot {connStats.waiting_on_lock > 0 ? 'conn-dot--locked' : 'conn-dot--idle'}"></span>
              <span class="conn-seg__n {connStats.waiting_on_lock > 0 ? 'text-warn' : ''}">{connStats.waiting_on_lock}</span>
              <span class="conn-seg__l">on lock</span>
            </div>
          </div>
        </div>
      {/if}

      <!-- Table cache hit ratio -->
      {#if cache}
        <div class="stat-card">
          <div class="stat-card__label">Table cache hit ratio</div>
          <div class="stat-card__value" style="color: {cacheColor(cache.table_cache_hit_ratio)}">
            {cache.table_cache_hit_ratio.toFixed(1)}%
          </div>
          <div class="stat-card__bar">
            <div
              class="stat-card__bar-fill"
              style="width: {cache.table_cache_hit_ratio}%; background: {cacheColor(cache.table_cache_hit_ratio)};"
            ></div>
          </div>
          <div class="stat-card__sub">{cache.heap_hit.toLocaleString()} hits / {(cache.heap_hit + cache.heap_read).toLocaleString()} reads</div>
        </div>

        <div class="stat-card">
          <div class="stat-card__label">Index cache hit ratio</div>
          <div class="stat-card__value" style="color: {cacheColor(cache.index_cache_hit_ratio)}">
            {cache.index_cache_hit_ratio.toFixed(1)}%
          </div>
          <div class="stat-card__bar">
            <div
              class="stat-card__bar-fill"
              style="width: {cache.index_cache_hit_ratio}%; background: {cacheColor(cache.index_cache_hit_ratio)};"
            ></div>
          </div>
          <div class="stat-card__sub">{cache.idx_hit.toLocaleString()} hits / {(cache.idx_hit + cache.idx_read).toLocaleString()} reads</div>
        </div>
      {:else if !restricted}
        <div class="stat-card stat-card--locked">
          <div class="stat-card__label">Cache stats</div>
          <div class="stat-card__value stat-card__value--lock">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <rect x="0.5" y="6" width="13" height="7.5" rx="1.5" stroke="currentColor" stroke-width="1.1"/>
              <path d="M3 6V4a4 4 0 0 1 8 0v2" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
            </svg>
            Restricted
          </div>
          <div class="stat-card__sub">Requires pg_monitor role</div>
        </div>
      {/if}
    </div>

    <!-- ── DB info ── -->
    <div class="db-info-card">
      <div class="db-info__head">
        <h2 class="db-info__title">Database info</h2>
      </div>
      <div class="db-info__body">
        <div class="db-info__row">
          <span class="db-info__key">Host</span>
          <code class="db-info__val">{conn?.host ?? "—"}:{conn?.port ?? "—"}</code>
        </div>
        <div class="db-info__row">
          <span class="db-info__key">Database</span>
          <code class="db-info__val">{conn?.database ?? "—"}</code>
        </div>
        <div class="db-info__row">
          <span class="db-info__key">PostgreSQL</span>
          <code class="db-info__val">{conn?.pg_version ?? overview.pg_version ?? "—"}</code>
        </div>
        <div class="db-info__row">
          <span class="db-info__key">Cloud provider</span>
          <span class="db-info__val capitalize">{conn?.cloud_provider?.replace("_", " ") ?? "Unknown"}</span>
        </div>
        <div class="db-info__row">
          <span class="db-info__key">Role</span>
          <code class="db-info__val">{conn?.capabilities?.privileges?.current_role ?? "—"}</code>
        </div>
        {#if (conn?.capabilities?.privileges?.privilege_warnings ?? []).length > 0}
          <div class="db-info__row db-info__row--full">
            <span class="db-info__key">Warnings</span>
            <div class="db-info__warnings">
              {#each (conn?.capabilities?.privileges?.privilege_warnings ?? []) as w (w)}
                <span class="warn-chip">
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                    <path d="M5 1L9 8H1L5 1z" stroke="var(--warning)" stroke-width="0.9" stroke-linejoin="round"/>
                    <path d="M5 4v2M5 7v.3" stroke="var(--warning)" stroke-width="1" stroke-linecap="round"/>
                  </svg>
                  {w}
                </span>
              {/each}
            </div>
          </div>
        {/if}
      </div>
    </div>

    <!-- ── Cache health guide ── -->
    {#if cache}
      <div class="cache-guide">
        <div class="cache-guide__head">
          <h2 class="cache-guide__title">What your cache ratio means</h2>
        </div>
        <div class="cache-guide__body">
          <div class="cache-tier {cache.table_cache_hit_ratio >= 95 ? 'cache-tier--active' : ''}">
            <span class="cache-tier__dot" style="background: var(--success)"></span>
            <div>
              <p class="cache-tier__label">95%+ — Great</p>
              <p class="cache-tier__sub">Postgres is reading mostly from RAM. Your workload fits in memory nicely.</p>
            </div>
          </div>
          <div class="cache-tier {cache.table_cache_hit_ratio >= 85 && cache.table_cache_hit_ratio < 95 ? 'cache-tier--active' : ''}">
            <span class="cache-tier__dot" style="background: var(--warning)"></span>
            <div>
              <p class="cache-tier__label">85–94% — Okay</p>
              <p class="cache-tier__sub">Some disk reads happening. Consider adding more RAM or tuning shared_buffers.</p>
            </div>
          </div>
          <div class="cache-tier {cache.table_cache_hit_ratio < 85 ? 'cache-tier--active' : ''}">
            <span class="cache-tier__dot" style="background: var(--error)"></span>
            <div>
              <p class="cache-tier__label">Below 85% — Needs attention</p>
              <p class="cache-tier__sub">You're hitting disk a lot. Check your query patterns, indexes, and memory allocation.</p>
            </div>
          </div>
        </div>
      </div>
    {/if}

    <!-- ── Quick links ── -->
    <div class="quick-links">
      <a href="/w/{slug}/connections/{connId}/monitoring/queries" class="quick-link">
        <div class="quick-link__icon" style="--qlc: var(--info)">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
            <path d="M2 3.5h14M2 7.5h9M2 11.5h6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
            <circle cx="13" cy="11.5" r="3.5" stroke="currentColor" stroke-width="1.3"/>
            <path d="M15.5 14l2 2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          </svg>
        </div>
        <div>
          <p class="quick-link__title">Query Performance</p>
          <p class="quick-link__sub">Slow queries, lock waiters, active sessions</p>
        </div>
        <svg class="quick-link__arrow" width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M3 7h8M8 4l3 3-3 3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </a>
      <a href="/w/{slug}/connections/{connId}/monitoring/system" class="quick-link">
        <div class="quick-link__icon" style="--qlc: var(--dv-table)">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
            <rect x="2" y="2" width="14" height="14" rx="2" stroke="currentColor" stroke-width="1.3"/>
            <path d="M2 6h14M6 6v10" stroke="currentColor" stroke-width="1.2"/>
          </svg>
        </div>
        <div>
          <p class="quick-link__title">System Stats</p>
          <p class="quick-link__sub">Table sizes, index usage, bloat estimates</p>
        </div>
        <svg class="quick-link__arrow" width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M3 7h8M8 4l3 3-3 3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </a>
      <a href="/w/{slug}/connections/{connId}/monitoring/recommendations" class="quick-link">
        <div class="quick-link__icon" style="--qlc: var(--pulse)">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
            <circle cx="9" cy="9" r="6.5" stroke="currentColor" stroke-width="1.3"/>
            <path d="M9 6v4M9 12v.3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
        </div>
        <div>
          <p class="quick-link__title">AI Recommendations</p>
          <p class="quick-link__sub">Smart index suggestions, query improvements</p>
        </div>
        <svg class="quick-link__arrow" width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M3 7h8M8 4l3 3-3 3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </a>
    </div>
  {/if}
</div>

<style>
  .mon-page {
    padding: 1.5rem;
    max-width: 1200px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  /* ── Header ── */
  .mon-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .mon-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .mon-header__icon {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    background: color-mix(in oklab, var(--success) 10%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--success) 25%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--success);
    flex-shrink: 0;
  }

  .mon-header__title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    letter-spacing: -0.02em;
    font-family: var(--font-mono);
  }

  .mon-header__sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }

  .mon-header__right {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .refresh-time {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }

  .btn-refresh {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 14px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }

  .btn-refresh:hover:not(:disabled) { border-color: var(--border-strong); color: var(--text-primary); }
  .btn-refresh:disabled { opacity: 0.6; cursor: not-allowed; }

  .spin { animation: spin 1s linear infinite; }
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

  /* ── Restricted banner ── */
  .restricted-banner {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
    padding: 0.875rem 1.125rem;
    background: color-mix(in oklab, var(--warning) 7%, var(--surface));
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-lg);
  }

  .restricted-banner__icon {
    width: 36px;
    height: 36px;
    border-radius: 8px;
    background: var(--warning-subtle);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--warning);
    flex-shrink: 0;
  }

  .restricted-banner__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 3px;
  }

  .restricted-banner__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  /* ── Stats grid ── */
  .stats-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 1rem;
  }

  .stat-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    padding: 1.125rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .stat-card--skeleton { pointer-events: none; }

  .stat-card--locked {
    opacity: 0.65;
  }

  .stat-card__label {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin-bottom: 2px;
  }

  .stat-card__value {
    font-size: 1.625rem;
    font-family: var(--font-mono);
    font-weight: 700;
    color: var(--text-primary);
    line-height: 1.1;
    letter-spacing: -0.02em;
  }

  .stat-card__value--lock {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.9375rem;
    color: var(--text-muted);
    font-weight: 500;
  }

  .stat-card__of {
    font-size: 1rem;
    color: var(--text-muted);
    font-weight: 400;
  }

  .stat-card__bar {
    height: 4px;
    background: var(--surface-subtle);
    border-radius: 999px;
    overflow: hidden;
    margin: 4px 0;
  }

  .stat-card__bar-fill {
    height: 100%;
    background: var(--brand);
    border-radius: 999px;
    transition: width 0.5s ease;
  }

  .bar-warn { background: var(--warning) !important; }

  .stat-card__sub {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }

  /* ── Connection breakdown ── */
  .conn-breakdown {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem 0.75rem;
    margin-top: 4px;
  }

  .conn-seg {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .conn-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .conn-dot--active  { background: var(--success); }
  .conn-dot--idle    { background: var(--border-strong); }
  .conn-dot--txn     { background: var(--warning); }
  .conn-dot--locked  { background: var(--error); }

  .conn-seg__n {
    font-family: var(--font-mono);
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--text-primary);
  }

  .conn-seg__l {
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .text-warn { color: var(--warning) !important; }

  /* ── DB info ── */
  .db-info-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .db-info__head {
    padding: 0.875rem 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .db-info__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .db-info__body {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 0;
  }

  .db-info__row {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 0.875rem 1.25rem;
    border-right: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
  }

  .db-info__row--full {
    grid-column: 1 / -1;
  }

  .db-info__key {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }

  .db-info__val {
    font-size: 0.875rem;
    color: var(--text-primary);
    font-family: var(--font-mono);
  }

  .capitalize { text-transform: capitalize; }

  .db-info__warnings {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-top: 4px;
  }

  .warn-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 8px;
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    border-radius: 999px;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  /* ── Cache guide ── */
  .cache-guide {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .cache-guide__head {
    padding: 0.875rem 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .cache-guide__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .cache-guide__body {
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .cache-tier {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
    opacity: 0.5;
    transition: opacity 0.2s;
  }

  .cache-tier:last-child { border-bottom: none; }

  .cache-tier--active { opacity: 1; }

  .cache-tier__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
    margin-top: 4px;
  }

  .cache-tier__label {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 3px;
  }

  .cache-tier__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  /* ── Quick links ── */
  .quick-links {
    display: flex;
    flex-direction: column;
    gap: 0;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .quick-link {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    padding: 1rem 1.25rem;
    text-decoration: none;
    border-bottom: 1px solid var(--border);
    transition: background 0.12s;
  }

  .quick-link:last-child { border-bottom: none; }

  .quick-link:hover { background: var(--surface-subtle); }

  .quick-link__icon {
    width: 36px;
    height: 36px;
    border-radius: 8px;
    background: color-mix(in oklab, var(--qlc) 12%, transparent);
    border: 1px solid color-mix(in oklab, var(--qlc) 25%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--qlc);
    flex-shrink: 0;
  }

  .quick-link__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 2px;
  }

  .quick-link__sub {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  .quick-link__arrow {
    margin-left: auto;
    color: var(--text-muted);
    flex-shrink: 0;
  }

  /* ── Error state ── */
  .error-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 4rem 2rem;
    text-align: center;
  }

  .error-state__title {
    font-size: 0.9375rem;
    color: var(--text-secondary);
    margin: 0;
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

  .btn-retry:hover { border-color: var(--border-strong); }

  @media (max-width: 640px) {
    .mon-page { padding: 1rem; }
    .stats-grid { grid-template-columns: 1fr 1fr; }
    .quick-links { border-radius: var(--radius-lg); }
  }
</style>
