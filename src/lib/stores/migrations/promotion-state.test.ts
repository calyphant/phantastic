import { describe, expect, it, vi } from "vitest";
import type {
  ApiFailure,
  ApiResult,
  ApiSuccess,
  MigrationEnvironmentListResponse,
  MigrationEnvironmentResponse,
  MigrationPromotionApplyRequest,
  MigrationPromotionBundleResponse,
  MigrationPromotionDriftCheckRequest,
  MigrationPromotionImportRequest,
  MigrationPromotionRunRequest,
  MigrationPromotionRunResponse,
} from "$lib/api/types";
import {
  createMigrationPromotionState,
  type PromotionFetchers,
} from "./promotion-state.svelte";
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

interface AbortableCall {
  aborted: boolean;
}

interface AbortableStub<T> {
  fetch: (signal: AbortSignal) => Promise<ApiResult<T>>;
  calls: AbortableCall[];
  resolve: (result: ApiResult<T>) => void;
}

function makeAbortableStub<T>(): AbortableStub<T> {
  const calls: AbortableCall[] = [];
  const deferreds: Array<Deferred<ApiResult<T>>> = [];
  return {
    fetch: (signal) => {
      const index = calls.length;
      calls.push({ aborted: false });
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

interface MutationCall<Body> {
  body: Body;
}

interface MutationStub<T, Body> {
  fetch: (body: Body) => Promise<ApiResult<T>>;
  calls: MutationCall<Body>[];
  resolve: (result: ApiResult<T>) => void;
  pending: number;
}

function makeMutationStub<T, Body>(): MutationStub<T, Body> {
  const calls: MutationCall<Body>[] = [];
  const deferreds: Array<Deferred<ApiResult<T>>> = [];
  const stub: MutationStub<T, Body> = {
    fetch: (body) => {
      calls.push({ body });
      const d = defer<ApiResult<T>>();
      deferreds.push(d);
      stub.pending = deferreds.length;
      return d.promise;
    },
    calls,
    resolve(result) {
      const next = deferreds.shift();
      if (!next) throw new Error("no pending fetch to resolve");
      stub.pending = deferreds.length;
      next.resolve(result);
    },
    pending: 0,
  };
  return stub;
}

interface Stubs {
  listEnvironments: AbortableStub<MigrationEnvironmentListResponse>;
  getPromotionRun: AbortableStub<MigrationPromotionRunResponse>;
  getPromotionBundle: AbortableStub<MigrationPromotionBundleResponse>;
  createPromotionRun: MutationStub<
    MigrationPromotionRunResponse,
    { sourceConnectionId: string; seriesId: string; body: MigrationPromotionRunRequest }
  >;
  runDriftCheck: MutationStub<
    MigrationPromotionRunResponse,
    { promotionRunId: string; body: MigrationPromotionDriftCheckRequest }
  >;
  importPromotionRun: MutationStub<
    MigrationPromotionRunResponse,
    { promotionRunId: string; body: MigrationPromotionImportRequest }
  >;
  applyPromotionRun: MutationStub<
    MigrationPromotionRunResponse,
    { promotionRunId: string; body: MigrationPromotionApplyRequest }
  >;
  cancelPromotionRun: MutationStub<MigrationPromotionRunResponse, { promotionRunId: string }>;
  classifyFailure: ReturnType<typeof vi.fn>;
}

function createStubs(): { stubs: Stubs; fetchers: PromotionFetchers } {
  const stubs: Stubs = {
    listEnvironments: makeAbortableStub(),
    getPromotionRun: makeAbortableStub(),
    getPromotionBundle: makeAbortableStub(),
    createPromotionRun: makeMutationStub(),
    runDriftCheck: makeMutationStub(),
    importPromotionRun: makeMutationStub(),
    applyPromotionRun: makeMutationStub(),
    cancelPromotionRun: makeMutationStub(),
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
  const fetchers: PromotionFetchers = {
    listEnvironments: (signal) => stubs.listEnvironments.fetch(signal),
    createPromotionRun: (sourceConnectionId, seriesId, body) =>
      stubs.createPromotionRun.fetch({ sourceConnectionId, seriesId, body }),
    getPromotionRun: (promotionRunId, signal) => {
      // Record the id via the mutation stub's calls too, so tests can
      // check which run was polled.
      stubs.getPromotionRun.calls[stubs.getPromotionRun.calls.length] = { aborted: false };
      // Fall through to the abortable pattern.
      return stubs.getPromotionRun.fetch(signal).then((r) => {
        void promotionRunId;
        return r;
      });
    },
    runDriftCheck: (promotionRunId, body) =>
      stubs.runDriftCheck.fetch({ promotionRunId, body }),
    importPromotionRun: (promotionRunId, body) =>
      stubs.importPromotionRun.fetch({ promotionRunId, body }),
    applyPromotionRun: (promotionRunId, body) =>
      stubs.applyPromotionRun.fetch({ promotionRunId, body }),
    cancelPromotionRun: (promotionRunId) =>
      stubs.cancelPromotionRun.fetch({ promotionRunId }),
    getPromotionBundle: (promotionRunId, signal) => {
      void promotionRunId;
      return stubs.getPromotionBundle.fetch(signal);
    },
    classifyFailure: stubs.classifyFailure as unknown as PromotionFetchers["classifyFailure"],
  };
  return { stubs, fetchers };
}

function makeEnv(
  overrides: Partial<MigrationEnvironmentResponse> = {}
): MigrationEnvironmentResponse {
  return {
    id: "env-1",
    workspace_id: "ws",
    connection_id: "conn-1",
    name: "staging",
    kind: "staging",
    promotion_order: 1,
    requires_approval: true,
    requires_backup: false,
    created_by: null,
    created_at: null,
    updated_at: null,
    ...overrides,
  };
}

function makeRun(
  overrides: Partial<MigrationPromotionRunResponse> = {}
): MigrationPromotionRunResponse {
  return {
    id: "run-1",
    workspace_id: "ws",
    source_connection_id: "conn-src",
    target_connection_id: "conn-tgt",
    source_series_id: "series-1",
    status: "created",
    bundle_checksum: "sha256:abc",
    drift_report: {},
    created_by: null,
    created_at: null,
    updated_at: null,
    items: [],
    bundle_export_id: null,
    ...overrides,
  };
}

function makeBundle(
  overrides: Partial<MigrationPromotionBundleResponse> = {}
): MigrationPromotionBundleResponse {
  return {
    export_id: "export-1",
    bundle_checksum: "sha256:abc",
    signature: null,
    expires_at: null,
    encryption_key_id: null,
    redaction_summary: {},
    bundle: { migrations: [], metadata: {} },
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

interface FakeScheduler {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  runNext(): void;
  readonly pending: number;
}

function createFakeScheduler(): FakeScheduler {
  const timers: Array<{ fn: () => void; id: number }> = [];
  let nextId = 1;
  const scheduler: FakeScheduler = {
    setTimeout(fn) {
      const id = nextId++;
      timers.push({ fn, id });
      return id;
    },
    clearTimeout(handle) {
      const idx = timers.findIndex((t) => t.id === handle);
      if (idx !== -1) timers.splice(idx, 1);
    },
    runNext() {
      const next = timers.shift();
      if (!next) throw new Error("no timer pending");
      next.fn();
    },
    get pending() {
      return timers.length;
    },
  };
  return scheduler;
}

describe("createMigrationPromotionState — initial load", () => {
  it("loads environments on mount with skeleton state", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });

    expect(state.snapshot.environments.status).toBe("loading");
    expect(stubs.listEnvironments.calls).toHaveLength(1);

    stubs.listEnvironments.resolve(ok({ items: [makeEnv({ id: "e1" })], total: 1 }));
    await flush();

    if (state.snapshot.environments.status !== "loaded") {
      throw new Error("expected environments loaded");
    }
    expect(state.snapshot.environments.data).toHaveLength(1);
    expect(state.snapshot.environments.data[0].id).toBe("e1");
    state.dispose();
  });

  it("classifies environments failure with the injected classifier", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });

    stubs.listEnvironments.resolve(domainFailure(403, "insufficient_role"));
    await flush();

    if (state.snapshot.environments.status !== "error") throw new Error("expected error");
    expect(state.snapshot.environments.failureType).toBe("insufficient_role");
    expect(state.snapshot.environments.message).toContain("insufficient_role");
    state.dispose();
  });

  it("has no active run and reports create step by default", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();

    expect(state.snapshot.activeRun).toBeNull();
    expect(state.currentStep()).toBe("create");
    state.dispose();
  });
});

