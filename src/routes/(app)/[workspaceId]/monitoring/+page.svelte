<script lang="ts">
  import type { PageProps } from './$types';
  import Spinner from '$lib/components/Spinner.svelte';
  import EmptyState from '$lib/components/EmptyState.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as monitoring from '$lib/api/monitoring';
  import type { MonitoringOverview } from '$lib/api/types';

  let { data }: PageProps = $props();
  const connectionId = $derived(workspaceState.currentConnectionId);

  let overview = $state<MonitoringOverview | null>(null);
  let loading = $state(true);

  async function load() {
    if (!connectionId || !authState.accessToken) return;
    loading = true;
    const r = await monitoring.getOverview(connectionId, { token: authState.accessToken });
    loading = false;
    if (r.ok) overview = r.data;
    else pushToast({ level: 'error', title: toUserMessage(r.error) });
  }

  $effect(() => {
    if (!connectionId) {
      overview = null;
      loading = false;
      return;
    }
    loading = true;
    void load();
  });
</script>

<svelte:head><title>Monitoring — {data.workspace.name}</title></svelte:head>

<div style="max-width:960px;">
  <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 4px;">Monitoring</h1>
  <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0 0 24px;">Database health and performance metrics.</p>

  {#if !connectionId}
    <EmptyState title="No connection selected" description="Choose a connection from the sidebar to view monitoring metrics." />
  {:else if loading}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else if overview}
    {#if !overview.monitoring_available}
      <div style="padding:12px 16px;background:rgba(234,179,8,0.1);border:1px solid rgba(234,179,8,0.2);border-radius:8px;font-size:0.8125rem;color:#eab308;margin-bottom:16px;">
        {overview.restriction_message ?? 'Monitoring restricted — your database role lacks monitoring privileges.'}
      </div>
    {/if}

    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px;margin-bottom:24px;">
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px;">
        <span style="font-size:1.5rem;font-weight:700;color:var(--text-primary);">{overview.active_connections}<span style="font-size:0.875rem;color:var(--text-muted);font-weight:400;">/{overview.max_connections}</span></span>
        <span style="display:block;font-size:0.6875rem;color:var(--text-muted);text-transform:uppercase;font-weight:600;margin-top:4px;">Connections</span>
      </div>
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px;">
        <span style="font-size:1.5rem;font-weight:700;color:var(--text-primary);">{overview.total_size}</span>
        <span style="display:block;font-size:0.6875rem;color:var(--text-muted);text-transform:uppercase;font-weight:600;margin-top:4px;">Database size</span>
      </div>
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px;">
        <span style="font-size:1.5rem;font-weight:700;color:{(overview.cache_hit_ratio ?? 0) > 0.95 ? '#22c55e' : (overview.cache_hit_ratio ?? 0) > 0.8 ? '#eab308' : '#ef4444'};">{((overview.cache_hit_ratio ?? 0) * 100).toFixed(1)}%</span>
        <span style="display:block;font-size:0.6875rem;color:var(--text-muted);text-transform:uppercase;font-weight:600;margin-top:4px;">Cache hit ratio</span>
      </div>
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px;">
        <span style="font-size:1.5rem;font-weight:700;color:var(--text-primary);">{overview.pg_version}</span>
        <span style="display:block;font-size:0.6875rem;color:var(--text-muted);text-transform:uppercase;font-weight:600;margin-top:4px;">PostgreSQL</span>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px;">
        <span style="font-size:0.6875rem;color:var(--text-muted);text-transform:uppercase;font-weight:600;">Tables</span>
        <span style="display:block;font-size:1.25rem;font-weight:700;color:var(--text-primary);margin-top:4px;">{overview.tables}</span>
      </div>
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px;">
        <span style="font-size:0.6875rem;color:var(--text-muted);text-transform:uppercase;font-weight:600;">Indexes</span>
        <span style="display:block;font-size:1.25rem;font-weight:700;color:var(--text-primary);margin-top:4px;">{overview.indexes}</span>
      </div>
    </div>
  {:else}
    <div style="text-align:center;padding:48px;color:var(--text-muted);font-size:0.8125rem;">No monitoring data available.</div>
  {/if}
</div>
