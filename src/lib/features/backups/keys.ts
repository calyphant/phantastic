import type { Scope } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";

/** Scoped TanStack Query keys for backups, schedules, BYO storage, and restore sessions. */
export const backupKeys = {
  list: (scope: Scope, connectionId: string) => scopedKey(scope, "backups", "list", connectionId),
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
