import { describe, it, expect, vi } from "vitest";
import type {
  ApiFailure,
  ApiResult,
  ApiSuccess,
  ListMigrationsParams,
  MigrationApplyStatusResponse,
  MigrationConflictsResponse,
  MigrationResponse,
} from "$lib/api/types";
import {
  createMigrationTimelineState,
  timelineRowStatus,
  type TimelineActionGates,
  type TimelineFetchers,
  type TimelineRowAction,
  type TimelineRowStatus,
} from "./timeline-state.svelte";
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

interface FetcherStub<T, Extra extends unknown[] = []> {
  fetch: (
    connectionId: string,
    ...args: [...Extra, AbortSignal]
  ) => Promise<ApiResult<T>>;
  calls: Array<{ connectionId: string; extra: Extra; aborted: boolean }>;
  resolve: (result: ApiResult<T>) => void;
}

function createListStub(): FetcherStub<MigrationResponse[], [ListMigrationsParams]> {
  const calls: FetcherStub<MigrationResponse[], [ListMigrationsParams]>["calls"] = [];
  const deferreds: Array<Deferred<ApiResult<MigrationResponse[]>>> = [];
  return {
    fetch: (connectionId, params, signal) => {
      const index = calls.length;
      calls.push({ connectionId, extra: [params], aborted: false });
      signal.addEventListener("abort", () => {
        calls[index].aborted = true;
      });
      const d = defer<ApiResult<MigrationResponse[]>>();
      deferreds.push(d);
      return d.promise;
    },
    calls,
    resolve(result) {
      const next = deferreds.shift();
      if (!next) throw new Error("no pending list to resolve");
      next.resolve(result);
    },
  };
}

