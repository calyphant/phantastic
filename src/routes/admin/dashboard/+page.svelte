<!-- src/routes/admin/dashboard/+page.svelte -->
<script lang="ts">
  import { onMount } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";

  const api = createCalyphantApi({});

  type Stats = {
    users: {
      total: number;
      new_last_30_days: number;
      by_tier: Partial<Record<string, number>>;
    };
    connections: number;
    backups: number;
    migrations_applied: number;
  };

  let stats = $state<Stats | null>(null);
  let loading = $state(true);
  let error = $state("");

  const tiers = ["explorer", "builder", "team", "mega_team", "enterprise"] as const;
  const tierColors: Record<string, string> = {
    explorer: "var(--text-muted)",
    builder: "var(--brand)",
    team: "var(--success)",
    mega_team: "var(--pulse)",
    enterprise: "var(--warning)",
  };
  const tierLabels: Record<string, string> = {
    explorer: "Explorer",
    builder: "Builder",
    team: "Team",
    mega_team: "Mega Team",
    enterprise: "Enterprise",
  };

  onMount(async () => {
    const res = await api.platform.admin.stats();
    if (res.ok) {
      stats = res.data;
    } else {
      error = res.error.error;
    }
    loading = false;
  });

  function pct(val: number, total: number) {
    if (!total) return 0;
    return Math.round((val / total) * 100);
  }
</script>

<svelte:head>
  <title>Dashboard — Admin</title>
</svelte:head>

