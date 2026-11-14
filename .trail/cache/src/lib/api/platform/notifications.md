# src/lib/api/platform/notifications.ts

- notificationTotalCount · function · L21-L24 — function notificationTotalCount(meta: ApiResult<unknown>["meta"]): number | null
- notificationHasMore · function · L26-L29 — function notificationHasMore(meta: ApiResult<unknown>["meta"]): boolean | null
- NotificationsApi · class · L31-L180 — class NotificationsApi
- constructor · method · L32-L32 — constructor(private readonly client: ApiClient)
- list · method · L34-L40 — list( params: NotificationListParams = {}, token?: string | null, signal?: AbortSignal ): Promise<ApiResult<PlatformNotification[]>>
- getUnreadCount · method · L42-L47 — getUnreadCount( token?: string | null, signal?: AbortSignal ): Promise<ApiResult<NotificationUnreadCountResponse>>
- markAllRead · method · L49-L63 — markAllRead( params: NotificationMarkAllReadParams = {}, token?: string | null, signal?: AbortSignal ): Promise<ApiResult<NotificationMarkAllReadResponse>>
- markRead · method · L65-L76 — markRead( notificationId: string, token?: string | null, signal?: AbortSignal ): Promise<ApiResult<NotificationReadResponse>>
- markUnread · method · L78-L89 — markUnread( notificationId: string, token?: string | null, signal?: AbortSignal ): Promise<ApiResult<NotificationUnreadResponse>>
- setPin · method · L91-L104 — setPin( notificationId: string, body: NotificationPinRequest, token?: string | null, signal?: AbortSignal ): Promise<ApiResult<NotificationPinResponse>>
- pin · method · L106-L113 — pin( notificationId: string, pinState: boolean, token?: string | null, signal?: AbortSignal ): Promise<ApiResult<NotificationPinResponse>>
- archive · method · L115-L126 — archive( notificationId: string, token?: string | null, signal?: AbortSignal ): Promise<ApiResult<NotificationArchiveResponse>>
- restore · method · L128-L139 — restore( notificationId: string, token?: string | null, signal?: AbortSignal ): Promise<ApiResult<NotificationRestoreResponse>>
- hardDelete · method · L141-L154 — hardDelete( notificationId: string, token?: string | null, signal?: AbortSignal ): Promise<ApiResult<NotificationHardDeleteResponse>>
- emptyTrash · method · L156-L161 — emptyTrash( token?: string | null, signal?: AbortSignal ): Promise<ApiResult<NotificationEmptyTrashResponse>>
- authed · method · L163-L179 — private authed<T>( path: string, method: "GET" | "PATCH" | "DELETE", token?: string | null, signal?: AbortSignal, body?: unknown, expectedStatuses?: readonly number[] ): Promise<ApiResult<T>>
- query · function · L182-L194 — function query(params: NotificationListParams): string
