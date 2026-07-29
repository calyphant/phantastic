import type {
  MigrationApplyStatusResponse,
  MigrationConflictsResponse,
  MigrationResponse,
  ListMigrationsParams,
} from "$lib/api/types";
import {
  createAbortScope,
  createMigrationAsyncState,
  isApiFailure,
  migrationBlocker,
  migrationFailure,
  migrationToken,
  type MigrationBackendBlocker,
  type MigrationStateContext,
} from "./context";

export type MigrationTimelineEmptyReason = "none" | "filtered" | "table";

export function createMigrationTimelineState(ctx: MigrationStateContext) {
  let disposed = false;
  let poll: ReturnType<typeof setInterval> | null = null;
  const abort = createAbortScope();
  const listState = createMigrationAsyncState<MigrationResponse[]>([]);
  const conflictsState = createMigrationAsyncState<MigrationConflictsResponse>(null);
  const applyStatusState = createMigrationAsyncState<MigrationApplyStatusResponse>(null);
  let filters: ListMigrationsParams = {};
  let selectedMigrationId: string | null = null;
  let blocker: MigrationBackendBlocker | null = null;

  async function load(nextFilters: ListMigrationsParams = filters): Promise<void> {
    if (disposed) return;
    abort.next();
    filters = { ...nextFilters };
    listState.status = "loading";
    listState.error = null;
    const result = await ctx.api.list(ctx.connectionId, filters, await migrationToken(ctx));
    if (disposed) return;
    if (isApiFailure(result)) {
      listState.error = migrationFailure(ctx, result);
      listState.status = "error";
      return;
    }
    listState.data = result.data;
    listState.status = result.data.length === 0 ? "empty" : "success";
  }

  async function refresh(): Promise<void> {
    await load(filters);
  }

  async function loadConflicts(): Promise<void> {
    conflictsState.status = "loading";
    conflictsState.error = null;
    const result = await ctx.api.conflicts(ctx.connectionId, await migrationToken(ctx));
    if (isApiFailure(result)) {
      conflictsState.error = migrationFailure(ctx, result);
      conflictsState.status = "error";
      blocker = migrationBlocker(ctx, result);
      return;
    }
    conflictsState.data = result.data;
    conflictsState.status = "success";
  }

  async function loadApplyStatus(): Promise<void> {
    applyStatusState.status = "loading";
    applyStatusState.error = null;
    const result = await ctx.api.applyStatus(ctx.connectionId, await migrationToken(ctx));
    if (isApiFailure(result)) {
      applyStatusState.error = migrationFailure(ctx, result);
      applyStatusState.status = "error";
      return;
    }
    applyStatusState.data = result.data;
    applyStatusState.status = result.data.applying ? "blocked" : "success";
  }

  function startApplyStatusPolling(intervalMs = 2500): void {
    stopApplyStatusPolling();
    void loadApplyStatus();
    poll = setInterval(() => void loadApplyStatus(), intervalMs);
  }

  function stopApplyStatusPolling(): void {
    if (poll) clearInterval(poll);
    poll = null;
  }

  function replaceMigration(migration: MigrationResponse): void {
    listState.data = (listState.data ?? []).map((item) =>
      item.id === migration.id ? migration : item
    );
  }

  function removeMigration(migrationId: string): void {
    listState.data = (listState.data ?? []).filter((item) => item.id !== migrationId);
  }

  function emptyReason(): MigrationTimelineEmptyReason {
    if ((listState.data ?? []).length > 0) return "none";
    if (filters.table_name) return "table";
    return Object.keys(filters).length > 0 ? "filtered" : "none";
  }

  function dispose(): void {
    disposed = true;
    stopApplyStatusPolling();
    abort.abort();
  }

  return {
    get disposed() {
      return disposed;
    },
    get list() {
      return listState;
    },
    get conflicts() {
      return conflictsState;
    },
    get applyStatus() {
      return applyStatusState;
    },
    get filters() {
      return filters;
    },
    get selectedMigrationId() {
      return selectedMigrationId;
    },
    set selectedMigrationId(value: string | null) {
      selectedMigrationId = value;
    },
    get blocker() {
      return blocker;
    },
    get emptyReason() {
      return emptyReason();
    },
    load,
    refresh,
    loadConflicts,
    loadApplyStatus,
    startApplyStatusPolling,
    stopApplyStatusPolling,
    replaceMigration,
    removeMigration,
    dispose,
  };
}
