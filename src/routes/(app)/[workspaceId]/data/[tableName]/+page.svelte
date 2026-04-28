<script lang="ts">
  import type { PageProps } from './$types';
  import { page } from '$app/stores';
  import Button from '$lib/components/Button.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import EmptyState from '$lib/components/EmptyState.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as tablesApi from '$lib/api/tables';

  let { data }: PageProps = $props();
  const tableName = $derived(($page.params as Record<string, string>).tableName);
  const connectionId = $derived(workspaceState.currentConnectionId);

  let rows = $state<Record<string, unknown>[]>([]);
  let columns = $state<string[]>([]);
  let total = $state(0);
  let loading = $state(true);
  let pageNum = $state(1);
  const pageSize = 50;

  async function loadRows() {
    if (!connectionId || !authState.accessToken) return;
    loading = true;
    const r = await tablesApi.queryRows(connectionId, tableName, { limit: pageSize, offset: (pageNum - 1) * pageSize }, { token: authState.accessToken });
    loading = false;
    if (r.ok) {
      rows = r.data.rows;
      columns = r.data.columns ?? (rows.length > 0 ? Object.keys(rows[0]) : []);
      total = r.data.total;
    } else pushToast({ level: 'error', title: toUserMessage(r.error) });
  }

  $effect(() => {
    if (!connectionId) {
      rows = [];
      columns = [];
      total = 0;
      loading = false;
      return;
    }
    loading = true;
    void loadRows();
  });

  const totalPages = $derived(Math.max(1, Math.ceil(total / pageSize)));
</script>

<svelte:head><title>{tableName} — Data — {data.workspace.name}</title></svelte:head>

<div style="max-width:100%;">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:16px;">
    <div>
      <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 4px;">{tableName}</h1>
      <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0;">{total.toLocaleString()} rows</p>
    </div>
    <a href="/{data.workspace.id}/schema/{tableName}"><Button variant="secondary" size="sm">Schema</Button></a>
  </div>

  {#if !connectionId}
    <EmptyState title="No connection selected" description="Choose a connection from the sidebar to view table rows." />
  {:else if loading}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else if rows.length === 0}
    <div style="text-align:center;padding:48px;color:var(--text-muted);font-size:0.8125rem;">No rows in this table.</div>
  {:else}
    <div style="overflow-x:auto;border:1px solid var(--border);border-radius:12px;">
      <table style="width:100%;border-collapse:collapse;font-size:0.75rem;">
        <thead>
          <tr>
            {#each columns as col (col)}
              <th style="padding:8px 12px;text-align:left;font-weight:600;color:var(--text-muted);border-bottom:1px solid var(--border);background:var(--surface);white-space:nowrap;font-size:0.6875rem;text-transform:uppercase;letter-spacing:0.03em;">{col}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each rows as row, i (i)}
            <tr style="border-bottom:1px solid var(--border);{i % 2 === 1 ? 'background:rgba(255,255,255,0.01);' : ''}">
              {#each columns as col (col)}
                <td style="padding:6px 12px;color:var(--text-primary);max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--font-mono);font-size:0.6875rem;">
                  {row[col] === null ? 'NULL' : String(row[col])}
                </td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;">
      <span style="font-size:0.75rem;color:var(--text-muted);">Page {pageNum} of {totalPages}</span>
      <div style="display:flex;gap:4px;">
        <Button variant="ghost" size="sm" disabled={pageNum <= 1} onclick={() => { pageNum--; loadRows(); }}>← Prev</Button>
        <Button variant="ghost" size="sm" disabled={pageNum >= totalPages} onclick={() => { pageNum++; loadRows(); }}>Next →</Button>
      </div>
    </div>
  {/if}
</div>
