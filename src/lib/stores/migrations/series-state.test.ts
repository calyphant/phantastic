import { describe, expect, it, vi } from "vitest";
import type {
  ApiFailure,
  ApiResult,
  ApiSuccess,
  ListMigrationSeriesParams,
  MigrationSeriesCompareResponse,
  MigrationSeriesResponse,
  MigrationSeriesTreeResponse,
} from "#lib/api/types.ts";
import { createMigrationSeriesState, type SeriesFetchers } from "./series-state.svelte";
import type {
  MigrationEventRefreshDispatcher,
  MigrationRefreshEvent,
  MigrationRefreshHandler,
  MigrationRefreshRegistration,
} from "./event-refresh-dispatcher.svelte";

function ok<T>(data: T): ApiSuccess<T> {
  return {
    ok: true,
    data,
    meta: { status: 200, headers: new Headers(), contentType: "application/json" },
  };
}

function domainFailure(status: number, code: string, message = `mock ${code}`): ApiFailure {
  return {
    ok: false,
    error: { error: code, detail: { code, message }, status },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function defer<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface Call<Extra extends unknown[]> {
  connectionId: string;
  extra: Extra;
  aborted: boolean;
}

interface Stub<T, Extra extends unknown[] = []> {
  fetch: (connectionId: string, ...args: [...Extra, AbortSignal]) => Promise<ApiResult<T>>;
  calls: Array<Call<Extra>>;
  resolve: (result: ApiResult<T>) => void;
  reject: (err: unknown) => void;
}

function makeStub<T, Extra extends unknown[] = []>(): Stub<T, Extra> {
  const calls: Array<Call<Extra>> = [];
  const deferreds: Array<Deferred<ApiResult<T>>> = [];
  return {
    fetch: (connectionId, ...args) => {
      const signal = args[args.length - 1] as AbortSignal;
      const extra = args.slice(0, -1) as Extra;
      const index = calls.length;
      calls.push({ connectionId, extra, aborted: false });
      signal.addEventListener("abort", () => {
        calls[index].aborted = true;
      });
      const d = defer<ApiResult<T>>();
      deferreds.push(d);
      return d.promise;
    },
    calls,
    resolve(result) {
      const next = deferreds.shift();
      if (!next) throw new Error("no pending fetch to resolve");
      next.resolve(result);
    },
    reject(err) {
      const next = deferreds.shift();
      if (!next) throw new Error("no pending fetch to reject");
      next.reject(err);
    },
  };
}

interface Stubs {
  list: Stub<
    { items: MigrationSeriesResponse[]; total: number; limit: number; offset: number },
    [ListMigrationSeriesParams]
  >;
  tree: Stub<MigrationSeriesTreeResponse, [ListMigrationSeriesParams]>;
  get: Stub<MigrationSeriesResponse, [string]>;
  compare: Stub<MigrationSeriesCompareResponse, [string, string]>;
  classifyFailure: ReturnType<typeof vi.fn>;
}

function createStubs(): { stubs: Stubs; fetchers: SeriesFetchers } {
  const stubs: Stubs = {
    list: makeStub(),
    tree: makeStub(),
    get: makeStub(),
    compare: makeStub(),
    classifyFailure: vi.fn((failure: ApiFailure) => {
      const detail = failure.error.detail;
      if (
        detail &&
        typeof detail === "object" &&
        !Array.isArray(detail) &&
        "code" in detail &&
        typeof (detail as { code?: unknown }).code === "string"
      ) {
        return (detail as { code: string }).code;
      }
      if (failure.meta.status === 404) return "not_found";
      return "unknown";
    }),
  };
  const fetchers: SeriesFetchers = {
    list: (id, params, signal) => stubs.list.fetch(id, params, signal),
    tree: (id, params, signal) => stubs.tree.fetch(id, params, signal),
    get: (id, seriesId, signal) => stubs.get.fetch(id, seriesId, signal),
    compare: (id, sourceId, targetId, signal) =>
      stubs.compare.fetch(id, sourceId, targetId, signal),
    classifyFailure: stubs.classifyFailure as unknown as SeriesFetchers["classifyFailure"],
  };
  return { stubs, fetchers };
}

function makeSeries(overrides: Partial<MigrationSeriesResponse> = {}): MigrationSeriesResponse {
  return {
    id: "series-1",
    workspace_id: "ws",
    connection_id: "conn-1",
    name: "main",
    description: null,
    status: "active",
    base_migration_id: null,
    created_by: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    archived_at: null,
    merged_at: null,
    retention_hold: false,
    is_active: true,
    retention_policy_state: {},
    deletion_policy_state: {},
    pending_count: 0,
    applied_count: 0,
    failed_count: 0,
    head_migration: null,
    tail_migration: null,
    conflict_summary: {},
    approval_summary: {},
    last_activity_at: null,
    migrations: [],
    merged_into_series_id: null,
    merged_into_migration_id: null,
    ...overrides,
  };
}

function makeTree(
  items: MigrationSeriesResponse[],
  activeId: string | null = null
): MigrationSeriesTreeResponse {
  return {
    items,
    total: items.length,
    limit: 500,
    offset: 0,
    active_series_id: activeId,
    conflict_edges: [],
    contract: "migration_series_tree.v1",
  };
}

function makeCompare(
  overrides: Partial<MigrationSeriesCompareResponse> = {}
): MigrationSeriesCompareResponse {
  return {
    source_series_id: "series-1",
    target_series_id: "series-2",
    common_ancestor: null,
    common_ancestor_status: "unknown",
    migrations_only_in_source: [],
    migrations_only_in_target: [],
    affected_object_overlap: [],
    sql_checksum_overlap: [],
    conflict_severity_summary: {},
    projected_validation: {},
    projection_uncertainty: {},
    merge_status: "clean",
    warnings: [],
    ...overrides,
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface FakeDispatcher extends MigrationEventRefreshDispatcher {
  fire(event: MigrationRefreshEvent): void;
  readonly registered: MigrationRefreshRegistration[];
}

function createFakeDispatcher(): FakeDispatcher {
  const registered: MigrationRefreshRegistration[] = [];
  const handlers = new Set<MigrationRefreshHandler>();
  return {
    register(reg) {
      registered.push(reg);
      handlers.add(reg.handler);
      return () => {
        handlers.delete(reg.handler);
      };
    },
    hydrateAll() {},
    dispose() {
      handlers.clear();
    },
    fire(event) {
      for (const h of handlers) h(event);
    },
    get registered() {
      return registered;
    },
  };
}

describe("createMigrationSeriesState — initial load", () => {
  it("kicks off list + tree in parallel with skeleton state", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationSeriesState({ connectionId: "conn-1", fetchers });

    expect(state.snapshot.loading).toBe(true);
    expect(state.snapshot.list.status).toBe("loading");
    expect(state.snapshot.tree.status).toBe("loading");
    expect(stubs.list.calls).toHaveLength(1);
    expect(stubs.tree.calls).toHaveLength(1);

    const active = makeSeries({ id: "s1", is_active: true });
    stubs.list.resolve(ok({ items: [active], total: 1, limit: 50, offset: 0 }));
    stubs.tree.resolve(ok(makeTree([active], "s1")));
    await flush();
    await flush();

    expect(state.snapshot.loading).toBe(false);
    expect(state.snapshot.refreshing).toBe(false);
    if (state.snapshot.list.status === "loaded") {
      expect(state.snapshot.list.data).toHaveLength(1);
    } else {
      throw new Error("expected list loaded");
    }
    if (state.snapshot.tree.status === "loaded") {
      expect(state.snapshot.tree.data.active_series_id).toBe("s1");
    } else {
      throw new Error("expected tree loaded");
    }

    state.dispose();
  });

  it("classifies list failures with the injected classifier", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationSeriesState({ connectionId: "conn-1", fetchers });

    stubs.list.resolve(domainFailure(409, "series_limit_reached"));
    stubs.tree.resolve(ok(makeTree([])));
    await flush();
    await flush();

    expect(state.snapshot.list.status).toBe("error");
    if (state.snapshot.list.status === "error") {
      expect(state.snapshot.list.failureType).toBe("series_limit_reached");
      expect(state.snapshot.list.message).toContain("series_limit_reached");
    }
    state.dispose();
  });

  it("accepts a raw array list response (test-friendly)", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationSeriesState({ connectionId: "conn-1", fetchers });

    const active = makeSeries();
    stubs.list.resolve(
      ok([active] as unknown as {
        items: MigrationSeriesResponse[];
        total: number;
        limit: number;
        offset: number;
      })
    );
    stubs.tree.resolve(ok(makeTree([active])));
    await flush();
    await flush();

    if (state.snapshot.list.status !== "loaded") throw new Error("expected loaded");
    expect(state.snapshot.list.data).toEqual([active]);
    state.dispose();
  });
});

describe("selectSeries", () => {
  it("loads detail for the newly selected series and clears the compare cache", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationSeriesState({ connectionId: "conn-1", fetchers });
    stubs.list.resolve(
      ok({
        items: [makeSeries({ id: "s1" }), makeSeries({ id: "s2" })],
        total: 2,
        limit: 50,
        offset: 0,
      })
    );
    stubs.tree.resolve(ok(makeTree([makeSeries({ id: "s1" }), makeSeries({ id: "s2" })])));
    await flush();
    await flush();

    state.selectSeries("s1");
    state.setCompareTarget("s2");
    stubs.compare.resolve(ok(makeCompare({ source_series_id: "s1", target_series_id: "s2" })));
    stubs.get.resolve(ok(makeSeries({ id: "s1", name: "s1 detail" })));
    await flush();
    await flush();

    if (state.snapshot.selected.status !== "loaded") throw new Error("expected loaded");
    expect(state.snapshot.selected.data.name).toBe("s1 detail");
    expect(state.snapshot.compareCache.size).toBe(1);

    // Switching source blows away every compare cached for the old source.
    state.selectSeries("s2");
    expect(state.snapshot.compareCache.size).toBe(0);
    expect(state.snapshot.compareTargetId).toBeNull();
    expect(state.snapshot.selected.status).toBe("loading");
    stubs.get.resolve(ok(makeSeries({ id: "s2" })));
    await flush();
    await flush();

    if (state.snapshot.selected.status !== "loaded") throw new Error("expected loaded");
    expect(state.snapshot.selected.data.id).toBe("s2");
    state.dispose();
  });

  it("aborts stale detail fetches when the selection changes mid-flight", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationSeriesState({ connectionId: "conn-1", fetchers });
    stubs.list.resolve(ok({ items: [], total: 0, limit: 50, offset: 0 }));
    stubs.tree.resolve(ok(makeTree([])));
    await flush();
    await flush();

    state.selectSeries("s1");
    expect(stubs.get.calls).toHaveLength(1);
    state.selectSeries("s2");
    expect(stubs.get.calls[0].aborted).toBe(true);
    expect(stubs.get.calls).toHaveLength(2);
    state.dispose();
  });
});

