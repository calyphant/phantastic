import {
  ACCOUNT,
  browserClient,
  getUnreadCount,
  listNotifications,
  type NotificationFilter,
  type NotificationPage,
  type NotificationResponse,
} from "#lib/api/index.ts";
import { notificationsKeys, type InboxFilter } from "./keys.ts";

/** Rows per page; the API allows up to 100 (notifications.md). */
export const PAGE_SIZE = 50;

export const unreadQuery = () => ({
  queryKey: notificationsKeys.unread(),
  queryFn: ({ signal }: { signal: AbortSignal }) => getUnreadCount(browserClient(ACCOUNT), signal),
  // The count is read on focus, after each action and on events (task 41), not on a timer.
  staleTime: 15_000,
});

/**
 * The request for a tab: each tab asks for its own rows (notifications.md, D8). Archive is
 * ordered by when each row was archived, newest first; the others keep pinned rows on top.
 */
export function requestFor(filter: InboxFilter): NotificationFilter {
  const base: NotificationFilter = {
    workspace_id: filter.workspaceId,
    kind: filter.kind,
    limit: PAGE_SIZE,
  };
  switch (filter.tab) {
    case "archive":
      return {
        ...base,
        deleted: "only",
        sort: "deleted_at",
        direction: "desc",
        pinned_first: false,
      };
    case "pinned":
      return { ...base, deleted: "exclude", pinned: true };
    case "unread":
      return { ...base, deleted: "exclude", unread_only: true };
    default:
      return { ...base, deleted: "exclude" };
  }
}

/**
 * The offset of the next page, or `undefined` at the end. `hasMore` decides when the API sent it;
 * without it the list pages until an empty page (C43).
 */
export function nextOffset(last: NotificationPage, offset: number): number | undefined {
  if (last.hasMore === false) return undefined;
  if (last.hasMore === null && last.items.length === 0) return undefined;
  return offset + last.items.length;
}

/**
 * The cached rows that still belong to a tab. The API sends each tab only its rows; an action
 * changes a row in the cache before the list is read again, and this hides one that has left the
 * tab (archived, unpinned, restored, read) in the meantime.
 */
export function rowsFor(
  tab: InboxFilter["tab"],
  rows: NotificationResponse[]
): NotificationResponse[] {
  switch (tab) {
    case "archive":
      return rows.filter((n) => n.deleted_at !== null);
    case "pinned":
      return rows.filter((n) => n.is_pinned && n.deleted_at === null);
    case "unread":
      return rows.filter((n) => !n.read && n.deleted_at === null);
    default:
      return rows.filter((n) => n.deleted_at === null);
  }
}

export const inboxQuery = (filter: InboxFilter) => ({
  queryKey: notificationsKeys.list(filter),
  queryFn: ({ signal, pageParam }: { signal: AbortSignal; pageParam: number }) =>
    listNotifications(browserClient(ACCOUNT), { ...requestFor(filter), offset: pageParam }, signal),
  initialPageParam: 0,
  getNextPageParam: (last: NotificationPage, _all: NotificationPage[], offset: number) =>
    nextOffset(last, offset),
});
