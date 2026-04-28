<!-- src/routes/admin/+layout.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import type { Snippet } from "svelte";
  import Toaster from "$lib/components/ui/Toaster.svelte";
  import ThemeToggle from "$lib/components/ui/ThemeToggle.svelte";
  import type { LayoutData } from "./$types";

  let { children, data }: { children: Snippet; data: LayoutData } = $props();

  const user = $derived(data.user);
  const currentPath = $derived($page.url.pathname);

  function isActive(href: string) {
    return currentPath === href || currentPath.startsWith(href + "/");
  }

  const navItems = [
    {
      href: "/admin/dashboard",
      label: "Dashboard",
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><rect x="1" y="1" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.2"/><rect x="9" y="1" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.2"/><rect x="1" y="9" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.2"/><rect x="9" y="9" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.2"/></svg>`,
    },
    {
      href: "/admin/users",
      label: "Users",
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="5.5" r="2.5" stroke="currentColor" stroke-width="1.2"/><path d="M2.5 13.5C3 11.5 5.2 10 8 10s5 1.5 5.5 3.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`,
    },
    {
      href: "/admin/audit",
      label: "Audit Log",
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 3.5h12M2 7.5h8M2 11.5h6" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><circle cx="12.5" cy="11.5" r="2.5" stroke="currentColor" stroke-width="1.2"/><path d="M14.5 13.5l1.5 1.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`,
    },
    {
      href: "/admin/extensions",
      label: "Extensions",
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M8 1.5L14.5 5v6L8 14.5 1.5 11V5L8 1.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><circle cx="8" cy="8" r="2" stroke="currentColor" stroke-width="1.2"/></svg>`,
    },
    {
      href: "/admin/monitoring",
      label: "Monitoring",
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M1 11l3.5-5 3 2.5 3.5-6 3 4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M1 14h14" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`,
    },
    {
      href: "/admin/flags",
      label: "Feature Flags",
      icon: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 2v12M3 2h9l-2.5 4L12 10H3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    },
  ];

  let sidebarOpen = $state(false);
</script>

<svelte:head>
  <title>Admin — Calyphant</title>
</svelte:head>

