import { describe, it, expect, vi } from "vitest";
import type { MigrationApplyStatusResponse } from "#lib/api/types.ts";
import {
  createMigrationApplyStatusPoller,
  type PollerScheduler,
  type VisibilitySource,
} from "./apply-status-poller.svelte";

// Minimal fake scheduler that runs setTimeout callbacks when tick() advances past
// their due time. Handles are numeric ids; a "cleared" handle is dropped from the queue.
function createFakeScheduler() {
  interface Entry {
    id: number;
    dueAt: number;
    fn: () => void;
  }
  let now = 0;
  let nextId = 1;
  let queue: Entry[] = [];

  const scheduler: PollerScheduler = {
    setTimeout(fn, ms) {
      const entry: Entry = { id: nextId++, dueAt: now + ms, fn };
      queue.push(entry);
      return entry.id;
    },
    clearTimeout(handle) {
      queue = queue.filter((entry) => entry.id !== handle);
    },
  };

  function advance(ms: number): void {
    const target = now + ms;
    // Fire due entries in dueAt order until we reach the target.
    while (true) {
      const next = queue
        .filter((entry) => entry.dueAt <= target)
        .sort((a, b) => a.dueAt - b.dueAt)[0];
      if (!next) break;
      queue = queue.filter((entry) => entry.id !== next.id);
      now = next.dueAt;
      next.fn();
    }
    now = target;
  }

  return { scheduler, advance, pending: () => queue.length };
}

