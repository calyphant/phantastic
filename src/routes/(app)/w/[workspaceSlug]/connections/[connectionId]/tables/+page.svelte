<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount, untrack } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import { schemaEpoch } from "$lib/stores/schema-epoch.svelte";
  import type { TableSummary } from "$lib/api";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);

  // A migration applying/rolling back bumps this counter — refetch tables when it changes.
  // invalidate("app:connection") alone doesn't reach this page: it has no +page.ts/depends()
  // of its own, so it never re-subscribes to $page.data once mounted.
  let lastSchemaDirty = untrack(() => schemaEpoch.dirtyFor(connId));
  $effect(() => {
    const dirty = schemaEpoch.dirtyFor(connId);
    if (dirty === lastSchemaDirty) return;
    lastSchemaDirty = dirty;
    void load();
  });

  let tables = $state<TableSummary[]>([]);
  let loading = $state(true);
  let search = $state("");
  let sortBy = $state<"name" | "rows" | "size">("rows");
  let sortDir = $state<"asc" | "desc">("desc");
  const initialSchemaName = $page.url.searchParams.get("schema") ?? "public";
  let schemaName = $state(initialSchemaName);
  let availableSchemas = $state<string[]>([initialSchemaName]);

  function scopedToast(status: number | undefined, fallbackTitle: string, fallbackMessage?: string) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  async function load() {
    loading = true;
    try {
      const result = await api.engine.tables.listTables(connId, { schema_name: schemaName });
      if (result.ok) {
        tables = result.data.tables ?? [];
      } else {
        scopedToast(result.meta.status, "Couldn't load tables", result.error.error ?? "Try again.");
      }
    } catch {
      toast.error("Network error loading tables");
    } finally {
      loading = false;
    }
  }

  async function loadSchemas() {
    try {
      const result = await api.engine.schema.schemas(connId);
      if (result.ok && result.data.schemas.length) {
        availableSchemas = result.data.schemas;
        if (!availableSchemas.includes(schemaName)) {
          schemaName = availableSchemas[0];
        }
      }
    } catch {
      // fall back to whatever schemaName is already set — non-fatal
    }
  }

  function changeSchema(name: string) {
    if (name === schemaName) return;
    schemaName = name;
    const url = new URL($page.url);
    url.searchParams.set("schema", name);
    goto(url, { replaceState: true, keepFocus: true, noScroll: true });
    load();
  }

  function parseBytes(sizeStr: string): number {
    if (!sizeStr) return 0;
    const num = parseFloat(sizeStr);
    const unit = sizeStr.toLowerCase();
    if (unit.includes("gb")) return num * 1024 * 1024 * 1024;
    if (unit.includes("mb")) return num * 1024 * 1024;
    if (unit.includes("kb")) return num * 1024;
    return num;
  }

  const filtered = $derived(() => {
    let list = [...tables];
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((t) => t.table_name.toLowerCase().includes(q));
    }
    list.sort((a, b) => {
      let cmp = 0;
      if (sortBy === "name") cmp = a.table_name.localeCompare(b.table_name);
      else if (sortBy === "rows") cmp = a.row_estimate - b.row_estimate;
      else if (sortBy === "size") cmp = parseBytes(a.size) - parseBytes(b.size);
      return sortDir === "asc" ? cmp : -cmp;
    });
    return list;
  });

  function toggleSort(col: typeof sortBy) {
    if (sortBy === col) sortDir = sortDir === "asc" ? "desc" : "asc";
    else { sortBy = col; sortDir = "desc"; }
  }

  function fmtRows(n: number): string {
    if (n < 0) return "—";
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(0)}k`;
    return n.toString();
  }

  function tableTypeColor(type: string): string {
    if (type?.includes("VIEW")) return "var(--dv-column)";
    return "var(--dv-table)";
  }

  function tableTypeLabel(type: string): string {
    if (type === "VIEW") return "View";
    if (type === "BASE TABLE") return "Table";
    return type ?? "Table";
  }

  // Bar width for row count visualization
  const maxRows = $derived(() => Math.max(...tables.map((t) => t.row_estimate), 1));

  onMount(() => {
    loadSchemas();
    load();
  });
</script>

<svelte:head>
  <title>Tables — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="tables-page">
  <!-- Header -->
  <div class="page-header">
    <div class="page-header__left">
      <div class="page-icon">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <rect x="1.5" y="1.5" width="17" height="17" rx="2" stroke="var(--dv-table)" stroke-width="1.4"/>
          <path d="M1.5 7h17M7 7v11" stroke="var(--dv-table)" stroke-width="1.4"/>
        </svg>
      </div>
      <div>
        <h1 class="page-title">Tables</h1>
        <p class="page-sub">
          {#if loading}
            Loading…
          {:else}
            {tables.length} table{tables.length !== 1 ? "s" : ""} in <span class="schema-chip">{schemaName}</span>
          {/if}
        </p>
      </div>
    </div>

    <div class="page-header__actions">
      <!-- Schema switcher -->
      <select
        class="schema-select"
        value={schemaName}
        onchange={(e) => changeSchema((e.currentTarget as HTMLSelectElement).value)}
      >
        {#each availableSchemas as s (s)}
          <option value={s}>{s}</option>
        {/each}
      </select>

      <button class="icon-btn" onclick={load} title="Refresh" disabled={loading}>
        <svg width="15" height="15" viewBox="0 0 15 15" fill="none" class:spinning={loading}>
          <path d="M13 7.5A5.5 5.5 0 1 1 7.5 2M13 2v3.5H9.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
    </div>
  </div>

  <!-- Search + sort -->
  <div class="toolbar">
    <div class="search-wrap">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="search-icon">
        <circle cx="6" cy="6" r="4" stroke="currentColor" stroke-width="1.2"/>
        <path d="M10 10l2.5 2.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
      </svg>
      <input
        type="text"
        bind:value={search}
        placeholder="Filter tables…"
        class="search-input"
      />
      {#if search}
        <button class="search-clear" aria-label="Clear search" onclick={() => (search = "")}>
          <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
            <path d="M2 2l7 7M9 2L2 9" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
        </button>
      {/if}
    </div>

    <div class="sort-group">
      <span class="sort-label">Sort:</span>
      {#each [{ id: "rows" as const, label: "Rows" }, { id: "size" as const, label: "Size" }, { id: "name" as const, label: "Name" }] as s (s.id)}
        <button
          class="sort-btn {sortBy === s.id ? 'sort-btn--active' : ''}"
          onclick={() => toggleSort(s.id)}
        >
          {s.label}
          {#if sortBy === s.id}
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
              <path d={sortDir === "desc" ? "M2 3.5l3 3 3-3" : "M2 6.5l3-3 3 3"} stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          {/if}
        </button>
      {/each}
    </div>
  </div>

  <!-- Table list -->
  {#if loading}
    <div class="table-grid">
      {#each { length: 8 } as _, i (i)}
        <div class="table-card table-card--skeleton">
          <div class="skeleton" style="width: 60%; height: 14px; border-radius: 4px;"></div>
          <div class="skeleton" style="width: 40%; height: 11px; border-radius: 3px; margin-top: 6px;"></div>
          <div class="skeleton" style="width: 100%; height: 4px; border-radius: 999px; margin-top: 14px;"></div>
        </div>
      {/each}
    </div>

  {:else if filtered().length === 0}
    <div class="empty-state">
      <div class="empty-icon">
        <svg width="44" height="44" viewBox="0 0 44 44" fill="none">
          <rect x="4" y="4" width="36" height="36" rx="4" stroke="var(--border-strong)" stroke-width="1.5"/>
          <path d="M4 14h36M14 14v26" stroke="var(--border-strong)" stroke-width="1.5"/>
          <circle cx="32" cy="32" r="8" fill="var(--surface)" stroke="var(--border-strong)" stroke-width="1.5"/>
          <path d="M29 32h6M32 29v6" stroke="var(--border-strong)" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
      </div>
      <h2 class="empty-title">
        {search ? `No tables match "${search}"` : `${schemaName} is... empty`}
      </h2>
      <p class="empty-sub">
        {search
          ? "Try a different search."
          : `Not a single table in sight. A blank canvas, if you're feeling generous — or just an empty schema, if you're not. Either way, this is where ${schemaName} starts becoming something.`}
      </p>
      {#if search}
        <button class="btn-ghost" onclick={() => (search = "")}>Clear search</button>
      {/if}
    </div>

  {:else}
    <div class="table-grid">
      {#each filtered() as table (table.table_name)}
        {@const rowPct = maxRows() > 0 ? (table.row_estimate / maxRows()) * 100 : 0}
        <a
          href="/w/{slug}/connections/{connId}/tables/{table.table_name}?schema={encodeURIComponent(schemaName)}"
          class="table-card"
        >
          <div class="table-card__header">
            <div class="table-type-dot" style="background: {tableTypeColor(table.table_type)}"></div>
            <span class="table-card__name">{table.table_name}</span>
            <span class="table-card__type">{tableTypeLabel(table.table_type)}</span>
          </div>

          <div class="table-card__stats">
            <div class="stat">
              <span class="stat__val">{fmtRows(table.row_estimate)}</span>
              <span class="stat__label">rows</span>
            </div>
            <div class="stat">
              <span class="stat__val">{table.size || "—"}</span>
              <span class="stat__label">size</span>
            </div>
            <div class="stat">
              <span class="stat__val">{table.column_count}</span>
              <span class="stat__label">cols</span>
            </div>
          </div>

          <!-- Row count bar -->
          {#if table.table_type !== "VIEW"}
            <div class="row-bar">
              <div class="row-bar__fill" style="width: {Math.max(rowPct, 2)}%; background: {tableTypeColor(table.table_type)}"></div>
            </div>
          {/if}

          <div class="table-card__footer">
            <div class="table-actions">
              <span class="table-action-hint">
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                  <rect x="0.5" y="0.5" width="10" height="10" rx="1" stroke="currentColor" stroke-width="0.9"/>
                  <path d="M0.5 4h10M4 4v6.5" stroke="currentColor" stroke-width="0.9"/>
                </svg>
                Edit rows
              </span>
              <span class="table-action-hint">
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                  <path d="M5.5 2v5.5M3 5l2.5 2.5L8 5" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
                  <path d="M1 9h9" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
                </svg>
                Export
              </span>
              <span class="table-action-hint">
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                  <circle cx="5.5" cy="5.5" r="4" stroke="currentColor" stroke-width="0.9"/>
                  <path d="M3.5 5.5l1.5 1.5L8 3.5" stroke="currentColor" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                Stream
              </span>
            </div>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="card-arrow">
              <path d="M3 7h8M7 3l4 4-4 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </div>
        </a>
      {/each}
    </div>

    <p class="list-footer">
      Showing {filtered().length} of {tables.length} tables · Row counts are estimates from PostgreSQL stats
    </p>
  {/if}
</div>

<style>
  .tables-page {
    max-width: 1200px;
    margin: 0 auto;
    padding: 1.5rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .page-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .page-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .page-icon {
    width: 42px;
    height: 42px;
    border-radius: 10px;
    background: color-mix(in oklab, var(--dv-table) 10%, var(--surface));
    border: 1px solid color-mix(in oklab, var(--dv-table) 20%, var(--border));
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .page-title {
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    letter-spacing: -0.02em;
  }

  .page-sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .schema-chip {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    background: var(--brand-subtle);
    color: var(--brand);
    border: 1px solid var(--brand-border);
    padding: 0 6px;
    border-radius: 4px;
  }

  .page-header__actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .schema-select {
    padding: 0.375rem 0.75rem;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    cursor: pointer;
    transition: border-color 0.15s;
  }
  .schema-select:focus { border-color: var(--brand); }

  .icon-btn {
    width: 32px;
    height: 32px;
    border-radius: var(--radius-md);
    background: var(--surface);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
    cursor: pointer;
    transition: color 0.15s, border-color 0.15s;
  }
  .icon-btn:hover:not(:disabled) { color: var(--text-primary); border-color: var(--border-strong); }
  .icon-btn:disabled { opacity: 0.5; cursor: not-allowed; }

  @keyframes spin { to { transform: rotate(360deg); } }
  .spinning { animation: spin 1s linear infinite; }

  /* Toolbar */
  .toolbar {
    display: flex;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .search-wrap {
    position: relative;
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 200px;
    max-width: 380px;
  }

  .search-icon {
    position: absolute;
    left: 10px;
    color: var(--text-muted);
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    padding: 0.5rem 2rem 0.5rem 2rem;
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    font-family: var(--font-sans);
    transition: border-color 0.15s;
  }
  .search-input:focus { border-color: var(--brand); }
  .search-input::placeholder { color: var(--text-muted); }

  .search-clear {
    position: absolute;
    right: 8px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    padding: 2px;
    display: flex;
    transition: color 0.12s;
  }
  .search-clear:hover { color: var(--text-primary); }

  .sort-group {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    flex-wrap: wrap;
  }

  .sort-label {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-weight: 500;
  }

  .sort-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0.3125rem 0.75rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: all 0.15s;
  }
  .sort-btn:hover { border-color: var(--border-strong); color: var(--text-primary); }
  .sort-btn--active { background: var(--brand-subtle); border-color: var(--brand-border); color: var(--brand); }

  /* Grid */
  .table-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 0.875rem;
  }

  .table-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.125rem;
    text-decoration: none;
    color: inherit;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    transition: border-color 0.15s, box-shadow 0.15s, transform 0.12s;
    cursor: pointer;
  }

  .table-card:hover {
    border-color: var(--border-strong);
    box-shadow: var(--shadow-md);
    transform: translateY(-1px);
  }

  .table-card--skeleton { pointer-events: none; }

  .table-card__header {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .table-type-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .table-card__name {
    font-family: var(--font-mono);
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 1;
  }

  .table-card__type {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 5px;
    border-radius: 3px;
    flex-shrink: 0;
  }

  .table-card__stats {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }

  .stat {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 0.5rem 0.25rem;
    gap: 2px;
    border-right: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .stat:last-child { border-right: none; }

  .stat__val {
    font-family: var(--font-mono);
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--text-primary);
    line-height: 1;
  }

  .stat__label {
    font-size: 0.5625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }

  /* Row count bar */
  .row-bar {
    height: 3px;
    background: var(--border);
    border-radius: 999px;
    overflow: hidden;
  }

  .row-bar__fill {
    height: 100%;
    border-radius: 999px;
    opacity: 0.6;
    transition: width 0.5s var(--ease-out);
  }

  .table-card__footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: auto;
  }

  .table-actions {
    display: flex;
    gap: 0.875rem;
  }

  .table-action-hint {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 0.6875rem;
    color: var(--text-muted);
    opacity: 0;
    transition: opacity 0.15s;
  }

  .table-card:hover .table-action-hint { opacity: 1; }

  .card-arrow {
    color: var(--text-muted);
    opacity: 0;
    transition: opacity 0.15s, transform 0.15s;
  }

  .table-card:hover .card-arrow {
    opacity: 1;
    transform: translateX(2px);
  }

  /* Skeleton */
  .skeleton {
    background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%);
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }

  @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

  /* Empty */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    padding: 4rem 2rem;
    text-align: center;
  }

  .empty-icon { opacity: 0.5; }

  .empty-title { font-size: 1.0625rem; font-weight: 600; color: var(--text-primary); margin: 0; }
  .empty-sub { font-size: 0.875rem; color: var(--text-muted); margin: 0; max-width: 34ch; }

  .btn-ghost {
    padding: 0.4375rem 1rem;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .list-footer {
    font-size: 0.75rem;
    color: var(--text-muted);
    text-align: center;
    margin: 0.5rem 0 0;
  }

  @media (max-width: 640px) {
    .tables-page { padding: 1rem 1rem 3rem; }
    .table-grid { grid-template-columns: 1fr; }
    .toolbar { flex-direction: column; align-items: flex-start; }
    .search-wrap { max-width: 100%; width: 100%; }
  }
</style>