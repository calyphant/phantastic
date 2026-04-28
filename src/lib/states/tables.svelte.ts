/**
 * src/lib/states/tables.svelte.ts
 *
 * Row-level locks, bulk selection state, and active import session tracking.
 * Invalidated by WS `row_lock_claimed` and `row_lock_released` events.
 *
 * This state is intentionally minimal — row data itself lives in components
 * via +page.ts loads or local reactive state. This file only manages the
 * collaborative editing concerns that cross component boundaries.
 */

import type { RowLock } from "$lib/api/types.js";
import { SvelteSet } from "svelte/reactivity";

// ─── Lock registry ────────────────────────────────────────────────────────────
// Keyed by "tableName:pkValue" — the same format as entity_id on WS events.

type LockEntry = RowLock & { pk_value: string };

export const tablesState = $state({
  /** Active row locks for the current table, keyed by tableName. */
  locks: {} as Record<string, LockEntry[]>,

  /** PKs currently selected for bulk operations. */
  bulkSelection: new SvelteSet<unknown>(),

  /** Active import session, if one is in progress. */
  importSession: null as {
    sessionId: string;
    tableName: string;
    totalExpected: number;
    chunksSubmitted: number;
    rowsInserted: number;
  } | null,

  // ── Lock management ────────────────────────────────────────────────────

  setLocks(tableName: string, locks: LockEntry[]): void {
    tablesState.locks = { ...tablesState.locks, [tableName]: locks };
  },

  /**
   * Mark a specific row as locked (from WS `row_lock_claimed` event).
   * entity_id format: "tableName:pkValue"
   */
  claimLock(entityId: string, holder: RowLock): void {
    const [tableName, pkValue] = entityId.split(":") as [string, string];
    if (!tableName || !pkValue) return;
    const existing = tablesState.locks[tableName] ?? [];
    const filtered = existing.filter((l) => l.pk_value !== pkValue);
    tablesState.locks = {
      ...tablesState.locks,
      [tableName]: [...filtered, { ...holder, pk_value: pkValue }],
    };
  },

  /**
   * Remove a row lock (from WS `row_lock_released` event).
   * entity_id format: "tableName:pkValue"
   */
  releaseLock(entityId: string): void {
    const [tableName, pkValue] = entityId.split(":") as [string, string];
    if (!tableName || !pkValue) return;
    const existing = tablesState.locks[tableName] ?? [];
    tablesState.locks = {
      ...tablesState.locks,
      [tableName]: existing.filter((l) => l.pk_value !== pkValue),
    };
  },

  isRowLocked(tableName: string, pkValue: unknown): boolean {
    return (tablesState.locks[tableName] ?? []).some(
      (l) => String(l.pk_value) === String(pkValue),
    );
  },

  getLockHolder(tableName: string, pkValue: unknown): RowLock | null {
    return (
      (tablesState.locks[tableName] ?? []).find(
        (l) => String(l.pk_value) === String(pkValue),
      ) ?? null
    );
  },

  /**
   * Refresh lock list from API for a specific table.
   * Called by presence.svelte.ts on `row_lock_claimed` / `row_lock_released` events.
   */
  async invalidateLocks(
    entityId: string | null,
    token?: string,
    connectionId?: string,
  ): Promise<void> {
    if (!entityId) return;
    const [tableName] = entityId.split(":") as [string, string];
    if (!tableName || !token || !connectionId) return;

    const { tables } = await import("$lib/api/index.js");
    const result = await tables.getTableLocks(connectionId, tableName, { token });
    if (result.ok) {
      tablesState.setLocks(tableName, result.data.locks);
    }
  },

  // ── Bulk selection ─────────────────────────────────────────────────────

  toggleBulkSelect(pkValue: unknown): void {
    const s = new SvelteSet(tablesState.bulkSelection);
    if (s.has(pkValue)) {
      s.delete(pkValue);
    } else {
      s.add(pkValue);
    }
    tablesState.bulkSelection = s;
  },

  clearBulkSelection(): void {
    tablesState.bulkSelection = new SvelteSet();
  },

  // ── Import session ─────────────────────────────────────────────────────

  startImport(sessionId: string, tableName: string, totalExpected: number): void {
    tablesState.importSession = {
      sessionId,
      tableName,
      totalExpected,
      chunksSubmitted: 0,
      rowsInserted: 0,
    };
  },

  recordChunk(rowsInserted: number): void {
    if (!tablesState.importSession) return;
    tablesState.importSession.chunksSubmitted += 1;
    tablesState.importSession.rowsInserted += rowsInserted;
  },

  clearImport(): void {
    tablesState.importSession = null;
  },
});
