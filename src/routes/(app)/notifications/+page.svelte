<!-- src/routes/(app)/notifications/+page.svelte -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { page } from "$app/stores";
  import { createCalyphantApi, type NotificationKind, type PlatformNotification } from "$lib/api";
  import { notificationHasMore } from "$lib/api/platform/notifications";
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

  type Category =
    | "security"
    | "team"
    | "connection"
    | "migration"
    | "backup"
    | "billing"
    | "platform"
    | "admin"
    | "default";

  function categoryOf(kind: NotificationKind): Category {
    const k = String(kind);
    if (k.startsWith("security_") || k.startsWith("password_") || k === "email_change")
      return "security";
    if (k.startsWith("team_")) return "team";
    if (k.startsWith("connection_baseline_") || k.startsWith("db_connection_")) return "connection";
    if (k.startsWith("schema_migration_")) return "migration";
    if (k.startsWith("backup_")) return "backup";
    if (k.startsWith("billing_")) return "billing";
    if (k.startsWith("admin_")) return "admin";
    if (k === "platform_update") return "platform";
    return "default";
  }

  const categoryColor: Record<Category, string> = {
    security: "var(--error)",
    team: "var(--pulse)",
    connection: "var(--dv-relation)",
    migration: "var(--dv-table)",
    backup: "var(--brand)",
    billing: "var(--success)",
    platform: "var(--warning)",
    admin: "var(--text-muted)",
    default: "var(--brand)",
  };

  // Failure-toned overrides for specific kinds within the "connection" category —
  // baseline failures should read as warnings, not the neutral connection blue.
  const kindColorOverride: Partial<Record<string, string>> = {
    connection_baseline_automatic_failed: "var(--error)",
    connection_baseline_retry_failed: "var(--error)",
    connection_baseline_reonboard_failed: "var(--error)",
    connection_baseline_anchor_required: "var(--warning)",
  };

  const kindIconOverride: Partial<Record<string, string>> = {
    connection_baseline_automatic_failed: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5.5" stroke="var(--error)" stroke-width="1.2"/><path d="M4.8 4.8l4.4 4.4M9.2 4.8l-4.4 4.4" stroke="var(--error)" stroke-width="1.2" stroke-linecap="round"/></svg>`,
    connection_baseline_retry_failed: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5.5" stroke="var(--error)" stroke-width="1.2"/><path d="M4.8 4.8l4.4 4.4M9.2 4.8l-4.4 4.4" stroke="var(--error)" stroke-width="1.2" stroke-linecap="round"/></svg>`,
    connection_baseline_reonboard_failed: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5.5" stroke="var(--error)" stroke-width="1.2"/><path d="M4.8 4.8l4.4 4.4M9.2 4.8l-4.4 4.4" stroke="var(--error)" stroke-width="1.2" stroke-linecap="round"/></svg>`,
    connection_baseline_anchor_required: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1.5L12.5 3.7v3.1c0 3.3-2.3 5.9-5.5 6.7-3.2-.8-5.5-3.4-5.5-6.7V3.7L7 1.5z" stroke="var(--warning)" stroke-width="1.1" stroke-linejoin="round"/><path d="M7 6v2.5M7 10.5v.5" stroke="var(--warning)" stroke-width="1.2" stroke-linecap="round"/></svg>`,
  };

  function kindColor(kind: NotificationKind, cat: Category): string {
    return kindColorOverride[String(kind)] ?? categoryColor[cat];
  }

  function kindIcon(kind: NotificationKind, cat: Category): string {
    return kindIconOverride[String(kind)] ?? categoryIcon[cat];
  }

  const categoryIcon: Record<Category, string> = {
    security: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1.5l4.5 1.8v3.2c0 3-1.9 4.9-4.5 5.8-2.6-.9-4.5-2.8-4.5-5.8V3.3L7 1.5z" stroke="var(--error)" stroke-width="1.2" stroke-linejoin="round"/></svg>`,
    team: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="6" cy="4" r="2.5" stroke="var(--pulse)" stroke-width="1.2"/><path d="M1 12.5a5 5 0 0 1 10 0" stroke="var(--pulse)" stroke-width="1.2" stroke-linecap="round"/><path d="M10 7l1.5 1.5L13 6" stroke="var(--success)" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    connection: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="4" cy="4" r="2" stroke="var(--dv-relation)" stroke-width="1.2"/><circle cx="10" cy="10" r="2" stroke="var(--dv-relation)" stroke-width="1.2"/><path d="M5.5 5.5l3 3" stroke="var(--dv-relation)" stroke-width="1.2" stroke-linecap="round"/></svg>`,
    migration: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1" y="1" width="5" height="5" rx="1" stroke="var(--dv-table)" stroke-width="1.2"/><rect x="8" y="1" width="5" height="5" rx="1" stroke="var(--dv-column)" stroke-width="1.2"/><rect x="1" y="8" width="5" height="5" rx="1" stroke="var(--dv-index)" stroke-width="1.2"/><rect x="8" y="8" width="5" height="5" rx="1" stroke="var(--dv-relation)" stroke-width="1.2"/></svg>`,
    backup: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1.5v7M4 5.5l3 3 3-3M2 11.5h10" stroke="var(--brand)" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    billing: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1" y="3" width="12" height="8" rx="1.2" stroke="var(--success)" stroke-width="1.2"/><path d="M1 6h12" stroke="var(--success)" stroke-width="1.2"/></svg>`,
    platform: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5.5" stroke="var(--warning)" stroke-width="1.2"/><path d="M7 4.5v3l2 1.2" stroke="var(--warning)" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    admin: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="2.5" y="2.5" width="9" height="9" rx="1.5" stroke="var(--text-muted)" stroke-width="1.2"/><path d="M4.5 7h5M7 4.5v5" stroke="var(--text-muted)" stroke-width="1.2" stroke-linecap="round"/></svg>`,
    default: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="5" stroke="var(--brand)" stroke-width="1.2"/></svg>`,
  };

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
            {@const cat = categoryOf(n.kind)}
            <div
              class="notif-item {!n.read ? 'notif-item--unread' : ''}"
              style="--kind-color: {kindColor(n.kind, cat)}"
            >
              <div class="notif-item__indicator" aria-hidden="true"></div>
              <div class="notif-item__icon">
                <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                {@html kindIcon(n.kind, cat)}
              </div>
              <div
                class="notif-item__body"
                role="button"
                tabindex="0"
                onclick={() => markRead(n)}
                onkeydown={(e) => e.key === "Enter" && markRead(n)}
              >
                <p class="notif-item__title">{n.title}</p>
                {#if n.body}
                  <p class="notif-item__body-text">{n.body}</p>
                {/if}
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
                  <svg width="13" height="13" viewBox="0 0 14 14" fill="none"
                    ><path
                      d="M8.2 1.3l4.5 4.5-1.4 1.4-.7-.2-2.4 2.4L9.8 12l-1 1-2.9-2.9-3.2 3.2-.9-.9 3.2-3.2L2 6.3l1-1 2.6 1.6 2.4-2.4-.2-.7 1.4-1.5z"
                      fill="var(--brand)"
                      stroke="var(--brand)"
                      stroke-width="0.6"
                      stroke-linejoin="round"
                    /></svg
                  >
                </button>
                {#if n.read}
                  <button
                    type="button"
                    class="notif-action-btn"
                    onclick={() => markUnread(n.id)}
                    title="Mark unread"
                    aria-label="Mark notification as unread"
                  >
                    <svg width="13" height="13" viewBox="0 0 14 14" fill="none"
                      ><circle cx="7" cy="7" r="3" fill="currentColor" /></svg
                    >
                  </button>
                {/if}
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
            {@const cat = categoryOf(n.kind)}
            <div
              class="notif-item {!n.read ? 'notif-item--unread' : ''}"
              style="--kind-color: {kindColor(n.kind, cat)}"
            >
              <div class="notif-item__indicator" aria-hidden="true"></div>
              <div class="notif-item__icon">
                <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                {@html kindIcon(n.kind, cat)}
              </div>
              <div
                class="notif-item__body"
                role="button"
                tabindex="0"
                onclick={() => markRead(n)}
                onkeydown={(e) => e.key === "Enter" && markRead(n)}
              >
                <p class="notif-item__title">{n.title}</p>
                {#if n.body}
                  <p class="notif-item__body-text">{n.body}</p>
                {/if}
                <span class="notif-item__time">{relativeTime(n.created_at)}</span>
              </div>
              <div class="notif-item__actions">
                {#if tab === "archive"}
                  <button
                    type="button"
                    class="notif-action-btn"
                    onclick={() => restoreFromArchive(n.id)}
                    title="Restore"
                    aria-label="Restore notification"
                  >
                    <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                      ><path
                        d="M2.5 6.5a4.5 4.5 0 1 1 1.4 3.3M2.5 6.5V3M2.5 6.5H6"
                        stroke="currentColor"
                        stroke-width="1.2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      /></svg
                    >
                  </button>
                  <button
                    type="button"
                    class="notif-action-btn notif-action-btn--danger"
                    onclick={() => requestHardDelete(n)}
                    title="Delete permanently"
                    aria-label="Delete notification permanently"
                  >
                    <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                      ><path
                        d="M2.5 4h8M5 4V2.5h3V4M3.5 4l.5 7h6l.5-7"
                        stroke="currentColor"
                        stroke-width="1.2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      /></svg
                    >
                  </button>
                {:else}
                  <button
                    type="button"
                    class="notif-action-btn"
                    onclick={() => togglePin(n.id)}
                    title="Pin"
                    aria-label="Pin notification"
                  >
                    <svg width="13" height="13" viewBox="0 0 14 14" fill="none"
                      ><path
                        d="M8.2 1.3l4.5 4.5-1.4 1.4-.7-.2-2.4 2.4L9.8 12l-1 1-2.9-2.9-3.2 3.2-.9-.9 3.2-3.2L2 6.3l1-1 2.6 1.6 2.4-2.4-.2-.7 1.4-1.5z"
                        stroke="currentColor"
                        stroke-width="1"
                        stroke-linejoin="round"
                      /></svg
                    >
                  </button>
                  {#if n.read}
                    <button
                      type="button"
                      class="notif-action-btn"
                      onclick={() => markUnread(n.id)}
                      title="Mark unread"
                      aria-label="Mark notification as unread"
                    >
                      <svg width="13" height="13" viewBox="0 0 14 14" fill="none"
                        ><circle cx="7" cy="7" r="3" fill="currentColor" /></svg
                      >
                    </button>
                  {/if}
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
                {/if}
              </div>
            </div>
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

  .notif-action-btn--danger:hover {
    background: var(--error-subtle);
    color: var(--error);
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
