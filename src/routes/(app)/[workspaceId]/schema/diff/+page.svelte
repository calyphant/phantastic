<script lang="ts">
  import type { PageProps } from './$types';
  import Button from '$lib/components/Button.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import EmptyState from '$lib/components/EmptyState.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as schema from '$lib/api/schema';
  import type { DiffJobResponse } from '$lib/api/types';

  let { data }: PageProps = $props();
  const connectionId = $derived(workspaceState.currentConnectionId);
  let targetId = $state('');
  let diffJob = $state<DiffJobResponse | null>(null);
  let loading = $state(false);
  let polling = $state(false);
  let _pollTimer = $state<ReturnType<typeof setTimeout> | null>(null);

  const others = $derived(workspaceState.connections.filter(c => c.id !== connectionId));

  function stopPolling() {
    if (_pollTimer) clearTimeout(_pollTimer);
    _pollTimer = null;
    polling = false;
  }

  function scheduleNextPoll(jobId: string) {
    _pollTimer = setTimeout(() => {
      void pollJob(jobId);
    }, 2000);
  }

  async function pollJob(jobId: string) {
    if (!authState.accessToken) return;
    const r = await schema.getDiffJobStatus(jobId, { token: authState.accessToken });
    if (!r.ok) {
      stopPolling();
      pushToast({ level: 'error', title: toUserMessage(r.error) });
      return;
    }
    diffJob = r.data;

    if (r.data.status === 'PENDING' || r.data.status === 'PROCESSING') {
      polling = true;
      scheduleNextPoll(jobId);
      return;
    }
    stopPolling();
  }

  async function runDiff() {
    if (!connectionId || !targetId || !authState.accessToken) return;
    stopPolling();
    loading = true;
    diffJob = null;
    const r = await schema.startSchemaDiff(
      {
        source_connection_id: connectionId,
        target_connection_id: targetId,
        schema_name: 'public',
      },
      { token: authState.accessToken },
    );
    loading = false;
    if (!r.ok) { pushToast({ level: 'error', title: toUserMessage(r.error) }); return; }
    diffJob = r.data;
    if (r.data.status === 'PENDING' || r.data.status === 'PROCESSING') {
      polling = true;
      scheduleNextPoll(r.data.job_id);
    }
  }

  $effect(() => {
    return () => stopPolling();
  });
</script>

<svelte:head><title>Schema Diff — {data.workspace.name}</title></svelte:head>

<div style="max-width:800px;">
  <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 20px;">Schema Diff</h1>
  {#if !connectionId}
    <EmptyState title="No connection selected" description="Choose a source connection from the sidebar before running a diff." />
  {:else}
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
  {#if loading || polling}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else if diffJob}
    <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;">
      <div style="padding:16px;font-size:0.8125rem;font-weight:600;color:var(--text-primary);">
        {#if diffJob.status === 'COMPLETED'}
          {diffJob.result && diffJob.result.length > 0 ? `${diffJob.result.length} differences found` : 'Schemas are identical'}
        {:else if diffJob.status === 'FAILED'}
          Diff failed
        {:else if diffJob.status === 'TIMEOUT'}
          Diff timed out
        {/if}
      </div>
      {#if diffJob.status === 'FAILED' || diffJob.status === 'TIMEOUT'}
        <div style="border-top:1px solid var(--border);padding:16px;color:var(--danger,#ef4444);font-size:0.8125rem;">
          {diffJob.error ?? 'Schema diff did not complete successfully.'}
        </div>
      {:else if diffJob.status === 'COMPLETED' && diffJob.result && diffJob.result.length > 0}
        <div style="border-top:1px solid var(--border);padding:16px;">
          {#each diffJob.result as change, i (i)}
            <div style="padding:8px 0;{i > 0 ? 'border-top:1px solid var(--border);' : ''}">
              <span style="font-size:0.75rem;font-weight:600;color:var(--text-primary);">{change.object_type} {change.object_name}</span>
              <span style="font-size:0.6875rem;padding:2px 6px;border-radius:4px;margin-left:8px;background:rgba(99,102,241,0.1);color:var(--accent);">{change.kind}</span>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
  {/if}
</div>
