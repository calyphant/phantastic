<!-- src/routes/(app)/w/[workspaceSlug]/settings/notifications/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { createCalyphantApi, type PlatformNotification } from "$lib/api";
  import { readAccessToken, readAccountAccessToken } from "$lib/utils/auth-cookies";
  import { refreshAccountSession } from "$lib/utils/auth-session";
  import { notificationsStore } from "$lib/stores/notifications.svelte";
  import { toast } from "$lib/stores/toast.svelte";

  const api = createCalyphantApi({
    getAccessToken: () => readAccountAccessToken() ?? readAccessToken(),
    onUnauthorized: async () => {
      const result = await refreshAccountSession();
      return result.ok ? result.accessToken : null;
    },
  });

  const workspace = $derived($page.data?.workspace);
  const workspaceId = $derived(workspace?.id as string | undefined);
  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);

  let loading = $state(true);
  let loadError = $state("");
  let items = $state<PlatformNotification[]>([]);
  let markingAll = $state(false);

  const unread = $derived(items.filter((n) => !n.read));

  async function load() {
    if (!workspaceId) return;
    loading = true;
    loadError = "";
    try {
      const result = await api.platform.notifications.list({
        workspace_id: workspaceId,
        limit: 20,
      });
      if (!result.ok) {
        loadError = result.error.error ?? "Couldn't load notifications.";
        return;
      }
      items = (result.data ?? []).filter((n) => n.deleted_at === null);
    } catch {
      loadError = "Couldn't load notifications. Check your connection.";
    } finally {
      loading = false;
    }
  }

  onMount(load);

  async function openNotification(n: PlatformNotification) {
    if (!n.read) {
      const previous = items;
      items = items.map((x) => (x.id === n.id ? { ...x, read: true } : x));
      const result = await api.platform.notifications.markRead(n.id);
      if (!result.ok) {
        items = previous;
        toast.error("Couldn't mark as read", result.error.error ?? "Please try again.");
        return;
      }
      notificationsStore.refresh();
    }
    if (n.action_url) goto(n.action_url);
  }

  async function markAllWorkspaceRead() {
    if (!workspaceId || unread.length === 0) return;
    markingAll = true;
    const previous = items;
    items = items.map((n) => ({ ...n, read: true }));
    try {
      const result = await api.platform.notifications.markAllRead({ workspace_id: workspaceId });
      if (!result.ok) {
        items = previous;
        toast.error("Couldn't mark all as read", result.error.error ?? "Please try again.");
        return;
      }
      toast.success(`Marked ${result.data.updated} as read`);
      notificationsStore.refresh();
    } catch {
      items = previous;
      toast.error("Couldn't mark all as read", "Check your connection.");
    } finally {
      markingAll = false;
    }
  }

  function relativeTime(iso: string): string {
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 7) return `${days}d ago`;
    return new Date(iso).toLocaleDateString();
  }
</script>

<svelte:head>
  <title>Notifications — {workspace?.name ?? "Workspace"} settings</title>
</svelte:head>

<div class="settings-header">
  <div>
    <h1 class="settings-title">Notifications</h1>
    <p class="settings-desc">
      Latest activity in this workspace. Delivery channels and category toggles are personal — <a
        href="/settings/notifications"
        class="link-inline">notification settings</a
      >.
    </p>
  </div>
  {#if unread.length > 0}
    <button
      type="button"
      class="btn-outline-sm"
      onclick={markAllWorkspaceRead}
      disabled={markingAll}
    >
      {#if markingAll}<span class="spinner"></span>{/if}
      {markingAll ? "Marking…" : `Mark all read (${unread.length})`}
    </button>
  {/if}
</div>

{#if loading}
  <div class="skeleton-list">
    {#each { length: 4 } as _, i (i)}
      <div class="skeleton" style="height: 64px; border-radius: var(--radius-lg);"></div>
    {/each}
  </div>
{:else if loadError}
  <div class="empty-state">
    <p class="empty-state__title">Couldn't load notifications</p>
    <p class="empty-state__text">{loadError}</p>
    <button type="button" class="btn-outline-sm" onclick={load}>Try again</button>
  </div>
{:else if items.length === 0}
  <div class="empty-state">
    <p class="empty-state__title">Nothing here yet</p>
    <p class="empty-state__text">
      Workspace activity — migrations, backups, team changes — will show up here.
    </p>
  </div>
{:else}
  <div class="notif-list">
    {#each items as n (n.id)}
      <div
        class="notif-item {!n.read ? 'notif-item--unread' : ''}"
        role="button"
        tabindex="0"
        onclick={() => openNotification(n)}
        onkeydown={(e) => e.key === "Enter" && openNotification(n)}
      >
        <div class="notif-item__dot" aria-hidden="true"></div>
        <div class="notif-item__body">
          <p class="notif-item__title">{n.title}</p>
          {#if n.body}<p class="notif-item__text">{n.body}</p>{/if}
          <span class="notif-item__time">{relativeTime(n.created_at)}</span>
        </div>
      </div>
    {/each}
  </div>
  <a href="/notifications?workspace_id={workspaceId}" class="link-inline view-all">
    View full inbox filtered to this workspace →
  </a>
{/if}

<style>
  .settings-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1.5rem;
  }
  .settings-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    margin: 0 0 0.25rem;
  }
  .settings-desc {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    max-width: 60ch;
    line-height: 1.5;
  }
  .link-inline {
    color: var(--brand);
    text-decoration: none;
  }
  .link-inline:hover {
    text-decoration: underline;
  }
  .btn-outline-sm {
    padding: 0.375rem 0.875rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    background: transparent;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .btn-outline-sm:hover:not(:disabled) {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .btn-outline-sm:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }
  .spinner {
    width: 12px;
    height: 12px;
    border: 2px solid var(--border);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .skeleton-list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .skeleton {
    background: var(--border);
  }
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 2rem 0;
  }
  .empty-state__title {
    font-size: 1rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }
  .empty-state__text {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }
  .notif-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .notif-item {
    display: flex;
    gap: 0.75rem;
    align-items: flex-start;
    padding: 0.75rem 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    cursor: pointer;
  }
  .notif-item:hover {
    border-color: var(--border-strong);
  }
  .notif-item__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--border);
    margin-top: 6px;
    flex-shrink: 0;
  }
  .notif-item--unread .notif-item__dot {
    background: var(--brand);
  }
  .notif-item__body {
    min-width: 0;
  }
  .notif-item__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 2px;
  }
  .notif-item--unread .notif-item__title {
    font-weight: 700;
  }
  .notif-item__text {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0 0 4px;
    line-height: 1.45;
  }
  .notif-item__time {
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  .view-all {
    display: inline-block;
    margin-top: 1rem;
    font-size: 0.875rem;
  }
</style>
