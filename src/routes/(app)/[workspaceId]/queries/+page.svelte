<script lang="ts">
  import type { PageProps } from './$types';
  import Button from '$lib/components/Button.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import EmptyState from '$lib/components/EmptyState.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as queryApi from '$lib/api/query';
  import type { SavedQuery } from '$lib/api/types';

  let { data }: PageProps = $props();
  const connectionId = $derived(workspaceState.currentConnectionId);
  const workspaceBase = $derived(`/${data.workspace.id}`);

  let queries = $state<SavedQuery[]>([]);
  let loading = $state(false);

  async function loadQueries() {
    if (!connectionId || !authState.accessToken) return;
    loading = true;
    const r = await queryApi.listSavedQueries(connectionId, { token: authState.accessToken });
    loading = false;
    if (r.ok) queries = r.data.saved_queries;
    else pushToast({ level: 'error', title: toUserMessage(r.error) });
  }

  $effect(() => {
    if (!connectionId) {
      queries = [];
      loading = false;
      return;
    }
    loading = true;
    void loadQueries();
  });

  async function deleteQuery(id: string) {
    if (!connectionId || !authState.accessToken) return;
    const r = await queryApi.deleteSavedQuery(connectionId, id, { token: authState.accessToken });
    if (r.ok) { queries = queries.filter(q => q.id !== id); pushToast({ level: 'info', title: 'Query deleted' }); }
    else pushToast({ level: 'error', title: toUserMessage(r.error) });
  }
</script>

<svelte:head><title>Queries — {data.workspace.name}</title></svelte:head>

<div style="max-width:960px;">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:20px;">
    <div>
      <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 4px;">Queries</h1>
      <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0;">Your saved SQL queries.</p>
    </div>
    <a href="{workspaceBase}/queries/new"><Button variant="primary" size="sm">New query</Button></a>
  </div>

  {#if !connectionId}
    <EmptyState title="No connection selected" description="Choose a connection from the sidebar to view saved queries." />
  {:else if loading}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else if queries.length === 0}
    <EmptyState title="No saved queries" description="Write and save SQL queries to access them later.">
      <a href="{workspaceBase}/queries/new"><Button variant="primary" size="sm">New query</Button></a>
    </EmptyState>
  {:else}
    <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;">
      {#each queries as q, i (q.id)}
        <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;{i > 0 ? 'border-top:1px solid var(--border);' : ''}">
          <a href="{workspaceBase}/queries/{q.id}" style="flex:1;min-width:0;text-decoration:none;">
            <span style="font-size:0.8125rem;font-weight:600;color:var(--text-primary);display:block;">{q.name}</span>
            <span style="font-size:0.6875rem;color:var(--text-muted);display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--font-mono);">{q.sql.slice(0, 80)}</span>
          </a>
          <Button variant="ghost" size="sm" onclick={() => deleteQuery(q.id)}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14H7L5 6"/></svg>
          </Button>
        </div>
      {/each}
    </div>
  {/if}
</div>
