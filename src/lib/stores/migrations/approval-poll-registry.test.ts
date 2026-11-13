import { describe, it, expect, vi } from "vitest";
import type { MigrationApprovalStatusResponse } from "#lib/api/types.ts";
import {
  createApprovalPollRegistry,
  type ApprovalPollerScheduler,
} from "./approval-poll-registry.svelte";

function createFakeScheduler() {
  interface Entry {
    id: number;
    dueAt: number;
    fn: () => void;
  }
  let now = 0;
  let nextId = 1;
  let queue: Entry[] = [];

  const scheduler: ApprovalPollerScheduler = {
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

function makeApprovalStatus(
  overrides: Partial<MigrationApprovalStatusResponse> = {}
): MigrationApprovalStatusResponse {
  return {
    migration_id: "mig-1",
    approval_required: true,
    status: "pending",
    approval_request_id: "req-1",
    required_approvals: 1,
    received_approvals: 0,
    reviewers: [],
    rejection_reason: null,
    expires_at: null,
    ...overrides,
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("createApprovalPollRegistry", () => {
  it("register creates a poller and start fires an immediate poll", async () => {
    const { scheduler } = createFakeScheduler();
    const fetchFn = vi.fn().mockResolvedValue(makeApprovalStatus());
    const onUpdate = vi.fn();

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      scheduler,
    });

    const poller = registry.register("mig-1", onUpdate);
    poller.start();
    await flush();

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledWith("conn-1", "mig-1", expect.any(AbortSignal));
    expect(onUpdate).toHaveBeenCalledWith(makeApprovalStatus());
    expect(poller.lastStatus).toEqual(makeApprovalStatus());

    registry.dispose();
  });

  it("duplicate protection: register returns the same poller for the same migrationId", async () => {
    const { scheduler } = createFakeScheduler();
    const fetchFn = vi.fn().mockResolvedValue(makeApprovalStatus());

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      scheduler,
    });

    const onUpdate1 = vi.fn();
    const onUpdate2 = vi.fn();
    const poller1 = registry.register("mig-1", onUpdate1);
    const poller2 = registry.register("mig-1", onUpdate2);

    expect(poller1).toBe(poller2);

    registry.dispose();
  });

  it("separate pollers for different migrationIds", async () => {
    const { scheduler } = createFakeScheduler();
    const fetchFn = vi.fn().mockResolvedValue(makeApprovalStatus());

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      scheduler,
    });

    const poller1 = registry.register("mig-1", vi.fn());
    const poller2 = registry.register("mig-2", vi.fn());

    expect(poller1).not.toBe(poller2);
    expect(poller1.migrationId).toBe("mig-1");
    expect(poller2.migrationId).toBe("mig-2");

    registry.dispose();
  });

  it("polls at the configured interval", async () => {
    const { scheduler, advance } = createFakeScheduler();
    const fetchFn = vi.fn().mockResolvedValue(makeApprovalStatus());
    const onUpdate = vi.fn();

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      intervalMs: 2000,
      scheduler,
    });

    const poller = registry.register("mig-1", onUpdate);
    poller.start();
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(1);

    advance(2000);
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(2);

    advance(2000);
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(3);

    registry.dispose();
  });

  it("stops polling on final state: approved", async () => {
    const { scheduler, advance, pending } = createFakeScheduler();
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(makeApprovalStatus({ status: "pending" }))
      .mockResolvedValueOnce(makeApprovalStatus({ status: "approved", received_approvals: 1 }));
    const onUpdate = vi.fn();

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      intervalMs: 1000,
      scheduler,
    });

    const poller = registry.register("mig-1", onUpdate);
    poller.start();
    await flush();
    expect(poller.running).toBe(true);

    advance(1000);
    await flush();
    expect(poller.running).toBe(false);
    expect(onUpdate).toHaveBeenCalledTimes(2);
    expect(pending()).toBe(0);

    registry.dispose();
  });

  it("stops polling on final state: rejected", async () => {
    const { scheduler } = createFakeScheduler();
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        makeApprovalStatus({ status: "rejected", rejection_reason: "looks wrong" })
      );
    const onUpdate = vi.fn();

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      scheduler,
    });

    const poller = registry.register("mig-1", onUpdate);
    poller.start();
    await flush();

    expect(poller.running).toBe(false);
    expect(poller.lastStatus?.status).toBe("rejected");

    registry.dispose();
  });

  it("stops polling on final state: cancelled", async () => {
    const { scheduler } = createFakeScheduler();
    const fetchFn = vi.fn().mockResolvedValue(makeApprovalStatus({ status: "cancelled" }));

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      scheduler,
    });

    const poller = registry.register("mig-1", vi.fn());
    poller.start();
    await flush();

    expect(poller.running).toBe(false);

    registry.dispose();
  });

  it("stops polling on final state: expired", async () => {
    const { scheduler } = createFakeScheduler();
    const fetchFn = vi.fn().mockResolvedValue(makeApprovalStatus({ status: "expired" }));

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      scheduler,
    });

    const poller = registry.register("mig-1", vi.fn());
    poller.start();
    await flush();

    expect(poller.running).toBe(false);

    registry.dispose();
  });

  it("stops polling on final state: not_required", async () => {
    const { scheduler } = createFakeScheduler();
    const fetchFn = vi
      .fn()
      .mockResolvedValue(makeApprovalStatus({ status: "not_required", approval_required: false }));

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      scheduler,
    });

    const poller = registry.register("mig-1", vi.fn());
    poller.start();
    await flush();

    expect(poller.running).toBe(false);

    registry.dispose();
  });

  it("continues polling on non-final state: missing", async () => {
    const { scheduler, advance, pending } = createFakeScheduler();
    const fetchFn = vi.fn().mockResolvedValue(makeApprovalStatus({ status: "missing" }));

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      intervalMs: 1000,
      scheduler,
    });

    const poller = registry.register("mig-1", vi.fn());
    poller.start();
    await flush();

    expect(poller.running).toBe(true);
    expect(pending()).toBe(1);

    advance(1000);
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(poller.running).toBe(true);

    registry.dispose();
  });

  it("start is idempotent — second call does not launch a second timer chain", async () => {
    const { scheduler, advance, pending } = createFakeScheduler();
    const fetchFn = vi.fn().mockResolvedValue(makeApprovalStatus());

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      intervalMs: 1000,
      scheduler,
    });

    const poller = registry.register("mig-1", vi.fn());
    poller.start();
    await flush();
    poller.start();
    await flush();

    expect(pending()).toBe(1);
    advance(1000);
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(2);

    registry.dispose();
  });

  it("stop cancels the pending timer and aborts the in-flight request", async () => {
    const { scheduler, advance, pending } = createFakeScheduler();
    let capturedSignal = null as AbortSignal | null;
    const fetchFn = vi
      .fn()
      .mockImplementation(async (_cid: string, _mid: string, signal: AbortSignal) => {
        capturedSignal = signal;
        return new Promise<MigrationApprovalStatusResponse>(() => {});
      });

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      scheduler,
    });

    const poller = registry.register("mig-1", vi.fn());
    poller.start();
    await flush();
    expect(capturedSignal?.aborted).toBe(false);

    poller.stop();
    expect(poller.running).toBe(false);
    expect(capturedSignal?.aborted).toBe(true);
    expect(pending()).toBe(0);

    advance(10_000);
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(1);

    registry.dispose();
  });

  it("late responses after stop are dropped (generation guard)", async () => {
    const { scheduler } = createFakeScheduler();
    let resolveFirst!: (value: MigrationApprovalStatusResponse) => void;
    const fetchFn = vi.fn().mockImplementationOnce(
      () =>
        new Promise<MigrationApprovalStatusResponse>((r) => {
          resolveFirst = r;
        })
    );
    const onUpdate = vi.fn();

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      scheduler,
    });

    const poller = registry.register("mig-1", onUpdate);
    poller.start();
    await flush();

    poller.stop();
    resolveFirst(makeApprovalStatus({ status: "approved" }));
    await flush();

    expect(onUpdate).not.toHaveBeenCalled();
    expect(poller.lastStatus).toBeNull();

    registry.dispose();
  });

  it("keeps polling after a fetch error", async () => {
    const { scheduler, advance } = createFakeScheduler();
    const fetchFn = vi
      .fn()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(makeApprovalStatus());
    const onUpdate = vi.fn();

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      intervalMs: 1000,
      scheduler,
    });

    const poller = registry.register("mig-1", onUpdate);
    poller.start();
    await flush();
    expect(poller.running).toBe(true);
    expect(onUpdate).not.toHaveBeenCalled();

    advance(1000);
    await flush();
    expect(onUpdate).toHaveBeenCalledWith(makeApprovalStatus());

    registry.dispose();
  });

  it("deregister disposes a single poller and removes it from the registry", async () => {
    const { scheduler } = createFakeScheduler();
    const fetchFn = vi.fn().mockResolvedValue(makeApprovalStatus());

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      scheduler,
    });

    const poller = registry.register("mig-1", vi.fn());
    poller.start();
    await flush();

    registry.deregister("mig-1");
    expect(poller.disposed).toBe(true);
    expect(poller.running).toBe(false);
    expect(registry.get("mig-1")).toBeUndefined();

    registry.dispose();
  });

  it("get returns undefined for an unregistered migration", () => {
    const { scheduler } = createFakeScheduler();
    const fetchFn = vi.fn();

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      scheduler,
    });

    expect(registry.get("mig-unknown")).toBeUndefined();

    registry.dispose();
  });

  it("dispose cleans up all pollers and rejects further register()", async () => {
    const { scheduler } = createFakeScheduler();
    const fetchFn = vi.fn().mockResolvedValue(makeApprovalStatus());

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      scheduler,
    });

    const poller1 = registry.register("mig-1", vi.fn());
    const poller2 = registry.register("mig-2", vi.fn());
    poller1.start();
    poller2.start();
    await flush();

    registry.dispose();

    expect(registry.disposed).toBe(true);
    expect(poller1.disposed).toBe(true);
    expect(poller2.disposed).toBe(true);
    expect(poller1.running).toBe(false);
    expect(poller2.running).toBe(false);

    expect(() => registry.register("mig-3", vi.fn())).toThrow("disposed");
  });

  it("start after dispose is inert on individual poller", async () => {
    const { scheduler } = createFakeScheduler();
    const fetchFn = vi.fn().mockResolvedValue(makeApprovalStatus());

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      scheduler,
    });

    const poller = registry.register("mig-1", vi.fn());
    poller.dispose();
    poller.start();

    expect(poller.running).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();

    registry.dispose();
  });

  it("connectionId is exposed on the registry", () => {
    const { scheduler } = createFakeScheduler();
    const registry = createApprovalPollRegistry({
      connectionId: "conn-42",
      fetch: vi.fn(),
      scheduler,
    });

    expect(registry.connectionId).toBe("conn-42");

    registry.dispose();
  });

  it("re-register after deregister creates a fresh poller", async () => {
    const { scheduler } = createFakeScheduler();
    const fetchFn = vi.fn().mockResolvedValue(makeApprovalStatus());

    const registry = createApprovalPollRegistry({
      connectionId: "conn-1",
      fetch: fetchFn,
      scheduler,
    });

    const poller1 = registry.register("mig-1", vi.fn());
    registry.deregister("mig-1");

    const poller2 = registry.register("mig-1", vi.fn());
    expect(poller2).not.toBe(poller1);
    expect(poller2.disposed).toBe(false);

    registry.dispose();
  });
});
