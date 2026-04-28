<script lang="ts">
  import { page } from '$app/stores';
  import { authState } from '$lib/states/auth.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as users from '$lib/api/users';
  import type { ApiKey } from '$lib/api/types';

  let keys = $state<ApiKey[]>([]);
  let loading = $state(true);
  let creating = $state(false);
  let showCreate = $state(false);
  let newKeyName = $state('');
  let newKeyValue = $state<string | null>(null);

  $effect(() => {
    loadKeys();
  });

  async function loadKeys() {
    if (!authState.accessToken) return;
    loading = true;
    const result = await users.listApiKeys({ token: authState.accessToken });
    loading = false;
    if (result.ok) keys = result.data.api_keys;
  }

  async function createKey() {
    const name = newKeyName.trim();
    if (!name || !authState.accessToken) return;

    creating = true;
    const result = await users.createApiKey(
      { name },
      { token: authState.accessToken },
    );
    creating = false;

    if (!result.ok) {
      pushToast({ level: 'error', title: toUserMessage(result.error) });
      return;
    }

    newKeyValue = result.data.key;
    newKeyName = '';
    pushToast({ level: 'success', title: 'API key created', body: 'Copy it now — it won\'t be shown again.' });
    await loadKeys();
  }

  async function revokeKey(keyId: string) {
    if (!authState.accessToken) return;
    const result = await users.revokeApiKey(keyId, { token: authState.accessToken });
    if (!result.ok) {
      pushToast({ level: 'error', title: toUserMessage(result.error) });
      return;
    }
    pushToast({ level: 'info', title: 'API key revoked' });
    keys = keys.filter(k => k.id !== keyId);
  }

  function copyKey() {
    if (newKeyValue) {
      navigator.clipboard.writeText(newKeyValue);
      pushToast({ level: 'success', title: 'Copied to clipboard' });
    }
  }
</script>

<svelte:head>
  <title>API Keys — Settings — Calyphant</title>
</svelte:head>

<div class="app-content">
  <div class="settings-layout">
    <nav class="settings-nav" aria-label="Settings navigation">
      <a href="/settings/profile" class:active={$page.url.pathname === '/settings/profile'}>Profile</a>
      <a href="/settings/preferences" class:active={$page.url.pathname === '/settings/preferences'}>Preferences</a>
      <a href="/settings/api-keys" class:active={$page.url.pathname === '/settings/api-keys'}>API Keys</a>
    </nav>

    <div>
      <div class="settings-section">
        <h2>API Keys</h2>
        <p>Manage your personal API keys for programmatic access. Keys are shown once at creation.</p>

        {#if newKeyValue}
          <div class="auth-alert auth-alert-success" style="margin-bottom: var(--space-5); display: flex; align-items: center; gap: var(--space-3);">
            <code style="flex: 1; font-size: 0.75rem; word-break: break-all; font-family: var(--font-mono);">{newKeyValue}</code>
            <button class="btn btn-secondary btn-sm" onclick={copyKey} style="flex-shrink: 0;">Copy</button>
            <button class="app-icon-btn" onclick={() => newKeyValue = null} title="Dismiss" style="flex-shrink: 0;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        {/if}

        {#if showCreate}
          <form onsubmit={(e) => { e.preventDefault(); createKey(); }} style="display: flex; gap: var(--space-2); margin-bottom: var(--space-5);">
            <input
              type="text"
              placeholder="Key name (e.g. CI/CD Pipeline)"
              bind:value={newKeyName}
              style="flex: 1; padding: 8px 12px; font-size: 0.8125rem; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); color: var(--text-primary); outline: none;"
            />
            <button type="submit" class="btn btn-primary btn-sm" disabled={creating || !newKeyName.trim()}>
              {creating ? 'Creating…' : 'Create'}
            </button>
            <button type="button" class="btn btn-ghost btn-sm" onclick={() => { showCreate = false; newKeyName = ''; }}>Cancel</button>
          </form>
        {:else}
          <button class="btn btn-primary btn-sm" onclick={() => showCreate = true} style="margin-bottom: var(--space-5);">
            Create API key
          </button>
        {/if}

        {#if loading}
          <p style="font-size: 0.8125rem; color: var(--text-muted);">Loading…</p>
        {:else if keys.length === 0}
          <div class="empty-state">
            <h3>No API keys yet</h3>
            <p>Create an API key for programmatic access to your account.</p>
          </div>
        {:else}
          <table class="apikey-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Preview</th>
                <th>Created</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {#each keys as key (key.id)}
                <tr>
                  <td style="font-weight: 500; color: var(--text-primary);">{key.name}</td>
                  <td><span class="apikey-preview">{key.preview}</span></td>
                  <td>{new Date(key.created_at).toLocaleDateString()}</td>
                  <td style="text-align: right;">
                    <button class="btn btn-ghost btn-sm app-dropdown-danger" onclick={() => revokeKey(key.id)}>Revoke</button>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </div>
    </div>
  </div>
</div>