function createSimpleStub<T>(): FetcherStub<T> {
  const calls: FetcherStub<T>["calls"] = [];
  const deferreds: Array<Deferred<ApiResult<T>>> = [];
  return {
    fetch: (connectionId, signal) => {
      const index = calls.length;
      calls.push({ connectionId, extra: [] as [], aborted: false });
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
  };
}

interface Stubs {
  list: ReturnType<typeof createListStub>;
  conflicts: FetcherStub<MigrationConflictsResponse>;
  applyStatus: FetcherStub<MigrationApplyStatusResponse>;
  classifyFailure: ReturnType<typeof vi.fn>;
}

function createStubs(): { stubs: Stubs; fetchers: TimelineFetchers } {
  const stubs: Stubs = {
    list: createListStub(),
    conflicts: createSimpleStub<MigrationConflictsResponse>(),
    applyStatus: createSimpleStub<MigrationApplyStatusResponse>(),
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
  const fetchers: TimelineFetchers = {
    list: (id, params, signal) => stubs.list.fetch(id, params, signal),
    conflicts: (id, signal) => stubs.conflicts.fetch(id, signal),
    applyStatus: (id, signal) => stubs.applyStatus.fetch(id, signal),
    classifyFailure: stubs.classifyFailure as unknown as TimelineFetchers["classifyFailure"],
  };
  return { stubs, fetchers };
}

function migration(overrides: Partial<MigrationResponse> = {}): MigrationResponse {
  return {
    id: "mig-1",
    parent_id: null,
    series_id: "series-1",
    connection_id: "conn-1",
    version: "20260101_01",
    label: "add column",
    applied: false,
    order_index: 1,
    status: "pending",
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  } as MigrationResponse;
}

function conflictsResponse(
  overrides: Partial<MigrationConflictsResponse> = {}
): MigrationConflictsResponse {
  return {
    pending_count: 0,
    conflicted_count: 0,
    has_divergent_heads: false,
    divergent_head_versions: [],
    conflicts: [],
    resolution_options: [],
    summary: "",
    ...overrides,
  };
}

function applyStatusResponse(
  overrides: Partial<MigrationApplyStatusResponse> = {}
): MigrationApplyStatusResponse {
  return {
    applying: false,
    migration_id: null,
    migration_version: null,
    started_at: null,
    user_id: null,
    ...overrides,
  };
}

function defaultGates(overrides: Partial<TimelineActionGates> = {}): TimelineActionGates {
  return {
    role: "admin",
    isReadOnly: false,
    baselineRequired: false,
    applying: false,
    ...overrides,
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function findAction(
  actions: ReturnType<
    ReturnType<typeof createMigrationTimelineState>["actionsForRow"]
  >,
  key: TimelineRowAction
) {
  return actions.find((a) => a.action === key)!;
}

interface FakeDispatcher extends MigrationEventRefreshDispatcher {
  fire(event: MigrationRefreshEvent): void;
  readonly registered: MigrationRefreshRegistration[];
  readonly disposed: boolean;
}

function createFakeDispatcher(): FakeDispatcher {
  const registered: MigrationRefreshRegistration[] = [];
  const handlers = new Set<MigrationRefreshHandler>();
  let disposed = false;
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
      disposed = true;
      handlers.clear();
    },
    fire(event) {
      for (const h of handlers) h(event);
    },
    get registered() {
      return registered;
    },
    get disposed() {
      return disposed;
    },
  };
}

describe("timelineRowStatus", () => {
  it("folds rolled_back_at into the rolled_back label even when the API omits it from execution_status", () => {
    expect(
      timelineRowStatus(
        migration({ execution_status: "applied", rolled_back_at: "2026-01-02T00:00:00Z" })
      )
    ).toBe("rolled_back");
  });

  it("prefers execution_status when set", () => {
    expect(timelineRowStatus(migration({ execution_status: "superseded" }))).toBe("superseded");
  });

  it("falls back to derived_status, then to applied/error/pending", () => {
    expect(timelineRowStatus(migration({ derived_status: "failed" }))).toBe("failed");
    expect(timelineRowStatus(migration({ applied: true }))).toBe("applied");
    expect(timelineRowStatus(migration({ error: "boom" }))).toBe("failed");
    expect(timelineRowStatus(migration())).toBe("pending");
  });
});

describe("createMigrationTimelineState — initial load", () => {
  it("kicks off list + conflicts + apply-status in parallel with skeleton state", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationTimelineState({
      connectionId: "conn-1",
      fetchers,
      gates: defaultGates(),
    });

    expect(state.snapshot.loading).toBe(true);
    expect(state.snapshot.migrations.status).toBe("loading");
    expect(state.snapshot.conflicts.status).toBe("loading");
    expect(state.snapshot.applyStatus.status).toBe("loading");
    expect(stubs.list.calls).toHaveLength(1);
    expect(stubs.conflicts.calls).toHaveLength(1);
    expect(stubs.applyStatus.calls).toHaveLength(1);

    stubs.list.resolve(ok([migration()]));
    stubs.conflicts.resolve(ok(conflictsResponse()));
    stubs.applyStatus.resolve(ok(applyStatusResponse()));
    await flush();
    await flush();

    expect(state.snapshot.loading).toBe(false);
    expect(state.snapshot.refreshing).toBe(false);
    expect(state.snapshot.migrations.status).toBe("loaded");
    if (state.snapshot.migrations.status === "loaded") {
      expect(state.snapshot.migrations.data).toHaveLength(1);
    }
    state.dispose();
  });

  it("distinguishes filtered_empty, no_migrations, and table_scoped_empty", async () => {
    // no_migrations
    {
      const { stubs, fetchers } = createStubs();
      const state = createMigrationTimelineState({
        connectionId: "conn-1",
        fetchers,
        gates: defaultGates(),
      });
      stubs.list.resolve(ok([]));
      stubs.conflicts.resolve(ok(conflictsResponse()));
      stubs.applyStatus.resolve(ok(applyStatusResponse()));
      await flush();
      await flush();
      expect(state.snapshot.emptyKind).toBe("no_migrations");
      state.dispose();
    }

    // filtered_empty (filter set, but rows fetched non-empty for a different filter)
    {
      const { stubs, fetchers } = createStubs();
      const state = createMigrationTimelineState({
        connectionId: "conn-1",
        fetchers,
        gates: defaultGates(),
        filters: { seriesId: "series-2" },
      });
      stubs.list.resolve(ok([migration({ series_id: "series-1" })]));
      stubs.conflicts.resolve(ok(conflictsResponse()));
      stubs.applyStatus.resolve(ok(applyStatusResponse()));
      await flush();
      await flush();
      expect(state.snapshot.emptyKind).toBe("filtered_empty");
      state.dispose();
    }

    // table_scoped_empty
    {
      const { stubs, fetchers } = createStubs();
      const state = createMigrationTimelineState({
        connectionId: "conn-1",
        fetchers,
        gates: defaultGates(),
        filters: { tableName: "users" },
      });
      stubs.list.resolve(ok([]));
      stubs.conflicts.resolve(ok(conflictsResponse()));
      stubs.applyStatus.resolve(ok(applyStatusResponse()));
      await flush();
      await flush();
      expect(state.snapshot.emptyKind).toBe("table_scoped_empty");
      state.dispose();
    }
  });
});

describe("createMigrationTimelineState — refresh + mutation", () => {
  it("refresh() re-fires list/conflicts/apply-status with refreshing flag (not loading)", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationTimelineState({
      connectionId: "conn-1",
      fetchers,
      gates: defaultGates(),
    });
    stubs.list.resolve(ok([migration()]));
    stubs.conflicts.resolve(ok(conflictsResponse()));
    stubs.applyStatus.resolve(ok(applyStatusResponse()));
    await flush();
    await flush();

    state.refresh();
    expect(state.snapshot.loading).toBe(false);
    expect(state.snapshot.refreshing).toBe(true);
    expect(stubs.list.calls).toHaveLength(2);

    stubs.list.resolve(ok([migration(), migration({ id: "mig-2", label: "b" })]));
    stubs.conflicts.resolve(ok(conflictsResponse()));
    stubs.applyStatus.resolve(ok(applyStatusResponse()));
    await flush();
    await flush();
    expect(state.snapshot.refreshing).toBe(false);
    if (state.snapshot.migrations.status === "loaded") {
      expect(state.snapshot.migrations.data).toHaveLength(2);
    }
    state.dispose();
  });

  it("replaceMigration and removeMigration update the visible list without a fetch", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationTimelineState({
      connectionId: "conn-1",
      fetchers,
      gates: defaultGates(),
    });
    stubs.list.resolve(ok([migration({ id: "a", label: "old" }), migration({ id: "b" })]));
    stubs.conflicts.resolve(ok(conflictsResponse()));
    stubs.applyStatus.resolve(ok(applyStatusResponse()));
    await flush();
    await flush();

    state.replaceMigration(migration({ id: "a", label: "new" }));
    if (state.snapshot.migrations.status === "loaded") {
      expect(state.snapshot.migrations.data[0].label).toBe("new");
    }

    state.selectMigration("b");
    state.removeMigration("b");
    expect(state.snapshot.selectedMigrationId).toBeNull();
    if (state.snapshot.migrations.status === "loaded") {
      expect(state.snapshot.migrations.data.map((m) => m.id)).toEqual(["a"]);
    }
    expect(stubs.list.calls).toHaveLength(1);
    state.dispose();
  });

  it("surfaces list failure with the classified failure type", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationTimelineState({
      connectionId: "conn-1",
      fetchers,
      gates: defaultGates(),
    });
    stubs.list.resolve(domainFailure(403, "insufficient_role", "forbidden"));
    stubs.conflicts.resolve(ok(conflictsResponse()));
    stubs.applyStatus.resolve(ok(applyStatusResponse()));
    await flush();
    await flush();

    expect(state.snapshot.migrations.status).toBe("error");
    if (state.snapshot.migrations.status === "error") {
      expect(state.snapshot.migrations.failureType).toBe("insufficient_role");
      expect(state.snapshot.migrations.message).toBe("forbidden");
    }
    state.dispose();
  });

  it("conflicts failure lands on the conflicts slot without clobbering migrations", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationTimelineState({
      connectionId: "conn-1",
      fetchers,
      gates: defaultGates(),
    });
    stubs.list.resolve(ok([migration()]));
    stubs.conflicts.resolve(domainFailure(500, "conflicts_failed"));
    stubs.applyStatus.resolve(ok(applyStatusResponse()));
    await flush();
    await flush();

    expect(state.snapshot.migrations.status).toBe("loaded");
    expect(state.snapshot.conflicts.status).toBe("error");
    state.dispose();
  });

  it("setApplyStatus flips gates.applying without a poll round-trip", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationTimelineState({
      connectionId: "conn-1",
      fetchers,
      gates: defaultGates(),
    });
    stubs.list.resolve(ok([migration({ execution_status: "applied" })]));
    stubs.conflicts.resolve(ok(conflictsResponse()));
    stubs.applyStatus.resolve(ok(applyStatusResponse()));
    await flush();
    await flush();

    state.setApplyStatus(applyStatusResponse({ applying: true }));
    expect(state.snapshot.gates.applying).toBe(true);
    state.dispose();
  });
});

