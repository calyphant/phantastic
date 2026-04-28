<script lang="ts">
  import type { PageProps } from './$types';
  import Button from '$lib/components/Button.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import EmptyState from '$lib/components/EmptyState.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as extensionsApi from '$lib/api/extensions';
  import type { Extension } from '$lib/api/types';

  let { data }: PageProps = $props();
  const connectionId = $derived(workspaceState.currentConnectionId);
  const isReadOnly = $derived(workspaceState.isReadOnly);

  let extensions = $state<Extension[]>([]);
  let loading = $state(true);
  let toggling = $state<string | null>(null);

  async function loadExtensions() {
    if (!connectionId || !authState.accessToken) return;
    loading = true;
    const r = await extensionsApi.listExtensions(connectionId, { token: authState.accessToken });
    loading = false;
    if (r.ok) extensions = r.data.extensions;
    else pushToast({ level: 'error', title: toUserMessage(r.error) });
  }

  $effect(() => {
    if (!connectionId) {
      extensions = [];
      loading = false;
      return;
    }
    loading = true;
    void loadExtensions();
  });

  async function toggleExtension(ext: Extension) {
    if (!connectionId || !authState.accessToken) return;
    toggling = ext.name;
    if (ext.installed) {
      const r = await extensionsApi.disableExtension(connectionId, ext.name, { cascade: false }, { token: authState.accessToken });
      if (r.ok) { ext.installed = false; pushToast({ level: 'info', title: `${ext.name} disabled` }); }
      else pushToast({ level: 'error', title: toUserMessage(r.error) });
    } else {
      const r = await extensionsApi.enableExtension(connectionId, { name: ext.name }, { token: authState.accessToken });
      if (r.ok) { ext.installed = true; pushToast({ level: 'success', title: `${ext.name} enabled` }); }
      else pushToast({ level: 'error', title: toUserMessage(r.error) });
    }
    toggling = null;
  }
</script>

<svelte:head><title>Extensions — {data.workspace.name}</title></svelte:head>

<div style="max-width:960px;">
  <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 4px;">Extensions</h1>
  <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0 0 20px;">Manage PostgreSQL extensions.</p>

  {#if !connectionId}
    <EmptyState title="No connection selected" description="Choose a connection from the sidebar to manage extensions." />
  {:else if loading}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else}
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px;">
      {#each extensions as ext (ext.name)}
        <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:0.8125rem;font-weight:600;color:var(--text-primary);">{ext.name}</span>
            {#if ext.installed}
              <span style="font-size:0.5625rem;padding:2px 6px;border-radius:999px;background:rgba(34,197,94,0.12);color:#22c55e;font-weight:700;text-transform:uppercase;">Installed</span>
            {/if}
          </div>
          <p style="font-size:0.75rem;color:var(--text-secondary);margin:0;line-height:1.4;">{ext.description ?? 'No description'}</p>
          <span style="font-size:0.6875rem;color:var(--text-muted);">v{ext.default_version}</span>
          {#if !isReadOnly}
            <Button variant={ext.installed ? 'ghost' : 'secondary'} size="sm" loading={toggling === ext.name} onclick={() => toggleExtension(ext)}>
              {ext.installed ? 'Disable' : 'Enable'}
            </Button>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</div>
