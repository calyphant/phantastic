import type { Scope } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";

/** Scoped TanStack Query keys for AI status, quota, and chat sessions. */
export const aiKeys = {
  status: (scope: Scope) => scopedKey(scope, "ai", "status"),
  quota: (scope: Scope) => scopedKey(scope, "ai", "quota"),
  sessions: (scope: Scope, connectionId: string) =>
    scopedKey(scope, "ai", "sessions", connectionId),
  allSessions: (scope: Scope) => scopedKey(scope, "ai", "all-sessions"),
  session: (scope: Scope, sessionId: string) => scopedKey(scope, "ai", "session", sessionId),
};
