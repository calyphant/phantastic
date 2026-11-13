import { describe, expect, it, vi } from "vitest";
import type {
  ApiFailure,
  ApiSuccess,
  MigrationResponse,
  MigrationSeriesRequest,
  MigrationSeriesResponse,
} from "#lib/api/types.ts";
import { createSeriesCreateState, type ClassifyFailure } from "./series-create-state.svelte";

function ok<T>(data: T): ApiSuccess<T> {
  return {
    ok: true,
    data,
    meta: { status: 201, headers: new Headers(), contentType: "application/json" },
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
    id: "series-new",
    workspace_id: "ws",
    connection_id: "conn-1",
    name: "feature",
    description: null,
    status: "active",
    base_migration_id: null,
    created_by: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    archived_at: null,
    merged_at: null,
    retention_hold: false,
    is_active: false,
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

describe("createSeriesCreateState — validation", () => {
  it("starts blocked when the name is empty", () => {
    const state = createSeriesCreateState({
      connectionId: "conn-1",
      fetch: async () => ok(makeSeries()),
      classifyFailure: makeClassifier(),
    });
    expect(state.snapshot.nameError).toContain("required");
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });

  it("accepts any non-empty name within the documented character limit", () => {
    // The API doc's only constraint on `name` is "1-120 characters, trimmed,
    // must be non-empty after trim" — no character-class restriction.
    const state = createSeriesCreateState({
      connectionId: "conn-1",
      fetch: async () => ok(makeSeries()),
      classifyFailure: makeClassifier(),
    });
    state.setInput({ name: "Payments (v2): auth/rollout" });
    expect(state.snapshot.nameError).toBeNull();
    state.dispose();
  });

  it("rejects a name over 120 characters (doc max)", () => {
    const state = createSeriesCreateState({
      connectionId: "conn-1",
      fetch: async () => ok(makeSeries()),
      classifyFailure: makeClassifier(),
    });
    state.setInput({ name: "a".repeat(121) });
    expect(state.snapshot.nameError).not.toBeNull();
    state.setInput({ name: "a".repeat(120) });
    expect(state.snapshot.nameError).toBeNull();
    state.dispose();
  });

  it("rejects a description over 4000 characters (doc max)", () => {
    const state = createSeriesCreateState({
      connectionId: "conn-1",
      fetch: async () => ok(makeSeries()),
      classifyFailure: makeClassifier(),
    });
    state.setInput({ name: "valid-name", description: "a".repeat(4001) });
    expect(state.snapshot.descriptionError).not.toBeNull();
    expect(state.canSubmit).toBe(false);
    state.setInput({ description: "a".repeat(4000) });
    expect(state.snapshot.descriptionError).toBeNull();
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });
});

describe("createSeriesCreateState — submit", () => {
  it("sends trimmed values with the guard's key and lands on success", async () => {
    let captured: MigrationSeriesRequest | null = null;
    const state = createSeriesCreateState({
      connectionId: "conn-1",
      fetch: async (_id, body) => {
        captured = body;
        return ok(makeSeries({ name: body.name }));
      },
      classifyFailure: makeClassifier(),
    });

    state.setInput({
      name: "  feature-x  ",
      description: "  a branch  ",
      baseMigrationId: "mig-1",
      copyPendingChanges: true,
      activate: false,
    });
    await state.submit();

    expect(captured).not.toBeNull();
    expect(captured!.name).toBe("feature-x");
    expect(captured!.description).toBe("a branch");
    expect(captured!.base_migration_id).toBe("mig-1");
    expect(captured!.copy_pending_changes).toBe(true);
    expect(captured!.activate).toBe(false);
    expect(typeof captured!.idempotency_key).toBe("string");
    expect(state.snapshot.phase.kind).toBe("success");
    state.dispose();
  });

  it("passes description=null when the field is blank", async () => {
    let captured: MigrationSeriesRequest | null = null;
    const state = createSeriesCreateState({
      connectionId: "conn-1",
      fetch: async (_id, body) => {
        captured = body;
        return ok(makeSeries());
      },
      classifyFailure: makeClassifier(),
    });
    state.setInput({ name: "clean", description: "   " });
    await state.submit();
    expect(captured!.description).toBeNull();
    state.dispose();
  });

  it("classifies series_limit_reached as a first-class error branch", async () => {
    const state = createSeriesCreateState({
      connectionId: "conn-1",
      fetch: async () => domainFailure(409, "series_limit_reached"),
      classifyFailure: makeClassifier(),
    });
    state.setInput({ name: "one-too-many" });
    await state.submit();
    expect(state.snapshot.phase.kind).toBe("error");
    if (state.snapshot.phase.kind === "error") {
      expect(state.snapshot.phase.failureType).toBe("series_limit_reached");
    }
    state.dispose();
  });

  it("clears the error phase back to idle when the user edits the input", async () => {
    const state = createSeriesCreateState({
      connectionId: "conn-1",
      fetch: async () => domainFailure(409, "series_limit_reached"),
      classifyFailure: makeClassifier(),
    });
    state.setInput({ name: "foo" });
    await state.submit();
    expect(state.snapshot.phase.kind).toBe("error");
    state.setInput({ name: "foo-2" });
    expect(state.snapshot.phase.kind).toBe("idle");
    state.dispose();
  });
});
