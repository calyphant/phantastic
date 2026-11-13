import { describe, expect, it, vi } from "vitest";
import type {
  ApiFailure,
  ApiSuccess,
  MigrationResponse,
  MigrationSeriesPatchRequest,
  MigrationSeriesResponse,
} from "#lib/api/types.ts";
import { createSeriesEditState, type ClassifyFailure } from "./series-edit-state.svelte";

function ok<T>(data: T): ApiSuccess<T> {
  return {
    ok: true,
    data,
    meta: { status: 200, headers: new Headers(), contentType: "application/json" },
  };
}

function makeSeries(overrides: Partial<MigrationSeriesResponse> = {}): MigrationSeriesResponse {
  return {
    id: "series-1",
    workspace_id: "ws",
    connection_id: "conn-1",
    name: "main",
    description: "root branch",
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
    return "unknown";
  }) as unknown as ClassifyFailure;
}

describe("createSeriesEditState — dirty tracking", () => {
  it("starts clean and canSubmit is false", () => {
    const state = createSeriesEditState({
      connectionId: "conn-1",
      series: makeSeries(),
      fetch: async () => ok(makeSeries()),
      classifyFailure: makeClassifier(),
    });
    expect(state.snapshot.dirty).toBe(false);
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });

  it("becomes dirty on any field change", () => {
    const state = createSeriesEditState({
      connectionId: "conn-1",
      series: makeSeries(),
      fetch: async () => ok(makeSeries()),
      classifyFailure: makeClassifier(),
    });
    state.setInput({ description: "root branch updated" });
    expect(state.snapshot.dirty).toBe(true);
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("returns to clean when the user reverts the change", () => {
    const state = createSeriesEditState({
      connectionId: "conn-1",
      series: makeSeries(),
      fetch: async () => ok(makeSeries()),
      classifyFailure: makeClassifier(),
    });
    state.setInput({ name: "main-2" });
    state.setInput({ name: "main" });
    expect(state.snapshot.dirty).toBe(false);
    state.dispose();
  });
});

describe("createSeriesEditState — submit", () => {
  it("sends only changed fields", async () => {
    let captured: MigrationSeriesPatchRequest | null = null;
    const state = createSeriesEditState({
      connectionId: "conn-1",
      series: makeSeries({ retention_hold: false, description: "root" }),
      fetch: async (_id, _seriesId, body) => {
        captured = body;
        return ok(makeSeries({ retention_hold: true }));
      },
      classifyFailure: makeClassifier(),
    });

    state.setInput({ retentionHold: true });
    await state.submit();

    expect(captured).not.toBeNull();
    expect(captured!.retention_hold).toBe(true);
    expect("name" in captured!).toBe(false);
    expect("description" in captured!).toBe(false);
    expect(typeof captured!.idempotency_key).toBe("string");
    state.dispose();
  });

  it("sends description=null when the field is cleared", async () => {
    let captured: MigrationSeriesPatchRequest | null = null;
    const state = createSeriesEditState({
      connectionId: "conn-1",
      series: makeSeries({ description: "existing" }),
      fetch: async (_id, _seriesId, body) => {
        captured = body;
        return ok(makeSeries({ description: null }));
      },
      classifyFailure: makeClassifier(),
    });
    state.setInput({ description: "   " });
    await state.submit();
    expect(captured!.description).toBeNull();
    state.dispose();
  });

  it("rejects submit when the name is invalid", async () => {
    const fetchMock = vi.fn(async () => ok(makeSeries()));
    const state = createSeriesEditState({
      connectionId: "conn-1",
      series: makeSeries(),
      fetch: fetchMock,
      classifyFailure: makeClassifier(),
    });
    state.setInput({ name: "" });
    await state.submit();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.snapshot.nameError).not.toBeNull();
    state.dispose();
  });

  it("rejects a name over 120 characters (doc max)", () => {
    const state = createSeriesEditState({
      connectionId: "conn-1",
      series: makeSeries(),
      fetch: async () => ok(makeSeries()),
      classifyFailure: makeClassifier(),
    });
    state.setInput({ name: "a".repeat(121) });
    expect(state.snapshot.nameError).not.toBeNull();
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });

  it("rejects submit when the description is over 4000 characters (doc max)", async () => {
    const fetchMock = vi.fn(async () => ok(makeSeries()));
    const state = createSeriesEditState({
      connectionId: "conn-1",
      series: makeSeries(),
      fetch: fetchMock,
      classifyFailure: makeClassifier(),
    });
    state.setInput({ description: "a".repeat(4001) });
    expect(state.snapshot.descriptionError).not.toBeNull();
    await state.submit();
    expect(fetchMock).not.toHaveBeenCalled();
    state.dispose();
  });
});
