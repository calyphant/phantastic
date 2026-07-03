<!-- src/routes/(app)/+layout.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import type { Snippet } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import Toaster from "$lib/components/ui/Toaster.svelte";
  import ThemeToggle from "$lib/components/ui/ThemeToggle.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import { clearAuthTokens, readAccessToken, readAccountAccessToken } from "$lib/utils/auth-cookies";
  import { refreshAccountSession } from "$lib/utils/auth-session";
  import { startRefreshTimer, stopRefreshTimer } from "$lib/utils/auth-refresh-timer";

  const UNREAD_POLL_MS = 60_000;

  let {
    children,
    data,
  }: {
    children: Snippet;
    data: {
      user: {
        id: string;
        email: string;
        full_name: string | null;
        tier: string;
        is_superadmin: boolean;
      };
    };
  } = $props();

  const api = createCalyphantApi({
    getAccessToken: () => readAccountAccessToken() ?? readAccessToken(),
    onUnauthorized: async () => {
      const result = await refreshAccountSession();
      if (!result.ok) {
        toast.error("Session expired", "Please sign in again to continue.");
        return null;
      }
      return result.accessToken;
    },
  });

  let unreadCount = $state(0);

  async function refreshUnreadCount() {
    const result = await api.platform.notifications.getUnreadCount();
    if (result.ok) unreadCount = result.data.unread;
  }

  onMount(() => {
    startRefreshTimer();
    refreshUnreadCount();

    let intervalId: ReturnType<typeof setInterval> | undefined;
    const startPolling = () => {
      if (intervalId !== undefined) return;
      intervalId = setInterval(refreshUnreadCount, UNREAD_POLL_MS);
    };
    const stopPolling = () => {
      clearInterval(intervalId);
      intervalId = undefined;
    };
    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopPolling();
      } else {
        refreshUnreadCount();
        startPolling();
      }
    };

    startPolling();
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      stopRefreshTimer();
      stopPolling();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  });
  let sidebarOpen = $state(false);
  let sidebarCollapsed = $state(false);
  const isWorkspaceRoute = $derived($page.url.pathname.startsWith("/w/"));

  const navItems = [
    {
      href: "/workspaces",
      label: "Workspaces",
      icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M3 4.5A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5v2A1.5 1.5 0 0 1 13.5 8h-9A1.5 1.5 0 0 1 3 6.5v-2zM3 11.5A1.5 1.5 0 0 1 4.5 10h4A1.5 1.5 0 0 1 10 11.5v2A1.5 1.5 0 0 1 8.5 15h-4A1.5 1.5 0 0 1 3 13.5v-2zM12 11h1.5A1.5 1.5 0 0 1 15 12.5v1A1.5 1.5 0 0 1 13.5 15H12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    },
    {
      href: "/notifications",
      label: "Notifications",
      icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M9 2.25c-2.9 0-5.25 2.35-5.25 5.25v3.1L2.6 12.4v.85h12.8v-.85l-1.15-1.8V7.5C14.25 4.6 11.9 2.25 9 2.25z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M7.1 14.4a1.9 1.9 0 0 0 3.8 0" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
    },
  ];

  const settingsItems = [
    {
      href: "/settings/profile",
      label: "Profile",
      icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><circle cx="9" cy="6" r="2.75" stroke="currentColor" stroke-width="1.4"/><path d="M3.75 14.5C4.45 12.2 6.4 10.8 9 10.8c2.6 0 4.55 1.4 5.25 3.7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
    },
    {
      href: "/settings/preferences",
      label: "Preferences",
      icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M9 3.2l1.2.7 1.4-.3.8 1.2 1.1.9-.3 1.3.7 1.2-.7 1.2.3 1.3-1.1.9-.8 1.2-1.4-.3-1.2.7-1.2-.7-1.4.3-.8-1.2-1.1-.9.3-1.3-.7-1.2.7-1.2-.3-1.3 1.1-.9.8-1.2 1.4.3 1.2-.7z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><circle cx="9" cy="9" r="2.1" stroke="currentColor" stroke-width="1.3"/></svg>`,
    },
    {
      href: "/settings/api-keys",
      label: "API Keys",
      icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><circle cx="6.2" cy="9" r="2.8" stroke="currentColor" stroke-width="1.4"/><path d="M9.2 9h6M12.4 9v2.2M14.9 9v1.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
    },
  ];

  const isActive = (href: string) => {
    const path = $page.url.pathname;
    return path === href || path.startsWith(href + "/");
  };

  const initials = $derived(() => {
    const name = data.user.full_name ?? data.user.email;
    return name
      .split(" ")
      .map((n: string) => n[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();
  });

  const tierColors: Record<string, string> = {
    explorer: "#6b7280",
    team: "#4f7cff",
    business: "#a855f7",
    enterprise: "#f59e0b",
  };

  async function handleLogout() {
    clearAuthTokens();
    goto("/login");
  }
</script>

<div class="app-shell" class:app-shell--workspace={isWorkspaceRoute}>
  <!-- Mobile overlay -->
  {#if sidebarOpen && !isWorkspaceRoute}
    <div class="mobile-overlay" role="presentation" onclick={() => (sidebarOpen = false)}></div>
  {/if}

  <!-- Sidebar -->
  {#if !isWorkspaceRoute}
    <aside
      class="sidebar"
      class:sidebar--open={sidebarOpen}
      class:sidebar--collapsed={sidebarCollapsed}
    >
    <!-- Logo -->
    <div class="sidebar__logo">
      <a href="/workspaces" class="logo-link">
        <div class="logo-icon">
          <svg width="18" height="18" viewBox="0 0 28 28" fill="none">
            <path
              d="M8 14C8 10.686 10.686 8 14 8C16.093 8 17.933 9.06 19 10.667"
              stroke="white"
              stroke-width="2"
              stroke-linecap="round"
            />
            <circle cx="14" cy="14" r="2.5" fill="white" />
            <path
              d="M20 14C20 17.314 17.314 20 14 20C11.907 20 10.067 18.94 9 17.333"
              stroke="white"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <span class="logo-name">Calyphant</span>
      </a>
      <button
        type="button"
        class="sidebar__collapse-btn"
        aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        data-tooltip={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        onclick={() => (sidebarCollapsed = !sidebarCollapsed)}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path
            d={sidebarCollapsed ? "M5 2l4 5-4 5" : "M9 2L5 7l4 5"}
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </div>

    <div class="sidebar__body">
      <!-- Main nav -->
      <nav class="sidebar__nav" aria-label="Main navigation">
        {#each navItems as item (item.href)}
          <a
            href={item.href}
            class="nav-item {isActive(item.href) ? 'nav-item-active' : ''}"
            data-tooltip={item.label}
            onclick={() => (sidebarOpen = false)}
          >
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            {@html item.icon}
            <span class="nav-item__label">{item.label}</span>
            {#if item.href === "/notifications" && unreadCount > 0}
              <span class="nav-item__badge">{unreadCount > 99 ? "99+" : unreadCount}</span>
            {/if}
          </a>
        {/each}
      </nav>

      <!-- Settings -->
      <div class="sidebar__section">
        <p class="nav-section-label">Settings</p>
        {#each settingsItems as item (item.href)}
          <a
            href={item.href}
            class="nav-item {isActive(item.href) ? 'nav-item-active' : ''}"
            data-tooltip={item.label}
            onclick={() => (sidebarOpen = false)}
          >
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            {@html item.icon}
            <span class="nav-item__label">{item.label}</span>
          </a>
        {/each}
      </div>

      {#if data.user.is_superadmin}
        <div class="sidebar__section">
          <p class="nav-section-label">Admin</p>
          <a
            href="/admin/dashboard"
            class="nav-item {isActive('/admin') ? 'nav-item-active' : ''}"
            data-tooltip="Admin panel"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <rect x="2.5" y="2.5" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.2" />
              <path d="M5 8h6M8 5v6" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
            </svg>
            <span class="nav-item__label">Admin panel</span>
          </a>
        </div>
      {/if}
    </div>

    <!-- User account footer -->
    <div class="sidebar__footer">
      <div class="sidebar__theme-toggle">
        <ThemeToggle size="sm" />
      </div>
      <div class="user-card" data-user-id={data.user.id}>
        <div class="user-avatar" style="background: {tierColors[data.user.tier] ?? '#6b7280'}">
          {initials()}
        </div>
        <div class="user-info">
          <p class="user-name">{data.user.full_name ?? data.user.email.split("@")[0]}</p>
          <div class="user-meta">
            <span class="tier-pill tier-pill--{data.user.tier}">{data.user.tier}</span>
          </div>
        </div>
        <button
          type="button"
          class="logout-btn"
          onclick={handleLogout}
          data-tooltip="Sign out"
          aria-label="Sign out"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path
              d="M5.5 2H2.5A1 1 0 0 0 1.5 3v8a1 1 0 0 0 1 1H5.5M9.5 10l2.5-3-2.5-3M12 7H5.5"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
      </div>
    </div>
    </aside>
  {/if}

  <!-- Main content area -->
  <div class="main-wrap" class:main-wrap--workspace={isWorkspaceRoute}>
    <!-- Topbar (mobile) -->
    <header class="topbar" class:topbar--hidden={isWorkspaceRoute}>
      <button
        type="button"
        class="topbar__toggle"
        onclick={() => (sidebarOpen = !sidebarOpen)}
        aria-label="Toggle sidebar"
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
          <path
            d="M2 5h14M2 9h14M2 13h10"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
      </button>

      <a href="/workspaces" class="topbar__brand">
        <div class="logo-icon logo-icon--sm">
          <svg width="14" height="14" viewBox="0 0 28 28" fill="none">
            <path
              d="M8 14C8 10.686 10.686 8 14 8C16.093 8 17.933 9.06 19 10.667"
              stroke="white"
              stroke-width="2.5"
              stroke-linecap="round"
            />
            <circle cx="14" cy="14" r="2.5" fill="white" />
            <path
              d="M20 14C20 17.314 17.314 20 14 20C11.907 20 10.067 18.94 9 17.333"
              stroke="white"
              stroke-width="2.5"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <span class="logo-name">Calyphant</span>
      </a>

      <div class="topbar__actions">
        <a href="/notifications" class="topbar__icon-btn" aria-label="Notifications">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
            <path
              d="M9 1.5a5 5 0 0 0-5 5v3l-1.2 1.8v.7h12.4v-.7L14 9.5v-3A5 5 0 0 0 9 1.5z"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linejoin="round"
            />
            <path d="M7.25 15a1.75 1.75 0 0 0 3.5 0" stroke="currentColor" stroke-width="1.2" />
          </svg>
          {#if unreadCount > 0}
            <span class="topbar__badge-dot" aria-hidden="true"></span>
          {/if}
        </a>
      </div>
    </header>

    <main class="main-content">
      {@render children()}
    </main>
  </div>
</div>

<Toaster />
<style>
  .app-shell {
    display: flex;
    height: 100dvh;
    overflow: hidden;
    background: var(--bg);
  }

  .app-shell--workspace {
    display: block;
  }

  /* ── Sidebar ── */
  .sidebar {
    width: 220px;
    flex-shrink: 0;
    background: var(--surface);
    border-right: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    position: sticky;
    top: 0;
    height: 100dvh;
    overflow: hidden;
    z-index: var(--z-sticky);
    transition: transform var(--duration-slow) var(--ease-out);
  }

  .sidebar--collapsed {
    width: 72px;
    overflow: visible;
  }

  .sidebar__logo {
    padding: 1rem 1rem 0.75rem;
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .logo-link {
    display: flex;
    align-items: center;
    gap: 8px;
    text-decoration: none;
    min-width: 0;
    flex: 1;
  }

  .logo-icon {
    width: 28px;
    height: 28px;
    border-radius: 7px;
    background: var(--brand);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .logo-icon--sm {
    width: 24px;
    height: 24px;
    border-radius: 6px;
  }

  .logo-name {
    font-family: var(--font-mono);
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
  }

  .sidebar__collapse-btn {
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-secondary);
    width: 24px;
    height: 24px;
    border-radius: var(--radius-sm);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
  }

  .sidebar__collapse-btn:hover {
    color: var(--text-primary);
    background: var(--surface);
  }

  .sidebar__body {
    flex: 1;
    overflow-y: auto;
    padding: 0.75rem 0.625rem;
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  .sidebar__nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .sidebar__section {
    margin-top: 1rem;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .sidebar__footer {
    padding: 0.75rem;
    border-top: 1px solid var(--border);
    flex-shrink: 0;
  }

  .sidebar__theme-toggle {
    margin-bottom: 0.625rem;
  }

  .user-card {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0.5rem 0.625rem;
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
  }

  .user-avatar {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0.625rem;
    font-weight: 700;
    color: #fff;
    flex-shrink: 0;
  }

  .user-info {
    flex: 1;
    min-width: 0;
  }

  .user-name {
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-primary);
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .user-meta {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-top: 2px;
  }

  .tier-pill {
    font-size: 0.625rem;
    font-weight: 600;
    padding: 1px 5px;
    border-radius: 999px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border: 1px solid;
  }

  .tier-pill--explorer {
    background: var(--surface);
    color: var(--text-muted);
    border-color: var(--border);
  }
  .tier-pill--team {
    background: var(--brand-subtle);
    color: var(--brand);
    border-color: var(--brand-border);
  }
  .tier-pill--business {
    background: var(--pulse-subtle);
    color: var(--pulse);
    border-color: var(--pulse-border);
  }
  .tier-pill--enterprise {
    background: var(--warning-subtle);
    color: var(--warning);
    border-color: var(--warning-border);
  }

  .logout-btn {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    padding: 4px;
    border-radius: 4px;
    display: flex;
    align-items: center;
    justify-content: center;
    transition:
      color 0.15s,
      background 0.15s;
    flex-shrink: 0;
  }

  .logout-btn:hover {
    color: var(--error);
    background: var(--error-subtle);
  }

  /* ── Main wrap ── */
  .main-wrap {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .main-wrap--workspace {
    width: 100%;
  }

  .topbar--hidden {
    display: none !important;
  }

  /* ── Topbar (mobile only) ── */
  .topbar {
    display: none;
    align-items: center;
    justify-content: space-between;
    padding: 0 1rem;
    height: var(--topbar-h);
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    position: sticky;
    top: 0;
    z-index: var(--z-sticky);
    flex-shrink: 0;
  }

  .topbar__toggle {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-secondary);
    padding: 6px;
    border-radius: var(--radius-md);
    display: flex;
    align-items: center;
    transition:
      background 0.15s,
      color 0.15s;
  }

  .topbar__toggle:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .topbar__brand {
    display: flex;
    align-items: center;
    gap: 6px;
    text-decoration: none;
  }

  .topbar__actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .topbar__icon-btn {
    position: relative;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-secondary);
    padding: 6px;
    border-radius: var(--radius-md);
    display: flex;
    align-items: center;
    text-decoration: none;
    transition:
      background 0.15s,
      color 0.15s;
  }

  .topbar__icon-btn:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .main-content {
    flex: 1;
    overflow-y: auto;
    min-height: 0;
  }

  /* ── Mobile overlay ── */
  .mobile-overlay {
    display: none;
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    z-index: calc(var(--z-sticky) - 1);
    backdrop-filter: blur(2px);
  }

  /* ── Responsive ── */
  @media (max-width: 768px) {
    .sidebar--collapsed {
      width: 220px;
    }

    .sidebar {
      position: fixed;
      left: 0;
      top: 0;
      transform: translateX(-100%);
    }

    .sidebar--open {
      transform: translateX(0);
      box-shadow: var(--shadow-xl);
    }

    .mobile-overlay {
      display: block;
    }

    .topbar {
      display: flex;
    }
  }

  .sidebar--collapsed .logo-name,
  .sidebar--collapsed .nav-item__label,
  .sidebar--collapsed .nav-section-label,
  .sidebar--collapsed .user-info,
  .sidebar--collapsed .tier-pill {
    display: none;
  }

  .sidebar--collapsed .sidebar__section {
    margin-top: 0.5rem;
  }

  .sidebar--collapsed .logo-link {
    display: none;
  }

  .sidebar--collapsed .sidebar__logo {
    justify-content: center;
  }

  .sidebar--collapsed .sidebar__body {
    padding-inline: 0.4rem;
    overflow: visible;
  }

  .sidebar--collapsed .nav-item {
    position: relative;
    display: flex;
    justify-content: center;
    padding: 0.45rem;
  }

  .sidebar--collapsed .sidebar__collapse-btn {
    position: relative;
  }

  .sidebar--collapsed .sidebar__collapse-btn::after,
  .sidebar--collapsed .logout-btn::after,
  .sidebar--collapsed .nav-item::after {
    content: attr(data-tooltip);
    position: absolute;
    left: calc(100% + 10px);
    top: 50%;
    transform: translateY(-50%) translateX(-4px);
    background: var(--surface-strong);
    color: var(--text-primary);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.2rem 0.45rem;
    font-size: 0.6875rem;
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
    transition:
      opacity 70ms linear,
      transform 70ms ease-out;
    z-index: var(--z-tooltip);
  }

  .sidebar--collapsed .sidebar__collapse-btn:hover::after,
  .sidebar--collapsed .logout-btn:hover::after,
  .sidebar--collapsed .nav-item:hover::after {
    opacity: 1;
    transform: translateY(-50%) translateX(0);
    transition-delay: 25ms;
  }

  .nav-item :global(svg) {
    width: 18px;
    height: 18px;
  }

  .nav-item__badge {
    margin-left: auto;
    background: var(--error);
    color: #fff;
    font-size: 0.6875rem;
    font-weight: 700;
    line-height: 1;
    padding: 2px 6px;
    border-radius: 999px;
    flex-shrink: 0;
  }

  .sidebar--collapsed .nav-item__badge {
    display: none;
  }

  .topbar__badge-dot {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--error);
    border: 1.5px solid var(--surface);
  }

  .sidebar--collapsed .sidebar__theme-toggle {
    display: flex;
    justify-content: center;
  }

  .sidebar--collapsed .user-card {
    justify-content: center;
    padding: 0.35rem;
  }

  .sidebar--collapsed .logout-btn {
    display: none;
  }
</style>