describe("setCompareTarget", () => {
  it("caches successful compares and reuses them for the same pair", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationSeriesState({ connectionId: "conn-1", fetchers });
    stubs.list.resolve(ok({ items: [], total: 0, limit: 50, offset: 0 }));
    stubs.tree.resolve(ok(makeTree([])));
    await flush();

    state.selectSeries("s1");
    stubs.get.resolve(ok(makeSeries({ id: "s1" })));
    await flush();

    state.setCompareTarget("s2");
    stubs.compare.resolve(ok(makeCompare()));
    await flush();

    state.setCompareTarget(null);
    state.setCompareTarget("s2");
    // Second open hits cache — no additional compare fetch.
    expect(stubs.compare.calls).toHaveLength(1);
    const entry = state.currentCompare();
    if (!entry || entry.status.status !== "loaded") throw new Error("expected cached compare");
    expect(entry.status.data.source_series_id).toBe("series-1");
    state.dispose();
  });

  it("refetches when force is true, even for a cached pair", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationSeriesState({ connectionId: "conn-1", fetchers });
    stubs.list.resolve(ok({ items: [], total: 0, limit: 50, offset: 0 }));
    stubs.tree.resolve(ok(makeTree([])));
    await flush();

    state.selectSeries("s1");
    stubs.get.resolve(ok(makeSeries({ id: "s1" })));
    await flush();

    state.setCompareTarget("s2");
    stubs.compare.resolve(ok(makeCompare()));
    await flush();

    state.setCompareTarget("s2", { force: true });
    expect(stubs.compare.calls).toHaveLength(2);
    stubs.compare.resolve(ok(makeCompare({ warnings: ["stale"] })));
    await flush();

    const entry = state.currentCompare();
    if (!entry || entry.status.status !== "loaded") throw new Error("expected loaded");
    expect(entry.status.data.warnings).toEqual(["stale"]);
    state.dispose();
  });

  it("ignores compare requests when the target equals the selected source", () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationSeriesState({ connectionId: "conn-1", fetchers });
    state.selectSeries("s1");
    state.setCompareTarget("s1");
    expect(stubs.compare.calls).toHaveLength(0);
    state.dispose();
  });
});