describe("createMigrationTimelineState — abort discipline", () => {
  it("dispose aborts every in-flight fetch and later resolutions do nothing", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationTimelineState({
      connectionId: "conn-1",
      fetchers,
      gates: defaultGates(),
    });
    state.dispose();
    expect(stubs.list.calls[0].aborted).toBe(true);
    expect(stubs.conflicts.calls[0].aborted).toBe(true);
    expect(stubs.applyStatus.calls[0].aborted).toBe(true);

    stubs.list.resolve(ok([migration()]));
    stubs.conflicts.resolve(ok(conflictsResponse()));
    stubs.applyStatus.resolve(ok(applyStatusResponse()));
    await flush();
    await flush();
    expect(state.snapshot.migrations.status).toBe("loading");
    expect(state.snapshot.loading).toBe(true);
  });

  it("refresh() aborts the prior in-flight list", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationTimelineState({
      connectionId: "conn-1",
      fetchers,
      gates: defaultGates(),
    });
    // Trigger a refresh before the initial completes to prove abort.
    state.refresh();
    expect(stubs.list.calls[0].aborted).toBe(true);
    state.dispose();
  });
});

describe("createMigrationTimelineState — event refresh dispatcher", () => {
  it("registers for the migration-scoped refresh targets and re-fires the load on event", async () => {
    const { stubs, fetchers } = createStubs();
    const dispatcher = createFakeDispatcher();
    const state = createMigrationTimelineState({
      connectionId: "conn-1",
      fetchers,
      gates: defaultGates(),
      eventDispatcher: dispatcher,
    });
    stubs.list.resolve(ok([migration()]));
    stubs.conflicts.resolve(ok(conflictsResponse()));
    stubs.applyStatus.resolve(ok(applyStatusResponse()));
    await flush();
    await flush();

    const targets = new Set(dispatcher.registered.map((r) => r.target));
    for (const kind of ["timeline", "timeline_row", "schema_epoch", "conflicts", "apply_status"] as const) {
      expect(targets.has(kind)).toBe(true);
    }

    dispatcher.fire({
      target: "timeline",
      connectionId: "conn-1",
      migrationId: null,
      eventKind: "migration_applied",
      cause: "event",
      raw: null,
    });
    expect(stubs.list.calls).toHaveLength(2);

    state.dispose();
  });

  it("dispose unregisters from the dispatcher so later events do nothing", async () => {
    const { stubs, fetchers } = createStubs();
    const dispatcher = createFakeDispatcher();
    const state = createMigrationTimelineState({
      connectionId: "conn-1",
      fetchers,
      gates: defaultGates(),
      eventDispatcher: dispatcher,
    });
    state.dispose();
    dispatcher.fire({
      target: "timeline",
      connectionId: "conn-1",
      migrationId: null,
      eventKind: "migration_applied",
      cause: "event",
      raw: null,
    });
    // Only the initial (already-aborted) call ever ran.
    expect(stubs.list.calls).toHaveLength(1);
  });
});

