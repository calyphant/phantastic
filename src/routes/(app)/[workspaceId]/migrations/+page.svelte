<script lang="ts">
  import type { PageProps } from './$types';
  import Spinner from '$lib/components/Spinner.svelte';
  import EmptyState from '$lib/components/EmptyState.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as migrationsApi from '$lib/api/migrations';
  import type { Migration } from '$lib/api/types';

  let { data }: PageProps = $props();
  const connectionId = $derived(workspaceState.currentConnectionId);
  const workspaceBase = $derived(`/${data.workspace.id}`);

  let migrations = $state<Migration[]>([]);
  let loading = $state(true);

  async function loadMigrations() {
    if (!connectionId || !authState.accessToken) return;
    loading = true;
    const r = await migrationsApi.listMigrations(connectionId, { token: authState.accessToken });
    loading = false;
    if (r.ok) migrations = r.data;
    else pushToast({ level: 'error', title: toUserMessage(r.error) });
  }

  $effect(() => {
    if (!connectionId) {
      migrations = [];
      loading = false;
      return;
    }
    loading = true;
    void loadMigrations();
  });
</script>

<svelte:head><title>Migrations — {data.workspace.name}</title></svelte:head>

<div style="max-width:960px;">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:20px;">
    <div>
      <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 4px;">Migrations</h1>
      <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0;">Track and manage schema migrations.</p>
    </div>
  </div>

  {#if !connectionId}
    <EmptyState title="No connection selected" description="Choose a connection from the sidebar to view migrations." />
  {:else if loading}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else if migrations.length === 0}
    <EmptyState title="No migrations" description="Migrations will appear here as schema changes are tracked." />
  {:else}
    <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;">
      {#each migrations as m, i (m.id)}
        <a href="{workspaceBase}/migrations/{m.id}" style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;text-decoration:none;transition:background 0.1s;{i > 0 ? 'border-top:1px solid var(--border);' : ''}" class="mig-row">
          <div style="flex:1;min-width:0;">
            <span style="font-size:0.8125rem;font-weight:600;color:var(--text-primary);display:block;">{m.label ?? `Migration #${m.order_index}`}</span>
            <span style="font-size:0.6875rem;color:var(--text-muted);">v{m.version} · {new Date(m.created_at).toLocaleDateString()}</span>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            {#if !m.syntax_valid}
              <span style="font-size:0.5625rem;padding:2px 6px;border-radius:999px;background:rgba(239,68,68,0.12);color:#ef4444;font-weight:700;text-transform:uppercase;">Invalid SQL</span>
            {:else if m.has_conflict}
              <span style="font-size:0.5625rem;padding:2px 6px;border-radius:999px;background:rgba(234,179,8,0.12);color:#eab308;font-weight:700;text-transform:uppercase;">Conflict</span>
            {:else if m.applied}
              <span style="font-size:0.5625rem;padding:2px 6px;border-radius:999px;background:rgba(34,197,94,0.12);color:#22c55e;font-weight:700;text-transform:uppercase;">Applied</span>
            {:else}
              <span style="font-size:0.5625rem;padding:2px 6px;border-radius:999px;background:rgba(99,102,241,0.12);color:var(--accent);font-weight:700;text-transform:uppercase;">Pending</span>
            {/if}
          </div>
        </a>
      {/each}
    </div>
  {/if}
</div>

<style>:global(.mig-row:hover) { background: var(--surface-hover, rgba(255,255,255,0.03)); }</style>