describe("environment mutation helpers", () => {
  it("replaceEnvironment splices by id and re-sorts by (promotion_order, name)", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });
    stubs.listEnvironments.resolve(
      ok({
        items: [
          makeEnv({ id: "e1", name: "staging", promotion_order: 1 }),
          makeEnv({ id: "e2", name: "prod", promotion_order: 2 }),
        ],
        total: 2,
      })
    );
    await flush();

    state.replaceEnvironment(makeEnv({ id: "e3", name: "dev", promotion_order: 0 }));
    if (state.snapshot.environments.status !== "loaded") throw new Error("loaded");
    expect(state.snapshot.environments.data.map((e) => e.id)).toEqual(["e3", "e1", "e2"]);

    // Update in place — same id different fields.
    state.replaceEnvironment(makeEnv({ id: "e1", name: "staging-new", promotion_order: 3 }));
    if (state.snapshot.environments.status !== "loaded") throw new Error("loaded");
    expect(state.snapshot.environments.data.map((e) => e.id)).toEqual(["e3", "e2", "e1"]);
    expect(state.snapshot.environments.data[2].name).toBe("staging-new");
    state.dispose();
  });

  it("removeEnvironment drops the matching row", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });
    stubs.listEnvironments.resolve(
      ok({ items: [makeEnv({ id: "e1" }), makeEnv({ id: "e2" })], total: 2 })
    );
    await flush();
    state.removeEnvironment("e1");
    if (state.snapshot.environments.status !== "loaded") throw new Error("loaded");
    expect(state.snapshot.environments.data.map((e) => e.id)).toEqual(["e2"]);
    state.dispose();
  });

  it("replaceEnvironment refreshes from the server when the list is not loaded yet", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });
    // Do not resolve the initial load — list still loading.
    state.replaceEnvironment(makeEnv({ id: "e-new" }));
    // A second listEnvironments call has been triggered.
    expect(stubs.listEnvironments.calls.length).toBeGreaterThanOrEqual(2);
    state.dispose();
  });

  it("refreshEnvironments re-issues listEnvironments", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();
    state.refreshEnvironments();
    expect(stubs.listEnvironments.calls).toHaveLength(2);
    state.dispose();
  });
});

