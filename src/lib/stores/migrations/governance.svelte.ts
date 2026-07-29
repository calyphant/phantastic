import type {
  GetGovernancePolicyParams,
  MigrationApplyWindowDeleteRequest,
  MigrationApplyWindowPatchRequest,
  MigrationApplyWindowRequest,
  MigrationApplyWindowResponse,
  MigrationGovernancePolicyRequest,
  MigrationPaginatedList,
  UpdateGovernancePolicyParams,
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

export function createMigrationGovernanceState(ctx: MigrationStateContext) {
  let disposed = false,
    blocker: MigrationBackendBlocker | null = null;
  const guard = new MigrationIdempotentSubmitGuard();
  const policy =
      createMigrationAsyncState<import("$lib/api/types").MigrationGovernancePolicyGetResponse>(
        null
      ),
    windows = createMigrationAsyncState<MigrationPaginatedList<MigrationApplyWindowResponse>>(null);
  async function loadPolicy(params: GetGovernancePolicyParams = {}) {
    policy.status = "loading";
    const r = await ctx.api.getGovernancePolicy(ctx.connectionId, params, null);
    if (isApiFailure(r)) {
      policy.error = migrationFailure(ctx, r);
      policy.status = "error";
      return;
    }
    policy.data = r.data;
    policy.status = "success";
  }
  async function updatePolicy(
    body: MigrationGovernancePolicyRequest,
    params: UpdateGovernancePolicyParams = {}
  ) {
    return mutate("policy", (key) =>
      ctx.api.updateGovernancePolicy(
        ctx.connectionId,
        { ...body, idempotency_key: key },
        params,
        null
      )
    );
  }
  async function loadWindows(params: Record<string, unknown> = {}) {
    windows.status = "loading";
    const r = await ctx.api.listApplyWindows(ctx.connectionId, params, null);
    if (isApiFailure(r)) {
      windows.error = migrationFailure(ctx, r);
      windows.status = "error";
      return;
    }
    windows.data = r.data;
    windows.status = r.data.items.length ? "success" : "empty";
  }
  async function createWindow(body: MigrationApplyWindowRequest) {
    return mutate("create-window", (key) =>
      ctx.api.createApplyWindow(ctx.connectionId, { ...body, idempotency_key: key }, null)
    );
  }
  async function updateWindow(windowId: string, body: MigrationApplyWindowPatchRequest) {
    return mutate(`update-window:${windowId}`, (key) =>
      ctx.api.updateApplyWindow(ctx.connectionId, windowId, { ...body, idempotency_key: key }, null)
    );
  }
  async function deleteWindow(
    windowId: string,
    body: Omit<MigrationApplyWindowDeleteRequest, "idempotency_key">
  ) {
    return mutate(`delete-window:${windowId}`, (key) =>
      ctx.api.deleteApplyWindow(ctx.connectionId, windowId, { ...body, idempotency_key: key }, null)
    );
  }
  function validateWindowTimezone(timezone: string) {
    return timezone.includes("/") || timezone === "UTC";
  }
  function validateRiskLevels(levels: readonly string[]) {
    return levels.length > 0 && levels.every(Boolean);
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
    await Promise.all([loadPolicy(), loadWindows()]);
    return r.data;
  }
  function dispose() {
    disposed = true;
  }
  return {
    get disposed() {
      return disposed;
    },
    get blocker() {
      return blocker;
    },
    policy,
    windows,
    loadPolicy,
    updatePolicy,
    loadWindows,
    createWindow,
    updateWindow,
    deleteWindow,
    validateWindowTimezone,
    validateRiskLevels,
    dispose,
  };
}
