import { describe, it, expect, vi } from "vitest";
import type {
  ApiFailure,
  ApiSuccess,
  MigrationResponse,
  ValidateMigrationResponse,
} from "$lib/api/types";
import {
  createManualCreateState,
  type ManualCreateFetchers,
} from "./manual-create-state.svelte";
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

function makeValidationOk(): ValidateMigrationResponse {
  return {
    syntax_valid: true,
    validation_error: null,
    affected_objects: [],
    estimated_risk_level: "low",
  } as unknown as ValidateMigrationResponse;
}

function makeValidationBad(errorMsg: string): ValidateMigrationResponse {
  return {
    syntax_valid: false,
    validation_error: errorMsg,
    affected_objects: [],
    estimated_risk_level: "low",
  } as unknown as ValidateMigrationResponse;
}

function makeMigration(overrides: Partial<MigrationResponse> = {}): MigrationResponse {
  return {
    id: "mig-1",
    version: "v1",
    label: "add index",
    generated_by: "manual",
  } as unknown as MigrationResponse;
}

function classifier(f: ApiFailure): MigrationRecoveryKey | "not_found" {
  const code = f.error.error;
  if (code === "syntax_validation_failed") return "syntax_validation_failed";
  if (code === "not_found") return "not_found";
  return "unknown";
}

function makeFetchers(overrides: Partial<ManualCreateFetchers> = {}): ManualCreateFetchers {
  return {
    validate: vi.fn().mockResolvedValue(ok(makeValidationOk())),
    create: vi.fn().mockResolvedValue(ok(makeMigration())),
    classifyFailure: classifier,
    ...overrides,
  };
}

// ─── composer inputs ──────────────────────────────────────────────────────

describe("createManualCreateState — composer inputs", () => {
  it("seeds the composer from options.initial", () => {
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers(),
      initial: { label: "seed label", upSql: "SELECT 1", downSql: "DROP INDEX" },
    });
    expect(state.snapshot.label).toBe("seed label");
    expect(state.snapshot.upSql).toBe("SELECT 1");
    expect(state.snapshot.downSql).toBe("DROP INDEX");
    state.dispose();
  });

  it("setUpSql invalidates a prior validation so submit re-runs it", async () => {
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers(),
      initial: { upSql: "SELECT 1" },
    });
    await state.validate();
    await flush();
    expect(state.snapshot.validation.kind).toBe("valid");
    state.setUpSql("SELECT 2");
    expect(state.snapshot.validation.kind).toBe("idle");
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });

  it("setDownSql does not invalidate validation (backend only checks up_sql)", async () => {
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers(),
      initial: { upSql: "SELECT 1" },
    });
    await state.validate();
    await flush();
    state.setDownSql("SELECT 0");
    expect(state.snapshot.validation.kind).toBe("valid");
    state.dispose();
  });
});

// ─── validation ───────────────────────────────────────────────────────────

describe("createManualCreateState — validate", () => {
  it("refuses to fire when up_sql is empty", async () => {
    const validate = vi.fn().mockResolvedValue(ok(makeValidationOk()));
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers({ validate }),
    });
    await state.validate();
    await flush();
    expect(validate).not.toHaveBeenCalled();
    expect(state.snapshot.validation.kind).toBe("idle");
    state.dispose();
  });

  it("transitions to valid on a syntax-valid response", async () => {
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers(),
      initial: { upSql: "SELECT 1" },
    });
    await state.validate();
    await flush();
    expect(state.snapshot.validation.kind).toBe("valid");
    state.dispose();
  });

  it("transitions to invalid + surfaces the error message", async () => {
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers({
        validate: vi.fn().mockResolvedValue(ok(makeValidationBad("bad tokens"))),
      }),
      initial: { upSql: "SELECT bogus" },
    });
    await state.validate();
    await flush();
    expect(state.snapshot.validation).toEqual({ kind: "invalid", error: "bad tokens" });
    state.dispose();
  });

  it("transitions to network_error on a failed request", async () => {
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers({
        validate: vi.fn().mockResolvedValue(failure(500, "server_error", "boom")),
      }),
      initial: { upSql: "SELECT 1" },
    });
    await state.validate();
    await flush();
    expect(state.snapshot.validation.kind).toBe("network_error");
    state.dispose();
  });
});

// ─── submit gating ────────────────────────────────────────────────────────

