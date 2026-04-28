<script lang="ts">
  import type { PageProps } from './$types';
  import { page } from '$app/stores';
  import Button from '$lib/components/Button.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as queryApi from '$lib/api/query';

  let { data }: PageProps = $props();
  const queryId = $derived(($page.params as Record<string, string>).queryId);
  const connectionId = $derived(workspaceState.currentConnectionId);

  let sql = $state('');
  let queryName = $state('');
  let results = $state<Record<string, unknown>[]>([]);
  let resultColumns = $state<string[]>([]);
  let running = $state(false);
  let saving = $state(false);
  let error = $state('');
  let rowCount = $state(0);
  let executionMs = $state(0);

  // Load saved query if editing (list then find — no getSavedQuery endpoint)
  $effect(() => {
    if (queryId !== 'new' && connectionId && authState.accessToken) {
      loadSavedQuery();
    }
  });

  async function loadSavedQuery() {
    if (!connectionId || !authState.accessToken) return;
    const r = await queryApi.listSavedQueries(connectionId, { token: authState.accessToken });
    if (r.ok) {
      const found = r.data.saved_queries.find(q => q.id === queryId);
      if (found) { sql = found.sql; queryName = found.name; }
      else pushToast({ level: 'error', title: 'Query not found' });
    } else pushToast({ level: 'error', title: toUserMessage(r.error) });
  }

  async function runQuery() {
    if (!sql.trim() || !connectionId || !authState.accessToken) return;
    running = true; error = ''; results = []; resultColumns = [];
    const start = Date.now();
    const r = await queryApi.executeQuery(connectionId, { sql: sql.trim() }, { token: authState.accessToken });
    executionMs = Date.now() - start;
    running = false;
    if (!r.ok) { error = toUserMessage(r.error); return; }
    results = r.data.rows ?? [];
    resultColumns = r.data.columns ?? (results.length > 0 ? Object.keys(results[0]) : []);
    rowCount = r.data.row_count ?? results.length;
  }

  async function saveQuery() {
    if (!sql.trim() || !queryName.trim() || !connectionId || !authState.accessToken) return;
    saving = true;
    // Only saveQuery exists — save always creates. For updates, delete + re-save.
    const r = await queryApi.saveQuery(connectionId, { name: queryName, sql }, { token: authState.accessToken });
    saving = false;
    if (r.ok) pushToast({ level: 'success', title: 'Query saved' });
    else pushToast({ level: 'error', title: toUserMessage(r.error) });
  }
</script>

<svelte:head><title>{queryName || 'New Query'} — {data.workspace.name}</title></svelte:head>

<div style="max-width:100%;display:flex;flex-direction:column;gap:16px;">
  <div style="display:flex;justify-content:space-between;align-items:center;">
    <input type="text" bind:value={queryName} placeholder="Query name…" style="font-size:1.125rem;font-weight:700;color:var(--text-primary);background:none;border:none;outline:none;flex:1;" />
    <div style="display:flex;gap:8px;">
      <Button variant="secondary" size="sm" loading={saving} disabled={!queryName.trim() || !sql.trim()} onclick={saveQuery}>Save</Button>
      <Button variant="primary" size="sm" loading={running} disabled={!sql.trim()} onclick={runQuery}>Run ▶</Button>
    </div>
  </div>

  <textarea bind:value={sql} placeholder="SELECT * FROM users LIMIT 100;" rows="8" style="width:100%;padding:16px;font-size:0.8125rem;font-family:var(--font-mono);background:var(--surface);border:1px solid var(--border);border-radius:12px;color:var(--text-primary);outline:none;resize:vertical;line-height:1.6;"></textarea>

  {#if running}
    <div style="display:flex;justify-content:center;padding:32px;"><Spinner size="md" /></div>
  {:else if error}
    <div style="padding:12px 16px;background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.2);border-radius:8px;font-size:0.8125rem;color:#ef4444;">{error}</div>
  {:else if results.length > 0}
    <span style="font-size:0.75rem;color:var(--text-muted);">{rowCount} rows · {executionMs}ms</span>
    <div style="overflow-x:auto;border:1px solid var(--border);border-radius:12px;">
      <table style="width:100%;border-collapse:collapse;font-size:0.75rem;">
        <thead>
          <tr>
            {#each resultColumns as col (col)}
              <th style="padding:8px 12px;text-align:left;font-weight:600;color:var(--text-muted);border-bottom:1px solid var(--border);background:var(--surface);white-space:nowrap;font-size:0.6875rem;">{col}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each results as row, i (i)}
            <tr style="border-bottom:1px solid var(--border);">
              {#each resultColumns as col (col)}
                <td style="padding:6px 12px;color:var(--text-primary);max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--font-mono);font-size:0.6875rem;">{row[col] === null ? 'NULL' : String(row[col])}</td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</div>