<div class="page">
  <header class="page-header">
    <div>
      <h1 class="page-title">Dashboard</h1>
      <p class="page-sub">Your platform at a glance.</p>
    </div>
    <time class="page-time">{new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</time>
  </header>

  {#if loading}
    <div class="grid-4">
      {#each Array(4) as _, i (i)}
        <div class="stat-card skeleton-card">
          <div class="skeleton" style="height:12px;width:60%;margin-bottom:12px;border-radius:4px"></div>
          <div class="skeleton" style="height:36px;width:80%;border-radius:6px"></div>
        </div>
      {/each}
    </div>
  {:else if error}
    <div class="error-state">
      <span class="dot dot-error"></span>
      Failed to load stats — {error}
    </div>
  {:else if stats}
    <!-- Top stats row -->
    <div class="grid-4">
      <div class="stat-card stat-card--primary">
        <div class="stat-card__label">Total Users</div>
        <div class="stat-card__value">{stats.users.total.toLocaleString()}</div>
        <div class="stat-card__sub">
          <span class="badge badge-success">+{stats.users.new_last_30_days}</span>
          last 30 days
        </div>
      </div>

      <div class="stat-card">
        <div class="stat-card__label">Connections</div>
        <div class="stat-card__value">{stats.connections.toLocaleString()}</div>
        <div class="stat-card__sub">Active database connections</div>
      </div>

      <div class="stat-card">
        <div class="stat-card__label">Backups</div>
        <div class="stat-card__value">{stats.backups.toLocaleString()}</div>
        <div class="stat-card__sub">All-time backup records</div>
      </div>

      <div class="stat-card">
        <div class="stat-card__label">Migrations Applied</div>
        <div class="stat-card__value">{stats.migrations_applied.toLocaleString()}</div>
        <div class="stat-card__sub">All-time migrations</div>
      </div>
    </div>

    <!-- Tier breakdown -->
    <div class="section">
      <h2 class="section-title">Users by Plan</h2>
      <div class="tier-grid">
        {#each tiers as tier (tier)}
          {@const count = stats.users.by_tier[tier] ?? 0}
          {@const p = pct(count, stats.users.total)}
          <div class="tier-card">
            <div class="tier-card__head">
              <span class="tier-dot" style="background:{tierColors[tier]}"></span>
              <span class="tier-card__name">{tierLabels[tier]}</span>
              <span class="tier-card__count">{count.toLocaleString()}</span>
            </div>
            <div class="tier-bar-track">
              <div
                class="tier-bar-fill"
                style="width:{p}%;background:{tierColors[tier]}"
              ></div>
            </div>
            <div class="tier-card__pct">{p}% of users</div>
          </div>
        {/each}
      </div>
    </div>

    <!-- Quick links -->
    <div class="section">
      <h2 class="section-title">Quick Actions</h2>
      <div class="quick-grid">
        <a href="/admin/users" class="quick-card">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
            <circle cx="8" cy="6" r="3" stroke="currentColor" stroke-width="1.4"/>
            <path d="M2 17c.5-3 2.8-5 6-5s5.5 2 6 5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
            <path d="M14 9l2 2 3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
          </svg>
          <span>Manage Users</span>
        </a>
        <a href="/admin/audit" class="quick-card">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
            <path d="M3 5h14M3 9h10M3 13h7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
            <circle cx="15" cy="14" r="3.5" stroke="currentColor" stroke-width="1.4"/>
            <path d="M17.5 16.5l1.5 1.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
          </svg>
          <span>View Audit Log</span>
        </a>
        <a href="/admin/flags" class="quick-card">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
            <path d="M4 3v14M4 3h12l-3 5 3 5H4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span>Feature Flags</span>
        </a>
        <a href="/admin/monitoring" class="quick-card">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
            <path d="M2 14l4-6 3 3 4-8 4 5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M2 17h16" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
          </svg>
          <span>System Health</span>
        </a>
      </div>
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
    gap: 2rem;
  }

  .page-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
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

  .page-time {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
    padding: 6px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    white-space: nowrap;
  }

  .grid-4 {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 1rem;
  }

  .stat-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    transition: box-shadow 0.15s;
  }

  .stat-card:hover {
    box-shadow: var(--shadow-md);
  }

  .stat-card--primary {
    background: color-mix(in oklab, var(--brand) 6%, var(--surface));
    border-color: var(--brand-border);
  }

  .stat-card__label {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
  }

  .stat-card__value {
    font-size: 2rem;
    font-weight: 700;
    font-family: var(--font-mono);
    color: var(--text-primary);
    line-height: 1;
  }

  .stat-card__sub {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .skeleton-card { opacity: 0.6; }

  .error-state {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.875rem;
    color: var(--error);
    padding: 1rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
  }

  .section {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .section-title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-secondary);
    margin: 0;
  }

  .tier-grid {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 0.75rem;
  }

  .tier-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .tier-card__head {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .tier-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .tier-card__name {
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    flex: 1;
  }

  .tier-card__count {
    font-size: 0.875rem;
    font-weight: 700;
    font-family: var(--font-mono);
    color: var(--text-primary);
  }

  .tier-bar-track {
    height: 4px;
    background: var(--border);
    border-radius: 999px;
    overflow: hidden;
  }

  .tier-bar-fill {
    height: 100%;
    border-radius: 999px;
    transition: width 0.6s var(--ease-out);
  }

  .tier-card__pct {
    font-size: 0.625rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }

  .quick-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 0.75rem;
  }

  .quick-card {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 1rem 1.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    text-decoration: none;
    color: var(--text-secondary);
    font-size: 0.8125rem;
    font-weight: 500;
    transition: all 0.15s;
  }

  .quick-card:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
    border-color: var(--border-strong);
    transform: translateY(-1px);
    box-shadow: var(--shadow-sm);
    text-decoration: none;
  }

  @media (max-width: 900px) {
    .grid-4 { grid-template-columns: repeat(2, 1fr); }
    .tier-grid { grid-template-columns: repeat(2, 1fr); }
    .quick-grid { grid-template-columns: repeat(2, 1fr); }
  }

  @media (max-width: 600px) {
    .page { padding: 1rem; }
    .grid-4 { grid-template-columns: 1fr; }
    .tier-grid { grid-template-columns: 1fr 1fr; }
    .quick-grid { grid-template-columns: 1fr 1fr; }
    .stat-card__value { font-size: 1.5rem; }
  }
</style>