import type {
  ListMigrationSeriesParams,
  MigrationSeriesCompareResponse,
  MigrationSeriesMergeRequest,
  MigrationSeriesOperationRequest,
  MigrationSeriesRequest,
  MigrationSeriesResponse,
  MigrationSeriesSimulationResponse,
  MigrationSeriesTreeResponse,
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

export function createMigrationSeriesState(ctx: MigrationStateContext) {
  let disposed = false,
    selectedSeriesId: string | null = null,
    activeSeriesId: string | null = null,
    blocker: MigrationBackendBlocker | null = null,
    lockedOperation: string | null = null,
    compareKey: string | null = null;
  const guard = new MigrationIdempotentSubmitGuard();
  const list = createMigrationAsyncState<MigrationSeriesResponse[]>([]),
    tree = createMigrationAsyncState<MigrationSeriesTreeResponse>(null),
    compare = createMigrationAsyncState<MigrationSeriesCompareResponse>(null),
    simulation = createMigrationAsyncState<MigrationSeriesSimulationResponse>(null);
  async function load(params: ListMigrationSeriesParams = {}) {
    list.status = "loading";
    const r = await ctx.api.listSeries(ctx.connectionId, params, null);
    if (isApiFailure(r)) {
      list.error = migrationFailure(ctx, r);
      list.status = "error";
      return;
    }
    list.data = r.data.items;
    activeSeriesId = r.data.items.find((s) => s.is_active)?.id ?? activeSeriesId;
    list.status = r.data.items.length ? "success" : "empty";
  }
  async function loadTree(params: ListMigrationSeriesParams = {}) {
    tree.status = "loading";
    const r = await ctx.api.getSeriesTree(ctx.connectionId, params, null);
    if (isApiFailure(r)) {
      tree.error = migrationFailure(ctx, r);
      tree.status = "error";
      return;
    }
    tree.data = r.data;
    activeSeriesId = r.data.active_series_id;
    tree.status = r.data.items.length ? "success" : "empty";
  }
  function select(seriesId: string | null) {
    selectedSeriesId = seriesId;
  }
  function selectedReadOnly() {
    const s = (list.data ?? []).find((item) => item.id === selectedSeriesId);
    return s ? s.status !== "active" : false;
  }
  async function create(body: MigrationSeriesRequest) {
    return operate("create", "create", (key) =>
      ctx.api.createSeries(ctx.connectionId, { ...body, idempotency_key: key }, null)
    );
  }
  async function update(seriesId: string, body: Partial<MigrationSeriesRequest>) {
    return operate("update", `update:${seriesId}`, (key) =>
      ctx.api.updateSeries(ctx.connectionId, seriesId, { ...body, idempotency_key: key }, null)
    );
  }
  async function activate(seriesId: string) {
    const r = await operate("activate", `activate:${seriesId}`, (key) =>
      ctx.api.activateSeries(ctx.connectionId, seriesId, key, null)
    );
    if (r) activeSeriesId = r.new_series.id;
    return r;
  }
  async function archive(seriesId: string) {
    return operate("archive", `archive:${seriesId}`, (key) =>
      ctx.api.archiveSeries(ctx.connectionId, seriesId, { idempotency_key: key }, null)
    );
  }
  async function restore(seriesId: string) {
    return operate("restore", `restore:${seriesId}`, (key) =>
      ctx.api.restoreSeries(ctx.connectionId, seriesId, { idempotency_key: key }, null)
    );
  }
  async function compareSeries(sourceSeriesId: string, targetSeriesId: string) {
    compareKey = `${sourceSeriesId}:${targetSeriesId}`;
    compare.status = "loading";
    const r = await ctx.api.compareSeries(ctx.connectionId, sourceSeriesId, targetSeriesId, null);
    if (compareKey !== `${sourceSeriesId}:${targetSeriesId}`) return;
    if (isApiFailure(r)) {
      compare.error = migrationFailure(ctx, r);
      compare.status = "error";
      return;
    }
    compare.data = r.data;
    compare.status = "success";
  }
  async function rebase(sourceSeriesId: string, body: MigrationSeriesOperationRequest) {
    return operate("rebase", `rebase:${sourceSeriesId}`, (key) =>
      ctx.api.rebaseSeries(
        ctx.connectionId,
        sourceSeriesId,
        { ...body, idempotency_key: key },
        null
      )
    );
  }
  async function merge(sourceSeriesId: string, body: MigrationSeriesMergeRequest) {
    return operate("merge", `merge:${sourceSeriesId}`, (key) =>
      ctx.api.mergeSeries(ctx.connectionId, sourceSeriesId, { ...body, idempotency_key: key }, null)
    );
  }
  async function simulate(seriesId: string) {
    simulation.status = "loading";
    const r = await ctx.api.simulateSeries(ctx.connectionId, seriesId, {}, null);
    if (isApiFailure(r)) {
      blocker = migrationBlocker(ctx, r);
      simulation.error = migrationFailure(ctx, r);
      simulation.status = "blocked";
      return;
    }
    simulation.data = r.data;
    simulation.status = "success";
  }
  async function operate<T>(
    name: string,
    scope: string,
    call: (key: string) => Promise<import("$lib/api/types").ApiResult<T>>
  ) {
    const a = guard.begin(scope, name);
    if (!a || lockedOperation) return null;
    lockedOperation = name;
    const r = await call(a.idempotencyKey);
    lockedOperation = null;
    if (isApiFailure(r)) {
      blocker = migrationBlocker(ctx, r);
      guard.failForRetry(a);
      return null;
    }
    guard.succeed(a);
    await load();
    return r.data;
  }
  function dispose() {
    disposed = true;
    lockedOperation = null;
  }
  return {
    get disposed() {
      return disposed;
    },
    get selectedSeriesId() {
      return selectedSeriesId;
    },
    get activeSeriesId() {
      return activeSeriesId;
    },
    get blocker() {
      return blocker;
    },
    get lockedOperation() {
      return lockedOperation;
    },
    list,
    tree,
    compare,
    simulation,
    select,
    selectedReadOnly,
    load,
    loadTree,
    create,
    update,
    activate,
    archive,
    restore,
    compareSeries,
    rebase,
    merge,
    simulate,
    dispose,
  };
}
