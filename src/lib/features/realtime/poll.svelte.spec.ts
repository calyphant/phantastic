import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "#lib/api/index.ts";
import { createPoll, type PollBound } from "./poll.svelte.ts";

let hidden = false;
beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
});
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(document, "hidden");
});

function setVisibility(nextHidden: boolean) {
  hidden = nextHidden;
  document.dispatchEvent(new Event("visibilitychange"));
}

/** A read that answers "running" until told otherwise, and records the signals it was given. */
function job(bound: PollBound, answer: () => Promise<string> = async () => "running") {
  const signals: AbortSignal[] = [];
  const read = vi.fn(async (signal: AbortSignal) => {
    signals.push(signal);
    return answer();
  });
  const poll = createPoll(read, {
    ...bound,
    intervalMs: 1_000,
    isDone: (value) => value === "done",
    isBrowser: true,
  });
  return { poll, read, signals };
}

describe("createPoll", () => {
  it("reads at once, then on the interval, until a value is done", async () => {
    let status = "running";
    const { poll, read } = job({ maxAttempts: 10 }, async () => status);
    const stop = poll.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read).toHaveBeenCalledTimes(2);
    status = "done";
    await vi.advanceTimersByTimeAsync(1_000);
    expect(poll.state).toBe("done");
    expect(poll.value).toBe("done");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(3);
    stop();
  });

  it("gives up at the attempt cap", async () => {
    const { poll, read } = job({ maxAttempts: 3 });
    const stop = poll.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(3);
    expect(poll.state).toBe("gave-up");
    stop();
  });

  it("gives up at the deadline", async () => {
    const { poll, read } = job({ deadlineMs: 3_500 });
    const stop = poll.start();
    await vi.advanceTimersByTimeAsync(10_000);
    // Reads at 0, 1, 2 and 3 seconds; the next would land past 3.5.
    expect(read).toHaveBeenCalledTimes(4);
    expect(poll.state).toBe("gave-up");
    stop();
  });

  it("checks again with a fresh bound after giving up", async () => {
    const { poll, read } = job({ maxAttempts: 2 });
    const stop = poll.start();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(poll.state).toBe("gave-up");
    poll.restart();
    await vi.advanceTimersByTimeAsync(0);
    expect(poll.state).toBe("running");
    expect(read).toHaveBeenCalledTimes(3);
    stop();
  });

  it("reads nothing while hidden, and once at once when visible again", async () => {
    const { poll, read } = job({ maxAttempts: 50 });
    const stop = poll.start();
    await vi.advanceTimersByTimeAsync(0);
    setVisibility(true);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(read).toHaveBeenCalledTimes(1);
    setVisibility(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read).toHaveBeenCalledTimes(3);
    stop();
  });

  it("does not read twice when it becomes visible during a read", async () => {
    let release!: () => void;
    const { poll, read } = job(
      { maxAttempts: 50 },
      () => new Promise((resolve) => (release = () => resolve("running")))
    );
    const stop = poll.start();
    setVisibility(true);
    setVisibility(false);
    expect(read).toHaveBeenCalledTimes(1);
    release();
    stop();
  });

  it("keeps trying through a 5xx or a 429 and stops on another 4xx", async () => {
    const errors = [
      new ApiError({ status: 503, code: "x" }),
      new ApiError({ status: 429, code: "x" }),
      new ApiError({ status: 404, code: "JOB_NOT_FOUND" }),
    ];
    const { poll, read } = job({ maxAttempts: 10 }, async () => {
      throw errors.shift();
    });
    const stop = poll.start();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(read).toHaveBeenCalledTimes(3);
    expect(poll.state).toBe("failed");
    expect(poll.error).toMatchObject({ status: 404 });
    stop();
  });

  it("cancels the timer and aborts the read in flight on teardown", async () => {
    const { poll, read, signals } = job({ maxAttempts: 10 }, () => new Promise(() => {}));
    const stop = poll.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(signals[0].aborted).toBe(false);
    stop();
    expect(signals[0].aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(1);
    setVisibility(true);
    setVisibility(false);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("never starts on the server", async () => {
    const read = vi.fn(async () => "running");
    const poll = createPoll(read, {
      maxAttempts: 3,
      intervalMs: 1_000,
      isDone: () => false,
      isBrowser: false,
    });
    poll.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).not.toHaveBeenCalled();
    expect(poll.state).toBe("idle");
  });
});
