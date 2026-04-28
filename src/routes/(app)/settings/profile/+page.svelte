<script lang="ts">
  import { page } from '$app/stores';
  import { authState } from '$lib/states/auth.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as users from '$lib/api/users';

  let { data } = $props();

  let fullName = $derived(data.user.full_name ?? '');
  let email = $derived(data.user.email);
  let editName = $state('');
  let saving = $state(false);
  let nameInitialized = $state(false);

  $effect(() => {
    if (!nameInitialized) {
      editName = fullName;
      nameInitialized = true;
    }
  });

  async function saveProfile() {
    if (!authState.accessToken) return;
    saving = true;

    const result = await users.updateProfile(
      { full_name: editName.trim() || undefined },
      { token: authState.accessToken },
    );
    saving = false;

    if (!result.ok) {
      pushToast({ level: 'error', title: toUserMessage(result.error) });
      return;
    }

    pushToast({ level: 'success', title: 'Profile updated' });
  }
</script>

<svelte:head>
  <title>Profile — Settings — Calyphant</title>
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
        <h2>Profile</h2>
        <p>Your personal information. This is how you appear in workspaces.</p>

        <form onsubmit={(e) => { e.preventDefault(); saveProfile(); }}>
          <div class="settings-field">
            <label for="profile-name">Full name</label>
            <input id="profile-name" type="text" bind:value={editName} placeholder="Your name" />
          </div>

          <div class="settings-field">
            <label for="profile-email">Email</label>
            <input id="profile-email" type="email" value={email} disabled />
          </div>

          <div class="settings-field">
            <label for="profile-tier">Tier</label>
            <span id="profile-tier" style="font-size: 0.875rem; color: var(--text-primary);">
              <span class="badge badge-default" style="text-transform: capitalize;">{data.user.tier}</span>
            </span>
          </div>

          <div class="settings-actions">
            <button type="submit" class="btn btn-primary btn-sm" disabled={saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</div>
