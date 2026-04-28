<script lang="ts">
  import { goto } from '$app/navigation';
  import { authState } from '$lib/states/auth.svelte';
  import * as teams from '$lib/api/teams';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import type { WorkspaceSummary } from '$lib/api/types';

  let { data } = $props();
  let creating = $state(false);
  let showCreateForm = $state(false);
  let newName = $state('');

  const workspaces = $derived<WorkspaceSummary[]>(
    'workspaces' in data.workspaces ? data.workspaces.workspaces : data.workspaces
  );

  async function createWorkspace() {
    const name = newName.trim();
    if (!name || !authState.accessToken) return;

    creating = true;
    const result = await teams.createWorkspace(
      { name },
      { token: authState.accessToken },
    );
    creating = false;

    if (!result.ok) {
      pushToast({ level: 'error', title: toUserMessage(result.error) });
      return;
    }

    pushToast({ level: 'success', title: 'Workspace created' });
    goto(`/${result.data.id}/overview`);
  }
</script>

<svelte:head>
  <title>Workspaces — Calyphant</title>
</svelte:head>

<div class="app-content">
  <div class="app-page-header">
    <div>
      <h1>Workspaces</h1>
      <p>Your databases, organized by team.</p>
    </div>
  </div>

  <div class="workspace-grid">
    {#each workspaces as workspace (workspace.id)}
      <a href="/{workspace.id}/overview" class="workspace-card">
        <span class="workspace-card-name">{workspace.name}</span>
        <div class="workspace-card-meta">
          <span class="badge badge-default">{workspace.role}</span>
          <span>{workspace.billing_tier}</span>
        </div>
      </a>
    {/each}

    {#if showCreateForm}
      <div class="workspace-card" style="gap: var(--space-4);">
        <span class="workspace-card-name">New workspace</span>
        <form
          onsubmit={(e) => { e.preventDefault(); createWorkspace(); }}
          style="display: flex; flex-direction: column; gap: var(--space-3);"
        >
          <input
            type="text"
            placeholder="Workspace name"
            bind:value={newName}
            style="width: 100%; padding: 8px 12px; font-size: 0.875rem; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); color: var(--text-primary); outline: none;"
          />
          <div style="display: flex; gap: var(--space-2);">
            <button type="submit" class="btn btn-primary btn-sm" disabled={creating || !newName.trim()}>
              {creating ? 'Creating…' : 'Create'}
            </button>
            <button type="button" class="btn btn-ghost btn-sm" onclick={() => { showCreateForm = false; newName = ''; }}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    {:else}
      <button class="workspace-create" onclick={() => showCreateForm = true}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        Create workspace
      </button>
    {/if}
  </div>

  {#if workspaces.length === 0 && !showCreateForm}
    <div class="empty-state" style="margin-top: var(--space-4);">
      <p>Create your first workspace to get started with Calyphant.</p>
    </div>
  {/if}
</div>
