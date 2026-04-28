<style>
  .overview-page {
    max-width: 960px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1.75rem;
  }

  .overview-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .overview-header__left {
    display: flex;
    align-items: center;
    gap: 1rem;
  }

  .overview-ws-icon {
    width: 52px;
    height: 52px;
    border-radius: 13px;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-mono);
    font-size: 1.25rem;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    box-shadow: var(--shadow-sm);
  }

  .overview-title {
    font-family: var(--font-mono);
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.025em;
    margin: 0 0 4px;
  }

  .overview-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8125rem;
  }

  .overview-tier {
    font-weight: 500;
    text-transform: capitalize;
  }
  .meta-sep {
    color: var(--text-muted);
    opacity: 0.5;
  }
  .overview-role {
    color: var(--text-secondary);
  }
  .overview-subdomain {
    color: var(--brand);
    text-decoration: none;
    font-size: 0.75rem;
  }

  .overview-header__actions {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }

  .btn-action {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    font-size: 0.8125rem;
    font-weight: 500;
    border-radius: var(--radius-md);
    text-decoration: none;
    border: 1px solid var(--border);
    color: var(--text-secondary);
    background: var(--surface);
    transition:
      border-color var(--duration-fast),
      color var(--duration-fast);
  }

  .btn-action:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .btn-action--primary {
    background: var(--brand);
    color: #fff;
    border-color: var(--brand);
  }

  .btn-action--primary:hover {
    background: var(--brand-hover);
    border-color: var(--brand-hover);
    color: #fff;
  }

  .stats-strip {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.75rem;
  }

  .stat-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1rem 1.125rem;
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .stat-card__icon {
    width: 36px;
    height: 36px;
    border-radius: 9px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .stat-card__value {
    font-family: var(--font-mono);
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 2px;
  }

  .stat-card__label {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  .overview-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }

  .overview-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
  }

  .panel-title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .panel-link {
    font-size: 0.75rem;
    color: var(--brand);
    text-decoration: none;
    transition: color var(--duration-fast);
  }

  .panel-link:hover {
    color: var(--brand-hover);
  }

  .panel-loading {
    padding: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }

  .skeleton-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0.25rem 0;
  }

  .skeleton {
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 25%,
      var(--border) 50%,
      var(--surface-subtle) 75%
    );
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }

  @keyframes shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  .panel-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    padding: 2.5rem 1.5rem;
    text-align: center;
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  .panel-empty p {
    margin: 0;
  }

  .panel-add-btn {
    color: var(--brand);
    text-decoration: none;
    font-size: 0.8125rem;
    font-weight: 500;
  }

  .conn-list {
    display: flex;
    flex-direction: column;
  }

  .conn-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0.75rem 1.25rem;
    text-decoration: none;
    border-bottom: 1px solid var(--border);
    transition: background var(--duration-fast);
  }

  .conn-item:last-child {
    border-bottom: none;
  }
  .conn-item:hover {
    background: var(--surface-subtle);
  }

  .conn-status-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .conn-status-dot--on {
    background: var(--success);
  }
  .conn-status-dot--sleep {
    background: var(--warning);
  }
  .conn-status-dot--off {
    background: var(--text-muted);
  }

  .conn-item__info {
    flex: 1;
    min-width: 0;
  }

  .conn-item__name {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-primary);
    margin: 0 0 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .conn-item__meta {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .conn-provider {
    font-size: 0.6875rem;
    color: var(--text-muted);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 6px;
    border-radius: 999px;
    white-space: nowrap;
  }

  .quick-actions {
    display: flex;
    flex-direction: column;
  }

  .quick-action {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    padding: 0.875rem 1.25rem;
    text-decoration: none;
    border-bottom: 1px solid var(--border);
    transition: background var(--duration-fast);
  }

  .quick-action:last-child {
    border-bottom: none;
  }
  .quick-action:hover {
    background: var(--surface-subtle);
  }

  .quick-action__icon {
    font-size: 1.125rem;
    flex-shrink: 0;
    width: 28px;
    text-align: center;
  }

  .quick-action__label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-primary);
    margin: 0 0 2px;
  }

  .quick-action__desc {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  .quick-action__arrow {
    color: var(--text-muted);
    margin-left: auto;
    flex-shrink: 0;
    opacity: 0;
    transition:
      opacity var(--duration-fast),
      transform var(--duration-fast);
  }

  .quick-action:hover .quick-action__arrow {
    opacity: 1;
    transform: translateX(2px);
  }

  @media (max-width: 640px) {
    .stats-strip {
      grid-template-columns: 1fr;
    }
    .overview-grid {
      grid-template-columns: 1fr;
    }
  }
</style>

<!-- src/routes/(app)/w/[workspaceSlug]/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";

  const workspace = $derived($page.data?.workspace);
  const user = $derived($page.data?.user);
  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);
  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  interface Connection {
    id: string;
    name: string;
    host: string;
    port: number;
    database: string;
    status: string;
    cloud_provider: string;
  }

  // Quick stats
  let stats = $state<{ connections: number; migrations: number; backups: number } | null>(null);
  let connections = $state<Connection[]>([]);
  let loading = $state(true);

  async function loadOverview() {
    loading = true;
    try {
      const result = await api.engine.connections.list();
      if (result.ok) {
        const data = result.data;
        connections = data.items ?? [];
        stats = {
          connections: data.total ?? connections.length,
          migrations: 0,
          backups: 0,
        };
      }
    } catch {
      // non-fatal
    } finally {
      loading = false;
    }
  }

  const tierColors: Record<string, string> = {
    explorer: "var(--text-muted)",
    builder: "var(--success)",
    team: "var(--brand)",
    mega_team: "var(--pulse)",
    enterprise: "var(--warning)",
  };

  const roleLabel: Record<string, string> = {
    owner: "Owner",
    admin: "Admin",
    editor: "Editor",
    viewer: "Viewer",
  };

  onMount(loadOverview);
