<script lang="ts">
  import type { PageProps } from './$types';
  import Button from '$lib/components/Button.svelte';
  import ConfirmModal from '$lib/components/ConfirmModal.svelte';
  import { goto } from '$app/navigation';
  import { authState } from '$lib/states/auth.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as teams from '$lib/api/teams';

  let { data }: PageProps = $props();

  const initialName = $derived(data.workspace.name);
  const initialSub = $derived(data.workspace.subdomain ?? '');
  let nameEdit = $state('');
  let subEdit = $state('');
  let nameInit = $state(false);
  let subInit = $state(false);
  let savingSub = $state(false);
  let showDelete = $state(false);
  let deleting = $state(false);

  const isOwner = $derived(data.workspace.role === 'owner');

  $effect(() => { if (!nameInit) { nameEdit = initialName; nameInit = true; } });
  $effect(() => { if (!subInit) { subEdit = initialSub; subInit = true; } });

  async function saveSub() {
    if (!subEdit.trim() || !authState.accessToken) return;
    savingSub = true;
    const r = await teams.setSubdomain(data.workspace.id, subEdit.trim(), { token: authState.accessToken });
    savingSub = false;
    if (!r.ok) { pushToast({ level: 'error', title: toUserMessage(r.error) }); return; }
    pushToast({ level: 'success', title: `Subdomain set to ${r.data.subdomain}` });
  }

  async function deleteWs() {
    if (!authState.accessToken) return;
    deleting = true;
    const r = await teams.deleteWorkspace(data.workspace.id, { token: authState.accessToken });
    deleting = false;
    if (!r.ok) { pushToast({ level: 'error', title: toUserMessage(r.error) }); showDelete = false; return; }
    pushToast({ level: 'info', title: 'Workspace deleted' }); goto('/workspaces');
  }

  async function leave() {
    if (!authState.accessToken) return;
    const r = await teams.leaveWorkspace(data.workspace.id, { token: authState.accessToken });
    if (!r.ok) { pushToast({ level: 'error', title: toUserMessage(r.error) }); return; }
    pushToast({ level: 'info', title: 'Left workspace' }); goto('/workspaces');
  }
</script>

<svelte:head><title>General Settings — {data.workspace.name}</title></svelte:head>

<div style="max-width:640px;">
  <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 24px;">General</h1>

  <section style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:20px;margin-bottom:20px;">
    <div style="margin-bottom:12px;">
      <label for="g-name" style="display:block;font-size:0.75rem;font-weight:600;color:var(--text-secondary);margin-bottom:4px;">Workspace name</label>
      <input id="g-name" type="text" bind:value={nameEdit} style="width:100%;padding:8px 12px;font-size:0.8125rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;color:var(--text-primary);outline:none;" />
    </div>
    <div>
      <label for="g-sub" style="display:block;font-size:0.75rem;font-weight:600;color:var(--text-secondary);margin-bottom:4px;">Subdomain</label>
      <div style="display:flex;gap:8px;">
        <input id="g-sub" type="text" bind:value={subEdit} placeholder="my-team" style="flex:1;padding:8px 12px;font-size:0.8125rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;color:var(--text-primary);outline:none;font-family:var(--font-mono);" />
        <Button variant="secondary" size="sm" loading={savingSub} onclick={saveSub}>Save</Button>
      </div>
      <p style="font-size:0.6875rem;color:var(--text-muted);margin:6px 0 0;">{subEdit || 'my-team'}.calyphant.com</p>
    </div>
  </section>

  <section style="background:var(--surface);border:1px solid rgba(239,68,68,0.3);border-radius:12px;padding:20px;">
    <h2 style="font-size:1rem;font-weight:600;color:#ef4444;margin:0 0 12px;">Danger zone</h2>
    {#if isOwner}
      <Button variant="danger" size="sm" onclick={() => showDelete = true}>Delete workspace</Button>
      <p style="font-size:0.6875rem;color:var(--text-muted);margin:8px 0 0;">Transfer ownership first if other members exist.</p>
    {:else}
      <Button variant="danger" size="sm" onclick={leave}>Leave workspace</Button>
    {/if}
  </section>
</div>

<ConfirmModal open={showDelete} title="Delete workspace?" description="This permanently deletes everything. Cannot be undone." confirmLabel="Delete permanently" loading={deleting} onconfirm={deleteWs} oncancel={() => showDelete = false} />
