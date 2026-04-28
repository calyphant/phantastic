import type { ApiClient } from "../client";
import type { PlatformNotification } from "../types";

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
    });
  }
}
