<!-- src/routes/(app)/notifications/+page.svelte -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { page } from "$app/stores";
  import { createCalyphantApi, type PlatformNotification } from "$lib/api";
  import { notificationHasMore } from "$lib/api/platform/notifications";
  import NotificationCard from "$lib/components/notifications/NotificationCard.svelte";
  import { categoryOf } from "$lib/utils/notification-display";
  import { toast } from "$lib/stores/toast.svelte";
  import { notificationsStore } from "$lib/stores/notifications.svelte";
  import { readAccessToken, readAccountAccessToken } from "$lib/utils/auth-cookies";
  import { refreshAccountSession } from "$lib/utils/auth-session";

  const api = createCalyphantApi({
    getAccessToken: () => readAccountAccessToken() ?? readAccessToken(),
    onUnauthorized: async () => {
      const result = await refreshAccountSession();
      return result.ok ? result.accessToken : null;
    },
  });
  const PAGE_SIZE = 50;

  type Tab = "all" | "unread" | "archive";

  let tab = $state<Tab>("all");
  let notifications = $state<PlatformNotification[]>([]);
  let loading = $state(true);
  let loadingMore = $state(false);
  let error = $state("");
  let offset = $state(0);
  let hasMore = $state(true);
  let undoStack = $state<{ id: string; item: PlatformNotification }[]>([]);
  let confirmHardDelete = $state<PlatformNotification | null>(null);
  let confirmEmptyTrash = $state(false);

  // Workspace scope — server-side filter (items carry no workspace id, so a
  // selection narrows the query; "all" is the cross-workspace inbox).
  // Deep-linkable: /notifications?workspace_id=<uuid>.
  interface WorkspaceOption {
    id: string;
    name: string;
  }
  let workspaces = $state<WorkspaceOption[]>([]);
  let selectedWorkspaceId = $state<string | null>(null);
  const selectedWorkspaceName = $derived(
    workspaces.find((w) => w.id === selectedWorkspaceId)?.name ?? null
  );

  type CategoryFilter =
    | "all"
    | "security"
    | "team"
    | "connection"
    | "migration"
    | "backup"
    | "billing"
    | "platform"
    | "admin";
  let categoryFilter = $state<CategoryFilter>("all");
  const categoryChips: { id: CategoryFilter; label: string }[] = [
    { id: "all", label: "All kinds" },
    { id: "security", label: "Security" },
    { id: "team", label: "Team" },
    { id: "connection", label: "Connections" },
    { id: "migration", label: "Migrations" },
    { id: "backup", label: "Backups" },
    { id: "billing", label: "Billing" },
    { id: "platform", label: "Platform" },
    { id: "admin", label: "Admin" },
  ];

  const visibleNotifications = $derived(
    categoryFilter === "all"
      ? notifications
      : notifications.filter((n) => categoryOf(n.kind) === categoryFilter)
  );
  const pinned = $derived(tab === "archive" ? [] : visibleNotifications.filter((n) => n.is_pinned));
  const unpinned = $derived(
    tab === "archive" ? visibleNotifications : visibleNotifications.filter((n) => !n.is_pinned)
  );

  async function load(reset = true) {
    if (reset) {
      loading = true;
      offset = 0;
      hasMore = true;
    } else {
      loadingMore = true;
    }
    error = "";
    try {
      const result = await api.platform.notifications.list({
        unread_only: tab === "unread",
        include_deleted: tab === "archive",
        ...(selectedWorkspaceId ? { workspace_id: selectedWorkspaceId } : {}),
        limit: PAGE_SIZE,
        offset: reset ? 0 : offset,
      });
      if (!result.ok) throw new Error("Failed to load");
      const page = (result.data ?? []).filter((n) =>
        tab === "archive" ? n.deleted_at !== null : n.deleted_at === null
      );
      notifications = reset ? page : [...notifications, ...page];
      offset = (reset ? 0 : offset) + page.length;
      hasMore = notificationHasMore(result.meta) ?? page.length === PAGE_SIZE;
    } catch {
      error = "Could not load notifications. Give it a retry.";
    } finally {
      loading = false;
      loadingMore = false;
    }
  }

  function switchTab(next: Tab) {
    if (tab === next) return;
    tab = next;
    load(true);
  }

  function selectWorkspace(id: string | null) {
    if (selectedWorkspaceId === id) return;
    selectedWorkspaceId = id;
    load(true);
  }

  async function loadWorkspaces() {
    try {
      const result = await api.iam.teams.listWorkspaces();
      if (result.ok) {
        workspaces = (result.data.workspaces ?? []).map((w) => ({ id: w.id, name: w.name }));
        // Drop a deep-linked id that isn't ours (logged-out churn, bad link).
        if (selectedWorkspaceId && !workspaces.some((w) => w.id === selectedWorkspaceId)) {
          selectedWorkspaceId = null;
        }
      }
    } catch {
      // Selector stays hidden; the inbox still works unscoped.
    }
  }

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    await load(false);
  }

  async function markRead(n: PlatformNotification) {
    if (!n.read) {
      const previous = notifications;
      notifications = notifications.map((x) => (x.id === n.id ? { ...x, read: true } : x));
      const result = await api.platform.notifications.markRead(n.id);
      if (!result.ok) {
        notifications = previous;
        toast.error("Couldn't mark as read", result.error.error ?? "Please try again.");
        return;
      }
      notificationsStore.refresh();
    }
    if (n.action_url) {
      goto(n.action_url);
    }
  }

  async function markUnread(id: string) {
    const n = notifications.find((x) => x.id === id);
    if (!n || !n.read) return;
    const previous = notifications;
    notifications = notifications.map((x) => (x.id === id ? { ...x, read: false } : x));
    const result = await api.platform.notifications.markUnread(id);
    if (!result.ok) {
      notifications = previous;
      toast.error("Couldn't mark as unread", result.error.error ?? "Please try again.");
      return;
    }
    notificationsStore.refresh();
  }

  async function togglePin(id: string) {
    const n = notifications.find((x) => x.id === id);
    if (!n) return;
    const newState = !n.is_pinned;
    const previous = notifications;
    notifications = notifications.map((x) => (x.id === id ? { ...x, is_pinned: newState } : x));
    const result = await api.platform.notifications.pin(id, newState);
    if (!result.ok) {
      notifications = previous;
      toast.error("Couldn't update pin", result.error.error ?? "Please try again.");
    }
  }

  async function archive(id: string) {
    const n = notifications.find((x) => x.id === id);
    if (!n) return;
    const previous = notifications;
    notifications = notifications.filter((x) => x.id !== id);
    undoStack = [{ id, item: n }, ...undoStack.slice(0, 4)];

    const result = await api.platform.notifications.archive(id);
    if (!result.ok) {
      notifications = previous;
      undoStack = undoStack.filter((u) => u.id !== id);
      toast.error("Couldn't archive notification", result.error.error ?? "Please try again.");
      return;
    }
    notificationsStore.refresh();

    setTimeout(() => {
      undoStack = undoStack.filter((u) => u.id !== id);
    }, 5000);
  }

  async function undoArchive(id: string) {
    const entry = undoStack.find((u) => u.id === id);
    if (!entry) return;
    undoStack = undoStack.filter((u) => u.id !== id);
    const result = await api.platform.notifications.restore(id);
    if (!result.ok) {
      toast.error("Couldn't restore notification", result.error.error ?? "Please try again.");
      return;
    }
    if (tab !== "archive") {
      notifications = [{ ...entry.item, deleted_at: null }, ...notifications];
    }
    notificationsStore.refresh();
    toast.success("Notification restored");
  }

  async function restoreFromArchive(id: string) {
    const previous = notifications;
    notifications = notifications.filter((x) => x.id !== id);
    const result = await api.platform.notifications.restore(id);
    if (!result.ok) {
      notifications = previous;
      toast.error("Couldn't restore notification", result.error.error ?? "Please try again.");
      return;
    }
    notificationsStore.refresh();
    toast.success("Notification restored");
  }

  function requestHardDelete(n: PlatformNotification) {
    confirmHardDelete = n;
  }

  async function confirmHardDeleteAction() {
    const n = confirmHardDelete;
    if (!n) return;
    confirmHardDelete = null;
    const previous = notifications;
    notifications = notifications.filter((x) => x.id !== n.id);
    const result = await api.platform.notifications.hardDelete(n.id);
    if (!result.ok) {
      notifications = previous;
      toast.error("Couldn't delete notification", result.error.error ?? "Please try again.");
      return;
    }
    toast.success("Notification permanently deleted");
  }

  async function markAllRead() {
    const unread = notifications.filter((n) => !n.read);
    if (!unread.length) return;
    const previous = notifications;
    notifications = notifications.map((n) => ({ ...n, read: true }));
    const result = await api.platform.notifications.markAllRead(
      selectedWorkspaceId ? { workspace_id: selectedWorkspaceId } : {}
    );
    if (!result.ok) {
      notifications = previous;
      toast.error("Couldn't mark all as read", result.error.error ?? "Please try again.");
      return;
    }
    notificationsStore.refresh();
  }

  function requestEmptyTrash() {
    confirmEmptyTrash = true;
  }

  async function confirmEmptyTrashAction() {
    confirmEmptyTrash = false;
    const previous = notifications;
    notifications = [];
    const result = await api.platform.notifications.emptyTrash();
    if (!result.ok) {
      notifications = previous;
      toast.error("Couldn't empty trash", result.error.error ?? "Please try again.");
      return;
    }
    toast.success(
      result.data.purged > 0
        ? `${result.data.purged} notification(s) permanently deleted`
        : "Trash was already empty"
    );
  }

  onMount(() => {
    const deepLinked = $page.url.searchParams.get("workspace_id");
    if (deepLinked) selectedWorkspaceId = deepLinked;
    loadWorkspaces().finally(() => load(true));
  });
