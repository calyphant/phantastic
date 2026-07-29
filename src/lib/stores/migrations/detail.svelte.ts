import type {
  ExportMigrationResponse,
  MigrationConflictDiffResponse,
  MigrationExplainConflictsResponse,
  MigrationResponse,
  MigrationSuggestRenameResolutionResponse,
  ResolveMigrationResponse,
  MigrationConflictStrategy,
  MigrationSplitResponse,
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
import { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";

export type MigrationDetailTab = "overview" | "sql" | "conflicts" | "approvals" | "events";

export function createMigrationDetailState(ctx: MigrationStateContext) {
  let disposed = false;
  const abort = createAbortScope();
  let migrationId: string | null = null;
  let selectedTab: MigrationDetailTab = "overview";
  let notFound = false;
  let blocker: MigrationBackendBlocker | null = null;
  const guard = new MigrationIdempotentSubmitGuard();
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
  async function resolveConflict(
    strategy: MigrationConflictStrategy,
    rename_suggestion_index?: number
  ): Promise<ResolveMigrationResponse | null> {
    if (!migrationId) return null;
    const result = await ctx.api.resolve(
      ctx.connectionId,
      migrationId,
      { strategy, rename_suggestion_index },
      await migrationToken(ctx)
    );
    if (isApiFailure(result)) {
      blocker = migrationBlocker(ctx, result);
      return null;
    }
    blocker = null;
    await refresh();
    return result.data;
  }

  async function splitConflict(
    groups: Array<{ label: string; statement_indexes: number[] }>
  ): Promise<MigrationSplitResponse | null> {
    if (!migrationId) return null;
    const attempt = guard.begin(`split:${migrationId}`, `split:${migrationId}`);
    if (!attempt) return null;
    const result = await ctx.api.split(
      ctx.connectionId,
      migrationId,
      { groups, idempotency_key: attempt.idempotencyKey },
      await migrationToken(ctx)
    );
    if (isApiFailure(result)) {
      blocker = migrationBlocker(ctx, result);
      guard.failForRetry(attempt);
      return null;
    }
    guard.succeed(attempt);
    blocker = null;
    await refresh();
    return result.data;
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
    get blocker() {
      return blocker;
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
    resolveConflict,
    splitConflict,
    suggestRenameResolution,
    clear,
    dispose,
  };
}
