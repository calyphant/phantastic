import type { ApiClient } from "../client";
import type {
  ApiFailure,
  NotificationArchiveResponse,
  NotificationMarkReadResponse,
  NotificationPinQuery,
  NotificationPinResponse,
  NotificationRestoreResponse,
  NotificationsFailureKind,
  NotificationsListQuery,
  NotificationsListResponse,
  NotificationsUnreadCountResponse,
  NotificationsValidationResult,
} from "../types";

export type {
  NotificationArchiveResponse,
  NotificationMarkReadResponse,
  NotificationPinQuery,
  NotificationPinResponse,
  NotificationRestoreResponse,
  NotificationsFailureKind,
  NotificationsListQuery,
  NotificationsListResponse,
  NotificationsUnreadCountResponse,
  NotificationsValidationResult,
  PlatformNotification,
} from "../types";

function pathPart(value: string): string {
  return encodeURIComponent(value);
}

type ApiQueryParams = Record<
  string,
  string | number | boolean | Array<string | number | boolean> | null | undefined
>;

function apiQueryParams<T extends object>(query: T | undefined): ApiQueryParams | undefined {
  return query as ApiQueryParams | undefined;
}

export class NotificationsApi {
  constructor(private client: ApiClient) {}

  list(query?: NotificationsListQuery) {
    return this.client.request<NotificationsListResponse>("/notifications", {
      query: apiQueryParams(query),
    });
  }

  unreadCount() {
    return this.client.request<NotificationsUnreadCountResponse>("/notifications/unread-count");
  }

  markRead(notificationId: string) {
    return this.client.request<NotificationMarkReadResponse>(
      `/notifications/${pathPart(notificationId)}/read`,
      {
        method: "PATCH",
      }
    );
  }

  pin(notificationId: string, pin_state: boolean) {
    const query: NotificationPinQuery = { pin_state };
    return this.client.request<NotificationPinResponse>(
      `/notifications/${pathPart(notificationId)}/pin`,
      {
        method: "PATCH",
        query: apiQueryParams(query),
      }
    );
  }

  archive(notificationId: string) {
    return this.client.request<NotificationArchiveResponse>(
      `/notifications/${pathPart(notificationId)}`,
      {
        method: "DELETE",
      }
    );
  }

  restore(notificationId: string) {
    return this.client.request<NotificationRestoreResponse>(
      `/notifications/${pathPart(notificationId)}/restore`,
      {
        method: "PATCH",
      }
    );
  }

  hardDelete(notificationId: string) {
    return this.client.request<void>(`/notifications/${pathPart(notificationId)}/hard`, {
      method: "DELETE",
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  validateListQuery(query?: NotificationsListQuery): NotificationsValidationResult {
    const errors: string[] = [];
    if (!query) return { valid: true, errors };
    if (query.limit != null && query.limit < 1) {
      errors.push("limit must be greater than 0.");
    }
    if (query.offset != null && query.offset < 0) {
      errors.push("offset must be zero or greater.");
    }
    return { valid: errors.length === 0, errors };
  }

  classifyFailure(failure: ApiFailure): NotificationsFailureKind {
    if (failure.meta.status === 401) return "unauthenticated";
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 422 || failure.meta.status === 400) return "validation_error";
    return "unknown";
  }
}
