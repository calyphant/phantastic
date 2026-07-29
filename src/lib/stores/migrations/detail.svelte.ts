import type {
  ExportMigrationResponse,
  MigrationConflictDiffResponse,
  MigrationExplainConflictsResponse,
  MigrationResponse,
  MigrationSuggestRenameResolutionResponse,
} from "$lib/api/types";
import {
  createAbortScope,
  createMigrationAsyncState,
  isApiFailure,
  migrationFailure,
  migrationToken,
  type MigrationStateContext,
} from "./context";

export type MigrationDetailTab = "overview" | "sql" | "conflicts" | "approvals" | "events";

export function createMigrationDetailState(ctx: MigrationStateContext) {
  let disposed = false;
  const abort = createAbortScope();
  let migrationId: string | null = null;
  let selectedTab: MigrationDetailTab = "overview";
  let notFound = false;
  const detail = createMigrationAsyncState<MigrationResponse>(null);
  const exported = createMigrationAsyncState<ExportMigrationResponse>(null);
  const conflictDiff = createMigrationAsyncState<MigrationConflictDiffResponse>(null);
  const explanation = createMigrationAsyncState<MigrationExplainConflictsResponse>(null);
  const renameSuggestions =
    createMigrationAsyncState<MigrationSuggestRenameResolutionResponse>(null);

  async function load(nextMigrationId: string): Promise<void> {
    migrationId = nextMigrationId;
    notFound = false;
    abort.next();
    detail.status = "loading";
    detail.error = null;
    const result = await ctx.api.get(ctx.connectionId, nextMigrationId, await migrationToken(ctx));
    if (disposed || migrationId !== nextMigrationId) return;
    if (isApiFailure(result)) {
      detail.error = migrationFailure(ctx, result);
      notFound = detail.error.type === "not_found" || detail.error.type === "migration_not_found";
      detail.status = notFound ? "empty" : "error";
      return;
    }
    detail.data = result.data;
    detail.status = "success";
  }

  async function refresh(): Promise<void> {
    if (migrationId) await load(migrationId);
  }
  async function exportSql(): Promise<void> {
    if (migrationId)
      await run(exported, () => ctx.api.export(ctx.connectionId, migrationId!, null));
  }
  async function loadConflictDiff(schema_name?: string): Promise<void> {
    if (migrationId)
      await run(conflictDiff, () =>
        ctx.api.conflictDiff(ctx.connectionId, migrationId!, { schema_name }, null)
      );
  }
  async function explainConflicts(use_thinking_model = false): Promise<void> {
    if (migrationId)
      await run(explanation, () =>
        ctx.api.explainConflicts(ctx.connectionId, migrationId!, { use_thinking_model }, null)
      );
  }
  async function suggestRenameResolution(): Promise<void> {
    if (migrationId)
      await run(renameSuggestions, () =>
        ctx.api.suggestRenameResolution(ctx.connectionId, migrationId!, {}, null)
      );
  }

  async function run<T>(
    state: ReturnType<typeof createMigrationAsyncState<T>>,
    call: () => Promise<import("$lib/api/types").ApiResult<T>>
  ): Promise<void> {
    state.status = "loading";
    state.error = null;
    const result = await call();
    if (disposed) return;
    if (isApiFailure(result)) {
      state.error = migrationFailure(ctx, result);
      state.status = "error";
      return;
    }
    state.data = result.data;
    state.status = "success";
  }

  function clear(): void {
    migrationId = null;
    notFound = false;
    detail.data = null;
    detail.status = "idle";
    abort.abort();
  }
  function dispose(): void {
    disposed = true;
    clear();
  }

  return {
    get disposed() {
      return disposed;
    },
    get migrationId() {
      return migrationId;
    },
    get selectedTab() {
      return selectedTab;
    },
    set selectedTab(tab: MigrationDetailTab) {
      selectedTab = tab;
    },
    get notFound() {
      return notFound;
    },
    detail,
    exported,
    conflictDiff,
    explanation,
    renameSuggestions,
    load,
    refresh,
    exportSql,
    loadConflictDiff,
    explainConflicts,
    suggestRenameResolution,
    clear,
    dispose,
  };
}
