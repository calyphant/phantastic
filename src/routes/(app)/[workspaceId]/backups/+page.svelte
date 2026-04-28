<script lang="ts">
  import type { PageProps } from './$types';
  import Button from '$lib/components/Button.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import EmptyState from '$lib/components/EmptyState.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as backupsApi from '$lib/api/backups';
  import type { Backup } from '$lib/api/types';

  let { data }: PageProps = $props();
  const connectionId = $derived(workspaceState.currentConnectionId);

  let backups = $state<Backup[]>([]);
  let loading = $state(true);
  let creating = $state(false);

  async function loadBackups() {
    if (!connectionId || !authState.accessToken) return;
    loading = true;
    const r = await backupsApi.listBackups(connectionId, { token: authState.accessToken });
    loading = false;
    if (r.ok) backups = r.data.backups;
    else pushToast({ level: 'error', title: toUserMessage(r.error) });
  }

  $effect(() => {
    if (!connectionId) {
      backups = [];
      loading = false;
      return;
    }
    loading = true;
    void loadBackups();
  });

  async function createBackup() {
    if (!connectionId || !authState.accessToken) return;
    creating = true;
    const r = await backupsApi.createBackup(connectionId, {}, { token: authState.accessToken });
    creating = false;
    if (r.ok) { pushToast({ level: 'success', title: 'Backup started' }); loadBackups(); }
    else pushToast({ level: 'error', title: toUserMessage(r.error) });
  }
</script>

<svelte:head><title>Backups — {data.workspace.name}</title></svelte:head>

<div style="max-width:960px;">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:20px;">
    <div>
      <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 4px;">Backups</h1>
      <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0;">Schema snapshots and restore points.</p>
    </div>
    <Button variant="primary" size="sm" loading={creating} onclick={createBackup}>Create backup</Button>
  </div>

  {#if !connectionId}
    <EmptyState title="No connection selected" description="Choose a connection from the sidebar to view backups." />
  {:else if loading}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else if backups.length === 0}
    <EmptyState title="No backups" description="Create a backup to snapshot your current schema." />
  {:else}
    <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;">
      {#each backups as b, i (b.id)}
        <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;{i > 0 ? 'border-top:1px solid var(--border);' : ''}">
          <div>
            <span style="font-size:0.8125rem;font-weight:600;color:var(--text-primary);">{b.label ?? b.id.slice(0, 8)}</span>
            <span style="display:block;font-size:0.6875rem;color:var(--text-muted);">{new Date(b.created_at).toLocaleString()} · {b.size_bytes != null ? (b.size_bytes / 1024 / 1024).toFixed(1) + ' MB' : '—'}</span>
          </div>
          <span style="font-size:0.5625rem;padding:2px 6px;border-radius:999px;font-weight:700;text-transform:uppercase;
            background:{b.status === 'completed' ? 'rgba(34,197,94,0.12)' : b.status === 'failed' ? 'rgba(239,68,68,0.12)' : 'rgba(234,179,8,0.12)'};
            color:{b.status === 'completed' ? '#22c55e' : b.status === 'failed' ? '#ef4444' : '#eab308'};">{b.status}</span>
        </div>
      {/each}
    </div>
  {/if}
</div>
