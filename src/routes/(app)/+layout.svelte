<script lang="ts">
  import '$lib/assets/app.css';
  import { page } from '$app/stores';
  import { goto } from '$app/navigation';
  import { themeState } from '$lib/states/theme.svelte';
  import { setSession } from '$lib/states/auth.svelte';
  import { notificationsState } from '$lib/states/notifications.svelte';

  let { data, children } = $props();
  let userMenuOpen = $state(false);

  const initials = $derived(() => {
    const name = data.user.full_name || data.user.email;
    return name.slice(0, 2).toUpperCase();
  });

  function isActive(path: string): boolean {
    return $page.url.pathname.startsWith(path);
  }

  $effect(() => {
    setSession({
      access_token: data.accessToken,
      refresh_token: data.refreshToken,
      token_type: 'bearer',
    });

    themeState.init(data.accessToken);
    notificationsState.fetch(data.accessToken);

    return () => {
      themeState.destroy();
    };
  });

  function toggleTheme() {
    themeState.setTheme(themeState.isDark ? 'light' : 'dark');
  }

  function handleLogout() {
    userMenuOpen = false;
    goto('/api/auth/logout');
  }

  function handleWindowClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    if (!target.closest('.app-user-wrapper')) {
      userMenuOpen = false;
    }
  }
</script>

<svelte:window onclick={handleWindowClick} />

<header class="app-topbar">
  <div class="app-topbar-inner">
    <a href="/workspaces" class="app-topbar-logo">calyphant</a>

    <ul class="app-topbar-nav">
      <li><a href="/workspaces" class:active={isActive('/workspaces')}>Workspaces</a></li>
      <li><a href="/notifications" class:active={isActive('/notifications')}>Notifications</a></li>
      <li><a href="/settings/profile" class:active={isActive('/settings')}>Settings</a></li>
    </ul>

    <div class="app-topbar-actions">
      <button class="app-icon-btn" onclick={toggleTheme} aria-label="Toggle theme">
        {#if themeState.isDark}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
          </svg>
        {:else}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
          </svg>
        {/if}
      </button>

      <a href="/notifications" class="app-icon-btn" aria-label="Notifications">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>
        </svg>
        {#if notificationsState.unreadCount > 0}
          <span class="notification-badge"></span>
        {/if}
      </a>

      <div class="app-user-wrapper" style="position: relative;">
        <button class="app-user-btn" onclick={() => userMenuOpen = !userMenuOpen} aria-expanded={userMenuOpen} aria-label="User menu">
          <span class="app-user-avatar">{initials()}</span>
          <span class="app-user-name">{data.user.full_name || data.user.email}</span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
        </button>

        {#if userMenuOpen}
          <div class="app-user-dropdown">
            <a href="/settings/profile" onclick={() => userMenuOpen = false}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
              Profile
            </a>
            <a href="/settings/preferences" onclick={() => userMenuOpen = false}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
              Preferences
            </a>
            <a href="/settings/api-keys" onclick={() => userMenuOpen = false}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m21 2-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>
              API Keys
            </a>
            <div class="app-dropdown-divider"></div>
            <button onclick={handleLogout} class="app-dropdown-danger">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
              Log out
            </button>
          </div>
        {/if}
      </div>
    </div>
  </div>
</header>

<main>
  {@render children()}
</main>
