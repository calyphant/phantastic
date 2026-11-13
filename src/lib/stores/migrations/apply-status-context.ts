import { getContext, setContext } from "svelte";
import type { MigrationApplyStatusResponse } from "#lib/api/types.ts";
import type { MigrationEventRefreshDispatcher } from "./event-refresh-dispatcher.svelte";

// One poller + one WS-event dispatcher per migrations sub-tree. The layout
// owns both and exposes them here so the timeline page (and any future
// migrations child) can read the same signal instead of standing up its own.
export interface MigrationApplyStatusContext {
  /** Latest response from the poller, or null before the first fetch lands. Reactive. */
  readonly status: MigrationApplyStatusResponse | null;
  /**
   * Trigger a one-off apply-status fetch — used by mutation callers right after
   * a POST that could flip `applying`. The layout's WS-event subscription calls
   * this internally on `migration_applied` / `migration_apply_failed`; consumers
   * do not need to re-register.
   */
  refresh(): void;
  /** Shared workspace-event dispatcher. Register domain targets against this instance. */
  readonly dispatcher: MigrationEventRefreshDispatcher;
}

const KEY = Symbol("migration-apply-status-context");

export function setMigrationApplyStatusContext(ctx: MigrationApplyStatusContext): void {
  setContext(KEY, ctx);
}

export function getMigrationApplyStatusContext(): MigrationApplyStatusContext {
  const ctx = getContext<MigrationApplyStatusContext | undefined>(KEY);
  if (!ctx) {
    throw new Error(
      "MigrationApplyStatusContext not found — must be used inside the migrations layout."
    );
  }
  return ctx;
}
