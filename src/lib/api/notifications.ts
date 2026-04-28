// src/lib/api/notifications.ts
/**
 * Calyphant API — Notifications
 *
 * Covers:
 *  - GET   /api/v1/notifications
 *  - GET   /api/v1/notifications/unread-count
 *  - PATCH /api/v1/notifications/:id/read
 *  - PATCH /api/v1/notifications/read-all
 *  - DELETE /api/v1/notifications/:id
 */

import { get, patch, del } from './client.ts';

export type NotificationKind =
	| 'migration_applied'
	| 'migration_failed'
	| 'backup_completed'
	| 'backup_failed'
	| 'member_joined'
	| 'member_left'
	| 'invite_received'
	| 'connection_down'
	| 'connection_restored'
	| 'billing_upgraded'
	| 'billing_cancelled'
	| 'storage_warning';

export interface Notification {
	id: string;
	kind: NotificationKind;
	title: string;
	body: string;
	action_url: string | null;
	read: boolean;
	created_at: string;
}

export interface NotificationsParams {
	unread_only?: boolean;
	limit?: number;
	offset?: number;
	[key: string]: string | number | boolean | null | undefined;
}

/** List the current user's notifications. */
export function listNotifications(params?: NotificationsParams): Promise<Notification[]> {
	return get<Notification[]>('/api/v1/notifications', params);
}

export interface UnreadCountResponse {
	unread: number;
}

/** Fast unread notification count for badge display. */
export function getUnreadCount(): Promise<UnreadCountResponse> {
	return get<UnreadCountResponse>('/api/v1/notifications/unread-count');
}

export interface MarkReadResponse {
	read: boolean;
}

/** Mark a single notification as read. */
export function markNotificationRead(notification_id: string): Promise<MarkReadResponse> {
	return patch<MarkReadResponse>(`/api/v1/notifications/${notification_id}/read`);
}

export interface MarkAllReadResponse {
	marked_read: number;
}

/** Mark all notifications as read. */
export function markAllNotificationsRead(): Promise<MarkAllReadResponse> {
	return patch<MarkAllReadResponse>('/api/v1/notifications/read-all');
}

/** Delete a notification (204). */
export function deleteNotification(notification_id: string): Promise<null> {
	return del<null>(`/api/v1/notifications/${notification_id}`);
}
