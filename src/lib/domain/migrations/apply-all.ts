import type { MigrationApplyBlockedDetail, MigrationResponse } from "#lib/api/index.ts";

type Conflict = NonNullable<MigrationApplyBlockedDetail["conflicts"]>[number];

// Apply all (Phase 6 task 33). The timeline holds only the pages loaded so far, so the count it
// shows is of loaded rows and says so when the server may hold more; `apply-all` itself applies
// every pending migration of the active branch on the server, loaded or not.

type Row = Pick<MigrationResponse, "id" | "execution_status" | "is_active_series">;

/** The loaded pending rows of the active branch, in run order. */
export function pendingOnActive<T extends Row>(rows: readonly T[]): T[] {
  return rows.filter((row) => row.execution_status === "pending" && row.is_active_series !== false);
}

/**
 * The migrations a `PROJECTED_CHAIN_VALIDATION_FAILED` refusal names, from its conflicts: the
 * pending migration each conflict is about, by version and label, once each, in the server's order.
 */
export function failingMigrations(conflicts: readonly Conflict[]): string[] {
  const names: string[] = [];
  for (const conflict of conflicts) {
    const pending = conflict.pending_migration;
    const name =
      [pending?.version, pending?.label].filter(Boolean).join(" ") ||
      conflict.incoming_migration?.label ||
      null;
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}
