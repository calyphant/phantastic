import type { Client } from "./client";
import {
  emptyNotificationTrashApiV1NotificationsTrashDelete,
  getUnreadCountApiV1NotificationsUnreadCountGet,
  hardDeleteUserNotificationApiV1NotificationsNotificationIdHardDelete,
  listUserNotificationsApiV1NotificationsGet,
  markAllNotificationsReadApiV1NotificationsReadAllPatch,
  markNotificationReadApiV1NotificationsNotificationIdReadPatch,
  markNotificationUnreadApiV1NotificationsNotificationIdUnreadPatch,
  restoreUserNotificationApiV1NotificationsNotificationIdRestorePatch,
  softDeleteUserNotificationApiV1NotificationsNotificationIdDelete,
  toggleNotificationPinApiV1NotificationsNotificationIdPinPatch,
} from "./generated/sdk.gen";
import type {
  ListUserNotificationsApiV1NotificationsGetData,
  NotificationKind,
  NotificationResponse,
} from "./generated/types.gen";

export type { NotificationKind, NotificationResponse };

/**
 * The list query the console sends. `include_deleted` is left out on purpose: it is the older
 * spelling of `deleted=include` (notifications.md), and `deleted` says which rows outright.
 */
export type NotificationFilter = Pick<
  NonNullable<ListUserNotificationsApiV1NotificationsGetData["query"]>,
  | "unread_only"
  | "deleted"
  | "pinned"
  | "sort"
  | "direction"
  | "pinned_first"
  | "workspace_id"
  | "kind"
  | "limit"
  | "offset"
>;

export interface NotificationPage {
  items: NotificationResponse[];
  /** `X-Total-Count`, or `null` when the header is missing or not a number (Unknown, C43). */
  total: number | null;
  /** `X-Has-More`, or `null` when missing: then page until an empty page comes back. */
  hasMore: boolean | null;
}

function countHeader(value: string | null): number | null {
  if (value === null || !/^\d+$/.test(value.trim())) return null;
  return Number(value);
}

function flagHeader(value: string | null): boolean | null {
  const v = value?.trim().toLowerCase();
  return v === "true" ? true : v === "false" ? false : null;
}

/**
 * `GET /notifications`. `openapi.json` declares the paging headers, but the generator types
 * bodies only, so they are read off the raw response here and nowhere else.
 */
export async function listNotifications(
  client: Client,
  filter: NotificationFilter = {},
  signal?: AbortSignal
): Promise<NotificationPage> {
  const { data, response } = await listUserNotificationsApiV1NotificationsGet({
    client,
    throwOnError: true,
    query: filter,
    signal,
  });
  return {
    items: data,
    total: countHeader(response.headers.get("x-total-count")),
    hasMore: flagHeader(response.headers.get("x-has-more")),
  };
}

/** `GET /notifications/unread-count`. */
export async function getUnreadCount(client: Client, signal?: AbortSignal): Promise<number> {
  const { data } = await getUnreadCountApiV1NotificationsUnreadCountGet({
    client,
    throwOnError: true,
    signal,
  });
  return data.unread;
}

const byId = (id: string) => ({ notification_id: id });

export async function markRead(client: Client, id: string): Promise<void> {
  await markNotificationReadApiV1NotificationsNotificationIdReadPatch({
    client,
    throwOnError: true,
    path: byId(id),
  });
}

export async function markUnread(client: Client, id: string): Promise<void> {
  await markNotificationUnreadApiV1NotificationsNotificationIdUnreadPatch({
    client,
    throwOnError: true,
    path: byId(id),
  });
}

export async function setPinned(client: Client, id: string, pinned: boolean): Promise<void> {
  await toggleNotificationPinApiV1NotificationsNotificationIdPinPatch({
    client,
    throwOnError: true,
    path: byId(id),
    body: { pin_state: pinned },
  });
}

/** `DELETE /notifications/{id}`: a soft delete, which the inbox calls Archive. */
export async function archive(client: Client, id: string): Promise<void> {
  await softDeleteUserNotificationApiV1NotificationsNotificationIdDelete({
    client,
    throwOnError: true,
    path: byId(id),
  });
}

/** `PATCH /notifications/{id}/restore`: only an archived row. */
export async function restore(client: Client, id: string): Promise<void> {
  await restoreUserNotificationApiV1NotificationsNotificationIdRestorePatch({
    client,
    throwOnError: true,
    path: byId(id),
  });
}

/** `DELETE /notifications/{id}/hard`: only an archived row, and for good. */
export async function hardDelete(client: Client, id: string): Promise<void> {
  await hardDeleteUserNotificationApiV1NotificationsNotificationIdHardDelete({
    client,
    throwOnError: true,
    path: byId(id),
  });
}

/** `DELETE /notifications/trash`: every archived row, for good. Returns how many went. */
export async function emptyTrash(client: Client): Promise<number> {
  const { data } = await emptyNotificationTrashApiV1NotificationsTrashDelete({
    client,
    throwOnError: true,
  });
  return data.purged;
}

/** `PATCH /notifications/read-all`. Archived rows are left alone (D13). */
export async function markAllRead(client: Client, workspaceId?: string): Promise<number> {
  const { data } = await markAllNotificationsReadApiV1NotificationsReadAllPatch({
    client,
    throwOnError: true,
    query: workspaceId ? { workspace_id: workspaceId } : undefined,
  });
  return data.updated;
}
