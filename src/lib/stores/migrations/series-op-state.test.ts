import { describe, expect, it, vi } from "vitest";
import type {
  ApiFailure,
  ApiResult,
  ApiSuccess,
  MigrationResponse,
  MigrationSeriesActivateResponse,
  MigrationSeriesResponse,
} from "#lib/api/types.ts";
import { createSeriesOpState, type ClassifyFailure } from "./series-op-state.svelte";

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
    head_migration: null as unknown as MigrationResponse | null,
    tail_migration: null as unknown as MigrationResponse | null,
    conflict_summary: {},
    approval_summary: {},
    last_activity_at: null,
    migrations: [],
    merged_into_series_id: null,
    merged_into_migration_id: null,
    ...overrides,
  };
}

function makeClassifier(): ClassifyFailure {
  return vi.fn((failure: ApiFailure) => {
    const detail = failure.error.detail;
    if (
      detail &&
      typeof detail === "object" &&
      !Array.isArray(detail) &&
      "code" in detail &&
      typeof (detail as { code?: unknown }).code === "string"
    ) {
      return (detail as { code: string }).code as ReturnType<ClassifyFailure>;
    }
    if (failure.meta.status === 404) return "not_found";
    return "unknown";
  }) as unknown as ClassifyFailure;
}

describe("createSeriesOpState — activate", () => {
  it("submits with an idempotency key and lands on success with the activate response", async () => {
    let capturedKey: string | null = null;
    const state = createSeriesOpState({
      op: "activate",
      connectionId: "conn-1",
      series: makeSeries(),
      fetch: async (_id, _seriesId, key) => {
        capturedKey = key;
        return ok<MigrationSeriesActivateResponse>({
          previous_series: null,
          new_series: makeSeries({ id: "series-1", is_active: true }),
          pending_count: 3,
          warnings: [],
        });
      },
      classifyFailure: makeClassifier(),
    });

    await state.submit();
    expect(capturedKey).not.toBeNull();
    expect(state.snapshot.phase.kind).toBe("success");
    if (state.snapshot.phase.kind === "success") {
      expect(state.snapshot.phase.data.pending_count).toBe(3);
    }
    state.dispose();
  });

  it("reuses the same idempotency key on a retry after a transient error", async () => {
    const keys: string[] = [];
    let call = 0;
    const state = createSeriesOpState({
      op: "activate",
      connectionId: "conn-1",
      series: makeSeries(),
      fetch: async (_id, _seriesId, key) => {
        keys.push(key);
        call++;
        if (call === 1) return domainFailure(503, "concurrent_state_transition_conflict");
        return ok<MigrationSeriesActivateResponse>({
          previous_series: null,
          new_series: makeSeries({ is_active: true }),
          pending_count: 0,
          warnings: [],
        });
      },
      classifyFailure: makeClassifier(),
    });

    await state.submit();
    expect(state.snapshot.phase.kind).toBe("error");
    await state.submit();
    expect(state.snapshot.phase.kind).toBe("success");
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    state.dispose();
  });
});

describe("createSeriesOpState — series_operation_lock_contention", () => {
  it("notifies the onOperationLock hook with the series id and message", async () => {
    const onOperationLock = vi.fn();
    const state = createSeriesOpState({
      op: "archive",
      connectionId: "conn-1",
      series: makeSeries({ id: "s1" }),
      fetch: async () =>
        domainFailure(423, "series_operation_lock_contention", "rebase in progress"),
      classifyFailure: makeClassifier(),
      onOperationLock,
    });

    await state.submit();
    expect(onOperationLock).toHaveBeenCalledWith("s1", "rebase in progress");
    state.dispose();
  });

  it("does not fire onOperationLock for other failure types", async () => {
    const onOperationLock = vi.fn();
    const state = createSeriesOpState({
      op: "restore",
      connectionId: "conn-1",
      series: makeSeries(),
      fetch: async () => domainFailure(403, "insufficient_role"),
      classifyFailure: makeClassifier(),
      onOperationLock,
    });

    await state.submit();
    expect(onOperationLock).not.toHaveBeenCalled();
    state.dispose();
  });
});

describe("cancel + dispose", () => {
  it("cancel aborts in-flight submits and returns to idle", async () => {
    let capturedSignal: AbortSignal | null = null;
    const state = createSeriesOpState<"archive">({
      op: "archive",
      connectionId: "conn-1",
      series: makeSeries(),
      fetch: (_id, _seriesId, _key, signal) => {
        capturedSignal = signal;
        return new Promise<ApiResult<MigrationSeriesResponse>>(() => {});
      },
      classifyFailure: makeClassifier(),
    });

    void state.submit();
    expect(state.snapshot.phase.kind).toBe("submitting");
    state.cancel();
    expect((capturedSignal as AbortSignal | null)?.aborted).toBe(true);
    expect(state.snapshot.phase.kind).toBe("idle");
    state.dispose();
  });

  it("dispose prevents further phase changes", async () => {
    let resolveFetch!: (r: ApiResult<MigrationSeriesResponse>) => void;
    const state = createSeriesOpState({
      op: "archive",
      connectionId: "conn-1",
      series: makeSeries(),
      fetch: () =>
        new Promise<ApiResult<MigrationSeriesResponse>>((resolve) => {
          resolveFetch = resolve;
        }),
      classifyFailure: makeClassifier(),
    });

    void state.submit();
    state.dispose();
    resolveFetch(ok(makeSeries()));
    await new Promise((r) => setTimeout(r, 0));
    expect(state.snapshot.phase.kind).toBe("submitting");
  });
});
