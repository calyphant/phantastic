<script lang="ts">
  import type { PageProps } from './$types';
  import { page } from '$app/stores';
  import Button from '$lib/components/Button.svelte';
  import StatusPill from '$lib/components/StatusPill.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import ConfirmModal from '$lib/components/ConfirmModal.svelte';
  import { goto } from '$app/navigation';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { connectionsState } from '$lib/states/connections.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as connectionsApi from '$lib/api/connections';
  import type { ConnectionResponse } from '$lib/api/types';

  let { data }: PageProps = $props();
  const connId = $derived(($page.params as Record<string, string>).connectionId);
  const workspaceBase = $derived(`/${data.workspace.id}`);

  const conn = $derived(workspaceState.connections.find((c: ConnectionResponse) => c.id === connId) ?? null);

  let pinging = $state(false);
  let showDelete = $state(false);
  let deleting = $state(false);

  $effect(() => {
    if (connId && authState.accessToken) {
      workspaceState.currentConnectionId = connId;
      connectionsState.startHeartbeat(connId, authState.accessToken);
    }
  });

  async function pingConnection() {
    if (!connId || !authState.accessToken) return;
    pinging = true;
    const r = await connectionsApi.pingConnection(connId, { token: authState.accessToken });
    pinging = false;
    if (r.ok && r.data.success) pushToast({ level: 'success', title: 'Pong! Connection is alive.' });
    else pushToast({ level: 'error', title: r.ok ? 'Ping failed' : toUserMessage(r.error) });
  }

  async function deleteConn() {
    if (!connId || !authState.accessToken) return;
    deleting = true;
    const r = await connectionsApi.deleteConnection(connId, { token: authState.accessToken });
    deleting = false;
    if (r.ok) {
      workspaceState.removeConnection(connId);
      pushToast({ level: 'info', title: 'Connection removed' });
      goto(`${workspaceBase}/connections`);
    } else pushToast({ level: 'error', title: toUserMessage(r.error) });
    showDelete = false;
  }
</script>

<svelte:head><title>{conn?.name ?? 'Connection'} — {data.workspace.name}</title></svelte:head>

<div style="max-width:720px;">
  {#if !conn}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else}
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:24px;">
      <div>
        <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 4px;">{conn.name}</h1>
        <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0;">{conn.host}:{conn.port}/{conn.database}</p>
      </div>
      <StatusPill status={conn.status} />
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px;margin-bottom:24px;">
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px;">
        <span style="font-size:0.6875rem;color:var(--text-muted);text-transform:uppercase;font-weight:600;">Provider</span>
        <span style="display:block;font-size:0.9375rem;font-weight:700;color:var(--text-primary);text-transform:capitalize;margin-top:4px;">{conn.cloud_provider}</span>
      </div>
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px;">
        <span style="font-size:0.6875rem;color:var(--text-muted);text-transform:uppercase;font-weight:600;">PostgreSQL</span>
        <span style="display:block;font-size:0.9375rem;font-weight:700;color:var(--text-primary);margin-top:4px;">{conn.pg_version}</span>
      </div>
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px;">
        <span style="font-size:0.6875rem;color:var(--text-muted);text-transform:uppercase;font-weight:600;">Access</span>
        <span style="display:block;font-size:0.9375rem;font-weight:700;color:var(--text-primary);margin-top:4px;">{conn.capabilities.privileges.is_read_only ? 'Read-only' : 'Read/Write'}</span>
      </div>
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px;">
        <span style="font-size:0.6875rem;color:var(--text-muted);text-transform:uppercase;font-weight:600;">pgvector</span>
        <span style="display:block;font-size:0.9375rem;font-weight:700;color:var(--text-primary);margin-top:4px;">{conn.capabilities.has_pgvector ? 'Yes' : 'No'}</span>
      </div>
    </div>

    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <Button variant="secondary" size="sm" loading={pinging} onclick={pingConnection}>Ping</Button>
      <a href="{workspaceBase}/schema"><Button variant="secondary" size="sm">Schema</Button></a>
      <a href="{workspaceBase}/data"><Button variant="secondary" size="sm">Data</Button></a>
      <a href="{workspaceBase}/monitoring"><Button variant="secondary" size="sm">Monitoring</Button></a>
      <div style="margin-left:auto;">
        <Button variant="danger" size="sm" onclick={() => showDelete = true}>Delete</Button>
      </div>
    </div>
  {/if}
</div>

<ConfirmModal open={showDelete} title="Remove connection?" description="This permanently deletes the connection and scrubs the encrypted URL." confirmLabel="Remove" loading={deleting} onconfirm={deleteConn} oncancel={() => showDelete = false} />
