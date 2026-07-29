import type {
  ApplyAllMigrationsRequest,
  ApplyMigrationRequest,
  MigrationResponse,
} from "$lib/api/types";
import {
  isApiFailure,
  migrationBlocker,
  migrationToken,
  type MigrationBackendBlocker,
  type MigrationStateContext,
} from "./context";
import { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";

export type MigrationApplyFlowAction = "apply" | "apply-all" | "rollback" | "delete";

export function createMigrationApplyFlowState(
  ctx: MigrationStateContext,
  refresh: () => Promise<void>
) {
  let disposed = false,
    pendingAction: MigrationApplyFlowAction | null = null,
    blocker: MigrationBackendBlocker | null = null,
    unknownOutcomeRefreshRequired = false;
  let confirmationToken = "",
    backupId = "",
    forceReason = "";
  const guard = new MigrationIdempotentSubmitGuard();

  async function apply(
    migrationId: string,
    body: Omit<
      ApplyMigrationRequest,
      "idempotency_key" | "confirm_token" | "backup_id" | "force_reason"
    > = {}
  ): Promise<MigrationResponse | null> {
    return mutate("apply", `apply:${migrationId}`, (key) =>
      ctx.api.apply(
        ctx.connectionId,
        migrationId,
        {
          ...body,
          idempotency_key: key,
          confirm_token: confirmationToken || undefined,
          backup_id: backupId || undefined,
          force_reason: forceReason || undefined,
        },
        null
      )
    );
  }
  async function applyAll(
    body: Omit<ApplyAllMigrationsRequest, "idempotency_key"> = {}
  ): Promise<MigrationResponse[] | null> {
    return mutate("apply-all", "apply-all", (key) =>
      ctx.api.applyAll(ctx.connectionId, { ...body, idempotency_key: key }, null)
    );
  }
  async function rollback(migrationId: string): Promise<MigrationResponse | null> {
    return mutate("rollback", `rollback:${migrationId}`, () =>
      ctx.api.rollback(ctx.connectionId, migrationId, null)
    );
  }
  async function deleteMigration(migrationId: string): Promise<void> {
    await mutate("delete", `delete:${migrationId}`, () =>
      ctx.api.delete(ctx.connectionId, migrationId, null)
    );
  }

  async function mutate<T>(
    action: MigrationApplyFlowAction,
    scope: string,
    call: (key: string) => Promise<import("$lib/api/types").ApiResult<T>>
  ): Promise<T | null> {
    const attempt = guard.begin(scope, `${action}:${Date.now()}`);
    if (!attempt) return null;
    pendingAction = action;
    blocker = null;
    const result = await call(attempt.idempotencyKey);
    if (disposed) return null;
    if (isApiFailure(result)) {
      blocker = migrationBlocker(ctx, result);
      guard.failForRetry(attempt);
      unknownOutcomeRefreshRequired =
        result.meta.status >= 500 || blocker.type === "stale_idempotency_key";
      return null;
    }
    guard.succeed(attempt);
    pendingAction = null;
    await refresh();
    return result.data;
  }
  function validateForceReason(): boolean {
    return forceReason.trim().length >= 10;
  }
  function reset(): void {
    pendingAction = null;
    blocker = null;
    unknownOutcomeRefreshRequired = false;
    confirmationToken = "";
    backupId = "";
    forceReason = "";
  }
  function dispose(): void {
    disposed = true;
    reset();
  }
  void migrationToken;
  return {
    get disposed() {
      return disposed;
    },
    get pendingAction() {
      return pendingAction;
    },
    get blocker() {
      return blocker;
    },
    get unknownOutcomeRefreshRequired() {
      return unknownOutcomeRefreshRequired;
    },
    get confirmationToken() {
      return confirmationToken;
    },
    set confirmationToken(v: string) {
      confirmationToken = v;
    },
    get backupId() {
      return backupId;
    },
    set backupId(v: string) {
      backupId = v;
    },
    get forceReason() {
      return forceReason;
    },
    set forceReason(v: string) {
      forceReason = v;
    },
    validateForceReason,
    apply,
    applyAll,
    rollback,
    deleteMigration,
    reset,
    dispose,
  };
}
