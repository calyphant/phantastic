<!-- src/routes/(app)/w/[workspaceSlug]/notifications/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { createCalyphantApi, type PlatformNotification } from "$lib/api";
  import { readAccessToken, readAccountAccessToken } from "$lib/utils/auth-cookies";
  import { refreshAccountSession } from "$lib/utils/auth-session";
  import { notificationsStore } from "$lib/stores/notifications.svelte";
  import { toast } from "$lib/stores/toast.svelte";
  import NotificationCard from "$lib/components/notifications/NotificationCard.svelte";
  import { categoryOf } from "$lib/utils/notification-display";

  const api = createCalyphantApi({
    getAccessToken: () => readAccountAccessToken() ?? readAccessToken(),
    onUnauthorized: async () => {
      const result = await refreshAccountSession();
      return result.ok ? result.accessToken : null;
    },
  });
  const PAGE_SIZE = 50;

  const workspace = $derived($page.data?.workspace);
  const workspaceId = $derived(workspace?.id as string | undefined);

  type Tab = "all" | "unread" | "archive";
  let tab = $state<Tab>("all");
  let items = $state<PlatformNotification[]>([]);
  let loading = $state(true);
  let loadingMore = $state(false);
  let loadError = $state("");
  let offset = $state(0);
  let hasMore = $state(true);
  let markingAll = $state(false);
  let confirmHardDelete = $state<PlatformNotification | null>(null);
  let undoStack = $state<{ id: string; item: PlatformNotification }[]>([]);

  type KindFilter = "all" | "security" | "team" | "migration" | "backup" | "billing";
  let kindFilter = $state<KindFilter>("all");
  const kindChips: { id: KindFilter; label: string }[] = [
    { id: "all", label: "All kinds" },
    { id: "security", label: "Security" },
    { id: "team", label: "Team" },
    { id: "migration", label: "Migrations" },
    { id: "backup", label: "Backups" },
    { id: "billing", label: "Billing" },
  ];

  const visible = $derived(
    kindFilter === "all" ? items : items.filter((n) => categoryOf(n.kind) === kindFilter)
  );
  const pinned = $derived(tab === "archive" ? [] : visible.filter((n) => n.is_pinned));
  const unpinned = $derived(tab === "archive" ? visible : visible.filter((n) => !n.is_pinned));
  const unreadCount = $derived(items.filter((n) => !n.read).length);

  async function load(reset = true) {
    if (!workspaceId) return;
    if (reset) {
      loading = true;
      offset = 0;
      hasMore = true;
    } else {
      loadingMore = true;
    }
    loadError = "";
    try {
      const result = await api.platform.notifications.list({
        workspace_id: workspaceId,
        unread_only: tab === "unread",
        include_deleted: tab === "archive",
        limit: PAGE_SIZE,
        offset: reset ? 0 : offset,
      });
      if (!result.ok) {
        loadError = result.error.error ?? "Couldn't load notifications.";
        return;
      }
      const fetched = result.data ?? [];
      const filtered =
        tab === "archive"
          ? fetched.filter((n) => n.deleted_at !== null)
          : fetched.filter((n) => n.deleted_at === null);
      items = reset ? filtered : [...items, ...filtered];
      offset = (reset ? 0 : offset) + filtered.length;
      hasMore = filtered.length === PAGE_SIZE;
    } catch {
      loadError = "Couldn't load notifications. Check your connection.";
    } finally {
      loading = false;
      loadingMore = false;
    }
  }

  onMount(() => load(true));

  function switchTab(next: Tab) {
    if (tab === next) return;
    tab = next;
    load(true);
  }

  async function openNotification(n: PlatformNotification) {
    if (!n.read && tab !== "archive") {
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

  async function markUnread(id: string) {
    const previous = items;
    items = items.map((x) => (x.id === id ? { ...x, read: false } : x));
    const result = await api.platform.notifications.markUnread(id);
    if (!result.ok) {
      items = previous;
      toast.error("Couldn't mark as unread", result.error.error ?? "Please try again.");
      return;
    }
    notificationsStore.refresh();
  }

  async function togglePin(id: string) {
    const target = items.find((x) => x.id === id);
    if (!target) return;
    const previous = items;
    items = items.map((x) => (x.id === id ? { ...x, is_pinned: !x.is_pinned } : x));
    const result = await api.platform.notifications.pin(id, !target.is_pinned);
    if (!result.ok) {
      items = previous;
      toast.error("Couldn't update pin", result.error.error ?? "Please try again.");
    }
  }

  async function archive(id: string) {
    const target = items.find((x) => x.id === id);
    if (!target) return;
    const previous = items;
    items = items.filter((x) => x.id !== id);
    undoStack = [{ id, item: target }, ...undoStack.slice(0, 4)];
    const result = await api.platform.notifications.archive(id);
    if (!result.ok) {
      items = previous;
      undoStack = undoStack.filter((u) => u.id !== id);
      toast.error("Couldn't archive", result.error.error ?? "Please try again.");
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
      toast.error("Couldn't restore", result.error.error ?? "Please try again.");
      return;
    }
    if (tab !== "archive") {
      items = [{ ...entry.item, deleted_at: null }, ...items];
    }
    notificationsStore.refresh();
    toast.success("Restored to inbox");
  }

  async function restore(id: string) {
    const result = await api.platform.notifications.restore(id);
    if (!result.ok) {
      toast.error("Couldn't restore", result.error.error ?? "Please try again.");
      return;
    }
    items = items.filter((x) => x.id !== id);
    notificationsStore.refresh();
    toast.success("Restored to inbox");
  }

  async function confirmDelete() {
    const n = confirmHardDelete;
    confirmHardDelete = null;
    if (!n) return;
    const previous = items;
    items = items.filter((x) => x.id !== n.id);
    const result = await api.platform.notifications.hardDelete(n.id);
    if (!result.ok) {
      items = previous;
      toast.error("Couldn't delete", result.error.error ?? "Please try again.");
      return;
    }
    toast.success("Permanently deleted");
  }

  async function markAllRead() {
    if (unreadCount === 0 || !workspaceId) return;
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
</script>

<svelte:head>
  <title>Notifications — {workspace?.name ?? "Workspace"}</title>
</svelte:head>

<div class="ws-notif">
  <div class="ws-notif__head">
    <div>
      <h1 class="ws-notif__title">Notifications</h1>
      <p class="ws-notif__sub">
        Everything in {workspace?.name ?? "this workspace"}.
        {#if unreadCount > 0}<span class="unread-badge">{unreadCount} unread</span>{/if}
      </p>
    </div>
    {#if tab !== "archive" && unreadCount > 0}
      <button type="button" class="btn-outline-sm" onclick={markAllRead} disabled={markingAll}>
        {#if markingAll}<span class="spinner"></span>{/if}
        {markingAll ? "Marking…" : "Mark all read"}
      </button>
    {/if}
  </div>

  <div class="filter-tabs" role="group" aria-label="Inbox tabs">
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

  <div class="chip-row" role="group" aria-label="Filter by kind">
    {#each kindChips as chip (chip.id)}
      <button
        type="button"
        class="chip {kindFilter === chip.id ? 'chip--active' : ''}"
        onclick={() => (kindFilter = chip.id)}
      >
        {chip.label}
      </button>
    {/each}
  </div>

  {#if loading}
    <div class="skeleton-list">
      {#each { length: 4 } as _, i (i)}
        <div class="skeleton" style="height: 76px; border-radius: var(--radius-lg);"></div>
      {/each}
    </div>
  {:else if loadError}
    <div class="empty-state">
      <p class="empty-state__title">Couldn't load notifications</p>
      <p class="empty-state__text">{loadError}</p>
      <button type="button" class="btn-outline-sm" onclick={() => load(true)}>Try again</button>
    </div>
  {:else if visible.length === 0}
    <div class="empty-state">
      <p class="empty-state__title">
        {tab === "archive" ? "Archive is empty" : tab === "unread" ? "No unread" : "All caught up"}
      </p>
      <p class="empty-state__text">
        {tab === "archive"
          ? "Archived workspace notifications will show up here."
          : "Workspace activity — migrations, backups, team changes — lands here."}
      </p>
    </div>
  {:else}
    <div class="notif-list">
      {#if pinned.length > 0}
        <p class="group-label">Pinned</p>
        {#each pinned as n (n.id)}
          <NotificationCard
            {n}
            mode="inbox"
            onOpen={openNotification}
            onMarkUnread={markUnread}
            onTogglePin={togglePin}
            onArchive={archive}
            onRestore={restore}
            onDelete={(item) => (confirmHardDelete = item)}
          />
        {/each}
      {/if}
      {#if unpinned.length > 0}
        {#if pinned.length > 0}<p class="group-label">Recent</p>{/if}
        {#each unpinned as n (n.id)}
          <NotificationCard
            {n}
            mode={tab === "archive" ? "archive" : "inbox"}
            onOpen={openNotification}
            onMarkUnread={markUnread}
            onTogglePin={togglePin}
            onArchive={archive}
            onRestore={restore}
            onDelete={(item) => (confirmHardDelete = item)}
          />
        {/each}
      {/if}
    </div>
    {#if hasMore}
      <div class="load-more">
        <button
          type="button"
          class="btn-outline-sm"
          onclick={() => load(false)}
          disabled={loadingMore}
        >
          {loadingMore ? "Loading…" : "Load more"}
        </button>
      </div>
    {/if}
  {/if}
</div>

{#if confirmHardDelete}
  <div class="modal-backdrop" role="presentation" onclick={() => (confirmHardDelete = null)}>
    <div
      class="modal-card"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ws-notif-delete-title"
      tabindex={-1}
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
    >
      <h2 id="ws-notif-delete-title" class="modal-card__title">Delete permanently?</h2>
      <p class="modal-card__body">
        “{confirmHardDelete.title}” will be gone for good. This can't be undone.
      </p>
      <div class="modal-card__actions">
        <button type="button" class="btn-ghost-sm" onclick={() => (confirmHardDelete = null)}>
          Cancel
        </button>
        <button type="button" class="btn-danger-sm" onclick={confirmDelete}>Delete</button>
      </div>
    </div>
  </div>
{/if}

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

<style>
  .ws-notif {
    max-width: 760px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .ws-notif__head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
  }
  .ws-notif__title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    margin: 0 0 0.25rem;
  }
  .ws-notif__sub {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .unread-badge {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--brand);
    background: var(--brand-subtle);
    border-radius: 999px;
    padding: 1px 10px;
  }
  .filter-tabs {
    display: flex;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 2px;
    gap: 2px;
    width: fit-content;
  }
  .filter-tab {
    padding: 4px 12px;
    font-size: 0.8125rem;
    font-weight: 500;
    border-radius: 6px;
    border: none;
    cursor: pointer;
    background: transparent;
    color: var(--text-muted);
    font-family: var(--font-sans);
  }
  .filter-tab--active {
    background: var(--surface);
    color: var(--text-primary);
    box-shadow: var(--shadow-xs);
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
    gap: 0.625rem;
  }
  .group-label {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
    margin: 0.5rem 0 0 0.25rem;
  }
  .load-more {
    display: flex;
    justify-content: center;
    padding-top: 0.5rem;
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
  .undo-stack {
    position: fixed;
    bottom: 1.5rem;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    z-index: 90;
  }
  .undo-toast {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 0.625rem 1rem;
    background: var(--text-primary);
    color: var(--surface);
    font-size: 0.8125rem;
    border-radius: var(--radius-md);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
  }
  .undo-toast button {
    background: none;
    border: none;
    color: inherit;
    font-weight: 700;
    cursor: pointer;
    text-decoration: underline;
  }
</style>
