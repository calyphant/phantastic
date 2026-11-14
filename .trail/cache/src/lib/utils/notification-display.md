# src/lib/utils/notification-display.ts

- NotificationCategory · type · L15-L24 — type NotificationCategory = | "security" | "team" | "connection" | "migration" | "backup" | "billing" | "platform" | "admin" | "default";
- categoryOf · function · L26-L38 — function categoryOf(kind: NotificationKind): NotificationCategory
- NotificationIcon · type · L73-L73 — type NotificationIcon = Component<{ size?: number | string; color?: string }>;
- kindColor · function · L94-L96 — function kindColor(kind: NotificationKind, cat: NotificationCategory): string
- kindIcon · function · L98-L100 — function kindIcon(kind: NotificationKind, cat: NotificationCategory): NotificationIcon
- relativeTime · function · L102-L112 — function relativeTime(iso: string): string
