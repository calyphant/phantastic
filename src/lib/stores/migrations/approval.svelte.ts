import type {
  MigrationApprovalCancelRequest,
  MigrationApprovalCommentRequest,
  MigrationApprovalRequest,
  MigrationApprovalRequestResponse,
  MigrationApprovalReviewRequest,
  MigrationApprovalStatusResponse,
  MigrationPaginatedList,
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

export function createMigrationApprovalState(ctx: MigrationStateContext) {
  let disposed = false,
    poll: ReturnType<typeof setInterval> | null = null,
    blocker: MigrationBackendBlocker | null = null;
  const guard = new MigrationIdempotentSubmitGuard();
  const queue =
      createMigrationAsyncState<MigrationPaginatedList<MigrationApprovalRequestResponse>>(null),
    status = createMigrationAsyncState<MigrationApprovalStatusResponse>(null),
    comments =
      createMigrationAsyncState<
        MigrationPaginatedList<import("$lib/api/types").MigrationApprovalCommentResponse>
      >(null);
  async function loadQueue(params: Record<string, unknown> = {}) {
    queue.status = "loading";
    const r = await ctx.api.listConnectionApprovalRequests(ctx.connectionId, params, null);
    if (isApiFailure(r)) {
      queue.error = migrationFailure(ctx, r);
      queue.status = "error";
      return;
    }
    queue.data = r.data;
    queue.status = r.data.items.length ? "success" : "empty";
  }
  async function loadStatus(migrationId: string) {
    status.status = "loading";
    const r = await ctx.api.approvalStatus(ctx.connectionId, migrationId, null);
    if (isApiFailure(r)) {
      status.error = migrationFailure(ctx, r);
      status.status = "error";
      return;
    }
    status.data = r.data;
    status.status = "success";
  }
  async function loadComments(migrationId: string, params: Record<string, unknown> = {}) {
    comments.status = "loading";
    const r = await ctx.api.listApprovalComments(ctx.connectionId, migrationId, params, null);
    if (isApiFailure(r)) {
      comments.error = migrationFailure(ctx, r);
      comments.status = "error";
      return;
    }
    comments.data = r.data;
    comments.status = r.data.items.length ? "success" : "empty";
  }
  async function request(
    migrationId: string,
    body: Omit<MigrationApprovalRequest, "idempotency_key">
  ) {
    return mutate(`request:${migrationId}`, (key) =>
      ctx.api.createApprovalRequest(
        ctx.connectionId,
        migrationId,
        { ...body, idempotency_key: key },
        null
      )
    );
  }
  async function review(
    migrationId: string,
    body: Omit<MigrationApprovalReviewRequest, "idempotency_key">
  ) {
    return mutate(`review:${migrationId}`, (key) =>
      ctx.api.reviewApproval(ctx.connectionId, migrationId, { ...body, idempotency_key: key }, null)
    );
  }
  async function cancel(
    migrationId: string,
    body: Omit<MigrationApprovalCancelRequest, "idempotency_key">
  ) {
    return mutate(`cancel:${migrationId}`, (key) =>
      ctx.api.cancelApproval(ctx.connectionId, migrationId, { ...body, idempotency_key: key }, null)
    );
  }
  async function comment(
    migrationId: string,
    body: Omit<MigrationApprovalCommentRequest, "idempotency_key">
  ) {
    return mutate(`comment:${migrationId}`, (key) =>
      ctx.api.addApprovalComment(
        ctx.connectionId,
        migrationId,
        { ...body, idempotency_key: key },
        null
      )
    );
  }
  function startStatusPolling(migrationId: string, intervalMs = 2500) {
    stopStatusPolling();
    poll = setInterval(() => {
      void loadStatus(migrationId);
      if (status.data && status.data.status !== "pending") stopStatusPolling();
    }, intervalMs);
  }
  function stopStatusPolling() {
    if (poll) clearInterval(poll);
    poll = null;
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
    return r.data;
  }
  function dispose() {
    disposed = true;
    stopStatusPolling();
  }
  return {
    get disposed() {
      return disposed;
    },
    get blocker() {
      return blocker;
    },
    queue,
    status,
    comments,
    loadQueue,
    loadStatus,
    loadComments,
    request,
    review,
    cancel,
    comment,
    startStatusPolling,
    stopStatusPolling,
    dispose,
  };
}
