import { describe, it, expect, vi } from "vitest";
import type {
  ApiFailure,
  ApiResult,
  ApiSuccess,
  MigrationApprovalCommentResponse,
  MigrationApprovalRequestResponse,
  MigrationApprovalStatusResponse,
  MigrationPaginatedList,
  TeamsWorkspaceMember,
} from "#lib/api/types.ts";
import {
  createApprovalQueueState,
  reviewerDisplayName,
  type ApprovalQueueFetchers,
} from "./approval-queue-state.svelte";
import type { ApprovalPollRegistry, ApprovalPoller } from "./approval-poll-registry.svelte";
import type {
  MigrationEventRefreshDispatcher,
  MigrationRefreshHandler,
  MigrationRefreshRegistration,
} from "./event-refresh-dispatcher.svelte";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function ok<T>(data: T): ApiSuccess<T> {
  return {
    ok: true,
    data,
    meta: { status: 200, headers: new Headers(), contentType: "application/json" },
  };
}

function failure(status: number, code: string, message = `mock ${code}`): ApiFailure {
  return {
    ok: false,
    error: { error: code, detail: { code, message }, status },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

function makeRequest(
  overrides: Partial<MigrationApprovalRequestResponse> = {}
): MigrationApprovalRequestResponse {
  return {
    id: "req-1",
    workspace_id: "ws-1",
    connection_id: "conn-1",
    migration_id: "mig-1",
    status: "pending",
    risk_level: "normal",
    reason: "needs review",
    required_approvals: 1,
    received_approvals: 0,
    created_by: "user-a",
    backup_id: null,
    expires_at: null,
    created_at: "2024-01-01T00:00:00Z",
    updated_at: "2024-01-01T00:00:00Z",
    reviewers: [],
    ...overrides,
  };
}

function makeList(
  items: MigrationApprovalRequestResponse[],
  extras: Partial<MigrationPaginatedList<MigrationApprovalRequestResponse>> = {}
): MigrationPaginatedList<MigrationApprovalRequestResponse> {
  return {
    items,
    total: items.length,
    limit: 50,
    offset: 0,
    ...extras,
  };
}

function makeCommentList(
  items: MigrationApprovalCommentResponse[] = []
): MigrationPaginatedList<MigrationApprovalCommentResponse> {
  return { items, total: items.length, limit: 50, offset: 0 };
}

function makeFetchers(overrides: Partial<ApprovalQueueFetchers> = {}): ApprovalQueueFetchers {
  return {
    listConnectionApprovalRequests: vi.fn().mockResolvedValue(ok(makeList([makeRequest()]))),
    listApprovalComments: vi.fn().mockResolvedValue(ok(makeCommentList())),
    classifyFailure: (f: ApiFailure) => {
      const code =
        (f.error.detail && typeof f.error.detail === "object" && "code" in f.error.detail
          ? (f.error.detail as { code?: string }).code
          : undefined) ?? f.error.error;
      return code;
    },
    ...overrides,
  };
}

function makeStatus(
  overrides: Partial<MigrationApprovalStatusResponse> = {}
): MigrationApprovalStatusResponse {
  return {
    migration_id: "mig-1",
    approval_required: true,
    status: "pending",
    approval_request_id: "req-1",
    required_approvals: 1,
    received_approvals: 0,
    reviewers: [],
    rejection_reason: null,
    expires_at: null,
    ...overrides,
  };
}

function makeFakePoller(migrationId: string): ApprovalPoller {
  const state = { running: false, disposed: false };
  return {
    get migrationId() {
      return migrationId;
    },
    get running() {
      return state.running;
    },
    get disposed() {
      return state.disposed;
    },
    get lastStatus() {
      return null;
    },
    start() {
      state.running = true;
    },
    stop() {
      state.running = false;
    },
    dispose() {
      state.disposed = true;
    },
  };
}

function makeFakeRegistry(): {
  registry: ApprovalPollRegistry;
  calls: {
    register: Array<{
      migrationId: string;
      onUpdate: (status: MigrationApprovalStatusResponse) => void;
    }>;
    deregister: string[];
  };
} {
  const pollers = new Map<string, ApprovalPoller>();
  const calls = {
    register: [] as Array<{
      migrationId: string;
      onUpdate: (status: MigrationApprovalStatusResponse) => void;
    }>,
    deregister: [] as string[],
  };
  const registry: ApprovalPollRegistry = {
    get connectionId() {
      return "conn-1";
    },
    get disposed() {
      return false;
    },
    register(migrationId, onUpdate) {
      calls.register.push({ migrationId, onUpdate });
      const existing = pollers.get(migrationId);
      if (existing) return existing;
      const poller = makeFakePoller(migrationId);
      pollers.set(migrationId, poller);
      return poller;
    },
    get(migrationId) {
      return pollers.get(migrationId);
    },
    deregister(migrationId) {
      calls.deregister.push(migrationId);
      const poller = pollers.get(migrationId);
      poller?.dispose();
      pollers.delete(migrationId);
    },
    dispose() {
      for (const p of pollers.values()) p.dispose();
      pollers.clear();
    },
  };
  return { registry, calls };
}

function makeFakeDispatcher(): {
  dispatcher: MigrationEventRefreshDispatcher;
  registrations: MigrationRefreshRegistration[];
  fire: (handler: MigrationRefreshHandler | undefined) => void;
} {
  const registrations: MigrationRefreshRegistration[] = [];
  return {
    registrations,
    dispatcher: {
      register(reg) {
        registrations.push(reg);
        return () => {};
      },
      hydrateAll() {},
      dispose() {},
    },
    fire(handler) {
      handler?.({
        target: "approval_queue",
        connectionId: "conn-1",
        migrationId: null,
        eventKind: "approval_request_created",
        cause: "event",
        raw: null,
      });
    },
  };
}

// ─── list load ─────────────────────────────────────────────────────────────

describe("createApprovalQueueState — list load", () => {
  it("initial load populates the paginated list", async () => {
    const request = makeRequest({ id: "req-1", migration_id: "mig-1" });
    const fetchers = makeFetchers({
      listConnectionApprovalRequests: vi
        .fn()
        .mockResolvedValue(ok(makeList([request], { total: 42, limit: 25, offset: 0 }))),
    });

    const state = createApprovalQueueState({
      connectionId: "conn-1",
      fetchers,
      filters: { limit: 25 },
    });
    await flush();

    expect(state.snapshot.list.status).toBe("loaded");
    if (state.snapshot.list.status === "loaded") {
      expect(state.snapshot.list.data.items).toHaveLength(1);
      expect(state.snapshot.list.data.total).toBe(42);
    }
    expect(state.snapshot.rows["req-1"].migrationId).toBe("mig-1");

    state.dispose();
  });

  it("propagates filters into the fetch params", async () => {
    const fetchers = makeFetchers();
    const state = createApprovalQueueState({
      connectionId: "conn-1",
      fetchers,
      filters: {
        status: "pending",
        riskLevel: "risky",
        migrationId: "mig-9",
        createdBy: "u-2",
        expiresBefore: "2026-07-01T00:00:00.000Z",
        expiresAfter: "2026-06-01T00:00:00.000Z",
        sortBy: "risk_level",
        sortDirection: "asc",
        limit: 10,
        offset: 20,
      },
    });
    await flush();

    const call = (
      fetchers.listConnectionApprovalRequests as unknown as { mock: { calls: unknown[][] } }
    ).mock.calls[0];
    expect(call[1]).toEqual({
      status: "pending",
      risk_level: "risky",
      migration_id: "mig-9",
      created_by: "u-2",
      expires_before: "2026-07-01T00:00:00.000Z",
      expires_after: "2026-06-01T00:00:00.000Z",
      sort_by: "risk_level",
      sort_direction: "asc",
      limit: 10,
      offset: 20,
    });

    state.dispose();
  });

  it("clamps limit to the documented 1-100 range", async () => {
    const fetchers = makeFetchers();
    const state = createApprovalQueueState({
      connectionId: "conn-1",
      fetchers,
      filters: { limit: 500 },
    });
    await flush();

    const call = (
      fetchers.listConnectionApprovalRequests as unknown as { mock: { calls: unknown[][] } }
    ).mock.calls[0];
    expect((call[1] as { limit: number }).limit).toBe(100);

    state.dispose();
  });

  it("classifies list failures via the injected classifier", async () => {
    const fetchers = makeFetchers({
      listConnectionApprovalRequests: vi
        .fn()
        .mockResolvedValue(failure(403, "insufficient_role", "Forbidden")),
    });

    const state = createApprovalQueueState({ connectionId: "conn-1", fetchers });
    await flush();

    expect(state.snapshot.list.status).toBe("error");
    if (state.snapshot.list.status === "error") {
      expect(state.snapshot.list.failureType).toBe("insufficient_role");
      expect(state.snapshot.list.message).toBe("Forbidden");
    }

    state.dispose();
  });

  it("setFilters triggers a fresh loading round", async () => {
    const fetchers = makeFetchers();
    const state = createApprovalQueueState({ connectionId: "conn-1", fetchers });
    await flush();

    state.setFilters({ status: "approved", offset: 0 });
    expect(state.snapshot.loading).toBe(true);
    await flush();

    const calls = (
      fetchers.listConnectionApprovalRequests as unknown as { mock: { calls: unknown[][] } }
    ).mock.calls;
    expect(calls[calls.length - 1][1]).toMatchObject({ status: "approved" });

    state.dispose();
  });

  it("refresh() drops a stale response on a new generation", async () => {
    let resolveFirst!: (
      v: ApiResult<MigrationPaginatedList<MigrationApprovalRequestResponse>>
    ) => void;
    const first = new Promise<ApiResult<MigrationPaginatedList<MigrationApprovalRequestResponse>>>(
      (resolve) => {
        resolveFirst = resolve;
      }
    );
    const secondPayload = ok(makeList([makeRequest({ id: "req-second" })]));
    const fetchers = makeFetchers({
      listConnectionApprovalRequests: vi
        .fn()
        .mockReturnValueOnce(first)
        .mockResolvedValueOnce(secondPayload),
    });

    const state = createApprovalQueueState({ connectionId: "conn-1", fetchers });
    state.refresh();
    await flush();

    // Resolve the stale first request — should be discarded, second response wins.
    resolveFirst(ok(makeList([makeRequest({ id: "req-stale" })])));
    await flush();

    if (state.snapshot.list.status === "loaded") {
      expect(state.snapshot.list.data.items[0].id).toBe("req-second");
    } else {
      throw new Error(`expected loaded, got ${state.snapshot.list.status}`);
    }

    state.dispose();
  });

  it("preserves per-row expansion state across refreshes", async () => {
    const request = makeRequest({ id: "req-1", migration_id: "mig-1" });
    const fetchers = makeFetchers({
      listConnectionApprovalRequests: vi.fn().mockResolvedValue(ok(makeList([request]))),
      listApprovalComments: vi.fn().mockResolvedValue(ok(makeCommentList())),
    });

    const state = createApprovalQueueState({ connectionId: "conn-1", fetchers });
    await flush();

    state.expandRequest("req-1");
    await flush();
    expect(state.snapshot.expandedRequestId).toBe("req-1");
    expect(state.snapshot.rows["req-1"].expanded).toBe(true);

    state.refresh();
    await flush();

    expect(state.snapshot.expandedRequestId).toBe("req-1");
    expect(state.snapshot.rows["req-1"].expanded).toBe(true);

    state.dispose();
  });

  it("drops expandedRequestId when the request leaves the page", async () => {
    const req1 = makeRequest({ id: "req-1" });
    const req2 = makeRequest({ id: "req-2", migration_id: "mig-2" });
    const fetchers = makeFetchers({
      listConnectionApprovalRequests: vi
        .fn()
        .mockResolvedValueOnce(ok(makeList([req1])))
        .mockResolvedValueOnce(ok(makeList([req2]))),
    });

    const state = createApprovalQueueState({ connectionId: "conn-1", fetchers });
    await flush();
    state.expandRequest("req-1");
    await flush();
    expect(state.snapshot.expandedRequestId).toBe("req-1");

    state.refresh();
    await flush();
    expect(state.snapshot.expandedRequestId).toBeNull();

    state.dispose();
  });
});

// ─── expand / collapse ────────────────────────────────────────────────────

describe("createApprovalQueueState — expand / collapse", () => {
  it("expand starts a poller and loads comments", async () => {
    const request = makeRequest({ id: "req-1", migration_id: "mig-1" });
    const fetchers = makeFetchers({
      listConnectionApprovalRequests: vi.fn().mockResolvedValue(ok(makeList([request]))),
      listApprovalComments: vi.fn().mockResolvedValue(
        ok(
          makeCommentList([
            {
              id: "c-1",
              workspace_id: "ws-1",
              connection_id: "conn-1",
              approval_request_id: "req-1",
              migration_id: "mig-1",
              author_id: "user-a",
              comment: "LGTM",
              created_at: "2024-01-01T00:00:00Z",
            },
          ])
        )
      ),
    });
    const { registry, calls } = makeFakeRegistry();

    const state = createApprovalQueueState({
      connectionId: "conn-1",
      fetchers,
      pollRegistry: registry,
    });
    await flush();

    state.expandRequest("req-1");
    await flush();

    expect(calls.register).toHaveLength(1);
    expect(calls.register[0].migrationId).toBe("mig-1");
    expect(state.snapshot.rows["req-1"].comments.status).toBe("loaded");
    if (state.snapshot.rows["req-1"].comments.status === "loaded") {
      expect(state.snapshot.rows["req-1"].comments.data[0].comment).toBe("LGTM");
    }

    state.dispose();
  });

  it("loadMoreComments appends the next page and stops once total is reached", async () => {
    const request = makeRequest({ id: "req-1", migration_id: "mig-1" });
    const firstPage = makeCommentList([
      {
        id: "c-1",
        workspace_id: "ws-1",
        connection_id: "conn-1",
        approval_request_id: "req-1",
        migration_id: "mig-1",
        author_id: "user-a",
        comment: "first",
        created_at: "2024-01-01T00:00:00Z",
      },
    ]);
    firstPage.total = 2;
    const secondPage = makeCommentList([
      {
        id: "c-2",
        workspace_id: "ws-1",
        connection_id: "conn-1",
        approval_request_id: "req-1",
        migration_id: "mig-1",
        author_id: "user-b",
        comment: "second",
        created_at: "2024-01-02T00:00:00Z",
      },
    ]);
    secondPage.total = 2;
    secondPage.offset = 1;

    const listApprovalComments = vi
      .fn()
      .mockResolvedValueOnce(ok(firstPage))
      .mockResolvedValueOnce(ok(secondPage));
    const fetchers = makeFetchers({
      listConnectionApprovalRequests: vi.fn().mockResolvedValue(ok(makeList([request]))),
      listApprovalComments,
    });

    const state = createApprovalQueueState({ connectionId: "conn-1", fetchers });
    await flush();
    state.expandRequest("req-1");
    await flush();

    expect(state.snapshot.rows["req-1"].commentsTotal).toBe(2);
    expect(
      state.snapshot.rows["req-1"].comments.status === "loaded" &&
        state.snapshot.rows["req-1"].comments.data
    ).toHaveLength(1);

    state.loadMoreComments("req-1");
    await flush();

    const row = state.snapshot.rows["req-1"];
    expect(row.comments.status).toBe("loaded");
    if (row.comments.status === "loaded") {
      expect(row.comments.data.map((c) => c.id)).toEqual(["c-1", "c-2"]);
    }
    expect(row.commentsLoadingMore).toBe(false);

    const secondCall = listApprovalComments.mock.calls[1];
    expect(secondCall[2]).toMatchObject({ offset: 1 });

    state.dispose();
  });

  it("expand collapses the previously expanded row and deregisters its poller", async () => {
    const req1 = makeRequest({ id: "req-1", migration_id: "mig-1" });
    const req2 = makeRequest({ id: "req-2", migration_id: "mig-2" });
    const fetchers = makeFetchers({
      listConnectionApprovalRequests: vi.fn().mockResolvedValue(ok(makeList([req1, req2]))),
    });
    const { registry, calls } = makeFakeRegistry();

    const state = createApprovalQueueState({
      connectionId: "conn-1",
      fetchers,
      pollRegistry: registry,
    });
    await flush();

    state.expandRequest("req-1");
    state.expandRequest("req-2");
    await flush();

    expect(state.snapshot.expandedRequestId).toBe("req-2");
    expect(calls.deregister).toContain("mig-1");
    expect(state.snapshot.rows["req-1"].expanded).toBe(false);

    state.dispose();
  });

  it("collapseRequest clears expansion and deregisters the poller", async () => {
    const request = makeRequest({ id: "req-1", migration_id: "mig-1" });
    const fetchers = makeFetchers({
      listConnectionApprovalRequests: vi.fn().mockResolvedValue(ok(makeList([request]))),
    });
    const { registry, calls } = makeFakeRegistry();

    const state = createApprovalQueueState({
      connectionId: "conn-1",
      fetchers,
      pollRegistry: registry,
    });
    await flush();

    state.expandRequest("req-1");
    await flush();
    state.collapseRequest();

    expect(state.snapshot.expandedRequestId).toBeNull();
    expect(calls.deregister).toContain("mig-1");

    state.dispose();
  });

  it("expand handles comment load failure without crashing", async () => {
    const request = makeRequest({ id: "req-1", migration_id: "mig-1" });
    const fetchers = makeFetchers({
      listConnectionApprovalRequests: vi.fn().mockResolvedValue(ok(makeList([request]))),
      listApprovalComments: vi
        .fn()
        .mockResolvedValue(failure(404, "approval_request_not_found", "Not found")),
    });

    const state = createApprovalQueueState({ connectionId: "conn-1", fetchers });
    await flush();
    state.expandRequest("req-1");
    await flush();

    expect(state.snapshot.rows["req-1"].comments.status).toBe("error");
    if (state.snapshot.rows["req-1"].comments.status === "error") {
      expect(state.snapshot.rows["req-1"].comments.failureType).toBe("approval_request_not_found");
    }

    state.dispose();
  });

  it("applyStatusUpdate merges an external status into the matching row", async () => {
    const request = makeRequest({ id: "req-1", migration_id: "mig-1" });
    const fetchers = makeFetchers({
      listConnectionApprovalRequests: vi.fn().mockResolvedValue(ok(makeList([request]))),
    });

    const state = createApprovalQueueState({ connectionId: "conn-1", fetchers });
    await flush();

    const approved = makeStatus({ status: "approved" });
    state.applyStatusUpdate("mig-1", approved);

    const row = state.snapshot.rows["req-1"];
    expect(row.status.status).toBe("loaded");
    if (row.status.status === "loaded") expect(row.status.data.status).toBe("approved");

    state.dispose();
  });
});

// ─── event dispatch ────────────────────────────────────────────────────────

describe("createApprovalQueueState — event dispatch", () => {
  it("subscribes to approval_queue and refreshes on fire", async () => {
    const fetchers = makeFetchers();
    const { dispatcher, registrations, fire } = makeFakeDispatcher();

    const state = createApprovalQueueState({
      connectionId: "conn-1",
      fetchers,
      eventDispatcher: dispatcher,
    });
    await flush();
    const before = (
      fetchers.listConnectionApprovalRequests as unknown as { mock: { calls: unknown[][] } }
    ).mock.calls.length;

    expect(registrations).toHaveLength(1);
    expect(registrations[0].target).toBe("approval_queue");
    fire(registrations[0].handler);
    await flush();

    const after = (
      fetchers.listConnectionApprovalRequests as unknown as { mock: { calls: unknown[][] } }
    ).mock.calls.length;
    expect(after).toBeGreaterThan(before);

    state.dispose();
  });
});

// ─── § 4.7.6 reviewer display name resolution ─────────────────────────────

describe("reviewerDisplayName", () => {
  const members: TeamsWorkspaceMember[] = [
    { user_id: "u-1", name: "Alice", role: "admin", joined_at: "2024-01-01T00:00:00Z" },
    { user_id: "u-2", name: "Bob", role: "editor", joined_at: "2024-01-01T00:00:00Z" },
  ];

  it("returns the current member's name", () => {
    expect(reviewerDisplayName("u-1", members)).toBe("Alice");
  });

  it("returns 'Former member' when the id no longer maps to a current member", () => {
    expect(reviewerDisplayName("u-gone", members)).toBe("Former member");
  });

  it("does not leak the raw id in the fallback", () => {
    expect(reviewerDisplayName("u-gone", members)).not.toContain("u-gone");
  });
});
