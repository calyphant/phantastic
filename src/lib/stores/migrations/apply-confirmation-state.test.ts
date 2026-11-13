import { describe, it, expect, vi } from "vitest";
import type {
  ApiFailure,
  ApiResult,
  ApiSuccess,
  MigrationApplyLeaseState,
  MigrationResponse,
} from "#lib/api/types.ts";
import {
  buildApplyRequest,
  createApplyConfirmationState,
  EMPTY_APPLY_INPUT,
  type ApplyFetcher,
} from "./apply-confirmation-state.svelte";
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
  return (f: ApiFailure): MigrationRecoveryKey | "not_found" => {
    return map[f.meta.status] ?? "unknown";
  };
}

describe("buildApplyRequest", () => {
  it("emits only the idempotency key when input is empty", () => {
    const body = buildApplyRequest(EMPTY_APPLY_INPUT, "k1");
    expect(body).toEqual({ idempotency_key: "k1" });
  });

  it("emits confirmed + token when both filled and trims whitespace", () => {
    const body = buildApplyRequest(
      { ...EMPTY_APPLY_INPUT, confirmed: true, confirmToken: "  abc  " },
      "k1"
    );
    expect(body).toEqual({ idempotency_key: "k1", confirmed: true, confirm_token: "abc" });
  });

  it("emits force_apply + force_reason when both filled, omits reason if empty", () => {
    const withReason = buildApplyRequest(
      { ...EMPTY_APPLY_INPUT, forceApply: true, forceReason: "prod hotfix" },
      "k1"
    );
    expect(withReason.force_apply).toBe(true);
    expect(withReason.force_reason).toBe("prod hotfix");

    const withoutReason = buildApplyRequest(
      { ...EMPTY_APPLY_INPUT, forceApply: true, forceReason: "  " },
      "k1"
    );
    expect(withoutReason.force_apply).toBe(true);
    expect("force_reason" in withoutReason).toBe(false);
  });
});