</script>

<svelte:head>
  <title>Notifications — Calyphant</title>
</svelte:head>

<div class="page">
  <div class="page-header">
    <div class="page-header__left">
      <h1 class="page-title">Notifications</h1>
      {#if notificationsStore.unreadCount > 0}
        <span class="unread-badge">{notificationsStore.unreadCount} new</span>
      {/if}
    </div>
    <div class="page-header__actions">
      <div class="filter-tabs">
        <button
          type="button"
          class="filter-tab {tab === 'all' ? 'filter-tab--active' : ''}"
          onclick={() => switchTab("all")}
        >
          All
        </button>
        <button
          type="button"
          class="filter-tab {tab === 'unread' ? 'filter-tab--active' : ''}"
          onclick={() => switchTab("unread")}
        >
          Unread
        </button>
        <button
          type="button"
          class="filter-tab {tab === 'archive' ? 'filter-tab--active' : ''}"
          onclick={() => switchTab("archive")}
        >
          Archive
        </button>
      </div>
      {#if tab !== "archive" && notificationsStore.unreadCount > 0}
        <button type="button" class="btn-ghost-sm" onclick={markAllRead}> Mark all read </button>
      {/if}
      {#if tab === "archive" && notifications.length > 0}
        <button type="button" class="btn-ghost-sm" onclick={requestEmptyTrash}>
          Empty trash
        </button>
      {/if}
    </div>
  </div>

  <div class="scope-row">
    {#if workspaces.length > 0}
      <div class="chip-row" role="group" aria-label="Filter by workspace">
        <button
          type="button"
          class="chip {selectedWorkspaceId === null ? 'chip--active' : ''}"
          onclick={() => selectWorkspace(null)}
        >
          All workspaces
        </button>
        {#each workspaces as ws (ws.id)}
          <button
            type="button"
            class="chip {selectedWorkspaceId === ws.id ? 'chip--active' : ''}"
            onclick={() => selectWorkspace(ws.id)}
          >
            {ws.name}
          </button>
        {/each}
      </div>
    {/if}
    <div class="chip-row" role="group" aria-label="Filter by kind">
      {#each categoryChips as chip (chip.id)}
        <button
          type="button"
          class="chip chip--ghost {categoryFilter === chip.id ? 'chip--active' : ''}"
          onclick={() => (categoryFilter = chip.id)}
        >
          {chip.label}
        </button>
      {/each}
    </div>
  </div>

  {#if loading}
    <div class="skeleton-list">
      {#each { length: 5 } as _, i (i)}
        <div class="skeleton-item">
          <div class="skeleton-dot"></div>
          <div class="skeleton-body">
            <div
              class="skeleton"
              style="width: {60 + ((i * 7) % 25)}%; height: 12px; border-radius: 4px;"
            ></div>
            <div
              class="skeleton"
              style="width: {40 +
                ((i * 11) % 20)}%; height: 10px; border-radius: 4px; margin-top: 6px;"
            ></div>
          </div>
        </div>
      {/each}
    </div>
  {:else if error}
    <div class="empty-state">
      <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
        <circle cx="20" cy="20" r="18" stroke="var(--border-strong)" stroke-width="1.5" />
        <path
          d="M13 13l14 14M27 13L13 27"
          stroke="var(--text-muted)"
          stroke-width="1.5"
          stroke-linecap="round"
        />
      </svg>
      <p class="empty-state__text">{error}</p>
      <button type="button" class="btn-outline-sm" onclick={() => load(true)}>Try again</button>
    </div>
  {:else if notifications.length === 0}
    <div class="empty-state">
      <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
        <path
          d="M20 5a11 11 0 0 0-11 11v7l-2.5 3.5v1.5h27V26.5L31 23V16A11 11 0 0 0 20 5z"
          stroke="var(--border-strong)"
          stroke-width="1.5"
          stroke-linejoin="round"
        />
        <path d="M15.5 32.5a4.5 4.5 0 0 0 9 0" stroke="var(--border-strong)" stroke-width="1.5" />
      </svg>
      <p class="empty-state__title">{tab === "archive" ? "Archive is empty" : "All caught up"}</p>
      <p class="empty-state__text">
        {tab === "unread"
          ? "No unread notifications right now."
          : tab === "archive"
            ? "Archived notifications will show up here."
            : "Nothing here yet."}
      </p>
    </div>
  {:else}
    <div class="notif-list">
      {#if pinned.length > 0}
        <div class="notif-group">
          <p class="group-label">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
              ><path
                d="M6 1v7M3 4l3-3 3 3M2 11h8"
                stroke="currentColor"
                stroke-width="1.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              /></svg
            >
            Pinned
          </p>
          {#each pinned as n (n.id)}
            <NotificationCard
              {n}
              mode="inbox"
              onOpen={markRead}
              onMarkUnread={markUnread}
              onTogglePin={togglePin}
              onArchive={archive}
              onRestore={restoreFromArchive}
              onDelete={requestHardDelete}
            />
          {/each}
        </div>
      {/if}

      {#if unpinned.length > 0}
        <div class="notif-group">
          {#if pinned.length > 0}
            <p class="group-label">Recent</p>
          {/if}
          {#each unpinned as n (n.id)}
            <NotificationCard
              {n}
              mode={tab === "archive" ? "archive" : "inbox"}
              onOpen={markRead}
              onMarkUnread={markUnread}
              onTogglePin={togglePin}
              onArchive={archive}
              onRestore={restoreFromArchive}
              onDelete={requestHardDelete}
            />
          {/each}
        </div>
      {/if}

      {#if hasMore}
        <div class="load-more">
          <button type="button" class="btn-outline-sm" disabled={loadingMore} onclick={loadMore}>
            {loadingMore ? "Loading…" : "Load more"}
          </button>
        </div>
      {/if}
    </div>
  {/if}

  <!-- Undo toasts -->
  {#if undoStack.length > 0}
    <div class="undo-stack" aria-live="polite">
      {#each undoStack as entry (entry.id)}
        <div class="undo-toast">
          <span>Archived: <strong>{entry.item.title}</strong></span>
          <button type="button" onclick={() => undoArchive(entry.id)}>Undo</button>
        </div>
      {/each}
    </div>
  {/if}

  <!-- Hard delete confirmation -->
  {#if confirmHardDelete}
    <button
      type="button"
      class="modal-overlay"
      aria-label="Close dialog"
      onclick={() => (confirmHardDelete = null)}
    ></button>
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-delete-title">
      <p id="confirm-delete-title" class="modal__title">Delete permanently?</p>
      <p class="modal__text">
        "{confirmHardDelete.title}" will be permanently deleted. This cannot be undone.
      </p>
      <div class="modal__actions">
        <button type="button" class="btn-outline-sm" onclick={() => (confirmHardDelete = null)}>
          Cancel
        </button>
        <button type="button" class="btn-danger-sm" onclick={confirmHardDeleteAction}>
          Delete permanently
        </button>
      </div>
    </div>
  {/if}

  <!-- Empty trash confirmation -->
  {#if confirmEmptyTrash}
    <button
      type="button"
      class="modal-overlay"
      aria-label="Close dialog"
      onclick={() => (confirmEmptyTrash = false)}
    ></button>
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-trash-title">
      <p id="confirm-trash-title" class="modal__title">Empty trash?</p>
      <p class="modal__text">
        Every archived notification will be permanently deleted. This cannot be undone.
      </p>
      <div class="modal__actions">
        <button type="button" class="btn-outline-sm" onclick={() => (confirmEmptyTrash = false)}>
          Cancel
        </button>
        <button type="button" class="btn-danger-sm" onclick={confirmEmptyTrashAction}>
          Empty trash
        </button>
      </div>
    </div>
  {/if}
</div>

<style>
  .page {
    max-width: 680px;
    margin: 0 auto;
    padding: 2rem 1.5rem;
  }

  .page-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1.5rem;
    flex-wrap: wrap;
  }

  .page-header__left {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .page-title {
    font-family: var(--font-sans);
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    margin: 0;
  }

  .unread-badge {
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--brand-subtle);
    color: var(--brand);
    border: 1px solid var(--brand-border);
  }

  .page-header__actions {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .filter-tabs {
    display: flex;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 2px;
    gap: 2px;
  }

  .filter-tab {
    padding: 4px 10px;
    font-size: 0.8125rem;
    font-weight: 500;
    border-radius: 6px;
    border: none;
    cursor: pointer;
    background: transparent;
    color: var(--text-muted);
    transition:
      background 0.15s,
      color 0.15s;
    font-family: var(--font-sans);
  }

  .filter-tab--active {
    background: var(--surface);
    color: var(--text-primary);
    box-shadow: var(--shadow-xs);
  }

  .scope-row {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-bottom: 1rem;
  }

  .chip-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }

  .chip {
    padding: 0.3125rem 0.75rem;
    font-size: 0.75rem;
    font-weight: 500;
    font-family: var(--font-sans);
    color: var(--text-secondary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    cursor: pointer;
    transition:
      color 0.15s,
      border-color 0.15s,
      background 0.15s;
  }

  .chip:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .chip--active {
    color: var(--brand);
    border-color: color-mix(in srgb, var(--brand) 40%, transparent);
    background: var(--brand-subtle);
  }

  .btn-ghost-sm {
    background: none;
    border: none;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--brand);
    cursor: pointer;
    padding: 4px 8px;
    border-radius: 6px;
    font-family: var(--font-sans);
    transition: background 0.15s;
  }

  .btn-ghost-sm:hover {
    background: var(--brand-subtle);
  }

  /* Skeleton */
  .skeleton-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .skeleton-item {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
  }

  .skeleton-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--border);
    flex-shrink: 0;
    margin-top: 4px;
  }

  .skeleton-body {
    flex: 1;
  }

  .skeleton {
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 25%,
      var(--border) 50%,
      var(--surface-subtle) 75%
    );
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }

  @keyframes shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  /* Empty state */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 4rem 2rem;
    text-align: center;
  }

  .empty-state__title {
    font-size: 1rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .empty-state__text {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
    max-width: 28ch;
    line-height: 1.5;
  }

  .btn-outline-sm {
    padding: 5px 14px;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: 6px;
    background: transparent;
    cursor: pointer;
    font-family: var(--font-sans);
    transition:
      border-color 0.15s,
      color 0.15s;
  }

  .btn-outline-sm:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .btn-outline-sm:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .btn-danger-sm {
    padding: 5px 14px;
    font-size: 0.8125rem;
    font-weight: 600;
    color: #fff;
    border: 1px solid var(--error);
    border-radius: 6px;
    background: var(--error);
    cursor: pointer;
    font-family: var(--font-sans);
    transition: opacity 0.15s;
  }

  .btn-danger-sm:hover {
    opacity: 0.9;
  }

  /* Notification list */
  .notif-list {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .notif-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .group-label {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin: 0 0 0.375rem 0.25rem;
  }

  .load-more {
    display: flex;
    justify-content: center;
    padding-top: 0.5rem;
  }

  /* Undo stack */
  .undo-stack {
    position: fixed;
    bottom: 1.5rem;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    z-index: var(--z-toast);
    pointer-events: none;
  }

  .undo-toast {
    pointer-events: all;
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 0.625rem 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    box-shadow: var(--shadow-lg);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    white-space: nowrap;
    animation: slide-up 0.2s var(--ease-out) both;
  }

  @keyframes slide-up {
    from {
      transform: translateY(8px);
      opacity: 0;
    }
    to {
      transform: translateY(0);
      opacity: 1;
    }
  }

  .undo-toast strong {
    color: var(--text-primary);
    font-weight: 600;
  }

  .undo-toast button {
    background: none;
    border: none;
    cursor: pointer;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--brand);
    font-family: var(--font-sans);
    padding: 0;
    transition: color 0.15s;
  }

  .undo-toast button:hover {
    color: var(--brand-hover);
  }

  /* Confirmation modal */
  .modal-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    border: none;
    z-index: var(--z-modal, 1000);
    cursor: default;
  }

  .modal {
    position: fixed;
    inset: 0;
    margin: auto;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 1.5rem;
    max-width: 360px;
    width: calc(100% - 2rem);
    height: fit-content;
    box-shadow: var(--shadow-xl);
    z-index: calc(var(--z-modal, 1000) + 1);
  }

  .modal__title {
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 0.5rem;
  }

  .modal__text {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
    margin: 0 0 1.25rem;
  }

  .modal__actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
