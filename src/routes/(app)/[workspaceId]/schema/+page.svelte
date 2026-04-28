<script lang="ts">
  import Button from '$lib/components/Button.svelte';
  import EmptyState from '$lib/components/EmptyState.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import ConfirmModal from '$lib/components/ConfirmModal.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage, getErrorAction } from '$lib/api/errors';
  import * as schema from '$lib/api/schema';
  import type { SchemaTableSummary, SqlPreviewResponse, TableKind } from '$lib/api/types';

  let { data } = $props();

  const connectionId = $derived(workspaceState.currentConnectionId);
  const isReadOnly = $derived(workspaceState.isReadOnly);
  const workspaceBase = $derived(`/${data.workspace.id}`);

  let tables = $state<SchemaTableSummary[]>([]);
  let loading = $state(true);
  let schemaFilter = $state('public');
  let kindFilter = $state<TableKind | 'all'>('all');
  let search = $state('');

  // Create table state — used in the "Create table" form
  let _showCreate = $state(false);
  let _newTableName = $state('');
  let _creating = $state(false);

  // Drop table state
  let dropTarget = $state<string | null>(null);
  let dropPreview = $state<SqlPreviewResponse | null>(null);
  let dropping = $state(false);

  const filteredTables = $derived(
    tables.filter((t: SchemaTableSummary) => {
      if (kindFilter !== 'all' && t.kind !== kindFilter) return false;
      if (search && !t.name.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    })
  );

  async function loadTables() {
    if (!connectionId || !authState.accessToken) return;
    loading = true;
    const result = await schema.getTableList(connectionId, schemaFilter, { token: authState.accessToken });
    loading = false;
    if (result.ok) tables = result.data.tables;
    else pushToast({ level: 'error', title: toUserMessage(result.error) });
  }

  $effect(() => { if (connectionId && authState.accessToken) loadTables(); });

  async function exportSchema() {
    if (!connectionId || !authState.accessToken) return;
    const result = await schema.exportSchema(connectionId, schemaFilter, { token: authState.accessToken });
    if (!result.ok) { pushToast({ level: 'error', title: 'Export failed' }); return; }
    const url = URL.createObjectURL(result.data);
    const a = document.createElement('a');
    a.href = url; a.download = `${schemaFilter}_schema.sql`; a.click();
    URL.revokeObjectURL(url);
    pushToast({ level: 'success', title: 'Schema exported' });
  }

  async function initDrop(tableName: string) {
    if (!connectionId || !authState.accessToken) return;
    const result = await schema.dropTable(connectionId, tableName, { token: authState.accessToken }, { dryRun: true });
    if (!result.ok) { pushToast({ level: 'error', title: toUserMessage(result.error) }); return; }
    dropPreview = result.data; dropTarget = tableName;
  }

  async function confirmDrop() {
    if (!dropTarget || !dropPreview?.confirm_token || !connectionId || !authState.accessToken) return;
    dropping = true;
    const result = await schema.dropTable(connectionId, dropTarget, { token: authState.accessToken }, { confirmed: true, confirmToken: dropPreview.confirm_token });
    dropping = false;
    if (!result.ok) {
      const action = getErrorAction(result.error);
      if (action === 'forbidden') pushToast({ level: 'error', title: 'Read-only connection.' });
      else pushToast({ level: 'error', title: toUserMessage(result.error) });
    } else {
      pushToast({ level: 'success', title: `Table ${dropTarget} dropped` });
      tables = tables.filter((t: SchemaTableSummary) => t.name !== dropTarget);
    }
    dropTarget = null; dropPreview = null;
  }
</script>

<svelte:head><title>Schema — {data.workspace.name} — Calyphant</title></svelte:head>

<div class="ws-schema">
  <div class="ws-page-header" style="display:flex;justify-content:space-between;align-items:flex-start;">
    <div>
      <h1>Schema</h1>
      <p>Tables, views, and materialized views in your database.</p>
    </div>
    <div style="display:flex;gap:8px;">
      <Button variant="secondary" size="sm" onclick={exportSchema}>Export SQL</Button>
      <a href="{workspaceBase}/schema/diff"><Button variant="secondary" size="sm">Diff</Button></a>
      {#if !isReadOnly}
        <Button variant="primary" size="sm" onclick={() => _showCreate = true}>Create table</Button>
      {/if}
    </div>
  </div>

  <div style="display:flex;gap:12px;margin-bottom:16px;flex-wrap:wrap;">
    <div style="display:flex;align-items:center;gap:6px;">
      <label for="schema-filter" style="font-size:0.75rem;color:var(--text-muted);">Schema:</label>
      <select id="schema-filter" bind:value={schemaFilter} onchange={loadTables} style="padding:4px 8px;font-size:0.75rem;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text-primary);">
        <option value="public">public</option>
      </select>
    </div>
    <div style="display:flex;align-items:center;gap:6px;">
      <label for="kind-filter" style="font-size:0.75rem;color:var(--text-muted);">Kind:</label>
      <select id="kind-filter" bind:value={kindFilter} style="padding:4px 8px;font-size:0.75rem;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text-primary);">
        <option value="all">All</option>
        <option value="table">Tables</option>
        <option value="view">Views</option>
        <option value="materialized_view">Materialized views</option>
      </select>
    </div>
    <input type="text" bind:value={search} placeholder="Search tables…" style="flex:1;min-width:180px;padding:6px 10px;font-size:0.8125rem;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text-primary);outline:none;" />
  </div>

  {#if loading}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else if filteredTables.length === 0}
    <EmptyState title="No tables found" description={search ? 'Try a different search term.' : 'This schema has no tables yet.'} />
  {:else}
    <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;">
      <div style="display:grid;grid-template-columns:1fr 100px 100px 80px 40px;padding:8px 16px;font-size:0.6875rem;font-weight:600;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.05em;border-bottom:1px solid var(--border);">
        <span>Name</span><span>Kind</span><span>Columns</span><span>Rows (est)</span><span></span>
      </div>
      {#each filteredTables as table (table.name)}
        <div style="display:grid;grid-template-columns:1fr 100px 100px 80px 40px;align-items:center;padding:10px 16px;border-bottom:1px solid var(--border);transition:background 0.1s;" class="schema-row">
          <a href="{workspaceBase}/schema/{table.name}" style="font-size:0.8125rem;font-weight:600;color:var(--text-primary);text-decoration:none;">{table.name}</a>
          <span style="font-size:0.6875rem;color:var(--text-muted);text-transform:capitalize;">{table.kind.replace('_', ' ')}</span>
          <span style="font-size:0.8125rem;color:var(--text-secondary);">{table.column_count}</span>
          <span style="font-size:0.8125rem;color:var(--text-secondary);">~{table.row_count_estimate.toLocaleString()}</span>
          {#if !isReadOnly}
            <button onclick={() => initDrop(table.name)} style="background:none;border:none;color:var(--text-muted);cursor:pointer;padding:2px;" title="Drop table">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14H7L5 6"/></svg>
            </button>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</div>

<ConfirmModal open={dropTarget !== null} title="Drop table {dropTarget}?" description="This will permanently delete the table." sql={dropPreview?.sql ?? []} confirmLabel="Drop table" loading={dropping} onconfirm={confirmDrop} oncancel={() => { dropTarget = null; dropPreview = null; }} />

<style>
  .ws-schema { max-width: 960px; }
  .ws-schema h1 { font-size: 1.375rem; font-weight: 700; color: var(--text-primary); margin: 0 0 4px; }
  .ws-schema p { font-size: 0.8125rem; color: var(--text-secondary); margin: 0; }
  .ws-page-header { margin-bottom: 20px; }
  :global(.schema-row:hover) { background: var(--surface-hover, rgba(255,255,255,0.03)); }
</style>