describe("createApplyConfirmationState", () => {
  it("opens idle for a routine migration with no pre-emptive blocker", () => {
    const state = createApplyConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch: vi.fn(),
      classifyFailure: classifyFactory({}),
    });
    expect(state.snapshot.phase.kind).toBe("idle");
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("opens with a confirmation blocker when the migration requires confirmation", () => {
    const state = createApplyConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration({ requires_confirmation: true }),
      fetch: vi.fn(),
      classifyFailure: classifyFactory({}),
    });
    const phase = state.snapshot.phase;
    expect(phase.kind).toBe("blocked");
    if (phase.kind !== "blocked") throw new Error("phase");
    expect(phase.branch.id).toBe("confirmation_required");
    expect(state.snapshot.requiredFields.has("confirmed")).toBe(true);
    expect(state.snapshot.requiredFields.has("confirm_token")).toBe(true);
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });

  it("opens with a lock blocker when apply-lease-state is held", () => {
    const lease: MigrationApplyLeaseState = {
      holder_id: "other-user",
      operation: "apply",
      expires_at: "2026-01-01T00:05:00Z",
    } as MigrationApplyLeaseState;
    const state = createApplyConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration({ apply_lease_state: lease }),
      fetch: vi.fn(),
      classifyFailure: classifyFactory({}),
    });
    const phase = state.snapshot.phase;
    if (phase.kind !== "blocked") throw new Error("phase");
    expect(phase.branch.id).toBe("apply_lock_contention");
    // Lock is informational — no fields to fill, so submit stays disabled.
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });

  it("does not submit while the confirmation fields are empty, then submits once filled", async () => {
    const fetch = vi.fn<ApplyFetcher>();
    const applied = makeMigration({ applied: true });
    fetch.mockResolvedValue(success(applied));

    const state = createApplyConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration({ requires_confirmation: true }),
      fetch,
      classifyFailure: classifyFactory({}),
      guard: createMigrationIdempotentSubmitGuard(counterGenerator()),
    });

    await state.submit();
    expect(fetch).not.toHaveBeenCalled();

    state.setInput({ confirmed: true, confirmToken: "tok-123" });
    expect(state.canSubmit).toBe(true);

    await state.submit();
    await flush();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][2]).toMatchObject({
      idempotency_key: "key-1",
      confirmed: true,
      confirm_token: "tok-123",
    });
    expect(state.snapshot.phase.kind).toBe("success");
    state.dispose();
  });

  it("reuses the idempotency key across a blocker → resubmit cycle", async () => {
    const fetch = vi.fn<ApplyFetcher>();
    fetch
      .mockResolvedValueOnce(
        failure(409, { code: "confirmation_required", message: "confirm first" })
      )
      .mockResolvedValueOnce(success(makeMigration({ applied: true })));

    const state = createApplyConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({ 409: "confirmation_required" }),
      guard: createMigrationIdempotentSubmitGuard(counterGenerator()),
    });

    await state.submit();
    await flush();

    const phase = state.snapshot.phase;
    if (phase.kind !== "blocked") throw new Error("expected blocked");
    expect(phase.branch.id).toBe("confirmation_required");

    state.setInput({ confirmed: true, confirmToken: "tok" });
    await state.submit();
    await flush();

    expect(fetch).toHaveBeenCalledTimes(2);
    // Same key across both submits — one intent, backend-honored retry.
    expect(fetch.mock.calls[0][2].idempotency_key).toBe("key-1");
    expect(fetch.mock.calls[1][2].idempotency_key).toBe("key-1");
    expect(state.snapshot.phase.kind).toBe("success");
    state.dispose();
  });

  it("emits onSuccess with the server row and stays in the success phase", async () => {
    const applied = makeMigration({ applied: true, applied_at: "2026-01-01T00:00:01Z" });
    const fetch = vi.fn().mockResolvedValue(success(applied));
    const onSuccess = vi.fn();

    const state = createApplyConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({}),
      onSuccess,
    });

    await state.submit();
    await flush();

    expect(onSuccess).toHaveBeenCalledWith(applied);
    expect(state.snapshot.phase.kind).toBe("success");
    // Success phase disables submit permanently — caller closes the modal.
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });

  it("routes a not_found classification to a hard error, not a blocker", async () => {
    const fetch = vi.fn().mockResolvedValue(failure(404, { code: "not_found" }));
    const state = createApplyConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({ 404: "not_found" }),
    });

    await state.submit();
    await flush();

    const phase = state.snapshot.phase;
    if (phase.kind !== "error") throw new Error("expected error phase");
    expect(phase.failureType).toBe("migration_not_found");
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });

  it("classifies transport errors as unknown and calls onError", async () => {
    const err = new Error("connection reset");
    const fetch = vi.fn().mockRejectedValue(err);
    const onError = vi.fn();
    const state = createApplyConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({}),
      onError,
    });

    await state.submit();
    await flush();

    const phase = state.snapshot.phase;
    if (phase.kind !== "error") throw new Error("expected error phase");
    expect(phase.failureType).toBe("unknown");
    expect(onError).toHaveBeenCalledWith(err);
    state.dispose();
  });

  it("cancel() aborts an in-flight submit, clears the guard, and re-derives the initial blocker", async () => {
    let resolve!: (r: ApiResult<MigrationResponse>) => void;
    const fetch = vi
      .fn()
      .mockImplementation(
        () => new Promise<ApiResult<MigrationResponse>>((res) => (resolve = res))
      );
    const guard = createMigrationIdempotentSubmitGuard(counterGenerator());
    const state = createApplyConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration({ requires_confirmation: true }),
      fetch,
      classifyFailure: classifyFactory({}),
      guard,
    });

    state.setInput({ confirmed: true, confirmToken: "tok" });
    const p = state.submit();
    expect(state.snapshot.phase.kind).toBe("submitting");
    state.cancel();
    resolve(success(makeMigration({ applied: true })));
    await p;
    await flush();

    // Cancel drops the key so a re-open re-mints, and it re-derives the pre-emptive
    // confirmation blocker so the reopened modal still shows what's required.
    expect(guard.currentKey).toBeNull();
    expect(state.snapshot.input.confirmed).toBe(false);
    const phase = state.snapshot.phase;
    expect(phase.kind).toBe("blocked");
    state.dispose();
  });

  it("setApplyLeaseState clears the lock blocker when the lease releases", () => {
    const heldLease: MigrationApplyLeaseState = {
      holder_id: "other",
      operation: "apply",
      expires_at: "2026-01-01T00:05:00Z",
    } as MigrationApplyLeaseState;
    const state = createApplyConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration({ apply_lease_state: heldLease }),
      fetch: vi.fn(),
      classifyFailure: classifyFactory({}),
    });
    expect(state.snapshot.phase.kind).toBe("blocked");

    state.setApplyLeaseState(null);
    expect(state.snapshot.phase.kind).toBe("idle");
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("ignores duplicate submit calls while one is in flight", async () => {
    let calls = 0;
    const fetch = vi.fn().mockImplementation(async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 5));
      return success(makeMigration({ applied: true }));
    });
    const state = createApplyConfirmationState({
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

  it("dispose aborts an in-flight submit and stops further transitions", async () => {
    let resolve!: (r: ApiResult<MigrationResponse>) => void;
    const fetch = vi
      .fn()
      .mockImplementation(
        () => new Promise<ApiResult<MigrationResponse>>((res) => (resolve = res))
      );
    const state = createApplyConfirmationState({
      connectionId: "conn-1",
      migration: makeMigration(),
      fetch,
      classifyFailure: classifyFactory({}),
    });
    const p = state.submit();
    state.dispose();
    resolve(success(makeMigration({ applied: true })));
    await p;
    await flush();
    // Post-dispose, the phase snapshot should not have advanced to success.
    expect(state.snapshot.phase.kind).not.toBe("success");
  });
});
