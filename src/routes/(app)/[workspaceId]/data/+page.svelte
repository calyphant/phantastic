<script lang="ts">
  import type { PageProps } from './$types';
  import Spinner from '$lib/components/Spinner.svelte';
  import EmptyState from '$lib/components/EmptyState.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as tables from '$lib/api/tables';
  import type { TableListResponse, TableSummary } from '$lib/api/types';

  let { data }: PageProps = $props();
  const connectionId = $derived(workspaceState.currentConnectionId);
  const workspaceBase = $derived(`/${data.workspace.id}`);

  let tableList = $state<TableListResponse | null>(null);
  let loading = $state(false);
  let search = $state('');

  async function loadTables() {
    if (!connectionId || !authState.accessToken) return;
    loading = true;
    const r = await tables.listTables(connectionId, { token: authState.accessToken });
    loading = false;
    if (r.ok) tableList = r.data;
    else pushToast({ level: 'error', title: toUserMessage(r.error) });
  }

  $effect(() => {
    if (!connectionId) {
      tableList = null;
      loading = false;
      return;
    }
    loading = true;
    void loadTables();
  });

  const filtered = $derived(
    (tableList?.tables ?? []).filter((t: TableSummary) => !search || t.table_name.toLowerCase().includes(search.toLowerCase()))
  );
</script>

<svelte:head><title>Data — {data.workspace.name}</title></svelte:head>

<div style="max-width:960px;">
  <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 4px;">Data Explorer</h1>
  <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0 0 20px;">Browse and edit your table data.</p>

  <input type="text" bind:value={search} placeholder="Search tables…" style="width:100%;max-width:360px;padding:8px 12px;font-size:0.8125rem;background:var(--surface);border:1px solid var(--border);border-radius:8px;color:var(--text-primary);outline:none;margin-bottom:16px;" />

  {#if !connectionId}
    <EmptyState title="No connection selected" description="Choose a connection from the sidebar to browse data." />
  {:else if loading}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else if filtered.length === 0}
    <EmptyState title="No tables found" description={search ? 'Try a different search.' : 'No tables in this connection.'} />
  {:else}
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;">
      {#each filtered as t (t.table_name)}
        <a href="{workspaceBase}/data/{t.table_name}" style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px;text-decoration:none;transition:border-color 0.15s,background 0.15s;" class="data-card">
          <span style="font-size:0.8125rem;font-weight:600;color:var(--text-primary);display:block;margin-bottom:4px;">{t.table_name}</span>
          <span style="font-size:0.6875rem;color:var(--text-muted);">{t.column_count} cols · ~{t.row_estimate.toLocaleString()} rows</span>
        </a>
      {/each}
    </div>
  {/if}
</div>

<style>:global(.data-card:hover) { border-color: var(--accent) !important; background: var(--surface-hover) !important; }</style>
