import { describe, expect, it, vi } from "vitest";
import type {
  ApiFailure,
  ApiResult,
  ApiSuccess,
  MigrationSeriesSimulationDetail,
  MigrationSimulationRequest,
} from "#lib/api/types.ts";
import { createSimulationPreviewState, validateSimulationFilters } from "./simulation-preview-state.svelte";

function makeDetail(
  overrides: Partial<MigrationSeriesSimulationDetail> = {}
): MigrationSeriesSimulationDetail {
  return {
    contract: "migration_series_simulation.v1",
    live_state: { base_schema_epoch: 1 },
    pending_projected_state: {},
    source_mappings: [],
    unsupported_sql_fragments: [],
    warnings: [],
    simulation_errors: [],
    validation_summary: {},
    dependency_graph: {},
    projection_complete: true,
    projection_confidence: "full",
    projection_completeness: {},
    unsupported_or_uncertain_state: false,
    base_schema_epoch_used: 1,
    pending_head_migration_used: null,
    projected_schema_epoch_marker: "base:2:tail:none",
    ordered_migrations_included: [],
    ...overrides,
  };
}

function ok<T>(data: T): ApiSuccess<T> {
  return {
    ok: true,
    data,
    meta: { status: 200, headers: new Headers(), contentType: "application/json" },
  };
}

function failure(status: number, message: string): ApiFailure {
  return {
    ok: false,
    error: { error: "server_error", detail: { message }, status },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

describe("createSimulationPreviewState", () => {
  it("cannot run without a series id", async () => {
    const state = createSimulationPreviewState({
      connectionId: "conn-1",
      fetch: async () => ok(makeDetail()),
    });
    expect(state.canRun).toBe(false);
    await state.run();
    expect(state.snapshot.phase.kind).toBe("idle");
    state.dispose();
  });

  it("runs and lands on `ready` with lastRun recorded", async () => {
    let capturedBody: MigrationSimulationRequest | null = null;
    const state = createSimulationPreviewState({
      connectionId: "conn-1",
      seriesId: "series-1",
      fetch: async (_id, _sid, body) => {
        capturedBody = body;
        return ok(makeDetail({ projection_confidence: "partial" }));
      },
    });
    state.setFilters({ schema_name: "public", target_kind: "table", table_name: "users" });
    await state.run();
    expect(capturedBody).toEqual({
      schema_name: "public",
      target_kind: "table",
      table_name: "users",
    });
    expect(state.snapshot.phase.kind).toBe("ready");
    if (state.snapshot.phase.kind === "ready") {
      expect(state.snapshot.phase.data.projection_confidence).toBe("partial");
    }
    expect(state.snapshot.lastRun?.seriesId).toBe("series-1");
    expect(state.stale).toBe(false);
    state.dispose();
  });

  it("marks the snapshot stale when filters change after a run", async () => {
    const state = createSimulationPreviewState({
      connectionId: "conn-1",
      seriesId: "series-1",
      fetch: async () => ok(makeDetail()),
    });
    await state.run();
    expect(state.stale).toBe(false);
    state.setFilters({ schema_name: "audit" });
    expect(state.stale).toBe(true);
    // Reverting also clears staleness.
    state.setFilters({ schema_name: "" });
    expect(state.stale).toBe(false);
    state.dispose();
  });

  it("clears results and resets to idle when the series changes", async () => {
    const state = createSimulationPreviewState({
      connectionId: "conn-1",
      seriesId: "series-1",
      fetch: async () => ok(makeDetail()),
    });
    await state.run();
    expect(state.snapshot.phase.kind).toBe("ready");
    state.setSeries("series-2");
    expect(state.snapshot.phase.kind).toBe("idle");
    expect(state.snapshot.lastRun).toBeNull();
    state.dispose();
  });

  it("drops a late response when the series id changed during flight", async () => {
    let resolveFetch!: (r: ApiResult<MigrationSeriesSimulationDetail>) => void;
    const state = createSimulationPreviewState({
      connectionId: "conn-1",
      seriesId: "series-1",
      fetch: () =>
        new Promise<ApiResult<MigrationSeriesSimulationDetail>>((resolve) => {
          resolveFetch = resolve;
        }),
    });
    void state.run();
    state.setSeries("series-2");
    resolveFetch(ok(makeDetail()));
    await Promise.resolve();
    await Promise.resolve();
    // The `setSeries` cancel already forced `idle`; the late resolution must
    // not clobber it with the series-1 projection.
    expect(state.snapshot.phase.kind).toBe("idle");
    state.dispose();
  });

  it("surfaces server error text under `error` phase", async () => {
    const state = createSimulationPreviewState({
      connectionId: "conn-1",
      seriesId: "series-1",
      fetch: async () => failure(500, "simulation engine unavailable"),
    });
    await state.run();
    expect(state.snapshot.phase.kind).toBe("error");
    if (state.snapshot.phase.kind === "error") {
      expect(state.snapshot.phase.message).toContain("simulation engine unavailable");
    }
    state.dispose();
  });

  it("ignores overlapping run() calls while one is in flight", async () => {
    const fetcher = vi.fn(async () => ok(makeDetail()));
    const state = createSimulationPreviewState({
      connectionId: "conn-1",
      seriesId: "series-1",
      fetch: fetcher,
    });
    void state.run();
    void state.run();
    await state.run();
    expect(fetcher).toHaveBeenCalledTimes(1);
    state.dispose();
  });

  it("blocks canRun and run() when a filter exceeds its documented length", async () => {
    const fetcher = vi.fn(async () => ok(makeDetail()));
    const state = createSimulationPreviewState({
      connectionId: "conn-1",
      seriesId: "series-1",
      fetch: fetcher,
    });
    state.setFilters({ schema_name: "a".repeat(64) });
    expect(state.snapshot.filterErrors.schema_name).not.toBeUndefined();
    expect(state.canRun).toBe(false);
    await state.run();
    expect(fetcher).not.toHaveBeenCalled();
    state.dispose();
  });

  it("clears the filter error once the value is back within bounds", () => {
    const state = createSimulationPreviewState({
      connectionId: "conn-1",
      seriesId: "series-1",
      fetch: async () => ok(makeDetail()),
    });
    state.setFilters({ table_name: "a".repeat(256) });
    expect(state.snapshot.filterErrors.table_name).not.toBeUndefined();
    state.setFilters({ table_name: "a".repeat(255) });
    expect(state.snapshot.filterErrors.table_name).toBeUndefined();
    expect(state.canRun).toBe(true);
    state.dispose();
  });
});

describe("validateSimulationFilters", () => {
  it("accepts values at the documented max (schema 63, table/object 255)", () => {
    expect(
      validateSimulationFilters({ schema_name: "a".repeat(63) }).schema_name
    ).toBeUndefined();
    expect(
      validateSimulationFilters({ table_name: "a".repeat(255) }).table_name
    ).toBeUndefined();
    expect(
      validateSimulationFilters({ object_name: "a".repeat(255) }).object_name
    ).toBeUndefined();
  });

  it("rejects values one over the documented max", () => {
    expect(validateSimulationFilters({ schema_name: "a".repeat(64) }).schema_name).not.toBeUndefined();
    expect(validateSimulationFilters({ table_name: "a".repeat(256) }).table_name).not.toBeUndefined();
    expect(validateSimulationFilters({ object_name: "a".repeat(256) }).object_name).not.toBeUndefined();
  });
});
