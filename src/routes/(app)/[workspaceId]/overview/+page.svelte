<script lang="ts">
  import type { PageProps } from './$types';
  import StatusPill from '$lib/components/StatusPill.svelte';
  import EmptyState from '$lib/components/EmptyState.svelte';
  import Button from '$lib/components/Button.svelte';
  import type { ConnectionResponse, WorkspaceMember } from '$lib/api/types';

  let { data }: PageProps = $props();

  const activeCount = $derived(
    data.connections.filter((c: ConnectionResponse) => c.status === 'active').length
  );
  const totalConnections = $derived(data.connections.length);
  const memberCount = $derived((data.members as WorkspaceMember[]).length);

  const workspaceBase = $derived(`/${data.workspace.id}`);
</script>

<svelte:head>
  <title>{data.workspace.name} — Overview — Calyphant</title>
</svelte:head>

<div class="ws-overview">
  <div class="ws-page-header">
    <h1>Overview</h1>
    <p>Workspace health and activity at a glance.</p>
  </div>

  <!-- Stats grid -->
  <div class="ws-stats-grid">
    <div class="ws-stat-card">
      <span class="ws-stat-value">{activeCount}<span class="ws-stat-total"> / {totalConnections}</span></span>
      <span class="ws-stat-label">Active connections</span>
    </div>
    <div class="ws-stat-card">
      <span class="ws-stat-value">{memberCount}</span>
      <span class="ws-stat-label">{memberCount === 1 ? 'Member' : 'Members'}</span>
    </div>
    <div class="ws-stat-card">
      <span class="ws-stat-value" style="text-transform: capitalize;">{data.workspace.billing_tier}</span>
      <span class="ws-stat-label">Current plan</span>
    </div>
    <div class="ws-stat-card">
      <span class="ws-stat-value" style="text-transform: capitalize;">{data.workspace.role}</span>
      <span class="ws-stat-label">Your role</span>
    </div>
  </div>

  <!-- Connections list -->
  <section class="ws-section">
    <div class="ws-section-header">
      <h2>Connections</h2>
      <a href="{workspaceBase}/connections">
        <Button variant="secondary" size="sm">Manage</Button>
      </a>
    </div>

    {#if data.connections.length === 0}
      <EmptyState
        title="No connections yet"
        description="Connect your first PostgreSQL database to start managing your data."
      >
        <a href="{workspaceBase}/connections"><Button variant="primary" size="sm">Add connection</Button></a>
      </EmptyState>
    {:else}
      <div class="ws-conn-list">
        {#each data.connections as conn (conn.id)}
          <a href="{workspaceBase}/connections/{conn.id}" class="ws-conn-row">
            <div class="ws-conn-info">
              <span class="ws-conn-name">{conn.name}</span>
              <span class="ws-conn-meta">{conn.host}:{conn.port}/{conn.database}</span>
            </div>
            <div class="ws-conn-right">
              <StatusPill status={conn.status} />
              <span class="ws-conn-provider">{conn.cloud_provider}</span>
            </div>
          </a>
        {/each}
      </div>
    {/if}
  </section>

  <!-- Members preview -->
  <section class="ws-section">
    <div class="ws-section-header">
      <h2>Team</h2>
      <a href="{workspaceBase}/members">
        <Button variant="secondary" size="sm">Manage</Button>
      </a>
    </div>

    <div class="ws-member-list">
      {#each data.members.slice(0, 5) as member (member.user_id)}
        <div class="ws-member-row">
          <span class="ws-member-avatar">{member.user_id.slice(0, 2).toUpperCase()}</span>
          <span class="ws-member-id">{member.user_id}</span>
          <span class="ws-member-role">{member.role}</span>
        </div>
      {/each}
      {#if data.members.length > 5}
        <a href="{workspaceBase}/members" class="ws-member-more">
          +{data.members.length - 5} more
        </a>
      {/if}
    </div>
  </section>
</div>

<style>
  .ws-overview { max-width: 960px; }
  .ws-page-header { margin-bottom: 24px; }
  .ws-page-header h1 {
    font-size: 1.375rem; font-weight: 700; color: var(--text-primary, #e0e0e0);
    margin: 0 0 4px; letter-spacing: -0.02em;
  }
  .ws-page-header p {
    font-size: 0.8125rem; color: var(--text-secondary, #999); margin: 0;
  }

  /* Stats */
  .ws-stats-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 12px;
    margin-bottom: 32px;
  }
  .ws-stat-card {
    background: var(--surface, #1e1e2e);
    border: 1px solid var(--border, #333);
    border-radius: var(--radius-lg, 12px);
    padding: 16px 20px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .ws-stat-value {
    font-size: 1.5rem; font-weight: 700; color: var(--text-primary, #e0e0e0);
    letter-spacing: -0.03em;
  }
  .ws-stat-total { font-size: 0.875rem; color: var(--text-muted, #666); font-weight: 400; }
  .ws-stat-label { font-size: 0.6875rem; color: var(--text-muted, #666); text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; }

  /* Sections */
  .ws-section { margin-bottom: 32px; }
  .ws-section-header {
    display: flex; align-items: center; justify-content: space-between;
    margin-bottom: 12px;
  }
  .ws-section-header h2 {
    font-size: 1rem; font-weight: 600; color: var(--text-primary, #e0e0e0); margin: 0;
  }
  .ws-section-header a { text-decoration: none; }

  /* Connection rows */
  .ws-conn-list {
    background: var(--surface, #1e1e2e);
    border: 1px solid var(--border, #333);
    border-radius: var(--radius-lg, 12px);
    overflow: hidden;
  }
  .ws-conn-row {
    display: flex; align-items: center; justify-content: space-between;
    padding: 12px 16px;
    text-decoration: none;
    transition: background 0.12s ease;
  }
  .ws-conn-row:hover { background: var(--surface-hover, rgba(255,255,255,0.03)); }
  .ws-conn-row + .ws-conn-row { border-top: 1px solid var(--border, #333); }
  .ws-conn-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .ws-conn-name { font-size: 0.8125rem; font-weight: 600; color: var(--text-primary, #e0e0e0); }
  .ws-conn-meta { font-size: 0.6875rem; color: var(--text-muted, #666); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ws-conn-right { display: flex; align-items: center; gap: 12px; flex-shrink: 0; }
  .ws-conn-provider { font-size: 0.6875rem; color: var(--text-muted, #666); text-transform: capitalize; }

  /* Members */
  .ws-member-list {
    background: var(--surface, #1e1e2e);
    border: 1px solid var(--border, #333);
    border-radius: var(--radius-lg, 12px);
    overflow: hidden;
  }
  .ws-member-row {
    display: flex; align-items: center; gap: 10px;
    padding: 10px 16px;
  }
  .ws-member-row + .ws-member-row { border-top: 1px solid var(--border, #333); }
  .ws-member-avatar {
    width: 28px; height: 28px; border-radius: 50%;
    background: var(--accent, #6366f1); color: white;
    display: flex; align-items: center; justify-content: center;
    font-size: 0.625rem; font-weight: 700; flex-shrink: 0;
  }
  .ws-member-id { font-size: 0.8125rem; color: var(--text-primary, #e0e0e0); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .ws-member-role {
    font-size: 0.6875rem; text-transform: capitalize;
    color: var(--text-muted, #666); background: var(--surface-hover, rgba(255,255,255,0.06));
    padding: 2px 8px; border-radius: 999px; font-weight: 600;
  }
  .ws-member-more {
    display: block; text-align: center; padding: 8px;
    font-size: 0.75rem; color: var(--accent, #6366f1); text-decoration: none;
    border-top: 1px solid var(--border, #333);
  }
  .ws-member-more:hover { background: var(--surface-hover, rgba(255,255,255,0.03)); }
</style>
