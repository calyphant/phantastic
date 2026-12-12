import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type DiffJobResponse } from "#lib/api/index.ts";
import { DiffPause } from "./diff-pause.svelte.ts";
import { DIFF_DEADLINE_MS, DIFF_INTERVAL_MS, DiffRun } from "./diff-run.svelte.ts";

// Phase 5 task 77 (D28): the job read every 2.5 seconds until it settles, the 5-minute deadline,
// the shared `429` pause, a lost job, and teardown.

const job = (status: DiffJobResponse["status"], extra: Partial<DiffJobResponse> = {}) =>
  ({ job_id: "j", status, result: null, error: null, ...extra }) as DiffJobResponse;

const result = {
  source_label: "a",
  target_label: "b",
  diff_source: "live" as const,
  has_destructive_changes: false,
  summary: "",
  changes: [],
  sql: "",
};

let now = 0;
beforeEach(() => {
  vi.useFakeTimers();
  now = 0;
});
afterEach(() => vi.useRealTimers());

function runWith(read: (jobId: string, signal: AbortSignal) => Promise<DiffJobResponse>) {
  const spy = vi.fn(read);
  const pause = new DiffPause(() => now);
  return { run: new DiffRun(spy, { now: () => now, pause }), read: spy, pause };
}

describe("DiffRun", () => {
  it("reads the job every 2.5 seconds until it completes", async () => {
    let status: DiffJobResponse["status"] = "PROCESSING";
    const { run, read } = runWith(async () =>
      status === "COMPLETED" ? job("COMPLETED", { result }) : job(status)
    );
    await run.start("sql", async () => job("PENDING"));
    await vi.advanceTimersByTimeAsync(0);
    expect(run.state.status).toBe("running");
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(DIFF_INTERVAL_MS);
    expect(read).toHaveBeenCalledTimes(2);
    status = "COMPLETED";
    await vi.advanceTimersByTimeAsync(DIFF_INTERVAL_MS);
    expect(run.state).toEqual({ status: "done", source: "sql", result, partial: null });
    await vi.advanceTimersByTimeAsync(DIFF_INTERVAL_MS * 4);
    expect(read).toHaveBeenCalledTimes(3);
    run.destroy();
  });

  it("gives up as timeout after five minutes", async () => {
    const { run } = runWith(async () => job("PROCESSING"));
    await run.start("connection", async () => job("PENDING"));
    now = DIFF_DEADLINE_MS;
    await vi.advanceTimersByTimeAsync(DIFF_INTERVAL_MS);
    expect(run.state.status).toBe("timeout");
    run.destroy();
  });

  it("reads a TIMEOUT or FAILED job as settled, with the server's error", async () => {
    const { run } = runWith(async () => job("FAILED", { error: "fixed message" }));
    await run.start("backup", async () => job("PENDING"));
    await vi.advanceTimersByTimeAsync(0);
    expect(run.state).toEqual({
      status: "failed",
      source: "backup",
      error: null,
      message: "fixed message",
    });
    await run.start("backup", async () => job("TIMEOUT"));
    expect(run.state.status).toBe("timeout");
    run.destroy();
  });

  it("reads a 404 on the job as expired and a 413 on the start as too large", async () => {
    const { run } = runWith(async () => {
      throw new ApiError({ status: 404, code: "DIFF_JOB_NOT_FOUND" });
    });
    await run.start("sql", async () => job("PENDING"));
    await vi.advanceTimersByTimeAsync(0);
    expect(run.state.status).toBe("expired_job");
    await run.start("backup", async () => {
      throw new ApiError({ status: 413, code: "" });
    });
    expect(run.state.status).toBe("too_large");
    run.destroy();
  });

  it("pauses for Retry-After on a 429, or a minute without one, and refuses starts meanwhile", async () => {
    const { run } = runWith(async () => job("COMPLETED", { result }));
    await run.start("sql", async () => {
      throw new ApiError({ status: 429, code: "RATE_LIMITED", retryAfter: 7 });
    });
    expect(run.pausedUntil).toBe(7_000);
    const begin = vi.fn(async () => job("PENDING"));
    await run.start("connection", begin);
    expect(begin).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(7_000);
    expect(run.pausedUntil).toBeNull();

    await run.start("sql", async () => {
      throw new ApiError({ status: 429, code: "RATE_LIMITED" });
    });
    expect(run.pausedUntil).toBe(60_000);
    run.destroy();
  });

  it("shares one pause between runs: a 429 on one refuses a start on the other", async () => {
    const pause = new DiffPause(() => now);
    const first = new DiffRun(async () => job("COMPLETED", { result }), {
      now: () => now,
      pause,
    });
    const second = new DiffRun(async () => job("COMPLETED", { result }), {
      now: () => now,
      pause,
    });
    await first.start("sql", async () => {
      throw new ApiError({ status: 429, code: "RATE_LIMITED", retryAfter: 7 });
    });
    expect(second.pausedUntil).toBe(7_000);
    const begin = vi.fn(async () => job("PENDING"));
    await second.start("connection", begin);
    expect(begin).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(7_000);
    expect(second.pausedUntil).toBeNull();
    first.destroy();
    second.destroy();
  });

  it("abandons a start when a newer one begins, and stops reading on destroy", async () => {
    const { run, read } = runWith(async () => job("PROCESSING"));
    let first: AbortSignal | null = null;
    const slow = run.start("sql", (signal) => {
      first = signal;
      return new Promise<DiffJobResponse>(() => {});
    });
    await run.start("connection", async () => job("PENDING"));
    expect(first!.aborted).toBe(true);
    void slow;
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1);
    run.destroy();
    await vi.advanceTimersByTimeAsync(DIFF_INTERVAL_MS * 3);
    expect(read).toHaveBeenCalledTimes(1);
    run.reset();
    expect(run.state.status).toBe("idle");
  });
});
