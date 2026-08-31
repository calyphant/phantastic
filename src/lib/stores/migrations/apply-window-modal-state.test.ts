import { describe, expect, it, vi } from "vitest";
import type {
  ApiFailure,
  ApiSuccess,
  MigrationApplyWindowDeleteRequest,
  MigrationApplyWindowDeleteResponse,
  MigrationApplyWindowPatchRequest,
  MigrationApplyWindowRequest,
  MigrationApplyWindowResponse,
} from "$lib/api/types";
import {
  createApplyWindowCreateState,
  createApplyWindowDeleteState,
  createApplyWindowEditState,
  defaultApplyWindowInput,
  normalizeApplyWindowTime,
  serializeApplyWindowTime,
  validateApplyWindowInput,
  type ApplyWindowClassifyFailure,
} from "./apply-window-modal-state.svelte";

function ok<T>(data: T): ApiSuccess<T> {
  return {
    ok: true,
    data,
    meta: { status: 200, headers: new Headers(), contentType: "application/json" },
  };
}

function fail(code: string, message = "err", status = 409): ApiFailure {
  return {
    ok: false,
    error: { error: "conflict", detail: { code, message }, status },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

function makeWindow(
  overrides: Partial<MigrationApplyWindowResponse> = {}
): MigrationApplyWindowResponse {
  return {
    id: "win-1",
    workspace_id: "ws",
    connection_id: "conn-1",
    name: "business hours",
    timezone: "UTC",
    days_of_week: [0, 1, 2, 3, 4], // Mon-Fri (0=Monday..6=Sunday)
    start_time: "09:00:00",
    end_time: "17:00:00",
    applies_to_risk_levels: ["destructive"],
    is_active: true,
    created_by: "user-1",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

const classifier: ApplyWindowClassifyFailure = (f: ApiFailure) => {
  const detail = f.error.detail;
  if (
    detail &&
    typeof detail === "object" &&
    !Array.isArray(detail) &&
    typeof (detail as { code?: unknown }).code === "string"
  ) {
    return (detail as { code: string }).code as ReturnType<ApplyWindowClassifyFailure>;
  }
  return "unknown";
};

// ─── Validation ──────────────────────────────────────────────────────────

describe("validateApplyWindowInput", () => {
  it("requires a name", () => {
    const errors = validateApplyWindowInput({ ...defaultApplyWindowInput(), name: "   " });
    expect(errors.name).not.toBeNull();
  });

  it("rejects malformed times", () => {
    const errors = validateApplyWindowInput({
      ...defaultApplyWindowInput(),
      startTime: "9am",
      endTime: "25:00",
    });
    expect(errors.startTime).not.toBeNull();
    expect(errors.endTime).not.toBeNull();
  });

  it("requires at least one day-of-week", () => {
    const errors = validateApplyWindowInput({ ...defaultApplyWindowInput(), daysOfWeek: [] });
    expect(errors.daysOfWeek).not.toBeNull();
  });

  it("accepts HH:MM:SS from a loaded window row", () => {
    expect(normalizeApplyWindowTime("14:30:00")).toBe("14:30");
    expect(serializeApplyWindowTime("14:30")).toBe("14:30:00");
  });

  it("accepts an end time after the start time", () => {
    const errors = validateApplyWindowInput({
      ...defaultApplyWindowInput(),
      startTime: "09:00",
      endTime: "17:00",
    });
    expect(errors.endTime).toBeNull();
  });

  it("rejects an end time equal to the start time", () => {
    const errors = validateApplyWindowInput({
      ...defaultApplyWindowInput(),
      startTime: "09:00",
      endTime: "09:00",
    });
    expect(errors.endTime).toBe("End time must be after start time.");
  });

  it("rejects an overnight window (end time before start time)", () => {
    const errors = validateApplyWindowInput({
      ...defaultApplyWindowInput(),
      startTime: "22:00",
      endTime: "06:00",
    });
    expect(errors.endTime).toBe("End time must be after start time.");
  });
});

// ─── Create modal ────────────────────────────────────────────────────────

describe("createApplyWindowCreateState — form", () => {
  it("seeds with sensible defaults", () => {
    const state = createApplyWindowCreateState({
      connectionId: "conn-1",
      fetch: async () => ok(makeWindow()),
      classifyFailure: classifier,
    });
    expect(state.snapshot.input.timezone).toBe("UTC");
    expect(state.snapshot.input.daysOfWeek.length).toBeGreaterThan(0);
    expect(state.canSubmit).toBe(false); // no name yet
    state.dispose();
  });

  it("becomes submittable when the form is valid", () => {
    const state = createApplyWindowCreateState({
      connectionId: "conn-1",
      fetch: async () => ok(makeWindow()),
      classifyFailure: classifier,
    });
    state.setInput({ name: "release freeze" });
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("toggleDay adds and removes a weekday", () => {
    const state = createApplyWindowCreateState({
      connectionId: "conn-1",
      fetch: async () => ok(makeWindow()),
      classifyFailure: classifier,
    });
    const before = state.snapshot.input.daysOfWeek.length;
    state.toggleDay(6); // add Sunday (0=Monday..6=Sunday)
    expect(state.snapshot.input.daysOfWeek).toContain(6);
    state.toggleDay(6); // remove Sunday
    expect(state.snapshot.input.daysOfWeek.length).toBe(before);
    state.dispose();
  });
});

describe("createApplyWindowCreateState — submit", () => {
  it("posts a fully-formed body with :00-serialized times", async () => {
    let captured: MigrationApplyWindowRequest | null = null;
    const state = createApplyWindowCreateState({
      connectionId: "conn-1",
      fetch: async (_id, body) => {
        captured = body;
        return ok(makeWindow());
      },
      classifyFailure: classifier,
    });
    state.setInput({ name: "release freeze", startTime: "10:15", endTime: "18:45" });
    await state.submit();
    expect(captured).not.toBeNull();
    expect(captured!.name).toBe("release freeze");
    expect(captured!.start_time).toBe("10:15:00");
    expect(captured!.end_time).toBe("18:45:00");
    expect(captured!.connection_scope).toBe("connection");
    expect(typeof captured!.idempotency_key).toBe("string");
    state.dispose();
  });

  it("classifies governance_policy_malformed into the error phase", async () => {
    const state = createApplyWindowCreateState({
      connectionId: "conn-1",
      fetch: async () => fail("governance_policy_malformed", "bad", 422),
      classifyFailure: classifier,
    });
    state.setInput({ name: "x" });
    await state.submit();
    if (state.snapshot.phase.kind !== "error") throw new Error("expected error");
    expect(state.snapshot.phase.failureType).toBe("governance_policy_malformed");
    state.dispose();
  });
});

// ─── Edit modal ──────────────────────────────────────────────────────────

describe("createApplyWindowEditState — dirty tracking", () => {
  it("starts clean and canSubmit is false", () => {
    const state = createApplyWindowEditState({
      connectionId: "conn-1",
      window: makeWindow(),
      fetch: async () => ok(makeWindow()),
      classifyFailure: classifier,
    });
    expect(state.snapshot.dirty).toBe(false);
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });

  it("goes dirty on any field change", () => {
    const state = createApplyWindowEditState({
      connectionId: "conn-1",
      window: makeWindow(),
      fetch: async () => ok(makeWindow()),
      classifyFailure: classifier,
    });
    state.setInput({ name: "business hours PT" });
    expect(state.snapshot.dirty).toBe(true);
    state.dispose();
  });

  it("reverts to clean when the change is undone", () => {
    const state = createApplyWindowEditState({
      connectionId: "conn-1",
      window: makeWindow({ name: "biz" }),
      fetch: async () => ok(makeWindow()),
      classifyFailure: classifier,
    });
    state.setInput({ name: "biz-2" });
    state.setInput({ name: "biz" });
    expect(state.snapshot.dirty).toBe(false);
    state.dispose();
  });
});

describe("createApplyWindowEditState — submit", () => {
  it("sends only changed fields", async () => {
    let captured: MigrationApplyWindowPatchRequest | null = null;
    const state = createApplyWindowEditState({
      connectionId: "conn-1",
      window: makeWindow({ is_active: true }),
      fetch: async (_id, _wid, body) => {
        captured = body;
        return ok(makeWindow({ is_active: false }));
      },
      classifyFailure: classifier,
    });
    state.setInput({ isActive: false });
    await state.submit();
    expect(captured).not.toBeNull();
    expect(captured!.is_active).toBe(false);
    expect("name" in captured!).toBe(false);
    expect("start_time" in captured!).toBe(false);
    expect(typeof captured!.idempotency_key).toBe("string");
    state.dispose();
  });

  it("routes apply_window_not_found into the error phase", async () => {
    const state = createApplyWindowEditState({
      connectionId: "conn-1",
      window: makeWindow(),
      fetch: async () => fail("apply_window_not_found", "missing", 404),
      classifyFailure: classifier,
    });
    state.setInput({ name: "renamed" });
    await state.submit();
    if (state.snapshot.phase.kind !== "error") throw new Error("expected error");
    expect(state.snapshot.phase.failureType).toBe("apply_window_not_found");
    state.dispose();
  });

  it("does not submit when nothing is dirty", async () => {
    const fetchMock = vi.fn(async () => ok(makeWindow()));
    const state = createApplyWindowEditState({
      connectionId: "conn-1",
      window: makeWindow(),
      fetch: fetchMock,
      classifyFailure: classifier,
    });
    await state.submit();
    expect(fetchMock).not.toHaveBeenCalled();
    state.dispose();
  });
});

// ─── Delete modal ────────────────────────────────────────────────────────

describe("createApplyWindowDeleteState", () => {
  it("submits confirm_delete: true with an idempotency key", async () => {
    let captured: MigrationApplyWindowDeleteRequest | null = null;
    const state = createApplyWindowDeleteState({
      connectionId: "conn-1",
      window: makeWindow(),
      fetch: async (_id, _wid, body) => {
        captured = body;
        return ok<MigrationApplyWindowDeleteResponse>({ id: "win-1", deleted: true });
      },
      classifyFailure: classifier,
    });
    await state.submit();
    expect(captured).not.toBeNull();
    expect(captured!.confirm_delete).toBe(true);
    expect(typeof captured!.idempotency_key).toBe("string");
    expect(state.snapshot.phase.kind).toBe("deleted");
    state.dispose();
  });

  it("classifies a not-found response", async () => {
    const state = createApplyWindowDeleteState({
      connectionId: "conn-1",
      window: makeWindow(),
      fetch: async () => fail("apply_window_not_found", "gone", 404),
      classifyFailure: classifier,
    });
    await state.submit();
    if (state.snapshot.phase.kind !== "error") throw new Error("expected error");
    expect(state.snapshot.phase.failureType).toBe("apply_window_not_found");
    state.dispose();
  });

  it("dispose stops accepting mutations", async () => {
    const state = createApplyWindowDeleteState({
      connectionId: "conn-1",
      window: makeWindow(),
      fetch: async () => ok<MigrationApplyWindowDeleteResponse>({ id: "win-1", deleted: true }),
      classifyFailure: classifier,
    });
    state.dispose();
    await state.submit();
    expect(state.snapshot.phase.kind).toBe("idle");
  });
});