describe("createRun lifecycle", () => {
  it("adopts the created run as the active run on success", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();

    const promise = state.createRun("conn-src", "series-1", { target_connection_id: "conn-tgt" });
    expect(state.snapshot.create.status).toBe("pending");

    stubs.createPromotionRun.resolve(ok(makeRun({ id: "r1", status: "created" })));
    const result = await promise;

    expect(result.ok).toBe(true);
    expect(state.snapshot.create.status).toBe("idle");
    expect(state.snapshot.activeRun?.id).toBe("r1");
    expect(state.currentStep()).toBe("drift_check");
    state.dispose();
  });

  it("records createRun failure with classifier and does not adopt a run", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();

    const promise = state.createRun("conn-src", "series-1", { target_connection_id: "conn-tgt" });
    stubs.createPromotionRun.resolve(domainFailure(400, "promotion_bundle_invalid"));
    await promise;

    if (state.snapshot.create.status !== "error") throw new Error("expected error");
    expect(state.snapshot.create.failureType).toBe("promotion_bundle_invalid");
    expect(state.snapshot.activeRun).toBeNull();
    state.dispose();
  });
});

describe("driftCheck / import / apply / cancel", () => {
  it("driftCheck updates the active run and its wizard step on success", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();
    state.setActiveRun(makeRun({ id: "r1", status: "created" }));

    const promise = state.driftCheck({ target_schema: "public" });
    expect(state.snapshot.driftCheck.status).toBe("pending");
    stubs.runDriftCheck.resolve(ok(makeRun({ id: "r1", status: "ready" })));
    await promise;

    expect(state.snapshot.driftCheck.status).toBe("idle");
    expect(state.snapshot.activeRun?.status).toBe("ready");
    expect(state.currentStep()).toBe("import");
    state.dispose();
  });

  it("driftCheck records a blocked outcome without erroring", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();
    state.setActiveRun(makeRun({ id: "r1", status: "created" }));

    const promise = state.driftCheck();
    stubs.runDriftCheck.resolve(
      ok(makeRun({ id: "r1", status: "blocked", drift_report: { status: "hard_block" } }))
    );
    await promise;
    expect(state.snapshot.activeRun?.status).toBe("blocked");
    // blocked keeps the wizard on the drift step so the user can rerun after fixing.
    expect(state.currentStep()).toBe("drift_check");
    state.dispose();
  });

  it("import transitions ready → imported and moves the wizard to apply", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();
    state.setActiveRun(makeRun({ id: "r1", status: "ready" }));

    const promise = state.importRun({ target_schema: "public" });
    stubs.importPromotionRun.resolve(ok(makeRun({ id: "r1", status: "imported" })));
    await promise;

    expect(state.snapshot.activeRun?.status).toBe("imported");
    expect(state.currentStep()).toBe("apply");
    state.dispose();
  });

  it("apply records promotion_drift_stale as a failureType so the wizard can re-run drift", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();
    state.setActiveRun(makeRun({ id: "r1", status: "imported" }));

    const promise = state.applyRun({ confirmed: true });
    stubs.applyPromotionRun.resolve(domainFailure(409, "promotion_drift_stale"));
    await promise;

    if (state.snapshot.apply.status !== "error") throw new Error("expected error");
    expect(state.snapshot.apply.failureType).toBe("promotion_drift_stale");
    // The run itself was not replaced; the wizard stays on apply step.
    expect(state.snapshot.activeRun?.status).toBe("imported");
    state.dispose();
  });

  it("cancel transitions the run to cancelled and stops polling", async () => {
    const scheduler = createFakeScheduler();
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({
      workspaceId: "ws",
      fetchers,
      scheduler,
      pollIntervalMs: 1,
    });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();
    state.setActiveRun(makeRun({ id: "r1", status: "applying" }));
    expect(scheduler.pending).toBe(1);
    expect(state.snapshot.polling).toBe(true);

    const promise = state.cancelRun();
    stubs.cancelPromotionRun.resolve(ok(makeRun({ id: "r1", status: "cancelled" })));
    await promise;

    expect(state.snapshot.activeRun?.status).toBe("cancelled");
    expect(state.snapshot.polling).toBe(false);
    expect(scheduler.pending).toBe(0);
    expect(state.currentStep()).toBe("terminal");
    state.dispose();
  });

  it("mutation calls return null when there is no active run", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();
    expect(await state.driftCheck()).toBeNull();
    expect(await state.importRun()).toBeNull();
    expect(await state.applyRun()).toBeNull();
    expect(await state.cancelRun()).toBeNull();
    state.dispose();
  });
});