<div class="admin-shell">
  <!-- Mobile overlay -->
  {#if sidebarOpen}
    <div class="overlay" role="presentation" onclick={() => (sidebarOpen = false)}></div>
  {/if}

  <!-- Sidebar -->
  <aside class="admin-sidebar" class:admin-sidebar--open={sidebarOpen}>
    <div class="sidebar-head">
      <a href="/admin/dashboard" class="sidebar-brand">
        <div class="brand-icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M3.5 8A4.5 4.5 0 0 1 8 3.5c1.3 0 2.45.53 3.3 1.38" stroke="white" stroke-width="1.5" stroke-linecap="round"/>
            <circle cx="8" cy="8" r="1.5" fill="white"/>
            <path d="M12.5 8A4.5 4.5 0 0 1 8 12.5c-1.3 0-2.45-.53-3.3-1.38" stroke="white" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
        </div>
        <div class="brand-text">
          <span class="brand-name">Calyphant</span>
          <span class="brand-admin">Admin Console</span>
        </div>
      </a>
      <a href="/workspaces" class="back-link" title="Back to app">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M9 2L4 7l5 5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </a>
    </div>

    <nav class="sidebar-nav" aria-label="Admin navigation">
      {#each navItems as item (item.href)}
        <a
          href={item.href}
          class="nav-link {isActive(item.href) ? 'nav-link--active' : ''}"
          onclick={() => (sidebarOpen = false)}
        >
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          {@html item.icon}
          {item.label}
        </a>
      {/each}
    </nav>

    <div class="sidebar-footer">
      <ThemeToggle size="sm" />
      <div class="admin-user">
        <div class="admin-user__avatar">
          {user?.email?.[0]?.toUpperCase() ?? "A"}
        </div>
        <div class="admin-user__info">
          <p class="admin-user__email">{user?.email ?? "admin"}</p>
          <span class="admin-user__badge">Superadmin</span>
        </div>
      </div>
    </div>
  </aside>

  <!-- Main -->
  <div class="admin-main">
    <!-- Topbar (mobile) -->
    <div class="admin-topbar">
      <button
        type="button"
        class="topbar-menu"
        onclick={() => (sidebarOpen = !sidebarOpen)}
        aria-label="Toggle sidebar"
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
          <path d="M2 5h14M2 9h14M2 13h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
      </button>
      <span class="topbar-title">Admin Console</span>
    </div>

    <main class="admin-content">
      {@render children()}
    </main>
  </div>
</div>

<Toaster />

<style>
  .admin-shell {
    display: flex;
    min-height: 100dvh;
    background: var(--bg);
  }

  .overlay {
    display: none;
    position: fixed;
    inset: 0;
    background: rgba(0,0,0,0.5);
    z-index: 49;
    backdrop-filter: blur(2px);
  }

  /* ── Sidebar ── */
  .admin-sidebar {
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
    z-index: 50;
    background: color-mix(in oklab, var(--error) 3%, var(--surface));
  }

  .sidebar-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 1rem;
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
  }

  .sidebar-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    text-decoration: none;
    min-width: 0;
    flex: 1;
  }

  .brand-icon {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    background: color-mix(in oklab, var(--error) 80%, var(--brand));
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .brand-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .brand-name {
    font-family: var(--font-mono);
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
  }

  .brand-admin {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--error);
  }

  .back-link {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: var(--radius-sm);
    color: var(--text-muted);
    text-decoration: none;
    border: 1px solid var(--border);
    transition: all 0.12s;
    flex-shrink: 0;
  }

  .back-link:hover {
    background: var(--surface-subtle);
    color: var(--text-secondary);
  }

  .sidebar-nav {
    flex: 1;
    overflow-y: auto;
    padding: 0.75rem 0.5rem;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .nav-link {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 0.75rem;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 400;
    color: var(--text-secondary);
    text-decoration: none;
    transition: all 0.12s;
  }

  .nav-link:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .nav-link--active {
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
    color: var(--error);
    font-weight: 600;
    border-left: 2px solid var(--error);
    padding-left: calc(0.75rem - 2px);
  }

  .nav-link--active:hover {
    background: color-mix(in oklab, var(--error) 12%, var(--surface));
    color: var(--error);
  }

  .sidebar-footer {
    padding: 0.75rem;
    border-top: 1px solid var(--border);
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .admin-user {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    background: color-mix(in oklab, var(--error) 6%, var(--surface-subtle));
    border: 1px solid color-mix(in oklab, var(--error) 20%, var(--border));
    border-radius: var(--radius-md);
  }

  .admin-user__avatar {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: color-mix(in oklab, var(--error) 70%, var(--brand));
    color: #fff;
    font-size: 0.625rem;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .admin-user__info {
    min-width: 0;
    flex: 1;
  }

  .admin-user__email {
    font-size: 0.6875rem;
    color: var(--text-secondary);
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .admin-user__badge {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--error);
  }

  /* ── Main ── */
  .admin-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .admin-topbar {
    display: none;
    align-items: center;
    gap: 0.75rem;
    padding: 0 1rem;
    height: var(--topbar-h);
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    position: sticky;
    top: 0;
    z-index: 40;
    flex-shrink: 0;
  }

  .topbar-menu {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-secondary);
    padding: 6px;
    border-radius: var(--radius-md);
    display: flex;
    transition: background 0.12s;
  }

  .topbar-menu:hover { background: var(--surface-subtle); }

  .topbar-title {
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--text-primary);
    font-family: var(--font-mono);
  }

  .admin-content {
    flex: 1;
    overflow-y: auto;
    min-height: 0;
  }

  @media (max-width: 768px) {
    .admin-sidebar {
      position: fixed;
      left: 0;
      top: 0;
      transform: translateX(-100%);
      transition: transform var(--duration-slow) var(--ease-out);
    }

    .admin-sidebar--open { transform: translateX(0); box-shadow: var(--shadow-xl); }

    .overlay { display: block; }

    .admin-topbar { display: flex; }
  }
</style>