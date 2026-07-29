import type {
  MigrationEnvironmentListResponse,
  MigrationPromotionApplyRequest,
  MigrationPromotionBundleResponse,
  MigrationPromotionDriftCheckRequest,
  MigrationPromotionImportRequest,
  MigrationPromotionRunRequest,
  MigrationPromotionRunResponse,
} from "$lib/api/types";
import {
  createMigrationAsyncState,
  isApiFailure,
  migrationBlocker,
  migrationFailure,
  type MigrationBackendBlocker,
  type MigrationStateContext,
} from "./context";
import { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";

export function createMigrationPromotionState(ctx: MigrationStateContext) {
  let disposed = false,
    blocker: MigrationBackendBlocker | null = null,
    activeRunId: string | null = null;
  const guard = new MigrationIdempotentSubmitGuard();
  const environments = createMigrationAsyncState<MigrationEnvironmentListResponse>(null),
    run = createMigrationAsyncState<MigrationPromotionRunResponse>(null),
    bundle = createMigrationAsyncState<MigrationPromotionBundleResponse>(null);
  async function loadEnvironments() {
    environments.status = "loading";
    const r = await ctx.api.listEnvironments(null);
    if (isApiFailure(r)) {
      environments.error = migrationFailure(ctx, r);
      environments.status = "error";
      return;
    }
    environments.data = r.data;
    environments.status = r.data.items.length ? "success" : "empty";
  }
  async function createRun(sourceSeriesId: string, body: MigrationPromotionRunRequest) {
    const r = await ctx.api.createPromotionRun(ctx.connectionId, sourceSeriesId, body, null);
    return acceptRun(r);
  }
  async function reloadRun(promotionRunId = activeRunId) {
    if (!promotionRunId) return;
    const r = await ctx.api.getPromotionRun(promotionRunId, null);
    acceptRun(r);
  }
  async function driftCheck(body: MigrationPromotionDriftCheckRequest = {}) {
    if (activeRunId)
      await mutate(`drift:${activeRunId}`, (_key) =>
        ctx.api.runDriftCheck(activeRunId!, body, null)
      );
  }
  async function importRun(body: MigrationPromotionImportRequest = {}) {
    if (activeRunId)
      await mutate(`import:${activeRunId}`, (_key) =>
        ctx.api.importPromotionRun(activeRunId!, body, null)
      );
  }
  async function applyRun(body: MigrationPromotionApplyRequest = {}) {
    if (activeRunId)
      await mutate(`apply:${activeRunId}`, (key) =>
        ctx.api.applyPromotionRun(activeRunId!, { ...body, idempotency_key: key }, null)
      );
  }
  async function cancelRun() {
    if (activeRunId)
      await mutate(`cancel:${activeRunId}`, () => ctx.api.cancelPromotionRun(activeRunId!, null));
  }
  async function loadBundle(promotionRunId = activeRunId) {
    if (!promotionRunId) return;
    bundle.status = "loading";
    const r = await ctx.api.getPromotionBundle(promotionRunId, null);
    if (isApiFailure(r)) {
      bundle.error = migrationFailure(ctx, r);
      bundle.status = "error";
      return;
    }
    bundle.data = r.data;
    bundle.status = "success";
  }
  function acceptRun(result: import("$lib/api/types").ApiResult<MigrationPromotionRunResponse>) {
    if (isApiFailure(result)) {
      blocker = migrationBlocker(ctx, result);
      run.error = migrationFailure(ctx, result);
      run.status = "error";
      return null;
    }
    run.data = result.data;
    activeRunId = result.data.id;
    run.status = "success";
    return result.data;
  }
  async function mutate<T>(
    scope: string,
    call: (key: string) => Promise<import("$lib/api/types").ApiResult<T>>
  ) {
    const a = guard.begin(scope, scope);
    if (!a) return null;
    const r = await call(a.idempotencyKey);
    if (isApiFailure(r)) {
      blocker = migrationBlocker(ctx, r);
      guard.failForRetry(a);
      return null;
    }
    guard.succeed(a);
    if (activeRunId) await reloadRun(activeRunId);
    return r.data;
  }
  function dispose() {
    disposed = true;
  }
  return {
    get disposed() {
      return disposed;
    },
    get activeRunId() {
      return activeRunId;
    },
    get blocker() {
      return blocker;
    },
    environments,
    run,
    bundle,
    loadEnvironments,
    createRun,
    reloadRun,
    driftCheck,
    importRun,
    applyRun,
    cancelRun,
    loadBundle,
    dispose,
  };
}
