<script lang="ts">
  import type { PageProps } from './$types';
  import Button from '$lib/components/Button.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as schema from '$lib/api/schema';
  import type { SyncDiffResponse } from '$lib/api/types';

  let { data }: PageProps = $props();
  const connectionId = $derived(workspaceState.currentConnectionId);
  let targetId = $state('');
  let diffResult = $state<SyncDiffResponse | null>(null);
  let loading = $state(false);

  const others = $derived(workspaceState.connections.filter(c => c.id !== connectionId));

  async function runDiff() {
    if (!connectionId || !targetId || !authState.accessToken) return;
    loading = true; diffResult = null;
    const r = await schema.syncDiff(connectionId, { target_connection_id: targetId }, { token: authState.accessToken });
    loading = false;
    if (!r.ok) { pushToast({ level: 'error', title: toUserMessage(r.error) }); return; }
    diffResult = r.data;
  }
</script>

<svelte:head><title>Schema Diff — {data.workspace.name}</title></svelte:head>

<div style="max-width:800px;">
  <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 20px;">Schema Diff</h1>
  <div style="display:flex;gap:12px;align-items:flex-end;margin-bottom:20px;">
    <div style="flex:1;">
      <label for="diff-target" style="display:block;font-size:0.75rem;font-weight:600;color:var(--text-secondary);margin-bottom:4px;">Compare against</label>
      <select id="diff-target" bind:value={targetId} style="width:100%;padding:8px 12px;font-size:0.8125rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;color:var(--text-primary);">
        <option value="">Select connection…</option>
        {#each others as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
      </select>
    </div>
    <Button variant="primary" size="sm" loading={loading} disabled={!targetId} onclick={runDiff}>Compare</Button>
  </div>
  {#if loading}<div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else if diffResult}
    <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;">
      <div style="padding:16px;font-size:0.8125rem;font-weight:600;color:var(--text-primary);">
        {diffResult.changes.length > 0 ? `${diffResult.changes.length} differences found` : 'Schemas are identical'}
      </div>
      {#if diffResult.changes.length > 0}
        <div style="border-top:1px solid var(--border);padding:16px;">
          {#each diffResult.changes as change, i (i)}
            <div style="padding:8px 0;{i > 0 ? 'border-top:1px solid var(--border);' : ''}">
              <span style="font-size:0.75rem;font-weight:600;color:var(--text-primary);">{change.object_type} {change.object_name}</span>
              <span style="font-size:0.6875rem;padding:2px 6px;border-radius:4px;margin-left:8px;background:rgba(99,102,241,0.1);color:var(--accent);">{change.kind}</span>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</div>