describe("actionsForRow — surface map § 4.7.9", () => {
  function forRow(
    row: Partial<MigrationResponse>,
    gates: Partial<TimelineActionGates> = {}
  ): ReturnType<ReturnType<typeof createMigrationTimelineState>["actionsForRow"]> {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationTimelineState({
      connectionId: "conn-1",
      fetchers,
      gates: defaultGates(gates),
    });
    // Drain the initial load so refresh state doesn't matter to gate logic.
    stubs.list.resolve(ok([]));
    stubs.conflicts.resolve(ok(conflictsResponse()));
    stubs.applyStatus.resolve(ok(applyStatusResponse()));
    const actions = state.actionsForRow(migration(row));
    state.dispose();
    return actions;
  }

  it("pending row: Apply/Delete/Export/Split/Request approval visible; Rollback hidden", () => {
    const actions = forRow({ execution_status: "pending" });
    expect(findAction(actions, "apply").visible).toBe(true);
    expect(findAction(actions, "delete").visible).toBe(true);
    expect(findAction(actions, "export").visible).toBe(true);
    expect(findAction(actions, "split").visible).toBe(true);
    expect(findAction(actions, "request_approval").visible).toBe(true);
    expect(findAction(actions, "rollback").visible).toBe(false);
  });

  it("applied row: Rollback visible; Apply/Delete/Split/Request approval hidden", () => {
    const actions = forRow({ execution_status: "applied" });
    expect(findAction(actions, "rollback").visible).toBe(true);
    expect(findAction(actions, "apply").visible).toBe(false);
    expect(findAction(actions, "delete").visible).toBe(false);
    expect(findAction(actions, "split").visible).toBe(false);
    expect(findAction(actions, "request_approval").visible).toBe(false);
  });

  it("superseded row: only open_detail + export visible", () => {
    const actions = forRow({ execution_status: "superseded" });
    const visible = actions.filter((a) => a.visible).map((a) => a.action);
    expect(new Set(visible)).toEqual(new Set(["open_detail", "export"]));
  });

  it("open_conflict is only visible when has_conflict is true", () => {
    const withConflict = forRow({ execution_status: "pending", has_conflict: true });
    expect(findAction(withConflict, "open_conflict").visible).toBe(true);

    const without = forRow({ execution_status: "pending", has_conflict: false });
    expect(findAction(without, "open_conflict").visible).toBe(false);
  });

  it("request_approval on pending hides when approval_status is not null/not_required", () => {
    const pendingRequested = forRow({
      execution_status: "pending",
      approval_status: "pending",
    });
    expect(findAction(pendingRequested, "request_approval").visible).toBe(false);

    const failedWithApproval = forRow({
      execution_status: "failed",
      approval_status: "approved",
    });
    // Failed keeps it visible regardless (§ 4.7.9).
    expect(findAction(failedWithApproval, "request_approval").visible).toBe(true);
  });

  it("archived series disables mutating actions with reason (keeps them visible)", () => {
    const actions = forRow({ execution_status: "pending", is_archived_series: true });
    const apply = findAction(actions, "apply");
    expect(apply.visible).toBe(true);
    expect(apply.disabled).toBe(true);
    expect(apply.disabledReason).toContain("archived");

    const openDetail = findAction(actions, "open_detail");
    expect(openDetail.disabled).toBe(false);
  });

  it("read-only connection disables mutating actions", () => {
    const actions = forRow({ execution_status: "pending" }, { isReadOnly: true });
    expect(findAction(actions, "apply").disabled).toBe(true);
    expect(findAction(actions, "delete").disabled).toBe(true);
    expect(findAction(actions, "open_detail").disabled).toBe(false);
    expect(findAction(actions, "export").disabled).toBe(false);
  });

  it("apply lease disables Apply and Rollback across rows", () => {
    const pending = forRow({ execution_status: "pending" }, { applying: true });
    expect(findAction(pending, "apply").disabled).toBe(true);
    expect(findAction(pending, "apply").disabledReason).toContain("applying");

    const applied = forRow({ execution_status: "applied" }, { applying: true });
    expect(findAction(applied, "rollback").disabled).toBe(true);
  });

  it("baseline rollback forbidden permanently disables Rollback on baseline rows", () => {
    const actions = forRow({ execution_status: "applied", status: "baseline" });
    const rollback = findAction(actions, "rollback");
    expect(rollback.visible).toBe(true);
    expect(rollback.disabled).toBe(true);
    expect(rollback.disabledReason).toContain("Baseline");
  });

  it("editor role hides admin-only Apply and Rollback but keeps Delete", () => {
    const actions = forRow({ execution_status: "pending" }, { role: "editor" });
    expect(findAction(actions, "apply").visible).toBe(false);
    expect(findAction(actions, "rollback").visible).toBe(false);
    expect(findAction(actions, "delete").visible).toBe(true);

    const applied = forRow({ execution_status: "applied" }, { role: "editor" });
    expect(findAction(applied, "rollback").visible).toBe(false);
  });

  it("viewer role hides every mutating action, keeps open_detail and export", () => {
    const actions = forRow({ execution_status: "pending" }, { role: "viewer" });
    const visible = actions.filter((a) => a.visible).map((a) => a.action);
    expect(new Set(visible)).toEqual(new Set(["open_detail", "export"]));
  });

  it("baseline required disables every mutating action across statuses", () => {
    const actions = forRow({ execution_status: "pending" }, { baselineRequired: true });
    for (const key of ["apply", "delete", "split", "request_approval"] as TimelineRowAction[]) {
      const desc = findAction(actions, key);
      expect(desc.disabled).toBe(true);
      expect(desc.disabledReason).toContain("Baseline");
    }
  });

  it("row status derivation folds rolled_back_at into rolled_back for action gating", () => {
    const actions = forRow({
      execution_status: "applied",
      rolled_back_at: "2026-01-02T00:00:00Z",
    });
    // rolled_back allows Apply/Delete/Split/Request approval; disallows Rollback.
    expect(findAction(actions, "apply").visible).toBe(true);
    expect(findAction(actions, "rollback").visible).toBe(false);
  });
});

