import type { InfiniteData, QueryClient } from "@tanstack/svelte-query";
import { toast } from "svelte-sonner";
import { SvelteSet } from "svelte/reactivity";
import {
  ACCOUNT,
  archive,
  browserClient,
  emptyTrash,
  hardDelete,
  isApiError,
  markAllRead,
  markRead,
  markUnread,
  restore,
  setPinned,
  type NotificationPage,
  type NotificationResponse,
} from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";
import { isoNow, notificationsKeys } from "./keys.ts";

// Every notification action (task 40): shown at once in every cached list, put back if the API
// refuses, and followed by a fresh unread count. A 404 means the row is gone or not in the state
// the action needs, so it leaves the cache quietly (D13). One flight per row and action.

type Pages = InfiniteData<NotificationPage, number>;
type Edit = (row: NotificationResponse) => NotificationResponse | null;

/** How long Undo stays on screen after an archive. */
export const UNDO_MS = 5_000;

export interface NotificationActions {
  /** Row ids with an action in flight, so their controls can show it. */
  readonly busy: ReadonlySet<string>;
  read(row: NotificationResponse): Promise<void>;
  unread(row: NotificationResponse): Promise<void>;
  pin(row: NotificationResponse, pinned: boolean): Promise<void>;
  archive(row: NotificationResponse): Promise<void>;
  restore(row: NotificationResponse): Promise<void>;
  remove(row: NotificationResponse): Promise<void>;
  emptyArchive(): Promise<void>;
  readAll(): Promise<void>;
  /** Drop the Undo toasts this page opened; call on unmount. */
  dispose(): void;
}

export function createNotificationActions(
  queryClient: QueryClient,
  onError: (message: string) => void = (message) => toast.error(message)
): NotificationActions {
  const busy = new SvelteSet<string>();
  const toasts = new SvelteSet<string | number>();
  const client = () => browserClient(ACCOUNT);

  /** Apply `edit` to every cached row with this id; `null` removes it. Returns what to restore. */
  function edit(id: string | null, change: Edit) {
    // The cache's own entries, so a rollback puts back exactly what each list held.
    const before = queryClient
      .getQueryCache()
      .findAll({ queryKey: notificationsKeys.lists() })
      .map((query) => [query, query.state.data] as const);
    queryClient.setQueriesData<Pages>({ queryKey: notificationsKeys.lists() }, (data) =>
      data
        ? {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.flatMap((row) => {
                if (id !== null && row.id !== id) return [row];
                const next = change(row);
                return next ? [next] : [];
              }),
            })),
          }
        : data
    );
    return () => {
      for (const [query, data] of before) query.setData(data);
    };
  }

  function settle() {
    void queryClient.invalidateQueries({ queryKey: notificationsKeys.unread() });
  }

  async function run(
    key: string,
    change: { id: string | null; edit: Edit },
    send: () => Promise<unknown>,
    after?: () => void
  ): Promise<void> {
    if (busy.has(key)) return;
    busy.add(key);
    const rollback = edit(change.id, change.edit);
    try {
      await send();
      after?.();
    } catch (error) {
      if (isApiError(error) && error.status === 404 && change.id !== null) {
        rollback();
        edit(change.id, () => null);
      } else {
        rollback();
        onError(m.notif_action_failed());
      }
    } finally {
      busy.delete(key);
      settle();
    }
  }

  async function doRestore(row: NotificationResponse) {
    await run(
      `${row.id}:restore`,
      { id: row.id, edit: (r) => ({ ...r, deleted_at: null }) },
      () => restore(client(), row.id),
      () => void queryClient.invalidateQueries({ queryKey: notificationsKeys.lists() })
    );
  }

  return {
    get busy() {
      return busy;
    },
    read: (row) =>
      run(`${row.id}:read`, { id: row.id, edit: (r) => ({ ...r, read: true }) }, () =>
        markRead(client(), row.id)
      ),
    unread: (row) =>
      run(`${row.id}:read`, { id: row.id, edit: (r) => ({ ...r, read: false }) }, () =>
        markUnread(client(), row.id)
      ),
    pin: (row, pinned) =>
      run(
        `${row.id}:pin`,
        { id: row.id, edit: (r) => ({ ...r, is_pinned: pinned }) },
        () => setPinned(client(), row.id, pinned),
        // The API sorts pinned rows first, so the order is read again.
        () => void queryClient.invalidateQueries({ queryKey: notificationsKeys.lists() })
      ),
    archive: (row) =>
      run(
        `${row.id}:archive`,
        { id: row.id, edit: (r) => ({ ...r, deleted_at: isoNow() }) },
        () => archive(client(), row.id),
        () => {
          const id = toast(m.notif_archived(), {
            duration: UNDO_MS,
            action: { label: m.notif_undo(), onClick: () => void doRestore(row) },
            onDismiss: () => toasts.delete(id),
            onAutoClose: () => toasts.delete(id),
          });
          toasts.add(id);
          void queryClient.invalidateQueries({ queryKey: notificationsKeys.lists() });
        }
      ),
    restore: doRestore,
    remove: (row) =>
      run(`${row.id}:remove`, { id: row.id, edit: () => null }, () => hardDelete(client(), row.id)),
    emptyArchive: () =>
      run(
        "archive:empty",
        { id: null, edit: (r) => (r.deleted_at ? null : r) },
        () => emptyTrash(client()),
        () => void queryClient.invalidateQueries({ queryKey: notificationsKeys.lists() })
      ),
    // Archived rows stay as they are (D13).
    readAll: () =>
      run("all:read", { id: null, edit: (r) => (r.deleted_at ? r : { ...r, read: true }) }, () =>
        markAllRead(client())
      ),
    dispose() {
      for (const id of toasts) toast.dismiss(id);
      toasts.clear();
    },
  };
}
