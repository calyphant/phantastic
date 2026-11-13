import { describe, it, expect, vi } from "vitest";
import type { ApiFailure, ApiResult, ApiSuccess, ValidateMigrationResponse } from "#lib/api/types.ts";
import {
  createMigrationValidationState,
  type ValidationFetcher,
  type ValidationScheduler,
} from "./validation-state.svelte";

function success(
  overrides: Partial<ValidateMigrationResponse> = {}
): ApiSuccess<ValidateMigrationResponse> {
  return {
    ok: true,
    data: { syntax_valid: true, validation_error: null, ...overrides },
    meta: { status: 200, headers: new Headers(), contentType: "application/json" },
  };
}

function failure(status: number, detail: string): ApiFailure {
  return {
    ok: false,
    error: { error: "http_error", detail, status },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

function createFakeScheduler() {
  interface Entry {
    id: number;
    dueAt: number;
    fn: () => void;
  }
  let now = 0;
  let nextId = 1;
  let queue: Entry[] = [];

  const scheduler: ValidationScheduler = {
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

// Flush microtasks so awaited fetch resolutions land before the next assertion.
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface FetchProbe {
  fetch: ValidationFetcher;
  calls: Array<{ sql: string; aborted: boolean }>;
  resolve: (result: ApiResult<ValidateMigrationResponse>) => void;
  reject: (err: unknown) => void;
}

function createFetchProbe(): FetchProbe {
  const calls: FetchProbe["calls"] = [];
  const resolvers: Array<(result: ApiResult<ValidateMigrationResponse>) => void> = [];
  const rejecters: Array<(err: unknown) => void> = [];

  const fetch: ValidationFetcher = (_connectionId, sql, signal) => {
    const index = calls.length;
    calls.push({ sql, aborted: false });
    signal.addEventListener("abort", () => {
      calls[index].aborted = true;
    });
    return new Promise((resolve, reject) => {
      resolvers.push(resolve);
      rejecters.push(reject);
    });
  };

  return {
    fetch,
    calls,
    resolve(result) {
      const next = resolvers.shift();
      if (!next) throw new Error("no pending fetch to resolve");
      next(result);
    },
    reject(err) {
      const next = rejecters.shift();
      if (!next) throw new Error("no pending fetch to reject");
      next(err);
    },
  };
}

describe("createMigrationValidationState", () => {
  it("starts idle", () => {
    const probe = createFetchProbe();
    const { scheduler } = createFakeScheduler();
    const state = createMigrationValidationState({
      connectionId: "conn-1",
      fetch: probe.fetch,
      scheduler,
    });
    expect(state.snapshot.status).toBe("idle");
    expect(state.snapshot.sql).toBe("");
  });

  it("returns to idle when SQL is cleared and aborts any in-flight request", async () => {
    const probe = createFetchProbe();
    const { scheduler, advance } = createFakeScheduler();
    const state = createMigrationValidationState({
      connectionId: "conn-1",
      fetch: probe.fetch,
      debounceMs: 100,
      scheduler,
    });

    state.setSql("SELECT 1");
    advance(100);
    await flush();
    expect(probe.calls).toHaveLength(1);

    state.setSql("");
    expect(state.snapshot.status).toBe("idle");
    expect(probe.calls[0].aborted).toBe(true);
    // Late resolution should not resurrect a valid/invalid state.
    probe.resolve(success());
    await flush();
    expect(state.snapshot.status).toBe("idle");
  });

  it("debounces rapid setSql calls and only fires once for the last value", async () => {
    const probe = createFetchProbe();
    const { scheduler, advance } = createFakeScheduler();
    const state = createMigrationValidationState({
      connectionId: "conn-1",
      fetch: probe.fetch,
      debounceMs: 300,
      scheduler,
    });

    state.setSql("SELECT 1");
    state.setSql("SELECT 1;");
    state.setSql("SELECT 1; -- keep");
    expect(state.snapshot.status).toBe("pending");
    expect(probe.calls).toHaveLength(0);

    advance(299);
    expect(probe.calls).toHaveLength(0);
    advance(1);
    await flush();
    expect(probe.calls).toHaveLength(1);
    expect(probe.calls[0].sql).toBe("SELECT 1; -- keep");
  });

  it("transitions to valid when the server reports syntax_valid: true", async () => {
    const probe = createFetchProbe();
    const { scheduler, advance } = createFakeScheduler();
    const state = createMigrationValidationState({
      connectionId: "conn-1",
      fetch: probe.fetch,
      debounceMs: 50,
      scheduler,
    });

    state.setSql("SELECT 1");
    advance(50);
    probe.resolve(success());
    await flush();

    expect(state.snapshot.status).toBe("valid");
    expect(state.snapshot.syntaxValid).toBe(true);
    expect(state.snapshot.error).toBeNull();
  });

  it("transitions to invalid with the server-reported error text", async () => {
    const probe = createFetchProbe();
    const { scheduler, advance } = createFakeScheduler();
    const state = createMigrationValidationState({
      connectionId: "conn-1",
      fetch: probe.fetch,
      debounceMs: 50,
      scheduler,
    });

    state.setSql("SELETC 1");
    advance(50);
    probe.resolve(
      success({ syntax_valid: false, validation_error: 'syntax error at or near "SELETC"' })
    );
    await flush();

    expect(state.snapshot.status).toBe("invalid");
    expect(state.snapshot.syntaxValid).toBe(false);
    expect(state.snapshot.error).toMatch(/SELETC/);
  });

  it("transitions to network on a non-2xx ApiFailure and preserves the status code", async () => {
    const probe = createFetchProbe();
    const { scheduler, advance } = createFakeScheduler();
    const state = createMigrationValidationState({
      connectionId: "conn-1",
      fetch: probe.fetch,
      debounceMs: 50,
      scheduler,
    });

    state.setSql("SELECT 1");
    advance(50);
    probe.resolve(failure(503, "upstream unavailable"));
    await flush();

    expect(state.snapshot.status).toBe("network");
    expect(state.snapshot.networkDetail?.status).toBe(503);
    expect(state.snapshot.networkDetail?.message).toBe("upstream unavailable");
  });

  it("transitions to network on a thrown transport error and calls onError", async () => {
    const probe = createFetchProbe();
    const { scheduler, advance } = createFakeScheduler();
    const onError = vi.fn();
    const state = createMigrationValidationState({
      connectionId: "conn-1",
      fetch: probe.fetch,
      debounceMs: 10,
      scheduler,
      onError,
    });

    state.setSql("SELECT 1");
    advance(10);
    probe.reject(new Error("fetch failed"));
    await flush();

    expect(state.snapshot.status).toBe("network");
    expect(state.snapshot.networkDetail?.status).toBeNull();
    expect(state.snapshot.networkDetail?.message).toBe("fetch failed");
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("aborts the in-flight request when setSql fires a new value", async () => {
    const probe = createFetchProbe();
    const { scheduler, advance } = createFakeScheduler();
    const state = createMigrationValidationState({
      connectionId: "conn-1",
      fetch: probe.fetch,
      debounceMs: 20,
      scheduler,
    });

    state.setSql("SELECT 1");
    advance(20);
    expect(probe.calls).toHaveLength(1);

    state.setSql("SELECT 2");
    expect(probe.calls[0].aborted).toBe(true);
    advance(20);
    expect(probe.calls).toHaveLength(2);

    // Resolve the stale request first; its response must not reach the snapshot.
    probe.resolve(success({ syntax_valid: false, validation_error: "stale" }));
    await flush();
    expect(state.snapshot.status).toBe("pending");

    probe.resolve(success({ syntax_valid: true, validation_error: null }));
    await flush();
    expect(state.snapshot.status).toBe("valid");
    expect(state.snapshot.sql).toBe("SELECT 2");
  });

  it("drops late responses after dispose", async () => {
    const probe = createFetchProbe();
    const { scheduler, advance } = createFakeScheduler();
    const state = createMigrationValidationState({
      connectionId: "conn-1",
      fetch: probe.fetch,
      debounceMs: 10,
      scheduler,
    });

    state.setSql("SELECT 1");
    advance(10);
    expect(probe.calls).toHaveLength(1);

    state.dispose();
    expect(probe.calls[0].aborted).toBe(true);

    probe.resolve(success());
    await flush();
    // Dispose cleared the snapshot expectation — reads after dispose stay at the
    // last authoritative value (pending), never advance past it.
    expect(state.snapshot.status).toBe("pending");
  });

  it("ignores further setSql after dispose", () => {
    const probe = createFetchProbe();
    const { scheduler, advance, pending } = createFakeScheduler();
    const state = createMigrationValidationState({
      connectionId: "conn-1",
      fetch: probe.fetch,
      debounceMs: 10,
      scheduler,
    });

    state.dispose();
    state.setSql("SELECT 1");
    advance(50);
    expect(probe.calls).toHaveLength(0);
    expect(pending()).toBe(0);
  });
});
