import { ACCOUNT, type NotificationKind } from "#lib/api/index.ts";
import { areaKey, scopedKey } from "#lib/features/query/keys.ts";

/** The inbox tabs (account.md, "Notifications"; D8). */
export type Tab = "all" | "unread" | "pinned" | "archive";

export interface InboxFilter {
  tab: Tab;
  workspaceId: string | null;
  kind: NotificationKind | null;
}

// The person's own notifications, on the account scope whichever workspace they mention (F3).
export const notificationsKeys = {
  all: () => areaKey(ACCOUNT, "notifications"),
  unread: () => scopedKey(ACCOUNT, "notifications", "unread"),
  lists: () => areaKey(ACCOUNT, "notifications", "list"),
  list: (filter: InboxFilter) =>
    scopedKey(ACCOUNT, "notifications", "list", {
      tab: filter.tab,
      workspaceId: filter.workspaceId,
      kind: filter.kind,
    }),
};

/** Now, as the API writes timestamps; for a change shown before the answer comes. */
export const isoNow = (): string => new Date().toISOString();
