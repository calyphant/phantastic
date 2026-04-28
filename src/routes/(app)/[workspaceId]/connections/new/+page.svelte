<script lang="ts">
  import type { PageProps } from './$types';
  import Button from '$lib/components/Button.svelte';
  import { goto } from '$app/navigation';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage, isConnectionReachable, getErrorAction } from '$lib/api/errors';
  import * as connectionsApi from '$lib/api/connections';

  let { data }: PageProps = $props();
  const workspaceBase = $derived(`/${data.workspace.id}`);

  let name = $state('');
  let url = $state('');
  let testing = $state(false);
  let testResult = $state<{ success: boolean; error?: string | null; pg_version?: string; cloud_provider?: string } | null>(null);
  let saving = $state(false);

  async function testConnection() {
    if (!url.trim() || !authState.accessToken) return;
    testing = true; testResult = null;
    const r = await connectionsApi.testConnection({ url: url.trim() }, { token: authState.accessToken });
    testing = false;
    if (!r.ok) { testResult = { success: false, error: toUserMessage(r.error) }; return; }
    if (!isConnectionReachable(r)) { testResult = { success: false, error: r.data.error ?? 'Connection failed' }; return; }
    testResult = r.data;
  }

  async function create() {
    if (!url.trim() || !name.trim() || !authState.accessToken) return;
    saving = true;
    const r = await connectionsApi.createConnection({ url: url.trim(), name: name.trim() }, { token: authState.accessToken });
    saving = false;
    if (!r.ok) {
      const action = getErrorAction(r.error);
      pushToast({ level: action === 'upgrade' ? 'warning' : 'error', title: toUserMessage(r.error) });
      return;
    }
    workspaceState.upsertConnection(r.data);
    pushToast({ level: 'success', title: `${name} connected` });
    goto(`${workspaceBase}/connections/${r.data.id}`);
  }
</script>

<svelte:head><title>New Connection — {data.workspace.name}</title></svelte:head>

<div style="max-width:560px;">
  <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 4px;">Add Connection</h1>
  <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0 0 24px;">Connect a PostgreSQL database.</p>

  <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:20px;">
    <div style="margin-bottom:12px;">
      <label for="c-name" style="display:block;font-size:0.75rem;font-weight:600;color:var(--text-secondary);margin-bottom:4px;">Name</label>
      <input id="c-name" type="text" bind:value={name} placeholder="Production DB" style="width:100%;padding:8px 12px;font-size:0.8125rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;color:var(--text-primary);outline:none;" />
    </div>
    <div style="margin-bottom:12px;">
      <label for="c-url" style="display:block;font-size:0.75rem;font-weight:600;color:var(--text-secondary);margin-bottom:4px;">Connection URL</label>
      <input id="c-url" type="text" bind:value={url} placeholder="postgresql://user:pass@host:5432/db" style="width:100%;padding:8px 12px;font-size:0.8125rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;color:var(--text-primary);outline:none;font-family:var(--font-mono);" />
    </div>

    {#if testResult}
      <div style="padding:8px 12px;border-radius:8px;font-size:0.75rem;font-weight:500;margin-bottom:12px;display:flex;align-items:center;gap:6px;
        background:{testResult.success ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.1)'};color:{testResult.success ? '#22c55e' : '#ef4444'};">
        {testResult.success ? `✓ Connected — PG ${testResult.pg_version} (${testResult.cloud_provider})` : testResult.error ?? 'Failed'}
      </div>
    {/if}

    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <a href="{workspaceBase}/connections"><Button variant="ghost" size="sm">Cancel</Button></a>
      <Button variant="secondary" size="sm" loading={testing} disabled={!url.trim()} onclick={testConnection}>Test</Button>
      <Button variant="primary" size="sm" loading={saving} disabled={!url.trim() || !name.trim()} onclick={create}>Connect</Button>
    </div>
  </div>
</div>
