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
// refuses, and followed by a fresh read of the lists and the unread count, so what stays on screen
// is the API's (C3). A 404 means the row is gone or not in the state the action needs, so it
// leaves the cache quietly (D13). One flight per row and action.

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

  /** Change every cached row in the lists with `change`, keeping the pages around them. */
  function mapRows(change: (row: NotificationResponse) => NotificationResponse | null) {
    queryClient.setQueriesData<Pages>({ queryKey: notificationsKeys.lists() }, (data) =>
      data
        ? {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.flatMap((row) => {
                const next = change(row);
                return next ? [next] : [];
              }),
            })),
          }
        : data
    );
  }

  function readLists() {
    void queryClient.invalidateQueries({ queryKey: notificationsKeys.lists() });
  }

  /**
   * Apply `edit` to every cached row with this id (every row for `null`); `null` from `edit`
   * removes it. Returns the undo, which puts back only the rows this action changed: actions on
   * other rows may have landed meanwhile, and a snapshot of whole lists would erase them. A row the
   * action removed comes back with the read of the lists that ends every action (`settle`).
   */
  function edit(id: string | null, change: Edit) {
    // A plain lookup, not reactive state: only the undo below reads it.
    const changed: Record<string, NotificationResponse> = Object.create(null);
    mapRows((row) => {
      if (id !== null && row.id !== id) return row;
      const next = change(row);
      if (next !== row) changed[row.id] = row;
      return next;
    });
    return () => mapRows((row) => changed[row.id] ?? row);
  }

  function settle() {
    void queryClient.invalidateQueries({ queryKey: notificationsKeys.unread() });
    readLists();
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
    await run(`${row.id}:restore`, { id: row.id, edit: (r) => ({ ...r, deleted_at: null }) }, () =>
      restore(client(), row.id)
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
    // The API sorts pinned rows first; the read of the lists after it brings the new order.
    pin: (row, pinned) =>
      run(`${row.id}:pin`, { id: row.id, edit: (r) => ({ ...r, is_pinned: pinned }) }, () =>
        setPinned(client(), row.id, pinned)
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
        }
      ),
    restore: doRestore,
    remove: (row) =>
      run(`${row.id}:remove`, { id: row.id, edit: () => null }, () => hardDelete(client(), row.id)),
    emptyArchive: () =>
      run("archive:empty", { id: null, edit: (r) => (r.deleted_at ? null : r) }, () =>
        emptyTrash(client())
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
