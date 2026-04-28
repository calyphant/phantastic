<script lang="ts">
  import { authState } from '$lib/states/auth.svelte';
  import { notificationsState, pushToast } from '$lib/states/notifications.svelte';

  $effect(() => {
    if (authState.accessToken) {
      notificationsState.fetch(authState.accessToken);
    }
  });

  function timeAgo(dateStr: string): string {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  }

  async function markRead(id: string) {
    if (!authState.accessToken) return;
    await notificationsState.markRead(id, authState.accessToken);
  }

  async function togglePin(id: string, pinned: boolean) {
    if (!authState.accessToken) return;
    await notificationsState.togglePin(id, !pinned, authState.accessToken);
  }

  async function archive(id: string) {
    if (!authState.accessToken) return;
    await notificationsState.archive(id, authState.accessToken);
    pushToast({
      level: 'info',
      title: 'Notification archived',
      body: 'You can undo this within a few seconds.',
    });
  }
</script>

<svelte:head>
  <title>Notifications — Calyphant</title>
</svelte:head>

<div class="app-content app-content-narrow">
  <div class="app-page-header">
    <div>
      <h1>Notifications</h1>
      <p>{notificationsState.unreadCount} unread</p>
    </div>
  </div>

  {#if notificationsState.loading}
    <div class="empty-state">
      <p>Loading notifications…</p>
    </div>
  {:else if notificationsState.items.length === 0}
    <div class="empty-state">
      <h3>All clear</h3>
      <p>You don't have any notifications yet. They'll show up here when something happens in your workspaces.</p>
    </div>
  {:else}
    {#if notificationsState.pinned.length > 0}
      <p style="font-size: 0.6875rem; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: var(--space-2);">Pinned</p>
      <div class="notification-list" style="margin-bottom: var(--space-6);">
        {#each notificationsState.pinned as item (item.id)}
          <div class="notification-item" class:unread={!item.read}>
            <div class="notification-content">
              <div class="notification-title">{item.title}</div>
              {#if item.body}
                <div class="notification-body">{item.body}</div>
              {/if}
              <div class="notification-time">{timeAgo(item.created_at)}</div>
            </div>
            <div class="notification-actions">
              {#if !item.read}
                <button class="app-icon-btn" title="Mark as read" onclick={() => markRead(item.id)}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
                </button>
              {/if}
              <button class="app-icon-btn" title="Unpin" onclick={() => togglePin(item.id, true)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
              </button>
              <button class="app-icon-btn" title="Archive" onclick={() => archive(item.id)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14H7L5 6"/></svg>
              </button>
            </div>
          </div>
        {/each}
      </div>
    {/if}

    {#if notificationsState.unpinned.length > 0}
      {#if notificationsState.pinned.length > 0}
        <p style="font-size: 0.6875rem; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: var(--space-2);">Recent</p>
      {/if}
      <div class="notification-list">
        {#each notificationsState.unpinned as item (item.id)}
          <div class="notification-item" class:unread={!item.read}>
            <div class="notification-content">
              <div class="notification-title">{item.title}</div>
              {#if item.body}
                <div class="notification-body">{item.body}</div>
              {/if}
              <div class="notification-time">{timeAgo(item.created_at)}</div>
            </div>
            <div class="notification-actions">
              {#if !item.read}
                <button class="app-icon-btn" title="Mark as read" onclick={() => markRead(item.id)}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
                </button>
              {/if}
              <button class="app-icon-btn" title="Pin" onclick={() => togglePin(item.id, false)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
              </button>
              <button class="app-icon-btn" title="Archive" onclick={() => archive(item.id)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14H7L5 6"/></svg>
              </button>
            </div>
          </div>
        {/each}
      </div>
    {/if}
  {/if}
</div>
