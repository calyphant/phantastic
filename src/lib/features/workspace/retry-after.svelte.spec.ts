import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWait } from "./retry-after.svelte.ts";

// A 429 or 503 holds a control until the server's wait passes. Some of those answers carry no
// `Retry-After` (teams.md), and the control must still come back by itself (C24).

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createWait", () => {
  it("waits for the server's Retry-After", () => {
    const wait = createWait();
    wait.start(5);
    expect(wait.waiting).toBe(true);
    vi.advanceTimersByTime(5_000);
    expect(wait.waiting).toBe(false);
  });

  it("waits 30 seconds when the answer has no Retry-After, then re-enables", () => {
    const wait = createWait();
    wait.start(null);
    vi.advanceTimersByTime(29_000);
    expect(wait.waiting).toBe(true);
    expect(wait.seconds).toBe(1);
    vi.advanceTimersByTime(1_000);
    expect(wait.waiting).toBe(false);
    expect(wait.seconds).toBe(0);
  });

  it("stops its timer on dispose", () => {
    const wait = createWait();
    wait.start(null);
    wait.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