describe("createManualCreateState — submit gating", () => {
  it("refuses without a label", async () => {
    const create = vi.fn().mockResolvedValue(ok(makeMigration()));
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers({ create }),
      initial: { upSql: "SELECT 1" },
    });
    await state.validate();
    await flush();
    await state.submit();
    await flush();
    expect(create).not.toHaveBeenCalled();
    state.dispose();
  });

  it("refuses when validation has not run or failed", async () => {
    const create = vi.fn().mockResolvedValue(ok(makeMigration()));
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers({ create }),
      initial: { label: "add index", upSql: "SELECT 1" },
    });
    await state.submit();
    await flush();
    expect(create).not.toHaveBeenCalled();
    state.dispose();
  });

  it("submits with generated_by='manual' and includes down_sql when present", async () => {
    const create = vi.fn().mockResolvedValue(ok(makeMigration()));
    const state = createManualCreateState({
      connectionId: "conn-42",
      fetchers: makeFetchers({ create }),
      initial: { label: "add index", upSql: "CREATE INDEX x ON t (c);", downSql: "DROP INDEX x;" },
    });
    await state.validate();
    await flush();
    await state.submit();
    await flush();
    expect(create).toHaveBeenCalledTimes(1);
    const [connId, body] = create.mock.calls[0];
    expect(connId).toBe("conn-42");
    expect(body).toMatchObject({
      label: "add index",
      up_sql: "CREATE INDEX x ON t (c);",
      down_sql: "DROP INDEX x;",
      generated_by: "manual",
    });
    expect(state.snapshot.submission.kind).toBe("success");
    state.dispose();
  });

  it("omits down_sql when the composer field is blank", async () => {
    const create = vi.fn().mockResolvedValue(ok(makeMigration()));
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers({ create }),
      initial: { label: "add index", upSql: "SELECT 1", downSql: "   " },
    });
    await state.validate();
    await flush();
    await state.submit();
    await flush();
    const body = create.mock.calls[0][1];
    expect(body).not.toHaveProperty("down_sql");
    state.dispose();
  });
});

// ─── submit failure classification ────────────────────────────────────────

describe("createManualCreateState — failure classification", () => {
  it("classifies the failure through the caller's classifier", async () => {
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers({
        create: vi.fn().mockResolvedValue(failure(422, "syntax_validation_failed")),
      }),
      initial: { label: "x", upSql: "SELECT 1" },
    });
    await state.validate();
    await flush();
    await state.submit();
    await flush();
    expect(state.snapshot.submission.kind).toBe("error");
    if (state.snapshot.submission.kind === "error") {
      expect(state.snapshot.submission.failureType).toBe("syntax_validation_failed");
    }
    state.dispose();
  });

  it("maps a not_found classification to migration_not_found (surface map § 3)", async () => {
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers({
        create: vi.fn().mockResolvedValue(failure(404, "not_found")),
      }),
      initial: { label: "x", upSql: "SELECT 1" },
    });
    await state.validate();
    await flush();
    await state.submit();
    await flush();
    if (state.snapshot.submission.kind === "error") {
      expect(state.snapshot.submission.failureType).toBe("migration_not_found");
    } else {
      throw new Error("expected error submission");
    }
    state.dispose();
  });

  it("marks unknown thrown errors as unknown with a transport failure", async () => {
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers({
        create: vi.fn().mockRejectedValue(new Error("network down")),
      }),
      initial: { label: "x", upSql: "SELECT 1" },
    });
    await state.validate();
    await flush();
    await state.submit();
    await flush();
    if (state.snapshot.submission.kind === "error") {
      expect(state.snapshot.submission.failureType).toBe("unknown");
    } else {
      throw new Error("expected error submission");
    }
    state.dispose();
  });
});

// ─── cancel + dispose ─────────────────────────────────────────────────────

describe("createManualCreateState — cancel + dispose", () => {
  it("cancel resets validation/submission when not yet successful", async () => {
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers(),
      initial: { label: "x", upSql: "SELECT 1" },
    });
    await state.validate();
    await flush();
    state.cancel();
    expect(state.snapshot.validation.kind).toBe("idle");
    expect(state.snapshot.submission.kind).toBe("idle");
    state.dispose();
  });

  it("cancel preserves the success phase so the caller can read the migration", async () => {
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers(),
      initial: { label: "x", upSql: "SELECT 1" },
    });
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
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers({ validate }),
      initial: { upSql: "SELECT 1" },
    });
    state.dispose();
    await state.validate();
    await flush();
    expect(validate).not.toHaveBeenCalled();
  });

  it("fires onSuccess exactly once with the created migration", async () => {
    const onSuccess = vi.fn();
    const migration = makeMigration({ id: "mig-42" });
    const state = createManualCreateState({
      connectionId: "c",
      fetchers: makeFetchers({ create: vi.fn().mockResolvedValue(ok(migration)) }),
      onSuccess,
      initial: { label: "x", upSql: "SELECT 1" },
    });
    await state.validate();
    await flush();
    await state.submit();
    await flush();
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledWith(migration);
    state.dispose();
  });
});