describe("createMigrationTimelineState — filter changes", () => {
  it("series-only filter change reprojects without a refetch", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationTimelineState({
      connectionId: "conn-1",
      fetchers,
      gates: defaultGates(),
    });
    stubs.list.resolve(
      ok([
        migration({ id: "a", series_id: "s1" }),
        migration({ id: "b", series_id: "s2" }),
      ])
    );
    stubs.conflicts.resolve(ok(conflictsResponse()));
    stubs.applyStatus.resolve(ok(applyStatusResponse()));
    await flush();
    await flush();

    state.setFilters({ seriesId: "s2" });
    if (state.snapshot.migrations.status === "loaded") {
      expect(state.snapshot.migrations.data.map((m) => m.id)).toEqual(["b"]);
    }
    // Only the initial list call, no refetch.
    expect(stubs.list.calls).toHaveLength(1);
    state.dispose();
  });

  it("table_name filter change re-fires the list with clamped limit", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationTimelineState({
      connectionId: "conn-1",
      fetchers,
      gates: defaultGates(),
    });
    stubs.list.resolve(ok([]));
    stubs.conflicts.resolve(ok(conflictsResponse()));
    stubs.applyStatus.resolve(ok(applyStatusResponse()));
    await flush();
    await flush();

    state.setFilters({ tableName: "users", limit: 9999 });
    expect(stubs.list.calls).toHaveLength(2);
    expect(stubs.list.calls[1].extra[0]).toEqual({ table_name: "users", limit: 500 });
    state.dispose();
  });
});

