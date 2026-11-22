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

/** The request for a tab. Pinned reads the unfiltered list (pinned rows come first, D8). */
export function requestFor(filter: InboxFilter): NotificationFilter {
  return {
    unread_only: filter.tab === "unread",
    include_deleted: filter.tab === "archive",
    workspace_id: filter.workspaceId,
    kind: filter.kind,
    limit: PAGE_SIZE,
  };
}

/** Rows a tab shows out of what the API sent: the archive keeps archived rows only (D8). */
export function rowsFor(
  tab: InboxFilter["tab"],
  rows: NotificationResponse[]
): NotificationResponse[] {
  switch (tab) {
    case "archive":
      return rows.filter((n) => n.deleted_at !== null);
    case "pinned":
      return rows.filter((n) => n.is_pinned && n.deleted_at === null);
    default:
      return rows.filter((n) => n.deleted_at === null);
  }
}

/**
 * The offset of the next page, or `undefined` at the end. `hasMore` decides when the API sent it;
 * without it the list pages until an empty page (C43). Pinned stops at the first unpinned row.
 */
export function nextOffset(
  tab: InboxFilter["tab"],
  last: NotificationPage,
  offset: number
): number | undefined {
  if (tab === "pinned" && last.items.some((n) => !n.is_pinned)) return undefined;
  if (last.hasMore === false) return undefined;
  if (last.hasMore === null && last.items.length === 0) return undefined;
  return offset + last.items.length;
}

export const inboxQuery = (filter: InboxFilter) => ({
  queryKey: notificationsKeys.list(filter),
  queryFn: ({ signal, pageParam }: { signal: AbortSignal; pageParam: number }) =>
    listNotifications(browserClient(ACCOUNT), { ...requestFor(filter), offset: pageParam }, signal),
  initialPageParam: 0,
  getNextPageParam: (last: NotificationPage, _all: NotificationPage[], offset: number) =>
    nextOffset(filter.tab, last, offset),
});
