import { createQuery } from "@tanstack/svelte-query";
import {
  browserClient,
  listLocks,
  workspace,
  type LockHolder,
  type TableRef,
} from "#lib/api/index.ts";
import { tablesKeys } from "./keys.ts";

// Who is editing which row (Phase 4 task 26, D7). `GET .../locks` names rows by the server's lock
// key, and so does every `rows/query` row through `lock_keys`, so the two are matched as strings
// and nothing is rebuilt here. The `row_lock_claimed` and `row_lock_released` frames refetch this
// read through the invalidation map, for this table only.

export interface PresenceMark {
  /** The holder's email, or `null` when the server has none ("Another member"). */
  email: string | null;
  /** When they claimed it, ISO 8601, for `formatRelative`. */
  claimedAt: string | null;
  /** The viewer's own hold. */
  mine: boolean;
}

export function createPresence(
  input: () => { workspaceId: string; ref: TableRef; userId: string | null; enabled: boolean }
) {
  const query = createQuery(() => {
    const { workspaceId, ref, enabled } = input();
    const scope = workspace(workspaceId);
    return {
      queryKey: tablesKeys.locks(scope, ref.connectionId, ref.schema, ref.table),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        listLocks(browserClient(scope), ref, signal),
      enabled,
    };
  });

  const byKey = $derived<Record<string, LockHolder>>(
    Object.fromEntries(
      (query.data?.locks ?? []).flatMap((lock) => (lock.pk_value ? [[lock.pk_value, lock]] : []))
    )
  );

  return {
    /** The mark for a row by its lock key; a row with no lock key carries none (D7). */
    markOf(lockKey: string | null): PresenceMark | null {
      if (lockKey === null) return null;
      const lock = Object.hasOwn(byKey, lockKey) ? byKey[lockKey] : undefined;
      if (!lock) return null;
      return {
        email: lock.user_email ?? null,
        claimedAt: lock.claimed_at ?? null,
        mine: lock.user_id === input().userId,
      };
    },
    refetch: () => query.refetch(),
  };
}

export type Presence = ReturnType<typeof createPresence>;
