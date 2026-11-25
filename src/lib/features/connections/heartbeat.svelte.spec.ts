import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHeartbeat, HEARTBEAT_MS } from "./heartbeat.svelte.ts";

function fakeDoc(initial: DocumentVisibilityState = "visible") {
  const listeners = new Set<() => void>();
  return {
    visibilityState: initial,
    addEventListener: vi.fn((_: string, fn: () => void) => listeners.add(fn)),
    removeEventListener: vi.fn((_: string, fn: () => void) => listeners.delete(fn)),
    set(state: DocumentVisibilityState) {
      this.visibilityState = state;
      for (const fn of listeners) fn();
    },
    get listeners() {
      return listeners.size;
    },
  };
}

const target = { workspaceId: "w", connectionId: "c" };

describe("createHeartbeat", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("beats at once, then every 4 minutes while visible", async () => {
    const send = vi.fn(() => Promise.resolve());
    const doc = fakeDoc();
    const stop = createHeartbeat(target, { send, doc: doc as never }).start();
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(send).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 3);
    expect(send).toHaveBeenCalledTimes(2);
    expect(doc.listeners).toBe(0);
  });

  it("stops while hidden and beats once on return", async () => {
    const send = vi.fn(() => Promise.resolve());
    const doc = fakeDoc();
    const stop = createHeartbeat(target, { send, doc: doc as never }).start();
    doc.set("hidden");
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 2);
    expect(send).toHaveBeenCalledTimes(1);
    doc.set("visible");
    expect(send).toHaveBeenCalledTimes(2);
    stop();
  });

  it("sends nothing when started hidden, and starts only once", async () => {
    const send = vi.fn(() => Promise.resolve());
    const doc = fakeDoc("hidden");
    const heartbeat = createHeartbeat(target, { send, doc: doc as never });
    const stop = heartbeat.start();
    heartbeat.start();
    expect(doc.addEventListener).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(send).not.toHaveBeenCalled();
    stop();
  });

  it("swallows a failed beat and never retries it", async () => {
    const send = vi.fn(() => Promise.reject(new Error("down")));
    const doc = fakeDoc();
    const stop = createHeartbeat(target, { send, doc: doc as never }).start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(send).toHaveBeenCalledTimes(1);
    stop();
  });

  it("aborts the beat in flight on teardown", () => {
    let signal: AbortSignal | undefined;
    const send = vi.fn((_: unknown, s: AbortSignal) => {
      signal = s;
      return new Promise(() => {});
    });
    const stop = createHeartbeat(target, { send, doc: fakeDoc() as never }).start();
    stop();
    expect(signal?.aborted).toBe(true);
  });
});