describe("createMigrationTimelineState — active-series propagation (§ 4.7.1)", () => {
  async function primed(dispatcher: FakeDispatcher) {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationTimelineState({
      connectionId: "conn-1",
      fetchers,
      gates: defaultGates(),
      eventDispatcher: dispatcher,
      filters: { seriesId: "series-A" },
    });
    stubs.list.resolve(
      ok([migration({ series_id: "series-A" }), migration({ id: "mig-2", series_id: "series-B" })])
    );
    stubs.conflicts.resolve(ok(conflictsResponse()));
    stubs.applyStatus.resolve(ok(applyStatusResponse()));
    await flush();
    await flush();
    return { state, stubs };
  }

  it("registers exactly one series_active_filter subscription — never a duplicate", async () => {
    const dispatcher = createFakeDispatcher();
    const { state } = await primed(dispatcher);
    const activeFilterRegs = dispatcher.registered.filter(
      (r) => r.target === "series_active_filter"
    );
    expect(activeFilterRegs).toHaveLength(1);
    state.dispose();
  });

  it("clears a client-side seriesId filter on a series_active_filter event", async () => {
    const dispatcher = createFakeDispatcher();
    const { state } = await primed(dispatcher);
    expect(state.snapshot.filters.seriesId).toBe("series-A");

    dispatcher.fire({
      target: "series_active_filter",
      connectionId: "conn-1",
      migrationId: null,
      eventKind: "series_activated",
      cause: "event",
      raw: null,
    });

    expect(state.snapshot.filters.seriesId).toBeNull();
    // With the filter cleared, both rows are visible again.
    expect(state.snapshot.migrations.status).toBe("loaded");
    if (state.snapshot.migrations.status === "loaded") {
      expect(state.snapshot.migrations.data).toHaveLength(2);
    }
    state.dispose();
  });

  it("does not refetch on the series_active_filter subscription (only reprojects)", async () => {
    const dispatcher = createFakeDispatcher();
    const { state, stubs } = await primed(dispatcher);
    const listCallsBefore = stubs.list.calls.length;

    // Fire directly at the series_active_filter subscribers only, bypassing
    // the `timeline` fall-through — this simulates the seam and asserts that
    // the active-series handler alone does NOT re-hit the list endpoint.
    const activeFilterReg = dispatcher.registered.find(
      (r) => r.target === "series_active_filter"
    )!;
    activeFilterReg.handler({
      target: "series_active_filter",
      connectionId: "conn-1",
      migrationId: null,
      eventKind: "series_activated",
      cause: "event",
      raw: null,
    });

    expect(stubs.list.calls.length).toBe(listCallsBefore);
    state.dispose();
  });

  it("invokes onActiveSeriesChange callback when provided", async () => {
    const dispatcher = createFakeDispatcher();
    const { stubs, fetchers } = createStubs();
    const callback = vi.fn();
    const state = createMigrationTimelineState({
      connectionId: "conn-1",
      fetchers,
      gates: defaultGates(),
      eventDispatcher: dispatcher,
      onActiveSeriesChange: callback,
    });
    stubs.list.resolve(ok([]));
    stubs.conflicts.resolve(ok(conflictsResponse()));
    stubs.applyStatus.resolve(ok(applyStatusResponse()));
    await flush();
    await flush();

    const reg = dispatcher.registered.find((r) => r.target === "series_active_filter")!;
    reg.handler({
      target: "series_active_filter",
      connectionId: "conn-1",
      migrationId: null,
      eventKind: "series_restored",
      cause: "event",
      raw: null,
    });
    expect(callback).toHaveBeenCalledTimes(1);
    state.dispose();
  });
});

// Sanity type coverage: TimelineRowStatus values line up with the action matrix
// keys — a compile-time cross-check keeps the matrix and the enum from drifting.
const _statusMatrixCovers: Record<TimelineRowStatus, true> = {
  pending: true,
  applied: true,
  failed: true,
  rolled_back: true,
  superseded: true,
  skipped: true,
};
void _statusMatrixCovers;
