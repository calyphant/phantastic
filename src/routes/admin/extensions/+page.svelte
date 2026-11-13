<!-- src/routes/admin/extensions/+page.svelte -->
<script lang="ts">
  import { onMount } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import type { AdminExtensionsRecalculateResponse } from "#lib/api/index.ts";

  const api = createCalyphantApi({});

  // Note: Admin extensions page manages the platform catalogue — which extensions
  // are curated/available globally. It does NOT manage per-connection extensions
  // (that's done in the connection shell). This page is read-only catalogue reference
  // with rich metadata display.

  // Since the admin API doesn't expose a standalone catalogue endpoint independent of
  // a connection, we display a static curated catalogue with the known extension categories
  // and link operators to the per-connection extension management paths.

  const categories = [
    { id: "ai", label: "AI & ML", color: "var(--pulse)", icon: "🤖" },
    { id: "data_types", label: "Data Types", color: "var(--brand)", icon: "🗂️" },
    { id: "geospatial", label: "Geospatial", color: "var(--success)", icon: "🌍" },
    { id: "monitoring", label: "Monitoring", color: "var(--warning)", icon: "📊" },
    { id: "performance", label: "Performance", color: "var(--info)", icon: "⚡" },
    { id: "search", label: "Search", color: "var(--dv-column)", icon: "🔍" },
    { id: "security", label: "Security", color: "var(--error)", icon: "🔐" },
    { id: "time_series", label: "Time Series", color: "var(--dv-table)", icon: "📈" },
    { id: "utility", label: "Utility", color: "var(--text-muted)", icon: "🔧" },
  ] as const;

  // Known curated extensions in the platform
  const catalogue = [
    {
      name: "vector",
      display_name: "pgvector",
      category: "ai",
      description:
        "Store and search high-dimensional vector embeddings. Powers AI semantic search features.",
      requires_superuser: false,
      is_curated: true,
      docs_url: "https://github.com/pgvector/pgvector",
    },
    {
      name: "postgis",
      display_name: "PostGIS",
      category: "geospatial",
      description:
        "Add spatial data types, functions, and operators for geographic information systems.",
      requires_superuser: true,
      is_curated: true,
      docs_url: "https://postgis.net",
    },
    {
      name: "pg_stat_statements",
      display_name: "pg_stat_statements",
      category: "monitoring",
      description: "Track execution stats for SQL statements. Required for slow query analysis.",
      requires_superuser: true,
      is_curated: true,
      docs_url: "https://www.postgresql.org/docs/current/pgstatstatements.html",
    },
    {
      name: "uuid-ossp",
      display_name: "uuid-ossp",
      category: "utility",
      description: "Generate universally unique identifiers (UUIDs) using various algorithms.",
      requires_superuser: false,
      is_curated: true,
      docs_url: "https://www.postgresql.org/docs/current/uuid-ossp.html",
    },
    {
      name: "pg_trgm",
      display_name: "pg_trgm",
      category: "search",
      description:
        "Trigram-based similarity matching. Great for fuzzy string search and LIKE performance.",
      requires_superuser: false,
      is_curated: true,
      docs_url: "https://www.postgresql.org/docs/current/pgtrgm.html",
    },
    {
      name: "hstore",
      display_name: "hstore",
      category: "data_types",
      description: "Store sets of key-value pairs within a single PostgreSQL value.",
      requires_superuser: false,
      is_curated: true,
      docs_url: "https://www.postgresql.org/docs/current/hstore.html",
    },
    {
      name: "timescaledb",
      display_name: "TimescaleDB",
      category: "time_series",
      description:
        "Time-series SQL engine built on PostgreSQL. Handles billions of rows efficiently.",
      requires_superuser: true,
      is_curated: true,
      docs_url: "https://docs.timescale.com",
    },
    {
      name: "pgcrypto",
      display_name: "pgcrypto",
      category: "security",
      description: "Cryptographic functions: hashing, encryption, random data generation.",
      requires_superuser: false,
      is_curated: true,
      docs_url: "https://www.postgresql.org/docs/current/pgcrypto.html",
    },
    {
      name: "pg_partman",
      display_name: "pg_partman",
      category: "performance",
      description: "Partition management extension. Automates partition creation and maintenance.",
      requires_superuser: false,
      is_curated: true,
      docs_url: "https://github.com/pgpartman/pg_partman",
    },
    {
      name: "citext",
      display_name: "citext",
      category: "data_types",
      description: "Case-insensitive text type. No more LOWER() everywhere.",
      requires_superuser: false,
      is_curated: true,
      docs_url: "https://www.postgresql.org/docs/current/citext.html",
    },
    {
      name: "bloom",
      display_name: "bloom",
      category: "performance",
      description:
        "Bloom filter index access method. Smaller indexes for multi-column equality queries.",
      requires_superuser: false,
      is_curated: false,
      docs_url: "https://www.postgresql.org/docs/current/bloom.html",
    },
    {
      name: "tablefunc",
      display_name: "tablefunc",
      category: "utility",
      description: "Functions for crosstab (pivot) queries and other table-returning functions.",
      requires_superuser: false,
      is_curated: true,
      docs_url: "https://www.postgresql.org/docs/current/tablefunc.html",
    },
  ];

  let selectedCategory = $state<string>("all");
  let search = $state("");

  const filtered = $derived(
    catalogue.filter((ext) => {
      const matchCat = selectedCategory === "all" || ext.category === selectedCategory;
      const matchSearch =
        !search ||
        ext.name.includes(search.toLowerCase()) ||
        ext.display_name.toLowerCase().includes(search.toLowerCase()) ||
        ext.description.toLowerCase().includes(search.toLowerCase());
      return matchCat && matchSearch;
    })
  );

  function catColor(category: string) {
    return categories.find((c) => c.id === category)?.color ?? "var(--text-muted)";
  }

  function catLabel(category: string) {
    return categories.find((c) => c.id === category)?.label ?? category;
  }

  let statsSummary = $state<{ users: number; connections: number } | null>(null);
  let statsError = $state("");
  let forceRefreshExternal = $state(false);
  let recalculating = $state(false);
  let recalcError = $state("");
  let recalcResult = $state<AdminExtensionsRecalculateResponse | null>(null);

  async function loadAdminStatsSummary() {
    const res = await api.platform.admin.stats();
    if (res.ok) {
      statsSummary = {
        users: res.data.users.total,
        connections: res.data.connections,
      };
      return;
    }
    statsError = res.error.error;
  }

  onMount(() => {
    loadAdminStatsSummary();
  });

  async function recalculateCatalogue() {
    recalculating = true;
    recalcError = "";
    const res = await api.platform.admin.recalculateExtensionsCatalogue({
      force_refresh_external: forceRefreshExternal,
    });
    if (res.ok) {
      recalcResult = res.data;
      recalculating = false;
      return;
    }
    const detail =
      typeof res.error.detail === "string"
        ? res.error.detail
        : res.error.detail != null
          ? JSON.stringify(res.error.detail)
          : "";
    recalcError = detail || res.error.error || "Recalculation failed.";
    recalcResult = null;
    recalculating = false;
    return;
  }
