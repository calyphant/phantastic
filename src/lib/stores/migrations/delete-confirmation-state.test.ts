import { describe, it, expect, vi } from "vitest";
import type {
  ApiFailure,
  ApiResult,
  ApiSuccess,
  MigrationResponse,
} from "$lib/api/types";
import {
  createDeleteConfirmationState,
  type DeleteFetcher,
} from "./delete-confirmation-state.svelte";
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
    applied: false,
    order_index: 1,
    status: "pending",
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function ok204(): ApiSuccess<void> {
  return {
    ok: true,
    data: undefined,
    meta: { status: 204, headers: new Headers(), contentType: "" },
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

describe("createDeleteConfirmationState", () => {
  it("opens idle and allows submit", () => {
    const state = createDeleteConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch: vi.fn(),
      classifyFailure: classifyFactory({}),
    });
    expect(state.snapshot.phase.kind).toBe("idle");
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("submits, transitions to success, and emits onSuccess with the migration id", async () => {
    const fetch = vi.fn<DeleteFetcher>();
    fetch.mockResolvedValue(ok204());
    const onSuccess = vi.fn();

    const state = createDeleteConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration({ id: "mig-42" }),
      fetch,
      classifyFailure: classifyFactory({}),
      guard: createMigrationIdempotentSubmitGuard(counterGenerator()),
      onSuccess,
    });

    await state.submit();
    await flush();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe("conn-1");
    expect(fetch.mock.calls[0][1]).toBe("mig-42");
    expect(state.snapshot.phase.kind).toBe("success");
    expect(state.canSubmit).toBe(false);
    expect(onSuccess).toHaveBeenCalledWith("mig-42");
    state.dispose();
  });

  it("maps a not_found classification to migration_not_found on the error phase", async () => {
    const fetch = vi.fn<DeleteFetcher>();
    fetch.mockResolvedValue(failure(404, { code: "not_found" }));
    const state = createDeleteConfirmationState({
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

  it("classifies concurrent_state_transition_conflict into the error phase for caller inspection", async () => {
    const fetch = vi.fn<DeleteFetcher>();
    fetch.mockResolvedValue(failure(409, { code: "concurrent_state_transition_conflict" }));
    const state = createDeleteConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({ 409: "concurrent_state_transition_conflict" }),
    });
    await state.submit();
    await flush();
    const phase = state.snapshot.phase;
    if (phase.kind !== "error") throw new Error("expected error");
    expect(phase.failureType).toBe("concurrent_state_transition_conflict");
    state.dispose();
  });

  it("classifies transport errors as unknown and calls onError", async () => {
    const err = new Error("network down");
    const fetch = vi.fn<DeleteFetcher>();
    fetch.mockRejectedValue(err);
    const onError = vi.fn();
    const state = createDeleteConfirmationState({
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

  it("cancel() aborts an in-flight submit and returns to idle", async () => {
    let resolve!: (r: ApiResult<void>) => void;
    const fetch = vi.fn<DeleteFetcher>();
    fetch.mockImplementation(
      () => new Promise<ApiResult<void>>((res) => (resolve = res))
    );
    const guard = createMigrationIdempotentSubmitGuard(counterGenerator());
    const state = createDeleteConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({}),
      guard,
    });
    const p = state.submit();
    expect(state.snapshot.phase.kind).toBe("submitting");
    state.cancel();
    resolve(ok204());
    await p;
    await flush();

    expect(guard.currentKey).toBeNull();
    expect(state.snapshot.phase.kind).toBe("idle");
    state.dispose();
  });

  it("ignores duplicate submits while one is in flight", async () => {
    let calls = 0;
    const fetch = vi.fn<DeleteFetcher>();
    fetch.mockImplementation(async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 5));
      return ok204();
    });
    const state = createDeleteConfirmationState({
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

  it("dispose blocks further transitions from late fetch resolutions", async () => {
    let resolve!: (r: ApiResult<void>) => void;
    const fetch = vi.fn<DeleteFetcher>();
    fetch.mockImplementation(
      () => new Promise<ApiResult<void>>((res) => (resolve = res))
    );
    const state = createDeleteConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({}),
    });
    const p = state.submit();
    state.dispose();
    resolve(ok204());
    await p;
    await flush();
    expect(state.snapshot.phase.kind).not.toBe("success");
  });
});
