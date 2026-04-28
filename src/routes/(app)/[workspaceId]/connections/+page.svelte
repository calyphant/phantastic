<script lang="ts">
  import type { PageProps } from './$types';
  import StatusPill from '$lib/components/StatusPill.svelte';
  import Button from '$lib/components/Button.svelte';
  import EmptyState from '$lib/components/EmptyState.svelte';
  import Spinner from '$lib/components/Spinner.svelte';
  import { authState } from '$lib/states/auth.svelte';
  import { workspaceState } from '$lib/states/workspace.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage, isConnectionReachable, getErrorAction } from '$lib/api/errors';
  import * as connectionsApi from '$lib/api/connections';
  import ConfirmModal from '$lib/components/ConfirmModal.svelte';

  let { data }: PageProps = $props();

  // ── Add connection state ────────────────────────────────────────────────
  let showAdd = $state(false);
  let addUrl = $state('');
  let addName = $state('');
  let testing = $state(false);
  let testResult = $state<{ success: boolean; error?: string | null; pg_version?: string; cloud_provider?: string } | null>(null);
  let saving = $state(false);

  // ── Delete state ────────────────────────────────────────────────────────
  let deleteTarget = $state<string | null>(null);
  let deleting = $state(false);

  const workspaceBase = $derived(`/${data.workspace.id}`);

  // ── Test connection ─────────────────────────────────────────────────────
  async function testConnection() {
    if (!addUrl.trim() || !authState.accessToken) return;
    testing = true;
    testResult = null;

    const result = await connectionsApi.testConnection(
      { url: addUrl.trim() },
      { token: authState.accessToken },
    );
    testing = false;

    if (!result.ok) {
      testResult = { success: false, error: toUserMessage(result.error) };
      return;
    }

    // Use isConnectionReachable for the proper two-check guard:
    // result.ok === true does NOT mean the DB is reachable.
    if (!isConnectionReachable(result)) {
      testResult = { success: false, error: result.data.error ?? 'Connection failed' };
      return;
    }

    testResult = result.data;
  }

  // ── Create connection ───────────────────────────────────────────────────
  async function createConnection() {
    const url = addUrl.trim();
    const name = addName.trim();
    if (!url || !name || !authState.accessToken) return;

    saving = true;
    const result = await connectionsApi.createConnection(
      { url, name },
      { token: authState.accessToken },
    );
    saving = false;

    if (!result.ok) {
      const action = getErrorAction(result.error);
      if (action === 'upgrade') {
        pushToast({ level: 'warning', title: 'Plan upgrade required', body: toUserMessage(result.error) });
      } else {
        pushToast({ level: 'error', title: toUserMessage(result.error) });
      }
      return;
    }

    workspaceState.upsertConnection(result.data);
    pushToast({ level: 'success', title: `${name} connected` });
    showAdd = false;
    addUrl = '';
    addName = '';
    testResult = null;
  }

  // ── Delete connection ───────────────────────────────────────────────────
  async function confirmDelete() {
    if (!deleteTarget || !authState.accessToken) return;
    deleting = true;

    const result = await connectionsApi.deleteConnection(deleteTarget, { token: authState.accessToken });
    deleting = false;

    if (!result.ok) {
      pushToast({ level: 'error', title: toUserMessage(result.error) });
      deleteTarget = null;
      return;
    }

    workspaceState.removeConnection(deleteTarget);
    pushToast({ level: 'info', title: 'Connection removed' });
    deleteTarget = null;
  }
</script>

<svelte:head>
  <title>Connections — {data.workspace.name} — Calyphant</title>
</svelte:head>

