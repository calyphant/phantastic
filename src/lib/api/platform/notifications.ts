import type { ApiClient } from "../client";
import type {
  ApiResult,
  NotificationArchiveResponse,
  NotificationEmptyTrashResponse,
  NotificationHardDeleteResponse,
  NotificationListParams,
  NotificationMarkAllReadParams,
  NotificationMarkAllReadResponse,
  NotificationPinRequest,
  NotificationPinResponse,
  NotificationReadResponse,
  NotificationRestoreResponse,
  NotificationUnreadCountResponse,
  NotificationUnreadResponse,
  PlatformNotification,
} from "../types";

const NOTIFICATIONS_BASE = "/notifications";

export function notificationTotalCount(meta: ApiResult<unknown>["meta"]): number | null {
  const value = meta.headers.get("X-Total-Count");
  return value === null ? null : Number(value);
}

export function notificationHasMore(meta: ApiResult<unknown>["meta"]): boolean | null {
  const value = meta.headers.get("X-Has-More");
  return value === null ? null : value === "true";
}

export class NotificationsApi {
  constructor(private readonly client: ApiClient) {}

  list(
    params: NotificationListParams = {},
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<PlatformNotification[]>> {
    return this.authed<PlatformNotification[]>(query(params), "GET", token, signal);
  }

  getUnreadCount(
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<NotificationUnreadCountResponse>> {
    return this.authed<NotificationUnreadCountResponse>("/unread-count", "GET", token, signal);
  }

  markAllRead(
    params: NotificationMarkAllReadParams = {},
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<NotificationMarkAllReadResponse>> {
    const search = new URLSearchParams();
    if (params.workspace_id !== undefined) search.set("workspace_id", params.workspace_id);
    const suffix = search.toString();
    return this.authed<NotificationMarkAllReadResponse>(
      `/read-all${suffix ? `?${suffix}` : ""}`,
      "PATCH",
      token,
      signal
    );
  }

  markRead(
    notificationId: string,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<NotificationReadResponse>> {
    return this.authed<NotificationReadResponse>(
      `/${encodeURIComponent(notificationId)}/read`,
      "PATCH",
      token,
      signal
    );
  }

  markUnread(
    notificationId: string,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<NotificationUnreadResponse>> {
    return this.authed<NotificationUnreadResponse>(
      `/${encodeURIComponent(notificationId)}/unread`,
      "PATCH",
      token,
      signal
    );
  }

  setPin(
    notificationId: string,
    body: NotificationPinRequest,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<NotificationPinResponse>> {
    return this.authed<NotificationPinResponse>(
      `/${encodeURIComponent(notificationId)}/pin`,
      "PATCH",
      token,
      signal,
      body
    );
  }

  pin(
    notificationId: string,
    pinState: boolean,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<NotificationPinResponse>> {
    return this.setPin(notificationId, { pin_state: pinState }, token, signal);
  }

  archive(
    notificationId: string,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<NotificationArchiveResponse>> {
    return this.authed<NotificationArchiveResponse>(
      `/${encodeURIComponent(notificationId)}`,
      "DELETE",
      token,
      signal
    );
  }

  restore(
    notificationId: string,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<NotificationRestoreResponse>> {
    return this.authed<NotificationRestoreResponse>(
      `/${encodeURIComponent(notificationId)}/restore`,
      "PATCH",
      token,
      signal
    );
  }

  hardDelete(
    notificationId: string,
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<NotificationHardDeleteResponse>> {
    return this.authed<NotificationHardDeleteResponse>(
      `/${encodeURIComponent(notificationId)}/hard`,
      "DELETE",
      token,
      signal,
      undefined,
      [204]
    );
  }

  emptyTrash(
    token?: string | null,
    signal?: AbortSignal
  ): Promise<ApiResult<NotificationEmptyTrashResponse>> {
    return this.authed<NotificationEmptyTrashResponse>("/trash", "DELETE", token, signal);
  }

  private authed<T>(
    path: string,
    method: "GET" | "PATCH" | "DELETE",
    token?: string | null,
    signal?: AbortSignal,
    body?: unknown,
    expectedStatuses?: readonly number[]
  ): Promise<ApiResult<T>> {
    return this.client.request<T>(`${NOTIFICATIONS_BASE}${path}`, {
      method,
      body,
      token,
      auth: true,
      signal,
      expectedStatuses,
    });
  }
}

function query(params: NotificationListParams): string {
  const search = new URLSearchParams();
  if (params.unread_only !== undefined) search.set("unread_only", String(params.unread_only));
  if (params.include_deleted !== undefined) {
    search.set("include_deleted", String(params.include_deleted));
  }
  if (params.workspace_id !== undefined) search.set("workspace_id", params.workspace_id);
  if (params.kind !== undefined) search.set("kind", params.kind);
  if (params.limit !== undefined) search.set("limit", String(params.limit));
  if (params.offset !== undefined) search.set("offset", String(params.offset));
  const value = search.toString();
  return value ? `?${value}` : "";
}