</script>

<svelte:head>
  <title>{workspace?.name ?? "Overview"} — Calyphant</title>
</svelte:head>

<div class="overview-page">
  <!-- Header -->
  <div class="overview-header">
    <div class="overview-header__left">
      <div class="overview-ws-icon">{workspace?.name?.[0]?.toUpperCase() ?? "W"}</div>
      <div>
        <h1 class="overview-title">{workspace?.name}</h1>
        <div class="overview-meta">
          {#if user}
            <span class="overview-user" style="color: var(--text-primary); font-weight: 500;"
              >Welcome, {user.name}</span
            >
            <span class="meta-sep">·</span>
          {/if}
          <span
            class="overview-tier"
            style="color: {tierColors[workspace?.billing_tier] ?? 'var(--text-muted)'}"
          >
            {workspace?.billing_tier?.replace("_", " ") ?? "explorer"}
          </span>
          {#if workspace?.role}
            <span class="meta-sep">·</span>
            <span class="overview-role">{roleLabel[workspace.role] ?? workspace.role}</span>
          {/if}
          {#if workspace?.subdomain}
            <span class="meta-sep">·</span>
            <a
              href="https://{workspace.subdomain}.calyphant.com"
              class="overview-subdomain"
              target="_blank"
              rel="noopener"
            >
              {workspace.subdomain}.calyphant.com ↗
            </a>
          {/if}
        </div>
      </div>
    </div>

    <div class="overview-header__actions">
      <a href="/w/{slug}/connections/new" class="btn-action btn-action--primary">
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <path
            d="M6.5 1v11M1 6.5h11"
            stroke="currentColor"
            stroke-width="1.4"
            stroke-linecap="round"
          />
        </svg>
        Add connection
      </a>
      <a href="/w/{slug}/settings/general" class="btn-action">
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <path d="M6.5 1.5a5 5 0 100 10 5 5 0 000-10z" stroke="currentColor" stroke-width="1.2" />
          <circle cx="6.5" cy="6.5" r="2" stroke="currentColor" stroke-width="1.2" />
        </svg>
        Settings
      </a>
    </div>
  </div>

  <!-- Stats strip -->
  <div class="stats-strip">
    {#each [{ label: "Connections", value: loading ? "—" : String(stats?.connections ?? 0), icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="5.5" stroke="var(--brand)" stroke-width="1.2"/><circle cx="8" cy="8" r="2" stroke="var(--brand)" stroke-width="1.2"/></svg>`, href: `/w/${slug}/connections` }, { label: "Migrations", value: "—", icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 8h10M9 4l4 4-4 4" stroke="var(--success)" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`, href: null }, { label: "Backups", value: "—", icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M8 2v8M5 7l3 3 3-3M3 13h10" stroke="var(--info)" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`, href: null }] as stat (stat.label)}
      <div class="stat-card">
        <div class="stat-card__icon">
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          {@html stat.icon}
        </div>
        <div>
          <p class="stat-card__value">{stat.value}</p>
          <p class="stat-card__label">{stat.label}</p>
        </div>
      </div>
    {/each}
  </div>

  <!-- Quick links -->
  <div class="overview-grid">
    <!-- Connections quick look -->
    <div class="overview-panel">
      <div class="panel-header">
        <h2 class="panel-title">Connections</h2>
        <a href="/w/{slug}/connections" class="panel-link">View all →</a>
      </div>

      {#if loading}
        <div class="panel-loading">
          {#each { length: 3 } as _, i (i)}
            <div class="skeleton-row">
              <div
                class="skeleton"
                style="width: 32px; height: 32px; border-radius: 8px; flex-shrink: 0;"
              ></div>
              <div style="flex: 1; display: flex; flex-direction: column; gap: 5px;">
                <div class="skeleton" style="width: 55%; height: 12px; border-radius: 4px;"></div>
                <div class="skeleton" style="width: 35%; height: 10px; border-radius: 4px;"></div>
              </div>
            </div>
          {/each}
        </div>
      {:else if connections.length === 0}
        <div class="panel-empty">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
            <circle cx="14" cy="14" r="10.5" stroke="var(--border-strong)" stroke-width="1.2" />
            <path
              d="M14 9v5M9 14h10"
              stroke="var(--text-muted)"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
          <p>No connections yet.</p>
          <a href="/w/{slug}/connections/new" class="panel-add-btn">Add your first database →</a>
        </div>
      {:else}
        <div class="conn-list">
          {#each connections.slice(0, 5) as conn (conn.id)}
            <a href="/w/{slug}/connections/{conn.id}" class="conn-item">
              <div
                class="conn-status-dot {conn.status === 'active'
                  ? 'conn-status-dot--on'
                  : conn.status === 'sleeping'
                    ? 'conn-status-dot--sleep'
                    : 'conn-status-dot--off'}"
              ></div>
              <div class="conn-item__info">
                <p class="conn-item__name">{conn.name}</p>
                <p class="conn-item__meta">{conn.host}:{conn.port}/{conn.database}</p>
              </div>
              <span class="conn-provider">{conn.cloud_provider}</span>
            </a>
          {/each}
        </div>
      {/if}
    </div>

    <!-- Quick actions -->
    <div class="overview-panel">
      <div class="panel-header">
        <h2 class="panel-title">Quick actions</h2>
      </div>

      <div class="quick-actions">
        {#each [{ href: `/w/${slug}/connections/new`, icon: "🔌", label: "Connect a database", desc: "Add a PostgreSQL database to this workspace" }, { href: `/w/${slug}/settings/team`, icon: "👥", label: "Invite teammates", desc: "Bring your team in with role-based access" }, { href: `/w/${slug}/settings/billing`, icon: "💳", label: "Manage billing", desc: "View your plan, usage, and invoices" }] as action (action.href)}
          <a href={action.href} class="quick-action">
            <span class="quick-action__icon">{action.icon}</span>
            <div>
              <p class="quick-action__label">{action.label}</p>
              <p class="quick-action__desc">{action.desc}</p>
            </div>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="quick-action__arrow">
              <path
                d="M3 7h8M7 3l4 4-4 4"
                stroke="currentColor"
                stroke-width="1.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </a>
        {/each}
      </div>
    </div>
  </div>
</div>
