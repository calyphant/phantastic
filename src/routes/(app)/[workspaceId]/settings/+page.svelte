<script lang="ts">
  import type { PageProps } from './$types';
  import Button from '$lib/components/Button.svelte';
  import ConfirmModal from '$lib/components/ConfirmModal.svelte';
  import { goto } from '$app/navigation';
  import { authState } from '$lib/states/auth.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as teams from '$lib/api/teams';
  import * as billing from '$lib/api/billing';

  let { data }: PageProps = $props();

  // Workspace name — derived from data, editable via local state
  const initialName = $derived(data.workspace.name);
  let wsNameEdit = $state('');
  let nameInitialized = $state(false);
  let savingName = $state(false);

  $effect(() => {
    if (!nameInitialized) {
      wsNameEdit = initialName;
      nameInitialized = true;
    }
  });

  // Subdomain
  const initialSubdomain = $derived(data.workspace.subdomain ?? '');
  let subdomainEdit = $state('');
  let subdomainInitialized = $state(false);
  let savingSubdomain = $state(false);

  $effect(() => {
    if (!subdomainInitialized) {
      subdomainEdit = initialSubdomain;
      subdomainInitialized = true;
    }
  });

  // Billing
  let checkingOut = $state(false);

  // Danger
  let showDelete = $state(false);
  let deleting = $state(false);

  const currentRole = $derived(data.workspace.role);
  const isOwner = $derived(currentRole === 'owner');

  async function saveName() {
    // Workspace rename — not yet in the API. Use setSubdomain as a proxy.
    // For now, show a toast.
    pushToast({ level: 'info', title: 'Workspace rename coming soon.' });
  }

  async function saveSubdomain() {
    if (!subdomainEdit.trim() || !authState.accessToken) return;
    savingSubdomain = true;
    const result = await teams.setSubdomain(data.workspace.id, subdomainEdit.trim(), { token: authState.accessToken });
    savingSubdomain = false;
    if (!result.ok) { pushToast({ level: 'error', title: toUserMessage(result.error) }); return; }
    pushToast({ level: 'success', title: `Subdomain set to ${result.data.subdomain}` });
  }

  async function upgradePlan() {
    if (!authState.accessToken) return;
    checkingOut = true;
    const result = await billing.initiateCheckout(
      { tier: 'builder', currency: 'USD', redirect_url: `${window.location.origin}/billing/success`, workspace_id: data.workspace.id },
      { token: authState.accessToken },
    );
    checkingOut = false;
    if (!result.ok) { pushToast({ level: 'error', title: toUserMessage(result.error) }); return; }
    // Redirect to Flutterwave payment page
    window.location.href = result.data.payment_link;
  }

  async function deleteWorkspace() {
    if (!authState.accessToken) return;
    deleting = true;
    const result = await teams.deleteWorkspace(data.workspace.id, { token: authState.accessToken });
    deleting = false;
    if (!result.ok) { pushToast({ level: 'error', title: toUserMessage(result.error) }); showDelete = false; return; }
    pushToast({ level: 'info', title: 'Workspace deleted' });
    goto('/workspaces');
  }

  async function leaveWorkspace() {
    if (!authState.accessToken) return;
    const result = await teams.leaveWorkspace(data.workspace.id, { token: authState.accessToken });
    if (!result.ok) { pushToast({ level: 'error', title: toUserMessage(result.error) }); return; }
    pushToast({ level: 'info', title: 'You left the workspace' });
    goto('/workspaces');
  }
</script>

<svelte:head><title>Settings — {data.workspace.name} — Calyphant</title></svelte:head>

<div style="max-width: 640px;">
  <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 4px;">Workspace settings</h1>
  <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0 0 24px;">Manage {data.workspace.name}.</p>

  <!-- General -->
  <section style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:20px;margin-bottom:20px;">
    <h2 style="font-size:1rem;font-weight:600;color:var(--text-primary);margin:0 0 12px;">General</h2>

    <div style="margin-bottom:12px;">
      <label for="ws-name" style="display:block;font-size:0.75rem;font-weight:600;color:var(--text-secondary);margin-bottom:4px;">Name</label>
      <div style="display:flex;gap:8px;">
        <input id="ws-name" type="text" bind:value={wsNameEdit} style="flex:1;padding:8px 12px;font-size:0.8125rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;color:var(--text-primary);outline:none;" />
        <Button variant="secondary" size="sm" loading={savingName} onclick={saveName}>Save</Button>
      </div>
    </div>

    <div>
      <label for="ws-subdomain" style="display:block;font-size:0.75rem;font-weight:600;color:var(--text-secondary);margin-bottom:4px;">Subdomain</label>
      <div style="display:flex;gap:8px;">
        <input id="ws-subdomain" type="text" bind:value={subdomainEdit} placeholder="my-team" style="flex:1;padding:8px 12px;font-size:0.8125rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;color:var(--text-primary);outline:none;font-family:var(--font-mono);" />
        <Button variant="secondary" size="sm" loading={savingSubdomain} onclick={saveSubdomain}>Save</Button>
      </div>
      <p style="font-size:0.6875rem;color:var(--text-muted);margin:6px 0 0;">{subdomainEdit || 'my-team'}.calyphant.com</p>
    </div>
  </section>

  <!-- Billing -->
  <section style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:20px;margin-bottom:20px;">
    <h2 style="font-size:1rem;font-weight:600;color:var(--text-primary);margin:0 0 4px;">Plan</h2>
    <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0 0 12px;">
      Current plan: <strong style="text-transform:capitalize;color:var(--text-primary);">{data.workspace.billing_tier}</strong>
    </p>
    {#if data.workspace.billing_tier === 'explorer'}
      <Button variant="primary" size="sm" loading={checkingOut} onclick={upgradePlan}>Upgrade to Builder</Button>
    {:else}
      <p style="font-size:0.75rem;color:var(--text-muted);">Manage your billing from the billing portal.</p>
    {/if}
  </section>

  <!-- Danger zone -->
  <section style="background:var(--surface);border:1px solid rgba(239,68,68,0.3);border-radius:12px;padding:20px;">
    <h2 style="font-size:1rem;font-weight:600;color:#ef4444;margin:0 0 12px;">Danger zone</h2>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      {#if !isOwner}
        <Button variant="danger" size="sm" onclick={leaveWorkspace}>Leave workspace</Button>
      {:else}
        <Button variant="danger" size="sm" onclick={() => showDelete = true}>Delete workspace</Button>
      {/if}
    </div>
    {#if isOwner}
      <p style="font-size:0.6875rem;color:var(--text-muted);margin:8px 0 0;">Transfer ownership before deleting if other members exist.</p>
    {/if}
  </section>
</div>

<ConfirmModal open={showDelete} title="Delete workspace?" description="This permanently deletes all connections, backups, and migrations. This cannot be undone." confirmLabel="Delete permanently" loading={deleting} onconfirm={deleteWorkspace} oncancel={() => showDelete = false} />
