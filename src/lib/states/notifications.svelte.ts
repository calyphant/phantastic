/**
 * src/lib/states/notifications.svelte.ts
 *
 * Two concerns:
 *
 * 1. TOASTS — ephemeral UI feedback, no persistence.
 *    Auto-dismisses after 3500ms. Max 5 visible.
 *
 * 2. IN-APP NOTIFICATIONS — persistent backend notifications from /notifications.
 *    Pinned items always sort to top.
 *    Soft-delete is reversible — show "Undo" toast with ~5s window.
 *    Hard-delete is permanent — show confirmation dialog first.
 *
 * ── unreadCount consistency ────────────────────────────────────────────────────
 * archive() and hardDelete() optimistically remove items from local state.
 * When the removed item was unread, unreadCount is decremented in the same
 * operation so the notification badge never shows a stale count.
 */

import type { Notification } from "$lib/api/types.js";

// ─── Toast ────────────────────────────────────────────────────────────────────

export type ToastLevel = "success" | "info" | "warning" | "error";

export type ToastMessage = {
  id: string;
  title: string;
  body?: string;
  level: ToastLevel;
};

// ─── State ────────────────────────────────────────────────────────────────────

export const notificationsState = $state({
  toasts: [] as ToastMessage[],
  items: [] as Notification[],
  unreadCount: 0,
  loading: false,
  lastFetchedAt: null as number | null,

  // ── Getters ────────────────────────────────────────────────────────────

  get pinned(): Notification[] {
    return notificationsState.items.filter((n) => n.is_pinned);
  },

  get unpinned(): Notification[] {
    return notificationsState.items.filter((n) => !n.is_pinned);
  },

  // ── Toast actions ──────────────────────────────────────────────────────

  pushToast(toast: Omit<ToastMessage, "id">): void {
    const id = crypto.randomUUID();
    notificationsState.toasts = [
      { id, ...toast },
      ...notificationsState.toasts,
    ].slice(0, 5);
    setTimeout(() => {
      notificationsState.toasts = notificationsState.toasts.filter((t) => t.id !== id);
    }, 3500);
  },

  dismissToast(id: string): void {
    notificationsState.toasts = notificationsState.toasts.filter((t) => t.id !== id);
  },

  // ── In-app notification actions ────────────────────────────────────────

  async fetch(token: string): Promise<void> {
    notificationsState.loading = true;
    try {
      const { notifications } = await import("$lib/api/index.js");
      const [itemsResult, countResult] = await Promise.all([
        notifications.listNotifications({ token }),
        notifications.getUnreadCount({ token }),
      ]);
      if (itemsResult.ok) notificationsState.items = itemsResult.data;
      if (countResult.ok) notificationsState.unreadCount = countResult.data.unread;
      notificationsState.lastFetchedAt = Date.now();
    } finally {
      notificationsState.loading = false;
    }
  },

  async markRead(notificationId: string, token: string): Promise<void> {
    const { notifications } = await import("$lib/api/index.js");
    const result = await notifications.markAsRead(notificationId, { token });
    if (result.ok) {
      const item = notificationsState.items.find((n) => n.id === notificationId);
      if (item && !item.read) {
        item.read = true;
        notificationsState.unreadCount = Math.max(0, notificationsState.unreadCount - 1);
      }
    }
  },

  async togglePin(notificationId: string, pin: boolean, token: string): Promise<void> {
    const { notifications } = await import("$lib/api/index.js");
    const result = await notifications.togglePin(notificationId, pin, { token });
    if (result.ok) {
      const item = notificationsState.items.find((n) => n.id === notificationId);
      if (item) item.is_pinned = result.data.is_pinned;
    }
  },

  /**
   * Soft-delete. Show "Undo" toast — call restore() within ~5s to reverse.
   * If the archived item was unread, unreadCount is decremented immediately
   * so the badge stays consistent with the visible list.
   */
  async archive(notificationId: string, token: string): Promise<void> {
    const { notifications } = await import("$lib/api/index.js");
    const result = await notifications.archiveNotification(notificationId, { token });
    if (result.ok) {
      const item = notificationsState.items.find((n) => n.id === notificationId);
      const wasUnread = item && !item.read;
      notificationsState.items = notificationsState.items.filter(
        (n) => n.id !== notificationId,
      );
      if (wasUnread) {
        notificationsState.unreadCount = Math.max(0, notificationsState.unreadCount - 1);
      }
    }
  },

  async restore(notificationId: string, token: string): Promise<void> {
    const { notifications } = await import("$lib/api/index.js");
    await notifications.restoreNotification(notificationId, { token });
    // Re-fetch to get the restored item back with its correct read state
    // and to reconcile unreadCount accurately.
    await notificationsState.fetch(token);
  },

  /**
   * Permanent delete. Always show a confirmation dialog before calling this.
   * Decrements unreadCount if the deleted item was unread.
   */
  async hardDelete(notificationId: string, token: string): Promise<void> {
    const { notifications } = await import("$lib/api/index.js");
    const result = await notifications.hardDeleteNotification(notificationId, { token });
    if (result.ok) {
      const item = notificationsState.items.find((n) => n.id === notificationId);
      const wasUnread = item && !item.read;
      notificationsState.items = notificationsState.items.filter(
        (n) => n.id !== notificationId,
      );
      if (wasUnread) {
        notificationsState.unreadCount = Math.max(0, notificationsState.unreadCount - 1);
      }
    }
  },
});

// ─── Module-level shortcut (backwards compat + convenience) ──────────────────

export function pushToast(toast: Omit<ToastMessage, "id">): void {
  notificationsState.pushToast(toast);
}