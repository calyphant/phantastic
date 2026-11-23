import { workspace } from "#lib/api/index.ts";
import type { AuditFilters } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";

// One workspace's own data, always under that workspace's scope (F3). The resource names are the
// ones the realtime invalidation map already targets (`board`, `members`, `share-links`,
// `detail`), so a socket event refreshes these without a new map entry (task 10).

/** The board's reads, one key each, so one card refetches without the others. */
export type BoardPart = "summary" | "connections" | "activity";

export const workspaceKeys = {
  board: (id: string, part: BoardPart) => scopedKey(workspace(id), "workspace", "board", part),
  members: (id: string) => scopedKey(workspace(id), "workspace", "members"),
  invites: (id: string) => scopedKey(workspace(id), "workspace", "members", "invites"),
  shareLinks: (id: string) => scopedKey(workspace(id), "workspace", "share-links"),
  detail: (id: string) => scopedKey(workspace(id), "workspace", "detail"),
  defaultSchema: (id: string) => scopedKey(workspace(id), "workspace", "detail", "default-schema"),
  resolve: (id: string) => scopedKey(workspace(id), "workspace", "detail", "resolve"),
  securityPolicy: (id: string) =>
    scopedKey(workspace(id), "workspace", "detail", "security-policy"),
  apiKeys: (id: string) => scopedKey(workspace(id), "workspace", "api-keys"),
  limits: (id: string) => scopedKey(workspace(id), "billing", "limits"),
  aiCredits: (id: string) => scopedKey(workspace(id), "billing", "ai-credits"),
  storage: (id: string) => scopedKey(workspace(id), "backups", "storage-summary"),
  audit: (id: string, filters: AuditFilters = {}) =>
    scopedKey(workspace(id), "workspace", "audit", {
      action: filters.action ?? null,
      resource_type: filters.resource_type ?? null,
      actor_id: filters.actor_id ?? null,
      since: filters.since ?? null,
    }),
  supportAccess: (id: string) => scopedKey(workspace(id), "support", "access"),
};
