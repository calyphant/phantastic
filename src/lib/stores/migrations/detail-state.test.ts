import { describe, it, expect, vi } from "vitest";
import type {
  ApiFailure,
  ApiResult,
  ApiSuccess,
  ExportMigrationResponse,
  MigrationApprovalStatusResponse,
  MigrationConflictDiffResponse,
  MigrationExplainConflictsResponse,
  MigrationResponse,
  MigrationSuggestRenameResolutionResponse,
} from "$lib/api/types";
import {
  DETAIL_PANEL_TABS,
  createMigrationDetailState,
  type DetailFetchers,
} from "./detail-state.svelte";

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

interface FetcherStub<T> {
  fetch: (
    connectionId: string,
    migrationId: string,
    signal: AbortSignal,
    ...rest: unknown[]
  ) => Promise<ApiResult<T>>;
  calls: Array<{ migrationId: string; aborted: boolean; extra: unknown[] }>;
  resolve: (result: ApiResult<T>) => void;
  reject: (err: unknown) => void;
}

function createStub<T>(): FetcherStub<T> {
  const calls: FetcherStub<T>["calls"] = [];
  const deferreds: Array<Deferred<ApiResult<T>>> = [];
  return {
    fetch: (_connectionId, migrationId, signal, ...extra) => {
      const index = calls.length;
      calls.push({ migrationId, aborted: false, extra });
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
  get: FetcherStub<MigrationResponse>;
  approvalStatus: FetcherStub<MigrationApprovalStatusResponse>;
  conflictDiff: FetcherStub<MigrationConflictDiffResponse>;
  explainConflicts: FetcherStub<MigrationExplainConflictsResponse>;
  suggestRenameResolution: FetcherStub<MigrationSuggestRenameResolutionResponse>;
  export: FetcherStub<ExportMigrationResponse>;
  events: FetcherStub<{ items: unknown[] }>;
  classifyFailure: ReturnType<typeof vi.fn>;
}

function createStubs(): { stubs: Stubs; fetchers: DetailFetchers } {
  const stubs: Stubs = {
    get: createStub<MigrationResponse>(),
    approvalStatus: createStub<MigrationApprovalStatusResponse>(),
    conflictDiff: createStub<MigrationConflictDiffResponse>(),
    explainConflicts: createStub<MigrationExplainConflictsResponse>(),
    suggestRenameResolution: createStub<MigrationSuggestRenameResolutionResponse>(),
    export: createStub<ExportMigrationResponse>(),
    events: createStub<{ items: unknown[] }>(),
    // Route by http status so tests can steer without hand-building envelopes.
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
  const fetchers: DetailFetchers = {
    get: (id, mid, signal) => stubs.get.fetch(id, mid, signal),
    approvalStatus: (id, mid, signal) => stubs.approvalStatus.fetch(id, mid, signal),
    conflictDiff: (id, mid, schemaName, signal) =>
      stubs.conflictDiff.fetch(id, mid, signal, schemaName),
    explainConflicts: (id, mid, signal) => stubs.explainConflicts.fetch(id, mid, signal),
    suggestRenameResolution: (id, mid, signal) =>
      stubs.suggestRenameResolution.fetch(id, mid, signal),
    export: (id, mid, signal) => stubs.export.fetch(id, mid, signal),
    listEvents: (id, mid, signal) => stubs.events.fetch(id, mid, signal),
    classifyFailure: stubs.classifyFailure as unknown as DetailFetchers["classifyFailure"],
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

function approvalStatus(
  overrides: Partial<MigrationApprovalStatusResponse> = {}
): MigrationApprovalStatusResponse {
  return {
    migration_id: "mig-1",
    approval_required: false,
    status: "not_required",
    approval_request_id: null,
    required_approvals: 0,
    received_approvals: 0,
    reviewers: [],
    rejection_reason: null,
    expires_at: null,
    ...overrides,
  } as MigrationApprovalStatusResponse;
}

function conflictDiff(
  overrides: Partial<MigrationConflictDiffResponse> = {}
): MigrationConflictDiffResponse {
  return {
    contract: "migration_conflict_diff.v1",
    migration_id: "mig-1",
    connection_id: "conn-1",
    series_id: "series-1",
    projection_complete: true,
    unsupported_sql_fragments: [],
    before_live_object_summary: {},
    incoming_projected_object_summary: {},
    pending_projected_object_summary: {},
    final_projected_object_if_applied_in_current_order: {},
    conflicts_by_object: [],
    sql_preview: {},
    recommended_actions: [],
    ...overrides,
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("createMigrationDetailState", () => {
  it("exposes the tab set from the surface map in the fixed order", () => {
    expect(DETAIL_PANEL_TABS).toEqual(["overview", "sql", "conflicts", "approvals", "events"]);
  });

  it("selects a migration and eagerly loads get + approvalStatus", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationDetailState({ connectionId: "conn-1", fetchers });
    state.selectMigration("mig-1");

    expect(state.snapshot.migration.status).toBe("loading");
    expect(state.snapshot.approval.status).toBe("loading");
    expect(stubs.get.calls).toHaveLength(1);
    expect(stubs.approvalStatus.calls).toHaveLength(1);

    stubs.get.resolve(ok(migration()));
    stubs.approvalStatus.resolve(ok(approvalStatus()));
    await flush();

    expect(state.snapshot.migration.status).toBe("loaded");
    expect(state.snapshot.approval.status).toBe("loaded");
    if (state.snapshot.migration.status === "loaded") {
      expect(state.snapshot.migration.data.label).toBe("add column");
    }
  });

  it("maps migration_not_found to the not_found state", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationDetailState({ connectionId: "conn-1", fetchers });
    state.selectMigration("missing");

    stubs.get.resolve(domainFailure(404, "migration_not_found"));
    stubs.approvalStatus.resolve(ok(approvalStatus()));
    await flush();

    expect(state.snapshot.migration.status).toBe("not_found");
  });

  it("classifier's bare not_found also maps to the not_found state", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationDetailState({ connectionId: "conn-1", fetchers });
    state.selectMigration("missing");

    // The classifier can return "not_found" on a 404 without a domain code —
    // the panel treats that the same as migration_not_found.
    stubs.get.resolve({
      ok: false,
      error: { error: "not_found", detail: null, status: 404 },
      meta: { status: 404, headers: new Headers(), contentType: "application/json" },
    });
    stubs.approvalStatus.resolve(ok(approvalStatus()));
    await flush();

    expect(state.snapshot.migration.status).toBe("not_found");
  });

  it("surfaces export failures on the export slot without clobbering migration", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationDetailState({ connectionId: "conn-1", fetchers });
    state.selectMigration("mig-1");
    stubs.get.resolve(ok(migration()));
    stubs.approvalStatus.resolve(ok(approvalStatus()));
    await flush();

    state.requestExport();
    expect(state.snapshot.exportResult.status).toBe("loading");
    stubs.export.resolve(domainFailure(500, "export_failed", "export failed"));
    await flush();

    expect(state.snapshot.exportResult.status).toBe("error");
    if (state.snapshot.exportResult.status === "error") {
      expect(state.snapshot.exportResult.message).toBe("export failed");
    }
    expect(state.snapshot.migration.status).toBe("loaded");
  });

  it("keeps partial-projection diff on the loaded slot instead of collapsing to an error", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationDetailState({ connectionId: "conn-1", fetchers });
    state.selectMigration("mig-1");
    stubs.get.resolve(ok(migration()));
    stubs.approvalStatus.resolve(ok(approvalStatus()));
    await flush();

    state.setTab("conflicts");
    expect(stubs.conflictDiff.calls).toHaveLength(1);

    stubs.conflictDiff.resolve(
      ok(
        conflictDiff({
          projection_complete: false,
          unsupported_sql_fragments: [{ statement_index: 0, reason: "DDL not supported" }],
        })
      )
    );
    await flush();

    expect(state.snapshot.conflictDiff.status).toBe("loaded");
    if (state.snapshot.conflictDiff.status === "loaded") {
      expect(state.snapshot.conflictDiff.data.projection_complete).toBe(false);
      expect(state.snapshot.conflictDiff.data.unsupported_sql_fragments).toHaveLength(1);
    }
  });

  it("AI explanation failure does not touch conflictDiff", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationDetailState({ connectionId: "conn-1", fetchers });
    state.selectMigration("mig-1");
    stubs.get.resolve(ok(migration()));
    stubs.approvalStatus.resolve(ok(approvalStatus()));
    await flush();

    state.setTab("conflicts");
    stubs.conflictDiff.resolve(ok(conflictDiff()));
    await flush();
    expect(state.snapshot.conflictDiff.status).toBe("loaded");

    state.requestAiExplanation();
    stubs.explainConflicts.resolve(domainFailure(503, "ai_unavailable"));
    await flush();

    expect(state.snapshot.aiExplanation.status).toBe("error");
    expect(state.snapshot.conflictDiff.status).toBe("loaded");
  });

  it("aborts stale sub-loads and drops their late responses on migration id change", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationDetailState({ connectionId: "conn-1", fetchers });
    state.selectMigration("mig-1");
    expect(stubs.get.calls[0].migrationId).toBe("mig-1");

    state.selectMigration("mig-2");
    expect(stubs.get.calls[0].aborted).toBe(true);
    expect(stubs.approvalStatus.calls[0].aborted).toBe(true);
    expect(stubs.get.calls[1].migrationId).toBe("mig-2");

    // Late response for the old id must not clobber the new selection.
    stubs.get.resolve(ok(migration({ id: "mig-1", label: "stale" })));
    stubs.approvalStatus.resolve(ok(approvalStatus({ migration_id: "mig-1" })));
    await flush();
    expect(state.snapshot.migration.status).toBe("loading");

    stubs.get.resolve(ok(migration({ id: "mig-2", label: "fresh" })));
    stubs.approvalStatus.resolve(ok(approvalStatus({ migration_id: "mig-2" })));
    await flush();
    if (state.snapshot.migration.status === "loaded") {
      expect(state.snapshot.migration.data.label).toBe("fresh");
    }
  });

  it("dispose aborts everything and drops later responses", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationDetailState({ connectionId: "conn-1", fetchers });
    state.selectMigration("mig-1");
    state.dispose();
    expect(stubs.get.calls[0].aborted).toBe(true);
    expect(stubs.approvalStatus.calls[0].aborted).toBe(true);

    stubs.get.resolve(ok(migration()));
    stubs.approvalStatus.resolve(ok(approvalStatus()));
    await flush();
    expect(state.snapshot.migration.status).toBe("loading");

    // Further selectMigration calls after dispose are no-ops.
    state.selectMigration("mig-2");
    expect(stubs.get.calls).toHaveLength(1);
  });

  it("re-fires conflictDiff when the schema selector changes and aborts the prior load", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationDetailState({ connectionId: "conn-1", fetchers });
    state.selectMigration("mig-1");
    stubs.get.resolve(ok(migration()));
    stubs.approvalStatus.resolve(ok(approvalStatus()));
    await flush();

    state.setTab("conflicts");
    expect(stubs.conflictDiff.calls).toHaveLength(1);
    expect(stubs.conflictDiff.calls[0].extra[0]).toBeNull();

    state.setConflictDiffSchema("public");
    expect(stubs.conflictDiff.calls[0].aborted).toBe(true);
    expect(stubs.conflictDiff.calls).toHaveLength(2);
    expect(stubs.conflictDiff.calls[1].extra[0]).toBe("public");

    stubs.conflictDiff.resolve(ok(conflictDiff()));
    stubs.conflictDiff.resolve(ok(conflictDiff()));
    await flush();
    expect(state.snapshot.conflictDiff.status).toBe("loaded");
  });

  it("does not lazy-load conflictDiff or events until the tab is entered", async () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationDetailState({ connectionId: "conn-1", fetchers });
    state.selectMigration("mig-1");
    stubs.get.resolve(ok(migration()));
    stubs.approvalStatus.resolve(ok(approvalStatus()));
    await flush();

    expect(stubs.conflictDiff.calls).toHaveLength(0);
    expect(stubs.events.calls).toHaveLength(0);

    state.setTab("events");
    expect(stubs.events.calls).toHaveLength(1);
  });

  it("selectMigration(null) closes the panel and clears state", () => {
    const { stubs, fetchers } = createStubs();
    const state = createMigrationDetailState({ connectionId: "conn-1", fetchers });
    state.selectMigration("mig-1");
    state.selectMigration(null);
    expect(state.snapshot.migrationId).toBeNull();
    expect(state.snapshot.migration.status).toBe("idle");
    expect(stubs.get.calls[0].aborted).toBe(true);
  });
});
