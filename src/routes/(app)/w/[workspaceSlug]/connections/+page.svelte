<!-- src/routes/(app)/w/[workspaceSlug]/connections/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount, onDestroy } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import type { ConnectionResponse } from "$lib/api";
  import { connectionStatusColor, connectionStatusLabel } from "./[connectionId]/shared";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });
  const workspace = $derived($page.data?.workspace);
  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);

  let connections = $state<ConnectionResponse[]>([]);
  let total = $state(0);
  let loading = $state(true);
  let deleting = $state<string | null>(null);
  let confirmDelete = $state<string | null>(null);
  let pinging = $state<string | null>(null);

  // Heartbeat cleanup
  let heartbeatTimers = new SvelteMap<string, ReturnType<typeof setInterval>>();

  async function load() {
    loading = true;
    try {
      const result = await api.engine.connections.list({ limit: 50 });
      if (result.ok) {
        connections = result.data.items ?? [];
        total = result.data.total ?? connections.length;
      } else {
        toast.error("Couldn't load connections", result.error.error ?? "Please try again.");
      }
    } catch {
      toast.error("Network error loading connections");
    } finally {
      loading = false;
    }
  }

  async function pingConnection(id: string) {
    pinging = id;
    try {
      const result = await api.engine.connections.ping(id);
      if (result.ok && result.data.success) {
        toast.success("Connection alive", "Responded successfully.");
        // Refresh that connection's status
        await refreshConnection(id);
      } else {
        toast.error("Ping failed", result.ok ? "No response from server." : result.error.error);
      }
    } catch {
      toast.error("Couldn't reach the database");
    } finally {
      pinging = null;
    }
  }

  async function refreshConnection(id: string) {
    try {
      const result = await api.engine.connections.refresh(id);
      if (result.ok) {
        connections = connections.map((c) => (c.id === id ? result.data : c));
      }
    } catch {
      // silent
    }
  }

  async function deleteConnection(id: string) {
    deleting = id;
    try {
      const result = await api.engine.connections.delete(id);
      if (result.ok) {
        connections = connections.filter((c) => c.id !== id);
        total = Math.max(total - 1, 0);
        confirmDelete = null;
        toast.success("Connection removed");
      } else {
        toast.error("Couldn't remove connection", result.error.error ?? "Try again.");
      }
    } catch {
      toast.error("Network error");
    } finally {
      deleting = null;
    }
  }

  // ── Helpers ──────────────────────────────────────────────────────────────
  const statusColor = connectionStatusColor;
  const statusLabel = connectionStatusLabel;

  function cloudIcon(provider: string): string {
    const icons: Record<string, string> = {
      neon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 2L2 19.8h10l10-10L12 2z" fill="var(--brand)"/><path d="M12 2v17.8L22 9.8 12 2z" fill="var(--brand)" opacity="0.6"/></svg>`,
      supabase: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M11.9 1.4L2 15.4h8l-1.5 7.2L22 8.4h-8L15.5 1.4z" fill="var(--success)"/></svg>`,
      railway: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill="var(--pulse)" opacity="0.2"/><circle cx="12" cy="12" r="5" fill="var(--pulse)"/></svg>`,
      render: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><rect x="2" y="2" width="20" height="20" rx="4" fill="var(--info)" opacity="0.2"/><path d="M7 12l5-5 5 5-5 5z" fill="var(--info)"/></svg>`,
      aws_rds: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><rect x="3" y="3" width="18" height="18" rx="2" fill="var(--warning)" opacity="0.2"/><path d="M7 8h10M7 12h10M7 16h6" stroke="var(--warning)" stroke-width="1.5" stroke-linecap="round"/></svg>`,
      aiven: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" fill="var(--danger)" opacity="0.2"/><circle cx="12" cy="12" r="4" fill="var(--danger)"/></svg>`,
      local: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><rect x="2" y="3" width="20" height="14" rx="2" stroke="var(--text-secondary)" stroke-width="1.5"/><path d="M8 21h8M12 17v4" stroke="var(--text-secondary)" stroke-width="1.5" stroke-linecap="round"/></svg>`,
    };
    return icons[provider] ?? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="var(--text-muted)" stroke-width="1.5"/><circle cx="12" cy="12" r="3" fill="var(--text-muted)"/></svg>`;
  }

  function cloudLabel(provider: string): string {
    const labels: Record<string, string> = {
      neon: "Neon", supabase: "Supabase", railway: "Railway", render: "Render",
      aws_rds: "AWS RDS", google_cloud_sql: "Cloud SQL", azure: "Azure", aiven: "Aiven",
      local: "Local", unknown: "Managed / Custom PostgreSQL",
    };
    return labels[provider] ?? "Managed / Custom PostgreSQL";
  }

  function pgShort(version: string | null): string {
    if (!version) return "Unknown";
    const match = /(\d+)\.(\d+)/.exec(version);
    return match ? `PG ${match[1]}` : version.replace("PostgreSQL ", "").split(" ")[0];
  }

  onMount(load);

  onDestroy(() => {
    heartbeatTimers.forEach((timer) => clearInterval(timer));
    heartbeatTimers.clear();
  });

  // Read-only flag
  const isReadOnly = (conn: ConnectionResponse) =>
    conn.capabilities?.privileges?.is_read_only === true;

  // Sort: active first, then sleeping, then others
  const sorted = $derived(
    [...connections].sort((a, b) => {
      const order: Record<string, number> = { active: 0, sleeping: 1, unknown: 2, unreachable: 3, error: 4 };
      return (order[a.status] ?? 2) - (order[b.status] ?? 2);
    })
  );
</script>

<svelte:head>
  <title>Connections — {workspace?.name ?? "Workspace"}</title>
</svelte:head>

<div class="conn-page">
  <!-- Header -->
  <div class="page-head">
    <div class="page-head__left">
      <h1 class="page-title">Connections</h1>
      <p class="page-desc">
        {#if !loading}
          {total === 0 ? "No databases connected yet." : `${total} database${total === 1 ? "" : "s"} connected to this workspace.`}
        {:else}
          Loading your connections...
        {/if}
      </p>
    </div>

    <div class="page-head__actions">
      <button class="btn-refresh" onclick={load} title="Refresh list" aria-label="Refresh">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class:spinning={loading}>
          <path d="M12 7A5 5 0 1 1 7 2M12 2v3.5H8.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <a href="/w/{slug}/connections/new" class="btn-add">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M7 2v10M2 7h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
        Add connection
      </a>
    </div>
  </div>

  <!-- Read-only warning (shown when any connection is read-only) -->
  {#if !loading && connections.some(isReadOnly)}
    <div class="readonly-banner">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <rect x="1" y="6" width="12" height="7" rx="1.5" stroke="var(--warning)" stroke-width="1.2"/>
        <path d="M3.5 6V4a3.5 3.5 0 0 1 7 0v2" stroke="var(--warning)" stroke-width="1.2" stroke-linecap="round"/>
      </svg>
      <p>One or more connections are read-only. Some features (schema editing, migrations, data edits) won't work on those. Connect with a role that has write access to unlock everything.</p>
    </div>
  {/if}

  <!-- Loading skeleton -->
  {#if loading}
    <div class="conn-list">
      {#each { length: 4 } as _, i (i)}
        <div class="conn-skeleton">
          <div class="skeleton" style="width: 40px; height: 40px; border-radius: 10px;"></div>
          <div class="conn-skeleton__body">
            <div class="skeleton" style="width: {40 + i * 10}%; height: 13px; border-radius: 4px;"></div>
            <div class="skeleton" style="width: {25 + i * 5}%; height: 11px; border-radius: 4px; margin-top: 5px;"></div>
          </div>
          <div class="skeleton" style="width: 60px; height: 22px; border-radius: 999px;"></div>
        </div>
      {/each}
    </div>

  <!-- Empty state -->
  {:else if connections.length === 0}
    <div class="empty-state">
      <div class="empty-state__visual">
        <div class="empty-icon-ring">
          <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
            <circle cx="16" cy="16" r="10.5" stroke="var(--border-strong)" stroke-width="1.5"/>
            <circle cx="16" cy="16" r="4" stroke="var(--border-strong)" stroke-width="1.5"/>
            <path d="M16 5.5v5M16 21.5v5M5.5 16h5M21.5 16h5" stroke="var(--border-strong)" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
        </div>
      </div>
      <h2 class="empty-state__title">No databases yet</h2>
      <p class="empty-state__sub">
        Connect your first PostgreSQL database to start exploring, querying, and managing your data.
        Works with Neon, Supabase, Railway, RDS — anything PostgreSQL.
      </p>
      <a href="/w/{slug}/connections/new" class="btn-add btn-add--lg">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M7 2v10M2 7h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
        Connect your first database
      </a>
    </div>

  <!-- Connection list -->
  {:else}
    <div class="conn-list">
      {#each sorted as conn (conn.id)}
        {@const readOnly = isReadOnly(conn)}
        <div class="conn-card" class:conn-card--confirm={confirmDelete === conn.id}>
          {#if confirmDelete === conn.id}
            <!-- Delete confirmation inline -->
            <div class="conn-card__confirm">
              <div class="conn-card__confirm-icon">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M8 2L1.5 13.5h13L8 2z" stroke="var(--error)" stroke-width="1.3" stroke-linejoin="round"/>
                  <path d="M8 6v4M8 11.5v.5" stroke="var(--error)" stroke-width="1.4" stroke-linecap="round"/>
                </svg>
              </div>
              <div class="conn-card__confirm-text">
                <p class="conn-card__confirm-title">Remove <strong>{conn.name}</strong>?</p>
                <p class="conn-card__confirm-sub">This disconnects the database. Your data stays safe — it's just removed from this workspace.</p>
              </div>
              <div class="conn-card__confirm-actions">
                <button
                  class="btn-danger-sm"
                  onclick={() => deleteConnection(conn.id)}
                  disabled={deleting === conn.id}
                >
                  {deleting === conn.id ? "Removing…" : "Yes, remove"}
                </button>
                <button class="btn-cancel-sm" onclick={() => (confirmDelete = null)}>Cancel</button>
              </div>
            </div>
          {:else}
            <!-- Normal connection row -->
            <a href="/w/{slug}/connections/{conn.id}" class="conn-card__link">
              <!-- Provider icon -->
              <div class="conn-provider-icon">
                <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                {@html cloudIcon(conn.cloud_provider)}
              </div>

              <!-- Info -->
              <div class="conn-info">
                <div class="conn-info__top">
                  <h2 class="conn-name">{conn.name}</h2>
                  {#if readOnly}
                    <span class="readonly-chip">
                      <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                        <rect x="0.5" y="4" width="9" height="6" rx="1" stroke="currentColor" stroke-width="0.9"/>
                        <path d="M2 4V3a3 3 0 0 1 6 0v1" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/>
                      </svg>
                      Read-only
                    </span>
                  {/if}
                  {#if conn.keep_alive_enabled}
                    <span class="keepalive-chip" title="Keep-alive active">
                      <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                        <path d="M5 1v4M2 5l3 3 3-3" stroke="currentColor" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/>
                      </svg>
                      Keep-alive
                    </span>
                  {/if}
                </div>
                <div class="conn-meta-row">
                  <span class="conn-host">{conn.host}:{conn.port}/{conn.database}</span>
                  <span class="conn-sep">·</span>
                  <span class="conn-pg">{pgShort(conn.pg_version)}</span>
                  <span class="conn-sep">·</span>
                  <span class="conn-provider-label">{cloudLabel(conn.cloud_provider)}</span>
                </div>
              </div>

              <!-- Capabilities badges -->
              <div class="conn-badges">
                {#if conn.capabilities?.has_pgvector}
                  <span class="cap-badge cap-badge--vector">pgvector</span>
                {/if}
                {#if conn.capabilities?.has_postgis}
                  <span class="cap-badge cap-badge--geo">PostGIS</span>
                {/if}
              </div>

              <!-- Status -->
              <div class="conn-status">
                <div class="status-dot" style="background: {statusColor(conn.status)}"
                  class:status-dot--pulse={conn.status === 'active'}
                ></div>
                <span class="status-text" style="color: {statusColor(conn.status)}">
                  {statusLabel(conn.status)}
                </span>
                {#if conn.lifecycle_state === "baseline_required"}
                  <span class="baseline-chip">Baseline required</span>
                {/if}
              </div>

              <!-- Arrow -->
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" class="conn-arrow">
                <path d="M4 8h8M8 4l4 4-4 4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </a>

            <!-- Action tray (shown on hover) -->
            <div class="conn-actions">
              <button
                class="conn-action-btn"
                onclick={(e) => { e.preventDefault(); pingConnection(conn.id); }}
                title="Ping database"
                disabled={pinging === conn.id}
              >
                {#if pinging === conn.id}
                  <span class="spinner-xs"></span>
                {:else}
                  <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                    <circle cx="6.5" cy="6.5" r="5" stroke="currentColor" stroke-width="1.2"/>
                    <circle cx="6.5" cy="6.5" r="2" stroke="currentColor" stroke-width="1.2"/>
                    <path d="M6.5 1.5v2M6.5 9v2M1.5 6.5h2M9 6.5h2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
                  </svg>
                {/if}
              </button>
              <button
                class="conn-action-btn conn-action-btn--danger"
                onclick={(e) => { e.preventDefault(); confirmDelete = conn.id; }}
                title="Remove connection"
              >
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
                  <path d="M2 2l9 9M11 2L2 11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
                </svg>
              </button>
            </div>
          {/if}
        </div>
      {/each}

      <!-- Add new connection card -->
      <a href="/w/{slug}/connections/new" class="conn-card conn-card--new">
        <div class="conn-card__new-icon">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
            <path d="M9 4v10M4 9h10" stroke="var(--brand)" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
        </div>
        <span class="conn-card__new-text">Connect another database</span>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="conn-card__new-arrow">
          <path d="M3 7h8M7 3l4 4-4 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </a>
    </div>

    <!-- Footer hint -->
    <p class="conn-footer-hint">
      Click any connection to open its dashboard. You'll find the schema editor, query runner, migrations, backups, and more.
    </p>
  {/if}
</div>

<style>
  .conn-page {
    max-width: 860px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  /* ── Head ── */
  .page-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .page-head__left { display: flex; flex-direction: column; gap: 4px; }

  .page-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    margin: 0;
  }

  .page-desc {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .page-head__actions {
    display: flex;
    align-items: center;
    gap: 0.625rem;
  }

  .btn-refresh {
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

  .btn-refresh:hover { color: var(--text-primary); border-color: var(--border-strong); }

  @keyframes spin { to { transform: rotate(360deg); } }
  .spinning { animation: spin 1s linear infinite; }

  .btn-add {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 1rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    text-decoration: none;
    white-space: nowrap;
    transition: background 0.15s;
  }

  .btn-add:hover { background: var(--brand-hover); }

  .btn-add--lg {
    padding: 0.625rem 1.25rem;
    font-size: 0.875rem;
  }

  /* ── Read-only banner ── */
  .readonly-banner {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.75rem 1rem;
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-md);
  }

  .readonly-banner svg { flex-shrink: 0; margin-top: 2px; }

  .readonly-banner p {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }

  /* ── Skeleton ── */
  .conn-skeleton {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1.125rem 1.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .conn-skeleton__body {
    flex: 1;
  }

  .skeleton {
    background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%);
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }

  @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

  /* ── Empty ── */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1rem;
    padding: 5rem 2rem;
    text-align: center;
  }

  .empty-state__visual {
    position: relative;
    margin-bottom: 0.5rem;
  }

  .empty-icon-ring {
    width: 80px;
    height: 80px;
    border-radius: 50%;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .empty-state__title {
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.02em;
  }

  .empty-state__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
    max-width: 38ch;
    line-height: 1.6;
  }

  /* ── Connection list ── */
  .conn-list {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }

  .conn-card {
    position: relative;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
    transition: border-color 0.15s, box-shadow 0.15s;
  }

  .conn-card:not(.conn-card--new):not(.conn-card--confirm):hover {
    border-color: var(--border-strong);
    box-shadow: var(--shadow-sm);
  }

  /* Action tray visible on hover */
  .conn-card:hover .conn-actions { opacity: 1; }

  .conn-card--confirm { border-color: var(--error-border); }

  .conn-card--new {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    padding: 1rem 1.25rem;
    text-decoration: none;
    border-style: dashed;
    background: transparent;
    transition: border-color 0.15s, background 0.15s;
  }

  .conn-card--new:hover {
    border-color: var(--brand);
    background: var(--brand-subtle);
  }

  .conn-card__new-icon {
    width: 36px;
    height: 36px;
    border-radius: 9px;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .conn-card__new-text {
    flex: 1;
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--brand);
  }

  .conn-card__new-arrow {
    color: var(--brand);
    opacity: 0;
    transition: opacity 0.15s, transform 0.15s;
  }

  .conn-card--new:hover .conn-card__new-arrow {
    opacity: 1;
    transform: translateX(3px);
  }

  /* Card link */
  .conn-card__link {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1.125rem 1.25rem;
    text-decoration: none;
    color: inherit;
    padding-right: 5.5rem; /* space for action tray */
  }

  .conn-provider-icon {
    width: 40px;
    height: 40px;
    border-radius: 10px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .conn-info {
    flex: 1;
    min-width: 0;
  }

  .conn-info__top {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 4px;
    flex-wrap: wrap;
  }

  .conn-name {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .readonly-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 0.625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--warning);
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    padding: 1px 6px;
    border-radius: 999px;
    white-space: nowrap;
  }

  .keepalive-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 0.625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--success);
    background: var(--success-subtle);
    border: 1px solid var(--success-border);
    padding: 1px 6px;
    border-radius: 999px;
    white-space: nowrap;
  }

  .conn-meta-row {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }

  .conn-host {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 280px;
  }

  .conn-sep { color: var(--border-strong); font-size: 0.6875rem; }

  .conn-pg, .conn-provider-label {
    font-size: 0.75rem;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .conn-badges {
    display: flex;
    gap: 4px;
    flex-shrink: 0;
  }

  .cap-badge {
    font-size: 0.625rem;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 999px;
    border: 1px solid;
    white-space: nowrap;
  }

  .cap-badge--vector {
    background: var(--pulse-subtle);
    color: var(--pulse);
    border-color: var(--pulse-border);
  }

  .cap-badge--geo {
    background: var(--info-subtle);
    color: var(--info);
    border-color: var(--info-border);
  }

  .conn-status {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }

  .status-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .status-dot--pulse {
    box-shadow: 0 0 0 2px color-mix(in oklab, var(--success) 20%, transparent);
    animation: status-pulse 2.5s ease-in-out infinite;
  }

  @keyframes status-pulse {
    0%, 100% { box-shadow: 0 0 0 2px color-mix(in oklab, var(--success) 20%, transparent); }
    50% { box-shadow: 0 0 0 4px color-mix(in oklab, var(--success) 10%, transparent); }
  }

  .status-text {
    font-size: 0.75rem;
    font-weight: 500;
    white-space: nowrap;
  }

  .baseline-chip {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--warning-subtle);
    color: var(--warning);
    border: 1px solid var(--warning-border);
    white-space: nowrap;
  }

  .conn-arrow {
    color: var(--text-muted);
    opacity: 0;
    transition: opacity 0.15s, transform 0.15s;
    flex-shrink: 0;
  }

  .conn-card:hover .conn-arrow {
    opacity: 1;
    transform: translateX(2px);
  }

  /* Action tray */
  .conn-actions {
    position: absolute;
    right: 1rem;
    top: 50%;
    transform: translateY(-50%);
    display: flex;
    gap: 4px;
    opacity: 0;
    transition: opacity 0.15s;
    z-index: 2;
  }

  .conn-action-btn {
    width: 28px;
    height: 28px;
    border-radius: 7px;
    background: var(--surface);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    color: var(--text-muted);
    transition: background 0.12s, color 0.12s, border-color 0.12s;
  }

  .conn-action-btn:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
    border-color: var(--border-strong);
  }

  .conn-action-btn--danger:hover {
    background: var(--error-subtle);
    color: var(--error);
    border-color: var(--error-border);
  }

  .conn-action-btn:disabled { opacity: 0.5; cursor: not-allowed; }

  /* Confirm state */
  .conn-card__confirm {
    display: flex;
    align-items: flex-start;
    gap: 1rem;
    padding: 1.25rem;
    background: color-mix(in oklab, var(--error) 3%, var(--surface));
    flex-wrap: wrap;
  }

  .conn-card__confirm-icon { flex-shrink: 0; margin-top: 2px; }

  .conn-card__confirm-text { flex: 1; min-width: 0; }

  .conn-card__confirm-title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 4px;
  }

  .conn-card__confirm-title strong { font-weight: 700; }

  .conn-card__confirm-sub {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.45;
  }

  .conn-card__confirm-actions {
    display: flex;
    gap: 6px;
    align-items: center;
    flex-shrink: 0;
  }

  .btn-danger-sm {
    padding: 0.375rem 0.875rem;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-sm);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    white-space: nowrap;
  }

  .btn-danger-sm:disabled { opacity: 0.6; cursor: not-allowed; }

  .btn-cancel-sm {
    padding: 0.375rem 0.75rem;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .conn-footer-hint {
    font-size: 0.8125rem;
    color: var(--text-muted);
    text-align: center;
    margin: 0;
    padding-top: 0.5rem;
  }

  .spinner-xs {
    width: 11px;
    height: 11px;
    border: 2px solid var(--border);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @media (max-width: 640px) {
    .conn-card__link { padding-right: 1.25rem; }
    .conn-actions { display: none; }
    .conn-host { max-width: 180px; }
    .conn-badges { display: none; }
  }
</style>
