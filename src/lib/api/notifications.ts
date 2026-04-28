/**
 * src/lib/api/notifications.ts
 *
 * In-app notification management.
 *
 * Pinned notifications always sort to the top of the list.
 * Soft-deleted notifications are reversible — show an "Undo" toast
 * with a ~5s window that calls restore().
 * Hard-delete is permanent — show a confirmation dialog first.
 *
 * NotificationKind values:
 *   user_signup | password_reset | security_new_login |
 *   team_invite_received | team_invite_accepted | team_role_changed |
 *   db_connection_success | db_connection_failed |
 *   schema_migration_success | schema_migration_failed |
 *   backup_completed | backup_failed |
 *   billing_plan_upgraded | platform_update
 */

import { apiCall } from "./transport.js";
import type { ApiResult, RequestOptions } from "./transport.js";
import type { Notification, NotificationsListParams, UnreadCountResponse } from "./types.js";

type AuthOpts = Pick<RequestOptions, "token" | "fetchImpl">;

export function listNotifications(
  opts: AuthOpts,
  params?: NotificationsListParams
): Promise<ApiResult<Notification[]>> {
  const qs = params
    ? `?${new URLSearchParams(
        Object.entries(params)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => [k, String(v)])
      ).toString()}`
    : "";
  return apiCall(`/notifications${qs}`, opts);
}

export function getUnreadCount(opts: AuthOpts): Promise<ApiResult<UnreadCountResponse>> {
  return apiCall("/notifications/unread-count", opts);
}

export function markAsRead(
  notificationId: string,
  opts: AuthOpts
): Promise<ApiResult<{ read: boolean }>> {
  return apiCall(`/notifications/${notificationId}/read`, { method: "PATCH", ...opts });
}

export function togglePin(
  notificationId: string,
  pinState: boolean,
  opts: AuthOpts
): Promise<ApiResult<{ is_pinned: boolean }>> {
  return apiCall(`/notifications/${notificationId}/pin?pin_state=${pinState}`, {
    method: "PATCH",
    ...opts,
  });
}

/** Soft-delete (reversible). Show "Undo" toast → call restore() within ~5s. */
export function archiveNotification(
  notificationId: string,
  opts: AuthOpts
): Promise<ApiResult<{ archived: boolean }>> {
  return apiCall(`/notifications/${notificationId}`, { method: "DELETE", ...opts });
}

export function restoreNotification(
  notificationId: string,
  opts: AuthOpts
): Promise<ApiResult<{ restored: boolean }>> {
  return apiCall(`/notifications/${notificationId}/restore`, { method: "PATCH", ...opts });
}

/** Permanent delete. Show confirmation dialog before calling. */
export function hardDeleteNotification(
  notificationId: string,
  opts: AuthOpts
): Promise<ApiResult<undefined>> {
  return apiCall(`/notifications/${notificationId}/hard`, { method: "DELETE", ...opts });
}