</script>

<svelte:head>
  <title>Extensions — Admin</title>
</svelte:head>

<div class="page">
  <header class="page-header">
    <div>
      <h1 class="page-title">Extension Catalogue</h1>
      <p class="page-sub">
        Curated PostgreSQL extensions available across the platform. Operators install these
        per-connection.
      </p>
      {#if statsSummary}
        <p class="page-sub page-sub--meta">
          Platform footprint: {statsSummary.connections} connection(s) across {statsSummary.users}
          user(s).
        </p>
      {:else if statsError}
        <p class="page-sub page-sub--meta">Live platform summary unavailable: {statsError}</p>
      {/if}
    </div>
  </header>

  <section class="action-card">
    <div>
      <h2 class="action-card__title">Recalculate extension catalogue</h2>
      <p class="action-card__sub">
        Sync curated metadata without restarting services. Use external refresh only when operators
        explicitly want provider metadata re-fetch.
      </p>
    </div>
    <div class="action-card__controls">
      <label class="refresh-toggle">
        <input type="checkbox" bind:checked={forceRefreshExternal} />
        <span>Force external metadata refresh</span>
      </label>
      <button class="btn-recalc" onclick={recalculateCatalogue} type="button" disabled={recalculating}>
        {#if recalculating}
          Recalculating…
        {:else}
          Recalculate now
        {/if}
      </button>
    </div>
    {#if recalcError}
      <p class="action-card__error">{recalcError}</p>
    {:else if recalcResult}
      <p class="action-card__ok">
        Seeded now: <strong>{recalcResult.seeded_now}</strong> · Total entries:
        <strong>{recalcResult.total_entries}</strong> · Refreshed:
        <strong>{recalcResult.refreshed}</strong> · External mode:
        <strong>{recalcResult.force_refresh_external ? "on" : "off"}</strong>
      </p>
    {/if}
  </section>

  <!-- Search + Category filter -->
  <div class="toolbar">
    <div class="search-wrap">
      <svg class="search-icon" width="15" height="15" viewBox="0 0 15 15" fill="none">
        <circle cx="6.5" cy="6.5" r="5" stroke="currentColor" stroke-width="1.3" />
        <path d="M10.5 10.5l3 3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
      </svg>
      <input
        class="input search-input"
        type="search"
        placeholder="Search extensions..."
        bind:value={search}
      />
    </div>

    <div class="cat-tabs">
      <button
        class="cat-tab {selectedCategory === 'all' ? 'cat-tab--active' : ''}"
        onclick={() => (selectedCategory = "all")}
        type="button">All ({catalogue.length})</button
      >
      {#each categories as cat (cat.id)}
        {@const count = catalogue.filter((e) => e.category === cat.id).length}
        {#if count > 0}
          <button
            class="cat-tab {selectedCategory === cat.id ? 'cat-tab--active' : ''}"
            onclick={() => (selectedCategory = cat.id)}
            type="button"
            style={selectedCategory === cat.id
              ? `color:${cat.color};border-color:${cat.color}`
              : ""}
          >
            {cat.icon}
            {cat.label} ({count})
          </button>
        {/if}
      {/each}
    </div>
  </div>

  <!-- Extension grid -->
  {#if filtered.length === 0}
    <div class="empty-state">
      <p>No extensions match your search.</p>
    </div>
  {:else}
    <div class="ext-grid">
      {#each filtered as ext (ext.name)}
        {@const color = catColor(ext.category)}
        <div class="ext-card">
          <div class="ext-card__head">
            <div class="ext-name-wrap">
              <code class="ext-name">{ext.name}</code>
              {#if ext.is_curated}
                <span class="curated-badge" title="Calyphant curated">✓ Curated</span>
              {/if}
            </div>
            <span
              class="cat-pill"
              style="color:{color};background:color-mix(in oklab,{color} 12%,transparent);border-color:color-mix(in oklab,{color} 30%,transparent)"
            >
              {catLabel(ext.category)}
            </span>
          </div>

          <p class="ext-desc">{ext.description}</p>

          <div class="ext-footer">
            {#if ext.requires_superuser}
              <span class="badge badge-warning" title="Needs superuser role">Superuser</span>
            {:else}
              <span class="badge badge-neutral">Standard</span>
            {/if}

            {#if ext.docs_url}
              <a href={ext.docs_url} target="_blank" rel="noopener" class="docs-link"> Docs → </a>
            {/if}
          </div>
        </div>
      {/each}
    </div>
  {/if}

  <div class="info-banner">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.2" />
      <path d="M8 7v5M8 5.5V4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
    </svg>
    <span
      >Extension installation is managed <strong>per connection</strong>, not globally. To enable or
      disable an extension, go to the connection's Extensions tab.</span
    >
  </div>
</div>

<style>
  .page {
    padding: 2rem;
    max-width: 1100px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  .page-title {
    font-size: 1.5rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 4px;
  }
  .page-sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
  }
  .page-sub--meta {
    margin-top: 0.25rem;
    font-size: 0.8125rem;
  }

  .toolbar {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .action-card {
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    padding: 0.9rem 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .action-card__title {
    margin: 0 0 0.2rem;
    font-size: 0.95rem;
    font-weight: 650;
    color: var(--text-primary);
  }
  .action-card__sub {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.8125rem;
  }
  .action-card__controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    flex-wrap: wrap;
  }
  .refresh-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--text-secondary);
    font-size: 0.8125rem;
  }
  .btn-recalc {
    border: 1px solid var(--border-strong);
    background: color-mix(in oklab, var(--brand) 12%, var(--surface));
    color: var(--text-primary);
    border-radius: var(--radius-md);
    padding: 0.35rem 0.7rem;
    font-size: 0.8rem;
    font-weight: 600;
    cursor: pointer;
  }
  .btn-recalc:disabled {
    opacity: 0.65;
    cursor: progress;
  }
  .action-card__ok {
    margin: 0;
    font-size: 0.78rem;
    color: var(--success);
  }
  .action-card__error {
    margin: 0;
    font-size: 0.78rem;
    color: var(--error);
  }

  .search-wrap {
    position: relative;
    max-width: 360px;
  }

  .search-icon {
    position: absolute;
    left: 10px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--text-muted);
    pointer-events: none;
  }

  .search-input {
    padding-left: 32px;
  }

  .cat-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .cat-tab {
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 500;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    cursor: pointer;
    transition: all 0.12s;
    white-space: nowrap;
  }

  .cat-tab:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }
  .cat-tab--active {
    background: var(--surface-subtle);
    font-weight: 600;
  }

  .ext-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 1rem;
  }

  .ext-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    transition:
      box-shadow 0.15s,
      border-color 0.15s;
  }

  .ext-card:hover {
    box-shadow: var(--shadow-md);
    border-color: var(--border-strong);
  }

  .ext-card__head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .ext-name-wrap {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .ext-name {
    font-family: var(--font-mono);
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .curated-badge {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--success);
  }

  .cat-pill {
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .ext-desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
    margin: 0;
    flex: 1;
  }

  .ext-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-top: auto;
  }

  .docs-link {
    font-size: 0.75rem;
    color: var(--brand);
    text-decoration: none;
    font-weight: 500;
    transition: color 0.12s;
  }

  .docs-link:hover {
    color: var(--brand-hover);
  }

  .info-banner {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 0.875rem 1rem;
    background: var(--info-subtle);
    border: 1px solid var(--info-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .info-banner svg {
    flex-shrink: 0;
    color: var(--info);
    margin-top: 1px;
  }

  .empty-state {
    padding: 3rem;
    text-align: center;
    color: var(--text-muted);
    font-size: 0.875rem;
  }

  @media (max-width: 900px) {
    .ext-grid {
      grid-template-columns: repeat(2, 1fr);
    }
  }
  @media (max-width: 600px) {
    .page {
      padding: 1rem;
    }
    .ext-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
