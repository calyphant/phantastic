/**
 * src/lib/states/notifications.svelte.ts
 *
 * Two separate concerns in one file:
 *
 * 1. TOASTS — ephemeral UI feedback (fire-and-forget, no persistence)
 *    pushToast({ level, title, body? })
 *    Used everywhere: connection manager, query workbench, schema editor, etc.
 *    Auto-dismisses after 3500ms. Max 5 visible at once.
 *
 * 2. IN-APP NOTIFICATIONS — persistent backend notifications
 *    Fetched from /notifications. Have unread counts, pinning, archiving.
 *    Pinned notifications always sort to top.
 *    Soft-delete is reversible — show "Undo" toast with ~5s window.
 *    Hard-delete is permanent — show confirmation dialog first.
 *
 * Toast component reads from `notificationsState.toasts`.
 * Notification panel reads from `notificationsState.items`.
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
  // Ephemeral UI toasts
  toasts: [] as ToastMessage[],

  // Backend in-app notifications
  items: [] as Notification[],
  unreadCount: 0,
  loading: false,
  lastFetchedAt: null as number | null,
});

// ─── Derived ──────────────────────────────────────────────────────────────────

export const pinnedNotifications = $derived(
  notificationsState.items.filter((n) => n.is_pinned)
);

export const unpinnedNotifications = $derived(
  notificationsState.items.filter((n) => !n.is_pinned)
);

// ─── Toast actions ────────────────────────────────────────────────────────────

export function pushToast(toast: Omit<ToastMessage, "id">): void {
  const id = crypto.randomUUID();
  notificationsState.toasts = [
    { id, ...toast },
    ...notificationsState.toasts,
  ].slice(0, 5);

  setTimeout(() => {
    notificationsState.toasts = notificationsState.toasts.filter((t) => t.id !== id);
  }, 3500);
}

export function dismissToast(id: string): void {
  notificationsState.toasts = notificationsState.toasts.filter((t) => t.id !== id);
}

// ─── In-app notification actions ──────────────────────────────────────────────

export async function fetchNotifications(token: string): Promise<void> {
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
}

export async function markRead(notificationId: string, token: string): Promise<void> {
  const { notifications } = await import("$lib/api/index.js");
  const result = await notifications.markAsRead(notificationId, { token });
  if (result.ok) {
    const item = notificationsState.items.find((n) => n.id === notificationId);
    if (item && !item.read) {
      item.read = true;
      notificationsState.unreadCount = Math.max(0, notificationsState.unreadCount - 1);
    }
  }
}

export async function togglePin(notificationId: string, pin: boolean, token: string): Promise<void> {
  const { notifications } = await import("$lib/api/index.js");
  const result = await notifications.togglePin(notificationId, pin, { token });
  if (result.ok) {
    const item = notificationsState.items.find((n) => n.id === notificationId);
    if (item) item.is_pinned = result.data.is_pinned;
  }
}

/** Soft-delete. Show "Undo" toast calling restoreNotification() within ~5s. */
export async function archiveNotification(notificationId: string, token: string): Promise<void> {
  const { notifications } = await import("$lib/api/index.js");
  const result = await notifications.archiveNotification(notificationId, { token });
  if (result.ok) {
    notificationsState.items = notificationsState.items.filter((n) => n.id !== notificationId);
  }
}

export async function restoreNotification(notificationId: string, token: string): Promise<void> {
  const { notifications } = await import("$lib/api/index.js");
  await notifications.restoreNotification(notificationId, { token });
  // Refetch to get the restored item back in list
  await fetchNotifications(token);
}

/** Permanent delete. Always show confirmation dialog before calling this. */
export async function hardDeleteNotification(notificationId: string, token: string): Promise<void> {
  const { notifications } = await import("$lib/api/index.js");
  const result = await notifications.hardDeleteNotification(notificationId, { token });
  if (result.ok) {
    notificationsState.items = notificationsState.items.filter((n) => n.id !== notificationId);
  }
}