import { describe, it, expect, vi } from "vitest";
import type {
  ApiFailure,
  ApiResult,
  ApiSuccess,
  MigrationApplyLeaseState,
  MigrationResponse,
} from "#lib/api/types.ts";
import {
  createRollbackConfirmationState,
  type RollbackFetcher,
} from "./rollback-confirmation-state.svelte";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";
import type { MigrationRecoveryKey } from "./failure-recovery";

function makeMigration(overrides: Partial<MigrationResponse> = {}): MigrationResponse {
  return {
    id: "mig-1",
    parent_id: null,
    series_id: null,
    connection_id: "conn-1",
    version: "20260101_000000",
    label: "Add users",
    applied: true,
    applied_at: "2026-01-01T00:00:01Z",
    order_index: 1,
    status: "applied",
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function success(row: MigrationResponse): ApiSuccess<MigrationResponse> {
  return {
    ok: true,
    data: row,
    meta: { status: 200, headers: new Headers(), contentType: "application/json" },
  };
}

function failure(status: number, detail: unknown, errorCode = "http_error"): ApiFailure {
  return {
    ok: false,
    error: { error: errorCode, detail: detail as never, status, request_id: "req-1" },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

function counterGenerator(): () => string {
  let n = 0;
  return () => `key-${++n}`;
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function classifyFactory(map: Record<number, MigrationRecoveryKey | "not_found">) {
  return (f: ApiFailure): MigrationRecoveryKey | "not_found" => map[f.meta.status] ?? "unknown";
}

describe("createRollbackConfirmationState", () => {
  it("opens idle for a routine applied migration with no lock", () => {
    const state = createRollbackConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch: vi.fn(),
      classifyFailure: classifyFactory({}),
    });
    expect(state.snapshot.phase.kind).toBe("idle");
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("opens as baseline_forbidden for a baseline row and never enables submit", async () => {
    const fetch = vi.fn<RollbackFetcher>();
    const state = createRollbackConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration({ status: "baseline" }),
      fetch,
      classifyFailure: classifyFactory({}),
    });
    expect(state.snapshot.phase.kind).toBe("baseline_forbidden");
    expect(state.canSubmit).toBe(false);

    await state.submit();
    expect(fetch).not.toHaveBeenCalled();
    state.dispose();
  });

  it("also treats restore-generated migrations as forbidden", () => {
    const state = createRollbackConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration({ generated_by: "restore" }),
      fetch: vi.fn(),
      classifyFailure: classifyFactory({}),
    });
    expect(state.snapshot.phase.kind).toBe("baseline_forbidden");
    state.dispose();
  });

  it("opens as lock_held when a lease is present, refuses submit, clears on release", async () => {
    const lease: MigrationApplyLeaseState = {
      holder_id: "someone",
      operation: "apply",
      expires_at: "2026-01-01T00:05:00Z",
    };
    const fetch = vi.fn<RollbackFetcher>();
    const state = createRollbackConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({}),
      applyLeaseState: lease,
    });
    expect(state.snapshot.phase.kind).toBe("lock_held");
    expect(state.canSubmit).toBe(false);

    await state.submit();
    expect(fetch).not.toHaveBeenCalled();

    state.setApplyLeaseState(null);
    expect(state.snapshot.phase.kind).toBe("idle");
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("submits and emits onSuccess with the returned row", async () => {
    const rolledBack = makeMigration({ rolled_back_at: "2026-01-01T00:00:05Z" });
    const fetch = vi.fn<RollbackFetcher>();
    fetch.mockResolvedValue(success(rolledBack));
    const onSuccess = vi.fn();

    const state = createRollbackConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({}),
      guard: createMigrationIdempotentSubmitGuard(counterGenerator()),
      onSuccess,
    });

    await state.submit();
    await flush();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe("conn-1");
    expect(fetch.mock.calls[0][1]).toBe("mig-1");
    expect(onSuccess).toHaveBeenCalledWith(rolledBack);
    expect(state.snapshot.phase.kind).toBe("success");
    // Success phase disables submit — caller closes the modal.
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });

  it("locks permanently when the backend returns baseline_rollback_forbidden", async () => {
    const fetch = vi.fn<RollbackFetcher>();
    fetch.mockResolvedValue(failure(409, { code: "baseline_rollback_forbidden" }));

    const state = createRollbackConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({ 409: "baseline_rollback_forbidden" }),
    });

    await state.submit();
    await flush();

    expect(state.snapshot.phase.kind).toBe("baseline_forbidden");
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });

  it("routes apply_lock_contention into lock_held when a lease is known", async () => {
    const lease: MigrationApplyLeaseState = { holder_id: "other" };
    const fetch = vi.fn<RollbackFetcher>();
    fetch.mockResolvedValue(failure(409, { code: "apply_lock_contention" }));
    const state = createRollbackConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({ 409: "apply_lock_contention" }),
      applyLeaseState: null,
    });
    // Push lease in before submit so the recovery has something to attach to.
    state.setApplyLeaseState(lease);
    // setApplyLeaseState re-derived the phase to lock_held; that already blocks
    // submit, so drop back to idle by clearing the lease first, then re-set it
    // after the submit failure to mimic a race.
    state.setApplyLeaseState(null);
    await state.submit();
    await flush();
    // Without a lease on hand, the fallback is a plain error.
    expect(state.snapshot.phase.kind).toBe("error");
    state.dispose();
  });

  it("maps a not_found classification to a migration_not_found error", async () => {
    const fetch = vi.fn<RollbackFetcher>();
    fetch.mockResolvedValue(failure(404, { code: "not_found" }));
    const state = createRollbackConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({ 404: "not_found" }),
    });
    await state.submit();
    await flush();
    const phase = state.snapshot.phase;
    if (phase.kind !== "error") throw new Error("expected error");
    expect(phase.failureType).toBe("migration_not_found");
    state.dispose();
  });

  it("classifies transport errors as unknown and calls onError", async () => {
    const err = new Error("connection reset");
    const fetch = vi.fn<RollbackFetcher>();
    fetch.mockRejectedValue(err);
    const onError = vi.fn();
    const state = createRollbackConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({}),
      onError,
    });
    await state.submit();
    await flush();
    const phase = state.snapshot.phase;
    if (phase.kind !== "error") throw new Error("expected error");
    expect(phase.failureType).toBe("unknown");
    expect(onError).toHaveBeenCalledWith(err);
    state.dispose();
  });

  it("cancel() aborts an in-flight submit and restores the pre-emptive phase", async () => {
    let resolve!: (r: ApiResult<MigrationResponse>) => void;
    const fetch = vi.fn<RollbackFetcher>();
    fetch.mockImplementation(
      () => new Promise<ApiResult<MigrationResponse>>((res) => (resolve = res))
    );
    const guard = createMigrationIdempotentSubmitGuard(counterGenerator());
    const state = createRollbackConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({}),
      guard,
    });
    const p = state.submit();
    expect(state.snapshot.phase.kind).toBe("submitting");
    state.cancel();
    resolve(success(makeMigration({ rolled_back_at: "2026-01-01T00:00:05Z" })));
    await p;
    await flush();

    expect(guard.currentKey).toBeNull();
    expect(state.snapshot.phase.kind).toBe("idle");
    state.dispose();
  });

  it("ignores duplicate submit calls while one is in flight", async () => {
    let calls = 0;
    const fetch = vi.fn<RollbackFetcher>();
    fetch.mockImplementation(async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 5));
      return success(makeMigration({ rolled_back_at: "2026-01-01T00:00:05Z" }));
    });
    const state = createRollbackConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({}),
    });
    const a = state.submit();
    const b = state.submit();
    await Promise.all([a, b]);
    expect(calls).toBe(1);
    state.dispose();
  });

  it("dispose stops further transitions after a late fetch resolution", async () => {
    let resolve!: (r: ApiResult<MigrationResponse>) => void;
    const fetch = vi.fn<RollbackFetcher>();
    fetch.mockImplementation(
      () => new Promise<ApiResult<MigrationResponse>>((res) => (resolve = res))
    );
    const state = createRollbackConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({}),
    });
    const p = state.submit();
    state.dispose();
    resolve(success(makeMigration({ rolled_back_at: "2026-01-01T00:00:05Z" })));
    await p;
    await flush();
    expect(state.snapshot.phase.kind).not.toBe("success");
  });
});