<div class="ws-connections">
  <div class="ws-page-header" style="display: flex; justify-content: space-between; align-items: flex-start;">
    <div>
      <h1>Connections</h1>
      <p>Manage your PostgreSQL database connections.</p>
    </div>
    {#if !showAdd}
      <Button variant="primary" size="sm" onclick={() => showAdd = true}>Add connection</Button>
    {/if}
  </div>

  <!-- Add connection form -->
  {#if showAdd}
    <div class="ws-add-card">
      <h3>New connection</h3>

      <div class="ws-field">
        <label for="conn-name">Connection name</label>
        <input id="conn-name" type="text" bind:value={addName} placeholder="Production DB" />
      </div>

      <div class="ws-field">
        <label for="conn-url">PostgreSQL URL</label>
        <input id="conn-url" type="text" bind:value={addUrl} placeholder="postgresql://user:pass@host:5432/dbname" />
      </div>

      <!-- Test result -->
      {#if testResult}
        {#if testResult.success}
          <div class="ws-test-result ws-test-success">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
            Connected — PostgreSQL {testResult.pg_version} ({testResult.cloud_provider})
          </div>
        {:else}
          <div class="ws-test-result ws-test-error">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            {testResult.error ?? 'Connection failed'}
          </div>
        {/if}
      {/if}

      <div class="ws-add-actions">
        <Button variant="ghost" size="sm" onclick={() => { showAdd = false; testResult = null; addUrl = ''; addName = ''; }}>
          Cancel
        </Button>
        <Button variant="secondary" size="sm" loading={testing} disabled={!addUrl.trim()} onclick={testConnection}>
          Test
        </Button>
        <Button variant="primary" size="sm" loading={saving} disabled={!addUrl.trim() || !addName.trim()} onclick={createConnection}>
          Connect
        </Button>
      </div>
    </div>
  {/if}

  <!-- Connections list -->
  {#if workspaceState.loadingConnections}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else if workspaceState.connections.length === 0 && !showAdd}
    <EmptyState
      title="No connections yet"
      description="Add a PostgreSQL database connection to start exploring and managing your data."
    >
      <Button variant="primary" size="sm" onclick={() => showAdd = true}>Add your first connection</Button>
    </EmptyState>
  {:else}
    <div class="ws-conn-table">
      {#each workspaceState.connections as conn (conn.id)}
        <div class="ws-conn-row">
          <a href="{workspaceBase}/connections/{conn.id}" class="ws-conn-main">
            <div class="ws-conn-info">
              <span class="ws-conn-name">{conn.name}</span>
              <span class="ws-conn-host">{conn.host}:{conn.port}/{conn.database}</span>
            </div>
            <div class="ws-conn-mid">
              <StatusPill status={conn.status} />
              <span class="ws-conn-provider">{conn.cloud_provider}</span>
              <span class="ws-conn-version">PG {conn.pg_version}</span>
            </div>
          </a>
          <div class="ws-conn-actions">
            {#if conn.capabilities.privileges.is_read_only}
              <span class="ws-read-only-badge">Read-only</span>
            {/if}
            <Button variant="ghost" size="sm" onclick={() => deleteTarget = conn.id}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14H7L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
            </Button>
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>

<!-- Delete confirmation -->
<ConfirmModal
  open={deleteTarget !== null}
  title="Remove connection?"
  description="This will permanently delete the connection and scrub the encrypted URL from storage. You cannot undo this."
  confirmLabel="Remove"
  loading={deleting}
  onconfirm={confirmDelete}
  oncancel={() => deleteTarget = null}
/>

<style>
  .ws-connections { max-width: 960px; }
  .ws-page-header { margin-bottom: 20px; }
  .ws-page-header h1 { font-size: 1.375rem; font-weight: 700; color: var(--text-primary, #e0e0e0); margin: 0 0 4px; }
  .ws-page-header p { font-size: 0.8125rem; color: var(--text-secondary, #999); margin: 0; }

  /* Add card */
  .ws-add-card {
    background: var(--surface, #1e1e2e);
    border: 1px solid var(--accent, #6366f1);
    border-radius: var(--radius-lg, 12px);
    padding: 20px;
    margin-bottom: 20px;
  }
  .ws-add-card h3 { font-size: 0.9375rem; font-weight: 600; color: var(--text-primary, #e0e0e0); margin: 0 0 16px; }
  .ws-field { margin-bottom: 12px; }
  .ws-field label {
    display: block; font-size: 0.75rem; font-weight: 600;
    color: var(--text-secondary, #999); margin-bottom: 4px;
  }
  .ws-field input {
    width: 100%; padding: 8px 12px; font-size: 0.8125rem;
    background: var(--bg, #0f0f17); border: 1px solid var(--border, #333);
    border-radius: var(--radius-md, 8px); color: var(--text-primary, #e0e0e0);
    outline: none; font-family: var(--font-mono, monospace);
    transition: border-color 0.15s ease;
  }
  .ws-field input:focus { border-color: var(--accent, #6366f1); }
  .ws-add-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 16px; }

  /* Test result */
  .ws-test-result {
    display: flex; align-items: center; gap: 8px;
    padding: 8px 12px; border-radius: var(--radius-md, 8px);
    font-size: 0.75rem; font-weight: 500;
    margin-bottom: 4px;
  }
  .ws-test-success { background: rgba(34, 197, 94, 0.1); color: #22c55e; }
  .ws-test-error { background: rgba(239, 68, 68, 0.1); color: #ef4444; }

  /* Connections table */
  .ws-conn-table {
    background: var(--surface, #1e1e2e);
    border: 1px solid var(--border, #333);
    border-radius: var(--radius-lg, 12px);
    overflow: hidden;
  }
  .ws-conn-row {
    display: flex; align-items: center; justify-content: space-between;
    padding: 0;
  }
  .ws-conn-row + .ws-conn-row { border-top: 1px solid var(--border, #333); }
  .ws-conn-main {
    flex: 1; display: flex; align-items: center; justify-content: space-between;
    padding: 14px 16px; text-decoration: none; min-width: 0;
    transition: background 0.12s ease;
  }
  .ws-conn-main:hover { background: var(--surface-hover, rgba(255,255,255,0.03)); }
  .ws-conn-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .ws-conn-name { font-size: 0.8125rem; font-weight: 600; color: var(--text-primary, #e0e0e0); }
  .ws-conn-host { font-size: 0.6875rem; color: var(--text-muted, #666); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ws-conn-mid { display: flex; align-items: center; gap: 12px; flex-shrink: 0; }
  .ws-conn-provider, .ws-conn-version {
    font-size: 0.6875rem; color: var(--text-muted, #666); text-transform: capitalize;
  }
  .ws-conn-actions { display: flex; align-items: center; gap: 4px; padding: 0 12px; flex-shrink: 0; }
  .ws-read-only-badge {
    font-size: 0.6rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;
    padding: 2px 6px; border-radius: 999px;
    background: rgba(234, 179, 8, 0.12); color: #eab308;
  }
</style>
