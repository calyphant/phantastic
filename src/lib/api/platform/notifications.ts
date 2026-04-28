import type { ApiClient } from "../client";
import type { ApiFailure, PlatformNotification } from "../types";

export class NotificationsApi {
  constructor(private client: ApiClient) {}

  list(query?: {
    unread_only?: boolean;
    include_deleted?: boolean;
    limit?: number;
    offset?: number;
  }) {
    return this.client.request<PlatformNotification[]>("/notifications", { query });
  }
  unreadCount() {
    return this.client.request<{ unread: number }>("/notifications/unread-count");
  }
  markRead(notificationId: string) {
    return this.client.request<{ read: true }>(`/notifications/${notificationId}/read`, {
      method: "PATCH",
    });
  }
  pin(notificationId: string, pin_state: boolean) {
    return this.client.request<{ is_pinned: boolean }>(`/notifications/${notificationId}/pin`, {
      method: "PATCH",
      query: { pin_state },
    });
  }
  archive(notificationId: string) {
    return this.client.request<{ archived: true }>(`/notifications/${notificationId}`, {
      method: "DELETE",
    });
  }
  restore(notificationId: string) {
    return this.client.request<{ restored: true }>(`/notifications/${notificationId}/restore`, {
      method: "PATCH",
    });
  }
  hardDelete(notificationId: string) {
    return this.client.request<void>(`/notifications/${notificationId}/hard`, {
      method: "DELETE",
      responseType: "void",
      expectedStatuses: [204],
    });
  }

  validateListQuery(query?: {
    unread_only?: boolean;
    include_deleted?: boolean;
    limit?: number;
    offset?: number;
  }): { valid: boolean; errors: string[] } {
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

  classifyFailure(
    failure: ApiFailure
  ): "not_found" | "validation_error" | "unauthenticated" | "rate_limited" | "unknown" {
    if (failure.meta.status === 401) return "unauthenticated";
    if (failure.meta.status === 404) return "not_found";
    if (failure.meta.status === 429) return "rate_limited";
    if (failure.meta.status === 422 || failure.meta.status === 400) return "validation_error";
    return "unknown";
  }
}
