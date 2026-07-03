<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/monitoring/system/+page.svelte -->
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

  // ── Types ──
  interface TableStat {
    table_name: string;
    total_size: string;
    table_size: string;
    index_size: string;
    total_bytes: number;
    row_estimate: number;
    has_indexes: boolean;
    xid_age: number;
  }

  interface IndexStat {
    index_name: string;
    table_name: string;
    size: string;
    size_bytes: number;
    scans: number;
    tuples_read: number;
    tuples_fetched: number;
    is_unique: boolean;
    is_primary: boolean;
    is_unused: boolean;
  }

  interface BloatStat {
    schemaname: string;
    tablename: string;
    real_size: string;
    bloat_size: string;
    bloat_ratio_pct: number;
  }

  // ── State ──
  let tables          = $state<TableStat[]>([]);
  let indexes         = $state<IndexStat[]>([]);
  let bloat           = $state<BloatStat[]>([]);
  let loading         = $state(true);
  let error           = $state("");
  let indexRestricted = $state(false);
  let bloatRestricted = $state(false);
  let lastRefresh     = $state<Date | null>(null);
  let activeTab       = $state<"tables" | "indexes" | "bloat">("tables");
  let tableSearch     = $state("");
  let sortBy          = $state<"size" | "rows" | "xid">("size");
  let indexFilter     = $state<"all" | "unused">("all");

  function scopedToast(status: number | undefined, fallbackTitle: string, fallbackMessage?: string) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  async function load() {
    loading = true;
    error   = "";
    indexRestricted = false;
    bloatRestricted = false;

    try {
      const [tablesR, indexesR, bloatR] = await Promise.all([
        api.platform.monitoring.tables(connId),
        api.platform.monitoring.indexes(connId),
        api.platform.monitoring.bloat(connId),
      ]);

      if (tablesR.ok) {
        tables = tablesR.data.tables;
      } else {
        error = tablesR.error.error ?? "Failed to load table stats.";
        scopedToast(tablesR.meta.status, "System stats failed", error);
      }

      if (indexesR.ok) {
        indexes = indexesR.data.indexes;
        if (indexesR.data.restricted) indexRestricted = true;
      } else {
        indexRestricted = true;
      }

      if (bloatR.ok) {
        bloat = bloatR.data.bloat;
        if (bloatR.data.restricted) bloatRestricted = true;
      } else {
        bloatRestricted = true;
      }
    } catch (err) {
      error = "Failed to load system stats.";
      toast.error("System stats failed", err instanceof Error ? err.message : "Network error");
    }

    loading     = false;
    lastRefresh = new Date();
  }

  // ── Derived ──
  const filteredTables = $derived(() => {
    let list = [...tables];
    if (tableSearch.trim()) {
      const q = tableSearch.toLowerCase();
      list = list.filter(t => t.table_name.toLowerCase().includes(q));
    }
    list.sort((a, b) => {
      if (sortBy === "size")  return b.total_bytes - a.total_bytes;
      if (sortBy === "rows")  return b.row_estimate - a.row_estimate;
      if (sortBy === "xid")   return b.xid_age - a.xid_age;
      return 0;
    });
    return list;
  });

  const filteredIndexes = $derived(() => {
    let list = [...indexes];
    if (indexFilter === "unused") list = list.filter(i => i.is_unused);
    return list;
  });

  const highBloat = $derived(bloat.filter(b => b.bloat_ratio_pct >= 20));

  const totalSize = $derived(() => {
    const bytes = tables.reduce((s, t) => s + t.total_bytes, 0);
    return fmtBytes(bytes);
  });

  const unusedIndexCount = $derived(indexes.filter(i => i.is_unused).length);

  function fmtBytes(n: number) {
    if (!n) return "0 B";
    if (n > 1e12) return `${(n / 1e12).toFixed(2)} TB`;
    if (n > 1e9)  return `${(n / 1e9).toFixed(2)} GB`;
    if (n > 1e6)  return `${(n / 1e6).toFixed(1)} MB`;
    if (n > 1e3)  return `${(n / 1e3).toFixed(0)} KB`;
    return `${n} B`;
  }

  function fmtRows(n: number) {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K`;
    return n.toString();
  }

  function bloatColor(pct: number) {
    if (pct >= 50) return "var(--error)";
    if (pct >= 25) return "var(--warning)";
    if (pct >= 10) return "var(--info)";
    return "var(--success)";
  }

  function bloatLabel(pct: number) {
    if (pct >= 50) return "severe";
    if (pct >= 25) return "high";
    if (pct >= 10) return "moderate";
    return "healthy";
  }

  function xidColor(age: number) {
    if (age >= 1_500_000_000) return "var(--error)";
    if (age >= 1_000_000_000) return "var(--warning)";
    return "var(--text-muted)";
  }

  function xidLabel(age: number) {
    if (age >= 1_500_000_000) return "critical — vacuum NOW";
    if (age >= 1_000_000_000) return "needs vacuuming";
    return "OK";
  }

  function barWidth(bytes: number, max: number) {
    if (!max) return 0;
    return Math.max(2, (bytes / max) * 100);
  }

  const maxTableBytes = $derived(() => {
    if (!tables.length) return 0;
    return Math.max(...tables.map(t => t.total_bytes));
  });

  function fmtTime(d: Date | null) {
    if (!d) return "—";
    return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  onMount(() => void load());
</script>

<svelte:head>
  <title>System Stats — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="sys-page">

  <!-- ── Header ── -->
  <div class="page-header">
    <div class="page-header__left">
      <div class="page-header__icon">
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
          <rect x="2" y="2" width="14" height="14" rx="2" stroke="currentColor" stroke-width="1.4"/>
          <path d="M2 7h14M7 7v9" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
      </div>
      <div>
        <h1 class="page-title">System Stats</h1>
        <p class="page-sub">Table sizes, index usage, and bloat — a full picture of your database footprint.</p>
      </div>
    </div>
    <div class="page-header__right">
      {#if lastRefresh}
        <span class="refresh-label">Updated {fmtTime(lastRefresh)}</span>
      {/if}
      <button
        class="btn-refresh"
        onclick={() => void load()}
        disabled={loading}
        type="button"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class={loading ? "spin" : ""}>
          <path d="M12 7A5 5 0 1 1 7 2M12 2v3h-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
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

  <!-- ── Summary strips ── -->
  {#if !loading && !error}
    <div class="summary-row">
      <div class="summary-chip">
        <span class="summary-chip__icon">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <rect x="1" y="1" width="12" height="12" rx="1.5" stroke="var(--dv-table)" stroke-width="1.1"/>
            <path d="M1 5h12M5 5v8" stroke="var(--dv-table)" stroke-width="1"/>
          </svg>
        </span>
        <span class="summary-chip__label">Total size</span>
        <span class="summary-chip__value">{totalSize()}</span>
      </div>
      <div class="summary-chip">
        <span class="summary-chip__icon">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M1 2h12M1 7h12M1 12h8" stroke="var(--dv-column)" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
        </span>
        <span class="summary-chip__label">Tables</span>
        <span class="summary-chip__value">{tables.length}</span>
      </div>
      <div class="summary-chip {unusedIndexCount > 0 ? 'summary-chip--warn' : ''}">
        <span class="summary-chip__icon">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M7 1.5L12.5 5v4L7 12.5 1.5 9V5L7 1.5z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
            <circle cx="7" cy="7" r="2" stroke="currentColor" stroke-width="1.1"/>
          </svg>
        </span>
        <span class="summary-chip__label">Unused indexes</span>
        <span class="summary-chip__value">{unusedIndexCount}</span>
        {#if unusedIndexCount > 0}
          <span class="summary-chip__hint">wasting space</span>
        {/if}
      </div>
      <div class="summary-chip {highBloat.length > 0 ? 'summary-chip--warn' : ''}">
        <span class="summary-chip__icon">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.1"/>
            <path d="M7 4v3.5M7 9v.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          </svg>
        </span>
        <span class="summary-chip__label">High bloat tables</span>
        <span class="summary-chip__value">{highBloat.length}</span>
        {#if highBloat.length > 0}
          <span class="summary-chip__hint">run VACUUM</span>
        {/if}
      </div>
    </div>
  {/if}

  <!-- ── Tab bar ── -->
  <div class="tab-bar">
    <div class="tab-pills">
      <button class="tab-pill {activeTab === 'tables' ? 'tab-pill--active' : ''}" onclick={() => (activeTab = "tables")} type="button">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <rect x="1" y="1" width="10" height="10" rx="1" stroke="currentColor" stroke-width="1.1"/>
          <path d="M1 4h10M4 4v7" stroke="currentColor" stroke-width="1"/>
        </svg>
        Tables
        {#if tables.length > 0}
          <span class="tab-count">{tables.length}</span>
        {/if}
      </button>
      <button class="tab-pill {activeTab === 'indexes' ? 'tab-pill--active' : ''}" onclick={() => (activeTab = "indexes")} type="button">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M6 1L11 3.5v5L6 11 1 8.5v-5L6 1z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
          <circle cx="6" cy="6" r="1.5" fill="currentColor"/>
        </svg>
        Indexes
        {#if unusedIndexCount > 0}
          <span class="tab-count tab-count--warn">{unusedIndexCount} unused</span>
        {:else if indexes.length > 0}
          <span class="tab-count">{indexes.length}</span>
        {/if}
      </button>
      <button class="tab-pill {activeTab === 'bloat' ? 'tab-pill--active' : ''}" onclick={() => (activeTab = "bloat")} type="button">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <circle cx="6" cy="6" r="5" stroke="currentColor" stroke-width="1.1"/>
          <path d="M6 3.5v3M6 8v.3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
        Bloat
        {#if highBloat.length > 0}
          <span class="tab-count tab-count--warn">{highBloat.length} high</span>
        {/if}
      </button>
    </div>

    <!-- Tab-specific controls -->
    {#if activeTab === "tables"}
      <div class="tab-controls">
        <div class="search-mini-wrap">
          <svg class="search-mini-icon" width="12" height="12" viewBox="0 0 12 12" fill="none">
            <circle cx="5" cy="5" r="3.5" stroke="currentColor" stroke-width="1.1"/>
            <path d="M8 8l2.5 2.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
          </svg>
          <input type="text" bind:value={tableSearch} placeholder="Filter tables…" class="search-mini"/>
        </div>
        <div class="sort-group">
          <span class="sort-label">Sort by</span>
          <div class="sort-pills">
            {#each [{ v: "size", l: "Size" }, { v: "rows", l: "Rows" }, { v: "xid", l: "XID age" }] as s (s.v)}
              <button
                class="sort-pill {sortBy === s.v ? 'sort-pill--active' : ''}"
                onclick={() => (sortBy = s.v as typeof sortBy)}
                type="button"
              >{s.l}</button>
            {/each}
          </div>
        </div>
      </div>
    {/if}

    {#if activeTab === "indexes" && !indexRestricted}
      <div class="tab-controls">
        <div class="sort-pills">
          {#each [{ v: "all", l: "All indexes" }, { v: "unused", l: "Unused only" }] as f (f.v)}
            <button
              class="sort-pill {indexFilter === f.v ? 'sort-pill--active' : ''}"
              onclick={() => (indexFilter = f.v as typeof indexFilter)}
              type="button"
            >{f.l}</button>
          {/each}
        </div>
      </div>
    {/if}
  </div>

  <!-- ── Content ── -->
  {#if loading}
    <div class="panel">
      <div class="skeleton-list">
        {#each Array(8) as _, i (i)}
          <div class="skeleton-item" style="animation-delay: {i * 50}ms">
            <div class="skeleton" style="width: {25 + (i * 11) % 35}%; height: 13px; border-radius: 3px;"></div>
            <div class="skeleton" style="width: 60px; height: 13px; border-radius: 3px;"></div>
            <div class="skeleton" style="width: 80px; height: 13px; border-radius: 3px;"></div>
          </div>
        {/each}
      </div>
    </div>

  {:else if error}
    <div class="empty-block">
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
        <circle cx="14" cy="14" r="11.5" stroke="var(--error)" stroke-width="1.4"/>
        <path d="M14 9v5M14 17v.5" stroke="var(--error)" stroke-width="1.5" stroke-linecap="round"/>
      </svg>
      <p class="empty-block__title">{error}</p>
      <button class="btn-retry" onclick={() => void load()} type="button">Retry</button>
    </div>

  <!-- TABLES TAB -->
  {:else if activeTab === "tables"}
    {#if filteredTables().length === 0}
      <div class="empty-block">
        <p class="empty-block__title">No tables match your filter</p>
      </div>
    {:else}
      <div class="panel">
        <div class="table-header-row">
          <div class="th th-name">Table</div>
          <div class="th th-bar">Size breakdown</div>
          <div class="th th-right">Total size</div>
          <div class="th th-right">Rows (est.)</div>
          <div class="th th-right">XID age</div>
        </div>

        {#each filteredTables() as t (t.table_name)}
          {@const tableRatio = barWidth(
            t.table_size.includes("bytes") ? parseInt(t.table_size) : t.total_bytes * 0.7,
            t.total_bytes
          )}
          <div class="table-data-row">
            <div class="td td-name">
              <code class="table-name">{t.table_name}</code>
              {#if !t.has_indexes}
                <span class="no-index-tag" title="No indexes — queries might be slow without them">no idx</span>
              {/if}
            </div>

            <div class="td td-bar">
              <div class="size-bar-stack">
                <div class="size-bar-bg">
                  <div
                    class="size-bar-fill"
                    style="width: {barWidth(t.total_bytes, maxTableBytes())}%"
                    title="{t.table_size} data, {t.index_size} indexes"
                  >
                    <div class="size-bar-index" style="width: {100 - tableRatio}%"></div>
                  </div>
                </div>
              </div>
            </div>

            <div class="td td-right">
              <span class="size-value">{t.total_size}</span>
            </div>

            <div class="td td-right">
              <code class="rows-value">{fmtRows(t.row_estimate)}</code>
            </div>

            <div class="td td-right">
              {#if t.xid_age > 500_000_000}
                <span class="xid-chip" style="color: {xidColor(t.xid_age)}" title={xidLabel(t.xid_age)}>
                  {(t.xid_age / 1_000_000_000).toFixed(2)}B
                  {#if t.xid_age >= 1_000_000_000}
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                      <path d="M5 1.5L9 8H1L5 1.5z" stroke="currentColor" stroke-width="0.9" stroke-linejoin="round"/>
                      <path d="M5 3.5v2.5M5 7v.3" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
                    </svg>
                  {/if}
                </span>
              {:else}
                <span class="xid-ok">—</span>
              {/if}
            </div>
          </div>
        {/each}

        <div class="panel-footer">
          <p class="panel-footer__text">
            Rows are estimates from pg_class — run <code>ANALYZE</code> for fresh counts.
            XID age over 1B means you should vacuum soon.
          </p>
        </div>
      </div>
    {/if}

  <!-- INDEXES TAB -->
  {:else if activeTab === "indexes"}
    {#if indexRestricted}
      <div class="notice notice--info">
        <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
          <circle cx="7.5" cy="7.5" r="6" stroke="currentColor" stroke-width="1.2"/>
          <path d="M7.5 5v3.5M7.5 10v.3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
        </svg>
        <div>
          <p class="notice__title">Index stats need pg_stat_user_indexes</p>
          <p class="notice__sub">Your role can't read index usage stats. Grant pg_monitor to your role or connect as superuser.</p>
        </div>
      </div>
    {:else if filteredIndexes().length === 0}
      <div class="empty-block">
        {#if indexFilter === "unused"}
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
            <circle cx="14" cy="14" r="11.5" stroke="var(--success)" stroke-width="1.4"/>
            <path d="M8 14l4 4 8-8" stroke="var(--success)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <p class="empty-block__title">All indexes are earning their keep</p>
          <p class="empty-block__sub">No unused indexes found. Nice and tidy.</p>
        {:else}
          <p class="empty-block__title">No indexes found</p>
        {/if}
      </div>
    {:else}
      {#if unusedIndexCount > 0 && indexFilter === "all"}
        <div class="notice notice--warning">
          <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
            <path d="M7.5 1.5L13.5 12H1.5L7.5 1.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
            <path d="M7.5 5.5v3.5M7.5 11v.3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          </svg>
          <div>
            <p class="notice__title">{unusedIndexCount} unused {unusedIndexCount === 1 ? "index" : "indexes"}</p>
            <p class="notice__sub">
              These indexes have zero scans since the last stats reset. They eat disk space and slow down writes
              without helping reads. Switch to "Unused only" to review them.
            </p>
          </div>
        </div>
      {/if}

      <div class="panel">
        <div class="idx-header-row">
          <div class="th">Index</div>
          <div class="th">Table</div>
          <div class="th th-right">Scans</div>
          <div class="th th-right">Size</div>
          <div class="th">Flags</div>
        </div>

        {#each filteredIndexes() as idx (idx.index_name)}
          <div class="idx-data-row {idx.is_unused ? 'idx-data-row--unused' : ''}">
            <div class="td">
              <code class="idx-name">{idx.index_name}</code>
            </div>
            <div class="td">
              <code class="table-ref">{idx.table_name}</code>
            </div>
            <div class="td td-right">
              {#if idx.scans === 0}
                <span class="scan-zero">0 scans</span>
              {:else}
                <span class="scan-val">{fmtRows(idx.scans)}</span>
              {/if}
            </div>
            <div class="td td-right">
              <span class="size-value">{idx.size}</span>
            </div>
            <div class="td idx-flags">
              {#if idx.is_primary}
                <span class="flag-chip flag-chip--pk">PK</span>
              {/if}
              {#if idx.is_unique}
                <span class="flag-chip flag-chip--unique">Unique</span>
              {/if}
              {#if idx.is_unused}
                <span class="flag-chip flag-chip--unused">Unused</span>
              {/if}
            </div>
          </div>
        {/each}

        <div class="panel-footer">
          <p class="panel-footer__text">
            Scan counts reset when Postgres restarts. An unused index isn't always a problem —
            it might serve rare queries. Check your query patterns before dropping anything.
          </p>
        </div>
      </div>
    {/if}

  <!-- BLOAT TAB -->
  {:else if activeTab === "bloat"}
    {#if bloatRestricted}
      <div class="notice notice--info">
        <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
          <circle cx="7.5" cy="7.5" r="6" stroke="currentColor" stroke-width="1.2"/>
          <path d="M7.5 5v3.5M7.5 10v.3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
        </svg>
        <div>
          <p class="notice__title">Bloat stats need elevated privileges</p>
          <p class="notice__sub">Connect with pg_monitor or superuser to see table bloat estimates.</p>
        </div>
      </div>
    {:else if bloat.length === 0}
      <div class="empty-block">
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
          <circle cx="14" cy="14" r="11.5" stroke="var(--success)" stroke-width="1.4"/>
          <path d="M8 14l4 4 8-8" stroke="var(--success)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <p class="empty-block__title">No significant bloat detected</p>
        <p class="empty-block__sub">Your tables are tight. Keep running VACUUM regularly to keep it that way.</p>
      </div>
    {:else}
      {#if highBloat.length > 0}
        <div class="notice notice--warning">
          <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
            <path d="M7.5 1.5L13.5 12H1.5L7.5 1.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
            <path d="M7.5 5.5v3.5M7.5 11v.3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
          </svg>
          <div>
            <p class="notice__title">{highBloat.length} {highBloat.length === 1 ? "table has" : "tables have"} significant bloat (≥20%)</p>
            <p class="notice__sub">
              Bloat is dead space from deleted/updated rows that PostgreSQL hasn't reclaimed yet.
              Run <code>VACUUM ANALYZE table_name</code> on the worst offenders, or enable autovacuum tuning.
            </p>
          </div>
        </div>
      {/if}

      <div class="panel">
        <div class="bloat-header-row">
          <div class="th">Table</div>
          <div class="th th-right">Bloat ratio</div>
          <div class="th">Health</div>
          <div class="th th-right">Bloat size</div>
          <div class="th th-right">Real size</div>
        </div>

        {#each bloat as b (b.tablename)}
          <div class="bloat-data-row {b.bloat_ratio_pct >= 25 ? 'bloat-row--high' : ''}">
            <div class="td">
              <code class="table-name">{b.schemaname}.{b.tablename}</code>
            </div>
            <div class="td td-right">
              <div class="bloat-bar-wrap">
                <div class="bloat-bar">
                  <div
                    class="bloat-bar-fill"
                    style="width: {Math.min(100, b.bloat_ratio_pct)}%; background: {bloatColor(b.bloat_ratio_pct)}"
                  ></div>
                </div>
                <span class="bloat-pct" style="color: {bloatColor(b.bloat_ratio_pct)}">
                  {b.bloat_ratio_pct.toFixed(1)}%
                </span>
              </div>
            </div>
            <div class="td">
              <span class="bloat-label-chip" style="--blc: {bloatColor(b.bloat_ratio_pct)}">
                {bloatLabel(b.bloat_ratio_pct)}
              </span>
            </div>
            <div class="td td-right">
              <span class="size-value" style="color: {b.bloat_ratio_pct >= 25 ? 'var(--warning)' : 'inherit'}">
                {b.bloat_size}
              </span>
            </div>
            <div class="td td-right">
              <span class="size-value">{b.real_size}</span>
            </div>
          </div>
        {/each}

        <div class="panel-footer">
          <p class="panel-footer__text">
            Bloat estimates aren't exact — they're based on table statistics.
            <code>VACUUM ANALYZE</code> reclaims space from deleted rows.
            <code>VACUUM FULL</code> is heavier but more thorough (requires a table lock).
          </p>
        </div>
      </div>
    {/if}
  {/if}

</div>

<style>
  .sys-page {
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
    background: color-mix(in oklab, var(--dv-table) 10%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--dv-table) 22%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--dv-table);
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

  .page-header__right {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .refresh-label {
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
  .btn-refresh:disabled { opacity: 0.5; cursor: not-allowed; }

  .spin { animation: spin 0.8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }

  /* ── Sub-nav ── */
  .mon-subnav {
    display: flex;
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

  /* ── Summary row ── */
  .summary-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .summary-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 12px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }

  .summary-chip--warn {
    background: var(--warning-subtle);
    border-color: var(--warning-border);
    color: var(--text-secondary);
  }

  .summary-chip__icon { display: flex; align-items: center; }

  .summary-chip__label {
    color: var(--text-muted);
    font-size: 0.75rem;
  }

  .summary-chip__value {
    font-family: var(--font-mono);
    font-weight: 700;
    color: var(--text-primary);
  }

  .summary-chip__hint {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--warning);
    padding: 1px 5px;
    background: var(--warning-subtle);
    border-radius: 3px;
  }

  /* ── Tab bar ── */
  .tab-bar {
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
    background: var(--warning-subtle);
    border-color: var(--warning-border);
    color: var(--warning);
  }

  /* ── Tab controls ── */
  .tab-controls {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  .search-mini-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }

  .search-mini-icon {
    position: absolute;
    left: 8px;
    color: var(--text-muted);
    pointer-events: none;
  }

  .search-mini {
    padding: 5px 10px 5px 26px;
    font-size: 0.8125rem;
    font-family: var(--font-sans);
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    width: 180px;
    transition: border-color 0.12s;
  }

  .search-mini::placeholder { color: var(--text-muted); }
  .search-mini:focus { border-color: var(--brand); }

  .sort-group {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .sort-label {
    font-size: 0.75rem;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .sort-pills {
    display: flex;
    gap: 3px;
  }

  .sort-pill {
    padding: 3px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.12s;
  }

  .sort-pill:hover { color: var(--text-secondary); border-color: var(--border-strong); }

  .sort-pill--active {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
  }

  /* ── Panel container ── */
  .panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  /* ── Shared row styles ── */
  .th {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
    padding: 0 6px;
  }

  .th-right { text-align: right; }
  .th-bar   { flex: 1; }

  .td {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    padding: 0 6px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .td-right { text-align: right; }
  .td-name  { min-width: 0; }

  /* ── Tables tab ── */
  .table-header-row, .table-data-row {
    display: grid;
    grid-template-columns: minmax(160px, 1.5fr) minmax(100px, 1fr) 90px 80px 100px;
    align-items: center;
    padding: 0.5rem 1.25rem;
    gap: 0;
    min-width: 580px;
  }

  .table-header-row {
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
  }

  .table-data-row {
    border-bottom: 1px solid var(--border);
    transition: background 0.1s;
    cursor: default;
  }

  .table-data-row:last-of-type { border-bottom: none; }
  .table-data-row:hover { background: var(--surface-subtle); }

  .table-name {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--dv-table);
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .no-index-tag {
    display: inline-block;
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 1px 5px;
    border-radius: 3px;
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    color: var(--warning);
    margin-left: 5px;
    white-space: nowrap;
  }

  .size-bar-stack { width: 100%; }

  .size-bar-bg {
    height: 6px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    overflow: hidden;
  }

  .size-bar-fill {
    height: 100%;
    background: var(--brand);
    border-radius: 999px;
    position: relative;
    display: flex;
    align-items: stretch;
    transition: width 0.4s ease;
  }

  .size-bar-index {
    position: absolute;
    right: 0;
    top: 0;
    bottom: 0;
    background: color-mix(in oklab, var(--dv-index) 60%, transparent);
    border-radius: 0 999px 999px 0;
  }

  .size-value {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    font-weight: 500;
  }

  .rows-value {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }

  .xid-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    font-weight: 600;
  }

  .xid-ok { color: var(--text-muted); font-size: 0.75rem; }

  /* ── Indexes tab ── */
  .idx-header-row, .idx-data-row {
    display: grid;
    grid-template-columns: minmax(180px, 2fr) minmax(100px, 1fr) 80px 80px 120px;
    align-items: center;
    padding: 0.5rem 1.25rem;
    min-width: 580px;
  }

  .idx-header-row {
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
  }

  .idx-data-row {
    border-bottom: 1px solid var(--border);
    transition: background 0.1s;
  }

  .idx-data-row:last-of-type { border-bottom: none; }
  .idx-data-row:hover { background: var(--surface-subtle); }

  .idx-data-row--unused {
    background: color-mix(in oklab, var(--warning) 4%, var(--surface));
  }

  .idx-name {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--dv-index);
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .table-ref {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--dv-table);
  }

  .scan-zero {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--warning);
    font-weight: 600;
  }

  .scan-val {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .idx-flags { display: flex; gap: 4px; flex-wrap: wrap; align-items: center; }

  .flag-chip {
    display: inline-flex;
    align-items: center;
    padding: 1px 7px;
    border-radius: 999px;
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    border: 1px solid;
  }

  .flag-chip--pk {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
  }

  .flag-chip--unique {
    background: var(--info-subtle);
    border-color: var(--info-border);
    color: var(--info);
  }

  .flag-chip--unused {
    background: var(--warning-subtle);
    border-color: var(--warning-border);
    color: var(--warning);
  }

  /* ── Bloat tab ── */
  .bloat-header-row, .bloat-data-row {
    display: grid;
    grid-template-columns: minmax(160px, 1.5fr) 160px 90px 90px 90px;
    align-items: center;
    padding: 0.5rem 1.25rem;
    min-width: 580px;
  }

  .bloat-header-row {
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
  }

  .bloat-data-row {
    border-bottom: 1px solid var(--border);
    transition: background 0.1s;
  }

  .bloat-data-row:last-of-type { border-bottom: none; }
  .bloat-data-row:hover { background: var(--surface-subtle); }

  .bloat-row--high { background: color-mix(in oklab, var(--warning) 4%, var(--surface)); }

  .bloat-bar-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
    justify-content: flex-end;
  }

  .bloat-bar {
    width: 80px;
    height: 6px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    overflow: hidden;
    flex-shrink: 0;
  }

  .bloat-bar-fill {
    height: 100%;
    border-radius: 999px;
    transition: width 0.4s ease;
  }

  .bloat-pct {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    font-weight: 600;
    min-width: 42px;
    text-align: right;
  }

  .bloat-label-chip {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 1px 8px;
    border-radius: 3px;
    background: color-mix(in oklab, var(--blc) 12%, transparent);
    border: 1px solid color-mix(in oklab, var(--blc) 28%, transparent);
    color: var(--blc);
    text-transform: capitalize;
  }

  /* ── Panel footer ── */
  .panel-footer {
    padding: 0.625rem 1.25rem;
    background: var(--surface-subtle);
    border-top: 1px solid var(--border);
  }

  .panel-footer__text {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  .panel-footer__text code {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    background: rgba(0,0,0,0.08);
    padding: 1px 4px;
    border-radius: 2px;
  }

  /* ── Notices ── */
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

  .notice--info {
    background: color-mix(in oklab, var(--info) 7%, var(--surface));
    border-color: var(--info-border);
    color: var(--info);
  }

  .notice svg { flex-shrink: 0; margin-top: 2px; }

  .notice__title {
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
  }

  .notice__sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  .notice__sub code {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    background: rgba(0,0,0,0.08);
    padding: 1px 4px;
    border-radius: 2px;
  }

  /* ── Skeleton ── */
  .skeleton-list { display: flex; flex-direction: column; }

  .skeleton-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 2rem;
    padding: 0.875rem 1.25rem;
    border-bottom: 1px solid var(--border);
    animation: skeleton-pulse 1.4s ease-in-out infinite;
  }

  @keyframes skeleton-pulse {
    0%, 100% { opacity: 1; }
    50%       { opacity: 0.5; }
  }

  /* ── Empty block ── */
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
    .sys-page { padding: 1rem; }
    .tab-bar { flex-direction: column; align-items: flex-start; }
    .tab-controls { flex-wrap: wrap; }
    .table-header-row, .table-data-row,
    .idx-header-row, .idx-data-row,
    .bloat-header-row, .bloat-data-row { min-width: 520px; }
    .summary-row { gap: 0.375rem; }
    .panel { overflow-x: auto; }
  }
</style>