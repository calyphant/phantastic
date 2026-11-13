import { describe, it, expect, vi } from "vitest";
import type {
  ApiFailure,
  ApiSuccess,
  MigrationAffectedObject,
  MigrationResponse,
  MigrationSeriesSimulationResponse,
  ValidateMigrationResponse,
} from "#lib/api/types.ts";
import {
  createSaveChangeState,
  type MigrationSaveChangePayload,
  type SaveChangeFetchers,
} from "./save-change-state.svelte";
import type { MigrationRecoveryKey } from "./failure-recovery";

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

function makePayload(
  overrides: Partial<MigrationSaveChangePayload> = {}
): MigrationSaveChangePayload {
  return {
    source: "schema_editor",
    workspaceSlug: "acme",
    connectionId: "conn-1",
    tableName: null,
    title: "Add users table",
    changeSummary: "Create the users table",
    generatedSql: "CREATE TABLE users (id serial PRIMARY KEY);",
    generatedDownSql: "DROP TABLE users;",
    suggestedLabel: "add-users-table",
    generatedBy: "diff",
    affectedObjects: [
      { kind: "table", name: "users", schema: "public" },
    ] as MigrationAffectedObject[],
    schemaEpoch: 42,
    schemaChecksum: "abc",
    activeSeriesId: "series-1",
    requestedSeriesId: null,
    allowSeriesSelection: false,
    requiresSimulation: false,
    callerRefresh: ["timeline", "schema_epoch"],
    callerMetadata: {},
    ...overrides,
  };
}

