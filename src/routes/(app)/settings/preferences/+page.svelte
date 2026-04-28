<script lang="ts">
  import { page } from '$app/stores';
  import { authState } from '$lib/states/auth.svelte';
  import { themeState } from '$lib/states/theme.svelte';
  import { pushToast } from '$lib/states/notifications.svelte';
  import { toUserMessage } from '$lib/api/errors';
  import * as users from '$lib/api/users';
  import type { ThemeValue } from '$lib/states/theme.svelte';
  import type { UserPreferences } from '$lib/api/types';

  let prefs = $state<UserPreferences | null>(null);
  let loading = $state(true);
  let saving = $state(false);

  $effect(() => {
    loadPreferences();
  });

  async function loadPreferences() {
    if (!authState.accessToken) return;
    loading = true;
    const result = await users.getPreferences({ token: authState.accessToken });
    loading = false;
    if (result.ok) {
      prefs = result.data;
    } else {
      pushToast({ level: 'error', title: toUserMessage(result.error) });
    }
  }

  async function setTheme(theme: ThemeValue) {
    await themeState.setTheme(theme);
    // Also persist to preferences backend
    await saveField({ theme });
  }

  async function saveField(updates: Partial<UserPreferences>) {
    if (!authState.accessToken) return;
    saving = true;
    const result = await users.updatePreferences(
      { updates },
      { token: authState.accessToken },
    );
    saving = false;

    if (!result.ok) {
      pushToast({ level: 'error', title: toUserMessage(result.error) });
      return;
    }

    prefs = result.data;
    pushToast({ level: 'success', title: 'Preferences saved' });
  }

  async function toggleNotification(key: keyof UserPreferences['notifications'], current: boolean) {
    await saveField({ notifications: { ...prefs!.notifications, [key]: !current } });
  }
</script>

<svelte:head>
  <title>Preferences — Settings — Calyphant</title>
</svelte:head>

