<!-- src/lib/components/notifications/NotificationCard.svelte -->
<script lang="ts">
  import type { PlatformNotification } from "$lib/api/types";
  import {
    categoryLabel,
    categoryOf,
    kindColor,
    kindIcon,
    relativeTime,
  } from "$lib/utils/notification-display";

  interface Props {
    n: PlatformNotification;
    mode: "inbox" | "archive";
    onOpen: (n: PlatformNotification) => void;
    onMarkUnread: (id: string) => void;
    onTogglePin: (id: string) => void;
    onArchive: (id: string) => void;
    onRestore: (id: string) => void;
    onDelete: (n: PlatformNotification) => void;
  }

  let { n, mode, onOpen, onMarkUnread, onTogglePin, onArchive, onRestore, onDelete }: Props =
    $props();

  const cat = $derived(categoryOf(n.kind));
</script>

<div
  class="notif {!n.read && mode === 'inbox' ? 'notif--unread' : ''} {n.is_pinned && mode === 'inbox'
    ? 'notif--pinned'
    : ''}"
  style="--kind: {kindColor(n.kind, cat)}"
>
  <button
    type="button"
    class="notif__main"
    onclick={() => onOpen(n)}
    aria-label="{n.read ? 'Open' : 'Mark as read and open'}: {n.title}"
  >
    <span class="notif__icon" aria-hidden="true">
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      {@html kindIcon(n.kind, cat)}
    </span>
    <span class="notif__content">
      <span class="notif__top">
        {#if !n.read && mode === "inbox"}
          <span class="notif__dot" aria-hidden="true"></span>
        {/if}
        <span class="notif__title">{n.title}</span>
        {#if n.is_pinned && mode === "inbox"}
          <span class="notif__pin-flag" title="Pinned">Pinned</span>
        {/if}
      </span>
      {#if n.body}
        <span class="notif__body">{n.body}</span>
      {/if}
      <span class="notif__meta">
        <span class="notif__kind">{categoryLabel[cat]}</span>
        <span aria-hidden="true">·</span>
        <span>{relativeTime(n.created_at)}</span>
        {#if n.action_url}
          <span aria-hidden="true">·</span>
          <span class="notif__open-hint">Open →</span>
        {/if}
      </span>
    </span>
  </button>

  <span class="notif__actions" role="group" aria-label="Notification actions">
    {#if mode === "archive"}
      <button
        type="button"
        class="notif__btn"
        onclick={() => onRestore(n.id)}
        title="Restore to inbox"
        aria-label="Restore notification"
      >
        <svg width="14" height="14" viewBox="0 0 13 13" fill="none"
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
        class="notif__btn notif__btn--danger"
        onclick={() => onDelete(n)}
        title="Delete permanently"
        aria-label="Delete notification permanently"
      >
        <svg width="14" height="14" viewBox="0 0 13 13" fill="none"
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
        class="notif__btn {n.is_pinned ? 'notif__btn--on' : ''}"
        onclick={() => onTogglePin(n.id)}
        title={n.is_pinned ? "Unpin" : "Pin to top"}
        aria-label={n.is_pinned ? "Unpin notification" : "Pin notification"}
        aria-pressed={n.is_pinned}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
          ><path
            d="M8.2 1.3l4.5 4.5-1.4 1.4-.7-.2-2.4 2.4L9.8 12l-1 1-2.9-2.9-3.2 3.2-.9-.9 3.2-3.2L2 6.3l1-1 2.6 1.6 2.4-2.4-.2-.7 1.4-1.5z"
            stroke="currentColor"
            stroke-width="1"
            stroke-linejoin="round"
            fill={n.is_pinned ? "currentColor" : "none"}
          /></svg
        >
      </button>
      {#if n.read}
        <button
          type="button"
          class="notif__btn"
          onclick={() => onMarkUnread(n.id)}
          title="Mark as unread"
          aria-label="Mark notification as unread"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
            ><rect
              x="1.5"
              y="3.5"
              width="11"
              height="7.5"
              rx="1.2"
              stroke="currentColor"
              stroke-width="1.2"
            /><path
              d="M2.2 4.8l4.8 3.8 4.8-3.8"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            /></svg
          >
        </button>
      {/if}
      <button
        type="button"
        class="notif__btn"
        onclick={() => onArchive(n.id)}
        title="Archive"
        aria-label="Archive notification"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
          ><path
            d="M1.8 3.5h10.4v7.5H1.8z"
            stroke="currentColor"
            stroke-width="1.2"
            stroke-linejoin="round"
          /><path
            d="M1.8 5.5h10.4M7 6.5v3M5.3 8l1.7 1.7L8.7 8"
            stroke="currentColor"
            stroke-width="1.2"
            stroke-linecap="round"
            stroke-linejoin="round"
          /></svg
        >
      </button>
    {/if}
  </span>
</div>

<style>
  .notif {
    display: flex;
    align-items: stretch;
    gap: 0.25rem;
    padding: 0.625rem 0.625rem 0.625rem 0.875rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    position: relative;
    transition: border-color var(--duration-fast);
  }

  .notif::before {
    content: "";
    position: absolute;
    left: 0;
    top: 10px;
    bottom: 10px;
    width: 3px;
    border-radius: 999px;
    background: var(--kind);
    opacity: 0.45;
  }

  .notif:hover {
    border-color: var(--border-strong);
  }

  .notif--unread {
    background: color-mix(in srgb, var(--brand) 4%, var(--surface));
  }

  .notif--unread::before {
    opacity: 1;
  }

  .notif__main {
    flex: 1;
    min-width: 0;
    display: flex;
    gap: 0.75rem;
    align-items: flex-start;
    background: none;
    border: none;
    padding: 0.125rem;
    cursor: pointer;
    text-align: left;
    font: inherit;
    color: inherit;
  }

  .notif__icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: var(--radius-md);
    background: color-mix(in srgb, var(--kind) 12%, transparent);
    flex-shrink: 0;
  }

  .notif__content {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1;
  }

  .notif__top {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .notif__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--brand);
    flex-shrink: 0;
  }

  .notif__title {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .notif--unread .notif__title {
    font-weight: 700;
  }

  .notif__pin-flag {
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--brand);
    background: var(--brand-subtle);
    border-radius: 999px;
    padding: 1px 8px;
    flex-shrink: 0;
  }

  .notif__body {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.45;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .notif__meta {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .notif__kind {
    font-weight: 600;
    color: var(--kind);
  }

  .notif__open-hint {
    color: var(--brand);
    font-weight: 500;
    opacity: 0;
    transition: opacity var(--duration-fast);
  }

  .notif__main:hover .notif__open-hint,
  .notif__main:focus-visible .notif__open-hint {
    opacity: 1;
  }

  .notif__actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  .notif__btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    border-radius: var(--radius-md);
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    transition:
      color 0.15s,
      background 0.15s,
      opacity 0.15s;
  }

  .notif__btn:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .notif__btn--on {
    color: var(--brand);
  }

  .notif__btn--danger:hover {
    color: var(--error);
    background: var(--error-subtle);
  }

  @media (hover: hover) {
    .notif__actions {
      opacity: 0;
    }

    .notif:hover .notif__actions,
    .notif:focus-within .notif__actions {
      opacity: 1;
    }

    .notif__actions:has(.notif__btn--on) {
      opacity: 1;
    }
  }
</style>