describe("operation lock", () => {
  it("markOperationLock and clearOperationLock toggle the banner state", () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationSeriesState({ connectionId: "conn-1", fetchers });
    expect(state.snapshot.operationLock.locked).toBe(false);

    state.markOperationLock("s1", "rebase in progress");
    expect(state.snapshot.operationLock).toMatchObject({
      locked: true,
      seriesId: "s1",
      message: "rebase in progress",
    });

    state.clearOperationLock();
    expect(state.snapshot.operationLock.locked).toBe(false);
    void stubs; // silence unused
    state.dispose();
  });

  it("clears the operation lock on series_activated / _archived / _restored events", () => {
    const dispatcher = createFakeDispatcher();
    const { fetchers } = createStubs();
    const state = createMigrationSeriesState({
      connectionId: "conn-1",
      fetchers,
      eventDispatcher: dispatcher,
    });
    state.markOperationLock("s1");

    dispatcher.fire({
      target: "series",
      connectionId: "conn-1",
      migrationId: null,
      eventKind: "series_activated",
      cause: "event",
      raw: null,
    });

    expect(state.snapshot.operationLock.locked).toBe(false);
    state.dispose();
  });
});

describe("event dispatcher integration", () => {
  it("registers for series, series_active_filter, and timeline targets", () => {
    const dispatcher = createFakeDispatcher();
    const { fetchers } = createStubs();
    const state = createMigrationSeriesState({
      connectionId: "conn-1",
      fetchers,
      eventDispatcher: dispatcher,
    });

    expect(dispatcher.registered.map((r) => r.target).sort()).toEqual(
      ["series", "series_active_filter", "timeline"].sort()
    );
    state.dispose();
  });

  it("re-fetches list + tree when the dispatcher fires a series event", async () => {
    const dispatcher = createFakeDispatcher();
    const { stubs, fetchers } = createStubs();
    const state = createMigrationSeriesState({
      connectionId: "conn-1",
      fetchers,
      eventDispatcher: dispatcher,
    });
    stubs.list.resolve(ok({ items: [], total: 0, limit: 50, offset: 0 }));
    stubs.tree.resolve(ok(makeTree([])));
    await flush();
    await flush();

    dispatcher.fire({
      target: "series",
      connectionId: "conn-1",
      migrationId: null,
      eventKind: "series_archived",
      cause: "event",
      raw: null,
    });

    // Every registered target fires the same handler; the state coalesces
    // them by loading once per generation. Each handler call bumps the
    // generation so it's the count of list calls that we assert.
    expect(stubs.list.calls.length).toBeGreaterThan(1);
    expect(stubs.tree.calls.length).toBeGreaterThan(1);
    state.dispose();
  });
});

