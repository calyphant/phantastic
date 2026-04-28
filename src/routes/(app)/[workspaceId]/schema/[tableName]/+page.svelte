<script lang="ts">
  import { page } from '$app/stores';
  import Button from '$lib/components/Button.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import ConfirmModal from '$lib/components/ConfirmModal.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as schema from '$lib/api/schema';
  import type { ColumnDefinition, SqlPreviewResponse } from '$lib/api/types';

  let { data } = $props();
  const tableName = $derived(($page.params as Record<string, string>).tableName);
  const connectionId = $derived(workspaceState.currentConnectionId);
  const isReadOnly = $derived(workspaceState.isReadOnly);

  let columns = $state<ColumnDefinition[]>([]);
  let loading = $state(true);
  let dropCol = $state<string | null>(null);
  let dropPreview = $state<SqlPreviewResponse | null>(null);
  let dropping = $state(false);

  async function loadColumns() {
    if (!connectionId || !authState.accessToken) return;
    loading = true;
    const r = await schema.getTableDetail(connectionId, tableName, { token: authState.accessToken });
    loading = false;
    if (r.ok) { columns = r.data.columns ?? []; }
    else { pushToast({ level: 'error', title: toUserMessage(r.error) }); }
  }

  $effect(() => { if (connectionId) loadColumns(); });

  async function initDropCol(colName: string) {
    if (!connectionId || !authState.accessToken) return;
    const r = await schema.dropColumn(connectionId, { table_name: tableName, column_name: colName, dry_run: true }, { token: authState.accessToken });
    if (!r.ok) { pushToast({ level: 'error', title: toUserMessage(r.error) }); return; }
    dropPreview = r.data; dropCol = colName;
  }

  async function confirmDropCol() {
    if (!dropCol || !dropPreview?.confirm_token || !connectionId || !authState.accessToken) return;
    dropping = true;
    const r = await schema.dropColumn(connectionId, { table_name: tableName, column_name: dropCol, confirmed: true, confirm_token: dropPreview.confirm_token }, { token: authState.accessToken });
    dropping = false;
    if (!r.ok) { pushToast({ level: 'error', title: toUserMessage(r.error) }); }
    else { pushToast({ level: 'success', title: `Column ${dropCol} dropped` }); columns = columns.filter(c => c.name !== dropCol); }
    dropCol = null; dropPreview = null;
  }
</script>

<svelte:head><title>{tableName} — Schema — {data.workspace.name}</title></svelte:head>

<div style="max-width:960px;">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:20px;">
    <div>
      <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 4px;">{tableName}</h1>
      <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0;">{columns.length} columns</p>
    </div>
    <a href="/{data.workspace.id}/data/{tableName}"><Button variant="secondary" size="sm">View data</Button></a>
  </div>

  {#if loading}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else}
    <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;">
      <div style="display:grid;grid-template-columns:1fr 120px 60px 80px 40px;padding:8px 16px;font-size:0.6875rem;font-weight:600;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.05em;border-bottom:1px solid var(--border);">
        <span>Name</span><span>Type</span><span>Null</span><span>Default</span><span></span>
      </div>
      {#each columns as col (col.name)}
        <div style="display:grid;grid-template-columns:1fr 120px 60px 80px 40px;align-items:center;padding:10px 16px;border-bottom:1px solid var(--border);">
          <span style="font-size:0.8125rem;font-weight:600;color:var(--text-primary);">
            {col.name}
            {#if col.primary_key}<span style="font-size:0.5625rem;margin-left:4px;padding:1px 4px;border-radius:4px;background:rgba(99,102,241,0.15);color:var(--accent);font-weight:700;">PK</span>{/if}
          </span>
          <span style="font-size:0.75rem;color:var(--text-secondary);font-family:var(--font-mono);">{col.data_type}</span>
          <span style="font-size:0.75rem;color:var(--text-muted);">{col.nullable ? 'YES' : 'NO'}</span>
          <span style="font-size:0.6875rem;color:var(--text-muted);font-family:var(--font-mono);overflow:hidden;text-overflow:ellipsis;">{col.default ?? '—'}</span>
          {#if !isReadOnly && !col.primary_key}
            <button onclick={() => initDropCol(col.name)} style="background:none;border:none;color:var(--text-muted);cursor:pointer;padding:2px;" title="Drop column">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14H7L5 6"/></svg>
            </button>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</div>

<ConfirmModal open={dropCol !== null} title="Drop column {dropCol}?" description="This will permanently remove this column and all its data." sql={dropPreview?.sql ?? []} confirmLabel="Drop column" loading={dropping} onconfirm={confirmDropCol} oncancel={() => { dropCol = null; dropPreview = null; }} />