function makeMigrationResponse(overrides: Partial<MigrationResponse> = {}): MigrationResponse {
  return {
    id: "mig-1",
    parent_id: null,
    series_id: "series-1",
    connection_id: "conn-1",
    version: "v001",
    label: "add-users-table",
    applied: false,
    order_index: 0,
    status: "pending",
    created_at: "2024-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeValidationOk(
  overrides: Partial<ValidateMigrationResponse> = {}
): ValidateMigrationResponse {
  return { syntax_valid: true, validation_error: null, ...overrides };
}

function makeSimulationResp(): MigrationSeriesSimulationResponse {
  return {
    contract: "migration_series_simulation.v1",
    live_state: { base_schema_epoch: 42 },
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
    base_schema_epoch_used: 42,
    pending_head_migration_used: null,
    projected_schema_epoch_marker: "base:42:tail:none",
    ordered_migrations_included: [],
  };
}

const classify = (f: ApiFailure): MigrationRecoveryKey | "not_found" => {
  const code =
    f.error.detail && typeof f.error.detail === "object" && "code" in f.error.detail
      ? ((f.error.detail as { code?: string }).code ?? f.error.error)
      : f.error.error;
  return code as MigrationRecoveryKey | "not_found";
};

function makeFetchers(overrides: Partial<SaveChangeFetchers> = {}): SaveChangeFetchers {
  return {
    validate: vi.fn().mockResolvedValue(ok(makeValidationOk())),
    create: vi.fn().mockResolvedValue(ok(makeMigrationResponse())),
    simulate: vi.fn().mockResolvedValue(ok(makeSimulationResp())),
    classifyFailure: classify,
    ...overrides,
  };
}

// ─── initialization ───────────────────────────────────────────────────────

describe("createSaveChangeState — initialization", () => {
  it("seeds label from suggestedLabel", () => {
    const state = createSaveChangeState({
      payload: makePayload({ suggestedLabel: "my-label" }),
      fetchers: makeFetchers(),
    });
    expect(state.snapshot.label).toBe("my-label");
    state.dispose();
  });

  it("starts with idle validation / simulation / submission", () => {
    const state = createSaveChangeState({ payload: makePayload(), fetchers: makeFetchers() });
    expect(state.snapshot.validation.kind).toBe("idle");
    expect(state.snapshot.simulation.kind).toBe("idle");
    expect(state.snapshot.submission.kind).toBe("idle");
    state.dispose();
  });
});

// ─── validation ────────────────────────────────────────────────────────────

describe("createSaveChangeState — validation", () => {
  it("marks valid on syntax_valid response", async () => {
    const state = createSaveChangeState({ payload: makePayload(), fetchers: makeFetchers() });
    await state.validate();
    await flush();
    expect(state.snapshot.validation.kind).toBe("valid");
    state.dispose();
  });

  it("marks invalid with the returned error string", async () => {
    const state = createSaveChangeState({
      payload: makePayload(),
      fetchers: makeFetchers({
        validate: vi
          .fn()
          .mockResolvedValue(
            ok(makeValidationOk({ syntax_valid: false, validation_error: "missing semicolon" }))
          ),
      }),
    });
    await state.validate();
    await flush();
    if (state.snapshot.validation.kind === "invalid") {
      expect(state.snapshot.validation.error).toBe("missing semicolon");
    } else {
      throw new Error(`expected invalid, got ${state.snapshot.validation.kind}`);
    }
    state.dispose();
  });

  it("network error routes to network_error phase", async () => {
    const state = createSaveChangeState({
      payload: makePayload(),
      fetchers: makeFetchers({
        validate: vi.fn().mockResolvedValue(failure(500, "boom", "server melted")),
      }),
    });
    await state.validate();
    await flush();
    expect(state.snapshot.validation.kind).toBe("network_error");
    state.dispose();
  });

  it("aborts the previous validate on a rapid re-call", async () => {
    const signals: AbortSignal[] = [];
    const state = createSaveChangeState({
      payload: makePayload(),
      fetchers: makeFetchers({
        validate: vi.fn().mockImplementation((_c, _b, signal: AbortSignal) => {
          signals.push(signal);
          return new Promise(() => {});
        }),
      }),
    });
    void state.validate();
    void state.validate();
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
    state.dispose();
  });
});

// ─── submit gating ─────────────────────────────────────────────────────────

describe("createSaveChangeState — submit gating", () => {
  it("submit is refused before validation succeeds", async () => {
    const createMock = vi.fn();
    const state = createSaveChangeState({
      payload: makePayload(),
      fetchers: makeFetchers({ create: createMock }),
    });
    await state.submit();
    expect(createMock).not.toHaveBeenCalled();
    state.dispose();
  });

  it("submit is refused when label is empty", async () => {
    const createMock = vi.fn();
    const state = createSaveChangeState({
      payload: makePayload({ suggestedLabel: "" }),
      fetchers: makeFetchers({ create: createMock }),
    });
    await state.validate();
    await flush();
    expect(state.canSubmit).toBe(false);
    await state.submit();
    expect(createMock).not.toHaveBeenCalled();
    state.dispose();
  });

  it("submit is refused while active series is stale", async () => {
    const createMock = vi.fn();
    const state = createSaveChangeState({
      payload: makePayload(),
      fetchers: makeFetchers({ create: createMock }),
    });
    await state.validate();
    await flush();
    state.markActiveSeriesStale();
    expect(state.canSubmit).toBe(false);
    await state.submit();
    expect(createMock).not.toHaveBeenCalled();
    state.dispose();
  });

  it("submit sends label + up_sql + down_sql + generated_by", async () => {
    const createMock = vi.fn().mockResolvedValue(ok(makeMigrationResponse()));
    const state = createSaveChangeState({
      payload: makePayload({
        suggestedLabel: "rename-column",
        generatedBy: "ai",
        generatedDownSql: "ALTER TABLE users RENAME COLUMN new TO old;",
      }),
      fetchers: makeFetchers({ create: createMock }),
    });
    await state.validate();
    await flush();
    await state.submit();
    await flush();

    expect(createMock).toHaveBeenCalledWith(
      "conn-1",
      expect.objectContaining({
        label: "rename-column",
        up_sql: expect.stringContaining("CREATE TABLE"),
        down_sql: "ALTER TABLE users RENAME COLUMN new TO old;",
        generated_by: "ai",
      }),
      expect.anything()
    );
    expect(state.snapshot.submission.kind).toBe("success");
    state.dispose();
  });

  it("submit omits series_id even when allowSeriesSelection is true", async () => {
    // § 5: CreateMigrationRequest has no series_id today. The state module
    // must not smuggle requestedSeriesId onto the wire.
    const createMock = vi.fn().mockResolvedValue(ok(makeMigrationResponse()));
    const state = createSaveChangeState({
      payload: makePayload({
        allowSeriesSelection: true,
        requestedSeriesId: "series-other",
      }),
      fetchers: makeFetchers({ create: createMock }),
    });
    await state.validate();
    await flush();
    await state.submit();
    await flush();

    const [, body] = createMock.mock.calls[0];
    expect(body).not.toHaveProperty("series_id");
    state.dispose();
  });

  it("emits onSuccess with the created migration", async () => {
    const created = makeMigrationResponse({ id: "mig-42" });
    const onSuccess = vi.fn();
    const state = createSaveChangeState({
      payload: makePayload(),
      fetchers: makeFetchers({ create: vi.fn().mockResolvedValue(ok(created)) }),
      onSuccess,
    });
    await state.validate();
    await flush();
    await state.submit();
    await flush();
    expect(onSuccess).toHaveBeenCalledWith(created);
    state.dispose();
  });

  it("classifies create failure and stores it on the submission phase", async () => {
    const state = createSaveChangeState({
      payload: makePayload(),
      fetchers: makeFetchers({
        create: vi.fn().mockResolvedValue(failure(400, "validation", "bad label")),
      }),
    });
    await state.validate();
    await flush();
    await state.submit();
    await flush();
    if (state.snapshot.submission.kind === "error") {
      expect(state.snapshot.submission.failureType).toBe("validation");
    } else {
      throw new Error(`expected error, got ${state.snapshot.submission.kind}`);
    }
    state.dispose();
  });
});

// ─── simulation ────────────────────────────────────────────────────────────

describe("createSaveChangeState — simulation", () => {
  it("simulate is a no-op when no active series id", async () => {
    const simulateMock = vi.fn().mockResolvedValue(ok(makeSimulationResp()));
    const state = createSaveChangeState({
      payload: makePayload({ activeSeriesId: null }),
      fetchers: makeFetchers({ simulate: simulateMock }),
    });
    expect(state.canSimulate).toBe(false);
    await state.simulate();
    expect(simulateMock).not.toHaveBeenCalled();
    state.dispose();
  });

  it("simulate stores the response on success", async () => {
    const state = createSaveChangeState({ payload: makePayload(), fetchers: makeFetchers() });
    await state.simulate();
    await flush();
    expect(state.snapshot.simulation.kind).toBe("simulated");
    state.dispose();
  });

  it("simulate error does NOT block submit", async () => {
    // § 5: "failed simulation yields warnings, not authorization."
    const state = createSaveChangeState({
      payload: makePayload(),
      fetchers: makeFetchers({
        simulate: vi.fn().mockResolvedValue(failure(500, "boom", "cannot project")),
      }),
    });
    await state.validate();
    await flush();
    await state.simulate();
    await flush();
    expect(state.snapshot.simulation.kind).toBe("error");
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });
});

// ─── active-series drift ──────────────────────────────────────────────────

describe("createSaveChangeState — active-series drift", () => {
  it("markActiveSeriesStale sets the flag and disables submit", async () => {
    const state = createSaveChangeState({ payload: makePayload(), fetchers: makeFetchers() });
    await state.validate();
    await flush();
    expect(state.canSubmit).toBe(true);
    state.markActiveSeriesStale();
    expect(state.snapshot.activeSeriesStale).toBe(true);
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });
});

// ─── cancel + dispose ─────────────────────────────────────────────────────

describe("createSaveChangeState — cancel + dispose", () => {
  it("cancel resets validation/simulation/submission when not successful", async () => {
    const state = createSaveChangeState({ payload: makePayload(), fetchers: makeFetchers() });
    await state.validate();
    await flush();
    state.cancel();
    expect(state.snapshot.validation.kind).toBe("idle");
    expect(state.snapshot.simulation.kind).toBe("idle");
    state.dispose();
  });

  it("cancel preserves the success phase", async () => {
    const state = createSaveChangeState({ payload: makePayload(), fetchers: makeFetchers() });
    await state.validate();
    await flush();
    await state.submit();
    await flush();
    state.cancel();
    expect(state.snapshot.submission.kind).toBe("success");
    state.dispose();
  });

  it("actions after dispose are inert", async () => {
    const validate = vi.fn().mockResolvedValue(ok(makeValidationOk()));
    const state = createSaveChangeState({
      payload: makePayload(),
      fetchers: makeFetchers({ validate }),
    });
    state.dispose();
    await state.validate();
    await flush();
    expect(validate).not.toHaveBeenCalled();
  });
});