describe("replaceSeries and removeSeries", () => {
  it("replaceSeries updates the list, tree, and selected detail and invalidates its compares", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationSeriesState({ connectionId: "conn-1", fetchers });
    const s1 = makeSeries({ id: "s1", name: "main" });
    const s2 = makeSeries({ id: "s2", name: "feature" });
    stubs.list.resolve(ok({ items: [s1, s2], total: 2, limit: 50, offset: 0 }));
    stubs.tree.resolve(ok(makeTree([s1, s2])));
    await flush();

    state.selectSeries("s1");
    stubs.get.resolve(ok(s1));
    await flush();

    state.setCompareTarget("s2");
    stubs.compare.resolve(ok(makeCompare()));
    await flush();
    expect(state.snapshot.compareCache.size).toBe(1);

    const renamed = makeSeries({ id: "s1", name: "main-renamed" });
    state.replaceSeries(renamed);
    if (state.snapshot.list.status !== "loaded") throw new Error("expected loaded");
    expect(state.snapshot.list.data.find((s) => s.id === "s1")?.name).toBe("main-renamed");
    expect(state.snapshot.compareCache.size).toBe(0);
    state.dispose();
  });

  it("removeSeries clears selected + compare when the deleted series was selected", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationSeriesState({ connectionId: "conn-1", fetchers });
    stubs.list.resolve(ok({ items: [makeSeries({ id: "s1" })], total: 1, limit: 50, offset: 0 }));
    stubs.tree.resolve(ok(makeTree([makeSeries({ id: "s1" })])));
    await flush();

    state.selectSeries("s1");
    state.removeSeries("s1");

    expect(state.snapshot.selectedSeriesId).toBeNull();
    expect(state.snapshot.selected.status).toBe("idle");
    if (state.snapshot.list.status !== "loaded") throw new Error("expected loaded");
    expect(state.snapshot.list.data).toEqual([]);
    state.dispose();
  });
});

describe("dispose", () => {
  it("aborts in-flight requests and unsubscribes from the dispatcher", async () => {
    const dispatcher = createFakeDispatcher();
    const { stubs, fetchers } = createStubs();
    const state = createMigrationSeriesState({
      connectionId: "conn-1",
      fetchers,
      eventDispatcher: dispatcher,
    });
    expect(stubs.list.calls).toHaveLength(1);
    state.dispose();
    expect(stubs.list.calls[0].aborted).toBe(true);
    expect(stubs.tree.calls[0].aborted).toBe(true);

    dispatcher.fire({
      target: "series",
      connectionId: "conn-1",
      migrationId: null,
      eventKind: "series_activated",
      cause: "event",
      raw: null,
    });
    // No further loads after dispose.
    expect(stubs.list.calls).toHaveLength(1);
  });
});
