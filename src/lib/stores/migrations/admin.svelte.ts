import type {
  MigrationDiagnosticsResponse,
  MigrationEventResponse,
  MigrationForceAuditResponse,
  MigrationNotificationCancelRequest,
  MigrationNotificationDeadLetterRequest,
  MigrationNotificationDispatchRequest,
  MigrationNotificationResponse,
  MigrationNotificationRetryRequest,
  MigrationPaginatedList,
  MigrationRetentionRequest,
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

export function createMigrationAdminState(ctx: MigrationStateContext) {
  let disposed = false,
    blocker: MigrationBackendBlocker | null = null;
  const guard = new MigrationIdempotentSubmitGuard();
  const forceAudits =
      createMigrationAsyncState<MigrationPaginatedList<MigrationForceAuditResponse>>(null),
    events = createMigrationAsyncState<MigrationPaginatedList<MigrationEventResponse>>(null),
    notifications =
      createMigrationAsyncState<MigrationPaginatedList<MigrationNotificationResponse>>(null),
    diagnostics = createMigrationAsyncState<MigrationDiagnosticsResponse>(null);
  async function loadForceAudits(params: Record<string, unknown> = {}) {
    await load(forceAudits, () => ctx.api.listForceAudits(ctx.connectionId, params, null));
  }
  async function loadEvents(params: Record<string, unknown> = {}) {
    await load(events, () => ctx.api.listEvents(ctx.connectionId, params, null));
  }
  async function loadNotifications(params: Record<string, unknown> = {}) {
    await load(notifications, () => ctx.api.listNotifications(ctx.connectionId, params, null));
  }
  async function loadDiagnostics() {
    await load(diagnostics, () => ctx.api.diagnostics(ctx.connectionId, null));
  }
  async function updateForceAuditRetention(auditId: string, body: MigrationRetentionRequest) {
    return mutate(`audit:${auditId}`, (key) =>
      ctx.api.updateForceAuditRetention(
        ctx.connectionId,
        auditId,
        { ...body, idempotency_key: key },
        null
      )
    );
  }
  async function updateEventRetention(eventId: string, body: MigrationRetentionRequest) {
    return mutate(`event:${eventId}`, (key) =>
      ctx.api.updateEventRetention(
        ctx.connectionId,
        eventId,
        { ...body, idempotency_key: key },
        null
      )
    );
  }
  async function dispatchNotifications(body: MigrationNotificationDispatchRequest = {}) {
    return mutate("dispatch", () => ctx.api.dispatchNotifications(ctx.connectionId, body, null));
  }
  async function retryNotification(
    id: string,
    body: Omit<MigrationNotificationRetryRequest, "idempotency_key">
  ) {
    return mutate(`retry:${id}`, (key) =>
      ctx.api.retryNotification(ctx.connectionId, id, { ...body, idempotency_key: key }, null)
    );
  }
  async function deadLetterNotification(
    id: string,
    body: Omit<MigrationNotificationDeadLetterRequest, "idempotency_key">
  ) {
    return mutate(`dead:${id}`, (key) =>
      ctx.api.deadLetterNotification(ctx.connectionId, id, { ...body, idempotency_key: key }, null)
    );
  }
  async function cancelNotification(
    id: string,
    body: Omit<MigrationNotificationCancelRequest, "idempotency_key">
  ) {
    return mutate(`cancel:${id}`, (key) =>
      ctx.api.cancelNotification(ctx.connectionId, id, { ...body, idempotency_key: key }, null)
    );
  }
  async function load<T>(
    state: ReturnType<typeof createMigrationAsyncState<T>>,
    call: () => Promise<import("$lib/api/types").ApiResult<T>>
  ) {
    state.status = "loading";
    const r = await call();
    if (isApiFailure(r)) {
      state.error = migrationFailure(ctx, r);
      state.status = "error";
      return;
    }
    state.data = r.data;
    state.status =
      Array.isArray((r.data as { items?: unknown[] }).items) &&
      (r.data as { items: unknown[] }).items.length === 0
        ? "empty"
        : "success";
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
  function validateRetention(days: number) {
    return Number.isInteger(days) && days >= 1;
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
    forceAudits,
    events,
    notifications,
    diagnostics,
    loadForceAudits,
    loadEvents,
    loadNotifications,
    loadDiagnostics,
    updateForceAuditRetention,
    updateEventRetention,
    dispatchNotifications,
    retryNotification,
    deadLetterNotification,
    cancelNotification,
    validateRetention,
    dispose,
  };
}