describe("polling", () => {
  it("polls the run while its phase is transient and stops on a final phase", async () => {
    const scheduler = createFakeScheduler();
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({
      workspaceId: "ws",
      fetchers,
      scheduler,
      pollIntervalMs: 1,
    });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();

    state.setActiveRun(makeRun({ id: "r1", status: "applying" }));
    expect(scheduler.pending).toBe(1);

    // Tick fires — a getPromotionRun goes out.
    scheduler.runNext();
    stubs.getPromotionRun.resolve(ok(makeRun({ id: "r1", status: "applying" })));
    await flush();
    // Still transient — poller re-arms.
    expect(scheduler.pending).toBe(1);

    // Next tick returns final phase; poll stops.
    scheduler.runNext();
    stubs.getPromotionRun.resolve(ok(makeRun({ id: "r1", status: "applied" })));
    await flush();
    expect(scheduler.pending).toBe(0);
    expect(state.snapshot.polling).toBe(false);
    state.dispose();
  });

  it("does not poll when the run starts in a non-transient phase", async () => {
    const scheduler = createFakeScheduler();
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({
      workspaceId: "ws",
      fetchers,
      scheduler,
      pollIntervalMs: 1,
    });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();
    state.setActiveRun(makeRun({ id: "r1", status: "ready" }));
    expect(scheduler.pending).toBe(0);
    expect(state.snapshot.polling).toBe(false);
    state.dispose();
  });

  it("stops polling and aborts run reads on a poll error", async () => {
    const scheduler = createFakeScheduler();
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({
      workspaceId: "ws",
      fetchers,
      scheduler,
      pollIntervalMs: 1,
    });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();
    state.setActiveRun(makeRun({ id: "r1", status: "importing" }));
    scheduler.runNext();
    stubs.getPromotionRun.resolve(domainFailure(404, "not_found"));
    await flush();
    expect(scheduler.pending).toBe(0);
    if (state.snapshot.runStatus.status !== "error") throw new Error("expected error");
    state.dispose();
  });
});

