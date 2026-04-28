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

  .notif-item {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 0.875rem 0.875rem 0.875rem 1rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    transition:
      border-color 0.15s,
      background 0.15s;
    overflow: hidden;
  }

  .notif-item:hover {
    border-color: var(--border-strong);
    background: var(--surface-subtle);
  }

  .notif-item--unread {
    background: color-mix(in oklab, var(--brand) 3%, var(--surface));
    border-color: color-mix(in oklab, var(--brand) 20%, var(--border));
  }

  .notif-item__indicator {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 3px;
    background: var(--kind-color);
    border-radius: 0 2px 2px 0;
    opacity: 0;
    transition: opacity 0.15s;
  }

  .notif-item--unread .notif-item__indicator {
    opacity: 1;
  }

  .notif-item__icon {
    width: 28px;
    height: 28px;
    border-radius: 7px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin-top: 1px;
  }

  .notif-item__body {
    flex: 1;
    min-width: 0;
    cursor: pointer;
  }

  .notif-item__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 3px;
    line-height: 1.3;
  }

  .notif-item--unread .notif-item__title {
    color: var(--text-primary);
  }

  .notif-item__body-text {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0 0 5px;
    line-height: 1.45;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .notif-item__time {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }

  .notif-item__actions {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex-shrink: 0;
    opacity: 0;
    transition: opacity 0.15s;
  }

  .notif-item:hover .notif-item__actions {
    opacity: 1;
  }

  .notif-action-btn {
    background: none;
    border: none;
    cursor: pointer;
    width: 24px;
    height: 24px;
    border-radius: 5px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
    transition:
      background 0.12s,
      color 0.12s;
  }

  .notif-action-btn:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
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
</style>

<!-- src/routes/(app)/notifications/+page.svelte -->
<script lang="ts">
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  interface Notification {
    id: string;
    kind: string;
    title: string;
    body: string;
    action_url: string | null;
    read: boolean;
    is_pinned: boolean;
    created_at: string;
    deleted_at: string | null;
  }

  let notifications = $state<Notification[]>([]);
  let loading = $state(true);
  let error = $state("");
  let filter = $state<"all" | "unread">("all");
  let undoStack = $state<{ id: string; item: Notification }[]>([]);

  const filtered = $derived(
    filter === "unread"
      ? notifications.filter((n) => !n.read && !n.deleted_at)
      : notifications.filter((n) => !n.deleted_at)
  );

  const pinned = $derived(filtered.filter((n) => n.is_pinned));
  const unpinned = $derived(filtered.filter((n) => !n.is_pinned));
  const unreadCount = $derived(notifications.filter((n) => !n.read && !n.deleted_at).length);

  async function load() {
    loading = true;
    error = "";
    try {
      const result = await api.platform.notifications.list({ include_deleted: false });
      if (!result.ok) throw new Error("Failed to load");
      notifications = result.data ?? [];
    } catch {
      error = "Could not load notifications. Give it a retry.";
    } finally {
      loading = false;
    }
  }

  async function markRead(id: string) {
    const n = notifications.find((x) => x.id === id);
    if (!n || n.read) return;
    const previous = notifications;
    notifications = notifications.map((x) => (x.id === id ? { ...x, read: true } : x));
    const result = await api.platform.notifications.markRead(id);
    if (!result.ok) {
      notifications = previous;
      toast.error("Couldn't mark as read", result.error.error ?? "Please try again.");
    }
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
    // Optimistic remove
    notifications = notifications.map((x) =>
      x.id === id ? { ...x, deleted_at: new Date().toISOString() } : x
    );
    // Push to undo stack
    undoStack = [{ id, item: n }, ...undoStack.slice(0, 4)];

    const result = await api.platform.notifications.archive(id);
    if (!result.ok) {
      notifications = previous;
      undoStack = undoStack.filter((u) => u.id !== id);
      toast.error("Couldn't archive notification", result.error.error ?? "Please try again.");
      return;
    }

    // Show undo toast
    const tid = toast.info("Notification archived", "Undo?");
    setTimeout(() => {
      undoStack = undoStack.filter((u) => u.id !== id);
    }, 5000);
    void tid;
  }

  async function undoArchive(id: string) {
    const entry = undoStack.find((u) => u.id === id);
    if (!entry) return;
    const previous = notifications;
    notifications = notifications.map((x) => (x.id === id ? { ...x, deleted_at: null } : x));
    undoStack = undoStack.filter((u) => u.id !== id);
    const result = await api.platform.notifications.restore(id);
    if (!result.ok) {
      notifications = previous;
      undoStack = [entry, ...undoStack].slice(0, 5);
      toast.error("Couldn't restore notification", result.error.error ?? "Please try again.");
      return;
    }
    toast.success("Notification restored");
  }

  async function markAllRead() {
    const unread = notifications.filter((n) => !n.read && !n.deleted_at);
    if (!unread.length) return;
    const previous = notifications;
    notifications = notifications.map((n) => ({ ...n, read: true }));
    const results = await Promise.all(unread.map((n) => api.platform.notifications.markRead(n.id)));
    const failed = results.find((r) => !r.ok);
    if (failed && !failed.ok) {
      notifications = previous;
      toast.error("Couldn't mark all as read", failed.error.error ?? "Please try again.");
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

  const kindIcon: Record<string, string> = {
    schema_changed: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1" y="1" width="5" height="5" rx="1" stroke="var(--dv-table)" stroke-width="1.2"/><rect x="8" y="1" width="5" height="5" rx="1" stroke="var(--dv-column)" stroke-width="1.2"/><rect x="1" y="8" width="5" height="5" rx="1" stroke="var(--dv-index)" stroke-width="1.2"/><rect x="8" y="8" width="5" height="5" rx="1" stroke="var(--dv-relation)" stroke-width="1.2"/></svg>`,
    migration_applied: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 7l3.5 3.5L12 3" stroke="var(--success)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    migration_failed: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M3 3l8 8M11 3L3 11" stroke="var(--error)" stroke-width="1.4" stroke-linecap="round"/></svg>`,
    backup_completed: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1.5v7M4 5.5l3 3 3-3M2 11.5h10" stroke="var(--brand)" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    member_joined: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="6" cy="4" r="2.5" stroke="var(--pulse)" stroke-width="1.2"/><path d="M1 12.5a5 5 0 0 1 10 0" stroke="var(--pulse)" stroke-width="1.2" stroke-linecap="round"/><path d="M10 7l1.5 1.5L13 6" stroke="var(--success)" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  };

  const kindColor: Record<string, string> = {
    schema_changed: "var(--dv-table)",
    migration_applied: "var(--success)",
    migration_failed: "var(--error)",
    backup_completed: "var(--brand)",
    member_joined: "var(--pulse)",
  };

  onMount(load);
</script>

<svelte:head>
  <title>Notifications — Calyphant</title>
</svelte:head>

<div class="page">
  <div class="page-header">
    <div class="page-header__left">
      <h1 class="page-title">Notifications</h1>
      {#if unreadCount > 0}
        <span class="unread-badge">{unreadCount} new</span>
      {/if}
    </div>
    <div class="page-header__actions">
      <div class="filter-tabs">
        <button
          type="button"
          class="filter-tab {filter === 'all' ? 'filter-tab--active' : ''}"
          onclick={() => (filter = "all")}>All</button
        >
        <button
          type="button"
          class="filter-tab {filter === 'unread' ? 'filter-tab--active' : ''}"
          onclick={() => (filter = "unread")}>Unread</button
        >
      </div>
      {#if unreadCount > 0}
        <button type="button" class="btn-ghost-sm" onclick={markAllRead}> Mark all read </button>
      {/if}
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
      <button type="button" class="btn-outline-sm" onclick={load}>Try again</button>
    </div>
  {:else if filtered.length === 0}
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
      <p class="empty-state__title">All caught up</p>
      <p class="empty-state__text">
        {filter === "unread" ? "No unread notifications right now." : "Nothing here yet."}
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
            <div
              class="notif-item {!n.read ? 'notif-item--unread' : ''}"
              style="--kind-color: {kindColor[n.kind] ?? 'var(--brand)'}"
            >
              <div class="notif-item__indicator" aria-hidden="true"></div>
              <div class="notif-item__icon">
                <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                {@html kindIcon[n.kind] ??
                  `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5" stroke="var(--brand)" stroke-width="1.2"/></svg>`}
              </div>
              <div
                class="notif-item__body"
                role="button"
                tabindex="0"
                onclick={() => markRead(n.id)}
                onkeydown={(e) => e.key === "Enter" && markRead(n.id)}
              >
                <p class="notif-item__title">{n.title}</p>
                <p class="notif-item__body-text">{n.body}</p>
                <span class="notif-item__time">{relativeTime(n.created_at)}</span>
              </div>
              <div class="notif-item__actions">
                <button
                  type="button"
                  class="notif-action-btn"
                  onclick={() => togglePin(n.id)}
                  title="Unpin"
                  aria-label="Unpin notification"
                >
                  <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                    ><path
                      d="M6.5 1v8M3.5 3.5l3-2.5 3 2.5M2 12h9"
                      stroke="var(--brand)"
                      stroke-width="1.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    /></svg
                  >
                </button>
                <button
                  type="button"
                  class="notif-action-btn"
                  onclick={() => archive(n.id)}
                  title="Archive"
                  aria-label="Archive notification"
                >
                  <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                    ><path
                      d="M2 2l9 9M11 2L2 11"
                      stroke="currentColor"
                      stroke-width="1.2"
                      stroke-linecap="round"
                    /></svg
                  >
                </button>
              </div>
            </div>
          {/each}
        </div>
      {/if}

      {#if unpinned.length > 0}
        <div class="notif-group">
          {#if pinned.length > 0}
            <p class="group-label">Recent</p>
          {/if}
          {#each unpinned as n (n.id)}
            <div
              class="notif-item {!n.read ? 'notif-item--unread' : ''}"
              style="--kind-color: {kindColor[n.kind] ?? 'var(--brand)'}"
            >
              <div class="notif-item__indicator" aria-hidden="true"></div>
              <div class="notif-item__icon">
                <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                {@html kindIcon[n.kind] ??
                  `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5" stroke="var(--brand)" stroke-width="1.2"/></svg>`}
              </div>
              <div
                class="notif-item__body"
                role="button"
                tabindex="0"
                onclick={() => markRead(n.id)}
                onkeydown={(e) => e.key === "Enter" && markRead(n.id)}
              >
                <p class="notif-item__title">{n.title}</p>
                <p class="notif-item__body-text">{n.body}</p>
                <span class="notif-item__time">{relativeTime(n.created_at)}</span>
              </div>
              <div class="notif-item__actions">
                <button
                  type="button"
                  class="notif-action-btn"
                  onclick={() => togglePin(n.id)}
                  title="Pin"
                  aria-label="Pin notification"
                >
                  <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                    ><path
                      d="M6.5 1v8M3.5 3.5l3-2.5 3 2.5M2 12h9"
                      stroke="currentColor"
                      stroke-width="1.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    /></svg
                  >
                </button>
                <button
                  type="button"
                  class="notif-action-btn"
                  onclick={() => archive(n.id)}
                  title="Archive"
                  aria-label="Archive notification"
                >
                  <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                    ><path
                      d="M2 2l9 9M11 2L2 11"
                      stroke="currentColor"
                      stroke-width="1.2"
                      stroke-linecap="round"
                    /></svg
                  >
                </button>
              </div>
            </div>
          {/each}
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
</div>
