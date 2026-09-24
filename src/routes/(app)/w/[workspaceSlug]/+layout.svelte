<!-- src/routes/(app)/w/[workspaceSlug]/+layout.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount, onDestroy } from "svelte";
  import type { Snippet } from "svelte";
  import { goto } from "$app/navigation";
  import Toaster from "$lib/components/ui/Toaster.svelte";
  import ThemeToggle from "$lib/components/ui/ThemeToggle.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import { createCalyphantApi } from "$lib/api/index.js";
  import {
    clearAuthTokens,
    readAccessToken,
    readAccountAccessToken,
  } from "$lib/utils/auth-cookies";
  import { setActiveWorkspaceId } from "$lib/utils/auth-active-workspace";
  import { wasSelfInitiatedSchemaChange } from "$lib/utils/schema-lifecycle";
  import { workspaceEvents } from "$lib/stores/workspace-events.svelte";
  import { notificationsStore } from "$lib/stores/notifications.svelte";

  import type { LayoutData } from "./$types";

  let { children, data }: { children: Snippet; data: LayoutData } = $props();

  const workspace = $derived(data.workspace);
  const user = $derived(data.user);

  // Unread count is fed by the parent (app) layout's notificationsStore.init,
  // which runs on every route — read it here, don't start a second poller.
  const unreadCount = $derived(notificationsStore.unreadCount);

  // Sidebar identity mirrors the account sidebar: server data carries JWT
  // claims only (no avatar, name often null), so hydrate the display
  // identity client-side. Best-effort: initials stay until the profile
  // loads, and a broken avatar URL falls back to initials.
  let displayAvatar = $state("");
  let avatarBroken = $state(false);
  let profileName = $state<string | null>(null);
  const displayName = $derived(
    profileName ?? user?.full_name ?? user?.email.split("@")[0] ?? "You"
  );
  const initials = $derived(() => {
    const name = user?.full_name ?? user?.email ?? "U";
    return name
      .split(" ")
      .map((n: string) => n[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();
  });

  let showLogoutConfirm = $state(false);

  function requestLogout() {
    showLogoutConfirm = true;
  }

  async function confirmLogout() {
    showLogoutConfirm = false;
    clearAuthTokens();
    await goto("/login");
  }

  // Keep the active workspace id current so the refresh timer and the default
  // auth-failure handler mint/refresh the workspace-scoped token for the
  // workspace actually being viewed (re-runs when switching workspaces).
  $effect(() => {
    setActiveWorkspaceId(workspace?.id ?? null);
  });

  // WS connection
  let wsConnected = $state(false);
  let wsError = $state(false);

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  // --- Sidebar ---
  let sidebarOpen = $state(false);
  let sidebarCollapsed = $state(false);

  const currentPath = $derived($page.url.pathname);

  const slug = $derived($page.params.workspaceSlug);

  function isActive(href: string) {
    return currentPath === href || currentPath.startsWith(href + "/");
  }

  function isConnection() {
    return currentPath.includes("/connections/") && !currentPath.endsWith("/connections");
  }

  const connectionId = $derived(() => {
    const parts = currentPath.split("/connections/");
    if (parts.length < 2) return null;
    const rest = parts[1].split("/")[0];
    return rest || null;
  });

  const connSubSection = $derived(() => {
    if (!connectionId()) return null;
    const base = `/w/${slug}/connections/${connectionId()}`;
    const sub = currentPath.replace(base, "");
    return sub.split("/")[1] ?? null;
  });

  // WS setup
  let ws: WebSocket | null = null;
  let wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let wsReconnectAttempt = 0;
  let wsClosedByClient = false;

  function clearWsReconnectTimer() {
    if (wsReconnectTimer) {
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = null;
    }
  }

  function connectWorkspaceSocket() {
    if (!workspace?.id) {
      toast.error("Workspace not found");
      goto("/workspaces");
      return;
    }

    const token = readAccessToken();
    if (!token) {
      wsConnected = false;
      wsError = true;
      return;
    }

    const result = api.engine.pubsub.openWorkspaceWebSocket(workspace.id, token);
    if (!result.ok) {
      wsConnected = false;
      wsError = true;
      return;
    }

    ws = result.data;
    wsClosedByClient = false;

    ws.addEventListener("open", () => {
      wsConnected = true;
      wsError = false;
      wsReconnectAttempt = 0;
    });

    ws.addEventListener("message", (ev) => {
      if (typeof ev.data !== "string") return;
      const parsed = api.engine.pubsub.parseWebSocketMessage(ev.data, workspace?.id);
      if (!parsed.ok) return;
      const message = parsed.data;
      if (!("event" in message)) return;
      if (
        message.event === "schema_changed" &&
        currentPath.includes("/connections") &&
        !wasSelfInitiatedSchemaChange(message.entity_id)
      ) {
        toast.info("Schema updated", `${message.entity_id ?? "Object"} changed`);
      }
      // Fan out to any domain-specific subscribers (migrations, etc.) registered via
      // subscribeWorkspaceEvent(). This is the ONE workspace WebSocket — other domains must
      // never open a second connection, they subscribe here instead.
      workspaceEvents.dispatch(message);
    });

    ws.addEventListener("close", (ev) => {
      wsConnected = false;
      ws = null;
      if (wsClosedByClient) return;

      const plan = api.engine.pubsub.reconnectPlan(ev.code, wsReconnectAttempt);
      wsError = plan.close_type !== "normal";
      if (!plan.reconnect) return;

      wsReconnectAttempt += 1;
      clearWsReconnectTimer();
      wsReconnectTimer = setTimeout(connectWorkspaceSocket, plan.delay_ms ?? 1000);
    });

    ws.addEventListener("error", () => {
      wsError = true;
    });
  }

  onMount(() => {
    connectWorkspaceSocket();
    api.iam.users
      .getMe(readAccountAccessToken() ?? readAccessToken())
      .then((result) => {
        if (result.ok) {
          displayAvatar = result.data.avatar?.url ?? result.data.avatar_url ?? "";
          avatarBroken = false;
          if (result.data.full_name?.trim()) profileName = result.data.full_name;
        }
      })
      .catch(() => {});
  });

  onDestroy(() => {
    wsClosedByClient = true;
    clearWsReconnectTimer();
    ws?.close(1000);
    ws = null;
  });

  const tierLabel: Record<string, string> = {
    explorer: "Explorer",
    builder: "Builder",
    team: "Team",
    mega_team: "Mega Team",
    enterprise: "Enterprise",
  };

  const navSections = $derived([
    {
      label: null,
      items: [
        {
          href: `/w/${slug}`,
          label: "Overview",
          icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M3 5.2A1.2 1.2 0 0 1 4.2 4h3.6A1.2 1.2 0 0 1 9 5.2v3.6A1.2 1.2 0 0 1 7.8 10H4.2A1.2 1.2 0 0 1 3 8.8V5.2zM10.2 5.2A1.2 1.2 0 0 1 11.4 4H15v6h-3.6a1.2 1.2 0 0 1-1.2-1.2V5.2zM3 11.2A1.2 1.2 0 0 1 4.2 10h10.6v2.8a1.2 1.2 0 0 1-1.2 1.2H4.2A1.2 1.2 0 0 1 3 12.8v-1.6z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/></svg>`,
        },
        {
          href: `/w/${slug}/connections`,
          label: "Connections",
          icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><circle cx="9" cy="9" r="5.9" stroke="currentColor" stroke-width="1.35"/><circle cx="9" cy="9" r="2.2" stroke="currentColor" stroke-width="1.35"/><path d="M9 3v2.6M9 12.4V15M3 9h2.6M12.4 9H15" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>`,
        },
        {
          href: `/w/${slug}/notifications`,
          label: "Notifications",
          icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M9 2.25c-2.9 0-5.25 2.35-5.25 5.25v3.1L2.6 12.4v.85h12.8v-.85l-1.15-1.8V7.5C14.25 4.6 11.9 2.25 9 2.25z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M7.1 14.4a1.9 1.9 0 0 0 3.8 0" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
        },
      ],
    },
    {
      label: "Settings",
      items: [
        {
          href: `/w/${slug}/settings`,
          label: "Settings",
          icon: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M9 3.2l1.2.7 1.4-.3.8 1.2 1.1.9-.3 1.3.7 1.2-.7 1.2.3 1.3-1.1.9-.8 1.2-1.4-.3-1.2.7-1.2-.7-1.4.3-.8-1.2-1.1-.9.3-1.3-.7-1.2.7-1.2-.3-1.3 1.1-.9.8-1.2 1.4.3 1.2-.7z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><circle cx="9" cy="9" r="2.1" stroke="currentColor" stroke-width="1.3"/></svg>`,
        },
      ],
    },
  ]);
</script>

<svelte:head>
  <title>{workspace?.name ?? "Workspace"} — Calyphant</title>
</svelte:head>

<div class="ws-shell">
  <!-- Mobile overlay -->
  {#if sidebarOpen}
    <div class="ws-overlay" role="presentation" onclick={() => (sidebarOpen = false)}></div>
  {/if}

  <!-- Sidebar -->
  <aside
    class="ws-sidebar"
    class:ws-sidebar--open={sidebarOpen}
    class:ws-sidebar--collapsed={sidebarCollapsed}
  >
    <!-- Workspace header -->
    <div class="ws-sidebar__header">
      <a
        href="/workspaces"
        class="ws-back-link"
        data-tooltip="All workspaces"
        aria-label="All workspaces"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path
            d="M9 2L4 7l5 5"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </a>
      <div class="ws-identity">
        <div class="ws-avatar">
          {workspace?.name?.[0]?.toUpperCase() ?? "W"}
        </div>
        <div class="ws-identity__info">
          <p class="ws-identity__name">{workspace?.name ?? "Workspace"}</p>
          <p class="ws-identity__tier">{tierLabel[workspace?.billing_tier] ?? "Explorer"}</p>
        </div>
      </div>
      <button
        type="button"
        class="ws-sidebar__collapse-btn"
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

    <!-- Navigation -->
    <nav class="ws-nav" aria-label="Workspace navigation">
      {#each navSections as section (section.label ?? "main")}
        {#if section.label}
          <p class="ws-nav__section-label">{section.label}</p>
        {/if}
        {#each section.items as item (item.href)}
          <a
            href={item.href}
            data-tooltip={item.label}
            class="ws-nav__item {isActive(item.href) &&
            !(item.href === `/w/${slug}` && currentPath !== `/w/${slug}`)
              ? 'ws-nav__item--active'
              : ''}"
            onclick={() => (sidebarOpen = false)}
          >
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            {@html item.icon}
            <span class="ws-nav__label">{item.label}</span>
            {#if item.href === `/w/${slug}/notifications` && unreadCount > 0}
              <span class="ws-nav__badge">{unreadCount > 99 ? "99+" : unreadCount}</span>
            {/if}
          </a>
        {/each}
      {/each}
    </nav>

    <!-- WS status dot -->
    <div class="ws-sidebar__footer">
      <div class="ws-sidebar__theme-toggle">
        <ThemeToggle size="sm" />
      </div>
      <div class="ws-status">
        <span
          class="ws-status__dot {wsConnected
            ? 'ws-status__dot--on'
            : wsError
              ? 'ws-status__dot--err'
              : 'ws-status__dot--off'}"
        ></span>
        <span class="ws-status__label"
          >{wsConnected ? "Live" : wsError ? "Disconnected" : "Connecting"}</span
        >
      </div>
      {#if user}
        <div class="user-card" data-user-id={user.id}>
          <a href="/w/{slug}/settings" class="user-identity" aria-label="Open workspace settings">
            <span class="user-avatar">
              {#if displayAvatar && !avatarBroken}
                <img
                  src={displayAvatar}
                  alt=""
                  class="user-avatar__img"
                  onerror={() => (avatarBroken = true)}
                />
              {:else}
                {initials()}
              {/if}
            </span>
            <span class="user-info">
              <span class="user-name">{displayName}</span>
            </span>
          </a>
          <button
            type="button"
            class="logout-btn"
            onclick={requestLogout}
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
      {/if}
    </div>
  </aside>

  <!-- Main -->
  <div class="ws-main">
    <!-- Mobile topbar -->
    <div class="ws-topbar">
      <button
        type="button"
        class="ws-topbar__menu"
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
      <span class="ws-topbar__name">{workspace?.name}</span>
      {#if isConnection()}
        <span style="color: var(--text-muted); font-size: 0.875rem;">
          / {connectionId()}
          {connSubSection() ? `/ ${connSubSection()}` : ""}
        </span>
      {/if}
    </div>

    <div class="ws-content">
      {@render children()}
    </div>
  </div>
</div>

{#if showLogoutConfirm}
  <div
    class="modal-backdrop"
    role="presentation"
    onclick={() => (showLogoutConfirm = false)}
    onkeydown={(e) => {
      if (e.key === "Escape") showLogoutConfirm = false;
    }}
  >
    <div
      class="modal-card"
      role="dialog"
      aria-modal="true"
      aria-labelledby="logout-title"
      tabindex={-1}
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
    >
      <h2 id="logout-title" class="modal-card__title">Sign out?</h2>
      <p class="modal-card__body">
        You'll need your email and password to get back in. Unsaved work on this page will be lost.
      </p>
      <div class="modal-card__actions">
        <button type="button" class="btn-ghost-sm" onclick={() => (showLogoutConfirm = false)}>
          Stay signed in
        </button>
        <button type="button" class="btn-danger-sm" onclick={confirmLogout}> Sign out </button>
      </div>
    </div>
  </div>
{/if}

<Toaster />

<style>
  .ws-shell {
    display: flex;
    height: 100dvh;
    overflow: hidden;
    background: var(--bg);
  }

  .ws-overlay {
    display: none;
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    z-index: calc(var(--z-sticky) - 1);
    backdrop-filter: blur(2px);
  }

  .ws-sidebar {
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
  }

  .ws-sidebar--collapsed {
    width: 72px;
    overflow: visible;
  }

  .ws-sidebar__header {
    padding: 0.875rem 0.75rem;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .ws-sidebar__collapse-btn {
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

  .ws-sidebar__collapse-btn:hover {
    color: var(--text-primary);
    background: var(--surface);
  }

  .ws-back-link {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: var(--radius-sm);
    color: var(--text-muted);
    text-decoration: none;
    transition:
      background var(--duration-fast),
      color var(--duration-fast);
    flex-shrink: 0;
  }

  .ws-back-link:hover {
    background: var(--surface-subtle);
    color: var(--text-secondary);
  }

  .ws-identity {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }

  .ws-avatar {
    width: 28px;
    height: 28px;
    border-radius: 7px;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .ws-identity__info {
    min-width: 0;
  }

  .ws-identity__name {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ws-identity__tier {
    font-size: 0.625rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    margin: 0;
  }

  .user-card {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 0.625rem;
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
    background: #6b7280;
    flex-shrink: 0;
    overflow: hidden;
  }

  .user-avatar__img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .user-identity {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1;
    min-width: 0;
    text-decoration: none;
    border-radius: var(--radius-sm);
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

  .user-identity:hover .user-name {
    color: var(--brand);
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

  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
    background: rgba(0, 0, 0, 0.45);
  }

  .modal-card {
    width: min(380px, 100%);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 1.5rem;
    box-shadow: 0 20px 50px rgba(0, 0, 0, 0.25);
  }

  .modal-card__title {
    font-size: 1.0625rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 0.5rem;
  }

  .modal-card__body {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0 0 1.25rem;
    line-height: 1.5;
  }

  .modal-card__actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.75rem;
  }

  .btn-ghost-sm {
    padding: 0.5rem 1rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    background: transparent;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
  }

  .btn-ghost-sm:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .btn-danger-sm {
    padding: 0.5rem 1rem;
    font-size: 0.8125rem;
    font-weight: 600;
    color: #fff;
    background: var(--error);
    border: 1px solid var(--error);
    border-radius: var(--radius-md);
    cursor: pointer;
  }

  .btn-danger-sm:hover {
    filter: brightness(0.94);
  }

  .ws-nav {
    flex: 1;
    overflow-y: auto;
    padding: 0.75rem 0.5rem;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .ws-nav__section-label {
    font-size: 0.625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
    padding: 0.75rem 0.625rem 0.375rem;
    margin: 0;
  }

  .ws-nav__item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 0.625rem;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 400;
    color: var(--text-secondary);
    text-decoration: none;
    transition:
      background var(--duration-fast),
      color var(--duration-fast);
  }

  .ws-nav__item:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .ws-nav__item--active {
    background: var(--brand-subtle);
    color: var(--brand);
    font-weight: 500;
  }

  .ws-nav__item--active:hover {
    background: var(--brand-subtle);
    color: var(--brand);
  }

  .ws-sidebar__footer {
    padding: 0.75rem;
    border-top: 1px solid var(--border);
    flex-shrink: 0;
  }

  .ws-sidebar__theme-toggle {
    margin-bottom: 0.625rem;
  }

  .ws-status {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .ws-status__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .ws-status__dot--on {
    background: var(--success);
    box-shadow: 0 0 0 2px var(--success-subtle);
  }
  .ws-status__dot--off {
    background: var(--text-muted);
  }
  .ws-status__dot--err {
    background: var(--error);
  }

  .ws-status__label {
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .ws-main {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .ws-topbar {
    display: none;
    align-items: center;
    gap: 0.75rem;
    padding: 0 1rem;
    height: var(--topbar-h);
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    position: sticky;
    top: 0;
    z-index: var(--z-sticky);
    flex-shrink: 0;
  }

  .ws-topbar__menu {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-secondary);
    padding: 6px;
    border-radius: var(--radius-md);
    display: flex;
    transition: background var(--duration-fast);
  }

  .ws-topbar__menu:hover {
    background: var(--surface-subtle);
  }

  .ws-topbar__name {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .ws-content {
    flex: 1;
    overflow-y: auto;
    min-height: 0;
  }

  @media (max-width: 768px) {
    .ws-sidebar--collapsed {
      width: 220px;
    }

    .ws-sidebar {
      position: fixed;
      left: 0;
      top: 0;
      transform: translateX(-100%);
      transition: transform var(--duration-slow) var(--ease-out);
    }

    .ws-sidebar--open {
      transform: translateX(0);
      box-shadow: var(--shadow-xl);
    }

    .ws-overlay {
      display: block;
    }
    .ws-topbar {
      display: flex;
    }
  }

  .ws-sidebar--collapsed .ws-identity__info,
  .ws-sidebar--collapsed .ws-nav__section-label,
  .ws-sidebar--collapsed .ws-nav__label,
  .ws-sidebar--collapsed .ws-nav__badge,
  .ws-sidebar--collapsed .ws-status__label {
    display: none;
  }

  .ws-sidebar--collapsed .ws-sidebar__header {
    justify-content: center;
    gap: 0.375rem;
    padding-inline: 0.35rem;
  }

  .ws-sidebar--collapsed .ws-back-link {
    display: none;
  }

  .ws-sidebar--collapsed .ws-nav {
    padding-inline: 0.35rem;
    overflow: visible;
  }

  .ws-sidebar--collapsed .ws-sidebar__collapse-btn,
  .ws-sidebar--collapsed .ws-nav__item {
    position: relative;
  }

  .ws-sidebar--collapsed .ws-nav__item {
    justify-content: center;
    gap: 0;
    padding: 0.45rem;
  }

  .ws-sidebar--collapsed .ws-sidebar__collapse-btn::after,
  .ws-sidebar--collapsed .ws-nav__item::after {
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
    opacity: 0;
    pointer-events: none;
    z-index: var(--z-tooltip);
    transition:
      opacity 70ms linear,
      transform 70ms ease-out;
  }

  .ws-sidebar--collapsed .ws-sidebar__collapse-btn:hover::after,
  .ws-sidebar--collapsed .ws-nav__item:hover::after {
    opacity: 1;
    transform: translateY(-50%) translateX(0);
    transition-delay: 25ms;
  }

  .ws-sidebar--collapsed .ws-sidebar__theme-toggle,
  .ws-sidebar--collapsed .ws-status {
    display: flex;
    justify-content: center;
  }

  .ws-sidebar--collapsed .ws-identity {
    display: none;
  }

  .ws-sidebar--collapsed .user-card {
    justify-content: center;
    padding: 0.35rem;
  }

  .ws-sidebar--collapsed .user-info {
    display: none;
  }

  .ws-sidebar--collapsed .logout-btn {
    display: none;
  }

  .ws-nav__item :global(svg) {
    width: 18px;
    height: 18px;
  }

  .ws-nav__badge {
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
</style>