describe("setActiveRun and bundle loading", () => {
  it("switching runs aborts in-flight reads and clears the bundle", async () => {
    const scheduler = createFakeScheduler();
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({
      workspaceId: "ws",
      fetchers,
      scheduler,
      pollIntervalMs: 1,
    });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();

    state.setActiveRun(makeRun({ id: "r1", status: "applying" }));
    state.loadBundle();
    expect(state.snapshot.bundle.status).toBe("loading");

    state.setActiveRun(makeRun({ id: "r2", status: "created" }));
    // Bundle from the previous run was cleared; new one is idle.
    expect(state.snapshot.bundle.status).toBe("idle");
    expect(stubs.getPromotionBundle.calls[0].aborted).toBe(true);
    state.dispose();
  });

  it("loadBundle populates bundle state and can be cleared", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();
    state.setActiveRun(makeRun({ id: "r1", status: "applied" }));

    state.loadBundle();
    stubs.getPromotionBundle.resolve(ok(makeBundle({ export_id: "b1" })));
    await flush();

    if (state.snapshot.bundle.status !== "loaded") throw new Error("expected loaded");
    expect(state.snapshot.bundle.data.export_id).toBe("b1");

    state.clearBundle();
    expect(state.snapshot.bundle.status).toBe("idle");
    state.dispose();
  });

  it("setActiveRun(null) returns the wizard to the create step", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({ workspaceId: "ws", fetchers });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();
    state.setActiveRun(makeRun({ id: "r1", status: "created" }));
    expect(state.currentStep()).toBe("drift_check");
    state.setActiveRun(null);
    expect(state.snapshot.activeRun).toBeNull();
    expect(state.currentStep()).toBe("create");
    state.dispose();
  });
});

describe("event dispatcher integration", () => {
  it("subscribes for every provided connection id and refreshes on events", async () => {
    const dispatcher = createFakeDispatcher();
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({
      workspaceId: "ws",
      fetchers,
      eventDispatcher: dispatcher,
      eventConnectionIds: ["conn-src", "conn-tgt"],
    });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();

    expect(dispatcher.registered.map((r) => r.connectionId).sort()).toEqual(
      ["conn-src", "conn-tgt"].sort()
    );
    expect(dispatcher.registered.every((r) => r.target === "timeline")).toBe(true);

    dispatcher.fire({
      target: "timeline",
      connectionId: "conn-src",
      migrationId: null,
      eventKind: "migration_applied",
      cause: "event",
      raw: null,
    });
    // A second listEnvironments call fired as a fall-through refresh.
    expect(stubs.listEnvironments.calls.length).toBeGreaterThanOrEqual(2);
    state.dispose();
  });
});

describe("dispose", () => {
  it("aborts environments, run, and bundle reads and stops the poller", async () => {
    const scheduler = createFakeScheduler();
    const { stubs, fetchers } = createStubs();
    const state = createMigrationPromotionState({
      workspaceId: "ws",
      fetchers,
      scheduler,
      pollIntervalMs: 1,
    });
    stubs.listEnvironments.resolve(ok({ items: [], total: 0 }));
    await flush();
    state.setActiveRun(makeRun({ id: "r1", status: "importing" }));
    state.loadBundle();

    state.dispose();
    expect(scheduler.pending).toBe(0);
    expect(stubs.getPromotionBundle.calls[0].aborted).toBe(true);
  });
});
