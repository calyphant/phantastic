<!-- src/routes/admin/users/+page.svelte -->
<script lang="ts">
  import { onMount } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import type { Tier } from "#lib/api/index.ts";

  const api = createCalyphantApi({});

  type AdminUser = {
    id: string;
    email: string;
    full_name: string | null;
    tier: Tier;
    is_active: boolean;
    is_verified: boolean;
    is_superadmin: boolean;
    created_at: string;
  };

  let users = $state<AdminUser[]>([]);
  let total = $state(0);
  let loading = $state(true);
  let error = $state("");

  let search = $state("");
  let tierFilter = $state<Tier | "">("");
  let activeFilter = $state<"all" | "active" | "inactive">("all");
  let limit = $state(25);
  let offset = $state(0);
  let searching = $state(false);

  const tiers: Tier[] = ["explorer", "builder", "team", "mega_team", "enterprise"];

  const tierColors: Record<Tier, string> = {
    explorer: "var(--text-muted)",
    builder: "var(--brand)",
    team: "var(--success)",
    mega_team: "var(--pulse)",
    enterprise: "var(--warning)",
  };

  async function load() {
    searching = true;
    const res = await api.platform.admin.users({
      search: search || undefined,
      tier: tierFilter || undefined,
      is_active: activeFilter === "all" ? undefined : activeFilter === "active",
      limit,
      offset,
    });
    if (res.ok) {
      users = res.data.users;
      total = res.data.total;
      error = "";
    } else {
      error = res.error.error;
    }
    loading = false;
    searching = false;
  }

  onMount(load);

  function handleSearch() { offset = 0; load(); }
  function handleClear() {
    search = "";
    tierFilter = "";
    activeFilter = "all";
    offset = 0;
    load();
  }

  function formatDate(iso: string) {
    return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  function hasFilters() {
    return search || tierFilter || activeFilter !== "all";
  }
</script>

<svelte:head>
  <title>Users — Admin</title>
</svelte:head>

<div class="page">
  <header class="page-header">
    <div>
      <h1 class="page-title">Users</h1>
      <p class="page-sub">Search and manage platform accounts.</p>
    </div>
    {#if total > 0}
      <span class="total-badge">{total.toLocaleString()} total</span>
    {/if}
  </header>

  <!-- Filters -->
  <div class="filter-bar">
    <div class="filter-search">
      <svg class="search-icon" width="15" height="15" viewBox="0 0 15 15" fill="none">
        <circle cx="6.5" cy="6.5" r="5" stroke="currentColor" stroke-width="1.3"/>
        <path d="M10.5 10.5l3 3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
      </svg>
      <input
        class="input search-input"
        type="search"
        placeholder="Search email or name..."
        bind:value={search}
        onkeydown={(e) => e.key === "Enter" && handleSearch()}
      />
    </div>

    <select class="input filter-select" bind:value={tierFilter} onchange={() => handleSearch()}>
      <option value="">All plans</option>
      {#each tiers as t (t)}
        <option value={t}>{t.charAt(0).toUpperCase() + t.slice(1).replace("_", " ")}</option>
      {/each}
    </select>

    <div class="status-tabs">
      {#each (["all", "active", "inactive"] as const) as opt (opt)}
        <button
          class="status-tab {activeFilter === opt ? 'status-tab--active' : ''}"
          onclick={() => { activeFilter = opt; handleSearch(); }}
          type="button"
        >{opt.charAt(0).toUpperCase() + opt.slice(1)}</button>
      {/each}
    </div>

    <div class="filter-actions">
      <button class="btn btn-primary btn-sm" onclick={handleSearch} disabled={searching} type="button">
        {searching ? "Searching…" : "Search"}
      </button>
      {#if hasFilters()}
        <button class="btn btn-ghost btn-sm" onclick={handleClear} type="button">Clear</button>
      {/if}
    </div>
  </div>

  {#if loading}
    <div class="user-table">
      {#each Array(8) as _, i (i)}
        <div class="user-row user-row--skeleton">
          <div class="skeleton" style="height:32px;width:32px;border-radius:50%;flex-shrink:0"></div>
          <div style="flex:1;display:flex;flex-direction:column;gap:6px">
            <div class="skeleton" style="height:10px;width:40%;border-radius:4px"></div>
            <div class="skeleton" style="height:8px;width:25%;border-radius:4px"></div>
          </div>
          <div class="skeleton" style="height:20px;width:60px;border-radius:999px"></div>
          <div class="skeleton" style="height:20px;width:50px;border-radius:999px"></div>
        </div>
      {/each}
    </div>
  {:else if error}
    <div class="error-banner">{error}</div>
  {:else if users.length === 0}
    <div class="empty-state">
      <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
        <circle cx="18" cy="14" r="6" stroke="currentColor" stroke-width="1.5"/>
        <path d="M5 35c1-6 6-10 13-10s12 4 13 10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
      </svg>
      <p>No users match your filters.</p>
    </div>
  {:else}
    <div class="user-table">
      <div class="table-head">
        <span>User</span>
        <span>Plan</span>
        <span>Status</span>
        <span>Joined</span>
        <span></span>
      </div>
      {#each users as user (user.id)}
        <div class="user-row">
          <div class="user-identity">
            <div class="user-avatar" style="background:color-mix(in oklab,{tierColors[user.tier]} 20%,var(--surface-subtle))">
              {(user.full_name || user.email)[0].toUpperCase()}
            </div>
            <div class="user-info">
              <div class="user-name">
                {user.full_name || "—"}
                {#if user.is_superadmin}
                  <span class="super-badge">SUPER</span>
                {/if}
              </div>
              <div class="user-email">{user.email}</div>
            </div>
          </div>

          <div class="user-tier" style="color:{tierColors[user.tier]}">
            <span class="tier-dot" style="background:{tierColors[user.tier]}"></span>
            {user.tier.replace("_", " ")}
          </div>

          <div class="user-status">
            {#if !user.is_active}
              <span class="badge badge-error">Banned</span>
            {:else if !user.is_verified}
              <span class="badge badge-warning">Unverified</span>
            {:else}
              <span class="badge badge-success">Active</span>
            {/if}
          </div>

          <div class="user-date">{formatDate(user.created_at)}</div>

          <div class="user-actions">
            <a href="/admin/users/{user.id}" class="btn btn-secondary btn-sm">
              Manage →
            </a>
          </div>
        </div>
      {/each}
    </div>

    <!-- Pagination -->
    <div class="pagination">
      <button
        class="btn btn-secondary btn-sm"
        onclick={() => { offset = Math.max(0, offset - limit); load(); }}
        disabled={offset === 0 || searching}
        type="button"
      >← Prev</button>
      <span class="pagination__info">
        {offset + 1}–{Math.min(offset + users.length, total)} of {total.toLocaleString()}
      </span>
      <button
        class="btn btn-secondary btn-sm"
        onclick={() => { offset += limit; load(); }}
        disabled={offset + users.length >= total || searching}
        type="button"
      >Next →</button>
    </div>
  {/if}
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

  .page-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }

  .page-title { font-size: 1.5rem; font-weight: 700; color: var(--text-primary); margin: 0 0 4px; }
  .page-sub { font-size: 0.875rem; color: var(--text-muted); margin: 0; }

  .total-badge {
    font-size: 0.75rem;
    font-family: var(--font-mono);
    font-weight: 600;
    padding: 4px 10px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 999px;
    color: var(--text-secondary);
    white-space: nowrap;
    align-self: flex-start;
  }

  .filter-bar {
    display: flex;
    gap: 0.75rem;
    flex-wrap: wrap;
    align-items: center;
    padding: 1rem 1.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .filter-search {
    position: relative;
    flex: 1;
    min-width: 200px;
  }

  .search-icon {
    position: absolute;
    left: 10px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--text-muted);
    pointer-events: none;
  }

  .search-input { padding-left: 32px; }

  .filter-select {
    min-width: 130px;
    height: 34px;
  }

  .status-tabs { display: flex; gap: 0; }

  .status-tab {
    padding: 5px 12px;
    font-size: 0.75rem;
    font-weight: 500;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-muted);
    cursor: pointer;
    transition: all 0.12s;
  }

  .status-tab:first-child { border-radius: var(--radius-md) 0 0 var(--radius-md); }
  .status-tab:last-child { border-radius: 0 var(--radius-md) var(--radius-md) 0; border-left: none; }
  .status-tab:not(:first-child):not(:last-child) { border-left: none; }

  .status-tab--active {
    background: var(--surface);
    color: var(--text-primary);
    font-weight: 600;
    box-shadow: inset 0 0 0 1px var(--border-strong);
  }

  .filter-actions { display: flex; gap: 6px; }

  .user-table {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .table-head {
    display: grid;
    grid-template-columns: 1fr 110px 100px 110px 90px;
    gap: 0;
    padding: 0.5rem 1.25rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--text-muted);
  }

  .user-row {
    display: grid;
    grid-template-columns: 1fr 110px 100px 110px 90px;
    gap: 0;
    padding: 0.875rem 1.25rem;
    align-items: center;
    border-bottom: 1px solid var(--border);
    transition: background 0.1s;
  }

  .user-row:last-child { border-bottom: none; }
  .user-row:hover { background: var(--surface-subtle); }

  .user-row--skeleton {
    display: flex;
    gap: 1rem;
    align-items: center;
    opacity: 0.5;
  }

  .user-identity { display: flex; align-items: center; gap: 0.75rem; min-width: 0; }

  .user-avatar {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--text-primary);
    flex-shrink: 0;
  }

  .user-info { min-width: 0; }

  .user-name {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--text-primary);
    display: flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .user-email {
    font-size: 0.75rem;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .super-badge {
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    color: var(--error);
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    padding: 1px 4px;
    border-radius: 3px;
  }

  .user-tier {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
    font-weight: 500;
    text-transform: capitalize;
  }

  .tier-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .user-date { font-size: 0.75rem; color: var(--text-muted); }

  .user-actions { display: flex; justify-content: flex-end; }

  .pagination {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 1rem;
  }

  .pagination__info { font-size: 0.8125rem; color: var(--text-muted); }

  .error-banner {
    padding: 1rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    color: var(--error);
    font-size: 0.875rem;
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 4rem;
    color: var(--text-muted);
    text-align: center;
    font-size: 0.875rem;
  }

  @media (max-width: 768px) {
    .page { padding: 1rem; }
    .table-head { display: none; }
    .user-row { grid-template-columns: 1fr auto; gap: 0.5rem; }
    .user-tier, .user-date { display: none; }
  }
</style>