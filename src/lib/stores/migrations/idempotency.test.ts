import { describe, expect, it } from "vitest";
import { MigrationIdempotentSubmitGuard } from "./idempotency.svelte";

function guard() {
  let index = 0;
  return new MigrationIdempotentSubmitGuard({ createKey: () => `key-${++index}` });
}

describe("MigrationIdempotentSubmitGuard", () => {
  it("creates a key for the first submit", () => {
    expect(guard().begin("apply:m1", "attempt-1")?.idempotencyKey).toBe("key-1");
  });

  it("blocks duplicate submits for the same scope", () => {
    const submitGuard = guard();
    expect(submitGuard.begin("apply:m1", "attempt-1")).not.toBeNull();
    expect(submitGuard.begin("apply:m1", "attempt-2")).toBeNull();
  });

  it("reuses the same key for retry after a retryable failure", () => {
    const submitGuard = guard();
    const first = submitGuard.begin("apply:m1", "attempt-1");
    expect(first).not.toBeNull();
    submitGuard.failForRetry(first!);
    expect(submitGuard.begin("apply:m1", "attempt-2")).toMatchObject({
      idempotencyKey: "key-1",
      retry: true,
    });
  });

  it("clears the key after success", () => {
    const submitGuard = guard();
    const first = submitGuard.begin("apply:m1", "attempt-1");
    submitGuard.succeed(first!);
    expect(submitGuard.begin("apply:m1", "attempt-2")?.idempotencyKey).toBe("key-2");
  });

  it("clears the key after cancel", () => {
    const submitGuard = guard();
    const first = submitGuard.begin("apply:m1", "attempt-1");
    submitGuard.cancel(first!);
    expect(submitGuard.begin("apply:m1", "attempt-2")?.idempotencyKey).toBe("key-2");
  });

  it("rotates keys for new attempts in separate scopes", () => {
    const submitGuard = guard();
    const apply = submitGuard.begin("apply:m1", "attempt-1");
    const rollback = submitGuard.begin("rollback:m1", "attempt-1");
    expect(apply?.idempotencyKey).toBe("key-1");
    expect(rollback?.idempotencyKey).toBe("key-2");
  });
});
