import { describe, it, expect } from "vitest";
import { createMigrationIdempotentSubmitGuard } from "./idempotency.svelte";

// Deterministic key generator so equality assertions don't depend on crypto.randomUUID.
function counterGenerator(): () => string {
  let n = 0;
  return () => `key-${++n}`;
}

describe("createMigrationIdempotentSubmitGuard", () => {
  it("has no key before the first submit", () => {
    const guard = createMigrationIdempotentSubmitGuard(counterGenerator());
    expect(guard.currentKey).toBeNull();
    expect(guard.hasAttempt).toBe(false);
  });

  it("generates a key on the first submit and reports the attempt as active", () => {
    const guard = createMigrationIdempotentSubmitGuard(counterGenerator());
    const key = guard.keyForAttempt();
    expect(key).toBe("key-1");
    expect(guard.currentKey).toBe("key-1");
    expect(guard.hasAttempt).toBe(true);
  });

  it("returns the same key on a duplicate submit while an attempt is in flight", () => {
    const guard = createMigrationIdempotentSubmitGuard(counterGenerator());
    const first = guard.keyForAttempt();
    const duplicate = guard.keyForAttempt();
    expect(duplicate).toBe(first);
  });

  it("reuses the same key across retries within the same attempt", () => {
    const guard = createMigrationIdempotentSubmitGuard(counterGenerator());
    const first = guard.keyForAttempt();
    // Simulate a transport failure followed by three retries.
    for (let i = 0; i < 3; i++) {
      expect(guard.keyForAttempt()).toBe(first);
    }
  });

  it("clears the key on success so the next submit starts a fresh attempt", () => {
    const guard = createMigrationIdempotentSubmitGuard(counterGenerator());
    const first = guard.keyForAttempt();
    guard.clear();
    expect(guard.currentKey).toBeNull();
    expect(guard.hasAttempt).toBe(false);
    const next = guard.keyForAttempt();
    expect(next).not.toBe(first);
    expect(next).toBe("key-2");
  });

  it("clears the key on cancel so the next submit starts a fresh attempt", () => {
    const guard = createMigrationIdempotentSubmitGuard(counterGenerator());
    const first = guard.keyForAttempt();
    // Cancel is the same discard operation as success from the guard's POV —
    // both discharge the intent and free the slot for the next attempt.
    guard.clear();
    const next = guard.keyForAttempt();
    expect(next).not.toBe(first);
    expect(next).toBe("key-2");
  });

  it("rotate abandons the current key and returns a fresh one", () => {
    const guard = createMigrationIdempotentSubmitGuard(counterGenerator());
    const first = guard.keyForAttempt();
    const rotated = guard.rotate();
    expect(rotated).not.toBe(first);
    expect(rotated).toBe("key-2");
    expect(guard.currentKey).toBe("key-2");
    // Subsequent reads stick to the rotated key until the next clear/rotate.
    expect(guard.keyForAttempt()).toBe("key-2");
  });

  it("rotate starts a fresh attempt even when no attempt was active", () => {
    const guard = createMigrationIdempotentSubmitGuard(counterGenerator());
    const rotated = guard.rotate();
    expect(rotated).toBe("key-1");
    expect(guard.hasAttempt).toBe(true);
  });

  it("uses crypto.randomUUID by default (values are unique, non-empty strings)", () => {
    const guard = createMigrationIdempotentSubmitGuard();
    const a = guard.keyForAttempt();
    guard.rotate();
    const b = guard.keyForAttempt();
    expect(typeof a).toBe("string");
    expect(a.length).toBeGreaterThan(0);
    expect(a).not.toBe(b);
  });
});
