import type { Scope } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";

/** Scoped TanStack Query keys for backups, schedules, BYO storage, and restore sessions. */
export const backupKeys = {
  list: (scope: Scope, connectionId: string, params?: { limit: number; offset: number }) =>
    params
      ? scopedKey(
          scope,
          "backups",
          "list",
          connectionId,
          String(params.offset),
          String(params.limit)
        )
      : scopedKey(scope, "backups", "list", connectionId),
  recent: (scope: Scope, connectionId: string, limit: number) =>
    scopedKey(scope, "backups", "recent", connectionId, String(limit)),
  detail: (scope: Scope, connectionId: string, backupId: string) =>
    scopedKey(scope, "backups", "detail", connectionId, backupId),
  health: (scope: Scope, connectionId: string, backupId: string) =>
    scopedKey(scope, "backups", "health", connectionId, backupId),
  schedule: (scope: Scope, connectionId: string) =>
    scopedKey(scope, "backups", "schedule", connectionId),
  storage: (scope: Scope) => scopedKey(scope, "backups", "storage"),
  storageSummary: (scope: Scope) => scopedKey(scope, "backups", "storage-summary"),
  restoreProposal: (scope: Scope, connectionId: string, backupId: string) =>
    scopedKey(scope, "backups", "restore-proposal", connectionId, backupId),
  restoreSessions: (scope: Scope, connectionId: string) =>
    scopedKey(scope, "backups", "restore-sessions", connectionId),
  restoreSession: (scope: Scope, restoreSessionId: string) =>
    scopedKey(scope, "backups", "restore-session", restoreSessionId),
  restoreJob: (scope: Scope, restoreJobId: string) =>
    scopedKey(scope, "backups", "restore-job", restoreJobId),
  diff: (scope: Scope, connectionId: string, baseId: string, targetId: string) =>
    scopedKey(scope, "backups", "diff", connectionId, baseId, targetId),
};