function createFakeVisibility(initialHidden = false) {
  let hidden = initialHidden;
  const listeners = new Set<() => void>();
  const source: VisibilitySource = {
    isHidden: () => hidden,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  function set(next: boolean) {
    hidden = next;
    for (const listener of listeners) listener();
  }
  return { source, set, listenerCount: () => listeners.size };
}

function makeStatus(
  overrides: Partial<MigrationApplyStatusResponse> = {}
): MigrationApplyStatusResponse {
  return {
    applying: false,
    migration_id: null,
    migration_version: null,
    started_at: null,
    user_id: null,
    ...overrides,
  };
}

// Flush microtasks so awaited fetches resolve before we advance the scheduler.
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("createMigrationApplyStatusPoller", () => {
  it("start fires an immediate poll and delivers the response via onUpdate", async () => {
    const { scheduler } = createFakeScheduler();
    const { source } = createFakeVisibility();
    const fetch = vi.fn().mockResolvedValue(makeStatus({ applying: true }));
    const onUpdate = vi.fn();

    const poller = createMigrationApplyStatusPoller({
      connectionId: "conn-1",
      fetch,
      onUpdate,
      scheduler,
      visibility: source,
    });

    poller.start();
    expect(poller.running).toBe(true);
    await flush();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("conn-1", expect.any(AbortSignal));
    expect(onUpdate).toHaveBeenCalledWith(makeStatus({ applying: true }));
  });

  it("keeps polling at the active interval while applying is true", async () => {
    const { scheduler, advance, pending } = createFakeScheduler();
    const { source } = createFakeVisibility();
    const fetch = vi.fn().mockResolvedValue(makeStatus({ applying: true }));
    const onUpdate = vi.fn();

    const poller = createMigrationApplyStatusPoller({
      connectionId: "conn-1",
      fetch,
      onUpdate,
      activeIntervalMs: 1000,
      scheduler,
      visibility: source,
    });

    poller.start();
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(pending()).toBe(1);

    advance(1000);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(2);

    advance(1000);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(3);

    poller.dispose();
  });

  it("goes idle on applying=false — no timer scheduled after the first fetch", async () => {
    const { scheduler, advance, pending } = createFakeScheduler();
    const { source } = createFakeVisibility();
    const fetch = vi.fn().mockResolvedValue(makeStatus({ applying: false }));

    const poller = createMigrationApplyStatusPoller({
      connectionId: "conn-1",
      fetch,
      onUpdate: () => {},
      activeIntervalMs: 500,
      scheduler,
      visibility: source,
    });

    poller.start();
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    // No follow-up timer while idle.
    expect(pending()).toBe(0);

    advance(60_000);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);

    poller.dispose();
  });

  it("stops looping when applying flips from true to false, resumes on refresh() that flips it back", async () => {
    const { scheduler, advance, pending } = createFakeScheduler();
    const { source } = createFakeVisibility();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(makeStatus({ applying: true }))
      .mockResolvedValueOnce(makeStatus({ applying: true }))
      .mockResolvedValueOnce(makeStatus({ applying: false }))
      .mockResolvedValue(makeStatus({ applying: true }));

    const poller = createMigrationApplyStatusPoller({
      connectionId: "conn-1",
      fetch,
      onUpdate: () => {},
      activeIntervalMs: 500,
      scheduler,
      visibility: source,
    });

    poller.start();
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);

    advance(500);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(2);

    advance(500);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(3); // returns applying=false → idle
    expect(pending()).toBe(0);

    advance(60_000);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(3);

    // External kick — e.g. WS migration_applied event on another connection's apply,
    // or the user just clicked Apply in this tab.
    poller.refresh();
    await flush();
    expect(fetch).toHaveBeenCalledTimes(4);
    // Latest response says applying=true → the loop is armed again.
    expect(pending()).toBe(1);

    poller.dispose();
  });

  it("refresh() is a no-op when disposed or not running", async () => {
    const { scheduler } = createFakeScheduler();
    const { source } = createFakeVisibility();
    const fetch = vi.fn().mockResolvedValue(makeStatus({ applying: false }));

    const poller = createMigrationApplyStatusPoller({
      connectionId: "conn-1",
      fetch,
      onUpdate: () => {},
      scheduler,
      visibility: source,
    });

    poller.refresh();
    await flush();
    expect(fetch).toHaveBeenCalledTimes(0);

    poller.start();
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);

    poller.dispose();
    poller.refresh();
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("start() is idempotent — a second call does not launch a second timer chain", async () => {
    const { scheduler, advance, pending } = createFakeScheduler();
    const { source } = createFakeVisibility();
    const fetch = vi.fn().mockResolvedValue(makeStatus({ applying: true }));

    const poller = createMigrationApplyStatusPoller({
      connectionId: "conn-1",
      fetch,
      onUpdate: () => {},
      activeIntervalMs: 500,
      scheduler,
      visibility: source,
    });

    poller.start();
    await flush();
    poller.start();
    await flush();

    expect(pending()).toBe(1);
    advance(500);
    await flush();
    // Two polls total (initial + one tick), not three.
    expect(fetch).toHaveBeenCalledTimes(2);

    poller.dispose();
  });

  it("stop cancels the pending timer and aborts the in-flight request", async () => {
    const { scheduler, advance, pending } = createFakeScheduler();
    const { source } = createFakeVisibility();
    let capturedSignal = null as AbortSignal | null;
    const fetch = vi.fn().mockImplementation(async (_id: string, signal: AbortSignal) => {
      capturedSignal = signal;
      return new Promise<MigrationApplyStatusResponse>(() => {
        // never resolves — the poller must abort to unblock
      });
    });

    const poller = createMigrationApplyStatusPoller({
      connectionId: "conn-1",
      fetch,
      onUpdate: () => {},
      activeIntervalMs: 500,
      scheduler,
      visibility: source,
    });

    poller.start();
    await flush();
    expect(capturedSignal?.aborted).toBe(false);

    poller.stop();
    expect(poller.running).toBe(false);
    expect(capturedSignal?.aborted).toBe(true);
    expect(pending()).toBe(0);

    // No further polls after stop, even after time passes.
    advance(5000);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("connection-scope guard: late responses from a stopped poller are dropped", async () => {
    const { scheduler } = createFakeScheduler();
    const { source } = createFakeVisibility();
    let resolveFirst!: (value: MigrationApplyStatusResponse) => void;
    const fetch = vi.fn().mockImplementationOnce(
      () =>
        new Promise<MigrationApplyStatusResponse>((r) => {
          resolveFirst = r;
        })
    );
    const onUpdate = vi.fn();

    const poller = createMigrationApplyStatusPoller({
      connectionId: "conn-1",
      fetch,
      onUpdate,
      scheduler,
      visibility: source,
    });

    poller.start();
    await flush();

    // Caller changes connection: stop the current poller before the response lands.
    poller.stop();
    resolveFirst(makeStatus({ applying: true }));
    await flush();

    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("throttles to hiddenIntervalMs while the tab is hidden", async () => {
    const { scheduler, advance } = createFakeScheduler();
    const { source, set } = createFakeVisibility();
    const fetch = vi.fn().mockResolvedValue(makeStatus({ applying: true }));

    const poller = createMigrationApplyStatusPoller({
      connectionId: "conn-1",
      fetch,
      onUpdate: () => {},
      activeIntervalMs: 1000,
      hiddenIntervalMs: 30_000,
      scheduler,
      visibility: source,
    });

    poller.start();
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);

    // Hide before the first scheduled interval expires. The already-scheduled
    // active-interval timer still fires (throttling applies to the NEXT schedule),
    // and after that fetch the next tick uses hiddenIntervalMs.
    set(true);
    advance(1_000);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(2);

    // Now sitting in the hidden throttle — 5s is not enough.
    advance(5_000);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(2);

    advance(25_000);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(3);

    poller.dispose();
  });

  it("fires an immediate poll when the tab becomes visible again", async () => {
    const { scheduler, advance } = createFakeScheduler();
    const { source, set } = createFakeVisibility(true);
    const fetch = vi.fn().mockResolvedValue(makeStatus({ applying: true }));

    const poller = createMigrationApplyStatusPoller({
      connectionId: "conn-1",
      fetch,
      onUpdate: () => {},
      activeIntervalMs: 1000,
      hiddenIntervalMs: 30_000,
      scheduler,
      visibility: source,
    });

    poller.start();
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);

    // Sitting in the hidden throttle window.
    advance(5_000);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);

    set(false);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(2);

    poller.dispose();
  });

  it("dispose cleans up the visibility listener and rejects further start()", async () => {
    const { scheduler } = createFakeScheduler();
    const { source, listenerCount } = createFakeVisibility();
    const fetch = vi.fn().mockResolvedValue(makeStatus());

    const poller = createMigrationApplyStatusPoller({
      connectionId: "conn-1",
      fetch,
      onUpdate: () => {},
      scheduler,
      visibility: source,
    });
    expect(listenerCount()).toBe(1);

    poller.start();
    await flush();
    poller.dispose();

    expect(poller.disposed).toBe(true);
    expect(poller.running).toBe(false);
    expect(listenerCount()).toBe(0);

    // start() after dispose must be inert.
    poller.start();
    expect(poller.running).toBe(false);
  });

  it("forwards non-abort errors to onError and keeps polling", async () => {
    const { scheduler, advance } = createFakeScheduler();
    const { source } = createFakeVisibility();
    const failure = new Error("boom");
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(makeStatus({ applying: true }));
    const onError = vi.fn();
    const onUpdate = vi.fn();

    const poller = createMigrationApplyStatusPoller({
      connectionId: "conn-1",
      fetch,
      onUpdate,
      onError,
      activeIntervalMs: 500,
      scheduler,
      visibility: source,
    });

    poller.start();
    await flush();
    expect(onError).toHaveBeenCalledWith(failure);

    advance(500);
    await flush();
    expect(onUpdate).toHaveBeenCalledWith(makeStatus({ applying: true }));

    poller.dispose();
  });
});