<div class="app-content">
  <div class="settings-layout">
    <nav class="settings-nav" aria-label="Settings navigation">
      <a href="/settings/profile" class:active={$page.url.pathname === '/settings/profile'}>Profile</a>
      <a href="/settings/preferences" class:active={$page.url.pathname === '/settings/preferences'}>Preferences</a>
      <a href="/settings/api-keys" class:active={$page.url.pathname === '/settings/api-keys'}>API Keys</a>
    </nav>

    <div>
      {#if loading}
        <div class="empty-state"><p>Loading preferences…</p></div>
      {:else if prefs}
        <!-- Theme -->
        <div class="settings-section" style="margin-bottom: var(--space-6);">
          <h2>Appearance</h2>
          <p>Choose how Calyphant looks for you.</p>

          <div class="settings-field">
            <label for="theme-select">Theme</label>
            <div style="display: flex; gap: var(--space-2); margin-top: var(--space-1);">
              <button class="btn btn-sm" class:btn-primary={themeState.current === 'light'} class:btn-secondary={themeState.current !== 'light'} onclick={() => setTheme('light')}>Light</button>
              <button class="btn btn-sm" class:btn-primary={themeState.current === 'dark'} class:btn-secondary={themeState.current !== 'dark'} onclick={() => setTheme('dark')}>Dark</button>
              <button class="btn btn-sm" class:btn-primary={themeState.current === 'system'} class:btn-secondary={themeState.current !== 'system'} onclick={() => setTheme('system')}>System</button>
            </div>
          </div>
        </div>

        <!-- Query defaults -->
        <div class="settings-section" style="margin-bottom: var(--space-6);">
          <h2>Query defaults</h2>
          <p>Set your default behavior for the query editor.</p>

          <div class="settings-field">
            <label for="pref-schema">Default schema</label>
            <input id="pref-schema" type="text" value={prefs.default_schema} onchange={(e) => saveField({ default_schema: (e.target as HTMLInputElement).value })} />
          </div>

          <div class="settings-field">
            <label for="pref-limit">Query row limit</label>
            <input id="pref-limit" type="number" min="1" max="10000" value={prefs.query_limit} onchange={(e) => saveField({ query_limit: parseInt((e.target as HTMLInputElement).value) || 100 })} />
          </div>

          <div class="settings-field" style="flex-direction: row; align-items: center; gap: var(--space-3);">
            <input id="pref-autosave" type="checkbox" checked={prefs.auto_save_queries} onchange={() => saveField({ auto_save_queries: !prefs!.auto_save_queries })} />
            <label for="pref-autosave">Auto-save queries</label>
          </div>

          <div class="settings-field" style="flex-direction: row; align-items: center; gap: var(--space-3);">
            <input id="pref-rowcounts" type="checkbox" checked={prefs.show_row_counts} onchange={() => saveField({ show_row_counts: !prefs!.show_row_counts })} />
            <label for="pref-rowcounts">Show row counts in table explorer</label>
          </div>
        </div>

        <!-- Notification preferences -->
        <div class="settings-section">
          <h2>Notifications</h2>
          <p>Choose which notifications you receive.</p>

          <div class="settings-field" style="flex-direction: row; align-items: center; gap: var(--space-3);">
            <input id="notif-email" type="checkbox" checked={prefs.notifications.email} onchange={() => toggleNotification('email', prefs!.notifications.email)} />
            <label for="notif-email">Email notifications</label>
          </div>

          <div class="settings-field" style="flex-direction: row; align-items: center; gap: var(--space-3);">
            <input id="notif-inapp" type="checkbox" checked={prefs.notifications.in_app} onchange={() => toggleNotification('in_app', prefs!.notifications.in_app)} />
            <label for="notif-inapp">In-app notifications</label>
          </div>

          <div class="settings-field" style="flex-direction: row; align-items: center; gap: var(--space-3);">
            <input id="notif-security" type="checkbox" checked={prefs.notifications.security_alerts} onchange={() => toggleNotification('security_alerts', prefs!.notifications.security_alerts)} />
            <label for="notif-security">Security alerts</label>
          </div>

          <div class="settings-field" style="flex-direction: row; align-items: center; gap: var(--space-3);">
            <input id="notif-team" type="checkbox" checked={prefs.notifications.team_activity} onchange={() => toggleNotification('team_activity', prefs!.notifications.team_activity)} />
            <label for="notif-team">Team activity</label>
          </div>

          <div class="settings-field" style="flex-direction: row; align-items: center; gap: var(--space-3);">
            <input id="notif-schema" type="checkbox" checked={prefs.notifications.schema_migrations} onchange={() => toggleNotification('schema_migrations', prefs!.notifications.schema_migrations)} />
            <label for="notif-schema">Schema migration updates</label>
          </div>

          <div class="settings-field" style="flex-direction: row; align-items: center; gap: var(--space-3);">
            <input id="notif-backup" type="checkbox" checked={prefs.notifications.backup_alerts} onchange={() => toggleNotification('backup_alerts', prefs!.notifications.backup_alerts)} />
            <label for="notif-backup">Backup alerts</label>
          </div>

          <div class="settings-field" style="flex-direction: row; align-items: center; gap: var(--space-3);">
            <input id="notif-billing" type="checkbox" checked={prefs.notifications.billing_alerts} onchange={() => toggleNotification('billing_alerts', prefs!.notifications.billing_alerts)} />
            <label for="notif-billing">Billing alerts</label>
          </div>

          <div class="settings-field" style="flex-direction: row; align-items: center; gap: var(--space-3);">
            <input id="notif-platform" type="checkbox" checked={prefs.notifications.platform_updates} onchange={() => toggleNotification('platform_updates', prefs!.notifications.platform_updates)} />
            <label for="notif-platform">Platform updates</label>
          </div>
        </div>
      {/if}

      {#if saving}
        <p style="font-size: 0.75rem; color: var(--text-muted); margin-top: var(--space-3);">Saving…</p>
      {/if}
    </div>
  </div>
</div>
